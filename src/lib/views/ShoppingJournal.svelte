<script lang="ts">
  import { Package, Undo2 } from "@lucide/svelte";
  import { formatDateShort, formatMoney, plural } from "../domain";
  import {
    DEFAULT_MENU_PERSON_ID,
    baseUnitOf,
    lotBaseUnit,
    lotContent,
    menuPeopleOf,
    menuPersonById,
    quantityLabel,
    slotPersonId,
    stockEventKindLabel,
    undoStockEvent,
  } from "../shopping";
  import { app, requestConfirm, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingState, StockEvent, StockEventItem } from "../types";

  let { shopping }: { shopping: ShoppingState } = $props();

  const sorted = $derived(
    shopping.stockEvents
      .slice()
      .sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id)
  );
  const activeCount = $derived(
    shopping.stockEvents.filter((event) => event.kind !== "reversal" && !event.reversed).length
  );
  const reversedCount = $derived(
    shopping.stockEvents.filter((event) => event.kind !== "reversal" && event.reversed).length
  );

  function productOf(event: StockEvent) {
    return shopping.products.find((product) => product.id === event.productId);
  }

  function mealName(meal: string): string {
    if (meal === "breakfast") return "matin";
    if (meal === "lunch") return "midi";
    if (meal === "snack") return "collation";
    return "soir";
  }

  function menuPersonNote(event: StockEvent): string {
    if (!event.menu) return "";
    const people = menuPeopleOf(shopping);
    const pid = slotPersonId(event.menu);
    if (people.length <= 1 && pid === DEFAULT_MENU_PERSON_ID) return "";
    return menuPersonById(shopping, pid)?.name ?? "";
  }

  function canUndo(event: StockEvent): boolean {
    if (event.reversed || event.kind === "reversal" || event.kind === "menu") return false;
    if ((event.kind === "purchase" || event.kind === "return") && event.orderId !== null) {
      return false;
    }
    return true;
  }

  function itemText(event: StockEvent, item: StockEventItem): string {
    const product = productOf(event);
    const lot = shopping.lots.find((entry) => entry.id === item.lotId);
    const sign = item.delta > 0 ? "+" : "−";
    const quantity = Math.abs(item.delta) * (lot ? lotContent(lot) : 1);
    const unit = lot
      ? lotBaseUnit(lot)
      : product
        ? baseUnitOf(shopping, product.id)
        : "unité";
    const parts = [`${sign}${quantityLabel(unit, quantity)}`];
    if (lot) parts.push(lot.store);
    if (lot?.expiryDate) parts.push(`DLC ${formatDateShort(lot.expiryDate)}`);
    return parts.join(" · ");
  }

  function eventTitle(event: StockEvent): string {
    if (event.kind === "reversal") {
      const original = shopping.stockEvents.find((item) => item.id === event.reversesEventId);
      return original ? `Annulation de « ${original.label} »` : "Annulation";
    }
    if (event.kind === "purchase" && event.orderId !== null) {
      return `${event.label} · bon de commande #${event.orderId}`;
    }
    if (event.kind === "return" && event.orderId !== null) {
      return `${event.label} · bon de retour #${event.orderId}`;
    }
    return event.label;
  }

  async function undo(event: StockEvent): Promise<void> {
    if (!canUndo(event)) return;
    if (
      !(await requestConfirm({
        title: `Annuler « ${eventTitle(event)} » ?`,
        message: "Une écriture de compensation sera ajoutée au journal de stock.",
        confirmLabel: "Annuler l’événement",
        tone: "danger",
      }))
    ) {
      return;
    }
    let failure = "";
    const ok = await updateShopping((next) => {
      const result = undoStockEvent(next, event.id, { date: app.data!.today });
      if (!result.ok) failure = result.error ?? "L’événement n’a pas pu être annulé.";
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast("Événement annulé par compensation.");
  }
</script>

<div class="shop-panel">
  <div class="stat-strip" aria-label="Statistiques du journal de stock">
    <div class="stat">
      <span>Événements</span>
      <strong>{shopping.stockEvents.length}</strong>
      <small>journal append-only</small>
    </div>
    <div class="stat">
      <span>Actifs</span>
      <strong>{activeCount}</strong>
      <small>non annulés</small>
    </div>
    <div class="stat">
      <span>Annulés</span>
      <strong>{reversedCount}</strong>
      <small>compensés par un reversal</small>
    </div>
    <div class="stat">
      <span>Valeur du stock</span>
      <strong>
        {formatMoney(
          shopping.lots.reduce((total, lot) => total + lot.quantity * lot.unitPrice, 0),
          2
        )}
      </strong>
      <small>quantité × prix des lots</small>
    </div>
  </div>

  <section class="panel shop-list-panel" aria-labelledby="shopping-journal-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Traçabilité</p>
        <h2 class="shop-panel-title" id="shopping-journal-title">Journal du stock</h2>
        <p class="shop-panel-sub">
          Chaque achat, repas validé, consommation, perte, inventaire ou mise à zéro
          laisse une écriture. Une annulation ne supprime rien : elle ajoute une
          écriture inverse.
        </p>
      </div>
      <span class="result-count">
        {shopping.stockEvents.length} {plural(shopping.stockEvents.length, "événement", "événements")}
      </span>
    </div>

    {#if sorted.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Package size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun événement de stock</strong>
        <span>
          Ajoutez un achat ou validez un repas pour commencer l’historique.
        </span>
      </div>
    {:else}
      <div class="table-wrap shop-table-wrap">
        <table class="shop-table shop-journal-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Type</th>
              <th scope="col">Produit</th>
              <th scope="col">Mouvement</th>
              <th scope="col">Libellé</th>
              <th scope="col">Statut</th>
              <th scope="col"><span class="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {#each sorted as event (event.id)}
              {const product = $derived(productOf(event))}
              <tr class={event.reversed || event.kind === "reversal" ? "is-reversed" : undefined}>
                <td>
                  <span class="shop-date">{formatDateShort(event.date)}</span>
                </td>
                <td>
                  <span class={`shop-event-kind is-${event.kind}`}>
                    {stockEventKindLabel(event.kind)}
                  </span>
                </td>
                <td>
                  {#if product}
                    <strong>{product.name}</strong>
                  {:else}
                    <span class="shop-cell-muted">Produit supprimé</span>
                  {/if}
                </td>
                <td>
                  <span class="shop-event-items">
                    {#each event.items as item (item.lotId)}
                      <small>{itemText(event, item)}</small>
                    {/each}
                  </span>
                </td>
                <td>
                  <span class="shop-event-title">{eventTitle(event)}</span>
                  {#if event.kind === "menu" && event.menu}
                    {const personLabel = $derived(menuPersonNote(event))}
                    <small class="shop-event-note">
                      Semaine du {formatDateShort(event.menu.weekStart)} · repas {mealName(event.menu.meal)}{personLabel ? ` · ${personLabel}` : ""}
                    </small>
                  {/if}
                </td>
                <td>
                  {#if event.kind === "reversal"}
                    <span class="shop-pill shop-pill--muted">Compensation</span>
                  {:else if event.reversed}
                    <span class="shop-pill shop-pill--rupture">Annulé</span>
                  {:else}
                    <span class="shop-pill shop-pill--ok">Actif</span>
                  {/if}
                </td>
                <td>
                  {#if canUndo(event)}
                    <button
                      class="icon-button icon-button--tiny"
                      type="button"
                      aria-label={`Annuler ${eventTitle(event)}`}
                      title="Annuler par compensation"
                      onclick={() => void undo(event)}
                    >
                      <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
