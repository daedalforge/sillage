import { describe, expect, it } from "vitest";
import {
  computeMacroSplit,
  DEFAULT_MEAL_TARGETS,
  defaultYieldFactor,
  goalsForMeal,
  goalsFromPercentages,
  macroPercentTotal,
  mealTargetsOf,
  mealTargetTotal,
  menuDayNutrition,
  menuWeekNutrition,
  normalizeMealTargets,
  NUTRITION_GOAL_PRESETS,
  nutritionEntry,
  optimizeRecipeIngredients,
  percentagesFromGoals,
  pickBestVariantForMethod,
  productMacros,
  recipeNutrition,
  roundIngredientQuantity,
} from "./nutrition";
import { emptyShoppingState } from "./shopping";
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
    description: "",
    category: "food",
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
  it("calcule les macros d’une quantité exprimée en grammes", () => {
    const result = productMacros(entry({ id: 1 }), 250, "g");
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
        product({ id: 1, name: "Pâtes", nutritionId: 1 }),
        product({ id: 2, name: "Tomates", nutritionId: 2 }),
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
          { productId: 1, quantity: 250, unit: "g" },
          { productId: 2, quantity: 400, unit: "g" },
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
          { productId: 1, quantity: 100, unit: "g" },
          { productId: 2, quantity: 100, unit: "g" },
        ],
      }),
      [
        product({ id: 1, name: "Sans contenance" }),
        product({ id: 2, name: "Sans référence", nutritionId: 2 }),
      ],
      [entry({ id: 1 })]
    );
    expect(result.total).toBeNull();
    expect(result.missing).toEqual(["Sans contenance", "Sans référence"]);
  });

  it("approximative la conversion entre grammes et millilitres", () => {
    const result = productMacros(entry({ id: 1, basis: "g" }), 37.5, "ml");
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
    defaultOrderAccountId: null,
    products: [],
    lots: [],
    monthlyBudget: 0,
    planOverrides: [],
    orderOverrides: [],
    orderDiscounts: [],
    orders: [],
    stockEvents: [],
    categoryConfigs: emptyShoppingState().categoryConfigs,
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
      products: [product({ id: 1, nutritionId: 1 })],
      recipes: [
        recipe({
          id: 1,
          servings: 2,
          ingredients: [{ productId: 1, quantity: 200, unit: "g" }],
        }),
        recipe({
          id: 2,
          servings: 4,
          ingredients: [{ productId: 1, quantity: 400, unit: "g" }],
        }),
        recipe({
          id: 3,
          servings: 1,
          ingredients: [{ productId: 1, quantity: 1000, unit: "g" }],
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
        product({ id: 1, name: "Sans contenance" }),
        product({ id: 2, nutritionId: 1 }),
      ],
      recipes: [
        recipe({ id: 1, ingredients: [{ productId: 2, quantity: 100, unit: "g" }] }),
        recipe({ id: 2, ingredients: [{ productId: 1, quantity: 100, unit: "g" }] }),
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
      recipes: [
        recipe({ id: 1, ingredients: [{ productId: 1, quantity: 100, unit: "g" }] }),
      ],
      menuSlots: [
        slot({ weekStart: "2026-01-05", dayIndex: 0, meal: "breakfast", recipeId: 1 }),
      ],
    });

    const result = menuDayNutrition(state, [], "2026-01-05", 0);

    expect(result.total).toBeNull();
    expect(result.meals).toBe(1);
    expect(result.missing).toEqual(["Inconnu"]);
  });

  it("calcule des œufs à la pièce, gère le cru vs cuit et conserve les macros", () => {
    const eggProduct = product({
      id: 10,
      name: "Œufs",
      nutritionId: 10,
      unitWeightG: 55,
    });
    const eggRaw = entry({
      id: 10,
      name: "Oeuf cru",
      foodState: "raw",
      energyKcal: 140,
      proteinG: 12.8,
      carbohydrateG: 0.06,
      fatG: 9.83,
    });
    const eggHard = entry({
      id: 11,
      name: "Oeuf dur",
      foodState: "cooked",
      energyKcal: 134,
      proteinG: 13.5,
      carbohydrateG: 0.52,
      fatG: 8.62,
    });
    const eggSoft = entry({
      id: 12,
      name: "Oeuf à la coque",
      foodState: "cooked",
      energyKcal: 142,
      proteinG: 12.2,
      carbohydrateG: 1.08,
      fatG: 9.82,
    });

    expect(pickBestVariantForMethod([eggHard, eggSoft], "hard_boiled")?.id).toBe(11);
    expect(pickBestVariantForMethod([eggHard, eggSoft], "soft_boiled")?.id).toBe(12);

    const twoRaw = productMacros(eggRaw, 2, "pièce", { product: eggProduct });
    const twoSoft = productMacros(eggSoft, 2, "pièce", {
      product: eggProduct,
      cookingMethod: "soft_boiled",
      weightBasis: "raw",
    });
    expect(twoRaw?.effectiveQuantity).toBeCloseTo(110);
    expect(twoRaw?.macros.energyKcal).toBeCloseTo(154);
    expect(twoSoft?.macros.energyKcal).toBeCloseTo(156.2);

    // Pâtes : 100 g sèches (358 kcal/100g) vs 230 g cuites avec rendement 2,3
    const dryPasta = entry({
      id: 20,
      name: "Pâtes sèches, crues",
      foodState: "raw",
      energyKcal: 358,
      proteinG: 12,
      carbohydrateG: 72,
      fatG: 1.5,
    });
    const pastaProduct = product({ id: 20, name: "Pâtes", nutritionId: 20 });
    expect(defaultYieldFactor("boiled", pastaProduct, dryPasta)).toBeCloseTo(2.3);
    const weighedCooked = productMacros(dryPasta, 230, "g", {
      product: pastaProduct,
      cookingMethod: "boiled",
      weightBasis: "cooked",
    });
    expect(weighedCooked?.effectiveQuantity).toBeCloseTo(100);
    expect(weighedCooked?.macros.energyKcal).toBeCloseTo(358);

    // Poulet : 150 g cru avec fiche grillée (141 kcal/100g) et rendement 0,75
    const grilledChicken = entry({
      id: 30,
      name: "Poulet, filet sans peau grillé/poêlé",
      foodState: "cooked",
      energyKcal: 141,
      proteinG: 30.1,
      carbohydrateG: null,
      fatG: 2.0,
    });
    const chickenProduct = product({ id: 30, name: "Filet de poulet", nutritionId: 30 });
    const chickenResult = productMacros(grilledChicken, 150, "g", {
      product: chickenProduct,
      cookingMethod: "pan",
      weightBasis: "raw",
    });
    expect(chickenResult).not.toBeNull();
    expect(chickenResult?.effectiveQuantity).toBeCloseTo(112.5);
    expect(chickenResult?.macros.energyKcal).toBeCloseTo(158.625);
    expect(chickenResult?.macros.carbohydrateG).toBe(0);
  });

  it("gère les portions planifiées multi-items, les produits directs, les collations et la surcharge de lot", () => {
    const state = shoppingState({
      products: [
        product({ id: 1, name: "Gratin", nutritionId: 1 }),
        product({ id: 2, name: "Œufs", nutritionId: 2, unitWeightG: 55 }),
      ],
      lots: [
        {
          id: 1,
          productId: 1,
          store: "Biocoop",
          brand: "Bio",
          unit: "paquet",
          unitPlural: "paquets",
          quantity: 1,
          netQuantity: 500,
          netUnit: "g",
          unitPrice: 3,
          purchaseDate: "2026-01-01",
          expiryDate: null,
          nutritionId: 3, // surcharge spécifique au lot actif !
        },
      ],
      recipes: [
        recipe({
          id: 1,
          servings: 4, // recette de 4 parts
          ingredients: [{ productId: 1, quantity: 400, unit: "g" }],
        }),
      ],
      menuSlots: [
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "lunch",
          status: "planned",
          consumedAt: null,
          portions: null,
          items: [
            // Seulement 1 part planifiée (pas les 4 !) + 2 œufs directs
            { id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1 },
            { id: 2, kind: "product", productId: 2, quantity: 2, unit: "pièce" },
          ],
        },
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "snack",
          status: "planned",
          consumedAt: null,
          portions: null,
          items: [{ id: 1, kind: "product", productId: 2, quantity: 1, unit: "pièce" }],
        },
      ],
    });

    const entries = [
      entry({ id: 1, energyKcal: 100 }),
      entry({ id: 2, energyKcal: 140, proteinG: 12.8, carbohydrateG: 0.1, fatG: 9.8, fiberG: 0 }),
      entry({ id: 3, energyKcal: 200, proteinG: 15, carbohydrateG: 25, fatG: 4, fiberG: 6 }),
    ];

    const day = menuDayNutrition(state, entries, "2026-01-05", 0);
    // 1 part de recette (100 g avec fiche lot #3 à 200 kcal/100g = 200 kcal)
    // + 3 œufs au total (3 * 55 g = 165 g à 140 kcal/100g = 231 kcal) => 431 kcal
    expect(day.meals).toBe(2);
    expect(day.itemCount).toBe(3);
    expect(day.total?.energyKcal).toBeCloseTo(431, 3);
    expect(day.fullTotal?.fiberG).toBeCloseTo(6, 3);
    expect(computeMacroSplit(day.total)).not.toBeNull();

    const week = menuWeekNutrition(state, entries, "2026-01-05");
    expect(week.activeDays).toBe(1);
    expect(week.average?.energyKcal).toBeCloseTo(431, 3);
  });

  it("isole les apports nutritionnels journaliers et hebdomadaires de chaque personne", () => {
    const state = shoppingState({
      products: [product({ id: 1, name: "Riz", nutritionId: 1 })],
      recipes: [
        recipe({
          id: 1,
          servings: 2,
          ingredients: [{ productId: 1, quantity: 200, unit: "g" }], // 100 g / part
        }),
      ],
      menuPeople: [
        { id: "default", name: "Moi", color: "#27745a" },
        { id: "wife", name: "Ma femme", color: "#a25e85" },
      ],
      menuSlots: [
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "lunch",
          personId: "default",
          status: "planned",
          consumedAt: null,
          portions: null,
          items: [{ id: 1, kind: "recipe", recipeId: 1, plannedPortions: 2 }], // 200 g => 700 kcal
        },
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "lunch",
          personId: "wife",
          status: "planned",
          consumedAt: null,
          portions: null,
          items: [{ id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1 }], // 100 g => 350 kcal
        },
      ],
    });
    const entries = [
      entry({ id: 1, energyKcal: 350, proteinG: 8, carbohydrateG: 76, fatG: 1 }),
    ];

    const myDay = menuDayNutrition(state, entries, "2026-01-05", 0, "default");
    const wifeDay = menuDayNutrition(state, entries, "2026-01-05", 0, "wife");
    expect(myDay.total?.energyKcal).toBeCloseTo(700, 3);
    expect(wifeDay.total?.energyKcal).toBeCloseTo(350, 3);
    expect(menuWeekNutrition(state, entries, "2026-01-05", "default").average?.energyKcal).toBeCloseTo(
      700,
      3
    );
    expect(menuWeekNutrition(state, entries, "2026-01-05", "wife").average?.energyKcal).toBeCloseTo(
      350,
      3
    );
  });

  it("filtre uniquement les repas marqués done quand onlyDone est activé", () => {
    const state = shoppingState({
      products: [product({ id: 1, name: "Poulet", nutritionId: 1 })],
      recipes: [],
      menuSlots: [
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "lunch",
          status: "done",
          consumedAt: "2026-01-05",
          portions: null,
          items: [{ id: 1, kind: "product", productId: 1, quantity: 100, unit: "g" }],
        },
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "dinner",
          status: "planned",
          consumedAt: null,
          portions: null,
          items: [{ id: 2, kind: "product", productId: 1, quantity: 200, unit: "g" }],
        },
        {
          weekStart: "2026-01-05",
          dayIndex: 0,
          meal: "snack",
          status: "skipped",
          consumedAt: null,
          portions: null,
          items: [{ id: 3, kind: "product", productId: 1, quantity: 50, unit: "g" }],
        },
      ],
    });
    const entries = [
      entry({ id: 1, energyKcal: 165, proteinG: 31, carbohydrateG: 0, fatG: 3.6, fiberG: 0 }),
    ];

    const allDay = menuDayNutrition(state, entries, "2026-01-05", 0);
    const doneOnly = menuDayNutrition(state, entries, "2026-01-05", 0, "default", {
      onlyDone: true,
    });

    expect(allDay.meals).toBe(2);
    expect(allDay.total?.energyKcal).toBeCloseTo(495, 3);
    expect(doneOnly.meals).toBe(1);
    expect(doneOnly.total?.energyKcal).toBeCloseTo(165, 3);
    expect(doneOnly.total?.proteinG).toBeCloseTo(31, 3);
  });

  it("convertit proprement les objectifs entre pourcentages (% kcal) et grammes", () => {
    const grams = goalsFromPercentages(2000, {
      proteinPct: 17,
      carbohydratePct: 45,
      fatPct: 35,
      fiberPct: 3,
    });
    expect(grams).toEqual({
      proteinG: 85,
      carbohydrateG: 225,
      fatG: 78,
      fiberG: 30,
    });

    const pcts = percentagesFromGoals(2000, grams);
    expect(pcts.proteinPct).toBeCloseTo(17, 1);
    expect(pcts.carbohydratePct).toBeCloseTo(45, 1);
    expect(pcts.fatPct).toBeCloseTo(35.1, 1);
    expect(pcts.fiberPct).toBeCloseTo(3, 1);
    expect(macroPercentTotal(pcts)).toBeCloseTo(100.1, 1);

    // Sans énergie renseignée, aucune conversion n'est forcée.
    expect(
      goalsFromPercentages(null, {
        proteinPct: 25,
        carbohydratePct: 45,
        fatPct: 27,
        fiberPct: 3,
      })
    ).toEqual({
      proteinG: null,
      carbohydrateG: null,
      fatG: null,
      fiberG: null,
    });
  });

  it("propose des pré-réglages nutritionnels cohérents totalisant 100 %", () => {
    expect(NUTRITION_GOAL_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const preset of NUTRITION_GOAL_PRESETS) {
      expect(macroPercentTotal(preset.split)).toBe(100);
      expect(preset.defaultKcal).toBeGreaterThan(1000);
      const grams = goalsFromPercentages(preset.defaultKcal, preset.split);
      expect(grams.proteinG).toBeGreaterThan(50);
      expect(grams.carbohydrateG).toBeGreaterThan(50);
      expect(grams.fatG).toBeGreaterThan(30);
      expect(grams.fiberG).toBeGreaterThanOrEqual(25);
    }
  });

  it("calcule les objectifs par repas et optimise les poids d’une recette", () => {
    const goals = {
      energyKcal: 2000,
      proteinG: 140,
      carbohydrateG: 200,
      fatG: 70,
      fiberG: 30,
      saltG: 5,
    };
    expect(mealTargetsOf(goals)).toEqual(DEFAULT_MEAL_TARGETS);
    expect(mealTargetTotal(DEFAULT_MEAL_TARGETS)).toBe(100);

    const normalized = normalizeMealTargets([
      { id: "a", label: "Petit-déj", pct: 10 },
      { id: "b", label: "Déjeuner", pct: 20 },
      { id: "c", label: "Dîner", pct: 20 },
    ]);
    expect(mealTargetTotal(normalized)).toBe(100);
    expect(normalized[0].pct).toBe(20);

    const lunchTarget = goalsForMeal(goals, 40);
    expect(lunchTarget.energyKcal).toBeCloseTo(800, 5);
    expect(lunchTarget.proteinG).toBeCloseTo(56, 5);
    expect(lunchTarget.carbohydrateG).toBeCloseTo(80, 5);
    expect(lunchTarget.fatG).toBeCloseTo(28, 5);

    const products = [
      product({ id: 1, name: "Riz sec", nutritionId: 1 }),
      product({ id: 2, name: "Poulet cru", nutritionId: 2 }),
      product({ id: 3, name: "Huile d’olive", nutritionId: 3 }),
      product({ id: 4, name: "Sel", nutritionId: 4 }),
    ];
    const entries = [
      entry({ id: 1, energyKcal: 350, proteinG: 7, carbohydrateG: 78, fatG: 0.6, fiberG: 1.5 }),
      entry({ id: 2, energyKcal: 120, proteinG: 23, carbohydrateG: 0, fatG: 2.6, fiberG: 0 }),
      entry({ id: 3, energyKcal: 900, proteinG: 0, carbohydrateG: 0, fatG: 100, fiberG: 0 }),
      entry({ id: 4, energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0 }),
    ];
    const baseIngredients = [
      { productId: 1, productName: "Riz sec", quantity: 80, unit: "g" },
      { productId: 2, productName: "Poulet cru", quantity: 150, unit: "g" },
      { productId: 3, productName: "Huile d’olive", quantity: 10, unit: "g" },
      { productId: 4, productName: "Sel", quantity: 2, unit: "g", locked: true },
    ];

    const proportional = optimizeRecipeIngredients(
      baseIngredients,
      1,
      lunchTarget,
      products,
      entries,
      undefined,
      { mode: "proportional" }
    );
    expect(proportional.adjustable).toBe(true);
    expect(proportional.items[3].suggestedQuantity).toBe(2);
    expect(Math.abs(proportional.afterPerPortion.energyKcal - 800)).toBeLessThan(15);

    const optimized = optimizeRecipeIngredients(
      baseIngredients,
      1,
      lunchTarget,
      products,
      entries,
      undefined,
      { mode: "optimize" }
    );
    expect(optimized.adjustable).toBe(true);
    expect(optimized.items[3].suggestedQuantity).toBe(2);
    expect(Math.abs(optimized.afterPerPortion.energyKcal - 800)).toBeLessThan(30);
    expect(Math.abs(optimized.afterPerPortion.proteinG - 56)).toBeLessThan(5);
    expect(Math.abs(optimized.afterPerPortion.carbohydrateG - 80)).toBeLessThan(8);
    expect(Math.abs(optimized.afterPerPortion.fatG - 28)).toBeLessThan(4);
    expect(roundIngredientQuantity(12.4, "g")).toBe(12);
    expect(roundIngredientQuantity(2.3, "pièce")).toBe(2.5);
    expect(roundIngredientQuantity(0.0342, "kg")).toBe(0.034);
    expect(roundIngredientQuantity(0.0002, "kg")).toBe(0.001);
  });
});
