<script lang="ts">
  import { Plus, Trash, X } from "@lucide/svelte";
  import { app, closeModal, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingCategoryConfig } from "../types";
  import BaseModal from "./BaseModal.svelte";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  let draft = $state<ShoppingCategoryConfig[]>(
    shopping.categoryConfigs.map((category) => ({ ...category }))
  );
  let error = $state("");

  function productCount(categoryId: string): number {
    return shopping.products.filter((product) => product.category === categoryId).length;
  }

  function recipeIdsFor(categoryId: string): Set<number> {
    const productIds = new Set(
      shopping.products
        .filter((product) => product.category === categoryId)
        .map((product) => product.id)
    );
    return new Set(
      shopping.recipes
        .filter((recipe) =>
          recipe.ingredients.some((ingredient) => productIds.has(ingredient.productId))
        )
        .map((recipe) => recipe.id)
    );
  }

  function menuSlotCount(categoryId: string): number {
    const recipeIds = recipeIdsFor(categoryId);
    return shopping.menuSlots.filter((slot) => recipeIds.has(slot.recipeId)).length;
  }

  function addCategory(): void {
    error = "";
    draft = [
      ...draft,
      {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        name: "",
        color: "#7c8b94",
        usedInRecipes: false,
        usedInMenus: false,
      },
    ];
  }

  function removeCategory(index: number): void {
    const category = draft[index];
    if (!category) return;
    if (draft.length <= 1) {
      error = "Il faut conserver au moins une catégorie.";
      return;
    }
    const count = productCount(category.id);
    if (count > 0) {
      error = `Cette catégorie est utilisée par ${count} produit${count > 1 ? "s" : ""}. Réaffectez ces produits avant de la supprimer.`;
      return;
    }
    draft = draft.filter((_, current) => current !== index);
    error = "";
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (draft.length === 0) {
      error = "Il faut au moins une catégorie.";
      return;
    }
    const names = new Set<string>();
    for (const category of draft) {
      const name = category.name.trim();
      if (!name) {
        error = "Chaque catégorie doit avoir un nom.";
        return;
      }
      const key = name.toLocaleLowerCase();
      if (names.has(key)) {
        error = `La catégorie « ${name} » existe déjà.`;
        return;
      }
      names.add(key);
    }

    for (const original of shopping.categoryConfigs) {
      const updated = draft.find((category) => category.id === original.id);
      if (!updated) {
        const count = productCount(original.id);
        if (count > 0) {
          error = `La catégorie « ${original.name} » est encore utilisée par ${count} produit${count > 1 ? "s" : ""}.`;
          return;
        }
        continue;
      }
      if (original.usedInRecipes && !updated.usedInRecipes) {
        const recipes = recipeIdsFor(original.id).size;
        if (recipes > 0) {
          error = `« ${original.name} » est utilisée par ${recipes} recette${recipes > 1 ? "s" : ""}. Retirez-la d’abord des recettes ou gardez l’option recettes active.`;
          return;
        }
      }
      if (original.usedInMenus && !updated.usedInMenus) {
        const menus = menuSlotCount(original.id);
        if (menus > 0) {
          error = `« ${original.name} » est utilisée dans ${menus} repas planifié${menus > 1 ? "s" : ""}. Retirez-la d’abord des menus ou gardez l’option menus active.`;
          return;
        }
      }
    }

    const ok = await updateShopping((next) => {
      next.categoryConfigs = draft.map((category) => ({
        ...category,
        name: category.name.trim(),
      }));
    });
    if (!ok) return;
    showToast("Catégories enregistrées.");
    closeModal();
  }
</script>

<BaseModal labelId="shopping-categories-title" wide>
  <form class="modal-form" onsubmit={save}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Produits</p>
        <h2 id="shopping-categories-title">Gérer les catégories</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <p class="form-help">
      Une catégorie « Recettes » peut fournir des ingrédients. Une catégorie « Menus » peut
      être utilisée dans les repas planifiés. Décochez les deux pour un simple rangement du stock.
    </p>

    <div class="category-manager">
      {#each draft as category, index (category.id)}
        <div class="category-row">
          <input
            class="category-color"
            type="color"
            aria-label={`Couleur de ${category.name || "la nouvelle catégorie"}`}
            bind:value={category.color}
          />
          <label class="field category-name">
            <span class="sr-only">Nom de la catégorie</span>
            <input
              type="text"
              maxlength="60"
              placeholder="Nom de la catégorie"
              bind:value={category.name}
            />
          </label>
          <label class="category-flag">
            <input type="checkbox" bind:checked={category.usedInRecipes} />
            <span>Recettes</span>
          </label>
          <label class="category-flag">
            <input type="checkbox" bind:checked={category.usedInMenus} />
            <span>Menus</span>
          </label>
          <button
            class="icon-button icon-button--sm"
            type="button"
            aria-label={`Supprimer la catégorie ${category.name || "sans nom"}`}
            title={productCount(category.id) > 0
              ? "Cette catégorie est utilisée par des produits"
              : "Supprimer la catégorie"}
            onclick={() => removeCategory(index)}
          >
            <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      {/each}
    </div>

    <button class="btn btn--outline btn--sm" type="button" onclick={addCategory}>
      <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une catégorie
    </button>

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>Enregistrer</button>
    </div>
  </form>
</BaseModal>

<style>
  .category-manager {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .category-row {
    display: grid;
    grid-template-columns: 2.4rem minmax(0, 1fr) auto auto auto;
    align-items: center;
    gap: 0.6rem;
  }

  .category-color {
    width: 2.2rem;
    height: 2.2rem;
    padding: 0;
    border: 1px solid var(--border, #d5d9de);
    border-radius: 0.5rem;
    background: none;
    cursor: pointer;
  }

  .category-name {
    margin: 0;
  }

  .category-flag {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.85rem;
    color: var(--muted, #5d6773);
    white-space: nowrap;
  }

  .category-flag input {
    accent-color: var(--accent, #27745a);
  }
</style>
