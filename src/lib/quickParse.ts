import { normalizeText, parseAmount, round2 } from "./domain";
import type { Category, TransactionKind } from "./types";

export interface ParsedQuickTransaction {
  label: string;
  amount: number;
  kind: Exclude<TransactionKind, "transfer">;
  category: Category | null;
  categoryQuery: string | null;
}

/**
 * Parse une saisie express en langage naturel du type :
 *   "Boulangerie 6,40 #Alimentation"
 *   "Carrefour 42.80€ #alim"
 *   "+320 Mission freelance #Freelance"
 */
export function parseQuickTransaction(
  raw: string,
  categories: Category[]
): ParsedQuickTransaction | null {
  const input = raw.trim();
  if (!input) return null;

  const hashtagMatch = input.match(/#([^\s#]+)/);
  const categoryQuery = hashtagMatch ? hashtagMatch[1] : null;
  const withoutTag = hashtagMatch
    ? `${input.slice(0, hashtagMatch.index)} ${input.slice((hashtagMatch.index ?? 0) + hashtagMatch[0].length)}`.trim()
    : input;

  // Match a signed or unsigned euro amount token (e.g. "6,40", "+320", "-18.50€", "45 €")
  const amountRegex = /(?:^|\s)([+-])?\s*(\d+(?:[.,]\d{1,2})?)\s*€?(?=\s|$)/g;
  let chosenMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = amountRegex.exec(withoutTag)) !== null) {
    chosenMatch = match;
  }
  if (!chosenMatch) return null;

  const sign = chosenMatch[1] ?? "";
  const parsedAmount = parseAmount(chosenMatch[2]);
  if (parsedAmount === null || parsedAmount <= 0) return null;

  const kind: Exclude<TransactionKind, "transfer"> = sign === "+" ? "income" : "expense";
  const matchStart = chosenMatch.index;
  const matchEnd = matchStart + chosenMatch[0].length;
  const rawLabel = `${withoutTag.slice(0, matchStart)} ${withoutTag.slice(matchEnd)}`
    .replace(/\s+/g, " ")
    .trim();

  if (!rawLabel) return null;

  const pool = categories.filter((cat) => cat.kind === kind && !cat.withholding);
  let category: Category | null = null;

  if (categoryQuery) {
    const needle = normalizeText(categoryQuery);
    category =
      pool.find((cat) => normalizeText(cat.name) === needle) ??
      pool.find((cat) => normalizeText(cat.name).startsWith(needle)) ??
      pool.find((cat) => normalizeText(cat.name).includes(needle)) ??
      null;
  }

  if (!category && pool.length > 0) {
    const preferredNames =
      kind === "income"
        ? ["Autres revenus", "Freelance", "Salaire"]
        : ["Divers", "Autres", "Alimentation"];
    for (const preferred of preferredNames) {
      const matchCategory = pool.find(
        (cat) => normalizeText(cat.name) === normalizeText(preferred)
      );
      if (matchCategory) {
        category = matchCategory;
        break;
      }
    }
    if (!category) category = pool[0] ?? null;
  }

  return {
    label: rawLabel,
    amount: round2(parsedAmount),
    kind,
    category,
    categoryQuery,
  };
}
