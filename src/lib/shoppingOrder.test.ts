import { describe, expect, it } from "vitest";
import {
  getWeeklyOrder,
  orderEndDate,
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
    category: "food",
    unit: "unité",
    unitPlural: "unités",
    ...overrides,
  };
}

function lot(overrides: Partial<ShoppingLot> & { id: number; productId: number }): ShoppingLot {
  return {
    store: "E.Leclerc",
    quantity: 0,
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
    ingredients: [{ productId, quantity }],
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
    products: [],
    lots: [],
    recipes: [],
    menuSlots: [],
    monthlyBudget: 0,
    planOverrides: [],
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
});
