use super::demo::demo_shopping_state;
use super::finance::{
    apply_side_effects, compute_credit_principal, insert_transaction, load_settings,
    reconcile_recurrence_occurrences, transaction_from_input, validate_finite_non_negative,
    validate_transaction,
};
use super::{refresh_current_snapshot, validate_date, validate_month};
use crate::models::*;
use anyhow::{bail, Context, Result};
use chrono::{Datelike, NaiveDate, Weekday};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, HashSet};

struct LegacyShoppingProduct {
    unit: String,
    unit_plural: String,
    net_quantity: Option<f64>,
    net_unit: Option<String>,
}

fn value_string(map: &serde_json::Map<String, serde_json::Value>, key: &str) -> String {
    map.get(key)
        .and_then(serde_json::Value::as_str)
        .unwrap_or("")
        .to_string()
}

fn set_json_string(
    map: &mut serde_json::Map<String, serde_json::Value>,
    key: &str,
    fallback: String,
) {
    let missing = map
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(|value| value.trim().is_empty())
        .unwrap_or(true);
    if missing {
        map.insert(key.to_string(), serde_json::Value::String(fallback));
    }
}

fn set_json_net_quantity(
    map: &mut serde_json::Map<String, serde_json::Value>,
    fallback: Option<f64>,
) {
    let valid = map
        .get("netQuantity")
        .and_then(serde_json::Value::as_f64)
        .map(|value| value.is_finite() && value > 0.0)
        .unwrap_or(false);
    if !valid {
        let value = fallback
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(1.0);
        map.insert("netQuantity".to_string(), serde_json::Value::from(value));
    }
}

fn legacy_net_unit(info: &LegacyShoppingProduct) -> String {
    info.net_unit
        .clone()
        .filter(|unit| !unit.trim().is_empty())
        .unwrap_or_else(|| info.unit.clone())
}

pub(crate) fn migrate_shopping_payload(payload: &str) -> Result<ShoppingState> {
    let mut value: serde_json::Value =
        serde_json::from_str(payload).context("lecture des données Shopping impossible")?;
    let mut legacy: BTreeMap<i64, LegacyShoppingProduct> = BTreeMap::new();

    if let Some(products) = value
        .get_mut("products")
        .and_then(serde_json::Value::as_array_mut)
    {
        for product in products.iter_mut() {
            let Some(map) = product.as_object_mut() else {
                continue;
            };
            let id = map
                .get("id")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            if id > 0 && map.contains_key("unit") {
                legacy.insert(
                    id,
                    LegacyShoppingProduct {
                        unit: value_string(map, "unit"),
                        unit_plural: value_string(map, "unitPlural"),
                        net_quantity: map.get("netQuantity").and_then(serde_json::Value::as_f64),
                        net_unit: map
                            .get("netUnit")
                            .and_then(serde_json::Value::as_str)
                            .map(str::to_string),
                    },
                );
            }
            if !map.contains_key("description") {
                map.insert(
                    "description".to_string(),
                    serde_json::Value::String(String::new()),
                );
            }
            map.remove("unit");
            map.remove("unitPlural");
            map.remove("netQuantity");
            map.remove("netUnit");
        }
    }

    if let Some(lots) = value
        .get_mut("lots")
        .and_then(serde_json::Value::as_array_mut)
    {
        for lot in lots.iter_mut() {
            let Some(map) = lot.as_object_mut() else {
                continue;
            };
            let product_id = map
                .get("productId")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            let info = legacy.get(&product_id);
            if !map.contains_key("brand") {
                map.insert(
                    "brand".to_string(),
                    serde_json::Value::String(String::new()),
                );
            }
            let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
            set_json_string(map, "unit", unit.clone());
            let plural = info
                .map(|entry| entry.unit_plural.clone())
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| unit.clone());
            set_json_string(map, "unitPlural", plural);
            set_json_net_quantity(map, info.and_then(|entry| entry.net_quantity));
            let net_unit = info.map(legacy_net_unit).unwrap_or_default();
            set_json_string(map, "netUnit", net_unit);
        }
    }

    if let Some(recipes) = value
        .get_mut("recipes")
        .and_then(serde_json::Value::as_array_mut)
    {
        for recipe in recipes.iter_mut() {
            let Some(ingredients) = recipe
                .get_mut("ingredients")
                .and_then(serde_json::Value::as_array_mut)
            else {
                continue;
            };
            for ingredient in ingredients.iter_mut() {
                let Some(map) = ingredient.as_object_mut() else {
                    continue;
                };
                let product_id = map
                    .get("productId")
                    .and_then(serde_json::Value::as_i64)
                    .unwrap_or(0);
                let info = legacy.get(&product_id);
                let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
                set_json_string(map, "unit", unit.clone());
                let Some(info) = info else {
                    continue;
                };
                let net_quantity = info
                    .net_quantity
                    .filter(|value| value.is_finite() && *value > 0.0);
                let net_unit = legacy_net_unit(info);
                if let Some(net_quantity) = net_quantity {
                    if !net_unit.trim().is_empty() {
                        let quantity = map
                            .get("quantity")
                            .and_then(serde_json::Value::as_f64)
                            .unwrap_or(0.0);
                        map.insert(
                            "quantity".to_string(),
                            serde_json::Value::from(quantity * net_quantity),
                        );
                        map.insert("unit".to_string(), serde_json::Value::String(net_unit));
                    }
                }
            }
        }
    }

    if let Some(orders) = value
        .get_mut("orders")
        .and_then(serde_json::Value::as_array_mut)
    {
        for order in orders.iter_mut() {
            let Some(lines) = order
                .get_mut("lines")
                .and_then(serde_json::Value::as_array_mut)
            else {
                continue;
            };
            for line in lines.iter_mut() {
                let Some(map) = line.as_object_mut() else {
                    continue;
                };
                let product_id = map
                    .get("productId")
                    .and_then(serde_json::Value::as_i64)
                    .unwrap_or(0);
                let info = legacy.get(&product_id);
                if !map.contains_key("brand") {
                    map.insert(
                        "brand".to_string(),
                        serde_json::Value::String(String::new()),
                    );
                }
                let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
                set_json_string(map, "unit", unit.clone());
                let plural = info
                    .map(|entry| entry.unit_plural.clone())
                    .filter(|value| !value.trim().is_empty())
                    .unwrap_or_else(|| unit.clone());
                set_json_string(map, "unitPlural", plural);
                set_json_net_quantity(map, info.and_then(|entry| entry.net_quantity));
                let net_unit = info.map(legacy_net_unit).unwrap_or_default();
                set_json_string(map, "netUnit", net_unit);
            }
        }
    }

    if let Some(overrides) = value
        .get_mut("planOverrides")
        .and_then(serde_json::Value::as_array_mut)
    {
        for plan_override in overrides.iter_mut() {
            let Some(map) = plan_override.as_object_mut() else {
                continue;
            };
            let product_id = map
                .get("productId")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            let Some(info) = legacy.get(&product_id) else {
                continue;
            };
            let Some(net_quantity) = info
                .net_quantity
                .filter(|value| value.is_finite() && *value > 0.0)
            else {
                continue;
            };
            if legacy_net_unit(info).trim().is_empty() {
                continue;
            }
            if let Some(quantity) = map.get("quantity").and_then(serde_json::Value::as_f64) {
                map.insert(
                    "quantity".to_string(),
                    serde_json::Value::from(quantity * net_quantity),
                );
            }
        }
    }

    let mut state: ShoppingState =
        serde_json::from_value(value).context("lecture des données Shopping impossible")?;
    if state.menu_people.is_empty() {
        state.menu_people = default_menu_people();
    }
    if let Some(legacy_goals) = &state.nutrition_goals {
        if let Some(default_person) = state
            .menu_people
            .iter_mut()
            .find(|person| person.id == DEFAULT_MENU_PERSON_ID)
        {
            if default_person.nutrition_goals.is_none() {
                default_person.nutrition_goals = Some(legacy_goals.clone());
            }
        }
    }
    for slot in &mut state.menu_slots {
        if slot.person_id.trim().is_empty() {
            slot.person_id = DEFAULT_MENU_PERSON_ID.to_string();
        }
    }
    for event in &mut state.stock_events {
        if let Some(menu) = &mut event.menu {
            if menu.person_id.trim().is_empty() {
                menu.person_id = DEFAULT_MENU_PERSON_ID.to_string();
            }
        }
    }
    Ok(state)
}

pub fn query_shopping(conn: &Connection) -> Result<ShoppingState> {
    let payload: Option<String> = conn
        .query_row(
            "SELECT payload FROM shopping_state WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    match payload {
        Some(payload) => migrate_shopping_payload(&payload),
        None => Ok(ShoppingState::default()),
    }
}

fn unit_family(unit: &str) -> (&'static str, String) {
    let clean = unit.trim().to_lowercase();
    match clean.as_str() {
        "mg" | "g" | "kg" => ("mass", clean),
        "ml" | "cl" | "dl" | "l" => ("volume", clean),
        "pièce" | "piece" | "pièces" | "pieces" | "pce" => ("count", "pièce".to_string()),
        _ => ("other", clean),
    }
}

fn units_compatible(left: &str, right: &str, product: Option<&ShoppingProduct>) -> bool {
    let (lf, ln) = unit_family(left);
    let (rf, rn) = unit_family(right);
    if ln == rn {
        return true;
    }
    if lf == rf && matches!(lf, "mass" | "volume" | "count") {
        return true;
    }
    let has_unit_weight = product
        .and_then(|p| p.unit_weight_g)
        .is_some_and(|w| w.is_finite() && w > 0.0);
    let has_density = product
        .and_then(|p| p.density_g_per_ml)
        .is_some_and(|d| d.is_finite() && d > 0.0);
    if ((lf == "count" && rf == "mass") || (lf == "mass" && rf == "count")) && has_unit_weight {
        return true;
    }
    if ((lf == "mass" && rf == "volume") || (lf == "volume" && rf == "mass")) && has_density {
        return true;
    }
    if ((lf == "count" && rf == "volume") || (lf == "volume" && rf == "count"))
        && has_unit_weight
        && has_density
    {
        return true;
    }
    false
}

fn validate_cooking_fields(
    cooking_method: Option<&str>,
    weight_basis: Option<&str>,
    yield_factor: Option<f64>,
) -> Result<()> {
    if let Some(method) = cooking_method {
        if !matches!(
            method,
            "raw"
                | "boiled"
                | "steamed"
                | "pan"
                | "oven"
                | "fried"
                | "hard_boiled"
                | "soft_boiled"
                | "poached"
                | "scrambled"
        ) {
            bail!("Mode de cuisson inconnu : {method}");
        }
    }
    if let Some(basis) = weight_basis {
        if !matches!(basis, "raw" | "cooked") {
            bail!("Base de pesée invalide : {basis}");
        }
    }
    if let Some(factor) = yield_factor {
        if !factor.is_finite() || factor <= 0.0 || factor > 10.0 {
            bail!("Le facteur de rendement de cuisson doit être compris entre 0 et 10.");
        }
    }
    Ok(())
}

pub(crate) fn validate_shopping(shopping: &ShoppingState) -> Result<()> {
    let mut category_ids = HashSet::new();
    let mut category_names = HashSet::new();
    for category in &shopping.category_configs {
        if category.id.trim().is_empty()
            || category.id != category.id.trim()
            || !category_ids.insert(category.id.clone())
        {
            bail!("Un identifiant de catégorie de produit est invalide ou en double.");
        }
        let name = category.name.trim();
        if name.is_empty() {
            bail!("Le nom d’une catégorie de produit est obligatoire.");
        }
        if !category_names.insert(name.to_lowercase()) {
            bail!("Deux catégories de produit portent le même nom.");
        }
    }
    if category_ids.is_empty() {
        bail!("Il faut au moins une catégorie de produit.");
    }

    let mut product_ids = HashSet::new();
    let mut product_names = HashSet::new();
    for product in &shopping.products {
        if product.id <= 0 || !product_ids.insert(product.id) {
            bail!("Un identifiant de produit est invalide ou en double.");
        }
        let name = product.name.trim();
        if name.is_empty() {
            bail!("Le nom d’un produit est obligatoire.");
        }
        if !product_names.insert(name.to_lowercase()) {
            bail!("Deux produits portent le même nom.");
        }
        if !category_ids.contains(&product.category) {
            bail!("Catégorie de produit inconnue.");
        }
        if let Some(weight) = product.unit_weight_g {
            if !weight.is_finite() || weight <= 0.0 {
                bail!("Le poids unitaire d’un produit doit être strictement positif.");
            }
        }
        if let Some(density) = product.density_g_per_ml {
            if !density.is_finite() || density <= 0.0 {
                bail!("La densité d’un produit doit être strictement positive.");
            }
        }
        if let Some(ratio) = product.edible_ratio {
            if !ratio.is_finite() || ratio <= 0.0 || ratio > 1.0 {
                bail!("La part comestible d’un produit doit être comprise entre 0 et 1.");
            }
        }
    }

    let product_by_id: BTreeMap<i64, &ShoppingProduct> = shopping
        .products
        .iter()
        .map(|product| (product.id, product))
        .collect();
    let mut lot_ids = HashSet::new();
    let mut lot_units: BTreeMap<i64, String> = BTreeMap::new();
    for lot in &shopping.lots {
        if lot.id <= 0 || !lot_ids.insert(lot.id) {
            bail!("Un identifiant de lot est invalide ou en double.");
        }
        if !product_by_id.contains_key(&lot.product_id) {
            bail!("Un lot référence un produit inconnu.");
        }
        if lot.store.trim().is_empty() {
            bail!("L’enseigne d’un lot est obligatoire.");
        }
        if lot.unit.trim().is_empty() || lot.unit_plural.trim().is_empty() {
            bail!("Le conditionnement d’un lot est obligatoire.");
        }
        if !lot.net_quantity.is_finite() || lot.net_quantity <= 0.0 {
            bail!("La contenance d’un conditionnement doit être positive.");
        }
        if lot.net_unit.trim().is_empty() {
            bail!("L’unité de contenance d’un lot est obligatoire.");
        }
        let net_unit = lot.net_unit.trim().to_lowercase();
        let product = product_by_id.get(&lot.product_id).copied();
        if let Some(existing) = lot_units.get(&lot.product_id) {
            if !units_compatible(existing, &net_unit, product) {
                bail!("Les lots d’un même produit doivent utiliser des unités compatibles.");
            }
        } else {
            lot_units.insert(lot.product_id, net_unit);
        }
        validate_finite_non_negative(lot.quantity, "La quantité d’un lot")?;
        validate_finite_non_negative(lot.unit_price, "Le prix unitaire d’un lot")?;
        if let Some(portion_qty) = lot.portion_quantity {
            if !portion_qty.is_finite() || portion_qty <= 0.0 {
                bail!("La quantité d’une portion d’un lot doit être strictement positive.");
            }
        }
        validate_date(&lot.purchase_date)?;
        if let Some(expiry) = &lot.expiry_date {
            validate_date(expiry)?;
        }
    }
    let lot_by_id: BTreeMap<i64, &ShoppingLot> =
        shopping.lots.iter().map(|lot| (lot.id, lot)).collect();

    let mut recipe_ids = HashSet::new();
    let mut recipe_names = HashSet::new();
    let mut recipe_units: BTreeMap<i64, String> = BTreeMap::new();
    for recipe in &shopping.recipes {
        if recipe.id <= 0 || !recipe_ids.insert(recipe.id) {
            bail!("Un identifiant de recette est invalide ou en double.");
        }
        let name = recipe.name.trim();
        if name.is_empty() {
            bail!("Le nom d’une recette est obligatoire.");
        }
        if !recipe_names.insert(name.to_lowercase()) {
            bail!("Deux recettes portent le même nom.");
        }
        if !matches!(recipe.kind.as_str(), "plat" | "dessert") {
            bail!("Type de recette inconnu.");
        }
        if !recipe.servings.is_finite() || recipe.servings < 1.0 {
            bail!("Une recette doit prévoir au moins une portion.");
        }
        if recipe.version < 1 {
            bail!("La version d’une recette doit être supérieure ou égale à 1.");
        }
        let mut archived_versions = HashSet::new();
        for archived in &recipe.versions {
            if archived.version < 1
                || archived.version >= recipe.version
                || !archived_versions.insert(archived.version)
            {
                bail!("Une version archivée de recette est invalide ou en double.");
            }
            if archived.name.trim().is_empty() {
                bail!("Le nom d’une version archivée de recette est obligatoire.");
            }
            if !matches!(archived.kind.as_str(), "plat" | "dessert") {
                bail!("Type inconnu dans une version archivée de recette.");
            }
            if !archived.servings.is_finite() || archived.servings < 1.0 {
                bail!("Une version archivée de recette doit prévoir au moins une portion.");
            }
            if archived.ingredients.is_empty() {
                bail!("Une version archivée de recette doit contenir au moins un ingrédient.");
            }
            for ingredient in &archived.ingredients {
                if !ingredient.quantity.is_finite() || ingredient.quantity <= 0.0 {
                    bail!("La quantité d’un ingrédient archivé doit être positive.");
                }
                if ingredient.unit.trim().is_empty() {
                    bail!("L’unité d’un ingrédient archivé est obligatoire.");
                }
                validate_cooking_fields(
                    ingredient.cooking_method.as_deref(),
                    ingredient.weight_basis.as_deref(),
                    ingredient.yield_factor,
                )?;
            }
        }
        if recipe.ingredients.is_empty() {
            bail!("Une recette doit contenir au moins un ingrédient.");
        }
        let mut ingredient_products = HashSet::new();
        for ingredient in &recipe.ingredients {
            let Some(product) = product_by_id.get(&ingredient.product_id) else {
                bail!("Un ingrédient de recette référence un produit inconnu.");
            };
            if !shopping.category_used_in_recipes(&product.category) {
                bail!("Les ingrédients d’une recette doivent appartenir à une catégorie autorisée dans les recettes.");
            }
            if !ingredient_products.insert(ingredient.product_id) {
                bail!("Un ingrédient est présent deux fois dans une recette.");
            }
            if !ingredient.quantity.is_finite() || ingredient.quantity <= 0.0 {
                bail!("La quantité d’un ingrédient doit être positive.");
            }
            let unit = ingredient.unit.trim().to_lowercase();
            if unit.is_empty() {
                bail!("L’unité d’un ingrédient est obligatoire.");
            }
            validate_cooking_fields(
                ingredient.cooking_method.as_deref(),
                ingredient.weight_basis.as_deref(),
                ingredient.yield_factor,
            )?;
            if let Some(existing) = recipe_units.get(&ingredient.product_id) {
                if !units_compatible(existing, &unit, Some(*product)) {
                    bail!("Un même ingrédient doit utiliser des unités compatibles.");
                }
            } else {
                recipe_units.insert(ingredient.product_id, unit);
            }
        }
    }
    for (product_id, unit) in &recipe_units {
        if let Some(lot_unit) = lot_units.get(product_id) {
            let product = product_by_id.get(product_id).copied();
            if !units_compatible(lot_unit, unit, product) {
                bail!(
                    "L’unité d’un ingrédient doit être compatible avec l’unité des lots du produit."
                );
            }
        }
    }
    let recipe_servings: BTreeMap<i64, f64> = shopping
        .recipes
        .iter()
        .map(|recipe| (recipe.id, recipe.servings))
        .collect();
    let recipe_by_id: BTreeMap<i64, &Recipe> = shopping
        .recipes
        .iter()
        .map(|recipe| (recipe.id, recipe))
        .collect();

    if shopping.menu_people.is_empty() {
        bail!("Il faut au moins une personne pour les menus.");
    }
    let mut person_ids = HashSet::new();
    let mut person_names = HashSet::new();
    for person in &shopping.menu_people {
        if person.id.trim().is_empty()
            || person.id != person.id.trim()
            || !person_ids.insert(person.id.clone())
        {
            bail!("Un identifiant de personne de menu est invalide ou en double.");
        }
        let name = person.name.trim();
        if name.is_empty() {
            bail!("Le nom d’une personne de menu est obligatoire.");
        }
        if !person_names.insert(name.to_lowercase()) {
            bail!("Deux personnes de menu portent le même nom.");
        }
        if person.color.trim().is_empty() {
            bail!("La couleur d’une personne de menu est obligatoire.");
        }
        if let Some(goals) = &person.nutrition_goals {
            validate_nutrition_goals(goals)?;
        }
    }

    let mut menu_keys = HashSet::new();
    for slot in &shopping.menu_slots {
        let person_id = slot.effective_person_id();
        if !person_ids.contains(person_id) {
            bail!("Un menu référence une personne inconnue.");
        }
        let week_start = NaiveDate::parse_from_str(&slot.week_start, "%Y-%m-%d")
            .map_err(|_| anyhow::anyhow!("Date de semaine invalide : {}", slot.week_start))?;
        if week_start.weekday() != Weekday::Mon {
            bail!("Une semaine de menus doit commencer un lundi.");
        }
        if !(0..=6).contains(&slot.day_index) {
            bail!("Jour de menu invalide.");
        }
        if !matches!(
            slot.meal.as_str(),
            "breakfast" | "lunch" | "snack" | "dinner"
        ) {
            bail!("Repas de menu inconnu.");
        }
        if !matches!(slot.status.as_str(), "planned" | "done" | "skipped") {
            bail!("Statut de menu inconnu.");
        }
        if slot.items.is_empty() {
            if !recipe_ids.contains(&slot.recipe_id) {
                bail!("Un menu référence une recette inconnue.");
            }
            if let Some(planned) = slot.planned_portions {
                if !planned.is_finite() || planned <= 0.0 {
                    bail!("Le nombre de portions prévues doit être positif.");
                }
            }
            if let Some(recipe) = recipe_by_id.get(&slot.recipe_id) {
                for ingredient in &recipe.ingredients {
                    let Some(product) = product_by_id.get(&ingredient.product_id) else {
                        continue;
                    };
                    if !shopping.category_used_in_menus(&product.category) {
                        bail!("Un menu utilise une recette avec un produit d’une catégorie non autorisée dans les menus.");
                    }
                }
            }
            match slot.status.as_str() {
                "done" => {
                    let Some(consumed_at) = &slot.consumed_at else {
                        bail!("Un repas validé doit porter une date de consommation.");
                    };
                    validate_date(consumed_at)?;
                    let Some(portions) = slot.portions else {
                        bail!("Un repas validé doit préciser ses portions.");
                    };
                    if !portions.is_finite() || portions <= 0.0 {
                        bail!("Le nombre de portions d’un repas validé doit être positif.");
                    }
                    if let Some(cost) = slot.frozen_cost_per_portion {
                        validate_finite_non_negative(cost, "Le coût figé par portion")?;
                    }
                    let resolved_servings = if let Some(recipe) = recipe_by_id.get(&slot.recipe_id)
                    {
                        if let Some(ver) = slot.recipe_version {
                            if ver == recipe.version {
                                Some(recipe.servings)
                            } else if let Some(archived) =
                                recipe.versions.iter().find(|item| item.version == ver)
                            {
                                Some(archived.servings)
                            } else {
                                bail!("Un menu référence une version de recette inconnue.");
                            }
                        } else {
                            Some(recipe.servings)
                        }
                    } else {
                        recipe_servings.get(&slot.recipe_id).copied()
                    };
                    if let Some(servings) = resolved_servings {
                        if portions > servings + 1e-9 {
                            bail!("Un repas ne peut pas dépasser les portions de sa recette.");
                        }
                    }
                }
                _ => {
                    if slot.consumed_at.is_some() || slot.portions.is_some() {
                        bail!("Un repas non validé ne doit pas porter de consommation.");
                    }
                    if slot.recipe_version.is_some() || slot.frozen_cost_per_portion.is_some() {
                        bail!("Un repas non validé ne doit pas figer de version ni de prix.");
                    }
                }
            }
        } else {
            let mut item_ids = HashSet::new();
            for item in &slot.items {
                if item.id <= 0 || !item_ids.insert(item.id) {
                    bail!("Un identifiant d’élément de menu est invalide ou en double.");
                }
                match item.kind.as_str() {
                    "recipe" => {
                        let Some(recipe_id) = item.recipe_id else {
                            bail!("Un élément recette de menu doit référencer une recette.");
                        };
                        if !recipe_ids.contains(&recipe_id) {
                            bail!("Un menu référence une recette inconnue.");
                        }
                        if let Some(recipe) = recipe_by_id.get(&recipe_id) {
                            for ingredient in &recipe.ingredients {
                                let Some(product) = product_by_id.get(&ingredient.product_id)
                                else {
                                    continue;
                                };
                                if !shopping.category_used_in_menus(&product.category) {
                                    bail!("Un menu utilise une recette avec un produit d’une catégorie non autorisée dans les menus.");
                                }
                            }
                        }
                        if let Some(planned) = item.planned_portions {
                            if !planned.is_finite() || planned <= 0.0 {
                                bail!("Le nombre de portions prévues doit être positif.");
                            }
                        }
                        if let Some(consumed) = item.consumed_portions {
                            if !consumed.is_finite() || consumed <= 0.0 {
                                bail!("Le nombre de portions consommées doit être positif.");
                            }
                        }
                    }
                    "product" => {
                        let Some(product_id) = item.product_id else {
                            bail!("Un produit direct de menu doit référencer un produit.");
                        };
                        let Some(product) = product_by_id.get(&product_id) else {
                            bail!("Un menu référence un produit inconnu.");
                        };
                        if !shopping.category_used_in_menus(&product.category) {
                            bail!("Un menu utilise un produit d’une catégorie non autorisée dans les menus.");
                        }
                        let Some(qty) = item.quantity else {
                            bail!("Un produit direct de menu doit avoir une quantité positive.");
                        };
                        if !qty.is_finite() || qty <= 0.0 {
                            bail!("La quantité d’un produit direct de menu doit être positive.");
                        }
                        let unit = item.unit.as_deref().unwrap_or("").trim();
                        if unit.is_empty() {
                            bail!("L’unité d’un produit direct de menu est obligatoire.");
                        }
                        if let Some(lot_unit) = lot_units.get(&product_id) {
                            if !units_compatible(lot_unit, unit, Some(*product)) {
                                bail!("L’unité d’un produit direct de menu doit être compatible avec le stock.");
                            }
                        }
                        validate_cooking_fields(
                            item.cooking_method.as_deref(),
                            item.weight_basis.as_deref(),
                            item.yield_factor,
                        )?;
                    }
                    _ => bail!("Type d’élément de menu inconnu."),
                }
            }
            match slot.status.as_str() {
                "done" => {
                    let Some(consumed_at) = &slot.consumed_at else {
                        bail!("Un repas validé doit porter une date de consommation.");
                    };
                    validate_date(consumed_at)?;
                    if let Some(cost) = slot.frozen_cost_per_portion {
                        validate_finite_non_negative(cost, "Le coût figé par portion")?;
                    }
                    for item in &slot.items {
                        if let Some(cost) = item.frozen_cost_per_portion {
                            validate_finite_non_negative(cost, "Le coût figé par portion")?;
                        }
                        if let Some(cost) = item.frozen_cost {
                            validate_finite_non_negative(cost, "Le coût figé d’un élément")?;
                        }
                        if item.kind == "recipe" {
                            if let (Some(recipe_id), Some(ver)) =
                                (item.recipe_id, item.recipe_version)
                            {
                                if let Some(recipe) = recipe_by_id.get(&recipe_id) {
                                    let exists = ver == recipe.version
                                        || recipe.versions.iter().any(|old| old.version == ver);
                                    if !exists {
                                        bail!("Un menu référence une version de recette inconnue.");
                                    }
                                }
                            }
                        }
                    }
                }
                _ => {
                    if slot.consumed_at.is_some() {
                        bail!("Un repas non validé ne doit pas porter de consommation.");
                    }
                    if slot.recipe_version.is_some() || slot.frozen_cost_per_portion.is_some() {
                        bail!("Un repas non validé ne doit pas figer de version ni de prix.");
                    }
                    if slot.items.iter().any(|item| {
                        item.recipe_version.is_some()
                            || item.frozen_cost_per_portion.is_some()
                            || item.frozen_cost.is_some()
                    }) {
                        bail!("Un repas non validé ne doit pas figer de version ni de prix.");
                    }
                }
            }
        }
        if !menu_keys.insert((
            person_id.to_string(),
            slot.week_start.clone(),
            slot.day_index,
            slot.meal.clone(),
        )) {
            bail!("Un menu contient deux plats sur le même créneau.");
        }
    }

    validate_stock_events(shopping, &product_by_id, &lot_by_id)?;

    if let Some(goals) = &shopping.nutrition_goals {
        validate_nutrition_goals(goals)?;
    }

    validate_finite_non_negative(shopping.monthly_budget, "Le budget courses")?;
    let mut override_keys = HashSet::new();
    for plan_override in &shopping.plan_overrides {
        validate_month(&plan_override.month)?;
        if !product_by_id.contains_key(&plan_override.product_id) {
            bail!("Une adaptation du plan référence un produit inconnu.");
        }
        if let Some(quantity) = plan_override.quantity {
            validate_finite_non_negative(quantity, "La quantité du plan")?;
        }
        if let Some(store) = &plan_override.store {
            if store.trim().is_empty() {
                bail!("L’enseigne d’une adaptation du plan est obligatoire.");
            }
        }
        if !override_keys.insert((plan_override.month.clone(), plan_override.product_id)) {
            bail!("Un produit est adapté deux fois pour le même mois.");
        }
    }

    let mut order_override_keys = HashSet::new();
    for order_override in &shopping.order_overrides {
        validate_date(&order_override.start_date)?;
        if !product_by_id.contains_key(&order_override.product_id) {
            bail!("Une adaptation du bon de commande référence un produit inconnu.");
        }
        if let Some(quantity) = order_override.quantity {
            validate_finite_non_negative(quantity, "La quantité du bon de commande")?;
        }
        if let Some(unit_price) = order_override.unit_price {
            validate_finite_non_negative(unit_price, "Le prix unitaire du bon de commande")?;
        }
        if let Some(store) = &order_override.store {
            if store.trim().is_empty() {
                bail!("L’enseigne d’une adaptation du bon de commande est obligatoire.");
            }
        }
        if !order_override_keys
            .insert((order_override.start_date.clone(), order_override.product_id))
        {
            bail!("Un produit est adapté deux fois pour le même bon de commande.");
        }
    }
    let mut order_discount_keys = HashSet::new();
    for discount in &shopping.order_discounts {
        validate_date(&discount.start_date)?;
        if discount.store.trim().is_empty() {
            bail!("L’enseigne d’une remise de bon de commande est obligatoire.");
        }
        validate_finite_non_negative(
            discount.amount,
            "Le montant d’une remise de bon de commande",
        )?;
        if !order_discount_keys.insert((
            discount.start_date.clone(),
            discount.store.trim().to_string(),
        )) {
            bail!("Une enseigne porte deux remises pour le même bon de commande.");
        }
    }
    let mut order_ids = HashSet::new();
    for order in &shopping.orders {
        if order.id <= 0 || !order_ids.insert(order.id) {
            bail!("Un identifiant de bon de commande est invalide ou en double.");
        }
        if !matches!(order.kind.as_str(), "purchase" | "return") {
            bail!("Type de bon de commande inconnu.");
        }
        validate_date(&order.start_date)?;
        validate_date(&order.created_at)?;
        if let Some(validated_at) = &order.validated_at {
            validate_date(validated_at)?;
        }
        let mut line_keys: HashSet<(i64, Option<i64>)> = HashSet::new();
        let is_return = order.kind == "return";
        for line in &order.lines {
            if !product_by_id.contains_key(&line.product_id) {
                bail!("Un bon de commande référence un produit inconnu.");
            }
            if let Some(lot_id) = line.lot_id {
                if !is_return {
                    bail!("Seul un bon de retour peut cibler un lot précis.");
                }
                if lot_id <= 0 {
                    bail!("L’identifiant de lot d’une ligne de retour est invalide.");
                }
                if order.validated_at.is_none() {
                    let Some(lot) = lot_by_id.get(&lot_id) else {
                        bail!("Le bon de retour référence un lot inconnu.");
                    };
                    if lot.product_id != line.product_id {
                        bail!("Le lot sélectionné ne correspond pas au produit de la ligne.");
                    }
                }
            }
            if line.unit.trim().is_empty() || line.unit_plural.trim().is_empty() {
                bail!("Le conditionnement d’une ligne de bon de commande est obligatoire.");
            }
            if !line.net_quantity.is_finite() || line.net_quantity <= 0.0 {
                bail!("La contenance d’une ligne de bon de commande doit être positive.");
            }
            if line.net_unit.trim().is_empty() {
                bail!("L’unité de contenance d’une ligne de bon de commande est obligatoire.");
            }
            if let Some(expected) = lot_units
                .get(&line.product_id)
                .or_else(|| recipe_units.get(&line.product_id))
            {
                let product = product_by_id.get(&line.product_id).copied();
                if !units_compatible(expected, &line.net_unit, product) {
                    bail!(
                        "L’unité de contenance d’une ligne de bon de commande doit être compatible avec le produit."
                    );
                }
            }
            let key = if is_return {
                (line.product_id, line.lot_id)
            } else {
                (line.product_id, None)
            };
            if !line_keys.insert(key) {
                if is_return && line.lot_id.is_some() {
                    bail!("Ce lot figure deux fois dans le même bon de retour.");
                }
                bail!("Un produit figure deux fois dans le même bon de commande.");
            }
            if !line.quantity.is_finite() || line.quantity <= 0.0 {
                bail!("La quantité d’une ligne de bon de commande doit être positive.");
            }
            if let Some(unit_price) = line.unit_price {
                validate_finite_non_negative(
                    unit_price,
                    "Le prix unitaire d’une ligne de bon de commande",
                )?;
            }
            if let Some(store) = &line.store {
                if store.trim().is_empty() {
                    bail!("L’enseigne d’une ligne de bon de commande est obligatoire.");
                }
            }
        }
        let mut discount_stores = HashSet::new();
        for discount in &order.discounts {
            if discount.store.trim().is_empty() {
                bail!("L’enseigne d’une remise de bon de commande est obligatoire.");
            }
            validate_finite_non_negative(
                discount.amount,
                "Le montant d’une remise de bon de commande",
            )?;
            if !discount_stores.insert(discount.store.trim().to_string()) {
                bail!("Une enseigne porte deux remises dans le même bon de commande.");
            }
        }
    }
    Ok(())
}

fn validate_stock_events(
    shopping: &ShoppingState,
    product_by_id: &BTreeMap<i64, &ShoppingProduct>,
    lot_by_id: &BTreeMap<i64, &ShoppingLot>,
) -> Result<()> {
    let mut event_ids = HashSet::new();
    for event in &shopping.stock_events {
        if event.id <= 0 || !event_ids.insert(event.id) {
            bail!("Un identifiant d’événement de stock est invalide ou en double.");
        }
        if !matches!(
            event.kind.as_str(),
            "purchase"
                | "return"
                | "menu"
                | "consumption"
                | "waste"
                | "inventory"
                | "zero"
                | "reversal"
        ) {
            bail!("Type d’événement de stock inconnu.");
        }
        validate_date(&event.date)?;
        if event.label.trim().is_empty() {
            bail!("Le libellé d’un événement de stock est obligatoire.");
        }
        if !product_by_id.contains_key(&event.product_id) {
            bail!("Un événement de stock référence un produit inconnu.");
        }
        if event.items.is_empty() {
            bail!("Un événement de stock doit contenir au moins une ligne.");
        }
        if let Some(order_id) = event.order_id {
            if order_id <= 0 {
                bail!("Un bon de commande référencé par un événement est invalide.");
            }
        }
        for item in &event.items {
            let Some(lot) = lot_by_id.get(&item.lot_id) else {
                bail!("Un événement de stock référence un lot inconnu.");
            };
            if lot.product_id != event.product_id {
                bail!("Un événement de stock mélange plusieurs produits.");
            }
            if !item.delta.is_finite() || item.delta.abs() <= 1e-12 {
                bail!("La variation d’un événement de stock doit être non nulle.");
            }
        }
        if event.kind == "menu" {
            let Some(menu) = &event.menu else {
                bail!("Un événement de menu doit référencer un créneau.");
            };
            validate_menu_reference(menu)?;
        } else if event.menu.is_some() {
            bail!("Seul un événement de menu peut référencer un créneau.");
        }
    }

    let event_by_id: BTreeMap<i64, &StockEvent> = shopping
        .stock_events
        .iter()
        .map(|event| (event.id, event))
        .collect();
    let mut reversed_ids = HashSet::new();
    for event in &shopping.stock_events {
        if event.kind == "reversal" {
            if event.reversed {
                bail!("Une annulation ne peut pas être annulée.");
            }
            let Some(target_id) = event.reverses_event_id else {
                bail!("Une annulation doit référencer l’événement annulé.");
            };
            let Some(target) = event_by_id.get(&target_id) else {
                bail!("Une annulation référence un événement inconnu.");
            };
            if target.kind == "reversal" {
                bail!("Une annulation ne peut pas annuler une annulation.");
            }
            if target.product_id != event.product_id {
                bail!("Une annulation doit porter sur le même produit.");
            }
            if !target.reversed {
                bail!("L’événement annulé doit être marqué comme annulé.");
            }
            if !reversed_ids.insert(target_id) {
                bail!("Un événement de stock est annulé deux fois.");
            }
            if event.items.len() != target.items.len() {
                bail!("Une annulation doit reprendre exactement les lignes de l’événement annulé.");
            }
            for item in &event.items {
                let Some(original) = target.items.iter().find(|line| line.lot_id == item.lot_id)
                else {
                    bail!("Une annulation référence un lot absent de l’événement annulé.");
                };
                if (original.delta + item.delta).abs() > 1e-9 {
                    bail!("Une annulation doit inverser exactement les variations annulées.");
                }
            }
        }
    }
    for event in &shopping.stock_events {
        if event.kind == "reversal" {
            continue;
        }
        if event.reverses_event_id.is_some() {
            bail!("Seule une annulation peut référencer un événement annulé.");
        }
        if event.reversed != reversed_ids.contains(&event.id) {
            bail!("L’état d’annulation d’un événement de stock est incohérent.");
        }
    }

    let mut deltas_by_lot: BTreeMap<i64, f64> = BTreeMap::new();
    for event in &shopping.stock_events {
        for item in &event.items {
            *deltas_by_lot.entry(item.lot_id).or_insert(0.0) += item.delta;
        }
    }
    for lot in &shopping.lots {
        let total = deltas_by_lot.get(&lot.id).copied().unwrap_or(0.0);
        if (total - lot.quantity).abs() > 1e-6 {
            bail!(
                "Le stock du lot {} ne correspond pas à l’historique de ses événements.",
                lot.id
            );
        }
    }
    Ok(())
}

fn validate_nutrition_goals(goals: &NutritionGoals) -> Result<()> {
    for (value, label) in [
        (goals.energy_kcal, "L’objectif d’énergie"),
        (goals.protein_g, "L’objectif de protéines"),
        (goals.carbohydrate_g, "L’objectif de glucides"),
        (goals.fat_g, "L’objectif de lipides"),
        (goals.fiber_g, "L’objectif de fibres"),
        (goals.salt_g, "L’objectif de sel"),
    ] {
        if let Some(v) = value {
            validate_finite_non_negative(v, label)?;
        }
    }
    if let Some(targets) = &goals.meal_targets {
        let mut ids = HashSet::new();
        for target in targets {
            let id = target.id.trim();
            if id.is_empty() {
                bail!("Chaque repas de la répartition doit avoir un identifiant valide.");
            }
            if !ids.insert(id.to_string()) {
                bail!("Identifiant de repas en double : {id}");
            }
            if target.label.trim().is_empty() {
                bail!("Chaque repas de la répartition doit avoir un nom.");
            }
            validate_finite_non_negative(target.pct, "Le pourcentage du repas")?;
            if target.pct > 100.0 {
                bail!("Le pourcentage d’un repas ne peut pas dépasser 100 %.");
            }
        }
    }
    Ok(())
}

fn validate_menu_reference(menu: &MenuSlotRef) -> Result<()> {
    let week_start = NaiveDate::parse_from_str(&menu.week_start, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date de semaine invalide : {}", menu.week_start))?;
    if week_start.weekday() != Weekday::Mon {
        bail!("Un événement de menu doit référencer une semaine commençant un lundi.");
    }
    if !(0..=6).contains(&menu.day_index) {
        bail!("Jour de menu invalide.");
    }
    if !matches!(
        menu.meal.as_str(),
        "breakfast" | "lunch" | "snack" | "dinner"
    ) {
        bail!("Repas de menu inconnu.");
    }
    if !menu.person_id.is_empty() && menu.person_id.trim().is_empty() {
        bail!("Personne de référence de menu invalide.");
    }
    Ok(())
}

pub(crate) fn write_shopping(conn: &Connection, shopping: &ShoppingState) -> Result<()> {
    let payload =
        serde_json::to_string(shopping).context("écriture des données Shopping impossible")?;
    conn.execute(
        "INSERT INTO shopping_state(id, payload) VALUES (1, ?1)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![payload],
    )
    .context("enregistrement des données Shopping impossible")?;
    Ok(())
}

pub fn save_shopping(conn: &mut Connection, shopping: ShoppingState) -> Result<()> {
    validate_shopping(&shopping)?;
    crate::nutrition::validate_product_links(conn, &shopping)?;
    let tx = conn.transaction()?;
    write_shopping(&tx, &shopping)?;
    tx.commit()?;
    Ok(())
}

/// Enregistre la validation d'un bon de commande et les opérations financières
/// qu'elle génère dans une seule transaction SQLite.
pub fn save_shopping_order(
    conn: &mut Connection,
    order_id: i64,
    shopping: ShoppingState,
    transactions: Vec<TransactionInput>,
) -> Result<()> {
    validate_shopping(&shopping)?;
    crate::nutrition::validate_product_links(conn, &shopping)?;

    let previous = query_shopping(conn)?;
    let previous_order = previous
        .orders
        .iter()
        .find(|order| order.id == order_id)
        .ok_or_else(|| anyhow::anyhow!("Le bon de commande est introuvable."))?;
    if previous_order.validated_at.is_some() {
        bail!("Ce bon de commande est déjà validé.");
    }
    let current_order = shopping
        .orders
        .iter()
        .find(|order| order.id == order_id)
        .ok_or_else(|| anyhow::anyhow!("Le bon de commande est introuvable."))?;
    if current_order.validated_at.is_none() {
        bail!("Le bon de commande n’est pas validé.");
    }

    let tx = conn.transaction()?;
    for input in transactions {
        if input.id.is_some() {
            bail!("Une opération issue d’un bon de commande ne peut pas être modifiée.");
        }
        validate_transaction(&tx, &input)?;
        let mut transaction = transaction_from_input(0, &input);
        if transaction.kind == "expense" {
            transaction.credit_principal =
                compute_credit_principal(&tx, transaction.credit_id, transaction.amount)?;
        }
        transaction.id = insert_transaction(&tx, &transaction)?;
        apply_side_effects(&tx, &transaction, 1.0)?;
    }
    write_shopping(&tx, &shopping)?;
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub(crate) fn seed_initial_stock_events(shopping: &mut ShoppingState) -> usize {
    let referenced: HashSet<i64> = shopping
        .stock_events
        .iter()
        .flat_map(|event| event.items.iter().map(|item| item.lot_id))
        .collect();
    let mut next_event_id = shopping
        .stock_events
        .iter()
        .map(|event| event.id)
        .max()
        .unwrap_or(0);
    let mut created = 0;
    for lot in &shopping.lots {
        if lot.quantity <= 1e-9 || referenced.contains(&lot.id) {
            continue;
        }
        next_event_id += 1;
        shopping.stock_events.push(StockEvent {
            id: next_event_id,
            date: lot.purchase_date.clone(),
            kind: "purchase".to_string(),
            label: "Achat".to_string(),
            product_id: lot.product_id,
            items: vec![StockEventItem {
                lot_id: lot.id,
                delta: lot.quantity,
            }],
            menu: None,
            order_id: None,
            reversed: false,
            reverses_event_id: None,
        });
        created += 1;
    }
    created
}

fn shopping_state_exists(conn: &Connection) -> Result<bool> {
    Ok(conn
        .query_row("SELECT 1 FROM shopping_state WHERE id = 1", [], |_| Ok(()))
        .optional()?
        .is_some())
}

pub(crate) fn ensure_shopping_state(conn: &mut Connection) -> Result<()> {
    if !shopping_state_exists(conn)? {
        let mut state = if load_settings(conn)?.demo {
            demo_shopping_state()
        } else {
            ShoppingState::default()
        };
        crate::nutrition::apply_demo_nutrition(conn, &mut state)?;
        validate_shopping(&state)?;
        let tx = conn.transaction()?;
        write_shopping(&tx, &state)?;
        tx.commit()?;
    }
    migrate_shopping_stock_events(conn)?;
    Ok(())
}

pub(crate) fn migrate_shopping_stock_events(conn: &mut Connection) -> Result<()> {
    let mut shopping = query_shopping(conn)?;
    if seed_initial_stock_events(&mut shopping) == 0 {
        return Ok(());
    }
    validate_shopping(&shopping)?;
    let tx = conn.transaction()?;
    write_shopping(&tx, &shopping)?;
    tx.commit()?;
    Ok(())
}
