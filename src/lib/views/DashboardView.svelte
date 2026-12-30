<script lang="ts">
  import {
    ArrowDownRight,
    ArrowRight,
    ArrowUpRight,
    CircleCheck,
    Info,
    Repeat2,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import Chart from "../components/Chart.svelte";
  import { makeAxis, type LineChartSpec } from "../charts";
  import {
    assetsAndLiabilities,
    budgetSummary,
    currentNetWorthChange,
    dueRecurrenceCount,
    formatDateChip,
    formatDateLong,
    formatMoney,
    formatMoneyAbs,
    formatMonthLong,
    formatNumber,
    formatSignedMoney,
    monthTransactions,
    netWorth,
    plural,
    previousSnapshot,
    snapshotSeries,
    snapshotXAxis,
    transactionCategory,
    transactionDisplayAmount,
    treasurySummary,
    upcomingRecurring,
  } from "../domain";
  import { app, navigate } from "../store.svelte";

  const data = $derived(app.data!);
  const totals = $derived(assetsAndLiabilities(data));
  const treasury = $derived(treasurySummary(data));
  const currentWorth = $derived(netWorth(data));
  const previous = $derived(previousSnapshot(data));
  const change = $derived(currentNetWorthChange(data));
  const changePercent = $derived(previous && previous.value !== 0 ? (change / previous.value) * 100 : null);
  const snapshots = $derived(snapshotSeries(data, 12));
  const hasHistory = $derived(snapshots.length > 1);
  const netWorthAxis = $derived(makeAxis(snapshots.map((snapshot) => snapshot.value), 4));
  const netWorthChart: LineChartSpec = $derived.by(() => ({
    theme: "dark",
    series: [{ values: snapshots.map((snapshot) => snapshot.value), active: true }],
    yMin: netWorthAxis.min,
    yMax: netWorthAxis.max,
    yTicks: netWorthAxis.ticks,
    xTicks: snapshotXAxis(snapshots.map((snapshot) => snapshot.month)),
    area: true,
    left: 42,
    right: 12,
    bottom: 25,
  }));

  const budget = $derived(budgetSummary(data, app.month));
  const periodNote = $derived.by(() => {
    if (app.month === data.currentMonth) {
      return `Il reste ${budget.daysLeft} ${plural(budget.daysLeft, "jour", "jours")}.`;
    }
    return app.month < data.currentMonth ? "Mois clôturé." : "Mois à venir.";
  });
  const monthName = $derived(formatMonthLong(app.month).split(" ")[0] || "");
  const monthTitle = $derived(`Budget variable de ${monthName.toLowerCase()} ${app.month.slice(0, 4)}`);
  const glanceRows = $derived(
    budget.rows
      .filter((row) => row.budget > 0 || row.spent > 0)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, 4)
  );
  const budgetStatus = $derived.by(() => {
    if (budget.overCategories.length > 0) {
      return {
        tone: "warn",
        label: `${budget.overCategories.length} ${plural(budget.overCategories.length, "dépassement", "dépassements")}`,
      };
    }
    if (budget.margin < 0) {
      return { tone: "warn", label: "Budget à rééquilibrer" };
    }
    return { tone: "good", label: "Dans le budget" };
  });
  const firstOver = $derived(budget.overCategories[0]);

  const recentOperations = $derived(monthTransactions(data, app.month).slice(0, 6));
  const movableCount = $derived(monthTransactions(data, app.month).length);
  const upcoming = $derived(upcomingRecurring(data, 14).slice(0, 4));
  const dueCount = $derived(dueRecurrenceCount(data));
  const monthLabelLower = $derived(formatMonthLong(app.month).toLowerCase());
</script>

<section class="view is-active" data-view-panel="dashboard">
  <div class="overview-grid">
    <article class="panel panel--dark networth-card">
      <div class="card-head">
        <div>
          <p class="eyebrow eyebrow--light">Patrimoine net</p>
          <p class="hero-figure">{formatMoney(currentWorth)}</p>
        </div>
        <span class="hero-period">{hasHistory ? "12 mois" : "Historique"}</span>
      </div>
      {#if previous}
        <p class="hero-change">
          <span class="hero-delta">
            {#if change >= 0}
              <ArrowUpRight size={14} strokeWidth={1.8} aria-hidden="true" />
            {:else}
              <ArrowDownRight size={14} strokeWidth={1.8} aria-hidden="true" />
            {/if}
            {change >= 0 ? "+" : ""}{formatMoney(change)}
          </span>
          <span>sur le mois</span>
          <span class="hero-sep" aria-hidden="true"></span>
          {#if changePercent !== null}
            <span>{change >= 0 ? "+" : ""}{formatNumber(changePercent, 1)}{"\u00A0"}%</span>
            <span class="hero-sep" aria-hidden="true"></span>
          {/if}
          <span>au {formatDateLong(data.today)}</span>
        </p>
      {:else}
        <p class="hero-change"><span>Données au {formatDateLong(data.today)}</span></p>
      {/if}
      {#if hasHistory}
        <Chart
          spec={netWorthChart}
          label="Évolution du patrimoine net sur les derniers mois."
          className="chart-wrap--dark chart-wrap--networth"
        />
      {:else}
        <div class="chart-empty chart-empty--dark">
          L’historique se construira au fil des mois.
        </div>
      {/if}
      <div class="hero-footer">
        <div class="hero-metric"><span>Placements et biens</span><strong>{formatMoney(totals.assets)}</strong></div>
        <div class="hero-metric"><span>Passifs</span><strong>{formatMoney(totals.liabilities)}</strong></div>
        <div class="hero-metric"><span>Trésorerie disponible</span><strong>{formatMoney(treasury.available)}</strong></div>
        <button class="hero-link" type="button" onclick={() => navigate("patrimoine")}>
          Voir le patrimoine <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </article>

    <article class="panel budget-glance">
      {#if budget.hasBudget}
        <div class="card-head">
          <div>
            <p class="eyebrow">{monthTitle}</p>
            <h2 class="card-title">
              {#if budget.remaining < 0}
                Il manque {formatMoneyAbs(budget.remaining)}
              {:else}
                Il reste {formatMoney(budget.remaining)}
              {/if}
            </h2>
          </div>
          <span class={`status status--${budgetStatus.tone}`}>
            {#if budgetStatus.tone === "warn"}
              <TriangleExclamationPoint size={13} strokeWidth={1.8} aria-hidden="true" />
            {:else}
              <CircleCheck size={13} strokeWidth={1.8} aria-hidden="true" />
            {/if}
            {budgetStatus.label}
          </span>
        </div>
        <p class="section-sub">
          {formatMoney(budget.totalSpent)} dépensés sur {formatMoney(budget.totalBudget)} de budget
          variable. Reste à vivre : {formatMoney(budget.disposable)}. {periodNote}
        </p>
        <div class="meter meter--budget" role="progressbar" aria-label="Budget consommé" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, Math.round(budget.percent))}>
          <span class={budget.remaining < 0 ? "is-over" : undefined} style={`width: ${Math.min(100, budget.percent)}%`}></span>
        </div>
        <div class="glance-list">
          {#if glanceRows.length === 0}
            <p class="empty-inline">Aucune dépense variable enregistrée sur ce mois.</p>
          {:else}
            {#each glanceRows as row (row.category.id)}
              <div class={["glance-row", row.over && "is-over"]}>
                <div class="glance-row-head">
                  <span class="category-inline"><i class="cat-dot" style={`--cat:${row.category.color}`}></i>{row.category.name}</span>
                  <span class="glance-value">{formatMoney(row.spent)} / {formatMoney(row.budget)}</span>
                </div>
                <div class="meter meter--thin">
                  <span class={row.over ? "is-over" : undefined} style={`width: ${Math.min(100, row.percent)}%`}></span>
                </div>
              </div>
            {/each}
          {/if}
        </div>
        <div class="card-foot">
          {#if budget.margin < 0}
            <span class="hint hint--warn">
              <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
              Le budget variable dépasse le reste à vivre de {formatMoneyAbs(budget.margin)}
            </span>
          {:else if firstOver}
            <span class="hint hint--warn">
              <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
              {firstOver.category.name} dépasse de {formatMoneyAbs(firstOver.remaining)}
            </span>
          {:else}
            <span class="hint"><CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />Aucun dépassement</span>
          {/if}
          <button class="text-link" type="button" onclick={() => navigate("budgets")}>
            Ouvrir le budget <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      {:else}
        <div class="card-head">
          <div>
            <p class="eyebrow">{monthTitle}</p>
            <h2 class="card-title">Pas encore de budget variable</h2>
          </div>
        </div>
        <p class="section-sub">
          {#if budget.disposable > 0}
            Répartissez votre reste à vivre de {formatMoney(budget.disposable)} entre vos dépenses
            variables.
          {:else}
            Définissez vos montants de dépenses variables pour voir ce qu’il reste à dépenser.
          {/if}
        </p>
        <div class="budget-empty">
          <span class="empty-icon"><Info size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Un budget clair, mois par mois</strong>
          <span>Ajoutez vos dépenses variables prévues et suivez leur progression.</span>
          <button class="btn btn--soft btn--sm" type="button" onclick={() => navigate("budgets")}>
            Définir le budget variable
          </button>
        </div>
      {/if}
    </article>
  </div>

  <div class="dashboard-grid">
    <article class="panel panel--table">
      <header class="section-head">
        <div>
          <h2 class="section-title">Dernières opérations</h2>
          <p class="section-sub">
            {movableCount} {plural(movableCount, "mouvement", "mouvements")} en {monthLabelLower}
          </p>
        </div>
        <button class="text-link" type="button" onclick={() => navigate("operations")}>
          Tout voir <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>
      <div class="table-wrap">
        <table class="ledger ledger--compact">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Libellé</th>
              <th scope="col">Catégorie</th>
              <th scope="col" class="num">Montant</th>
            </tr>
          </thead>
          <tbody>
            {#if recentOperations.length === 0}
              <tr class="empty-row"><td colspan="4">Aucune opération sur ce mois.</td></tr>
            {:else}
              {#each recentOperations as transaction (transaction.id)}
                {const category = $derived(transactionCategory(data, transaction))}
                <tr>
                  <td class="op-date">{formatDateChip(transaction.date).day} {formatDateChip(transaction.date).month}</td>
                  <td>
                    <span class="op-label">
                      {transaction.label}
                      {#if transaction.recurring}
                        <span class="recurring-mark" title="Opération récurrente">
                          <Repeat2 size={13} strokeWidth={1.8} aria-hidden="true" />
                        </span>
                      {/if}
                    </span>
                  </td>
                  <td>
                    <span class="category-chip"><i class="cat-dot" style={`--cat:${category.color}`}></i>{category.name}</span>
                  </td>
                  <td class="num">
                    <span class={`amount${transaction.kind === "income" ? " amount--income" : transaction.kind === "transfer" ? " amount--transfer" : ""}`}>
                      {formatSignedMoney(transactionDisplayAmount(transaction), 2)}
                    </span>
                  </td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </article>

    <div class="panel upcoming-card">
      <header class="section-head">
        <div>
          <h2 class="section-title">À venir</h2>
          <p class="section-sub">Prochains 14 jours</p>
        </div>
      </header>
      {#if upcoming.length === 0}
        <div class="upcoming-empty">
          <span class="empty-icon"><Repeat2 size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Aucune échéance dans les 14 prochains jours</strong>
          <span>
            {#if dueCount > 0}
              Des échéances sont en attente de confirmation.
            {:else}
              Les récurrences actives apparaîtront ici.
            {/if}
          </span>
        </div>
      {:else}
        <div class="upcoming-list">
          {#each upcoming as item (item.recurrence.id)}
            {const chip = $derived(formatDateChip(item.date))}
            <div class="upcoming-item">
              <div class="date-chip"><strong>{chip.day}</strong><span>{chip.month}</span></div>
              <div class="upcoming-copy"><strong>{item.label}</strong><span>{item.category}</span></div>
              <span class={`amount${item.kind === "transfer" ? " amount--transfer" : item.kind === "income" ? " amount--income" : ""}`}>
                {formatMoney(item.amount, 2)}
              </span>
            </div>
          {/each}
        </div>
      {/if}
      <div class="upcoming-note">
        <Repeat2 size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>
          {#if dueCount > 0}
            {dueCount} {plural(dueCount, "échéance est à enregistrer", "échéances sont à enregistrer")}.
          {:else}
            Les échéances viennent des récurrences actives.
          {/if}
        </span>
        <button class="link-button" type="button" onclick={() => navigate("recurrences")}>
          Gérer les récurrences
        </button>
      </div>
    </div>
  </div>
</section>
