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

  type RingKey = "calories" | "protein" | "fat" | "carbs" | "fiber";

  interface RingMetric {
    key: RingKey;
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
    key: RingKey,
    label: string,
    unit: string,
    decimals: number,
    consumedVal: number,
    plannedVal: number,
    rawTarget: number | null | undefined
  ): RingMetric {
    const target = positiveTarget(rawTarget);
    const consumedPct = target !== null ? Math.round((consumedVal / target) * 100) : null;
    const plannedPct = target !== null ? Math.round((plannedVal / target) * 100) : null;
    let tone: RingMetric["tone"] = "normal";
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

  const allMetrics = $derived<RingMetric[]>([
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

  const RING_SIZE = 46;
  const RING_STROKE = 5;
  const RING_R = (RING_SIZE - RING_STROKE) / 2;
  const RING_C = 2 * Math.PI * RING_R;

  function dashOffset(circumference: number, pct: number | null): number {
    if (pct === null || pct <= 0) return circumference;
    const clamped = Math.min(100, pct);
    return circumference * (1 - clamped / 100);
  }

  function ariaLabelFor(metric: RingMetric): string {
    if (metric.target === null) {
      return `${metric.label} : objectif non défini`;
    }
    const base = `${metric.label} : ${formatNumber(metric.consumed, metric.decimals)} ${metric.unit} consommés sur ${formatNumber(metric.target, metric.decimals)} ${metric.unit} (${metric.consumedPct ?? 0} %)`;
    if (metric.planned > metric.consumed) {
      return `${base}, ${formatNumber(metric.planned, metric.decimals)} ${metric.unit} prévus au total`;
    }
    return base;
  }
</script>

<article class="panel global-bottom-card nutrition-rings-card" aria-label="Suivi nutritionnel du jour">
  <div class="nutrition-rings-head">
    <div class="nutrition-rings-title">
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
    <div class="nutrition-rings-empty">
      <p class="global-focus-meta">
        Définissez vos objectifs journaliers (calories, protéines, lipides, glucides, fibres) pour suivre votre progression en anneaux.
      </p>
      <button class="btn btn--outline btn--sm" type="button" onclick={onOpenSettings}>
        <Settings2 size={14} strokeWidth={1.8} aria-hidden="true" />
        Définir mes objectifs
      </button>
    </div>
  {:else}
    <div class="nutrition-rings-row">
      {#each allMetrics as metric (metric.key)}
        <div
          class={[
            "nutrition-ring-item",
            `is-${metric.key}`,
            metric.tone !== "normal" && `is-tone-${metric.tone}`,
            metric.target === null && "is-unset",
          ]}
        >
          <div
            class="nutrition-ring-visual"
            role="progressbar"
            aria-label={ariaLabelFor(metric)}
            aria-valuemin={0}
            aria-valuemax={metric.target ?? 100}
            aria-valuenow={Math.round(metric.consumed * 10) / 10}
          >
            <svg viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} aria-hidden="true">
              <circle
                class={[
                  "nutrition-ring-track",
                  metric.target === null && "is-dashed",
                ]}
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_R}
                stroke-width={RING_STROKE}
              />
              {#if metric.target !== null && (metric.plannedPct ?? 0) > 0}
                <circle
                  class="nutrition-ring-arc nutrition-ring-arc--planned"
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_R}
                  stroke-width={RING_STROKE}
                  stroke-dasharray={RING_C}
                  stroke-dashoffset={dashOffset(RING_C, metric.plannedPct)}
                />
              {/if}
              {#if metric.target !== null && (metric.consumedPct ?? 0) > 0}
                <circle
                  class="nutrition-ring-arc nutrition-ring-arc--consumed"
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_R}
                  stroke-width={RING_STROKE}
                  stroke-dasharray={RING_C}
                  stroke-dashoffset={dashOffset(RING_C, metric.consumedPct)}
                />
              {/if}
            </svg>
            <span class={["nutrition-ring-pct", metric.tone !== "normal" && `is-${metric.tone}`]}>
              {metric.target !== null ? `${metric.consumedPct ?? 0}%` : "—"}
            </span>
          </div>

          <div class="nutrition-ring-copy">
            <span class="nutrition-ring-label">{metric.label}</span>
            {#if metric.target !== null}
              <span class="nutrition-ring-ratio">
                {formatNumber(metric.consumed, metric.decimals)}/{formatNumber(metric.target, metric.decimals)} {metric.unit}
              </span>
            {:else}
              <span class="nutrition-ring-ratio">Non défini</span>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="nutrition-rings-foot">
      <div class="nutrition-rings-legend">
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
  .nutrition-rings-card {
    --ring-calories: var(--forest);
    --ring-protein: #2e6b7e;
    --ring-fat: #a4713e;
    --ring-carbs: #5f8c53;
    --ring-fiber: #7a5b82;

    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 20px;
    margin-bottom: 16px;
  }

  :global(:root[data-theme="dark"]) .nutrition-rings-card {
    --ring-calories: var(--lime);
    --ring-protein: #67b8d1;
    --ring-fat: #e5b769;
    --ring-carbs: #7cdba8;
    --ring-fiber: #c29ec9;
  }

  .nutrition-rings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .nutrition-rings-title {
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

  .nutrition-rings-empty {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }

  .nutrition-rings-row {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px 14px;
    align-items: center;
  }

  .nutrition-ring-item {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 10px;
    min-width: 0;
    text-align: left;
  }

  .is-calories {
    --ring-color: var(--ring-calories);
  }
  .is-protein {
    --ring-color: var(--ring-protein);
  }
  .is-fat {
    --ring-color: var(--ring-fat);
  }
  .is-carbs {
    --ring-color: var(--ring-carbs);
  }
  .is-fiber {
    --ring-color: var(--ring-fiber);
  }
  .is-tone-warn {
    --ring-color: var(--warning);
  }
  .is-tone-over {
    --ring-color: var(--negative);
  }

  .nutrition-ring-visual {
    position: relative;
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    width: 46px;
    height: 46px;
  }

  .nutrition-ring-visual svg {
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  .nutrition-ring-track {
    fill: none;
    stroke: var(--track);
  }

  .nutrition-ring-track.is-dashed {
    stroke-dasharray: 4 4;
    opacity: 0.7;
  }

  .nutrition-ring-arc {
    fill: none;
    stroke: var(--ring-color);
    stroke-linecap: round;
    transition: stroke-dashoffset 280ms ease;
  }

  .nutrition-ring-arc--planned {
    opacity: 0.28;
  }

  .nutrition-ring-pct {
    position: absolute;
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 500;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .nutrition-ring-pct.is-warn {
    color: var(--warning);
  }

  .nutrition-ring-pct.is-over {
    color: var(--negative);
  }

  .nutrition-ring-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    font-variant-numeric: tabular-nums;
  }

  .nutrition-ring-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nutrition-ring-ratio {
    font-size: 11.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nutrition-rings-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--line-soft);
    font-size: 12px;
  }

  .nutrition-rings-legend {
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
    background: var(--ring-calories);
  }

  .nutrition-legend-swatch.is-planned {
    opacity: 0.28;
  }

  @media (max-width: 1080px) {
    .nutrition-rings-row {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 680px) {
    .nutrition-rings-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
