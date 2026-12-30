import type {
  MenuMeal,
  NutritionEntry,
  Recipe,
  ShoppingProduct,
  ShoppingState,
} from "./types";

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

export interface MenuDayNutrition {
  total: MacroValues | null;
  portions: number;
  meals: number;
  missing: string[];
  approximate: boolean;
}

const MENU_MEALS: MenuMeal[] = ["breakfast", "lunch", "dinner"];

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

function quantityInBasis(
  quantity: number,
  unit: string,
  basis: NutritionEntry["basis"]
): { value: number; approximate: boolean } | null {
  const clean = unit.trim().toLowerCase();
  if (clean === basis) return { value: quantity, approximate: false };
  if (basis === "g" && clean === "kg") return { value: quantity * 1000, approximate: false };
  if (basis === "ml" && clean === "l") return { value: quantity * 1000, approximate: false };
  if (basis === "g" && clean === "l") return { value: quantity * 1000, approximate: true };
  if (basis === "ml" && clean === "kg") return { value: quantity * 1000, approximate: true };
  if ((basis === "g" && clean === "ml") || (basis === "ml" && clean === "g")) {
    return { value: quantity, approximate: true };
  }
  return null;
}

/** Calcule les macros d’une quantité exprimée dans son unité (g, ml, kg, L…). */
export function productMacros(
  entry: NutritionEntry | undefined,
  quantity: number,
  unit: string
): { macros: MacroValues; approximate: boolean } | null {
  if (!entry || !hasCompleteMacros(entry)) return null;
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const converted = quantityInBasis(quantity, unit, entry.basis);
  if (!converted) return null;

  const factor = converted.value / 100;
  return {
    macros: {
      energyKcal: entry.energyKcal * factor,
      proteinG: entry.proteinG * factor,
      carbohydrateG: entry.carbohydrateG * factor,
      fatG: entry.fatG * factor,
    },
    approximate: converted.approximate,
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
    const result = productMacros(entry, ingredient.quantity, ingredient.unit);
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

/** Additionne les macros des repas prévus ou faits d’une journée de menu. */
export function menuDayNutrition(
  state: ShoppingState,
  entries: NutritionEntry[],
  weekStart: string,
  dayIndex: number
): MenuDayNutrition {
  const recipes = new Map(state.recipes.map((recipe) => [recipe.id, recipe]));
  const total: MacroValues = { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0 };
  const missing = new Set<string>();
  let portions = 0;
  let meals = 0;
  let counted = 0;
  let approximate = false;

  for (const meal of MENU_MEALS) {
    const slot = state.menuSlots.find(
      (item) =>
        item.weekStart === weekStart && item.dayIndex === dayIndex && item.meal === meal
    );
    if (!slot || slot.status === "skipped") continue;
    const recipe = recipes.get(slot.recipeId);
    if (!recipe) continue;

    meals += 1;
    const wanted =
      slot.status === "done" && slot.portions !== null ? slot.portions : recipe.servings;
    portions += wanted;

    const nutrition = recipeNutrition(recipe, state.products, entries);
    for (const name of nutrition.missing) missing.add(name);
    if (!nutrition.perPortion) continue;

    counted += 1;
    total.energyKcal += nutrition.perPortion.energyKcal * wanted;
    total.proteinG += nutrition.perPortion.proteinG * wanted;
    total.carbohydrateG += nutrition.perPortion.carbohydrateG * wanted;
    total.fatG += nutrition.perPortion.fatG * wanted;
    approximate = approximate || nutrition.approximate;
  }

  return {
    total: counted > 0 ? total : null,
    portions,
    meals,
    missing: [...missing],
    approximate,
  };
}
