<script lang="ts">
  import { Plus, Trash, Undo2 } from "@lucide/svelte";
  import { formatDateShort, plural } from "../domain";
  import { weekRangeLabel } from "../shopping";
  import { isReturnOrder } from "../shoppingOrder";
  import type { ShoppingOrder } from "../types";

  let {
    orders,
    selectedOrderId,
    previewStart,
    previewItemCount,
    busy,
    onCreateOrder,
    onCreateReturnOrder,
    onSelectPreview,
    onSelectOrder,
    onRemoveOrder,
  }: {
    orders: ShoppingOrder[];
    selectedOrderId: number | null;
    previewStart: string;
    previewItemCount: number;
    busy: boolean;
    onCreateOrder: () => void;
    onCreateReturnOrder: () => void;
    onSelectPreview: () => void;
    onSelectOrder: (id: number) => void;
    onRemoveOrder: (entry: ShoppingOrder) => void;
  } = $props();
</script>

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
    <div class="shop-order-sidebar-actions">
      <button
        class="btn btn--primary btn--sm"
        type="button"
        disabled={busy}
        aria-label={`Créer un bon de commande depuis la proposition du ${weekRangeLabel(previewStart)}`}
        title={`Créer un bon de commande depuis la proposition du ${weekRangeLabel(previewStart)}`}
        onclick={onCreateOrder}
      >
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Créer
      </button>
      <button
        class="btn btn--soft btn--sm"
        type="button"
        disabled={busy}
        aria-label="Créer un bon de retour pour ramener des articles et enregistrer un remboursement"
        title="Créer un bon de retour (sortie de stock + remboursement)"
        onclick={onCreateReturnOrder}
      >
        <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />Retour
      </button>
    </div>
  </div>

  <nav class="shop-order-list" aria-label="Liste des bons de commande">
    <div class="shop-order-list-row">
      <button
        class={["shop-order-list-item", selectedOrderId === null && "is-active"]}
        type="button"
        aria-current={selectedOrderId === null ? "true" : undefined}
        onclick={onSelectPreview}
      >
        <span class="shop-order-list-top">
          <strong>Calcul auto</strong>
          <span class="status">Aperçu</span>
        </span>
        <small>{weekRangeLabel(previewStart)}</small>
        <small>{previewItemCount} article{previewItemCount > 1 ? "s" : ""}</small>
      </button>
    </div>
    {#each orders as entry (entry.id)}
      {const returning = $derived(isReturnOrder(entry))}
      <div class="shop-order-list-row">
        <button
          class={["shop-order-list-item", selectedOrderId === entry.id && "is-active"]}
          type="button"
          aria-current={selectedOrderId === entry.id ? "true" : undefined}
          onclick={() => onSelectOrder(entry.id)}
        >
          <span class="shop-order-list-top">
            <strong>{returning ? `Retour #${entry.id}` : `Bon #${entry.id}`}</strong>
            {#if entry.validatedAt}
              <span class="status status--good">Validé</span>
            {:else if returning}
              <span class="status status--return">Retour</span>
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
            disabled={busy}
            aria-label={`Supprimer le ${returning ? "bon de retour" : "bon de commande"} #${entry.id}`}
            title="Supprimer le brouillon"
            onclick={() => onRemoveOrder(entry)}
          >
            <Trash size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        {/if}
      </div>
    {/each}
  </nav>
</aside>
