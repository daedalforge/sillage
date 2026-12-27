import { invoke } from "@tauri-apps/api/core";
import type {
  AccountInput,
  AppState,
  BudgetInput,
  CategoryDeleteInput,
  CategoryInput,
  CreditInput,
  EnvelopeFullInput,
  EnvelopeInput,
  ResetInput,
  SettingsInput,
  TransactionInput,
} from "./types";

export const api = {
  loadState: (): Promise<AppState> => invoke("load_state"),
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
  saveBudget: (input: BudgetInput): Promise<AppState> => invoke("save_budget", { input }),
  saveSettings: (input: SettingsInput): Promise<AppState> => invoke("save_settings", { input }),
  resetData: (input: ResetInput): Promise<AppState> => invoke("reset_data", { input }),
  exportBackup: (): Promise<string> => invoke("export_backup"),
};
