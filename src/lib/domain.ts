import type {
  Account,
  AccountKind,
  AppState,
  Category,
  Credit,
  Envelope,
  EnvelopeKind,
  Recurrence,
  RecurrenceFrequency,
  RecurrenceInput,
  Snapshot,
  Support,
  Transaction,
  TransactionKind,
} from "./types";

const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfPrecise = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 20,
});
const nfPreciseInput = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 20,
  useGrouping: false,
});
const dayMonthFormatter = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" });
const dayMonthLongFormatter = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const monthFormatter = new Intl.DateTimeFormat("fr-FR", { month: "short" });
const monthYearFormatter = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

const NBSP = "\u00A0";

export const MONTH_NAMES = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: "Compte bancaire",
  savings: "Livret / épargne",
  cash: "Espèces",
  vehicle: "Véhicule",
  property: "Immobilier",
  other_asset: "Autre bien",
};

export const ENVELOPE_KIND_LABELS: Record<EnvelopeKind, string> = {
  pea: "PEA",
  av: "Assurance vie",
  cto: "Compte-titres",
  other: "Autre placement",
  provision: "Provision / acompte",
};

export const CASH_ACCOUNT_KINDS: AccountKind[] = ["checking", "savings", "cash"];
export const ASSET_ACCOUNT_KINDS: AccountKind[] = ["vehicle", "property", "other_asset"];
export const INVESTMENT_ENVELOPE_KINDS: EnvelopeKind[] = ["pea", "av", "cto", "other"];
export const PROVISION_ENVELOPE_KINDS: EnvelopeKind[] = ["provision"];

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatNumber(value: number, decimals = 0): string {
  const formatter = decimals === 0 ? nf0 : decimals === 1 ? nf1 : nf2;
  return formatter.format(value);
}

export function formatMoney(value: number, decimals = 0): string {
  const sign = value < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(value), decimals)}${NBSP}€`;
}

export function formatPreciseMoney(value: number, minDecimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value < 0 ? "−" : "";
  const formatter =
    minDecimals === 2
      ? nfPrecise
      : new Intl.NumberFormat("fr-FR", {
          minimumFractionDigits: minDecimals,
          maximumFractionDigits: 20,
        });
  return `${sign}${formatter.format(Math.abs(value))}${NBSP}€`;
}

/** Valeur éditable sans arrondi, avec virgule française et sans séparateur de milliers. */
export function formatAmountInput(value: number): string {
  return Number.isFinite(value) ? nfPreciseInput.format(value) : "";
}

export function formatMoneyAbs(value: number, decimals = 0): string {
  return `${formatNumber(Math.abs(value), decimals)}${NBSP}€`;
}

export function formatSignedMoney(value: number, decimals = 2): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(value), decimals)}${NBSP}€`;
}

export function formatPercent(value: number, decimals = 1): string {
  const formatter = decimals === 0 ? nf0 : decimals === 1 ? nf1 : nf2;
  return `${formatter.format(value)}${NBSP}%`;
}

export function parseAmount(raw: string): number | null {
  const cleaned = raw
    .replace(/\u00A0|\u202F|\s/g, "")
    .replace(/€/g, "")
    .replace(/,/g, ".");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function parseDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function monthKey(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 7);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
}

export function daysInMonth(month: string): number {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(year, monthIndex, 0).getDate();
}

export function monthShift(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(year, monthIndex - 1 + delta, 1, 12);
  return monthKey(date);
}

export function addMonthsIso(isoDate: string, months: number): string {
  const date = parseDate(isoDate);
  const day = date.getDate();
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1, 12);
  const safeDay = Math.min(day, daysInMonth(monthKey(target)));
  target.setDate(safeDay);
  return toIsoDate(target);
}

export function addDaysIso(isoDate: string, days: number): string {
  const date = parseDate(isoDate);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

export function daysLeftInMonth(month: string, today: string): number {
  const currentMonth = monthKey(today);
  if (month < currentMonth) return 0;
  if (month > currentMonth) return daysInMonth(month);
  const todayDate = parseDate(today);
  const lastDay = daysInMonth(month);
  return Math.max(lastDay - todayDate.getDate(), 0);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatDateShort(isoDate: string): string {
  return dayMonthFormatter.format(parseDate(isoDate));
}

export function formatDateLong(isoDate: string): string {
  return capitalize(dayMonthLongFormatter.format(parseDate(isoDate)));
}

export function formatDateChip(isoDate: string): { day: string; month: string } {
  const date = parseDate(isoDate);
  return {
    day: String(date.getDate()).padStart(2, "0"),
    month: monthFormatter.format(date),
  };
}

export function formatMonthLong(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return capitalize(monthYearFormatter.format(new Date(year, monthIndex - 1, 1, 12)));
}

export function formatMonthShort(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return monthFormatter.format(new Date(year, monthIndex - 1, 1, 12));
}

export function formatMonthShortYear(month: string): string {
  const year = month.slice(2, 4);
  return `${formatMonthShort(month)} ${year}`;
}

export function monthShortLabel(month: string): string {
  return formatMonthShort(month);
}

export function plural(count: number, singular: string, pluralForm: string): string {
  return count > 1 ? pluralForm : singular;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SL";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function categoriesOf(state: AppState, kind: "expense" | "income"): Category[] {
  return state.categories.filter((category) => category.kind === kind);
}

export function categoryById(state: AppState, id: number | null): Category | undefined {
  return id == null ? undefined : state.categories.find((category) => category.id === id);
}

export function accountById(state: AppState, id: number | null): Account | undefined {
  return id == null ? undefined : state.accounts.find((account) => account.id === id);
}

export function envelopeById(state: AppState, id: number | null): Envelope | undefined {
  return id == null ? undefined : state.envelopes.find((envelope) => envelope.id === id);
}

export function creditById(state: AppState, id: number | null): Credit | undefined {
  return id == null ? undefined : state.credits.find((credit) => credit.id === id);
}

export function cashAccounts(state: AppState): Account[] {
  return state.accounts.filter((account) => CASH_ACCOUNT_KINDS.includes(account.kind));
}

export function defaultCashAccount(state: AppState): Account | undefined {
  const accounts = cashAccounts(state);
  const preferred = accounts.find((account) => account.id === state.settings.defaultAccountId);
  return preferred ?? accounts[0];
}

export function isDefaultCashAccount(state: AppState, accountId: number): boolean {
  return defaultCashAccount(state)?.id === accountId;
}

export function bankAccounts(state: AppState): Account[] {
  return state.accounts.filter((account) => account.kind === "checking" || account.kind === "savings");
}

export function assetAccounts(state: AppState): Account[] {
  return state.accounts.filter((account) => ASSET_ACCOUNT_KINDS.includes(account.kind));
}

export function isInvestmentEnvelope(envelope: Envelope): boolean {
  return INVESTMENT_ENVELOPE_KINDS.includes(envelope.kind);
}

export function isProvisionEnvelope(envelope: Envelope): boolean {
  return PROVISION_ENVELOPE_KINDS.includes(envelope.kind);
}

export function investmentEnvelopes(state: AppState): Envelope[] {
  return state.envelopes.filter(isInvestmentEnvelope);
}

export function provisionEnvelopes(state: AppState): Envelope[] {
  return state.envelopes.filter(isProvisionEnvelope);
}

export function envelopeValue(envelope: Envelope): number {
  return round2(envelope.supports.reduce((total, support) => total + support.value, 0));
}

export function treasurySummary(state: AppState): {
  accounts: number;
  provisions: number;
  available: number;
  total: number;
} {
  const accounts = round2(
    cashAccounts(state).reduce(
      (total, account) => total + accountCurrentBalance(state, account),
      0
    )
  );
  const provisions = round2(
    provisionEnvelopes(state).reduce((total, envelope) => total + envelopeValue(envelope), 0)
  );
  return {
    accounts,
    provisions,
    available: accounts,
    total: round2(accounts + provisions),
  };
}

export function envelopeGain(envelope: Envelope): number {
  return round2(envelopeValue(envelope) - envelope.contributions);
}

export function envelopePerformance(envelope: Envelope): number {
  if (envelope.contributions <= 0) return 0;
  return (envelopeGain(envelope) / envelope.contributions) * 100;
}

const nfQuantity = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});
const quoteTimeFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const quoteTodayTimeFormatter = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
});

export function formatQuantity(quantity: number): string {
  if (!Number.isFinite(quantity)) return "—";
  return nfQuantity.format(quantity);
}

export function formatUnitPrice(price: number): string {
  if (!Number.isFinite(price)) return "—";
  const decimals = price < 10 && Math.round(price * 100) !== Math.round(price * 10000) / 100 ? 4 : 2;
  const formatter =
    decimals === 2
      ? nf2
      : new Intl.NumberFormat("fr-FR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        });
  return `${formatter.format(price)}${NBSP}€`;
}

export function formatQuoteTimestamp(quotedAt: string | null | undefined, todayIso?: string): string {
  if (!quotedAt) return "";
  const parsed = new Date(quotedAt);
  if (Number.isNaN(parsed.getTime())) return "";
  const localIso = toIsoDate(parsed);
  if (todayIso && localIso === todayIso) {
    return `aujourd’hui à ${quoteTodayTimeFormatter.format(parsed)}`;
  }
  return quoteTimeFormatter.format(parsed);
}

export function peaEnvelopes(state: AppState): Envelope[] {
  return state.envelopes.filter((envelope) => envelope.kind === "pea");
}

export function isTrackedSupport(support: Support): boolean {
  return (
    !support.isCash &&
    Boolean(support.symbol && support.symbol.trim().length > 0) &&
    typeof support.quantity === "number" &&
    Number.isFinite(support.quantity) &&
    support.quantity > 0
  );
}

export function hasTrackedSupports(state: AppState, envelopeId?: number): boolean {
  return investmentEnvelopes(state)
    .filter((env) => envelopeId == null || env.id === envelopeId)
    .some((env) => env.supports.some(isTrackedSupport));
}

export function hasStaleTrackedSupports(state: AppState, maxAgeMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  return investmentEnvelopes(state).some((env) =>
    env.supports.some((support) => {
      if (!isTrackedSupport(support)) return false;
      if (!support.quotedAt) return true;
      const ts = new Date(support.quotedAt).getTime();
      return Number.isNaN(ts) || now - ts > maxAgeMs;
    })
  );
}

export function supportTickerLabel(support: Support): string {
  const resolved = support.resolvedSymbol?.trim() || "";
  const symbol = support.symbol?.trim() || "";
  return resolved || symbol;
}

export function supportPru(support: Support): number | null {
  if (support.isCash) return null;
  const invested = support.investedAmount;
  const qty = support.quantity;
  if (invested == null || !Number.isFinite(invested) || qty == null || !Number.isFinite(qty) || qty <= 0) {
    return null;
  }
  return invested / qty;
}

export function supportGain(support: Support): number | null {
  if (support.isCash || support.investedAmount == null || !Number.isFinite(support.investedAmount)) {
    return null;
  }
  return round2(support.value - support.investedAmount);
}

export function supportGainPercent(support: Support): number | null {
  const gain = supportGain(support);
  if (gain == null || support.investedAmount == null || support.investedAmount <= 0) {
    return null;
  }
  return (gain / support.investedAmount) * 100;
}

export interface PeaSupportRow {
  support: Support;
  envelopeId: number;
  envelopeName: string;
  tickerLabel: string;
  quantity: number | null;
  unitPrice: number | null;
  pru: number | null;
  investedAmount: number | null;
  currentValue: number;
  gain: number | null;
  gainPercent: number | null;
  weightPercent: number;
  isTracked: boolean;
}

export interface PeaSummary {
  envelopes: Envelope[];
  supports: PeaSupportRow[];
  totalValue: number;
  supportsValue: number;
  cashValue: number;
  contributions: number;
  investedBasis: number;
  comparedValue: number;
  gain: number;
  gainPercent: number;
  basisMode: "supports" | "partial_supports" | "contributions";
  trackedCount: number;
  missingCostCount: number;
  latestQuotedAt: string | null;
}

export function envelopeCostSummary(envelope: Envelope): {
  supportsValue: number;
  cashValue: number;
  totalValue: number;
  investedBasis: number;
  gain: number;
  gainPercent: number;
  basisMode: "supports" | "partial_supports" | "contributions";
} {
  const nonCash = envelope.supports.filter((s) => !s.isCash);
  const cashValue = round2(
    envelope.supports.filter((s) => s.isCash).reduce((sum, s) => sum + s.value, 0)
  );
  const supportsValue = round2(nonCash.reduce((sum, s) => sum + s.value, 0));
  const totalValue = round2(supportsValue + cashValue);
  const withCost = nonCash.filter(
    (s) => s.investedAmount != null && Number.isFinite(s.investedAmount)
  );
  if (withCost.length > 0) {
    const investedBasis = round2(
      withCost.reduce((sum, s) => sum + (s.investedAmount ?? 0), 0)
    );
    const comparedValue = round2(withCost.reduce((sum, s) => sum + s.value, 0));
    const gain = round2(comparedValue - investedBasis);
    const gainPercent = investedBasis > 0 ? (gain / investedBasis) * 100 : 0;
    return {
      supportsValue,
      cashValue,
      totalValue,
      investedBasis,
      gain,
      gainPercent,
      basisMode: withCost.length === nonCash.length ? "supports" : "partial_supports",
    };
  }
  const gain = round2(totalValue - envelope.contributions);
  const gainPercent = envelope.contributions > 0 ? (gain / envelope.contributions) * 100 : 0;
  return {
    supportsValue,
    cashValue,
    totalValue,
    investedBasis: round2(envelope.contributions),
    gain,
    gainPercent,
    basisMode: "contributions",
  };
}

export function peaSummary(state: AppState): PeaSummary {
  const envelopes = peaEnvelopes(state);
  let supportsValue = 0;
  let cashValue = 0;
  let contributions = 0;
  let latestQuotedAt: string | null = null;

  const rawRows: Omit<PeaSupportRow, "weightPercent">[] = [];

  for (const envelope of envelopes) {
    contributions = round2(contributions + envelope.contributions);
    for (const support of envelope.supports) {
      if (support.isCash) {
        cashValue = round2(cashValue + support.value);
        continue;
      }
      supportsValue = round2(supportsValue + support.value);
      if (support.quotedAt && (!latestQuotedAt || support.quotedAt > latestQuotedAt)) {
        latestQuotedAt = support.quotedAt;
      }
      const qty =
        typeof support.quantity === "number" && Number.isFinite(support.quantity) && support.quantity > 0
          ? support.quantity
          : null;
      const unitPrice =
        typeof support.unitPrice === "number" && Number.isFinite(support.unitPrice) && support.unitPrice > 0
          ? support.unitPrice
          : qty != null && support.value > 0
            ? support.value / qty
            : null;
      const invested =
        support.investedAmount != null && Number.isFinite(support.investedAmount)
          ? round2(support.investedAmount)
          : null;
      rawRows.push({
        support,
        envelopeId: envelope.id,
        envelopeName: envelope.name,
        tickerLabel: supportTickerLabel(support),
        quantity: qty,
        unitPrice,
        pru: supportPru(support),
        investedAmount: invested,
        currentValue: round2(support.value),
        gain: supportGain(support),
        gainPercent: supportGainPercent(support),
        isTracked: isTrackedSupport(support),
      });
    }
  }

  const totalValue = round2(supportsValue + cashValue);
  const supports: PeaSupportRow[] = rawRows.map((row) => ({
    ...row,
    weightPercent: supportsValue > 0 ? (row.currentValue / supportsValue) * 100 : 0,
  }));

  const withCost = supports.filter((row) => row.investedAmount != null);
  const missingCostCount = supports.length - withCost.length;
  const trackedCount = supports.filter((row) => row.isTracked).length;

  let investedBasis = 0;
  let comparedValue = 0;
  let basisMode: "supports" | "partial_supports" | "contributions" = "contributions";

  if (withCost.length > 0) {
    investedBasis = round2(withCost.reduce((sum, row) => sum + (row.investedAmount ?? 0), 0));
    comparedValue = round2(withCost.reduce((sum, row) => sum + row.currentValue, 0));
    basisMode = missingCostCount === 0 ? "supports" : "partial_supports";
  } else {
    investedBasis = contributions;
    comparedValue = totalValue;
    basisMode = "contributions";
  }

  const gain = round2(comparedValue - investedBasis);
  const gainPercent = investedBasis > 0 ? (gain / investedBasis) * 100 : 0;

  return {
    envelopes,
    supports,
    totalValue,
    supportsValue,
    cashValue,
    contributions,
    investedBasis,
    comparedValue,
    gain,
    gainPercent,
    basisMode,
    trackedCount,
    missingCostCount,
    latestQuotedAt,
  };
}

export function lastContributionTo(state: AppState, envelopeId: number): Transaction | null {
  const transactions = state.transactions
    .filter((transaction) => transaction.kind === "transfer" && transaction.toEnvelopeId === envelopeId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  return transactions[0] || null;
}

export function netWorth(state: AppState): number {
  return assetsAndLiabilities(state).net;
}

export function assetsAndLiabilities(state: AppState): {
  accounts: number;
  investments: number;
  provisions: number;
  goods: number;
  assets: number;
  liabilities: number;
  net: number;
} {
  const treasury = treasurySummary(state);
  const investments = round2(
    investmentEnvelopes(state).reduce((total, envelope) => total + envelopeValue(envelope), 0)
  );
  const goods = round2(
    assetAccounts(state).reduce((total, account) => total + account.balance, 0)
  );
  const liabilities = round2(state.credits.reduce((total, credit) => total + credit.remaining, 0));
  const assets = round2(investments + goods);
  return {
    accounts: treasury.accounts,
    investments,
    provisions: treasury.provisions,
    goods,
    assets,
    liabilities,
    net: round2(assets - liabilities),
  };
}

export function operationType(transaction: Transaction): TransactionKind {
  return transaction.kind;
}

export function transactionDisplayAmount(transaction: Transaction): number {
  return transaction.kind === "income" ? transaction.amount : -transaction.amount;
}

export function isRecurringTransaction(transaction: Transaction): boolean {
  return transaction.recurring || transaction.recurrenceId != null;
}

export function transactionAccountLabel(state: AppState, transaction: Transaction): string {
  const source = accountById(state, transaction.accountId)?.name || "Compte supprimé";
  if (transaction.kind !== "transfer") return source;
  const destination = transaction.toAccountId
    ? accountById(state, transaction.toAccountId)?.name
    : envelopeById(state, transaction.toEnvelopeId)?.name;
  return destination ? `${source} → ${destination}` : source;
}

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export interface LabelSuggestion {
  label: string;
  categoryId: number | null;
  creditId: number | null;
  note: string;
}

/**
 * Libellés déjà utilisés pour un type d’opération, triés alphabétiquement.
 * Un même libellé n’apparaît qu’une fois ; ses champs associés viennent de
 * l’opération la plus récente qui le porte.
 */
export function labelSuggestions(
  state: AppState,
  kind: TransactionKind,
  query: string
): LabelSuggestion[] {
  const needle = normalizeText(query.trim());
  if (!needle) return [];

  const latestByLabel = new Map<string, Transaction>();
  for (const transaction of state.transactions) {
    if (transaction.kind !== kind) continue;
    const label = transaction.label.trim();
    if (!label) continue;
    const key = normalizeText(label);
    const previous = latestByLabel.get(key);
    if (
      !previous ||
      transaction.date > previous.date ||
      (transaction.date === previous.date && transaction.id > previous.id)
    ) {
      latestByLabel.set(key, transaction);
    }
  }

  return [...latestByLabel.entries()]
    .filter(([key]) => key.startsWith(needle))
    .map(([, transaction]) => transaction)
    .sort((a, b) => a.label.trim().localeCompare(b.label.trim(), "fr", { sensitivity: "base" }))
    .map((transaction) => ({
      label: transaction.label.trim(),
      categoryId: transaction.categoryId,
      creditId: transaction.creditId,
      note: transaction.note,
    }));
}

export function monthTransactions(state: AppState, month: string): Transaction[] {
  return state.transactions
    .filter((transaction) => transaction.date.slice(0, 7) === month)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}

export interface BudgetCategoryRow {
  category: Category;
  budget: number;
  spent: number;
  remaining: number;
  percent: number;
  over: boolean;
}

export interface BudgetWithholdingRow {
  category: Category;
  amount: number;
  spent: number;
}

export interface BudgetGoalInput {
  emergencyMonths: number;
  savingsRate: number;
  investmentRate: number;
  netIncome: number;
  fixedTotal: number;
  variableRecurringTotal: number;
  openingBankDeficit: number;
  provisionTotal: number;
  variableBudget: number;
  emergencyBalance: number;
  savingsPlanned: number;
  investmentPlanned: number;
  savingsOverride?: number | null;
  investmentOverride?: number | null;
}

export interface BudgetGoals {
  emergencyMonths: number;
  savingsRate: number;
  investmentRate: number;
  emergencyMonthlyExpenses: number;
  emergencyTarget: number;
  emergencyBalance: number;
  emergencyRemaining: number;
  emergencyProgress: number;
  emergencyReached: boolean;
  availableBeforeSavings: number;
  savingsMonthlyGoal: number;
  savingsTarget: number;
  savingsOverridden: boolean;
  savingsPlanned: number;
  savingsReserved: number;
  savingsTopUp: number;
  investmentMonthlyGoal: number;
  investmentRecommended: number;
  investmentTarget: number;
  investmentOverridden: boolean;
  investmentAvailable: number;
  investmentPossible: number;
  investmentPlanned: number;
  investmentReserved: number;
  investmentTopUp: number;
  investmentShortfall: number;
  disposable: number;
}

export interface BudgetSummary {
  month: string;
  expectedIncome: number;
  referenceIncome: number;
  netIncome: number;
  recurringIncome: number;
  actualIncome: number;
  incomeSource: BudgetForecast["incomeSource"];
  withholdingTotal: number;
  withholdingRows: BudgetWithholdingRow[];
  fixedTotal: number;
  variableRecurringTotal: number;
  openingBankBalance: number;
  openingBankDeficit: number;
  savingsTotal: number;
  investmentTotal: number;
  provisionTotal: number;
  goals: BudgetGoals;
  disposable: number;
  totalBudget: number;
  totalSpent: number;
  remaining: number;
  margin: number;
  percent: number;
  daysLeft: number;
  rows: BudgetCategoryRow[];
  overCategories: BudgetCategoryRow[];
  monthPlanExists: boolean;
  legacyBudget: boolean;
  legacyAdjusted: boolean;
  hasBudget: boolean;
}

export function computeBudgetGoals(input: BudgetGoalInput): BudgetGoals {
  const emergencyMonthlyExpenses = round2(
    input.fixedTotal + input.variableRecurringTotal + input.variableBudget
  );
  const emergencyTarget = round2(input.emergencyMonths * emergencyMonthlyExpenses);
  const emergencyBalance = round2(input.emergencyBalance);
  const emergencyRemaining = round2(Math.max(0, emergencyTarget - emergencyBalance));
  const emergencyProgress =
    emergencyTarget > 0
      ? round2((emergencyBalance / emergencyTarget) * 100)
      : emergencyBalance > 0
        ? 100
        : 0;
  const emergencyReached =
    emergencyTarget <= 0 || emergencyBalance >= emergencyTarget - 0.005;
  const availableBeforeSavings = round2(
    Math.max(
      0,
      input.netIncome -
        input.fixedTotal -
        input.variableRecurringTotal -
        input.openingBankDeficit -
        input.provisionTotal
    )
  );
  const savingsMonthlyGoal = round2(
    input.savingsRate > 0 && !emergencyReached
      ? Math.min(
          (input.savingsRate / 100) * input.netIncome,
          emergencyRemaining,
          availableBeforeSavings
        )
      : 0
  );
  const savingsTarget = round2(Math.max(0, input.savingsOverride ?? savingsMonthlyGoal));
  const savingsReserved = round2(
    Math.max(input.savingsPlanned, Math.min(savingsTarget, availableBeforeSavings))
  );
  const savingsTopUp = round2(Math.max(0, savingsReserved - input.savingsPlanned));
  const savingsRecommendedReserved = round2(
    Math.max(input.savingsPlanned, savingsMonthlyGoal)
  );
  const investmentMonthlyGoal = round2((input.investmentRate / 100) * input.netIncome);
  const investmentRecommended = round2(
    Math.min(
      investmentMonthlyGoal,
      Math.max(
        0,
        input.netIncome -
          input.fixedTotal -
          input.variableRecurringTotal -
          input.openingBankDeficit -
          input.provisionTotal -
          savingsRecommendedReserved
      )
    )
  );
  const investmentAvailable = round2(
    Math.max(
      0,
      input.netIncome -
        input.fixedTotal -
        input.variableRecurringTotal -
        input.openingBankDeficit -
        input.provisionTotal -
        savingsReserved
    )
  );
  const investmentTarget = round2(
    Math.max(0, input.investmentOverride ?? investmentMonthlyGoal)
  );
  const investmentPossible = round2(
    Math.min(investmentTarget, investmentAvailable)
  );
  const investmentReserved = round2(
    Math.max(input.investmentPlanned, investmentPossible)
  );
  const investmentTopUp = round2(
    Math.max(0, investmentReserved - input.investmentPlanned)
  );
  const investmentShortfall = round2(
    Math.max(0, investmentTarget - investmentReserved)
  );
  const disposable = round2(
    input.netIncome -
      input.fixedTotal -
      input.variableRecurringTotal -
      input.openingBankDeficit -
      input.provisionTotal -
      savingsReserved -
      investmentReserved
  );
  return {
    emergencyMonths: input.emergencyMonths,
    savingsRate: input.savingsRate,
    investmentRate: input.investmentRate,
    emergencyMonthlyExpenses,
    emergencyTarget,
    emergencyBalance,
    emergencyRemaining,
    emergencyProgress,
    emergencyReached,
    availableBeforeSavings,
    savingsMonthlyGoal,
    savingsTarget,
    savingsOverridden: input.savingsOverride != null,
    savingsPlanned: round2(input.savingsPlanned),
    savingsReserved,
    savingsTopUp,
    investmentMonthlyGoal,
    investmentRecommended,
    investmentTarget,
    investmentOverridden: input.investmentOverride != null,
    investmentAvailable,
    investmentPossible,
    investmentPlanned: round2(input.investmentPlanned),
    investmentReserved,
    investmentTopUp,
    investmentShortfall,
    disposable,
  };
}

/**
 * Catégories de dépense utilisées uniquement par des remboursements de crédit.
 * Leurs mensualités sont des charges fixes : elles ne portent pas de budget
 * variable. Une catégorie qui reçoit aussi des dépenses courantes reste
 * budgétable.
 */
export function creditOnlyCategoryIds(state: AppState): Set<number> {
  const creditCategoryIds = new Set<number>();
  const otherCategoryIds = new Set<number>();

  for (const transaction of state.transactions) {
    if (transaction.kind !== "expense" || transaction.categoryId == null) continue;
    if (transaction.creditId != null) {
      creditCategoryIds.add(transaction.categoryId);
    } else {
      otherCategoryIds.add(transaction.categoryId);
    }
  }
  for (const recurrence of state.recurrences) {
    if (recurrence.kind !== "expense" || recurrence.categoryId == null) continue;
    if (recurrence.creditId != null) {
      creditCategoryIds.add(recurrence.categoryId);
    } else {
      otherCategoryIds.add(recurrence.categoryId);
    }
  }

  for (const categoryId of otherCategoryIds) creditCategoryIds.delete(categoryId);
  return creditCategoryIds;
}

export function budgetSummary(state: AppState, month: string): BudgetSummary {
  const forecast = budgetForecast(state, month);
  const beginningBankBalance = openingBankBalance(state, month);
  const beginningBankDeficit = openingBankDeficit(state, month);
  const transactions = monthTransactions(state, month);
  const budgets = state.budgets.filter((budget) => budget.month === month);
  const withholdingIds = new Set(
    state.categories
      .filter((category) => category.kind === "expense" && category.withholding)
      .map((category) => category.id)
  );
  const creditOnlyIds = creditOnlyCategoryIds(state);
  const rawBudgetMap = new Map<number, number>();
  for (const budget of budgets) rawBudgetMap.set(budget.categoryId, budget.amount);
  const monthPlan = state.monthPlans.find((plan) => plan.month === month);
  const legacyBudget = monthPlan?.fixedIncluded ?? true;

  const legacyDeductions = new Map<number, number>();
  if (legacyBudget) {
    for (const line of [...forecast.fixedLines, ...forecast.variableLines]) {
      if (line.categoryId == null) continue;
      legacyDeductions.set(
        line.categoryId,
        round2((legacyDeductions.get(line.categoryId) || 0) + line.amount)
      );
    }
  }

  const recurrencesById = new Map(
    state.recurrences.map((recurrence) => [recurrence.id, recurrence])
  );
  const spentMap = new Map<number, number>();
  let totalSpent = 0;

  for (const transaction of transactions) {
    if (transaction.kind !== "expense") continue;
    if (transaction.creditId != null) continue;
    if (transaction.categoryId != null && withholdingIds.has(transaction.categoryId)) continue;
    const recurrence =
      transaction.recurrenceId != null
        ? recurrencesById.get(transaction.recurrenceId)
        : undefined;
    if (
      recurrence &&
      recurrence.kind === "expense" &&
      recurrence.categoryId != null &&
      withholdingIds.has(recurrence.categoryId)
    ) {
      continue;
    }
    if (recurrence && recurrence.kind === "expense") {
      continue;
    }
    totalSpent += transaction.amount;
    if (transaction.categoryId != null) {
      spentMap.set(
        transaction.categoryId,
        round2((spentMap.get(transaction.categoryId) || 0) + transaction.amount)
      );
    }
  }

  const expenseCategories = categoriesOf(state, "expense").filter(
    (category) => !category.withholding && !creditOnlyIds.has(category.id)
  );
  const rows: BudgetCategoryRow[] = expenseCategories.map((category) => {
    const rawBudget = round2(rawBudgetMap.get(category.id) || 0);
    const legacyDeduction = legacyBudget
      ? round2(legacyDeductions.get(category.id) || 0)
      : 0;
    const budget = round2(Math.max(0, rawBudget - legacyDeduction));
    const spent = round2(spentMap.get(category.id) || 0);
    const remaining = round2(budget - spent);
    const percent = budget > 0 ? (spent / budget) * 100 : spent > 0 ? 100 : 0;
    return {
      category,
      budget,
      spent,
      remaining,
      percent,
      over: remaining < -0.005,
    };
  });

  const totalBudget = round2(rows.reduce((total, row) => total + row.budget, 0));
  const totalSpentRounded = round2(totalSpent);
  const overCategories = rows.filter((row) => row.over);
  const legacyAdjusted =
    legacyBudget &&
    Array.from(legacyDeductions).some(
      ([categoryId, fixed]) => fixed > 0 && (rawBudgetMap.get(categoryId) || 0) > 0
    );
  const percent =
    totalBudget > 0 ? (totalSpentRounded / totalBudget) * 100 : totalSpentRounded > 0 ? 100 : 0;
  const withholdingRows: BudgetWithholdingRow[] = state.categories
    .filter((category) => category.kind === "expense" && category.withholding)
    .map((category) => {
      const line = forecast.withholdingLines.find((item) => item.categoryId === category.id);
      return {
        category,
        amount: round2(line?.amount || 0),
        spent: round2(line?.posted || 0),
      };
    });
  const netIncome = round2(forecast.referenceIncome - forecast.withholdingTotal);
  const monthGoal = state.monthGoals.find((goal) => goal.month === month);
  const goals = computeBudgetGoals({
    emergencyMonths: state.settings.emergencySavingsMonths,
    savingsRate: state.settings.emergencySavingsRate,
    investmentRate: state.settings.investmentRate,
    netIncome,
    fixedTotal: forecast.fixedTotal,
    variableRecurringTotal: forecast.variableTotal,
    openingBankDeficit: beginningBankDeficit,
    provisionTotal: forecast.provisionTotal,
    variableBudget: totalBudget,
    emergencyBalance: emergencySavingsBalance(state),
    savingsPlanned: forecast.savingsTotal,
    investmentPlanned: forecast.investmentTotal,
    savingsOverride: monthGoal?.savings ?? null,
    investmentOverride: monthGoal?.investment ?? null,
  });

  return {
    month,
    expectedIncome: forecast.expectedIncome,
    referenceIncome: forecast.referenceIncome,
    netIncome,
    recurringIncome: forecast.incomeTotal,
    actualIncome: forecast.actualIncome,
    incomeSource: forecast.incomeSource,
    withholdingTotal: forecast.withholdingTotal,
    withholdingRows,
    fixedTotal: forecast.fixedTotal,
    variableRecurringTotal: forecast.variableTotal,
    openingBankBalance: beginningBankBalance,
    openingBankDeficit: beginningBankDeficit,
    savingsTotal: forecast.savingsTotal,
    investmentTotal: forecast.investmentTotal,
    provisionTotal: forecast.provisionTotal,
    goals,
    disposable: goals.disposable,
    totalBudget,
    totalSpent: totalSpentRounded,
    remaining: round2(totalBudget - totalSpentRounded),
    margin: round2(goals.disposable - totalBudget),
    percent,
    daysLeft: daysLeftInMonth(month, state.today),
    rows,
    overCategories,
    monthPlanExists: Boolean(monthPlan),
    legacyBudget,
    legacyAdjusted,
    hasBudget: totalBudget > 0,
  };
}

export interface BudgetForecastLine {
  key: string;
  label: string;
  amount: number;
  posted: number;
  planned: number;
  categoryId: number | null;
  categoryName: string;
  categoryColor: string;
  source: "recurrence" | "credit" | "withholding" | "goal";
  recurrenceId: number | null;
  creditId: number | null;
}

export interface BudgetForecast {
  month: string;
  incomeLines: BudgetForecastLine[];
  incomeTotal: number;
  expectedIncome: number;
  actualIncome: number;
  referenceIncome: number;
  incomeSource: "plan" | "recurrences" | "actual" | "none";
  withholdingLines: BudgetForecastLine[];
  withholdingTotal: number;
  netIncome: number;
  fixedLines: BudgetForecastLine[];
  fixedTotal: number;
  savingsLines: BudgetForecastLine[];
  savingsTotal: number;
  investmentLines: BudgetForecastLine[];
  investmentTotal: number;
  provisionLines: BudgetForecastLine[];
  provisionTotal: number;
  variableLines: BudgetForecastLine[];
  variableTotal: number;
  openingBankBalance: number;
  openingBankDeficit: number;
  /** Disponible avant la réservation des objectifs d’épargne et d’investissement. */
  disposable: number;
  hasData: boolean;
}

export function recurrenceDatesInMonth(recurrence: Recurrence, month: string): string[] {
  if (!recurrence.active) return [];
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const dates: string[] = [];
  let date = recurrence.nextDate;
  let guard = 0;
  while (date < monthStart && guard < 600) {
    if (recurrence.endDate && date > recurrence.endDate) return dates;
    date = advanceRecurrenceDate(date, recurrence.frequency);
    guard += 1;
  }
  while (date <= monthEnd && guard < 600) {
    if (recurrence.endDate && date > recurrence.endDate) break;
    dates.push(date);
    date = advanceRecurrenceDate(date, recurrence.frequency);
    guard += 1;
  }
  return dates;
}

function sumForecastAmount(lines: BudgetForecastLine[]): number {
  return round2(lines.reduce((total, line) => total + line.amount, 0));
}

function sortForecastLines(lines: BudgetForecastLine[]): BudgetForecastLine[] {
  return lines.sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, "fr"));
}

function savingTransferKind(
  state: AppState,
  recurrence: Recurrence
): "savings" | "investment" | "provision" | null {
  if (recurrence.kind !== "transfer") return null;
  const source = accountById(state, recurrence.accountId);
  if (!source || (source.kind !== "checking" && source.kind !== "cash")) return null;
  if (recurrence.toEnvelopeId != null) {
    const envelope = envelopeById(state, recurrence.toEnvelopeId);
    if (!envelope) return null;
    if (isProvisionEnvelope(envelope)) return "provision";
    return INVESTMENT_ENVELOPE_KINDS.includes(envelope.kind) ? "investment" : null;
  }
  if (recurrence.toAccountId != null) {
    const destination = accountById(state, recurrence.toAccountId);
    if (destination?.kind === "savings") return "savings";
  }
  return null;
}

function creditRunsInMonth(credit: Credit, month: string): boolean {
  return credit.startDate.slice(0, 7) <= month && credit.endDate.slice(0, 7) >= month;
}

function creditCategoryId(state: AppState, creditId: number): number | null {
  const transaction = state.transactions
    .filter((item) => item.creditId === creditId && item.categoryId != null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0];
  return transaction?.categoryId ?? null;
}

export function budgetForecast(state: AppState, month: string): BudgetForecast {
  const beginningBankBalance = openingBankBalance(state, month);
  const beginningBankDeficit = openingBankDeficit(state, month);
  const postedByRecurrence = new Map<number, number>();
  const postedByCredit = new Map<number, number>();
  const recurrencesById = new Map(
    state.recurrences.map((recurrence) => [recurrence.id, recurrence])
  );
  const withholdingIds = new Set(
    state.categories
      .filter((category) => category.kind === "expense" && category.withholding)
      .map((category) => category.id)
  );
  const withholdingActualByCategory = new Map<number, number>();
  let actualIncome = 0;
  for (const transaction of monthTransactions(state, month)) {
    if (transaction.kind === "income") actualIncome += transaction.amount;
    if (transaction.recurrenceId != null) {
      postedByRecurrence.set(
        transaction.recurrenceId,
        round2((postedByRecurrence.get(transaction.recurrenceId) || 0) + transaction.amount)
      );
    }
    if (transaction.creditId != null) {
      postedByCredit.set(
        transaction.creditId,
        round2((postedByCredit.get(transaction.creditId) || 0) + transaction.amount)
      );
    }
    const recurrence =
      transaction.recurrenceId != null
        ? recurrencesById.get(transaction.recurrenceId)
        : undefined;
    if (
      transaction.kind === "expense" &&
      transaction.categoryId != null &&
      withholdingIds.has(transaction.categoryId) &&
      !recurrence
    ) {
      withholdingActualByCategory.set(
        transaction.categoryId,
        round2((withholdingActualByCategory.get(transaction.categoryId) || 0) + transaction.amount)
      );
    }
  }
  actualIncome = round2(actualIncome);

  const incomeLines: BudgetForecastLine[] = [];
  const withholdingLines: BudgetForecastLine[] = [];
  const withholdingByRecurrence = new Map<number, { posted: number; planned: number }>();
  const fixedLines: BudgetForecastLine[] = [];
  const savingsLines: BudgetForecastLine[] = [];
  const investmentLines: BudgetForecastLine[] = [];
  const provisionLines: BudgetForecastLine[] = [];
  const variableLines: BudgetForecastLine[] = [];

  for (const recurrence of state.recurrences) {
    const posted = postedByRecurrence.get(recurrence.id) || 0;
    const planned = round2(
      recurrenceDatesInMonth(recurrence, month).reduce(
        (total) => total + recurrence.amount,
        0
      )
    );
    const amount = round2(posted + planned);
    if (amount <= 0) continue;

    const category = categoryById(state, recurrence.categoryId);
    if (recurrence.kind === "expense" && category?.withholding) {
      const accumulated = withholdingByRecurrence.get(category.id) || { posted: 0, planned: 0 };
      accumulated.posted = round2(accumulated.posted + posted);
      accumulated.planned = round2(accumulated.planned + planned);
      withholdingByRecurrence.set(category.id, accumulated);
      continue;
    }
    const line: BudgetForecastLine = {
      key: `recurrence:${recurrence.id}`,
      label: recurrence.label,
      amount,
      posted: round2(posted),
      planned,
      categoryId: recurrence.categoryId,
      categoryName: category?.name || "Sans catégorie",
      categoryColor: category?.color || "#7d8b82",
      source: "recurrence",
      recurrenceId: recurrence.id,
      creditId: recurrence.creditId,
    };

    if (recurrence.kind === "income") {
      incomeLines.push(line);
    } else if (recurrence.kind === "expense") {
      if (recurrence.fixed || recurrence.creditId != null) {
        fixedLines.push(line);
      } else {
        variableLines.push(line);
      }
    } else {
      const saving = savingTransferKind(state, recurrence);
      if (saving === "provision") {
        provisionLines.push({
          ...line,
          categoryId: null,
          categoryName: "Provision",
          categoryColor: "#c49a4a",
        });
      } else if (saving === "savings") {
        savingsLines.push({
          ...line,
          categoryId: null,
          categoryName: "Épargne",
          categoryColor: "#4b7c9b",
        });
      } else if (saving === "investment") {
        investmentLines.push({
          ...line,
          categoryId: null,
          categoryName: "Investissement",
          categoryColor: "#5f8771",
        });
      }
    }
  }

  const creditIdsWithRecurrence = new Set(
    state.recurrences
      .map((recurrence) => recurrence.creditId)
      .filter((creditId): creditId is number => creditId != null)
  );
  for (const credit of state.credits) {
    if (creditIdsWithRecurrence.has(credit.id)) continue;
    const posted = postedByCredit.get(credit.id) || 0;
    const planned =
      posted <= 0 &&
      credit.monthlyPayment > 0 &&
      credit.remaining > 0 &&
      creditRunsInMonth(credit, month)
        ? credit.monthlyPayment
        : 0;
    const amount = round2(posted + planned);
    if (amount <= 0) continue;
    fixedLines.push({
      key: `credit:${credit.id}`,
      label: credit.name,
      amount,
      posted: round2(posted),
      planned: round2(planned),
      categoryId: creditCategoryId(state, credit.id),
      categoryName: "Crédit",
      categoryColor: "#8a6d3b",
      source: "credit",
      recurrenceId: null,
      creditId: credit.id,
    });
  }

  const budgetByCategory = new Map<number, number>();
  for (const budget of state.budgets) {
    if (budget.month === month) budgetByCategory.set(budget.categoryId, budget.amount);
  }
  for (const category of state.categories) {
    if (category.kind !== "expense" || !category.withholding) continue;
    const recurrenceAmount = withholdingByRecurrence.get(category.id);
    const posted = round2(
      (recurrenceAmount?.posted || 0) + (withholdingActualByCategory.get(category.id) || 0)
    );
    const planned = round2(recurrenceAmount?.planned || 0);
    const budgetAmount = round2(budgetByCategory.get(category.id) || 0);
    let amount = round2(posted + planned);
    if (amount <= 0) amount = budgetAmount;
    if (amount <= 0) continue;
    withholdingLines.push({
      key: `withholding:${category.id}`,
      label: category.name,
      amount,
      posted,
      planned,
      categoryId: category.id,
      categoryName: category.name,
      categoryColor: category.color,
      source: "withholding",
      recurrenceId: null,
      creditId: null,
    });
  }

  const incomeTotal = sumForecastAmount(incomeLines);
  const withholdingTotal = sumForecastAmount(withholdingLines);
  const expectedIncome = round2(
    state.monthPlans.find((plan) => plan.month === month)?.expectedIncome || 0
  );
  const referenceIncome =
    expectedIncome > 0 ? expectedIncome : incomeTotal > 0 ? incomeTotal : actualIncome;
  const incomeSource: BudgetForecast["incomeSource"] =
    expectedIncome > 0
      ? "plan"
      : incomeTotal > 0
        ? "recurrences"
        : actualIncome > 0
          ? "actual"
          : "none";
  const fixedTotal = sumForecastAmount(fixedLines);
  const savingsTotal = sumForecastAmount(savingsLines);
  const investmentTotal = sumForecastAmount(investmentLines);
  const provisionTotal = sumForecastAmount(provisionLines);
  const variableTotal = sumForecastAmount(variableLines);
  const netIncome = round2(referenceIncome - withholdingTotal);
  const hasData =
    incomeLines.length > 0 ||
    withholdingLines.length > 0 ||
    fixedLines.length > 0 ||
    savingsLines.length > 0 ||
    investmentLines.length > 0 ||
    provisionLines.length > 0 ||
    variableLines.length > 0 ||
    beginningBankDeficit > 0;

  sortForecastLines(incomeLines);
  sortForecastLines(withholdingLines);
  sortForecastLines(fixedLines);
  sortForecastLines(savingsLines);
  sortForecastLines(investmentLines);
  sortForecastLines(provisionLines);
  sortForecastLines(variableLines);

  return {
    month,
    incomeLines,
    incomeTotal,
    expectedIncome,
    actualIncome,
    referenceIncome,
    incomeSource,
    withholdingLines,
    withholdingTotal,
    netIncome,
    fixedLines,
    fixedTotal,
    savingsLines,
    savingsTotal,
    investmentLines,
    investmentTotal,
    provisionLines,
    provisionTotal,
    variableLines,
    variableTotal,
    openingBankBalance: beginningBankBalance,
    openingBankDeficit: beginningBankDeficit,
    disposable: round2(
      netIncome -
        fixedTotal -
        variableTotal -
        beginningBankDeficit -
        savingsTotal -
        investmentTotal -
        provisionTotal
    ),
    hasData,
  };
}

export interface FlowSummary {
  expenses: number;
  income: number;
  transfers: number;
  balance: number;
}

export function cashFlowOf(transactions: Transaction[]): FlowSummary {
  let expenses = 0;
  let income = 0;
  let transfers = 0;
  for (const transaction of transactions) {
    if (transaction.kind === "expense") expenses += transaction.amount;
    if (transaction.kind === "income") income += transaction.amount;
    if (transaction.kind === "transfer") transfers += transaction.amount;
  }
  return {
    expenses: round2(expenses),
    income: round2(income),
    transfers: round2(transfers),
    balance: round2(income - expenses),
  };
}

export function cashFlow(state: AppState, month: string): FlowSummary {
  return cashFlowOf(monthTransactions(state, month));
}

function transferDestinationAccount(
  transaction: Transaction
): number | null {
  return transaction.toAccountId;
}

export function accountTransactionDelta(
  state: AppState,
  transaction: Transaction,
  accountId: number
): number {
  if (transaction.kind === "expense") {
    return transaction.accountId === accountId ? -transaction.amount : 0;
  }
  if (transaction.kind === "income") {
    return transaction.accountId === accountId ? transaction.amount : 0;
  }
  if (transaction.kind !== "transfer") return 0;
  const outgoing = transaction.accountId === accountId ? -transaction.amount : 0;
  const incoming = transferDestinationAccount(transaction) === accountId ? transaction.amount : 0;
  return outgoing + incoming;
}

export function accountFlow(state: AppState, accountId: number, month: string): number {
  let total = 0;
  for (const transaction of monthTransactions(state, month)) {
    total += accountTransactionDelta(state, transaction, accountId);
  }
  return round2(total);
}

export function accountFlowOnDate(state: AppState, accountId: number, date: string): number {
  let total = 0;
  for (const transaction of state.transactions) {
    if (transaction.date === date) total += accountTransactionDelta(state, transaction, accountId);
  }
  return round2(total);
}

export function accountBalanceOnDate(
  state: AppState,
  account: Account,
  date: string
): number {
  let future = 0;
  for (const transaction of state.transactions) {
    if (transaction.date > date) future += accountTransactionDelta(state, transaction, account.id);
  }
  return round2(account.balance - future);
}

export function accountCurrentBalance(state: AppState, account: Account): number {
  return accountBalanceOnDate(state, account, state.today);
}

/**
 * Solde disponible des comptes bancaires (comptes courants uniquement, hors
 * livrets et espèces), provisions exclues, à la fin du jour précédant le
 * premier jour du mois.
 */
export function openingBankBalance(state: AppState, month: string): number {
  const openingDate = addDaysIso(`${month}-01`, -1);
  return round2(
    state.accounts
      .filter((account) => account.kind === "checking")
      .reduce((total, account) => total + accountAvailableOnDate(state, account, openingDate), 0)
  );
}

/**
 * Montant du découvert des comptes bancaires au début du mois. Un solde
 * positif ne vient pas augmenter le reste à vivre.
 */
export function openingBankDeficit(state: AppState, month: string): number {
  return round2(Math.max(0, -openingBankBalance(state, month)));
}

export function accountAvailableOnDate(
  state: AppState,
  account: Account,
  date: string
): number {
  return accountBalanceOnDate(state, account, date);
}

export function totalCashBalanceOnDate(state: AppState, date: string): number {
  return round2(
    cashAccounts(state).reduce(
      (total, account) => total + accountBalanceOnDate(state, account, date),
      0
    )
  );
}

export function totalCashAvailableOnDate(state: AppState, date: string): number {
  return round2(
    cashAccounts(state).reduce(
      (total, account) => total + accountAvailableOnDate(state, account, date),
      0
    )
  );
}

export function emergencySavingsBalance(state: AppState): number {
  return round2(
    state.accounts
      .filter((account) => account.kind === "savings")
      .reduce(
        (total, account) => total + accountAvailableOnDate(state, account, state.today),
        0
      )
  );
}

export interface UpcomingItem {
  date: string;
  label: string;
  amount: number;
  category: string;
  kind: TransactionKind;
  accountId: number;
  frequency: RecurrenceFrequency;
  recurrence: Recurrence;
}

export const RECURRENCE_FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  weekly: "Chaque semaine",
  monthly: "Chaque mois",
  quarterly: "Chaque trimestre",
  yearly: "Chaque année",
};

export function recurrenceFrequencyLabel(frequency: string): string {
  return RECURRENCE_FREQUENCY_LABELS[frequency as RecurrenceFrequency] || frequency;
}

export function advanceRecurrenceDate(isoDate: string, frequency: RecurrenceFrequency): string {
  if (frequency === "weekly") return addDaysIso(isoDate, 7);
  if (frequency === "monthly") return addMonthsIso(isoDate, 1);
  if (frequency === "quarterly") return addMonthsIso(isoDate, 3);
  return addMonthsIso(isoDate, 12);
}

export function recurrencePresetFromTransaction(
  transaction: Transaction
): Partial<RecurrenceInput> {
  return {
    label: transaction.label,
    amount: transaction.amount,
    kind: transaction.kind,
    categoryId: transaction.categoryId,
    accountId: transaction.accountId,
    toAccountId: transaction.toAccountId,
    toEnvelopeId: transaction.toEnvelopeId,
    creditId: transaction.creditId,
    note: transaction.note,
    frequency: "monthly",
    nextDate: advanceRecurrenceDate(transaction.date, "monthly"),
    endDate: null,
    active: true,
    fixed: true,
    sourceTransactionId: transaction.id,
  };
}

export type RecurrenceStatus = "active" | "paused" | "finished";

export function recurrenceStatus(recurrence: Recurrence): RecurrenceStatus {
  if (recurrence.endDate && recurrence.nextDate > recurrence.endDate) return "finished";
  return recurrence.active ? "active" : "paused";
}

export function recurrencePendingDates(recurrence: Recurrence, today: string): string[] {
  if (!recurrence.active) return [];
  const dates: string[] = [];
  let date = recurrence.nextDate;
  let guard = 0;
  while (date <= today && guard < 600) {
    if (recurrence.endDate && date > recurrence.endDate) break;
    dates.push(date);
    date = advanceRecurrenceDate(date, recurrence.frequency);
    guard += 1;
  }
  return dates;
}

export interface PendingRecurrence {
  recurrence: Recurrence;
  dates: string[];
}

export function pendingRecurrences(state: AppState): PendingRecurrence[] {
  const items: PendingRecurrence[] = [];
  for (const recurrence of state.recurrences) {
    if (!recurrence.active) continue;
    const dates = recurrencePendingDates(recurrence, state.today);
    if (dates.length > 0) items.push({ recurrence, dates });
  }
  return items.sort(
    (a, b) =>
      (a.dates[0] || "").localeCompare(b.dates[0] || "") ||
      a.recurrence.label.localeCompare(b.recurrence.label)
  );
}

export function dueRecurrenceCount(state: AppState): number {
  return pendingRecurrences(state).reduce((total, item) => total + item.dates.length, 0);
}

export function recurrenceAccountLabel(state: AppState, recurrence: Recurrence): string {
  const source = accountById(state, recurrence.accountId)?.name || "Compte supprimé";
  if (recurrence.kind !== "transfer") return source;
  const destination = recurrence.toAccountId
    ? accountById(state, recurrence.toAccountId)?.name
    : envelopeById(state, recurrence.toEnvelopeId)?.name;
  return destination ? `${source} → ${destination}` : source;
}

export function recurrenceCategory(
  state: AppState,
  recurrence: Recurrence
): { name: string; color: string } {
  if (recurrence.kind === "transfer") return { name: "Transfert", color: "#4b7c9b" };
  const category = categoryById(state, recurrence.categoryId);
  return {
    name: category?.name || "Sans catégorie",
    color: category?.color || "#7d8b82",
  };
}

export function upcomingRecurring(state: AppState, days = 14): UpcomingItem[] {
  const today = state.today;
  const end = addDaysIso(today, days);
  const items: UpcomingItem[] = [];

  for (const recurrence of state.recurrences) {
    if (!recurrence.active) continue;
    if (recurrence.endDate && recurrence.nextDate > recurrence.endDate) continue;
    if (recurrence.nextDate < today || recurrence.nextDate > end) continue;
    const category = recurrenceCategory(state, recurrence).name;
    items.push({
      date: recurrence.nextDate,
      label: recurrence.label,
      amount: recurrence.amount,
      category,
      kind: recurrence.kind,
      accountId: recurrence.accountId,
      frequency: recurrence.frequency,
      recurrence,
    });
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

export interface CreditScheduleEntry {
  principal: number;
  interest: number;
  remaining: number;
}

export function creditSchedule(credit: Credit, months = 12): CreditScheduleEntry[] {
  let remaining = Math.max(credit.remaining, 0);
  const monthlyRate = credit.rate / 100 / 12;
  const schedule: CreditScheduleEntry[] = [];
  for (let index = 0; index < months; index += 1) {
    if (remaining <= 0 || credit.monthlyPayment <= 0) {
      schedule.push({ principal: 0, interest: 0, remaining });
      continue;
    }
    const interest = remaining * monthlyRate;
    const payment = Math.min(credit.monthlyPayment, remaining + interest);
    const principal = Math.max(0, Math.min(remaining, payment - interest));
    remaining = Math.max(0, remaining - principal);
    schedule.push({ principal: round2(principal), interest: round2(interest), remaining: round2(remaining) });
  }
  return schedule;
}

export function nextCreditPaymentDate(credit: Credit, today: string): string {
  const start = parseDate(credit.startDate);
  const desiredDay = start.getDate();
  const todayDate = parseDate(today);
  let year = todayDate.getFullYear();
  let month = todayDate.getMonth();
  let candidate = new Date(year, month, Math.min(desiredDay, daysInMonth(monthKey(new Date(year, month, 1)))), 12);
  if (candidate < new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate(), 0)) {
    month += 1;
    candidate = new Date(year, month, Math.min(desiredDay, daysInMonth(monthKey(new Date(year, month, 1)))), 12);
  }
  return toIsoDate(candidate);
}

export function formatPaymentDate(isoDate: string): string {
  return capitalize(dayMonthLongFormatter.format(parseDate(isoDate)));
}

export function nextCreditPaymentLabel(credit: Credit, today: string): string {
  const next = nextCreditPaymentDate(credit, today);
  const date = parseDate(next);
  return `${date.getDate()} ${monthFormatter.format(date)}`;
}

export function creditPaidPercent(credit: Credit): number {
  if (credit.initialAmount <= 0) return 0;
  return Math.max(0, Math.min(100, ((credit.initialAmount - credit.remaining) / credit.initialAmount) * 100));
}

export function totalCreditMonthlyPayment(state: AppState): number {
  return round2(state.credits.reduce((total, credit) => total + credit.monthlyPayment, 0));
}

export function totalCreditRemaining(state: AppState): number {
  return round2(state.credits.reduce((total, credit) => total + credit.remaining, 0));
}

export function latestSnapshot(state: AppState): Snapshot | undefined {
  return state.snapshots.slice().sort((a, b) => a.month.localeCompare(b.month)).at(-1);
}

export function snapshotSeries(state: AppState, limit = 12): Snapshot[] {
  return state.snapshots
    .slice()
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-limit);
}

export function previousSnapshot(state: AppState): Snapshot | undefined {
  const currentMonth = state.currentMonth;
  return state.snapshots
    .filter((snapshot) => snapshot.month < currentMonth)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
}

export function currentNetWorthChange(state: AppState): number {
  const current = netWorth(state);
  const previous = previousSnapshot(state);
  return previous ? round2(current - previous.value) : 0;
}

export function envelopeKindLabel(kind: string): string {
  return ENVELOPE_KIND_LABELS[kind as EnvelopeKind] || kind;
}

export function accountKindLabel(kind: string): string {
  return ACCOUNT_KIND_LABELS[kind as AccountKind] || kind;
}

export function transactionKindLabel(kind: TransactionKind): string {
  if (kind === "expense") return "Dépense";
  if (kind === "income") return "Revenu";
  return "Transfert";
}

export function transactionCategory(state: AppState, transaction: Transaction): { name: string; color: string } {
  if (transaction.kind === "transfer") return { name: "Transfert", color: "#4b7c9b" };
  const category = categoryById(state, transaction.categoryId);
  return {
    name: category?.name || "Sans catégorie",
    color: category?.color || "#7d8b82",
  };
}

export type ProjectionScenarioKey = "prudent" | "realiste" | "volontariste";

export interface CustomProjectionInput {
  savingsMonthly: number;
  annualReturn: number;
  lumpSum?: number;
  label?: string;
}

export const PROJECTION_SCENARIOS: Array<{
  key: ProjectionScenarioKey;
  label: string;
  savingsFactor: number;
  annualReturn: number;
}> = [
  { key: "prudent", label: "Prudent", savingsFactor: 0.8, annualReturn: 2 },
  { key: "realiste", label: "Réaliste", savingsFactor: 1, annualReturn: 4 },
  { key: "volontariste", label: "Volontariste", savingsFactor: 1.3, annualReturn: 6 },
];

export interface ProjectionMilestone {
  dateLabel: string;
  title: string;
  detail: string;
}

export interface ProjectionResult {
  key: ProjectionScenarioKey | "custom";
  label: string;
  savingsMonthly: number;
  annualReturn: number;
  lumpSum: number;
  savingsTotal: number;
  principalTotal: number;
  investmentGain: number;
  start: number;
  final: number;
  delta: number;
  percent: number;
  series: number[];
  months: string[];
  target: number;
  targetMonthIndex: number;
  targetMilestone: ProjectionMilestone;
  creditMilestones: ProjectionMilestone[];
}

function milestoneStep(current: number): number {
  if (current < 20000) return 5000;
  if (current < 100000) return 10000;
  if (current < 1000000) return 50000;
  return 100000;
}

function nextMilestoneTarget(current: number): number {
  if (current < 0) return 0;
  const step = milestoneStep(Math.max(current, 1000));
  return Math.round((Math.floor(current / step) + 1) * step);
}

function buildProjectionResult(
  state: AppState,
  key: ProjectionScenarioKey | "custom",
  label: string,
  savingsMonthly: number,
  annualReturn: number,
  lumpSum = 0
): ProjectionResult {
  const cleanSavings = round2(Math.max(0, savingsMonthly));
  const cleanReturn = Math.max(-20, Math.min(30, annualReturn));
  const cleanLump = round2(Math.max(0, lumpSum));
  const start = netWorth(state);
  const investedStart = round2(
    investmentEnvelopes(state).reduce((total, envelope) => total + envelopeValue(envelope), 0)
  );
  const otherStart = round2(start - investedStart);
  const monthlyRate = Math.pow(1 + cleanReturn / 100, 1 / 12) - 1;
  const schedules = state.credits.map((credit) => creditSchedule(credit, 12));
  const principalByMonth = Array.from({ length: 12 }, (_, index) =>
    round2(schedules.reduce((total, schedule) => total + (schedule[index]?.principal || 0), 0))
  );
  const principalTotal = round2(principalByMonth.reduce((total, value) => total + value, 0));

  const months: string[] = [state.currentMonth];
  for (let index = 1; index <= 12; index += 1) months.push(monthShift(state.currentMonth, index));

  let investments = investedStart;
  let other = otherStart;
  const series = [start];
  for (let index = 0; index < 12; index += 1) {
    const extra = index === 0 ? cleanLump : 0;
    investments = (investments + extra) * (1 + monthlyRate) + cleanSavings;
    other += principalByMonth[index];
    series.push(round2(investments + other));
  }

  const final = round2(series[series.length - 1]);
  const savingsTotal = round2(cleanSavings * 12 + cleanLump);
  const target = nextMilestoneTarget(start);
  const targetIndex = series.findIndex((value) => value >= target);
  const targetLabel =
    targetIndex >= 0
      ? formatMonthLong(months[targetIndex])
      : `après ${formatMonthLong(months[months.length - 1])}`;
  const targetMilestone: ProjectionMilestone = {
    dateLabel: targetLabel,
    title: target === 0 ? "Retour à l’équilibre" : `Cap des ${formatMoney(target)}`,
    detail:
      targetIndex >= 0
        ? "Le patrimoine net passe ce seuil."
        : "Ce seuil n’est pas atteint dans les 12 prochains mois de ce scénario.",
  };

  const creditMilestones = state.credits
    .filter((credit) => credit.endDate.slice(0, 7) >= state.currentMonth)
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
    .slice(0, 2)
    .map((credit) => ({
      dateLabel: formatMonthLong(credit.endDate.slice(0, 7)),
      title: `${credit.name} soldé`,
      detail: `${formatMoney(credit.monthlyPayment)} par mois libérés pour l’épargne.`,
    }));

  return {
    key,
    label,
    savingsMonthly: cleanSavings,
    annualReturn: cleanReturn,
    lumpSum: cleanLump,
    savingsTotal,
    principalTotal,
    investmentGain: round2(final - start - savingsTotal - principalTotal),
    start,
    final,
    delta: round2(final - start),
    percent: start !== 0 ? round2(((final - start) / start) * 100) : 0,
    series,
    months,
    target,
    targetMonthIndex: targetIndex,
    targetMilestone,
    creditMilestones,
  };
}

export function getProjection(state: AppState, scenarioKey: ProjectionScenarioKey): ProjectionResult {
  const scenario = PROJECTION_SCENARIOS.find((item) => item.key === scenarioKey) || PROJECTION_SCENARIOS[1];
  const monthlySummary = budgetSummary(state, state.currentMonth);
  const savingsBase = Math.max(
    0,
    monthlySummary.netIncome - monthlySummary.fixedTotal - monthlySummary.totalBudget
  );
  const savingsMonthly = round2(savingsBase * scenario.savingsFactor);
  return buildProjectionResult(state, scenario.key, scenario.label, savingsMonthly, scenario.annualReturn, 0);
}

export function simulateProjection(state: AppState, input: CustomProjectionInput): ProjectionResult {
  return buildProjectionResult(
    state,
    "custom",
    input.label ?? "Personnalisé",
    input.savingsMonthly,
    input.annualReturn,
    input.lumpSum ?? 0
  );
}

export function projectionXAxis(months: string[]): Array<{ index: number; label: string }> {
  const last = months.length - 1;
  const indices = last <= 4 ? Array.from({ length: last + 1 }, (_, index) => index) : [0, Math.round(last / 3), Math.round((last * 2) / 3), last];
  return indices.map((index) => ({
    index,
    label: formatMonthShortYear(months[index]),
  }));
}

export function snapshotXAxis(months: string[]): Array<{ index: number; label: string }> {
  const last = months.length - 1;
  if (last <= 0) return [{ index: 0, label: formatMonthShort(months[0]) }];
  const count = Math.min(5, months.length);
  const indices = new Set<number>();
  for (let tick = 0; tick < count; tick += 1) {
    indices.add(Math.round((tick * last) / (count - 1)));
  }
  return Array.from(indices)
    .sort((a, b) => a - b)
    .map((index) => ({ index, label: formatMonthShort(months[index]) }));
}

export function accountKindOptions(): AccountKind[] {
  return ["checking", "savings", "cash", "vehicle", "property", "other_asset"];
}

export function envelopeKindOptions(): EnvelopeKind[] {
  return ["pea", "av", "cto", "other", "provision"];
}
