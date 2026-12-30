<script lang="ts">
  import { Pencil, X } from "@lucide/svelte";
  import { formatMoney, formatNumber } from "../domain";
  import { recipeNutrition } from "../nutrition";
  import {
    quantityLabel,
    recipeCost,
    recipeCostPerPortion,
    recipeKindLabel,
    recipeUsageCount,
    recommendation,
    shoppingCategoryColor,
    stockOf,
  } from "../shopping";
  import { app, closeModal, openModal } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let { recipeId, weekStart }: { recipeId: number; weekStart: string } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const recipe = $derived(shopping.recipes.find((item) => item.id === recipeId));
  const totalCost = $derived(recipe ? recipeCost(shopping, recipe) : 0);
  const perPortion = $derived(recipe ? recipeCostPerPortion(shopping, recipe) : 0);
  const usage = $derived(recipe ? recipeUsageCount(shopping, recipe.id, weekStart) : 0);
  const nutrition = $derived(
    recipe ? recipeNutrition(recipe, shopping.products, data.nutrition) : null
  );
  const ingredients = $derived.by(() => {
    if (!recipe) return [];
    return recipe.ingredients
      .map((ingredient) => {
        const product = shopping.products.find((item) => item.id === ingredient.productId);
        if (!product) return null;
        return {
          product,
          quantity: ingredient.quantity,
          unit: ingredient.unit,
          stock: stockOf(shopping, product.id),
          inStock: stockOf(shopping, product.id) >= ingredient.quantity - 1e-9,
          cost: (() => {
            const price = recommendation(shopping, product.id);
            return price ? ingredient.quantity * price.unitPrice : null;
          })(),
        };
      })
      .filter((ingredient): ingredient is NonNullable<typeof ingredient> => Boolean(ingredient));
  });
</script>

<BaseModal labelId="shopping-recipe-detail-title">
  {#if recipe}
    <div class="shop-drawer-body">
      <header class="shop-drawer-head">
        <div>
          <p class="eyebrow">Recette · {recipeKindLabel(recipe.kind)}</p>
          <h2 id="shopping-recipe-detail-title">{recipe.name}</h2>
        </div>
        <div class="shop-drawer-head-actions">
          <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
            <X size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div class="shop-facts">
        <div class="shop-fact">
          <span>Type</span>
          <strong>{recipeKindLabel(recipe.kind)}</strong>
          <small>{ingredients.length} ingrédient{ingredients.length > 1 ? "s" : ""}</small>
        </div>
        <div class="shop-fact">
          <span>Portions</span>
          <strong>{recipe.servings}</strong>
          <small>à partager</small>
        </div>
        <div class="shop-fact">
          <span>Coût par portion</span>
          <strong>{formatMoney(perPortion, 2)}</strong>
          <small>au meilleur prix</small>
        </div>
        <div class="shop-fact">
          <span>Menus prévus</span>
          <strong>{usage}</strong>
          <small>cette semaine</small>
        </div>
      </div>

      <div class="shop-drawer-need">
        <div>
          <p class="eyebrow">Coût de la recette</p>
          <strong>{formatMoney(totalCost, 2)}</strong>
          <p>{formatMoney(perPortion, 2)} par portion · {recipe.servings} portion{recipe.servings > 1 ? "s" : ""}</p>
        </div>
      </div>

      <section aria-labelledby="shopping-recipe-nutrition-title">
        <div class="shop-drawer-section-head">
          <h3 id="shopping-recipe-nutrition-title">Valeurs nutritionnelles</h3>
          {#if nutrition?.perPortion}
            <span class="shop-pill shop-pill--muted">par portion</span>
          {/if}
        </div>
        {#if nutrition?.perPortion}
          <div class="shop-facts">
            <div class="shop-fact">
              <span>Énergie</span>
              <strong>{formatNumber(nutrition.perPortion.energyKcal, 0)} kcal</strong>
              <small>par portion</small>
            </div>
            <div class="shop-fact">
              <span>Protéines</span>
              <strong>{formatNumber(nutrition.perPortion.proteinG, 1)} g</strong>
              <small>par portion</small>
            </div>
            <div class="shop-fact">
              <span>Glucides</span>
              <strong>{formatNumber(nutrition.perPortion.carbohydrateG, 1)} g</strong>
              <small>par portion</small>
            </div>
            <div class="shop-fact">
              <span>Lipides</span>
              <strong>{formatNumber(nutrition.perPortion.fatG, 1)} g</strong>
              <small>par portion</small>
            </div>
          </div>
          <p class="shop-panel-sub">
            Estimation d’après les ingrédients crus, hors pertes de cuisson
            {#if nutrition.approximate} · conversion volume/poids approximée{/if}
          </p>
          {#if nutrition.missing.length > 0}
            <p class="form-error">
              Estimation partielle : données manquantes pour
              {nutrition.missing.join(", ")}.
            </p>
          {/if}
        {:else}
          <p class="shop-panel-sub">
            Associez des valeurs nutritionnelles et une contenance aux produits de cette
            recette pour calculer les macros.
          </p>
        {/if}
      </section>

      <section aria-labelledby="shopping-recipe-ingredients-title">
        <div class="shop-drawer-section-head">
          <h3 id="shopping-recipe-ingredients-title">Ingrédients</h3>
        </div>
        {#if ingredients.length === 0}
          <div class="empty-state empty-state--panel">
            <strong>Aucun ingrédient</strong>
            <span>Modifiez la recette pour lui ajouter des ingrédients.</span>
          </div>
        {:else}
          <div class="shop-detail-list">
            {#each ingredients as ingredient (ingredient.product.id)}
              {const color = $derived(shoppingCategoryColor(shopping, ingredient.product.category))}
              <div class="shop-detail-lot">
                <div class="shop-detail-lot-main">
                  <div class="shop-product">
                    <span
                      class="shop-product-mark"
                      style={`color:${color};background:${color}1f`}
                      aria-hidden="true"
                    >{ingredient.product.name.charAt(0).toUpperCase()}</span>
                    <div class="shop-product-copy">
                      <strong>{ingredient.product.name}</strong>
                      <small>{quantityLabel(ingredient.unit, ingredient.quantity)}</small>
                    </div>
                  </div>
                </div>
                <div class="shop-detail-lot-side">
                  <strong>{ingredient.cost === null ? "—" : formatMoney(ingredient.cost, 2)}</strong>
                  <small class={ingredient.inStock ? "shop-recipe-ingredient-status" : "shop-recipe-ingredient-status is-missing"}>
                    {ingredient.inStock ? "En stock" : `Manque ${quantityLabel(ingredient.unit, Math.max(0, ingredient.quantity - ingredient.stock))}`}
                  </small>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      {#if recipe.description}
        <p class="shop-panel-sub">{recipe.description}</p>
      {/if}

      <div class="shop-drawer-actions">
        <button class="btn btn--outline btn--block" type="button" onclick={() => openModal({ type: "shopping-recipe", recipeId: recipe.id })}>
          <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />Modifier la recette
        </button>
      </div>
    </div>
  {/if}
</BaseModal>
