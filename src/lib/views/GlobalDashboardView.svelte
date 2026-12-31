<script lang="ts">
  import {
    ArrowRight,
    Check,
    CircleCheck,
    Package,
    Plus,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
  import NutritionRings from "../components/NutritionRings.svelte";
  import {
    addDaysIso,
    budgetSummary,
    dueRecurrenceCount,
    formatMoney,
    formatMonthLong,
    parseDate,
    pendingRecurrences,
    plural,
    treasurySummary,
  } from "../domain";
  import { menuDayNutrition } from "../nutrition";
  import {
    emptyShoppingState,
    getMenuSummary,
    getPlanSummary,
    mealLabelOf,
    menuPeopleOf,
    menuSlotFor,
    personNutritionGoals,
    productById,
    slotHasContent,
    slotLabel,
    visibleMenuMeals,
    weekStartOf,
  } from "../shopping";
  import {
    app,
    handleMutation,
    myMenuPersonId,
    navigate,
    openModal,
    showToast,
  } from "../store.svelte";

  const data = $derived(app.data!);
  const currentMonth = $derived(data.currentMonth);
  const treasury = $derived(treasurySummary(data));
  const budget = $derived(budgetSummary(data, currentMonth));
  const monthName = $derived(formatMonthLong(currentMonth).split(" ")[0] || "");

  const budgetStatus = $derived.by(() => {
    if (!budget.hasBudget) return { tone: "neutral", label: "À définir" };
    if (budget.overCategories.length > 0) {
      return {
        tone: "warn",
        label: `${budget.overCategories.length} ${plural(budget.overCategories.length, "dépassement", "dépassements")}`,
      };
    }
    if (budget.margin < 0 || budget.remaining < 0) return { tone: "warn", label: "À équilibrer" };
    return { tone: "good", label: "Maîtrisé" };
  });

  const variableBudgetRows = $derived(
    budget.rows
      .filter((row) => row.budget > 0 || row.spent > 0)
      .sort((a, b) => b.spent - a.spent)
  );

  const pending = $derived(pendingRecurrences(data));
  const dueCount = $derived(dueRecurrenceCount(data));

  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const shoppingPlan = $derived(getPlanSummary(shopping, currentMonth));

  const currentWeekStart = $derived(weekStartOf(data.today));
  const todayDayIndex = $derived.by(() => {
    const day = parseDate(data.today).getDay();
    return day === 0 ? 6 : day - 1;
  });
  const activePersonId = $derived(myMenuPersonId());
  const people = $derived(menuPeopleOf(shopping));
  const activePerson = $derived(
    people.find((person) => person.id === activePersonId) ?? null
  );
  const activePersonName = $derived(
    activePerson?.name || app.user?.displayName?.trim() || ""
  );
  const showActivePerson = $derived(
    (people.length > 1 || Boolean(app.space?.isShared)) && Boolean(activePersonName)
  );
  const mealsToShow = $derived(visibleMenuMeals(shopping));
  const todayMeals = $derived(
    mealsToShow.map((meal) => {
      const slot = menuSlotFor(
        shopping,
        currentWeekStart,
        todayDayIndex,
        meal,
        activePersonId
      );
      const hasContent = slotHasContent(shopping, slot);
      return {
        meal,
        mealLabel: mealLabelOf(meal),
        hasContent,
        label: slot && hasContent ? slotLabel(shopping, slot) : "",
        status: slot?.status ?? "planned",
      };
    })
  );
  const todayDoneCount = $derived(
    todayMeals.filter((item) => item.hasContent && item.status === "done").length
  );
  const weekSummary = $derived(
    getMenuSummary(shopping, currentWeekStart, activePersonId)
  );
  const todayGoals = $derived(personNutritionGoals(shopping, activePersonId));
  const todayConsumedNutrition = $derived(
    menuDayNutrition(
      shopping,
      data.nutrition,
      currentWeekStart,
      todayDayIndex,
      activePersonId,
      { onlyDone: true }
    )
  );
  const todayPlannedNutrition = $derived(
    menuDayNutrition(
      shopping,
      data.nutrition,
      currentWeekStart,
      todayDayIndex,
      activePersonId
    )
  );

  interface ExpiringLotInfo {
    lotId: number;
    productName: string;
    expiryDate: string;
    daysLeft: number;
  }

  const expiringLots = $derived.by((): ExpiringLotInfo[] => {
    const horizon = addDaysIso(data.today, 3);
    const todayMs = parseDate(data.today).getTime();
    const items: ExpiringLotInfo[] = [];
    for (const lot of shopping.lots) {
      if (lot.quantity <= 0 || !lot.expiryDate || lot.expiryDate > horizon) continue;
      const product = productById(shopping, lot.productId);
      if (!product) continue;
      const diffDays = Math.round(
        (parseDate(lot.expiryDate).getTime() - todayMs) / 86_400_000
      );
      items.push({
        lotId: lot.id,
        productName: product.name,
        expiryDate: lot.expiryDate,
        daysLeft: diffDays,
      });
    }
    items.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    return items;
  });

  function expiryBadgeLabel(daysLeft: number): string {
    if (daysLeft < 0) return `Dépassé (${Math.abs(daysLeft)} j)`;
    if (daysLeft === 0) return "Aujourd’hui";
    if (daysLeft === 1) return "Demain";
    return `J-${daysLeft}`;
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

<section class="view is-active" data-view-panel="home">
  <div class="global-quick-bar" aria-label="Actions rapides">
    <button
      class="btn btn--primary btn--sm"
      type="button"
      onclick={() => openModal({ type: "transaction" })}
    >
      <Plus size={15} strokeWidth={1.9} aria-hidden="true" />
      Ajouter une opération
    </button>
    <button
      class="btn btn--outline btn--sm"
      type="button"
      onclick={() => openModal({ type: "shopping-lot" })}
    >
      <Package size={15} strokeWidth={1.8} aria-hidden="true" />
      Entrée en stock
    </button>
  </div>

  {#if dueCount > 0 || expiringLots.length > 0}
    <aside class="panel action-inbox global-alert-strip" aria-label="Points d’attention du jour">
      <div class="global-alert-items">
        {#if dueCount > 0}
          <div class="global-alert-item">
            <span class="action-inbox-badge" aria-hidden="true">{dueCount}</span>
            <span>
              <strong>
                {dueCount} {plural(dueCount, "échéance à confirmer", "échéances à confirmer")}
              </strong>
              ({pending.slice(0, 2).map((item) => item.recurrence.label).join(", ")}{#if pending.length > 2}, +{pending.length - 2}{/if})
            </span>
          </div>
        {/if}

        {#if expiringLots.length > 0}
          <div class="global-alert-item">
            <span class="action-inbox-badge action-inbox-badge--warn" aria-hidden="true">
              {expiringLots.length}
            </span>
            <span>
              <strong>
                {expiringLots.length} {plural(expiringLots.length, "lot à consommer", "lots à consommer")}
              </strong>
              ({expiringLots.slice(0, 2).map((item) => `${item.productName} · ${expiryBadgeLabel(item.daysLeft)}`).join(", ")}{#if expiringLots.length > 2}, +{expiringLots.length - 2}{/if})
            </span>
          </div>
        {/if}
      </div>

      <div class="action-inbox-buttons">
        {#if dueCount > 0}
          <button
            class="btn btn--primary btn--sm"
            type="button"
            disabled={app.saving}
            onclick={() => void confirmAllDue()}
          >
            <Check size={14} strokeWidth={2} aria-hidden="true" />
            Tout confirmer
          </button>
        {/if}
        {#if expiringLots.length > 0}
          <button
            class="btn btn--outline btn--sm"
            type="button"
            onclick={() => navigate("shopping-stock")}
          >
            Stock
          </button>
        {/if}
      </div>
    </aside>
  {:else}
    <p class="global-calm-note">
      <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>Rien d’urgent aujourd’hui : aucune échéance en attente ni date courte sous 3 jours.</span>
    </p>
  {/if}

  <div class="global-focus-grid">
    <article class="panel global-focus-card">
      <div class="global-focus-body">
        <div class="global-kpi-head">
          <span class="eyebrow">Budget variable · {monthName.toLowerCase()}</span>
          <span class={`status status--${budgetStatus.tone === "warn" ? "warn" : budgetStatus.tone === "good" ? "good" : ""}`}>
            {#if budgetStatus.tone === "warn"}
              <TriangleExclamationPoint size={12} strokeWidth={1.8} aria-hidden="true" />
            {:else if budgetStatus.tone === "good"}
              <CircleCheck size={12} strokeWidth={1.8} aria-hidden="true" />
            {/if}
            {budgetStatus.label}
          </span>
        </div>

        {#if variableBudgetRows.length > 0}
          <div class="glance-list">
            {#each variableBudgetRows as row (row.category.id)}
              <button
                type="button"
                class={["glance-row glance-row--interactive", row.over && "is-over"]}
                onclick={() => navigate("budgets")}
              >
                <div class="glance-row-head">
                  <span class="category-inline">
                    <i class="cat-dot" style={`--cat:${row.category.color}`}></i>
                    {row.category.name}
                  </span>
                  <span class="glance-value">
                    {formatMoney(row.spent)} / {formatMoney(row.budget)}
                  </span>
                </div>
                <div class="meter meter--thin">
                  <span
                    class={row.over ? "is-over" : undefined}
                    style={`width: ${Math.min(100, row.percent)}%`}
                  ></span>
                </div>
              </button>
            {/each}
          </div>
        {:else}
          <p class="global-focus-meta">
            Aucune enveloppe variable définie pour {monthName.toLowerCase()}.
            Reste à vivre : <strong>{formatMoney(budget.disposable)}</strong>.
          </p>
        {/if}
      </div>

      <div class="global-focus-foot">
        <span class="global-foot-metric">
          Trésorerie dispo : <strong>{formatMoney(treasury.available)}</strong>
        </span>
        <button class="text-link" type="button" onclick={() => navigate("budgets")}>
          Budgets <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </article>

    <NutritionRings
      consumed={todayConsumedNutrition}
      planned={todayPlannedNutrition}
      goals={todayGoals}
      personName={activePersonName}
      showPerson={showActivePerson}
      doneMealsCount={todayDoneCount}
      totalMealsCount={mealsToShow.length}
      onOpenMenus={() => navigate("shopping-menus")}
      onOpenSettings={() => navigate("shopping-settings")}
    />
  </div>

  <article class="panel global-focus-card global-today-card">
    <div class="global-focus-body">
      <div class="global-kpi-head">
        <span class="eyebrow">
          Au menu aujourd’hui
          {#if showActivePerson}
            · {activePersonName}
          {/if}
        </span>
        <span class="global-kpi-meta">{todayDoneCount}/{mealsToShow.length} fait{todayDoneCount > 1 ? "s" : ""}</span>
      </div>

      <div class="global-today-meals">
        {#each todayMeals as item (item.meal)}
          <div class={["global-today-meal", item.hasContent && "has-content", item.status === "done" && "is-done"]}>
            <button
              type="button"
              class="global-today-meal-main"
              onclick={() => navigate("shopping-menus")}
            >
              <span class="global-today-meal-time">{item.mealLabel}</span>
              <span class="global-today-meal-label">
                {item.hasContent ? item.label : "Aucun repas prévu"}
              </span>
            </button>

            {#if item.hasContent && item.status === "done"}
              <span class="status status--good">Fait</span>
            {:else if item.hasContent && item.status === "planned"}
              <button
                type="button"
                class="btn btn--outline btn--sm global-meal-done-btn"
                onclick={() =>
                  openModal({
                    type: "shopping-meal",
                    weekStart: currentWeekStart,
                    dayIndex: todayDayIndex,
                    meal: item.meal,
                    personId: activePersonId,
                  })}
              >
                <Check size={13} strokeWidth={2} aria-hidden="true" />
                Fait
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <div class="global-focus-foot">
      <span class="global-foot-metric">
        Semaine : <strong>{weekSummary.plannedCount}/{weekSummary.totalSlots}</strong> repas planifiés
      </span>
      <button class="text-link" type="button" onclick={() => navigate("shopping-menus")}>
        Menus <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  </article>

  <article class="panel global-bottom-card global-shopping-bar">
    <div class="global-shopping-bar-copy">
      <span class="eyebrow">Courses à faire</span>
      <div class="global-shopping-bar-meta">
        <p class="global-shopping-figure">
          {#if shoppingPlan.rows.length > 0}
            {shoppingPlan.rows.length} {plural(shoppingPlan.rows.length, "article", "articles")}
          {:else}
            À jour
          {/if}
        </p>
        <p class="global-focus-meta">
          {#if shoppingPlan.rows.length > 0}
            Estimation : <strong>{formatMoney(shoppingPlan.total, 2)}</strong>
            {#if shoppingPlan.budget > 0}
              (budget {formatMoney(shoppingPlan.budget, 0)})
            {/if}
          {:else}
            Votre stock couvre vos besoins planifiés.
          {/if}
        </p>
      </div>
    </div>

    <div class="global-shopping-bar-actions">
      {#if shoppingPlan.budget > 0}
        <div class="meter meter--thin global-shopping-meter">
          <span
            class={shoppingPlan.total > shoppingPlan.budget ? "is-over" : undefined}
            style={`width: ${Math.min(100, Math.round(shoppingPlan.ratio * 100))}%`}
          ></span>
        </div>
      {/if}
      <button
        class="btn btn--outline btn--sm"
        type="button"
        onclick={() => navigate("shopping")}
      >
        Ouvrir la liste <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  </article>
</section>
