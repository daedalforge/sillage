<script lang="ts">
  import { ChefHat, ChevronRight, Pencil, Plus, Scale, Trash, Users } from "@lucide/svelte";
  import { formatMoney, formatNumber } from "../domain";
  import { recipeNutrition } from "../nutrition";
  import {
    recipeCostPerPortion,
    recipeKindLabel,
    recipeUsageCount,
    removeRecipeFromMenus,
    slotUsesRecipe,
  } from "../shopping";
  import { app, openModal, requestConfirm, showToast, updateShopping } from "../store.svelte";
  import type { Recipe, ShoppingState } from "../types";

  let {
    shopping,
    weekStart,
  }: {
    shopping: ShoppingState;
    weekStart: string;
  } = $props();

  const nutritionEntries = $derived(app.data?.nutrition ?? []);

  async function removeRecipe(recipe: Recipe): Promise<void> {
    const used = shopping.menuSlots.filter((slot) => slotUsesRecipe(slot, recipe.id)).length;
    const message = used
      ? `Supprimer « ${recipe.name} » et la retirer de ${used} ${used > 1 ? "menus" : "menu"} ?`
      : `Supprimer la recette « ${recipe.name} » ?`;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${recipe.name} » ?`,
        message,
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await updateShopping((next) => {
      next.recipes = next.recipes.filter((item) => item.id !== recipe.id);
      removeRecipeFromMenus(next, recipe.id);
    });
    if (!ok) return;
    showToast("Recette supprimée.");
  }
</script>

<div class="shop-panel">
  <section class="panel shop-list-panel" aria-labelledby="shopping-recipes-tab-title">
    <div class="shop-list-head">
      <div>
        <p class="eyebrow">Bibliothèque</p>
        <h2 class="shop-panel-title" id="shopping-recipes-tab-title">Recettes</h2>
        <p class="shop-panel-sub">
          Composez vos recettes, ajustez les portions et suivez le coût par portion.
          Le coût utilise le meilleur prix connu pour chaque ingrédient.
        </p>
      </div>
      <button
        class="btn btn--outline btn--sm"
        type="button"
        onclick={() => openModal({ type: "shopping-recipe" })}
      >
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une recette
      </button>
    </div>

    {#if shopping.recipes.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucune recette pour l’instant</strong>
        <span>Créez une recette pour composer vos menus de la semaine.</span>
        <button
          class="btn btn--primary btn--sm"
          type="button"
          onclick={() => openModal({ type: "shopping-recipe" })}
        >
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une recette
        </button>
      </div>
    {:else}
      <div class="shop-recipes-grid">
        {#each shopping.recipes as recipe (recipe.id)}
          {const usage = $derived(recipeUsageCount(shopping, recipe.id, weekStart))}
          {const nutrition = $derived(recipeNutrition(recipe, shopping.products, nutritionEntries, shopping.lots))}
          <article class="shop-recipe-card" aria-label={`Recette ${recipe.name}`}>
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
              {#if nutrition.perPortion}
                <span>{formatNumber(nutrition.perPortion.energyKcal, 0)} kcal / part</span>
              {:else}
                <span>{recipe.ingredients.length} ingrédient{recipe.ingredients.length > 1 ? "s" : ""}</span>
              {/if}
            </div>
            <div class="shop-recipe-foot">
              <span class="shop-recipe-use">
                {usage ? `${usage} menu${usage > 1 ? "s" : ""} cette semaine` : "Aucun menu cette semaine"}
              </span>
              <div class="shop-recipe-actions">
                <button
                  class="icon-button icon-button--tiny"
                  type="button"
                  title="Modifier la recette"
                  aria-label={`Modifier la recette ${recipe.name}`}
                  onclick={() => openModal({ type: "shopping-recipe", recipeId: recipe.id })}
                >
                  <Pencil size={13} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <button
                  class="icon-button icon-button--tiny"
                  type="button"
                  title="Supprimer la recette"
                  aria-label={`Supprimer la recette ${recipe.name}`}
                  onclick={() => void removeRecipe(recipe)}
                >
                  <Trash size={13} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <button
                  class="link-button"
                  type="button"
                  aria-label={`Voir la recette ${recipe.name}`}
                  onclick={() =>
                    openModal({
                      type: "shopping-recipe-detail",
                      recipeId: recipe.id,
                      weekStart,
                    })}
                >
                  Voir <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
</div>
