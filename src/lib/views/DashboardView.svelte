<script lang="ts">
  import {
    ArrowDownRight,
    ArrowRight,
    ArrowUpRight,
    ChartCandlestick,
    Check,
    CircleCheck,
    Info,
    Plus,
    RefreshCw,
    Repeat2,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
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
    formatPercent,
    formatQuantity,
    formatQuoteTimestamp,
    formatSignedMoney,
    formatUnitPrice,
    monthTransactions,
    netWorth,
    peaSummary,
    pendingRecurrences,
    plural,
    previousSnapshot,
    snapshotSeries,
    snapshotXAxis,
    transactionCategory,
    transactionDisplayAmount,
    treasurySummary,
    upcomingRecurring,
  } from "../domain";
  import {
    app,
    handleMutation,
    navigate,
    openModal,
    refreshMarketQuotes,
    showToast,
  } from "../store.svelte";

  type HistoryRange = "6M" | "1Y" | "ALL";

  const data = $derived(app.data!);
  let historyRange = $state<HistoryRange>("1Y");

  const totals = $derived(assetsAndLiabilities(data));
  const treasury = $derived(treasurySummary(data));
  const currentWorth = $derived(netWorth(data));
  const previous = $derived(previousSnapshot(data));
  const change = $derived(currentNetWorthChange(data));
  const changePercent = $derived(previous && previous.value !== 0 ? (change / previous.value) * 100 : null);
  const historyLimit = $derived(historyRange === "6M" ? 6 : historyRange === "1Y" ? 12 : 120);
  const snapshots = $derived(snapshotSeries(data, historyLimit));
  const hasHistory = $derived(snapshots.length > 1);
  const netWorthAxis = $derived(makeAxis(snapshots.map((snapshot) => snapshot.value), 4));
  const netWorthChart: LineChartSpec = $derived.by(() => ({
    theme: "dark",
    series: [{ values: snapshots.map((snapshot) => snapshot.value), active: true }],
    yMin: netWorthAxis.min,
    yMax: netWorthAxis.max,
    yTicks: netWorthAxis.ticks,
    xTicks: snapshotXAxis(snapshots.map((snapshot) => snapshot.month)),
    pointLabels: snapshots.map((snapshot) => formatMonthLong(snapshot.month)),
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
  const monthPacing = $derived.by(() => {
    if (app.month !== data.currentMonth) return null;
    const [year, monthNum] = app.month.split("-").map(Number);
    const totalDays = new Date(year, monthNum, 0).getDate();
    const todayDay = Math.min(totalDays, Math.max(1, Number(data.today.slice(8, 10)) || 1));
    const percent = Math.round((todayDay / Math.max(totalDays, 1)) * 100);
    return { day: todayDay, totalDays, percent };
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
  const pending = $derived(pendingRecurrences(data));
  const dueCount = $derived(dueRecurrenceCount(data));
  const monthLabelLower = $derived(formatMonthLong(app.month).toLowerCase());
  const pea = $derived(peaSummary(data));
  const peaSubtitle = $derived.by(() => {
    if (pea.envelopes.length === 0) return "";
    const label =
      pea.envelopes.length === 1
        ? pea.envelopes[0].name
        : `${pea.envelopes.length} enveloppes PEA`;
    const quoteStamp = formatQuoteTimestamp(pea.latestQuotedAt, data.today);
    if (quoteStamp) {
      return `${label} · cours Yahoo Finance (${quoteStamp})`;
    }
    if (pea.trackedCount > 0) {
      return `${label} · ${pea.trackedCount} ${plural(pea.trackedCount, "support coté", "supports cotés")}`;
    }
    return `${label} · valeurs saisies manuellement`;
  });

  function editPeaEnvelope(envelopeId?: number): void {
    const target =
      (envelopeId != null
        ? pea.envelopes.find((env) => env.id === envelopeId)
        : pea.envelopes[0]) ?? undefined;
    openModal({ type: "envelope", envelope: target, presetKind: "pea" });
  }

  async function confirmFirstDue(): Promise<void> {
    const first = pending[0];
    if (!first) return;
    const ok = await handleMutation(() => api.postRecurrence(first.recurrence.id));
    if (ok) showToast(`Échéance « ${first.recurrence.label} » enregistrée.`);
  }

  async function confirmAllDue(): Promise<void> {
    if (dueCount === 0) return;
    const count = dueCount;
    const ok = await handleMutation(() => api.postDueRecurrences());
    if (ok) {
      showToast(`${count} ${plural(count, "échéance enregistrée", "échéances enregistrées")}.`);
    }
  }
</script>

<section class="view is-active" data-view-panel="dashboard">
  {#if dueCount > 0}
    <aside class="panel action-inbox" aria-label="Actions prioritaires du jour">
      <div class="action-inbox-copy">
        <span class="action-inbox-badge" aria-hidden="true">{dueCount}</span>
        <div>
          <strong>
            À traiter aujourd’hui : {dueCount} {plural(dueCount, "échéance en attente", "échéances en attente")}
          </strong>
          <span>
            {pending.slice(0, 3).map((item) => item.recurrence.label).join(" · ")}
            {#if pending.length > 3} et {pending.length - 3} autres{/if}
          </span>
        </div>
      </div>
      <div class="action-inbox-buttons">
        {#if pending[0]}
          <button
            class="btn btn--outline btn--sm"
            type="button"
            disabled={app.saving}
            onclick={() => void confirmFirstDue()}
          >
            Confirmer « {pending[0].recurrence.label} »
          </button>
        {/if}
        <button
          class="btn btn--primary btn--sm"
          type="button"
          disabled={app.saving}
          onclick={() => void confirmAllDue()}
        >
          <Check size={14} strokeWidth={2} aria-hidden="true" />
          Tout confirmer
        </button>
      </div>
    </aside>
  {/if}

  <div class="overview-grid">
    <article class="panel panel--dark networth-card">
      <div class="card-head">
        <div>
          <p class="eyebrow eyebrow--light">Patrimoine net</p>
          <p class="hero-figure">{formatMoney(currentWorth)}</p>
        </div>
        {#if hasHistory}
          <div class="hero-range-switch" role="group" aria-label="Période de la courbe">
            <button
              class={["hero-range-btn", historyRange === "6M" && "is-active"]}
              type="button"
              onclick={() => (historyRange = "6M")}
            >6M</button>
            <button
              class={["hero-range-btn", historyRange === "1Y" && "is-active"]}
              type="button"
              onclick={() => (historyRange = "1Y")}
            >1A</button>
            <button
              class={["hero-range-btn", historyRange === "ALL" && "is-active"]}
              type="button"
              onclick={() => (historyRange = "ALL")}
            >Max</button>
          </div>
        {:else}
          <span class="hero-period">Historique</span>
        {/if}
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

        <div class="pacing-meter-wrap">
          <div class="meter meter--budget" role="progressbar" aria-label="Budget consommé" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, Math.round(budget.percent))}>
            <span class={budget.remaining < 0 ? "is-over" : undefined} style={`width: ${Math.min(100, budget.percent)}%`}></span>
          </div>
          {#if monthPacing}
            <div
              class="pacing-marker"
              style={`left: ${monthPacing.percent}%`}
              title={`Repère calendrier : jour ${monthPacing.day} sur ${monthPacing.totalDays} (${monthPacing.percent} % du mois écoulé)`}
            >
              <span class="pacing-badge">J{monthPacing.day}</span>
            </div>
          {/if}
        </div>
        {#if monthPacing}
          <p class="pacing-caption">
            {#if budget.percent <= monthPacing.percent + 2}
              <span class="is-positive">Rythme sain</span> · {Math.round(budget.percent)} % consommés pour {monthPacing.percent} % du mois écoulé.
            {:else}
              <span class="hint--warn">Rythme soutenu</span> · {Math.round(budget.percent)} % consommés à {monthPacing.percent} % du mois.
            {/if}
          </p>
        {/if}

        <div class="glance-list">
          {#if glanceRows.length === 0}
            <p class="empty-inline">Aucune dépense variable enregistrée sur ce mois.</p>
          {:else}
            {#each glanceRows as row (row.category.id)}
              <button
                type="button"
                class={["glance-row glance-row--interactive", row.over && "is-over"]}
                onclick={() => navigate("budgets")}
              >
                <div class="glance-row-head">
                  <span class="category-inline"><i class="cat-dot" style={`--cat:${row.category.color}`}></i>{row.category.name}</span>
                  <span class="glance-value">{formatMoney(row.spent)} / {formatMoney(row.budget)}</span>
                </div>
                <div class="meter meter--thin">
                  <span class={row.over ? "is-over" : undefined} style={`width: ${Math.min(100, row.percent)}%`}></span>
                </div>
              </button>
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

  <article class="panel pea-dashboard-card" aria-label="Placements PEA">
    {#if pea.envelopes.length === 0}
      <div class="pea-empty-banner">
        <div class="pea-head-identity">
          <span class="envelope-badge envelope-badge--pea">
            <ChartCandlestick size={17} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div>
            <p class="eyebrow">Placements PEA</p>
            <h2 class="section-title">Suivez vos supports PEA et leur plus/moins-value en direct</h2>
            <p class="section-sub">
              Ajoutez votre PEA avec le code ISIN ou ticker de chaque support, vos quantités et vos montants achetés.
            </p>
          </div>
        </div>
        <button
          class="btn btn--soft btn--sm"
          type="button"
          onclick={() => openModal({ type: "envelope", presetKind: "pea" })}
        >
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
          Configurer mon PEA
        </button>
      </div>
    {:else}
      <header class="pea-card-head">
        <div class="pea-head-identity">
          <span class="envelope-badge envelope-badge--pea">
            <ChartCandlestick size={17} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div>
            <p class="eyebrow">Placements PEA</p>
            <h2 class="section-title">
              {formatMoney(pea.supportsValue, 2)}
              <span class="pea-hero-caption">de supports cotés</span>
            </h2>
            <p class="section-sub">{peaSubtitle}</p>
          </div>
        </div>

        <div class="pea-head-actions">
          <span class={`status ${pea.gain >= 0 ? "status--good" : "status--warn"}`}>
            {#if pea.gain >= 0}
              <ArrowUpRight size={13} strokeWidth={1.85} aria-hidden="true" />
            {:else}
              <ArrowDownRight size={13} strokeWidth={1.85} aria-hidden="true" />
            {/if}
            {formatSignedMoney(pea.gain, 2)} ({pea.gain >= 0 ? "+" : ""}{formatPercent(pea.gainPercent, 1)})
          </span>

          {#if pea.trackedCount > 0}
            <button
              class="btn btn--outline btn--sm"
              type="button"
              disabled={app.quotesRefreshing}
              onclick={() => void refreshMarketQuotes({ force: true })}
            >
              <RefreshCw
                size={13}
                strokeWidth={1.85}
                class={app.quotesRefreshing ? "is-spinning" : undefined}
                aria-hidden="true"
              />
              <span>{app.quotesRefreshing ? "Actualisation…" : "Actualiser les cours"}</span>
            </button>
          {/if}

          <button
            class="btn btn--soft btn--sm"
            type="button"
            onclick={() => editPeaEnvelope()}
          >
            Gérer les supports
          </button>
        </div>
      </header>

      <div class="pea-kpi-grid">
        <div class="pea-kpi">
          <span>Valeur actuelle des supports</span>
          <strong>{formatMoney(pea.supportsValue, 2)}</strong>
        </div>
        <div class="pea-kpi">
          <span>
            {pea.basisMode === "contributions"
              ? "Versements cumulés"
              : pea.basisMode === "partial_supports"
                ? "Montant acheté (lignes renseignées)"
                : "Montant total acheté"}
          </span>
          <strong>{formatMoney(pea.investedBasis, 2)}</strong>
        </div>
        <div class="pea-kpi">
          <span>Plus / moins-value latente</span>
          <strong class={pea.gain >= 0 ? "is-positive" : "text-danger"}>
            {formatSignedMoney(pea.gain, 2)}
            <small>({pea.gain >= 0 ? "+" : ""}{formatPercent(pea.gainPercent, 1)})</small>
          </strong>
        </div>
        <div class="pea-kpi">
          <span>Total PEA{pea.cashValue > 0 ? " (avec espèces)" : ""}</span>
          <strong>
            {formatMoney(pea.totalValue, 2)}
            {#if pea.cashValue > 0}
              <small>dont {formatMoney(pea.cashValue, 0)} espèces</small>
            {/if}
          </strong>
        </div>
      </div>

      {#if pea.supports.length === 0}
        <p class="empty-inline pea-empty-supports">
          Aucun support hors liquidités sur ce PEA.
          <button class="text-link" type="button" onclick={() => editPeaEnvelope()}>
            Ajouter vos lignes PEA <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </p>
      {:else}
        <div class="allocation-bar allocation-bar--support pea-allocation-bar" aria-hidden="true">
          {#each pea.supports as row (row.support.id)}
            <span style={`width: ${row.weightPercent}%; background: ${row.support.color}`}></span>
          {/each}
        </div>

        <div class="pea-supports-table" role="table" aria-label="Détail des supports PEA">
          <div class="pea-supports-head" role="row">
            <span role="columnheader">Support</span>
            <span role="columnheader" class="num">PRU → Cours</span>
            <span role="columnheader" class="num">Acheté</span>
            <span role="columnheader" class="num">Valeur actuelle</span>
            <span role="columnheader" class="num">+/- value</span>
          </div>

          {#each pea.supports as row (row.support.id)}
            <div class="pea-support-line" role="row">
              <div class="pea-support-identity" role="cell">
                <i class="legend-dot" style={`background:${row.support.color}`}></i>
                <div class="pea-support-copy">
                  <div class="pea-support-title-row">
                    <strong>{row.support.name}</strong>
                    {#if row.tickerLabel}
                      <span class="ticker-pill">{row.tickerLabel}</span>
                    {/if}
                    {#if pea.envelopes.length > 1}
                      <span class="pea-env-tag">{row.envelopeName}</span>
                    {/if}
                  </div>
                  <span class="pea-support-meta">
                    {#if row.quantity !== null}
                      {formatQuantity(row.quantity)} {plural(row.quantity, "part", "parts")} ·
                    {/if}
                    {formatPercent(row.weightPercent, 0)} des supports
                  </span>
                </div>
              </div>

              <div class="pea-support-cell num" role="cell" data-label="PRU → Cours">
                {#if row.pru !== null && row.unitPrice !== null}
                  <span>{formatUnitPrice(row.pru)} → <strong>{formatUnitPrice(row.unitPrice)}</strong></span>
                {:else if row.unitPrice !== null}
                  <span>Cours <strong>{formatUnitPrice(row.unitPrice)}</strong></span>
                {:else}
                  <span class="pea-muted-cell">Saisie manuelle</span>
                {/if}
              </div>

              <div class="pea-support-cell num" role="cell" data-label="Acheté">
                {#if row.investedAmount !== null}
                  <span>{formatMoney(row.investedAmount, 2)}</span>
                {:else}
                  <button
                    class="link-button pea-fill-cost"
                    type="button"
                    onclick={() => editPeaEnvelope(row.envelopeId)}
                  >
                    Renseigner
                  </button>
                {/if}
              </div>

              <div class="pea-support-cell num" role="cell" data-label="Valeur actuelle">
                <strong>{formatMoney(row.currentValue, 2)}</strong>
              </div>

              <div class="pea-support-cell pea-support-gain num" role="cell" data-label="+/- value">
                {#if row.gain !== null}
                  <strong class={row.gain >= 0 ? "is-positive" : "text-danger"}>
                    {formatSignedMoney(row.gain, 2)}
                  </strong>
                  {#if row.gainPercent !== null}
                    <span class={["pea-gain-pill", row.gain >= 0 ? "is-up" : "is-down"]}>
                      {row.gain >= 0 ? "+" : ""}{formatPercent(row.gainPercent, 1)}
                    </span>
                  {/if}
                {:else}
                  <span class="pea-muted-cell">—</span>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}

      <footer class="pea-card-foot">
        <span class="fine-print">
          {#if pea.missingCostCount > 0 && pea.supports.length > 0}
            {pea.missingCostCount} {plural(pea.missingCostCount, "ligne sans montant acheté", "lignes sans montant acheté")} — renseignez le PRU ou le montant investi pour affiner la +/- value par support.
          {:else if pea.trackedCount === 0 && pea.supports.length > 0}
            Ajoutez un code ISIN ou ticker Euronext (ex. <code>CW8.PA</code>) sur vos lignes pour récupérer les cours automatiquement.
          {:else}
            Valorisation calculée sur vos quantités × dernier cours récupéré.
          {/if}
        </span>
        <button class="text-link" type="button" onclick={() => navigate("investissements")}>
          Tous les placements <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </footer>
    {/if}
  </article>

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

    <div class="stack">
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
  </div>
</section>
