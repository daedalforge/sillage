<script lang="ts">
  import {
    Apple,
    ChevronDown,
    ChevronRight,
    Package,
    Plus,
    Search,
    SlidersHorizontal,
    Tag,
  } from "@lucide/svelte";
  import { normalizeText, formatMoney, plural } from "../domain";
  import {
    averageUnitPrice,
    basePriceLabel,
    baseUnitOf,
    coverageLabel,
    formatNeed,
    formatQuantity,
    needOf,
    pluralUnit,
    shoppingCategoryColor,
    shoppingCategoryLabel,
    shoppingStats,
    statusOf,
    stockOf,
  } from "../shopping";
  import { openModal } from "../store.svelte";
  import type { ShoppingCategory, ShoppingState } from "../types";

  type StatusFilter = "all" | "missing" | "rupture" | "ok";

  let { shopping, month }: { shopping: ShoppingState; month: string } = $props();

  let search = $state("");
  let categoryFilter = $state<"all" | ShoppingCategory>("all");
  let statusFilter = $state<StatusFilter>("all");

  const stats = $derived(shoppingStats(shopping, month));
  const filtered = $derived.by(() => {
    const query = normalizeText(search);
    return shopping.products.filter((product) => {
      const status = statusOf(shopping, product, month);
      const matchesQuery =
        !query ||
        normalizeText(product.name).includes(query) ||
        normalizeText(product.description ?? "").includes(query) ||
        normalizeText(shoppingCategoryLabel(shopping, product.category)).includes(query);
      const matchesCategory = categoryFilter === "all" || product.category === categoryFilter;
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "missing" && status.key === "missing") ||
        (statusFilter === "rupture" && status.key === "rupture") ||
        (statusFilter === "ok" && status.key === "ok");
      return matchesQuery && matchesCategory && matchesStatus;
    });
  });
  const filtersActive = $derived(
    Boolean(search.trim()) || categoryFilter !== "all" || statusFilter !== "all"
  );

  function resetFilters(): void {
    search = "";
    categoryFilter = "all";
    statusFilter = "all";
  }
</script>

<div class="shop-panel">
  <div class="stat-strip" aria-label="Statistiques des produits">
    <div class="stat">
      <span>Produits suivis</span>
      <strong>{stats.productCount}</strong>
      <small>{shopping.categoryConfigs.length} {plural(shopping.categoryConfigs.length, "catégorie", "catégories")}</small>
    </div>
    <div class="stat">
      <span>Valeur du stock</span>
      <strong>{formatMoney(stats.stockValue, 2)}</strong>
      <small>au prix des lots</small>
    </div>
    <div class="stat">
      <span>À acheter</span>
      <strong>{stats.toBuyCount}</strong>
      <small>selon les repas prévus</small>
    </div>
    <div class="stat">
      <span>Ruptures</span>
      <strong>{stats.ruptureCount}</strong>
      <small>stock à zéro</small>
    </div>
  </div>

  <section class="panel shop-list-panel" aria-labelledby="shopping-products-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Inventaire</p>
        <h2 class="shop-panel-title" id="shopping-products-title">Tous les produits</h2>
      </div>
      <span class="result-count" aria-live="polite">
        {#if filtersActive}
          {filtered.length} {plural(filtered.length, "produit", "produits")} sur {shopping.products.length}
        {:else}
          {shopping.products.length} {plural(shopping.products.length, "produit", "produits")}
        {/if}
      </span>
    </div>

    <div class="toolbar shop-toolbar">
      <label class="search-box">
        <span class="sr-only">Rechercher un produit</span>
        <Search size={15} strokeWidth={1.75} aria-hidden="true" />
        <input type="search" placeholder="Rechercher un produit…" autocomplete="off" bind:value={search} />
      </label>
      <label class="select-box">
        <span class="sr-only">Filtrer par catégorie</span>
        <Tag size={15} strokeWidth={1.75} aria-hidden="true" />
        <select bind:value={categoryFilter}>
          <option value="all">Toutes les catégories</option>
          {#each shopping.categoryConfigs as category (category.id)}
            <option value={category.id}>{category.name}</option>
          {/each}
        </select>
        <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
      </label>
      <label class="select-box">
        <span class="sr-only">Filtrer par statut</span>
        <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
        <select bind:value={statusFilter}>
          <option value="all">Tous les statuts</option>
          <option value="missing">À acheter</option>
          <option value="rupture">Ruptures</option>
          <option value="ok">Stock suffisant</option>
        </select>
        <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
      </label>
      <button
        class="btn btn--outline btn--sm"
        type="button"
        onclick={() => openModal({ type: "shopping-categories" })}
      >
        <Tag size={14} strokeWidth={1.75} aria-hidden="true" />Gérer les catégories
      </button>
    </div>

    {#if filtered.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Package size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>{filtersActive ? "Aucun produit ne correspond" : "Aucun produit pour l’instant"}</strong>
        <span>
          {filtersActive
            ? "Modifiez la recherche ou les filtres pour retrouver vos produits."
            : "Ajoutez votre premier produit pour commencer le suivi du stock."}
        </span>
        {#if filtersActive}
          <button class="btn btn--outline btn--sm" type="button" onclick={resetFilters}>
            Réinitialiser les filtres
          </button>
        {:else}
          <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-product" })}>
            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un produit
          </button>
        {/if}
      </div>
    {:else}
      <div class="table-wrap shop-table-wrap">
        <table class="shop-table shop-products-table">
          <thead>
            <tr>
              <th scope="col">Produit</th>
              <th scope="col" class="num">Stock</th>
              <th scope="col" class="num">Couverture</th>
              <th scope="col" class="num">Prix moyen</th>
              <th scope="col" class="num">Besoin par mois</th>
              <th scope="col" class="num">Besoin</th>
              <th scope="col">Statut</th>
              <th scope="col"><span class="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {#each filtered as product (product.id)}
              {@const stock = stockOf(shopping, product.id)}
              {@const average = averageUnitPrice(shopping, product.id)}
              {@const baseUnit = baseUnitOf(shopping, product.id)}
              {@const status = statusOf(shopping, product, month)}
              {@const need = needOf(shopping, product, month)}
              {@const lots = shopping.lots.filter((lot) => lot.productId === product.id).length}
              {@const color = shoppingCategoryColor(shopping, product.category)}
              <tr>
                <td>
                  <div class="shop-product">
                    <span class="shop-product-mark" style={`color:${color};background:${color}1f`} aria-hidden="true">
                      {product.name.charAt(0).toUpperCase()}
                    </span>
                    <div class="shop-product-copy">
                      <strong class="shop-product-name">
                        <span>{product.name}</span>
                        {#if product.nutritionId != null}
                          <span
                            class="shop-nutrition-mark"
                            role="img"
                            aria-label="Valeurs nutritionnelles associées"
                            title="Valeurs nutritionnelles associées"
                          >
                            <Apple size={11} strokeWidth={1.9} aria-hidden="true" />
                          </span>
                        {/if}
                      </strong>
                      <small>
                        <i class="shop-cat-dot" style={`--cat:${color}`}></i>
                        {shoppingCategoryLabel(shopping, product.category)} · {lots} {plural(lots, "lot", "lots")}
                      </small>
                    </div>
                  </div>
                </td>
                <td class="num">
                  <div class="shop-stock">
                    <strong>{formatQuantity(stock)}</strong>
                    <span>{pluralUnit(baseUnit, stock)}</span>
                  </div>
                </td>
                <td class="num">
                  <span class="shop-cell-muted">{coverageLabel(shopping, product, month)}</span>
                </td>
                <td class="num">
                  {#if average === null}
                    <span class="shop-cell-muted">—</span>
                  {:else}
                    <span class="shop-unit-price">
                      {basePriceLabel(average, baseUnit)}
                    </span>
                  {/if}
                </td>
                <td class="num">
                  {#if average === null || need <= 0}
                    <span class="shop-cell-muted">—</span>
                  {:else}
                    <span class="shop-unit-price">{formatMoney(average * need, 2)}</span>
                  {/if}
                </td>
                <td class="num">
                  <div class="shop-stock">
                    <strong>{need > 0 ? formatNeed(need) : "—"}</strong>
                    <span>{need > 0 ? pluralUnit(baseUnit, need) : ""}</span>
                  </div>
                </td>
                <td>
                  <span class={`shop-pill shop-pill--${status.key}`}>{status.label}</span>
                </td>
                <td>
                  <button
                    class="link-button"
                    type="button"
                    aria-label={`Voir le détail de ${product.name}`}
                    onclick={() => openModal({ type: "shopping-product-detail", productId: product.id })}
                  >
                    Détail <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
