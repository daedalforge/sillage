import type {
  AcceptInviteResult,
  AccountInput,
  AppState,
  AuthSessionInfo,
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
  ResetDataResult,
  ResetInput,
  RestoreBackupResult,
  SettingsInput,
  ShoppingState,
  SpaceInfo,
  TransactionInput,
} from "./types";

export class UnauthorizedError extends Error {
  constructor(message = "Authentification Google requise.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) {
      return body.error;
    }
  } catch {
    // Fallback to HTTP status below.
  }
  return `Erreur serveur (${response.status}).`;
}

async function rpc<T>(command: string, payload: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(`/api/rpc/${encodeURIComponent(command)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "sillage",
    },
    body: JSON.stringify(payload),
  });

  if (response.status === 401) {
    throw new UnauthorizedError(await parseErrorMessage(response));
  }
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as T;
}

export function triggerBrowserDownload(
  filename: string,
  bytes: Uint8Array | Blob,
  mime = "application/octet-stream"
): void {
  const blob =
    bytes instanceof Blob
      ? bytes
      : new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
          type: mime,
        });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const api = {
  getSession: async (): Promise<AuthSessionInfo> => {
    const response = await fetch("/api/auth/me", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(await parseErrorMessage(response));
    }
    return (await response.json()) as AuthSessionInfo;
  },
  loadState: (): Promise<AppState> => rpc("load_state"),
  appVersion: (): Promise<string> => rpc("app_version"),
  saveCategory: (input: CategoryInput): Promise<AppState> => rpc("save_category", { input }),
  deleteCategory: (input: CategoryDeleteInput): Promise<AppState> =>
    rpc("delete_category", { input }),
  saveAccount: (input: AccountInput): Promise<AppState> => rpc("save_account", { input }),
  deleteAccount: (id: number): Promise<AppState> => rpc("delete_account", { id }),
  saveCredit: (input: CreditInput): Promise<AppState> => rpc("save_credit", { input }),
  deleteCredit: (id: number): Promise<AppState> => rpc("delete_credit", { id }),
  saveEnvelope: (input: EnvelopeInput): Promise<AppState> => rpc("save_envelope", { input }),
  saveEnvelopeFull: (input: EnvelopeFullInput): Promise<AppState> =>
    rpc("save_envelope_full", { input }),
  deleteEnvelope: (id: number): Promise<AppState> => rpc("delete_envelope", { id }),
  saveTransaction: (input: TransactionInput): Promise<AppState> =>
    rpc("save_transaction", { input }),
  deleteTransaction: (id: number): Promise<AppState> => rpc("delete_transaction", { id }),
  importTransactions: (input: ImportInput): Promise<AppState> =>
    rpc("import_transactions", { input }),
  saveRecurrence: (input: RecurrenceInput): Promise<AppState> =>
    rpc("save_recurrence", { input }),
  deleteRecurrence: (id: number): Promise<AppState> => rpc("delete_recurrence", { id }),
  setRecurrenceActive: (id: number, active: boolean): Promise<AppState> =>
    rpc("set_recurrence_active", { id, active }),
  postRecurrence: (id: number): Promise<AppState> => rpc("post_recurrence", { id }),
  skipRecurrence: (id: number): Promise<AppState> => rpc("skip_recurrence", { id }),
  postDueRecurrences: (): Promise<AppState> => rpc("post_due_recurrences"),
  saveBudget: (input: BudgetInput): Promise<AppState> => rpc("save_budget", { input }),
  saveSettings: (input: SettingsInput): Promise<AppState> => rpc("save_settings", { input }),
  saveGoals: (input: GoalsInput): Promise<AppState> => rpc("save_goals", { input }),
  saveMonthGoals: (input: MonthGoalsInput): Promise<AppState> =>
    rpc("save_month_goals", { input }),
  setDefaultAccount: (id: number | null): Promise<AppState> =>
    rpc("set_default_account", { id }),
  resetData: (input: ResetInput): Promise<ResetDataResult> => rpc("reset_data", { input }),
  saveShopping: (shopping: ShoppingState): Promise<AppState> =>
    rpc("save_shopping", { shopping }),
  saveShoppingOrder: (
    orderId: number,
    shopping: ShoppingState,
    transactions: TransactionInput[]
  ): Promise<AppState> =>
    rpc("save_shopping_order", { orderId, shopping, transactions }),
  searchNutrition: (
    query: string,
    stateFilter?: string | null,
    sourceFilter?: string | null
  ): Promise<NutritionEntry[]> =>
    rpc("search_nutrition", {
      query,
      stateFilter: stateFilter ?? null,
      sourceFilter: sourceFilter ?? null,
    }),
  nutritionVariants: (entryId: number): Promise<NutritionEntry[]> =>
    rpc("nutrition_variants", { entryId }),
  saveCustomNutrition: (input: CustomNutritionInput): Promise<NutritionEntry> =>
    rpc("save_custom_nutrition", { input }),
  deleteCustomNutrition: (id: number): Promise<void> =>
    rpc("delete_custom_nutrition", { id }),
  searchOpenFoodFacts: (query: string): Promise<NutritionEntry[]> =>
    rpc("search_openfoodfacts", { query }),
  exportBackup: async (): Promise<string> => {
    const response = await fetch("/api/backup/export", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "X-Requested-With": "sillage",
      },
    });
    if (response.status === 401) {
      throw new UnauthorizedError(await parseErrorMessage(response));
    }
    if (!response.ok) {
      throw new Error(await parseErrorMessage(response));
    }
    const filename =
      response.headers.get("x-backup-filename") ||
      `sillage-${new Date().toISOString().slice(0, 10)}.db`;
    const blob = await response.blob();
    triggerBrowserDownload(filename, blob, "application/octet-stream");
    return filename;
  },
  restoreBackup: (data: string): Promise<RestoreBackupResult> =>
    rpc("restore_backup", { data }),
  getSpaceInfo: (): Promise<SpaceInfo> => rpc("get_space_info"),
  createAccountInvite: (email: string): Promise<SpaceInfo> =>
    rpc("create_account_invite", { email }),
  revokeAccountInvite: (inviteId: number): Promise<SpaceInfo> =>
    rpc("revoke_account_invite", { inviteId }),
  declineAccountInvite: (inviteId: number): Promise<SpaceInfo> =>
    rpc("decline_account_invite", { inviteId }),
  acceptAccountInvite: (inviteId: number): Promise<AcceptInviteResult> =>
    rpc("accept_account_invite", { inviteId }),
  removeSpaceMember: (sub: string): Promise<SpaceInfo> =>
    rpc("remove_space_member", { sub }),
};
