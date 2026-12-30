<script lang="ts">
  import { Plus, RotateCcw, Trash } from "@lucide/svelte";
  import { api } from "../api";
  import { cashAccounts } from "../domain";
  import { app, handleMutation, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingCategoryConfig } from "../types";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const accounts = $derived(cashAccounts(data));

  let draft = $state<ShoppingCategoryConfig[]>(
    shopping.categoryConfigs.map((category) => ({ ...category }))
  );
  let error = $state("");
  let newUnit = $state("");
  let unitsError = $state("");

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

  function resetDraft(): void {
    draft = shopping.categoryConfigs.map((category) => ({ ...category }));
    error = "";
  }

  async function changeDefaultOrderAccount(value: string): Promise<void> {
    const accountId = value === "" ? null : Number(value);
    await updateShopping((state) => {
      state.defaultOrderAccountId = accountId;
    }, accountId === null ? "Compte par défaut retiré." : "Compte par défaut enregistré.");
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

    const next = draft.map((category) => ({
      ...category,
      name: category.name.trim(),
    }));
    const ok = await updateShopping((state) => {
      state.categoryConfigs = next;
    }, "Catégories enregistrées.");
    if (ok) draft = next.map((category) => ({ ...category }));
  }

  async function addUnit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    unitsError = "";
    const value = newUnit.trim();
    if (!value) {
      unitsError = "Le nom de l’unité est obligatoire.";
      return;
    }
    if (
      data.settings.shoppingUnits.some(
        (unit) => unit.toLocaleLowerCase() === value.toLocaleLowerCase()
      )
    ) {
      unitsError = "Cette unité existe déjà.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveShoppingUnits([...data.settings.shoppingUnits, value])
    );
    if (!ok) return;
    newUnit = "";
    showToast("Unité ajoutée.");
  }

  async function removeUnit(unit: string): Promise<void> {
    unitsError = "";
    if (data.settings.shoppingUnits.length <= 1) {
      unitsError = "Conservez au moins une unité.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveShoppingUnits(data.settings.shoppingUnits.filter((item) => item !== unit))
    );
    if (ok) showToast("Unité supprimée.");
  }
</script>

<section class="view is-active" data-view-panel="shopping-settings">
  <div class="stack">
    <article class="panel settings-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Compte des bons de commande</h2>
          <p class="section-sub">
            À la validation d’un bon, une dépense par enseigne est enregistrée dans la catégorie
            « Shopping ». Ce compte est proposé par défaut ; chaque bon peut en choisir un autre.
          </p>
        </div>
      </header>
      {#if accounts.length === 0}
        <p class="settings-note">
          Aucun compte courant, livret ou espèces n’est disponible. Créez un compte dans la section
          Comptes pour pouvoir enregistrer les dépenses des bons de commande.
        </p>
      {:else}
        <label class="field">
          <span>Compte débité par défaut</span>
          <select
            value={data.shopping.defaultOrderAccountId === null
              ? ""
              : String(data.shopping.defaultOrderAccountId)}
            disabled={app.saving}
            onchange={(event) => void changeDefaultOrderAccount(event.currentTarget.value)}
          >
            <option value="">Aucun compte par défaut</option>
            {#each accounts as account (account.id)}
              <option value={String(account.id)}>{account.name}</option>
            {/each}
          </select>
        </label>
      {/if}
    </article>

    <article class="panel settings-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Catégories de courses</h2>
          <p class="section-sub">
            Une catégorie « Recettes » peut fournir des ingrédients. Une catégorie « Menus » peut
            être utilisée dans les repas planifiés. Décochez les deux pour un simple rangement du
            stock.
          </p>
        </div>
      </header>

      <form onsubmit={save}>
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

        <div class="category-actions">
          <button class="btn btn--outline btn--sm" type="button" onclick={addCategory}>
            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter une catégorie
          </button>
          <button
            class="btn btn--outline btn--sm"
            type="button"
            disabled={app.saving}
            onclick={resetDraft}
          >
            <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Réinitialiser
          </button>
        </div>

        {#if error}
          <p class="form-error" role="alert">{error}</p>
        {/if}

        <div class="category-save">
          <button class="btn btn--dark" type="submit" disabled={app.saving}>
            Enregistrer les catégories
          </button>
        </div>
      </form>
    </article>

    <article class="panel settings-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Unités de courses</h2>
          <p class="section-sub">
            Les unités proposées dans les formulaires de produits.
          </p>
        </div>
      </header>
      <div class="settings-row">
        <div class="settings-row-copy">
          <strong>Unités disponibles</strong>
          <span>Supprimer une unité ne modifie pas les produits existants.</span>
        </div>
        <div class="unit-list">
          {#each data.settings.shoppingUnits as unit (unit)}
            <span class="unit-chip">
              {unit}
              <button
                class="unit-chip-remove"
                type="button"
                aria-label={`Supprimer l’unité ${unit}`}
                disabled={app.saving}
                onclick={() => void removeUnit(unit)}
              >
                <Trash size={12} strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          {/each}
        </div>
      </div>
      <form class="field-row unit-add-form" onsubmit={addUnit}>
        <label class="field">
          <span>Nouvelle unité</span>
          <input
            type="text"
            maxlength="30"
            placeholder="Ex. pot, bouteille…"
            bind:value={newUnit}
            aria-label="Nouvelle unité"
          />
        </label>
        <button class="btn btn--dark btn--sm" type="submit" disabled={app.saving}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter
        </button>
      </form>
      {#if unitsError}
        <p class="form-error" role="alert">{unitsError}</p>
      {/if}
      <p class="settings-note">
        Les unités ne servent qu’à choisir le libellé dans les produits. Les produits déjà créés
        conservent leur unité actuelle même si elle est retirée de la liste.
      </p>
    </article>
  </div>
</section>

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

  .category-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 0.9rem;
  }

  .category-save {
    display: flex;
    justify-content: flex-end;
    margin-top: 1rem;
  }
</style>
