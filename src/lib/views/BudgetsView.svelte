<script lang="ts">
  import {
    CalendarDays,
    ChevronDown,
    CircleCheck,
    Copy,
    Minus,
    Plus,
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
    formatSignedMoney,
    monthShift,
    monthTransactions,
    plural,
    round2,
    transactionDisplayAmount,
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
  const monthPacing = $derived.by(() => {
    if (month !== data.currentMonth) return null;
    const [year, monthNum] = month.split("-").map(Number);
    const totalDays = new Date(year, monthNum, 0).getDate();
    const todayDay = Math.min(totalDays, Math.max(1, Number(data.today.slice(8, 10)) || 1));
    return {
      day: todayDay,
      totalDays,
      percent: Math.round((todayDay / Math.max(totalDays, 1)) * 100),
    };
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

  let activeWaterfallKey = $state<string | null>(null);
  let expandedCategoryId = $state<number | null>(null);

  const monthOps = $derived(monthTransactions(data, month));

  interface WaterfallSegment {
    key: string;
    label: string;
    amount: number;
    color: string;
    darkText?: boolean;
    note: string;
  }

  const waterfallSegments = $derived.by((): WaterfallSegment[] => {
    const raw: WaterfallSegment[] = [
      {
        key: "withholding",
        label: "Prélèvements",
        amount: forecast.withholdingTotal,
        color: "#7f8e86",
        note: "Charges obligatoires prélevées directement sur vos revenus bruts.",
      },
      {
        key: "fixed",
        label: "Charges fixes",
        amount: forecast.fixedTotal,
        color: "#173d2e",
        note: "Loyer, mensualités de crédit, énergie et contrats fixes récurrents.",
      },
      {
        key: "variable_recurring",
        label: "Var. récurrentes",
        amount: forecast.variableTotal,
        color: "#2b5e49",
        note: "Dépenses variables déjà planifiées en récurrence ce mois-ci.",
      },
      {
        key: "savings",
        label: "Épargne",
        amount: summary.goals.savingsReserved,
        color: "#3d6e96",
        note: "Part réservée à votre épargne de précaution.",
      },
      {
        key: "investment",
        label: "Investissement",
        amount: summary.goals.investmentReserved,
        color: "#4f8a69",
        note: "Part réservée aux placements (PEA, assurance vie, CTO).",
      },
      {
        key: "provisions",
        label: "Provisions",
        amount: forecast.provisionTotal,
        color: "#c49a4a",
        note: "Réserves mises de côté hors comptes pour les dépenses à venir.",
      },
      {
        key: "deficit",
        label: "Découvert",
        amount: forecast.openingBankDeficit,
        color: "#b04937",
        note: "Découvert bancaire constaté au début du mois, déduit du disponible.",
      },
      {
        key: "disposable",
        label: "Reste à vivre",
        amount: Math.max(0, summary.disposable),
        color: "#d7ec7e",
        darkText: true,
        note: "Montant libre à répartir entre vos enveloppes de budget variable.",
      },
    ];
    return raw.filter((segment) => segment.amount > 0);
  });

  const waterfallTotal = $derived(
    Math.max(
      1,
      waterfallSegments.reduce((total, segment) => total + segment.amount, 0)
    )
  );
  const activeWaterfall = $derived(
    waterfallSegments.find((segment) => segment.key === activeWaterfallKey) ?? null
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

  async function adjustCategoryBudget(categoryId: number, delta: number): Promise<void> {
    const lines = summary.rows
      .map((row) => ({
        categoryId: row.category.id,
        amount:
          row.category.id === categoryId
            ? Math.max(0, round2(row.budget + delta))
            : row.budget,
      }))
      .filter((line) => line.amount > 0)
      .concat(
        summary.withholdingRows
          .filter((row) => row.amount > 0)
          .map((row) => ({ categoryId: row.category.id, amount: row.amount }))
      );

    await handleMutation(() =>
      api.saveBudget({
        month,
        expectedIncome: summary.expectedIncome || summary.referenceIncome,
        lines,
      })
    );
  }

  function categoryTransactions(categoryId: number) {
    return monthOps.filter(
      (transaction) => transaction.kind === "expense" && transaction.categoryId === categoryId
    );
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
            {summary.hasBudget ? "Ajuster tout le budget" : "Définir le budget variable"}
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
              <div class="pacing-meter-wrap">
                <div class="meter meter--lg" aria-hidden="true">
                  <span class={summary.remaining < 0 ? "is-over" : undefined} style={`width: ${Math.min(100, summary.percent)}%`}></span>
                </div>
                {#if monthPacing}
                  <div
                    class="pacing-marker pacing-marker--lg"
                    style={`left: ${monthPacing.percent}%`}
                    title={`Repère calendrier : jour ${monthPacing.day} sur ${monthPacing.totalDays} (${monthPacing.percent} %)`}
                  >
                    <span class="pacing-badge">J{monthPacing.day}</span>
                  </div>
                {/if}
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
              <strong class={summary.margin < 0 ? "text-danger" : undefined}>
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
          </div>
        {/if}
      </article>

      {#if forecast.hasData}
        <article class="panel budget-preview-panel" aria-labelledby="budget-preview-title">
          <header class="budget-preview-head">
            <div>
              <p class="eyebrow">Cascade visuelle · {formatMoney(forecast.referenceIncome)}</p>
              <h2 id="budget-preview-title" class="section-title">
                {forecast.withholdingTotal > 0
                  ? "Du brut au reste à vivre"
                  : "Répartition avant le budget variable"}
              </h2>
            </div>
            <strong class={summary.disposable < 0 ? "waterfall-hero-val text-danger" : "waterfall-hero-val"}>
              {formatMoney(summary.disposable)}
            </strong>
          </header>

          {#if waterfallSegments.length > 0}
            <div class="waterfall-visual" role="group" aria-label="Répartition proportionnelle des revenus">
              {#each waterfallSegments as segment (segment.key)}
                <button
                  type="button"
                  class={["waterfall-seg", activeWaterfallKey === segment.key && "is-selected"]}
                  style={`width:${(segment.amount / waterfallTotal) * 100}%; background:${segment.color}; color:${segment.darkText ? "#0e2e21" : "#ffffff"}`}
                  title={`${segment.label} : ${formatMoney(segment.amount)}`}
                  onmouseenter={() => (activeWaterfallKey = segment.key)}
                  onclick={() =>
                    (activeWaterfallKey = activeWaterfallKey === segment.key ? null : segment.key)}
                >
                  {#if segment.amount / waterfallTotal >= 0.14}
                    <span>{formatMoney(segment.amount)}</span>
                  {/if}
                </button>
              {/each}
            </div>

            <div class="waterfall-chips">
              {#each waterfallSegments as segment (segment.key)}
                <button
                  type="button"
                  class={["waterfall-chip", activeWaterfallKey === segment.key && "is-selected"]}
                  onmouseenter={() => (activeWaterfallKey = segment.key)}
                  onclick={() =>
                    (activeWaterfallKey = activeWaterfallKey === segment.key ? null : segment.key)}
                >
                  <span class="waterfall-chip-head">
                    <i class="legend-dot" style={`background:${segment.color}`}></i>
                    <span>{segment.label}</span>
                  </span>
                  <strong>{formatMoney(segment.amount)}</strong>
                </button>
              {/each}
            </div>

            {#if activeWaterfall}
              <p class="waterfall-callout">
                <strong>{activeWaterfall.label} ({formatMoney(activeWaterfall.amount)}) :</strong>
                {activeWaterfall.note}
              </p>
            {/if}
          {/if}

          <details class="budget-preview-details">
            <summary>
              Voir le détail ligne par ligne ({previewLineCount} {plural(previewLineCount, "ligne", "lignes")})
            </summary>
            <div class="budget-waterfall budget-waterfall--compact">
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
                <strong>{summary.goals.savingsReserved > 0 ? `−${formatMoney(summary.goals.savingsReserved)}` : formatMoney(0)}</strong>
              </div>
              <div class="budget-waterfall-row">
                <span>Investissement</span>
                <strong>{summary.goals.investmentReserved > 0 ? `−${formatMoney(summary.goals.investmentReserved)}` : formatMoney(0)}</strong>
              </div>
              <div class="budget-waterfall-row">
                <span>Provisions</span>
                <strong>{forecast.provisionTotal > 0 ? `−${formatMoney(forecast.provisionTotal)}` : formatMoney(0)}</strong>
              </div>
              <div class="budget-waterfall-row">
                <span>Dépenses variables récurrentes</span>
                <strong>{forecast.variableTotal > 0 ? `−${formatMoney(forecast.variableTotal)}` : formatMoney(0)}</strong>
              </div>
              {#if forecast.openingBankDeficit > 0}
                <div class="budget-waterfall-row">
                  <span>Découvert bancaire (début de mois)</span>
                  <strong>−{formatMoney(forecast.openingBankDeficit)}</strong>
                </div>
              {/if}
              <div class="budget-waterfall-row budget-waterfall-row--total">
                <span>Reste à vivre</span>
                <strong class={summary.disposable < 0 ? "text-danger" : undefined}>
                  {formatMoney(summary.disposable)}
                </strong>
              </div>
            </div>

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
                Les mensualités de crédit comptent en entier dans les charges fixes, capital et intérêts compris.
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
                {trackedRows.length} catégories suivies. Cliquez une ligne pour déplier ses opérations, ou ajustez ±20 € en direct.
              </p>
            </div>
          </header>
          <div class="budget-table">
            <div class="budget-table-head" aria-hidden="true">
              <span>Catégorie</span>
              <span>Dépensé / budget</span>
              <span>Reste</span>
            </div>
            {#if trackedRows.length === 0}
              <p class="empty-inline">Aucune catégorie budgétée pour ce mois.</p>
            {:else}
              {#each trackedRows as row (row.category.id)}
                {const isExpanded = $derived(expandedCategoryId === row.category.id)}
                {const catOps = $derived(isExpanded ? categoryTransactions(row.category.id) : [])}
                <div class={["budget-item", row.over && "is-over", isExpanded && "is-expanded"]}>
                  <div class="budget-item-main">
                    <button
                      type="button"
                      class="budget-expand-btn"
                      aria-expanded={isExpanded}
                      onclick={() =>
                        (expandedCategoryId = isExpanded ? null : row.category.id)}
                    >
                      <span class="category-inline">
                        <i class="cat-dot" style={`--cat:${row.category.color}`}></i>
                        {row.category.name}
                      </span>
                      <ChevronDown class={isExpanded ? "is-rotated" : undefined} size={13} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </div>
                  <div class="budget-item-spent budget-item-spent--inline">
                    <span>{formatMoney(row.spent)}</span>
                    <span class="budget-inline-stepper">
                      <button
                        type="button"
                        class="icon-button icon-button--tiny"
                        disabled={app.saving || row.budget <= 0}
                        aria-label={`Réduire le budget ${row.category.name} de 20 €`}
                        onclick={() => void adjustCategoryBudget(row.category.id, -20)}
                      >
                        <Minus size={12} strokeWidth={2} aria-hidden="true" />
                      </button>
                      <span class="budget-inline-amount">{formatMoney(row.budget)}</span>
                      <button
                        type="button"
                        class="icon-button icon-button--tiny"
                        disabled={app.saving}
                        aria-label={`Augmenter le budget ${row.category.name} de 20 €`}
                        onclick={() => void adjustCategoryBudget(row.category.id, 20)}
                      >
                        <Plus size={12} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                  <div class="budget-item-left">
                    {#if row.remaining < 0}
                      −{formatMoneyAbs(row.remaining)}
                    {:else}
                      {formatMoney(row.remaining)}
                    {/if}
                  </div>
                  <div class="budget-item-bar">
                    <div class="meter meter--thin" aria-hidden="true">
                      <span class={row.over ? "is-over" : undefined} style={`width: ${Math.min(100, row.percent)}%`}></span>
                    </div>
                  </div>
                  {#if isExpanded}
                    <div class="budget-drilldown">
                      {#if catOps.length === 0}
                        <p class="empty-inline">Aucune opération enregistrée dans cette catégorie sur ce mois.</p>
                      {:else}
                        <ul class="budget-drilldown-list">
                          {#each catOps as op (op.id)}
                            <li>
                              <button
                                type="button"
                                class="budget-drilldown-row"
                                onclick={() => openModal({ type: "transaction", transaction: op })}
                              >
                                <span class="op-date">{formatDateShort(op.date)}</span>
                                <span class="budget-drilldown-label">{op.label}</span>
                                <strong class="amount">{formatSignedMoney(transactionDisplayAmount(op), 2)}</strong>
                              </button>
                            </li>
                          {/each}
                        </ul>
                      {/if}
                    </div>
                  {/if}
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
              onclick={() => navigate("finance-settings")}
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
            {formatNumber(summary.goals.emergencyMonths, 0)} mois de dépenses.
            {#if summary.goals.emergencyReached}
              Objectif atteint.
            {:else}
              Il manque {formatMoney(summary.goals.emergencyRemaining)}.
            {/if}
            {#if summary.goals.savingsReserved > 0}
              Réservé ce mois : {formatMoney(summary.goals.savingsReserved)}.
            {/if}
          </p>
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
              Réservé au budget : {formatMoney(summary.goals.investmentReserved)}.
              {#if summary.goals.investmentTopUp > 0}
                Dont {formatMoney(summary.goals.investmentTopUp)} à virer vers un placement.
              {/if}
            </p>
          {:else}
            <p class="goal-meta">Aucun pourcentage d’investissement défini.</p>
          {/if}
        </section>

        <details class="goal-help-details">
          <summary>Comment sont calculés ces objectifs ?</summary>
          <p class="goal-meta">
            Recommandation : {formatMoney(summary.goals.savingsMonthlyGoal)} d’épargne, puis
            {formatMoney(summary.goals.investmentRecommended)} d’investissement. Les objectifs sont
            réservés après les charges fixes, les dépenses variables récurrentes, le découvert et
            les provisions, avant le budget variable.
          </p>
        </details>
      </article>

      <article class="panel next-month-card">
        <p class="eyebrow">{nextMonthName}</p>
        <h2 class="section-title">Préparer le mois prochain</h2>
        {#if nextMonthIsReady}
          <p class="section-sub">
            Le budget variable de {nextMonthName.toLowerCase()} est déjà défini.
          </p>
          <div class="next-month-rows">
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
            <div><span>Revenus repris</span><strong>{formatMoney(summary.netIncome)}</strong></div>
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
                  <span>Réduisez les montants prévus ou vérifiez vos charges fixes.</span>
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
                <strong>{respectedCount} {plural(respectedCount, "catégorie", "catégories")} sur {trackedRows.length} respectées</strong>
                <span>Suivi des dépenses variables budgétées ce mois-ci.</span>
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
