use crate::models::{NutritionEntry, ShoppingProduct, ShoppingState};
use anyhow::{anyhow, bail, Context, Result};
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::OnceLock;
use std::time::Duration;

static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn openfoodfacts_client() -> Result<&'static reqwest::Client> {
    if let Some(client) = HTTP_CLIENT.get() {
        return Ok(client);
    }
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let user_agent = format!(
        "Sillage/{} (https://github.com/daedalforge/sillage)",
        env!("CARGO_PKG_VERSION")
    );
    let client = reqwest::Client::builder()
        .user_agent(user_agent)
        .timeout(Duration::from_secs(15))
        .build()
        .context("Initialisation du client OpenFoodFacts impossible")?;
    Ok(HTTP_CLIENT.get_or_init(|| client))
}

pub const CIQUAL_VERSION: &str = "2025-11-03+micronutrients";
const CIQUAL_DATA: &str = include_str!("../data/ciqual.tsv");
const OPENFOODFACTS_ENDPOINT: &str = "https://world.openfoodfacts.org/cgi/search.pl";
const ENTRY_COLUMNS: &str = "id, source, source_id, name, brand, quantity, group_name, basis, energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g, sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg, potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, fetched_at";

const DEMO_NUTRITION: &[(&str, &str, f64, &str)] = &[
    ("Café en grains 500 g", "18003", 500.0, "g"),
    ("Lait demi-écrémé 1 L", "19041", 1000.0, "ml"),
    ("Pâtes complètes 500 g", "9870", 500.0, "g"),
    ("Riz basmati 1 kg", "9119", 1000.0, "g"),
    ("Huile d’olive vierge 75 cl", "17270", 750.0, "ml"),
    ("Tomates concassées 400 g", "20169", 400.0, "g"),
    ("Beurre doux 250 g", "16400", 250.0, "g"),
    ("Œufs plein air × 6", "22000", 300.0, "g"),
    ("Yaourts nature 125 g", "19593", 125.0, "g"),
];

pub fn normalize_search(value: &str) -> String {
    let mut normalized = String::with_capacity(value.len());
    for original in value.chars() {
        let lower = original.to_lowercase().next().unwrap_or(original);
        match lower {
            'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => normalized.push('a'),
            'ç' => normalized.push('c'),
            'é' | 'è' | 'ê' | 'ë' => normalized.push('e'),
            'î' | 'ï' | 'í' | 'ì' => normalized.push('i'),
            'ñ' => normalized.push('n'),
            'ô' | 'ö' | 'ó' | 'õ' | 'ò' => normalized.push('o'),
            'ù' | 'û' | 'ü' | 'ú' => normalized.push('u'),
            'ý' | 'ÿ' => normalized.push('y'),
            'œ' => normalized.push_str("oe"),
            'æ' => normalized.push_str("ae"),
            'ß' => normalized.push_str("ss"),
            character if character.is_alphanumeric() => normalized.push(character),
            _ => normalized.push(' '),
        }
    }
    normalized.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn escape_like(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn parse_tsv_number(value: &str, line: usize, field: &str) -> Result<Option<f64>> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let parsed = trimmed
        .parse::<f64>()
        .with_context(|| format!("Valeur {field} invalide à la ligne {line} de CIQUAL"))?;
    if !parsed.is_finite() || parsed < 0.0 {
        bail!("Valeur {field} invalide à la ligne {line} de CIQUAL");
    }
    Ok(Some(parsed))
}

fn row_to_entry(row: &Row<'_>) -> rusqlite::Result<NutritionEntry> {
    Ok(NutritionEntry {
        id: row.get(0)?,
        source: row.get(1)?,
        source_id: row.get(2)?,
        name: row.get(3)?,
        brand: row.get(4)?,
        quantity: row.get(5)?,
        group_name: row.get(6)?,
        basis: row.get(7)?,
        energy_kcal: row.get(8)?,
        energy_kj: row.get(9)?,
        water_g: row.get(10)?,
        protein_g: row.get(11)?,
        carbohydrate_g: row.get(12)?,
        fat_g: row.get(13)?,
        sugars_g: row.get(14)?,
        fiber_g: row.get(15)?,
        salt_g: row.get(16)?,
        sodium_mg: row.get(17)?,
        calcium_mg: row.get(18)?,
        iron_mg: row.get(19)?,
        magnesium_mg: row.get(20)?,
        potassium_mg: row.get(21)?,
        vitamin_c_mg: row.get(22)?,
        vitamin_e_mg: row.get(23)?,
        vitamin_d_ug: row.get(24)?,
        fetched_at: row.get(25)?,
    })
}

fn get_entry(conn: &Connection, id: i64) -> Result<Option<NutritionEntry>> {
    Ok(conn
        .query_row(
            &format!("SELECT {ENTRY_COLUMNS} FROM nutrition_entries WHERE id = ?1"),
            params![id],
            row_to_entry,
        )
        .optional()?)
}

fn query_entries_by_ids(conn: &Connection, ids: &[i64]) -> Result<Vec<NutritionEntry>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; ids.len()].join(", ");
    let sql = format!(
        "SELECT {ENTRY_COLUMNS} FROM nutrition_entries WHERE id IN ({placeholders}) ORDER BY id"
    );
    let mut statement = conn.prepare(&sql)?;
    let entries = statement
        .query_map(params_from_iter(ids.iter()), row_to_entry)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(entries)
}

pub fn seed_ciqual(conn: &mut Connection) -> Result<()> {
    let current: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'ciqual_version'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM nutrition_entries WHERE source = 'ciqual'",
        [],
        |row| row.get(0),
    )?;
    if current.as_deref() == Some(CIQUAL_VERSION) && count > 0 {
        return Ok(());
    }

    let tx = conn.transaction()?;
    {
        let mut statement = tx.prepare(
            "INSERT INTO nutrition_entries(
               source, source_id, name, search_name, brand, quantity, group_name, basis,
               energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
               sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
               potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at
             ) VALUES (
               'ciqual', ?1, ?2, ?3, '', '', ?4, 'g',
               ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
               ?15, ?16, ?17, ?18, ?19, ?20, ?21, '{}', NULL
             )
             ON CONFLICT(source, source_id) DO UPDATE SET
               name = excluded.name,
               search_name = excluded.search_name,
               brand = excluded.brand,
               quantity = excluded.quantity,
               group_name = excluded.group_name,
               basis = excluded.basis,
               energy_kcal = excluded.energy_kcal,
               energy_kj = excluded.energy_kj,
               water_g = excluded.water_g,
               protein_g = excluded.protein_g,
               carbohydrate_g = excluded.carbohydrate_g,
               fat_g = excluded.fat_g,
               sugars_g = excluded.sugars_g,
               fiber_g = excluded.fiber_g,
               salt_g = excluded.salt_g,
               sodium_mg = excluded.sodium_mg,
               calcium_mg = excluded.calcium_mg,
               iron_mg = excluded.iron_mg,
               magnesium_mg = excluded.magnesium_mg,
               potassium_mg = excluded.potassium_mg,
               vitamin_c_mg = excluded.vitamin_c_mg,
               vitamin_e_mg = excluded.vitamin_e_mg,
               vitamin_d_ug = excluded.vitamin_d_ug,
               details = excluded.details,
               fetched_at = excluded.fetched_at,
               updated_at = CURRENT_TIMESTAMP",
        )?;
        for (index, line) in CIQUAL_DATA.lines().enumerate() {
            if index == 0 || line.trim().is_empty() {
                continue;
            }
            let line_number = index + 1;
            let mut fields: Vec<&str> = line.split('\t').collect();
            if fields.len() > 20 {
                bail!(
                    "Ligne {line_number} de la table CIQUAL invalide : {} colonnes au lieu de 20 maximum",
                    fields.len()
                );
            }
            fields.resize(20, "");
            let code = fields[0].trim();
            let name = fields[1].trim();
            if code.is_empty() || name.is_empty() {
                bail!("Ligne {line_number} de la table CIQUAL sans code ni nom");
            }
            let group_name = fields[2].trim();
            let search_name = normalize_search(&format!("{name} {group_name}"));
            let energy_kj = parse_tsv_number(fields[3], line_number, "energy_kj")?;
            let energy_kcal = parse_tsv_number(fields[4], line_number, "energy_kcal")?;
            let water_g = parse_tsv_number(fields[5], line_number, "water_g")?;
            let protein_g = parse_tsv_number(fields[6], line_number, "protein_g")?;
            let carbohydrate_g = parse_tsv_number(fields[7], line_number, "carbohydrate_g")?;
            let fat_g = parse_tsv_number(fields[8], line_number, "fat_g")?;
            let sugars_g = parse_tsv_number(fields[9], line_number, "sugars_g")?;
            let fiber_g = parse_tsv_number(fields[10], line_number, "fiber_g")?;
            let salt_g = parse_tsv_number(fields[11], line_number, "salt_g")?;
            let sodium_mg = parse_tsv_number(fields[12], line_number, "sodium_mg")?;
            let calcium_mg = parse_tsv_number(fields[13], line_number, "calcium_mg")?;
            let iron_mg = parse_tsv_number(fields[14], line_number, "iron_mg")?;
            let magnesium_mg = parse_tsv_number(fields[15], line_number, "magnesium_mg")?;
            let potassium_mg = parse_tsv_number(fields[16], line_number, "potassium_mg")?;
            let vitamin_c_mg = parse_tsv_number(fields[17], line_number, "vitamin_c_mg")?;
            let vitamin_e_mg = parse_tsv_number(fields[18], line_number, "vitamin_e_mg")?;
            let vitamin_d_ug = parse_tsv_number(fields[19], line_number, "vitamin_d_ug")?;
            statement.execute(params![
                code,
                name,
                search_name,
                group_name,
                energy_kcal,
                energy_kj,
                water_g,
                protein_g,
                carbohydrate_g,
                fat_g,
                sugars_g,
                fiber_g,
                salt_g,
                sodium_mg,
                calcium_mg,
                iron_mg,
                magnesium_mg,
                potassium_mg,
                vitamin_c_mg,
                vitamin_e_mg,
                vitamin_d_ug
            ])?;
        }
    }
    tx.execute(
        "INSERT INTO settings(key, value) VALUES ('ciqual_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![CIQUAL_VERSION],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn search(conn: &Connection, query: &str) -> Result<Vec<NutritionEntry>> {
    let normalized = normalize_search(query);
    if normalized.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let tokens: Vec<String> = normalized
        .split_whitespace()
        .map(|token| format!("%{}%", escape_like(token)))
        .collect();
    let clauses = vec!["search_name LIKE ? ESCAPE '\\'"; tokens.len()].join(" AND ");
    let sql = format!(
        "SELECT {ENTRY_COLUMNS} FROM nutrition_entries
         WHERE {clauses}
         ORDER BY
           CASE WHEN search_name LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END,
           length(name), source, name
         LIMIT 20"
    );
    let mut parameters: Vec<String> = tokens;
    parameters.push(format!("{}%", escape_like(&normalized)));
    let mut statement = conn.prepare(&sql)?;
    let entries = statement
        .query_map(params_from_iter(parameters.iter()), row_to_entry)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(entries)
}

pub fn query_referenced_entries(
    conn: &Connection,
    products: &[ShoppingProduct],
) -> Result<Vec<NutritionEntry>> {
    let ids: Vec<i64> = products
        .iter()
        .filter_map(|product| product.nutrition_id)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let mut ids = ids;
    ids.sort_unstable();
    query_entries_by_ids(conn, &ids)
}

pub fn validate_product_links(conn: &Connection, shopping: &ShoppingState) -> Result<()> {
    let mut linked_ids: Vec<i64> = Vec::new();
    let mut seen: HashSet<i64> = HashSet::new();
    for product in &shopping.products {
        if let Some(nutrition_id) = product.nutrition_id {
            if !shopping.category_used_in_recipes(&product.category) {
                bail!(
                    "Seuls les produits d’une catégorie autorisée dans les recettes peuvent avoir des valeurs nutritionnelles ({}).",
                    product.name
                );
            }
            if seen.insert(nutrition_id) {
                linked_ids.push(nutrition_id);
            }
        }
    }
    if linked_ids.is_empty() {
        return Ok(());
    }
    let placeholders = vec!["?"; linked_ids.len()].join(", ");
    let sql = format!("SELECT id FROM nutrition_entries WHERE id IN ({placeholders})");
    let mut statement = conn.prepare(&sql)?;
    let existing: HashSet<i64> = statement
        .query_map(params_from_iter(linked_ids.iter()), |row| row.get(0))?
        .collect::<rusqlite::Result<HashSet<i64>>>()?;
    for product in &shopping.products {
        if let Some(nutrition_id) = product.nutrition_id {
            if !existing.contains(&nutrition_id) {
                bail!(
                    "La référence nutritionnelle de « {} » est introuvable.",
                    product.name
                );
            }
        }
    }
    Ok(())
}

pub fn apply_demo_nutrition(conn: &Connection, shopping: &mut ShoppingState) -> Result<()> {
    for (name, code, net_content, net_unit) in DEMO_NUTRITION {
        let product_id = shopping
            .products
            .iter()
            .find(|product| product.name == *name)
            .map(|product| product.id);
        let Some(product_id) = product_id else {
            continue;
        };
        if shopping
            .products
            .iter()
            .find(|product| product.id == product_id)
            .and_then(|product| product.nutrition_id)
            .is_some()
        {
            continue;
        }
        let entry_id: Option<i64> = conn
            .query_row(
                "SELECT id FROM nutrition_entries
                 WHERE source = 'ciqual' AND source_id = ?1",
                params![code],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(entry_id) = entry_id {
            if let Some(product) = shopping
                .products
                .iter_mut()
                .find(|product| product.id == product_id)
            {
                product.nutrition_id = Some(entry_id);
            }
            for lot in shopping
                .lots
                .iter_mut()
                .filter(|lot| lot.product_id == product_id)
            {
                lot.net_quantity = *net_content;
                lot.net_unit = (*net_unit).to_string();
            }
            for recipe in shopping.recipes.iter_mut() {
                for ingredient in recipe
                    .ingredients
                    .iter_mut()
                    .filter(|ingredient| ingredient.product_id == product_id)
                {
                    ingredient.quantity *= *net_content;
                    ingredient.unit = (*net_unit).to_string();
                }
            }
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
struct OffResponse {
    #[serde(default)]
    products: Vec<OffProduct>,
}

#[derive(Debug, Clone, Deserialize)]
struct OffProduct {
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    product_name: Option<String>,
    #[serde(default)]
    product_name_fr: Option<String>,
    #[serde(default)]
    brands: Option<String>,
    #[serde(default)]
    quantity: Option<String>,
    #[serde(default)]
    nutrition_data_per: Option<String>,
    #[serde(default)]
    nutriments: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NutritionCandidate {
    pub source_id: String,
    pub name: String,
    pub brand: String,
    pub quantity: String,
    pub basis: String,
    pub energy_kcal: Option<f64>,
    pub energy_kj: Option<f64>,
    pub water_g: Option<f64>,
    pub protein_g: Option<f64>,
    pub carbohydrate_g: Option<f64>,
    pub fat_g: Option<f64>,
    pub sugars_g: Option<f64>,
    pub fiber_g: Option<f64>,
    pub salt_g: Option<f64>,
    pub sodium_mg: Option<f64>,
    pub calcium_mg: Option<f64>,
    pub iron_mg: Option<f64>,
    pub magnesium_mg: Option<f64>,
    pub potassium_mg: Option<f64>,
    pub vitamin_c_mg: Option<f64>,
    pub vitamin_e_mg: Option<f64>,
    pub vitamin_d_ug: Option<f64>,
    pub details: String,
    pub fetched_at: String,
}

fn off_number(nutriments: &Value, key: &str) -> Option<f64> {
    let value = nutriments.get(key)?;
    let raw = match value {
        Value::Number(number) => number.as_f64()?,
        Value::String(text) => {
            let cleaned = text.trim();
            if cleaned.eq_ignore_ascii_case("traces") {
                0.0
            } else {
                let cleaned = cleaned
                    .trim_start_matches(['<', '>', '≤', '≥', '='])
                    .trim()
                    .replace(',', ".");
                cleaned.parse::<f64>().ok()?
            }
        }
        _ => return None,
    };
    if raw.is_finite() && raw >= 0.0 {
        Some(raw)
    } else {
        None
    }
}

fn off_nutrient(nutriments: &Value, base: &str, suffix: &str) -> Option<f64> {
    off_number(nutriments, &format!("{base}{suffix}"))
}

fn off_nutrient_in(nutriments: &Value, base: &str, suffix: &str, target: &str) -> Option<f64> {
    let value = off_nutrient(nutriments, base, suffix)?;
    let source_factor = match nutriments
        .get(format!("{base}_unit"))
        .and_then(|unit| unit.as_str())
        .unwrap_or("g")
        .trim()
        .to_lowercase()
        .as_str()
    {
        "g" | "gram" | "grams" | "gramme" | "grammes" => 1.0,
        "mg" | "milligram" | "milligrams" | "milligramme" | "milligrammes" => 1e-3,
        "µg" | "μg" | "ug" | "mcg" | "microgram" | "micrograms" | "microgramme"
        | "microgrammes" => 1e-6,
        _ => return None,
    };
    let target_factor = match target {
        "g" => 1.0,
        "mg" => 1e-3,
        "ug" => 1e-6,
        _ => return None,
    };
    let converted = ((value * source_factor / target_factor) * 1_000_000.0).round() / 1_000_000.0;
    (converted.is_finite() && converted >= 0.0).then_some(converted)
}

fn off_has_data(nutriments: &Value, suffix: &str) -> bool {
    ["energy-kcal", "proteins", "carbohydrates", "fat"]
        .iter()
        .any(|base| off_nutrient(nutriments, base, suffix).is_some())
}

fn parse_off_product(product: OffProduct, fetched_at: &str) -> Option<NutritionCandidate> {
    let source_id = product.code?.trim().to_string();
    if source_id.is_empty() {
        return None;
    }
    let name = product
        .product_name_fr
        .filter(|name| !name.trim().is_empty())
        .or_else(|| product.product_name.filter(|name| !name.trim().is_empty()))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return None;
    }
    let nutriments = product.nutriments?;
    let data_per = product
        .nutrition_data_per
        .unwrap_or_default()
        .to_lowercase();
    let has_g = off_has_data(&nutriments, "_100g");
    let has_ml = off_has_data(&nutriments, "_100ml");
    let basis = if data_per.contains("100ml") && has_ml {
        "ml"
    } else if has_g {
        "g"
    } else if has_ml {
        "ml"
    } else {
        return None;
    };
    let suffix = if basis == "ml" { "_100ml" } else { "_100g" };

    let mut energy_kcal = off_nutrient(&nutriments, "energy-kcal", suffix);
    let mut energy_kj = off_nutrient(&nutriments, "energy-kj", suffix)
        .or_else(|| off_nutrient(&nutriments, "energy", suffix));
    if energy_kcal.is_none() {
        if let Some(kj) = energy_kj {
            energy_kcal = Some(kj / 4.184);
        }
    }
    if energy_kj.is_none() {
        if let Some(kcal) = energy_kcal {
            energy_kj = Some(kcal * 4.184);
        }
    }
    let protein_g = off_nutrient(&nutriments, "proteins", suffix);
    let carbohydrate_g = off_nutrient(&nutriments, "carbohydrates", suffix);
    let fat_g = off_nutrient(&nutriments, "fat", suffix);
    let sugars_g = off_nutrient(&nutriments, "sugars", suffix);
    let fiber_g = off_nutrient(&nutriments, "fiber", suffix);
    let sodium_g = off_nutrient_in(&nutriments, "sodium", suffix, "g");
    let sodium_mg = off_nutrient_in(&nutriments, "sodium", suffix, "mg");
    let mut salt_g = off_nutrient_in(&nutriments, "salt", suffix, "g");
    if salt_g.is_none() {
        if let Some(sodium_g) = sodium_g {
            salt_g = Some(sodium_g * 2.5);
        }
    }
    let water_g = off_nutrient(&nutriments, "water", suffix);
    let calcium_mg = off_nutrient_in(&nutriments, "calcium", suffix, "mg");
    let iron_mg = off_nutrient_in(&nutriments, "iron", suffix, "mg");
    let magnesium_mg = off_nutrient_in(&nutriments, "magnesium", suffix, "mg");
    let potassium_mg = off_nutrient_in(&nutriments, "potassium", suffix, "mg");
    let vitamin_c_mg = off_nutrient_in(&nutriments, "vitamin-c", suffix, "mg");
    let vitamin_e_mg = off_nutrient_in(&nutriments, "vitamin-e", suffix, "mg");
    let vitamin_d_ug = off_nutrient_in(&nutriments, "vitamin-d", suffix, "ug");

    if energy_kcal.is_none() && protein_g.is_none() && carbohydrate_g.is_none() && fat_g.is_none() {
        return None;
    }

    Some(NutritionCandidate {
        source_id,
        name,
        brand: product.brands.unwrap_or_default().trim().to_string(),
        quantity: product.quantity.unwrap_or_default().trim().to_string(),
        basis: basis.to_string(),
        energy_kcal,
        energy_kj,
        water_g,
        protein_g,
        carbohydrate_g,
        fat_g,
        sugars_g,
        fiber_g,
        salt_g,
        sodium_mg,
        calcium_mg,
        iron_mg,
        magnesium_mg,
        potassium_mg,
        vitamin_c_mg,
        vitamin_e_mg,
        vitamin_d_ug,
        details: serde_json::to_string(&nutriments).unwrap_or_else(|_| "{}".to_string()),
        fetched_at: fetched_at.to_string(),
    })
}

fn parse_off_payload(body: &str, fetched_at: &str) -> Result<Vec<NutritionCandidate>> {
    let payload: OffResponse =
        serde_json::from_str(body).map_err(|_| anyhow!("Réponse OpenFoodFacts illisible."))?;
    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    for product in payload.products {
        if let Some(candidate) = parse_off_product(product, fetched_at) {
            if seen.insert(candidate.source_id.clone()) {
                candidates.push(candidate);
            }
        }
    }
    Ok(candidates)
}

pub async fn fetch_openfoodfacts(query: &str) -> Result<Vec<NutritionCandidate>> {
    let query = query.trim();
    if query.chars().count() < 2 {
        bail!("Saisissez au moins deux caractères pour chercher dans OpenFoodFacts.");
    }
    let client = openfoodfacts_client()?;
    let mut url =
        reqwest::Url::parse(OPENFOODFACTS_ENDPOINT).context("Adresse OpenFoodFacts invalide")?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs
            .append_pair("search_terms", query)
            .append_pair("search_simple", "1")
            .append_pair("action", "process")
            .append_pair("json", "1")
            .append_pair("page_size", "10")
            .append_pair(
                "fields",
                "code,product_name,product_name_fr,brands,quantity,nutrition_data_per,nutriments",
            );
    }
    let response =
        client.get(url).send().await.map_err(|_| {
            anyhow!("Impossible de joindre OpenFoodFacts. Vérifiez votre connexion.")
        })?;
    let status = response.status();
    if status.as_u16() == 429 {
        bail!("OpenFoodFacts limite temporairement les requêtes. Réessayez dans une minute.");
    }
    if !status.is_success() {
        bail!(
            "OpenFoodFacts est momentanément indisponible (HTTP {}).",
            status.as_u16()
        );
    }
    let body = response
        .text()
        .await
        .map_err(|_| anyhow!("Réponse OpenFoodFacts illisible."))?;
    parse_off_payload(&body, &chrono::Utc::now().to_rfc3339())
}

pub fn upsert_openfoodfacts(
    conn: &mut Connection,
    candidates: Vec<NutritionCandidate>,
) -> Result<Vec<NutritionEntry>> {
    if candidates.is_empty() {
        return Ok(Vec::new());
    }
    let tx = conn.transaction()?;
    let mut ids = Vec::with_capacity(candidates.len());
    {
        let mut upsert = tx.prepare(
            "INSERT INTO nutrition_entries(
               source, source_id, name, search_name, brand, quantity, group_name, basis,
               energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
               sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
               potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at
             ) VALUES (
               'openfoodfacts', ?1, ?2, ?3, ?4, ?5, '', ?6,
               ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
               ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25
             )
             ON CONFLICT(source, source_id) DO UPDATE SET
               name = excluded.name,
               search_name = excluded.search_name,
               brand = excluded.brand,
               quantity = excluded.quantity,
               group_name = excluded.group_name,
               basis = excluded.basis,
               energy_kcal = excluded.energy_kcal,
               energy_kj = excluded.energy_kj,
               water_g = excluded.water_g,
               protein_g = excluded.protein_g,
               carbohydrate_g = excluded.carbohydrate_g,
               fat_g = excluded.fat_g,
               sugars_g = excluded.sugars_g,
               fiber_g = excluded.fiber_g,
               salt_g = excluded.salt_g,
               sodium_mg = excluded.sodium_mg,
               calcium_mg = excluded.calcium_mg,
               iron_mg = excluded.iron_mg,
               magnesium_mg = excluded.magnesium_mg,
               potassium_mg = excluded.potassium_mg,
               vitamin_c_mg = excluded.vitamin_c_mg,
               vitamin_e_mg = excluded.vitamin_e_mg,
               vitamin_d_ug = excluded.vitamin_d_ug,
               details = excluded.details,
               fetched_at = excluded.fetched_at,
               updated_at = CURRENT_TIMESTAMP",
        )?;
        let mut lookup = tx.prepare(
            "SELECT id FROM nutrition_entries
             WHERE source = 'openfoodfacts' AND source_id = ?1",
        )?;
        for candidate in &candidates {
            let search_name = normalize_search(&format!("{} {}", candidate.name, candidate.brand));
            upsert.execute(params![
                candidate.source_id,
                candidate.name,
                search_name,
                candidate.brand,
                candidate.quantity,
                candidate.basis,
                candidate.energy_kcal,
                candidate.energy_kj,
                candidate.water_g,
                candidate.protein_g,
                candidate.carbohydrate_g,
                candidate.fat_g,
                candidate.sugars_g,
                candidate.fiber_g,
                candidate.salt_g,
                candidate.sodium_mg,
                candidate.calcium_mg,
                candidate.iron_mg,
                candidate.magnesium_mg,
                candidate.potassium_mg,
                candidate.vitamin_c_mg,
                candidate.vitamin_e_mg,
                candidate.vitamin_d_ug,
                candidate.details,
                candidate.fetched_at
            ])?;
            let id: i64 = lookup.query_row(params![candidate.source_id], |row| row.get(0))?;
            ids.push(id);
        }
    }
    tx.commit()?;
    let mut entries = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(entry) = get_entry(conn, id)? {
            entries.push(entry);
        }
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE nutrition_entries (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               source TEXT NOT NULL CHECK (source IN ('ciqual', 'openfoodfacts')),
               source_id TEXT NOT NULL,
               name TEXT NOT NULL,
               search_name TEXT NOT NULL,
               brand TEXT NOT NULL DEFAULT '',
               quantity TEXT NOT NULL DEFAULT '',
               group_name TEXT NOT NULL DEFAULT '',
               basis TEXT NOT NULL DEFAULT 'g' CHECK (basis IN ('g', 'ml')),
               energy_kcal REAL, energy_kj REAL, water_g REAL, protein_g REAL,
               carbohydrate_g REAL, fat_g REAL, sugars_g REAL, fiber_g REAL,
               salt_g REAL, sodium_mg REAL, calcium_mg REAL, iron_mg REAL,
               magnesium_mg REAL, potassium_mg REAL, vitamin_c_mg REAL,
               vitamin_e_mg REAL, vitamin_d_ug REAL,
               details TEXT NOT NULL DEFAULT '{}',
               fetched_at TEXT,
               updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
               UNIQUE(source, source_id)
             );",
        )
        .unwrap();
        conn
    }

    fn candidate(code: &str, name: &str, energy: f64) -> NutritionCandidate {
        NutritionCandidate {
            source_id: code.to_string(),
            name: name.to_string(),
            brand: String::new(),
            quantity: String::new(),
            basis: "g".to_string(),
            energy_kcal: Some(energy),
            energy_kj: None,
            water_g: None,
            protein_g: Some(1.0),
            carbohydrate_g: Some(2.0),
            fat_g: Some(3.0),
            sugars_g: None,
            fiber_g: None,
            salt_g: None,
            sodium_mg: None,
            calcium_mg: None,
            iron_mg: None,
            magnesium_mg: None,
            potassium_mg: None,
            vitamin_c_mg: None,
            vitamin_e_mg: None,
            vitamin_d_ug: None,
            details: "{}".to_string(),
            fetched_at: "2026-12-28T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn normalise_les_accents_et_la_ponctuation() {
        assert_eq!(
            normalize_search("Céleri branche, cru"),
            "celeri branche cru"
        );
        assert_eq!(normalize_search("Œufs  plein air"), "oeufs plein air");
    }

    #[test]
    fn importe_ciqual_et_trouve_le_celeri() {
        let mut conn = memory_connection();
        seed_ciqual(&mut conn).unwrap();
        let entries = search(&conn, "celeri branche").unwrap();
        assert!(entries
            .iter()
            .any(|entry| entry.source == "ciqual" && entry.name == "Céleri branche, cru"));
        let celery = entries
            .iter()
            .find(|entry| entry.name == "Céleri branche, cru")
            .unwrap();
        assert_eq!(celery.energy_kcal, Some(15.4));
        assert_eq!(celery.protein_g, Some(0.63));
        assert_eq!(celery.carbohydrate_g, Some(2.41));
        assert_eq!(celery.calcium_mg, Some(46.0));
        assert_eq!(celery.iron_mg, Some(0.06));
        assert_eq!(celery.magnesium_mg, Some(11.0));
        assert_eq!(celery.potassium_mg, Some(390.0));
        assert_eq!(celery.vitamin_c_mg, Some(5.51));
        assert_eq!(celery.vitamin_e_mg, Some(0.08));
        assert_eq!(celery.vitamin_d_ug, Some(0.0));
    }

    #[test]
    fn parse_une_reponse_openfoodfacts_et_convertit_les_unites() {
        let body = r#"{
          "products": [
            {
              "code": "1234567890123",
              "product_name": "Celery",
              "product_name_fr": "Céleri branche",
              "brands": "Maison",
              "quantity": "300 g",
              "nutrition_data_per": "100g",
              "nutriments": {
                "energy-kj_100g": 64.2,
                "proteins_100g": 0.63,
                "carbohydrates_100g": 2.41,
                "fat_100g": "< 0.5",
                "sodium_100g": 0.08,
                "calcium_100g": 0.046,
                "calcium_unit": "g",
                "iron_100g": 0.0006,
                "iron_unit": "g",
                "magnesium_100g": 0.011,
                "magnesium_unit": "g",
                "potassium_100g": 0.39,
                "potassium_unit": "g",
                "vitamin-c_100g": 0.00551,
                "vitamin-c_unit": "g",
                "vitamin-e_100g": 0.00008,
                "vitamin-e_unit": "g",
                "vitamin-d_100g": 0.000005,
                "vitamin-d_unit": "g"
              }
            },
            {
              "code": "999",
              "product_name": "Sans données",
              "nutriments": {}
            }
          ]
        }"#;
        let candidates = parse_off_payload(body, "2026-12-28T00:00:00Z").unwrap();
        assert_eq!(candidates.len(), 1);
        let candidate = &candidates[0];
        assert_eq!(candidate.name, "Céleri branche");
        assert_eq!(candidate.basis, "g");
        assert!((candidate.energy_kcal.unwrap() - 15.344).abs() < 0.001);
        assert_eq!(candidate.fat_g, Some(0.5));
        assert!((candidate.salt_g.unwrap() - 0.2).abs() < 0.0001);
        assert_eq!(candidate.sodium_mg, Some(80.0));
        assert_eq!(candidate.calcium_mg, Some(46.0));
        assert_eq!(candidate.iron_mg, Some(0.6));
        assert_eq!(candidate.magnesium_mg, Some(11.0));
        assert_eq!(candidate.potassium_mg, Some(390.0));
        assert_eq!(candidate.vitamin_c_mg, Some(5.51));
        assert_eq!(candidate.vitamin_e_mg, Some(0.08));
        assert_eq!(candidate.vitamin_d_ug, Some(5.0));
    }

    #[test]
    fn upsert_openfoodfacts_ne_duplique_pas_et_garde_l_identifiant() {
        let mut conn = memory_connection();
        let first =
            upsert_openfoodfacts(&mut conn, vec![candidate("123", "Céleri", 10.0)]).unwrap();
        let id = first[0].id;
        let second =
            upsert_openfoodfacts(&mut conn, vec![candidate("123", "Céleri frais", 12.0)]).unwrap();
        assert_eq!(second[0].id, id);
        assert_eq!(second[0].name, "Céleri frais");
        assert_eq!(second[0].energy_kcal, Some(12.0));
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM nutrition_entries", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn refuse_un_produit_non_alimentaire_avec_nutrition() {
        let conn = memory_connection();
        let shopping = ShoppingState {
            products: vec![ShoppingProduct {
                id: 1,
                name: "Savon".to_string(),
                category: "hygiene".to_string(),
                description: String::new(),
                nutrition_id: Some(1),
            }],
            ..ShoppingState::default()
        };
        assert!(validate_product_links(&conn, &shopping).is_err());
    }

    #[test]
    fn refuse_une_reference_nutritionnelle_inconnue() {
        let conn = memory_connection();
        let shopping = ShoppingState {
            products: vec![ShoppingProduct {
                id: 1,
                name: "Pâtes".to_string(),
                category: "food".to_string(),
                description: String::new(),
                nutrition_id: Some(999),
            }],
            ..ShoppingState::default()
        };
        assert!(validate_product_links(&conn, &shopping).is_err());
    }
}
