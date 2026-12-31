import type {
  CookingMethod,
  MealTarget,
  MenuMeal,
  MenuSlot,
  MenuSlotItem,
  NutritionEntry,
  NutritionFoodState,
  NutritionGoals,
  Recipe,
  ShoppingLot,
  ShoppingProduct,
  ShoppingState,
  WeightBasis,
} from "./types";
import { convertQuantity, unitFamily } from "./units";

export interface MacroValues {
  energyKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
}

export interface FullNutrients extends MacroValues {
  waterG: number;
  sugarsG: number;
  fiberG: number;
  saltG: number;
  sodiumMg: number;
  calciumMg: number;
  ironMg: number;
  magnesiumMg: number;
  potassiumMg: number;
  vitaminCMg: number;
  vitaminEMg: number;
  vitaminDUg: number;
}

export interface MacroSplit {
  proteinPct: number;
  carbohydratePct: number;
  fatPct: number;
}

export interface CookingMethodPreset {
  id: CookingMethod;
  label: string;
  shortLabel: string;
  defaultYield: number;
  searchHints: string[];
}

export interface ProductMacroResult {
  macros: MacroValues;
  full: FullNutrients;
  approximate: boolean;
  effectiveQuantity: number;
  basis: NutritionEntry["basis"];
}

export interface IngredientNutritionDetail {
  productId: number;
  productName: string;
  quantity: number;
  unit: string;
  entryName: string | null;
  entrySource: NutritionEntry["source"] | null;
  foodState: NutritionFoodState | null;
  cookingMethod: CookingMethod | null;
  weightBasis: WeightBasis;
  yieldFactor: number;
  effectiveQuantity: number | null;
  basis: NutritionEntry["basis"] | null;
  full: FullNutrients | null;
  approximate: boolean;
  warning: string | null;
}

export interface RecipeNutrition {
  total: MacroValues | null;
  perPortion: MacroValues | null;
  fullTotal: FullNutrients | null;
  fullPerPortion: FullNutrients | null;
  macroSplit: MacroSplit | null;
  items: IngredientNutritionDetail[];
  missing: string[];
  warnings: string[];
  approximate: boolean;
}

export interface MenuDayNutrition {
  total: MacroValues | null;
  fullTotal: FullNutrients | null;
  macroSplit: MacroSplit | null;
  portions: number;
  meals: number;
  itemCount: number;
  missing: string[];
  warnings: string[];
  approximate: boolean;
}

export interface MenuWeekNutrition {
  days: MenuDayNutrition[];
  activeDays: number;
  average: MacroValues | null;
  fullAverage: FullNutrients | null;
  macroSplit: MacroSplit | null;
}

/**
 * Facteurs énergétiques standards (Atwater / Règlement UE INCO 1169/2011 / ANSES).
 * Les fibres fermentescibles sont comptées à 2 kcal/g.
 */
export const KCAL_PER_GRAM = {
  protein: 4,
  carbohydrate: 4,
  fat: 9,
  fiber: 2,
} as const;

export interface MacroPercentSplit {
  proteinPct: number;
  carbohydratePct: number;
  fatPct: number;
  fiberPct: number;
}

export interface NutritionGoalPreset {
  id: string;
  label: string;
  tagline: string;
  defaultKcal: number;
  split: MacroPercentSplit;
  saltG: number;
  source: string;
  note: string;
}

/**
 * Pré-réglages fondés sur les recommandations ANSES, OMS, IOM/NASEM et ISSN.
 * La somme P% + G% + L% + Fibres% vaut exactement 100 % pour chaque profil.
 */
export const NUTRITION_GOAL_PRESETS: NutritionGoalPreset[] = [
  {
    id: "balanced-anses",
    label: "Équilibré",
    tagline: "Référence adulte",
    defaultKcal: 2000,
    split: { proteinPct: 17, carbohydratePct: 45, fatPct: 35, fiberPct: 3 },
    saltG: 5,
    source: "ANSES · OMS",
    note: "Référence adulte ANSES (P 10–20 %, G 40–55 %, L 35–40 %, fibres ≈ 30 g/j à 2000 kcal, sel ≤ 5 g/j).",
  },
  {
    id: "fat-loss",
    label: "Perte de gras",
    tagline: "Sèche · satiété",
    defaultKcal: 1800,
    split: { proteinPct: 30, carbohydratePct: 36, fatPct: 30, fiberPct: 4 },
    saltG: 5,
    source: "ISSN (Diets & Body Composition)",
    note: "Protéines élevées pour préserver la masse maigre et la satiété en déficit calorique ; fibres renforcées.",
  },
  {
    id: "muscle-gain",
    label: "Prise de muscle",
    tagline: "Surplus léger",
    defaultKcal: 2600,
    split: { proteinPct: 24, carbohydratePct: 48, fatPct: 25, fiberPct: 3 },
    saltG: 5,
    source: "ISSN (Protein & Exercise)",
    note: "Glucides prioritaires pour recharger le glycogène et soutenir l’entraînement ; apport protéique soutenu.",
  },
  {
    id: "recomposition",
    label: "Recomposition",
    tagline: "Maintien actif",
    defaultKcal: 2200,
    split: { proteinPct: 28, carbohydratePct: 42, fatPct: 27, fiberPct: 3 },
    saltG: 5,
    source: "ISSN · ACSM",
    note: "Autour du maintien calorique : protéines élevées pour gagner du muscle tout en limitant la masse grasse.",
  },
  {
    id: "low-carb",
    label: "Low-carb modéré",
    tagline: "Glucides réduits",
    defaultKcal: 1900,
    split: { proteinPct: 25, carbohydratePct: 26, fatPct: 45, fiberPct: 4 },
    saltG: 5,
    source: "Approche modérée · IOM",
    note: "Glucides abaissés au profit des lipides (insaturés de préférence) et des fibres pour le contrôle glycémique.",
  },
  {
    id: "endurance",
    label: "Endurance",
    tagline: "Effort prolongé",
    defaultKcal: 2800,
    split: { proteinPct: 18, carbohydratePct: 55, fatPct: 24, fiberPct: 3 },
    saltG: 5,
    source: "ACSM · ISSN",
    note: "Part glucidique élevée pour maximiser les réserves de glycogène lors d’entraînements longs et fréquents.",
  },
];

export function macroPercentTotal(split: {
  proteinPct: number | null;
  carbohydratePct: number | null;
  fatPct: number | null;
  fiberPct: number | null;
}): number {
  const sum =
    (split.proteinPct ?? 0) +
    (split.carbohydratePct ?? 0) +
    (split.fatPct ?? 0) +
    (split.fiberPct ?? 0);
  return Math.round(sum * 10) / 10;
}

/**
 * Convertit des pourcentages d'énergie (% kcal) en grammes journaliers arrondis.
 * Un champ `null` ou une énergie <= 0 renvoie `null`.
 */
export function goalsFromPercentages(
  energyKcal: number | null,
  split: {
    proteinPct: number | null;
    carbohydratePct: number | null;
    fatPct: number | null;
    fiberPct: number | null;
  }
): Pick<NutritionGoals, "proteinG" | "carbohydrateG" | "fatG" | "fiberG"> {
  if (energyKcal === null || !Number.isFinite(energyKcal) || energyKcal <= 0) {
    return {
      proteinG: null,
      carbohydrateG: null,
      fatG: null,
      fiberG: null,
    };
  }
  const toGrams = (pct: number | null, kcalPerG: number): number | null => {
    if (pct === null || !Number.isFinite(pct) || pct < 0) return null;
    return Math.round(((energyKcal * pct) / 100) / kcalPerG);
  };
  return {
    proteinG: toGrams(split.proteinPct, KCAL_PER_GRAM.protein),
    carbohydrateG: toGrams(split.carbohydratePct, KCAL_PER_GRAM.carbohydrate),
    fatG: toGrams(split.fatPct, KCAL_PER_GRAM.fat),
    fiberG: toGrams(split.fiberPct, KCAL_PER_GRAM.fiber),
  };
}

/**
 * Convertit des objectifs en grammes en pourcentages d'énergie (% kcal).
 * Si l'énergie est absente ou nulle, les pourcentages sont `null`.
 */
export function percentagesFromGoals(
  energyKcal: number | null,
  goals: Pick<NutritionGoals, "proteinG" | "carbohydrateG" | "fatG" | "fiberG">
): {
  proteinPct: number | null;
  carbohydratePct: number | null;
  fatPct: number | null;
  fiberPct: number | null;
  totalPct: number;
} {
  if (energyKcal === null || !Number.isFinite(energyKcal) || energyKcal <= 0) {
    return {
      proteinPct: null,
      carbohydratePct: null,
      fatPct: null,
      fiberPct: null,
      totalPct: 0,
    };
  }
  const toPct = (grams: number | null, kcalPerG: number): number | null => {
    if (grams === null || !Number.isFinite(grams) || grams < 0) return null;
    return Math.round(((grams * kcalPerG) / energyKcal) * 1000) / 10;
  };
  const result = {
    proteinPct: toPct(goals.proteinG, KCAL_PER_GRAM.protein),
    carbohydratePct: toPct(goals.carbohydrateG, KCAL_PER_GRAM.carbohydrate),
    fatPct: toPct(goals.fatG, KCAL_PER_GRAM.fat),
    fiberPct: toPct(goals.fiberG, KCAL_PER_GRAM.fiber),
  };
  return {
    ...result,
    totalPct: macroPercentTotal(result),
  };
}

const ALL_MENU_MEALS: MenuMeal[] = ["breakfast", "lunch", "snack", "dinner"];

export const COOKING_METHODS: CookingMethodPreset[] = [
  { id: "raw", label: "Cru / tel qu’acheté", shortLabel: "Cru", defaultYield: 1.0, searchHints: ["cru", "crue", "crus", "crues"] },
  { id: "hard_boiled", label: "Dur (œuf dur)", shortLabel: "Dur", defaultYield: 1.0, searchHints: ["dur", "oeuf dur"] },
  { id: "soft_boiled", label: "Mollet / à la coque", shortLabel: "Mollet / coque", defaultYield: 1.0, searchHints: ["coque", "mollet"] },
  { id: "poached", label: "Poché", shortLabel: "Poché", defaultYield: 1.0, searchHints: ["poche", "pochee"] },
  { id: "boiled", label: "Bouilli / à l’eau", shortLabel: "À l’eau", defaultYield: 1.0, searchHints: ["bouilli", "eau", "cuit", "cuite", "cuites"] },
  { id: "steamed", label: "Vapeur", shortLabel: "Vapeur", defaultYield: 0.92, searchHints: ["vapeur"] },
  { id: "pan", label: "Poêlé / grillé / au plat", shortLabel: "Poêlé / grillé", defaultYield: 0.8, searchHints: ["poele", "grille", "au plat"] },
  { id: "scrambled", label: "Brouillé / omelette", shortLabel: "Brouillé", defaultYield: 0.95, searchHints: ["brouille", "omelette"] },
  { id: "oven", label: "Four / rôti", shortLabel: "Four / rôti", defaultYield: 0.82, searchHints: ["four", "roti", "rotie"] },
  { id: "fried", label: "Frit", shortLabel: "Frit", defaultYield: 0.8, searchHints: ["frit", "frite"] },
];

export function cookingMethodLabel(method: CookingMethod | null | undefined): string {
  if (!method) return "";
  return COOKING_METHODS.find((item) => item.id === method)?.label ?? method;
}

export function cookingMethodShortLabel(method: CookingMethod | null | undefined): string {
  if (!method || method === "raw") return "";
  return COOKING_METHODS.find((item) => item.id === method)?.shortLabel ?? method;
}

export function foodStateLabel(state: NutritionFoodState | null | undefined): string {
  switch (state) {
    case "raw":
      return "Cru / sec";
    case "cooked":
      return "Cuit";
    case "ready":
      return "Prêt";
    default:
      return "";
  }
}

export function emptyFullNutrients(): FullNutrients {
  return {
    energyKcal: 0,
    proteinG: 0,
    carbohydrateG: 0,
    fatG: 0,
    waterG: 0,
    sugarsG: 0,
    fiberG: 0,
    saltG: 0,
    sodiumMg: 0,
    calciumMg: 0,
    ironMg: 0,
    magnesiumMg: 0,
    potassiumMg: 0,
    vitaminCMg: 0,
    vitaminEMg: 0,
    vitaminDUg: 0,
  };
}

function addFullNutrients(target: FullNutrients, source: FullNutrients, scale = 1): void {
  target.energyKcal += source.energyKcal * scale;
  target.proteinG += source.proteinG * scale;
  target.carbohydrateG += source.carbohydrateG * scale;
  target.fatG += source.fatG * scale;
  target.waterG += source.waterG * scale;
  target.sugarsG += source.sugarsG * scale;
  target.fiberG += source.fiberG * scale;
  target.saltG += source.saltG * scale;
  target.sodiumMg += source.sodiumMg * scale;
  target.calciumMg += source.calciumMg * scale;
  target.ironMg += source.ironMg * scale;
  target.magnesiumMg += source.magnesiumMg * scale;
  target.potassiumMg += source.potassiumMg * scale;
  target.vitaminCMg += source.vitaminCMg * scale;
  target.vitaminEMg += source.vitaminEMg * scale;
  target.vitaminDUg += source.vitaminDUg * scale;
}

export function scaleFullNutrients(source: FullNutrients, scale: number): FullNutrients {
  const result = emptyFullNutrients();
  addFullNutrients(result, source, scale);
  return result;
}

export function macrosFromFull(full: FullNutrients): MacroValues {
  return {
    energyKcal: full.energyKcal,
    proteinG: full.proteinG,
    carbohydrateG: full.carbohydrateG,
    fatG: full.fatG,
  };
}

export function computeMacroSplit(macros: MacroValues | null): MacroSplit | null {
  if (!macros) return null;
  const pKcal = Math.max(0, macros.proteinG) * 4;
  const cKcal = Math.max(0, macros.carbohydrateG) * 4;
  const fKcal = Math.max(0, macros.fatG) * 9;
  const sum = pKcal + cKcal + fKcal;
  if (sum <= 1e-6) return null;
  const proteinPct = Math.round((pKcal / sum) * 100);
  const fatPct = Math.round((fKcal / sum) * 100);
  const carbohydratePct = Math.max(0, 100 - proteinPct - fatPct);
  return { proteinPct, carbohydratePct, fatPct };
}

function hasUsableNutrition(entry: NutritionEntry): boolean {
  return (
    entry.energyKcal !== null ||
    entry.proteinG !== null ||
    entry.carbohydrateG !== null ||
    entry.fatG !== null
  );
}

export function nutritionEntry(
  entries: NutritionEntry[],
  id: number | null | undefined
): NutritionEntry | undefined {
  if (id === null || id === undefined) return undefined;
  return entries.find((entry) => entry.id === id);
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Facteur de rendement poids_cuit / poids_cru estimé selon l’aliment et la cuisson. */
export function defaultYieldFactor(
  method: CookingMethod | null | undefined,
  product?: Pick<ShoppingProduct, "name"> | null,
  entry?: Pick<NutritionEntry, "name" | "groupName"> | null
): number {
  if (!method || method === "raw") return 1.0;
  const label = normalizeForMatch(`${product?.name ?? ""} ${entry?.name ?? ""} ${entry?.groupName ?? ""}`);

  if (method === "boiled") {
    if (/\b(pate|pates|spaghetti|macaroni|coquillette|tagliatelle|nouille)\b/.test(label)) {
      return 2.3;
    }
    if (/\b(riz|quinoa|boulgour|semoule|couscous|polenta)\b/.test(label)) {
      return 2.5;
    }
    if (/\b(lentille|pois chiche|haricot sec|pois casse|legumineuse|feve)\b/.test(label)) {
      return 2.4;
    }
    if (/\b(poulet|dinde|boeuf|porc|veau|agneau|viande|poisson|saumon|cabillaud|thon)\b/.test(label)) {
      return 0.78;
    }
    return 0.95;
  }

  if (method === "pan" || method === "oven") {
    if (/\b(oeuf)\b/.test(label)) return 0.92;
    if (/\b(poulet|dinde|boeuf|porc|veau|agneau|steak|filet|viande)\b/.test(label)) {
      return 0.75;
    }
    if (/\b(poisson|saumon|cabillaud|truite|thon)\b/.test(label)) {
      return 0.8;
    }
    return 0.85;
  }

  return COOKING_METHODS.find((item) => item.id === method)?.defaultYield ?? 1.0;
}

/** Choisit la variante CIQUAL la plus pertinente pour un mode de cuisson donné. */
export function pickBestVariantForMethod(
  variants: NutritionEntry[],
  method: CookingMethod
): NutritionEntry | undefined {
  const preset = COOKING_METHODS.find((item) => item.id === method);
  if (!preset || variants.length === 0) return undefined;

  let best: NutritionEntry | undefined;
  let bestScore = -1;
  for (const variant of variants) {
    const text = normalizeForMatch(variant.name);
    let score = 0;
    for (const hint of preset.searchHints) {
      if (text.includes(hint)) score += 10;
    }
    if (method === "raw" && variant.foodState === "raw") score += 8;
    if (method !== "raw" && variant.foodState === "cooked") score += 4;
    if (text.includes("sans matiere grasse") || text.includes("sans sel")) score += 2;
    if (text.includes("avec matiere grasse")) score -= 1;
    if (score > bestScore && score >= 10) {
      bestScore = score;
      best = variant;
    }
  }
  return best;
}

/** Trouve l’éventuelle surcharge nutritionnelle du lot actif FEFO le plus proche. */
export function activeLotNutritionId(
  lots: ShoppingLot[] | undefined,
  productId: number
): number | null {
  if (!lots || lots.length === 0) return null;
  const active = lots
    .filter((lot) => lot.productId === productId && lot.quantity > 1e-9 && lot.nutritionId != null)
    .slice()
    .sort((left, right) => {
      const leftExpiry = left.expiryDate ?? "9999-12-31";
      const rightExpiry = right.expiryDate ?? "9999-12-31";
      return (
        leftExpiry.localeCompare(rightExpiry) ||
        left.purchaseDate.localeCompare(right.purchaseDate) ||
        left.id - right.id
      );
    });
  return active[0]?.nutritionId ?? null;
}

/**
 * Quantité brute (crue / telle qu’achetée) à déduire du stock pour une ligne
 * d’ingrédient ou de produit direct de menu.
 */
export function rawQuantityForStock(
  quantity: number,
  options?: {
    weightBasis?: WeightBasis | null;
    yieldFactor?: number | null;
    cookingMethod?: CookingMethod | null;
    product?: Pick<ShoppingProduct, "name"> | null;
    entry?: Pick<NutritionEntry, "name" | "groupName"> | null;
  }
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  if (options?.weightBasis === "cooked") {
    const yieldFactor =
      options.yieldFactor && options.yieldFactor > 0
        ? options.yieldFactor
        : defaultYieldFactor(options.cookingMethod, options.product, options.entry);
    return yieldFactor > 0 ? quantity / yieldFactor : quantity;
  }
  return quantity;
}

/**
 * Calcule les macros et micronutriments d’une quantité exprimée dans son unité
 * (g, kg, ml, cl, L, pièce…), en tenant compte du poids unitaire, de la densité,
 * de la part comestible et du facteur de rendement cru/cuit.
 */
export function productMacros(
  entry: NutritionEntry | undefined,
  quantity: number,
  unit: string,
  options?: {
    product?: ShoppingProduct | null;
    cookingMethod?: CookingMethod | null;
    weightBasis?: WeightBasis | null;
    yieldFactor?: number | null;
  }
): ProductMacroResult | null {
  if (!entry || !hasUsableNutrition(entry)) return null;
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const converted = convertQuantity(quantity, unit, entry.basis, options?.product, {
    allowApproxDensity: true,
  });
  if (!converted || converted.value <= 0) return null;

  const weightBasis: WeightBasis = options?.weightBasis ?? "raw";
  const fromCount = unitFamily(unit) === "count";
  let effectiveQuantity = converted.value;

  // La part comestible s’applique au poids brut (pas aux pièces, déjà exprimées en poids net comestible).
  const edibleRatio = options?.product?.edibleRatio;
  if (
    !fromCount &&
    weightBasis === "raw" &&
    typeof edibleRatio === "number" &&
    Number.isFinite(edibleRatio) &&
    edibleRatio > 0 &&
    edibleRatio < 1
  ) {
    effectiveQuantity *= edibleRatio;
  }

  const effectiveYield =
    typeof options?.yieldFactor === "number" &&
    Number.isFinite(options.yieldFactor) &&
    options.yieldFactor > 0
      ? options.yieldFactor
      : defaultYieldFactor(options?.cookingMethod, options?.product, entry);

  const entryState = entry.foodState ?? "unknown";
  // Réconciliation entre base de pesée (cru vs cuit) et état de la fiche (cru vs cuit) :
  if (weightBasis === "raw" && entryState === "cooked") {
    effectiveQuantity *= effectiveYield;
  } else if (weightBasis === "cooked" && entryState === "raw") {
    effectiveQuantity /= effectiveYield;
  }

  const factor = effectiveQuantity / 100;
  const proteinG = (entry.proteinG ?? 0) * factor;
  const carbohydrateG = (entry.carbohydrateG ?? 0) * factor;
  const fatG = (entry.fatG ?? 0) * factor;
  const missingKcal = entry.energyKcal === null;
  const energyKcal = missingKcal
    ? proteinG * 4 + carbohydrateG * 4 + fatG * 9
    : entry.energyKcal! * factor;

  const full: FullNutrients = {
    energyKcal,
    proteinG,
    carbohydrateG,
    fatG,
    waterG: (entry.waterG ?? 0) * factor,
    sugarsG: (entry.sugarsG ?? 0) * factor,
    fiberG: (entry.fiberG ?? 0) * factor,
    saltG: (entry.saltG ?? 0) * factor,
    sodiumMg: (entry.sodiumMg ?? 0) * factor,
    calciumMg: (entry.calciumMg ?? 0) * factor,
    ironMg: (entry.ironMg ?? 0) * factor,
    magnesiumMg: (entry.magnesiumMg ?? 0) * factor,
    potassiumMg: (entry.potassiumMg ?? 0) * factor,
    vitaminCMg: (entry.vitaminCMg ?? 0) * factor,
    vitaminEMg: (entry.vitaminEMg ?? 0) * factor,
    vitaminDUg: (entry.vitaminDUg ?? 0) * factor,
  };

  const missingSomeMacro =
    entry.energyKcal === null ||
    entry.proteinG === null ||
    entry.carbohydrateG === null ||
    entry.fatG === null;

  return {
    macros: macrosFromFull(full),
    full,
    approximate: converted.approximate || missingSomeMacro,
    effectiveQuantity,
    basis: entry.basis,
  };
}

function mismatchWarning(
  productName: string,
  entry: NutritionEntry | undefined,
  weightBasis: WeightBasis,
  cookingMethod: CookingMethod | null | undefined,
  yieldFactor: number | null | undefined
): string | null {
  if (!entry) return null;
  if (
    weightBasis === "raw" &&
    entry.foodState === "cooked" &&
    !cookingMethod &&
    (yieldFactor === null || yieldFactor === undefined)
  ) {
    return `${productName} : fiche « Cuit » (${entry.name}) appliquée à un poids brut — vérifiez le rendement ou choisissez la fiche crue.`;
  }
  return null;
}

export function recipeNutrition(
  recipe: Recipe,
  products: ShoppingProduct[],
  entries: NutritionEntry[],
  lots?: ShoppingLot[]
): RecipeNutrition {
  const productById = new Map(products.map((product) => [product.id, product]));
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const fullTotal = emptyFullNutrients();
  const missing = new Set<string>();
  const warnings = new Set<string>();
  const items: IngredientNutritionDetail[] = [];
  let counted = 0;
  let approximate = false;

  for (const ingredient of recipe.ingredients) {
    const product = productById.get(ingredient.productId);
    if (!product) {
      missing.add(`Produit #${ingredient.productId}`);
      continue;
    }
    const lotNutritionId = activeLotNutritionId(lots, product.id);
    const chosenNutritionId =
      ingredient.nutritionId ?? lotNutritionId ?? product.nutritionId ?? null;
    const entry = chosenNutritionId !== null ? entryById.get(chosenNutritionId) : undefined;
    const weightBasis: WeightBasis = ingredient.weightBasis ?? "raw";
    const effectiveYield =
      ingredient.yieldFactor && ingredient.yieldFactor > 0
        ? ingredient.yieldFactor
        : defaultYieldFactor(ingredient.cookingMethod, product, entry);

    const result = productMacros(entry, ingredient.quantity, ingredient.unit, {
      product,
      cookingMethod: ingredient.cookingMethod,
      weightBasis,
      yieldFactor: ingredient.yieldFactor,
    });
    const warning = mismatchWarning(
      product.name,
      entry,
      weightBasis,
      ingredient.cookingMethod,
      ingredient.yieldFactor
    );
    if (warning) warnings.add(warning);

    items.push({
      productId: product.id,
      productName: product.name,
      quantity: ingredient.quantity,
      unit: ingredient.unit,
      entryName: entry?.name ?? null,
      entrySource: entry?.source ?? null,
      foodState: entry?.foodState ?? null,
      cookingMethod: ingredient.cookingMethod ?? null,
      weightBasis,
      yieldFactor: effectiveYield,
      effectiveQuantity: result?.effectiveQuantity ?? null,
      basis: result?.basis ?? null,
      full: result?.full ?? null,
      approximate: result?.approximate ?? false,
      warning,
    });

    if (!result) {
      missing.add(product.name);
      continue;
    }
    counted += 1;
    addFullNutrients(fullTotal, result.full);
    approximate = approximate || result.approximate;
  }

  if (counted === 0) {
    return {
      total: null,
      perPortion: null,
      fullTotal: null,
      fullPerPortion: null,
      macroSplit: null,
      items,
      missing: [...missing],
      warnings: [...warnings],
      approximate,
    };
  }

  const servings = recipe.servings > 0 ? recipe.servings : 1;
  const fullPerPortion = scaleFullNutrients(fullTotal, 1 / servings);
  const total = macrosFromFull(fullTotal);
  const perPortion = macrosFromFull(fullPerPortion);

  return {
    total,
    perPortion,
    fullTotal,
    fullPerPortion,
    macroSplit: computeMacroSplit(perPortion),
    items,
    missing: [...missing],
    warnings: [...warnings],
    approximate,
  };
}

/** Retourne les éléments normalisés d’un créneau de menu (compatible mono-recette historique). */
export function normalizedSlotItems(
  slot: MenuSlot,
  recipesById: ReadonlyMap<number, Recipe>
): MenuSlotItem[] {
  if (slot.items && slot.items.length > 0) {
    return slot.items;
  }
  if (slot.recipeId && slot.recipeId > 0) {
    const recipe = recipesById.get(slot.recipeId);
    const defaultPortions = slot.plannedPortions ?? recipe?.servings ?? 1;
    return [
      {
        id: 1,
        kind: "recipe",
        recipeId: slot.recipeId,
        recipeVersion: slot.recipeVersion ?? null,
        frozenCostPerPortion: slot.frozenCostPerPortion ?? null,
        plannedPortions: defaultPortions,
        consumedPortions: slot.status === "done" ? slot.portions ?? defaultPortions : null,
      },
    ];
  }
  return [];
}

function slotPersonOrDefault(slot: Pick<MenuSlot, "personId">): string {
  const clean = slot.personId?.trim();
  return clean ? clean : "default";
}

/** Additionne les macros et micronutriments des repas prévus ou faits d’une journée de menu. */
export function menuDayNutrition(
  state: ShoppingState,
  entries: NutritionEntry[],
  weekStart: string,
  dayIndex: number,
  personId: string = "default",
  options?: { onlyDone?: boolean }
): MenuDayNutrition {
  const onlyDone = Boolean(options?.onlyDone);
  const targetPerson = personId.trim() || "default";
  const recipesById = new Map(state.recipes.map((recipe) => [recipe.id, recipe]));
  const productsById = new Map(state.products.map((product) => [product.id, product]));
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));

  const fullTotal = emptyFullNutrients();
  const missing = new Set<string>();
  const warnings = new Set<string>();
  let portions = 0;
  let meals = 0;
  let itemCount = 0;
  let counted = 0;
  let approximate = false;

  for (const meal of ALL_MENU_MEALS) {
    const slot = state.menuSlots.find(
      (item) =>
        item.weekStart === weekStart &&
        item.dayIndex === dayIndex &&
        item.meal === meal &&
        slotPersonOrDefault(item) === targetPerson
    );
    if (!slot || slot.status === "skipped") continue;
    if (onlyDone && slot.status !== "done") continue;

    const items = normalizedSlotItems(slot, recipesById);
    if (items.length === 0) continue;

    let slotHasValidItem = false;
    for (const item of items) {
      if (item.kind === "recipe") {
        const baseRecipe = item.recipeId ? recipesById.get(item.recipeId) : undefined;
        if (!baseRecipe) continue;
        const targetVersion =
          slot.status === "done" ? item.recipeVersion ?? slot.recipeVersion : null;
        const archived =
          targetVersion != null && targetVersion !== (baseRecipe.version ?? 1)
            ? baseRecipe.versions?.find((entry) => entry.version === targetVersion)
            : undefined;
        const recipe: Recipe = archived
          ? {
              id: baseRecipe.id,
              name: archived.name,
              kind: archived.kind,
              servings: archived.servings,
              description: archived.description,
              ingredients: archived.ingredients,
              version: archived.version,
              versions: baseRecipe.versions,
            }
          : baseRecipe;
        slotHasValidItem = true;
        itemCount += 1;

        const planned = item.plannedPortions ?? recipe.servings;
        const wanted =
          slot.status === "done"
            ? item.consumedPortions ?? slot.portions ?? planned
            : planned;
        portions += wanted;

        const nutrition = recipeNutrition(recipe, state.products, entries, state.lots);
        for (const name of nutrition.missing) missing.add(name);
        for (const warning of nutrition.warnings) warnings.add(warning);
        if (!nutrition.fullPerPortion) continue;

        counted += 1;
        addFullNutrients(fullTotal, nutrition.fullPerPortion, wanted);
        approximate = approximate || nutrition.approximate;
      } else if (item.kind === "product") {
        const product = item.productId ? productsById.get(item.productId) : undefined;
        if (!product || !item.quantity || item.quantity <= 0 || !item.unit) continue;
        slotHasValidItem = true;
        itemCount += 1;
        portions += 1;

        const lotNutritionId = activeLotNutritionId(state.lots, product.id);
        const chosenId = item.nutritionId ?? lotNutritionId ?? product.nutritionId ?? null;
        const entry = chosenId !== null ? entriesById.get(chosenId) : undefined;
        const weightBasis: WeightBasis = item.weightBasis ?? "raw";
        const result = productMacros(entry, item.quantity, item.unit, {
          product,
          cookingMethod: item.cookingMethod,
          weightBasis,
          yieldFactor: item.yieldFactor,
        });
        const warning = mismatchWarning(
          product.name,
          entry,
          weightBasis,
          item.cookingMethod,
          item.yieldFactor
        );
        if (warning) warnings.add(warning);

        if (!result) {
          missing.add(product.name);
          continue;
        }
        counted += 1;
        addFullNutrients(fullTotal, result.full);
        approximate = approximate || result.approximate;
      }
    }
    if (slotHasValidItem) meals += 1;
  }

  const total = counted > 0 ? macrosFromFull(fullTotal) : null;
  return {
    total,
    fullTotal: counted > 0 ? fullTotal : null,
    macroSplit: computeMacroSplit(total),
    portions,
    meals,
    itemCount,
    missing: [...missing],
    warnings: [...warnings],
    approximate,
  };
}

/** Calcule les moyennes journalières sur une semaine de menus. */
export function menuWeekNutrition(
  state: ShoppingState,
  entries: NutritionEntry[],
  weekStart: string,
  personId: string = "default"
): MenuWeekNutrition {
  const days = Array.from({ length: 7 }, (_, dayIndex) =>
    menuDayNutrition(state, entries, weekStart, dayIndex, personId)
  );
  const fullSum = emptyFullNutrients();
  let activeDays = 0;
  for (const day of days) {
    if (day.fullTotal) {
      addFullNutrients(fullSum, day.fullTotal);
      activeDays += 1;
    }
  }
  const fullAverage = activeDays > 0 ? scaleFullNutrients(fullSum, 1 / activeDays) : null;
  const average = fullAverage ? macrosFromFull(fullAverage) : null;
  return {
    days,
    activeDays,
    average,
    fullAverage,
    macroSplit: computeMacroSplit(average),
  };
}

/**
 * Répartition par repas proposée par défaut lorsque l’utilisateur n’en a pas encore
 * configuré de personnalisée (total = 100 %).
 */
export const DEFAULT_MEAL_TARGETS: MealTarget[] = [
  { id: "breakfast", label: "Petit-déjeuner", pct: 20 },
  { id: "lunch", label: "Déjeuner", pct: 40 },
  { id: "dinner", label: "Dîner", pct: 40 },
];

export function mealTargetsOf(goals: NutritionGoals | null | undefined): MealTarget[] {
  if (goals?.mealTargets && goals.mealTargets.length > 0) {
    return goals.mealTargets;
  }
  return DEFAULT_MEAL_TARGETS;
}

export function mealTargetTotal(targets: ReadonlyArray<Pick<MealTarget, "pct">>): number {
  const sum = targets.reduce(
    (acc, item) => acc + (Number.isFinite(item.pct) && item.pct > 0 ? item.pct : 0),
    0
  );
  return Math.round(sum * 10) / 10;
}

export function normalizeMealTargets(targets: MealTarget[]): MealTarget[] {
  const total = targets.reduce(
    (acc, item) => acc + (Number.isFinite(item.pct) && item.pct > 0 ? item.pct : 0),
    0
  );
  if (total <= 1e-9 || targets.length === 0) return targets.map((t) => ({ ...t }));
  const scaled = targets.map((t) => ({
    ...t,
    pct: Math.round(((Math.max(0, t.pct) / total) * 100) * 10) / 10,
  }));
  const roundedTotal = scaled.reduce((acc, item) => acc + item.pct, 0);
  const diff = Math.round((100 - roundedTotal) * 10) / 10;
  if (Math.abs(diff) > 0 && scaled.length > 0) {
    let largestIdx = 0;
    for (let i = 1; i < scaled.length; i += 1) {
      if (scaled[i].pct > scaled[largestIdx].pct) largestIdx = i;
    }
    scaled[largestIdx].pct = Math.max(0, Math.round((scaled[largestIdx].pct + diff) * 10) / 10);
  }
  return scaled;
}

export interface MealNutritionTarget {
  energyKcal: number | null;
  proteinG: number | null;
  carbohydrateG: number | null;
  fatG: number | null;
  fiberG: number | null;
  saltG: number | null;
}

/** Calcule la cible nutritionnelle d’un repas à partir des objectifs journaliers et de son %. */
export function goalsForMeal(
  goals: NutritionGoals | null | undefined,
  pct: number
): MealNutritionTarget {
  const ratio = Number.isFinite(pct) && pct > 0 ? pct / 100 : 0;
  const scale = (value: number | null | undefined): number | null => {
    if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
      return null;
    }
    return value * ratio;
  };
  return {
    energyKcal: scale(goals?.energyKcal),
    proteinG: scale(goals?.proteinG),
    carbohydrateG: scale(goals?.carbohydrateG),
    fatG: scale(goals?.fatG),
    fiberG: scale(goals?.fiberG),
    saltG: scale(goals?.saltG),
  };
}

export type RecipeOptimizeMode = "proportional" | "optimize";

export interface RecipeOptimizerIngredient {
  productId: number;
  productName: string;
  quantity: number;
  unit: string;
  locked?: boolean;
  cookingMethod?: CookingMethod | null;
  weightBasis?: WeightBasis | null;
  yieldFactor?: number | null;
  nutritionId?: number | null;
  minFactor?: number;
  maxFactor?: number;
}

export interface RecipeOptimizerItemResult {
  productId: number;
  productName: string;
  unit: string;
  locked: boolean;
  hasNutrition: boolean;
  currentQuantity: number;
  suggestedQuantity: number;
  factor: number;
}

export interface RecipeOptimizationResult {
  mode: RecipeOptimizeMode;
  items: RecipeOptimizerItemResult[];
  beforePerPortion: FullNutrients;
  afterPerPortion: FullNutrients;
  targetPerPortion: MealNutritionTarget;
  missing: string[];
  /** Erreur relative pondérée résiduelle en % (0 % = cible atteinte exactement). */
  residualErrorPct: number;
  /** Indique si la recette a pu être ajustée (au moins un ingrédient déverrouillé avec nutrition). */
  adjustable: boolean;
}

/** Arrondit une quantité à une précision pratique en cuisine selon son unité (jamais 0 pour une valeur positive). */
export function roundIngredientQuantity(value: number, unit: string): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const normalized = unit.trim().toLowerCase();
  if (unitFamily(unit) === "count") {
    return Math.max(0.5, Math.round(value * 2) / 2);
  }
  if (normalized === "g" || normalized === "ml") {
    return value >= 10 ? Math.round(value) : Math.max(0.5, Math.round(value * 2) / 2);
  }
  if (normalized === "cl") {
    return Math.max(0.1, Math.round(value * 10) / 10);
  }
  if (normalized === "kg" || normalized === "l" || normalized === "litre" || normalized === "litres") {
    return Math.max(0.001, Math.round(value * 1000) / 1000);
  }
  return value >= 10
    ? Math.round(value * 10) / 10
    : Math.max(0.01, Math.round(value * 100) / 100);
}

interface NutrientVec {
  energyKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
  fiberG: number;
}

function nutrientVecFromFull(full: FullNutrients): NutrientVec {
  return {
    energyKcal: full.energyKcal,
    proteinG: full.proteinG,
    carbohydrateG: full.carbohydrateG,
    fatG: full.fatG,
    fiberG: full.fiberG,
  };
}

function objectiveError(
  total: NutrientVec,
  target: NutrientVec,
  weights: NutrientVec
): number {
  let err = 0;
  if (target.energyKcal > 0 && weights.energyKcal > 0) {
    const d = (total.energyKcal - target.energyKcal) / target.energyKcal;
    err += weights.energyKcal * d * d;
  }
  if (target.proteinG > 0 && weights.proteinG > 0) {
    const d = (total.proteinG - target.proteinG) / target.proteinG;
    err += weights.proteinG * d * d;
  }
  if (target.carbohydrateG > 0 && weights.carbohydrateG > 0) {
    const d = (total.carbohydrateG - target.carbohydrateG) / target.carbohydrateG;
    err += weights.carbohydrateG * d * d;
  }
  if (target.fatG > 0 && weights.fatG > 0) {
    const d = (total.fatG - target.fatG) / target.fatG;
    err += weights.fatG * d * d;
  }
  if (target.fiberG > 0 && weights.fiberG > 0) {
    const d = (total.fiberG - target.fiberG) / target.fiberG;
    err += weights.fiberG * d * d;
  }
  return err;
}

/**
 * Calcule des poids d’ingrédients ajustés (100 % déterministe, sans IA) pour rapprocher
 * une portion de recette d’une cible nutritionnelle de repas.
 */
export function optimizeRecipeIngredients(
  ingredients: RecipeOptimizerIngredient[],
  servings: number,
  targetPerPortion: MealNutritionTarget,
  products: ShoppingProduct[],
  entries: NutritionEntry[],
  lots?: ShoppingLot[],
  options?: {
    mode?: RecipeOptimizeMode;
    defaultMinFactor?: number;
    defaultMaxFactor?: number;
  }
): RecipeOptimizationResult {
  const mode: RecipeOptimizeMode = options?.mode ?? "optimize";
  const safeServings = servings > 0 && Number.isFinite(servings) ? servings : 1;
  const defaultMin = options?.defaultMinFactor ?? 0.2;
  const defaultMax = options?.defaultMaxFactor ?? 4.0;
  const productById = new Map(products.map((p) => [p.id, p]));
  const entryById = new Map(entries.map((e) => [e.id, e]));

  const missing: string[] = [];
  const unitVectors: Array<FullNutrients | null> = [];
  const beforeTotal = emptyFullNutrients();

  for (const ing of ingredients) {
    const product = productById.get(ing.productId);
    const lotNutritionId = product ? activeLotNutritionId(lots, product.id) : null;
    const chosenId = ing.nutritionId ?? lotNutritionId ?? product?.nutritionId ?? null;
    const entry = chosenId !== null ? entryById.get(chosenId) : undefined;
    const baseResult =
      ing.quantity > 0
        ? productMacros(entry, 1, ing.unit, {
            product,
            cookingMethod: ing.cookingMethod,
            weightBasis: ing.weightBasis ?? "raw",
            yieldFactor: ing.yieldFactor,
          })
        : null;
    if (!baseResult) {
      missing.push(ing.productName);
      unitVectors.push(null);
      continue;
    }
    unitVectors.push(baseResult.full);
    addFullNutrients(beforeTotal, baseResult.full, ing.quantity);
  }

  const totalTarget: NutrientVec = {
    energyKcal: (targetPerPortion.energyKcal ?? 0) * safeServings,
    proteinG: (targetPerPortion.proteinG ?? 0) * safeServings,
    carbohydrateG: (targetPerPortion.carbohydrateG ?? 0) * safeServings,
    fatG: (targetPerPortion.fatG ?? 0) * safeServings,
    fiberG: (targetPerPortion.fiberG ?? 0) * safeServings,
  };
  const weights: NutrientVec = {
    energyKcal: totalTarget.energyKcal > 0 ? 2.0 : 0,
    proteinG: totalTarget.proteinG > 0 ? 1.6 : 0,
    carbohydrateG: totalTarget.carbohydrateG > 0 ? 1.2 : 0,
    fatG: totalTarget.fatG > 0 ? 1.2 : 0,
    fiberG: totalTarget.fiberG > 0 ? 0.5 : 0,
  };
  const weightSum =
    weights.energyKcal +
    weights.proteinG +
    weights.carbohydrateG +
    weights.fatG +
    weights.fiberG;

  const factors = ingredients.map(() => 1.0);
  const adjustableIndices = ingredients
    .map((ing, idx) =>
      !ing.locked && ing.quantity > 0 && unitVectors[idx] !== null ? idx : -1
    )
    .filter((idx) => idx >= 0);

  if (adjustableIndices.length > 0 && weightSum > 0) {
    if (mode === "proportional") {
      // Calcul d'un facteur global unique sur les ingrédients déverrouillés
      let lockedKcal = 0;
      let freeKcal = 0;
      for (let i = 0; i < ingredients.length; i += 1) {
        const uv = unitVectors[i];
        if (!uv) continue;
        const contribution = uv.energyKcal * ingredients[i].quantity;
        if (ingredients[i].locked) lockedKcal += contribution;
        else freeKcal += contribution;
      }
      let k = 1.0;
      if (totalTarget.energyKcal > 0 && freeKcal > 1e-6) {
        k = (totalTarget.energyKcal - lockedKcal) / freeKcal;
      } else {
        // Repli si l'énergie cible n'est pas définie : ratio sur la somme des macros pondérées
        const current = nutrientVecFromFull(beforeTotal);
        let num = 0;
        let den = 0;
        for (const key of ["proteinG", "carbohydrateG", "fatG", "fiberG"] as const) {
          if (totalTarget[key] > 0 && current[key] > 1e-6) {
            num += weights[key] * (totalTarget[key] / current[key]);
            den += weights[key];
          }
        }
        if (den > 0) k = num / den;
      }
      const clampedK = Math.min(defaultMax, Math.max(defaultMin, k));
      for (const idx of adjustableIndices) {
        const ing = ingredients[idx];
        const minF = ing.minFactor ?? defaultMin;
        const maxF = ing.maxFactor ?? defaultMax;
        factors[idx] = Math.min(maxF, Math.max(minF, clampedK));
      }
    } else {
      // Descente de coordonnées exacte (moindres carrés bornés) + faible régularisation
      // pour préserver l'équilibre culinaire quand plusieurs solutions sont proches.
      const regLambda = 0.015;
      const currentTotal = nutrientVecFromFull(beforeTotal);
      const keys = [
        "energyKcal",
        "proteinG",
        "carbohydrateG",
        "fatG",
        "fiberG",
      ] as const;

      for (let iter = 0; iter < 60; iter += 1) {
        let maxDelta = 0;
        for (const idx of adjustableIndices) {
          const ing = ingredients[idx];
          const uv = unitVectors[idx]!;
          const minF = ing.minFactor ?? defaultMin;
          const maxF = ing.maxFactor ?? defaultMax;
          const oldF = factors[idx];

          // Solveur analytique 1D : minimise sum_m w_m * ((rest_m + f * a_m - t_m)/t_m)^2 + lambda*(f-1)^2
          let num = regLambda * 1.0;
          let den = regLambda;
          for (const key of keys) {
            const w = weights[key];
            const t = totalTarget[key];
            if (w <= 0 || t <= 0) continue;
            const a = uv[key] * ing.quantity;
            const rest = currentTotal[key] - oldF * a;
            const coef = a / t;
            const rhs = (t - rest) / t;
            num += w * coef * rhs;
            den += w * coef * coef;
          }
          const rawNext = den > 1e-12 ? num / den : oldF;
          const nextF = Math.min(maxF, Math.max(minF, rawNext));
          const delta = nextF - oldF;
          if (Math.abs(delta) > 1e-9) {
            factors[idx] = nextF;
            for (const key of keys) {
              currentTotal[key] += delta * uv[key] * ing.quantity;
            }
            if (Math.abs(delta) > maxDelta) maxDelta = Math.abs(delta);
          }
        }
        if (maxDelta < 1e-4) break;
      }
    }
  }

  const afterTotal = emptyFullNutrients();
  const items: RecipeOptimizerItemResult[] = ingredients.map((ing, idx) => {
    const uv = unitVectors[idx];
    const hasNutrition = uv !== null;
    const rawSuggested = ing.locked || !hasNutrition ? ing.quantity : ing.quantity * factors[idx];
    const suggestedQuantity =
      ing.locked || !hasNutrition
        ? ing.quantity
        : roundIngredientQuantity(rawSuggested, ing.unit);
    if (uv) {
      addFullNutrients(afterTotal, uv, suggestedQuantity);
    }
    return {
      productId: ing.productId,
      productName: ing.productName,
      unit: ing.unit,
      locked: Boolean(ing.locked),
      hasNutrition,
      currentQuantity: ing.quantity,
      suggestedQuantity,
      factor: ing.quantity > 0 ? suggestedQuantity / ing.quantity : 1,
    };
  });

  const residualError =
    weightSum > 0
      ? Math.sqrt(objectiveError(nutrientVecFromFull(afterTotal), totalTarget, weights) / weightSum)
      : 0;

  return {
    mode,
    items,
    beforePerPortion: scaleFullNutrients(beforeTotal, 1 / safeServings),
    afterPerPortion: scaleFullNutrients(afterTotal, 1 / safeServings),
    targetPerPortion,
    missing,
    residualErrorPct: Math.round(residualError * 1000) / 10,
    adjustable: adjustableIndices.length > 0 && weightSum > 0,
  };
}
