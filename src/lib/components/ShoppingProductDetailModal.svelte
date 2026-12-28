<script lang="ts">
  import { Pencil, Plus, X } from "@lucide/svelte";
  import { formatDateLong, formatMoney } from "../domain";
  import {
    averageUnitPrice,
    coverageLabel,
    formatQuantity,
    needOf,
    quantityLabel,
    recommendation,
    safetyThreshold,
    shoppingCategoryLabel,
    statusOf,
    stockOf,
    storeColor,
  } from "../shopping";
  import { app, closeModal, openModal } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let { productId }: { productId: number } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const product = $derived(shopping.products.find((item) => item.id === productId));
  const lots = $derived(
    product
      ? shopping.lots
          .filter((lot) => lot.productId === product.id)
          .slice()
          .sort((left, right) => left.unitPrice - right.unitPrice || left.store.localeCompare(right.store, "fr"))
      : []
  );
  const stock = $derived(product ? stockOf(shopping, product.id) : 0);
  const need = $derived(product ? needOf(shopping, product) : 0);
  const status = $derived(product ? statusOf(shopping, product) : null);
  const average = $derived(product ? averageUnitPrice(shopping, product.id) : null);
  const best = $derived(product ? recommendation(shopping, product.id) : null);
  const categoryLabel = $derived(product ? shoppingCategoryLabel(product.category) : "");
  const storeCount = $derived(new Set(lots.map((lot) => lot.store)).size);
</script>

<BaseModal labelId="shopping-product-detail-title">
  {#if product}
    <div class="shop-drawer-body">
      <header class="shop-drawer-head">
        <div>
          <p class="eyebrow">Produit · {categoryLabel}</p>
          <h2 id="shopping-product-detail-title">{product.name}</h2>
        </div>
        <div class="shop-drawer-head-actions">
          <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
            <X size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div class="shop-facts">
        <div class="shop-fact">
          <span>Stock actuel</span>
          <strong>{quantityLabel(product, stock)}</strong>
          <small>{status?.label} · seuil {quantityLabel(product, safetyThreshold(product))}</small>
        </div>
        <div class="shop-fact">
          <span>Consommation</span>
          <strong>{product.consumption} / mois</strong>
          <small>{coverageLabel(shopping, product)} de couverture</small>
        </div>
        <div class="shop-fact">
          <span>Lots suivis</span>
          <strong>{lots.length}</strong>
          <small>{storeCount} enseigne{storeCount > 1 ? "s" : ""} avec un prix</small>
        </div>
        <div class="shop-fact">
          <span>Prix moyen</span>
          <strong>{average === null ? "—" : formatMoney(average, 2)}</strong>
          <small>{stock > 0 ? `par ${product.unit}` : "aucun stock"}</small>
        </div>
      </div>

      <div class="shop-drawer-need">
        <div>
          <p class="eyebrow">Besoin du mois</p>
          <strong>{need > 0 ? quantityLabel(product, need) : "Stock suffisant"}</strong>
          <p>
            {formatQuantity(product.consumption)} conso. + {formatQuantity(safetyThreshold(product))} seuil − {formatQuantity(stock)} en stock
            {#if need === 0} · aucun achat nécessaire{/if}
          </p>
        </div>
        {#if need > 0 && best}
          <span class="shop-need-price">{formatMoney(need * best.unitPrice, 2)}</span>
        {/if}
      </div>

      <section aria-labelledby="shopping-detail-lots-title">
        <div class="shop-drawer-section-head">
          <h3 id="shopping-detail-lots-title">Lots et prix</h3>
          <button class="btn btn--soft btn--sm" type="button" onclick={() => openModal({ type: "shopping-lot", presetProductId: product.id })}>
            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter
          </button>
        </div>
        {#if lots.length === 0}
          <div class="empty-state empty-state--panel">
            <strong>Aucun lot pour ce produit</strong>
            <span>Ajoutez un lot pour lui donner un stock et un prix par enseigne.</span>
          </div>
        {:else}
          <div class="shop-detail-list">
            {#each lots as lot (lot.id)}
              <div class="shop-detail-lot">
                <div class="shop-detail-lot-main">
                  <span class="shop-store" style={`--store:${storeColor(lot.store)}`}>{lot.store}</span>
                  <strong>
                    {quantityLabel(product, lot.quantity)}
                    {#if lot.quantity <= 0}
                      <span class="shop-pill shop-pill--muted">Épuisé</span>
                    {/if}
                  </strong>
                  <small>
                    Acheté le {formatDateLong(lot.purchaseDate)}
                    {#if lot.expiryDate} · DLC {formatDateLong(lot.expiryDate)}{/if}
                  </small>
                </div>
                <div class="shop-detail-lot-side">
                  <strong>{formatMoney(lot.quantity * lot.unitPrice, 2)}</strong>
                  <small>{formatMoney(lot.unitPrice, 2)} / {product.unit}</small>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      <div class="shop-drawer-actions">
        <button class="btn btn--outline btn--block" type="button" onclick={() => openModal({ type: "shopping-product", productId: product.id })}>
          <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />Modifier le produit
        </button>
        <button class="btn btn--primary btn--block" type="button" onclick={() => openModal({ type: "shopping-lot", presetProductId: product.id })}>
          <Plus size={15} strokeWidth={1.8} aria-hidden="true" />Ajouter un lot
        </button>
      </div>
    </div>
  {/if}
</BaseModal>
