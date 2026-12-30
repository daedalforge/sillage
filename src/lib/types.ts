export type CategoryKind = "expense" | "income";
export type AccountKind = "checking" | "savings" | "cash" | "vehicle" | "property" | "other_asset";
export type TransactionKind = "expense" | "income" | "transfer";
export type EnvelopeKind = "pea" | "av" | "cto" | "other" | "provision";
export type RecurrenceFrequency = "weekly" | "monthly" | "quarterly" | "yearly";
export type ShoppingCategory = string;
export type NutritionSource = "ciqual" | "openfoodfacts";
export type NutritionBasis = "g" | "ml";
export type RecipeKind = "plat" | "dessert";
export type MenuMeal = "breakfast" | "lunch" | "dinner";
export type MenuSlotStatus = "planned" | "done" | "skipped";
export type StockEventKind =
  | "purchase"
  | "menu"
  | "consumption"
  | "waste"
  | "inventory"
  | "zero"
  | "reversal";

export type ViewId =
  | "dashboard"
  | "operations"
  | "recurrences"
  | "budgets"
  | "projection"
  | "patrimoine"
  | "comptes"
  | "investissements"
  | "credits"
  | "shopping"
  | "shopping-menus"
  | "shopping-stock"
  | "shopping-settings"
  | "categories"
  | "settings";

export interface Category {
  id: number;
  name: string;
  kind: CategoryKind;
  color: string;
  withholding: boolean;
}

export interface Account {
  id: number;
  name: string;
  kind: AccountKind;
  provider: string;
  balance: number;
  initialBalance: number;
  note: string;
}

export interface Credit {
  id: number;
  name: string;
  lender: string;
  initialAmount: number;
  remaining: number;
  rate: number;
  monthlyPayment: number;
  startDate: string;
  endDate: string;
  icon: string;
}

export interface Support {
  id: number;
  envelopeId: number;
  name: string;
  value: number;
  color: string;
  isCash: boolean;
}

export interface Envelope {
  id: number;
  name: string;
  kind: EnvelopeKind;
  provider: string;
  contributions: number;
  supports: Support[];
}

export interface Transaction {
  id: number;
  date: string;
  label: string;
  amount: number;
  kind: TransactionKind;
  categoryId: number | null;
  accountId: number;
  toAccountId: number | null;
  toEnvelopeId: number | null;
  creditId: number | null;
  creditPrincipal: number | null;
  note: string;
  recurring: boolean;
  recurrenceId: number | null;
  importSource: string | null;
  importKey: string | null;
}

export interface Recurrence {
  id: number;
  label: string;
  amount: number;
  kind: TransactionKind;
  categoryId: number | null;
  accountId: number;
  toAccountId: number | null;
  toEnvelopeId: number | null;
  creditId: number | null;
  note: string;
  frequency: RecurrenceFrequency;
  nextDate: string;
  endDate: string | null;
  active: boolean;
  fixed: boolean;
}

export interface BudgetRow {
  month: string;
  categoryId: number;
  amount: number;
}

export interface MonthPlan {
  month: string;
  expectedIncome: number;
  fixedIncluded: boolean;
}

export interface MonthGoal {
  month: string;
  savings: number | null;
  investment: number | null;
}

export interface Snapshot {
  month: string;
  value: number;
}

export interface Settings {
  demo: boolean;
  profileName: string;
  defaultAccountId: number | null;
  emergencySavingsMonths: number;
  emergencySavingsRate: number;
  investmentRate: number;
}

export interface ShoppingProduct {
  id: number;
  name: string;
  description: string;
  category: ShoppingCategory;
  nutritionId?: number | null;
}

export interface NutritionEntry {
  id: number;
  source: NutritionSource;
  sourceId: string;
  name: string;
  brand: string;
  quantity: string;
  groupName: string;
  basis: NutritionBasis;
  energyKcal: number | null;
  energyKj: number | null;
  waterG: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  fatG: number | null;
  sugarsG: number | null;
  fiberG: number | null;
  saltG: number | null;
  sodiumMg: number | null;
  calciumMg: number | null;
  ironMg: number | null;
  magnesiumMg: number | null;
  potassiumMg: number | null;
  vitaminCMg: number | null;
  vitaminEMg: number | null;
  vitaminDUg: number | null;
  fetchedAt: string | null;
}

export interface ShoppingLot {
  id: number;
  productId: number;
  store: string;
  brand: string;
  /** Conditionnement acheté, par exemple « paquet » ou « boîte ». */
  unit: string;
  unitPlural: string;
  /** Nombre de conditionnements. */
  quantity: number;
  /** Contenance nette d’un conditionnement, dans `netUnit`. */
  netQuantity: number;
  /** Unité de base du stock : g, ml, pièce, ou une unité historique. */
  netUnit: string;
  unitPrice: number;
  purchaseDate: string;
  expiryDate: string | null;
}

export interface RecipeIngredient {
  productId: number;
  quantity: number;
  unit: string;
}

export interface Recipe {
  id: number;
  name: string;
  kind: RecipeKind;
  servings: number;
  description: string;
  ingredients: RecipeIngredient[];
}

export interface MenuSlot {
  weekStart: string;
  dayIndex: number;
  meal: MenuMeal;
  recipeId: number;
  status: MenuSlotStatus;
  consumedAt: string | null;
  portions: number | null;
}

export interface MenuSlotRef {
  weekStart: string;
  dayIndex: number;
  meal: MenuMeal;
}

export interface StockEventItem {
  lotId: number;
  /** Variation de stock : négative pour une sortie, positive pour une entrée. */
  delta: number;
}

export interface StockEvent {
  id: number;
  date: string;
  kind: StockEventKind;
  label: string;
  productId: number;
  items: StockEventItem[];
  menu: MenuSlotRef | null;
  orderId: number | null;
  reversed: boolean;
  reversesEventId: number | null;
}

export interface ShoppingPlanOverride {
  month: string;
  productId: number;
  quantity: number | null;
  store: string | null;
  included: boolean;
}

export interface ShoppingOrderOverride {
  startDate: string;
  productId: number;
  store: string | null;
  quantity: number | null;
  unitPrice: number | null;
  included: boolean;
}

export interface ShoppingOrderLine {
  productId: number;
  store: string | null;
  brand: string;
  unit: string;
  unitPlural: string;
  netQuantity: number;
  netUnit: string;
  /** Quantité commandée, précision au millième. */
  quantity: number;
  /** Prix unitaire, conservé avec toutes ses décimales. */
  unitPrice: number | null;
  /** Ligne ajoutée manuellement, sans besoin calculé. */
  added: boolean;
}

export interface ShoppingOrderDiscount {
  store: string;
  /** Montant libre retiré du total de l'enseigne. */
  amount: number;
}

export interface ShoppingOrderDiscountOverride extends ShoppingOrderDiscount {
  startDate: string;
}

export interface ShoppingOrder {
  id: number;
  startDate: string;
  createdAt: string;
  validatedAt: string | null;
  /** Compte débité à la validation du bon. */
  accountId: number | null;
  lines: ShoppingOrderLine[];
  discounts: ShoppingOrderDiscount[];
}

export interface ShoppingCategoryConfig {
  id: string;
  name: string;
  color: string;
  usedInRecipes: boolean;
  usedInMenus: boolean;
}

export interface ShoppingState {
  /** Compte proposé par défaut à la validation des bons de commande. */
  defaultOrderAccountId: number | null;
  products: ShoppingProduct[];
  lots: ShoppingLot[];
  recipes: Recipe[];
  menuSlots: MenuSlot[];
  monthlyBudget: number;
  planOverrides: ShoppingPlanOverride[];
  orderOverrides: ShoppingOrderOverride[];
  orderDiscounts: ShoppingOrderDiscountOverride[];
  orders: ShoppingOrder[];
  stockEvents: StockEvent[];
  categoryConfigs: ShoppingCategoryConfig[];
}

export interface AppState {
  categories: Category[];
  accounts: Account[];
  transactions: Transaction[];
  recurrences: Recurrence[];
  budgets: BudgetRow[];
  monthPlans: MonthPlan[];
  monthGoals: MonthGoal[];
  credits: Credit[];
  envelopes: Envelope[];
  snapshots: Snapshot[];
  shopping: ShoppingState;
  nutrition: NutritionEntry[];
  settings: Settings;
  databasePath: string;
  backupDirectory: string;
  today: string;
  currentMonth: string;
}

export interface CategoryInput {
  id: number | null;
  name: string;
  kind: CategoryKind;
  color: string;
  withholding: boolean;
}

export interface CategoryDeleteInput {
  id: number;
  reassignTo: number | null;
}

export interface AccountInput {
  id: number | null;
  name: string;
  kind: AccountKind;
  provider: string;
  initialBalance: number;
  note: string;
}

export interface CreditInput {
  id: number | null;
  name: string;
  lender: string;
  initialAmount: number;
  remaining: number;
  rate: number;
  monthlyPayment: number;
  startDate: string;
  endDate: string;
  icon: string;
}

export interface EnvelopeInput {
  id: number | null;
  name: string;
  kind: EnvelopeKind;
  provider: string;
  contributions: number;
}

export interface EnvelopeSupportInput {
  name: string;
  value: number;
  color: string;
  isCash: boolean;
}

export interface EnvelopeFullInput extends EnvelopeInput {
  supports: EnvelopeSupportInput[];
}

export interface TransactionInput {
  id: number | null;
  date: string;
  label: string;
  amount: number;
  kind: TransactionKind;
  categoryId: number | null;
  accountId: number;
  toAccountId: number | null;
  toEnvelopeId: number | null;
  creditId: number | null;
  note: string;
  recurring: boolean;
}

export interface ImportTransactionInput {
  date: string;
  label: string;
  amount: number;
  key: string;
  categoryId?: number | null;
}

export interface ImportInput {
  accountId: number;
  expenseCategoryId: number;
  incomeCategoryId: number;
  source: string;
  keepBalance: boolean;
  transactions: ImportTransactionInput[];
}

export interface RecurrenceInput {
  id: number | null;
  label: string;
  amount: number;
  kind: TransactionKind;
  categoryId: number | null;
  accountId: number;
  toAccountId: number | null;
  toEnvelopeId: number | null;
  creditId: number | null;
  note: string;
  frequency: RecurrenceFrequency;
  nextDate: string;
  endDate: string | null;
  active: boolean;
  fixed: boolean;
  sourceTransactionId?: number | null;
}

export interface BudgetLineInput {
  categoryId: number;
  amount: number;
}

export interface BudgetInput {
  month: string;
  expectedIncome: number;
  lines: BudgetLineInput[];
}

export interface SettingsInput {
  profileName: string;
}

export interface GoalsInput {
  emergencySavingsMonths: number;
  emergencySavingsRate: number;
  investmentRate: number;
}

export interface MonthGoalsInput {
  month: string;
  savings: number | null;
  investment: number | null;
}

export interface ResetInput {
  mode: "demo" | "blank";
}

export interface RestoreBackupResult {
  state: AppState;
  safetyBackupPath: string;
}

export type ModalState =
  | { type: "transaction"; transaction?: Transaction; preset?: Partial<TransactionInput> }
  | { type: "recurrence"; recurrence?: Recurrence; preset?: Partial<RecurrenceInput> }
  | { type: "category"; category?: Category; presetKind?: CategoryKind }
  | { type: "account"; account?: Account; presetKind?: AccountKind }
  | { type: "import" }
  | { type: "credit"; credit?: Credit }
  | { type: "credit-schedule"; credit: Credit }
  | { type: "envelope"; envelope?: Envelope; presetKind?: EnvelopeKind }
  | { type: "budget"; month: string }
  | { type: "month-goals"; month: string }
  | { type: "shopping-product"; productId?: number }
  | { type: "shopping-product-detail"; productId: number }
  | { type: "shopping-lot"; lotId?: number; presetProductId?: number }
  | { type: "shopping-stock"; productId: number; mode: "consume" | "inventory" }
  | { type: "shopping-meal"; weekStart: string; dayIndex: number; meal: MenuMeal }
  | { type: "shopping-recipe"; recipeId?: number }
  | { type: "shopping-recipe-detail"; recipeId: number; weekStart: string }
  | { type: "shopping-slot"; weekStart: string; dayIndex: number; meal: MenuMeal }
  | { type: "shopping-order-export"; startDate: string; orderId?: number | null };
