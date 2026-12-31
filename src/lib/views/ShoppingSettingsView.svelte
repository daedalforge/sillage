<script lang="ts">
  import { untrack } from "svelte";
  import { Plus, RotateCcw, Trash } from "@lucide/svelte";
  import { cashAccounts, formatNumber, parseAmount } from "../domain";
  import {
    DEFAULT_MEAL_TARGETS,
    goalsForMeal,
    goalsFromPercentages,
    macroPercentTotal,
    mealTargetsOf,
    mealTargetTotal,
    normalizeMealTargets,
    NUTRITION_GOAL_PRESETS,
    percentagesFromGoals,
    type NutritionGoalPreset,
  } from "../nutrition";
  import {
    DEFAULT_MENU_PERSON_ID,
    menuPeopleOf,
    personNutritionGoals,
    slotUsesProduct,
    slotUsesRecipe,
  } from "../shopping";
  import { app, myMenuPersonId, updateShopping } from "../store.svelte";
  import type { MealTarget, NutritionGoals, ShoppingCategoryConfig } from "../types";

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
  const initialGoalData = untrack(() => personNutritionGoals(shopping, myMenuPersonId()));
  const initialPercentFields = untrack(() => {
    const pcts = percentagesFromGoals(initialGoalData?.energyKcal ?? null, {
      proteinG: initialGoalData?.proteinG ?? null,
      carbohydrateG: initialGoalData?.carbohydrateG ?? null,
      fatG: initialGoalData?.fatG ?? null,
      fiberG: initialGoalData?.fiberG ?? null,
    });
    return {
      protein: pcts.proteinPct !== null ? formatNumber(pcts.proteinPct, pcts.proteinPct % 1 === 0 ? 0 : 1) : "",
      carbs: pcts.carbohydratePct !== null ? formatNumber(pcts.carbohydratePct, pcts.carbohydratePct % 1 === 0 ? 0 : 1) : "",
      fat: pcts.fatPct !== null ? formatNumber(pcts.fatPct, pcts.fatPct % 1 === 0 ? 0 : 1) : "",
      fiber: pcts.fiberPct !== null ? formatNumber(pcts.fiberPct, pcts.fiberPct % 1 === 0 ? 0 : 1) : "",
    };
  });
  let goalMode = $state<"percent" | "grams">("percent");
  let activePresetId = $state<string | null>(null);
  let goalKcal = $state(initialGoalFields.kcal);
  let goalProtein = $state(initialGoalFields.protein);
  let goalCarbs = $state(initialGoalFields.carbs);
  let goalFat = $state(initialGoalFields.fat);
  let goalFiber = $state(initialGoalFields.fiber);
  let goalSalt = $state(initialGoalFields.salt);
  let goalProteinPct = $state(initialPercentFields.protein);
  let goalCarbsPct = $state(initialPercentFields.carbs);
  let goalFatPct = $state(initialPercentFields.fat);
  let goalFiberPct = $state(initialPercentFields.fiber);
  let mealDraft = $state<Array<{ id: string; label: string; pct: string }>>(
    untrack(() =>
      mealTargetsOf(initialGoalData).map((meal) => ({
        id: meal.id,
        label: meal.label,
        pct: formatNumber(meal.pct, Number.isInteger(meal.pct) ? 0 : 1),
      }))
    )
  );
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

  function optionalNumber(raw: string): number | null {
    const clean = raw.trim();
    if (!clean) return null;
    const value = parseAmount(clean);
    return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
  }

  function formatPctField(value: number | null): string {
    if (value === null) return "";
    const rounded = Math.round(value * 10) / 10;
    return formatNumber(rounded, Number.isInteger(rounded) ? 0 : 1);
  }

  const parsedKcal = $derived(optionalNumber(goalKcal));
  const parsedProteinPct = $derived(optionalNumber(goalProteinPct));
  const parsedCarbsPct = $derived(optionalNumber(goalCarbsPct));
  const parsedFatPct = $derived(optionalNumber(goalFatPct));
  const parsedFiberPct = $derived(optionalNumber(goalFiberPct));
  const totalPct = $derived(
    macroPercentTotal({
      proteinPct: parsedProteinPct,
      carbohydratePct: parsedCarbsPct,
      fatPct: parsedFatPct,
      fiberPct: parsedFiberPct,
    })
  );
  const anyPctSet = $derived(
    parsedProteinPct !== null ||
      parsedCarbsPct !== null ||
      parsedFatPct !== null ||
      parsedFiberPct !== null
  );
  const computedGrams = $derived(
    goalsFromPercentages(parsedKcal, {
      proteinPct: parsedProteinPct,
      carbohydratePct: parsedCarbsPct,
      fatPct: parsedFatPct,
      fiberPct: parsedFiberPct,
    })
  );
  const liveGramsPct = $derived(
    percentagesFromGoals(parsedKcal, {
      proteinG: optionalNumber(goalProtein),
      carbohydrateG: optionalNumber(goalCarbs),
      fatG: optionalNumber(goalFat),
      fiberG: optionalNumber(goalFiber),
    })
  );
  const activePreset = $derived(
    activePresetId ? NUTRITION_GOAL_PRESETS.find((preset) => preset.id === activePresetId) ?? null : null
  );

  const liveMealTargets = $derived(
    mealDraft.map((item) => ({
      id: item.id,
      label: item.label.trim(),
      pct: optionalNumber(item.pct) ?? 0,
    }))
  );
  const mealTotalPct = $derived(mealTargetTotal(liveMealTargets));
  const previewGoals = $derived.by((): NutritionGoals => {
    const energyKcal = parsedKcal;
    const saltG = optionalNumber(goalSalt);
    if (goalMode === "percent") {
      return {
        energyKcal,
        proteinG: computedGrams.proteinG,
        carbohydrateG: computedGrams.carbohydrateG,
        fatG: computedGrams.fatG,
        fiberG: computedGrams.fiberG,
        saltG,
      };
    }
    return {
      energyKcal,
      proteinG: optionalNumber(goalProtein),
      carbohydrateG: optionalNumber(goalCarbs),
      fatG: optionalNumber(goalFat),
      fiberG: optionalNumber(goalFiber),
      saltG,
    };
  });

  function addMealTarget(): void {
    goalsError = "";
    mealDraft = [
      ...mealDraft,
      {
        id: `meal-${crypto.randomUUID().slice(0, 8)}`,
        label: "",
        pct: "0",
      },
    ];
  }

  function removeMealTarget(index: number): void {
    if (mealDraft.length <= 1) {
      goalsError = "Conservez au moins un repas dans la répartition.";
      return;
    }
    goalsError = "";
    mealDraft = mealDraft.filter((_, current) => current !== index);
  }

  function normalizeMealDraft(): void {
    goalsError = "";
    const parsed: MealTarget[] = mealDraft.map((item) => ({
      id: item.id,
      label: item.label,
      pct: optionalNumber(item.pct) ?? 0,
    }));
    const normalized = normalizeMealTargets(parsed);
    mealDraft = normalized.map((item) => ({
      id: item.id,
      label: item.label,
      pct: formatPctField(item.pct),
    }));
  }

  function resetMealDraft(): void {
    goalsError = "";
    mealDraft = DEFAULT_MEAL_TARGETS.map((item) => ({
      id: item.id,
      label: item.label,
      pct: formatPctField(item.pct),
    }));
  }

  function switchGoalMode(nextMode: "percent" | "grams"): void {
    if (goalMode === nextMode) return;
    goalsError = "";
    if (nextMode === "percent") {
      const pcts = percentagesFromGoals(optionalNumber(goalKcal), {
        proteinG: optionalNumber(goalProtein),
        carbohydrateG: optionalNumber(goalCarbs),
        fatG: optionalNumber(goalFat),
        fiberG: optionalNumber(goalFiber),
      });
      if (pcts.proteinPct !== null) goalProteinPct = formatPctField(pcts.proteinPct);
      if (pcts.carbohydratePct !== null) goalCarbsPct = formatPctField(pcts.carbohydratePct);
      if (pcts.fatPct !== null) goalFatPct = formatPctField(pcts.fatPct);
      if (pcts.fiberPct !== null) goalFiberPct = formatPctField(pcts.fiberPct);
    } else {
      const grams = goalsFromPercentages(optionalNumber(goalKcal), {
        proteinPct: optionalNumber(goalProteinPct),
        carbohydratePct: optionalNumber(goalCarbsPct),
        fatPct: optionalNumber(goalFatPct),
        fiberPct: optionalNumber(goalFiberPct),
      });
      if (grams.proteinG !== null) goalProtein = formatNumber(grams.proteinG, 0);
      if (grams.carbohydrateG !== null) goalCarbs = formatNumber(grams.carbohydrateG, 0);
      if (grams.fatG !== null) goalFat = formatNumber(grams.fatG, 0);
      if (grams.fiberG !== null) goalFiber = formatNumber(grams.fiberG, 0);
    }
    goalMode = nextMode;
  }

  function applyPreset(preset: NutritionGoalPreset): void {
    goalsError = "";
    activePresetId = preset.id;
    goalMode = "percent";
    const kcal = optionalNumber(goalKcal) ?? preset.defaultKcal;
    goalKcal = formatNumber(kcal, 0);
    goalProteinPct = formatPctField(preset.split.proteinPct);
    goalCarbsPct = formatPctField(preset.split.carbohydratePct);
    goalFatPct = formatPctField(preset.split.fatPct);
    goalFiberPct = formatPctField(preset.split.fiberPct);
    goalSalt = formatNumber(preset.saltG, 0);
    const grams = goalsFromPercentages(kcal, preset.split);
    goalProtein = grams.proteinG !== null ? formatNumber(grams.proteinG, 0) : "";
    goalCarbs = grams.carbohydrateG !== null ? formatNumber(grams.carbohydrateG, 0) : "";
    goalFat = grams.fatG !== null ? formatNumber(grams.fatG, 0) : "";
    goalFiber = grams.fiberG !== null ? formatNumber(grams.fiberG, 0) : "";
  }

  async function saveNutritionGoals(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    goalsError = "";
    const energy = parseGoal(goalKcal, "L’objectif calorique");
    const salt = parseGoal(goalSalt, "Le plafond de sel");
    if (!energy.ok) {
      goalsError = energy.error;
      return;
    }
    if (!salt.ok) {
      goalsError = salt.error;
      return;
    }

    let proteinG: number | null;
    let carbohydrateG: number | null;
    let fatG: number | null;
    let fiberG: number | null;

    if (goalMode === "percent") {
      const pPct = parseGoal(goalProteinPct, "Le pourcentage de protéines");
      const cPct = parseGoal(goalCarbsPct, "Le pourcentage de glucides");
      const fPct = parseGoal(goalFatPct, "Le pourcentage de lipides");
      const fibPct = parseGoal(goalFiberPct, "Le pourcentage de fibres");
      for (const check of [pPct, cPct, fPct, fibPct]) {
        if (!check.ok) {
          goalsError = check.error;
          return;
        }
      }
      const split = {
        proteinPct: pPct.ok ? pPct.value : null,
        carbohydratePct: cPct.ok ? cPct.value : null,
        fatPct: fPct.ok ? fPct.value : null,
        fiberPct: fibPct.ok ? fibPct.value : null,
      };
      const hasSplit = Object.values(split).some((v) => v !== null);
      if (hasSplit && (energy.value === null || energy.value <= 0)) {
        goalsError = "Renseignez l’énergie journalière en kcal pour calculer les besoins en grammes.";
        return;
      }
      const grams = goalsFromPercentages(energy.value, split);
      proteinG = grams.proteinG;
      carbohydrateG = grams.carbohydrateG;
      fatG = grams.fatG;
      fiberG = grams.fiberG;
      goalProtein = proteinG !== null ? formatNumber(proteinG, 0) : "";
      goalCarbs = carbohydrateG !== null ? formatNumber(carbohydrateG, 0) : "";
      goalFat = fatG !== null ? formatNumber(fatG, 0) : "";
      goalFiber = fiberG !== null ? formatNumber(fiberG, 0) : "";
    } else {
      const protein = parseGoal(goalProtein, "L’objectif de protéines");
      const carbs = parseGoal(goalCarbs, "L’objectif de glucides");
      const fat = parseGoal(goalFat, "L’objectif de lipides");
      const fiber = parseGoal(goalFiber, "L’objectif de fibres");
      for (const check of [protein, carbs, fat, fiber]) {
        if (!check.ok) {
          goalsError = check.error;
          return;
        }
      }
      proteinG = protein.ok ? protein.value : null;
      carbohydrateG = carbs.ok ? carbs.value : null;
      fatG = fat.ok ? fat.value : null;
      fiberG = fiber.ok ? fiber.value : null;
    }

    const parsedMeals: MealTarget[] = [];
    const seenMealLabels = new Set<string>();
    for (const row of mealDraft) {
      const label = row.label.trim();
      if (!label) {
        goalsError = "Chaque repas de la répartition doit avoir un nom.";
        return;
      }
      const key = label.toLocaleLowerCase();
      if (seenMealLabels.has(key)) {
        goalsError = `Le repas « ${label} » existe déjà dans la répartition.`;
        return;
      }
      seenMealLabels.add(key);
      const parsedPct = parseGoal(row.pct, `Le pourcentage de « ${label} »`);
      if (!parsedPct.ok) {
        goalsError = parsedPct.error;
        return;
      }
      const pct = parsedPct.value ?? 0;
      if (pct > 100) {
        goalsError = `Le pourcentage de « ${label} » ne peut pas dépasser 100 %.`;
        return;
      }
      parsedMeals.push({ id: row.id, label, pct });
    }

    const goals: NutritionGoals = {
      energyKcal: energy.value,
      proteinG,
      carbohydrateG,
      fatG,
      fiberG,
      saltG: salt.value,
      mealTargets: parsedMeals.length > 0 ? parsedMeals : undefined,
    };
    const anySet =
      energy.value !== null ||
      proteinG !== null ||
      carbohydrateG !== null ||
      fatG !== null ||
      fiberG !== null ||
      salt.value !== null ||
      parsedMeals.length > 0;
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
      <header class="section-head nutrition-goals-head">
        <div>
          <h2 class="section-title">Objectifs nutritionnels journaliers</h2>
          <p class="section-sub">
            Repères facultatifs affichés dans le suivi de votre menu. Choisissez une répartition en
            pourcentage de l’énergie (calcul automatique en g/j) ou saisissez directement vos grammes.
          </p>
        </div>
        <div class="nutrition-mode-toggle" role="group" aria-label="Mode de saisie des objectifs">
          <button
            type="button"
            class={["nutrition-mode-btn", goalMode === "percent" && "is-active"]}
            aria-pressed={goalMode === "percent"}
            onclick={() => switchGoalMode("percent")}
          >
            % kcal
          </button>
          <button
            type="button"
            class={["nutrition-mode-btn", goalMode === "grams" && "is-active"]}
            aria-pressed={goalMode === "grams"}
            onclick={() => switchGoalMode("grams")}
          >
            g / j
          </button>
        </div>
      </header>

      <div class="nutrition-presets" aria-label="Pré-réglages nutritionnels">
        <div class="nutrition-presets-label">Pré-réglages recommandés</div>
        <div class="nutrition-presets-grid">
          {#each NUTRITION_GOAL_PRESETS as preset (preset.id)}
            <button
              type="button"
              class={["nutrition-preset-card", activePresetId === preset.id && "is-active"]}
              onclick={() => applyPreset(preset)}
              title={`${preset.source} — ${preset.note}`}
            >
              <span class="nutrition-preset-title">{preset.label}</span>
              <span class="nutrition-preset-tagline">{preset.tagline}</span>
              <span class="nutrition-preset-split">
                P {preset.split.proteinPct}% · G {preset.split.carbohydratePct}% · L {preset.split.fatPct}% · F {preset.split.fiberPct}%
              </span>
            </button>
          {/each}
        </div>
        {#if activePreset}
          <p class="nutrition-preset-note">
            <strong>{activePreset.label}</strong> ({activePreset.source}) — {activePreset.note}
          </p>
        {:else}
          <p class="nutrition-preset-note">
            Calcul basé sur les facteurs standards : protéines 4 kcal/g, glucides 4 kcal/g, lipides
            9 kcal/g, fibres 2 kcal/g (UE / ANSES).
          </p>
        {/if}
      </div>

      <form onsubmit={saveNutritionGoals}>
        <div class="nutrition-goals-form-grid">
          <label class="field">
            <span>Énergie</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 2000" bind:value={goalKcal} />
              <span>kcal / j</span>
            </span>
          </label>
          {#if goalMode === "percent"}
            <label class="field">
              <span>Protéines</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 20"
                  bind:value={goalProteinPct}
                  oninput={() => (activePresetId = null)}
                />
                <span>%</span>
              </span>
              <span class="nutrition-goal-hint">
                {computedGrams.proteinG !== null ? `= ${formatNumber(computedGrams.proteinG, 0)} g / j (4 kcal/g)` : "4 kcal / g"}
              </span>
            </label>
            <label class="field">
              <span>Glucides</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 45"
                  bind:value={goalCarbsPct}
                  oninput={() => (activePresetId = null)}
                />
                <span>%</span>
              </span>
              <span class="nutrition-goal-hint">
                {computedGrams.carbohydrateG !== null ? `= ${formatNumber(computedGrams.carbohydrateG, 0)} g / j (4 kcal/g)` : "4 kcal / g"}
              </span>
            </label>
            <label class="field">
              <span>Lipides</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 32"
                  bind:value={goalFatPct}
                  oninput={() => (activePresetId = null)}
                />
                <span>%</span>
              </span>
              <span class="nutrition-goal-hint">
                {computedGrams.fatG !== null ? `= ${formatNumber(computedGrams.fatG, 0)} g / j (9 kcal/g)` : "9 kcal / g"}
              </span>
            </label>
            <label class="field">
              <span>Fibres</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 3"
                  bind:value={goalFiberPct}
                  oninput={() => (activePresetId = null)}
                />
                <span>%</span>
              </span>
              <span class="nutrition-goal-hint">
                {computedGrams.fiberG !== null ? `= ${formatNumber(computedGrams.fiberG, 0)} g / j (2 kcal/g)` : "2 kcal / g"}
              </span>
            </label>
          {:else}
            <label class="field">
              <span>Protéines</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 100"
                  bind:value={goalProtein}
                  oninput={() => (activePresetId = null)}
                />
                <span>g / j</span>
              </span>
              {#if liveGramsPct.proteinPct !== null}
                <span class="nutrition-goal-hint">{formatPctField(liveGramsPct.proteinPct)} % de l’énergie</span>
              {/if}
            </label>
            <label class="field">
              <span>Glucides</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 230"
                  bind:value={goalCarbs}
                  oninput={() => (activePresetId = null)}
                />
                <span>g / j</span>
              </span>
              {#if liveGramsPct.carbohydratePct !== null}
                <span class="nutrition-goal-hint">{formatPctField(liveGramsPct.carbohydratePct)} % de l’énergie</span>
              {/if}
            </label>
            <label class="field">
              <span>Lipides</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 65"
                  bind:value={goalFat}
                  oninput={() => (activePresetId = null)}
                />
                <span>g / j</span>
              </span>
              {#if liveGramsPct.fatPct !== null}
                <span class="nutrition-goal-hint">{formatPctField(liveGramsPct.fatPct)} % de l’énergie</span>
              {/if}
            </label>
            <label class="field">
              <span>Fibres</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  placeholder="Ex. 30"
                  bind:value={goalFiber}
                  oninput={() => (activePresetId = null)}
                />
                <span>g / j</span>
              </span>
              {#if liveGramsPct.fiberPct !== null}
                <span class="nutrition-goal-hint">{formatPctField(liveGramsPct.fiberPct)} % de l’énergie</span>
              {/if}
            </label>
          {/if}
          <label class="field">
            <span>Sel (plafond)</span>
            <span class="input-suffix">
              <input type="text" inputmode="decimal" placeholder="Ex. 5" bind:value={goalSalt} />
              <span>g / j</span>
            </span>
            <span class="nutrition-goal-hint">OMS : ≤ 5 g / j</span>
          </label>
        </div>

        {#if goalMode === "percent" && anyPctSet}
          <div
            class={[
              "nutrition-pct-summary",
              Math.abs(totalPct - 100) < 0.05 ? "is-balanced" : "is-unbalanced",
            ]}
            role="status"
          >
            <span>
              Total de la répartition : <strong>{formatPctField(totalPct)} %</strong>
            </span>
            {#if Math.abs(totalPct - 100) < 0.05}
              <span>Répartition équilibrée (100 %).</span>
            {:else if totalPct < 100}
              <span>Il manque {formatPctField(100 - totalPct)} % pour atteindre 100 %.</span>
            {:else}
              <span>Dépassement de {formatPctField(totalPct - 100)} % par rapport à 100 %.</span>
            {/if}
          </div>
        {:else if goalMode === "grams" && liveGramsPct.totalPct > 0}
          <div class="nutrition-pct-summary is-neutral" role="status">
            <span>
              Équivalent énergétique : <strong>{formatPctField(liveGramsPct.totalPct)} %</strong> de
              l’objectif ({formatNumber(parsedKcal ?? 0, 0)} kcal/j).
            </span>
          </div>
        {/if}

        <div class="nutrition-meals-section">
          <div class="nutrition-meals-head">
            <div>
              <h3>Répartition par repas</h3>
              <p>
                Ajoutez, renommez ou supprimez librement vos repas. Les valeurs cibles sont
                calculées automatiquement pour le réglage nutritionnel de chaque recette.
              </p>
            </div>
            <div class="nutrition-meals-actions">
              <button class="btn btn--outline btn--sm" type="button" onclick={addMealTarget}>
                <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un repas
              </button>
              <button class="btn btn--outline btn--sm" type="button" onclick={normalizeMealDraft}>
                Ajuster à 100 %
              </button>
              <button
                class="btn btn--outline btn--sm"
                type="button"
                onclick={resetMealDraft}
                title="Rétablir Petit-déjeuner 20 %, Déjeuner 40 %, Dîner 40 %"
              >
                <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Par défaut
              </button>
            </div>
          </div>

          <div class="nutrition-meals-list">
            {#each mealDraft as meal, index (meal.id)}
              {const mealPctValue = $derived(optionalNumber(meal.pct) ?? 0)}
              {const mealTarget = $derived(goalsForMeal(previewGoals, mealPctValue))}
              <div class="nutrition-meal-row">
                <label class="field nutrition-meal-name">
                  <span class="sr-only">Nom du repas {index + 1}</span>
                  <input
                    type="text"
                    maxlength="60"
                    placeholder="Ex. Petit-déjeuner, Collation…"
                    bind:value={meal.label}
                  />
                </label>
                <label class="field nutrition-meal-pct">
                  <span class="sr-only">Pourcentage pour {meal.label || `repas ${index + 1}`}</span>
                  <span class="input-suffix">
                    <input
                      type="text"
                      inputmode="decimal"
                      placeholder="0"
                      bind:value={meal.pct}
                    />
                    <span>%</span>
                  </span>
                </label>
                <div class="nutrition-meal-preview">
                  {#if mealTarget.energyKcal !== null}
                    <strong>{formatNumber(mealTarget.energyKcal, 0)} kcal</strong>
                    <span>
                      {[
                        mealTarget.proteinG !== null ? `P ${formatNumber(mealTarget.proteinG, 0)}g` : "",
                        mealTarget.carbohydrateG !== null ? `G ${formatNumber(mealTarget.carbohydrateG, 0)}g` : "",
                        mealTarget.fatG !== null ? `L ${formatNumber(mealTarget.fatG, 0)}g` : "",
                        mealTarget.fiberG !== null ? `F ${formatNumber(mealTarget.fiberG, 0)}g` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  {:else}
                    <span>Renseignez l’énergie journalière</span>
                  {/if}
                </div>
                <button
                  class="icon-button icon-button--sm"
                  type="button"
                  aria-label={`Supprimer le repas ${meal.label || index + 1}`}
                  disabled={mealDraft.length <= 1}
                  onclick={() => removeMealTarget(index)}
                >
                  <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            {/each}
          </div>

          <div
            class={[
              "nutrition-pct-summary",
              Math.abs(mealTotalPct - 100) < 0.05 ? "is-balanced" : "is-unbalanced",
            ]}
            role="status"
          >
            <span>
              Total par repas : <strong>{formatPctField(mealTotalPct)} %</strong>
            </span>
            {#if Math.abs(mealTotalPct - 100) < 0.05}
              <span>Répartition complète (100 %).</span>
            {:else if mealTotalPct < 100}
              <span>Il manque {formatPctField(100 - mealTotalPct)} % pour atteindre 100 %.</span>
            {:else}
              <span>Dépassement de {formatPctField(mealTotalPct - 100)} % par rapport à 100 %.</span>
            {/if}
          </div>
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

  .nutrition-goals-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  .nutrition-mode-toggle {
    display: inline-flex;
    padding: 0.2rem;
    border-radius: 0.65rem;
    border: 1px solid var(--line, var(--border, #d5d9de));
    background: var(--surface-alt, rgba(127, 138, 148, 0.08));
    gap: 0.2rem;
  }

  .nutrition-mode-btn {
    border: 0;
    background: transparent;
    color: var(--muted, #5d6773);
    font-size: 0.82rem;
    font-weight: 600;
    padding: 0.35rem 0.7rem;
    border-radius: 0.5rem;
    cursor: pointer;
    white-space: nowrap;
  }

  .nutrition-mode-btn.is-active {
    background: var(--surface, #fff);
    color: var(--ink, #17211d);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .nutrition-presets {
    margin-bottom: 1.1rem;
  }

  .nutrition-presets-label {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--muted, #5d6773);
    margin-bottom: 0.45rem;
  }

  .nutrition-presets-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
    gap: 0.5rem;
  }

  .nutrition-preset-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.15rem;
    padding: 0.55rem 0.7rem;
    border-radius: 0.65rem;
    border: 1px solid var(--line, var(--border, #d5d9de));
    background: var(--surface, transparent);
    color: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 140ms ease, background 140ms ease;
  }

  .nutrition-preset-card:hover {
    border-color: var(--accent, #27745a);
  }

  .nutrition-preset-card.is-active {
    border-color: var(--accent, #27745a);
    background: color-mix(in srgb, var(--accent, #27745a) 10%, transparent);
  }

  .nutrition-preset-title {
    font-size: 0.88rem;
    font-weight: 650;
  }

  .nutrition-preset-tagline {
    font-size: 0.76rem;
    color: var(--muted, #5d6773);
  }

  .nutrition-preset-split {
    font-family: var(--font-mono, monospace);
    font-size: 0.71rem;
    color: var(--muted, #5d6773);
    margin-top: 0.15rem;
  }

  .nutrition-preset-note {
    margin: 0.55rem 0 0;
    font-size: 0.8rem;
    color: var(--muted, #5d6773);
  }

  .nutrition-goals-form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 0.85rem;
  }

  .nutrition-goal-hint {
    font-size: 0.76rem;
    color: var(--muted, #5d6773);
    font-variant-numeric: tabular-nums;
  }

  .nutrition-pct-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.9rem;
    padding: 0.55rem 0.75rem;
    border-radius: 0.6rem;
    font-size: 0.83rem;
    border: 1px solid var(--line, var(--border, #d5d9de));
  }

  .nutrition-pct-summary.is-balanced {
    border-color: color-mix(in srgb, var(--accent, #27745a) 55%, transparent);
    background: color-mix(in srgb, var(--accent, #27745a) 10%, transparent);
  }

  .nutrition-pct-summary.is-unbalanced {
    border-color: color-mix(in srgb, var(--warning, #b7791f) 55%, transparent);
    background: color-mix(in srgb, var(--warning, #b7791f) 10%, transparent);
  }

  .nutrition-pct-summary.is-neutral {
    background: var(--surface-alt, rgba(127, 138, 148, 0.08));
  }

  .nutrition-meals-section {
    margin-top: 1.35rem;
    padding-top: 1.15rem;
    border-top: 1px solid var(--line, var(--border, #d5d9de));
  }

  .nutrition-meals-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-bottom: 0.85rem;
  }

  .nutrition-meals-head h3 {
    margin: 0;
    font-size: 0.98rem;
  }

  .nutrition-meals-head p {
    margin: 0.25rem 0 0;
    font-size: 0.82rem;
    color: var(--muted, #5d6773);
    max-width: 56ch;
  }

  .nutrition-meals-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .nutrition-meals-list {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .nutrition-meal-row {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) 6.5rem minmax(0, 1.4fr) auto;
    align-items: center;
    gap: 0.65rem;
  }

  .nutrition-meal-name,
  .nutrition-meal-pct {
    margin: 0;
  }

  .nutrition-meal-preview {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    font-size: 0.8rem;
    color: var(--muted, #5d6773);
    font-variant-numeric: tabular-nums;
  }

  .nutrition-meal-preview strong {
    color: var(--ink, #17211d);
    font-size: 0.84rem;
  }

  @media (max-width: 720px) {
    .nutrition-meal-row {
      grid-template-columns: minmax(0, 1fr) 5.5rem auto;
    }

    .nutrition-meal-preview {
      grid-column: 1 / -1;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin-top: -0.25rem;
      padding-bottom: 0.3rem;
    }
  }
</style>
