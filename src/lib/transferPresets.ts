import {
  accountCurrentBalance,
  accountTransactionDelta,
  recurrenceDatesInMonth,
  round2,
} from "./domain";
import type { Account, AppState, RecurrenceFrequency } from "./types";

export interface TransferPreset {
  id: string;
  name: string;
  /** Solde cible en fin de mois (€). `null` = saisie libre sans pré-calcul. */
  targetBalance: number | null;
  /** Inclure les revenus et virements entrants automatiques du mois. */
  includeIncomes: boolean;
  /** Inclure les récurrences automatiques annuelles qui tombent ce mois-ci. */
  includeYearly: boolean;
  /** Pré-réglage intégré (non supprimable). */
  builtIn?: boolean;
}

export interface AutoForecastItem {
  key: string;
  source: "recurrence" | "planned";
  recurrenceId: number | null;
  transactionId: number | null;
  date: string;
  label: string;
  frequency: RecurrenceFrequency | null;
  kind: "expense" | "income" | "transfer_out" | "transfer_in";
  /** Montant signé sur le compte destination (négatif = sortie, positif = entrée). */
  signedAmount: number;
  alreadyPosted: boolean;
}

export interface AccountAutoForecast {
  month: string;
  accountId: number;
  currentBalance: number;
  targetBalance: number;
  includeIncomes: boolean;
  includeYearly: boolean;
  items: AutoForecastItem[];
  expenseCount: number;
  incomeCount: number;
  /** Somme positive des sorties automatiques restantes (charges + virements sortants). */
  expensesTotal: number;
  /** Somme positive des entrées automatiques prises en compte. */
  incomesTotal: number;
  /** Somme positive de toutes les entrées automatiques restantes (même si ignorées). */
  rawIncomesTotal: number;
  projectedBalance: number;
  recommendedTransfer: number;
}

export const TRANSFER_PRESETS_STORAGE_KEY = "sillage_transfer_presets_v1";

export const BUILTIN_TRANSFER_PRESETS: readonly TransferPreset[] = [
  {
    id: "free",
    name: "Libre",
    targetBalance: null,
    includeIncomes: true,
    includeYearly: true,
    builtIn: true,
  },
  {
    id: "end-10",
    name: "Fin de mois à 10 €",
    targetBalance: 10,
    includeIncomes: true,
    includeYearly: true,
    builtIn: true,
  },
];

function isValidPreset(value: unknown): value is TransferPreset {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.trim().length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    (candidate.targetBalance === null ||
      (typeof candidate.targetBalance === "number" && Number.isFinite(candidate.targetBalance))) &&
    typeof candidate.includeIncomes === "boolean" &&
    typeof candidate.includeYearly === "boolean"
  );
}

export function loadCustomTransferPresets(): TransferPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TRANSFER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidPreset)
      .filter((preset) => !BUILTIN_TRANSFER_PRESETS.some((b) => b.id === preset.id))
      .map((preset) => ({
        id: preset.id,
        name: preset.name.trim(),
        targetBalance: preset.targetBalance === null ? null : round2(preset.targetBalance),
        includeIncomes: preset.includeIncomes,
        includeYearly: preset.includeYearly,
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomTransferPresets(presets: TransferPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    const clean = presets.filter((preset) => !preset.builtIn);
    window.localStorage.setItem(TRANSFER_PRESETS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Stockage local indisponible ou plein : on garde les pré-réglages en mémoire.
  }
}

export function allTransferPresets(custom: TransferPreset[]): TransferPreset[] {
  return [...BUILTIN_TRANSFER_PRESETS, ...custom];
}

export function createCustomTransferPreset(input: {
  name: string;
  targetBalance: number;
  includeIncomes: boolean;
  includeYearly: boolean;
}): TransferPreset {
  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name: input.name.trim(),
    targetBalance: round2(input.targetBalance),
    includeIncomes: input.includeIncomes,
    includeYearly: input.includeYearly,
    builtIn: false,
  };
}

export function computeAccountAutoForecast(
  state: AppState,
  account: Account,
  options: {
    month?: string;
    targetBalance: number;
    includeIncomes: boolean;
    includeYearly: boolean;
  }
): AccountAutoForecast {
  const month = options.month ?? state.currentMonth;
  const targetBalance = round2(options.targetBalance);
  const currentBalance = accountCurrentBalance(state, account);

  const postedKeys = new Set<string>();
  for (const tx of state.transactions) {
    if (tx.recurrenceId != null) {
      postedKeys.add(`${tx.recurrenceId}:${tx.date}`);
    }
  }

  const items: AutoForecastItem[] = [];
  for (const recurrence of state.recurrences) {
    if (!recurrence.active) continue;
    if (!options.includeYearly && recurrence.frequency === "yearly") continue;

    let kind: AutoForecastItem["kind"] | null = null;
    let signedAmount = 0;

    if (recurrence.kind === "expense" && recurrence.accountId === account.id) {
      kind = "expense";
      signedAmount = -round2(recurrence.amount);
    } else if (recurrence.kind === "income" && recurrence.accountId === account.id) {
      kind = "income";
      signedAmount = round2(recurrence.amount);
    } else if (recurrence.kind === "transfer") {
      if (recurrence.accountId === account.id) {
        kind = "transfer_out";
        signedAmount = -round2(recurrence.amount);
      } else if (recurrence.toAccountId === account.id) {
        kind = "transfer_in";
        signedAmount = round2(recurrence.amount);
      }
    }

    if (!kind) continue;

    const dates = recurrenceDatesInMonth(recurrence, month);
    for (const date of dates) {
      const key = `${recurrence.id}:${date}`;
      items.push({
        key: `rec:${key}`,
        source: "recurrence",
        recurrenceId: recurrence.id,
        transactionId: null,
        date,
        label: recurrence.label,
        frequency: recurrence.frequency,
        kind,
        signedAmount,
        alreadyPosted: postedKeys.has(key),
      });
    }
  }

  // Inclure aussi les opérations déjà enregistrées/prévues à une date future dans le mois
  // (non encore comprises dans `accountCurrentBalance`).
  for (const tx of state.transactions) {
    if (!tx.date.startsWith(`${month}-`) || tx.date <= state.today) continue;
    const delta = round2(accountTransactionDelta(state, tx, account.id));
    if (Math.abs(delta) < 0.005) continue;

    let kind: AutoForecastItem["kind"];
    if (tx.kind === "expense") {
      kind = "expense";
    } else if (tx.kind === "income") {
      kind = "income";
    } else {
      kind = delta < 0 ? "transfer_out" : "transfer_in";
    }

    items.push({
      key: `tx:${tx.id}`,
      source: "planned",
      recurrenceId: tx.recurrenceId,
      transactionId: tx.id,
      date: tx.date,
      label: tx.label,
      frequency: null,
      kind,
      signedAmount: delta,
      alreadyPosted: false,
    });
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label, "fr"));

  let expensesTotal = 0;
  let rawIncomesTotal = 0;
  let expenseCount = 0;
  let incomeCount = 0;

  for (const item of items) {
    if (item.alreadyPosted) continue;
    if (item.signedAmount < 0) {
      expensesTotal += Math.abs(item.signedAmount);
      expenseCount += 1;
    } else if (item.signedAmount > 0) {
      rawIncomesTotal += item.signedAmount;
      incomeCount += 1;
    }
  }

  expensesTotal = round2(expensesTotal);
  rawIncomesTotal = round2(rawIncomesTotal);
  const incomesTotal = options.includeIncomes ? rawIncomesTotal : 0;
  const projectedBalance = round2(currentBalance - expensesTotal + incomesTotal);
  const recommendedTransfer = round2(Math.max(0, targetBalance - projectedBalance));

  return {
    month,
    accountId: account.id,
    currentBalance,
    targetBalance,
    includeIncomes: options.includeIncomes,
    includeYearly: options.includeYearly,
    items,
    expenseCount,
    incomeCount,
    expensesTotal,
    incomesTotal,
    rawIncomesTotal,
    projectedBalance,
    recommendedTransfer,
  };
}
