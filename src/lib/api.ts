import { invoke } from "@tauri-apps/api/core";
import type {
  AccountInput,
  AppState,
  BudgetInput,
  CategoryDeleteInput,
  CategoryInput,
  CreditInput,
  CustomNutritionInput,
  EnvelopeFullInput,
  EnvelopeInput,
  GoalsInput,
  ImportInput,
  MonthGoalsInput,
  NutritionEntry,
  RecurrenceInput,
  ResetInput,
  RestoreBackupResult,
  SettingsInput,
  ShoppingState,
  TransactionInput,
} from "./types";

export const api = {
  loadState: (): Promise<AppState> => invoke("load_state"),
  appVersion: (): Promise<string> => invoke("app_version"),
  openReleaseUrl: (url: string): Promise<void> => invoke("open_release_url", { url }),
  canSelfUpdate: (): Promise<boolean> => invoke("can_self_update"),
  saveCategory: (input: CategoryInput): Promise<AppState> => invoke("save_category", { input }),
  deleteCategory: (input: CategoryDeleteInput): Promise<AppState> => invoke("delete_category", { input }),
  saveAccount: (input: AccountInput): Promise<AppState> => invoke("save_account", { input }),
  deleteAccount: (id: number): Promise<AppState> => invoke("delete_account", { id }),
  saveCredit: (input: CreditInput): Promise<AppState> => invoke("save_credit", { input }),
  deleteCredit: (id: number): Promise<AppState> => invoke("delete_credit", { id }),
  saveEnvelope: (input: EnvelopeInput): Promise<AppState> => invoke("save_envelope", { input }),
  saveEnvelopeFull: (input: EnvelopeFullInput): Promise<AppState> => invoke("save_envelope_full", { input }),
  deleteEnvelope: (id: number): Promise<AppState> => invoke("delete_envelope", { id }),
  saveTransaction: (input: TransactionInput): Promise<AppState> => invoke("save_transaction", { input }),
  deleteTransaction: (id: number): Promise<AppState> => invoke("delete_transaction", { id }),
  importTransactions: (input: ImportInput): Promise<AppState> => invoke("import_transactions", { input }),
  saveRecurrence: (input: RecurrenceInput): Promise<AppState> => invoke("save_recurrence", { input }),
  deleteRecurrence: (id: number): Promise<AppState> => invoke("delete_recurrence", { id }),
  setRecurrenceActive: (id: number, active: boolean): Promise<AppState> =>
    invoke("set_recurrence_active", { id, active }),
  postRecurrence: (id: number): Promise<AppState> => invoke("post_recurrence", { id }),
  skipRecurrence: (id: number): Promise<AppState> => invoke("skip_recurrence", { id }),
  postDueRecurrences: (): Promise<AppState> => invoke("post_due_recurrences"),
  saveBudget: (input: BudgetInput): Promise<AppState> => invoke("save_budget", { input }),
  saveSettings: (input: SettingsInput): Promise<AppState> => invoke("save_settings", { input }),
  saveGoals: (input: GoalsInput): Promise<AppState> => invoke("save_goals", { input }),
  saveMonthGoals: (input: MonthGoalsInput): Promise<AppState> =>
    invoke("save_month_goals", { input }),
  setDefaultAccount: (id: number | null): Promise<AppState> =>
    invoke("set_default_account", { id }),
  resetData: (input: ResetInput): Promise<AppState> => invoke("reset_data", { input }),
  saveShopping: (shopping: ShoppingState): Promise<AppState> =>
    invoke("save_shopping", { shopping }),
  saveShoppingOrder: (
    orderId: number,
    shopping: ShoppingState,
    transactions: TransactionInput[]
  ): Promise<AppState> =>
    invoke("save_shopping_order", { orderId, shopping, transactions }),
  searchNutrition: (
    query: string,
    stateFilter?: string | null,
    sourceFilter?: string | null
  ): Promise<NutritionEntry[]> =>
    invoke("search_nutrition", {
      query,
      stateFilter: stateFilter ?? null,
      sourceFilter: sourceFilter ?? null,
    }),
  nutritionVariants: (entryId: number): Promise<NutritionEntry[]> =>
    invoke("nutrition_variants", { entryId }),
  saveCustomNutrition: (input: CustomNutritionInput): Promise<NutritionEntry> =>
    invoke("save_custom_nutrition", { input }),
  deleteCustomNutrition: (id: number): Promise<void> =>
    invoke("delete_custom_nutrition", { id }),
  searchOpenFoodFacts: (query: string): Promise<NutritionEntry[]> =>
    invoke("search_openfoodfacts", { query }),
  exportBackup: (): Promise<string> => invoke("export_backup"),
  restoreBackup: (data: string): Promise<RestoreBackupResult> =>
    invoke("restore_backup", { data }),
  saveOrderExport: (filename: string, data: string): Promise<string> =>
    invoke("save_order_export", { filename, data }),
};
