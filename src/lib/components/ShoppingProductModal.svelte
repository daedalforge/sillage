<script lang="ts">
  import { Search, Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import { formatNumber, parseAmount } from "../domain";
  import { pluralizeUnitName, productHasStockHistory } from "../shopping";
  import { app, closeModal, errorMessage, showToast, updateShopping } from "../store.svelte";
  import type { NutritionBasis, NutritionEntry, ShoppingCategory } from "../types";
  import BaseModal from "./BaseModal.svelte";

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
  const hasStockHistory = $derived(
    product ? productHasStockHistory(shopping, product.id) : false
  );

  let name = $state(product?.name ?? "");
  let category = $state<ShoppingCategory>(product?.category ?? "food");
  let unit = $state(product?.unit ?? data.settings.shoppingUnits[0] ?? "");
  let nutritionId = $state<number | null>(product?.nutritionId ?? null);
  let netQuantity = $state(product?.netQuantity != null ? String(product.netQuantity) : "");
  let netUnit = $state<NutritionBasis>(product?.netUnit ?? "g");
  let selectedNutrition = $state<NutritionEntry | undefined>(
    product?.nutritionId != null
      ? data.nutrition.find((entry) => entry.id === product?.nutritionId)
      : undefined
  );
  let searchQuery = $state(product?.name ?? "");
  let nutritionResults = $state<NutritionEntry[]>([]);
  let nutritionSearching = $state<"local" | "off" | null>(null);
  let nutritionMessage = $state("");
  let error = $state("");

  const unitPlural = $derived(pluralizeUnitName(unit));
  const selected = $derived(
    selectedNutrition ??
      (nutritionId !== null
        ? data.nutrition.find((entry) => entry.id === nutritionId)
        : undefined)
  );
  const unitChoices = $derived.by(() => {
    const choices = [...data.settings.shoppingUnits];
    if (unit && !choices.includes(unit)) choices.push(unit);
    return choices;
  });

  function sourceLabel(entry: NutritionEntry): string {
    return entry.source === "ciqual" ? "CIQUAL" : "OpenFoodFacts";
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

  function nutritionQuery(): string {
    const query = (searchQuery.trim() || name.trim()).trim();
    if (query.length < 2) {
      nutritionMessage = "Saisissez au moins deux caractères.";
      return "";
    }
    return query;
  }

  async function searchLocal(): Promise<void> {
    const query = nutritionQuery();
    if (!query) return;
    nutritionSearching = "local";
    nutritionMessage = "";
    try {
      nutritionResults = await api.searchNutrition(query);
      if (nutritionResults.length === 0) {
        nutritionMessage =
          "Aucun aliment ne correspond dans CIQUAL ni dans le cache local.";
      }
    } catch (searchError) {
      nutritionMessage = errorMessage(searchError);
    } finally {
      nutritionSearching = null;
    }
  }

  async function searchOff(): Promise<void> {
    const query = nutritionQuery();
    if (!query) return;
    nutritionSearching = "off";
    nutritionMessage = "";
    try {
      nutritionResults = await api.searchOpenFoodFacts(query);
      if (nutritionResults.length === 0) {
        nutritionMessage = "Aucun résultat exploitable trouvé sur OpenFoodFacts.";
      }
    } catch (searchError) {
      nutritionMessage = errorMessage(searchError);
    } finally {
      nutritionSearching = null;
    }
  }

  function chooseNutrition(entry: NutritionEntry): void {
    nutritionId = entry.id;
    selectedNutrition = entry;
    nutritionResults = [];
    nutritionMessage = "";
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
    if (shopping.products.some((item) => item.id !== productId && item.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
      error = "Un produit porte déjà ce nom.";
      return;
    }
    const trimmedUnit = unit.trim();
    if (!trimmedUnit) {
      error = "L’unité de stock est obligatoire.";
      return;
    }
    if (usedByRecipes.length > 0 && category !== "food") {
      error = "Ce produit est utilisé dans des recettes : il doit rester un produit alimentaire.";
      return;
    }
    let parsedNetQuantity: number | null = null;
    if (netQuantity.trim()) {
      parsedNetQuantity = parseAmount(netQuantity);
      if (parsedNetQuantity === null || parsedNetQuantity <= 0) {
        error = "La contenance nette doit être un nombre positif.";
        return;
      }
    }
    const nutritionValues =
      category === "food"
        ? {
            nutritionId: nutritionId ?? null,
            netQuantity: parsedNetQuantity,
            netUnit: parsedNetQuantity === null ? null : netUnit,
          }
        : { nutritionId: null, netQuantity: null, netUnit: null };

    const ok = await updateShopping((next) => {
      const values = {
        name: trimmedName,
        category,
        unit: trimmedUnit,
        unitPlural: pluralizeUnitName(trimmedUnit),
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
      error = "Ce produit est utilisé dans des recettes : retirez-le des recettes avant de le supprimer.";
      return;
    }
    if (hasStockHistory) {
      error =
        "Ce produit possède des lots ou un historique de stock : il ne peut plus être supprimé.";
      return;
    }
    if (!window.confirm(`Supprimer « ${product.name} » ?`)) return;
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
        <h2 id="shopping-product-modal-title">{editing ? "Modifier le produit" : "Ajouter un produit"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <label class="field">
      <span>Nom du produit</span>
      <input type="text" required maxlength="90" placeholder="Ex. Café en grains 500 g" bind:value={name} />
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Catégorie</span>
        <select bind:value={category} aria-label="Catégorie du produit">
          <option value="food">Alimentation</option>
          <option value="hygiene">Hygiène</option>
          <option value="home">Maison</option>
          <option value="chat">Chat</option>
        </select>
      </label>
      <label class="field">
        <span>Unité</span>
        <select bind:value={unit} aria-label="Unité du produit">
          {#each unitChoices as choice (choice)}
            <option value={choice}>{choice}</option>
          {/each}
        </select>
      </label>
    </div>
    {#if unit.trim()}
      <p class="form-help">
        Pluriel utilisé : « {unitPlural} ». Les unités se gèrent dans Réglage › Unités de courses.
      </p>
    {/if}

    {#if category === "food"}
      <fieldset class="nutrition-section">
        <legend>Nutrition</legend>
        <div class="form-grid">
          <label class="field">
            <span>Contenance nette d’une unité</span>
            <input
              type="text"
              inputmode="decimal"
              placeholder="Ex. 500"
              aria-label="Contenance nette d’une unité"
              bind:value={netQuantity}
            />
          </label>
          <label class="field">
            <span>Unité de contenance</span>
            <select bind:value={netUnit} aria-label="Unité de contenance">
              <option value="g">g</option>
              <option value="ml">ml</option>
            </select>
          </label>
        </div>
        <p class="form-help">
          Poids ou volume net d’une unité (1 {unit.trim() || "unité"}). Laissez vide si inconnu.
        </p>

        {#if selected}
          <div class="nutrition-selected">
            <div>
              <span class="shop-pill shop-pill--muted">{sourceLabel(selected)}</span>
              <strong>{selected.name}</strong>
              {#if entryMeta(selected)}
                <small>{entryMeta(selected)}</small>
              {/if}
              <small>
                {per100Label(selected)} pour 100 {selected.basis === "ml" ? "ml" : "g"}
              </small>
            </div>
            <button class="btn btn--soft btn--sm" type="button" onclick={clearNutrition}>
              Retirer
            </button>
          </div>
        {/if}

        <div class="nutrition-search">
          <label class="field">
            <span>Rechercher une référence</span>
            <input
              type="search"
              placeholder="Ex. céleri branche"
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
          <div class="nutrition-search-actions">
            <button
              class="btn btn--soft btn--sm"
              type="button"
              disabled={nutritionSearching !== null}
              onclick={() => void searchLocal()}
            >
              <Search size={14} strokeWidth={1.8} aria-hidden="true" />
              {nutritionSearching === "local" ? "Recherche…" : "Rechercher localement"}
            </button>
            <button
              class="btn btn--outline btn--sm"
              type="button"
              disabled={nutritionSearching !== null}
              onclick={() => void searchOff()}
            >
              {nutritionSearching === "off" ? "Recherche OpenFoodFacts…" : "OpenFoodFacts"}
            </button>
          </div>
        </div>
        <p class="form-help">
          CIQUAL 2025 (ANSES) est embarqué ; les recherches OpenFoodFacts sont téléchargées
          à la demande puis conservées localement.
        </p>
        {#if nutritionMessage}
          <p class="form-error">{nutritionMessage}</p>
        {/if}
        {#if nutritionResults.length > 0}
          <div class="nutrition-results" aria-label="Résultats nutritionnels">
            {#each nutritionResults as result (result.id)}
              <button
                class="nutrition-result"
                type="button"
                onclick={() => chooseNutrition(result)}
              >
                <span class="nutrition-result-main">
                  <span class="nutrition-result-title">
                    <strong>{result.name}</strong>
                    <span class="shop-pill shop-pill--muted">{sourceLabel(result)}</span>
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
      </fieldset>
    {/if}

    <p class="form-help">
      Le besoin d’un produit est calculé à partir des recettes des repas prévus dans les
      menus. Il n’y a ni consommation ni seuil à saisir ici.
    </p>

    {#if usedByRecipes.length > 0}
      <p class="form-help">
        Ce produit est utilisé dans {usedByRecipes.length} {usedByRecipes.length > 1 ? "recettes" : "recette"}.
        Il doit rester alimentaire et ne peut pas être supprimé pour le moment.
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
          disabled={app.saving || usedByRecipes.length > 0 || hasStockHistory}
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
