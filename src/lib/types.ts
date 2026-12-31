export type CategoryKind = "expense" | "income";
export type AccountKind = "checking" | "savings" | "cash" | "vehicle" | "property" | "other_asset";
export type TransactionKind = "expense" | "income" | "transfer";
export type EnvelopeKind = "pea" | "av" | "cto" | "other" | "provision";
export type RecurrenceFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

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
  | "categories"
  | "settings"
  | "finance-settings";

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
  symbol?: string;
  resolvedSymbol?: string;
  quantity?: number | null;
  investedAmount?: number | null;
  unitPrice?: number | null;
  quoteCurrency?: string;
  quotedAt?: string | null;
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
  symbol?: string;
  resolvedSymbol?: string;
  quantity?: number | null;
  investedAmount?: number | null;
  unitPrice?: number | null;
  quoteCurrency?: string;
  quotedAt?: string | null;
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
  confirmPhrase: string;
}

export interface ResetDataResult {
  state: AppState;
  safetyBackupPath: string;
}

export interface RestoreBackupResult {
  state: AppState;
  safetyBackupPath: string;
}

export interface QuoteLookupResult {
  symbol: string;
  resolvedSymbol: string;
  name: string | null;
  unitPrice: number;
  currency: string;
  quotedAt: string;
}

export interface RefreshQuotesResult {
  state: AppState;
  updatedCount: number;
  errors: string[];
}

export interface AuthSessionUser {
  storageId: string;
  sub: string;
  email: string;
  displayName: string;
  picture: string;
}

export interface SpaceMember {
  sub: string;
  storageId: string;
  email: string;
  displayName: string;
  picture: string;
  isOwner: boolean;
  isMe: boolean;
}

export interface OutgoingInvite {
  id: number;
  invitedEmail: string;
  invitedByName: string;
  createdAt: string;
  expiresAt: string;
}

export interface IncomingInvite {
  id: number;
  spaceStorageId: string;
  invitedByName: string;
  invitedByEmail: string;
  invitedEmail: string;
  createdAt: string;
  expiresAt: string;
}

export interface SpaceInfo {
  spaceStorageId: string;
  isOwner: boolean;
  isShared: boolean;
  ownerEmail: string;
  members: SpaceMember[];
  outgoingInvites: OutgoingInvite[];
  incomingInvites: IncomingInvite[];
}

export interface AcceptInviteResult {
  space: SpaceInfo;
  state: AppState;
}

export interface AuthSessionInfo {
  user: AuthSessionUser | null;
  space: SpaceInfo | null;
  loginUrl: string;
  logoutUrl: string;
  version: string;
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
  | { type: "month-goals"; month: string };
