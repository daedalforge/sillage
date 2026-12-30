import { describe, expect, it } from "vitest";
import {
  menuDayNutrition,
  nutritionEntry,
  productMacros,
  recipeNutrition,
} from "./nutrition";
import type {
  MenuMeal,
  MenuSlot,
  NutritionEntry,
  Recipe,
  ShoppingProduct,
  ShoppingState,
} from "./types";

function entry(overrides: Partial<NutritionEntry> & { id: number }): NutritionEntry {
  return {
    source: "ciqual",
    sourceId: `${overrides.id}`,
    name: `Référence ${overrides.id}`,
    brand: "",
    quantity: "",
    groupName: "",
    basis: "g",
    energyKcal: 100,
    energyKj: 418.4,
    waterG: null,
    proteinG: 10,
    carbohydrateG: 20,
    fatG: 5,
    sugarsG: null,
    fiberG: null,
    saltG: null,
    sodiumMg: null,
    calciumMg: null,
    ironMg: null,
    magnesiumMg: null,
    potassiumMg: null,
    vitaminCMg: null,
    vitaminEMg: null,
    vitaminDUg: null,
    fetchedAt: null,
    ...overrides,
  };
}

function product(overrides: Partial<ShoppingProduct> & { id: number }): ShoppingProduct {
  return {
    name: `Produit ${overrides.id}`,
    category: "food",
    unit: "paquet",
    unitPlural: "paquets",
    ...overrides,
  };
}

function recipe(
  overrides: Partial<Recipe> & { id: number; ingredients: Recipe["ingredients"] }
): Recipe {
  return {
    name: `Recette ${overrides.id}`,
    kind: "plat",
    servings: 2,
    description: "",
    ...overrides,
  };
}

describe("valeurs nutritionnelles", () => {
  it("convertit une fraction d’emballage en macros", () => {
    const pasta = product({ id: 1, netQuantity: 500, netUnit: "g", nutritionId: 1 });
    const result = productMacros(pasta, entry({ id: 1 }), 0.5);
    expect(result?.macros).toEqual({
      energyKcal: 250,
      proteinG: 25,
      carbohydrateG: 50,
      fatG: 12.5,
    });
    expect(result?.approximate).toBe(false);
  });

  it("calcule des macros par portion avec plusieurs ingrédients", () => {
    const state = {
      products: [
        product({ id: 1, name: "Pâtes", netQuantity: 500, netUnit: "g", nutritionId: 1 }),
        product({ id: 2, name: "Tomates", netQuantity: 400, netUnit: "g", nutritionId: 2 }),
      ],
      entries: [
        entry({ id: 1, energyKcal: 350, proteinG: 12, carbohydrateG: 72, fatG: 1.5 }),
        entry({ id: 2, energyKcal: 24, proteinG: 1.2, carbohydrateG: 4, fatG: 0.2 }),
      ],
    };
    const result = recipeNutrition(
      recipe({
        id: 1,
        ingredients: [
          { productId: 1, quantity: 0.5 },
          { productId: 2, quantity: 1 },
        ],
      }),
      state.products,
      state.entries
    );
    expect(result.missing).toEqual([]);
    expect(result.total?.energyKcal).toBeCloseTo(971, 5);
    expect(result.perPortion?.energyKcal).toBeCloseTo(485.5, 5);
    expect(result.perPortion?.proteinG).toBeCloseTo(17.4, 5);
  });

  it("signale les ingrédients sans contenance ou sans référence", () => {
    const result = recipeNutrition(
      recipe({
        id: 1,
        ingredients: [
          { productId: 1, quantity: 1 },
          { productId: 2, quantity: 1 },
        ],
      }),
      [
        product({ id: 1, name: "Sans contenance", nutritionId: 1 }),
        product({ id: 2, name: "Sans référence", netQuantity: 100, netUnit: "g" }),
      ],
      [entry({ id: 1 })]
    );
    expect(result.total).toBeNull();
    expect(result.missing).toEqual(["Sans contenance", "Sans référence"]);
  });

  it("approximative la conversion entre grammes et millilitres", () => {
    const oil = product({ id: 1, netQuantity: 750, netUnit: "ml", nutritionId: 1 });
    const result = productMacros(oil, entry({ id: 1, basis: "g" }), 0.05);
    expect(result?.approximate).toBe(true);
    expect(result?.macros.energyKcal).toBeCloseTo(37.5, 5);
  });

  it("retrouve une entrée par identifiant", () => {
    expect(nutritionEntry([entry({ id: 1 }), entry({ id: 2 })], 2)?.id).toBe(2);
    expect(nutritionEntry([entry({ id: 1 })], null)).toBeUndefined();
  });
});

function shoppingState(
  overrides: Partial<ShoppingState> & Pick<ShoppingState, "recipes" | "menuSlots">
): ShoppingState {
  return {
    products: [],
    lots: [],
    monthlyBudget: 0,
    planOverrides: [],
    orderOverrides: [],
    orderDiscounts: [],
    orders: [],
    stockEvents: [],
    ...overrides,
  };
}

function slot(
  overrides: Partial<MenuSlot> & {
    weekStart: string;
    dayIndex: number;
    meal: MenuMeal;
    recipeId: number;
  }
): MenuSlot {
  return {
    status: "planned",
    consumedAt: null,
    portions: null,
    ...overrides,
  };
}

describe("nutrition des journées de menu", () => {
  it("additionne les repas prévus et faits sans compter les repas sautés", () => {
    const state = shoppingState({
      products: [product({ id: 1, netQuantity: 100, netUnit: "g", nutritionId: 1 })],
      recipes: [
        recipe({
          id: 1,
          servings: 2,
          ingredients: [{ productId: 1, quantity: 2 }],
        }),
        recipe({
          id: 2,
          servings: 4,
          ingredients: [{ productId: 1, quantity: 4 }],
        }),
        recipe({
          id: 3,
          servings: 1,
          ingredients: [{ productId: 1, quantity: 10 }],
        }),
      ],
      menuSlots: [
        slot({ weekStart: "2026-01-05", dayIndex: 0, meal: "breakfast", recipeId: 1 }),
        slot({
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "lunch",
          recipeId: 2,
          status: "done",
          portions: 2,
        }),
        slot({
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "dinner",
          recipeId: 3,
          status: "skipped",
        }),
      ],
    });

    const result = menuDayNutrition(
      state,
      [entry({ id: 1, energyKcal: 100, proteinG: 10, carbohydrateG: 20, fatG: 5 })],
      "2026-01-05",
      0
    );

    expect(result.meals).toBe(2);
    expect(result.portions).toBe(4);
    expect(result.total?.energyKcal).toBeCloseTo(400, 5);
    expect(result.total?.proteinG).toBeCloseTo(40, 5);
    expect(result.total?.carbohydrateG).toBeCloseTo(80, 5);
    expect(result.total?.fatG).toBeCloseTo(20, 5);
  });

  it("ignore les autres jours et signale les données manquantes", () => {
    const state = shoppingState({
      products: [
        product({ id: 1, name: "Sans contenance", nutritionId: 1 }),
        product({ id: 2, netQuantity: 100, netUnit: "g", nutritionId: 1 }),
      ],
      recipes: [
        recipe({ id: 1, ingredients: [{ productId: 2, quantity: 1 }] }),
        recipe({ id: 2, ingredients: [{ productId: 1, quantity: 1 }] }),
      ],
      menuSlots: [
        slot({ weekStart: "2026-01-05", dayIndex: 0, meal: "breakfast", recipeId: 1 }),
        slot({ weekStart: "2026-01-05", dayIndex: 1, meal: "lunch", recipeId: 1 }),
        slot({ weekStart: "2026-01-05", dayIndex: 0, meal: "dinner", recipeId: 2 }),
      ],
    });

    const result = menuDayNutrition(
      state,
      [entry({ id: 1, energyKcal: 100 })],
      "2026-01-05",
      0
    );

    expect(result.total?.energyKcal).toBeCloseTo(100, 5);
    expect(result.meals).toBe(2);
    expect(result.missing).toEqual(["Sans contenance"]);
    expect(result.approximate).toBe(false);
  });

  it("renvoie un total nul quand aucun repas n’est chiffrable", () => {
    const state = shoppingState({
      products: [product({ id: 1, name: "Inconnu" })],
      recipes: [recipe({ id: 1, ingredients: [{ productId: 1, quantity: 1 }] })],
      menuSlots: [
        slot({ weekStart: "2026-01-05", dayIndex: 0, meal: "breakfast", recipeId: 1 }),
      ],
    });

    const result = menuDayNutrition(state, [], "2026-01-05", 0);

    expect(result.total).toBeNull();
    expect(result.meals).toBe(1);
    expect(result.missing).toEqual(["Inconnu"]);
  });
});
