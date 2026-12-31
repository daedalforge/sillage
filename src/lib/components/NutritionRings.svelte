<script lang="ts">
  import { ArrowRight, Settings2 } from "@lucide/svelte";
  import { formatNumber } from "../domain";
  import type { MenuDayNutrition } from "../nutrition";
  import type { NutritionGoals } from "../types";

  interface Props {
    consumed: MenuDayNutrition;
    planned: MenuDayNutrition;
    goals: NutritionGoals | null;
    personName?: string;
    showPerson?: boolean;
    doneMealsCount: number;
    totalMealsCount: number;
    onOpenMenus: () => void;
    onOpenSettings: () => void;
  }

  let {
    consumed,
    planned,
    goals,
    personName = "",
    showPerson = false,
    doneMealsCount,
    totalMealsCount,
    onOpenMenus,
    onOpenSettings,
  }: Props = $props();

  type MetricKey = "calories" | "protein" | "fat" | "carbs" | "fiber";

  interface NutritionMetric {
    key: MetricKey;
    label: string;
    unit: string;
    decimals: number;
    consumed: number;
    planned: number;
    target: number | null;
    consumedPct: number | null;
    plannedPct: number | null;
    tone: "normal" | "warn" | "over";
  }

  function positiveTarget(value: number | null | undefined): number | null {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }

  function makeMetric(
    key: MetricKey,
    label: string,
    unit: string,
    decimals: number,
    consumedVal: number,
    plannedVal: number,
    rawTarget: number | null | undefined
  ): NutritionMetric {
    const target = positiveTarget(rawTarget);
    const consumedPct = target !== null ? Math.round((consumedVal / target) * 100) : null;
    const plannedPct = target !== null ? Math.round((plannedVal / target) * 100) : null;
    let tone: NutritionMetric["tone"] = "normal";
    if (consumedPct !== null && consumedPct > 115) tone = "over";
    else if (consumedPct !== null && consumedPct > 100) tone = "warn";
    return {
      key,
      label,
      unit,
      decimals,
      consumed: consumedVal,
      planned: plannedVal,
      target,
      consumedPct,
      plannedPct,
      tone,
    };
  }

  const allMetrics = $derived<NutritionMetric[]>([
    makeMetric(
      "calories",
      "Calories",
      "kcal",
      0,
      consumed.fullTotal?.energyKcal ?? 0,
      planned.fullTotal?.energyKcal ?? 0,
      goals?.energyKcal
    ),
    makeMetric(
      "protein",
      "Protéines",
      "g",
      0,
      consumed.fullTotal?.proteinG ?? 0,
      planned.fullTotal?.proteinG ?? 0,
      goals?.proteinG
    ),
    makeMetric(
      "fat",
      "Lipides",
      "g",
      0,
      consumed.fullTotal?.fatG ?? 0,
      planned.fullTotal?.fatG ?? 0,
      goals?.fatG
    ),
    makeMetric(
      "carbs",
      "Glucides",
      "g",
      0,
      consumed.fullTotal?.carbohydrateG ?? 0,
      planned.fullTotal?.carbohydrateG ?? 0,
      goals?.carbohydrateG
    ),
    makeMetric(
      "fiber",
      "Fibres",
      "g",
      1,
      consumed.fullTotal?.fiberG ?? 0,
      planned.fullTotal?.fiberG ?? 0,
      goals?.fiberG
    ),
  ]);

  const hasAnyGoal = $derived(allMetrics.some((metric) => metric.target !== null));

  const missingFoods = $derived.by(() => {
    const names = new Set([...consumed.missing, ...planned.missing]);
    return [...names];
  });

  const missingTooltip = $derived(
    missingFoods.length > 0
      ? `${missingFoods.length} aliment${missingFoods.length > 1 ? "s" : ""} sans fiche nutritionnelle : ${missingFoods.slice(0, 4).join(", ")}${missingFoods.length > 4 ? "…" : ""}`
      : ""
  );

  function clampPct(pct: number | null): number {
    if (pct === null || pct <= 0) return 0;
    return Math.min(100, pct);
  }

  function hasDistinctPlanned(metric: NutritionMetric): boolean {
    return metric.planned > 0 && formatNumber(metric.planned, metric.decimals) !== formatNumber(metric.consumed, metric.decimals);
  }

  function ariaLabelFor(metric: NutritionMetric): string {
    if (metric.target === null) {
      return `${metric.label} : objectif non défini`;
    }
    const base = `${metric.label} : ${formatNumber(metric.consumed, metric.decimals)} ${metric.unit} consommés sur ${formatNumber(metric.target, metric.decimals)} ${metric.unit} (${metric.consumedPct ?? 0} %)`;
    if (metric.planned !== metric.consumed) {
      return `${base}, ${formatNumber(metric.planned, metric.decimals)} ${metric.unit} prévus au total`;
    }
    return base;
  }
</script>

<article class="panel global-focus-card nutrition-bars-card" aria-label="Suivi nutritionnel du jour">
  <div class="global-focus-body">
    <div class="nutrition-bars-head">
      <div class="nutrition-bars-title">
        <span class="eyebrow">
          Nutrition du jour
          {#if showPerson && personName}
            · {personName}
          {/if}
        </span>
        {#if missingFoods.length > 0}
          <span class="nutrition-approx-badge" title={missingTooltip} aria-label={missingTooltip}>
            ~ {missingFoods.length} incomplet{missingFoods.length > 1 ? "s" : ""}
          </span>
        {/if}
      </div>
      <button class="text-link" type="button" onclick={onOpenMenus}>
        Menus <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>

    {#if !hasAnyGoal}
      <div class="nutrition-bars-empty">
        <p class="global-focus-meta">
          Définissez vos objectifs journaliers (calories, protéines, lipides, glucides, fibres) pour suivre votre progression.
        </p>
        <button class="btn btn--outline btn--sm" type="button" onclick={onOpenSettings}>
          <Settings2 size={14} strokeWidth={1.8} aria-hidden="true" />
          Définir mes objectifs
        </button>
      </div>
    {:else}
      <div class="glance-list nutrition-glance-list">
        {#each allMetrics as metric (metric.key)}
          <button
            type="button"
            class={[
              "glance-row glance-row--interactive nutrition-bar-row",
              `is-${metric.key}`,
              metric.tone !== "normal" && `is-tone-${metric.tone}`,
            ]}
            onclick={onOpenMenus}
          >
            <div class="glance-row-head">
              <span class="category-inline">
                <i class="cat-dot nutrition-dot" aria-hidden="true"></i>
                {metric.label}
              </span>
              <span class="glance-value nutrition-value">
                {#if metric.target !== null}
                  <span class="nutrition-consumed">{formatNumber(metric.consumed, metric.decimals)}</span>
                  {#if hasDistinctPlanned(metric)}
                    <span class={["nutrition-planned", (metric.plannedPct !== null && metric.plannedPct > 115) && "is-over", (metric.plannedPct !== null && metric.plannedPct > 100 && metric.plannedPct <= 115) && "is-warn"]} title="Total prévu pour la journée">
                      ({formatNumber(metric.planned, metric.decimals)} prévu)
                    </span>
                  {/if}
                  <span class="nutrition-target">/ {formatNumber(metric.target, metric.decimals)} {metric.unit}</span>
                  <span class={["nutrition-pct", metric.tone !== "normal" && `is-${metric.tone}`]}>
                    · {metric.consumedPct ?? 0} %
                  </span>
                {:else}
                  Non défini
                {/if}
              </span>
            </div>
            <div
              class={["meter meter--thin nutrition-meter", metric.target === null && "is-unset"]}
              role="progressbar"
              aria-label={ariaLabelFor(metric)}
              aria-valuemin={0}
              aria-valuemax={metric.target ?? 100}
              aria-valuenow={Math.round(metric.consumed * 10) / 10}
            >
              {#if metric.target !== null && (metric.plannedPct ?? 0) > 0}
                <span
                  class="nutrition-meter-fill nutrition-meter-fill--planned"
                  style={`width: ${clampPct(metric.plannedPct)}%`}
                ></span>
              {/if}
              {#if metric.target !== null && (metric.consumedPct ?? 0) > 0}
                <span
                  class="nutrition-meter-fill nutrition-meter-fill--consumed"
                  style={`width: ${clampPct(metric.consumedPct)}%`}
                ></span>
              {/if}
            </div>
          </button>
        {/each}
      </div>
    {/if}
  </div>

  {#if hasAnyGoal}
    <div class="nutrition-bars-foot">
      <div class="nutrition-bars-legend">
        <span class="global-foot-metric">
          <strong>{doneMealsCount}/{totalMealsCount}</strong> repas marqués « Fait »
        </span>
        <span class="nutrition-legend-sep" aria-hidden="true">·</span>
        <span class="nutrition-legend-item">
          <i class="nutrition-legend-swatch is-solid" aria-hidden="true"></i> Consommé
        </span>
        <span class="nutrition-legend-item">
          <i class="nutrition-legend-swatch is-planned" aria-hidden="true"></i> Prévu
        </span>
      </div>
      <button class="text-link" type="button" onclick={onOpenSettings}>
        Objectifs <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  {/if}
</article>

<style>
  .nutrition-bars-card {
    --bar-calories: var(--forest);
    --bar-protein: #2e6b7e;
    --bar-fat: #a4713e;
    --bar-carbs: #5f8c53;
    --bar-fiber: #7a5b82;
  }

  :global(:root[data-theme="dark"]) .nutrition-bars-card {
    --bar-calories: var(--lime);
    --bar-protein: #67b8d1;
    --bar-fat: #e5b769;
    --bar-carbs: #7cdba8;
    --bar-fiber: #c29ec9;
  }

  .nutrition-bars-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .nutrition-bars-title {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .nutrition-approx-badge {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--warning);
    background: var(--warning-soft);
    padding: 2px 7px;
    border-radius: 999px;
    cursor: help;
  }

  .nutrition-bars-empty {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }

  .nutrition-glance-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .is-calories {
    --bar-color: var(--bar-calories);
  }
  .is-protein {
    --bar-color: var(--bar-protein);
  }
  .is-fat {
    --bar-color: var(--bar-fat);
  }
  .is-carbs {
    --bar-color: var(--bar-carbs);
  }
  .is-fiber {
    --bar-color: var(--bar-fiber);
  }
  .is-tone-warn {
    --bar-color: var(--warning);
  }
  .is-tone-over {
    --bar-color: var(--negative);
  }

  .nutrition-dot {
    --cat: var(--bar-color);
  }

  .nutrition-value {
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: baseline;
    gap: 0.3em;
    white-space: nowrap;
  }

  .nutrition-consumed {
    font-weight: 700;
  }

  .nutrition-planned {
    color: color-mix(in srgb, var(--bar-color) 85%, var(--muted));
    font-weight: 500;
    font-size: 0.92em;
  }

  .nutrition-planned.is-over {
    color: var(--negative);
  }

  .nutrition-planned.is-warn {
    color: var(--warning);
  }

  .nutrition-target {
    color: var(--muted);
  }

  .nutrition-pct {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--muted);
  }

  .nutrition-pct.is-warn {
    color: var(--warning);
  }

  .nutrition-pct.is-over {
    color: var(--negative);
  }

  .nutrition-meter {
    position: relative;
  }

  .nutrition-meter.is-unset {
    opacity: 0.45;
  }

  .nutrition-meter-fill {
    position: absolute;
    inset: 0 auto 0 0;
    height: 100%;
    border-radius: inherit;
    transition: width 280ms ease;
  }

  .nutrition-meter-fill--consumed {
    background: var(--bar-color);
  }

  .nutrition-meter-fill--planned {
    background: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--bar-color) 42%, transparent) 0 4px, color-mix(in srgb, var(--bar-color) 16%, transparent) 4px 8px);
    border-right: 2px solid color-mix(in srgb, var(--bar-color) 75%, transparent);
    box-sizing: border-box;
  }

  .nutrition-bars-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--line-soft);
    font-size: 12px;
  }

  .nutrition-bars-legend {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    color: var(--muted);
  }

  .nutrition-legend-sep {
    opacity: 0.5;
  }

  .nutrition-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
  }

  .nutrition-legend-swatch {
    display: inline-block;
    width: 10px;
    height: 4px;
    border-radius: 999px;
    background: var(--bar-calories);
  }

  .nutrition-legend-swatch.is-solid {
    background: var(--bar-calories);
  }

  .nutrition-legend-swatch.is-planned {
    background: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--bar-calories) 42%, transparent) 0 4px, color-mix(in srgb, var(--bar-calories) 16%, transparent) 4px 8px);
    border-right: 2px solid color-mix(in srgb, var(--bar-calories) 75%, transparent);
    box-sizing: border-box;
  }

  @media (max-width: 480px) {
    .nutrition-value {
      font-size: 0.95em;
    }
    .nutrition-planned {
      font-size: 0.88em;
    }
  }
</style>
