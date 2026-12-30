<script lang="ts">
  import {
    ChevronDown,
    Package,
    Pencil,
    Scale,
    Search,
    Store,
    Trash,
  } from "@lucide/svelte";
  import {
    formatDateShort,
    formatMoney,
    formatPreciseMoney,
    formatPercent,
    normalizeText,
    plural,
  } from "../domain";
  import {
    basePriceLabel,
    formatQuantity,
    lotBaseQuantity,
    lotBaseUnit,
    lotHasDistinctPack,
    lotPackLabel,
    lotPortionPrice,
    lotPortionQuantity,
    lotPricePerBase,
    lotRemainingPortions,
    pluralUnit,
    quantityLabel,
    shoppingCategoryColor,
    shoppingCategoryLabel,
    storeColor,
    storePrices,
    wasteStockLot,
  } from "../shopping";
  import { app, openModal, requestConfirm, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingLot, ShoppingState } from "../types";

  let { shopping }: { shopping: ShoppingState } = $props();

  let search = $state("");
  let storeFilter = $state("all");
  let showEmptyLots = $state(false);

  const knownStores = $derived.by(() => {
    const stores = new Set(["E.Leclerc", "Carrefour Market", "Monoprix", "Biocoop"]);
    for (const lot of shopping.lots) stores.add(lot.store);
    return [...stores].sort((left, right) => left.localeCompare(right, "fr"));
  });
  const stockValue = $derived(
    shopping.lots.reduce((total, lot) => total + lot.quantity * lot.unitPrice, 0)
  );
  const emptyLots = $derived(shopping.lots.filter((lot) => lot.quantity <= 0).length);
  const activeLots = $derived(shopping.lots.length - emptyLots);
  const filtered = $derived.by(() => {
    const query = normalizeText(search);
    return shopping.lots
      .filter((lot) => {
        const product = shopping.products.find((item) => item.id === lot.productId);
        if (!product) return false;
        const matchesQuery =
          !query ||
          normalizeText(product.name).includes(query) ||
          normalizeText(product.description ?? "").includes(query) ||
          normalizeText(lot.store).includes(query) ||
          normalizeText(lot.brand ?? "").includes(query) ||
          normalizeText(shoppingCategoryLabel(shopping, product.category)).includes(query);
        const matchesStore = storeFilter === "all" || lot.store === storeFilter;
        const matchesEmpty = showEmptyLots || lot.quantity > 0;
        return matchesQuery && matchesStore && matchesEmpty;
      })
      .slice()
      .sort((left, right) => {
        const leftProduct = shopping.products.find((item) => item.id === left.productId);
        const rightProduct = shopping.products.find((item) => item.id === right.productId);
        const leftActive = left.quantity > 0 ? 0 : 1;
        const rightActive = right.quantity > 0 ? 0 : 1;
        return (
          (leftProduct?.name ?? "").localeCompare(rightProduct?.name ?? "", "fr") ||
          leftActive - rightActive ||
          lotPricePerBase(left) - lotPricePerBase(right) ||
          left.store.localeCompare(right.store, "fr")
        );
      });
  });
  const filtersActive = $derived(Boolean(search.trim()) || storeFilter !== "all");
  const comparisons = $derived(
    shopping.products
      .map((product) => {
        const prices = storePrices(shopping, product.id);
        if (prices.length === 0) return null;
        const best = prices[0];
        const highest = prices[prices.length - 1];
        return {
          product,
          best,
          highest,
          spread: highest.unitPrice - best.unitPrice,
          share:
            highest.unitPrice > 0
              ? ((highest.unitPrice - best.unitPrice) / highest.unitPrice) * 100
              : 0,
          multiple: prices.length > 1,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort(
        (left, right) =>
          right.spread - left.spread || left.product.name.localeCompare(right.product.name, "fr")
      )
  );

  function lotProduct(lot: ShoppingLot) {
    return shopping.products.find((item) => item.id === lot.productId);
  }

  function resetFilters(): void {
    search = "";
    storeFilter = "all";
    showEmptyLots = false;
  }

  async function wasteLot(lot: ShoppingLot): Promise<void> {
    const product = lotProduct(lot);
    if (!product) return;
    if (
      !(await requestConfirm({
        title: `Jeter le lot de ${product.name} ?`,
        message: `Tout le stock restant acheté chez ${lot.store} sera sorti et tracé dans le journal.`,
        confirmLabel: "Jeter le lot",
        tone: "danger",
      }))
    ) {
      return;
    }
    let failure = "";
    const ok = await updateShopping(
      (next) => {
        const result = wasteStockLot(next, lot.id, { date: app.data!.today });
        if (!result.ok) failure = result.error ?? "Le lot n’a pas pu être jeté.";
      }
    );
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast("Lot jeté.");
  }
</script>

<div class="shop-panel">
  <div class="stat-strip" aria-label="Statistiques des lots">
    <div class="stat">
      <span>Lots suivis</span>
      <strong>{shopping.lots.length}</strong>
      <small>toutes enseignes</small>
    </div>
    <div class="stat">
      <span>Enseignes</span>
      <strong>{new Set(shopping.lots.map((lot) => lot.store)).size}</strong>
      <small>prix comparés</small>
    </div>
    <div class="stat">
      <span>Valeur du stock</span>
      <strong>{formatMoney(stockValue, 2)}</strong>
      <small>quantité × prix unitaire</small>
    </div>
    <div class="stat">
      <span>Lots épuisés</span>
      <strong>{emptyLots}</strong>
      <small>à réapprovisionner</small>
    </div>
  </div>

  <section class="panel shop-list-panel" aria-labelledby="shopping-lots-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Prix d’achat</p>
        <h2 class="shop-panel-title" id="shopping-lots-title">Lots par enseigne</h2>
      </div>
      <span class="result-count" aria-live="polite">
        {#if filtersActive}
          {filtered.length} {plural(filtered.length, "lot affiché", "lots affichés")} sur {shopping.lots.length}
        {:else if showEmptyLots}
          {shopping.lots.length} {plural(shopping.lots.length, "lot", "lots")}
        {:else}
          {activeLots} {plural(activeLots, "lot actif", "lots actifs")} sur {shopping.lots.length}
        {/if}
      </span>
    </div>

    <div class="toolbar shop-toolbar">
      <label class="search-box">
        <span class="sr-only">Rechercher un lot</span>
        <Search size={15} strokeWidth={1.75} aria-hidden="true" />
        <input type="search" placeholder="Rechercher un produit ou une enseigne…" autocomplete="off" bind:value={search} />
      </label>
      <label class="select-box">
        <span class="sr-only">Filtrer par enseigne</span>
        <Store size={15} strokeWidth={1.75} aria-hidden="true" />
        <select bind:value={storeFilter}>
          <option value="all">Toutes les enseignes</option>
          {#each knownStores as item (item)}
            <option value={item}>{item}</option>
          {/each}
        </select>
        <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
      </label>
      <label class="shop-check">
        <input type="checkbox" bind:checked={showEmptyLots} />
        <span>Afficher les lots épuisés</span>
      </label>
    </div>

    {#if filtered.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Package size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>{filtersActive ? "Aucun lot ne correspond" : "Aucun lot enregistré"}</strong>
        <span>
          {filtersActive
            ? "Modifiez la recherche ou l’enseigne sélectionnée."
            : "Ajoutez un lot pour enregistrer une quantité et un prix d’achat."}
        </span>
        {#if filtersActive}
          <button class="btn btn--outline btn--sm" type="button" onclick={resetFilters}>
            Réinitialiser les filtres
          </button>
        {:else}
          <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-lot" })}>
            Ajouter un lot
          </button>
        {/if}
      </div>
    {:else}
      <div class="table-wrap shop-table-wrap">
        <table class="shop-table shop-lots-table">
          <thead>
            <tr>
              <th scope="col">Enseigne</th>
              <th scope="col">Produit</th>
              <th scope="col" class="num">Quantité</th>
              <th scope="col" class="num">Prix unitaire</th>
              <th scope="col" class="num">Total</th>
              <th scope="col">Date</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each filtered as lot (lot.id)}
              {const product = $derived(lotProduct(lot))}
              {#if product}
                {const color = $derived(shoppingCategoryColor(shopping, product.category))}
                {const distinctPack = $derived(lotHasDistinctPack(lot))}
                {const baseQty = $derived(lotBaseQuantity(lot))}
                {const baseUnit = $derived(lotBaseUnit(lot))}
                {const portionQty = $derived(lotPortionQuantity(lot))}
                {const remainingPortions = $derived(lotRemainingPortions(lot))}
                {const portionPrice = $derived(lotPortionPrice(lot))}
                <tr>
                  <td>
                    <span class="shop-store" style={`--store:${storeColor(lot.store)}`}>{lot.store}</span>
                  </td>
                  <td>
                    <div class="shop-product-copy">
                      <strong>{product.name}</strong>
                      <small>
                        <i class="shop-cat-dot" style={`--cat:${color}`}></i>
                        {shoppingCategoryLabel(shopping, product.category)}
                        {#if lot.brand} · {lot.brand}{/if}
                        {#if distinctPack} · {lotPackLabel(lot)}{/if}
                        {#if portionQty !== null}
                          {" "}· 1 portion = {quantityLabel(baseUnit, portionQty)}
                        {/if}
                      </small>
                    </div>
                  </td>
                  <td class="num">
                    <span class="shop-unit-price">
                      {formatQuantity(distinctPack ? lot.quantity : baseQty)}
                      <small>
                        {#if lot.quantity <= 0}
                          épuisé
                        {:else}
                          {distinctPack
                            ? pluralUnit(lot.unit, lot.quantity, lot.unitPlural)
                            : pluralUnit(baseUnit, baseQty)}{#if remainingPortions !== null}
                            {" "}· {formatQuantity(remainingPortions)} {plural(remainingPortions, "portion", "portions")}
                          {/if}
                        {/if}
                      </small>
                    </span>
                  </td>
                  <td class="num">
                    <span class="shop-unit-price">
                      {#if distinctPack}
                        {formatPreciseMoney(lot.unitPrice)}
                        <small>
                          / {lot.unit} · {basePriceLabel(lotPricePerBase(lot), baseUnit)}{#if portionPrice !== null}
                            {" "}· {formatMoney(portionPrice, 2)} / portion
                          {/if}
                        </small>
                      {:else}
                        {basePriceLabel(lotPricePerBase(lot), baseUnit)}
                        {#if portionPrice !== null}
                          <small>{formatMoney(portionPrice, 2)} / portion</small>
                        {/if}
                      {/if}
                    </span>
                  </td>
                  <td class="num">
                    <span class="shop-unit-price">{formatMoney(lot.quantity * lot.unitPrice, 2)}</span>
                  </td>
                  <td>
                    <span class="shop-date">
                      {formatDateShort(lot.purchaseDate)}
                      {#if lot.expiryDate}
                        <small>DLC {formatDateShort(lot.expiryDate)}</small>
                      {/if}
                    </span>
                  </td>
                  <td>
                    <span class="shop-lot-actions">
                      <button
                        class="icon-button icon-button--tiny"
                        type="button"
                        aria-label={`Modifier le lot de ${product.name} chez ${lot.store}`}
                        onclick={() => openModal({ type: "shopping-lot", lotId: lot.id })}
                      >
                        <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      <button
                        class="icon-button icon-button--tiny"
                        type="button"
                        aria-label={`Jeter le lot de ${product.name} chez ${lot.store}`}
                        disabled={lot.quantity <= 0}
                        onclick={() => void wasteLot(lot)}
                      >
                        <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </span>
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>

  <section class="panel shop-list-panel" aria-labelledby="shopping-comparator-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Comparateur</p>
        <h2 class="shop-panel-title" id="shopping-comparator-title">Où acheter au meilleur prix</h2>
        <p class="shop-panel-sub">Le prix le plus bas connu est retenu pour calculer le plan du mois.</p>
      </div>
    </div>

    {#if comparisons.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Scale size={17} strokeWidth={1.8} aria-hidden="true" /></span>
        <strong>Aucun prix à comparer</strong>
        <span>Ajoutez des lots chez plusieurs enseignes pour voir les écarts.</span>
      </div>
    {:else}
      <div class="table-wrap shop-table-wrap">
        <table class="shop-table shop-compare-table">
          <thead>
            <tr>
              <th scope="col">Produit</th>
              <th scope="col">Meilleur choix</th>
              <th scope="col">Prix le plus haut</th>
              <th scope="col" class="num">Écart</th>
            </tr>
          </thead>
          <tbody>
            {#each comparisons as item (item.product.id)}
              {const color = $derived(shoppingCategoryColor(shopping, item.product.category))}
              <tr>
                <td>
                  <div class="shop-product">
                    <span class="shop-product-mark" style={`color:${color};background:${color}1f`} aria-hidden="true">
                      {item.product.name.charAt(0).toUpperCase()}
                    </span>
                    <div class="shop-product-copy">
                      <strong>{item.product.name}</strong>
                      <small>
                        <i class="shop-cat-dot" style={`--cat:${color}`}></i>
                        {shoppingCategoryLabel(shopping, item.product.category)}
                      </small>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="shop-compare-best">
                    <span class="shop-store" style={`--store:${storeColor(item.best.store)}`}>{item.best.store}</span>
                    <strong>{basePriceLabel(item.best.unitPrice, item.best.netUnit)}</strong>
                  </div>
                </td>
                <td>
                  {#if item.multiple}
                    <div class="shop-compare-best">
                      <span class="shop-store" style={`--store:${storeColor(item.highest.store)}`}>{item.highest.store}</span>
                      <strong>{basePriceLabel(item.highest.unitPrice, item.highest.netUnit)}</strong>
                    </div>
                  {:else}
                    <span class="shop-cell-muted">Un seul prix connu</span>
                  {/if}
                </td>
                <td class="num">
                  {#if item.spread > 0}
                    <span class="shop-spread">
                      {basePriceLabel(item.spread, item.best.netUnit)}
                      <small>{formatPercent(item.share)} du plus cher</small>
                    </span>
                  {:else}
                    <span class="shop-cell-muted">—</span>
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
