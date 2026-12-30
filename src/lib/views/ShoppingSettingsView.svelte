<script lang="ts">
  import { untrack } from "svelte";
  import { Plus, RotateCcw, Trash } from "@lucide/svelte";
  import { cashAccounts, formatNumber, parseAmount } from "../domain";
  import {
    DEFAULT_MENU_PERSON_ID,
    menuPeopleOf,
    personNutritionGoals,
    slotUsesProduct,
    slotUsesRecipe,
  } from "../shopping";
  import { app, myMenuPersonId, updateShopping } from "../store.svelte";
  import type { NutritionGoals, ShoppingCategoryConfig } from "../types";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const accounts = $derived(cashAccounts(data));
  const myPersonId = $derived(myMenuPersonId());
  const isOwner = $derived(app.space ? app.space.isOwner : true);

  let draft = $state<ShoppingCategoryConfig[]>(
    untrack(() => shopping.categoryConfigs.map((category) => ({ ...category })))
  );
  let error = $state("");

  function goalsToFields(goals: NutritionGoals | null) {
    return {
      kcal: goals?.energyKcal != null ? formatNumber(goals.energyKcal, 0) : "",
      protein: goals?.proteinG != null ? formatNumber(goals.proteinG, 0) : "",
      carbs: goals?.carbohydrateG != null ? formatNumber(goals.carbohydrateG, 0) : "",
      fat: goals?.fatG != null ? formatNumber(goals.fatG, 0) : "",
      fiber: goals?.fiberG != null ? formatNumber(goals.fiberG, 0) : "",
      salt: goals?.saltG != null ? formatNumber(goals.saltG, 1) : "",
    };
  }

  const initialGoalFields = untrack(() =>
    goalsToFields(personNutritionGoals(shopping, myMenuPersonId()))
  );
  let goalKcal = $state(initialGoalFields.kcal);
  let goalProtein = $state(initialGoalFields.protein);
  let goalCarbs = $state(initialGoalFields.carbs);
  let goalFat = $state(initialGoalFields.fat);
  let goalFiber = $state(initialGoalFields.fiber);
  let goalSalt = $state(initialGoalFields.salt);
  let goalsError = $state("");

  function parseGoal(raw: string, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
    const clean = raw.trim();
    if (!clean) return { ok: true, value: null };
    const value = parseAmount(clean);
    if (value === null || value < 0) {
      return { ok: false, error: `${label} doit être un nombre positif.` };
    }
    return { ok: true, value };
  }

  async function saveNutritionGoals(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    goalsError = "";
    const energy = parseGoal(goalKcal, "L’objectif calorique");
    const protein = parseGoal(goalProtein, "L’objectif de protéines");
    const carbs = parseGoal(goalCarbs, "L’objectif de glucides");
    const fat = parseGoal(goalFat, "L’objectif de lipides");
    const fiber = parseGoal(goalFiber, "L’objectif de fibres");
    const salt = parseGoal(goalSalt, "Le plafond de sel");
    for (const check of [energy, protein, carbs, fat, fiber, salt]) {
      if (!check.ok) {
        goalsError = check.error;
        return;
      }
    }
    const goals: NutritionGoals = {
      energyKcal: energy.ok ? energy.value : null,
      proteinG: protein.ok ? protein.value : null,
      carbohydrateG: carbs.ok ? carbs.value : null,
      fatG: fat.ok ? fat.value : null,
      fiberG: fiber.ok ? fiber.value : null,
      saltG: salt.ok ? salt.value : null,
    };
    const anySet = Object.values(goals).some((v) => v !== null);
    const nextGoals = anySet ? goals : null;
    const targetPersonId = myPersonId;
    const displayName = app.user?.displayName?.trim() || "Mon profil";
    await updateShopping(
      (state) => {
        if (!state.menuPeople || state.menuPeople.length === 0) {
          state.menuPeople = menuPeopleOf(state).map((p) => ({ ...p }));
        }
        let entry = state.menuPeople.find((p) => p.id === targetPersonId);
        if (!entry) {
          entry = {
            id: targetPersonId,
            name: displayName,
            color: "#27745a",
            nutritionGoals: null,
          };
          state.menuPeople.push(entry);
        }
        entry.nutritionGoals = nextGoals;
        if (targetPersonId === DEFAULT_MENU_PERSON_ID) {
          state.nutritionGoals = nextGoals;
        }
      },
      anySet
        ? "Objectifs nutritionnels enregistrés."
        : "Objectifs nutritionnels effacés."
    );
  }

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
    const productIds = new Set(
      shopping.products
        .filter((product) => product.category === categoryId)
        .map((product) => product.id)
    );
    return shopping.menuSlots.filter(
      (slot) =>
        [...recipeIds].some((id) => slotUsesRecipe(slot, id)) ||
        [...productIds].some((id) => slotUsesProduct(shopping, slot, id))
    ).length;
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

</script>

<section class="view is-active" data-view-panel="shopping-settings">
  <div class="stack">
    {#if isOwner}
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
    {:else}
      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Réglages des courses</h2>
            <p class="section-sub">
              Seul le propriétaire de la base partagée peut modifier le compte par défaut des bons
              de commande et les catégories de courses. Vous pouvez en revanche ajuster ci-dessous
              vos propres objectifs nutritionnels.
            </p>
          </div>
        </header>
      </article>
    {/if}

    <article class="panel settings-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Objectifs nutritionnels journaliers</h2>
          <p class="section-sub">
            Repères facultatifs affichés dans le suivi de votre menu de la semaine. Laissez vide
            un champ pour ne pas le suivre.
          </p>
        </div>
      </header>

      <form onsubmit={saveNutritionGoals}>
        <div class="nutrition-goals-form-grid">
          <label class="field">
            <span>Énergie</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 2000" bind:value={goalKcal} />
              <span>kcal / j</span>
            </span>
          </label>
          <label class="field">
            <span>Protéines</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 100" bind:value={goalProtein} />
              <span>g / j</span>
            </span>
          </label>
          <label class="field">
            <span>Glucides</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 230" bind:value={goalCarbs} />
              <span>g / j</span>
            </span>
          </label>
          <label class="field">
            <span>Lipides</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 65" bind:value={goalFat} />
              <span>g / j</span>
            </span>
          </label>
          <label class="field">
            <span>Fibres</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 30" bind:value={goalFiber} />
              <span>g / j</span>
            </span>
          </label>
          <label class="field">
            <span>Sel (plafond)</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 5" bind:value={goalSalt} />
              <span>g / j</span>
            </span>
          </label>
        </div>
        {#if goalsError}
          <p class="form-error" role="alert">{goalsError}</p>
        {/if}
        <div class="category-save">
          <button class="btn btn--dark" type="submit" disabled={app.saving}>
            Enregistrer les objectifs
          </button>
        </div>
      </form>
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

  .nutrition-goals-form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 0.85rem;
  }
</style>
