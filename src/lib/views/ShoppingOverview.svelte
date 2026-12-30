<script lang="ts">
  import { ArrowRight, CircleCheck } from "@lucide/svelte";
  import { formatMoney, formatMonthLong, formatPercent } from "../domain";
  import {
    getMenuSummary,
    getPlanSummary,
    groupPlanRowsByStore,
    quantityLabel,
    shoppingCategoryColor,
    shoppingCategoryLabel,
    shoppingStats,
    statusOf,
    stockValueOf,
    storeColor,
  } from "../shopping";
  import type { ShoppingState } from "../types";

  type ShoppingTab = "menus" | "plan";

  let {
    shopping,
    month,
    weekStart,
    onTab,
  }: {
    shopping: ShoppingState;
    month: string;
    weekStart: string;
    onTab: (tab: ShoppingTab) => void;
  } = $props();

  const summary = $derived(getPlanSummary(shopping, month));
  const menu = $derived(getMenuSummary(shopping, weekStart));
  const stats = $derived(shoppingStats(shopping, month));
  const groups = $derived(groupPlanRowsByStore(summary.rows));
  const overBudget = $derived(summary.total > summary.budget);
  const ratio = $derived(Math.min(100, Math.max(0, summary.ratio)));
  const monthName = $derived(formatMonthLong(month));
  const statusOrder = { rupture: 0, missing: 1, ok: 2 };
  const priority = $derived(
    summary.rows
      .slice()
      .sort((left, right) => {
        const leftStatus = statusOf(shopping, left.product, month).key;
        const rightStatus = statusOf(shopping, right.product, month).key;
        return statusOrder[leftStatus] - statusOrder[rightStatus] || right.cost - left.cost;
      })
      .slice(0, 5)
  );
  const categories = $derived.by(() => {
    const ids = new Set([
      ...shopping.categoryConfigs.map((config) => config.id),
      ...shopping.products.map((product) => product.category),
    ]);
    return [...ids]
      .map((category) => {
        const config = shopping.categoryConfigs.find((item) => item.id === category);
        const products = shopping.products.filter((product) => product.category === category);
        const value = products.reduce((total, product) => total + stockValueOf(shopping, product.id), 0);
        return {
          category,
          label: config?.name ?? shoppingCategoryLabel(shopping, category),
          color: config?.color ?? shoppingCategoryColor(shopping, category),
          count: products.length,
          value,
          share: stats.stockValue > 0 ? (value / stats.stockValue) * 100 : 0,
        };
      })
      .filter((category) => category.count > 0);
  });
</script>

<div class="shop-overview-grid">
  <div class="shop-stack">
    <section class="panel panel--dark shop-hero" aria-labelledby="shopping-plan-title">
      <div class="shop-hero-top">
        <div class="shop-hero-copy">
          <p class="eyebrow eyebrow--light">Courses de {monthName.toLowerCase()}</p>
          <h2 class="shop-panel-title" id="shopping-plan-title">Plan du mois</h2>
        </div>
        <div class="shop-hero-budget">
          Budget courses
          <strong>{formatMoney(summary.budget, 2)}</strong>
        </div>
      </div>
      <p class="shop-hero-figure">{formatMoney(summary.total, 2)}</p>
      <p class="shop-hero-note">
        {#if overBudget}
          Dépassement de {formatMoney(Math.abs(summary.remaining), 2)} sur le budget prévu.
        {:else}
          Il reste {formatMoney(summary.remaining, 2)} sur {formatMoney(summary.budget, 2)} prévus.
        {/if}
      </p>
      <div
        class={["shop-hero-meter", overBudget && "is-over"]}
        role="progressbar"
        aria-label="Budget courses consommé"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(ratio)}
      >
        <span style={`width:${ratio}%`}></span>
      </div>
      <div class="shop-hero-stats">
        <div class="shop-hero-stat"><span>Valeur du stock</span><strong>{formatMoney(stats.stockValue, 2)}</strong></div>
        <div class="shop-hero-stat"><span>Produits suivis</span><strong>{stats.productCount}</strong></div>
        <div class="shop-hero-stat"><span>Repas restants</span><strong>{menu.remainingCount}</strong></div>
        <div class="shop-hero-stat"><span>À acheter</span><strong>{summary.rows.length}</strong></div>
      </div>

      {#if groups.length > 0}
        <div class="shop-split">
          <div class="shop-split-head">
            <span>Répartition par enseigne</span>
            <strong>{formatMoney(groups.reduce((total, group) => total + group.total, 0), 2)}</strong>
          </div>
          <div class="shop-split-bar" role="img" aria-label="Répartition du montant prévu par enseigne">
            {#each groups as group (group.store)}
              <span
                style={`width:${summary.total > 0 ? (group.total / summary.total) * 100 : 0}%;background:${storeColor(group.store)}`}
              ></span>
            {/each}
          </div>
          <div class="shop-split-legend">
            {#each groups as group (group.store)}
              <span><i style={`background:${storeColor(group.store)}`}></i>{group.store} · {formatMoney(group.total, 2)}</span>
            {/each}
          </div>
        </div>
      {:else}
        <div class="shop-split">
          <div class="shop-split-head">
            <span>Répartition par enseigne</span>
            <strong>{formatMoney(0, 2)}</strong>
          </div>
          <p class="shop-plan-note" style="color:var(--on-dark-muted)">Aucun achat chiffré pour le moment.</p>
        </div>
      {/if}

      <div class="shop-hero-links">
        <button class="shop-hero-link" type="button" onclick={() => onTab("plan")}>
          Voir la liste de courses <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button class="shop-hero-link" type="button" onclick={() => onTab("menus")}>
          Voir les menus <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </section>

    <section class="panel shop-card" aria-labelledby="shopping-stock-category-title">
      <div class="shop-panel-head">
        <div>
          <p class="eyebrow">Stock actuel</p>
          <h2 class="shop-panel-title" id="shopping-stock-category-title">Par catégorie</h2>
        </div>
        <span class="status status--good">{formatMoney(stats.stockValue, 2)}</span>
      </div>
      {#if categories.length > 0}
        <div class="shop-categories">
          {#each categories as category (category.category)}
            <div class="shop-category-row">
              <div class="shop-category-head">
                <span class="shop-category-name">
                  <i class="shop-cat-dot" style={`--cat:${category.color}`}></i>{category.label}
                </span>
                <span class="shop-category-value">
                  {formatMoney(category.value, 2)}<span>{formatPercent(category.share)}</span>
                </span>
              </div>
              <div class="shop-category-bar">
                <span style={`width:${category.share}%;background:${category.color}`}></span>
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <strong>Aucun stock enregistré</strong>
          <span>Ajoutez un lot pour voir la valeur de votre stock.</span>
        </div>
      {/if}
    </section>
  </div>

  <div class="shop-stack">
    <section class="panel shop-card" aria-labelledby="shopping-priority-title">
      <div class="shop-panel-head">
        <div>
          <p class="eyebrow">Urgences</p>
          <h2 class="shop-panel-title" id="shopping-priority-title">À acheter en priorité</h2>
        </div>
        <button class="link-button" type="button" onclick={() => onTab("plan")}>
          Tout voir <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {#if priority.length > 0}
        <ul class="shop-priority-list">
          {#each priority as row (row.product.id)}
            {const status = $derived(statusOf(shopping, row.product, month))}
            {const color = $derived(shoppingCategoryColor(shopping, row.product.category))}
            <li class="shop-priority-item">
              <span class="shop-product-mark" style={`color:${color};background:${color}1f`} aria-hidden="true">
                {row.product.name.charAt(0).toUpperCase()}
              </span>
              <div>
                <span class="shop-priority-name">{row.product.name}</span>
                <span class="shop-priority-meta">
                  <span class={`shop-pill shop-pill--${status.key}`}>{status.label}</span>
                  {#if row.unitPrice === null}
                    Prix à renseigner
                  {:else}
                    {quantityLabel(row.unit, row.quantity)} · {row.store}
                  {/if}
                </span>
              </div>
              <span class="shop-priority-cost">
                {row.unitPrice === null ? "—" : formatMoney(row.cost, 2)}
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Rien d’urgent à acheter</strong>
          <span>Le stock couvre les ingrédients des repas prévus.</span>
        </div>
      {/if}
    </section>

    <section class="panel shop-method" aria-labelledby="shopping-method-title">
      <p class="eyebrow">Fonctionnement</p>
      <h2 class="shop-panel-title" id="shopping-method-title">Comment Sillage calcule vos besoins</h2>
      <ul class="shop-method-list">
        <li>
          <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Le stock additionne les quantités de tous les lots d’un produit.</span>
        </li>
        <li>
          <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Le prix retenu est le prix unitaire le plus bas connu chez une enseigne.</span>
        </li>
        <li>
          <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Les besoins viennent uniquement des recettes des repas prévus dans les menus.</span>
        </li>
      </ul>
      <details class="shop-method-details">
        <summary>Voir la formule de calcul</summary>
        <p class="shop-method-formula">Besoin = max(0, ingrédients des repas prévus − stock), arrondi au dixième supérieur</p>
      </details>
    </section>
  </div>
</div>
