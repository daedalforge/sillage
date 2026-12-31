import { describe, expect, it } from "vitest";
import {
  DEFAULT_MENU_PERSON_ID,
  assignedSlotCount,
  averageUnitPrice,
  basePriceLabel,
  baseUnitOf,
  cloneShoppingState,
  consumeStock,
  copyMenuWeekToPerson,
  coverageLabel,
  emptyShoppingState,
  formatNeed,
  formatQuantity,
  getMenuCoverage,
  getMenuGaps,
  getMenuSummary,
  getPlanRows,
  getPlanSummary,
  groupMenuGapsByStore,
  groupPlanRowsByStore,
  lotHasDistinctPack,
  lotPortionPrice,
  lotPortionQuantity,
  lotRemainingPortions,
  menuDemand,
  menuPeopleOf,
  menuProducts,
  menuRecipes,
  menuSlotFor,
  menuSlotStatusLabel,
  monthMenuDemand,
  needOf,
  nextId,
  personNutritionGoals,
  planMenuConsumption,
  pluralizeUnitName,
  pluralUnit,
  productHasStockHistory,
  productPortionInBase,
  purchaseStock,
  quantityLabel,
  receivePurchaseOrder,
  recordInventory,
  recipeCost,
  recipeCostPerPortion,
  commitRecipeUpdate,
  recipeVersionNumber,
  resolveRecipeVersion,
  slotCost,
  slotLabel,
  recipeProducts,
  recipeKindLabel,
  recipeUsageCount,
  referencePriceScale,
  reopenMenuSlot,
  skipMenuSlot,
  shoppingCategoryColor,
  shoppingCategoryLabel,
  shoppingStats,
  statusOf,
  stockEventKindLabel,
  stockOf,
  stockValueOf,
  storeColor,
  storePrices,
  undoStockEvent,
  validateMenuDay,
  validateMenuSlot,
  wasteStockLot,
  weekDaysFor,
  weekRangeLabel,
  weekShift,
  weekStartOf,
  zeroStock,
} from "./shopping";
import type {
  MenuSlot,
  Recipe,
  RecipeIngredient,
  ShoppingLot,
  ShoppingProduct,
  ShoppingState,
} from "./types";

const WEEK = "2026-12-28";

describe("unité de base", () => {
  it("replie sur une unité standard sans lot ni recette", () => {
    const shopping = emptyShoppingState();
    shopping.products.push(product({ id: 1 }));
    shopping.products.push(product({ id: 2, category: "hygiene" }));
    expect(baseUnitOf(shopping, 1)).toBe("g");
    expect(baseUnitOf(shopping, 2)).toBe("pièce");
  });
});

function product(overrides: Partial<ShoppingProduct> & { id: number }): ShoppingProduct {
  return {
    name: `Produit ${overrides.id}`,
    description: "",
    category: "food",
    ...overrides,
  };
}

function lot(overrides: Partial<ShoppingLot> & { id: number; productId: number }): ShoppingLot {
  return {
    store: "E.Leclerc",
    brand: "",
    unit: "unité",
    unitPlural: "unités",
    quantity: 0,
    netQuantity: 1,
    netUnit: "unité",
    unitPrice: 1,
    purchaseDate: "2026-12-01",
    expiryDate: null,
    ...overrides,
  };
}

function recipe(
  overrides: Omit<Partial<Recipe>, "ingredients"> & {
    id: number;
    ingredients: Array<Omit<RecipeIngredient, "unit"> & { unit?: string }>;
  }
): Recipe {
  return {
    name: `Recette ${overrides.id}`,
    kind: "plat",
    servings: 2,
    description: "",
    ...overrides,
    ingredients: overrides.ingredients.map((ingredient) => ({
      unit: "unité",
      ...ingredient,
    })),
  };
}

function slot(dayIndex: number, recipeId: number, meal: MenuSlot["meal"] = "lunch"): MenuSlot {
  return {
    weekStart: WEEK,
    dayIndex,
    meal,
    recipeId,
    status: "planned",
    consumedAt: null,
    portions: null,
  };
}

function state(): ShoppingState {
  return {
    defaultOrderAccountId: null,
    products: [
      product({
        id: 1,
        name: "Café en grains 500 g",
      }),
      product({
        id: 2,
        name: "Lait demi-écrémé 1 L",
      }),
      product({
        id: 3,
        name: "Pâtes complètes 500 g",
      }),
      product({
        id: 4,
        name: "Tomates concassées 400 g",
      }),
      product({
        id: 5,
        name: "Shampoing 400 ml",
        category: "hygiene",
      }),
      product({
        id: 6,
        name: "Lessive 30 lavages",
        category: "home",
      }),
    ],
    lots: [
      lot({ id: 1, productId: 1, store: "E.Leclerc", quantity: 1, unitPrice: 6.9 }),
      lot({ id: 2, productId: 1, store: "Carrefour Market", unitPrice: 6.7 }),
      lot({ id: 3, productId: 2, store: "E.Leclerc", quantity: 2, unitPrice: 1.05 }),
      lot({ id: 4, productId: 3, store: "E.Leclerc", quantity: 1, unitPrice: 1.2 }),
      lot({ id: 5, productId: 3, store: "Carrefour Market", quantity: 1, unitPrice: 1.15 }),
      lot({ id: 6, productId: 4, store: "E.Leclerc", quantity: 1, unitPrice: 1.05 }),
      lot({ id: 7, productId: 5, store: "Carrefour Market", unitPrice: 3.9 }),
      lot({ id: 8, productId: 5, store: "E.Leclerc", unitPrice: 4.1 }),
    ],
    recipes: [
      recipe({
        id: 1,
        name: "Pâtes au lait",
        ingredients: [
          { productId: 3, quantity: 0.5 },
          { productId: 2, quantity: 1 },
        ],
      }),
      recipe({
        id: 2,
        name: "Café au lait",
        ingredients: [
          { productId: 1, quantity: 1 },
          { productId: 2, quantity: 1 },
        ],
      }),
    ],
    menuSlots: [
      slot(0, 1),
      slot(1, 1),
      slot(2, 1),
      slot(3, 1),
      slot(4, 2),
      slot(5, 2),
      slot(6, 2),
    ],
    monthlyBudget: 40,
    planOverrides: [],
    orderOverrides: [],
    orderDiscounts: [],
    orders: [],
    stockEvents: [],
    categoryConfigs: emptyShoppingState().categoryConfigs,
  };
}

describe("shopping stock and prices", () => {
  it("calcule le stock, la valeur, le prix moyen et les statuts", () => {
    const shopping = state();
    const cafe = shopping.products[0];
    expect(stockOf(shopping, 1)).toBe(1);
    expect(stockValueOf(shopping, 1)).toBeCloseTo(6.9);
    expect(averageUnitPrice(shopping, 1)).toBeCloseTo(6.9);
    expect(needOf(shopping, cafe, "2026-12")).toBe(0);
    expect(statusOf(shopping, cafe, "2026-12")).toEqual({
      key: "ok",
      label: "Stock suffisant",
    });
    expect(statusOf(shopping, shopping.products[1], "2026-12")).toEqual({
      key: "missing",
      label: "À acheter",
    });
    expect(statusOf(shopping, shopping.products[4], "2026-12")).toEqual({
      key: "rupture",
      label: "Rupture",
    });
    expect(needOf(shopping, cafe, "2027-01")).toBeCloseTo(2);
    expect(statusOf(shopping, cafe, "2027-01")).toEqual({
      key: "missing",
      label: "À acheter",
    });
    expect(averageUnitPrice(shopping, 6)).toBeNull();
    expect(coverageLabel(shopping, cafe, "2027-01")).toBe("≈ 1 jour");
    expect(coverageLabel(shopping, shopping.products[4], "2026-12")).toBe("—");
    expect(shoppingStats(shopping, "2026-12")).toEqual({
      productCount: 6,
      stockValue: 12.4,
      ruptureCount: 2,
      toBuyCount: 1,
    });
    expect(shoppingStats(shopping, "2027-01").toBuyCount).toBe(2);
    expect(monthMenuDemand(shopping, "2026-12").get(2)).toBe(4);
    expect(monthMenuDemand(shopping, "2027-01").get(2)).toBe(3);
  });

  it("calcule la couverture sur les jours réellement couverts par le plan du mois", () => {
    const shopping = state();
    const chou = product({
      id: 1,
      name: "Chou vert",
    });
    shopping.products[0] = chou;
    shopping.lots[0].quantity = 0.46;
    shopping.recipes[1].ingredients = [{ productId: 1, quantity: 0.05, unit: "unité" }];
    shopping.menuSlots = [
      slot(4, 2, "lunch"),
      slot(4, 2, "dinner"),
      slot(5, 2, "lunch"),
      slot(5, 2, "dinner"),
      slot(6, 2, "lunch"),
      slot(6, 2, "dinner"),
    ];
    expect(monthMenuDemand(shopping, "2027-01").get(1)).toBeCloseTo(0.3);
    expect(coverageLabel(shopping, chou, "2027-01")).toBe("≈ 4,6 jours");
  });

  it("calcule le besoin du mois à partir des seuls repas prévus dans les menus", () => {
    const shopping = state();
    const cafe = shopping.products[0];

    shopping.menuSlots.forEach((item) => {
      item.status = "done";
    });
    expect(needOf(shopping, cafe, "2027-01")).toBe(0);
    expect(statusOf(shopping, cafe, "2027-01")).toEqual({
      key: "ok",
      label: "Stock suffisant",
    });

    shopping.menuSlots[4].status = "planned";
    shopping.menuSlots[4].consumedAt = null;
    shopping.menuSlots[4].portions = null;
    expect(monthMenuDemand(shopping, "2027-01").get(1)).toBe(1);
    expect(needOf(shopping, cafe, "2027-01")).toBe(0);
    expect(statusOf(shopping, cafe, "2027-01")).toEqual({
      key: "ok",
      label: "Stock suffisant",
    });

    shopping.lots[0].quantity = 0.5;
    shopping.menuSlots[5].status = "planned";
    shopping.menuSlots[5].consumedAt = null;
    shopping.menuSlots[5].portions = null;
    shopping.menuSlots[6].status = "planned";
    shopping.menuSlots[6].consumedAt = null;
    shopping.menuSlots[6].portions = null;
    expect(monthMenuDemand(shopping, "2027-01").get(1)).toBe(3);
    expect(needOf(shopping, cafe, "2027-01")).toBeCloseTo(2.5);
    expect(statusOf(shopping, cafe, "2027-01")).toEqual({
      key: "missing",
      label: "À acheter",
    });

    shopping.menuSlots[4].status = "skipped";
    expect(needOf(shopping, cafe, "2027-01")).toBeCloseTo(1.5);
  });

  it("utilise le lot épuisé comme prix connu et trie les enseignes", () => {
    const shopping = state();
    expect(storePrices(shopping, 1)).toMatchObject([
      { store: "Carrefour Market", unitPrice: 6.7 },
      { store: "E.Leclerc", unitPrice: 6.9 },
    ]);
    expect(storePrices(shopping, 6)).toEqual([]);
    expect(statusOf(shopping, shopping.products[2], "2026-12").label).toBe("Stock suffisant");
  });
});

describe("stock events and meal consumption", () => {
  it("exclut les repas faits et sautés de la demande restante", () => {
    const shopping = state();
    shopping.menuSlots[0].status = "done";
    shopping.menuSlots[0].consumedAt = "2026-12-28";
    shopping.menuSlots[0].portions = 2;
    shopping.menuSlots[1].status = "skipped";

    const demand = menuDemand(shopping, WEEK);
    expect(demand.get(1)).toBe(3);
    expect(demand.get(2)).toBe(5);
    expect(demand.get(3)).toBe(1);

    const summary = getMenuSummary(shopping, WEEK);
    expect(summary.plannedCount).toBe(7);
    expect(summary.doneCount).toBe(1);
    expect(summary.skippedCount).toBe(1);
    expect(summary.remainingCount).toBe(5);
    expect(summary.totalSlots).toBe(21);
    expect(summary.totalCost).toBeCloseTo(26.5);
  });

  it("planifie la consommation d'un repas au prorata des portions", () => {
    const shopping = state();
    const plan = planMenuConsumption(shopping, WEEK, 0, "lunch", 1);
    expect(plan?.portions).toBe(1);
    const pasta = plan?.lines.find((line) => line.product.id === 3);
    const milk = plan?.lines.find((line) => line.product.id === 2);
    expect(pasta?.items[0].delta).toBeCloseTo(-0.25);
    expect(milk?.items[0].delta).toBeCloseTo(-0.5);
    expect(plan?.shortages).toEqual([]);
    expect(planMenuConsumption(shopping, WEEK, 0, "lunch", 0)).toBeNull();
    expect(planMenuConsumption(shopping, WEEK, 0, "lunch", 3)).toBeNull();
    expect(planMenuConsumption(shopping, WEEK, 0, "dinner", 2)).toBeNull();
  });

  it("déduit en FEFO, crée un événement par produit et sait annuler un repas", () => {
    const shopping = state();
    shopping.lots.push(
      lot({
        id: 9,
        productId: 2,
        store: "Test",
        quantity: 1,
        unitPrice: 1.1,
        expiryDate: "2026-12-30",
      })
    );
    shopping.lots.find((item) => item.id === 3)!.expiryDate = "2027-01-10";

    const result = validateMenuSlot(shopping, WEEK, 0, "lunch", {
      date: "2026-12-28",
      portions: 1,
    });
    expect(result.ok).toBe(true);
    expect(result.events).toHaveLength(2);
    expect(result.events.map((event) => event.productId).sort()).toEqual([2, 3]);
    expect(result.events.every((event) => event.kind === "menu")).toBe(true);
    expect(
      result.events.every(
        (event) =>
          event.menu?.weekStart === WEEK &&
          event.menu?.dayIndex === 0 &&
          event.menu?.meal === "lunch"
      )
    ).toBe(true);
    expect(shopping.lots.find((item) => item.id === 4)!.quantity).toBeCloseTo(0.75);
    expect(shopping.lots.find((item) => item.id === 9)!.quantity).toBeCloseTo(0.5);
    expect(shopping.lots.find((item) => item.id === 3)!.quantity).toBeCloseTo(2);

    const slot = menuSlotFor(shopping, WEEK, 0, "lunch")!;
    expect(slot.status).toBe("done");
    expect(slot.consumedAt).toBe("2026-12-28");
    expect(slot.portions).toBe(1);
    expect(menuDemand(shopping, WEEK).get(2)).toBe(6);

    const beforeReopen = shopping.stockEvents.length;
    const reopened = reopenMenuSlot(shopping, WEEK, 0, "lunch", { date: "2026-12-29" });
    expect(reopened.ok).toBe(true);
    expect(reopened.restoredLots).toBe(2);
    expect(reopened.events).toHaveLength(2);
    expect(shopping.stockEvents.length).toBe(beforeReopen + 2);
    expect(reopened.events.every((event) => event.kind === "reversal")).toBe(true);
    expect(
      shopping.stockEvents
        .filter((event) => event.kind === "menu")
        .every((event) => event.reversed)
    ).toBe(true);
    expect(shopping.lots.find((item) => item.id === 4)!.quantity).toBeCloseTo(1);
    expect(shopping.lots.find((item) => item.id === 9)!.quantity).toBeCloseTo(1);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")!.status).toBe("planned");
    expect(reopenMenuSlot(shopping, WEEK, 0, "lunch", { date: "2026-12-29" }).ok).toBe(false);

    expect(menuSlotStatusLabel("planned")).toBe("À venir");
    expect(menuSlotStatusLabel("done")).toBe("Fait");
    expect(menuSlotStatusLabel("skipped")).toBe("Sauté");
    expect(stockEventKindLabel("purchase")).toBe("Achat");
    expect(stockEventKindLabel("zero")).toBe("Mise à zéro");
  });

  it("refuse un repas en manque sans rien modifier, puis accepte avec allowMissing", () => {
    const shopping = state();
    shopping.lots.find((item) => item.id === 1)!.quantity = 0;
    shopping.lots.find((item) => item.id === 2)!.quantity = 0;
    const before = cloneShoppingState(shopping);

    const refused = validateMenuSlot(shopping, WEEK, 4, "lunch", { date: "2026-12-28" });
    expect(refused.ok).toBe(false);
    expect(refused.events).toEqual([]);
    expect(refused.shortages).toHaveLength(1);
    expect(refused.shortages[0].product.id).toBe(1);
    expect(refused.shortages[0].missing).toBeCloseTo(1);
    expect(shopping).toEqual(before);

    const allowed = validateMenuSlot(shopping, WEEK, 4, "lunch", {
      date: "2026-12-28",
      allowMissing: true,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.events).toHaveLength(1);
    expect(allowed.events[0].productId).toBe(2);
    expect(allowed.shortages[0].product.id).toBe(1);
    expect(stockOf(shopping, 2)).toBeCloseTo(1);
    expect(menuSlotFor(shopping, WEEK, 4, "lunch")!.status).toBe("done");
  });

  it("valide toute une journée et ne crée rien pour une semaine vide", () => {
    const shopping = state();
    const result = validateMenuDay(shopping, WEEK, 0, { date: "2026-12-28" });
    expect(result.ok).toBe(true);
    expect(result.validated).toBe(1);
    expect(result.events).toHaveLength(2);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")!.status).toBe("done");

    const emptyWeek = validateMenuDay(shopping, weekShift(WEEK, 1), 0, {
      date: "2026-12-28",
    });
    expect(emptyWeek).toEqual({ ok: true, validated: 0, events: [], shortages: [] });
  });

  it("additionne les besoins de tous les repas du jour avant de valider", () => {
    const shopping = state();
    shopping.lots.find((item) => item.id === 3)!.quantity = 1;
    shopping.menuSlots.push(slot(0, 2, "dinner"));
    const before = cloneShoppingState(shopping);

    const refused = validateMenuDay(shopping, WEEK, 0, { date: "2026-12-28" });
    expect(refused.ok).toBe(false);
    expect(refused.validated).toBe(0);
    expect(refused.shortages.map((item) => item.product.id)).toEqual([2]);
    expect(shopping).toEqual(before);

    const allowed = validateMenuDay(shopping, WEEK, 0, {
      date: "2026-12-28",
      allowMissing: true,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.validated).toBe(2);
    expect(allowed.shortages.map((item) => item.product.id)).toEqual([2]);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")!.status).toBe("done");
    expect(menuSlotFor(shopping, WEEK, 0, "dinner")!.status).toBe("done");
    expect(stockOf(shopping, 2)).toBe(0);
  });

  it("saute un repas puis le rouvre sans événement", () => {
    const shopping = state();
    expect(skipMenuSlot(shopping, WEEK, 0, "lunch")).toBe(true);
    expect(skipMenuSlot(shopping, WEEK, 0, "lunch")).toBe(false);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")!.status).toBe("skipped");
    expect(menuDemand(shopping, WEEK).get(3)).toBeCloseTo(1.5);
    const reopened = reopenMenuSlot(shopping, WEEK, 0, "lunch", { date: "2026-12-28" });
    expect(reopened.ok).toBe(true);
    expect(reopened.events).toEqual([]);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")!.status).toBe("planned");
    expect(menuDemand(shopping, WEEK).get(3)).toBeCloseTo(2);
  });

  it("enregistre un achat comme événement et le relie à un bon de commande", () => {
    const shopping = state();
    expect(productHasStockHistory(shopping, 6)).toBe(false);

    const first = purchaseStock(shopping, {
      productId: 6,
      store: "Biocoop",
      quantity: 2,
      unitPrice: 3.5,
      purchaseDate: "2026-12-20",
      expiryDate: null,
      orderId: 42,
    });
    expect(first.ok).toBe(true);
    expect(first.event?.kind).toBe("purchase");
    expect(first.event?.orderId).toBe(42);
    expect(first.event?.items[0].delta).toBeCloseTo(2);
    expect(stockOf(shopping, 6)).toBeCloseTo(2);
    expect(productHasStockHistory(shopping, 6)).toBe(true);

    const second = purchaseStock(shopping, {
      productId: 6,
      store: "E.Leclerc",
      quantity: 1,
      unitPrice: 3,
      purchaseDate: "2026-12-21",
      expiryDate: null,
      orderId: 43,
    });
    expect(second.ok).toBe(true);
    expect(shopping.stockEvents.filter((event) => event.productId === 6)).toHaveLength(2);
    expect(stockOf(shopping, 6)).toBeCloseTo(3);
    expect(
      purchaseStock(shopping, {
        productId: 6,
        store: "E.Leclerc",
        quantity: 0,
        unitPrice: 3,
        purchaseDate: "2026-12-21",
        expiryDate: null,
      }).ok
    ).toBe(false);
  });

  it("trace la consommation libre, le lot jeté et la mise à zéro", () => {
    const shopping = state();
    const consumed = consumeStock(shopping, 1, 0.4, { date: "2026-12-28" });
    expect(consumed.ok).toBe(true);
    expect(consumed.event?.kind).toBe("consumption");
    expect(stockOf(shopping, 1)).toBeCloseTo(0.6);
    expect(shopping.lots.find((item) => item.id === 1)!.quantity).toBeCloseTo(0.6);

    const eventsBefore = shopping.stockEvents.length;
    const tooMuch = consumeStock(shopping, 1, 5, { date: "2026-12-28" });
    expect(tooMuch.ok).toBe(false);
    expect(shopping.stockEvents.length).toBe(eventsBefore);
    expect(stockOf(shopping, 1)).toBeCloseTo(0.6);

    const waste = wasteStockLot(shopping, 1, { date: "2026-12-29" });
    expect(waste.ok).toBe(true);
    expect(waste.event?.kind).toBe("waste");
    expect(waste.event?.items).toEqual([{ lotId: 1, delta: -0.6 }]);
    expect(shopping.lots.find((item) => item.id === 1)!.quantity).toBe(0);
    expect(wasteStockLot(shopping, 1, { date: "2026-12-29" }).ok).toBe(false);

    const zero = zeroStock(shopping, 3, { date: "2026-12-29" });
    expect(zero.ok).toBe(true);
    expect(zero.event?.kind).toBe("zero");
    expect(zero.event?.items).toHaveLength(2);
    expect(stockOf(shopping, 3)).toBe(0);
    expect(zeroStock(shopping, 3, { date: "2026-12-29" }).ok).toBe(false);
    expect(shopping.stockEvents.every((event) => event.reversed === false)).toBe(true);
  });

  it("réceptionne un bon de commande en achats événementiels", () => {
    const shopping = state();
    const result = receivePurchaseOrder(
      shopping,
      [
        { productId: 6, store: "Biocoop", quantity: 2, unitPrice: 3.5 },
        { productId: 7, store: null, quantity: 1, unitPrice: null },
        { productId: 6, store: "E.Leclerc", quantity: 1, unitPrice: 3 },
      ],
      { date: "2026-12-28", label: "Bon de commande test", orderId: 9 }
    );
    expect(result.ok).toBe(true);
    expect(result.purchased).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.events).toHaveLength(2);
    expect(result.events.every((event) => event.kind === "purchase")).toBe(true);
    expect(result.events.every((event) => event.label === "Bon de commande test")).toBe(true);
    expect(result.events.every((event) => event.orderId === 9)).toBe(true);
    expect(stockOf(shopping, 6)).toBeCloseTo(3);
    expect(productHasStockHistory(shopping, 6)).toBe(true);
  });

  it("corrige le stock par inventaire dans les deux sens", () => {
    const shopping = state();
    const raised = recordInventory(shopping, 2, 4, { date: "2026-12-28" });
    expect(raised.ok).toBe(true);
    expect(raised.event?.kind).toBe("inventory");
    expect(raised.event?.items[0].delta).toBeCloseTo(2);
    expect(stockOf(shopping, 2)).toBeCloseTo(4);

    const lowered = recordInventory(shopping, 2, 1, { date: "2026-12-29" });
    expect(lowered.ok).toBe(true);
    expect(lowered.event?.kind).toBe("inventory");
    expect(stockOf(shopping, 2)).toBeCloseTo(1);
    const eventCount = shopping.stockEvents.length;
    const unchanged = recordInventory(shopping, 2, 1, { date: "2026-12-29" });
    expect(unchanged.ok).toBe(true);
    expect(unchanged.event).toBeUndefined();
    expect(shopping.stockEvents.length).toBe(eventCount);
    const withoutLot = recordInventory(shopping, 6, 1, { date: "2026-12-29" });
    expect(withoutLot.ok).toBe(false);
    expect(withoutLot.error).toBeTruthy();
  });

  it("annule un événement par compensation append-only", () => {
    const shopping = state();
    purchaseStock(shopping, {
      productId: 6,
      store: "Biocoop",
      quantity: 2,
      unitPrice: 3.5,
      purchaseDate: "2026-12-20",
      expiryDate: null,
    });
    const consumed = consumeStock(shopping, 6, 0.5, { date: "2026-12-28" });
    expect(consumed.ok).toBe(true);
    const eventId = consumed.event!.id;
    const before = shopping.stockEvents.length;
    const undone = undoStockEvent(shopping, eventId, { date: "2026-12-29" });
    expect(undone.ok).toBe(true);
    expect(undone.event?.kind).toBe("reversal");
    expect(undone.event?.reversesEventId).toBe(eventId);
    expect(shopping.stockEvents.length).toBe(before + 1);
    expect(shopping.stockEvents.find((event) => event.id === eventId)!.reversed).toBe(true);
    expect(stockOf(shopping, 6)).toBeCloseTo(2);
    expect(undoStockEvent(shopping, eventId, { date: "2026-12-29" }).ok).toBe(false);
    expect(
      undoStockEvent(shopping, undone.event!.id, { date: "2026-12-29" }).ok
    ).toBe(false);
  });

  it("refuse l'annulation individuelle d'un événement de menu", () => {
    const shopping = state();
    const result = validateMenuSlot(shopping, WEEK, 0, "lunch", {
      date: "2026-12-28",
    });
    expect(result.ok).toBe(true);
    const eventId = result.events[0].id;
    const refused = undoStockEvent(shopping, eventId, { date: "2026-12-29" });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain("menu");
    expect(shopping.stockEvents.find((event) => event.id === eventId)!.reversed).toBe(false);
  });
});

describe("shopping plan", () => {
  it("calcule les besoins, le budget et les prix par enseigne", () => {
    const shopping = state();
    const summary = getPlanSummary(shopping, "2027-01");
    expect(summary.rows).toHaveLength(2);
    expect(summary.total).toBeCloseTo(14.45);
    expect(summary.remaining).toBeCloseTo(25.55);
    expect(summary.ratio).toBeCloseTo(36.125);
    expect(summary.unpriced).toBe(0);
    expect(summary.included).toBe(2);

    const groups = groupPlanRowsByStore(summary.rows);
    expect(groups.map((group) => group.store)).toEqual(["Carrefour Market", "E.Leclerc"]);
    expect(groups[0].total).toBeCloseTo(13.4);
    expect(groups[1].total).toBeCloseTo(1.05);
  });

  it("applique les surcharges de quantité, d'enseigne et d'inclusion", () => {
    const shopping = state();
    shopping.monthlyBudget = 50;
    shopping.planOverrides = [
      {
        month: "2027-01",
        productId: 1,
        quantity: 5,
        store: "E.Leclerc",
        included: true,
      },
      {
        month: "2027-01",
        productId: 2,
        quantity: null,
        store: "Monoprix",
        included: false,
      },
      {
        month: "2027-01",
        productId: 3,
        quantity: null,
        store: null,
        included: false,
      },
    ];
    const summary = getPlanSummary(shopping, "2027-01");
    const cafe = summary.rows.find((row) => row.product.id === 1)!;
    const milk = summary.rows.find((row) => row.product.id === 2)!;
    expect(cafe.quantity).toBe(5);
    expect(cafe.store).toBe("E.Leclerc");
    expect(cafe.unitPrice).toBeCloseTo(6.9);
    expect(cafe.cost).toBeCloseTo(34.5);
    expect(milk.store).toBe("E.Leclerc");
    expect(milk.quantity).toBeCloseTo(1);
    expect(milk.included).toBe(false);
    expect(summary.rows.find((row) => row.product.id === 3)).toBeUndefined();
    expect(summary.total).toBeCloseTo(34.5);
    expect(summary.remaining).toBeCloseTo(15.5);
    expect(summary.included).toBe(1);
    expect(summary.unpriced).toBe(0);
    expect(summary.ratio).toBeCloseTo(69);

    const groups = groupPlanRowsByStore(summary.rows);
    expect(groups.map((group) => group.store)).toEqual(["E.Leclerc"]);
    expect(groups[0].total).toBeCloseTo(34.5);
  });

  it("gère un budget nul et une ligne sans prix", () => {
    const shopping = state();
    shopping.monthlyBudget = 0;
    shopping.lots = shopping.lots.filter((lot) => lot.productId !== 2);
    const summary = getPlanSummary(shopping, "2027-01");
    expect(summary.ratio).toBe(100);
    expect(summary.unpriced).toBe(1);
    expect(getPlanRows(shopping, "2027-01")).toHaveLength(2);
  });
});

describe("recipes and weekly menus", () => {
  it("calcule le coût d'une recette et sa présence dans la semaine", () => {
    const shopping = state();
    expect(recipeCost(shopping, shopping.recipes[0])).toBeCloseTo(1.625);
    expect(recipeCostPerPortion(shopping, shopping.recipes[0])).toBeCloseTo(0.8125);
    expect(recipeUsageCount(shopping, 1, WEEK)).toBe(4);
    expect(recipeUsageCount(shopping, 2, WEEK)).toBe(3);
    expect(recipeUsageCount(shopping, 1, weekShift(WEEK, 1))).toBe(0);
    expect(assignedSlotCount(shopping, WEEK)).toBe(7);
    expect(menuSlotFor(shopping, WEEK, 0, "lunch")?.recipeId).toBe(1);
    expect(menuSlotFor(shopping, WEEK, 0, "dinner")).toBeUndefined();
  });

  it("calcule les manques, le coût et l'économie des menus", () => {
    const shopping = state();
    const demand = menuDemand(shopping, WEEK);
    expect(demand.get(1)).toBe(3);
    expect(demand.get(2)).toBe(7);
    expect(demand.get(3)).toBe(2);

    const gaps = getMenuGaps(shopping, WEEK);
    expect(gaps).toHaveLength(2);
    expect(gaps[0].product.id).toBe(1);
    expect(gaps[0].toBuy).toBe(2);
    expect(gaps[0].best).toMatchObject({ store: "Carrefour Market", unitPrice: 6.7 });
    expect(gaps[0].cost).toBeCloseTo(13.4);
    expect(gaps[1].product.id).toBe(2);
    expect(gaps[1].toBuy).toBe(5);
    expect(gaps[1].cost).toBeCloseTo(5.25);

    const summary = getMenuSummary(shopping, WEEK);
    expect(summary.plannedCount).toBe(7);
    expect(summary.totalSlots).toBe(21);
    expect(summary.totalCost).toBeCloseTo(29.75);
    expect(summary.missingCount).toBe(2);
    expect(summary.missingCost).toBeCloseTo(18.65);
    expect(summary.savings).toBeCloseTo(0.4);
    expect(summary.unpriced).toBe(0);
    expect(summary.usedProducts).toBe(3);

    const groups = groupMenuGapsByStore(gaps);
    expect(groups.map((group) => group.store)).toEqual(["Carrefour Market", "E.Leclerc"]);
    expect(groups[0].total).toBeCloseTo(13.4);
    expect(groups[1].total).toBeCloseTo(5.25);
  });

  it("vérifie la couverture des menus par le plan du mois", () => {
    const shopping = state();
    expect(getMenuCoverage(shopping, WEEK, "2027-01")).toEqual({
      uncoveredItems: 1,
      remainingCost: 4.2,
      covered: false,
    });

    shopping.planOverrides = [
      {
        month: "2027-01",
        productId: 1,
        quantity: 2,
        store: null,
        included: true,
      },
      {
        month: "2027-01",
        productId: 2,
        quantity: 5,
        store: null,
        included: true,
      },
    ];
    expect(getMenuCoverage(shopping, WEEK, "2027-01")).toEqual({
      uncoveredItems: 0,
      remainingCost: 0,
      covered: true,
    });
  });
});

describe("shopping calendar and helpers", () => {
  it("calcule les semaines, les jours et les libellés", () => {
    expect(weekStartOf("2026-12-28")).toBe("2026-12-28");
    expect(weekStartOf("2026-12-30")).toBe("2026-12-28");
    expect(weekStartOf("2027-01-03")).toBe("2026-12-28");
    expect(weekShift("2026-12-28", 1)).toBe("2027-01-04");
    const days = weekDaysFor("2026-12-28");
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({
      index: 0,
      iso: "2026-12-28",
      label: "Lundi",
      shortDate: "28 déc.",
    });
    expect(days[6].label).toBe("Dimanche");
    expect(days[6].shortDate).toBe("3 janv.");
    expect(weekRangeLabel("2026-12-07")).toBe("7 décembre – 13 décembre");
    expect(weekRangeLabel("2026-12-28")).toBe("28 décembre 2026 – 3 janvier 2027");
  });

  it("formate les quantités, les unités et les libellés métier", () => {
    const shopping = state();
    const cafe = shopping.products[0];
    expect(formatQuantity(1.5)).toBe("1,5");
    expect(formatQuantity(0.05)).toBe("0,05");
    expect(formatQuantity(0.123)).toBe("0,123");
    expect(formatNeed(1.2)).toBe("1,2");
    expect(formatNeed(2)).toBe("2,0");
    expect(pluralUnit("paquet", 1)).toBe("paquet");
    expect(pluralUnit("paquet", 2)).toBe("paquets");
    expect(pluralUnit("paquet", 0.5)).toBe("paquet");
    expect(pluralizeUnitName("boîte")).toBe("boîtes");
    expect(pluralizeUnitName("poids")).toBe("poids");
    expect(pluralizeUnitName("kg")).toBe("kg");
    expect(pluralizeUnitName("L")).toBe("L");
    expect(pluralizeUnitName("pièce")).toBe("pièces");
    expect(quantityLabel("paquet", 2)).toBe("2 paquets");
    expect(quantityLabel("paquet", 0.5)).toBe("0,5 paquet");
    expect(shoppingCategoryLabel(shopping, "food")).toBe("Alimentation");
    expect(shoppingCategoryLabel(shopping, "hygiene")).toBe("Hygiène");
    expect(shoppingCategoryLabel(shopping, "home")).toBe("Maison");
    expect(shoppingCategoryLabel(shopping, "chat")).toBe("Chat");
    expect(shoppingCategoryColor(shopping, "food")).toBe("#5f8c53");
    expect(shoppingCategoryColor(shopping, "hygiene")).toBe("#4b7c9b");
    expect(shoppingCategoryColor(shopping, "home")).toBe("#a4713e");
    expect(shoppingCategoryColor(shopping, "chat")).toBe("#a25e85");
    expect(recipeKindLabel("plat")).toBe("Plat");
    expect(recipeKindLabel("dessert")).toBe("Dessert");
    expect(storeColor("E.Leclerc")).toBe("#2f5f9f");
    expect(storeColor("Biocoop")).toBe("#3c7a4d");
    expect(storeColor("Ma boutique")).toMatch(/^#/);
  });

  it("respecte les flags recettes et menus des catégories", () => {
    const shopping = state();
    expect(recipeProducts(shopping).map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(menuRecipes(shopping)).toHaveLength(2);
    shopping.categoryConfigs.push({
      id: "custom",
      name: "Custom",
      color: "#123456",
      usedInRecipes: false,
      usedInMenus: false,
    });
    expect(shoppingCategoryLabel(shopping, "custom")).toBe("Custom");
    expect(shoppingCategoryColor(shopping, "custom")).toBe("#123456");
    shopping.categoryConfigs = shopping.categoryConfigs.map((category) =>
      category.id === "food" ? { ...category, usedInMenus: false } : category
    );
    expect(menuRecipes(shopping)).toHaveLength(0);
  });

  it("clone l'état et calcule les identifiants suivants", () => {
    const shopping = state();
    expect(emptyShoppingState()).toEqual({
      defaultOrderAccountId: null,
      products: [],
      lots: [],
      recipes: [],
      menuPeople: [
        {
          id: "default",
          name: "Moi",
          color: "#27745a",
          nutritionGoals: null,
        },
      ],
      menuSlots: [],
      monthlyBudget: 0,
      planOverrides: [],
      orderOverrides: [],
      orderDiscounts: [],
      orders: [],
      stockEvents: [],
      categoryConfigs: [
        { id: "food", name: "Alimentation", color: "#5f8c53", usedInRecipes: true, usedInMenus: true },
        { id: "hygiene", name: "Hygiène", color: "#4b7c9b", usedInRecipes: false, usedInMenus: false },
        { id: "home", name: "Maison", color: "#a4713e", usedInRecipes: false, usedInMenus: false },
        { id: "chat", name: "Chat", color: "#a25e85", usedInRecipes: false, usedInMenus: false },
      ],
    });
    expect(nextId(shopping.products)).toBe(7);
    expect(nextId(shopping.lots)).toBe(9);
    expect(nextId(shopping.recipes)).toBe(3);
    const copy = cloneShoppingState(shopping);
    copy.monthlyBudget = 999;
    copy.products[0].name = "Autre";
    expect(shopping.monthlyBudget).toBe(40);
    expect(shopping.products[0].name).toBe("Café en grains 500 g");
  });

  it("gère les conversions d'unités (kg/g, pièces) et les créneaux multi-items avec produits directs", () => {
    const shopping = emptyShoppingState();
    shopping.products = [
      { id: 1, name: "Riz", description: "", category: "food" },
      { id: 2, name: "Œufs", description: "", category: "food", unitWeightG: 55 },
    ];
    purchaseStock(shopping, {
      productId: 1,
      store: "E.Leclerc",
      unit: "paquet",
      netQuantity: 1,
      netUnit: "kg",
      quantity: 1,
      unitPrice: 2.5,
      purchaseDate: "2026-12-28",
      expiryDate: null,
    });
    purchaseStock(shopping, {
      productId: 2,
      store: "E.Leclerc",
      unit: "boîte",
      netQuantity: 6,
      netUnit: "pièce",
      quantity: 1,
      unitPrice: 2.4,
      purchaseDate: "2026-12-28",
      expiryDate: null,
    });
    // Recette exprimée en grammes alors que le lot de riz est en kg !
    shopping.recipes = [
      {
        id: 1,
        name: "Riz sauté",
        kind: "plat",
        servings: 4,
        description: "",
        ingredients: [{ productId: 1, quantity: 400, unit: "g" }],
      },
    ];
    shopping.menuSlots = [
      {
        weekStart: WEEK,
        dayIndex: 0,
        meal: "lunch",
        status: "planned",
        consumedAt: null,
        portions: null,
        items: [
          { id: 1, kind: "recipe", recipeId: 1, plannedPortions: 2 }, // 2/4 * 400 g = 200 g = 0,2 kg
          { id: 2, kind: "product", productId: 2, quantity: 2, unit: "pièce" },
        ],
      },
    ];

    const demand = menuDemand(shopping, WEEK);
    expect(demand.get(1)).toBeCloseTo(0.2); // 0,2 kg
    expect(demand.get(2)).toBeCloseTo(2); // 2 pièces

    const validated = validateMenuSlot(shopping, WEEK, 0, "lunch", {
      date: "2026-12-28",
    });
    expect(validated.ok).toBe(true);
    expect(stockOf(shopping, 1)).toBeCloseTo(0.8);
    expect(stockOf(shopping, 2)).toBeCloseTo(4);

    const reopened = reopenMenuSlot(shopping, WEEK, 0, "lunch", {
      date: "2026-12-28",
    });
    expect(reopened.ok).toBe(true);
    expect(stockOf(shopping, 1)).toBeCloseTo(1);
    expect(stockOf(shopping, 2)).toBeCloseTo(6);
  });

  it("gère des menus distincts par personne tout en partageant le même stock commun", () => {
    const shopping = emptyShoppingState();
    shopping.menuPeople = [
      {
        id: DEFAULT_MENU_PERSON_ID,
        name: "Moi",
        color: "#27745a",
        nutritionGoals: {
          energyKcal: 2400,
          proteinG: 140,
          carbohydrateG: null,
          fatG: null,
          fiberG: null,
          saltG: null,
        },
      },
      {
        id: "wife",
        name: "Ma femme",
        color: "#a25e85",
        nutritionGoals: {
          energyKcal: 1850,
          proteinG: 100,
          carbohydrateG: null,
          fatG: null,
          fiberG: null,
          saltG: null,
        },
      },
    ];
    expect(menuPeopleOf(shopping)).toHaveLength(2);
    expect(personNutritionGoals(shopping, DEFAULT_MENU_PERSON_ID)?.energyKcal).toBe(2400);
    expect(personNutritionGoals(shopping, "wife")?.energyKcal).toBe(1850);

    shopping.products = [
      { id: 1, name: "Pâtes complètes", description: "", category: "food" },
      { id: 2, name: "Œufs", description: "", category: "food", unitWeightG: 55 },
    ];
    // Stock commun : 300 g de pâtes et 6 œufs
    purchaseStock(shopping, {
      productId: 1,
      store: "E.Leclerc",
      unit: "paquet",
      netQuantity: 300,
      netUnit: "g",
      quantity: 1,
      unitPrice: 1.5,
      purchaseDate: "2026-12-28",
      expiryDate: null,
    });
    purchaseStock(shopping, {
      productId: 2,
      store: "E.Leclerc",
      unit: "boîte",
      netQuantity: 6,
      netUnit: "pièce",
      quantity: 1,
      unitPrice: 2.4,
      purchaseDate: "2026-12-28",
      expiryDate: null,
    });

    shopping.recipes = [
      {
        id: 1,
        name: "Plat de pâtes",
        kind: "plat",
        servings: 2,
        description: "",
        ingredients: [{ productId: 1, quantity: 300, unit: "g" }], // 150 g / part
      },
    ];

    // Mardi midi : Moi = 1,5 part (225 g de pâtes), Ma femme = 1 part (150 g de pâtes) + 2 œufs
    // Chacun séparément tient dans les 300 g de stock, mais à deux il faut 375 g => manque 75 g !
    shopping.menuSlots = [
      {
        weekStart: WEEK,
        dayIndex: 1,
        meal: "lunch",
        personId: DEFAULT_MENU_PERSON_ID,
        status: "planned",
        consumedAt: null,
        portions: null,
        items: [{ id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1.5 }],
      },
      {
        weekStart: WEEK,
        dayIndex: 1,
        meal: "lunch",
        personId: "wife",
        status: "planned",
        consumedAt: null,
        portions: null,
        items: [
          { id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1 },
          { id: 2, kind: "product", productId: 2, quantity: 2, unit: "pièce" },
        ],
      },
    ];

    expect(assignedSlotCount(shopping, WEEK)).toBe(2);
    expect(assignedSlotCount(shopping, WEEK, DEFAULT_MENU_PERSON_ID)).toBe(1);
    expect(assignedSlotCount(shopping, WEEK, "wife")).toBe(1);

    expect(menuDemand(shopping, WEEK, DEFAULT_MENU_PERSON_ID).get(1)).toBeCloseTo(225);
    expect(menuDemand(shopping, WEEK, "wife").get(1)).toBeCloseTo(150);
    expect(menuDemand(shopping, WEEK, "wife").get(2)).toBeCloseTo(2);
    expect(menuDemand(shopping, WEEK).get(1)).toBeCloseTo(375);

    const mySummary = getMenuSummary(shopping, WEEK, DEFAULT_MENU_PERSON_ID);
    const wifeSummary = getMenuSummary(shopping, WEEK, "wife");
    const householdSummary = getMenuSummary(shopping, WEEK);
    expect(mySummary.plannedCount).toBe(1);
    expect(mySummary.totalSlots).toBe(21);
    expect(wifeSummary.plannedCount).toBe(1);
    expect(householdSummary.plannedCount).toBe(2);
    expect(householdSummary.totalSlots).toBe(42);
    // Le manque sur stock commun (75 g de pâtes) remonte bien partout
    expect(mySummary.missingCount).toBe(1);
    expect(mySummary.missingItems[0].toBuy).toBe(75);
    expect(getPlanRows(shopping, "2026-12")[0].need).toBeCloseTo(75);

    // Validation du repas de Ma femme uniquement -> déduit 150 g de pâtes et 2 œufs du stock commun
    const wifeVal = validateMenuSlot(shopping, WEEK, 1, "lunch", {
      date: "2026-12-29",
      personId: "wife",
    });
    expect(wifeVal.ok).toBe(true);
    expect(stockOf(shopping, 1)).toBeCloseTo(150);
    expect(stockOf(shopping, 2)).toBeCloseTo(4);
    expect(menuSlotFor(shopping, WEEK, 1, "lunch", DEFAULT_MENU_PERSON_ID)?.status).toBe(
      "planned"
    );
    expect(menuSlotFor(shopping, WEEK, 1, "lunch", "wife")?.status).toBe("done");

    // Validation de mon repas (225 g demandés alors qu'il reste 150 g en stock commun -> manque 75 g, autorisé avec allowMissing)
    const blocked = validateMenuDay(shopping, WEEK, 1, {
      date: "2026-12-29",
      personId: DEFAULT_MENU_PERSON_ID,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.shortages[0].missing).toBeCloseTo(75);

    const allowed = validateMenuDay(shopping, WEEK, 1, {
      date: "2026-12-29",
      allowMissing: true,
      personId: DEFAULT_MENU_PERSON_ID,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.validated).toBe(1);
    expect(stockOf(shopping, 1)).toBeCloseTo(0);

    // Rouvrir uniquement mon repas ne restaure que mes 150 g déduits, pas ceux de Ma femme !
    const reopenMine = reopenMenuSlot(shopping, WEEK, 1, "lunch", {
      date: "2026-12-29",
      personId: DEFAULT_MENU_PERSON_ID,
    });
    expect(reopenMine.ok).toBe(true);
    expect(stockOf(shopping, 1)).toBeCloseTo(150);
    expect(stockOf(shopping, 2)).toBeCloseTo(4);
    expect(menuSlotFor(shopping, WEEK, 1, "lunch", "wife")?.status).toBe("done");

    // Copie de semaine : copie les créneaux prévus sans écraser un créneau déjà validé (« Fait »)
    shopping.menuSlots.push({
      weekStart: WEEK,
      dayIndex: 2,
      meal: "dinner",
      personId: DEFAULT_MENU_PERSON_ID,
      status: "planned",
      consumedAt: null,
      portions: null,
      items: [{ id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1 }],
    });
    const copied = copyMenuWeekToPerson(shopping, WEEK, DEFAULT_MENU_PERSON_ID, "wife");
    expect(copied).toBe(1); // Mardi midi de Ma femme est « done » donc préservé ; mercredi soir est copié
    expect(menuSlotFor(shopping, WEEK, 2, "dinner", "wife")?.status).toBe("planned");
    expect(menuSlotFor(shopping, WEEK, 1, "lunch", "wife")?.status).toBe("done");
  });

  it("gère l'ajout direct d'un lot par quantité, unité, prix au kilo/litre/unité et portions", () => {
    const shopping = emptyShoppingState();
    shopping.products = [
      { id: 1, name: "Poulet", description: "", category: "food" },
      { id: 2, name: "Lait", description: "", category: "food" },
      { id: 3, name: "Œufs", description: "", category: "food" },
    ];

    expect(referencePriceScale("g")).toEqual({
      factor: 1000,
      label: "kg",
      fieldLabel: "Prix au kilo",
    });
    expect(referencePriceScale("cl")).toEqual({
      factor: 100,
      label: "L",
      fieldLabel: "Prix au litre",
    });
    expect(referencePriceScale("pièce")).toEqual({
      factor: 1,
      label: "unité",
      fieldLabel: "Prix à l’unité",
    });

    // 600 g de poulet à 12,00 € / kg (= 0,012 €/g), en 4 portions (= 150 g / portion, 1,80 € / portion)
    const scaleG = referencePriceScale("g");
    const chickenRes = purchaseStock(shopping, {
      productId: 1,
      store: "E.Leclerc",
      unit: "g",
      netQuantity: 1,
      netUnit: "g",
      quantity: 600,
      unitPrice: 12 / scaleG.factor,
      portions: 4,
      purchaseDate: "2026-12-28",
      expiryDate: null,
    });
    expect(chickenRes.ok).toBe(true);
    const chickenLot = shopping.lots[0];
    expect(lotHasDistinctPack(chickenLot)).toBe(false);
    expect(stockOf(shopping, 1)).toBe(600);
    expect(stockValueOf(shopping, 1)).toBeCloseTo(7.2);
    expect(basePriceLabel(averageUnitPrice(shopping, 1)!, "g")).toContain("12,00");
    expect(lotPortionQuantity(chickenLot)).toBe(150);
    expect(lotRemainingPortions(chickenLot)).toBe(4);
    expect(lotPortionPrice(chickenLot)).toBeCloseTo(1.8);
    expect(productPortionInBase(shopping, 1)).toBe(150);

    // Sortie d'une portion (150 g) -> il reste 450 g soit 3 portions
    const consumed = consumeStock(shopping, 1, 150, { date: "2026-12-29" });
    expect(consumed.ok).toBe(true);
    expect(stockOf(shopping, 1)).toBe(450);
    expect(lotRemainingPortions(chickenLot)).toBe(3);

    // 50 cl de lait à 1,80 € / L (= 0,018 €/cl) -> total 0,90 €
    const scaleCl = referencePriceScale("cl");
    expect(
      purchaseStock(shopping, {
        productId: 2,
        store: "Carrefour Market",
        unit: "cl",
        netQuantity: 1,
        netUnit: "cl",
        quantity: 50,
        unitPrice: 1.8 / scaleCl.factor,
        purchaseDate: "2026-12-28",
        expiryDate: null,
      }).ok
    ).toBe(true);
    expect(stockValueOf(shopping, 2)).toBeCloseTo(0.9);

    // 6 pièces à 0,40 € / unité -> total 2,40 €
    expect(
      purchaseStock(shopping, {
        productId: 3,
        store: "Biocoop",
        unit: "pièce",
        netQuantity: 1,
        netUnit: "pièce",
        quantity: 6,
        unitPrice: 0.4,
        purchaseDate: "2026-12-28",
        expiryDate: null,
      }).ok
    ).toBe(true);
    expect(stockValueOf(shopping, 3)).toBeCloseTo(2.4);

    // Portions invalides rejetées
    expect(
      purchaseStock(shopping, {
        productId: 1,
        store: "E.Leclerc",
        unit: "g",
        quantity: 500,
        unitPrice: 0.01,
        portions: 0,
        purchaseDate: "2026-12-28",
        expiryDate: null,
      }).ok
    ).toBe(false);
  });

  it("versions recipes append-only and freezes version and price on validated menus", () => {
    const shopping = emptyShoppingState();
    shopping.products = [
      { id: 1, name: "Pâtes", description: "", category: "food" },
      { id: 2, name: "Tomates", description: "", category: "food" },
      { id: 3, name: "Pesto", description: "", category: "food" },
    ];
    shopping.lots = [
      {
        id: 1,
        productId: 1,
        store: "Carrefour",
        brand: "",
        unit: "paquet",
        unitPlural: "paquets",
        quantity: 4,
        netQuantity: 500,
        netUnit: "g",
        unitPrice: 1.0,
        purchaseDate: "2026-12-01",
        expiryDate: null,
      },
      {
        id: 2,
        productId: 2,
        store: "Carrefour",
        brand: "",
        unit: "boîte",
        unitPlural: "boîtes",
        quantity: 4,
        netQuantity: 400,
        netUnit: "g",
        unitPrice: 2.0,
        purchaseDate: "2026-12-01",
        expiryDate: null,
      },
      {
        id: 3,
        productId: 3,
        store: "Carrefour",
        brand: "",
        unit: "pot",
        unitPlural: "pots",
        quantity: 2,
        netQuantity: 200,
        netUnit: "g",
        unitPrice: 4.0,
        purchaseDate: "2026-12-01",
        expiryDate: null,
      },
    ];
    shopping.stockEvents = [
      {
        id: 1,
        date: "2026-12-01",
        kind: "purchase",
        label: "Achat",
        productId: 1,
        items: [{ lotId: 1, delta: 4 }],
        menu: null,
        orderId: null,
        reversed: false,
        reversesEventId: null,
      },
      {
        id: 2,
        date: "2026-12-01",
        kind: "purchase",
        label: "Achat",
        productId: 2,
        items: [{ lotId: 2, delta: 4 }],
        menu: null,
        orderId: null,
        reversed: false,
        reversesEventId: null,
      },
      {
        id: 3,
        date: "2026-12-01",
        kind: "purchase",
        label: "Achat",
        productId: 3,
        items: [{ lotId: 3, delta: 2 }],
        menu: null,
        orderId: null,
        reversed: false,
        reversesEventId: null,
      },
    ];
    shopping.recipes = [
      {
        id: 1,
        name: "Pâtes tomate",
        kind: "plat",
        servings: 2,
        description: "Classique",
        ingredients: [
          { productId: 1, quantity: 250, unit: "g" },
          { productId: 2, quantity: 400, unit: "g" },
        ],
        version: 1,
        versions: [],
      },
    ];

    const weekStart = "2026-12-28";
    shopping.menuSlots = [
      {
        weekStart,
        dayIndex: 0,
        meal: "lunch",
        recipeId: 1,
        status: "planned",
        consumedAt: null,
        portions: null,
      },
      {
        weekStart,
        dayIndex: 1,
        meal: "lunch",
        recipeId: 1,
        status: "planned",
        consumedAt: null,
        portions: null,
      },
    ];

    // Coût v1 = 0,50 (pâtes) + 2,00 (tomates) = 2,50 € pour 2 portions (1,25 €/portion)
    expect(validateMenuSlot(shopping, weekStart, 0, "lunch", { date: "2026-12-28" }).ok).toBe(true);
    const doneSlot = menuSlotFor(shopping, weekStart, 0, "lunch")!;
    expect(doneSlot.recipeVersion).toBe(1);
    expect(doneSlot.frozenCostPerPortion).toBeCloseTo(1.25);

    // Sans modification réelle, aucune nouvelle version n'est créée
    const recipe = shopping.recipes[0];
    expect(
      commitRecipeUpdate(
        recipe,
        {
          name: recipe.name,
          kind: recipe.kind,
          servings: recipe.servings,
          description: recipe.description,
          ingredients: [...recipe.ingredients].reverse(),
        },
        "2026-12-29T10:00:00.000Z"
      )
    ).toBe(false);
    expect(recipeVersionNumber(recipe)).toBe(1);

    // Modification : on remplace tomates par pesto et on renomme la recette
    expect(
      commitRecipeUpdate(
        recipe,
        {
          name: "Pâtes pesto",
          kind: "plat",
          servings: 2,
          description: "Nouvelle version",
          ingredients: [
            { productId: 1, quantity: 250, unit: "g" },
            { productId: 3, quantity: 100, unit: "g" },
          ],
        },
        "2026-12-29T12:00:00.000Z"
      )
    ).toBe(true);
    expect(recipeVersionNumber(recipe)).toBe(2);
    expect(recipe.versions?.length).toBe(1);
    expect(recipe.versions?.[0].version).toBe(1);

    // Même si le prix du lot de pâtes change, le menu validé garde sa v1 et son prix figé
    shopping.lots[0].unitPrice = 9.0;
    const plannedSlot = menuSlotFor(shopping, weekStart, 1, "lunch")!;
    expect(slotLabel(shopping, doneSlot)).toBe("Pâtes tomate");
    expect(slotCost(shopping, doneSlot)).toBeCloseTo(2.5);
    expect(resolveRecipeVersion(recipe, doneSlot.recipeVersion).name).toBe("Pâtes tomate");

    // Le menu non validé utilise automatiquement v2 et le nouveau prix (4,50 + 2,00 = 6,50)
    expect(slotLabel(shopping, plannedSlot)).toBe("Pâtes pesto");
    expect(slotCost(shopping, plannedSlot)).toBeCloseTo(6.5);

    // Remettre les ingrédients de la v1 crée quand même une v3 (append-only)
    expect(
      commitRecipeUpdate(
        recipe,
        {
          name: "Pâtes tomate",
          kind: "plat",
          servings: 2,
          description: "Classique",
          ingredients: [
            { productId: 1, quantity: 250, unit: "g" },
            { productId: 2, quantity: 400, unit: "g" },
          ],
        },
        "2026-12-30T12:00:00.000Z"
      )
    ).toBe(true);
    expect(recipeVersionNumber(recipe)).toBe(3);
    expect(recipe.versions?.map((v) => v.version)).toEqual([1, 2]);

    // Réouvrir le menu validé efface la version/le prix figés
    expect(reopenMenuSlot(shopping, weekStart, 0, "lunch", { date: "2026-12-31" }).ok).toBe(true);
    expect(doneSlot.recipeVersion).toBeNull();
    expect(doneSlot.frozenCostPerPortion).toBeNull();
  });

  it("trie les listes de produits alimentaires par ordre alphabétique", () => {
    const shopping = emptyShoppingState();
    shopping.products = [
      product({ id: 1, name: "Yaourt nature" }),
      product({ id: 2, name: "Épinards" }),
      product({ id: 3, name: "Amandes" }),
      product({ id: 4, name: "Bananes" }),
    ];
    expect(recipeProducts(shopping).map((item) => item.name)).toEqual([
      "Amandes",
      "Bananes",
      "Épinards",
      "Yaourt nature",
    ]);
    expect(menuProducts(shopping).map((item) => item.name)).toEqual([
      "Amandes",
      "Bananes",
      "Épinards",
      "Yaourt nature",
    ]);
    shopping.recipes = [
      {
        id: 1,
        name: "Bol",
        kind: "plat",
        servings: 1,
        description: "",
        ingredients: [
          { productId: 1, quantity: 100, unit: "g" },
          { productId: 2, quantity: 100, unit: "g" },
          { productId: 3, quantity: 30, unit: "g" },
        ],
      },
    ];
    shopping.menuSlots = [
      {
        weekStart: "2027-01-04",
        dayIndex: 0,
        meal: "lunch",
        status: "planned",
        consumedAt: null,
        portions: 1,
        items: [{ id: 1, kind: "recipe", recipeId: 1, plannedPortions: 1 }],
      },
    ];
    expect(getPlanRows(shopping, "2027-01").map((row) => row.product.name)).toEqual([
      "Amandes",
      "Épinards",
      "Yaourt nature",
    ]);
  });
});
