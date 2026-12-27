import { normalizeText } from "./domain";
import type { Transaction } from "./types";

export type BankImportFormat = "sg-csv" | "csv";

export interface ParsedBankTransaction {
  date: string;
  label: string;
  amount: number;
  key: string;
}

export interface ParsedBankExport {
  format: BankImportFormat;
  transactions: ParsedBankTransaction[];
  skipped: number;
  accountNumber: string | null;
  periodStart: string | null;
  periodEnd: string | null;
}

export type ImportRowStatus = "new" | "imported" | "similar";

export interface ImportPreviewRow extends ParsedBankTransaction {
  status: ImportRowStatus;
  selected: boolean;
  similarLabel?: string;
  similarDate?: string;
}

interface ColumnMap {
  date: number;
  label: number | null;
  detail: number | null;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  currency: number | null;
}

interface HeaderMatch {
  rows: string[][];
  delimiter: string;
  headerIndex: number;
  columns: ColumnMap;
  score: number;
  societeGenerale: boolean;
}

const DELIMITERS = [";", "\t", ","];
const HEADER_SCAN_LIMIT = 40;
const SIMILAR_DATE_WINDOW_DAYS = 7;
const SIMILAR_GROUP_WINDOW_DAYS = 40;
const MAX_SIMILAR_GROUP_SIZE = 4;

// Mots présents dans les libellés bancaires qui ne désignent pas le commerçant.
// Ils sont ignorés pour comparer un libellé de relevé et un libellé saisi à la main.
const LABEL_NOISE_WORDS = new Set([
  "achat",
  "au",
  "aux",
  "avec",
  "beneficiaire",
  "cb",
  "carte",
  "cie",
  "commerce",
  "compte",
  "cpt",
  "creancier",
  "date",
  "de",
  "des",
  "donneur",
  "du",
  "echeance",
  "electronique",
  "emis",
  "emise",
  "en",
  "et",
  "eur",
  "euro",
  "euros",
  "europe",
  "europeen",
  "europeenne",
  "facture",
  "frais",
  "fr",
  "iban",
  "id",
  "instantane",
  "instantanee",
  "la",
  "le",
  "les",
  "madame",
  "mandat",
  "mer",
  "message",
  "mlle",
  "mme",
  "monsieur",
  "motif",
  "mr",
  "no",
  "normale",
  "normales",
  "num",
  "numero",
  "operation",
  "operations",
  "ordre",
  "par",
  "paiement",
  "pour",
  "prelevement",
  "prelevements",
  "pret",
  "ref",
  "reference",
  "rum",
  "sans",
  "sepa",
  "solde",
  "societe",
  "ste",
  "sur",
  "total",
  "un",
  "une",
  "valeur",
  "vir",
  "virement",
  "virements",
]);

function normalizeHeader(value: string): string {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const pushRow = () => {
    row.push(field);
    field = "";
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      pushRow();
    } else {
      field += character;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

function findDateColumn(headers: string[]): number | null {
  const exact = headers.findIndex((header) =>
    ["date de l operation", "date operation", "date"].includes(header)
  );
  if (exact >= 0) return exact;
  const useful = headers.findIndex(
    (header) => header.includes("date") && !header.includes("valeur")
  );
  if (useful >= 0) return useful;
  const any = headers.findIndex((header) => header.includes("date"));
  return any >= 0 ? any : null;
}

function findColumn(
  headers: string[],
  exact: string[],
  contains: string[] = []
): number | null {
  for (const name of exact) {
    const index = headers.indexOf(name);
    if (index >= 0) return index;
  }
  for (const needle of contains) {
    const index = headers.findIndex((header) => header.includes(needle));
    if (index >= 0) return index;
  }
  return null;
}

function detectColumns(row: string[]): ColumnMap | null {
  if (row.length < 2) return null;
  const headers = row.map(normalizeHeader);
  const date = findDateColumn(headers);
  if (date === null) return null;
  const amount = findColumn(
    headers,
    ["montant de l operation", "montant", "amount"],
    ["montant", "amount"]
  );
  const debit = findColumn(headers, ["debit"], ["debit"]);
  const credit = findColumn(headers, ["credit"], ["credit"]);
  if (amount === null && debit === null && credit === null) return null;
  const label = findColumn(
    headers,
    [
      "libelle",
      "libelle interbancaire",
      "interbank label",
      "description",
      "intitule",
      "label",
      "nature de l operation",
      "nature de transaction",
      "nature",
    ],
    ["libelle", "label", "description", "nature"]
  );
  const detail = findColumn(
    headers,
    ["detail de l ecriture", "detail", "commentaire", "comment", "memo", "info"],
    ["detail", "comment", "memo"]
  );
  if (label === null && detail === null) return null;
  const currency = findColumn(headers, ["devise", "currency"], ["devise", "currency"]);
  const used = new Set<number>([date]);
  for (const index of [label, detail, amount, debit, credit, currency]) {
    if (index === null) continue;
    if (used.has(index)) return null;
    used.add(index);
  }
  return { date, label, detail, amount, debit, credit, currency };
}

function isSocieteGeneraleHeader(row: string[]): boolean {
  const headers = row.map(normalizeHeader);
  return (
    headers.includes("date de l operation") &&
    headers.includes("libelle") &&
    headers.includes("detail de l ecriture") &&
    headers.includes("montant de l operation")
  );
}

function findHeaderMatch(text: string): HeaderMatch | null {
  let best: HeaderMatch | null = null;
  for (const delimiter of DELIMITERS) {
    const rows = parseCsv(text, delimiter);
    const limit = Math.min(rows.length, HEADER_SCAN_LIMIT);
    for (let headerIndex = 0; headerIndex < limit; headerIndex += 1) {
      const columns = detectColumns(rows[headerIndex]);
      if (!columns) continue;
      const societeGenerale = isSocieteGeneraleHeader(rows[headerIndex]);
      const score =
        [
          columns.date,
          columns.label,
          columns.detail,
          columns.amount,
          columns.debit,
          columns.credit,
          columns.currency,
        ].filter((value) => value !== null).length +
        (societeGenerale ? 20 : 0) +
        (delimiter === ";" ? 0.5 : 0);
      if (!best || score > best.score) {
        best = { rows, delimiter, headerIndex, columns, score, societeGenerale };
      }
    }
  }
  return best;
}

export function parseBankDate(raw: string): string | null {
  const value = raw.trim().replace(/\u00A0|\u202F/g, " ");
  if (!value) return null;
  const datePart = value.split(/[ T]/)[0] ?? "";
  let match = datePart.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  let year: number;
  let month: number;
  let day: number;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = datePart.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
    if (match[3].length === 2) year += 2000;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseBankAmount(raw: string): number | null {
  let value = raw.trim();
  if (!value) return null;
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (/(?:^|\d)\s*-\s*$/.test(value)) {
    negative = true;
    value = value.replace(/-\s*$/, "");
  }
  value = value
    .replace(/\u00A0|\u202F|\s/g, "")
    .replace(/−/g, "-")
    .replace(/[€$£]/g, "")
    .replace(/[A-Za-z]/g, "");
  if (value.startsWith("+")) value = value.slice(1);
  if (value.startsWith("-")) {
    negative = true;
    value = value.slice(1);
  }
  value = value.replace(/[^0-9.,]/g, "");
  if (!value) return null;
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      value = value.replace(/\./g, "").replace(/,/g, ".");
    } else {
      value = value.replace(/,/g, "");
    }
  } else if (lastComma >= 0) {
    const commaCount = (value.match(/,/g) ?? []).length;
    value = commaCount > 1 ? value.replace(/,/g, "") : value.replace(/,/g, ".");
  } else if (lastDot >= 0) {
    const dotCount = (value.match(/\./g) ?? []).length;
    if (dotCount > 1) value = value.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return negative ? -number : number;
}

function cleanLabel(value: string): string {
  return value.replace(/\u00A0|\u202F/g, " ").replace(/\s+/g, " ").trim();
}

function composeLabel(label: string, detail: string): string {
  const cleanLabelValue = cleanLabel(label);
  const cleanDetail = cleanLabel(detail);
  if (!cleanLabelValue) return cleanDetail;
  if (!cleanDetail) return cleanLabelValue;
  const labelText = normalizeText(cleanLabelValue);
  const detailText = normalizeText(cleanDetail);
  if (detailText.includes(labelText)) return cleanDetail;
  if (labelText.includes(detailText)) return cleanLabelValue;
  return `${cleanLabelValue} ${cleanDetail}`;
}

function amountFromDebitCredit(row: string[], columns: ColumnMap): number | null {
  const debitRaw = columns.debit !== null ? (row[columns.debit] ?? "") : "";
  const creditRaw = columns.credit !== null ? (row[columns.credit] ?? "") : "";
  const debit = debitRaw.trim() ? parseBankAmount(debitRaw) : null;
  const credit = creditRaw.trim() ? parseBankAmount(creditRaw) : null;
  if (debit === null && credit === null) return null;
  const debitValue = debit !== null ? Math.abs(debit) : 0;
  const creditValue = credit !== null ? Math.abs(credit) : 0;
  return creditValue - debitValue;
}

function extractSgMetadata(
  rows: string[][],
  headerIndex: number
): { accountNumber: string | null; periodStart: string | null; periodEnd: string | null } {
  let accountNumber: string | null = null;
  let periodStart: string | null = null;
  let periodEnd: string | null = null;
  for (let index = 0; index < headerIndex; index += 1) {
    const row = rows[index];
    for (const cell of row) {
      const cleaned = cell.trim().replace(/[="'\s]/g, "");
      if (accountNumber === null && /^\d{8,34}$/.test(cleaned)) {
        accountNumber = cleaned;
      }
    }
    if (periodStart === null) {
      const dates = row
        .map((cell) => parseBankDate(cell))
        .filter((date): date is string => date !== null);
      if (dates.length >= 2) {
        periodStart = dates[0];
        periodEnd = dates[1];
      }
    }
  }
  return { accountNumber, periodStart, periodEnd };
}

export function decodeBankFile(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseBankExport(content: string, filename = ""): ParsedBankExport {
  const text = content.replace(/^\uFEFF/, "");
  if (!text.trim()) {
    throw new Error("Le fichier est vide.");
  }
  if (/^\s*OFXHEADER\s*:/i.test(text) || /<STMTTRN>/i.test(text)) {
    throw new Error("Le format OFX n’est pas encore pris en charge. Exportez le relevé au format CSV.");
  }
  if (/^\s*!Type:/i.test(text)) {
    throw new Error("Le format QIF n’est pas encore pris en charge. Exportez le relevé au format CSV.");
  }

  const match = findHeaderMatch(text);
  if (!match) {
    const suffix = filename ? ` « ${filename} »` : "";
    throw new Error(`Le fichier${suffix} ne ressemble pas à un relevé bancaire CSV reconnu.`);
  }
  const { rows, headerIndex, columns, societeGenerale } = match;
  const metadata = societeGenerale
    ? extractSgMetadata(rows, headerIndex)
    : { accountNumber: null, periodStart: null, periodEnd: null };
  const transactions: ParsedBankTransaction[] = [];
  const occurrences = new Map<string, number>();
  let skipped = 0;

  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row) continue;
    const rawDate = columns.date < row.length ? row[columns.date] : "";
    const date = parseBankDate(rawDate);
    if (!date) continue;

    let amount = columns.amount !== null ? parseBankAmount(row[columns.amount] ?? "") : null;
    if ((amount === null || amount === 0) && (columns.debit !== null || columns.credit !== null)) {
      amount = amountFromDebitCredit(row, columns);
    }
    if (amount === null || amount === 0) {
      skipped += 1;
      continue;
    }

    if (columns.currency !== null) {
      const currency = (row[columns.currency] ?? "").trim().toUpperCase();
      if (currency && currency !== "EUR" && currency !== "€") {
        skipped += 1;
        continue;
      }
    }

    const labelValue = columns.label !== null ? (row[columns.label] ?? "") : "";
    const detailValue = columns.detail !== null ? (row[columns.detail] ?? "") : "";
    const label = composeLabel(labelValue, detailValue) || "Opération bancaire";
    const cents = Math.round(amount * 100);
    const base = `${date}|${cents}|${normalizeText(label)}`;
    const occurrence = occurrences.get(base) ?? 0;
    occurrences.set(base, occurrence + 1);
    transactions.push({
      date,
      label,
      amount: cents / 100,
      key: `csv-1|${base}|${occurrence}`,
    });
  }

  const dates = transactions.map((transaction) => transaction.date).sort();
  return {
    format: societeGenerale ? "sg-csv" : "csv",
    transactions,
    skipped,
    accountNumber: metadata.accountNumber,
    periodStart: metadata.periodStart ?? dates[0] ?? null,
    periodEnd: metadata.periodEnd ?? dates[dates.length - 1] ?? null,
  };
}

export function accountEffect(transaction: Transaction, targetAccountId: number): number {
  if (transaction.kind === "expense") {
    return transaction.accountId === targetAccountId ? -transaction.amount : 0;
  }
  if (transaction.kind === "income") {
    return transaction.accountId === targetAccountId ? transaction.amount : 0;
  }
  if (transaction.kind === "transfer") {
    if (transaction.accountId === targetAccountId) return -transaction.amount;
    if (transaction.toAccountId === targetAccountId) return transaction.amount;
  }
  return 0;
}

const DAY_MS = 86_400_000;

function labelTokens(label: string): Set<string> {
  const tokens = new Set<string>();
  for (const token of normalizeText(label).split(/[^a-z0-9]+/)) {
    if (token.length < 3) continue;
    if (!/[a-z]/.test(token)) continue;
    if (/^x\d+$/.test(token)) continue;
    if ((token.match(/\d/g) ?? []).length > 4) continue;
    if (LABEL_NOISE_WORDS.has(token)) continue;
    tokens.add(token);
  }
  return tokens;
}

function sharedTokenCount(left: Set<string>, right: Set<string>): number {
  if (left.size > right.size) [left, right] = [right, left];
  let shared = 0;
  for (const token of left) {
    if (right.has(token)) shared += 1;
  }
  return shared;
}

function dayValue(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function dayGap(left: number, right: number): number {
  return Math.abs(left - right) / DAY_MS;
}

interface ExistingImportEntry {
  index: number;
  transaction: Transaction;
  effectCents: number;
  day: number;
  tokens: Set<string>;
}

interface GroupScore {
  spread: number;
  future: number;
  averageGap: number;
  overlap: number;
  size: number;
}

function betterGroup(candidate: GroupScore, current: GroupScore | null): boolean {
  if (!current) return true;
  if (candidate.spread !== current.spread) return candidate.spread < current.spread;
  if (candidate.future !== current.future) return candidate.future < current.future;
  if (candidate.averageGap !== current.averageGap) return candidate.averageGap < current.averageGap;
  if (candidate.overlap !== current.overlap) return candidate.overlap > current.overlap;
  return candidate.size < current.size;
}

/**
 * Une ligne de relevé peut correspondre à plusieurs opérations déjà saisies :
 * par exemple un salaire viré net, éclaté en brut, retenues et virement d'épargne.
 * On ne retient que les groupes dont le libellé partage un mot significatif avec
 * la ligne importée, dont le solde net est identique et dont les opérations sont
 * de natures différentes.
 */
function findExistingGroup(
  rowDay: number,
  rowCents: number,
  rowTokens: Set<string>,
  existing: ExistingImportEntry[],
  usedExisting: Set<number>
): ExistingImportEntry[] | null {
  const pool = existing
    .filter(
      (entry) =>
        !usedExisting.has(entry.index) &&
        dayGap(entry.day, rowDay) <= SIMILAR_GROUP_WINDOW_DAYS &&
        sharedTokenCount(entry.tokens, rowTokens) > 0
    )
    .sort(
      (left, right) =>
        dayGap(left.day, rowDay) - dayGap(right.day, rowDay) ||
        right.transaction.id - left.transaction.id
    )
    .slice(0, 14);
  if (pool.length < 2) return null;

  const result: { best: { entries: ExistingImportEntry[]; score: GroupScore } | null } = {
    best: null,
  };
  const chosen: ExistingImportEntry[] = [];

  const visit = (start: number, sum: number): void => {
    if (chosen.length >= 2 && sum === rowCents) {
      if (new Set(chosen.map((entry) => entry.transaction.kind)).size > 1) {
        const days = chosen.map((entry) => entry.day);
        const score: GroupScore = {
          spread: dayGap(Math.max(...days), Math.min(...days)),
          future: chosen.some((entry) => entry.day > rowDay) ? 1 : 0,
          averageGap:
            chosen.reduce((total, entry) => total + dayGap(entry.day, rowDay), 0) /
            chosen.length,
          overlap: chosen.reduce(
            (total, entry) => total + sharedTokenCount(entry.tokens, rowTokens),
            0
          ),
          size: chosen.length,
        };
        if (betterGroup(score, result.best?.score ?? null)) {
          result.best = { entries: [...chosen], score };
        }
      }
      return;
    }
    if (chosen.length === MAX_SIMILAR_GROUP_SIZE) return;
    for (let index = start; index < pool.length; index += 1) {
      chosen.push(pool[index]);
      visit(index + 1, sum + pool[index].effectCents);
      chosen.pop();
    }
  };

  visit(0, 0);
  return result.best?.entries ?? null;
}

/**
 * Plusieurs lignes de relevé peuvent avoir été regroupées en une seule
 * opération, par exemple deux passages en boulangerie réunis sous un même
 * libellé. On retrouve le groupe dont la somme retombe sur l'opération existante.
 */
function findRowGroup(
  entry: ExistingImportEntry,
  rows: ImportPreviewRow[],
  rowDays: number[],
  rowTokens: Set<string>[],
  rowCents: number[]
): number[] | null {
  const pool = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row, index }) =>
        row.status === "new" &&
        dayGap(rowDays[index], entry.day) <= SIMILAR_DATE_WINDOW_DAYS &&
        sharedTokenCount(rowTokens[index], entry.tokens) > 0
    )
    .sort(
      (left, right) =>
        dayGap(rowDays[left.index], entry.day) -
          dayGap(rowDays[right.index], entry.day) ||
        left.index - right.index
    )
    .slice(0, 12);
  if (pool.length < 2) return null;

  const result: { best: { indices: number[]; score: GroupScore } | null } = {
    best: null,
  };
  const chosen: number[] = [];

  const visit = (start: number, sum: number): void => {
    if (chosen.length >= 2 && sum === entry.effectCents) {
      const days = chosen.map((index) => rowDays[index]);
      const score: GroupScore = {
        spread: dayGap(Math.max(...days), Math.min(...days)),
        future: 0,
        averageGap:
          chosen.reduce((total, index) => total + dayGap(rowDays[index], entry.day), 0) /
          chosen.length,
        overlap: chosen.reduce(
          (total, index) => total + sharedTokenCount(rowTokens[index], entry.tokens),
          0
        ),
        size: chosen.length,
      };
      if (betterGroup(score, result.best?.score ?? null)) {
        result.best = { indices: [...chosen], score };
      }
      return;
    }
    if (chosen.length === MAX_SIMILAR_GROUP_SIZE) return;
    for (let offset = start; offset < pool.length; offset += 1) {
      const index = pool[offset].index;
      chosen.push(index);
      visit(offset + 1, sum + rowCents[index]);
      chosen.pop();
    }
  };

  visit(0, 0);
  return result.best?.indices ?? null;
}

export function buildImportRows(
  transactions: ParsedBankTransaction[],
  targetAccountId: number,
  existingTransactions: Transaction[]
): ImportPreviewRow[] {
  const rows: ImportPreviewRow[] = transactions.map((transaction) => ({
    ...transaction,
    status: "new",
    selected: true,
  }));
  const rowByKey = new Map(rows.map((row, index) => [row.key, index]));
  const rowKeys = new Set(rows.map((row) => row.key));
  const usedExisting = new Set<number>();

  const existing: ExistingImportEntry[] = [];
  existingTransactions.forEach((transaction, index) => {
    const effect = accountEffect(transaction, targetAccountId);
    if (effect === 0) return;
    const entry: ExistingImportEntry = {
      index,
      transaction,
      effectCents: Math.round(effect * 100),
      day: dayValue(transaction.date),
      tokens: labelTokens(transaction.label),
    };
    existing.push(entry);
    if (transaction.importKey && rowKeys.has(transaction.importKey)) {
      usedExisting.add(index);
      if (transaction.accountId === targetAccountId) {
        const rowIndex = rowByKey.get(transaction.importKey);
        if (rowIndex !== undefined) {
          rows[rowIndex] = {
            ...rows[rowIndex],
            status: "imported",
            selected: false,
          };
        }
      }
    }
  });
  const rowDays = rows.map((row) => dayValue(row.date));
  const rowTokens = rows.map((row) => labelTokens(row.label));
  const rowCents = rows.map((row) => Math.round(row.amount * 100));

  function markSimilar(row: ImportPreviewRow, label: string, date: string): void {
    row.status = "similar";
    row.selected = false;
    row.similarLabel = label;
    row.similarDate = date;
  }

  // 1. Même date et même montant, ou date proche et libellé reconnaissable.
  const pairs: Array<{
    rowIndex: number;
    entry: ExistingImportEntry;
    rank: number;
    gap: number;
    shared: number;
  }> = [];
  rows.forEach((row, rowIndex) => {
    if (row.status !== "new") return;
    for (const entry of existing) {
      if (usedExisting.has(entry.index) || entry.effectCents !== rowCents[rowIndex]) continue;
      const gap = dayGap(rowDays[rowIndex], entry.day);
      const shared = sharedTokenCount(rowTokens[rowIndex], entry.tokens);
      let rank: number;
      if (gap === 0) {
        rank = shared > 0 ? 0 : 1;
      } else if (gap <= SIMILAR_DATE_WINDOW_DAYS && shared > 0) {
        rank = 2;
      } else {
        continue;
      }
      pairs.push({ rowIndex, entry, rank, gap, shared });
    }
  });
  pairs.sort(
    (left, right) =>
      left.rank - right.rank ||
      left.gap - right.gap ||
      right.shared - left.shared ||
      left.rowIndex - right.rowIndex ||
      right.entry.transaction.id - left.entry.transaction.id
  );
  for (const pair of pairs) {
    const row = rows[pair.rowIndex];
    if (row.status !== "new" || usedExisting.has(pair.entry.index)) continue;
    markSimilar(row, pair.entry.transaction.label, pair.entry.transaction.date);
    usedExisting.add(pair.entry.index);
  }

  // 2. Une ligne de relevé déjà représentée par plusieurs opérations,
  //    par exemple un salaire net éclaté en plusieurs écritures.
  rows.forEach((row, rowIndex) => {
    if (row.status !== "new") return;
    const group = findExistingGroup(
      rowDays[rowIndex],
      rowCents[rowIndex],
      rowTokens[rowIndex],
      existing,
      usedExisting
    );
    if (!group) return;
    const representative = [...group].sort(
      (left, right) => Math.abs(right.effectCents) - Math.abs(left.effectCents)
    )[0];
    markSimilar(row, representative.transaction.label, representative.transaction.date);
    for (const entry of group) usedExisting.add(entry.index);
  });

  // 3. Plusieurs lignes de relevé déjà regroupées dans une seule opération.
  for (const entry of existing) {
    if (usedExisting.has(entry.index)) continue;
    const indices = findRowGroup(entry, rows, rowDays, rowTokens, rowCents);
    if (!indices) continue;
    for (const index of indices) {
      markSimilar(rows[index], entry.transaction.label, entry.transaction.date);
    }
    usedExisting.add(entry.index);
  }

  return rows;
}

export function suggestImportAccountId(
  transactions: ParsedBankTransaction[],
  accounts: Array<{ id: number }>,
  existingTransactions: Transaction[]
): number | null {
  if (transactions.length === 0) return null;
  let suggestion: number | null = null;
  let bestScore = 0;
  for (const account of accounts) {
    const rows = buildImportRows(transactions, account.id, existingTransactions);
    const score = rows.reduce((total, row) => {
      if (row.status === "imported") return total + 2;
      if (row.status === "similar") return total + 1;
      return total;
    }, 0);
    if (score > bestScore) {
      bestScore = score;
      suggestion = account.id;
    }
  }
  return suggestion;
}
