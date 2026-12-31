use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub color: String,
    pub withholding: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub provider: String,
    pub balance: f64,
    pub initial_balance: f64,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credit {
    pub id: i64,
    pub name: String,
    pub lender: String,
    pub initial_amount: f64,
    pub remaining: f64,
    pub rate: f64,
    pub monthly_payment: f64,
    pub start_date: String,
    pub end_date: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Support {
    pub id: i64,
    pub envelope_id: i64,
    pub name: String,
    pub value: f64,
    pub color: String,
    pub is_cash: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub provider: String,
    pub contributions: f64,
    pub supports: Vec<Support>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transaction {
    pub id: i64,
    pub date: String,
    pub label: String,
    pub amount: f64,
    pub kind: String,
    pub category_id: Option<i64>,
    pub account_id: i64,
    pub to_account_id: Option<i64>,
    pub to_envelope_id: Option<i64>,
    pub credit_id: Option<i64>,
    pub credit_principal: Option<f64>,
    pub note: String,
    pub recurring: bool,
    pub recurrence_id: Option<i64>,
    pub import_source: Option<String>,
    pub import_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportTransactionInput {
    pub date: String,
    pub label: String,
    pub amount: f64,
    pub key: String,
    #[serde(default)]
    pub category_id: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportInput {
    pub account_id: i64,
    pub expense_category_id: i64,
    pub income_category_id: i64,
    pub source: String,
    #[serde(default)]
    pub keep_balance: bool,
    pub transactions: Vec<ImportTransactionInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recurrence {
    pub id: i64,
    pub label: String,
    pub amount: f64,
    pub kind: String,
    pub category_id: Option<i64>,
    pub account_id: i64,
    pub to_account_id: Option<i64>,
    pub to_envelope_id: Option<i64>,
    pub credit_id: Option<i64>,
    pub note: String,
    pub frequency: String,
    pub next_date: String,
    pub end_date: Option<String>,
    pub active: bool,
    pub fixed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetRow {
    pub month: String,
    pub category_id: i64,
    pub amount: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthPlan {
    pub month: String,
    pub expected_income: f64,
    pub fixed_included: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthGoal {
    pub month: String,
    pub savings: Option<f64>,
    pub investment: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub month: String,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub demo: bool,
    pub profile_name: String,
    pub default_account_id: Option<i64>,
    pub emergency_savings_months: i64,
    pub emergency_savings_rate: f64,
    pub investment_rate: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingProduct {
    pub id: i64,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub nutrition_id: Option<i64>,
    /// Poids net comestible d’une pièce en grammes (ex. 55 g pour un œuf).
    #[serde(default)]
    pub unit_weight_g: Option<f64>,
    /// Masse volumique en g/ml (ex. 0,92 pour l’huile, 1,03 pour le lait).
    #[serde(default)]
    pub density_g_per_ml: Option<f64>,
    /// Part comestible dans (0, 1] lorsque l’ingrédient est pesé brut (ex. 0,70 pour un avocat).
    #[serde(default)]
    pub edible_ratio: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NutritionEntry {
    pub id: i64,
    pub source: String,
    pub source_id: String,
    pub name: String,
    pub brand: String,
    pub quantity: String,
    pub group_name: String,
    pub basis: String,
    #[serde(default = "default_food_state")]
    pub food_state: String,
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
    pub fetched_at: Option<String>,
}

fn default_food_state() -> String {
    "unknown".to_string()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomNutritionInput {
    #[serde(default)]
    pub id: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub quantity: String,
    #[serde(default)]
    pub group_name: String,
    pub basis: String,
    #[serde(default = "default_food_state")]
    pub food_state: String,
    #[serde(default)]
    pub energy_kcal: Option<f64>,
    #[serde(default)]
    pub water_g: Option<f64>,
    #[serde(default)]
    pub protein_g: Option<f64>,
    #[serde(default)]
    pub carbohydrate_g: Option<f64>,
    #[serde(default)]
    pub fat_g: Option<f64>,
    #[serde(default)]
    pub sugars_g: Option<f64>,
    #[serde(default)]
    pub fiber_g: Option<f64>,
    #[serde(default)]
    pub salt_g: Option<f64>,
    #[serde(default)]
    pub sodium_mg: Option<f64>,
    #[serde(default)]
    pub calcium_mg: Option<f64>,
    #[serde(default)]
    pub iron_mg: Option<f64>,
    #[serde(default)]
    pub magnesium_mg: Option<f64>,
    #[serde(default)]
    pub potassium_mg: Option<f64>,
    #[serde(default)]
    pub vitamin_c_mg: Option<f64>,
    #[serde(default)]
    pub vitamin_e_mg: Option<f64>,
    #[serde(default)]
    pub vitamin_d_ug: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingLot {
    pub id: i64,
    pub product_id: i64,
    pub store: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub unit_plural: String,
    pub quantity: f64,
    #[serde(default = "default_net_quantity")]
    pub net_quantity: f64,
    #[serde(default)]
    pub net_unit: String,
    pub unit_price: f64,
    pub purchase_date: String,
    #[serde(default)]
    pub expiry_date: Option<String>,
    /// Surcharge nutritionnelle spécifique au lot (marque/gamme), prioritaire sur le produit.
    #[serde(default)]
    pub nutrition_id: Option<i64>,
    /// Quantité correspondant à une portion dans `net_unit` (facultatif).
    #[serde(default)]
    pub portion_quantity: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeIngredient {
    pub product_id: i64,
    pub quantity: f64,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub cooking_method: Option<String>,
    #[serde(default)]
    pub weight_basis: Option<String>,
    #[serde(default)]
    pub yield_factor: Option<f64>,
    #[serde(default)]
    pub nutrition_id: Option<i64>,
}

fn default_recipe_version() -> i64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeVersion {
    pub version: i64,
    #[serde(default)]
    pub created_at: String,
    pub name: String,
    pub kind: String,
    pub servings: f64,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub ingredients: Vec<RecipeIngredient>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub servings: f64,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub ingredients: Vec<RecipeIngredient>,
    #[serde(default)]
    pub target_meal_id: Option<String>,
    #[serde(default = "default_recipe_version")]
    pub version: i64,
    #[serde(default)]
    pub versions: Vec<RecipeVersion>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSlotItem {
    pub id: i64,
    pub kind: String,
    #[serde(default)]
    pub recipe_id: Option<i64>,
    #[serde(default)]
    pub recipe_version: Option<i64>,
    #[serde(default)]
    pub frozen_cost_per_portion: Option<f64>,
    #[serde(default)]
    pub frozen_cost: Option<f64>,
    #[serde(default)]
    pub planned_portions: Option<f64>,
    #[serde(default)]
    pub consumed_portions: Option<f64>,
    #[serde(default)]
    pub product_id: Option<i64>,
    #[serde(default)]
    pub quantity: Option<f64>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub cooking_method: Option<String>,
    #[serde(default)]
    pub weight_basis: Option<String>,
    #[serde(default)]
    pub yield_factor: Option<f64>,
    #[serde(default)]
    pub nutrition_id: Option<i64>,
}

pub const DEFAULT_MENU_PERSON_ID: &str = "default";

pub fn default_menu_person_id() -> String {
    DEFAULT_MENU_PERSON_ID.to_string()
}

pub fn person_id_or_default(id: &str) -> &str {
    let clean = id.trim();
    if clean.is_empty() {
        DEFAULT_MENU_PERSON_ID
    } else {
        clean
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuPerson {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub nutrition_goals: Option<NutritionGoals>,
}

pub fn default_menu_people() -> Vec<MenuPerson> {
    vec![MenuPerson {
        id: DEFAULT_MENU_PERSON_ID.to_string(),
        name: "Moi".to_string(),
        color: "#27745a".to_string(),
        nutrition_goals: None,
    }]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSlot {
    pub week_start: String,
    pub day_index: i64,
    pub meal: String,
    #[serde(default = "default_menu_person_id")]
    pub person_id: String,
    #[serde(default)]
    pub recipe_id: i64,
    #[serde(default)]
    pub recipe_version: Option<i64>,
    #[serde(default)]
    pub frozen_cost_per_portion: Option<f64>,
    #[serde(default)]
    pub planned_portions: Option<f64>,
    #[serde(default)]
    pub items: Vec<MenuSlotItem>,
    #[serde(default = "default_menu_status")]
    pub status: String,
    #[serde(default)]
    pub consumed_at: Option<String>,
    #[serde(default)]
    pub portions: Option<f64>,
}

impl Default for MenuSlot {
    fn default() -> Self {
        Self {
            week_start: String::new(),
            day_index: 0,
            meal: String::new(),
            person_id: DEFAULT_MENU_PERSON_ID.to_string(),
            recipe_id: 0,
            recipe_version: None,
            frozen_cost_per_portion: None,
            planned_portions: None,
            items: Vec::new(),
            status: default_menu_status(),
            consumed_at: None,
            portions: None,
        }
    }
}

impl MenuSlot {
    pub fn effective_person_id(&self) -> &str {
        person_id_or_default(&self.person_id)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MealTarget {
    pub id: String,
    pub label: String,
    pub pct: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NutritionGoals {
    #[serde(default)]
    pub energy_kcal: Option<f64>,
    #[serde(default)]
    pub protein_g: Option<f64>,
    #[serde(default)]
    pub carbohydrate_g: Option<f64>,
    #[serde(default)]
    pub fat_g: Option<f64>,
    #[serde(default)]
    pub fiber_g: Option<f64>,
    #[serde(default)]
    pub salt_g: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub meal_targets: Option<Vec<MealTarget>>,
}

fn default_menu_status() -> String {
    "planned".to_string()
}

fn default_net_quantity() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSlotRef {
    pub week_start: String,
    pub day_index: i64,
    pub meal: String,
    #[serde(default = "default_menu_person_id")]
    pub person_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockEventItem {
    pub lot_id: i64,
    pub delta: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockEvent {
    pub id: i64,
    pub date: String,
    pub kind: String,
    pub label: String,
    pub product_id: i64,
    #[serde(default)]
    pub items: Vec<StockEventItem>,
    #[serde(default)]
    pub menu: Option<MenuSlotRef>,
    #[serde(default)]
    pub order_id: Option<i64>,
    #[serde(default)]
    pub reversed: bool,
    #[serde(default)]
    pub reverses_event_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingPlanOverride {
    pub month: String,
    pub product_id: i64,
    #[serde(default)]
    pub quantity: Option<f64>,
    #[serde(default)]
    pub store: Option<String>,
    #[serde(default = "default_true")]
    pub included: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingOrderOverride {
    pub start_date: String,
    pub product_id: i64,
    #[serde(default)]
    pub store: Option<String>,
    #[serde(default)]
    pub quantity: Option<f64>,
    #[serde(default)]
    pub unit_price: Option<f64>,
    #[serde(default = "default_true")]
    pub included: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingOrderLine {
    pub product_id: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lot_id: Option<i64>,
    #[serde(default)]
    pub store: Option<String>,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub unit_plural: String,
    #[serde(default = "default_net_quantity")]
    pub net_quantity: f64,
    #[serde(default)]
    pub net_unit: String,
    pub quantity: f64,
    #[serde(default)]
    pub unit_price: Option<f64>,
    #[serde(default)]
    pub added: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingOrderDiscount {
    pub store: String,
    pub amount: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingOrderDiscountOverride {
    pub start_date: String,
    pub store: String,
    pub amount: f64,
}

fn default_order_kind() -> String {
    "purchase".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingOrder {
    pub id: i64,
    #[serde(default = "default_order_kind")]
    pub kind: String,
    pub start_date: String,
    pub created_at: String,
    #[serde(default)]
    pub validated_at: Option<String>,
    /// Compte débité (ou crédité pour un retour) à la validation du bon.
    #[serde(default)]
    pub account_id: Option<i64>,
    #[serde(default)]
    pub lines: Vec<ShoppingOrderLine>,
    #[serde(default)]
    pub discounts: Vec<ShoppingOrderDiscount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShoppingCategoryConfig {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub used_in_recipes: bool,
    #[serde(default)]
    pub used_in_menus: bool,
}

pub fn default_category_configs() -> Vec<ShoppingCategoryConfig> {
    vec![
        ShoppingCategoryConfig {
            id: "food".to_string(),
            name: "Alimentation".to_string(),
            color: "#5f8c53".to_string(),
            used_in_recipes: true,
            used_in_menus: true,
        },
        ShoppingCategoryConfig {
            id: "hygiene".to_string(),
            name: "Hygiène".to_string(),
            color: "#4b7c9b".to_string(),
            used_in_recipes: false,
            used_in_menus: false,
        },
        ShoppingCategoryConfig {
            id: "home".to_string(),
            name: "Maison".to_string(),
            color: "#a4713e".to_string(),
            used_in_recipes: false,
            used_in_menus: false,
        },
        ShoppingCategoryConfig {
            id: "chat".to_string(),
            name: "Chat".to_string(),
            color: "#a25e85".to_string(),
            used_in_recipes: false,
            used_in_menus: false,
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ShoppingState {
    pub products: Vec<ShoppingProduct>,
    pub lots: Vec<ShoppingLot>,
    pub recipes: Vec<Recipe>,
    #[serde(default = "default_menu_people")]
    pub menu_people: Vec<MenuPerson>,
    pub menu_slots: Vec<MenuSlot>,
    pub monthly_budget: f64,
    pub plan_overrides: Vec<ShoppingPlanOverride>,
    #[serde(default)]
    pub order_overrides: Vec<ShoppingOrderOverride>,
    #[serde(default)]
    pub order_discounts: Vec<ShoppingOrderDiscountOverride>,
    #[serde(default)]
    pub orders: Vec<ShoppingOrder>,
    /// Compte proposé par défaut à la validation des bons de commande.
    #[serde(default)]
    pub default_order_account_id: Option<i64>,
    #[serde(default)]
    pub stock_events: Vec<StockEvent>,
    #[serde(default = "default_category_configs")]
    pub category_configs: Vec<ShoppingCategoryConfig>,
    #[serde(default)]
    pub nutrition_goals: Option<NutritionGoals>,
    #[serde(default)]
    pub show_snacks: bool,
}

impl Default for ShoppingState {
    fn default() -> Self {
        Self {
            products: Vec::new(),
            lots: Vec::new(),
            recipes: Vec::new(),
            menu_people: default_menu_people(),
            menu_slots: Vec::new(),
            monthly_budget: 0.0,
            plan_overrides: Vec::new(),
            order_overrides: Vec::new(),
            order_discounts: Vec::new(),
            orders: Vec::new(),
            default_order_account_id: None,
            stock_events: Vec::new(),
            category_configs: default_category_configs(),
            nutrition_goals: None,
            show_snacks: false,
        }
    }
}

impl ShoppingState {
    pub fn category_config(&self, id: &str) -> Option<&ShoppingCategoryConfig> {
        self.category_configs
            .iter()
            .find(|category| category.id == id)
    }

    pub fn category_used_in_recipes(&self, id: &str) -> bool {
        self.category_config(id)
            .map(|category| category.used_in_recipes)
            .unwrap_or(false)
    }

    pub fn category_used_in_menus(&self, id: &str) -> bool {
        self.category_config(id)
            .map(|category| category.used_in_menus)
            .unwrap_or(false)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    pub categories: Vec<Category>,
    pub accounts: Vec<Account>,
    pub transactions: Vec<Transaction>,
    pub recurrences: Vec<Recurrence>,
    pub budgets: Vec<BudgetRow>,
    pub month_plans: Vec<MonthPlan>,
    pub month_goals: Vec<MonthGoal>,
    pub credits: Vec<Credit>,
    pub envelopes: Vec<Envelope>,
    pub snapshots: Vec<Snapshot>,
    pub shopping: ShoppingState,
    pub nutrition: Vec<NutritionEntry>,
    pub settings: Settings,
    pub database_path: String,
    pub backup_directory: String,
    pub today: String,
    pub current_month: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub color: String,
    #[serde(default)]
    pub withholding: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDeleteInput {
    pub id: i64,
    pub reassign_to: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub provider: String,
    pub initial_balance: f64,
    pub note: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreditInput {
    pub id: Option<i64>,
    pub name: String,
    pub lender: String,
    pub initial_amount: f64,
    pub remaining: f64,
    pub rate: f64,
    pub monthly_payment: f64,
    pub start_date: String,
    pub end_date: String,
    pub icon: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvelopeInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub provider: String,
    pub contributions: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvelopeSupportInput {
    pub name: String,
    pub value: f64,
    pub color: String,
    pub is_cash: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvelopeFullInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub provider: String,
    pub contributions: f64,
    pub supports: Vec<EnvelopeSupportInput>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionInput {
    pub id: Option<i64>,
    pub date: String,
    pub label: String,
    pub amount: f64,
    pub kind: String,
    pub category_id: Option<i64>,
    pub account_id: i64,
    pub to_account_id: Option<i64>,
    pub to_envelope_id: Option<i64>,
    pub credit_id: Option<i64>,
    pub note: String,
    pub recurring: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurrenceInput {
    pub id: Option<i64>,
    pub label: String,
    pub amount: f64,
    pub kind: String,
    pub category_id: Option<i64>,
    pub account_id: i64,
    pub to_account_id: Option<i64>,
    pub to_envelope_id: Option<i64>,
    pub credit_id: Option<i64>,
    pub note: String,
    pub frequency: String,
    pub next_date: String,
    pub end_date: Option<String>,
    pub active: bool,
    #[serde(default = "default_true")]
    pub fixed: bool,
    #[serde(default)]
    pub source_transaction_id: Option<i64>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetLineInput {
    pub category_id: i64,
    pub amount: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetInput {
    pub month: String,
    pub expected_income: f64,
    pub lines: Vec<BudgetLineInput>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsInput {
    pub profile_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalsInput {
    pub emergency_savings_months: i64,
    pub emergency_savings_rate: f64,
    pub investment_rate: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthGoalsInput {
    pub month: String,
    pub savings: Option<f64>,
    pub investment: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetInput {
    pub mode: String,
    #[serde(default)]
    pub confirm_phrase: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetDataResult {
    pub state: AppState,
    pub safety_backup_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBackupResult {
    pub state: AppState,
    pub safety_backup_path: String,
}
