<script lang="ts">
  import { Eraser, PackageMinus, Pencil, Plus, SlidersHorizontal, Trash, X } from "@lucide/svelte";
  import { formatDateLong, formatMoney, formatNumber, formatPreciseMoney } from "../domain";
  import { nutritionEntry, productMacros } from "../nutrition";
  import type { NutritionEntry } from "../types";
  import {
    averageUnitPrice,
    basePriceLabel,
    baseUnitOf,
    coverageLabel,
    formatQuantity,
    isRecipeCategory,
    lotContent,
    lotPackLabel,
    monthMenuDemand,
    needOf,
    quantityLabel,
    recommendation,
    shoppingCategoryLabel,
    statusOf,
    stockOf,
    storeColor,
    wasteStockLot,
    zeroStock,
  } from "../shopping";
  import { app, closeModal, openModal, requestConfirm, showToast, updateShopping } from "../store.svelte";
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
          .sort(
            (left, right) =>
              left.unitPrice / lotContent(left) - right.unitPrice / lotContent(right) ||
              left.store.localeCompare(right.store, "fr")
          )
      : []
  );
  const baseUnit = $derived(product ? baseUnitOf(shopping, product.id) : "unité");
  const referenceLot = $derived(lots[0]);
  const stock = $derived(product ? stockOf(shopping, product.id) : 0);
  const month = $derived(app.month);
  const need = $derived(product ? needOf(shopping, product, month) : 0);
  const status = $derived(product ? statusOf(shopping, product, month) : null);
  const monthlyDemand = $derived(
    product ? monthMenuDemand(shopping, month).get(product.id) ?? 0 : 0
  );
  const average = $derived(product ? averageUnitPrice(shopping, product.id) : null);
  const best = $derived(product ? recommendation(shopping, product.id) : null);
  const nutrition = $derived(
    product ? nutritionEntry(data.nutrition, product.nutritionId) : undefined
  );
  const perUnit = $derived(
    nutrition && referenceLot
      ? productMacros(nutrition, referenceLot.netQuantity, referenceLot.netUnit)
      : null
  );
  const nutritionRows = $derived(nutrition ? nutritionDetailRows(nutrition) : []);
  const categoryLabel = $derived(product ? shoppingCategoryLabel(shopping, product.category) : "");
  const storeCount = $derived(new Set(lots.map((lot) => lot.store)).size);

  function nutritionDetailRows(entry: NutritionEntry): Array<{ label: string; value: string }> {
    const format = (value: number | null, unit: string, decimals: number) =>
      value === null ? "—" : `${formatNumber(value, decimals)} ${unit}`;
    return [
      { label: "Eau", value: format(entry.waterG, "g", 1) },
      { label: "Sucres", value: format(entry.sugarsG, "g", 1) },
      { label: "Fibres", value: format(entry.fiberG, "g", 1) },
      { label: "Sel", value: format(entry.saltG, "g", 2) },
      { label: "Sodium", value: format(entry.sodiumMg, "mg", 0) },
      { label: "Calcium", value: format(entry.calciumMg, "mg", 0) },
      { label: "Fer", value: format(entry.ironMg, "mg", 2) },
      { label: "Magnésium", value: format(entry.magnesiumMg, "mg", 0) },
      { label: "Potassium", value: format(entry.potassiumMg, "mg", 0) },
      { label: "Vitamine C", value: format(entry.vitaminCMg, "mg", 1) },
      { label: "Vitamine E", value: format(entry.vitaminEMg, "mg", 2) },
      { label: "Vitamine D", value: format(entry.vitaminDUg, "µg", 1) },
    ];
  }

  async function setZero(): Promise<void> {
    if (!product) return;
    if (
      !(await requestConfirm({
        title: `Mettre le stock de ${product.name} à zéro ?`,
        message: "Un événement tracé sera ajouté dans le journal de stock.",
        confirmLabel: "Mettre à zéro",
        tone: "danger",
      }))
    ) {
      return;
    }
    let failure = "";
    const ok = await updateShopping((next) => {
      const result = zeroStock(next, product.id, { date: app.data!.today });
      if (!result.ok) failure = result.error ?? "Le stock n’a pas pu être mis à zéro.";
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast("Stock mis à zéro.");
  }

  async function waste(lotId: number): Promise<void> {
    if (!product) return;
    if (
      !(await requestConfirm({
        title: `Jeter le lot de ${product.name} ?`,
        message: "Tout le stock restant de ce lot sera sorti et tracé dans le journal.",
        confirmLabel: "Jeter le lot",
        tone: "danger",
      }))
    ) {
      return;
    }
    let failure = "";
    const ok = await updateShopping((next) => {
      const result = wasteStockLot(next, lotId, { date: app.data!.today });
      if (!result.ok) failure = result.error ?? "Le lot n’a pas pu être jeté.";
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast("Lot jeté.");
  }
</script>

<BaseModal labelId="shopping-product-detail-title">
  {#if product}
    <div class="shop-drawer-body">
      <header class="shop-drawer-head">
        <div>
          <p class="eyebrow">Produit · {categoryLabel}</p>
          <h2 id="shopping-product-detail-title">{product.name}</h2>
          {#if product.description}
            <p class="shop-panel-sub">{product.description}</p>
          {/if}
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
          <strong>{quantityLabel(baseUnit, stock)}</strong>
          <small>{status?.label}</small>
        </div>
        <div class="shop-fact">
          <span>Besoin prévisionnel</span>
          <strong>{monthlyDemand > 0 ? quantityLabel(baseUnit, monthlyDemand) : "—"}</strong>
          <small>{coverageLabel(shopping, product, month)} de couverture</small>
        </div>
        <div class="shop-fact">
          <span>Lots suivis</span>
          <strong>{lots.length}</strong>
          <small>{storeCount} enseigne{storeCount > 1 ? "s" : ""} avec un prix</small>
        </div>
        <div class="shop-fact">
          <span>Prix moyen</span>
          <strong>{average === null ? "—" : basePriceLabel(average, baseUnit)}</strong>
          <small>{stock > 0 ? "prix rapporté à l’unité de base" : "aucun stock"}</small>
        </div>
      </div>

      <div class="shop-drawer-need">
        <div>
          <p class="eyebrow">Besoin du mois</p>
          <strong>{need > 0 ? quantityLabel(baseUnit, need) : "Stock suffisant"}</strong>
          <p>
            {formatQuantity(monthlyDemand)} d’ingrédients prévus − {formatQuantity(stock)} en stock
            {#if need === 0} · aucun achat nécessaire{/if}
          </p>
        </div>
        {#if need > 0 && best}
          <span class="shop-need-price">{formatMoney(need * best.unitPrice, 2)}</span>
        {/if}
      </div>

      {#if isRecipeCategory(shopping, product.category)}
        <section aria-labelledby="shopping-detail-nutrition-title">
          <div class="shop-drawer-section-head">
            <h3 id="shopping-detail-nutrition-title">Valeurs nutritionnelles</h3>
            <button
              class="btn btn--soft btn--sm"
              type="button"
              onclick={() => openModal({ type: "shopping-product", productId: product.id })}
            >
              Modifier
            </button>
          </div>
          {#if nutrition}
            {#if perUnit}
              <div class="shop-facts">
                <div class="shop-fact">
                  <span>Énergie</span>
                  <strong>{formatNumber(perUnit.macros.energyKcal, 0)} kcal</strong>
                  <small>par {referenceLot ? lotPackLabel(referenceLot) : baseUnit}</small>
                </div>
                <div class="shop-fact">
                  <span>Protéines</span>
                  <strong>{formatNumber(perUnit.macros.proteinG, 1)} g</strong>
                  <small>par {referenceLot ? lotPackLabel(referenceLot) : baseUnit}</small>
                </div>
                <div class="shop-fact">
                  <span>Glucides</span>
                  <strong>{formatNumber(perUnit.macros.carbohydrateG, 1)} g</strong>
                  <small>par {referenceLot ? lotPackLabel(referenceLot) : baseUnit}</small>
                </div>
                <div class="shop-fact">
                  <span>Lipides</span>
                  <strong>{formatNumber(perUnit.macros.fatG, 1)} g</strong>
                  <small>par {referenceLot ? lotPackLabel(referenceLot) : baseUnit}</small>
                </div>
              </div>
            {:else}
              <p class="shop-panel-sub">
                Ajoutez un lot avec sa contenance nette pour calculer les valeurs
                nutritionnelles par conditionnement.
              </p>
            {/if}
            <div class="shop-nutrition-details">
              <p class="shop-nutrition-details-title">
                Autres valeurs
                <span>pour 100 {nutrition.basis === "ml" ? "ml" : "g"}</span>
              </p>
              <dl class="shop-nutrition-grid">
                {#each nutritionRows as row (row.label)}
                  <div class="shop-nutrition-item">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                {/each}
              </dl>
            </div>
            <p class="shop-panel-sub">
              {nutrition.name} · {nutrition.source === "ciqual" ? "CIQUAL" : "OpenFoodFacts"}
              {#if perUnit?.approximate} · conversion volume/poids approximée{/if}
            </p>
          {:else}
            <p class="shop-panel-sub">
              Aucune valeur nutritionnelle n’est associée à ce produit. Utilisez « Modifier »
              pour en choisir une.
            </p>
          {/if}
        </section>
      {/if}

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
                    {quantityLabel(lot.unit, lot.quantity, lot.unitPlural)}
                    {#if lot.quantity <= 0}
                      <span class="shop-pill shop-pill--muted">Épuisé</span>
                    {/if}
                  </strong>
                  <small>
                    {#if lot.brand}{lot.brand} · {/if}{lotPackLabel(lot)} ·
                    Acheté le {formatDateLong(lot.purchaseDate)}
                    {#if lot.expiryDate} · DLC {formatDateLong(lot.expiryDate)}{/if}
                  </small>
                </div>
                <div class="shop-detail-lot-side">
                  <strong>{formatMoney(lot.quantity * lot.unitPrice, 2)}</strong>
                  <small>{formatPreciseMoney(lot.unitPrice)} / {lot.unit}</small>
                  {#if lot.quantity > 0}
                    <span class="shop-detail-lot-actions">
                      <button
                        class="icon-button icon-button--tiny"
                        type="button"
                        aria-label={`Jeter le lot de ${product.name} chez ${lot.store}`}
                        onclick={() => void waste(lot.id)}
                      >
                        <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </span>
                  {/if}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      <div class="shop-drawer-actions">
        <button
          class="btn btn--outline btn--block"
          type="button"
          onclick={() => openModal({ type: "shopping-stock", productId: product.id, mode: "consume" })}
        >
          <PackageMinus size={15} strokeWidth={1.75} aria-hidden="true" />Consommer
        </button>
        <button
          class="btn btn--outline btn--block"
          type="button"
          onclick={() => openModal({ type: "shopping-stock", productId: product.id, mode: "inventory" })}
        >
          <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />Inventaire
        </button>
        <button
          class="btn btn--outline btn--block"
          type="button"
          disabled={app.saving || stock <= 0}
          onclick={() => void setZero()}
        >
          <Eraser size={15} strokeWidth={1.75} aria-hidden="true" />Mettre le stock à zéro
        </button>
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
