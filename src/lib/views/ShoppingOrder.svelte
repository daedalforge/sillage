<script lang="ts">
  import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    ClipboardList,
    Copy,
    RotateCcw,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { formatMoney, plural } from "../domain";
  import {
    formatQuantity,
    pluralUnit,
    quantityLabel,
    receivePurchaseOrder,
    storeColor,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
  } from "../shopping";
  import {
    getWeeklyOrder,
    UNASSIGNED_STORE,
    type WeeklyOrderRow,
  } from "../shoppingOrder";
  import { showToast, updateShopping } from "../store.svelte";
  import type { ShoppingState } from "../types";

  let { shopping, today }: { shopping: ShoppingState; today: string } = $props();

  let startDate = $state(today);
  let validating = $state(false);
  const order = $derived(getWeeklyOrder(shopping, startDate));
  const days = $derived(weekDaysFor(startDate));
  const rangeLabel = $derived(weekRangeLabel(startDate));
  const firstDay = $derived(days[0]);
  const lastDay = $derived(days[6]);

  function setStartDate(value: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    startDate = value;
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

  function detailLabel(item: WeeklyOrderRow): string | null {
    if (item.menuNeed > 0 && item.menuNeed >= item.baseNeed) {
      return `dont menus : ${quantityLabel(item.product, item.menuNeed)}`;
    }
    return null;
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
          commence aujourd’hui.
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
        onclick={() => (startDate = weekShift(startDate, -1))}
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
        onclick={() => (startDate = weekShift(startDate, 1))}
      >
        <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <button class="btn btn--outline btn--sm" type="button" onclick={() => (startDate = today)}>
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

  {#if order.rows.length === 0}
    <section class="panel shop-card shop-order-empty" aria-label="Bon de commande vide">
      <div class="empty-state">
        <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
        <strong>Rien à commander sur ces 7 jours</strong>
        <span>Votre stock couvre la consommation et les menus planifiés de la période.</span>
      </div>
    </section>
  {:else}
    <section class="panel shop-card shop-order-sheet" aria-label="Bon de commande par enseigne">
      <div class="shop-order-sheet-head">
        <div>
          <p class="eyebrow">Bon de commande</p>
          <h2 class="shop-panel-title">{rangeLabel}</h2>
          <p class="shop-panel-sub">
            Besoin sur 7 jours : consommation proratisée ou ingrédients des menus planifiés, seuil de
            sécurité inclus, stock actuel déduit.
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
                </tr>
              </thead>
              <tbody>
                {#each group.items as item (item.product.id)}
                  <tr>
                    <td>
                      <div class="shop-order-product">
                        <strong>{item.product.name}</strong>
                        {#if detailLabel(item)}
                          <small>{detailLabel(item)}</small>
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
                      <strong>{quantityLabel(item.product, item.need)}</strong>
                    </td>
                    <td class="num">
                      {#if item.unitPrice === null}
                        <span class="shop-cell-muted">—</span>
                      {:else}
                        <span class="shop-unit-price">
                          {formatMoney(item.unitPrice, 2)}
                          <small>/ {item.product.unit}</small>
                        </span>
                      {/if}
                    </td>
                    <td class="num">
                      {#if item.unitPrice === null}
                        <span class="shop-cell-muted">—</span>
                      {:else}
                        <span class="shop-plan-total">{formatMoney(item.cost, 2)}</span>
                      {/if}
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
            {order.unpriced} produit{order.unpriced > 1 ? "s" : ""} sans prix connu
            {order.unpriced > 1 ? "sont regroupés" : "est regroupé"} sous « {UNASSIGNED_STORE} » et
            {order.unpriced > 1 ? "ne sont pas comptés" : "n’est pas compté"} dans le total.
          </span>
        </div>
      {/if}
    </section>
  {/if}
</div>
