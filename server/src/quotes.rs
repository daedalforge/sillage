use crate::models::QuoteLookupResult;
use anyhow::{bail, Context, Result};
use chrono::Utc;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const DEFAULT_YAHOO_BASE_URL: &str = "https://query1.finance.yahoo.com";
const QUOTE_CACHE_TTL: Duration = Duration::from_secs(300);
const USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Clone)]
struct CachedQuote {
    quote: RawChartQuote,
    fetched_at: Instant,
}

#[derive(Debug, Clone)]
struct RawChartQuote {
    resolved_symbol: String,
    name: Option<String>,
    price: f64,
    currency: String,
    quoted_at: String,
}

#[derive(Debug, Clone)]
struct SearchMatch {
    symbol: String,
    name: Option<String>,
}

pub struct QuoteService {
    client: reqwest::Client,
    base_url: String,
    symbol_cache: Mutex<HashMap<String, SearchMatch>>,
    quote_cache: Mutex<HashMap<String, CachedQuote>>,
}

impl QuoteService {
    pub fn new(base_url: Option<&str>) -> Result<Self> {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(8))
            .build()
            .context("initialisation du client HTTP de cotation impossible")?;
        let clean_base = base_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_YAHOO_BASE_URL)
            .trim_end_matches('/')
            .to_string();
        Ok(Self {
            client,
            base_url: clean_base,
            symbol_cache: Mutex::new(HashMap::new()),
            quote_cache: Mutex::new(HashMap::new()),
        })
    }

    pub async fn lookup(&self, raw_symbol: &str, force: bool) -> Result<QuoteLookupResult> {
        let symbol = sanitize_symbol(raw_symbol)?;

        let (raw_quote, fallback_name) = if looks_like_isin(&symbol) {
            let matched = self.resolve_via_search(&symbol, force).await?;
            let chart = self.get_chart_quote(&matched.symbol, force).await?;
            (chart, matched.name)
        } else {
            match self.get_chart_quote(&symbol, force).await {
                Ok(chart) => (chart, None),
                Err(first_err) => {
                    if !symbol.contains('.') {
                        if let Ok(matched) = self.resolve_via_search(&symbol, force).await {
                            let chart = self.get_chart_quote(&matched.symbol, force).await?;
                            (chart, matched.name)
                        } else {
                            return Err(first_err);
                        }
                    } else {
                        return Err(first_err);
                    }
                }
            }
        };

        let (unit_price, currency_label) = self
            .convert_to_eur(raw_quote.price, &raw_quote.currency, force)
            .await?;

        Ok(QuoteLookupResult {
            symbol,
            resolved_symbol: raw_quote.resolved_symbol,
            name: raw_quote.name.or(fallback_name),
            unit_price,
            currency: currency_label,
            quoted_at: raw_quote.quoted_at,
        })
    }

    async fn convert_to_eur(
        &self,
        raw_price: f64,
        raw_currency: &str,
        force: bool,
    ) -> Result<(f64, String)> {
        let trimmed = raw_currency.trim();
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("EUR") {
            return Ok((raw_price, "EUR".to_string()));
        }

        let (normalized_price, iso_currency) = if trimmed == "GBp" || trimmed == "GBX" {
            (raw_price / 100.0, "GBP".to_string())
        } else {
            (raw_price, trimmed.to_ascii_uppercase())
        };

        if iso_currency == "EUR" {
            return Ok((normalized_price, "EUR".to_string()));
        }

        let fx_symbol = format!("{iso_currency}EUR=X");
        let fx_quote = self
            .get_chart_quote(&fx_symbol, force)
            .await
            .with_context(|| {
                format!("taux de change {iso_currency}/EUR indisponible pour convertir le cours")
            })?;
        if !fx_quote.price.is_finite() || fx_quote.price <= 0.0 {
            bail!("Taux de change {iso_currency}/EUR invalide.");
        }
        Ok((
            normalized_price * fx_quote.price,
            format!("{iso_currency}→EUR"),
        ))
    }

    async fn resolve_via_search(&self, query: &str, force: bool) -> Result<SearchMatch> {
        if !force {
            if let Ok(cache) = self.symbol_cache.lock() {
                if let Some(existing) = cache.get(query) {
                    return Ok(existing.clone());
                }
            }
        }

        let url = format!(
            "{}/v1/finance/search?q={}&quotesCount=8&newsCount=0",
            self.base_url, query
        );
        let response = self
            .client
            .get(&url)
            .send()
            .await
            .with_context(|| format!("recherche Yahoo Finance indisponible pour {query}"))?;
        if !response.status().is_success() {
            bail!(
                "Recherche Yahoo Finance en échec pour {query} (HTTP {}).",
                response.status().as_u16()
            );
        }
        let payload: YahooSearchResponse = response
            .json()
            .await
            .with_context(|| format!("réponse de recherche illisible pour {query}"))?;

        let best = payload
            .quotes
            .into_iter()
            .filter(|q| sanitize_symbol(&q.symbol).is_ok())
            .max_by_key(rank_search_quote)
            .ok_or_else(|| anyhow::anyhow!("Aucun support coté trouvé pour « {query} »."))?;

        let clean_symbol = sanitize_symbol(&best.symbol)?;
        let name = best
            .longname
            .or(best.shortname)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let matched = SearchMatch {
            symbol: clean_symbol,
            name,
        };

        if let Ok(mut cache) = self.symbol_cache.lock() {
            cache.insert(query.to_string(), matched.clone());
        }
        Ok(matched)
    }

    async fn get_chart_quote(&self, symbol: &str, force: bool) -> Result<RawChartQuote> {
        let clean = sanitize_symbol(symbol)?;
        if !force {
            if let Ok(cache) = self.quote_cache.lock() {
                if let Some(entry) = cache.get(&clean) {
                    if entry.fetched_at.elapsed() < QUOTE_CACHE_TTL {
                        return Ok(entry.quote.clone());
                    }
                }
            }
        }

        let url = format!(
            "{}/v8/finance/chart/{}?interval=1d&range=5d",
            self.base_url, clean
        );
        let response = self
            .client
            .get(&url)
            .send()
            .await
            .with_context(|| format!("cotation Yahoo Finance indisponible pour {clean}"))?;
        if !response.status().is_success() {
            bail!(
                "Cours introuvable pour « {clean} » (HTTP {}).",
                response.status().as_u16()
            );
        }
        let payload: YahooChartResponse = response
            .json()
            .await
            .with_context(|| format!("réponse de cotation illisible pour {clean}"))?;

        let result = payload
            .chart
            .result
            .and_then(|mut list| {
                if list.is_empty() {
                    None
                } else {
                    Some(list.swap_remove(0))
                }
            })
            .ok_or_else(|| anyhow::anyhow!("Aucune cotation disponible pour « {clean} »."))?;

        let price = extract_chart_price(&result)
            .ok_or_else(|| anyhow::anyhow!("Cours actuel manquant pour « {clean} »."))?;
        let resolved_symbol = result
            .meta
            .symbol
            .as_deref()
            .and_then(|s| sanitize_symbol(s).ok())
            .unwrap_or_else(|| clean.clone());
        let currency = result
            .meta
            .currency
            .unwrap_or_else(|| "EUR".to_string())
            .trim()
            .to_string();
        let name = result
            .meta
            .long_name
            .or(result.meta.short_name)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let quoted_at = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        let quote = RawChartQuote {
            resolved_symbol,
            name,
            price,
            currency,
            quoted_at,
        };

        if let Ok(mut cache) = self.quote_cache.lock() {
            cache.insert(
                clean,
                CachedQuote {
                    quote: quote.clone(),
                    fetched_at: Instant::now(),
                },
            );
        }
        Ok(quote)
    }
}

pub fn sanitize_symbol(raw: &str) -> Result<String> {
    let clean = raw.trim().to_ascii_uppercase();
    if clean.is_empty() || clean.len() > 24 {
        bail!("Code ISIN ou ticker invalide.");
    }
    if !clean
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'^' | b'='))
    {
        bail!("Code ISIN ou ticker invalide : caractères non autorisés.");
    }
    Ok(clean)
}

pub fn looks_like_isin(symbol: &str) -> bool {
    symbol.len() == 12
        && symbol.bytes().take(2).all(|b| b.is_ascii_alphabetic())
        && symbol.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn rank_search_quote(q: &YahooSearchQuote) -> i32 {
    let sym = q.symbol.to_ascii_uppercase();
    let exch = q.exchange.as_deref().unwrap_or("").to_ascii_uppercase();
    let exchange_score = if exch == "PAR" || sym.ends_with(".PA") {
        100
    } else if matches!(
        exch.as_str(),
        "AMS" | "BRU" | "MIL" | "GER" | "FRA" | "MCE" | "EUX" | "XETRA"
    ) || sym.ends_with(".AS")
        || sym.ends_with(".BR")
        || sym.ends_with(".MI")
        || sym.ends_with(".DE")
        || sym.ends_with(".F")
        || sym.ends_with(".MC")
    {
        80
    } else if exch == "LSE" || sym.ends_with(".L") || exch == "EBS" || sym.ends_with(".SW") {
        50
    } else {
        20
    };

    let kind = q.quote_type.as_deref().unwrap_or("").to_ascii_uppercase();
    let type_score = match kind.as_str() {
        "ETF" | "EQUITY" => 15,
        "MUTUALFUND" => 10,
        _ => 0,
    };
    exchange_score + type_score
}

fn extract_chart_price(result: &YahooChartResult) -> Option<f64> {
    let candidates = [
        result.meta.regular_market_price,
        result.meta.previous_close,
        result.meta.chart_previous_close,
    ];
    for candidate in candidates.into_iter().flatten() {
        if candidate.is_finite() && candidate > 0.0 {
            return Some(candidate);
        }
    }
    if let Some(indicators) = &result.indicators {
        if let Some(quotes) = &indicators.quote {
            for q in quotes {
                if let Some(closes) = &q.close {
                    for price in closes.iter().rev().flatten() {
                        if price.is_finite() && *price > 0.0 {
                            return Some(*price);
                        }
                    }
                }
            }
        }
    }
    None
}

#[derive(Debug, Deserialize)]
struct YahooSearchResponse {
    #[serde(default)]
    quotes: Vec<YahooSearchQuote>,
}

#[derive(Debug, Deserialize)]
struct YahooSearchQuote {
    symbol: String,
    #[serde(default)]
    exchange: Option<String>,
    #[serde(default, rename = "quoteType")]
    quote_type: Option<String>,
    #[serde(default)]
    shortname: Option<String>,
    #[serde(default)]
    longname: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YahooChartResponse {
    chart: YahooChartBody,
}

#[derive(Debug, Deserialize)]
struct YahooChartBody {
    #[serde(default)]
    result: Option<Vec<YahooChartResult>>,
}

#[derive(Debug, Deserialize)]
struct YahooChartResult {
    meta: YahooChartMeta,
    #[serde(default)]
    indicators: Option<YahooChartIndicators>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct YahooChartMeta {
    #[serde(default)]
    symbol: Option<String>,
    #[serde(default)]
    currency: Option<String>,
    #[serde(default)]
    regular_market_price: Option<f64>,
    #[serde(default)]
    previous_close: Option<f64>,
    #[serde(default)]
    chart_previous_close: Option<f64>,
    #[serde(default)]
    short_name: Option<String>,
    #[serde(default)]
    long_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YahooChartIndicators {
    #[serde(default)]
    quote: Option<Vec<YahooIndicatorQuote>>,
}

#[derive(Debug, Deserialize)]
struct YahooIndicatorQuote {
    #[serde(default)]
    close: Option<Vec<Option<f64>>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_and_detects_isin_and_tickers() {
        assert_eq!(sanitize_symbol(" cw8.pa ").unwrap(), "CW8.PA");
        assert_eq!(sanitize_symbol("lu1681043599").unwrap(), "LU1681043599");
        assert!(looks_like_isin("LU1681043599"));
        assert!(looks_like_isin("IE0002XZSHO1"));
        assert!(!looks_like_isin("CW8.PA"));
        assert!(sanitize_symbol("").is_err());
        assert!(sanitize_symbol("CW8.PA/../../etc").is_err());
        assert!(sanitize_symbol("CW8?foo=1").is_err());
    }
}
