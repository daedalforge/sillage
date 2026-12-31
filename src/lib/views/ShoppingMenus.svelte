<script lang="ts">
  import {
    ChefHat,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    CircleCheck,
    Copy,
    Plus,
    RotateCcw,
    Sparkles,
    TriangleExclamationPoint,
    X,
  } from "@lucide/svelte";
  import { formatMoney, formatNumber, plural } from "../domain";
  import {
    cookingMethodShortLabel,
    menuDayNutrition,
    menuWeekNutrition,
  } from "../nutrition";
  import {
    ALL_MENU_MEALS,
    baseUnitOf,
    formatQuantity,
    getMenuCoverage,
    getMenuSummary,
    groupMenuGapsByStore,
    mealLabelOf,
    menuSlotFor,
    menuSlotStatusLabel,
    personNutritionGoals,
    planMenuDayConsumption,
    quantityLabel,
    reopenMenuSlot,
    skipMenuSlot,
    slotCost,
    slotHasContent,
    slotItems,
    slotPersonId,
    storeColor,
    validateMenuDay,
    visibleMenuMeals,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
    weekStartOf,
  } from "../shopping";
  import {
    app,
    myMenuPersonId,
    openModal,
    requestConfirm,
    showToast,
    updateShopping,
  } from "../store.svelte";
  import type { MenuMeal, MenuSlot, ShoppingState } from "../types";

  let {
    shopping,
    month,
    weekStart,
    onWeekChange,
  }: {
    shopping: ShoppingState;
    month: string;
    weekStart: string;
    onWeekChange: (weekStart: string) => void;
  } = $props();

  let expandedDay = $state<number | null>(null);

  const activePersonId = $derived(myMenuPersonId());
  const isSharedSpace = $derived(Boolean(app.space?.isShared));

  const householdSummary = $derived(getMenuSummary(shopping, weekStart));
  const summary = $derived(getMenuSummary(shopping, weekStart, activePersonId));
  const coverage = $derived(getMenuCoverage(shopping, weekStart, month));
  const gaps = $derived(householdSummary.missingItems);
  const groups = $derived(groupMenuGapsByStore(gaps));
  const days = $derived(weekDaysFor(weekStart));
  const weekLabel = $derived(weekRangeLabel(weekStart));
  const today = $derived(app.data!.today);
  const nutritionEntries = $derived(app.data!.nutrition);
  const meals = $derived(visibleMenuMeals(shopping));
  const weekNutrition = $derived(
    menuWeekNutrition(shopping, nutritionEntries, weekStart, activePersonId)
  );
  const goals = $derived(personNutritionGoals(shopping, activePersonId));
  const currentWeek = $derived(weekStart === weekStartOf(today));
  const todayIndex = $derived(days.find((day) => day.iso === today)?.index ?? -1);

  const overdueCount = $derived.by(() => {
    if (!currentWeek) return 0;
    let count = 0;
    for (const day of days) {
      if (day.iso >= today) continue;
      for (const slot of shopping.menuSlots) {
        if (slot.weekStart !== weekStart || slot.dayIndex !== day.index) continue;
        if (slotPersonId(slot) !== activePersonId) continue;
        if (slot.status === "planned" && slotHasContent(shopping, slot)) {
          count += 1;
        }
      }
    }
    return count;
  });

  function dayCost(dayIndex: number): number {
    let total = 0;
    for (const meal of ALL_MENU_MEALS) {
      const slot = menuSlotFor(shopping, weekStart, dayIndex, meal, activePersonId);
      if (!slot || slot.status === "skipped") continue;
      total += slotCost(shopping, slot);
    }
    return total;
  }

  function goalPercent(value: number, target: number | null | undefined): number | null {
    if (!target || target <= 0) return null;
    return Math.round((value / target) * 100);
  }

  async function toggleSnacks(): Promise<void> {
    await updateShopping((next) => {
      next.showSnacks = !next.showSnacks;
    });
  }

  async function skipMeal(dayIndex: number, meal: MenuMeal): Promise<void> {
    let failure = "";
    const ok = await updateShopping((next) => {
      if (!skipMenuSlot(next, weekStart, dayIndex, meal, activePersonId)) {
        failure = "Ce repas n’est plus à venir.";
      }
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast("Repas marqué comme sauté.");
  }

  async function reopenMeal(dayIndex: number, meal: MenuMeal): Promise<void> {
    let failure = "";
    let restored = false;
    const ok = await updateShopping((next) => {
      const result = reopenMenuSlot(next, weekStart, dayIndex, meal, {
        date: app.data!.today,
        personId: activePersonId,
      });
      if (!result.ok) {
        failure = "Ce repas n’a pas pu être rouvert.";
        return;
      }
      restored = result.events.length > 0;
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast(restored ? "Repas rouvert, stock restauré." : "Repas rouvert.");
  }

  function todaySlots(): MenuSlot[] {
    if (!currentWeek || todayIndex < 0) return [];
    return shopping.menuSlots.filter(
      (slot) =>
        slot.weekStart === weekStart &&
        slot.dayIndex === todayIndex &&
        slotPersonId(slot) === activePersonId &&
        slot.status === "planned" &&
        slotHasContent(shopping, slot)
    );
  }

  async function validateToday(): Promise<void> {
    if (!currentWeek || todayIndex < 0) return;
    const slots = todaySlots();
    if (slots.length === 0) {
      showToast("Aucun repas à valider aujourd’hui.");
      return;
    }
    const shortageCount = planMenuDayConsumption(
      shopping,
      weekStart,
      todayIndex,
      activePersonId
    ).shortages.length;
    const allowMissing =
      shortageCount > 0 &&
      (await requestConfirm({
        title: "Ingrédients manquants en stock",
        message:
          "Certains ingrédients manquent en stock. Valider la journée en déduisant uniquement le stock disponible ?",
        confirmLabel: "Valider quand même",
        tone: "primary",
      }));
    if (shortageCount > 0 && !allowMissing) return;

    let failure = "";
    let validated = 0;
    const ok = await updateShopping((next) => {
      const result = validateMenuDay(next, weekStart, todayIndex, {
        date: app.data!.today,
        allowMissing,
        personId: activePersonId,
      });
      if (!result.ok) {
        failure = result.error ?? "La journée n’a pas pu être validée.";
        return;
      }
      validated = result.validated;
    });
    if (!ok) return;
    if (failure) {
      showToast(failure);
      return;
    }
    showToast(
      validated > 0
        ? `Journée validée : ${validated} repas, stock mis à jour.`
        : "Aucun repas à valider aujourd’hui."
    );
  }

  async function copyList(): Promise<void> {
    if (!groups.length) {
      showToast("Aucun ingrédient chiffré à copier.");
      return;
    }
    const lines = ["Courses pour les menus", weekLabel, ""];
    for (const group of groups) {
      lines.push(`${group.store} — ${formatMoney(group.total, 2)}`);
      for (const item of group.items) {
        lines.push(
          `- ${item.product.name} : ${quantityLabel(
            baseUnitOf(shopping, item.product.id),
            item.toBuy
          )}`
        );
      }
      lines.push("");
    }
    lines.push(`Total : ${formatMoney(householdSummary.missingCost, 2)}`);
    const text = lines.join("\n");
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      textarea.remove();
    }
    showToast(
      copied ? "Liste des menus copiée." : "La copie est indisponible dans cet aperçu."
    );
  }
</script>

<div class="shop-panel">
  <div class="stat-strip" aria-label="Statistiques des menus">
    <div class="stat">
      <span>Mon menu</span>
      <strong>{summary.plannedCount}</strong>
      <small>
        {summary.doneCount} fait{plural(summary.doneCount, "", "s")} · {summary.remainingCount} à venir
      </small>
    </div>
    <div class="stat">
      <span>Coût restant</span>
      <strong>{formatMoney(summary.totalCost, 2)}</strong>
      <small>
        {#if isSharedSpace}
          base partagée : {formatMoney(householdSummary.totalCost, 2)}
        {:else}
          au meilleur prix
        {/if}
      </small>
    </div>
    <div class="stat">
      <span>Moyenne nutritionnelle</span>
      <strong>
        {weekNutrition.average
          ? `${formatNumber(weekNutrition.average.energyKcal, 0)} kcal/j`
          : "—"}
      </strong>
      <small>
        {#if weekNutrition.average && weekNutrition.fullAverage}
          P {formatNumber(weekNutrition.average.proteinG, 0)}g · G
          {formatNumber(weekNutrition.average.carbohydrateG, 0)}g · L
          {formatNumber(weekNutrition.average.fatG, 0)}g · Fibres
          {formatNumber(weekNutrition.fullAverage.fiberG, 0)}g
        {:else}
          sur {weekNutrition.activeDays} jour{weekNutrition.activeDays > 1 ? "s" : ""}
        {/if}
      </small>
    </div>
    <div class="stat">
      <span>{isSharedSpace ? "À acheter (stock commun)" : "À acheter"}</span>
      <strong>{formatMoney(householdSummary.missingCost, 2)}</strong>
      <small>
        {householdSummary.missingCount} ingrédient{householdSummary.missingCount > 1 ? "s" : ""} manquant{householdSummary.missingCount > 1 ? "s" : ""}
      </small>
    </div>
  </div>

  {#if weekNutrition.average && weekNutrition.fullAverage && goals && (goals.energyKcal || goals.proteinG || goals.carbohydrateG || goals.fatG || goals.fiberG || goals.saltG)}
    <section class="panel shop-card shop-menu-goals-strip" aria-label="Suivi des objectifs nutritionnels">
      <div class="shop-menu-goals-head">
        <div>
          <p class="eyebrow">Objectifs journaliers (moyenne semaine)</p>
          {#if weekNutrition.macroSplit}
            <p class="shop-panel-sub">
              Répartition : Protéines {weekNutrition.macroSplit.proteinPct} % · Glucides
              {weekNutrition.macroSplit.carbohydratePct} % · Lipides
              {weekNutrition.macroSplit.fatPct} %
            </p>
          {/if}
        </div>
      </div>
      <div class="shop-menu-goals-grid">
        {#each [
          { label: "Énergie", value: weekNutrition.average.energyKcal, target: goals.energyKcal, unit: "kcal", dec: 0 },
          { label: "Protéines", value: weekNutrition.average.proteinG, target: goals.proteinG, unit: "g", dec: 0 },
          { label: "Glucides", value: weekNutrition.average.carbohydrateG, target: goals.carbohydrateG, unit: "g", dec: 0 },
          { label: "Lipides", value: weekNutrition.average.fatG, target: goals.fatG, unit: "g", dec: 0 },
          { label: "Fibres", value: weekNutrition.fullAverage.fiberG, target: goals.fiberG, unit: "g", dec: 1 },
          { label: "Sel", value: weekNutrition.fullAverage.saltG, target: goals.saltG, unit: "g", dec: 1, max: true },
        ].filter((row) => row.target && row.target > 0) as row (row.label)}
          {const pct = $derived(goalPercent(row.value, row.target) ?? 0)}
          {const over = $derived(row.max ? row.value > (row.target ?? 0) : false)}
          <div class="shop-menu-goal-item">
            <div class="shop-menu-goal-row">
              <span>{row.label}</span>
              <strong>
                {formatNumber(row.value, row.dec)} / {formatNumber(row.target!, row.dec)} {row.unit}
              </strong>
            </div>
            <div class={["shop-menu-goal-bar", over && "is-over"]}>
              <span style={`width:${Math.min(100, pct)}%`}></span>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <div class="shop-menu-layout">
    <section class="panel shop-list-panel" aria-labelledby="shopping-menu-week-title">
      <div class="shop-list-head">
        <div>
          <p class="eyebrow">Menus</p>
          <h2 class="shop-panel-title" id="shopping-menu-week-title">
            Mon menu de la semaine
          </h2>
          <div class="shop-week-head">
            <button
              class="icon-button icon-button--tiny"
              type="button"
              aria-label="Semaine précédente"
              onclick={() => onWeekChange(weekShift(weekStart, -1))}
            >
              <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <span>{weekLabel}</span>
            <button
              class="icon-button icon-button--tiny"
              type="button"
              aria-label="Semaine suivante"
              onclick={() => onWeekChange(weekShift(weekStart, 1))}
            >
              <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <p class="shop-panel-sub">
            Composez chaque repas avec une ou plusieurs recettes (portions choisies) et des
            produits directs.{isSharedSpace ? " Le stock reste commun aux comptes reliés." : ""}
          </p>
          {#if overdueCount > 0}
            <p class="form-help">
              {overdueCount} repas passé{overdueCount > 1 ? "s" : ""}
              {overdueCount > 1 ? "restent" : "reste"} à confirmer et
              {overdueCount > 1 ? "sont" : "est"} encore compté{overdueCount > 1 ? "s" : ""}
              dans les besoins.
            </p>
          {/if}
        </div>
        <div class="shop-menu-head-actions">
          <button
            class="btn btn--outline btn--sm"
            type="button"
            onclick={() => void toggleSnacks()}
          >
            {meals.includes("snack") ? "Masquer collations" : "+ Collation"}
          </button>
          {#if currentWeek && todayIndex >= 0}
            <button class="btn btn--soft btn--sm" type="button" onclick={() => void validateToday()}>
              <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />Valider la journée
            </button>
          {/if}
          <span class="result-count">{summary.plannedCount} repas sur {summary.totalSlots}</span>
        </div>
      </div>

      <div class="table-wrap shop-table-wrap">
        <table class="shop-table shop-menu-table">
          <thead>
            <tr>
              <th scope="col">Jour</th>
              {#each meals as meal (meal)}
                <th scope="col">{mealLabelOf(meal)}</th>
              {/each}
              <th scope="col" class="num">Coût</th>
              <th scope="col" class="num shop-menu-nutrition-th">
                <abbr title="Énergie estimée par jour (kilocalories)">kcal</abbr>
                {#if goals?.energyKcal && goals.energyKcal > 0}
                  <span class="shop-menu-nutrition-goal">obj. {formatNumber(goals.energyKcal, 0)}</span>
                {/if}
              </th>
              <th scope="col" class="num shop-menu-nutrition-th">
                <abbr title="Protéines par jour (grammes)">Prot.</abbr>
                {#if goals?.proteinG && goals.proteinG > 0}
                  <span class="shop-menu-nutrition-goal">obj. {formatNumber(goals.proteinG, 0)} g</span>
                {/if}
              </th>
              <th scope="col" class="num shop-menu-nutrition-th">
                <abbr title="Glucides par jour (grammes)">Gluc.</abbr>
                {#if goals?.carbohydrateG && goals.carbohydrateG > 0}
                  <span class="shop-menu-nutrition-goal">obj. {formatNumber(goals.carbohydrateG, 0)} g</span>
                {/if}
              </th>
              <th scope="col" class="num shop-menu-nutrition-th">
                <abbr title="Lipides par jour (grammes)">Lip.</abbr>
                {#if goals?.fatG && goals.fatG > 0}
                  <span class="shop-menu-nutrition-goal">obj. {formatNumber(goals.fatG, 0)} g</span>
                {/if}
              </th>
              <th scope="col" class="num shop-menu-nutrition-th">
                <abbr title="Fibres par jour (grammes)">Fib.</abbr>
                {#if goals?.fiberG && goals.fiberG > 0}
                  <span class="shop-menu-nutrition-goal">obj. {formatNumber(goals.fiberG, 1)} g</span>
                {/if}
              </th>
            </tr>
          </thead>
          <tbody>
            {#each days as day (day.iso)}
              {const dayNutrition = $derived(
                menuDayNutrition(
                  shopping,
                  nutritionEntries,
                  weekStart,
                  day.index,
                  activePersonId
                )
              )}
              {const isExpanded = $derived(expandedDay === day.index)}
              <tr>
                <td>
                  <div class="shop-menu-day">
                    <strong>{day.label}</strong>
                    <span>{day.shortDate}</span>
                  </div>
                </td>
                {#each meals as meal (meal)}
                  <td>
                    {const slot = $derived(
                      menuSlotFor(shopping, weekStart, day.index, meal, activePersonId)
                    )}
                    {const items = $derived(slot ? slotItems(shopping, slot) : [])}
                    {#if slot && items.length > 0}
                      <div class="shop-menu-cell">
                        <button
                          class={[
                            "shop-menu-slot",
                            slot.status === "done" && "is-done",
                            slot.status === "skipped" && "is-skipped",
                          ]}
                          type="button"
                          disabled={slot.status !== "planned"}
                          aria-label={`Modifier le repas du ${day.label.toLowerCase()} ${mealLabelOf(meal)}`}
                          onclick={() =>
                            openModal({
                              type: "shopping-slot",
                              weekStart,
                              dayIndex: day.index,
                              meal,
                              personId: activePersonId,
                            })}
                        >
                          {#each items as item (item.id)}
                            {const recipe = $derived(
                              item.kind === "recipe" && item.recipeId
                                ? shopping.recipes.find((r) => r.id === item.recipeId)
                                : undefined
                            )}
                            {const product = $derived(
                              item.kind === "product" && item.productId
                                ? shopping.products.find((p) => p.id === item.productId)
                                : undefined
                            )}
                            {#if recipe}
                              {const portionCount = $derived(
                                slot.status === "done"
                                  ? item.consumedPortions ?? slot.portions ?? item.plannedPortions ?? recipe.servings
                                  : item.plannedPortions ?? recipe.servings
                              )}
                              <span class="shop-menu-slot-name">{recipe.name}</span>
                              <span class="shop-menu-slot-meta">
                                {formatQuantity(portionCount)} part{portionCount > 1 ? "s" : ""}
                              </span>
                            {:else if product}
                              <span class="shop-menu-slot-name">{product.name}</span>
                              <span class="shop-menu-slot-meta">
                                {quantityLabel(item.unit ?? "", item.quantity ?? 0)}
                                {#if cookingMethodShortLabel(item.cookingMethod)}
                                  · {cookingMethodShortLabel(item.cookingMethod)}
                                {/if}
                              </span>
                            {/if}
                          {/each}
                        </button>
                        <div class="shop-menu-actions">
                          {#if slot.status === "planned"}
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Marquer ce repas comme fait"
                              aria-label={`Marquer le repas du ${day.label.toLowerCase()} ${mealLabelOf(meal)} comme fait`}
                              onclick={() =>
                                openModal({
                                  type: "shopping-meal",
                                  weekStart,
                                  dayIndex: day.index,
                                  meal,
                                  personId: activePersonId,
                                })}
                            >
                              <Check size={14} strokeWidth={1.9} aria-hidden="true" />
                            </button>
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Sauter ce repas"
                              aria-label={`Marquer le repas du ${day.label.toLowerCase()} ${mealLabelOf(meal)} comme sauté`}
                              onclick={() => void skipMeal(day.index, meal)}
                            >
                              <X size={14} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          {:else}
                            <span class={`shop-menu-state is-${slot.status}`}>
                              {menuSlotStatusLabel(slot.status)}
                            </span>
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Rouvrir ce repas"
                              aria-label={`Rouvrir le repas du ${day.label.toLowerCase()} ${mealLabelOf(meal)}`}
                              onclick={() => void reopenMeal(day.index, meal)}
                            >
                              <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          {/if}
                        </div>
                      </div>
                    {:else}
                      <button
                        class="shop-menu-slot is-empty"
                        type="button"
                        aria-label={`Composer le repas du ${day.label.toLowerCase()} ${mealLabelOf(meal)}`}
                        onclick={() =>
                          openModal({
                            type: "shopping-slot",
                            weekStart,
                            dayIndex: day.index,
                            meal,
                            personId: activePersonId,
                          })}
                      >
                        <span class="shop-menu-slot-empty">
                          <Plus size={13} strokeWidth={1.8} aria-hidden="true" />Composer
                        </span>
                      </button>
                    {/if}
                  </td>
                {/each}
                <td class="num">
                  <span class="shop-menu-day-cost">
                    {formatMoney(dayCost(day.index), 2)}
                  </span>
                </td>
                <td class="num shop-menu-nutrition-cell">
                  {#if dayNutrition.total}
                    <button
                      class="shop-menu-kcal-btn"
                      type="button"
                      title={dayNutrition.missing.length
                        ? `Données manquantes : ${dayNutrition.missing.join(", ")}`
                        : "Voir le détail nutritionnel de la journée"}
                      onclick={() => (expandedDay = isExpanded ? null : day.index)}
                    >
                      <span class="shop-menu-kcal-main">
                        <span class="shop-menu-nutrition-val">
                          {dayNutrition.approximate || dayNutrition.missing.length > 0 ? "≈ " : ""}
                          {formatNumber(dayNutrition.total.energyKcal, 0)}
                        </span>
                        {#if isExpanded}
                          <ChevronUp size={12} strokeWidth={1.8} aria-hidden="true" />
                        {:else}
                          <ChevronDown size={12} strokeWidth={1.8} aria-hidden="true" />
                        {/if}
                      </span>
                      {#if goals?.energyKcal && goals.energyKcal > 0}
                        <span class="shop-menu-nutrition-target">/ {formatNumber(goals.energyKcal, 0)}</span>
                      {/if}
                    </button>
                  {:else}
                    <span class="shop-menu-nutrition-empty" title="Données nutritionnelles incomplètes">—</span>
                  {/if}
                </td>
                <td class="num shop-menu-nutrition-cell">
                  {#if dayNutrition.total}
                    <span class="shop-menu-nutrition-val">{formatNumber(dayNutrition.total.proteinG, 0)}</span>
                    {#if goals?.proteinG && goals.proteinG > 0}
                      <span class="shop-menu-nutrition-target">/ {formatNumber(goals.proteinG, 0)}</span>
                    {/if}
                  {:else}
                    <span class="shop-menu-nutrition-empty" title="Données nutritionnelles incomplètes">—</span>
                  {/if}
                </td>
                <td class="num shop-menu-nutrition-cell">
                  {#if dayNutrition.total}
                    <span class="shop-menu-nutrition-val">{formatNumber(dayNutrition.total.carbohydrateG, 0)}</span>
                    {#if goals?.carbohydrateG && goals.carbohydrateG > 0}
                      <span class="shop-menu-nutrition-target">/ {formatNumber(goals.carbohydrateG, 0)}</span>
                    {/if}
                  {:else}
                    <span class="shop-menu-nutrition-empty" title="Données nutritionnelles incomplètes">—</span>
                  {/if}
                </td>
                <td class="num shop-menu-nutrition-cell">
                  {#if dayNutrition.total}
                    <span class="shop-menu-nutrition-val">{formatNumber(dayNutrition.total.fatG, 0)}</span>
                    {#if goals?.fatG && goals.fatG > 0}
                      <span class="shop-menu-nutrition-target">/ {formatNumber(goals.fatG, 0)}</span>
                    {/if}
                  {:else}
                    <span class="shop-menu-nutrition-empty" title="Données nutritionnelles incomplètes">—</span>
                  {/if}
                </td>
                <td class="num shop-menu-nutrition-cell">
                  {#if dayNutrition.fullTotal}
                    <span class="shop-menu-nutrition-val">{formatNumber(dayNutrition.fullTotal.fiberG, 1)}</span>
                    {#if goals?.fiberG && goals.fiberG > 0}
                      <span class="shop-menu-nutrition-target">/ {formatNumber(goals.fiberG, 1)}</span>
                    {/if}
                  {:else}
                    <span class="shop-menu-nutrition-empty" title="Données nutritionnelles incomplètes">—</span>
                  {/if}
                </td>
              </tr>

              {#if isExpanded && dayNutrition?.fullTotal}
                <tr class="shop-day-nutrition-row">
                  <td colspan={meals.length + 7}>
                    <div class="shop-day-nutrition-drawer">
                      <div class="shop-day-nutrition-head">
                        <strong>Détail nutritionnel — {day.label} {day.shortDate}</strong>
                        {#if dayNutrition.macroSplit}
                          <small>
                            Protéines {dayNutrition.macroSplit.proteinPct} % · Glucides
                            {dayNutrition.macroSplit.carbohydratePct} % · Lipides
                            {dayNutrition.macroSplit.fatPct} %
                          </small>
                        {/if}
                      </div>
                      <dl class="shop-nutrition-grid shop-day-nutrition-grid">
                        <div class="shop-nutrition-item">
                          <dt>Fibres</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.fiberG, 1)} g</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Sucres</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.sugarsG, 1)} g</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Sel</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.saltG, 2)} g</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Sodium</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.sodiumMg, 0)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Calcium</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.calciumMg, 0)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Fer</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.ironMg, 2)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Magnésium</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.magnesiumMg, 0)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Potassium</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.potassiumMg, 0)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Vitamine C</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.vitaminCMg, 1)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Vitamine E</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.vitaminEMg, 2)} mg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Vitamine D</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.vitaminDUg, 1)} µg</dd>
                        </div>
                        <div class="shop-nutrition-item">
                          <dt>Eau (aliments)</dt>
                          <dd>{formatNumber(dayNutrition.fullTotal.waterG, 0)} g</dd>
                        </div>
                      </dl>
                      {#if dayNutrition.warnings.length > 0}
                        <p class="form-error">{dayNutrition.warnings.join(" · ")}</p>
                      {/if}
                      {#if dayNutrition.missing.length > 0}
                        <p class="form-help">
                          Données manquantes : {dayNutrition.missing.join(", ")}.
                        </p>
                      {/if}
                    </div>
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
      <p class="form-help shop-menu-nutrition-note">
        Nutrition estimée par jour selon les portions planifiées (ou réellement consommées) :
        énergie en kcal, protéines, glucides, lipides et fibres en grammes. « ≈ » indique une
        estimation partielle.
      </p>
    </section>

    <aside class="panel shop-card shop-menu-side" aria-label="Ce qu’il manque pour les menus">
      <div class="shop-menu-side-head">
        <div>
          <p class="eyebrow">{isSharedSpace ? "Stock commun & menus" : "Stock & menus"}</p>
          <h2 class="shop-panel-title">Ce qu’il manque</h2>
        </div>
        {#if groups.length > 0}
          <button class="btn btn--soft btn--sm" type="button" onclick={() => void copyList()}>
            <Copy size={14} strokeWidth={1.8} aria-hidden="true" />Copier
          </button>
        {/if}
      </div>

      {#if householdSummary.plannedCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Aucun repas planifié</strong>
          <span>Composez vos repas de la semaine pour vérifier le stock, les prix et les macros.</span>
        </div>
      {:else if householdSummary.remainingCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Tous les repas sont faits ou sautés</strong>
          <span>Le stock a déjà été déduit pour les repas validés.</span>
        </div>
      {:else if householdSummary.missingCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Tous les ingrédients sont en stock</strong>
          <span>Aucun achat supplémentaire n’est nécessaire pour couvrir ces menus.</span>
        </div>
      {:else}
        <span class="shop-gap-label">À acheter au meilleur prix</span>
        <p class="shop-gap-figure">{formatMoney(householdSummary.missingCost, 2)}</p>
        <p class="shop-gap-sub">
          {householdSummary.missingCount} ingrédient{householdSummary.missingCount > 1 ? "s" : ""}
          manque{householdSummary.missingCount > 1 ? "nt" : ""} pour {householdSummary.remainingCount} repas.
          Le prix retenu est le plus bas connu par enseigne.
        </p>
        <div class={["shop-menu-coverage", !coverage.covered && "is-warning"]}>
          {#if coverage.covered}
            <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Le plan du mois prévoit déjà ces achats.</span>
          {:else}
            <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Il reste {formatMoney(coverage.remainingCost, 2)} à ajouter au plan du mois.</span>
          {/if}
        </div>
        {#each groups as group (group.store)}
          <section class="shop-cart-group">
            <div class="shop-cart-group-head">
              <strong>
                <span class="shop-store" style={`--store:${storeColor(group.store)}`}>{group.store}</span>
              </strong>
              <span>
                {group.items.length} {plural(group.items.length, "article", "articles")} ·
                {formatMoney(group.total, 2)}
              </span>
            </div>
            <ul class="shop-menu-gap-list">
              {#each group.items as item (item.product.id)}
                <li class="shop-menu-gap-item">
                  <div class="shop-menu-gap-copy">
                    <strong>{item.product.name}</strong>
                    <small>
                      Besoin {quantityLabel(baseUnitOf(shopping, item.product.id), item.need)} · stock
                      {quantityLabel(baseUnitOf(shopping, item.product.id), item.stock)}
                    </small>
                  </div>
                  <div class="shop-menu-gap-price">
                    {quantityLabel(baseUnitOf(shopping, item.product.id), item.toBuy)}
                    <small>{formatMoney(item.cost, 2)}</small>
                  </div>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
        {#if householdSummary.savings > 0}
          <div class="shop-menu-cheapest-note">
            <Sparkles size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{formatMoney(householdSummary.savings, 2)} d’économie en choisissant le moins cher par ingrédient.</span>
          </div>
        {/if}
        {#if householdSummary.unpriced > 0}
          <div class="shop-menu-cheapest-note">
            <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {householdSummary.unpriced} ingrédient{householdSummary.unpriced > 1 ? "s" : ""} sans prix connu
              {householdSummary.unpriced > 1 ? "ne sont pas chiffrés" : "n’est pas chiffré"}.
            </span>
          </div>
        {/if}
      {/if}
    </aside>
  </div>
</div>
