<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { formatNumber, parseAmount } from "../domain";
  import {
    productHasStockHistory,
    shoppingCategoryLabel,
    slotUsesProduct,
  } from "../shopping";
  import {
    app,
    closeModal,
    requestConfirm,
    showToast,
    updateShopping,
  } from "../store.svelte";
  import type { NutritionEntry, ShoppingCategory } from "../types";
  import BaseModal from "./BaseModal.svelte";
  import NutritionPicker from "./NutritionPicker.svelte";

  let { productId }: { productId?: number } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const product = $derived(
    productId ? shopping.products.find((item) => item.id === productId) : undefined
  );
  const editing = $derived(Boolean(product));
  const usedByRecipes = $derived(
    product
      ? shopping.recipes.filter((recipe) =>
          recipe.ingredients.some((ingredient) => ingredient.productId === product.id)
        )
      : []
  );
  const usedByMenusDirect = $derived(
    product
      ? shopping.menuSlots.filter((slot) => slotUsesProduct(shopping, slot, product.id))
      : []
  );
  const hasStockHistory = $derived(
    product ? productHasStockHistory(shopping, product.id) : false
  );

  const initial = untrack(() => ({
    name: product?.name ?? "",
    description: product?.description ?? "",
    category: (product?.category ?? shopping.categoryConfigs[0]?.id ?? "food") as ShoppingCategory,
    nutritionId: product?.nutritionId ?? null,
    selectedNutrition:
      product?.nutritionId != null
        ? data.nutrition.find((entry) => entry.id === product.nutritionId)
        : undefined,
    unitWeightG:
      product?.unitWeightG != null ? formatNumber(product.unitWeightG, 1) : "",
    densityGPerMl:
      product?.densityGPerMl != null ? formatNumber(product.densityGPerMl, 2) : "",
    ediblePercent:
      product?.edibleRatio != null && product.edibleRatio < 1
        ? formatNumber(product.edibleRatio * 100, 0)
        : "",
  }));

  let name = $state(initial.name);
  let description = $state(initial.description);
  let category = $state<ShoppingCategory>(initial.category);
  let nutritionId = $state<number | null>(initial.nutritionId);
  let selectedNutrition = $state<NutritionEntry | undefined>(initial.selectedNutrition);
  let unitWeightG = $state(initial.unitWeightG);
  let densityGPerMl = $state(initial.densityGPerMl);
  let ediblePercent = $state(initial.ediblePercent);
  let error = $state("");

  const selected = $derived(
    selectedNutrition ??
      (nutritionId !== null
        ? data.nutrition.find((entry) => entry.id === nutritionId)
        : undefined)
  );
  const categoryConfig = $derived(
    shopping.categoryConfigs.find((config) => config.id === category)
  );
  const categoryInRecipes = $derived(categoryConfig?.usedInRecipes ?? false);
  const categoryOptions = $derived.by(() => {
    const options = shopping.categoryConfigs.map((config) => ({
      id: config.id,
      name: config.name,
    }));
    if (category && !options.some((option) => option.id === category)) {
      options.push({ id: category, name: shoppingCategoryLabel(shopping, category) });
    }
    return options;
  });

  function chooseNutrition(entry: NutritionEntry): void {
    nutritionId = entry.id;
    selectedNutrition = entry;
  }

  function clearNutrition(): void {
    nutritionId = null;
    selectedNutrition = undefined;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    const trimmedName = name.trim();
    if (!trimmedName) {
      error = "Le nom du produit est obligatoire.";
      return;
    }
    if (
      shopping.products.some(
        (item) =>
          item.id !== productId &&
          item.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase()
      )
    ) {
      error = "Un produit porte déjà ce nom.";
      return;
    }
    if (usedByRecipes.length > 0 && !categoryInRecipes) {
      error =
        "Ce produit est utilisé dans des recettes : il doit rester dans une catégorie autorisée dans les recettes.";
      return;
    }

    let parsedUnitWeight: number | null = null;
    if (unitWeightG.trim()) {
      const value = parseAmount(unitWeightG);
      if (value === null || value <= 0) {
        error = "Le poids d’une pièce doit être un nombre strictement positif (en g).";
        return;
      }
      parsedUnitWeight = value;
    }

    let parsedDensity: number | null = null;
    if (densityGPerMl.trim()) {
      const value = parseAmount(densityGPerMl);
      if (value === null || value <= 0) {
        error = "La densité doit être un nombre strictement positif (en g/ml).";
        return;
      }
      parsedDensity = value;
    }

    let parsedEdibleRatio: number | null = null;
    if (ediblePercent.trim()) {
      const value = parseAmount(ediblePercent);
      if (value === null || value <= 0 || value > 100) {
        error = "La part comestible doit être comprise entre 1 et 100 %.";
        return;
      }
      parsedEdibleRatio = value < 100 ? value / 100 : null;
    }

    const nutritionValues = {
      nutritionId: categoryInRecipes ? nutritionId ?? null : null,
      unitWeightG: categoryInRecipes ? parsedUnitWeight : null,
      densityGPerMl: categoryInRecipes ? parsedDensity : null,
      edibleRatio: categoryInRecipes ? parsedEdibleRatio : null,
    };

    const ok = await updateShopping((next) => {
      const values = {
        name: trimmedName,
        description: description.trim(),
        category,
        ...nutritionValues,
      };
      if (productId) {
        const target = next.products.find((item) => item.id === productId);
        if (target) Object.assign(target, values);
      } else {
        const id = next.products.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        next.products.push({ id, ...values });
      }
    });
    if (!ok) return;
    showToast(editing ? "Produit modifié." : "Produit ajouté.");
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!product) return;
    if (usedByRecipes.length > 0) {
      error =
        "Ce produit est utilisé dans des recettes : retirez-le des recettes avant de le supprimer.";
      return;
    }
    if (usedByMenusDirect.length > 0) {
      error =
        "Ce produit est utilisé dans des menus : retirez-le des menus avant de le supprimer.";
      return;
    }
    if (hasStockHistory) {
      error =
        "Ce produit possède des lots ou un historique de stock : il ne peut plus être supprimé.";
      return;
    }
    if (
      !(await requestConfirm({
        title: `Supprimer « ${product.name} » ?`,
        message: "Ce produit sera retiré de votre catalogue.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await updateShopping((next) => {
      next.products = next.products.filter((item) => item.id !== product.id);
      next.planOverrides = next.planOverrides.filter(
        (planOverride) => planOverride.productId !== product.id
      );
      next.orderOverrides = (next.orderOverrides ?? []).filter(
        (orderOverride) => orderOverride.productId !== product.id
      );
      next.orders = (next.orders ?? []).map((order) => ({
        ...order,
        lines: order.lines.filter((line) => line.productId !== product.id),
      }));
    });
    if (!ok) return;
    showToast("Produit supprimé.");
    closeModal();
  }
</script>

<BaseModal labelId="shopping-product-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Produit</p>
        <h2 id="shopping-product-modal-title">
          {editing ? "Modifier le produit" : "Ajouter un produit"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <label class="field">
      <span>Nom du produit</span>
      <input
        type="text"
        required
        maxlength="90"
        placeholder="Ex. Œufs, Pâtes complètes, Filet de poulet"
        bind:value={name}
      />
    </label>

    <label class="field">
      <span>Description <em>facultatif</em></span>
      <textarea
        rows="2"
        maxlength="240"
        placeholder="Ex. Produit générique : la marque, le format et le prix sont portés par chaque lot."
        bind:value={description}
      ></textarea>
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Catégorie</span>
        <select bind:value={category} aria-label="Catégorie du produit">
          {#each categoryOptions as option (option.id)}
            <option value={option.id}>{option.name}</option>
          {/each}
        </select>
      </label>
    </div>

    {#if categoryInRecipes}
      <fieldset class="nutrition-section">
        <legend>Repères d’unités &amp; conversions</legend>
        <p class="form-help">
          Permet d’utiliser des pièces (œufs, fruits…) ou des volumes en recettes tout en
          calculant les valeurs nutritionnelles avec précision.
        </p>
        <div class="nutrition-metrics-grid">
          <label class="field">
            <span>Poids net d’une pièce <em>facultatif</em></span>
            <span class="input-suffix">
              <input
                type="text"
                inputmode="decimal"
                placeholder="Ex. 55"
                aria-label="Poids net comestible d’une pièce en grammes"
                bind:value={unitWeightG}
              />
              <span>g / pièce</span>
            </span>
          </label>
          <label class="field">
            <span>Densité <em>facultatif</em></span>
            <span class="input-suffix">
              <input
                type="text"
                inputmode="decimal"
                placeholder="Ex. 0,92"
                aria-label="Densité en grammes par millilitre"
                bind:value={densityGPerMl}
              />
              <span>g / ml</span>
            </span>
          </label>
          <label class="field">
            <span>Part comestible <em>facultatif</em></span>
            <span class="input-suffix">
              <input
                type="text"
                inputmode="decimal"
                placeholder="100"
                aria-label="Part comestible en pourcentage"
                bind:value={ediblePercent}
              />
              <span>%</span>
            </span>
          </label>
        </div>
      </fieldset>

      <fieldset class="nutrition-section">
        <legend>Valeurs nutritionnelles par défaut (tel qu’acheté)</legend>
        <p class="form-help">
          Associez de préférence la fiche <strong>crue / sèche</strong> correspondant au
          produit stocké. Le mode de cuisson (dur, mollet, vapeur, grillé…) se choisit
          ensuite dans chaque recette ou repas, et un lot peut surcharger la fiche si une
          marque diffère.
        </p>

        <NutritionPicker
          {selected}
          defaultQuery={name}
          context="product"
          onSelect={chooseNutrition}
          onClear={clearNutrition}
        />
      </fieldset>
    {/if}

    {#if usedByRecipes.length > 0}
      <p class="form-help">
        Ce produit est utilisé dans {usedByRecipes.length}
        {usedByRecipes.length > 1 ? "recettes" : "recette"}. Il doit rester alimentaire et ne
        peut pas être supprimé pour le moment.
      </p>
    {/if}
    {#if hasStockHistory}
      <p class="form-help">
        Ce produit possède des lots ou un historique de stock. Il ne peut plus être
        supprimé afin de préserver la traçabilité des événements.
      </p>
    {/if}

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if editing}
        <button
          class="btn btn--danger"
          type="button"
          disabled={app.saving ||
            usedByRecipes.length > 0 ||
            usedByMenusDirect.length > 0 ||
            hasStockHistory}
          onclick={() => void remove()}
        >
          <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Supprimer
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        {editing ? "Enregistrer" : "Créer le produit"}
      </button>
    </div>
  </form>
</BaseModal>
