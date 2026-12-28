import type { NutritionEntry, Recipe, ShoppingProduct } from "./types";

export interface MacroValues {
  energyKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
}

export interface RecipeNutrition {
  total: MacroValues | null;
  perPortion: MacroValues | null;
  missing: string[];
  approximate: boolean;
}

type CompleteEntry = NutritionEntry & {
  energyKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
};

function hasCompleteMacros(entry: NutritionEntry): entry is CompleteEntry {
  return (
    entry.energyKcal !== null &&
    entry.proteinG !== null &&
    entry.carbohydrateG !== null &&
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

export function productMacros(
  product: ShoppingProduct,
  entry: NutritionEntry | undefined,
  quantity = 1
): { macros: MacroValues; approximate: boolean } | null {
  if (!entry || !hasCompleteMacros(entry)) return null;
  const netQuantity = product.netQuantity;
  if (
    netQuantity === null ||
    netQuantity === undefined ||
    !Number.isFinite(netQuantity) ||
    netQuantity <= 0
  ) {
    return null;
  }
  if (!product.netUnit) return null;
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const factor = (quantity * netQuantity) / 100;
  return {
    macros: {
      energyKcal: entry.energyKcal * factor,
      proteinG: entry.proteinG * factor,
      carbohydrateG: entry.carbohydrateG * factor,
      fatG: entry.fatG * factor,
    },
    approximate: product.netUnit !== entry.basis,
  };
}

export function recipeNutrition(
  recipe: Recipe,
  products: ShoppingProduct[],
  entries: NutritionEntry[]
): RecipeNutrition {
  const productById = new Map(products.map((product) => [product.id, product]));
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const total: MacroValues = { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0 };
  const missing = new Set<string>();
  let counted = 0;
  let approximate = false;

  for (const ingredient of recipe.ingredients) {
    const product = productById.get(ingredient.productId);
    if (!product) {
      missing.add(`Produit #${ingredient.productId}`);
      continue;
    }
    const entry =
      product.nutritionId !== null && product.nutritionId !== undefined
        ? entryById.get(product.nutritionId)
        : undefined;
    const result = productMacros(product, entry, ingredient.quantity);
    if (!result) {
      missing.add(product.name);
      continue;
    }
    counted += 1;
    total.energyKcal += result.macros.energyKcal;
    total.proteinG += result.macros.proteinG;
    total.carbohydrateG += result.macros.carbohydrateG;
    total.fatG += result.macros.fatG;
    approximate = approximate || result.approximate;
  }

  if (counted === 0) {
    return { total: null, perPortion: null, missing: [...missing], approximate };
  }

  const servings = recipe.servings > 0 ? recipe.servings : 1;
  return {
    total,
    perPortion: {
      energyKcal: total.energyKcal / servings,
      proteinG: total.proteinG / servings,
      carbohydrateG: total.carbohydrateG / servings,
      fatG: total.fatG / servings,
    },
    missing: [...missing],
    approximate,
  };
}
