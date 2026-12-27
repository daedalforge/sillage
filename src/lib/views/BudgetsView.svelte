<script lang="ts">
  import {
    CalendarDays,
    CircleCheck,
    Copy,
    Pencil,
    SlidersHorizontal,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    budgetSummary,
    dueRecurrenceCount,
    formatDateShort,
    formatMoney,
    formatMoneyAbs,
    formatMonthLong,
    formatPercent,
    monthShift,
    plural,
    upcomingRecurring,
  } from "../domain";
  import { app, handleMutation, openModal, setMonth, showToast } from "../store.svelte";
  import type { BudgetSummary } from "../domain";
  import type { BudgetInput } from "../types";

  const data = $derived(app.data!);
  const month = $derived(app.month);
  const summary = $derived(budgetSummary(data, month));
  const previousMonth = $derived(monthShift(month, -1));
  const nextMonth = $derived(monthShift(month, 1));
  const previousSummary = $derived(budgetSummary(data, previousMonth));
  const nextSummary = $derived(budgetSummary(data, nextMonth));
  const trackedRows = $derived(summary.rows.filter((row) => row.budget > 0 || row.spent > 0));
  const overRows = $derived(trackedRows.filter((row) => row.over));
  const respectedCount = $derived(trackedRows.filter((row) => !row.over).length);
  const firstOver = $derived(overRows[0]);
  const monthName = $derived(formatMonthLong(month));
  const nextMonthName = $derived(formatMonthLong(nextMonth));
  const previousMonthName = $derived(formatMonthLong(previousMonth));
  const periodNote = $derived.by(() => {
    if (month === data.currentMonth) {
      return `Il reste ${summary.daysLeft} ${plural(summary.daysLeft, "jour", "jours")}.`;
    }
    return month < data.currentMonth ? "Mois clôturé." : "Mois à venir.";
  });
  const nextUpcoming = $derived(upcomingRecurring(data, 31)[0]);
  const dueCount = $derived(dueRecurrenceCount(data));
  const nextMonthIsReady = $derived(nextSummary.hasBudget);
  function openBudgetEditor(): void {
    openModal({ type: "budget", month });
  }

  function buildCopy(source: BudgetSummary, targetMonth: string): BudgetInput {
    return {
      month: targetMonth,
      expectedIncome: source.expectedIncome,
      lines: source.rows
        .filter((row) => row.budget > 0)
        .map((row) => ({ categoryId: row.category.id, amount: row.budget })),
    };
  }

  async function copyFrom(source: BudgetSummary, targetMonth: string): Promise<void> {
    const targetName = formatMonthLong(targetMonth);
    const ok = await handleMutation(() => api.saveBudget(buildCopy(source, targetMonth)));
    if (!ok) return;
    showToast(`Budget de ${targetName.toLowerCase()} créé.`);
    if (targetMonth !== app.month) setMonth(targetMonth);
  }

  async function copyCurrentToNext(): Promise<void> {
    await copyFrom(summary, nextMonth);
  }

  async function copyPreviousToCurrent(): Promise<void> {
    await copyFrom(previousSummary, month);
  }
</script>

<section class="view is-active" data-view-panel="budgets">
  <div class="budget-layout">
    <div class="stack">
      <article class="panel budget-hero-panel">
        <header class="budget-hero-head">
          <div>
            <p class="eyebrow">Budget mensuel</p>
            <h2 class="budget-hero-title">{monthName}</h2>
          </div>
          <button class="btn btn--outline btn--sm" type="button" onclick={openBudgetEditor}>
            <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            {summary.hasBudget ? "Ajuster les montants" : "Définir le budget"}
          </button>
        </header>

        {#if summary.hasBudget}
          <div class="budget-hero-grid">
            <div class="budget-hero-main">
              <span class="field-label">Reste à dépenser</span>
              <p class="figure-xl">
                {#if summary.remaining < 0}
                  −{formatMoneyAbs(summary.remaining)}
                {:else}
                  {formatMoney(summary.remaining)}
                {/if}
              </p>
              <p class="section-sub">
                {formatMoney(summary.totalSpent)} dépensés sur {formatMoney(summary.totalBudget)}. {periodNote}
              </p>
            </div>
            <div class="budget-hero-side">
              <div class="budget-ratio-label">
                <span>Budget consommé</span>
                <strong>{formatPercent(summary.percent, 0)}</strong>
              </div>
              <div class="meter meter--lg" aria-hidden="true">
                <span class:is-over={summary.remaining < 0} style={`width: ${Math.min(100, summary.percent)}%`}></span>
              </div>
              <div class="meter-legend">
                <span><i class="legend-dot legend-dot--forest"></i>Dépensé</span>
                <span><i class="legend-dot legend-dot--track"></i>Disponible</span>
              </div>
            </div>
          </div>
          <div class="budget-equation">
            <div class="equation-term">
              <span>Revenus prévus</span>
              <strong>{formatMoney(summary.expectedIncome)}</strong>
            </div>
            <span class="equation-op" aria-hidden="true">−</span>
            <div class="equation-term">
              <span>Budget prévu</span>
              <strong>{formatMoney(summary.totalBudget)}</strong>
            </div>
            <span class="equation-op" aria-hidden="true">=</span>
            <div class="equation-term">
              <span>Épargne prévue</span>
              <strong class:text-danger={summary.expectedIncome - summary.totalBudget < 0}>
                {formatMoney(summary.expectedIncome - summary.totalBudget)}
              </strong>
            </div>
          </div>
        {:else}
          <div class="budget-empty budget-empty--hero">
            <span class="empty-icon"><SlidersHorizontal size={17} strokeWidth={1.75} aria-hidden="true" /></span>
            <strong>Aucun budget défini pour {monthName.toLowerCase()}</strong>
            <span>Fixez vos montants ou reprenez le budget du mois précédent.</span>
            <div class="empty-actions">
              <button class="btn btn--soft btn--sm" type="button" onclick={openBudgetEditor}>Définir le budget</button>
              {#if previousSummary.hasBudget}
                <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={() => void copyPreviousToCurrent()}>
                  <Copy size={14} strokeWidth={1.75} aria-hidden="true" />Reprendre {previousMonthName.toLowerCase()}
                </button>
              {/if}
            </div>
          </div>
        {/if}
      </article>

      {#if summary.hasBudget}
        <article class="panel budget-list-panel">
          <header class="section-head">
            <div>
              <h2 class="section-title">Dépenses par catégorie</h2>
              <p class="section-sub">{trackedRows.length} catégories suivies ce mois-ci.</p>
            </div>
          </header>
          <div class="budget-table">
            <div class="budget-table-head" aria-hidden="true">
              <span>Catégorie</span>
              <span>Dépensé / budget</span>
              <span>Reste</span>
              <span></span>
            </div>
            {#if trackedRows.length === 0}
              <p class="empty-inline">Aucune catégorie budgétée pour ce mois.</p>
            {:else}
              {#each trackedRows as row (row.category.id)}
                <div class="budget-item" class:is-over={row.over}>
                  <div class="budget-item-main">
                    <span class="category-inline"><i class="cat-dot" style={`--cat:${row.category.color}`}></i>{row.category.name}</span>
                  </div>
                  <div class="budget-item-spent">{formatMoney(row.spent)} <span>/ {formatMoney(row.budget)}</span></div>
                  <div class="budget-item-left">
                    {#if row.remaining < 0}
                      −{formatMoneyAbs(row.remaining)}
                    {:else}
                      {formatMoney(row.remaining)}
                    {/if}
                  </div>
                  <button class="icon-button icon-button--tiny" type="button" aria-label={`Ajuster le budget de ${row.category.name}`} onclick={openBudgetEditor}>
                    <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <div class="budget-item-bar">
                    <div class="meter meter--thin" aria-hidden="true">
                      <span class:is-over={row.over} style={`width: ${Math.min(100, row.percent)}%`}></span>
                    </div>
                  </div>
                </div>
              {/each}
            {/if}
            <div class="budget-total">
              <div class="budget-total-label">
                <span>Total</span>
                <small>sur {trackedRows.length} {plural(trackedRows.length, "catégorie", "catégories")}</small>
              </div>
              <div class="budget-total-spent">{formatMoney(summary.totalSpent)} <span>/ {formatMoney(summary.totalBudget)}</span></div>
              <div class="budget-total-left">
                {#if summary.remaining < 0}
                  −{formatMoneyAbs(summary.remaining)}
                {:else}
                  {formatMoney(summary.remaining)}
                {/if}
              </div>
              <span></span>
            </div>
          </div>
        </article>
      {/if}
    </div>

    <div class="stack">
      <article class="panel next-month-card">
        <p class="eyebrow">{nextMonthName}</p>
        <h2 class="section-title">Préparer le mois prochain</h2>
        {#if nextMonthIsReady}
          <p class="section-sub">Le budget de {nextMonthName.toLowerCase()} est déjà défini.</p>
          <div class="next-month-rows">
            <div><span>Revenus prévus</span><strong>{formatMoney(nextSummary.expectedIncome)}</strong></div>
            <div><span>Budget prévu</span><strong>{formatMoney(nextSummary.totalBudget)}</strong></div>
            <div class="next-month-total"><span>Épargne prévue</span><strong>{formatMoney(nextSummary.expectedIncome - nextSummary.totalBudget)}</strong></div>
          </div>
          <button class="btn btn--dark btn--block" type="button" onclick={() => setMonth(nextMonth)}>
            Ouvrir {nextMonthName.toLowerCase()}
          </button>
        {:else}
          <p class="section-sub">
            {#if summary.hasBudget}
              Aucun budget n’est encore défini pour {nextMonthName.toLowerCase()}.
            {:else}
              Définissez d’abord un budget pour {monthName.toLowerCase()}.
            {/if}
          </p>
          <div class="next-month-rows">
            <div><span>Revenus repris</span><strong>{formatMoney(summary.expectedIncome)}</strong></div>
            <div><span>Budget repris</span><strong>{formatMoney(summary.totalBudget)}</strong></div>
            <div class="next-month-total"><span>Épargne prévue</span><strong>{formatMoney(summary.expectedIncome - summary.totalBudget)}</strong></div>
          </div>
          <button
            class="btn btn--dark btn--block"
            type="button"
            disabled={!summary.hasBudget || app.saving}
            onclick={() => void copyCurrentToNext()}
          >
            <Copy size={15} strokeWidth={1.75} aria-hidden="true" />Créer le budget de {nextMonthName.toLowerCase()}
          </button>
        {/if}
      </article>

      {#if summary.hasBudget}
        <article class="panel watch-card">
          <h2 class="section-title">À surveiller</h2>
          <ul class="watch-list">
            {#if firstOver}
              <li>
                <span class="watch-icon watch-icon--warn"><TriangleExclamationPoint size={14} strokeWidth={1.75} aria-hidden="true" /></span>
                <div>
                  <strong>{firstOver.category.name} dépasse de {formatMoneyAbs(firstOver.remaining)}</strong>
                  <span>Le budget prévu était de {formatMoney(firstOver.budget)}.</span>
                </div>
              </li>
            {:else}
              <li>
                <span class="watch-icon watch-icon--good"><CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" /></span>
                <div>
                  <strong>Tout est dans le budget</strong>
                  <span>Aucune catégorie ne dépasse son montant prévu.</span>
                </div>
              </li>
            {/if}
            <li>
              <span class="watch-icon watch-icon--good"><CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" /></span>
              <div>
                <strong>{respectedCount} {plural(respectedCount, "catégorie", "catégories")} sur {trackedRows.length} restent dans le budget</strong>
                <span>Le suivi inclut toutes les catégories budgétées ce mois-ci.</span>
              </div>
            </li>
            <li>
              <span class="watch-icon"><CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" /></span>
              <div>
                <strong>
                  {#if month === data.currentMonth}
                    {summary.daysLeft} {plural(summary.daysLeft, "jour restant", "jours restants")}
                  {:else}
                    {month < data.currentMonth ? "Mois clôturé" : "Mois à venir"}
                  {/if}
                </strong>
                <span>
                  {#if nextUpcoming}
                    Prochaine échéance récurrente : {formatDateShort(nextUpcoming.date)}.
                  {:else if dueCount > 0}
                    {dueCount} {plural(dueCount, "échéance récurrente est à enregistrer", "échéances récurrentes sont à enregistrer")}.
                  {:else}
                    Aucune échéance récurrente dans les 31 prochains jours.
                  {/if}
                </span>
              </div>
            </li>
          </ul>
        </article>
      {/if}
    </div>
  </div>
</section>
