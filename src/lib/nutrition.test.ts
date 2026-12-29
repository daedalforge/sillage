import { describe, expect, it } from "vitest";
import { nutritionEntry, productMacros, recipeNutrition } from "./nutrition";
import type { NutritionEntry, Recipe, ShoppingProduct } from "./types";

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
