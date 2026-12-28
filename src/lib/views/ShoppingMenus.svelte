<script lang="ts">
  import {
    ChefHat,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    Copy,
    Plus,
    Scale,
    Sparkles,
    TriangleExclamationPoint,
    Users,
  } from "@lucide/svelte";
  import { formatMoney, plural } from "../domain";
  import {
    getMenuCoverage,
    getMenuSummary,
    groupMenuGapsByStore,
    menuSlotFor,
    quantityLabel,
    recipeCost,
    recipeCostPerPortion,
    recipeKindLabel,
    recipeUsageCount,
    storeColor,
    weekDaysFor,
    weekRangeLabel,
    weekShift,
  } from "../shopping";
  import { openModal, showToast } from "../store.svelte";
  import type { MenuMeal, ShoppingState } from "../types";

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
      <span>Repas planifiés</span>
      <strong>{summary.plannedCount}</strong>
      <small>sur {summary.totalSlots} créneaux</small>
    </div>
    <div class="stat">
      <span>Coût de la semaine</span>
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
          <p class="shop-panel-sub">Choisissez un repas pour changer de recette. Le stock et les prix s’ajustent tout de suite.</p>
        </div>
        <span class="result-count">{summary.plannedCount} repas sur {summary.totalSlots}</span>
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
              {@const breakfast = menuSlotFor(shopping, weekStart, day.index, "breakfast")}
              {@const lunch = menuSlotFor(shopping, weekStart, day.index, "lunch")}
              {@const dinner = menuSlotFor(shopping, weekStart, day.index, "dinner")}
              {@const breakfastRecipe = breakfast ? shopping.recipes.find((item) => item.id === breakfast.recipeId) : undefined}
              {@const lunchRecipe = lunch ? shopping.recipes.find((item) => item.id === lunch.recipeId) : undefined}
              {@const dinnerRecipe = dinner ? shopping.recipes.find((item) => item.id === dinner.recipeId) : undefined}
              <tr>
                <td>
                  <div class="shop-menu-day">
                    <strong>{day.label}</strong>
                    <span>{day.shortDate}</span>
                  </div>
                </td>
                {#each [{ meal: "breakfast", recipe: breakfastRecipe }, { meal: "lunch", recipe: lunchRecipe }, { meal: "dinner", recipe: dinnerRecipe }] as { meal, recipe } (meal)}
                  <td>
                    {#if recipe}
                      <button
                        class="shop-menu-slot"
                        type="button"
                        aria-label={`Modifier le repas du ${day.label.toLowerCase()} ${meal === "breakfast" ? "matin" : meal === "lunch" ? "midi" : "soir"} : ${recipe.name}`}
                        onclick={() =>
                          openModal({
                            type: "shopping-slot",
                            weekStart,
                            dayIndex: day.index,
                            meal: meal as MenuMeal,
                          })}
                      >
                        <span class="shop-menu-slot-name">{recipe.name}</span>
                        <span class="shop-menu-slot-meta">{recipe.servings} portion{recipe.servings > 1 ? "s" : ""}</span>
                      </button>
                    {:else}
                      <button
                        class="shop-menu-slot is-empty"
                        type="button"
                        aria-label={`Choisir une recette pour le ${day.label.toLowerCase()} ${meal === "breakfast" ? "matin" : meal === "lunch" ? "midi" : "soir"}`}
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
          pour {summary.plannedCount} repas. Le prix retenu est le plus bas connu par enseigne.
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
