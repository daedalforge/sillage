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

export function buildImportRows(
  transactions: ParsedBankTransaction[],
  targetAccountId: number,
  existingTransactions: Transaction[]
): ImportPreviewRow[] {
  const candidateKeys = new Set(transactions.map((transaction) => transaction.key));
  const importedKeys = new Set<string>();
  const existingCounts = new Map<string, { count: number; label: string }>();
  for (const transaction of existingTransactions) {
    const effect = accountEffect(transaction, targetAccountId);
    if (effect === 0) continue;
    if (transaction.importKey && candidateKeys.has(transaction.importKey)) {
      if (transaction.accountId === targetAccountId) {
        importedKeys.add(transaction.importKey);
      }
      continue;
    }
    const matchKey = `${transaction.date}|${Math.round(effect * 100)}`;
    const entry = existingCounts.get(matchKey);
    if (entry) entry.count += 1;
    else existingCounts.set(matchKey, { count: 1, label: transaction.label });
  }
  return transactions.map((transaction) => {
    if (importedKeys.has(transaction.key)) {
      return { ...transaction, status: "imported", selected: false };
    }
    const matchKey = `${transaction.date}|${Math.round(transaction.amount * 100)}`;
    const match = existingCounts.get(matchKey);
    if (match && match.count > 0) {
      match.count -= 1;
      return {
        ...transaction,
        status: "similar",
        selected: false,
        similarLabel: match.label,
      };
    }
    return { ...transaction, status: "new", selected: true };
  });
}
