<script lang="ts">
  import { Plus, Search, TriangleExclamationPoint } from "@lucide/svelte";
  import { api } from "../api";
  import { formatNumber, parseAmount } from "../domain";
  import { foodStateLabel } from "../nutrition";
  import { errorMessage } from "../store.svelte";
  import type {
    NutritionBasis,
    NutritionEntry,
    NutritionFoodState,
  } from "../types";

  let {
    selected = undefined,
    defaultQuery = "",
    context = "product",
    onSelect,
    onClear,
  }: {
    selected?: NutritionEntry;
    defaultQuery?: string;
    context?: "product" | "lot";
    onSelect: (entry: NutritionEntry) => void;
    onClear: () => void;
  } = $props();

  let searchQuery = $state("");
  let stateFilter = $state<"all" | NutritionFoodState>("all");
  let sourceFilter = $state<"all" | "ciqual" | "openfoodfacts" | "custom">("all");
  let results = $state<NutritionEntry[]>([]);
  let searching = $state<"local" | "off" | null>(null);
  let message = $state("");

  // Formulaire de création manuelle
  let customOpen = $state(false);
  let customSaving = $state(false);
  let customError = $state("");
  let customName = $state("");
  let customBrand = $state("");
  let customBasis = $state<NutritionBasis>("g");
  let customState = $state<NutritionFoodState>("raw");
  let customKcal = $state("");
  let customProtein = $state("");
  let customCarbs = $state("");
  let customFat = $state("");
  let customFiber = $state("");
  let customSugars = $state("");
  let customSalt = $state("");

  $effect(() => {
    if (!searchQuery && defaultQuery) {
      searchQuery = defaultQuery;
    }
  });

  function sourceLabel(entry: NutritionEntry): string {
    if (entry.source === "ciqual") return "CIQUAL";
    if (entry.source === "custom") return "Perso";
    return "OpenFoodFacts";
  }

  function entryMeta(entry: NutritionEntry): string {
    return [entry.brand, entry.quantity, entry.groupName].filter(Boolean).join(" · ");
  }

  function per100Label(entry: NutritionEntry): string {
    const energy =
      entry.energyKcal === null ? "—" : `${formatNumber(entry.energyKcal, 0)} kcal`;
    const protein =
      entry.proteinG === null ? "—" : `${formatNumber(entry.proteinG, 1)} g`;
    const carbohydrate =
      entry.carbohydrateG === null ? "—" : `${formatNumber(entry.carbohydrateG, 1)} g`;
    const fat = entry.fatG === null ? "—" : `${formatNumber(entry.fatG, 1)} g`;
    return `${energy} · P ${protein} · G ${carbohydrate} · L ${fat}`;
  }

  function queryValue(): string {
    const query = (searchQuery.trim() || defaultQuery.trim()).trim();
    if (query.length < 2) {
      message = "Saisissez au moins deux caractères.";
      return "";
    }
    return query;
  }

  async function searchLocal(): Promise<void> {
    const query = queryValue();
    if (!query) return;
    searching = "local";
    message = "";
    try {
      results = await api.searchNutrition(
        query,
        stateFilter === "all" ? null : stateFilter,
        sourceFilter === "all" ? null : sourceFilter
      );
      if (results.length === 0) {
        message = "Aucun aliment ne correspond dans CIQUAL ni dans le cache local.";
      }
    } catch (searchError) {
      message = errorMessage(searchError);
    } finally {
      searching = null;
    }
  }

  async function searchOff(): Promise<void> {
    const query = queryValue();
    if (!query) return;
    searching = "off";
    message = "";
    try {
      results = await api.searchOpenFoodFacts(query);
      if (results.length === 0) {
        message = "Aucun résultat exploitable trouvé sur OpenFoodFacts.";
      }
    } catch (searchError) {
      message = errorMessage(searchError);
    } finally {
      searching = null;
    }
  }

  function choose(entry: NutritionEntry): void {
    onSelect(entry);
    results = [];
    message = "";
    customOpen = false;
  }

  function openCustomForm(): void {
    customOpen = !customOpen;
    customError = "";
    if (customOpen && !customName) {
      customName = defaultQuery.trim() || searchQuery.trim();
      customState = context === "product" ? "raw" : "ready";
    }
  }

  function parseOptional(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return parseAmount(trimmed);
  }

  async function saveCustom(): Promise<void> {
    customError = "";
    const name = customName.trim();
    if (!name) {
      customError = "Le nom de la fiche est obligatoire.";
      return;
    }
    const energyKcal = parseOptional(customKcal);
    const proteinG = parseOptional(customProtein);
    const carbohydrateG = parseOptional(customCarbs);
    const fatG = parseOptional(customFat);
    const fiberG = parseOptional(customFiber);
    const sugarsG = parseOptional(customSugars);
    const saltG = parseOptional(customSalt);

    if (
      energyKcal === null &&
      proteinG === null &&
      carbohydrateG === null &&
      fatG === null
    ) {
      customError = "Renseignez au moins les calories ou un macronutriment.";
      return;
    }

    customSaving = true;
    try {
      const created = await api.saveCustomNutrition({
        name,
        brand: customBrand.trim(),
        basis: customBasis,
        foodState: customState,
        energyKcal,
        proteinG,
        carbohydrateG,
        fatG,
        fiberG,
        sugarsG,
        saltG,
      });
      choose(created);
    } catch (saveError) {
      customError = errorMessage(saveError);
    } finally {
      customSaving = false;
    }
  }
</script>

{#if selected}
  <div class="nutrition-selected">
    <div>
      <span class="nutrition-badges">
        <span class="shop-pill shop-pill--muted">{sourceLabel(selected)}</span>
        {#if foodStateLabel(selected.foodState)}
          <span
            class={[
              "shop-pill",
              selected.foodState === "cooked" ? "shop-pill--missing" : "shop-pill--ok",
            ]}
          >
            {foodStateLabel(selected.foodState)}
          </span>
        {/if}
      </span>
      <strong>{selected.name}</strong>
      {#if entryMeta(selected)}
        <small>{entryMeta(selected)}</small>
      {/if}
      <small>
        {per100Label(selected)} pour 100 {selected.basis === "ml" ? "ml" : "g"}
      </small>
    </div>
    <button class="btn btn--soft btn--sm" type="button" onclick={onClear}>
      Retirer
    </button>
  </div>

  {#if context === "product" && selected.foodState === "cooked"}
    <div class="shop-menu-coverage is-warning nutrition-warning">
      <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>
        Cette fiche correspond à un aliment <strong>cuit</strong>. Si ce produit est stocké
        et pesé cru/sec dans vos recettes (pâtes, riz, viande…), privilégiez la fiche
        <strong>crue</strong> et choisissez le mode de cuisson dans chaque recette.
      </span>
    </div>
  {/if}
{/if}

<div class="nutrition-search">
  <label class="field">
    <span>Rechercher une référence</span>
    <input
      type="search"
      placeholder="Ex. œuf cru, pâtes sèches, filet de poulet…"
      aria-label="Rechercher des valeurs nutritionnelles"
      bind:value={searchQuery}
      onkeydown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void searchLocal();
        }
      }}
    />
  </label>

  <div class="nutrition-filters" role="group" aria-label="Filtres nutritionnels">
    <select
      class="nutrition-filter-select"
      aria-label="Filtrer par état de l’aliment"
      bind:value={stateFilter}
      onchange={() => {
        if (searchQuery.trim().length >= 2) void searchLocal();
      }}
    >
      <option value="all">Tous états</option>
      <option value="raw">Cru / sec</option>
      <option value="cooked">Cuit</option>
      <option value="ready">Prêt</option>
    </select>
    <select
      class="nutrition-filter-select"
      aria-label="Filtrer par source"
      bind:value={sourceFilter}
      onchange={() => {
        if (searchQuery.trim().length >= 2) void searchLocal();
      }}
    >
      <option value="all">Toutes sources</option>
      <option value="ciqual">CIQUAL</option>
      <option value="openfoodfacts">OpenFoodFacts</option>
      <option value="custom">Fiches perso</option>
    </select>
  </div>

  <div class="nutrition-search-actions">
    <button
      class="btn btn--soft btn--sm"
      type="button"
      disabled={searching !== null}
      onclick={() => void searchLocal()}
    >
      <Search size={14} strokeWidth={1.8} aria-hidden="true" />
      {searching === "local" ? "Recherche…" : "Rechercher localement"}
    </button>
    <button
      class="btn btn--outline btn--sm"
      type="button"
      disabled={searching !== null}
      onclick={() => void searchOff()}
    >
      {searching === "off" ? "Recherche OpenFoodFacts…" : "OpenFoodFacts"}
    </button>
    <button
      class="btn btn--outline btn--sm"
      type="button"
      onclick={openCustomForm}
    >
      <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
      {customOpen ? "Fermer la fiche perso" : "Fiche manuelle"}
    </button>
  </div>
</div>

{#if customOpen}
  <div class="nutrition-custom-form">
    <p class="eyebrow">Nouvelle fiche nutritionnelle (pour 100 {customBasis})</p>
    <div class="form-grid">
      <label class="field">
        <span>Nom</span>
        <input type="text" placeholder="Ex. Pain complet boulangerie" bind:value={customName} />
      </label>
      <label class="field">
        <span>Marque <em>facultatif</em></span>
        <input type="text" placeholder="Ex. Artisan" bind:value={customBrand} />
      </label>
    </div>
    <div class="form-grid">
      <label class="field">
        <span>Base</span>
        <select bind:value={customBasis}>
          <option value="g">pour 100 g</option>
          <option value="ml">pour 100 ml</option>
        </select>
      </label>
      <label class="field">
        <span>État</span>
        <select bind:value={customState}>
          <option value="raw">Cru / sec</option>
          <option value="cooked">Cuit</option>
          <option value="ready">Prêt à consommer</option>
        </select>
      </label>
    </div>
    <div class="nutrition-custom-grid">
      <label class="field">
        <span>Énergie (kcal)</span>
        <input type="text" inputmode="decimal" placeholder="0" bind:value={customKcal} />
      </label>
      <label class="field">
        <span>Protéines (g)</span>
        <input type="text" inputmode="decimal" placeholder="0" bind:value={customProtein} />
      </label>
      <label class="field">
        <span>Glucides (g)</span>
        <input type="text" inputmode="decimal" placeholder="0" bind:value={customCarbs} />
      </label>
      <label class="field">
        <span>Lipides (g)</span>
        <input type="text" inputmode="decimal" placeholder="0" bind:value={customFat} />
      </label>
      <label class="field">
        <span>Fibres (g)</span>
        <input type="text" inputmode="decimal" placeholder="facult." bind:value={customFiber} />
      </label>
      <label class="field">
        <span>Sucres (g)</span>
        <input type="text" inputmode="decimal" placeholder="facult." bind:value={customSugars} />
      </label>
      <label class="field">
        <span>Sel (g)</span>
        <input type="text" inputmode="decimal" placeholder="facult." bind:value={customSalt} />
      </label>
    </div>
    {#if customError}
      <p class="form-error">{customError}</p>
    {/if}
    <div class="nutrition-custom-actions">
      <button
        class="btn btn--primary btn--sm"
        type="button"
        disabled={customSaving}
        onclick={() => void saveCustom()}
      >
        {customSaving ? "Enregistrement…" : "Créer et associer"}
      </button>
    </div>
  </div>
{/if}

<p class="form-help">
  CIQUAL 2025 (ANSES) est embarqué ; les recherches OpenFoodFacts et fiches manuelles sont
  conservées localement.
</p>

{#if message}
  <p class="form-error">{message}</p>
{/if}

{#if results.length > 0}
  <div class="nutrition-results" aria-label="Résultats nutritionnels">
    {#each results as result (result.id)}
      <button
        class="nutrition-result"
        type="button"
        onclick={() => choose(result)}
      >
        <span class="nutrition-result-main">
          <span class="nutrition-result-title">
            <strong>{result.name}</strong>
            <span class="shop-pill shop-pill--muted">{sourceLabel(result)}</span>
            {#if foodStateLabel(result.foodState)}
              <span
                class={[
                  "shop-pill",
                  result.foodState === "cooked" ? "shop-pill--missing" : "shop-pill--ok",
                ]}
              >
                {foodStateLabel(result.foodState)}
              </span>
            {/if}
          </span>
          {#if entryMeta(result)}
            <small>{entryMeta(result)}</small>
          {/if}
          <small>
            {per100Label(result)} pour 100 {result.basis === "ml" ? "ml" : "g"}
          </small>
        </span>
        <span class="nutrition-result-action">Choisir</span>
      </button>
    {/each}
  </div>
{/if}
