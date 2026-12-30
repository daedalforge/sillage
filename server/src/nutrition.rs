use crate::models::{CustomNutritionInput, NutritionEntry, ShoppingState};
use anyhow::{anyhow, bail, Context, Result};
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

pub const CIQUAL_VERSION: &str = "2025-11-03+state-v2";
const CIQUAL_DATA: &str = include_str!("../data/ciqual.tsv");
const OPENFOODFACTS_ENDPOINT: &str = "https://world.openfoodfacts.org/cgi/search.pl";
const ENTRY_COLUMNS: &str = "id, source, source_id, name, brand, quantity, group_name, basis, food_state, energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g, sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg, potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, fetched_at";

struct DemoNutritionSeed {
    name: &'static str,
    code: &'static str,
    net_content: f64,
    net_unit: &'static str,
    unit_weight_g: Option<f64>,
    density_g_per_ml: Option<f64>,
}

const DEMO_NUTRITION: &[DemoNutritionSeed] = &[
    DemoNutritionSeed {
        name: "Café en grains 500 g",
        code: "18003",
        net_content: 500.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Lait demi-écrémé 1 L",
        code: "19041",
        net_content: 1000.0,
        net_unit: "ml",
        unit_weight_g: None,
        density_g_per_ml: Some(1.03),
    },
    DemoNutritionSeed {
        name: "Pâtes complètes 500 g",
        code: "9870",
        net_content: 500.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Riz basmati 1 kg",
        code: "9119",
        net_content: 1000.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Huile d’olive vierge 75 cl",
        code: "17270",
        net_content: 750.0,
        net_unit: "ml",
        unit_weight_g: None,
        density_g_per_ml: Some(0.92),
    },
    DemoNutritionSeed {
        name: "Tomates concassées 400 g",
        code: "20169",
        net_content: 400.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Beurre doux 250 g",
        code: "16400",
        net_content: 250.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Œufs plein air × 6",
        code: "22000",
        net_content: 6.0,
        net_unit: "pièce",
        unit_weight_g: Some(55.0),
        density_g_per_ml: None,
    },
    DemoNutritionSeed {
        name: "Yaourts nature 125 g",
        code: "19593",
        net_content: 125.0,
        net_unit: "g",
        unit_weight_g: None,
        density_g_per_ml: None,
    },
];

pub fn infer_food_state(name: &str, group_name: &str, source: &str) -> &'static str {
    let norm_name = normalize_search(name);
    let norm_group = normalize_search(group_name);
    let name_words: Vec<&str> = norm_name.split_whitespace().collect();
    let has_word = |words: &[&str], target: &str| words.contains(&target);
    let has_any = |words: &[&str], targets: &[&str]| targets.iter().any(|t| words.contains(t));

    if has_any(
        &name_words,
        &[
            "cuit",
            "cuite",
            "cuits",
            "cuites",
            "bouilli",
            "bouillie",
            "bouillis",
            "bouillies",
            "vapeur",
            "grille",
            "grillee",
            "grilles",
            "grillees",
            "poele",
            "poelee",
            "poeles",
            "poelees",
            "roti",
            "rotie",
            "rotis",
            "roties",
            "frit",
            "frite",
            "frits",
            "frites",
            "braise",
            "braisee",
            "mijote",
            "mijotee",
            "saute",
            "sautee",
            "poche",
            "pochee",
            "brouille",
            "brouillee",
            "brouilles",
            "omelette",
            "puree",
            "rechauffe",
            "rechauffee",
        ],
    ) || norm_name.contains("oeuf dur")
        || norm_name.contains("a la coque")
        || norm_name.contains("au plat")
        || norm_name.contains("au four")
        || norm_name.contains("a l eau")
        || norm_group.contains("viandes cuites")
        || norm_group.contains("poissons cuits")
        || norm_group.contains("legumes cuits")
        || norm_group.contains("oeufs cuits")
        || norm_group.contains("cereales cuits")
    {
        return "cooked";
    }

    if has_any(
        &name_words,
        &[
            "cru", "crue", "crus", "crues", "seche", "seches", "sec", "secs",
        ],
    ) || norm_group.contains("viandes crues")
        || norm_group.contains("poissons crus")
        || norm_group.contains("legumes crus")
        || norm_group.contains("fruits crus")
        || norm_group.contains("oeufs crus")
        || norm_group.contains("cereales crus")
        || norm_group.contains("farines")
        || norm_group.contains("huiles")
        || norm_group.contains("beurres")
        || norm_group.contains("sucres")
        || norm_group.contains("epices")
        || norm_group.contains("herbes")
        || norm_group.contains("sels")
    {
        return "raw";
    }

    if source == "openfoodfacts"
        || has_word(&name_words, "preemballe")
        || has_word(&name_words, "preemballee")
        || has_word(&name_words, "appertise")
        || has_word(&name_words, "appertisee")
        || has_word(&name_words, "uht")
        || norm_group.contains("produits laitiers")
        || norm_group.contains("boissons")
        || norm_group.contains("pains")
        || norm_group.contains("fromages")
        || norm_group.contains("charcuteries")
        || norm_group.contains("produits sucres")
        || norm_group.contains("sauces")
        || norm_group.contains("plats composes")
        || norm_group.contains("salades composees")
        || norm_group.contains("confitures")
        || norm_group.contains("compotes")
    {
        return "ready";
    }

    "unknown"
}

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
        food_state: row.get(8)?,
        energy_kcal: row.get(9)?,
        energy_kj: row.get(10)?,
        water_g: row.get(11)?,
        protein_g: row.get(12)?,
        carbohydrate_g: row.get(13)?,
        fat_g: row.get(14)?,
        sugars_g: row.get(15)?,
        fiber_g: row.get(16)?,
        salt_g: row.get(17)?,
        sodium_mg: row.get(18)?,
        calcium_mg: row.get(19)?,
        iron_mg: row.get(20)?,
        magnesium_mg: row.get(21)?,
        potassium_mg: row.get(22)?,
        vitamin_c_mg: row.get(23)?,
        vitamin_e_mg: row.get(24)?,
        vitamin_d_ug: row.get(25)?,
        fetched_at: row.get(26)?,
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
               source, source_id, name, search_name, brand, quantity, group_name, basis, food_state,
               energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
               sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
               potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at
             ) VALUES (
               'ciqual', ?1, ?2, ?3, '', '', ?4, 'g', ?5,
               ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
               ?16, ?17, ?18, ?19, ?20, ?21, ?22, '{}', NULL
             )
             ON CONFLICT(source, source_id) DO UPDATE SET
               name = excluded.name,
               search_name = excluded.search_name,
               brand = excluded.brand,
               quantity = excluded.quantity,
               group_name = excluded.group_name,
               basis = excluded.basis,
               food_state = excluded.food_state,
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
            let food_state = infer_food_state(name, group_name, "ciqual");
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
                food_state,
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

fn word_matches(word: &str, token: &str) -> u8 {
    if word == token || word.trim_end_matches('s') == token.trim_end_matches('s') {
        0
    } else if word.starts_with(token) {
        1
    } else if word.contains(token) {
        2
    } else {
        3
    }
}

fn search_rank(
    entry: &NutritionEntry,
    normalized_query: &str,
    tokens: &[&str],
) -> (u8, u8, u8, usize, String) {
    let norm_name = normalize_search(&entry.name);
    let norm_brand = normalize_search(&entry.brand);
    let name_words: Vec<&str> = norm_name.split_whitespace().collect();
    let brand_words: Vec<&str> = norm_brand.split_whitespace().collect();

    let mut worst_name_match: u8 = 0;
    let mut all_in_name = true;
    for token in tokens {
        let best = name_words
            .iter()
            .chain(brand_words.iter())
            .map(|word| word_matches(word, token))
            .min()
            .unwrap_or(3);
        if best == 3 {
            all_in_name = false;
            worst_name_match = 3;
        } else if best > worst_name_match {
            worst_name_match = best;
        }
    }

    let tier = if norm_name == normalized_query {
        0
    } else if all_in_name && worst_name_match == 0 {
        if name_words
            .first()
            .is_some_and(|first| word_matches(first, tokens[0]) == 0)
        {
            1
        } else {
            2
        }
    } else if all_in_name && worst_name_match == 1 {
        if name_words
            .first()
            .is_some_and(|first| word_matches(first, tokens[0]) <= 1)
        {
            3
        } else {
            4
        }
    } else if all_in_name {
        5
    } else {
        6
    };

    let compound_penalty = if norm_name.contains("preemballe") || norm_name.contains("avec sauce") {
        1
    } else {
        0
    };
    let source_priority = match entry.source.as_str() {
        "custom" => 0,
        "ciqual" => 1,
        _ => 2,
    };
    (
        tier,
        compound_penalty,
        source_priority,
        entry.name.len(),
        entry.name.clone(),
    )
}

pub fn search_filtered(
    conn: &Connection,
    query: &str,
    state_filter: Option<&str>,
    source_filter: Option<&str>,
) -> Result<Vec<NutritionEntry>> {
    let normalized = normalize_search(query);
    if normalized.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let raw_tokens: Vec<&str> = normalized.split_whitespace().collect();
    let mut clauses: Vec<String> = raw_tokens
        .iter()
        .map(|_| "search_name LIKE ? ESCAPE '\\'".to_string())
        .collect();
    let mut parameters: Vec<String> = raw_tokens
        .iter()
        .map(|token| format!("%{}%", escape_like(token)))
        .collect();

    if let Some(state) = state_filter
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        if matches!(state, "raw" | "cooked" | "ready" | "unknown") {
            clauses.push("food_state = ?".to_string());
            parameters.push(state.to_string());
        }
    }
    if let Some(source) = source_filter
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        if matches!(source, "ciqual" | "openfoodfacts" | "custom") {
            clauses.push("source = ?".to_string());
            parameters.push(source.to_string());
        }
    }

    let sql = format!(
        "SELECT {ENTRY_COLUMNS} FROM nutrition_entries WHERE {}",
        clauses.join(" AND ")
    );
    let mut statement = conn.prepare(&sql)?;
    let mut entries = statement
        .query_map(params_from_iter(parameters.iter()), row_to_entry)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    entries.sort_by(|left, right| {
        search_rank(left, &normalized, &raw_tokens).cmp(&search_rank(
            right,
            &normalized,
            &raw_tokens,
        ))
    });
    entries.truncate(30);
    Ok(entries)
}

#[allow(dead_code)]
pub fn search(conn: &Connection, query: &str) -> Result<Vec<NutritionEntry>> {
    search_filtered(conn, query, None, None)
}

const COOKING_STOPWORDS: &[&str] = &[
    "cru",
    "crue",
    "crus",
    "crues",
    "cuit",
    "cuite",
    "cuits",
    "cuites",
    "dur",
    "dure",
    "poche",
    "pochee",
    "coque",
    "plat",
    "brouille",
    "brouillee",
    "grille",
    "grillee",
    "poele",
    "poelee",
    "roti",
    "rotie",
    "bouilli",
    "bouillie",
    "vapeur",
    "frit",
    "frite",
    "four",
    "eau",
    "sans",
    "avec",
    "sel",
    "ajoute",
    "ajoutee",
    "matiere",
    "grasse",
    "aliment",
    "moyen",
    "bio",
    "label",
    "rouge",
    "de",
    "du",
    "des",
    "la",
    "le",
    "les",
    "a",
    "au",
    "aux",
    "en",
    "et",
    "ou",
    "l",
    "d",
    "standard",
    "surgele",
    "surgelee",
    "appertise",
    "appertisee",
    "egoutte",
    "egouttee",
    "croquante",
    "fondante",
];

fn root_tokens(name: &str) -> Vec<String> {
    normalize_search(name)
        .split_whitespace()
        .filter(|word| word.len() >= 2 && !COOKING_STOPWORDS.contains(word))
        .map(|word| word.trim_end_matches('s').to_string())
        .collect()
}

/// Propose les variantes de cuisson/préparation présentes en base pour une entrée donnée.
pub fn variants(conn: &Connection, entry_id: i64) -> Result<Vec<NutritionEntry>> {
    let Some(base) = get_entry(conn, entry_id)? else {
        return Ok(Vec::new());
    };
    let roots = root_tokens(&base.name);
    let Some(primary) = roots.first() else {
        return Ok(Vec::new());
    };
    let top_group = base
        .group_name
        .split('›')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();

    let mut sql = format!(
        "SELECT {ENTRY_COLUMNS} FROM nutrition_entries
         WHERE id != ?1 AND search_name LIKE ?2 ESCAPE '\\'"
    );
    let mut parameters = vec![entry_id.to_string(), format!("%{}%", escape_like(primary))];
    if !top_group.is_empty() {
        sql.push_str(" AND group_name LIKE ?3 ESCAPE '\\'");
        parameters.push(format!("{}%", escape_like(&top_group)));
    }
    let mut statement = conn.prepare(&sql)?;
    let candidates = statement
        .query_map(params_from_iter(parameters.iter()), row_to_entry)?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let root_set: HashSet<&str> = roots.iter().map(String::as_str).collect();
    let mut scored: Vec<(usize, u8, usize, NutritionEntry)> = Vec::new();
    for candidate in candidates {
        let cand_roots = root_tokens(&candidate.name);
        if cand_roots.first().map(String::as_str) != Some(primary.as_str()) {
            continue;
        }
        let norm_cand = normalize_search(&candidate.name);
        if norm_cand.contains("preemballe") || norm_cand.contains("en poudre") {
            continue;
        }
        let overlap = cand_roots
            .iter()
            .filter(|word| root_set.contains(word.as_str()))
            .count();
        let extra = cand_roots.len().saturating_sub(overlap);
        if extra > 2 {
            continue;
        }
        let state_bonus = if candidate.food_state == "cooked" && base.food_state != "cooked" {
            0
        } else if candidate.food_state != base.food_state {
            1
        } else {
            2
        };
        scored.push((overlap, state_bonus, candidate.name.len(), candidate));
    }

    scored.sort_by(|left, right| {
        right
            .0
            .cmp(&left.0)
            .then(left.1.cmp(&right.1))
            .then(left.2.cmp(&right.2))
            .then(left.3.name.cmp(&right.3.name))
    });
    Ok(scored
        .into_iter()
        .take(15)
        .map(|(_, _, _, entry)| entry)
        .collect())
}

fn validate_optional_non_negative(value: Option<f64>, label: &str) -> Result<Option<f64>> {
    match value {
        None => Ok(None),
        Some(v) if v.is_finite() && v >= 0.0 => Ok(Some(v)),
        Some(_) => bail!("{label} doit être un nombre positif ou nul."),
    }
}

pub fn save_custom(conn: &mut Connection, input: CustomNutritionInput) -> Result<NutritionEntry> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de la fiche nutritionnelle est obligatoire.");
    }
    let basis = input.basis.trim().to_lowercase();
    if !matches!(basis.as_str(), "g" | "ml") {
        bail!("La base nutritionnelle doit être « g » ou « ml ».");
    }
    let food_state = input.food_state.trim().to_lowercase();
    let food_state = if matches!(food_state.as_str(), "raw" | "cooked" | "ready" | "unknown") {
        food_state
    } else {
        "unknown".to_string()
    };

    let energy_kcal = validate_optional_non_negative(input.energy_kcal, "L’énergie")?;
    let energy_kj = energy_kcal.map(|kcal| kcal * 4.184);
    let water_g = validate_optional_non_negative(input.water_g, "L’eau")?;
    let protein_g = validate_optional_non_negative(input.protein_g, "Les protéines")?;
    let carbohydrate_g = validate_optional_non_negative(input.carbohydrate_g, "Les glucides")?;
    let fat_g = validate_optional_non_negative(input.fat_g, "Les lipides")?;
    let sugars_g = validate_optional_non_negative(input.sugars_g, "Les sucres")?;
    let fiber_g = validate_optional_non_negative(input.fiber_g, "Les fibres")?;
    let salt_g = validate_optional_non_negative(input.salt_g, "Le sel")?;
    let sodium_mg = validate_optional_non_negative(input.sodium_mg, "Le sodium")?
        .or_else(|| salt_g.map(|salt| (salt * 400.0 * 100.0).round() / 100.0));
    let calcium_mg = validate_optional_non_negative(input.calcium_mg, "Le calcium")?;
    let iron_mg = validate_optional_non_negative(input.iron_mg, "Le fer")?;
    let magnesium_mg = validate_optional_non_negative(input.magnesium_mg, "Le magnésium")?;
    let potassium_mg = validate_optional_non_negative(input.potassium_mg, "Le potassium")?;
    let vitamin_c_mg = validate_optional_non_negative(input.vitamin_c_mg, "La vitamine C")?;
    let vitamin_e_mg = validate_optional_non_negative(input.vitamin_e_mg, "La vitamine E")?;
    let vitamin_d_ug = validate_optional_non_negative(input.vitamin_d_ug, "La vitamine D")?;

    if energy_kcal.is_none() && protein_g.is_none() && carbohydrate_g.is_none() && fat_g.is_none() {
        bail!("Renseignez au moins l’énergie ou un macronutriment.");
    }

    let brand = input.brand.trim().to_string();
    let quantity = input.quantity.trim().to_string();
    let group_name = input.group_name.trim().to_string();
    let search_name = normalize_search(&format!("{name} {brand} {group_name}"));

    let id = if let Some(existing_id) = input.id {
        let source: Option<String> = conn
            .query_row(
                "SELECT source FROM nutrition_entries WHERE id = ?1",
                params![existing_id],
                |row| row.get(0),
            )
            .optional()?;
        if source.as_deref() != Some("custom") {
            bail!("Seules les fiches personnalisées peuvent être modifiées.");
        }
        conn.execute(
            "UPDATE nutrition_entries SET
               name = ?1, search_name = ?2, brand = ?3, quantity = ?4, group_name = ?5,
               basis = ?6, food_state = ?7, energy_kcal = ?8, energy_kj = ?9, water_g = ?10,
               protein_g = ?11, carbohydrate_g = ?12, fat_g = ?13, sugars_g = ?14,
               fiber_g = ?15, salt_g = ?16, sodium_mg = ?17, calcium_mg = ?18, iron_mg = ?19,
               magnesium_mg = ?20, potassium_mg = ?21, vitamin_c_mg = ?22, vitamin_e_mg = ?23,
               vitamin_d_ug = ?24, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?25",
            params![
                name,
                search_name,
                brand,
                quantity,
                group_name,
                basis,
                food_state,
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
                existing_id
            ],
        )?;
        existing_id
    } else {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let source_id = format!("custom-{stamp}");
        conn.execute(
            "INSERT INTO nutrition_entries(
               source, source_id, name, search_name, brand, quantity, group_name, basis, food_state,
               energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
               sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
               potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at
             ) VALUES (
               'custom', ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
               ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18,
               ?19, ?20, ?21, ?22, ?23, ?24, ?25, '{}', NULL
             )",
            params![
                source_id,
                name,
                search_name,
                brand,
                quantity,
                group_name,
                basis,
                food_state,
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
            ],
        )?;
        conn.last_insert_rowid()
    };

    get_entry(conn, id)?
        .ok_or_else(|| anyhow!("Fiche personnalisée introuvable après enregistrement."))
}

pub fn delete_custom(conn: &mut Connection, id: i64, shopping: &ShoppingState) -> Result<()> {
    let source: Option<String> = conn
        .query_row(
            "SELECT source FROM nutrition_entries WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()?;
    if source.as_deref() != Some("custom") {
        bail!("Seules les fiches personnalisées peuvent être supprimées.");
    }
    if collect_referenced_ids(shopping).contains(&id) {
        bail!("Cette fiche nutritionnelle est encore associée à un produit, un lot, une recette ou un menu.");
    }
    conn.execute("DELETE FROM nutrition_entries WHERE id = ?1", params![id])?;
    Ok(())
}

fn collect_referenced_ids(shopping: &ShoppingState) -> HashSet<i64> {
    let mut ids = HashSet::new();
    for product in &shopping.products {
        if let Some(id) = product.nutrition_id {
            ids.insert(id);
        }
    }
    for lot in &shopping.lots {
        if let Some(id) = lot.nutrition_id {
            ids.insert(id);
        }
    }
    for recipe in &shopping.recipes {
        for ingredient in &recipe.ingredients {
            if let Some(id) = ingredient.nutrition_id {
                ids.insert(id);
            }
        }
    }
    for slot in &shopping.menu_slots {
        for item in &slot.items {
            if let Some(id) = item.nutrition_id {
                ids.insert(id);
            }
        }
    }
    ids
}

pub fn query_referenced_entries(
    conn: &Connection,
    shopping: &ShoppingState,
) -> Result<Vec<NutritionEntry>> {
    let mut ids: Vec<i64> = collect_referenced_ids(shopping).into_iter().collect();
    ids.sort_unstable();
    query_entries_by_ids(conn, &ids)
}

pub fn validate_product_links(conn: &Connection, shopping: &ShoppingState) -> Result<()> {
    let product_by_id: BTreeMap<i64, &crate::models::ShoppingProduct> = shopping
        .products
        .iter()
        .map(|product| (product.id, product))
        .collect();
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
    for lot in &shopping.lots {
        if let Some(nutrition_id) = lot.nutrition_id {
            if let Some(product) = product_by_id.get(&lot.product_id) {
                if !shopping.category_used_in_recipes(&product.category) {
                    bail!(
                        "Seuls les lots d’un produit alimentaire peuvent avoir des valeurs nutritionnelles ({}).",
                        product.name
                    );
                }
            }
            if seen.insert(nutrition_id) {
                linked_ids.push(nutrition_id);
            }
        }
    }
    for recipe in &shopping.recipes {
        for ingredient in &recipe.ingredients {
            if let Some(nutrition_id) = ingredient.nutrition_id {
                if seen.insert(nutrition_id) {
                    linked_ids.push(nutrition_id);
                }
            }
        }
    }
    for slot in &shopping.menu_slots {
        for item in &slot.items {
            if let Some(nutrition_id) = item.nutrition_id {
                if seen.insert(nutrition_id) {
                    linked_ids.push(nutrition_id);
                }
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
    for id in &linked_ids {
        if !existing.contains(id) {
            bail!("Une référence nutritionnelle (#{id}) est introuvable.");
        }
    }
    Ok(())
}

pub fn apply_demo_nutrition(conn: &Connection, shopping: &mut ShoppingState) -> Result<()> {
    for seed in DEMO_NUTRITION {
        let product_id = shopping
            .products
            .iter()
            .find(|product| product.name == seed.name)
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
                params![seed.code],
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
                if seed.unit_weight_g.is_some() {
                    product.unit_weight_g = seed.unit_weight_g;
                }
                if seed.density_g_per_ml.is_some() {
                    product.density_g_per_ml = seed.density_g_per_ml;
                }
            }
            for lot in shopping
                .lots
                .iter_mut()
                .filter(|lot| lot.product_id == product_id)
            {
                lot.net_quantity = seed.net_content;
                lot.net_unit = seed.net_unit.to_string();
            }
            for recipe in shopping.recipes.iter_mut() {
                for ingredient in recipe
                    .ingredients
                    .iter_mut()
                    .filter(|ingredient| ingredient.product_id == product_id)
                {
                    ingredient.quantity *= seed.net_content;
                    ingredient.unit = seed.net_unit.to_string();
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
               source, source_id, name, search_name, brand, quantity, group_name, basis, food_state,
               energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
               sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
               potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at
             ) VALUES (
               'openfoodfacts', ?1, ?2, ?3, ?4, ?5, '', ?6, ?7,
               ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
               ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26
             )
             ON CONFLICT(source, source_id) DO UPDATE SET
               name = excluded.name,
               search_name = excluded.search_name,
               brand = excluded.brand,
               quantity = excluded.quantity,
               group_name = excluded.group_name,
               basis = excluded.basis,
               food_state = excluded.food_state,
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
            let food_state = infer_food_state(&candidate.name, "", "openfoodfacts");
            upsert.execute(params![
                candidate.source_id,
                candidate.name,
                search_name,
                candidate.brand,
                candidate.quantity,
                candidate.basis,
                food_state,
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
               source TEXT NOT NULL CHECK (source IN ('ciqual', 'openfoodfacts', 'custom')),
               source_id TEXT NOT NULL,
               name TEXT NOT NULL,
               search_name TEXT NOT NULL,
               brand TEXT NOT NULL DEFAULT '',
               quantity TEXT NOT NULL DEFAULT '',
               group_name TEXT NOT NULL DEFAULT '',
               basis TEXT NOT NULL DEFAULT 'g' CHECK (basis IN ('g', 'ml')),
               food_state TEXT NOT NULL DEFAULT 'unknown' CHECK (food_state IN ('raw', 'cooked', 'ready', 'unknown')),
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
            products: vec![crate::models::ShoppingProduct {
                id: 1,
                name: "Savon".to_string(),
                category: "hygiene".to_string(),
                description: String::new(),
                nutrition_id: Some(1),
                ..crate::models::ShoppingProduct::default()
            }],
            ..ShoppingState::default()
        };
        assert!(validate_product_links(&conn, &shopping).is_err());
    }

    #[test]
    fn refuse_une_reference_nutritionnelle_inconnue() {
        let conn = memory_connection();
        let shopping = ShoppingState {
            products: vec![crate::models::ShoppingProduct {
                id: 1,
                name: "Pâtes".to_string(),
                category: "food".to_string(),
                description: String::new(),
                nutrition_id: Some(999),
                ..crate::models::ShoppingProduct::default()
            }],
            ..ShoppingState::default()
        };
        assert!(validate_product_links(&conn, &shopping).is_err());
    }

    #[test]
    fn classe_l_etat_alimentaire_et_propose_les_variantes_d_oeuf() {
        let mut conn = memory_connection();
        seed_ciqual(&mut conn).unwrap();
        let lait = search(&conn, "lait").unwrap();
        assert!(!lait.is_empty());
        assert!(
            lait[0].name.to_lowercase().starts_with("lait ")
                || lait[0].name.to_lowercase().starts_with("lait,"),
            "premier résultat pour lait inattendu : {}",
            lait[0].name
        );

        let egg_raw = search_filtered(&conn, "oeuf cru", Some("raw"), Some("ciqual"))
            .unwrap()
            .into_iter()
            .find(|entry| entry.source_id == "22000")
            .expect("Oeuf cru introuvable");
        assert_eq!(egg_raw.food_state, "raw");

        let egg_variants = variants(&conn, egg_raw.id).unwrap();
        assert!(egg_variants.iter().any(|entry| entry.source_id == "22010")); // Oeuf dur
        assert!(egg_variants.iter().any(|entry| entry.source_id == "22014")); // Oeuf à la coque
        assert!(egg_variants.iter().any(|entry| entry.source_id == "22011")); // Oeuf poché
    }

    #[test]
    fn cree_modifie_et_supprime_une_fiche_personnalisee() {
        let mut conn = memory_connection();
        let created = save_custom(
            &mut conn,
            CustomNutritionInput {
                id: None,
                name: "Pain complet boulangerie".to_string(),
                brand: "Maison".to_string(),
                quantity: "400 g".to_string(),
                group_name: "Pains".to_string(),
                basis: "g".to_string(),
                food_state: "ready".to_string(),
                energy_kcal: Some(250.0),
                water_g: None,
                protein_g: Some(9.5),
                carbohydrate_g: Some(46.0),
                fat_g: Some(2.0),
                sugars_g: Some(2.5),
                fiber_g: Some(7.0),
                salt_g: Some(1.1),
                sodium_mg: None,
                calcium_mg: None,
                iron_mg: None,
                magnesium_mg: None,
                potassium_mg: None,
                vitamin_c_mg: None,
                vitamin_e_mg: None,
                vitamin_d_ug: None,
            },
        )
        .unwrap();
        assert_eq!(created.source, "custom");
        assert_eq!(created.food_state, "ready");
        assert_eq!(created.sodium_mg, Some(440.0));

        let updated = save_custom(
            &mut conn,
            CustomNutritionInput {
                id: Some(created.id),
                name: "Pain complet bio".to_string(),
                brand: "Maison".to_string(),
                quantity: "400 g".to_string(),
                group_name: "Pains".to_string(),
                basis: "g".to_string(),
                food_state: "ready".to_string(),
                energy_kcal: Some(245.0),
                water_g: None,
                protein_g: Some(10.0),
                carbohydrate_g: Some(44.0),
                fat_g: Some(2.2),
                sugars_g: None,
                fiber_g: Some(8.0),
                salt_g: Some(1.0),
                sodium_mg: None,
                calcium_mg: None,
                iron_mg: None,
                magnesium_mg: None,
                potassium_mg: None,
                vitamin_c_mg: None,
                vitamin_e_mg: None,
                vitamin_d_ug: None,
            },
        )
        .unwrap();
        assert_eq!(updated.id, created.id);
        assert_eq!(updated.name, "Pain complet bio");

        delete_custom(&mut conn, created.id, &ShoppingState::default()).unwrap();
        assert!(get_entry(&conn, created.id).unwrap().is_none());
    }
}
