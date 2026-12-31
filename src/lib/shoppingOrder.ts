import { addDaysIso, round2 } from "./domain";
import { convertQuantity, isDiscretePackUnit } from "./units";
import {
  baseUnitOf,
  compareProductsByName,
  plannedMenuDemand,
  pluralizeUnitName,
  receivePurchaseOrder,
  returnPurchaseOrder,
  stockOf,
  storePrices,
  weekRangeLabel,
  type PurchaseOrderReceiptResult,
  type StorePrice,
} from "./shopping";
import type {
  ShoppingOrder,
  ShoppingOrderKind,
  ShoppingOrderDiscount,
  ShoppingOrderDiscountOverride,
  ShoppingOrderOverride,
  ShoppingOrderLine,
  ShoppingProduct,
  ShoppingState,
  TransactionInput,
} from "./types";

export const ORDER_DAYS = 7;
export const UNASSIGNED_STORE = "Enseigne à définir";

export interface WeeklyOrderRow {
  product: ShoppingProduct;
  /** Lot d’origine ciblé par une ligne de bon de retour. */
  lotId?: number | null;
  /** Stock disponible, dans l’unité de base du produit. */
  stock: number;
  /** Ingrédients des repas prévus sur les dates exactes de la période. */
  usage: number;
  /** Besoin restant, dans l’unité de base du produit. */
  need: number;
  /** Quantité à commander en conditionnements, arrondie au millième supérieur. */
  quantity: number;
  store: string | null;
  /** Prix d’un conditionnement. */
  unitPrice: number | null;
  prices: StorePrice[];
  cost: number;
  /** Ligne ajoutée manuellement au bon, sans besoin calculé. */
  added: boolean;
  baseUnit: string;
  brand: string;
  unit: string;
  unitPlural: string;
  netQuantity: number;
  netUnit: string;
}

export interface WeeklyOrderStoreGroup {
  store: string;
  items: WeeklyOrderRow[];
  /** Somme des lignes de l'enseigne, avant remise. */
  subtotal: number;
  /** Remise effective de l'enseigne, plafonnée au sous-total. */
  discount: number;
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

/** Arrondit une quantité au millième (précision du gramme pour des kilos). */
export function roundQuantity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function preciseNeed(raw: number): number {
  if (raw <= 1e-9) return 0;
  return Math.ceil(raw * 1000 - 1e-9) / 1000;
}

function packagesForNeed(
  need: number,
  netQuantity: number,
  packUnit: string,
  netUnit: string,
  baseUnit: string,
  product?: ShoppingProduct
): number {
  if (need <= 0) return 0;
  const rawContent = netQuantity > 0 ? netQuantity : 1;
  const converted = convertQuantity(rawContent, netUnit, baseUnit, product);
  const content = converted && converted.value > 0 ? converted.value : rawContent;
  const exact = need / content;
  if (isDiscretePackUnit(packUnit)) {
    return Math.max(1, Math.ceil(exact - 1e-9));
  }
  return Math.ceil(exact * 1000 - 1e-9) / 1000;
}

function normalizedStore(store: string | null | undefined): string | null {
  const clean = store?.trim();
  return clean ? clean : null;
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
  const next = { ...patch };
  if (typeof next.quantity === "number") next.quantity = roundQuantity(next.quantity);
  if (next.store !== undefined) next.store = normalizedStore(next.store);
  Object.assign(override, next);
}

export function clearOrderOverrides(
  state: ShoppingState,
  startDate: string
): void {
  state.orderOverrides = (state.orderOverrides ?? []).filter(
    (override) => override.startDate !== startDate
  );
  state.orderDiscounts = (state.orderDiscounts ?? []).filter(
    (discount) => discount.startDate !== startDate
  );
}

export function hasOrderOverrides(
  state: ShoppingState,
  startDate: string
): boolean {
  return (
    (state.orderOverrides ?? []).some(
      (override) => override.startDate === startDate
    ) ||
    (state.orderDiscounts ?? []).some(
      (discount) => discount.startDate === startDate
    )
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

function summarizeOrder(
  startDate: string,
  endDate: string,
  rows: WeeklyOrderRow[],
  discounts: Map<string, number> = new Map()
): WeeklyOrderSummary {
  const sortedRows = rows
    .slice()
    .sort((left, right) => compareProductsByName(left.product, right.product));
  const byStore = new Map<string, WeeklyOrderRow[]>();
  for (const row of sortedRows) {
    const key = row.store ?? UNASSIGNED_STORE;
    const items = byStore.get(key) ?? [];
    items.push(row);
    byStore.set(key, items);
  }

  const groups: WeeklyOrderStoreGroup[] = [...byStore.entries()].map(
    ([store, items]) => {
      const subtotal = round2(
        items.reduce((sum, item) => sum + item.cost, 0)
      );
      const requested = Math.max(0, discounts.get(store) ?? 0);
      const discount = round2(Math.min(requested, subtotal));
      return {
        store,
        items,
        subtotal,
        discount,
        total: round2(subtotal - discount),
        unpriced: items.filter((item) => item.unitPrice === null).length,
      };
    }
  );
  const orderedGroups = [
    ...groups.filter((group) => group.store !== UNASSIGNED_STORE),
    ...groups.filter((group) => group.store === UNASSIGNED_STORE),
  ];

  return {
    startDate,
    endDate,
    rows: sortedRows,
    groups: orderedGroups,
    total: round2(orderedGroups.reduce((sum, group) => sum + group.total, 0)),
    itemCount: rows.length,
    storeCount: orderedGroups.length,
    unpriced: rows.filter((row) => row.unitPrice === null).length,
  };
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
  const discounts = new Map(
    (state.orderDiscounts ?? [])
      .filter((discount) => discount.startDate === startDate)
      .map((discount) => [discount.store, discount.amount])
  );

  for (const product of state.products) {
    const stock = stockOf(state, product.id);
    const usage = menuDemand.get(product.id) ?? 0;
    const autoNeed = preciseNeed(usage - stock);
    const override = overrides.get(product.id);
    if (override?.included === false) continue;

    const prices = storePrices(state, product.id);
    const best = prices[0] ?? null;
    const overrideStore = normalizedStore(override?.store);
    const store = overrideStore ?? (best ? best.store : null);
    const selectedPrice = store
      ? prices.find((entry) => entry.store === store)
      : undefined;
    const baseUnit = baseUnitOf(state, product.id);
    const packaging = selectedPrice ?? {
      brand: "",
      unit: baseUnit,
      unitPlural: pluralizeUnitName(baseUnit),
      netQuantity: 1,
      netUnit: baseUnit,
      packPrice: null,
    };
    const added = autoNeed <= 0;
    let quantity: number;
    if (override?.quantity !== null && override?.quantity !== undefined) {
      quantity = roundQuantity(override.quantity);
    } else {
      if (added) continue;
      quantity = packagesForNeed(
        autoNeed,
        packaging.netQuantity,
        packaging.unit,
        packaging.netUnit,
        baseUnit,
        product
      );
    }
    if (quantity <= 0) continue;

    const rawDefaultPrice = selectedPrice?.packPrice ?? null;
    const defaultPrice = rawDefaultPrice;
    const unitPrice =
      override?.unitPrice !== null && override?.unitPrice !== undefined
        ? override.unitPrice
        : defaultPrice;
    rows.push({
      product,
      stock,
      usage,
      need: autoNeed,
      quantity,
      store,
      unitPrice,
      prices,
      cost: unitPrice === null ? 0 : round2(quantity * unitPrice),
      added,
      baseUnit,
      brand: packaging.brand,
      unit: packaging.unit,
      unitPlural: packaging.unitPlural,
      netQuantity: packaging.netQuantity,
      netUnit: packaging.netUnit,
    });
  }

  return summarizeOrder(startDate, endDate, rows, discounts);
}

export function getOrder(
  state: ShoppingState,
  orderId: number
): ShoppingOrder | undefined {
  return (state.orders ?? []).find((order) => order.id === orderId);
}

export function getOrderSummary(
  state: ShoppingState,
  order: ShoppingOrder
): WeeklyOrderSummary {
  const endDate = orderEndDate(order.startDate);
  const menuDemand = weeklyMenuDemand(state, order.startDate, endDate);
  const rows: WeeklyOrderRow[] = [];
  const discounts = new Map(
    (order.discounts ?? []).map((discount) => [
      discount.store,
      discount.amount,
    ])
  );
  for (const line of order.lines ?? []) {
    const product = state.products.find(
      (entry) => entry.id === line.productId
    );
    if (!product) continue;
    const quantity = roundQuantity(line.quantity);
    if (quantity <= 0) continue;
    const store = normalizedStore(line.store);
    const unitPrice =
      line.unitPrice === null || line.unitPrice === undefined
        ? null
        : line.unitPrice;
    const usage = menuDemand.get(product.id) ?? 0;
    const stock = stockOf(state, product.id);
    const baseUnit = line.netUnit?.trim() || baseUnitOf(state, product.id);
    rows.push({
      product,
      lotId: line.lotId ?? null,
      stock,
      usage,
      need: preciseNeed(usage - stock),
      quantity,
      store,
      unitPrice,
      prices: storePrices(state, product.id),
      cost: unitPrice === null ? 0 : round2(quantity * unitPrice),
      added: Boolean(line.added),
      baseUnit,
      brand: line.brand ?? "",
      unit: line.unit?.trim() || baseUnit,
      unitPlural: line.unitPlural?.trim() || pluralizeUnitName(line.unit?.trim() || baseUnit),
      netQuantity:
        Number.isFinite(line.netQuantity) && line.netQuantity > 0
          ? line.netQuantity
          : 1,
      netUnit: line.netUnit?.trim() || baseUnit,
    });
  }
  return summarizeOrder(order.startDate, endDate, rows, discounts);
}

export function orderKind(
  order: Pick<ShoppingOrder, "kind"> | null | undefined
): ShoppingOrderKind {
  return order?.kind === "return" ? "return" : "purchase";
}

export function isReturnOrder(
  order: Pick<ShoppingOrder, "kind"> | null | undefined
): boolean {
  return orderKind(order) === "return";
}

/**
 * Enregistre la proposition calculée pour la période comme un vrai bon de
 * commande, puis libère les adaptations de la proposition.
 */
export function createOrderFromWeek(
  state: ShoppingState,
  startDate: string,
  today: string
): ShoppingOrder {
  const weekly = getWeeklyOrder(state, startDate);
  if (!state.orders) state.orders = [];
  const id = state.orders.reduce((max, order) => Math.max(max, order.id), 0) + 1;
  const order: ShoppingOrder = {
    id,
    kind: "purchase",
    startDate,
    createdAt: today,
    validatedAt: null,
    accountId: state.defaultOrderAccountId ?? null,
    lines: weekly.rows.map((row) => ({
      productId: row.product.id,
      store: row.store,
      brand: row.brand,
      unit: row.unit,
      unitPlural: row.unitPlural,
      netQuantity: row.netQuantity,
      netUnit: row.netUnit,
      quantity: roundQuantity(row.quantity),
      unitPrice: row.unitPrice,
      added: row.added,
    })),
    discounts: weekly.groups
      .filter((group) => group.discount > 0)
      .map((group) => ({ store: group.store, amount: group.discount })),
  };
  state.orders.push(order);
  clearOrderOverrides(state, startDate);
  return order;
}

/**
 * Crée un bon de retour vierge permettant de ramener des lots en magasin,
 * de décrémenter le stock et de créditer un remboursement sur le compte.
 */
export function createReturnOrder(
  state: ShoppingState,
  startDate: string,
  today: string
): ShoppingOrder {
  if (!state.orders) state.orders = [];
  const id = state.orders.reduce((max, order) => Math.max(max, order.id), 0) + 1;
  const order: ShoppingOrder = {
    id,
    kind: "return",
    startDate,
    createdAt: today,
    validatedAt: null,
    accountId: state.defaultOrderAccountId ?? null,
    lines: [],
    discounts: [],
  };
  state.orders.push(order);
  return order;
}

export function deleteOrder(state: ShoppingState, orderId: number): void {
  state.orders = (state.orders ?? []).filter((order) => order.id !== orderId);
}

export function setOrderLine(
  state: ShoppingState,
  orderId: number,
  productId: number,
  patch: Partial<Pick<ShoppingOrderLine, "store" | "quantity" | "unitPrice">>,
  lotId?: number | null
): void {
  const order = getOrder(state, orderId);
  const line = order?.lines.find((entry) =>
    lotId !== undefined && lotId !== null
      ? entry.productId === productId && entry.lotId === lotId
      : entry.productId === productId
  );
  if (!line) return;
  const next = { ...patch };
  if (typeof next.quantity === "number") next.quantity = roundQuantity(next.quantity);
  if (next.store !== undefined) next.store = normalizedStore(next.store);
  Object.assign(line, next);
}

export function addOrderLine(
  state: ShoppingState,
  orderId: number,
  input: {
    productId: number;
    lotId?: number | null;
    store: string | null;
    quantity: number;
    unitPrice: number | null;
    added?: boolean;
    brand?: string;
    unit?: string;
    unitPlural?: string;
    netQuantity?: number;
    netUnit?: string;
  }
): void {
  const order = getOrder(state, orderId);
  if (!order) return;
  const returning = isReturnOrder(order);
  const targetLotId = input.lotId ?? null;
  const prices = storePrices(state, input.productId);
  const store = normalizedStore(input.store);
  const selected = store
    ? prices.find((price) => price.store === store)
    : prices[0];
  const baseUnit = baseUnitOf(state, input.productId);
  const unit = input.unit?.trim() || selected?.unit || baseUnit;
  const netUnit = input.netUnit?.trim() || selected?.netUnit || baseUnit;
  const normalized = {
    store,
    brand: input.brand?.trim() ?? selected?.brand ?? "",
    unit,
    unitPlural:
      input.unitPlural?.trim() ||
      selected?.unitPlural ||
      pluralizeUnitName(unit),
    netQuantity:
      input.netQuantity !== undefined && input.netQuantity !== null
        ? input.netQuantity
        : selected?.netQuantity ?? 1,
    netUnit,
    quantity: roundQuantity(input.quantity),
    unitPrice: input.unitPrice,
  };
  const existing = order.lines.find((line) =>
    returning
      ? line.productId === input.productId && (line.lotId ?? null) === targetLotId
      : line.productId === input.productId
  );
  if (existing) {
    Object.assign(existing, normalized);
    if (returning && targetLotId !== null) existing.lotId = targetLotId;
    return;
  }
  order.lines.push({
    productId: input.productId,
    ...(returning && targetLotId !== null ? { lotId: targetLotId } : {}),
    ...normalized,
    added: input.added ?? true,
  });
}

export function removeOrderLine(
  state: ShoppingState,
  orderId: number,
  productId: number,
  lotId?: number | null
): void {
  const order = getOrder(state, orderId);
  if (!order) return;
  order.lines = order.lines.filter((line) =>
    lotId !== undefined && lotId !== null
      ? !(line.productId === productId && line.lotId === lotId)
      : line.productId !== productId
  );
}

/**
 * Recalculer le besoin automatique et mettre à jour les lignes d'un brouillon.
 * Retourne le nombre de lignes ajoutées, mises à jour et retirées.
 */
export function refreshDraftOrder(
  state: ShoppingState,
  orderId: number
): { added: number; updated: number; removed: number } {
  const order = getOrder(state, orderId);
  if (!order || order.validatedAt !== null) {
    return { added: 0, updated: 0, removed: 0 };
  }
  if (isReturnOrder(order)) {
    return { added: 0, updated: 0, removed: 0 };
  }

  // Compute auto-need without overrides/discounts for this period
  const cleanState: ShoppingState = {
    ...state,
    orderOverrides: [],
    orderDiscounts: [],
  };
  const fresh = getWeeklyOrder(cleanState, order.startDate);

  // Collect manually added product IDs to preserve them
  const manualProductIds = new Set<number>();
  const manualLines: ShoppingOrderLine[] = [];
  for (const line of order.lines ?? []) {
    if (line.added) {
      manualProductIds.add(line.productId);
      manualLines.push(line);
    }
  }

  // Build a map of existing non-manual lines by productId
  const existingLines = new Map<number, ShoppingOrderLine>();
  const toRemove: ShoppingOrderLine[] = [];
  for (const line of order.lines ?? []) {
    if (!line.added) {
      existingLines.set(line.productId, line);
    }
  }

  let added = 0;
  let updated = 0;
  let removed = 0;

  // Process fresh auto rows
  for (const row of fresh.rows) {
    const productId = row.product.id;
    if (manualProductIds.has(productId)) continue;
    const existing = existingLines.get(productId);
    if (existing) {
      // Check if anything changed
      const changed =
        existing.quantity !== row.quantity ||
        existing.store !== row.store ||
        existing.unitPrice !== row.unitPrice ||
        existing.brand !== row.brand ||
        existing.unit !== row.unit ||
        existing.unitPlural !== row.unitPlural ||
        existing.netQuantity !== row.netQuantity ||
        existing.netUnit !== row.netUnit;
      if (changed) {
        existing.quantity = row.quantity;
        existing.store = row.store;
        existing.unitPrice = row.unitPrice;
        existing.brand = row.brand;
        existing.unit = row.unit;
        existing.unitPlural = row.unitPlural;
        existing.netQuantity = row.netQuantity;
        existing.netUnit = row.netUnit;
        updated++;
      }
      existingLines.delete(productId);
    } else {
      // New product in auto calculation
      const newLine: ShoppingOrderLine = {
        productId: row.product.id,
        store: row.store,
        brand: row.brand,
        unit: row.unit,
        unitPlural: row.unitPlural,
        netQuantity: row.netQuantity,
        netUnit: row.netUnit,
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        added: false,
      };
      order.lines.push(newLine);
      added++;
    }
  }

  // Remove lines no longer in auto calculation (but not manually added)
  for (const [productId, line] of existingLines) {
    if (!manualProductIds.has(productId)) {
      toRemove.push(line);
      removed++;
    }
  }
  for (const line of toRemove) {
    const idx = order.lines.indexOf(line);
    if (idx >= 0) order.lines.splice(idx, 1);
  }

  // Sort: auto lines first (in fresh order), then manual lines (in original order)
  const autoIds = fresh.rows.map((row) => row.product.id);
  const manualIds = manualLines.map((l) => l.productId);
  const lineOrder = new Map<number, number>();
  let idx = 0;
  for (const id of autoIds) lineOrder.set(id, idx++);
  for (const id of manualIds) lineOrder.set(id, idx++);

  order.lines.sort((a, b) => {
    const aIdx = lineOrder.get(a.productId) ?? 999999;
    const bIdx = lineOrder.get(b.productId) ?? 999999;
    return aIdx - bIdx;
  });

  return { added, updated, removed };
}

export function setOrderStartDate(
  state: ShoppingState,
  orderId: number,
  startDate: string
): void {
  const order = getOrder(state, orderId);
  if (!order || order.validatedAt !== null) return;
  order.startDate = startDate;
}

export function setOrderAccount(
  state: ShoppingState,
  orderId: number,
  accountId: number | null
): void {
  const order = getOrder(state, orderId);
  if (!order || order.validatedAt !== null) return;
  order.accountId = accountId;
}

function orderDiscountFor(
  discounts: ShoppingOrderDiscount[] | undefined,
  store: string
): ShoppingOrderDiscount | undefined {
  return (discounts ?? []).find((discount) => discount.store === store);
}

function applyDiscount(
  list: ShoppingOrderDiscount[],
  store: string,
  amount: number
): void {
  const clean = normalizedStore(store);
  if (!clean) return;
  const value = round2(Math.max(0, amount));
  const existing = orderDiscountFor(list, clean);
  if (value <= 0) {
    const index = existing ? list.indexOf(existing) : -1;
    if (index >= 0) list.splice(index, 1);
    return;
  }
  if (existing) {
    existing.amount = value;
    return;
  }
  list.push({ store: clean, amount: value });
}

export function setOrderDiscountOverride(
  state: ShoppingState,
  startDate: string,
  store: string,
  amount: number
): void {
  if (!state.orderDiscounts) state.orderDiscounts = [];
  const clean = normalizedStore(store);
  if (!clean) return;
  const value = round2(Math.max(0, amount));
  const existing = (state.orderDiscounts ?? []).find(
    (discount) =>
      discount.startDate === startDate && discount.store === clean
  );
  if (value <= 0) {
    state.orderDiscounts = (state.orderDiscounts ?? []).filter(
      (discount) =>
        !(discount.startDate === startDate && discount.store === clean)
    );
    return;
  }
  if (existing) {
    existing.amount = value;
    return;
  }
  state.orderDiscounts.push({ startDate, store: clean, amount: value });
}

export function getOrderDiscountOverride(
  state: ShoppingState,
  startDate: string,
  store: string
): ShoppingOrderDiscountOverride | undefined {
  const clean = normalizedStore(store);
  if (!clean) return undefined;
  return (state.orderDiscounts ?? []).find(
    (discount) =>
      discount.startDate === startDate && discount.store === clean
  );
}

export function setOrderDiscount(
  state: ShoppingState,
  orderId: number,
  store: string,
  amount: number
): void {
  const order = getOrder(state, orderId);
  if (!order) return;
  if (!order.discounts) order.discounts = [];
  applyDiscount(order.discounts, store, amount);
}

export function receiveOrder(
  state: ShoppingState,
  orderId: number,
  date: string
): PurchaseOrderReceiptResult {
  const order = getOrder(state, orderId);
  if (!order) {
    return {
      ok: false,
      error: "Le bon est introuvable.",
      purchased: 0,
      skipped: 0,
      events: [],
    };
  }
  const returning = isReturnOrder(order);
  if (order.validatedAt !== null && order.validatedAt !== undefined) {
    return {
      ok: false,
      error: returning
        ? "Ce bon de retour est déjà validé."
        : "Ce bon de commande est déjà validé.",
      purchased: 0,
      skipped: 0,
      events: [],
    };
  }
  const rows = (order.lines ?? []).map((line) => ({
    productId: line.productId,
    lotId: line.lotId ?? null,
    store: line.store,
    brand: line.brand,
    unit: line.unit,
    unitPlural: line.unitPlural,
    netQuantity: line.netQuantity,
    netUnit: line.netUnit,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
  }));
  const result = returning
    ? returnPurchaseOrder(state, rows, {
        date,
        label: `Retour du ${weekRangeLabel(order.startDate)}`,
        orderId: order.id,
      })
    : receivePurchaseOrder(state, rows, {
        date,
        label: `Achat du ${weekRangeLabel(order.startDate)}`,
        orderId: order.id,
      });
  if (result.ok && result.purchased === 0) {
    return {
      ...result,
      ok: false,
      error: returning
        ? "Aucune ligne chiffrée à retourner."
        : "Aucune ligne chiffrée à réceptionner.",
    };
  }
  if (result.ok) order.validatedAt = date;
  return result;
}

/** Une dépense par enseigne, au montant réellement payé (remise déduite). */
export function orderExpenseTransactions(
  summary: WeeklyOrderSummary,
  options: {
    orderId: number;
    accountId: number;
    categoryId: number;
    date: string;
    rangeLabel: string;
  }
): TransactionInput[] {
  return summary.groups
    .filter((group) => group.store !== UNASSIGNED_STORE && group.total > 0)
    .map((group) => ({
      id: null,
      date: options.date,
      label: `Courses — ${group.store} (bon #${options.orderId})`,
      amount: group.total,
      kind: "expense" as const,
      categoryId: options.categoryId,
      accountId: options.accountId,
      toAccountId: null,
      toEnvelopeId: null,
      creditId: null,
      note: `Bon de commande #${options.orderId} du ${options.rangeLabel}`,
      recurring: false,
    }));
}

/** Un remboursement par enseigne crédité sur le compte choisi. */
export function orderRefundTransactions(
  summary: WeeklyOrderSummary,
  options: {
    orderId: number;
    accountId: number;
    categoryId: number;
    date: string;
    rangeLabel: string;
  }
): TransactionInput[] {
  return summary.groups
    .filter((group) => group.store !== UNASSIGNED_STORE && group.total > 0)
    .map((group) => ({
      id: null,
      date: options.date,
      label: `Remboursement — ${group.store} (retour #${options.orderId})`,
      amount: group.total,
      kind: "income" as const,
      categoryId: options.categoryId,
      accountId: options.accountId,
      toAccountId: null,
      toEnvelopeId: null,
      creditId: null,
      note: `Bon de retour #${options.orderId} du ${options.rangeLabel}`,
      recurring: false,
    }));
}
