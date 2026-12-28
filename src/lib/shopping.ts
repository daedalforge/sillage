import { addDaysIso, parseDate, round2 } from "./domain";
import type {
  MenuMeal,
  MenuSlot,
  Recipe,
  RecipeKind,
  ShoppingCategory,
  ShoppingLot,
  ShoppingPlanOverride,
  ShoppingProduct,
  ShoppingState,
} from "./types";

export interface StorePrice {
  store: string;
  unitPrice: number;
}

export interface ShoppingStatus {
  key: "rupture" | "low" | "ok";
  label: string;
}

export interface ShoppingPlanRow {
  product: ShoppingProduct;
  need: number;
  quantity: number;
  store: string | null;
  unitPrice: number | null;
  included: boolean;
  prices: StorePrice[];
  cost: number;
}

export interface ShoppingPlanSummary {
  rows: ShoppingPlanRow[];
  total: number;
  budget: number;
  remaining: number;
  ratio: number;
  unpriced: number;
  included: number;
}

export interface PlanStoreGroup {
  store: string;
  items: ShoppingPlanRow[];
  total: number;
}

export interface MenuGap {
  product: ShoppingProduct;
  need: number;
  stock: number;
  toBuy: number;
  best: StorePrice | null;
  worst: StorePrice | null;
  cost: number;
  worstCost: number;
}

export interface MenuSummary {
  plannedCount: number;
  totalSlots: number;
  totalCost: number;
  missingItems: MenuGap[];
  missingCount: number;
  missingCost: number;
  savings: number;
  unpriced: number;
  usedProducts: number;
}

export interface MenuStoreGroup {
  store: string;
  items: MenuGap[];
  total: number;
}

export interface MenuPlanCoverage {
  uncoveredItems: number;
  remainingCost: number;
  covered: boolean;
}

export interface ShoppingStats {
  productCount: number;
  stockValue: number;
  lowCount: number;
  ruptureCount: number;
  toBuyCount: number;
}

export interface ShoppingWeekDay {
  index: number;
  iso: string;
  label: string;
  shortDate: string;
}

const quantityFormatter = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 2,
});
const needFormatter = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const weekdayFormatter = new Intl.DateTimeFormat("fr-FR", { weekday: "long" });
const shortDateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
});
const rangeFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
});
const rangeYearFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const storePalette = [
  "#5f8c53",
  "#4b7c9b",
  "#a25e85",
  "#a4713e",
  "#7f6b9e",
  "#c06a55",
  "#2a684a",
  "#7d8b82",
];
const knownStoreColors: Record<string, string> = {
  "E.Leclerc": "#2f5f9f",
  "Carrefour Market": "#c0483c",
  Monoprix: "#7a2c46",
  Biocoop: "#3c7a4d",
};

export function emptyShoppingState(): ShoppingState {
  return {
    products: [],
    lots: [],
    recipes: [],
    menuSlots: [],
    monthlyBudget: 0,
    planOverrides: [],
  };
}

export function cloneShoppingState(shopping: ShoppingState): ShoppingState {
  return JSON.parse(JSON.stringify(shopping)) as ShoppingState;
}

export function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

export function productById(state: ShoppingState, id: number): ShoppingProduct | undefined {
  return state.products.find((product) => product.id === id);
}

export function lotById(state: ShoppingState, id: number): ShoppingLot | undefined {
  return state.lots.find((lot) => lot.id === id);
}

export function recipeById(state: ShoppingState, id: number): Recipe | undefined {
  return state.recipes.find((recipe) => recipe.id === id);
}

export function menuSlotFor(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal
): MenuSlot | undefined {
  return state.menuSlots.find(
    (slot) =>
      slot.weekStart === weekStart && slot.dayIndex === dayIndex && slot.meal === meal
  );
}

export function stockOf(state: ShoppingState, productId: number): number {
  return state.lots
    .filter((lot) => lot.productId === productId)
    .reduce((total, lot) => total + lot.quantity, 0);
}

export function stockValueOf(state: ShoppingState, productId: number): number {
  return state.lots
    .filter((lot) => lot.productId === productId)
    .reduce((total, lot) => total + lot.quantity * lot.unitPrice, 0);
}

export function averageUnitPrice(state: ShoppingState, productId: number): number | null {
  const stock = stockOf(state, productId);
  if (stock <= 0) return null;
  return stockValueOf(state, productId) / stock;
}

export function safetyThreshold(product: Pick<ShoppingProduct, "consumption">): number {
  return product.consumption / 10;
}

export function needOf(state: ShoppingState, product: ShoppingProduct): number {
  const raw = product.consumption + safetyThreshold(product) - stockOf(state, product.id);
  if (raw <= 1e-9) return 0;
  return Math.ceil(raw * 10 - 1e-9) / 10;
}

export function statusOf(state: ShoppingState, product: ShoppingProduct): ShoppingStatus {
  const stock = stockOf(state, product.id);
  if (stock <= 0) return { key: "rupture", label: "Rupture" };
  if (stock < safetyThreshold(product)) return { key: "low", label: "Sous le seuil" };
  return { key: "ok", label: "Stock suffisant" };
}

export function storePrices(state: ShoppingState, productId: number): StorePrice[] {
  const prices = new Map<string, number>();
  for (const lot of state.lots) {
    if (lot.productId !== productId) continue;
    const current = prices.get(lot.store);
    if (current === undefined || lot.unitPrice < current) {
      prices.set(lot.store, lot.unitPrice);
    }
  }
  return [...prices.entries()]
    .map(([store, unitPrice]) => ({ store, unitPrice }))
    .sort(
      (left, right) =>
        left.unitPrice - right.unitPrice || left.store.localeCompare(right.store, "fr")
    );
}

export function recommendation(
  state: ShoppingState,
  productId: number
): StorePrice | null {
  return storePrices(state, productId)[0] ?? null;
}

export function formatQuantity(value: number): string {
  return quantityFormatter.format(Number(value) || 0);
}

export function formatNeed(value: number): string {
  return needFormatter.format(Number(value) || 0);
}

export function pluralUnit(product: ShoppingProduct, quantity: number): string {
  return quantity > 1 ? product.unitPlural : product.unit;
}

export function pluralizeUnitName(unit: string): string {
  const clean = unit.trim();
  if (!clean) return "";
  if (/(s|x|z)$/i.test(clean)) return clean;
  if (!/[aeiouyàâäéèêëîïôöùûü]/i.test(clean)) return clean;
  return `${clean}s`;
}

export function quantityLabel(product: ShoppingProduct, quantity: number): string {
  return `${formatQuantity(quantity)} ${pluralUnit(product, quantity)}`;
}

export function coverageLabel(state: ShoppingState, product: ShoppingProduct): string {
  if (!product.consumption) return "—";
  const stock = stockOf(state, product.id);
  if (stock <= 0) return "0 jour";
  const days = Math.round((stock / product.consumption) * 30);
  if (days >= 90) {
    return `≈ ${formatQuantity(Math.round((days / 30) * 10) / 10)} mois`;
  }
  return `≈ ${days} jour${days > 1 ? "s" : ""}`;
}

function overrideFor(
  state: ShoppingState,
  month: string,
  productId: number
): ShoppingPlanOverride | undefined {
  return state.planOverrides.find(
    (override) => override.month === month && override.productId === productId
  );
}

export function getPlanRows(state: ShoppingState, month: string): ShoppingPlanRow[] {
  const rows: ShoppingPlanRow[] = [];
  for (const product of state.products) {
    const need = needOf(state, product);
    if (need <= 0) continue;
    const prices = storePrices(state, product.id);
    const override = overrideFor(state, month, product.id);
    const selectedPrice =
      (override?.store
        ? prices.find((entry) => entry.store === override.store)
        : undefined) ?? prices[0];
    const quantity =
      override?.quantity !== null && override?.quantity !== undefined
        ? Math.max(0, override.quantity)
        : need;
    const included = override?.included ?? true;
    const unitPrice = selectedPrice ? selectedPrice.unitPrice : null;
    const store = selectedPrice ? selectedPrice.store : null;
    rows.push({
      product,
      need,
      quantity,
      store,
      unitPrice,
      included,
      prices,
      cost: included && unitPrice !== null ? round2(quantity * unitPrice) : 0,
    });
  }
  return rows;
}

export function getPlanSummary(state: ShoppingState, month: string): ShoppingPlanSummary {
  const rows = getPlanRows(state, month);
  const total = round2(rows.reduce((sum, row) => sum + row.cost, 0));
  const budget = state.monthlyBudget;
  const included = rows.filter((row) => row.included).length;
  return {
    rows,
    total,
    budget,
    remaining: round2(budget - total),
    ratio: budget > 0 ? (total / budget) * 100 : total > 0 ? 100 : 0,
    unpriced: rows.filter((row) => row.included && row.unitPrice === null).length,
    included,
  };
}

export function groupPlanRowsByStore(rows: ShoppingPlanRow[]): PlanStoreGroup[] {
  const groups = new Map<string, ShoppingPlanRow[]>();
  for (const row of rows) {
    if (!row.included || row.unitPrice === null || row.quantity <= 0 || !row.store) {
      continue;
    }
    const items = groups.get(row.store) ?? [];
    items.push(row);
    groups.set(row.store, items);
  }
  return [...groups.entries()]
    .map(([store, items]) => ({
      store,
      items: items
        .slice()
        .sort(
          (left, right) =>
            right.cost - left.cost ||
            left.product.name.localeCompare(right.product.name, "fr")
        ),
      total: round2(items.reduce((sum, item) => sum + item.cost, 0)),
    }))
    .sort((left, right) => right.total - left.total || left.store.localeCompare(right.store, "fr"));
}

export function recipeCost(state: ShoppingState, recipe: Recipe): number {
  return recipe.ingredients.reduce((total, ingredient) => {
    const best = recommendation(state, ingredient.productId);
    return total + (best ? ingredient.quantity * best.unitPrice : 0);
  }, 0);
}

export function recipeCostPerPortion(state: ShoppingState, recipe: Recipe): number {
  if (!recipe.servings || recipe.servings <= 0) return 0;
  return recipeCost(state, recipe) / recipe.servings;
}

export function recipeUsageCount(
  state: ShoppingState,
  recipeId: number,
  weekStart: string
): number {
  return state.menuSlots.filter(
    (slot) => slot.weekStart === weekStart && slot.recipeId === recipeId
  ).length;
}

export function menuDemand(state: ShoppingState, weekStart: string): Map<number, number> {
  const demand = new Map<number, number>();
  for (const slot of state.menuSlots) {
    if (slot.weekStart !== weekStart) continue;
    const recipe = recipeById(state, slot.recipeId);
    if (!recipe) continue;
    for (const ingredient of recipe.ingredients) {
      if (!productById(state, ingredient.productId)) continue;
      demand.set(
        ingredient.productId,
        (demand.get(ingredient.productId) ?? 0) + ingredient.quantity
      );
    }
  }
  return demand;
}

export function getMenuGaps(state: ShoppingState, weekStart: string): MenuGap[] {
  const gaps: MenuGap[] = [];
  for (const [productId, need] of menuDemand(state, weekStart)) {
    const product = productById(state, productId);
    if (!product) continue;
    const stock = stockOf(state, productId);
    const difference = need - stock;
    if (difference <= 1e-9) continue;
    const toBuy = Math.max(1, Math.ceil(difference - 1e-9));
    const prices = storePrices(state, productId);
    const best = prices[0] ?? null;
    const worst = prices[prices.length - 1] ?? null;
    gaps.push({
      product,
      need,
      stock,
      toBuy,
      best,
      worst,
      cost: best ? round2(toBuy * best.unitPrice) : 0,
      worstCost: worst ? round2(toBuy * worst.unitPrice) : 0,
    });
  }
  return gaps.sort(
    (left, right) =>
      right.cost - left.cost ||
      left.product.name.localeCompare(right.product.name, "fr")
  );
}

export function getMenuSummary(state: ShoppingState, weekStart: string): MenuSummary {
  const demand = menuDemand(state, weekStart);
  const missingItems = getMenuGaps(state, weekStart);
  const plannedCount = state.menuSlots.filter(
    (slot) => slot.weekStart === weekStart && recipeById(state, slot.recipeId)
  ).length;
  let totalCost = 0;
  for (const [productId, need] of demand) {
    const best = recommendation(state, productId);
    if (best) totalCost += need * best.unitPrice;
  }
  const missingCost = missingItems.reduce((sum, item) => sum + item.cost, 0);
  const savings = missingItems.reduce(
    (sum, item) => sum + Math.max(0, item.worstCost - item.cost),
    0
  );
  return {
    plannedCount,
    totalSlots: 14,
    totalCost: round2(totalCost),
    missingItems,
    missingCount: missingItems.length,
    missingCost: round2(missingCost),
    savings: round2(savings),
    unpriced: missingItems.filter((item) => !item.best).length,
    usedProducts: demand.size,
  };
}

export function getMenuCoverage(
  state: ShoppingState,
  weekStart: string,
  month: string
): MenuPlanCoverage {
  const planned = new Map(
    getPlanRows(state, month)
      .filter((row) => row.included)
      .map((row) => [row.product.id, row.quantity])
  );
  let uncoveredItems = 0;
  let remainingCost = 0;
  for (const item of getMenuGaps(state, weekStart)) {
    const plannedQuantity = planned.get(item.product.id) ?? 0;
    const remaining = Math.max(0, item.toBuy - plannedQuantity);
    if (remaining > 1e-9) {
      uncoveredItems += 1;
      remainingCost += remaining * (item.best?.unitPrice ?? 0);
    }
  }
  return {
    uncoveredItems,
    remainingCost: round2(remainingCost),
    covered: uncoveredItems === 0,
  };
}

export function groupMenuGapsByStore(items: MenuGap[]): MenuStoreGroup[] {
  const groups = new Map<string, MenuGap[]>();
  for (const item of items) {
    if (!item.best) continue;
    const group = groups.get(item.best.store) ?? [];
    group.push(item);
    groups.set(item.best.store, group);
  }
  return [...groups.entries()]
    .map(([store, group]) => ({
      store,
      items: group
        .slice()
        .sort(
          (left, right) =>
            right.cost - left.cost ||
            left.product.name.localeCompare(right.product.name, "fr")
        ),
      total: round2(group.reduce((sum, item) => sum + item.cost, 0)),
    }))
    .sort((left, right) => right.total - left.total || left.store.localeCompare(right.store, "fr"));
}

export function assignedSlotCount(state: ShoppingState, weekStart: string): number {
  return state.menuSlots.filter(
    (slot) => slot.weekStart === weekStart && recipeById(state, slot.recipeId)
  ).length;
}

export function shoppingStats(state: ShoppingState): ShoppingStats {
  let stockValue = 0;
  let lowCount = 0;
  let ruptureCount = 0;
  let toBuyCount = 0;
  for (const product of state.products) {
    const stock = stockOf(state, product.id);
    stockValue += stockValueOf(state, product.id);
    if (stock <= 0) ruptureCount += 1;
    else if (stock < safetyThreshold(product)) lowCount += 1;
    if (needOf(state, product) > 0) toBuyCount += 1;
  }
  return {
    productCount: state.products.length,
    stockValue: round2(stockValue),
    lowCount,
    ruptureCount,
    toBuyCount,
  };
}

export function weekStartOf(isoDate: string): string {
  const date = parseDate(isoDate);
  const day = date.getDay();
  const offset = day === 0 ? 6 : day - 1;
  return addDaysIso(isoDate, -offset);
}

export function weekShift(weekStart: string, weeks: number): string {
  return addDaysIso(weekStart, weeks * 7);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function weekDaysFor(weekStart: string): ShoppingWeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDaysIso(weekStart, index);
    return {
      index,
      iso,
      label: capitalize(weekdayFormatter.format(parseDate(iso))),
      shortDate: shortDateFormatter.format(parseDate(iso)),
    };
  });
}

export function weekRangeLabel(weekStart: string): string {
  const start = parseDate(weekStart);
  const end = parseDate(addDaysIso(weekStart, 6));
  if (start.getFullYear() === end.getFullYear()) {
    return `${rangeFormatter.format(start)} – ${rangeFormatter.format(end)}`;
  }
  return `${rangeYearFormatter.format(start)} – ${rangeYearFormatter.format(end)}`;
}

export function shoppingCategoryLabel(category: ShoppingCategory): string {
  if (category === "food") return "Alimentation";
  if (category === "hygiene") return "Hygiène";
  return "Maison";
}

export function shoppingCategoryColor(category: ShoppingCategory): string {
  if (category === "food") return "#5f8c53";
  if (category === "hygiene") return "#4b7c9b";
  return "#a4713e";
}

export function recipeKindLabel(kind: RecipeKind): string {
  return kind === "plat" ? "Plat" : "Dessert";
}

export function storeColor(store: string): string {
  const known = knownStoreColors[store];
  if (known) return known;
  const hash = [...store].reduce((total, character) => total + character.charCodeAt(0), 0);
  return storePalette[hash % storePalette.length];
}

export function planOverrideFor(
  state: ShoppingState,
  month: string,
  productId: number
): ShoppingPlanOverride | undefined {
  return overrideFor(state, month, productId);
}
