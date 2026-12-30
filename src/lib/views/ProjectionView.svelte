<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import Chart from "../components/Chart.svelte";
  import { makeAxis, type LineChartSpec } from "../charts";
  import {
    PROJECTION_SCENARIOS,
    formatMoney,
    formatMonthLong,
    formatPercent,
    formatSignedMoney,
    getProjection,
    projectionXAxis,
    type ProjectionMilestone,
    type ProjectionScenarioKey,
  } from "../domain";
  import { app, navigate } from "../store.svelte";

  const data = $derived(app.data!);
  let scenario = $state<ProjectionScenarioKey>("realiste");
  const projections = $derived(PROJECTION_SCENARIOS.map((item) => getProjection(data, item.key)));
  const active = $derived(projections.find((projection) => projection.key === scenario) || projections[1]);
  const allValues = $derived(projections.flatMap((projection) => projection.series));
  const axis = $derived(makeAxis(allValues, 5));
  const chartSpec: LineChartSpec = $derived.by(() => ({
    theme: "light",
    series: projections.map((projection) => ({
      key: projection.key,
      label: projection.label,
      values: projection.series,
      active: projection.key === scenario,
    })),
    yMin: axis.min,
    yMax: axis.max,
    yTicks: axis.ticks,
    xTicks: projectionXAxis(active.months),
    area: true,
    endLabels: true,
    left: 44,
    right: 84,
    bottom: 27,
  }));
  const milestones: ProjectionMilestone[] = $derived.by(() => [
    active.targetMilestone,
    ...active.creditMilestones,
  ]);
  const monthLabel = $derived(formatMonthLong(data.currentMonth));
  const monthsLabel = $derived(
    `${formatMonthLong(active.months[0])} → ${formatMonthLong(active.months[active.months.length - 1])}`
  );
</script>

<section class="view is-active" data-view-panel="projection">
  <div class="projection-grid">
    <article class="panel projection-chart-panel">
      <header class="projection-head">
        <div>
          <p class="eyebrow">Projection du patrimoine</p>
          <h2 class="projection-heading">Dans 12 mois, {formatMoney(active.final)}</h2>
          <p class="section-sub">
            Scénario <strong>{active.label.toLowerCase()}</strong> : {formatSignedMoney(active.delta, 0)}, soit
            {formatPercent(active.percent, 1)} par rapport à aujourd’hui.
          </p>
        </div>
        <div class="segmented-control" role="group" aria-label="Choisir un scénario">
          {#each projections as projection (projection.key)}
            <button
              class={`segmented-button${projection.key === scenario ? " is-active" : ""}`}
              type="button"
              aria-pressed={projection.key === scenario}
              onclick={() => (scenario = projection.key)}
            >
              {projection.label}
            </button>
          {/each}
        </div>
      </header>
      <Chart
        spec={chartSpec}
        label="Projection du patrimoine net dans douze mois selon trois scénarios."
        className="chart-wrap--projection"
      />
      <p class="chart-caption">{monthsLabel}. Trait plein : scénario sélectionné.</p>
    </article>

    <div class="panel projection-side">
      <p class="eyebrow">Hypothèses du scénario</p>
      <h2 class="section-title">Ce qui fait bouger la trajectoire</h2>
      <div class="assumption-list">
        <div>
          <span>Épargne mensuelle</span>
          <strong>{formatMoney(active.savingsMonthly)}</strong>
        </div>
        <div>
          <span>Rendement annuel des placements</span>
          <strong>{formatPercent(active.annualReturn, 1)}</strong>
        </div>
        <div>
          <span>Capital des crédits remboursé</span>
          <strong>{formatMoney(active.principalTotal)} sur 12 mois</strong>
        </div>
      </div>
      <div class="projection-breakdown">
        <h3>Composition de la progression</h3>
        <ul class="breakdown-list">
          <li>
            <span class="breakdown-label"><i class="legend-dot legend-dot--forest"></i>Épargne mise de côté</span>
            <strong>{formatMoney(active.savingsTotal)}</strong>
          </li>
          <li>
            <span class="breakdown-label"><i class="legend-dot legend-dot--slate"></i>Capital des crédits remboursé</span>
            <strong>{formatMoney(active.principalTotal)}</strong>
          </li>
          <li>
            <span class="breakdown-label"><i class="legend-dot legend-dot--gold"></i>Rendement des placements</span>
            <strong class={active.investmentGain < 0 ? "text-danger" : undefined}>{formatMoney(active.investmentGain)}</strong>
          </li>
        </ul>
      </div>
      <p class="fine-print">
        Hypothèses indicatives, pas une garantie de performance. L’épargne mensuelle est calculée à
        partir de votre budget variable et de vos charges fixes de {monthLabel.toLowerCase()}.
      </p>
      <button class="text-link" type="button" onclick={() => navigate("budgets")}>
        Ajuster le budget variable qui alimente cette projection <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  </div>

  {#if milestones.length > 0}
    <article class="panel milestones-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Les prochains repères</h2>
          <p class="section-sub">Dans le scénario sélectionné, avec les crédits actuels.</p>
        </div>
      </header>
      <div class="timeline" style={`--timeline-count: ${milestones.length}`}>
        {#each milestones as milestone, index (index)}
          <div class="timeline-item">
            <span class="timeline-date">{milestone.dateLabel}</span>
            <strong>{milestone.title}</strong>
            <span>{milestone.detail}</span>
          </div>
        {/each}
      </div>
    </article>
  {/if}
</section>
