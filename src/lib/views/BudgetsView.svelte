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
    budgetForecast,
    budgetSummary,
    dueRecurrenceCount,
    formatDateShort,
    formatMoney,
    formatMoneyAbs,
    formatMonthLong,
    formatNumber,
    formatPercent,
    monthShift,
    plural,
    upcomingRecurring,
  } from "../domain";
  import {
    app,
    handleMutation,
    navigate,
    openModal,
    setMonth,
    showToast,
  } from "../store.svelte";
  import type { BudgetForecastLine, BudgetSummary } from "../domain";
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
  const forecast = $derived(budgetForecast(data, month));
  const investmentGoalForDisplay = $derived(
    summary.goals.investmentOverridden
      ? summary.goals.investmentTarget
      : summary.goals.investmentMonthlyGoal
  );

  function goalForecastLine(label: string, amount: number, color: string): BudgetForecastLine {
    return {
      key: `goal:${label}`,
      label,
      amount,
      posted: 0,
      planned: amount,
      categoryId: null,
      categoryName: "Objectif",
      categoryColor: color,
      source: "goal",
      recurrenceId: null,
      creditId: null,
    };
  }

  const previewGroups = $derived(
    [
      {
        key: "income",
        title: forecast.withholdingTotal > 0 ? "Revenus bruts récurrents" : "Revenus récurrents",
        total: forecast.incomeTotal,
        lines: forecast.incomeLines,
      },
      {
        key: "withholding",
        title: "Prélèvements sur revenu",
        total: forecast.withholdingTotal,
        lines: forecast.withholdingLines,
      },
      {
        key: "fixed",
        title: "Charges fixes",
        total: forecast.fixedTotal,
        lines: forecast.fixedLines,
      },
      {
        key: "savings",
        title: "Épargne de précaution",
        total: summary.goals.savingsReserved,
        lines: [
          ...forecast.savingsLines,
          ...(summary.goals.savingsTopUp > 0
            ? [
                goalForecastLine(
                  "Objectif d’épargne de précaution",
                  summary.goals.savingsTopUp,
                  "#4b7c9b"
                ),
              ]
            : []),
        ],
      },
      {
        key: "investment",
        title: "Investissement",
        total: summary.goals.investmentReserved,
        lines: [
          ...forecast.investmentLines,
          ...(summary.goals.investmentTopUp > 0
            ? [
                goalForecastLine(
                  "Objectif d’investissement",
                  summary.goals.investmentTopUp,
                  "#5f8771"
                ),
              ]
            : []),
        ],
      },
      {
        key: "provisions",
        title: "Provisions",
        total: forecast.provisionTotal,
        lines: forecast.provisionLines,
      },
      {
        key: "variable",
        title: "Dépenses variables récurrentes",
        total: forecast.variableTotal,
        lines: forecast.variableLines,
      },
    ].filter((group) => group.lines.length > 0)
  );
  const previewLineCount = $derived(
    previewGroups.reduce((total, group) => total + group.lines.length, 0)
  );
  const previewHasCredit = $derived(forecast.fixedLines.some((line) => line.creditId != null));
  function openBudgetEditor(): void {
    openModal({ type: "budget", month });
  }

  function buildCopy(source: BudgetSummary, targetMonth: string): BudgetInput {
    return {
      month: targetMonth,
      expectedIncome: source.referenceIncome,
      lines: source.rows
        .filter((row) => row.budget > 0)
        .map((row) => ({ categoryId: row.category.id, amount: row.budget }))
        .concat(
          source.withholdingRows
            .filter((row) => row.amount > 0)
            .map((row) => ({ categoryId: row.category.id, amount: row.amount }))
        ),
    };
  }

  async function copyFrom(source: BudgetSummary, targetMonth: string): Promise<void> {
    const targetName = formatMonthLong(targetMonth);
    const ok = await handleMutation(() => api.saveBudget(buildCopy(source, targetMonth)));
    if (!ok) return;
    showToast(`Budget variable de ${targetName.toLowerCase()} créé.`);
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
            <p class="eyebrow">Budget variable</p>
            <h2 class="budget-hero-title">{monthName}</h2>
          </div>
          <button class="btn btn--outline btn--sm" type="button" onclick={openBudgetEditor}>
            <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            {summary.hasBudget ? "Ajuster le budget variable" : "Définir le budget variable"}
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
                {formatMoney(summary.totalSpent)} dépensés sur {formatMoney(summary.totalBudget)} de
                budget variable. {periodNote}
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
              <span>Reste à vivre</span>
              <strong>{formatMoney(summary.disposable)}</strong>
            </div>
            <span class="equation-op" aria-hidden="true">−</span>
            <div class="equation-term">
              <span>Budget variable prévu</span>
              <strong>{formatMoney(summary.totalBudget)}</strong>
            </div>
            <span class="equation-op" aria-hidden="true">=</span>
            <div class="equation-term">
              <span>Marge non affectée</span>
              <strong class:text-danger={summary.margin < 0}>
                {formatMoney(summary.margin)}
              </strong>
            </div>
          </div>
          {#if summary.legacyAdjusted}
            <p class="budget-preview-note">
              Les charges fixes et les dépenses variables récurrentes ont été retirées de vos
              anciens montants. Ajustez puis enregistrez le budget pour conserver cette
              répartition.
            </p>
          {/if}
        {:else}
          <div class="budget-empty budget-empty--hero">
            <span class="empty-icon"><SlidersHorizontal size={17} strokeWidth={1.75} aria-hidden="true" /></span>
            <strong>Aucun budget variable défini pour {monthName.toLowerCase()}</strong>
            <span>
              {#if summary.disposable > 0}
                Répartissez votre reste à vivre de {formatMoney(summary.disposable)} entre vos
                dépenses variables.
              {:else}
                Fixez vos montants de dépenses variables ou reprenez le budget du mois précédent.
              {/if}
            </span>
            <div class="empty-actions">
              <button class="btn btn--soft btn--sm" type="button" onclick={openBudgetEditor}>
                Définir le budget variable
              </button>
              {#if previousSummary.hasBudget}
                <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={() => void copyPreviousToCurrent()}>
                  <Copy size={14} strokeWidth={1.75} aria-hidden="true" />Reprendre {previousMonthName.toLowerCase()}
                </button>
              {/if}
            </div>
            {#if summary.legacyAdjusted}
              <span>
                Les charges fixes et les dépenses variables récurrentes ont été retirées de vos
                anciens montants ; il ne restait aucun budget variable.
              </span>
            {/if}
          </div>
        {/if}
      </article>

      {#if forecast.hasData}
        <article class="panel budget-preview-panel" aria-labelledby="budget-preview-title">
          <header class="budget-preview-head">
            <div>
              <p class="eyebrow">
                Budget du mois
              </p>
              <h2 id="budget-preview-title" class="section-title">
                {forecast.withholdingTotal > 0
                  ? "Du brut au reste à vivre"
                  : "Charges, objectifs et reste à vivre"}
              </h2>
              <p class="section-sub">
                {#if forecast.withholdingTotal > 0}
                  Revenus bruts, prélèvements, charges fixes, dépenses variables récurrentes,
                  épargne, investissement, provisions et découvert bancaire : le détail de ce qui
                  reste à vivre.
                {:else}
                  Charges fixes, dépenses variables récurrentes, épargne, investissement et
                  provisions calculés depuis vos récurrences, vos crédits et vos objectifs. Le
                  découvert bancaire du début de mois est aussi déduit. Le budget variable se
                  répartit à partir de ce reste à vivre.
                {/if}
              </p>
            </div>
          </header>

          <div class="budget-waterfall">
            <div class="budget-waterfall-row">
              <span>Revenus {forecast.withholdingTotal > 0 ? "bruts" : "pris en compte"}</span>
              <strong>{formatMoney(forecast.referenceIncome)}</strong>
            </div>
            {#if forecast.withholdingTotal > 0}
              <div class="budget-waterfall-row">
                <span>Prélèvements sur revenu</span>
                <strong>−{formatMoney(forecast.withholdingTotal)}</strong>
              </div>
              <div class="budget-waterfall-row budget-waterfall-row--subtotal">
                <span>Revenus nets</span>
                <strong>{formatMoney(forecast.netIncome)}</strong>
              </div>
            {/if}
            <div class="budget-waterfall-row">
              <span>Charges fixes</span>
              <strong>{forecast.fixedTotal > 0 ? `−${formatMoney(forecast.fixedTotal)}` : formatMoney(0)}</strong>
            </div>
            <div class="budget-waterfall-row">
              <span>Épargne de précaution</span>
              <strong>
                {summary.goals.savingsReserved > 0
                  ? `−${formatMoney(summary.goals.savingsReserved)}`
                  : formatMoney(0)}
              </strong>
            </div>
            <div class="budget-waterfall-row">
              <span>Investissement</span>
              <strong>
                {summary.goals.investmentReserved > 0
                  ? `−${formatMoney(summary.goals.investmentReserved)}`
                  : formatMoney(0)}
              </strong>
            </div>
            <div class="budget-waterfall-row">
              <span>Provisions</span>
              <strong>
                {forecast.provisionTotal > 0
                  ? `−${formatMoney(forecast.provisionTotal)}`
                  : formatMoney(0)}
              </strong>
            </div>
            <div class="budget-waterfall-row">
              <span>Dépenses variables récurrentes</span>
              <strong>
                {forecast.variableTotal > 0
                  ? `−${formatMoney(forecast.variableTotal)}`
                  : formatMoney(0)}
              </strong>
            </div>
            <div class="budget-waterfall-row">
              <span>Découvert bancaire (début de mois)</span>
              <strong>
                {forecast.openingBankDeficit > 0
                  ? `−${formatMoney(forecast.openingBankDeficit)}`
                  : formatMoney(0)}
              </strong>
            </div>
            <div class="budget-waterfall-row budget-waterfall-row--total">
              <span>Reste à vivre</span>
              <strong class:text-danger={summary.disposable < 0}>
                {formatMoney(summary.disposable)}
              </strong>
            </div>
          </div>

          {#if forecast.withholdingTotal > 0}
            <p class="budget-preview-note">
              Les prélèvements sur revenu sont des charges obligatoires déduites de vos revenus
              bruts avant le calcul du reste à vivre. Ce ne sont ni des charges fixes récurrentes
              ni des dépenses variables à budgéter.
            </p>
          {/if}
          {#if forecast.incomeSource === "plan"}
            {#if forecast.incomeTotal > 0 && forecast.expectedIncome !== forecast.incomeTotal}
              <p class="budget-preview-note">
                Le plan du mois prévoit {formatMoney(forecast.expectedIncome)} de revenus ;
                {formatMoney(forecast.incomeTotal)} sont récurrents.
              </p>
            {:else if forecast.incomeTotal === 0}
              <p class="budget-preview-note">
                Aucun revenu récurrent enregistré : le plan du mois sert de base.
              </p>
            {/if}
          {:else if forecast.incomeSource === "recurrences"}
            <p class="budget-preview-note">
              Aucun revenu prévu au plan : les revenus récurrents servent de base.
            </p>
          {:else if forecast.incomeSource === "actual"}
            <p class="budget-preview-note">
              Aucun revenu récurrent : les revenus déjà reçus servent de base.
            </p>
          {:else}
            <p class="budget-preview-note">Aucun revenu prévu pour ce mois.</p>
          {/if}
          {#if forecast.variableTotal > 0}
            <p class="budget-preview-note">
              {formatMoney(forecast.variableTotal)} de dépenses variables récurrentes sont déduites
              du reste à vivre avant le budget variable.
            </p>
          {/if}
          {#if forecast.openingBankDeficit > 0}
            <p class="budget-preview-note">
              Le solde disponible des comptes bancaires (provisions exclues) est négatif de
              {formatMoney(forecast.openingBankDeficit)} au début du mois : ce découvert est
              déduit du reste à vivre.
            </p>
          {/if}

          <details class="budget-preview-details">
            <summary>
              Voir le détail ({previewLineCount} {plural(previewLineCount, "ligne", "lignes")})
            </summary>
            <div class="budget-preview-groups">
              {#each previewGroups as group (group.key)}
                <section class="budget-preview-group">
                  <h3>{group.title}<span>{formatMoney(group.total)}</span></h3>
                  <ul class="budget-preview-list">
                    {#each group.lines as line (line.key)}
                      <li>
                        <span class="category-inline">
                          <i class="cat-dot" style={`--cat:${line.categoryColor}`}></i>{line.label}
                        </span>
                        <span class="budget-preview-amount">{formatMoney(line.amount)}</span>
                      </li>
                    {/each}
                  </ul>
                </section>
              {/each}
            </div>
            {#if previewHasCredit}
              <p class="budget-preview-note">
                Les mensualités de crédit comptent en entier dans les charges fixes, capital et
                intérêts compris.
              </p>
            {/if}
          </details>
        </article>
      {/if}

      {#if summary.hasBudget}
        <article class="panel budget-list-panel">
          <header class="section-head">
            <div>
              <h2 class="section-title">Dépenses variables par catégorie</h2>
              <p class="section-sub">
                {trackedRows.length} catégories suivies ce mois-ci.{#if summary.withholdingTotal > 0}{" "}
                  Les prélèvements sur revenu et les charges fixes sont exclus de ce budget variable.{/if}
              </p>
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
      <article class="panel goals-card" aria-labelledby="budget-goals-title">
        <header class="section-head">
          <div>
            <p class="eyebrow">Objectifs</p>
            <h2 class="section-title" id="budget-goals-title">Épargne et investissement</h2>
          </div>
          <div class="goal-actions">
            <button
              class="text-link"
              type="button"
              aria-label="Ajuster les montants d’épargne et d’investissement du mois"
              onclick={() => openModal({ type: "month-goals", month })}
            >
              Ajuster
            </button>
            <button
              class="text-link"
              type="button"
              aria-label="Régler les objectifs d’épargne et d’investissement"
              onclick={() => navigate("settings")}
            >
              Régler
            </button>
          </div>
        </header>

        <section class="goal-block" aria-label="Épargne de précaution">
          <div class="goal-head">
            <h3>Épargne de précaution</h3>
            <strong>
              {formatMoney(summary.goals.emergencyBalance)} /
              {formatMoney(summary.goals.emergencyTarget)}
            </strong>
          </div>
          <div class="meter meter--thin" aria-hidden="true">
            <span
              style={`width: ${Math.max(0, Math.min(100, summary.goals.emergencyProgress))}%`}
            ></span>
          </div>
          <p class="goal-meta">
            {formatNumber(summary.goals.emergencyMonths, 0)} mois de
            {formatMoney(summary.goals.emergencyMonthlyExpenses)} (charges fixes + dépenses
            variables récurrentes + budget variable).
            {#if summary.goals.emergencyReached}
              Objectif atteint.
            {:else}
              Il manque {formatMoney(summary.goals.emergencyRemaining)}.
            {/if}
          </p>
          {#if summary.goals.savingsRate > 0 ||
            summary.goals.savingsReserved > 0 ||
            summary.goals.savingsOverridden}
            <p class="goal-meta">
              Réservé ce mois-ci : {formatMoney(summary.goals.savingsReserved)}.
              {#if summary.goals.savingsOverridden}
                Montant choisi : {formatMoney(summary.goals.savingsTarget)} (recommandation :
                {formatMoney(summary.goals.savingsMonthlyGoal)}).
              {:else if summary.goals.savingsRate > 0}
                Alimentation : {formatPercent(summary.goals.savingsRate, 1)} des revenus nets, soit
                {formatMoney(summary.goals.savingsMonthlyGoal)} au maximum.
              {/if}
              {#if summary.goals.savingsTopUp > 0}
                Dont {formatMoney(summary.goals.savingsTopUp)} à virer vers un compte d’épargne.
              {/if}
            </p>
          {:else}
            <p class="goal-meta">Aucun pourcentage d’alimentation défini.</p>
          {/if}
        </section>

        <section class="goal-block" aria-label="Investissement">
          <div class="goal-head">
            <h3>Investissement</h3>
            <strong>
              {formatMoney(summary.goals.investmentPlanned)} /
              {formatMoney(investmentGoalForDisplay)}
            </strong>
          </div>
          {#if summary.goals.investmentMonthlyGoal > 0 || summary.goals.investmentOverridden}
            <div class="meter meter--thin" aria-hidden="true">
              <span
                style={`width: ${Math.min(
                  100,
                  (summary.goals.investmentPlanned /
                    Math.max(investmentGoalForDisplay, 1)) *
                    100
                )}%`}
              ></span>
            </div>
            <p class="goal-meta">
              {#if summary.goals.investmentOverridden}
                Montant choisi : {formatMoney(summary.goals.investmentTarget)} (recommandation :
                {formatMoney(summary.goals.investmentRecommended)}).
              {:else}
                {formatPercent(summary.goals.investmentRate, 1)} des revenus nets.
              {/if}
              Réservé au budget : {formatMoney(summary.goals.investmentReserved)}.
              {#if summary.goals.investmentShortfall > 0}
                Plafonné par le disponible : {formatMoney(summary.goals.investmentPossible)} ; il
                manque {formatMoney(summary.goals.investmentShortfall)}.
              {/if}
              {#if summary.goals.investmentTopUp > 0}
                Dont {formatMoney(summary.goals.investmentTopUp)} à virer vers un placement.
              {/if}
            </p>
          {:else}
            <p class="goal-meta">
              Aucun pourcentage d’investissement défini{#if summary.goals.investmentPlanned > 0},
              mais des virements récurrents sont prévus ({formatMoney(
                summary.goals.investmentPlanned
              )}){/if}.
            </p>
          {/if}
        </section>

        <p class="goal-meta">
          Recommandation de l’application : {formatMoney(summary.goals.savingsMonthlyGoal)} d’épargne,
          puis {formatMoney(summary.goals.investmentRecommended)} d’investissement.
          {#if summary.goals.savingsOverridden || summary.goals.investmentOverridden}
            Les montants de ce mois ont été ajustés.
          {/if}
        </p>

        <p class="goal-meta goals-note">
          Les objectifs sont réservés après les charges fixes, les dépenses variables récurrentes,
          le découvert bancaire et les provisions, avant le budget variable. « Ajuster » permet
          de modifier les montants ; l’application recommande l’épargne de précaution en priorité,
          puis l’investissement avec ce qui reste.
        </p>
      </article>

      <article class="panel next-month-card">
        <p class="eyebrow">{nextMonthName}</p>
        <h2 class="section-title">Préparer le mois prochain</h2>
        {#if nextMonthIsReady}
          <p class="section-sub">
            Le budget variable de {nextMonthName.toLowerCase()} est déjà défini.
          </p>
          <div class="next-month-rows">
            <div><span>Revenus {nextSummary.withholdingTotal > 0 ? "bruts" : "pris en compte"}</span><strong>{formatMoney(nextSummary.referenceIncome)}</strong></div>
            {#if nextSummary.withholdingTotal > 0}
              <div><span>Prélèvements sur revenu</span><strong>−{formatMoney(nextSummary.withholdingTotal)}</strong></div>
              <div><span>Revenus nets</span><strong>{formatMoney(nextSummary.netIncome)}</strong></div>
            {/if}
            <div><span>Reste à vivre</span><strong>{formatMoney(nextSummary.disposable)}</strong></div>
            <div><span>Budget variable prévu</span><strong>{formatMoney(nextSummary.totalBudget)}</strong></div>
            <div class="next-month-total"><span>Marge prévue</span><strong>{formatMoney(nextSummary.margin)}</strong></div>
          </div>
          <button class="btn btn--dark btn--block" type="button" onclick={() => setMonth(nextMonth)}>
            Ouvrir {nextMonthName.toLowerCase()}
          </button>
        {:else}
          <p class="section-sub">
            {#if summary.hasBudget}
              Aucun budget variable n’est encore défini pour {nextMonthName.toLowerCase()}.
            {:else}
              Définissez d’abord un budget variable pour {monthName.toLowerCase()}.
            {/if}
          </p>
          <div class="next-month-rows">
            <div><span>Revenus {summary.withholdingTotal > 0 ? "nets" : ""} repris</span><strong>{formatMoney(summary.netIncome)}</strong></div>
            <div><span>Budget variable repris</span><strong>{formatMoney(summary.totalBudget)}</strong></div>
            <div class="next-month-total"><span>Marge estimée</span><strong>{formatMoney(summary.margin)}</strong></div>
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
            {#if summary.margin < 0}
              <li>
                <span class="watch-icon watch-icon--warn"><TriangleExclamationPoint size={14} strokeWidth={1.75} aria-hidden="true" /></span>
                <div>
                  <strong>Le budget variable dépasse le reste à vivre de {formatMoneyAbs(summary.margin)}</strong>
                  <span>Réduisez les montants prévus ou vérifiez vos charges fixes et votre épargne.</span>
                </div>
              </li>
            {/if}
            {#if firstOver}
              <li>
                <span class="watch-icon watch-icon--warn"><TriangleExclamationPoint size={14} strokeWidth={1.75} aria-hidden="true" /></span>
                <div>
                  <strong>{firstOver.category.name} dépasse de {formatMoneyAbs(firstOver.remaining)}</strong>
                  <span>Le budget variable prévu était de {formatMoney(firstOver.budget)}.</span>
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
                  <span>Le suivi porte sur les dépenses variables budgétées ce mois-ci.</span>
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
