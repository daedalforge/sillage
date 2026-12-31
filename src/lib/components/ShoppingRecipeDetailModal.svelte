<script lang="ts">
  import { Pencil, TriangleExclamationPoint, X } from "@lucide/svelte";
  import { formatMoney, formatNumber } from "../domain";
  import {
    cookingMethodShortLabel,
    goalsForMeal,
    mealTargetsOf,
    recipeNutrition,
  } from "../nutrition";
  import {
    baseUnitOf,
    personNutritionGoals,
    quantityInProductBase,
    quantityLabel,
    recipeCost,
    recipeCostPerPortion,
    recipeKindLabel,
    recipeUsageCount,
    recipeVersionNumber,
    recommendation,
    shoppingCategoryColor,
    stockOf,
  } from "../shopping";
  import { app, closeModal, myMenuPersonId, openModal } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let { recipeId, weekStart }: { recipeId: number; weekStart: string } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const recipe = $derived(shopping.recipes.find((item) => item.id === recipeId));
  const totalCost = $derived(recipe ? recipeCost(shopping, recipe) : 0);
  const perPortion = $derived(recipe ? recipeCostPerPortion(shopping, recipe) : 0);
  const currentVersion = $derived(recipe ? recipeVersionNumber(recipe) : 1);
  const archivedVersions = $derived(
    recipe?.versions ? [...recipe.versions].sort((a, b) => b.version - a.version) : []
  );
  const usage = $derived(recipe ? recipeUsageCount(shopping, recipe.id, weekStart) : 0);

  function formatVersionDate(raw: string): string {
    if (!raw) return "";
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
    return parsed.toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  function productNameById(productId: number): string {
    return shopping.products.find((item) => item.id === productId)?.name ?? `Produit #${productId}`;
  }
  const nutrition = $derived(
    recipe ? recipeNutrition(recipe, shopping.products, data.nutrition, shopping.lots) : null
  );
  const myGoals = $derived(personNutritionGoals(shopping, myMenuPersonId()));
  const targetMeal = $derived(
    recipe?.targetMealId
      ? mealTargetsOf(myGoals).find((meal) => meal.id === recipe.targetMealId) ?? null
      : null
  );
  const targetMealGoals = $derived(
    targetMeal ? goalsForMeal(myGoals, targetMeal.pct) : null
  );
  const microRows = $derived.by(() => {
    const full = nutrition?.fullPerPortion;
    if (!full) return [];
    return [
      { label: "Fibres", value: `${formatNumber(full.fiberG, 1)} g` },
      { label: "Sucres", value: `${formatNumber(full.sugarsG, 1)} g` },
      { label: "Sel", value: `${formatNumber(full.saltG, 2)} g` },
      { label: "Sodium", value: `${formatNumber(full.sodiumMg, 0)} mg` },
      { label: "Eau", value: `${formatNumber(full.waterG, 0)} g` },
      { label: "Calcium", value: `${formatNumber(full.calciumMg, 0)} mg` },
      { label: "Fer", value: `${formatNumber(full.ironMg, 2)} mg` },
      { label: "Magnésium", value: `${formatNumber(full.magnesiumMg, 0)} mg` },
      { label: "Potassium", value: `${formatNumber(full.potassiumMg, 0)} mg` },
      { label: "Vitamine C", value: `${formatNumber(full.vitaminCMg, 1)} mg` },
      { label: "Vitamine E", value: `${formatNumber(full.vitaminEMg, 2)} mg` },
      { label: "Vitamine D", value: `${formatNumber(full.vitaminDUg, 1)} µg` },
    ];
  });
  const ingredients = $derived.by(() => {
    if (!recipe) return [];
    const detailByProduct = new Map(
      (nutrition?.items ?? []).map((item) => [item.productId, item])
    );
    return recipe.ingredients
      .map((ingredient) => {
        const product = shopping.products.find((item) => item.id === ingredient.productId);
        if (!product) return null;
        const baseUnit = baseUnitOf(shopping, product.id);
        const qtyInBase = quantityInProductBase(
          shopping,
          product.id,
          ingredient.quantity,
          ingredient.unit,
          {
            weightBasis: ingredient.weightBasis,
            yieldFactor: ingredient.yieldFactor,
            cookingMethod: ingredient.cookingMethod,
          }
        );
        const stock = stockOf(shopping, product.id);
        const price = recommendation(shopping, product.id);
        return {
          product,
          quantity: ingredient.quantity,
          unit: ingredient.unit,
          baseUnit,
          qtyInBase,
          cookingBadge: cookingMethodShortLabel(ingredient.cookingMethod),
          weightBasis: ingredient.weightBasis ?? "raw",
          stock,
          inStock: stock >= qtyInBase - 1e-9,
          cost: price ? qtyInBase * price.unitPrice : null,
          nutritionDetail: detailByProduct.get(product.id),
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
          <p class="eyebrow">Recette · {recipeKindLabel(recipe.kind)} · v{currentVersion}</p>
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
          <p>
            {formatMoney(perPortion, 2)} par portion · {recipe.servings}
            portion{recipe.servings > 1 ? "s" : ""}
          </p>
        </div>
      </div>

      <section aria-labelledby="shopping-recipe-nutrition-title">
        <div class="shop-drawer-section-head">
          <h3 id="shopping-recipe-nutrition-title">Valeurs nutritionnelles</h3>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap">
            {#if targetMeal}
              <span class="shop-pill">
                {targetMeal.label} ({formatNumber(targetMeal.pct, Number.isInteger(targetMeal.pct) ? 0 : 1)} %)
              </span>
            {/if}
            {#if nutrition?.perPortion}
              <span class="shop-pill shop-pill--muted">par portion</span>
            {/if}
          </div>
        </div>
        {#if targetMeal && targetMealGoals?.energyKcal !== null && targetMealGoals?.energyKcal !== undefined && nutrition?.perPortion}
          <p class="shop-panel-sub">
            Cible « {targetMeal.label} » : {formatNumber(targetMealGoals.energyKcal, 0)} kcal
            (écart {nutrition.perPortion.energyKcal - targetMealGoals.energyKcal >= 0 ? "+" : ""}{formatNumber(nutrition.perPortion.energyKcal - targetMealGoals.energyKcal, 0)} kcal)
            {#if targetMealGoals.proteinG !== null}
              · P {formatNumber(nutrition.perPortion.proteinG, 0)}/{formatNumber(targetMealGoals.proteinG, 0)}g
            {/if}
            {#if targetMealGoals.carbohydrateG !== null}
              · G {formatNumber(nutrition.perPortion.carbohydrateG, 0)}/{formatNumber(targetMealGoals.carbohydrateG, 0)}g
            {/if}
            {#if targetMealGoals.fatG !== null}
              · L {formatNumber(nutrition.perPortion.fatG, 0)}/{formatNumber(targetMealGoals.fatG, 0)}g
            {/if}
          </p>
        {/if}
        {#if nutrition?.perPortion && nutrition.fullPerPortion}
          <div class="shop-facts">
            <div class="shop-fact">
              <span>Énergie</span>
              <strong>{formatNumber(nutrition.perPortion.energyKcal, 0)} kcal</strong>
              <small>par portion</small>
            </div>
            <div class="shop-fact">
              <span>Protéines</span>
              <strong>{formatNumber(nutrition.perPortion.proteinG, 1)} g</strong>
              <small>
                {nutrition.macroSplit ? `${nutrition.macroSplit.proteinPct} %` : "par portion"}
              </small>
            </div>
            <div class="shop-fact">
              <span>Glucides</span>
              <strong>{formatNumber(nutrition.perPortion.carbohydrateG, 1)} g</strong>
              <small>
                {nutrition.macroSplit
                  ? `${nutrition.macroSplit.carbohydratePct} %`
                  : "par portion"}
              </small>
            </div>
            <div class="shop-fact">
              <span>Lipides</span>
              <strong>{formatNumber(nutrition.perPortion.fatG, 1)} g</strong>
              <small>
                {nutrition.macroSplit ? `${nutrition.macroSplit.fatPct} %` : "par portion"}
              </small>
            </div>
          </div>

          {#if nutrition.macroSplit}
            <div class="nutrition-split-bar" aria-label="Répartition énergétique protéines glucides lipides">
              <span
                class="nutrition-split-p"
                style={`width:${nutrition.macroSplit.proteinPct}%`}
                title={`Protéines ${nutrition.macroSplit.proteinPct} %`}
              ></span>
              <span
                class="nutrition-split-c"
                style={`width:${nutrition.macroSplit.carbohydratePct}%`}
                title={`Glucides ${nutrition.macroSplit.carbohydratePct} %`}
              ></span>
              <span
                class="nutrition-split-f"
                style={`width:${nutrition.macroSplit.fatPct}%`}
                title={`Lipides ${nutrition.macroSplit.fatPct} %`}
              ></span>
            </div>
          {/if}

          <p class="shop-panel-sub">
            Fibres {formatNumber(nutrition.fullPerPortion.fiberG, 1)} g · Sucres
            {formatNumber(nutrition.fullPerPortion.sugarsG, 1)} g · Sel
            {formatNumber(nutrition.fullPerPortion.saltG, 2)} g par portion
            {#if nutrition.approximate} · estimation{/if}
          </p>

          <details class="shop-nutrition-details">
            <summary class="shop-nutrition-details-title">
              Détail micronutriments <span>par portion</span>
            </summary>
            <dl class="shop-nutrition-grid">
              {#each microRows as row (row.label)}
                <div class="shop-nutrition-item">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              {/each}
            </dl>
          </details>

          {#each nutrition.warnings as warning (warning)}
            <div class="shop-menu-coverage is-warning nutrition-warning">
              <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{warning}</span>
            </div>
          {/each}

          {#if nutrition.missing.length > 0}
            <p class="form-error">
              Estimation partielle : données manquantes pour {nutrition.missing.join(", ")}.
            </p>
          {/if}
        {:else}
          <p class="shop-panel-sub">
            Associez des valeurs nutritionnelles aux produits de cette recette (et un poids
            unitaire pour les produits en pièces) pour calculer les macros.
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
                      <strong>
                        {ingredient.product.name}
                        {#if ingredient.cookingBadge}
                          <span class="shop-pill shop-pill--muted">{ingredient.cookingBadge}</span>
                        {/if}
                        {#if ingredient.weightBasis === "cooked"}
                          <span class="shop-pill shop-pill--muted">pesé cuit</span>
                        {/if}
                      </strong>
                      <small>
                        {quantityLabel(ingredient.unit, ingredient.quantity)}
                        {#if ingredient.nutritionDetail?.full}
                          · {formatNumber(ingredient.nutritionDetail.full.energyKcal, 0)} kcal
                        {/if}
                      </small>
                    </div>
                  </div>
                </div>
                <div class="shop-detail-lot-side">
                  <strong>{ingredient.cost === null ? "—" : formatMoney(ingredient.cost, 2)}</strong>
                  <small
                    class={ingredient.inStock
                      ? "shop-recipe-ingredient-status"
                      : "shop-recipe-ingredient-status is-missing"}
                  >
                    {ingredient.inStock
                      ? "En stock"
                      : `Manque ${quantityLabel(ingredient.baseUnit, Math.max(0, ingredient.qtyInBase - ingredient.stock))}`}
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

      {#if archivedVersions.length > 0}
        <section aria-labelledby="shopping-recipe-history-title">
          <div class="shop-drawer-section-head">
            <h3 id="shopping-recipe-history-title">Historique des versions</h3>
            <small class="shop-panel-sub">Lecture seule</small>
          </div>
          <div class="shop-detail-list">
            {#each archivedVersions as old (old.version)}
              <div class="shop-detail-lot">
                <div class="shop-detail-lot-main">
                  <div class="shop-product-copy">
                    <strong>
                      v{old.version} · {old.name}
                      {#if old.createdAt}
                        <span class="shop-pill shop-pill--muted">{formatVersionDate(old.createdAt)}</span>
                      {/if}
                    </strong>
                    <small>
                      {old.servings} portion{old.servings > 1 ? "s" : ""} ·
                      {old.ingredients.map((ing) => `${productNameById(ing.productId)} (${quantityLabel(ing.unit, ing.quantity)})`).join(", ")}
                    </small>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        </section>
      {/if}

      <div class="shop-drawer-actions">
        <button
          class="btn btn--outline btn--block"
          type="button"
          onclick={() => openModal({ type: "shopping-recipe", recipeId: recipe.id })}
        >
          <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />Modifier la recette
        </button>
      </div>
    </div>
  {/if}
</BaseModal>
