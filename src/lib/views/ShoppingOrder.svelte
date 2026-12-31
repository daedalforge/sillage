<script lang="ts">
  import { untrack } from "svelte";
  import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    ClipboardList,
    Copy,
    FileDown,
    GripVertical,
    Plus,
    RefreshCw,
    RotateCcw,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    budgetSummary,
    cashAccounts,
    formatAmountInput,
    formatDateShort,
    formatMoney,
    normalizeText,
    parseAmount,
    round2,
  } from "../domain";
  import {
    baseUnitOf,
    cloneShoppingState,
    referencePriceScale,
    storePrices,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
  } from "../shopping";
  import { isDiscretePackUnit } from "../units";
  import ShoppingOrderAddForm from "./ShoppingOrderAddForm.svelte";
  import ShoppingOrderSidebar from "./ShoppingOrderSidebar.svelte";
  import ShoppingOrderStoreCard from "./ShoppingOrderStoreCard.svelte";
  import { buildOrderText } from "../orderExport";
  import {
    addOrderLine,
    clearOrderOverrides,
    createOrderFromWeek,
    createReturnOrder,
    deleteOrder,
    getOrderSummary,
    getWeeklyOrder,
    hasOrderOverrides,
    isReturnOrder,
    orderExpenseTransactions,
    orderKind,
    orderRefundTransactions,
    receiveOrder,
    refreshDraftOrder,
    removeOrderLine,
    roundQuantity,
    setOrderAccount,
    setOrderDiscount,
    setOrderDiscountOverride,
    setOrderLine,
    setOrderOverride,
    setOrderStartDate,
    UNASSIGNED_STORE,
    type WeeklyOrderRow,
    type WeeklyOrderStoreGroup,
  } from "../shoppingOrder";
  import {
    app,
    handleMutation,
    openModal,
    requestConfirm,
    showError,
    showToast,
    updateShopping,
  } from "../store.svelte";
  import type {
    ShoppingOrder,
    ShoppingOrderOverride,
    ShoppingState,
  } from "../types";

  let { shopping, today }: { shopping: ShoppingState; today: string } = $props();
  const data = $derived(app.data!);

  let previewStart = $state(untrack(() => today));
  let selectedOrderId = $state<number | null>(null);
  let selectionInitialized = false;
  let validating = $state(false);
  let refreshing = $state(false);
  let adding = $state(false);
  let addProductId = $state("");
  let addLotId = $state("");
  let addStore = $state("");
  let addQuantity = $state("1");
  let addPrice = $state("");
  let addError = $state("");

  let dragProductId = $state<number | null>(null);
  let dragStore = $state<string | null>(null);
  let dropTargetStore = $state<string | null>(null);

  const orders = $derived(
    [...(shopping.orders ?? [])].sort((left, right) => right.id - left.id)
  );
  const selectedOrder = $derived(
    selectedOrderId === null
      ? null
      : (orders.find((order) => order.id === selectedOrderId) ?? null)
  );
  const previewOrder = $derived(getWeeklyOrder(shopping, previewStart));
  const order = $derived(
    selectedOrder ? getOrderSummary(shopping, selectedOrder) : previewOrder
  );
  const orderStart = $derived(order.startDate);
  const days = $derived(weekDaysFor(orderStart));
  const rangeLabel = $derived(weekRangeLabel(orderStart));
  const firstDay = $derived(days[0]);
  const lastDay = $derived(days[6]);
  const orderEditable = $derived(
    selectedOrder === null || selectedOrder.validatedAt === null
  );
  const orderValidated = $derived(selectedOrder?.validatedAt != null);
  const isReturn = $derived(isReturnOrder(selectedOrder));
  const hasOverrides = $derived(
    selectedOrder === null && hasOrderOverrides(shopping, previewStart)
  );
  const knownStores = $derived(
    [
      ...new Set([
        ...shopping.lots.map((lot) => lot.store),
        ...(shopping.orderOverrides ?? [])
          .map((override) => override.store)
          .filter((store): store is string => Boolean(store)),
        ...(shopping.orders ?? [])
          .flatMap((saved) => saved.lines.map((line) => line.store))
          .filter((store): store is string => Boolean(store)),
      ]),
    ].sort((left, right) => left.localeCompare(right, "fr"))
  );
  const accountChoices = $derived(cashAccounts(data));
  const selectedAccount = $derived.by(() => {
    if (!selectedOrder) return undefined;
    const accountId =
      selectedOrder.accountId ?? data.shopping.defaultOrderAccountId;
    if (accountId === null) return undefined;
    return accountChoices.find((account) => account.id === accountId);
  });
  const usedReturnLotIds = $derived(
    new Set(
      isReturn
        ? order.rows
            .map((row) => row.lotId)
            .filter((id): id is number => typeof id === "number" && id > 0)
        : []
    )
  );
  const availableReturnLots = $derived(
    isReturn
      ? shopping.lots
          .filter((lot) => lot.quantity > 1e-9 && !usedReturnLotIds.has(lot.id))
          .slice()
          .sort(
            (left, right) =>
              right.purchaseDate.localeCompare(left.purchaseDate) || right.id - left.id
          )
      : []
  );
  const addChoices = $derived(
    (isReturn
      ? shopping.products.filter((product) =>
          availableReturnLots.some((lot) => lot.productId === product.id)
        )
      : shopping.products.filter(
          (product) => !order.rows.some((row) => row.product.id === product.id)
        )
    ).sort((left, right) => left.name.localeCompare(right.name, "fr"))
  );
  const addProductLots = $derived(
    isReturn
      ? availableReturnLots.filter((lot) => lot.productId === Number(addProductId))
      : []
  );
  const addSelectedLot = $derived(
    isReturn
      ? (addProductLots.find((lot) => String(lot.id) === addLotId) ??
          addProductLots[0] ??
          null)
      : null
  );
  $effect(() => {
    if (!adding || !isReturn) return;
    if (addProductLots.length === 0) {
      if (addLotId !== "") addLotId = "";
      return;
    }
    const valid = addProductLots.some((lot) => String(lot.id) === addLotId);
    if (!valid) {
      const first = addProductLots[0];
      addLotId = String(first.id);
      addStore = first.store;
      const qty = Math.min(1, first.quantity);
      addQuantity = String(roundQuantity(qty));
    } else if (addSelectedLot) {
      addStore = addSelectedLot.store;
    }
  });
  const addSelectedPrice = $derived.by(() => {
    const product = shopping.products.find(
      (entry) => entry.id === Number(addProductId)
    );
    if (!product) return undefined;
    const prices = storePrices(shopping, product.id);
    const store = addStore.trim();
    return store
      ? prices.find((price) => price.store === store)
      : prices[0];
  });
  const addSelectedUnit = $derived.by(() => {
    if (isReturn && addSelectedLot) return addSelectedLot.unit;
    const product = shopping.products.find(
      (entry) => entry.id === Number(addProductId)
    );
    if (!product) return "unité";
    return addSelectedPrice?.unit || baseUnitOf(shopping, product.id);
  });
  const addPriceScale = $derived(
    !isDiscretePackUnit(addSelectedUnit)
      ? referencePriceScale(addSelectedUnit)
      : { factor: 1, label: addSelectedUnit, fieldLabel: "Prix unitaire" }
  );
  const addSuggestedPrice = $derived.by(() => {
    const raw = isReturn
      ? (addSelectedLot?.unitPrice ?? null)
      : (addSelectedPrice?.packPrice ?? null);
    if (raw === null) return null;
    return addPriceScale.factor === 1
      ? raw
      : Math.round(raw * addPriceScale.factor * 1e9) / 1e9;
  });

  const budgetBridge = $derived.by(() => {
    const monthBudget = budgetSummary(data, app.month || data.currentMonth);
    const row =
      monthBudget.rows.find((entry) => normalizeText(entry.category.name) === "shopping") ??
      monthBudget.rows.find((entry) => normalizeText(entry.category.name) === "alimentation");
    if (!row || row.budget <= 0) return null;
    const orderContribution = orderValidated ? 0 : isReturn ? -order.total : order.total;
    const projectedSpent = round2(Math.max(0, row.spent + orderContribution));
    const percent = Math.min(100, Math.round((projectedSpent / row.budget) * 100));
    return {
      categoryName: row.category.name,
      spent: row.spent,
      budget: row.budget,
      projectedSpent,
      remainingAfter: round2(row.budget - projectedSpent),
      over: projectedSpent > row.budget,
      percent,
    };
  });

  $effect(() => {
    if (selectionInitialized) return;
    selectionInitialized = true;
    if (orders.length > 0) selectedOrderId = orders[0].id;
  });

  function selectPreview(): void {
    selectedOrderId = null;
    adding = false;
    addError = "";
  }

  function selectOrder(orderId: number): void {
    selectedOrderId = orderId;
    adding = false;
    addError = "";
  }

  function changeAccount(value: string): void {
    if (!selectedOrder || selectedOrder.validatedAt !== null) return;
    const orderId = selectedOrder.id;
    const accountId = value === "" ? null : Number(value);
    void updateShopping(
      (next) => setOrderAccount(next, orderId, accountId),
      accountId === null ? "Compte du bon retiré." : "Compte du bon mis à jour."
    );
  }

  function setStartDate(value: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    if (selectedOrderId !== null) {
      if (!selectedOrder || selectedOrder.validatedAt !== null) return;
      const orderId = selectedOrderId;
      void updateShopping(
        (next) => setOrderStartDate(next, orderId, value),
        "Date du bon modifiée."
      );
      adding = false;
      addError = "";
      return;
    }
    previewStart = value;
    adding = false;
    addError = "";
  }

  function cancelAdd(): void {
    adding = false;
    addError = "";
  }

  function openAdd(store = ""): void {
    if (!orderEditable) return;
    adding = true;
    addError = "";
    addStore = store;
    addQuantity = "1";
    addPrice = "";
    addProductId = addChoices[0] ? String(addChoices[0].id) : "";
    if (isReturn) {
      const firstLot = availableReturnLots.find(
        (lot) => String(lot.productId) === addProductId
      );
      addLotId = firstLot ? String(firstLot.id) : "";
      if (firstLot) {
        addStore = firstLot.store;
        addQuantity = String(roundQuantity(Math.min(1, firstLot.quantity)));
      }
    } else {
      addLotId = "";
    }
  }

  async function setLine(
    productId: number,
    patch: Partial<
      Pick<
        ShoppingOrderOverride,
        "store" | "quantity" | "unitPrice" | "included"
      >
    >,
    message?: string,
    lotId?: number | null
  ): Promise<boolean> {
    const orderId = selectedOrderId;
    return updateShopping((next) => {
      if (orderId === null) {
        setOrderOverride(next, previewStart, productId, patch);
      } else {
        const savedPatch: {
          store?: string | null;
          quantity?: number;
          unitPrice?: number | null;
        } = {};
        if (patch.store !== undefined) savedPatch.store = patch.store;
        if (typeof patch.quantity === "number") savedPatch.quantity = patch.quantity;
        if (patch.unitPrice !== undefined) savedPatch.unitPrice = patch.unitPrice;
        setOrderLine(next, orderId, productId, savedPatch, lotId);
      }
    }, message);
  }

  function updateQuantity(row: WeeklyOrderRow, input: HTMLInputElement): void {
    const parsed = parseAmount(input.value);
    const value = parsed === null ? null : roundQuantity(parsed);
    if (value === null || value <= 0) {
      input.value = String(row.quantity);
      showToast("La quantité doit être un nombre positif.");
      return;
    }
    if (isReturn && typeof row.lotId === "number") {
      const lot = shopping.lots.find((entry) => entry.id === row.lotId);
      if (lot && value > lot.quantity + 1e-9) {
        input.value = String(row.quantity);
        showToast(
          `La quantité ne peut pas dépasser le lot disponible (${roundQuantity(lot.quantity)} ${lot.unit}).`
        );
        return;
      }
    }
    input.value = String(value);
    void setLine(row.product.id, { quantity: value }, undefined, row.lotId);
  }

  function updateUnitPrice(row: WeeklyOrderRow, input: HTMLInputElement): void {
    if (isReturn) return;
    const scaleFactor = !isDiscretePackUnit(row.unit)
      ? referencePriceScale(row.unit).factor
      : 1;
    const raw = input.value.trim();
    if (!raw) {
      input.value = "";
      void setLine(row.product.id, { unitPrice: null });
      return;
    }
    const parsed = parseAmount(raw);
    if (parsed === null || parsed < 0) {
      input.value =
        row.unitPrice === null
          ? ""
          : formatAmountInput(
              scaleFactor === 1
                ? row.unitPrice
                : Math.round(row.unitPrice * scaleFactor * 1e9) / 1e9
            );
      showToast("Le prix unitaire doit être un nombre positif.");
      return;
    }
    const value = parsed;
    input.value = formatAmountInput(value);
    void setLine(row.product.id, {
      unitPrice: scaleFactor === 1 ? value : value / scaleFactor,
    });
  }

  function updateDiscount(
    group: WeeklyOrderStoreGroup,
    input: HTMLInputElement
  ): void {
    const raw = input.value.trim();
    if (!raw) {
      input.value = "";
      void setDiscount(group.store, 0);
      return;
    }
    const parsed = parseAmount(raw);
    if (parsed === null || parsed < 0) {
      input.value = group.discount > 0 ? String(group.discount) : "";
      showToast("La remise doit être un nombre positif.");
      return;
    }
    const value = round2(parsed);
    if (value > group.subtotal) {
      input.value = group.discount > 0 ? String(group.discount) : "";
      showToast("La remise ne peut pas dépasser le sous-total de l’enseigne.");
      return;
    }
    input.value = value > 0 ? String(value) : "";
    void setDiscount(group.store, value);
  }

  async function setDiscount(store: string, amount: number): Promise<void> {
    const orderId = selectedOrderId;
    await updateShopping((next) => {
      if (orderId === null) {
        setOrderDiscountOverride(next, previewStart, store, amount);
      } else {
        setOrderDiscount(next, orderId, store, amount);
      }
    });
  }

  function deleteLine(row: WeeklyOrderRow): void {
    const orderId = selectedOrderId;
    if (orderId === null) {
      void setLine(
        row.product.id,
        { included: false },
        "Ligne supprimée du bon."
      );
      return;
    }
    void updateShopping(
      (next) => removeOrderLine(next, orderId, row.product.id, row.lotId),
      "Ligne supprimée du bon."
    );
  }

  function moveTargets(store: string): string[] {
    return knownStores.filter((candidate) => candidate !== store);
  }

  function handleLineDragStart(event: DragEvent, row: WeeklyOrderRow): void {
    if (!orderEditable || isReturn || app.saving || validating || order.groups.length < 2) {
      event.preventDefault();
      return;
    }
    dragProductId = row.product.id;
    dragStore = row.store ?? null;
    dropTargetStore = null;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(row.product.id));
    }
  }

  function handleLineDragEnd(): void {
    dragProductId = null;
    dragStore = null;
    dropTargetStore = null;
  }

  function handleStoreDragOver(event: DragEvent, targetStore: string): void {
    if (!orderEditable || app.saving || validating) return;
    if (dragProductId === null || dragStore === null || dragStore === targetStore) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (dropTargetStore !== targetStore) dropTargetStore = targetStore;
  }

  function handleStoreDragLeave(event: DragEvent, targetStore: string): void {
    const current = event.currentTarget;
    const related = event.relatedTarget;
    if (current instanceof Node && related instanceof Node && current.contains(related)) return;
    if (dropTargetStore === targetStore) dropTargetStore = null;
  }

  function handleStoreDrop(event: DragEvent, targetStore: string): void {
    if (!orderEditable || app.saving || validating) return;
    if (dragProductId === null || dragStore === null) return;
    event.preventDefault();
    const productId = dragProductId;
    const sourceStore = dragStore;
    dragProductId = null;
    dragStore = null;
    dropTargetStore = null;
    if (sourceStore === targetStore) return;
    void setLine(
      productId,
      { store: targetStore },
      `Ligne déplacée vers ${targetStore}.`
    );
  }

  function moveLineToStore(row: WeeklyOrderRow, store: string): void {
    if (!orderEditable || isReturn || app.saving || validating) return;
    const targetStore = store.trim();
    if (!targetStore || targetStore === row.store) return;
    void setLine(
      row.product.id,
      { store: targetStore },
      `Ligne déplacée vers ${targetStore}.`
    );
  }

  async function resetOrder(): Promise<void> {
    if (selectedOrderId !== null) return;
    const confirmed = await requestConfirm({
      title: "Réinitialiser le bon de commande ?",
      message: "Revenir au bon calculé automatiquement ? Les lignes adaptées seront perdues.",
      confirmLabel: "Réinitialiser",
      tone: "danger",
    });
    if (!confirmed) return;
    const ok = await updateShopping(
      (next) => clearOrderOverrides(next, previewStart),
      "Bon réinitialisé."
    );
    if (ok) cancelAdd();
  }

  async function addLine(): Promise<void> {
    addError = "";
    const product = shopping.products.find(
      (entry) => entry.id === Number(addProductId)
    );
    if (!product) {
      addError = "Choisissez un produit à ajouter.";
      return;
    }
    const parsedQuantity = parseAmount(addQuantity);
    const quantity =
      parsedQuantity === null ? null : roundQuantity(parsedQuantity);
    if (quantity === null || quantity <= 0) {
      addError = "La quantité doit être un nombre positif.";
      return;
    }
    const orderId = selectedOrderId;
    if (isReturn && orderId !== null) {
      const lot = addSelectedLot;
      if (!lot) {
        addError = "Choisissez un lot existant à retourner.";
        return;
      }
      if (quantity > lot.quantity + 1e-9) {
        addError = `La quantité ne peut pas dépasser le lot disponible (${roundQuantity(lot.quantity)} ${lot.unit}).`;
        return;
      }
      const ok = await updateShopping((next) => {
        addOrderLine(next, orderId, {
          productId: product.id,
          lotId: lot.id,
          store: lot.store,
          brand: lot.brand,
          unit: lot.unit,
          unitPlural: lot.unitPlural,
          netQuantity: lot.netQuantity,
          netUnit: lot.netUnit,
          quantity,
          unitPrice: lot.unitPrice,
          added: true,
        });
      });
      if (!ok) return;
      showToast("Ligne ajoutée au bon de retour.");
      cancelAdd();
      return;
    }
    const store = addStore.trim();
    if (!store) {
      addError = "L’enseigne est obligatoire.";
      return;
    }
    let unitPrice: number | null = null;
    if (addPrice.trim()) {
      const price = parseAmount(addPrice);
      if (price === null || price < 0) {
        addError = "Le prix unitaire doit être un nombre positif.";
        return;
      }
      unitPrice =
        addPriceScale.factor === 1 ? price : price / addPriceScale.factor;
    }
    const ok = await updateShopping((next) => {
      if (orderId === null) {
        setOrderOverride(next, previewStart, product.id, {
          store,
          quantity,
          unitPrice,
          included: true,
        });
      } else {
        addOrderLine(next, orderId, {
          productId: product.id,
          store,
          quantity,
          unitPrice,
          added: true,
        });
      }
    });
    if (!ok) return;
    showToast("Ligne ajoutée au bon.");
    cancelAdd();
  }

  async function createOrder(): Promise<void> {
    if (app.saving || validating) return;
    let createdId = 0;
    const ok = await updateShopping((next) => {
      createdId = createOrderFromWeek(next, previewStart, today).id;
    });
    if (!ok || createdId === 0) return;
    selectedOrderId = createdId;
    adding = false;
    addError = "";
    showToast(`Bon de commande #${createdId} créé.`);
  }

  async function createReturn(): Promise<void> {
    if (app.saving || validating) return;
    let createdId = 0;
    const ok = await updateShopping((next) => {
      createdId = createReturnOrder(next, today, today).id;
    });
    if (!ok || createdId === 0) return;
    selectedOrderId = createdId;
    addError = "";
    showToast(`Bon de retour #${createdId} créé. Ajoutez les produits ramenés.`);
    adding = true;
    addPrice = "";
    const firstLot = shopping.lots
      .filter((lot) => lot.quantity > 1e-9)
      .slice()
      .sort(
        (left, right) =>
          right.purchaseDate.localeCompare(left.purchaseDate) || right.id - left.id
      )[0];
    addProductId = firstLot ? String(firstLot.productId) : "";
    addLotId = firstLot ? String(firstLot.id) : "";
    addStore = firstLot?.store ?? "";
    addQuantity = firstLot ? String(roundQuantity(Math.min(1, firstLot.quantity))) : "1";
  }

  async function removeOrder(entry: ShoppingOrder): Promise<void> {
    const returning = isReturnOrder(entry);
    const label = returning ? `bon de retour #${entry.id}` : `bon de commande #${entry.id}`;
    const confirmed = await requestConfirm({
      title: `Supprimer le ${label} ?`,
      message: `Ce bon du ${weekRangeLabel(entry.startDate)} sera supprimé définitivement.`,
      confirmLabel: "Supprimer",
      tone: "danger",
    });
    if (!confirmed) return;
    const ok = await updateShopping(
      (next) => deleteOrder(next, entry.id),
      returning ? "Bon de retour supprimé." : "Bon de commande supprimé."
    );
    if (!ok) return;
    if (selectedOrderId === entry.id) {
      selectedOrderId = null;
      adding = false;
      addError = "";
    }
  }

  async function copyOrder(): Promise<void> {
    const text = order.rows.length
      ? buildOrderText(order, rangeLabel, orderValidated, orderKind(selectedOrder))
      : "";
    if (!text) {
      showToast("Rien à commander sur cette période.");
      return;
    }
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      textarea.remove();
    }
    showToast(copied ? "Bon de commande copié." : "La copie est indisponible dans cet aperçu.");
  }

  function openExport(): void {
    openModal({
      type: "shopping-order-export",
      startDate: orderStart,
      orderId: selectedOrder?.id ?? null,
    });
  }

  async function validateOrder(): Promise<void> {
    if (!selectedOrder || selectedOrder.validatedAt !== null) return;
    const orderId = selectedOrder.id;
    const returning = isReturnOrder(selectedOrder);
    const pricedRows = order.rows.filter(
      (row) => row.unitPrice !== null && row.store && row.store !== UNASSIGNED_STORE
    );
    if (pricedRows.length === 0) {
      showToast(
        returning
          ? "Aucune ligne chiffrée à retourner."
          : "Aucune ligne chiffrée à réceptionner."
      );
      return;
    }
    const account = selectedAccount;
    if (!account) {
      showToast(
        returning
          ? "Choisissez un compte pour ce bon de retour."
          : "Choisissez un compte pour ce bon de commande."
      );
      return;
    }
    const category = returning
      ? (data.categories.find(
          (entry) =>
            entry.kind === "income" &&
            ["remboursements", "remboursement"].includes(
              entry.name.trim().toLocaleLowerCase()
            )
        ) ??
        data.categories.find(
          (entry) =>
            entry.kind === "income" &&
            entry.name.trim().toLocaleLowerCase() === "autres revenus"
        ) ??
        data.categories.find((entry) => entry.kind === "income"))
      : data.categories.find(
          (entry) =>
            entry.kind === "expense" &&
            entry.name.trim().toLocaleLowerCase() === "shopping"
        );
    if (!category) {
      showToast(
        returning
          ? "La catégorie de revenu « Remboursements » est introuvable. Créez-la dans la section Budgets."
          : "La catégorie « Shopping » est introuvable. Créez-la dans la section Budgets."
      );
      return;
    }
    const transactions = returning
      ? orderRefundTransactions(order, {
          orderId,
          accountId: account.id,
          categoryId: category.id,
          date: today,
          rangeLabel,
        })
      : orderExpenseTransactions(order, {
          orderId,
          accountId: account.id,
          categoryId: category.id,
          date: today,
          rangeLabel,
        });
    const skipped = order.rows.length - pricedRows.length;
    const details = [
      returning
        ? `${pricedRows.length} article${pricedRows.length > 1 ? "s" : ""} retiré${pricedRows.length > 1 ? "s" : ""} du stock.`
        : `${pricedRows.length} achat${pricedRows.length > 1 ? "s" : ""} enregistré${pricedRows.length > 1 ? "s" : ""} dans le stock.`,
    ];
    if (skipped > 0) {
      details.push(
        returning
          ? `${skipped} ligne${skipped > 1 ? "s" : ""} sans prix connu ${skipped > 1 ? "ne seront pas retournées" : "ne sera pas retournée"}.`
          : `${skipped} ligne${skipped > 1 ? "s" : ""} sans prix connu ${skipped > 1 ? "ne seront pas réceptionnées" : "ne sera pas réceptionnée"}.`
      );
    }
    if (transactions.length > 0) {
      details.push(
        returning
          ? `${transactions.length} opération${transactions.length > 1 ? "s" : ""} de remboursement créditée${transactions.length > 1 ? "s" : ""} sur « ${account.name} » (catégorie ${category.name}).`
          : `${transactions.length} opération${transactions.length > 1 ? "s" : ""} de dépense sur « ${account.name} » (catégorie Shopping).`
      );
    }
    const confirmed = await requestConfirm({
      title: returning
        ? `Valider le bon de retour #${orderId} ?`
        : `Valider le bon de commande #${orderId} ?`,
      message: returning
        ? `Période du ${rangeLabel} · Remboursement estimé : +${formatMoney(order.total, 2)}.`
        : `Période du ${rangeLabel} · Total estimé : ${formatMoney(order.total, 2)}.`,
      details,
      confirmLabel: returning ? "Valider le retour" : "Valider le bon",
      tone: "primary",
    });
    if (!confirmed) return;
    validating = true;
    try {
      const next = cloneShoppingState(shopping);
      setOrderAccount(next, orderId, account.id);
      const result = receiveOrder(next, orderId, today);
      if (!result.ok) {
        showToast(
          result.error ??
            (returning
              ? "Un retour n’a pas pu être enregistré."
              : "Un achat n’a pas pu être enregistré.")
        );
        return;
      }
      const ok = await handleMutation(() =>
        api.saveShoppingOrder(orderId, next, transactions)
      );
      if (!ok) return;
      const detail = returning
        ? `${result.purchased} retour${result.purchased > 1 ? "s" : ""} enregistré${result.purchased > 1 ? "s" : ""}` +
          (transactions.length > 0
            ? `, ${transactions.length} remboursement${transactions.length > 1 ? "s" : ""} crédité${transactions.length > 1 ? "s" : ""}`
            : "")
        : `${result.purchased} achat${result.purchased > 1 ? "s" : ""} ` +
          `enregistré${result.purchased > 1 ? "s" : ""}` +
          (transactions.length > 0
            ? `, ${transactions.length} opération${transactions.length > 1 ? "s" : ""} ` +
              `de dépense créée${transactions.length > 1 ? "s" : ""}`
            : "");
      showToast(
        returning
          ? `Bon de retour #${orderId} validé : ${detail}.`
          : `Bon de commande #${orderId} validé : ${detail}.`
      );
    } finally {
      validating = false;
    }
  }

  async function refreshOrder(): Promise<void> {
    if (app.saving || validating || refreshing || orderValidated || isReturn) return;
    refreshing = true;
    try {
      const latest = await api.loadState();
      app.data = latest;

      const orderId = selectedOrderId;
      if (orderId === null) {
        if (hasOrderOverrides(latest.shopping, previewStart)) {
          const confirmed = await requestConfirm({
            title: "Rafraîchir et recalculer les lignes ?",
            message:
              "Des adaptations manuelles existent sur cette période. Réinitialiser pour revenir au calcul automatique selon le stock et les menus actuels ?",
            confirmLabel: "Recalculer",
            tone: "primary",
          });
          if (confirmed) {
            await updateShopping(
              (next) => clearOrderOverrides(next, previewStart),
              "Calcul auto rafraîchi."
            );
          } else {
            showToast("Données actualisées (adaptations conservées).");
          }
        } else {
          const fresh = getWeeklyOrder(latest.shopping, previewStart);
          showToast(
            `Calcul auto rafraîchi (${fresh.itemCount} article${fresh.itemCount > 1 ? "s" : ""}).`
          );
        }
      } else {
        let changes = { added: 0, updated: 0, removed: 0 };
        const ok = await updateShopping((next) => {
          changes = refreshDraftOrder(next, orderId);
        });
        if (!ok) return;
        const { added, updated, removed } = changes;
        const total = added + updated + removed;
        if (total > 0) {
          const parts: string[] = [];
          if (added > 0) parts.push(`${added} ajoutée${added > 1 ? "s" : ""}`);
          if (updated > 0) parts.push(`${updated} mise${updated > 1 ? "s" : ""} à jour`);
          if (removed > 0) parts.push(`${removed} retirée${removed > 1 ? "s" : ""}`);
          showToast(`Bon #${orderId} rafraîchi : ${parts.join(", ")}.`);
        } else {
          showToast(`Bon #${orderId} déjà à jour.`);
        }
      }
    } catch (error) {
      showError(error);
    } finally {
      refreshing = false;
    }
  }
</script>

<div class="shop-order-layout">
  <ShoppingOrderSidebar
    {orders}
    {selectedOrderId}
    {previewStart}
    previewItemCount={previewOrder.itemCount}
    busy={app.saving || validating}
    onCreateOrder={() => void createOrder()}
    onCreateReturnOrder={() => void createReturn()}
    onSelectPreview={selectPreview}
    onSelectOrder={selectOrder}
    onRemoveOrder={(entry) => void removeOrder(entry)}
  />

  <div class="shop-order-main">
    <section class="panel shop-card shop-order-head" aria-labelledby="shopping-order-title">
      <div class="shop-order-head-top">
        <div>
          <p class="eyebrow">{isReturn ? "Retour & remboursement" : "Commande"}</p>
          <h2 class="shop-panel-title" id="shopping-order-title">
            {#if selectedOrder}
              {isReturn
                ? `Bon de retour #${selectedOrder.id}`
                : `Bon de commande #${selectedOrder.id}`}
            {:else}
              Bon de commande de la semaine
            {/if}
          </h2>
          <p class="shop-panel-sub">
            {#if selectedOrder}
              {#if selectedOrder.validatedAt}
                {#if isReturn}
                  Retour validé le {formatDateShort(selectedOrder.validatedAt)} : les articles ont
                  été retirés du stock et remboursés.
                {:else}
                  Bon validé le {formatDateShort(selectedOrder.validatedAt)} : les achats ont été
                  enregistrés dans le stock.
                {/if}
              {:else if isReturn}
                Brouillon de retour créé le {formatDateShort(selectedOrder.createdAt)}. Ajoutez les
                lots ramenés : la validation met à jour le stock et crédite le remboursement.
              {:else}
                Brouillon enregistré le {formatDateShort(selectedOrder.createdAt)}. Les lignes
                restent modifiables jusqu’à la validation.
              {/if}
            {:else}
              Un seul bon, divisé par enseigne, pour exactement 7 jours. Par défaut, la semaine
              glissante commence aujourd’hui. Créez-le pour le conserver et le modifier.
            {/if}
          </p>
        </div>
        <div class="shop-order-tools">
          {#if selectedOrder}
            <label class="field shop-order-account">
              <span>{isReturn ? "Compte crédité" : "Compte débité"}</span>
              <select
                value={selectedAccount ? String(selectedAccount.id) : ""}
                disabled={selectedOrder.validatedAt !== null || app.saving || validating}
                onchange={(event) => changeAccount(event.currentTarget.value)}
              >
                {#if !selectedAccount}
                  <option value="" disabled>
                    {selectedOrder.validatedAt !== null
                      ? "Compte indisponible"
                      : "Choisir un compte"}
                  </option>
                {/if}
                {#each accountChoices as account (account.id)}
                  <option value={String(account.id)}>{account.name}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if selectedOrder === null || selectedOrder.validatedAt === null}
            <label class="field shop-order-date">
              <span>Début de la période</span>
              <span class="shop-order-input">
                <CalendarDays size={14} strokeWidth={1.8} aria-hidden="true" />
                <input
                  type="date"
                  data-date={orderStart}
                  value={orderStart}
                  required
                  aria-label="Début de la période de commande de 7 jours"
                  onchange={(event) => setStartDate(event.currentTarget.value)}
                />
              </span>
            </label>
          {/if}
          {#if orderEditable && !isReturn}
            <button
              class="btn btn--soft btn--sm"
              type="button"
              disabled={app.saving || validating || refreshing}
              title="Rafraîchir selon le stock et les menus actuels"
              onclick={() => void refreshOrder()}
            >
              <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
              {refreshing ? "Actualisation…" : "Rafraîchir"}
            </button>
          {/if}
          {#if orderEditable && addChoices.length > 0}
            <button
              class="btn btn--soft btn--sm"
              type="button"
              disabled={app.saving || validating}
              onclick={() => openAdd()}
            >
              <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une ligne
            </button>
          {/if}
          {#if hasOverrides}
            <button
              class="btn btn--soft btn--sm"
              type="button"
              disabled={app.saving || validating}
              title="Revenir au calcul automatique"
              onclick={() => void resetOrder()}
            >
              <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />Réinitialiser
            </button>
          {/if}
          {#if order.rows.length > 0}
            <button
              class="btn btn--soft btn--sm"
              type="button"
              disabled={app.saving || validating}
              onclick={openExport}
            >
              <FileDown size={14} strokeWidth={1.8} aria-hidden="true" />Exporter
            </button>
            <button class="btn btn--soft btn--sm" type="button" onclick={() => void copyOrder()}>
              <Copy size={14} strokeWidth={1.8} aria-hidden="true" />Copier le bon
            </button>
          {/if}
          {#if selectedOrder && selectedOrder.validatedAt === null && order.rows.length > 0}
            <button
              class="btn btn--primary btn--sm"
              type="button"
              disabled={validating}
              onclick={() => void validateOrder()}
            >
              <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
              {isReturn ? "Valider le retour" : "Valider le bon"}
            </button>
          {/if}
        </div>
      </div>

      <div class="shop-order-period" aria-label="Période du bon de commande">
        {#if selectedOrder}
          <div class="shop-order-period-copy">
            <strong>{rangeLabel}</strong>
            <span>{firstDay.label} → {lastDay.label} · 7 jours</span>
          </div>
          <span class={["status", selectedOrder.validatedAt !== null && "status--good"]}>
            {selectedOrder.validatedAt
              ? `Validé le ${formatDateShort(selectedOrder.validatedAt)}`
              : "Brouillon"}
          </span>
        {:else}
          <button
            class="icon-button icon-button--tiny"
            type="button"
            aria-label="Période précédente de 7 jours"
            onclick={() => setStartDate(weekShift(previewStart, -1))}
          >
            <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div class="shop-order-period-copy">
            <strong>{rangeLabel}</strong>
            <span>{firstDay.label} → {lastDay.label} · 7 jours</span>
          </div>
          <button
            class="icon-button icon-button--tiny"
            type="button"
            aria-label="Période suivante de 7 jours"
            onclick={() => setStartDate(weekShift(previewStart, 1))}
          >
            <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button class="btn btn--outline btn--sm" type="button" onclick={() => setStartDate(today)}>
            <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />Aujourd’hui
          </button>
        {/if}
      </div>

      <div class="stat-strip shop-order-stats" aria-label={isReturn ? "Résumé du bon de retour" : "Résumé du bon de commande"}>
        <div class="stat">
          <span>{isReturn ? "Total à rembourser" : "Total à commander"}</span>
          <strong>{isReturn ? `+${formatMoney(order.total, 2)}` : formatMoney(order.total, 2)}</strong>
          <small>{isReturn ? "remboursement" : "sur 7 jours"}</small>
        </div>
        <div class="stat">
          <span>Produits</span>
          <strong>{order.itemCount}</strong>
          <small>{isReturn ? "à retourner" : "à acheter"}</small>
        </div>
        <div class="stat">
          <span>Enseignes</span>
          <strong>{order.storeCount}</strong>
          <small>dans le même bon</small>
        </div>
        <div class="stat">
          <span>Sans prix connu</span>
          <strong>{order.unpriced}</strong>
          <small>non comptés dans le total</small>
        </div>
      </div>

      {#if budgetBridge}
        <div class={["order-budget-bridge", budgetBridge.over && "is-over"]}>
          <div class="order-budget-bridge-head">
            <span>
              Passerelle budget · <strong>{budgetBridge.categoryName}</strong>
            </span>
            <span class="order-budget-bridge-nums">
              <strong>{formatMoney(budgetBridge.projectedSpent, 2)}</strong> / {formatMoney(budgetBridge.budget, 2)}
              {#if budgetBridge.over}
                <em class="is-negative">(dépasse de {formatMoney(Math.abs(budgetBridge.remainingAfter), 2)})</em>
              {:else}
                <em>(reste {formatMoney(budgetBridge.remainingAfter, 2)})</em>
              {/if}
            </span>
          </div>
          <div class="meter meter--thin" aria-hidden="true">
            <span class={budgetBridge.over ? "is-over" : undefined} style={`width: ${budgetBridge.percent}%`}></span>
          </div>
        </div>
      {/if}
    </section>

    {#if adding}
      <ShoppingOrderAddForm
        choices={addChoices}
        {knownStores}
        {isReturn}
        lots={addProductLots}
        bind:lotId={addLotId}
        bind:productId={addProductId}
        bind:store={addStore}
        bind:quantity={addQuantity}
        bind:price={addPrice}
        unit={addSelectedUnit}
        priceScale={addPriceScale}
        suggestedPrice={addSuggestedPrice}
        error={addError}
        saving={app.saving}
        {validating}
        onSubmit={() => void addLine()}
        onCancel={cancelAdd}
      />
    {/if}

    {#if order.rows.length === 0}
      <section class="panel shop-card shop-order-empty" aria-label="Bon de commande vide">
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>{selectedOrder ? "Ce bon ne contient aucune ligne" : "Rien à commander sur ces 7 jours"}</strong>
          <span>
            {#if selectedOrder}
              Ajoutez une ligne manuellement pour compléter ce bon de commande.
            {:else}
              Votre stock couvre les ingrédients des menus planifiés de la période. Vous pouvez
              ajouter une ligne manuellement si besoin.
            {/if}
          </span>
        </div>
      </section>
    {:else}
      <section class="panel shop-card shop-order-sheet" aria-label="Bon de commande par enseigne">
        <div class="shop-order-sheet-head">
          <div>
            <p class="eyebrow">Bon de commande</p>
            <h2 class="shop-panel-title">{rangeLabel}</h2>
            <p class="shop-panel-sub">
              {#if selectedOrder?.validatedAt}
                Commandes validées pour la période : les quantités et les prix ne sont plus
                modifiables.
              {:else}
                Besoin sur 7 jours : ingrédients des repas prévus sur la période, stock actuel
                déduit. Ajustez les quantités et les prix, ajoutez ou supprimez des lignes par
                enseigne avant de valider.
              {/if}
            </p>
            {#if orderEditable && order.groups.length > 1}
              <p class="shop-order-drag-hint">
                <GripVertical size={13} strokeWidth={1.8} aria-hidden="true" />
                Glissez la poignée d’une ligne vers une autre enseigne ou utilisez « Déplacer… ».
              </p>
            {/if}
          </div>
          <span class={["status", selectedOrder?.validatedAt != null && "status--good"]}>
            <ClipboardList size={13} strokeWidth={1.8} aria-hidden="true" />
            {#if selectedOrder?.validatedAt}
              Validé
            {:else if selectedOrder}
              Brouillon
            {:else}
              7 jours
            {/if}
          </span>
        </div>

        {#each order.groups as group (group.store)}
          <ShoppingOrderStoreCard
            {group}
            groupCount={order.groups.length}
            editable={orderEditable}
            {isReturn}
            canAdd={addChoices.length > 0}
            busy={app.saving || validating}
            isDropTarget={dropTargetStore === group.store}
            {dragProductId}
            moveTargets={moveTargets(group.store)}
            onAdd={(store) => openAdd(store)}
            onDragOver={handleStoreDragOver}
            onDragLeave={handleStoreDragLeave}
            onDrop={handleStoreDrop}
            onLineDragStart={handleLineDragStart}
            onLineDragEnd={handleLineDragEnd}
            onUpdateQuantity={updateQuantity}
            onUpdateUnitPrice={updateUnitPrice}
            onMoveLine={moveLineToStore}
            onDeleteLine={deleteLine}
            onUpdateDiscount={updateDiscount}
          />
        {/each}

        <footer class="shop-order-total">
          <div>
            <span>{isReturn ? "Total remboursé" : "Total du bon"}</span>
            <small>{order.itemCount} produit{order.itemCount > 1 ? "s" : ""} · {order.groups.length} enseigne{order.groups.length > 1 ? "s" : ""}</small>
          </div>
          <strong>{isReturn ? `+${formatMoney(order.total, 2)}` : formatMoney(order.total, 2)}</strong>
        </footer>

        {#if order.unpriced > 0}
          <div class="shop-order-warning">
            <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {order.unpriced} ligne{order.unpriced > 1 ? "s" : ""} sans prix connu
              {#if selectedOrder?.validatedAt}
                {order.unpriced > 1 ? "n’ont pas été réceptionnées" : "n’a pas été réceptionnée"}
                lors de la validation.
              {:else}
                {order.unpriced > 1 ? "ne sont pas comptées" : "n’est pas comptée"} dans le total et
                {order.unpriced > 1 ? "ne seront pas réceptionnées" : "ne sera pas réceptionnée"} à la
                validation. Renseignez un prix ou supprimez la ligne.
              {/if}
            </span>
          </div>
        {/if}
      </section>
    {/if}
  </div>
</div>
