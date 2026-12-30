import type { ShoppingProduct } from "./types";

export type UnitFamily = "mass" | "volume" | "count" | "other";

export type UnitProductMetrics = Pick<
  ShoppingProduct,
  "unitWeightG" | "densityGPerMl"
>;

const MASS_TO_G: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
};

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  cl: 10,
  dl: 100,
  l: 1000,
};

const COUNT_ALIASES = new Set(["pièce", "piece", "pièces", "pieces", "pce"]);

const DISCRETE_PACK_UNITS = new Set([
  "paquet",
  "boîte",
  "boite",
  "brique",
  "bouteille",
  "pot",
  "sachet",
  "plaquette",
  "tube",
  "flacon",
  "bidon",
  "conserve",
  "barquette",
  "filet",
  "pack",
  "rouleau",
  "savon",
  "pièce",
  "piece",
]);

export function normalizeUnit(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (COUNT_ALIASES.has(clean)) return "pièce";
  return clean;
}

export function unitFamily(raw: string): UnitFamily {
  const normalized = normalizeUnit(raw);
  if (normalized in MASS_TO_G) return "mass";
  if (normalized in VOLUME_TO_ML) return "volume";
  if (normalized === "pièce") return "count";
  return "other";
}

function positive(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** Indique si deux unités peuvent être converties l’une vers l’autre pour ce produit. */
export function unitsCompatible(
  left: string,
  right: string,
  product?: UnitProductMetrics | null
): boolean {
  const ln = normalizeUnit(left);
  const rn = normalizeUnit(right);
  if (ln === rn) return true;
  const lf = unitFamily(ln);
  const rf = unitFamily(rn);
  if (lf === rf && lf !== "other") return true;
  const unitWeight = positive(product?.unitWeightG);
  const density = positive(product?.densityGPerMl);
  if (((lf === "count" && rf === "mass") || (lf === "mass" && rf === "count")) && unitWeight) {
    return true;
  }
  if (((lf === "mass" && rf === "volume") || (lf === "volume" && rf === "mass")) && density) {
    return true;
  }
  if (
    ((lf === "count" && rf === "volume") || (lf === "volume" && rf === "count")) &&
    unitWeight &&
    density
  ) {
    return true;
  }
  return false;
}

/**
 * Convertit une quantité d’une unité vers une autre.
 * `allowApproxDensity` autorise l’approximation 1 g ≈ 1 ml (utile en nutrition).
 */
export function convertQuantity(
  quantity: number,
  fromUnit: string,
  toUnit: string,
  product?: UnitProductMetrics | null,
  options?: { allowApproxDensity?: boolean }
): { value: number; approximate: boolean } | null {
  if (!Number.isFinite(quantity)) return null;
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (from === to) return { value: quantity, approximate: false };

  const fromFamily = unitFamily(from);
  const toFamily = unitFamily(to);

  if (fromFamily === "mass" && toFamily === "mass") {
    return {
      value: (quantity * MASS_TO_G[from]) / MASS_TO_G[to],
      approximate: false,
    };
  }
  if (fromFamily === "volume" && toFamily === "volume") {
    return {
      value: (quantity * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to],
      approximate: false,
    };
  }

  const unitWeight = positive(product?.unitWeightG);
  const density = positive(product?.densityGPerMl);
  const allowApprox = options?.allowApproxDensity ?? false;

  if (fromFamily === "count" && toFamily === "mass" && unitWeight) {
    return {
      value: (quantity * unitWeight) / MASS_TO_G[to],
      approximate: false,
    };
  }
  if (fromFamily === "mass" && toFamily === "count" && unitWeight) {
    return {
      value: (quantity * MASS_TO_G[from]) / unitWeight,
      approximate: false,
    };
  }

  if (fromFamily === "mass" && toFamily === "volume") {
    if (density) {
      const grams = quantity * MASS_TO_G[from];
      const ml = grams / density;
      return { value: ml / VOLUME_TO_ML[to], approximate: false };
    }
    if (allowApprox) {
      const grams = quantity * MASS_TO_G[from];
      return { value: grams / VOLUME_TO_ML[to], approximate: true };
    }
    return null;
  }
  if (fromFamily === "volume" && toFamily === "mass") {
    if (density) {
      const ml = quantity * VOLUME_TO_ML[from];
      const grams = ml * density;
      return { value: grams / MASS_TO_G[to], approximate: false };
    }
    if (allowApprox) {
      const ml = quantity * VOLUME_TO_ML[from];
      return { value: ml / MASS_TO_G[to], approximate: true };
    }
    return null;
  }

  if (fromFamily === "count" && toFamily === "volume" && unitWeight) {
    const grams = quantity * unitWeight;
    if (density) {
      return { value: grams / density / VOLUME_TO_ML[to], approximate: false };
    }
    if (allowApprox) {
      return { value: grams / VOLUME_TO_ML[to], approximate: true };
    }
    return null;
  }
  if (fromFamily === "volume" && toFamily === "count" && unitWeight) {
    const ml = quantity * VOLUME_TO_ML[from];
    if (density) {
      return { value: (ml * density) / unitWeight, approximate: false };
    }
    if (allowApprox) {
      return { value: ml / unitWeight, approximate: true };
    }
    return null;
  }

  return null;
}

/** Liste les unités sélectionnables compatibles avec un produit. */
export function compatibleUnitChoices(
  baseUnit: string,
  product?: UnitProductMetrics | null,
  current?: string
): string[] {
  const family = unitFamily(baseUnit);
  const choices = new Set<string>();
  const hasUnitWeight = Boolean(positive(product?.unitWeightG));
  const hasDensity = Boolean(positive(product?.densityGPerMl));

  if (family === "mass") {
    choices.add("g");
    choices.add("kg");
    if (hasUnitWeight) choices.add("pièce");
    if (hasDensity) {
      choices.add("ml");
      choices.add("cl");
      choices.add("L");
    }
  } else if (family === "volume") {
    choices.add("ml");
    choices.add("cl");
    choices.add("L");
    if (hasDensity) {
      choices.add("g");
      choices.add("kg");
    }
    if (hasUnitWeight && hasDensity) choices.add("pièce");
  } else if (family === "count") {
    choices.add("pièce");
    if (hasUnitWeight) {
      choices.add("g");
      choices.add("kg");
    }
  } else {
    if (baseUnit.trim()) choices.add(baseUnit.trim());
    choices.add("g");
    choices.add("kg");
    choices.add("ml");
    choices.add("cl");
    choices.add("L");
    choices.add("pièce");
  }

  if (current?.trim()) choices.add(current.trim());
  return [...choices];
}

/** Indique si un conditionnement s’achète par unités entières en rayon (paquet, boîte…). */
export function isDiscretePackUnit(unit: string): boolean {
  const clean = unit.trim().toLowerCase();
  return DISCRETE_PACK_UNITS.has(clean);
}
