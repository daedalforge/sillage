<script lang="ts">
  import { Check, Pencil, Plus } from "@lucide/svelte";
  import {
    budgetForecast,
    budgetSummary,
    categoriesOf,
    creditOnlyCategoryIds,
    formatMoney,
    formatMonthLong,
    monthTransactions,
    plural,
  } from "../domain";
  import { app, openModal } from "../store.svelte";
  import type { CategoryKind } from "../types";

  const data = $derived(app.data!);
  const month = $derived(data.currentMonth);
  const monthName = $derived(formatMonthLong(month).split(" ")[0].toLowerCase());
  const transactions = $derived(monthTransactions(data, month));
  const summary = $derived(budgetSummary(data, month));
  const forecast = $derived(budgetForecast(data, month));
  const creditOnlyIds = $derived(creditOnlyCategoryIds(data));
  const fixedMap = $derived.by(() => {
    const map = new Map<number, number>();
    for (const line of forecast.fixedLines) {
      if (line.categoryId == null) continue;
      map.set(line.categoryId, (map.get(line.categoryId) || 0) + line.amount);
    }
    return map;
  });
  const expenseCategories = $derived(categoriesOf(data, "expense"));
  const incomeCategories = $derived(categoriesOf(data, "income"));
  const budgetMap = $derived(new Map(summary.rows.map((row) => [row.category.id, row.budget])));
  const withholdingMap = $derived(
    new Map(summary.withholdingRows.map((row) => [row.category.id, row.amount]))
  );
  const expenseCount = $derived((categoryId: number) => transactions.filter((transaction) => transaction.kind === "expense" && transaction.categoryId === categoryId).length);
  const incomeCount = $derived((categoryId: number) => transactions.filter((transaction) => transaction.kind === "income" && transaction.categoryId === categoryId).length);
  const incomeSum = $derived((categoryId: number) =>
    transactions
      .filter((transaction) => transaction.kind === "income" && transaction.categoryId === categoryId)
      .reduce((total, transaction) => total + transaction.amount, 0)
  );

  function countLabel(count: number): string {
    return count === 0 ? `Aucune opération en ${monthName}` : `${count} ${plural(count, "opération", "opérations")} en ${monthName}`;
  }

  function addCategory(kind: CategoryKind): void {
    openModal({ type: "category", presetKind: kind });
  }
</script>

<section class="view is-active" data-view-panel="categories">
  <div class="categories-grid">
    <article class="panel category-panel">
      <header class="section-head">
        <div>
          <p class="eyebrow">Dépenses</p>
          <h2 class="section-title">{expenseCategories.length} {plural(expenseCategories.length, "catégorie", "catégories")}</h2>
          <p class="section-sub">
            {formatMoney(summary.totalBudget)} de budget variable{#if summary.withholdingTotal > 0},
              {formatMoney(summary.withholdingTotal)} de prélèvements sur revenu{/if} ce mois-ci.
          </p>
        </div>
        <button class="btn btn--soft btn--sm" type="button" onclick={() => addCategory("expense")}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Catégorie
        </button>
      </header>
      <div class="category-list">
        {#each expenseCategories as category (category.id)}
          {const count = $derived(expenseCount(category.id))}
          <div class="category-row">
            <i class="cat-dot" style={`--cat:${category.color}`}></i>
            <div class="category-main"><strong>{category.name}</strong><span>{countLabel(count)}</span></div>
            <div class="category-figure">
              {#if category.withholding}
                <strong>{formatMoney(withholdingMap.get(category.id) || 0)}</strong><span>prélèvement sur revenu</span>
              {:else if creditOnlyIds.has(category.id)}
                <strong>{formatMoney(fixedMap.get(category.id) || 0)}</strong><span>charge fixe</span>
              {:else}
                <strong>{formatMoney(budgetMap.get(category.id) || 0)}</strong><span>budget variable</span>
              {/if}
            </div>
            <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier la catégorie ${category.name}`} onclick={() => openModal({ type: "category", category })}>
              <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        {/each}
      </div>
    </article>

    <div class="stack">
      <article class="panel category-panel">
        <header class="section-head">
          <div>
            <p class="eyebrow">Revenus</p>
            <h2 class="section-title">{incomeCategories.length} {plural(incomeCategories.length, "catégorie", "catégories")}</h2>
            <p class="section-sub">{formatMoney(summary.actualIncome)} reçus ce mois-ci.</p>
          </div>
          <button class="btn btn--soft btn--sm" type="button" onclick={() => addCategory("income")}>
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Catégorie
          </button>
        </header>
        <div class="category-list">
          {#each incomeCategories as category (category.id)}
            {const count = $derived(incomeCount(category.id))}
            <div class="category-row">
              <i class="cat-dot" style={`--cat:${category.color}`}></i>
              <div class="category-main"><strong>{category.name}</strong><span>{countLabel(count)}</span></div>
              <div class="category-figure"><strong>{formatMoney(incomeSum(category.id))}</strong><span>reçus ce mois-ci</span></div>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier la catégorie ${category.name}`} onclick={() => openModal({ type: "category", category })}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      </article>

      <article class="panel category-help">
        <p class="eyebrow">Bon à savoir</p>
        <h2 class="section-title">Des catégories simples, mais solides</h2>
        <ul class="help-list">
          <li><Check size={14} strokeWidth={2} aria-hidden="true" /><span>Un budget variable se règle sur chaque catégorie de dépense ; les charges fixes viennent des récurrences.</span></li>
          <li><Check size={14} strokeWidth={2} aria-hidden="true" /><span>Les mensualités de crédit sont des charges fixes : la catégorie qui leur est réservée n’a pas de budget variable.</span></li>
          <li><Check size={14} strokeWidth={2} aria-hidden="true" /><span>Un prélèvement sur revenu (cotisations sociales, retenue à la source) est déduit du brut : il reste hors charges fixes et hors budget variable.</span></li>
          <li><Check size={14} strokeWidth={2} aria-hidden="true" /><span>Les catégories de revenus comptent les entrées et ne portent pas de budget variable.</span></li>
          <li><Check size={14} strokeWidth={2} aria-hidden="true" /><span>Une catégorie utilisée peut être supprimée en réaffectant ses opérations et ses budgets.</span></li>
        </ul>
      </article>
    </div>
  </div>
</section>
