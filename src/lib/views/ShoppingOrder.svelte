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
    RotateCcw,
    Trash,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    cashAccounts,
    formatAmountInput,
    formatDateShort,
    formatMoney,
    formatNumber,
    parseAmount,
    plural,
    round2,
  } from "../domain";
  import {
    cloneShoppingState,
    formatQuantity,
    pluralUnit,
    storeColor,
    storePrices,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
  } from "../shopping";
  import { buildOrderText } from "../orderExport";
  import {
    addOrderLine,
    clearOrderOverrides,
    createOrderFromWeek,
    deleteOrder,
    getOrderSummary,
    getWeeklyOrder,
    hasOrderOverrides,
    orderExpenseTransactions,
    receiveOrder,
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
  let adding = $state(false);
  let addProductId = $state("");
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
  const addChoices = $derived(
    shopping.products
      .filter(
        (product) => !order.rows.some((row) => row.product.id === product.id)
      )
      .sort((left, right) => left.name.localeCompare(right.name, "fr"))
  );
  const addSuggestedPrice = $derived.by(() => {
    const product = shopping.products.find(
      (entry) => entry.id === Number(addProductId)
    );
    if (!product) return null;
    const prices = storePrices(shopping, product.id);
    const store = addStore.trim();
    const selected = store
      ? prices.find((price) => price.store === store)
      : prices[0];
    return selected?.packPrice ?? null;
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
  }

  async function setLine(
    productId: number,
    patch: Partial<
      Pick<
        ShoppingOrderOverride,
        "store" | "quantity" | "unitPrice" | "included"
      >
    >,
    message?: string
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
        setOrderLine(next, orderId, productId, savedPatch);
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
    input.value = String(value);
    void setLine(row.product.id, { quantity: value });
  }

  function updateUnitPrice(row: WeeklyOrderRow, input: HTMLInputElement): void {
    const raw = input.value.trim();
    if (!raw) {
      input.value = "";
      void setLine(row.product.id, { unitPrice: null });
      return;
    }
    const parsed = parseAmount(raw);
    if (parsed === null || parsed < 0) {
      input.value =
        row.unitPrice === null ? "" : formatAmountInput(row.unitPrice);
      showToast("Le prix unitaire doit être un nombre positif.");
      return;
    }
    const value = parsed;
    input.value = formatAmountInput(value);
    void setLine(row.product.id, { unitPrice: value });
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
      (next) => removeOrderLine(next, orderId, row.product.id),
      "Ligne supprimée du bon."
    );
  }

  function moveTargets(store: string): string[] {
    return knownStores.filter((candidate) => candidate !== store);
  }

  function handleLineDragStart(event: DragEvent, row: WeeklyOrderRow): void {
    if (!orderEditable || app.saving || validating || order.groups.length < 2) {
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
    if (!orderEditable || app.saving || validating) return;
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
    if (
      !window.confirm(
        "Revenir au bon calculé automatiquement ? Les lignes adaptées seront perdues."
      )
    ) {
      return;
    }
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
    const store = addStore.trim();
    if (!store) {
      addError = "L’enseigne est obligatoire.";
      return;
    }
    const parsedQuantity = parseAmount(addQuantity);
    const quantity =
      parsedQuantity === null ? null : roundQuantity(parsedQuantity);
    if (quantity === null || quantity <= 0) {
      addError = "La quantité doit être un nombre positif.";
      return;
    }
    let unitPrice: number | null = null;
    if (addPrice.trim()) {
      const price = parseAmount(addPrice);
      if (price === null || price < 0) {
        addError = "Le prix unitaire doit être un nombre positif.";
        return;
      }
      unitPrice = price;
    }
    const orderId = selectedOrderId;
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

  async function removeOrder(entry: ShoppingOrder): Promise<void> {
    if (
      !window.confirm(
        `Supprimer le bon de commande #${entry.id} du ${weekRangeLabel(entry.startDate)} ?`
      )
    ) {
      return;
    }
    const ok = await updateShopping(
      (next) => deleteOrder(next, entry.id),
      "Bon de commande supprimé."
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
      ? buildOrderText(order, rangeLabel, orderValidated)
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
    const pricedRows = order.rows.filter(
      (row) => row.unitPrice !== null && row.store && row.store !== UNASSIGNED_STORE
    );
    if (pricedRows.length === 0) {
      showToast("Aucune ligne chiffrée à réceptionner.");
      return;
    }
    const account = selectedAccount;
    if (!account) {
      showToast("Choisissez un compte pour ce bon de commande.");
      return;
    }
    const category = data.categories.find(
      (entry) =>
        entry.kind === "expense" &&
        entry.name.trim().toLocaleLowerCase() === "shopping"
    );
    if (!category) {
      showToast(
        "La catégorie « Shopping » est introuvable. Créez-la dans la section Budgets."
      );
      return;
    }
    const transactions = orderExpenseTransactions(order, {
      orderId,
      accountId: account.id,
      categoryId: category.id,
      date: today,
      rangeLabel,
    });
    const skipped = order.rows.length - pricedRows.length;
    const transactionMessage =
      transactions.length === 0
        ? ""
        : `\n${transactions.length} opération${transactions.length > 1 ? "s" : ""} de dépense ` +
          `${transactions.length > 1 ? "seront créées" : "sera créée"} sur le compte ` +
          `« ${account.name} » (catégorie Shopping).`;
    const message =
      `Valider le bon de commande #${orderId} du ${rangeLabel} ?\n\n` +
      `${pricedRows.length} achat${pricedRows.length > 1 ? "s" : ""} ` +
      `sera${pricedRows.length > 1 ? "ont" : ""} enregistré${pricedRows.length > 1 ? "s" : ""} ` +
      `dans le stock sous forme d’événements.` +
      (skipped > 0
        ? `\n${skipped} ligne${skipped > 1 ? "s" : ""} sans prix connu ` +
          `${skipped > 1 ? "ne seront pas réceptionnées" : "ne sera pas réceptionnée"}.`
        : "") +
      transactionMessage;
    if (!window.confirm(message)) return;
    validating = true;
    try {
      const next = cloneShoppingState(shopping);
      setOrderAccount(next, orderId, account.id);
      const result = receiveOrder(next, orderId, today);
      if (!result.ok) {
        showToast(result.error ?? "Un achat n’a pas pu être enregistré.");
        return;
      }
      const ok = await handleMutation(() =>
        api.saveShoppingOrder(orderId, next, transactions)
      );
      if (!ok) return;
      const detail =
        `${result.purchased} achat${result.purchased > 1 ? "s" : ""} ` +
        `enregistré${result.purchased > 1 ? "s" : ""}` +
        (transactions.length > 0
          ? `, ${transactions.length} opération${transactions.length > 1 ? "s" : ""} ` +
            `de dépense créée${transactions.length > 1 ? "s" : ""}`
          : "");
      showToast(
        `Bon de commande #${orderId} validé : ${detail}.`
      );
    } finally {
      validating = false;
    }
  }
</script>

<div class="shop-order-layout">
  <aside class="panel shop-order-sidebar" aria-labelledby="shopping-order-list-title">
    <div class="shop-order-sidebar-head">
      <div>
        <p class="eyebrow">Commande</p>
        <h2 class="shop-order-sidebar-title" id="shopping-order-list-title">Bons de commande</h2>
        <p class="shop-order-sidebar-count">
          {orders.length} {plural(orders.length, "bon", "bons")}
          {orders.length > 1 ? "créés" : "créé"}
        </p>
      </div>
      <button
        class="btn btn--primary btn--sm"
        type="button"
        disabled={app.saving || validating}
        aria-label={`Créer un bon de commande depuis la proposition du ${weekRangeLabel(previewStart)}`}
        title={`Créer un bon de commande depuis la proposition du ${weekRangeLabel(previewStart)}`}
        onclick={() => void createOrder()}
      >
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Créer
      </button>
    </div>

    <nav class="shop-order-list" aria-label="Liste des bons de commande">
      <div class="shop-order-list-row">
        <button
          class={["shop-order-list-item", selectedOrderId === null && "is-active"]}
          type="button"
          aria-current={selectedOrderId === null ? "true" : undefined}
          onclick={selectPreview}
        >
          <span class="shop-order-list-top">
            <strong>Calcul auto</strong>
            <span class="status">Aperçu</span>
          </span>
          <small>{weekRangeLabel(previewStart)}</small>
          <small>{previewOrder.itemCount} article{previewOrder.itemCount > 1 ? "s" : ""}</small>
        </button>
      </div>
      {#each orders as entry (entry.id)}
        <div class="shop-order-list-row">
          <button
            class={["shop-order-list-item", selectedOrderId === entry.id && "is-active"]}
            type="button"
            aria-current={selectedOrderId === entry.id ? "true" : undefined}
            onclick={() => selectOrder(entry.id)}
          >
            <span class="shop-order-list-top">
              <strong>Bon #{entry.id}</strong>
              {#if entry.validatedAt}
                <span class="status status--good">Validé</span>
              {:else}
                <span class="status">Brouillon</span>
              {/if}
            </span>
            <small>{weekRangeLabel(entry.startDate)}</small>
            <small>
              {entry.validatedAt
                ? `Validé le ${formatDateShort(entry.validatedAt)}`
                : `${entry.lines.length} article${entry.lines.length > 1 ? "s" : ""}`}
            </small>
          </button>
          {#if !entry.validatedAt}
            <button
              class="icon-button icon-button--tiny shop-order-list-delete"
              type="button"
              disabled={app.saving || validating}
              aria-label={`Supprimer le bon de commande #${entry.id}`}
              title="Supprimer le brouillon"
              onclick={() => void removeOrder(entry)}
            >
              <Trash size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          {/if}
        </div>
      {/each}
    </nav>
  </aside>

  <div class="shop-order-main">
    <section class="panel shop-card shop-order-head" aria-labelledby="shopping-order-title">
      <div class="shop-order-head-top">
        <div>
          <p class="eyebrow">Commande</p>
          <h2 class="shop-panel-title" id="shopping-order-title">
            {selectedOrder ? `Bon de commande #${selectedOrder.id}` : "Bon de commande de la semaine"}
          </h2>
          <p class="shop-panel-sub">
            {#if selectedOrder}
              {#if selectedOrder.validatedAt}
                Bon validé le {formatDateShort(selectedOrder.validatedAt)} : les achats ont été
                enregistrés dans le stock.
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
              <span>Compte débité</span>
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
              <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />Valider le bon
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

      <div class="stat-strip shop-order-stats" aria-label="Résumé du bon de commande">
        <div class="stat">
          <span>Total à commander</span>
          <strong>{formatMoney(order.total, 2)}</strong>
          <small>sur 7 jours</small>
        </div>
        <div class="stat">
          <span>Produits</span>
          <strong>{order.itemCount}</strong>
          <small>à acheter</small>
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
    </section>

    {#if adding}
      <section class="panel shop-card shop-order-add-panel" aria-label="Ajouter une ligne au bon">
        <form
          class="shop-order-add"
          onsubmit={(event) => {
            event.preventDefault();
            void addLine();
          }}
        >
          <label class="field shop-order-add-product">
            <span>Produit</span>
            <select bind:value={addProductId} disabled={app.saving}>
              {#each addChoices as product (product.id)}
                <option value={String(product.id)}>{product.name}</option>
              {/each}
            </select>
          </label>
          <label class="field">
            <span>Enseigne</span>
            <input
              type="text"
              list="shop-order-store-options"
              required
              placeholder="Ex. Carrefour Market"
              bind:value={addStore}
              disabled={app.saving}
            />
          </label>
          <label class="field">
            <span>Quantité</span>
            <input
              type="text"
              inputmode="decimal"
              value={addQuantity}
              oninput={(event) => (addQuantity = event.currentTarget.value)}
              disabled={app.saving}
            />
          </label>
          <label class="field">
            <span>Prix unitaire</span>
            <input
              type="text"
              inputmode="decimal"
              placeholder={addSuggestedPrice === null
                ? "—"
                : formatNumber(addSuggestedPrice, 2)}
              value={addPrice}
              oninput={(event) => (addPrice = event.currentTarget.value)}
              disabled={app.saving}
            />
          </label>
          <div class="shop-order-add-actions">
            <button
              class="btn btn--primary btn--sm"
              type="submit"
              disabled={app.saving || validating}
            >
              <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter
            </button>
            <button class="btn btn--soft btn--sm" type="button" onclick={cancelAdd}>
              Annuler
            </button>
          </div>
          {#if addError}
            <p class="form-error shop-order-add-error" role="alert">{addError}</p>
          {/if}
        </form>
        <datalist id="shop-order-store-options">
          {#each knownStores as store (store)}
            <option value={store}></option>
          {/each}
        </datalist>
      </section>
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
          <section
            class={["shop-order-store", dropTargetStore === group.store && "is-drop-target"]}
            aria-label={`Commandes pour ${group.store}`}
            ondragover={(event) => handleStoreDragOver(event, group.store)}
            ondragleave={(event) => handleStoreDragLeave(event, group.store)}
            ondrop={(event) => handleStoreDrop(event, group.store)}
          >
            <div class="shop-order-store-head">
              <strong>
                <span class="shop-store" style={`--store:${storeColor(group.store)}`}>{group.store}</span>
              </strong>
              <span>
                {group.items.length} {plural(group.items.length, "article", "articles")} ·
                {formatMoney(group.total, 2)}
                {#if group.discount > 0}
                  · remise −{formatMoney(group.discount, 2)}
                {/if}
                {#if group.unpriced > 0}
                  · {group.unpriced} sans prix
                {/if}
              </span>
              {#if orderEditable && addChoices.length > 0}
                <button
                  class="btn btn--soft btn--sm shop-order-store-add"
                  type="button"
                  disabled={app.saving || validating}
                  aria-label={`Ajouter une ligne chez ${group.store}`}
                  onclick={() => openAdd(group.store)}
                >
                  <Plus size={13} strokeWidth={1.8} aria-hidden="true" />Ajouter
                </button>
              {/if}
            </div>
            <div class="table-wrap shop-table-wrap">
              <table class="shop-table shop-order-table">
                <thead>
                  <tr>
                    <th scope="col" class="shop-order-drag-col">
                      <span class="sr-only">Déplacer</span>
                    </th>
                    <th scope="col">Produit</th>
                    <th scope="col" class="num">Stock</th>
                    <th scope="col" class="num">Besoin 7 j</th>
                    <th scope="col" class="num">À commander</th>
                    <th scope="col" class="num">Prix unit.</th>
                    <th scope="col" class="num">Total</th>
                    <th scope="col"><span class="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {#each group.items as item (item.product.id)}
                    <tr class={dragProductId === item.product.id ? "is-dragging" : undefined}>
                      <td class="shop-order-drag-cell">
                        {#if orderEditable && order.groups.length > 1}
                          <button
                            class="shop-order-drag-handle"
                            type="button"
                            tabindex="-1"
                            aria-hidden="true"
                            title="Glisser pour changer d’enseigne"
                            draggable={!app.saving && !validating}
                            disabled={app.saving || validating}
                            ondragstart={(event) => handleLineDragStart(event, item)}
                            ondragend={handleLineDragEnd}
                          >
                            <GripVertical size={14} strokeWidth={1.8} aria-hidden="true" />
                          </button>
                        {/if}
                      </td>
                      <td>
                        <div class="shop-order-product">
                          <strong>{item.product.name}</strong>
                          {#if item.added}
                            <small>Ligne ajoutée</small>
                          {/if}
                        </div>
                      </td>
                      <td class="num">
                        {formatQuantity(item.stock)} {pluralUnit(item.baseUnit, item.stock)}
                      </td>
                      <td class="num">
                        {formatQuantity(item.usage)} {pluralUnit(item.baseUnit, item.usage)}
                      </td>
                      <td class="num">
                        <span class="shop-order-qty">
                          <input
                            type="text"
                            inputmode="decimal"
                            value={item.quantity}
                            aria-label={`Quantité à commander pour ${item.product.name} chez ${group.store}`}
                            disabled={!orderEditable || app.saving || validating}
                            onchange={(event) => updateQuantity(item, event.currentTarget)}
                          />
                          <small>{pluralUnit(item.unit, item.quantity, item.unitPlural)}</small>
                        </span>
                      </td>
                      <td class="num">
                        <span class="shop-order-price">
                          <input
                            type="text"
                            inputmode="decimal"
                            value={
                              item.unitPrice === null
                                ? ""
                                : formatAmountInput(item.unitPrice)
                            }
                            placeholder="—"
                            aria-label={`Prix unitaire pour ${item.product.name}`}
                            disabled={!orderEditable || app.saving || validating}
                            onchange={(event) => updateUnitPrice(item, event.currentTarget)}
                          />
                          <small>/ {item.unit}</small>
                        </span>
                      </td>
                      <td class="num">
                        {#if item.unitPrice === null}
                          <span class="shop-cell-muted">—</span>
                        {:else}
                          <span class="shop-plan-total">{formatMoney(item.cost, 2)}</span>
                        {/if}
                      </td>
                      <td>
                        <div class="shop-order-row-actions">
                          {#if orderEditable && moveTargets(group.store).length > 0}
                            <select
                              class="shop-order-move"
                              value=""
                              aria-label={`Déplacer ${item.product.name} vers une autre enseigne`}
                              disabled={app.saving || validating}
                              onchange={(event) => {
                                const picker = event.currentTarget;
                                const targetStore = picker.value;
                                picker.value = "";
                                if (targetStore) moveLineToStore(item, targetStore);
                              }}
                            >
                              <option value="">Déplacer…</option>
                              {#each moveTargets(group.store) as targetStore (targetStore)}
                                <option value={targetStore}>{targetStore}</option>
                              {/each}
                            </select>
                          {/if}
                          {#if orderEditable}
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              aria-label={`Supprimer ${item.product.name} du bon`}
                              title="Supprimer la ligne"
                              disabled={app.saving || validating}
                              onclick={() => deleteLine(item)}
                            >
                              <Trash size={14} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          {/if}
                        </div>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
            <div class="shop-order-store-discount">
              <label class="shop-order-discount-field">
                <span>Remise</span>
                <span class="shop-order-discount-input">
                  <input
                    type="text"
                    inputmode="decimal"
                    value={group.discount > 0 ? group.discount : ""}
                    placeholder="0,00"
                    aria-label={`Remise sur ${group.store}`}
                    disabled={!orderEditable || app.saving || validating}
                    onchange={(event) =>
                      updateDiscount(group, event.currentTarget)}
                  />
                  <small>€</small>
                </span>
              </label>
              {#if group.discount > 0}
                <span class="shop-order-discount-note">
                  Sous-total {formatMoney(group.subtotal, 2)} ·
                  remise −{formatMoney(group.discount, 2)}
                </span>
              {/if}
            </div>
          </section>
        {/each}

        <footer class="shop-order-total">
          <div>
            <span>Total du bon</span>
            <small>{order.itemCount} produit{order.itemCount > 1 ? "s" : ""} · {order.groups.length} enseigne{order.groups.length > 1 ? "s" : ""}</small>
          </div>
          <strong>{formatMoney(order.total, 2)}</strong>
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
