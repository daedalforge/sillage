<script lang="ts">
  import { untrack } from "svelte";
  import { ChefHat, Copy, Flame, Lock, LockOpen, Plus, Sparkles, Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import { formatMoney, formatNumber, parseAmount } from "../domain";
  import {
    COOKING_METHODS,
    cookingMethodShortLabel,
    defaultYieldFactor,
    foodStateLabel,
    goalsForMeal,
    mealTargetsOf,
    optimizeRecipeIngredients,
    pickBestVariantForMethod,
    recipeNutrition,
    type RecipeOptimizeMode,
  } from "../nutrition";
  import {
    baseUnitOf,
    commitRecipeUpdate,
    isRecipeCategory,
    personNutritionGoals,
    quantityInProductBase,
    quantityLabel,
    recipeProducts,
    recipeVersionNumber,
    recommendation,
    removeRecipeFromMenus,
    slotUsesRecipe,
  } from "../shopping";
  import { compatibleUnitChoices, unitsCompatible } from "../units";
  import {
    app,
    closeModal,
    myMenuPersonId,
    openModal,
    requestConfirm,
    showToast,
    updateShopping,
  } from "../store.svelte";
  import type {
    CookingMethod,
    NutritionEntry,
    Recipe,
    RecipeKind,
    WeightBasis,
  } from "../types";
  import BaseModal from "./BaseModal.svelte";

  interface IngredientDraft {
    key: number;
    productId: number;
    quantity: string;
    unit: string;
    cookingMethod: CookingMethod | "";
    weightBasis: WeightBasis;
    yieldFactor: string;
    nutritionId: number | null;
    cookingOpen: boolean;
    locked: boolean;
  }

  let { recipeId }: { recipeId?: number } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const recipe = $derived(
    recipeId ? shopping.recipes.find((item) => item.id === recipeId) : undefined
  );
  let copying = $state(false);
  const editing = $derived(Boolean(recipe) && !copying);
  const availableProducts = $derived(recipeProducts(shopping));
  const recipeMenus = $derived(
    recipe ? shopping.menuSlots.filter((slot) => slotUsesRecipe(slot, recipe.id)).length : 0
  );

  let keySeed = 0;
  let variantsByEntryId = $state<Record<number, NutritionEntry[]>>({});
  let loadedVariantEntries = $state<NutritionEntry[]>([]);

  const allNutritionEntries = $derived.by(() => {
    const map = new Map<number, NutritionEntry>();
    for (const entry of data.nutrition) map.set(entry.id, entry);
    for (const entry of loadedVariantEntries) map.set(entry.id, entry);
    return [...map.values()];
  });

  function ingredientProduct(productId: number) {
    return shopping.products.find((item) => item.id === productId);
  }

  function defaultUnit(productId: number, current = ""): string {
    const lot = shopping.lots.find((item) => item.productId === productId);
    if (lot) return lot.netUnit;
    for (const other of shopping.recipes) {
      const saved = other.ingredients.find((item) => item.productId === productId);
      if (saved) return saved.unit;
    }
    if (current.trim()) return current.trim();
    const product = ingredientProduct(productId);
    return product && isRecipeCategory(shopping, product.category) ? "g" : "pièce";
  }

  function unitChoices(productId: number, current: string): string[] {
    if (!productId) return ["g", "kg", "ml", "cl", "L", "pièce"];
    const product = ingredientProduct(productId);
    const base = baseUnitOf(shopping, productId);
    return compatibleUnitChoices(base, product, current);
  }

  function newIngredient(
    productId = 0,
    quantity = "1",
    unit = "",
    cooking?: {
      cookingMethod?: CookingMethod | null;
      weightBasis?: WeightBasis | null;
      yieldFactor?: number | null;
      nutritionId?: number | null;
    }
  ): IngredientDraft {
    keySeed += 1;
    return {
      key: keySeed,
      productId,
      quantity,
      unit: unit || (productId ? defaultUnit(productId) : ""),
      cookingMethod: cooking?.cookingMethod ?? "",
      weightBasis: cooking?.weightBasis ?? "raw",
      yieldFactor:
        cooking?.yieldFactor != null ? formatNumber(cooking.yieldFactor, 2) : "",
      nutritionId: cooking?.nutritionId ?? null,
      cookingOpen: Boolean(
        cooking?.cookingMethod || cooking?.nutritionId || cooking?.weightBasis === "cooked"
      ),
      locked: false,
    };
  }

  const initial = untrack(() => ({
    name: recipe?.name ?? "",
    kind: (recipe?.kind ?? "plat") as RecipeKind,
    servings: recipe ? String(recipe.servings) : "2",
    description: recipe?.description ?? "",
    targetMealId: recipe?.targetMealId ?? "",
    ingredients:
      recipe && recipe.ingredients.length
        ? recipe.ingredients.map((ingredient) =>
            newIngredient(ingredient.productId, String(ingredient.quantity), ingredient.unit, {
              cookingMethod: ingredient.cookingMethod,
              weightBasis: ingredient.weightBasis,
              yieldFactor: ingredient.yieldFactor,
              nutritionId: ingredient.nutritionId,
            })
          )
        : [newIngredient()],
  }));

  let name = $state(initial.name);
  let kind = $state<RecipeKind>(initial.kind);
  let servings = $state(initial.servings);
  let description = $state(initial.description);
  let targetMealId = $state(initial.targetMealId);
  let optimizeMode = $state<RecipeOptimizeMode>("optimize");
  let ingredients = $state<IngredientDraft[]>(initial.ingredients);
  let error = $state("");

  const myGoals = $derived(personNutritionGoals(shopping, myMenuPersonId()));
  const mealTargets = $derived(mealTargetsOf(myGoals));
  const selectedMealTarget = $derived(
    targetMealId ? mealTargets.find((meal) => meal.id === targetMealId) ?? null : null
  );
  const mealNutritionTarget = $derived(
    selectedMealTarget ? goalsForMeal(myGoals, selectedMealTarget.pct) : null
  );
  const optimizationPreview = $derived.by(() => {
    if (!mealNutritionTarget) return null;
    const parsedServings = parseAmount(servings);
    const validServings = parsedServings && parsedServings > 0 ? parsedServings : 1;
    const optIngredients = ingredients
      .map((item) => {
        const qty = parseAmount(item.quantity);
        const product = ingredientProduct(item.productId);
        if (!product || qty === null || qty <= 0) return null;
        const parsedYield = item.yieldFactor.trim() ? parseAmount(item.yieldFactor) : null;
        return {
          productId: item.productId,
          productName: product.name,
          quantity: qty,
          unit: item.unit.trim() || defaultUnit(item.productId),
          locked: item.locked,
          cookingMethod: item.cookingMethod || null,
          weightBasis: item.weightBasis,
          yieldFactor: parsedYield && parsedYield > 0 ? parsedYield : null,
          nutritionId: item.nutritionId,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (optIngredients.length === 0) return null;
    return optimizeRecipeIngredients(
      optIngredients,
      validServings,
      mealNutritionTarget,
      shopping.products,
      allNutritionEntries,
      shopping.lots,
      { mode: optimizeMode }
    );
  });

  function applyOptimization(): void {
    const preview = optimizationPreview;
    if (!preview || !preview.adjustable) return;
    const byProductId = new Map(preview.items.map((item) => [item.productId, item]));
    for (const ing of ingredients) {
      const suggestion = byProductId.get(ing.productId);
      if (!suggestion || suggestion.locked || !suggestion.hasNutrition) continue;
      if (!Number.isFinite(suggestion.suggestedQuantity) || suggestion.suggestedQuantity <= 0) {
        continue;
      }
      ing.quantity = String(suggestion.suggestedQuantity);
    }
    showToast("Poids ajustés selon la cible du repas. Pensez à enregistrer la recette.");
  }

  async function ensureVariants(productId: number): Promise<NutritionEntry[]> {
    const product = ingredientProduct(productId);
    const entryId = product?.nutritionId;
    if (!entryId) return [];
    if (variantsByEntryId[entryId]) return variantsByEntryId[entryId];
    try {
      const list = await api.nutritionVariants(entryId);
      variantsByEntryId = { ...variantsByEntryId, [entryId]: list };
      if (list.length > 0) {
        loadedVariantEntries = [...loadedVariantEntries, ...list];
      }
      return list;
    } catch {
      return [];
    }
  }

  function variantsFor(productId: number): NutritionEntry[] {
    const entryId = ingredientProduct(productId)?.nutritionId;
    if (!entryId) return [];
    return variantsByEntryId[entryId] ?? [];
  }

  async function toggleCooking(ingredient: IngredientDraft): Promise<void> {
    ingredient.cookingOpen = !ingredient.cookingOpen;
    if (ingredient.cookingOpen && ingredient.productId) {
      await ensureVariants(ingredient.productId);
    }
  }

  async function onCookingMethodChange(ingredient: IngredientDraft): Promise<void> {
    const product = ingredientProduct(ingredient.productId);
    if (!ingredient.cookingMethod || ingredient.cookingMethod === "raw") {
      ingredient.nutritionId = null;
      ingredient.yieldFactor = "";
      return;
    }
    const baseEntry = product?.nutritionId
      ? allNutritionEntries.find((e) => e.id === product.nutritionId)
      : undefined;
    const suggestedYield = defaultYieldFactor(ingredient.cookingMethod, product, baseEntry);
    ingredient.yieldFactor = formatNumber(suggestedYield, 2);

    const list = await ensureVariants(ingredient.productId);
    const matched = pickBestVariantForMethod(list, ingredient.cookingMethod);
    ingredient.nutritionId = matched ? matched.id : null;
  }

  const estimatedCost = $derived(
    ingredients.reduce((total, ingredient) => {
      if (!ingredient.productId) return total;
      const quantity = parseAmount(ingredient.quantity);
      const price = recommendation(shopping, ingredient.productId);
      if (quantity === null || quantity <= 0 || !price) return total;
      const unit = ingredient.unit.trim() || defaultUnit(ingredient.productId);
      const parsedYield = ingredient.yieldFactor.trim()
        ? parseAmount(ingredient.yieldFactor)
        : null;
      const qtyInBase = quantityInProductBase(shopping, ingredient.productId, quantity, unit, {
        weightBasis: ingredient.weightBasis,
        yieldFactor: parsedYield && parsedYield > 0 ? parsedYield : null,
        cookingMethod: ingredient.cookingMethod || null,
      });
      return total + qtyInBase * price.unitPrice;
    }, 0)
  );

  const previewNutrition = $derived.by(() => {
    const parsedServings = parseAmount(servings);
    const validIngredients = ingredients
      .map((item) => {
        const qty = parseAmount(item.quantity);
        if (!item.productId || qty === null || qty <= 0) return null;
        const parsedYield = item.yieldFactor.trim() ? parseAmount(item.yieldFactor) : null;
        return {
          productId: item.productId,
          quantity: qty,
          unit: item.unit.trim() || defaultUnit(item.productId),
          cookingMethod: item.cookingMethod || null,
          weightBasis: item.weightBasis,
          yieldFactor: parsedYield && parsedYield > 0 ? parsedYield : null,
          nutritionId: item.nutritionId,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    if (validIngredients.length === 0) return null;
    const draftRecipe: Recipe = {
      id: 0,
      name: name.trim() || "Brouillon",
      kind,
      servings: parsedServings && parsedServings > 0 ? parsedServings : 1,
      description: "",
      ingredients: validIngredients,
    };
    return recipeNutrition(draftRecipe, shopping.products, allNutritionEntries, shopping.lots);
  });

  function addIngredient(): void {
    const used = new Set(ingredients.map((ingredient) => ingredient.productId));
    const candidate = availableProducts.find((item) => !used.has(item.id));
    ingredients.push(newIngredient(candidate?.id ?? 0));
  }

  function syncUnit(ingredient: IngredientDraft): void {
    ingredient.unit = defaultUnit(ingredient.productId, ingredient.unit);
    ingredient.nutritionId = null;
    if (ingredient.cookingOpen && ingredient.productId) {
      void ensureVariants(ingredient.productId);
    }
  }

  function removeIngredient(key: number): void {
    if (ingredients.length <= 1) return;
    ingredients = ingredients.filter((ingredient) => ingredient.key !== key);
  }

  function duplicate(): void {
    if (!recipe) return;
    const suffix = " - (copie)";
    const limit = 90;
    name =
      recipe.name.length + suffix.length <= limit
        ? `${recipe.name}${suffix}`
        : `${recipe.name.slice(0, limit - suffix.length).trimEnd()}${suffix}`;
    kind = recipe.kind;
    servings = String(recipe.servings);
    description = recipe.description;
    targetMealId = recipe.targetMealId ?? "";
    ingredients = recipe.ingredients.length
      ? recipe.ingredients.map((ingredient) =>
          newIngredient(ingredient.productId, String(ingredient.quantity), ingredient.unit, {
            cookingMethod: ingredient.cookingMethod,
            weightBasis: ingredient.weightBasis,
            yieldFactor: ingredient.yieldFactor,
            nutritionId: ingredient.nutritionId,
          })
        )
      : [newIngredient()];
    copying = true;
    error = "";
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    const trimmedName = name.trim();
    if (!trimmedName) {
      error = "Le nom de la recette est obligatoire.";
      return;
    }
    if (
      shopping.recipes.some(
        (item) =>
          item.id !== (copying ? undefined : recipeId) &&
          item.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase()
      )
    ) {
      error = "Une recette porte déjà ce nom.";
      return;
    }
    const parsedServings = parseAmount(servings);
    if (parsedServings === null || parsedServings < 1 || !Number.isInteger(parsedServings)) {
      error = "Le nombre de portions doit être un entier supérieur ou égal à 1.";
      return;
    }
    if (ingredients.length === 0) {
      error = "Ajoutez au moins un ingrédient.";
      return;
    }

    const merged = new Map<
      number,
      {
        quantity: number;
        unit: string;
        cookingMethod: CookingMethod | null;
        weightBasis: WeightBasis | null;
        yieldFactor: number | null;
        nutritionId: number | null;
      }
    >();

    for (const ingredient of ingredients) {
      const product = ingredientProduct(ingredient.productId);
      if (!product) {
        error = "Choisissez un ingrédient pour chaque ligne.";
        return;
      }
      if (!isRecipeCategory(shopping, product.category)) {
        error =
          "Les ingrédients d’une recette doivent appartenir à une catégorie autorisée dans les recettes.";
        return;
      }
      const quantity = parseAmount(ingredient.quantity);
      if (quantity === null || quantity <= 0) {
        error = `La quantité de « ${product.name} » doit être positive (valeur actuelle : « ${ingredient.quantity || "vide"} »).`;
        return;
      }
      const unit = ingredient.unit.trim() || defaultUnit(product.id);
      if (!unit) {
        error = `Indiquez l’unité de ${product.name}.`;
        return;
      }
      const lot = shopping.lots.find((item) => item.productId === product.id);
      if (lot && !unitsCompatible(lot.netUnit, unit, product)) {
        error = `L’unité « ${unit} » de ${product.name} n’est pas compatible avec le stock (${lot.netUnit}). Renseignez le poids d’une pièce sur la fiche produit si nécessaire.`;
        return;
      }
      let parsedYield: number | null = null;
      if (ingredient.yieldFactor.trim()) {
        const value = parseAmount(ingredient.yieldFactor);
        if (value === null || value <= 0 || value > 10) {
          error = `Le rendement de cuisson de ${product.name} doit être compris entre 0 et 10.`;
          return;
        }
        parsedYield = value;
      }

      const current = merged.get(product.id);
      if (current && current.unit.toLowerCase() !== unit.toLowerCase()) {
        error = `Un même ingrédient (${product.name}) ne doit pas apparaître avec deux unités différentes.`;
        return;
      }
      merged.set(product.id, {
        quantity: (current?.quantity ?? 0) + quantity,
        unit,
        cookingMethod: ingredient.cookingMethod || null,
        weightBasis: ingredient.weightBasis === "cooked" ? "cooked" : null,
        yieldFactor: parsedYield,
        nutritionId: ingredient.nutritionId ?? null,
      });
    }

    const nextIngredients = [...merged.entries()].map(([productId, value]) => ({
      productId,
      quantity: value.quantity,
      unit: value.unit,
      cookingMethod: value.cookingMethod,
      weightBasis: value.weightBasis,
      yieldFactor: value.yieldFactor,
      nutritionId: value.nutritionId,
    }));
    let createdVersion: number | null = null;
    let mealChanged = false;
    const cleanTargetMealId = targetMealId.trim() || null;
    const ok = await updateShopping((next) => {
      const values = {
        name: trimmedName,
        kind,
        servings: parsedServings,
        description: description.trim(),
        ingredients: nextIngredients,
      };
      if (recipeId && !copying) {
        const target = next.recipes.find((item) => item.id === recipeId);
        if (target) {
          if (commitRecipeUpdate(target, values)) {
            createdVersion = recipeVersionNumber(target);
          }
          if ((target.targetMealId ?? null) !== cleanTargetMealId) {
            target.targetMealId = cleanTargetMealId;
            mealChanged = true;
          }
        }
      } else {
        const id = next.recipes.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        next.recipes.push({
          id,
          ...values,
          targetMealId: cleanTargetMealId,
          version: 1,
          versions: [],
        });
      }
    });
    if (!ok) return;
    showToast(
      editing
        ? createdVersion
          ? `Recette enregistrée (v${createdVersion}).`
          : mealChanged
            ? "Repas cible mis à jour."
            : "Aucun changement détecté."
        : copying
          ? "Recette dupliquée."
          : "Recette ajoutée."
    );
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!recipe) return;
    const message = recipeMenus
      ? `Supprimer « ${recipe.name} » et la retirer de ${recipeMenus} ${recipeMenus > 1 ? "menus" : "menu"} ?`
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
    closeModal();
  }
</script>

<BaseModal labelId="shopping-recipe-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">
          Recette{#if editing && recipe} · v{recipeVersionNumber(recipe)}{/if}
        </p>
        <h2 id="shopping-recipe-modal-title">
          {copying
            ? "Dupliquer la recette"
            : editing
              ? "Modifier la recette"
              : "Ajouter une recette"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if editing && recipe}
      <p class="shop-panel-sub">
        Enregistrer une modification créera la version <strong>v{recipeVersionNumber(recipe) + 1}</strong>.
        Les menus déjà validés garderont leur version et leur prix figés ; les menus non validés prendront la nouvelle version.
      </p>
    {/if}

    {#if availableProducts.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun produit alimentaire</strong>
        <span>Ajoutez un produit dans la catégorie Alimentation pour créer une recette.</span>
        <button
          class="btn btn--primary btn--sm"
          type="button"
          onclick={() => openModal({ type: "shopping-product" })}
        >
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un produit
        </button>
      </div>
    {:else}
      <label class="field">
        <span>Nom de la recette</span>
        <input
          type="text"
          required
          maxlength="90"
          placeholder="Ex. Pâtes à la tomate"
          bind:value={name}
        />
      </label>

      <div class="form-grid">
        <label class="field">
          <span>Type</span>
          <select bind:value={kind}>
            <option value="plat">Plat</option>
            <option value="dessert">Dessert</option>
          </select>
        </label>
        <label class="field">
          <span>Portions</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="numeric"
              required
              bind:value={servings}
              aria-label="Nombre de portions"
            />
            <span>parts</span>
          </span>
        </label>
      </div>

      <label class="field">
        <span>Repas cible <em>facultatif — calcul nutritionnel</em></span>
        <select bind:value={targetMealId}>
          <option value="">Aucun repas cible</option>
          {#each mealTargets as meal (meal.id)}
            <option value={meal.id}>
              {meal.label} ({formatNumber(meal.pct, Number.isInteger(meal.pct) ? 0 : 1)} %)
            </option>
          {/each}
        </select>
      </label>

      <label class="field">
        <span>Description <em>facultatif</em></span>
        <textarea
          rows="2"
          placeholder="Une idée simple à cuisiner cette semaine…"
          bind:value={description}
        ></textarea>
      </label>

      <fieldset class="shop-recipe-ingredients">
        <legend>Ingrédients</legend>
        <div class="shop-recipe-ingredient-head" aria-hidden="true">
          <span>Ingrédient</span>
          <span>Quantité</span>
          <span></span>
        </div>
        {#each ingredients as ingredient, index (ingredient.key)}
          {const product = $derived(ingredientProduct(ingredient.productId))}
          {const variants = $derived(variantsFor(ingredient.productId))}
          {const activeBadge = $derived(cookingMethodShortLabel(ingredient.cookingMethod || null))}
          <div class="shop-ingredient-block">
            <div class="shop-ingredient-row shop-ingredient-row--cooking">
              <label class="field">
                <span class="sr-only">Ingrédient</span>
                <select
                  bind:value={ingredient.productId}
                  aria-label="Ingrédient"
                  onchange={() => syncUnit(ingredient)}
                >
                  <option value={0} disabled>Choisir un ingrédient</option>
                  {#each availableProducts as item (item.id)}
                    <option value={item.id}>{item.name}</option>
                  {/each}
                </select>
              </label>
              <label class="field">
                <span class="sr-only">Quantité</span>
                <span class="input-suffix">
                  <input
                    type="text"
                    inputmode="decimal"
                    bind:value={ingredient.quantity}
                    aria-label="Quantité de l’ingrédient"
                  />
                  <select
                    bind:value={ingredient.unit}
                    aria-label={`Unité de l’ingrédient ${index + 1}`}
                  >
                    {#each unitChoices(ingredient.productId, ingredient.unit) as choice (choice)}
                      <option value={choice}>{choice}</option>
                    {/each}
                  </select>
                </span>
              </label>
              <div class="shop-ingredient-actions">
                <button
                  class={["icon-button", ingredient.locked && "is-active"]}
                  type="button"
                  title={ingredient.locked
                    ? "Ingrédient verrouillé (non modifié par le calcul)"
                    : "Verrouiller cet ingrédient lors du calcul"}
                  aria-label={ingredient.locked
                    ? `Déverrouiller l’ingrédient ${index + 1}`
                    : `Verrouiller l’ingrédient ${index + 1}`}
                  aria-pressed={ingredient.locked}
                  disabled={!ingredient.productId}
                  onclick={() => (ingredient.locked = !ingredient.locked)}
                >
                  {#if ingredient.locked}
                    <Lock size={14} strokeWidth={1.8} aria-hidden="true" />
                  {:else}
                    <LockOpen size={14} strokeWidth={1.75} aria-hidden="true" />
                  {/if}
                </button>
                <button
                  class={[
                    "btn btn--sm",
                    ingredient.cookingOpen || activeBadge ? "btn--soft" : "btn--outline",
                  ]}
                  type="button"
                  title="Configurer la cuisson et la variante nutritionnelle"
                  aria-label={`Cuisson pour l’ingrédient ${index + 1}`}
                  disabled={!ingredient.productId}
                  onclick={() => void toggleCooking(ingredient)}
                >
                  <Flame size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>{activeBadge || "Cuisson"}</span>
                </button>
                <button
                  class="icon-button"
                  type="button"
                  aria-label="Retirer cet ingrédient"
                  disabled={ingredients.length <= 1}
                  onclick={() => removeIngredient(ingredient.key)}
                >
                  <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            {#if ingredient.cookingOpen && product}
              <div class="shop-ingredient-cooking">
                <div class="shop-ingredient-cooking-grid">
                  <label class="field">
                    <span>Mode de cuisson</span>
                    <select
                      bind:value={ingredient.cookingMethod}
                      onchange={() => void onCookingMethodChange(ingredient)}
                    >
                      <option value="">Par défaut (tel qu’acheté)</option>
                      {#each COOKING_METHODS as method (method.id)}
                        <option value={method.id}>{method.label}</option>
                      {/each}
                    </select>
                  </label>
                  <label class="field">
                    <span>Base de pesée</span>
                    <select bind:value={ingredient.weightBasis}>
                      <option value="raw">Poids cru / acheté</option>
                      <option value="cooked">Poids cuit</option>
                    </select>
                  </label>
                  <label class="field">
                    <span>Rendement cuit / cru</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      placeholder="Ex. 1,0 ou 2,3"
                      bind:value={ingredient.yieldFactor}
                    />
                  </label>
                </div>
                {#if product.nutritionId}
                  <label class="field">
                    <span>Fiche nutritionnelle cuite (CIQUAL)</span>
                    <select
                      value={ingredient.nutritionId === null ? "" : String(ingredient.nutritionId)}
                      onchange={(event) => {
                        const val = event.currentTarget.value;
                        ingredient.nutritionId = val ? Number(val) : null;
                      }}
                    >
                      <option value="">Fiche du produit par défaut</option>
                      {#each variants as variant (variant.id)}
                        <option value={String(variant.id)}>
                          {variant.name}
                          {foodStateLabel(variant.foodState)
                            ? ` (${foodStateLabel(variant.foodState)})`
                            : ""}
                          {variant.energyKcal !== null
                            ? ` · ${formatNumber(variant.energyKcal, 0)} kcal/100g`
                            : ""}
                        </option>
                      {/each}
                    </select>
                  </label>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
        <button class="btn btn--soft btn--sm shop-recipe-add" type="button" onclick={addIngredient}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un ingrédient
        </button>
      </fieldset>

      <div class="shop-lot-total">
        <span>Coût estimé · Macros par portion</span>
        <strong>
          {formatMoney(estimatedCost, 2)}
          {#if previewNutrition?.perPortion}
            · {formatNumber(previewNutrition.perPortion.energyKcal, 0)} kcal
            (P {formatNumber(previewNutrition.perPortion.proteinG, 0)}g · G
            {formatNumber(previewNutrition.perPortion.carbohydrateG, 0)}g · L
            {formatNumber(previewNutrition.perPortion.fatG, 0)}g)
          {/if}
        </strong>
      </div>

      {#if selectedMealTarget}
        <section class="recipe-optimizer-card" aria-label="Ajustement selon le repas cible">
          <div class="recipe-optimizer-head">
            <div>
              <strong>
                <Sparkles size={14} strokeWidth={1.8} aria-hidden="true" />
                Calcul pour « {selectedMealTarget.label} » ({formatNumber(selectedMealTarget.pct, Number.isInteger(selectedMealTarget.pct) ? 0 : 1)} %)
              </strong>
              {#if mealNutritionTarget?.energyKcal !== null && mealNutritionTarget?.energyKcal !== undefined}
                <p>
                  Cible par portion :
                  <strong>{formatNumber(mealNutritionTarget.energyKcal, 0)} kcal</strong>
                  {[
                    mealNutritionTarget.proteinG !== null ? `P ${formatNumber(mealNutritionTarget.proteinG, 0)}g` : "",
                    mealNutritionTarget.carbohydrateG !== null ? `G ${formatNumber(mealNutritionTarget.carbohydrateG, 0)}g` : "",
                    mealNutritionTarget.fatG !== null ? `L ${formatNumber(mealNutritionTarget.fatG, 0)}g` : "",
                    mealNutritionTarget.fiberG !== null ? `F ${formatNumber(mealNutritionTarget.fiberG, 0)}g` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              {:else}
                <p>
                  Configurez vos objectifs nutritionnels journaliers dans <em>Courses → Réglages</em>
                  pour activer le calcul automatique des poids.
                </p>
              {/if}
            </div>
            <div class="recipe-optimizer-mode" role="group" aria-label="Méthode de calcul">
              <button
                type="button"
                class={["btn btn--sm", optimizeMode === "optimize" ? "btn--soft" : "btn--outline"]}
                onclick={() => (optimizeMode = "optimize")}
              >
                Par ingrédient
              </button>
              <button
                type="button"
                class={["btn btn--sm", optimizeMode === "proportional" ? "btn--soft" : "btn--outline"]}
                onclick={() => (optimizeMode = "proportional")}
              >
                Proportionnel
              </button>
            </div>
          </div>

          {#if optimizationPreview && optimizationPreview.adjustable}
            <div class="recipe-optimizer-list">
              {#each optimizationPreview.items as item (item.productId)}
                <div class="recipe-optimizer-row">
                  <span class="recipe-optimizer-name">
                    {item.productName}
                    {#if item.locked}
                      <span class="shop-pill shop-pill--muted">verrouillé</span>
                    {:else if !item.hasNutrition}
                      <span class="shop-pill shop-pill--muted">sans fiche</span>
                    {/if}
                  </span>
                  <span class="recipe-optimizer-qty">
                    {quantityLabel(item.unit, item.currentQuantity)} →
                    <strong>{quantityLabel(item.unit, item.suggestedQuantity)}</strong>
                  </span>
                </div>
              {/each}
            </div>

            <div class="recipe-optimizer-foot">
              <div class="recipe-optimizer-result">
                <span>
                  Résultat estimé / portion :
                  <strong>{formatNumber(optimizationPreview.afterPerPortion.energyKcal, 0)} kcal</strong>
                  · P {formatNumber(optimizationPreview.afterPerPortion.proteinG, 0)}g
                  · G {formatNumber(optimizationPreview.afterPerPortion.carbohydrateG, 0)}g
                  · L {formatNumber(optimizationPreview.afterPerPortion.fatG, 0)}g
                  · écart moyen {formatNumber(optimizationPreview.residualErrorPct, 1)} %
                </span>
              </div>
              <button
                class="btn btn--primary btn--sm"
                type="button"
                onclick={applyOptimization}
              >
                Appliquer les poids
              </button>
            </div>
          {/if}
        </section>
      {/if}
      <p class="form-help">
        Les matières grasses ajoutées (huile, beurre) se saisissent comme ingrédients à part
        pour éviter tout double comptage.
      </p>

      {#if error}
        <p class="form-error">{error}</p>
      {/if}

      <div class="dialog-actions">
        {#if editing}
          <button
            class="btn btn--danger"
            type="button"
            disabled={app.saving}
            onclick={() => void remove()}
          >
            <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Supprimer
          </button>
          <button class="btn btn--soft" type="button" disabled={app.saving} onclick={duplicate}>
            <Copy size={15} strokeWidth={1.75} aria-hidden="true" />Dupliquer
          </button>
        {/if}
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        <button class="btn btn--primary" type="submit" disabled={app.saving}>
          {editing ? "Enregistrer" : "Créer la recette"}
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
