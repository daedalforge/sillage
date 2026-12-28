<script lang="ts">
  import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    ClipboardList,
    Copy,
    Plus,
    RotateCcw,
    Trash,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { formatMoney, formatNumber, parseAmount, plural } from "../domain";
  import {
    formatQuantity,
    pluralUnit,
    quantityLabel,
    receivePurchaseOrder,
    storeColor,
    storePrices,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
  } from "../shopping";
  import {
    clearOrderOverrides,
    getWeeklyOrder,
    hasOrderOverrides,
    setOrderOverride,
    UNASSIGNED_STORE,
    type WeeklyOrderRow,
  } from "../shoppingOrder";
  import { app, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingOrderOverride, ShoppingState } from "../types";

  let { shopping, today }: { shopping: ShoppingState; today: string } = $props();

  let startDate = $state(today);
  let validating = $state(false);
  let adding = $state(false);
  let addProductId = $state("");
  let addStore = $state("");
  let addQuantity = $state("1");
  let addPrice = $state("");
  let addError = $state("");
  const order = $derived(getWeeklyOrder(shopping, startDate));
  const days = $derived(weekDaysFor(startDate));
  const rangeLabel = $derived(weekRangeLabel(startDate));
  const firstDay = $derived(days[0]);
  const lastDay = $derived(days[6]);
  const hasOverrides = $derived(hasOrderOverrides(shopping, startDate));
  const knownStores = $derived(
    [
      ...new Set([
        ...shopping.lots.map((lot) => lot.store),
        ...(shopping.orderOverrides ?? [])
          .map((override) => override.store)
          .filter((store): store is string => Boolean(store)),
      ]),
    ].sort((left, right) => left.localeCompare(right, "fr"))
  );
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
    return selected?.unitPrice ?? null;
  });

  function setStartDate(value: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    startDate = value;
    adding = false;
    addError = "";
  }

  function cancelAdd(): void {
    adding = false;
    addError = "";
  }

  function openAdd(store = ""): void {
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
  ): Promise<void> {
    await updateShopping((next) => {
      setOrderOverride(next, startDate, productId, patch);
    }, message);
  }

  function updateQuantity(row: WeeklyOrderRow, input: HTMLInputElement): void {
    const value = parseAmount(input.value);
    if (value === null || value <= 0) {
      input.value = String(row.need);
      showToast("La quantité doit être un nombre positif.");
      return;
    }
    void setLine(row.product.id, { quantity: value });
  }

  function updateUnitPrice(row: WeeklyOrderRow, input: HTMLInputElement): void {
    const raw = input.value.trim();
    if (!raw) {
      void setLine(row.product.id, { unitPrice: null });
      return;
    }
    const value = parseAmount(raw);
    if (value === null || value < 0) {
      input.value = row.unitPrice === null ? "" : String(row.unitPrice);
      showToast("Le prix unitaire doit être un nombre positif.");
      return;
    }
    void setLine(row.product.id, { unitPrice: value });
  }

  function deleteLine(row: WeeklyOrderRow): void {
    void setLine(
      row.product.id,
      { included: false },
      "Ligne supprimée du bon."
    );
  }

  async function resetOrder(): Promise<void> {
    if (
      !window.confirm(
        "Revenir au bon calculé automatiquement ? Les lignes adaptées seront perdues."
      )
    ) {
      return;
    }
    const ok = await updateShopping(
      (next) => clearOrderOverrides(next, startDate),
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
    const quantity = parseAmount(addQuantity);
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
    const ok = await updateShopping((next) => {
      setOrderOverride(next, startDate, product.id, {
        store,
        quantity,
        unitPrice,
        included: true,
      });
    });
    if (!ok) return;
    showToast("Ligne ajoutée au bon.");
    cancelAdd();
  }

  function buildOrderText(): string {
    if (!order.rows.length) return "";
    const lines = [`Bon de commande — ${rangeLabel}`, "7 jours", ""];
    for (const group of order.groups) {
      const count = `${group.items.length} ${plural(group.items.length, "article", "articles")}`;
      const total = group.unpriced > 0
        ? `${formatMoney(group.total, 2)} + ${group.unpriced} sans prix`
        : formatMoney(group.total, 2);
      lines.push(`${group.store} — ${count} · ${total}`);
      for (const item of group.items) {
        const price = item.unitPrice === null
          ? "prix inconnu"
          : `${formatMoney(item.unitPrice, 2)} / ${item.product.unit}`;
        const cost = item.unitPrice === null ? "" : ` — ${formatMoney(item.cost, 2)}`;
        lines.push(`- ${item.product.name} : ${quantityLabel(item.product, item.need)} (${price}${cost})`);
      }
      lines.push("");
    }
    lines.push(`Total : ${formatMoney(order.total, 2)}`);
    if (order.unpriced > 0) {
      lines.push(
        `${order.unpriced} produit${order.unpriced > 1 ? "s" : ""} sans prix connu${order.unpriced > 1 ? " ne sont pas comptés" : " n’est pas compté"} dans le total.`
      );
    }
    return lines.join("\n");
  }

  async function copyOrder(): Promise<void> {
    const text = buildOrderText();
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

  async function validateOrder(): Promise<void> {
    const pricedRows = order.rows.filter(
      (row) => row.unitPrice !== null && row.store && row.store !== UNASSIGNED_STORE
    );
    if (pricedRows.length === 0) {
      showToast("Aucune ligne chiffrée à réceptionner.");
      return;
    }
    const skipped = order.rows.length - pricedRows.length;
    const message =
      `Valider le bon de commande du ${rangeLabel} ?\n\n` +
      `${pricedRows.length} achat${pricedRows.length > 1 ? "s" : ""} ` +
      `sera${pricedRows.length > 1 ? "ont" : ""} enregistré${pricedRows.length > 1 ? "s" : ""} ` +
      `dans le stock sous forme d’événements.` +
      (skipped > 0
        ? `\n${skipped} ligne${skipped > 1 ? "s" : ""} sans prix connu ` +
          `${skipped > 1 ? "ne seront pas réceptionnées" : "ne sera pas réceptionnée"}.`
        : "");
    if (!window.confirm(message)) return;
    validating = true;
    let failure = "";
    let created = 0;
    try {
      const ok = await updateShopping((next) => {
        const result = receivePurchaseOrder(
          next,
          order.rows.map((row) => ({
            productId: row.product.id,
            store: row.store,
            quantity: row.need,
            unitPrice: row.unitPrice,
          })),
          { date: today, label: `Bon de commande ${rangeLabel}` }
        );
        if (!result.ok) {
          failure = result.error ?? "Un achat n’a pas pu être enregistré.";
          return;
        }
        created = result.purchased;
        clearOrderOverrides(next, startDate);
      });
      if (!ok) return;
      if (failure) {
        showToast(failure);
        return;
      }
      showToast(
        `Bon de commande validé : ${created} achat${created > 1 ? "s" : ""} enregistré${created > 1 ? "s" : ""}.`
      );
    } finally {
      validating = false;
    }
  }
</script>

<div class="shop-panel shop-order-panel">
  <section class="panel shop-card shop-order-head" aria-labelledby="shopping-order-title">
    <div class="shop-order-head-top">
      <div>
        <p class="eyebrow">Commande</p>
        <h2 class="shop-panel-title" id="shopping-order-title">Bon de commande de la semaine</h2>
        <p class="shop-panel-sub">
          Un seul bon, divisé par enseigne, pour exactement 7 jours. Par défaut, la semaine glissante
          commence aujourd’hui. Les lignes restent modifiables jusqu’à la validation.
        </p>
      </div>
      <div class="shop-order-tools">
        <label class="field shop-order-date">
          <span>Début de la période</span>
          <span class="shop-order-input">
            <CalendarDays size={14} strokeWidth={1.8} aria-hidden="true" />
            <input
              type="date"
              data-date={startDate}
              value={startDate}
              required
              aria-label="Début de la période de commande de 7 jours"
              onchange={(event) => setStartDate(event.currentTarget.value)}
            />
          </span>
        </label>
        {#if addChoices.length > 0}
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
          <button class="btn btn--soft btn--sm" type="button" onclick={() => void copyOrder()}>
            <Copy size={14} strokeWidth={1.8} aria-hidden="true" />Copier le bon
          </button>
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
      <button
        class="icon-button icon-button--tiny"
        type="button"
        aria-label="Période précédente de 7 jours"
        onclick={() => setStartDate(weekShift(startDate, -1))}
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
        onclick={() => setStartDate(weekShift(startDate, 1))}
      >
        <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <button class="btn btn--outline btn--sm" type="button" onclick={() => setStartDate(today)}>
        <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />Aujourd’hui
      </button>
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
            type="number"
            min="0.1"
            step="0.1"
            value={addQuantity}
            oninput={(event) => (addQuantity = event.currentTarget.value)}
            disabled={app.saving}
          />
        </label>
        <label class="field">
          <span>Prix unitaire</span>
          <input
            type="number"
            min="0"
            step="0.01"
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
        <strong>Rien à commander sur ces 7 jours</strong>
        <span>
          Votre stock couvre les ingrédients des menus planifiés de la période. Vous pouvez
          ajouter une ligne manuellement si besoin.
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
            Besoin sur 7 jours : ingrédients des repas prévus sur la période, stock actuel
            déduit. Ajustez les quantités et les prix, ajoutez ou supprimez des lignes par
            enseigne avant de valider.
          </p>
        </div>
        <span class="status status--good">
          <ClipboardList size={13} strokeWidth={1.8} aria-hidden="true" />7 jours
        </span>
      </div>

      {#each order.groups as group (group.store)}
        <section class="shop-order-store" aria-label={`Commandes pour ${group.store}`}>
          <div class="shop-order-store-head">
            <strong>
              <span class="shop-store" style={`--store:${storeColor(group.store)}`}>{group.store}</span>
            </strong>
            <span>
              {group.items.length} {plural(group.items.length, "article", "articles")} ·
              {formatMoney(group.total, 2)}
              {#if group.unpriced > 0}
                · {group.unpriced} sans prix
              {/if}
            </span>
            {#if addChoices.length > 0}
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
                  <tr>
                    <td>
                      <div class="shop-order-product">
                        <strong>{item.product.name}</strong>
                        {#if item.added}
                          <small>Ligne ajoutée</small>
                        {/if}
                      </div>
                    </td>
                    <td class="num">
                      {formatQuantity(item.stock)} {pluralUnit(item.product, item.stock)}
                    </td>
                    <td class="num">
                      {formatQuantity(item.usage)} {pluralUnit(item.product, item.usage)}
                    </td>
                    <td class="num">
                      <span class="shop-order-qty">
                        <input
                          type="number"
                          min="0.1"
                          step="0.1"
                          value={item.need}
                          aria-label={`Quantité à commander pour ${item.product.name} chez ${group.store}`}
                          disabled={app.saving || validating}
                          onchange={(event) => updateQuantity(item, event.currentTarget)}
                        />
                        <small>{pluralUnit(item.product, item.need)}</small>
                      </span>
                    </td>
                    <td class="num">
                      <span class="shop-order-price">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.unitPrice ?? ""}
                          placeholder="—"
                          aria-label={`Prix unitaire pour ${item.product.name}`}
                          disabled={app.saving || validating}
                          onchange={(event) => updateUnitPrice(item, event.currentTarget)}
                        />
                        <small>/ {item.product.unit}</small>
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
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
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
            {order.unpriced > 1 ? "ne sont pas comptées" : "n’est pas comptée"} dans le total et
            {order.unpriced > 1 ? "ne seront pas réceptionnées" : "ne sera pas réceptionnée"} à la
            validation. Renseignez un prix ou supprimez la ligne.
          </span>
        </div>
      {/if}
    </section>
  {/if}
</div>
