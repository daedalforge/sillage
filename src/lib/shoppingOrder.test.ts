import { describe, expect, it } from "vitest";
import {
  addOrderLine,
  clearOrderOverrides,
  createOrderFromWeek,
  createReturnOrder,
  deleteOrder,
  getOrder,
  getOrderSummary,
  getWeeklyOrder,
  hasOrderOverrides,
  isReturnOrder,
  orderEndDate,
  orderExpenseTransactions,
  orderRefundTransactions,
  receiveOrder,
  refreshDraftOrder,
  removeOrderLine,
  setOrderAccount,
  setOrderDiscount,
  setOrderDiscountOverride,
  setOrderOverride,
  setOrderLine,
  setOrderStartDate,
  UNASSIGNED_STORE,
  weeklyMenuDemand,
} from "./shoppingOrder";
import type {
  MenuSlot,
  Recipe,
  ShoppingLot,
  ShoppingProduct,
  ShoppingState,
} from "./types";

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

function recipe(id: number, productId: number, quantity: number): Recipe {
  return {
    id,
    name: `Recette ${id}`,
    kind: "plat",
    servings: 2,
    description: "",
    ingredients: [{ productId, quantity, unit: "unité" }],
  };
}

function slot(
  weekStart: string,
  dayIndex: number,
  recipeId: number,
  extra: Record<string, unknown> = {}
): MenuSlot {
  return {
    weekStart,
    dayIndex,
    meal: "lunch",
    recipeId,
    status: "planned",
    ...extra,
  } as unknown as MenuSlot;
}

function state(overrides: Partial<ShoppingState> = {}): ShoppingState {
  return {
    defaultOrderAccountId: null,
    products: [],
    lots: [],
    recipes: [],
    menuSlots: [],
    monthlyBudget: 0,
    planOverrides: [],
    orderOverrides: [],
    orderDiscounts: [],
    orders: [],
    stockEvents: [],
    ...overrides,
  } as unknown as ShoppingState;
}

describe("bon de commande hebdomadaire", () => {
  it("couvre exactement 7 jours, du samedi au vendredi par défaut", () => {
    expect(orderEndDate("2026-12-26")).toBe("2027-01-01");
    expect(orderEndDate("2026-12-28")).toBe("2027-01-03");
    expect(orderEndDate("2026-12-30")).toBe("2027-01-05");
  });

  it("ne commande que les ingrédients des repas prévus sur la période", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Café" }),
        product({ id: 2, name: "Lait" }),
        product({ id: 3, name: "Riz" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, quantity: 0.1, unitPrice: 3 }),
        lot({ id: 2, productId: 3, quantity: 5, unitPrice: 2 }),
      ],
      recipes: [recipe(1, 1, 2), recipe(2, 2, 1)],
      menuSlots: [
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 6, 1),
        slot("2026-12-21", 4, 2, { status: "done" }),
        slot("2026-12-28", 0, 2),
      ],
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    const cafe = order.rows.find((row) => row.product.id === 1);
    const milk = order.rows.find((row) => row.product.id === 2);
    expect(cafe).toBeDefined();
    expect(cafe?.usage).toBe(4);
    expect(cafe?.need).toBe(3.9);
    expect(cafe?.store).toBe("E.Leclerc");
    expect(cafe?.cost).toBeCloseTo(11.7);
    expect(milk?.usage).toBe(1);
    expect(milk?.need).toBe(1);
    expect(milk?.unitPrice).toBeNull();
    expect(order.rows.find((row) => row.product.id === 3)).toBeUndefined();
    expect(order.endDate).toBe("2027-01-01");
    expect(order.itemCount).toBe(2);
  });

  it("garde l'ordre des lignes et des enseignes quand les montants changent", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Café" }),
        product({ id: 2, name: "Lait" }),
        product({ id: 3, name: "Riz" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, store: "E.Leclerc", unitPrice: 2 }),
        lot({ id: 2, productId: 2, store: "Carrefour Market", unitPrice: 1 }),
        lot({ id: 3, productId: 3, store: "Biocoop", unitPrice: 5 }),
      ],
      recipes: [recipe(1, 1, 3), recipe(2, 2, 2), recipe(3, 3, 1)],
      menuSlots: [
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 5, 2, { meal: "dinner" }),
        slot("2026-12-21", 5, 3, { meal: "breakfast" }),
      ],
    });
    const before = getWeeklyOrder(shopping, "2026-12-26");
    expect(before.rows.map((row) => row.product.id)).toEqual([1, 2, 3]);
    expect(before.groups.map((group) => group.store)).toEqual([
      "E.Leclerc",
      "Carrefour Market",
      "Biocoop",
    ]);

    setOrderOverride(shopping, "2026-12-26", 1, {
      quantity: 1,
      unitPrice: 0.5,
    });
    const after = getWeeklyOrder(shopping, "2026-12-26");
    expect(after.rows.map((row) => row.product.id)).toEqual([1, 2, 3]);
    expect(after.groups.map((group) => group.store)).toEqual([
      "E.Leclerc",
      "Carrefour Market",
      "Biocoop",
    ]);
  });

  it("retient les ingrédients des menus dont la date tombe dans les 7 jours", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Farine" })],
      recipes: [recipe(1, 1, 1)],
      menuSlots: [
        slot("2026-12-21", 4, 1),
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 6, 1, { status: "done" }),
        slot("2026-12-28", 0, 1),
        slot("2026-12-28", 6, 1),
      ],
    });
    const demand = weeklyMenuDemand(shopping, "2026-12-26", "2027-01-01");
    expect(demand.get(1)).toBe(2);
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.rows).toHaveLength(1);
    expect(order.rows[0].usage).toBe(2);
    expect(order.rows[0].need).toBe(2);
  });

  it("regroupe en un seul bon par enseigne et garde les produits sans prix", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Café" }),
        product({ id: 2, name: "Lait" }),
        product({ id: 3, name: "Riz" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, store: "E.Leclerc", unitPrice: 2 }),
        lot({ id: 2, productId: 1, store: "Carrefour Market", unitPrice: 3 }),
        lot({ id: 3, productId: 2, store: "Carrefour Market", unitPrice: 1 }),
      ],
      recipes: [recipe(1, 1, 3), recipe(2, 2, 2), recipe(3, 3, 1)],
      menuSlots: [
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 5, 2, { meal: "dinner" }),
        slot("2026-12-21", 5, 3, { meal: "breakfast" }),
      ],
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.total).toBeCloseTo(8);
    expect(order.storeCount).toBe(3);
    expect(order.unpriced).toBe(1);
    expect(order.groups.map((group) => group.store)).toEqual([
      "E.Leclerc",
      "Carrefour Market",
      UNASSIGNED_STORE,
    ]);
    expect(order.groups[0].items[0].product.id).toBe(1);
    expect(order.groups[0].total).toBeCloseTo(6);
    expect(order.groups[1].total).toBeCloseTo(2);
    expect(order.groups[2].unpriced).toBe(1);
    expect(order.groups[2].items[0].unitPrice).toBeNull();
  });

  it("ne renvoie aucune ligne quand le stock couvre sept jours", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Café" })],
      lots: [lot({ id: 1, productId: 1, quantity: 5, unitPrice: 3 })],
      recipes: [recipe(1, 1, 2)],
      menuSlots: [slot("2026-12-21", 5, 1)],
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.rows).toEqual([]);
    expect(order.groups).toEqual([]);
    expect(order.total).toBe(0);
    expect(order.itemCount).toBe(0);
  });

  it("arrondit les quantités au millième supérieur", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Farine" })],
      recipes: [recipe(1, 1, 0.3334)],
      menuSlots: [slot("2026-12-21", 5, 1)],
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.rows[0].need).toBe(0.334);
  });

  it("arrondit au conditionnement entier pour les paquets et boîtes", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Pâtes" }),
        product({ id: 2, name: "Œufs", unitWeightG: 55 }),
      ],
      lots: [
        lot({
          id: 1,
          productId: 1,
          unit: "paquet",
          unitPlural: "paquets",
          netQuantity: 500,
          netUnit: "g",
          quantity: 0,
          unitPrice: 1.4,
        }),
        lot({
          id: 2,
          productId: 2,
          unit: "boîte",
          unitPlural: "boîtes",
          netQuantity: 6,
          netUnit: "pièce",
          quantity: 0,
          unitPrice: 2.5,
        }),
      ],
      recipes: [
        {
          id: 1,
          name: "Plat",
          kind: "plat",
          servings: 2,
          description: "",
          ingredients: [
            { productId: 1, quantity: 300, unit: "g" },
            { productId: 2, quantity: 7, unit: "pièce" },
          ],
        },
      ],
      menuSlots: [slot("2026-12-21", 5, 1)],
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    const pasta = order.rows.find((row) => row.product.id === 1);
    const eggs = order.rows.find((row) => row.product.id === 2);
    expect(pasta?.need).toBe(300);
    expect(pasta?.quantity).toBe(1); // 1 paquet entier de 500 g au lieu de 0,6 paquet !
    expect(eggs?.need).toBe(7);
    expect(eggs?.quantity).toBe(2); // 2 boîtes de 6 œufs au lieu de 1,167 boîte !
  });
});

describe("adaptations du bon de commande", () => {
  function orderState() {
    return state({
      products: [
        product({ id: 1, name: "Café" }),
        product({ id: 2, name: "Lait" }),
        product({ id: 3, name: "Riz" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, store: "E.Leclerc", unitPrice: 2 }),
        lot({ id: 2, productId: 1, store: "Carrefour Market", unitPrice: 3 }),
      ],
      recipes: [recipe(1, 1, 3), recipe(2, 2, 2)],
      menuSlots: [
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 5, 2, { meal: "dinner" }),
      ],
    });
  }

  it("supprime une ligne, modifie la quantité et le prix unitaire", () => {
    const shopping = orderState();
    const initial = getWeeklyOrder(shopping, "2026-12-26");
    const cafe = initial.rows.find((row) => row.product.id === 1);
    expect(cafe?.need).toBe(3);
    expect(cafe?.unitPrice).toBe(2);
    expect(cafe?.added).toBe(false);
    expect(initial.total).toBeCloseTo(6);

    setOrderOverride(shopping, "2026-12-26", 1, {
      quantity: 5,
      unitPrice: 1.5,
    });
    const adapted = getWeeklyOrder(shopping, "2026-12-26");
    const adaptedCafe = adapted.rows.find((row) => row.product.id === 1);
    expect(adaptedCafe?.quantity).toBe(5);
    expect(adaptedCafe?.unitPrice).toBe(1.5);
    expect(adaptedCafe?.cost).toBeCloseTo(7.5);
    expect(adapted.total).toBeCloseTo(7.5);

    setOrderOverride(shopping, "2026-12-26", 1, { included: false });
    const deleted = getWeeklyOrder(shopping, "2026-12-26");
    expect(deleted.rows.find((row) => row.product.id === 1)).toBeUndefined();
    expect(deleted.itemCount).toBe(1);
    expect(deleted.total).toBe(0);
  });

  it("suit l'enseigne choisie et son prix lorsqu'il est connu", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 1, {
      store: "Carrefour Market",
    });
    const known = getWeeklyOrder(shopping, "2026-12-26");
    const knownCafe = known.rows.find((row) => row.product.id === 1);
    expect(knownCafe?.store).toBe("Carrefour Market");
    expect(knownCafe?.unitPrice).toBe(3);
    expect(knownCafe?.cost).toBeCloseTo(9);

    setOrderOverride(shopping, "2026-12-26", 1, { store: "Biocoop" });
    const unknown = getWeeklyOrder(shopping, "2026-12-26");
    const unknownCafe = unknown.rows.find((row) => row.product.id === 1);
    expect(unknownCafe?.store).toBe("Biocoop");
    expect(unknownCafe?.unitPrice).toBeNull();
    expect(unknown.total).toBe(0);
    expect(unknown.unpriced).toBe(2);
  });

  it("ajoute une ligne pour un produit sans besoin calculé", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 3, {
      store: "Biocoop",
      quantity: 2,
      unitPrice: 4,
    });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    const riz = order.rows.find((row) => row.product.id === 3);
    expect(riz).toBeDefined();
    expect(riz?.added).toBe(true);
    expect(riz?.quantity).toBe(2);
    expect(riz?.store).toBe("Biocoop");
    expect(riz?.unitPrice).toBe(4);
    expect(riz?.cost).toBeCloseTo(8);
    expect(order.total).toBeCloseTo(14);
    expect(order.itemCount).toBe(3);
    expect(order.groups.some((group) => group.store === "Biocoop")).toBe(true);
  });

  it("applique, plafonne et efface une remise libre par enseigne", () => {
    const shopping = orderState();
    const base = getWeeklyOrder(shopping, "2026-12-26");
    const store = base.groups.find((group) => group.store === "E.Leclerc");
    expect(store?.subtotal).toBeCloseTo(6);
    expect(store?.discount).toBe(0);
    expect(store?.total).toBeCloseTo(6);

    setOrderDiscountOverride(shopping, "2026-12-26", "E.Leclerc", 2);
    const discounted = getWeeklyOrder(shopping, "2026-12-26");
    const group = discounted.groups.find((entry) => entry.store === "E.Leclerc");
    expect(group?.subtotal).toBeCloseTo(6);
    expect(group?.discount).toBeCloseTo(2);
    expect(group?.total).toBeCloseTo(4);
    expect(discounted.total).toBeCloseTo(4);
    expect(hasOrderOverrides(shopping, "2026-12-26")).toBe(true);

    setOrderDiscountOverride(shopping, "2026-12-26", "E.Leclerc", 99);
    const capped = getWeeklyOrder(shopping, "2026-12-26");
    const cappedStore = capped.groups.find((entry) => entry.store === "E.Leclerc");
    expect(cappedStore?.discount).toBeCloseTo(6);
    expect(cappedStore?.total).toBe(0);
    expect(capped.total).toBe(0);

    setOrderDiscountOverride(shopping, "2026-12-26", "E.Leclerc", 0);
    expect(shopping.orderDiscounts).toEqual([]);
    expect(getWeeklyOrder(shopping, "2026-12-26").total).toBeCloseTo(6);

    setOrderDiscountOverride(shopping, "2026-12-26", "E.Leclerc", 1.5);
    clearOrderOverrides(shopping, "2026-12-26");
    expect(shopping.orderDiscounts).toEqual([]);
    expect(hasOrderOverrides(shopping, "2026-12-26")).toBe(false);
  });

  it("copie et modifie la remise d'un bon enregistré", () => {
    const shopping = orderState();
    setOrderDiscountOverride(shopping, "2026-12-26", "E.Leclerc", 1.5);
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(order.discounts).toEqual([{ store: "E.Leclerc", amount: 1.5 }]);
    expect(shopping.orderDiscounts).toEqual([]);

    const initial = getOrderSummary(shopping, order);
    const initialStore = initial.groups.find(
      (group) => group.store === "E.Leclerc"
    );
    expect(initialStore?.discount).toBeCloseTo(1.5);
    expect(initialStore?.total).toBeCloseTo(4.5);

    setOrderDiscount(shopping, order.id, "E.Leclerc", 3);
    const adapted = getOrderSummary(shopping, order);
    const adaptedStore = adapted.groups.find(
      (group) => group.store === "E.Leclerc"
    );
    expect(adaptedStore?.discount).toBeCloseTo(3);
    expect(adapted.total).toBeCloseTo(3);

    setOrderDiscount(shopping, order.id, "E.Leclerc", 0);
    expect(order.discounts).toEqual([]);
    expect(getOrderSummary(shopping, order).total).toBeCloseTo(6);
  });

  it("classe une ligne ajoutée sans enseigne ni prix sous l'enseigne à définir", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 3, { quantity: 1 });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    const riz = order.rows.find((row) => row.product.id === 3);
    expect(riz?.added).toBe(true);
    expect(riz?.store).toBeNull();
    expect(riz?.unitPrice).toBeNull();
    const group = order.groups.find((entry) => entry.store === UNASSIGNED_STORE);
    expect(group?.items.map((item) => item.product.id)).toContain(3);
    expect(order.unpriced).toBe(2);
  });

  it("pose, lit et efface les adaptations d'une période", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 1, { quantity: 4 });
    setOrderOverride(shopping, "2026-12-26", 1, { unitPrice: 2.5 });
    expect(hasOrderOverrides(shopping, "2026-12-26")).toBe(true);
    expect(hasOrderOverrides(shopping, "2026-12-28")).toBe(false);
    expect(shopping.orderOverrides).toHaveLength(1);
    expect(shopping.orderOverrides[0].quantity).toBe(4);
    expect(shopping.orderOverrides[0].unitPrice).toBe(2.5);
    expect(shopping.orderOverrides[0].included).toBe(true);

    setOrderOverride(shopping, "2026-12-26", 1, { included: false });
    expect(shopping.orderOverrides[0].included).toBe(false);

    clearOrderOverrides(shopping, "2026-12-26");
    expect(hasOrderOverrides(shopping, "2026-12-26")).toBe(false);
    expect(shopping.orderOverrides).toEqual([]);
    expect(getWeeklyOrder(shopping, "2026-12-26").rows).toHaveLength(2);
  });

  it("normalise les quantités au millième et conserve le prix unitaire", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 1, {
      quantity: 0.1234,
      unitPrice: 1.239,
    });
    expect(shopping.orderOverrides[0].quantity).toBe(0.123);
    expect(shopping.orderOverrides[0].unitPrice).toBe(1.239);
    const order = getWeeklyOrder(shopping, "2026-12-26");
    const cafe = order.rows.find((row) => row.product.id === 1);
    expect(cafe?.quantity).toBe(0.123);
    expect(cafe?.unitPrice).toBe(1.239);
  });

  it("crée un bon persistant depuis la proposition et libère les adaptations", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 1, {
      quantity: 5,
      unitPrice: 1.5,
    });
    setOrderOverride(shopping, "2026-12-26", 3, {
      store: "Biocoop",
      quantity: 1,
      unitPrice: 4,
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(order.id).toBe(1);
    expect(order.startDate).toBe("2026-12-26");
    expect(order.createdAt).toBe("2026-12-26");
    expect(order.validatedAt).toBeNull();
    expect(order.lines.find((line) => line.productId === 1)).toMatchObject({
      quantity: 5,
      unitPrice: 1.5,
      added: false,
    });
    expect(order.lines.find((line) => line.productId === 3)).toMatchObject({
      store: "Biocoop",
      quantity: 1,
      unitPrice: 4,
      added: true,
    });
    expect(shopping.orderOverrides).toEqual([]);
    expect(getOrder(shopping, 1)?.id).toBe(1);

    const second = createOrderFromWeek(shopping, "2026-12-26", "2026-12-27");
    expect(second.id).toBe(2);
    expect(shopping.orders).toHaveLength(2);
  });

  it("gère les lignes d'un bon persistant et leur résumé", () => {
    const shopping = orderState();
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    const initial = getOrderSummary(shopping, order);
    expect(initial.itemCount).toBe(2);
    expect(initial.total).toBeCloseTo(6);

    addOrderLine(shopping, order.id, {
      productId: 3,
      store: "Biocoop",
      quantity: 0.3336,
      unitPrice: 4.567,
    });
    const riz = order.lines.find((line) => line.productId === 3);
    expect(riz).toMatchObject({
      store: "Biocoop",
      quantity: 0.334,
      unitPrice: 4.567,
      added: true,
    });

    setOrderLine(shopping, order.id, 1, {
      quantity: 0.1234,
      unitPrice: 1.239,
    });
    expect(order.lines.find((line) => line.productId === 1)).toMatchObject({
      quantity: 0.123,
      unitPrice: 1.239,
    });
    const adapted = getOrderSummary(shopping, order);
    expect(adapted.itemCount).toBe(3);
    expect(adapted.total).toBeCloseTo(0.15 + 1.53);

    removeOrderLine(shopping, order.id, 2);
    expect(order.lines.map((line) => line.productId)).not.toContain(2);
    expect(getOrderSummary(shopping, order).itemCount).toBe(2);

    deleteOrder(shopping, order.id);
    expect(shopping.orders).toEqual([]);
    expect(getOrder(shopping, order.id)).toBeUndefined();
  });

  it("transfère une ligne vers une autre enseigne sans la supprimer", () => {
    const shopping = orderState();
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    const initial = getOrderSummary(shopping, order);
    const source = initial.rows.find((row) => row.product.id === 1);
    expect(source?.store).toBe("E.Leclerc");

    setOrderLine(shopping, order.id, 1, { store: "Carrefour Market" });
    const adapted = getOrderSummary(shopping, order);
    const moved = adapted.rows.find((row) => row.product.id === 1);

    expect(moved?.store).toBe("Carrefour Market");
    expect(moved?.need).toBe(source?.need);
    expect(moved?.unitPrice).toBe(source?.unitPrice);
    expect(adapted.rows).toHaveLength(initial.rows.length);
    expect(adapted.itemCount).toBe(initial.itemCount);
  });

  it("valide un bon en créant les achats rattachés au bon", () => {
    const shopping = orderState();
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    const eventsBefore = shopping.stockEvents.length;
    const result = receiveOrder(shopping, order.id, "2026-12-26");
    expect(result.ok).toBe(true);
    expect(result.purchased).toBe(1);
    expect(result.skipped).toBe(1);
    expect(order.validatedAt).toBe("2026-12-26");
    expect(order.lines).toHaveLength(2);
    expect(shopping.stockEvents).toHaveLength(eventsBefore + 1);
    const purchase = shopping.stockEvents[shopping.stockEvents.length - 1];
    expect(purchase.kind).toBe("purchase");
    expect(purchase.orderId).toBe(order.id);

    const again = receiveOrder(shopping, order.id, "2026-12-26");
    expect(again.ok).toBe(false);
    expect(shopping.stockEvents).toHaveLength(eventsBefore + 1);
  });

  it("associe un compte au bon et le fige à la validation", () => {
    const shopping = orderState();
    shopping.defaultOrderAccountId = 4;
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(order.accountId).toBe(4);
    setOrderAccount(shopping, order.id, 2);
    expect(order.accountId).toBe(2);
    expect(receiveOrder(shopping, order.id, "2026-12-26").ok).toBe(true);
    setOrderAccount(shopping, order.id, 4);
    expect(order.accountId).toBe(2);
  });

  it("prépare une dépense par enseigne, remise déduite", () => {
    const shopping = orderState();
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    setOrderDiscount(shopping, order.id, "E.Leclerc", 1);
    const transactions = orderExpenseTransactions(getOrderSummary(shopping, order), {
      orderId: order.id,
      accountId: 2,
      categoryId: 7,
      date: "2026-12-27",
      rangeLabel: "du 26 décembre au 1er janvier",
    });
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      date: "2026-12-27",
      label: "Courses — E.Leclerc (bon #1)",
      amount: 5,
      kind: "expense",
      categoryId: 7,
      accountId: 2,
      recurring: false,
    });
  });

  it("modifie la date d'un brouillon mais pas celle d'un bon validé", () => {
    const shopping = orderState();
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    setOrderStartDate(shopping, order.id, "2026-12-28");
    expect(order.startDate).toBe("2026-12-28");
    expect(getOrderSummary(shopping, order).endDate).toBe("2027-01-03");

    expect(receiveOrder(shopping, order.id, "2026-12-28").ok).toBe(true);
    setOrderStartDate(shopping, order.id, "2027-01-02");
    expect(order.startDate).toBe("2026-12-28");
  });

  it("refuse de valider un bon sans ligne chiffrée", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Lait" })],
      recipes: [recipe(1, 1, 2)],
      menuSlots: [slot("2026-12-21", 5, 1)],
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(order.lines).toHaveLength(1);
    const result = receiveOrder(shopping, order.id, "2026-12-26");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Aucune ligne chiffrée à réceptionner.");
    expect(order.validatedAt).toBeNull();
    expect(shopping.stockEvents).toHaveLength(0);
  });

  it("conserve les décimales illimitées d'un prix unitaire", () => {
    const shopping = orderState();
    setOrderOverride(shopping, "2026-12-26", 1, { unitPrice: 1.23456789 });
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.rows.find((row) => row.product.id === 1)?.unitPrice).toBe(
      1.23456789
    );
    const created = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(
      getOrder(shopping, created.id)?.lines.find((line) => line.productId === 1)
        ?.unitPrice
    ).toBe(1.23456789);
  });

  it("cumule les besoins des menus de toutes les personnes face au stock commun", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Riz" })],
      lots: [lot({ id: 1, productId: 1, quantity: 1, unitPrice: 2.5 })],
      recipes: [recipe(1, 1, 0.8), recipe(2, 1, 0.6)],
      menuPeople: [
        { id: "default", name: "Moi", color: "#27745a" },
        { id: "wife", name: "Ma femme", color: "#a25e85" },
      ],
      menuSlots: [
        slot("2026-12-28", 0, 1, { personId: "default" }),
        slot("2026-12-28", 0, 2, { personId: "wife" }),
      ],
    });
    // Stock commun = 1, demande cumulée = 0,8 + 0,6 = 1,4 => besoin = 0,4
    const order = getWeeklyOrder(shopping, "2026-12-26");
    expect(order.rows).toHaveLength(1);
    expect(order.rows[0].usage).toBeCloseTo(1.4);
    expect(order.rows[0].need).toBeCloseTo(0.4);
  });

  it("crée et valide un bon de retour : retire le stock et génère un remboursement", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Café" })],
      lots: [
        lot({
          id: 1,
          productId: 1,
          store: "Lidl",
          quantity: 2,
          unitPrice: 3,
          purchaseDate: "2026-12-20",
        }),
        lot({
          id: 2,
          productId: 1,
          store: "E.Leclerc",
          quantity: 3,
          unitPrice: 4,
          purchaseDate: "2026-12-25",
        }),
      ],
    });

    const ret = createReturnOrder(shopping, "2026-12-26", "2026-12-26");
    expect(isReturnOrder(ret)).toBe(true);
    expect(ret.kind).toBe("return");
    addOrderLine(shopping, ret.id, {
      productId: 1,
      store: "E.Leclerc",
      quantity: 2,
      unitPrice: 4,
    });

    const summary = getOrderSummary(shopping, ret);
    expect(summary.total).toBe(8);

    const txs = orderRefundTransactions(summary, {
      orderId: ret.id,
      accountId: 1,
      categoryId: 12,
      date: "2026-12-27",
      rangeLabel: "26 déc. – 1 janv.",
    });
    expect(txs).toHaveLength(1);
    expect(txs[0].kind).toBe("income");
    expect(txs[0].amount).toBe(8);
    expect(txs[0].label).toContain("Remboursement");
    expect(txs[0].categoryId).toBe(12);
    expect(txs[0].accountId).toBe(1);

    const result = receiveOrder(shopping, ret.id, "2026-12-27");
    expect(result.ok).toBe(true);
    expect(result.purchased).toBe(1);
    expect(ret.validatedAt).toBe("2026-12-27");
    // Préfère le lot de la même enseigne (E.Leclerc) : 3 - 2 = 1
    expect(shopping.lots.find((l) => l.id === 2)?.quantity).toBe(1);
    expect(shopping.lots.find((l) => l.id === 1)?.quantity).toBe(2);
    expect(shopping.stockEvents).toHaveLength(1);
    expect(shopping.stockEvents[0].kind).toBe("return");
    expect(shopping.stockEvents[0].orderId).toBe(ret.id);
    expect(shopping.stockEvents[0].items).toEqual([{ lotId: 2, delta: -2 }]);
  });

  it("refuse de valider un bon de retour si le stock est insuffisant", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Café" })],
      lots: [lot({ id: 1, productId: 1, store: "E.Leclerc", quantity: 1, unitPrice: 4 })],
    });
    const ret = createReturnOrder(shopping, "2026-12-26", "2026-12-26");
    addOrderLine(shopping, ret.id, {
      productId: 1,
      store: "E.Leclerc",
      quantity: 3,
      unitPrice: 4,
    });
    const result = receiveOrder(shopping, ret.id, "2026-12-27");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Stock insuffisant");
    expect(ret.validatedAt).toBeNull();
    expect(shopping.lots[0].quantity).toBe(1);
    expect(shopping.stockEvents).toHaveLength(0);
  });

  it("autorise plusieurs lignes pour le même produit sur des lots différents et déduit chaque lot précis", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Café" })],
      lots: [
        lot({
          id: 1,
          productId: 1,
          store: "Lidl",
          quantity: 2,
          unitPrice: 3,
          purchaseDate: "2026-12-20",
        }),
        lot({
          id: 2,
          productId: 1,
          store: "E.Leclerc",
          quantity: 3,
          unitPrice: 4.5,
          purchaseDate: "2026-12-25",
        }),
      ],
    });

    const ret = createReturnOrder(shopping, "2026-12-26", "2026-12-26");
    addOrderLine(shopping, ret.id, {
      productId: 1,
      lotId: 1,
      store: "Lidl",
      quantity: 1,
      unitPrice: 3,
    });
    addOrderLine(shopping, ret.id, {
      productId: 1,
      lotId: 2,
      store: "E.Leclerc",
      quantity: 2,
      unitPrice: 4.5,
    });

    expect(ret.lines).toHaveLength(2);
    const summary = getOrderSummary(shopping, ret);
    expect(summary.total).toBe(12);

    const txs = orderRefundTransactions(summary, {
      orderId: ret.id,
      accountId: 1,
      categoryId: 12,
      date: "2026-12-27",
      rangeLabel: "26 déc. – 1 janv.",
    });
    expect(txs).toHaveLength(2);

    const result = receiveOrder(shopping, ret.id, "2026-12-27");
    expect(result.ok).toBe(true);
    expect(shopping.lots.find((l) => l.id === 1)?.quantity).toBe(1);
    expect(shopping.lots.find((l) => l.id === 2)?.quantity).toBe(1);
  });

  it("refuse de valider un bon de retour ciblant un lot si la quantité dépasse ce lot", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Café" })],
      lots: [
        lot({ id: 1, productId: 1, store: "Lidl", quantity: 1, unitPrice: 3 }),
        lot({ id: 2, productId: 1, store: "Lidl", quantity: 5, unitPrice: 3 }),
      ],
    });
    const ret = createReturnOrder(shopping, "2026-12-26", "2026-12-26");
    addOrderLine(shopping, ret.id, {
      productId: 1,
      lotId: 1,
      store: "Lidl",
      quantity: 2,
      unitPrice: 3,
    });
    const result = receiveOrder(shopping, ret.id, "2026-12-27");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Stock insuffisant");
    expect(shopping.lots.find((l) => l.id === 1)?.quantity).toBe(1);
    expect(shopping.lots.find((l) => l.id === 2)?.quantity).toBe(5);
  });
});

describe("refreshDraftOrder", () => {
  it("ajoute, met à jour et retire les lignes auto selon le stock et les menus", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Pâtes" }),
        product({ id: 2, name: "Riz" }),
        product({ id: 3, name: "Lentilles" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, quantity: 0.2, unitPrice: 2 }),
        lot({ id: 2, productId: 2, quantity: 0.5, unitPrice: 3 }),
        lot({ id: 3, productId: 3, quantity: 0, unitPrice: 2.5 }),
      ],
      recipes: [
        recipe(1, 1, 1),
        recipe(2, 2, 1),
        recipe(3, 3, 1),
      ],
      menuSlots: [
        slot("2026-12-27", 0, 1),
        slot("2026-12-27", 1, 2),
      ],
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    expect(order.lines.map((l) => l.productId)).toEqual([1, 2]);

    // Pâtes : besoin augmente (stock = 0) ; Riz : désormais suffisant ; Lentilles : ajouté au menu
    shopping.lots[0].quantity = 0;
    shopping.lots[1].quantity = 2;
    shopping.menuSlots.push(slot("2026-12-28", 0, 3));

    const changes = refreshDraftOrder(shopping, order.id);
    expect(changes).toEqual({ added: 1, updated: 1, removed: 1 });
    expect(order.lines.map((l) => l.productId)).toEqual([3, 1]);
    expect(order.lines.find((l) => l.productId === 1)?.quantity).toBeCloseTo(1);
    expect(order.lines.find((l) => l.productId === 3)?.added).toBe(false);
  });

  it("préserve les lignes manuelles sans créer de doublon", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Riz" })],
      lots: [lot({ id: 1, productId: 1, quantity: 1, unitPrice: 3 })],
      recipes: [recipe(1, 1, 1)],
      menuSlots: [slot("2026-12-27", 0, 1)],
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    addOrderLine(shopping, order.id, {
      productId: 1,
      store: "Lidl",
      quantity: 4,
      unitPrice: 2.5,
      added: true,
    });
    // Désormais manquant en calcul auto, mais déjà présent en ligne manuelle
    shopping.lots[0].quantity = 0;

    const changes = refreshDraftOrder(shopping, order.id);
    expect(changes).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0].added).toBe(true);
    expect(order.lines[0].quantity).toBe(4);
    expect(order.lines[0].store).toBe("Lidl");
  });

  it("ne modifie pas un bon validé ni un bon de retour", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Riz" })],
      lots: [lot({ id: 1, productId: 1, quantity: 0, unitPrice: 3 })],
      recipes: [recipe(1, 1, 2)],
      menuSlots: [slot("2026-12-27", 0, 1)],
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    order.validatedAt = "2026-12-26";
    shopping.menuSlots.push(slot("2026-12-28", 0, 1));
    expect(refreshDraftOrder(shopping, order.id)).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
    });

    const ret = createReturnOrder(shopping, "2026-12-26", "2026-12-26");
    expect(refreshDraftOrder(shopping, ret.id)).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
    });
  });

  it("ignore les orderOverrides de la même période", () => {
    const shopping = state({
      products: [product({ id: 1, name: "Riz" })],
      lots: [lot({ id: 1, productId: 1, quantity: 0, unitPrice: 3 })],
      recipes: [recipe(1, 1, 2)],
      menuSlots: [slot("2026-12-27", 0, 1)],
    });
    const order = createOrderFromWeek(shopping, "2026-12-26", "2026-12-26");
    setOrderOverride(shopping, "2026-12-26", 1, { included: false });
    shopping.lots[0].quantity = 0.5;

    const changes = refreshDraftOrder(shopping, order.id);
    expect(changes).toEqual({ added: 0, updated: 1, removed: 0 });
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0].quantity).toBeCloseTo(1.5);
  });

  it("trie les lignes de commande par ordre alphabétique", () => {
    const shopping = state({
      products: [
        product({ id: 1, name: "Yaourt" }),
        product({ id: 2, name: "Amandes" }),
        product({ id: 3, name: "Épinards" }),
      ],
      lots: [
        lot({ id: 1, productId: 1, store: "E.Leclerc", unitPrice: 2 }),
        lot({ id: 2, productId: 2, store: "E.Leclerc", unitPrice: 3 }),
        lot({ id: 3, productId: 3, store: "E.Leclerc", unitPrice: 4 }),
      ],
      recipes: [recipe(1, 1, 1), recipe(2, 2, 1), recipe(3, 3, 1)],
      menuSlots: [
        slot("2026-12-21", 5, 1),
        slot("2026-12-21", 5, 2, { meal: "dinner" }),
        slot("2026-12-21", 5, 3, { meal: "breakfast" }),
      ],
    });
    const summary = getWeeklyOrder(shopping, "2026-12-26");
    expect(summary.rows.map((row) => row.product.name)).toEqual([
      "Amandes",
      "Épinards",
      "Yaourt",
    ]);
    expect(summary.groups[0].items.map((row) => row.product.name)).toEqual([
      "Amandes",
      "Épinards",
      "Yaourt",
    ]);
  });
});
