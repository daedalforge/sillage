<script lang="ts">
  import { ChefHat, Plus, X } from "@lucide/svelte";
  import { formatMoney } from "../domain";
  import {
    menuRecipes,
    menuSlotFor,
    recipeCostPerPortion,
    weekDaysFor,
  } from "../shopping";
  import { app, closeModal, openModal, updateShopping } from "../store.svelte";
  import type { MenuMeal } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    weekStart,
    dayIndex,
    meal,
  }: { weekStart: string; dayIndex: number; meal: MenuMeal } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const day = $derived(weekDaysFor(weekStart)[dayIndex]);
  const current = $derived(menuSlotFor(shopping, weekStart, dayIndex, meal));
  const recipes = $derived(menuRecipes(shopping));
  const mealLabel = $derived(meal === "breakfast" ? "Matin" : meal === "lunch" ? "Midi" : "Soir");

  async function assign(recipeId: number): Promise<void> {
    const ok = await updateShopping(
      (next) => {
        const existing = next.menuSlots.find(
          (slot) =>
            slot.weekStart === weekStart &&
            slot.dayIndex === dayIndex &&
            slot.meal === meal
        );
        if (existing) existing.recipeId = recipeId;
        else
          next.menuSlots.push({
            weekStart,
            dayIndex,
            meal,
            recipeId,
            status: "planned",
            consumedAt: null,
            portions: null,
          });
      },
      "Menu mis à jour."
    );
    if (ok) closeModal();
  }

  async function remove(): Promise<void> {
    const ok = await updateShopping(
      (next) => {
        next.menuSlots = next.menuSlots.filter(
          (slot) =>
            !(
              slot.weekStart === weekStart &&
              slot.dayIndex === dayIndex &&
              slot.meal === meal
            )
        );
      },
      "Repas retiré du menu."
    );
    if (ok) closeModal();
  }
</script>

<BaseModal labelId="shopping-slot-title">
  <div class="modal-form">
    <header class="dialog-head">
      <div>
        <p class="eyebrow">{day?.label} {day?.shortDate} · {mealLabel}</p>
        <h2 id="shopping-slot-title">Choisir une recette</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if recipes.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>{shopping.recipes.length === 0 ? "Aucune recette" : "Aucune recette autorisée dans les menus"}</strong>
        <span>
          {shopping.recipes.length === 0
            ? "Créez une recette pour composer ce repas."
            : "Vérifiez les catégories de produits utilisées par vos recettes."}
        </span>
        <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-recipe" })}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Créer une recette
        </button>
      </div>
    {:else}
      <div class="shop-slot-options">
        {#each recipes as recipe (recipe.id)}
          <button
            class="shop-recipe-option"
            class:is-current={current?.recipeId === recipe.id}
            type="button"
            disabled={app.saving}
            onclick={() => void assign(recipe.id)}
          >
            <span class="shop-recipe-option-icon">
              <ChefHat size={16} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span class="shop-recipe-option-copy">
              <strong>{recipe.name}</strong>
              <small>{recipe.description || `${recipe.ingredients.length} ingrédient${recipe.ingredients.length > 1 ? "s" : ""}`}</small>
            </span>
            <span class="shop-recipe-option-cost">
              {formatMoney(recipeCostPerPortion(shopping, recipe), 2)}
              <small>/ portion</small>
            </span>
          </button>
        {/each}
      </div>
      <div class="dialog-actions">
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        {#if current}
          <button class="btn btn--soft" type="button" disabled={app.saving} onclick={() => void remove()}>
            Retirer ce repas
          </button>
        {/if}
      </div>
    {/if}
  </div>
</BaseModal>
