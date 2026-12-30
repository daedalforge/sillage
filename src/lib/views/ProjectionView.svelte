<script lang="ts">
  import { ArrowRight, RotateCcw, SlidersHorizontal } from "@lucide/svelte";
  import Chart from "../components/Chart.svelte";
  import { makeAxis, type LineChartSpec } from "../charts";
  import {
    PROJECTION_SCENARIOS,
    formatMoney,
    formatMonthLong,
    formatPercent,
    formatSignedMoney,
    getProjection,
    plural,
    projectionXAxis,
    simulateProjection,
    type ProjectionMilestone,
    type ProjectionScenarioKey,
  } from "../domain";
  import { app, navigate } from "../store.svelte";

  type ProjectionMode = ProjectionScenarioKey | "custom";

  const data = $derived(app.data!);
  const projections = $derived(PROJECTION_SCENARIOS.map((item) => getProjection(data, item.key)));
  const realistic = $derived(projections[1]);

  let mode = $state<ProjectionMode>("realiste");
  let customSavings = $state<number | null>(null);
  let customReturn = $state<number | null>(null);
  let customLump = $state(0);

  const effectiveSavings = $derived(customSavings ?? Math.round(realistic.savingsMonthly));
  const effectiveReturn = $derived(customReturn ?? realistic.annualReturn);
  const maxSavingsSlider = $derived(Math.max(2000, Math.ceil((realistic.savingsMonthly * 2.5) / 100) * 100));

  const customProjection = $derived(
    simulateProjection(data, {
      savingsMonthly: effectiveSavings,
      annualReturn: effectiveReturn,
      lumpSum: customLump,
      label: "Simulé",
    })
  );

  const active = $derived.by(() => {
    if (mode === "custom") return customProjection;
    return projections.find((projection) => projection.key === mode) || realistic;
  });

  const displayedSeries = $derived.by(() => {
    if (mode === "custom") {
      return [
        {
          key: "realiste",
          label: "Réaliste",
          values: realistic.series,
          active: false,
        },
        {
          key: "custom",
          label: "Simulé",
          values: customProjection.series,
          active: true,
        },
      ];
    }
    return projections.map((projection) => ({
      key: projection.key,
      label: projection.label,
      values: projection.series,
      active: projection.key === mode,
    }));
  });

  const allValues = $derived(displayedSeries.flatMap((series) => series.values));
  const axis = $derived(makeAxis(allValues, 5));
  const chartSpec: LineChartSpec = $derived.by(() => ({
    theme: "light",
    series: displayedSeries,
    yMin: axis.min,
    yMax: axis.max,
    yTicks: axis.ticks,
    xTicks: projectionXAxis(active.months),
    pointLabels: active.months.map((month) => formatMonthLong(month)),
    area: true,
    endLabels: true,
    left: 44,
    right: 84,
    bottom: 27,
  }));

  const diffVsRealistic = $derived(active.final - realistic.final);
  const milestoneShift = $derived.by(() => {
    if (mode !== "custom") return null;
    if (active.targetMonthIndex < 0 || realistic.targetMonthIndex < 0) return null;
    const diff = realistic.targetMonthIndex - active.targetMonthIndex;
    if (diff === 0) return null;
    return diff;
  });

  const milestones: ProjectionMilestone[] = $derived.by(() => [
    active.targetMilestone,
    ...active.creditMilestones,
  ]);
  const monthLabel = $derived(formatMonthLong(data.currentMonth));
  const monthsLabel = $derived(
    `${formatMonthLong(active.months[0])} → ${formatMonthLong(active.months[active.months.length - 1])}`
  );

  function selectPreset(key: ProjectionMode): void {
    if (key === "custom") {
      enterCustomMode();
      return;
    }
    mode = key;
    const target = projections.find((item) => item.key === key) || realistic;
    customSavings = Math.round(target.savingsMonthly);
    customReturn = target.annualReturn;
    customLump = 0;
  }

  function enterCustomMode(): void {
    if (customSavings === null) customSavings = Math.round(active.savingsMonthly);
    if (customReturn === null) customReturn = active.annualReturn;
    mode = "custom";
  }

  function resetSimulation(): void {
    customSavings = Math.round(realistic.savingsMonthly);
    customReturn = realistic.annualReturn;
    customLump = 0;
    mode = "realiste";
  }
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
            {#if mode === "custom" && Math.abs(diffVsRealistic) >= 1}
              <strong class={diffVsRealistic >= 0 ? "is-positive" : "is-negative"}>
                ({formatSignedMoney(diffVsRealistic, 0)} vs réaliste)
              </strong>
            {/if}
          </p>
        </div>
        <div class="segmented-control" role="group" aria-label="Choisir un scénario">
          {#each projections as projection (projection.key)}
            <button
              class={`segmented-button${mode === projection.key ? " is-active" : ""}`}
              type="button"
              aria-pressed={mode === projection.key}
              onclick={() => selectPreset(projection.key)}
            >
              {projection.label}
            </button>
          {/each}
          <button
            class={`segmented-button${mode === "custom" ? " is-active" : ""}`}
            type="button"
            aria-pressed={mode === "custom"}
            onclick={enterCustomMode}
          >
            <SlidersHorizontal size={13} strokeWidth={1.8} aria-hidden="true" />
            Simuler
          </button>
        </div>
      </header>
      <Chart
        spec={chartSpec}
        label="Projection du patrimoine net dans douze mois selon le scénario sélectionné."
        className="chart-wrap--projection"
      />
      <p class="chart-caption">
        {monthsLabel}. Trait plein : scénario sélectionné. Survolez la courbe pour lire chaque mois.
      </p>
    </article>

    <div class="panel projection-side">
      <div class="projection-side-head">
        <div>
          <p class="eyebrow">Simulateur « Et si… ? »</p>
          <h2 class="section-title">Ce qui fait bouger la trajectoire</h2>
        </div>
        {#if mode === "custom"}
          <button class="text-link" type="button" onclick={resetSimulation}>
            <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />Réinitialiser
          </button>
        {/if}
      </div>

      <div class="sim-sliders">
        <label class="sim-slider-field">
          <span class="sim-slider-head">
            <span>Épargne mensuelle</span>
            <strong>{formatMoney(effectiveSavings)}</strong>
          </span>
          <input
            type="range"
            min="0"
            max={maxSavingsSlider}
            step="20"
            value={effectiveSavings}
            oninput={(event) => {
              customSavings = Number(event.currentTarget.value);
              if (customReturn === null) customReturn = realistic.annualReturn;
              mode = "custom";
            }}
          />
        </label>

        <label class="sim-slider-field">
          <span class="sim-slider-head">
            <span>Rendement annuel des placements</span>
            <strong>{formatPercent(effectiveReturn, 1)}</strong>
          </span>
          <input
            type="range"
            min="0"
            max="10"
            step="0.5"
            value={effectiveReturn}
            oninput={(event) => {
              customReturn = Number(event.currentTarget.value);
              if (customSavings === null) customSavings = Math.round(realistic.savingsMonthly);
              mode = "custom";
            }}
          />
        </label>

        <label class="sim-slider-field">
          <span class="sim-slider-head">
            <span>Apport / prime exceptionnelle</span>
            <strong>{formatMoney(customLump)}</strong>
          </span>
          <input
            type="range"
            min="0"
            max="10000"
            step="250"
            value={customLump}
            oninput={(event) => {
              customLump = Number(event.currentTarget.value);
              if (customSavings === null) customSavings = Math.round(realistic.savingsMonthly);
              if (customReturn === null) customReturn = realistic.annualReturn;
              mode = "custom";
            }}
          />
        </label>
      </div>

      {#if milestoneShift !== null}
        <p class="sim-callout">
          {#if milestoneShift > 0}
            Cap des <strong>{formatMoney(active.target)}</strong> avancé de
            <strong>{milestoneShift} {plural(milestoneShift, "mois", "mois")}</strong> !
          {:else}
            Cap des <strong>{formatMoney(active.target)}</strong> décalé de
            <strong>{Math.abs(milestoneShift)} mois</strong>.
          {/if}
        </p>
      {/if}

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
        Hypothèses indicatives, pas une garantie de performance. La base d’épargne provient de votre
        budget de {monthLabel.toLowerCase()}.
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
