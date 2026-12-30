<script lang="ts">
  import { untrack } from "svelte";
  import { ChefHat, Copy, Plus, Trash, X } from "@lucide/svelte";
  import { formatMoney, parseAmount } from "../domain";
  import { isRecipeCategory, recipeProducts, recommendation } from "../shopping";
  import { app, closeModal, openModal, requestConfirm, showToast, updateShopping } from "../store.svelte";
  import type { RecipeKind } from "../types";
  import BaseModal from "./BaseModal.svelte";

  interface IngredientDraft {
    key: number;
    productId: number;
    quantity: string;
    unit: string;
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
    recipe ? shopping.menuSlots.filter((slot) => slot.recipeId === recipe.id).length : 0
  );

  let keySeed = 0;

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
    const units = new Set<string>(["g", "ml", "pièce"]);
    for (const lot of shopping.lots) {
      if (lot.productId === productId) units.add(lot.netUnit);
    }
    if (current.trim()) units.add(current.trim());
    return [...units].filter((entry) => entry.trim().length > 0);
  }

  function newIngredient(
    productId = 0,
    quantity = "1",
    unit = ""
  ): IngredientDraft {
    keySeed += 1;
    return {
      key: keySeed,
      productId,
      quantity,
      unit: unit || (productId ? defaultUnit(productId) : ""),
    };
  }

  const initial = untrack(() => ({
    name: recipe?.name ?? "",
    kind: (recipe?.kind ?? "plat") as RecipeKind,
    servings: recipe ? String(recipe.servings) : "2",
    description: recipe?.description ?? "",
    ingredients:
      recipe && recipe.ingredients.length
        ? recipe.ingredients.map((ingredient) =>
            newIngredient(
              ingredient.productId,
              String(ingredient.quantity),
              ingredient.unit
            )
          )
        : [newIngredient()],
  }));

  let name = $state(initial.name);
  let kind = $state<RecipeKind>(initial.kind);
  let servings = $state(initial.servings);
  let description = $state(initial.description);
  let ingredients = $state<IngredientDraft[]>(initial.ingredients);
  let error = $state("");

  const estimatedCost = $derived(
    ingredients.reduce((total, ingredient) => {
      if (!ingredient.productId) return total;
      const quantity = parseAmount(ingredient.quantity);
      const price = recommendation(shopping, ingredient.productId);
      if (quantity === null || quantity <= 0 || !price) return total;
      const unit = ingredient.unit.trim() || defaultUnit(ingredient.productId);
      if (unit.toLowerCase() !== price.netUnit.toLowerCase()) return total;
      return total + quantity * price.unitPrice;
    }, 0)
  );

  function ingredientProduct(productId: number) {
    return shopping.products.find((item) => item.id === productId);
  }

  function addIngredient(): void {
    const used = new Set(ingredients.map((ingredient) => ingredient.productId));
    const candidate = availableProducts.find((item) => !used.has(item.id));
    ingredients.push(newIngredient(candidate?.id ?? 0));
  }

  function syncUnit(ingredient: IngredientDraft): void {
    ingredient.unit = defaultUnit(ingredient.productId, ingredient.unit);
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
    ingredients = recipe.ingredients.length
      ? recipe.ingredients.map((ingredient) =>
          newIngredient(
            ingredient.productId,
            String(ingredient.quantity),
            ingredient.unit
          )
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
    if (shopping.recipes.some((item) => item.id !== recipeId && item.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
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

    const merged = new Map<number, { quantity: number; unit: string }>();
    for (const ingredient of ingredients) {
      const product = ingredientProduct(ingredient.productId);
      if (!product) {
        error = "Choisissez un ingrédient pour chaque ligne.";
        return;
      }
      if (!isRecipeCategory(shopping, product.category)) {
        error = "Les ingrédients d’une recette doivent appartenir à une catégorie autorisée dans les recettes.";
        return;
      }
      const quantity = parseAmount(ingredient.quantity);
      if (quantity === null || quantity <= 0) {
        error = "Chaque ingrédient doit avoir une quantité positive.";
        return;
      }
      const unit = ingredient.unit.trim() || defaultUnit(product.id);
      if (!unit) {
        error = `Indiquez l’unité de ${product.name}.`;
        return;
      }
      const lot = shopping.lots.find((item) => item.productId === product.id);
      if (lot && lot.netUnit.toLowerCase() !== unit.toLowerCase()) {
        error = `L’unité de ${product.name} doit être « ${lot.netUnit} ».`;
        return;
      }
      const current = merged.get(product.id);
      if (current && current.unit.toLowerCase() !== unit.toLowerCase()) {
        error = `Un même ingrédient doit utiliser une seule unité.`;
        return;
      }
      merged.set(product.id, {
        quantity: (current?.quantity ?? 0) + quantity,
        unit,
      });
    }

    const nextIngredients = [...merged.entries()].map(
      ([productId, value]) => ({
        productId,
        quantity: value.quantity,
        unit: value.unit,
      })
    );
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
        if (target) Object.assign(target, values);
      } else {
        const id = next.recipes.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        next.recipes.push({ id, ...values });
      }
    });
    if (!ok) return;
    showToast(editing ? "Recette modifiée." : copying ? "Recette dupliquée." : "Recette ajoutée.");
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
      next.menuSlots = next.menuSlots.filter((slot) => slot.recipeId !== recipe.id);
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
        <p class="eyebrow">Recette</p>
        <h2 id="shopping-recipe-modal-title">
          {copying ? "Dupliquer la recette" : editing ? "Modifier la recette" : "Ajouter une recette"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if availableProducts.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun produit alimentaire</strong>
        <span>Ajoutez un produit dans la catégorie Alimentation pour créer une recette.</span>
        <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-product" })}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un produit
        </button>
      </div>
    {:else}
      <label class="field">
        <span>Nom de la recette</span>
        <input type="text" required maxlength="90" placeholder="Ex. Pâtes à la tomate" bind:value={name} />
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
            <input type="text" inputmode="numeric" required bind:value={servings} aria-label="Nombre de portions" />
            <span>parts</span>
          </span>
        </label>
      </div>

      <label class="field">
        <span>Description <em>facultatif</em></span>
        <textarea rows="2" placeholder="Une idée simple à cuisiner cette semaine…" bind:value={description}></textarea>
      </label>

      <fieldset class="shop-recipe-ingredients">
        <legend>Ingrédients</legend>
        <div class="shop-recipe-ingredient-head" aria-hidden="true">
          <span>Ingrédient</span>
          <span>Quantité</span>
          <span></span>
        </div>
        {#each ingredients as ingredient, index (ingredient.key)}
          <div class="shop-ingredient-row">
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
        {/each}
        <button class="btn btn--soft btn--sm shop-recipe-add" type="button" onclick={addIngredient}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un ingrédient
        </button>
      </fieldset>

      <div class="shop-lot-total">
        <span>Coût estimé de la recette</span>
        <strong>{formatMoney(estimatedCost, 2)}</strong>
      </div>
      <p class="form-help">Le coût utilise le prix unitaire le plus bas connu pour chaque ingrédient.</p>

      {#if error}
        <p class="form-error">{error}</p>
      {/if}

      <div class="dialog-actions">
        {#if editing}
          <button class="btn btn--danger" type="button" disabled={app.saving} onclick={() => void remove()}>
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
