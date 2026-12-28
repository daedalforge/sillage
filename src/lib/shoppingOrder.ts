import { addDaysIso, round2 } from "./domain";
import {
  plannedMenuDemand,
  stockOf,
  storePrices,
  type StorePrice,
} from "./shopping";
import type {
  ShoppingOrderOverride,
  ShoppingProduct,
  ShoppingState,
} from "./types";

export const ORDER_DAYS = 7;
export const UNASSIGNED_STORE = "Enseigne à définir";

export interface WeeklyOrderRow {
  product: ShoppingProduct;
  stock: number;
  /** Ingrédients des repas prévus sur les dates exactes de la période. */
  usage: number;
  /** Quantité à commander, arrondie au dixième supérieur. */
  need: number;
  store: string | null;
  unitPrice: number | null;
  prices: StorePrice[];
  cost: number;
  /** Ligne ajoutée manuellement au bon, sans besoin calculé. */
  added: boolean;
}

export interface WeeklyOrderStoreGroup {
  store: string;
  items: WeeklyOrderRow[];
  total: number;
  unpriced: number;
}

export interface WeeklyOrderSummary {
  startDate: string;
  endDate: string;
  rows: WeeklyOrderRow[];
  groups: WeeklyOrderStoreGroup[];
  total: number;
  itemCount: number;
  storeCount: number;
  unpriced: number;
}

export function orderEndDate(startDate: string): string {
  return addDaysIso(startDate, ORDER_DAYS - 1);
}

function preciseNeed(raw: number): number {
  if (raw <= 1e-9) return 0;
  return Math.ceil(raw * 10 - 1e-9) / 10;
}

export function orderOverrideFor(
  state: ShoppingState,
  startDate: string,
  productId: number
): ShoppingOrderOverride | undefined {
  return (state.orderOverrides ?? []).find(
    (override) =>
      override.startDate === startDate && override.productId === productId
  );
}

export function setOrderOverride(
  state: ShoppingState,
  startDate: string,
  productId: number,
  patch: Partial<
    Pick<ShoppingOrderOverride, "store" | "quantity" | "unitPrice" | "included">
  >
): void {
  if (!state.orderOverrides) state.orderOverrides = [];
  let override = orderOverrideFor(state, startDate, productId);
  if (!override) {
    override = {
      startDate,
      productId,
      store: null,
      quantity: null,
      unitPrice: null,
      included: true,
    };
    state.orderOverrides.push(override);
  }
  Object.assign(override, patch);
}

export function clearOrderOverrides(
  state: ShoppingState,
  startDate: string
): void {
  state.orderOverrides = (state.orderOverrides ?? []).filter(
    (override) => override.startDate !== startDate
  );
}

export function hasOrderOverrides(
  state: ShoppingState,
  startDate: string
): boolean {
  return (state.orderOverrides ?? []).some(
    (override) => override.startDate === startDate
  );
}

/**
 * Ingredient demand of the menus whose real date falls inside the 7-day
 * window. A sliding week can span two menu weeks (for example Saturday and
 * Sunday of one week, then Monday to Friday of the next).
 */
export function weeklyMenuDemand(
  state: ShoppingState,
  startDate: string,
  endDate: string
): Map<number, number> {
  return plannedMenuDemand(state, startDate, endDate);
}

export function getWeeklyOrder(
  state: ShoppingState,
  startDate: string
): WeeklyOrderSummary {
  const endDate = orderEndDate(startDate);
  const menuDemand = weeklyMenuDemand(state, startDate, endDate);
  const rows: WeeklyOrderRow[] = [];
  const overrides = new Map(
    (state.orderOverrides ?? [])
      .filter((override) => override.startDate === startDate)
      .map((override) => [override.productId, override])
  );

  for (const product of state.products) {
    const stock = stockOf(state, product.id);
    const usage = menuDemand.get(product.id) ?? 0;
    const autoNeed = preciseNeed(usage - stock);
    const override = overrides.get(product.id);
    if (override?.included === false) continue;

    let need = autoNeed;
    let added = false;
    if (autoNeed > 0) {
      if (override?.quantity !== null && override?.quantity !== undefined) {
        need = override.quantity;
      }
    } else {
      if (
        override?.quantity === null ||
        override?.quantity === undefined ||
        override.quantity <= 0
      ) {
        continue;
      }
      need = override.quantity;
      added = true;
    }
    if (need <= 0) continue;

    const prices = storePrices(state, product.id);
    const best = prices[0] ?? null;
    const overrideStore = override?.store?.trim() || null;
    const store = overrideStore ?? (best ? best.store : null);
    const selectedPrice = store
      ? prices.find((entry) => entry.store === store)
      : undefined;
    const defaultPrice =
      selectedPrice?.unitPrice ??
      (!overrideStore ? (best?.unitPrice ?? null) : null);
    const unitPrice =
      override?.unitPrice !== null && override?.unitPrice !== undefined
        ? override.unitPrice
        : defaultPrice;
    rows.push({
      product,
      stock,
      usage,
      need,
      store,
      unitPrice,
      prices,
      cost: unitPrice === null ? 0 : round2(need * unitPrice),
      added,
    });
  }

  rows.sort(
    (left, right) =>
      right.cost - left.cost ||
      left.product.name.localeCompare(right.product.name, "fr")
  );

  const byStore = new Map<string, WeeklyOrderRow[]>();
  for (const row of rows) {
    const key = row.store ?? UNASSIGNED_STORE;
    const items = byStore.get(key) ?? [];
    items.push(row);
    byStore.set(key, items);
  }

  const groups: WeeklyOrderStoreGroup[] = [...byStore.entries()].map(
    ([store, items]) => ({
      store,
      items,
      total: round2(items.reduce((sum, item) => sum + item.cost, 0)),
      unpriced: items.filter((item) => item.unitPrice === null).length,
    })
  );
  groups.sort((left, right) => {
    const leftUnassigned = left.store === UNASSIGNED_STORE ? 1 : 0;
    const rightUnassigned = right.store === UNASSIGNED_STORE ? 1 : 0;
    return (
      leftUnassigned - rightUnassigned ||
      right.total - left.total ||
      left.store.localeCompare(right.store, "fr")
    );
  });

  return {
    startDate,
    endDate,
    rows,
    groups,
    total: round2(rows.reduce((sum, row) => sum + row.cost, 0)),
    itemCount: rows.length,
    storeCount: groups.length,
    unpriced: rows.filter((row) => row.unitPrice === null).length,
  };
}
