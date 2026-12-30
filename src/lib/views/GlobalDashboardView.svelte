<script lang="ts">
  import {
    ArrowRight,
    Check,
    CircleCheck,
    Package,
    Plus,
    ShoppingBasket,
    TriangleExclamationPoint,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    addDaysIso,
    budgetSummary,
    dueRecurrenceCount,
    formatDateChip,
    formatMoney,
    formatMoneyAbs,
    formatMonthLong,
    parseDate,
    pendingRecurrences,
    plural,
    treasurySummary,
    upcomingRecurring,
  } from "../domain";
  import {
    emptyShoppingState,
    getMenuSummary,
    getPlanSummary,
    menuPeopleOf,
    mealLabelOf,
    menuSlotFor,
    menuSlotStatusLabel,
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
  const treasury = $derived(treasurySummary(data));
  const budget = $derived(budgetSummary(data, app.month));
  const monthName = $derived(formatMonthLong(app.month).split(" ")[0] || "");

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

  const monthPacing = $derived.by(() => {
    if (app.month !== data.currentMonth) return null;
    const [year, monthNum] = app.month.split("-").map(Number);
    const totalDays = new Date(year, monthNum, 0).getDate();
    const todayDay = Math.min(totalDays, Math.max(1, Number(data.today.slice(8, 10)) || 1));
    const percent = Math.round((todayDay / Math.max(totalDays, 1)) * 100);
    return { day: todayDay, totalDays, percent };
  });

  const upcoming = $derived(upcomingRecurring(data, 7).slice(0, 3));
  const pending = $derived(pendingRecurrences(data));
  const dueCount = $derived(dueRecurrenceCount(data));

  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const shoppingPlan = $derived(getPlanSummary(shopping, app.month));

  const currentWeekStart = $derived(weekStartOf(data.today));
  const todayDayIndex = $derived.by(() => {
    const day = parseDate(data.today).getDay();
    return day === 0 ? 6 : day - 1;
  });
  const activePersonId = $derived(myMenuPersonId());
  const people = $derived(menuPeopleOf(shopping));
  const activePerson = $derived(
    people.find((person) => person.id === activePersonId) ?? people[0]
  );
  const mealsToShow = $derived(visibleMenuMeals(shopping));
  const todayMeals = $derived(
    mealsToShow.map((meal) => {
      const slot = menuSlotFor(
        shopping,
        currentWeekStart,
        todayDayIndex,
        meal,
        activePerson?.id
      );
      const hasContent = slotHasContent(shopping, slot);
      return {
        meal,
        mealLabel: mealLabelOf(meal),
        hasContent,
        label: slot && hasContent ? slotLabel(shopping, slot) : "",
        status: slot?.status ?? "planned",
        statusLabel: slot ? menuSlotStatusLabel(slot.status) : "À planifier",
      };
    })
  );
  const todayDoneCount = $derived(
    todayMeals.filter((item) => item.hasContent && item.status === "done").length
  );
  const weekSummary = $derived(
    getMenuSummary(shopping, currentWeekStart, activePerson?.id)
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
      Opération
    </button>
    <button
      class="btn btn--outline btn--sm"
      type="button"
      onclick={() => openModal({ type: "shopping-lot" })}
    >
      <Package size={15} strokeWidth={1.8} aria-hidden="true" />
      Entrée en stock
    </button>
    <button
      class="btn btn--outline btn--sm"
      type="button"
      onclick={() => navigate("shopping")}
    >
      <ShoppingBasket size={15} strokeWidth={1.8} aria-hidden="true" />
      Courses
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
          <span class="eyebrow">Budget {monthName.toLowerCase()}</span>
          <span class={`status status--${budgetStatus.tone === "warn" ? "warn" : budgetStatus.tone === "good" ? "good" : ""}`}>
            {#if budgetStatus.tone === "warn"}
              <TriangleExclamationPoint size={12} strokeWidth={1.8} aria-hidden="true" />
            {:else if budgetStatus.tone === "good"}
              <CircleCheck size={12} strokeWidth={1.8} aria-hidden="true" />
            {/if}
            {budgetStatus.label}
          </span>
        </div>

        {#if budget.hasBudget}
          <p class="global-hero-figure">{formatMoney(budget.totalBudget)}</p>
          <div class="pacing-meter-wrap">
            <div
              class="meter meter--budget"
              role="progressbar"
              aria-label="Budget consommé"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={Math.min(100, Math.round(budget.percent))}
            >
              <span
                class={budget.remaining < 0 ? "is-over" : undefined}
                style={`width: ${Math.min(100, budget.percent)}%`}
              ></span>
            </div>
            {#if monthPacing}
              <div
                class="pacing-marker"
                style={`left: ${monthPacing.percent}%`}
                title={`Jour ${monthPacing.day} sur ${monthPacing.totalDays} (${monthPacing.percent} % du mois écoulé)`}
              >
                <span class="pacing-badge">J{monthPacing.day}</span>
              </div>
            {/if}
          </div>
          <p class="global-focus-meta">
            {formatMoney(budget.totalSpent)} dépensés ·
            {#if budget.remaining < 0}
              <span class="hint--warn">dépassement de {formatMoneyAbs(budget.remaining)}</span>
            {:else}
              il reste <strong>{formatMoney(budget.remaining)}</strong>
            {/if}
            {#if monthPacing}
              · J{monthPacing.day}/{monthPacing.totalDays}
            {/if}
          </p>
        {:else}
          <p class="global-hero-figure">À définir</p>
          <p class="global-focus-meta">
            Reste à vivre disponible : <strong>{formatMoney(budget.disposable)}</strong>. Définissez vos enveloppes variables pour suivre votre rythme mensuel.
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

    <article class="panel global-focus-card">
      <div class="global-focus-body">
        <div class="global-kpi-head">
          <span class="eyebrow">
            Au menu aujourd’hui
            {#if people.length > 1 && activePerson}
              · {activePerson.name}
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
                      personId: activePerson?.id,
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
  </div>

  <div class="global-bottom-grid">
    <article class="panel global-bottom-card">
      <div class="global-subhead">
        <h3>Prochaines échéances (7 j)</h3>
        <button class="text-link" type="button" onclick={() => navigate("recurrences")}>
          Récurrences <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {#if upcoming.length === 0}
        <p class="empty-inline">Aucune échéance prévue dans les 7 prochains jours.</p>
      {:else}
        <div class="global-compact-list">
          {#each upcoming as item (item.recurrence.id)}
            {const chip = $derived(formatDateChip(item.date))}
            <div class="global-compact-row global-compact-row--static">
              <span class="global-compact-date">{chip.day} {chip.month}</span>
              <span class="global-compact-main">
                <span class="global-compact-label">{item.label}</span>
              </span>
              <span
                class={`amount${item.kind === "income" ? " amount--income" : item.kind === "transfer" ? " amount--transfer" : ""}`}
              >
                {item.kind === "income" ? "+" : item.kind === "expense" ? "-" : ""}{formatMoney(item.amount, 2)}
              </span>
            </div>
          {/each}
        </div>
      {/if}
    </article>

    <article class="panel global-bottom-card global-shopping-card">
      <div>
        <div class="global-subhead">
          <h3>Courses à faire</h3>
        </div>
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

      <div class="global-shopping-foot">
        {#if shoppingPlan.budget > 0}
          <div class="meter meter--thin">
            <span
              class={shoppingPlan.total > shoppingPlan.budget ? "is-over" : undefined}
              style={`width: ${Math.min(100, Math.round(shoppingPlan.ratio * 100))}%`}
            ></span>
          </div>
        {/if}
        <button
          class="btn btn--outline btn--sm global-shopping-btn"
          type="button"
          onclick={() => navigate("shopping")}
        >
          Ouvrir la liste <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </article>
  </div>
</section>
