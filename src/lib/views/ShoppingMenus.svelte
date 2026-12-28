<script lang="ts">
  import {
    ChefHat,
    Check,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    Copy,
    Plus,
    RotateCcw,
    Scale,
    Sparkles,
    TriangleExclamationPoint,
    Users,
    X,
  } from "@lucide/svelte";
  import { formatMoney, plural } from "../domain";
  import {
    MENU_MEALS,
    formatQuantity,
    getMenuCoverage,
    getMenuSummary,
    groupMenuGapsByStore,
    menuSlotFor,
    menuSlotStatusLabel,
    planMenuDayConsumption,
    quantityLabel,
    recipeCost,
    recipeCostPerPortion,
    recipeKindLabel,
    recipeUsageCount,
    reopenMenuSlot,
    skipMenuSlot,
    storeColor,
    validateMenuDay,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
    weekStartOf,
  } from "../shopping";
  import { app, openModal, showToast, updateShopping } from "../store.svelte";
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

  const summary = $derived(getMenuSummary(shopping, weekStart));
  const coverage = $derived(getMenuCoverage(shopping, weekStart, month));
  const gaps = $derived(summary.missingItems);
  const groups = $derived(groupMenuGapsByStore(gaps));
  const days = $derived(weekDaysFor(weekStart));
  const weekLabel = $derived(weekRangeLabel(weekStart));
  const today = $derived(app.data!.today);
  const currentWeek = $derived(weekStart === weekStartOf(today));
  const todayIndex = $derived(days.find((day) => day.iso === today)?.index ?? -1);
  const overdueCount = $derived.by(() => {
    if (!currentWeek) return 0;
    let count = 0;
    for (const day of days) {
      if (day.iso >= today) continue;
      for (const meal of MENU_MEALS) {
        const slot = menuSlotFor(shopping, weekStart, day.index, meal);
        if (
          slot &&
          slot.status === "planned" &&
          shopping.recipes.some((recipe) => recipe.id === slot.recipeId)
        ) {
          count += 1;
        }
      }
    }
    return count;
  });

  function mealName(meal: MenuMeal): string {
    return meal === "breakfast" ? "Matin" : meal === "lunch" ? "Midi" : "Soir";
  }

  function dayCost(dayIndex: number): number {
    let total = 0;
    for (const meal of ["breakfast", "lunch", "dinner"] as const) {
      const slot = menuSlotFor(shopping, weekStart, dayIndex, meal);
      if (!slot) continue;
      const recipe = shopping.recipes.find((item) => item.id === slot.recipeId);
      if (recipe) total += recipeCost(shopping, recipe);
    }
    return total;
  }

  async function skipMeal(dayIndex: number, meal: MenuMeal): Promise<void> {
    let failure = "";
    const ok = await updateShopping((next) => {
      if (!skipMenuSlot(next, weekStart, dayIndex, meal)) {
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
    const result: MenuSlot[] = [];
    for (const meal of MENU_MEALS) {
      const slot = menuSlotFor(shopping, weekStart, todayIndex, meal);
      if (
        slot &&
        slot.status === "planned" &&
        shopping.recipes.some((recipe) => recipe.id === slot.recipeId)
      ) {
        result.push(slot);
      }
    }
    return result;
  }

  async function validateToday(): Promise<void> {
    if (!currentWeek || todayIndex < 0) return;
    const slots = todaySlots();
    if (slots.length === 0) {
      showToast("Aucun repas à valider aujourd’hui.");
      return;
    }
    const shortageCount = planMenuDayConsumption(shopping, weekStart, todayIndex).shortages.length;
    const allowMissing =
      shortageCount > 0 &&
      window.confirm(
        "Certains ingrédients manquent en stock. Valider la journée en déduisant uniquement le stock disponible ?"
      );
    if (shortageCount > 0 && !allowMissing) return;

    let failure = "";
    let validated = 0;
    const ok = await updateShopping((next) => {
      const result = validateMenuDay(next, weekStart, todayIndex, {
        date: app.data!.today,
        allowMissing,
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
        lines.push(`- ${item.product.name} : ${quantityLabel(item.product, item.toBuy)}`);
      }
      lines.push("");
    }
    lines.push(`Total : ${formatMoney(summary.missingCost, 2)}`);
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
    showToast(copied ? "Liste des menus copiée." : "La copie est indisponible dans cet aperçu.");
  }
</script>

<div class="shop-panel">
  <div class="stat-strip" aria-label="Statistiques des menus">
    <div class="stat">
      <span>Repas au menu</span>
      <strong>{summary.plannedCount}</strong>
      <small>
        {summary.doneCount} fait{plural(summary.doneCount, "", "s")} · {summary.remainingCount} à venir
      </small>
    </div>
    <div class="stat">
      <span>Coût restant</span>
      <strong>{formatMoney(summary.totalCost, 2)}</strong>
      <small>au meilleur prix</small>
    </div>
    <div class="stat">
      <span>Ingrédients manquants</span>
      <strong>{summary.missingCount}</strong>
      <small>sur {summary.usedProducts} ingrédient{plural(summary.usedProducts, "", "s")} utilisé{plural(summary.usedProducts, "", "s")}</small>
    </div>
    <div class="stat">
      <span>À acheter</span>
      <strong>{formatMoney(summary.missingCost, 2)}</strong>
      <small>par rapport au stock</small>
    </div>
  </div>

  <div class="shop-menu-layout">
    <section class="panel shop-list-panel" aria-labelledby="shopping-menu-week-title">
      <div class="shop-list-head">
        <div>
          <p class="eyebrow">Menus</p>
          <h2 class="shop-panel-title" id="shopping-menu-week-title">Menus de la semaine</h2>
          <div class="shop-week-head">
            <button class="icon-button icon-button--tiny" type="button" aria-label="Semaine précédente" onclick={() => onWeekChange(weekShift(weekStart, -1))}>
              <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <span>{weekLabel}</span>
            <button class="icon-button icon-button--tiny" type="button" aria-label="Semaine suivante" onclick={() => onWeekChange(weekShift(weekStart, 1))}>
              <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          <p class="shop-panel-sub">
            Planifier ne modifie pas le stock. Chaque repas validé crée un événement
            par ingrédient et déduit les lots par DLC la plus proche.
          </p>
          {#if overdueCount > 0}
            <p class="form-help">
              {overdueCount} repas passé{overdueCount > 1 ? "s" : ""} {overdueCount > 1 ? "restent" : "reste"}
              à confirmer et {overdueCount > 1 ? "sont" : "est"} encore compté{overdueCount > 1 ? "s" : ""}
              dans les besoins.
            </p>
          {/if}
        </div>
        <div class="shop-menu-head-actions">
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
              <th scope="col">Matin</th>
              <th scope="col">Midi</th>
              <th scope="col">Soir</th>
              <th scope="col" class="num">Coût</th>
            </tr>
          </thead>
          <tbody>
            {#each days as day (day.iso)}
              {@const breakfastSlot = menuSlotFor(shopping, weekStart, day.index, "breakfast")}
              {@const lunchSlot = menuSlotFor(shopping, weekStart, day.index, "lunch")}
              {@const dinnerSlot = menuSlotFor(shopping, weekStart, day.index, "dinner")}
              {@const breakfastRecipe = breakfastSlot ? shopping.recipes.find((item) => item.id === breakfastSlot.recipeId) : undefined}
              {@const lunchRecipe = lunchSlot ? shopping.recipes.find((item) => item.id === lunchSlot.recipeId) : undefined}
              {@const dinnerRecipe = dinnerSlot ? shopping.recipes.find((item) => item.id === dinnerSlot.recipeId) : undefined}
              <tr>
                <td>
                  <div class="shop-menu-day">
                    <strong>{day.label}</strong>
                    <span>{day.shortDate}</span>
                  </div>
                </td>
                {#each [{ meal: "breakfast", slot: breakfastSlot, recipe: breakfastRecipe }, { meal: "lunch", slot: lunchSlot, recipe: lunchRecipe }, { meal: "dinner", slot: dinnerSlot, recipe: dinnerRecipe }] as { meal, slot, recipe } (meal)}
                  <td>
                    {#if recipe}
                      <div class="shop-menu-cell">
                        <button
                          class="shop-menu-slot"
                          class:is-done={slot?.status === "done"}
                          class:is-skipped={slot?.status === "skipped"}
                          type="button"
                          disabled={slot?.status !== "planned"}
                          aria-label={`Modifier le repas du ${day.label.toLowerCase()} ${mealName(meal as MenuMeal)} : ${recipe.name}`}
                          onclick={() =>
                            openModal({
                              type: "shopping-slot",
                              weekStart,
                              dayIndex: day.index,
                              meal: meal as MenuMeal,
                            })}
                        >
                          <span class="shop-menu-slot-name">{recipe.name}</span>
                          <span class="shop-menu-slot-meta">
                            {recipe.servings} portion{recipe.servings > 1 ? "s" : ""}
                            {#if slot?.status === "done" && slot.portions !== null}
                              · {formatQuantity(slot.portions)} mangée{slot.portions > 1 ? "s" : ""}
                            {/if}
                          </span>
                        </button>
                        <div class="shop-menu-actions">
                          {#if slot?.status === "planned"}
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Marquer ce repas comme fait"
                              aria-label={`Marquer le repas du ${day.label.toLowerCase()} ${mealName(meal as MenuMeal)} comme fait`}
                              onclick={() =>
                                openModal({
                                  type: "shopping-meal",
                                  weekStart,
                                  dayIndex: day.index,
                                  meal: meal as MenuMeal,
                                })}
                            >
                              <Check size={14} strokeWidth={1.9} aria-hidden="true" />
                            </button>
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Sauter ce repas"
                              aria-label={`Marquer le repas du ${day.label.toLowerCase()} ${mealName(meal as MenuMeal)} comme sauté`}
                              onclick={() => void skipMeal(day.index, meal as MenuMeal)}
                            >
                              <X size={14} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          {:else if slot}
                            <span class={`shop-menu-state is-${slot.status}`}>
                              {menuSlotStatusLabel(slot.status)}
                            </span>
                            <button
                              class="icon-button icon-button--tiny"
                              type="button"
                              title="Rouvrir ce repas"
                              aria-label={`Rouvrir le repas du ${day.label.toLowerCase()} ${mealName(meal as MenuMeal)}`}
                              onclick={() => void reopenMeal(day.index, meal as MenuMeal)}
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
                        aria-label={`Choisir une recette pour le ${day.label.toLowerCase()} ${mealName(meal as MenuMeal)}`}
                        onclick={() =>
                          openModal({
                            type: "shopping-slot",
                            weekStart,
                            dayIndex: day.index,
                            meal: meal as MenuMeal,
                          })}
                      >
                        <span class="shop-menu-slot-empty">
                          <Plus size={13} strokeWidth={1.8} aria-hidden="true" />Choisir une recette
                        </span>
                      </button>
                    {/if}
                  </td>
                {/each}
                <td class="num">
                  <span class="shop-menu-day-cost">{formatMoney(dayCost(day.index), 2)}</span>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    <aside class="panel shop-card shop-menu-side" aria-label="Ce qu’il manque pour les menus">
      <div class="shop-menu-side-head">
        <div>
          <p class="eyebrow">Stock &amp; menus</p>
          <h2 class="shop-panel-title">Ce qu’il manque</h2>
        </div>
        {#if groups.length > 0}
          <button class="btn btn--soft btn--sm" type="button" onclick={() => void copyList()}>
            <Copy size={14} strokeWidth={1.8} aria-hidden="true" />Copier
          </button>
        {/if}
      </div>

      {#if summary.plannedCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Aucun repas planifié</strong>
          <span>Choisissez une recette dans la semaine pour vérifier le stock et les prix.</span>
        </div>
      {:else if summary.remainingCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Tous les repas sont faits ou sautés</strong>
          <span>Le stock a déjà été déduit pour les repas validés.</span>
        </div>
      {:else if summary.missingCount === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Tous les ingrédients sont en stock</strong>
          <span>Aucun achat supplémentaire n’est nécessaire pour ces menus.</span>
        </div>
      {:else}
        <span class="shop-gap-label">À acheter au meilleur prix</span>
        <p class="shop-gap-figure">{formatMoney(summary.missingCost, 2)}</p>
        <p class="shop-gap-sub">
          {summary.missingCount} ingrédient{summary.missingCount > 1 ? "s" : ""} manque{summary.missingCount > 1 ? "nt" : ""}
          pour {summary.remainingCount} repas. Le prix retenu est le plus bas connu par enseigne.
        </p>
        <div class="shop-menu-coverage" class:is-warning={!coverage.covered}>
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
              <span>{group.items.length} {plural(group.items.length, "article", "articles")} · {formatMoney(group.total, 2)}</span>
            </div>
            <ul class="shop-menu-gap-list">
              {#each group.items as item (item.product.id)}
                <li class="shop-menu-gap-item">
                  <div class="shop-menu-gap-copy">
                    <strong>{item.product.name}</strong>
                    <small>
                      Besoin {quantityLabel(item.product, item.need)} · stock {quantityLabel(item.product, item.stock)}
                    </small>
                  </div>
                  <div class="shop-menu-gap-price">
                    {quantityLabel(item.product, item.toBuy)}
                    <small>{formatMoney(item.cost, 2)}</small>
                  </div>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
        {#if summary.savings > 0}
          <div class="shop-menu-cheapest-note">
            <Sparkles size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{formatMoney(summary.savings, 2)} d’économie en choisissant le moins cher par ingrédient.</span>
          </div>
        {/if}
        {#if summary.unpriced > 0}
          <div class="shop-menu-cheapest-note">
            <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {summary.unpriced} ingrédient{summary.unpriced > 1 ? "s" : ""} sans prix connu
              {summary.unpriced > 1 ? "ne sont pas chiffrés" : "n’est pas chiffré"}.
            </span>
          </div>
        {/if}
      {/if}
    </aside>
  </div>

  <section class="panel shop-list-panel" aria-labelledby="shopping-recipes-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Bibliothèque</p>
        <h2 class="shop-panel-title" id="shopping-recipes-title">Recettes</h2>
        <p class="shop-panel-sub">Le coût par portion utilise le meilleur prix connu pour chaque ingrédient.</p>
      </div>
      <button class="btn btn--outline btn--sm" type="button" onclick={() => openModal({ type: "shopping-recipe" })}>
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une recette
      </button>
    </div>

    {#if shopping.recipes.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucune recette pour l’instant</strong>
        <span>Créez une recette pour composer vos menus de la semaine.</span>
        <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-recipe" })}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une recette
        </button>
      </div>
    {:else}
      <div class="shop-recipes-grid">
        {#each shopping.recipes as recipe (recipe.id)}
          {@const usage = recipeUsageCount(shopping, recipe.id, weekStart)}
          <article class="shop-recipe-card">
            <div class="shop-recipe-head">
              <span class="shop-recipe-icon">
                <ChefHat size={17} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span class="shop-pill shop-pill--muted">{recipeKindLabel(recipe.kind)}</span>
            </div>
            <h3>{recipe.name}</h3>
            {#if recipe.description}
              <p>{recipe.description}</p>
            {/if}
            <div class="shop-recipe-meta">
              <span><Users size={13} strokeWidth={1.8} aria-hidden="true" />{recipe.servings} portion{recipe.servings > 1 ? "s" : ""}</span>
              <span><Scale size={13} strokeWidth={1.8} aria-hidden="true" />{formatMoney(recipeCostPerPortion(shopping, recipe), 2)} / portion</span>
              <span>{recipe.ingredients.length} ingrédient{recipe.ingredients.length > 1 ? "s" : ""}</span>
            </div>
            <div class="shop-recipe-foot">
              <span class="shop-recipe-use">{usage ? `Dans ${usage} menu${usage > 1 ? "s" : ""}` : "Pas encore au menu"}</span>
              <button
                class="link-button"
                type="button"
                aria-label={`Voir la recette ${recipe.name}`}
                onclick={() => openModal({ type: "shopping-recipe-detail", recipeId: recipe.id, weekStart })}
              >
                Voir <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
</div>
