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

  const calorieMetric = $derived(
    makeMetric(
      "calories",
      "Calories",
      "kcal",
      0,
      consumed.fullTotal?.energyKcal ?? 0,
      planned.fullTotal?.energyKcal ?? 0,
      goals?.energyKcal
    )
  );

  const secondaryMetrics = $derived<RingMetric[]>([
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

  const hasAnyGoal = $derived(
    calorieMetric.target !== null || secondaryMetrics.some((metric) => metric.target !== null)
  );

  const missingFoods = $derived.by(() => {
    const names = new Set([...consumed.missing, ...planned.missing]);
    return [...names];
  });

  const missingTooltip = $derived(
    missingFoods.length > 0
      ? `${missingFoods.length} aliment${missingFoods.length > 1 ? "s" : ""} sans fiche nutritionnelle : ${missingFoods.slice(0, 4).join(", ")}${missingFoods.length > 4 ? "…" : ""}`
      : ""
  );

  const HERO_SIZE = 112;
  const HERO_STROKE = 9;
  const HERO_R = (HERO_SIZE - HERO_STROKE) / 2;
  const HERO_C = 2 * Math.PI * HERO_R;

  const MINI_SIZE = 76;
  const MINI_STROKE = 7;
  const MINI_R = (MINI_SIZE - MINI_STROKE) / 2;
  const MINI_C = 2 * Math.PI * MINI_R;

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

  function heroDeltaLabel(metric: RingMetric): string {
    if (metric.target === null) return "Objectif non défini";
    const diff = Math.round(metric.target - metric.consumed);
    if (diff > 0) return `${formatNumber(diff, 0)} kcal restantes`;
    if (diff < 0) return `${formatNumber(Math.abs(diff), 0)} kcal au-dessus`;
    return "Objectif atteint";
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
    <div class="nutrition-rings-body">
      <div
        class={[
          "nutrition-ring-hero",
          `is-${calorieMetric.key}`,
          calorieMetric.tone !== "normal" && `is-tone-${calorieMetric.tone}`,
          calorieMetric.target === null && "is-unset",
        ]}
      >
        <div
          class="nutrition-ring-visual nutrition-ring-visual--hero"
          role="progressbar"
          aria-label={ariaLabelFor(calorieMetric)}
          aria-valuemin={0}
          aria-valuemax={calorieMetric.target ?? 100}
          aria-valuenow={Math.round(calorieMetric.consumed)}
        >
          <svg viewBox={`0 0 ${HERO_SIZE} ${HERO_SIZE}`} aria-hidden="true">
            <circle
              class={[
                "nutrition-ring-track",
                calorieMetric.target === null && "is-dashed",
              ]}
              cx={HERO_SIZE / 2}
              cy={HERO_SIZE / 2}
              r={HERO_R}
              stroke-width={HERO_STROKE}
            />
            {#if calorieMetric.target !== null && (calorieMetric.plannedPct ?? 0) > 0}
              <circle
                class="nutrition-ring-arc nutrition-ring-arc--planned"
                cx={HERO_SIZE / 2}
                cy={HERO_SIZE / 2}
                r={HERO_R}
                stroke-width={HERO_STROKE}
                stroke-dasharray={HERO_C}
                stroke-dashoffset={dashOffset(HERO_C, calorieMetric.plannedPct)}
              />
            {/if}
            {#if calorieMetric.target !== null && (calorieMetric.consumedPct ?? 0) > 0}
              <circle
                class="nutrition-ring-arc nutrition-ring-arc--consumed"
                cx={HERO_SIZE / 2}
                cy={HERO_SIZE / 2}
                r={HERO_R}
                stroke-width={HERO_STROKE}
                stroke-dasharray={HERO_C}
                stroke-dashoffset={dashOffset(HERO_C, calorieMetric.consumedPct)}
              />
            {/if}
          </svg>
          <div class="nutrition-ring-center">
            <strong>
              {calorieMetric.target !== null
                ? formatNumber(calorieMetric.consumed, 0)
                : "—"}
            </strong>
            <span>kcal</span>
          </div>
        </div>

        <div class="nutrition-hero-meta">
          <span class="nutrition-ring-label">Calories</span>
          {#if calorieMetric.target !== null}
            <span class="nutrition-ring-ratio">
              {calorieMetric.consumedPct ?? 0} % · / {formatNumber(calorieMetric.target, 0)} kcal
            </span>
            <span class={["nutrition-ring-delta", calorieMetric.tone !== "normal" && `is-${calorieMetric.tone}`]}>
              {heroDeltaLabel(calorieMetric)}
            </span>
          {:else}
            <span class="nutrition-ring-ratio">Objectif non défini</span>
          {/if}
        </div>
      </div>

      <div class="nutrition-rings-grid">
        {#each secondaryMetrics as metric (metric.key)}
          <div
            class={[
              "nutrition-ring-item",
              `is-${metric.key}`,
              metric.tone !== "normal" && `is-tone-${metric.tone}`,
              metric.target === null && "is-unset",
            ]}
          >
            <div
              class="nutrition-ring-visual nutrition-ring-visual--mini"
              role="progressbar"
              aria-label={ariaLabelFor(metric)}
              aria-valuemin={0}
              aria-valuemax={metric.target ?? 100}
              aria-valuenow={Math.round(metric.consumed * 10) / 10}
            >
              <svg viewBox={`0 0 ${MINI_SIZE} ${MINI_SIZE}`} aria-hidden="true">
                <circle
                  class={[
                    "nutrition-ring-track",
                    metric.target === null && "is-dashed",
                  ]}
                  cx={MINI_SIZE / 2}
                  cy={MINI_SIZE / 2}
                  r={MINI_R}
                  stroke-width={MINI_STROKE}
                />
                {#if metric.target !== null && (metric.plannedPct ?? 0) > 0}
                  <circle
                    class="nutrition-ring-arc nutrition-ring-arc--planned"
                    cx={MINI_SIZE / 2}
                    cy={MINI_SIZE / 2}
                    r={MINI_R}
                    stroke-width={MINI_STROKE}
                    stroke-dasharray={MINI_C}
                    stroke-dashoffset={dashOffset(MINI_C, metric.plannedPct)}
                  />
                {/if}
                {#if metric.target !== null && (metric.consumedPct ?? 0) > 0}
                  <circle
                    class="nutrition-ring-arc nutrition-ring-arc--consumed"
                    cx={MINI_SIZE / 2}
                    cy={MINI_SIZE / 2}
                    r={MINI_R}
                    stroke-width={MINI_STROKE}
                    stroke-dasharray={MINI_C}
                    stroke-dashoffset={dashOffset(MINI_C, metric.consumedPct)}
                  />
                {/if}
              </svg>
              <div class="nutrition-ring-center nutrition-ring-center--mini">
                <strong>
                  {metric.target !== null
                    ? `${formatNumber(metric.consumed, metric.decimals)}${metric.unit}`
                    : "—"}
                </strong>
              </div>
            </div>

            <div class="nutrition-ring-copy">
              <span class="nutrition-ring-label">{metric.label}</span>
              {#if metric.target !== null}
                <span class="nutrition-ring-ratio">
                  {formatNumber(metric.consumed, metric.decimals)} / {formatNumber(metric.target, metric.decimals)} {metric.unit}
                </span>
                <span class={["nutrition-ring-pct", metric.tone !== "normal" && `is-${metric.tone}`]}>
                  {metric.consumedPct ?? 0} %
                </span>
              {:else}
                <span class="nutrition-ring-ratio">—</span>
              {/if}
            </div>
          </div>
        {/each}
      </div>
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
    gap: 16px;
    padding: 20px 24px;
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

  .nutrition-rings-body {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 28px;
  }

  .nutrition-ring-hero {
    display: flex;
    align-items: center;
    gap: 16px;
    padding-right: 24px;
    border-right: 1px solid var(--line-soft);
  }

  .nutrition-rings-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .nutrition-ring-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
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
  }

  .nutrition-ring-visual--hero {
    width: 112px;
    height: 112px;
  }

  .nutrition-ring-visual--mini {
    width: 76px;
    height: 76px;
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

  .nutrition-ring-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }

  .nutrition-ring-center strong {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 500;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .nutrition-ring-center span {
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
  }

  .nutrition-ring-center--mini strong {
    font-family: var(--font-sans);
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .nutrition-hero-meta,
  .nutrition-ring-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-variant-numeric: tabular-nums;
  }

  .nutrition-ring-label {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
  }

  .nutrition-ring-ratio {
    font-size: 12px;
    color: var(--muted);
    white-space: nowrap;
  }

  .nutrition-ring-delta,
  .nutrition-ring-pct {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink-soft);
  }

  .nutrition-ring-delta.is-warn,
  .nutrition-ring-pct.is-warn {
    color: var(--warning);
  }

  .nutrition-ring-delta.is-over,
  .nutrition-ring-pct.is-over {
    color: var(--negative);
  }

  .nutrition-rings-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line-soft);
    font-size: 12.5px;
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

  @media (max-width: 960px) {
    .nutrition-rings-body {
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
    }

    .nutrition-ring-hero {
      padding-right: 0;
      padding-bottom: 16px;
      border-right: none;
      border-bottom: 1px solid var(--line-soft);
    }
  }

  @media (max-width: 760px) {
    .nutrition-rings-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px 12px;
    }
  }
</style>
