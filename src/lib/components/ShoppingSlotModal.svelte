<script lang="ts">
  import { untrack } from "svelte";
  import { Apple, ChefHat, Copy, Flame, Plus, Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import { formatMoney, formatNumber, parseAmount } from "../domain";
  import {
    COOKING_METHODS,
    activeLotNutritionId,
    cookingMethodShortLabel,
    defaultYieldFactor,
    foodStateLabel,
    pickBestVariantForMethod,
    productMacros,
    recipeNutrition,
  } from "../nutrition";
  import {
    baseUnitOf,
    mealLabelOf,
    menuPeopleOf,
    menuPersonById,
    menuProducts,
    menuRecipes,
    menuSlotFor,
    normalizePersonId,
    quantityLabel,
    recipeCostPerPortion,
    slotHasContent,
    slotItems,
    slotLabel,
    slotPersonId,
    weekDaysFor,
  } from "../shopping";
  import { compatibleUnitChoices } from "../units";
  import { app, closeModal, openModal, updateShopping } from "../store.svelte";
  import type {
    CookingMethod,
    MenuMeal,
    MenuSlotItem,
    NutritionEntry,
    WeightBasis,
  } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    weekStart,
    dayIndex,
    meal,
    personId,
  }: { weekStart: string; dayIndex: number; meal: MenuMeal; personId?: string } = $props();

  interface SlotItemDraft {
    id: number;
    kind: "recipe" | "product";
    recipeId: number | null;
    plannedPortions: string;
    productId: number | null;
    quantity: string;
    unit: string;
    cookingMethod: CookingMethod | "";
    weightBasis: WeightBasis;
    yieldFactor: string;
    nutritionId: number | null;
  }

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const activePersonId = $derived(normalizePersonId(personId));
  const people = $derived(menuPeopleOf(shopping));
  const activePerson = $derived(menuPersonById(shopping, activePersonId));
  const otherPeople = $derived(people.filter((person) => person.id !== activePersonId));
  const day = $derived(weekDaysFor(weekStart)[dayIndex]);
  const current = $derived(menuSlotFor(shopping, weekStart, dayIndex, meal, activePersonId));
  const recipes = $derived(menuRecipes(shopping));
  const products = $derived(menuProducts(shopping));
  const mealLabel = $derived(mealLabelOf(meal));
  const importableSources = $derived(
    otherPeople.flatMap((other) => {
      const otherSlot = menuSlotFor(shopping, weekStart, dayIndex, meal, other.id);
      return otherSlot && slotHasContent(shopping, otherSlot)
        ? [{ person: other, slot: otherSlot }]
        : [];
    })
  );

  let idSeed = 100;
  let variantsByEntryId = $state<Record<number, NutritionEntry[]>>({});
  let loadedVariantEntries = $state<NutritionEntry[]>([]);

  const allNutritionEntries = $derived.by(() => {
    const map = new Map<number, NutritionEntry>();
    for (const entry of data.nutrition) map.set(entry.id, entry);
    for (const entry of loadedVariantEntries) map.set(entry.id, entry);
    return [...map.values()];
  });

  function toDraft(item: MenuSlotItem): SlotItemDraft {
    idSeed = Math.max(idSeed, item.id + 1);
    return {
      id: item.id,
      kind: item.kind,
      recipeId: item.recipeId ?? null,
      plannedPortions: formatNumber(item.plannedPortions ?? 1, 2),
      productId: item.productId ?? null,
      quantity: formatNumber(item.quantity ?? 1, 2),
      unit: item.unit ?? "",
      cookingMethod: item.cookingMethod ?? "",
      weightBasis: item.weightBasis ?? "raw",
      yieldFactor: item.yieldFactor != null ? formatNumber(item.yieldFactor, 2) : "",
      nutritionId: item.nutritionId ?? null,
    };
  }

  const initialItems = untrack(() =>
    current ? slotItems(shopping, current).map(toDraft) : []
  );

  let items = $state<SlotItemDraft[]>(initialItems);
  let pickerTab = $state<"recipe" | "product">("recipe");
  let alsoApplyTo = $state<Record<string, boolean>>({});

  function importFromPerson(sourcePersonId: string): void {
    const sourceSlot = menuSlotFor(shopping, weekStart, dayIndex, meal, sourcePersonId);
    if (!sourceSlot) return;
    error = "";
    items = slotItems(shopping, sourceSlot).map(toDraft);
  }

  // Formulaire rapide d'ajout d'un produit direct
  let directProductId = $state<number>(untrack(() => products[0]?.id ?? 0));
  let directQuantity = $state("1");
  let directUnit = $state(
    untrack(() => (products[0] ? baseUnitOf(shopping, products[0].id) : "g"))
  );
  let directCooking = $state<CookingMethod | "">("");
  let directWeightBasis = $state<WeightBasis>("raw");
  let directYield = $state("");
  let directNutritionId = $state<number | null>(null);
  let error = $state("");

  const directProduct = $derived(
    products.find((item) => item.id === directProductId)
  );
  const directUnitChoices = $derived(
    directProduct
      ? compatibleUnitChoices(
          baseUnitOf(shopping, directProduct.id),
          directProduct,
          directUnit
        )
      : ["g", "ml", "pièce"]
  );
  const directVariants = $derived(
    directProduct?.nutritionId
      ? variantsByEntryId[directProduct.nutritionId] ?? []
      : []
  );

  async function ensureVariants(productId: number): Promise<NutritionEntry[]> {
    const product = products.find((item) => item.id === productId);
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

  function onDirectProductChange(): void {
    if (!directProduct) return;
    directUnit = baseUnitOf(shopping, directProduct.id);
    directCooking = "";
    directWeightBasis = "raw";
    directYield = "";
    directNutritionId = null;
    void ensureVariants(directProduct.id);
  }

  async function onDirectCookingChange(): Promise<void> {
    if (!directProduct) return;
    if (!directCooking || directCooking === "raw") {
      directYield = "";
      directNutritionId = null;
      return;
    }
    const baseEntry = directProduct.nutritionId
      ? allNutritionEntries.find((e) => e.id === directProduct.nutritionId)
      : undefined;
    directYield = formatNumber(
      defaultYieldFactor(directCooking, directProduct, baseEntry),
      2
    );
    const list = await ensureVariants(directProduct.id);
    const matched = pickBestVariantForMethod(list, directCooking);
    directNutritionId = matched ? matched.id : null;
  }

  function addRecipeItem(recipeId: number): void {
    error = "";
    idSeed += 1;
    items = [
      ...items,
      {
        id: idSeed,
        kind: "recipe",
        recipeId,
        plannedPortions: "1",
        productId: null,
        quantity: "1",
        unit: "",
        cookingMethod: "",
        weightBasis: "raw",
        yieldFactor: "",
        nutritionId: null,
      },
    ];
  }

  function addDirectProductItem(): void {
    error = "";
    if (!directProduct) {
      error = "Choisissez un produit.";
      return;
    }
    const qty = parseAmount(directQuantity);
    if (qty === null || qty <= 0) {
      error = "Saisissez une quantité positive.";
      return;
    }
    const unit = directUnit.trim() || baseUnitOf(shopping, directProduct.id);
    idSeed += 1;
    items = [
      ...items,
      {
        id: idSeed,
        kind: "product",
        recipeId: null,
        plannedPortions: "1",
        productId: directProduct.id,
        quantity: formatNumber(qty, 2),
        unit,
        cookingMethod: directCooking,
        weightBasis: directWeightBasis,
        yieldFactor: directYield,
        nutritionId: directNutritionId,
      },
    ];
    directCooking = "";
    directWeightBasis = "raw";
    directYield = "";
    directNutritionId = null;
  }

  function removeItem(id: number): void {
    items = items.filter((item) => item.id !== id);
  }

  function itemSummaryKcal(item: SlotItemDraft): number | null {
    if (item.kind === "recipe" && item.recipeId) {
      const recipe = shopping.recipes.find((r) => r.id === item.recipeId);
      if (!recipe) return null;
      const nut = recipeNutrition(
        recipe,
        shopping.products,
        allNutritionEntries,
        shopping.lots
      );
      const portions = parseAmount(item.plannedPortions) ?? 1;
      return nut.perPortion ? nut.perPortion.energyKcal * portions : null;
    }
    if (item.kind === "product" && item.productId) {
      const product = shopping.products.find((p) => p.id === item.productId);
      const qty = parseAmount(item.quantity);
      if (!product || qty === null || qty <= 0) return null;
      const lotNut = activeLotNutritionId(shopping.lots, product.id);
      const chosenId = item.nutritionId ?? lotNut ?? product.nutritionId ?? null;
      const entry =
        chosenId !== null
          ? allNutritionEntries.find((e) => e.id === chosenId)
          : undefined;
      const parsedYield = item.yieldFactor.trim()
        ? parseAmount(item.yieldFactor)
        : null;
      const res = productMacros(entry, qty, item.unit, {
        product,
        cookingMethod: item.cookingMethod || null,
        weightBasis: item.weightBasis,
        yieldFactor: parsedYield && parsedYield > 0 ? parsedYield : null,
      });
      return res ? res.macros.energyKcal : null;
    }
    return null;
  }

  const totalPreviewKcal = $derived.by(() => {
    let total = 0;
    let hasAny = false;
    for (const item of items) {
      const kcal = itemSummaryKcal(item);
      if (kcal !== null) {
        total += kcal;
        hasAny = true;
      }
    }
    return hasAny ? total : null;
  });

  async function saveSlot(): Promise<void> {
    error = "";
    if (items.length === 0) {
      await removeSlot();
      return;
    }

    const normalized: MenuSlotItem[] = [];
    let nextItemId = 1;
    for (const draft of items) {
      if (draft.kind === "recipe") {
        if (!draft.recipeId) continue;
        const portions = parseAmount(draft.plannedPortions);
        if (portions === null || portions <= 0) {
          error = "Chaque recette doit avoir un nombre de portions positif.";
          return;
        }
        normalized.push({
          id: nextItemId++,
          kind: "recipe",
          recipeId: draft.recipeId,
          plannedPortions: portions,
          consumedPortions: null,
        });
      } else {
        if (!draft.productId) continue;
        const qty = parseAmount(draft.quantity);
        if (qty === null || qty <= 0) {
          error = "Chaque produit doit avoir une quantité positive.";
          return;
        }
        const parsedYield = draft.yieldFactor.trim()
          ? parseAmount(draft.yieldFactor)
          : null;
        if (draft.yieldFactor.trim() && (parsedYield === null || parsedYield <= 0 || parsedYield > 10)) {
          error = "Le facteur de rendement doit être compris entre 0 et 10.";
          return;
        }
        normalized.push({
          id: nextItemId++,
          kind: "product",
          productId: draft.productId,
          quantity: qty,
          unit: draft.unit.trim() || baseUnitOf(shopping, draft.productId),
          cookingMethod: draft.cookingMethod || null,
          weightBasis: draft.weightBasis === "cooked" ? "cooked" : null,
          yieldFactor: parsedYield,
          nutritionId: draft.nutritionId,
        });
      }
    }

    const firstRecipe = normalized.find((item) => item.kind === "recipe");
    const targetPersonIds = [
      activePersonId,
      ...otherPeople
        .filter((other) => {
          if (!alsoApplyTo[other.id]) return false;
          const otherSlot = menuSlotFor(shopping, weekStart, dayIndex, meal, other.id);
          return !otherSlot || otherSlot.status !== "done";
        })
        .map((other) => other.id),
    ];

    const ok = await updateShopping(
      (next) => {
        for (const targetId of targetPersonIds) {
          const clonedItems = normalized.map((item) => ({ ...item }));
          const existing = next.menuSlots.find(
            (slot) =>
              slot.weekStart === weekStart &&
              slot.dayIndex === dayIndex &&
              slot.meal === meal &&
              slotPersonId(slot) === targetId
          );
          if (existing) {
            if (existing.status === "done") continue;
            existing.personId = targetId;
            existing.items = clonedItems;
            existing.recipeId = firstRecipe?.recipeId ?? 0;
            existing.plannedPortions = firstRecipe?.plannedPortions ?? null;
            existing.status = "planned";
            existing.consumedAt = null;
            existing.portions = null;
          } else {
            next.menuSlots.push({
              weekStart,
              dayIndex,
              meal,
              personId: targetId,
              recipeId: firstRecipe?.recipeId ?? 0,
              plannedPortions: firstRecipe?.plannedPortions ?? null,
              items: clonedItems,
              status: "planned",
              consumedAt: null,
              portions: null,
            });
          }
        }
      },
      targetPersonIds.length > 1
        ? `Repas enregistré pour ${targetPersonIds.length} personnes.`
        : "Repas enregistré."
    );
    if (ok) closeModal();
  }

  async function removeSlot(): Promise<void> {
    const ok = await updateShopping(
      (next) => {
        next.menuSlots = next.menuSlots.filter(
          (slot) =>
            !(
              slot.weekStart === weekStart &&
              slot.dayIndex === dayIndex &&
              slot.meal === meal &&
              slotPersonId(slot) === activePersonId
            )
        );
      },
      "Repas retiré du menu."
    );
    if (ok) closeModal();
  }
</script>

<BaseModal labelId="shopping-slot-title" wide>
  <div class="modal-form">
    <header class="dialog-head">
      <div>
        <p class="eyebrow">
          {day?.label} {day?.shortDate} · {mealLabel}
          {#if people.length > 1 && activePerson}
            ·
            <span class="shop-person-inline-badge">
              <i class="shop-cat-dot" style={`--cat:${activePerson.color}`}></i>{activePerson.name}
            </span>
          {/if}
        </p>
        <h2 id="shopping-slot-title">Composer le repas</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if importableSources.length > 0}
      <div class="shop-slot-import-bar">
        <span class="shop-cell-muted">Reprendre un repas existant sur ce créneau :</span>
        <div class="shop-slot-import-actions">
          {#each importableSources as source (source.person.id)}
            <button
              class="btn btn--soft btn--sm"
              type="button"
              title={slotLabel(shopping, source.slot)}
              onclick={() => importFromPerson(source.person.id)}
            >
              <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
              <i class="shop-cat-dot" style={`--cat:${source.person.color}`}></i>
              {source.person.name} ({slotLabel(shopping, source.slot)})
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#if items.length > 0}
      <div class="shop-slot-composition">
        <div class="shop-slot-composition-head">
          <span class="eyebrow">Au menu de ce créneau ({items.length})</span>
          {#if totalPreviewKcal !== null}
            <span class="shop-pill shop-pill--muted">
              {formatNumber(totalPreviewKcal, 0)} kcal
            </span>
          {/if}
        </div>
        <ul class="shop-slot-item-list">
          {#each items as item (item.id)}
            {const recipe = $derived(
              item.kind === "recipe" && item.recipeId
                ? shopping.recipes.find((r) => r.id === item.recipeId)
                : undefined
            )}
            {const product = $derived(
              item.kind === "product" && item.productId
                ? shopping.products.find((p) => p.id === item.productId)
                : undefined
            )}
            {const kcal = $derived(itemSummaryKcal(item))}
            <li class="shop-slot-item-row">
              <div class="shop-slot-item-main">
                {#if item.kind === "recipe" && recipe}
                  <strong>{recipe.name}</strong>
                  <small>
                    Recette ({recipe.servings} parts)
                    {#if kcal !== null} · {formatNumber(kcal, 0)} kcal{/if}
                  </small>
                {:else if item.kind === "product" && product}
                  <strong>
                    {product.name}
                    {#if cookingMethodShortLabel(item.cookingMethod || null)}
                      <span class="shop-pill shop-pill--muted">
                        {cookingMethodShortLabel(item.cookingMethod || null)}
                      </span>
                    {/if}
                  </strong>
                  <small>
                    {quantityLabel(item.unit, parseAmount(item.quantity) ?? 0)}
                    {#if item.weightBasis === "cooked"} (pesé cuit){/if}
                    {#if kcal !== null} · {formatNumber(kcal, 0)} kcal{/if}
                  </small>
                {/if}
              </div>
              <div class="shop-slot-item-controls">
                {#if item.kind === "recipe" && recipe}
                  <span class="input-suffix shop-slot-portion-input">
                    <input
                      type="text"
                      inputmode="decimal"
                      aria-label={`Portions prévues pour ${recipe.name}`}
                      bind:value={item.plannedPortions}
                    />
                    <span>part{Number(item.plannedPortions) > 1 ? "s" : ""}</span>
                  </span>
                {:else if item.kind === "product" && product}
                  <span class="input-suffix shop-slot-portion-input">
                    <input
                      type="text"
                      inputmode="decimal"
                      aria-label={`Quantité de ${product.name}`}
                      bind:value={item.quantity}
                    />
                    <span>{item.unit}</span>
                  </span>
                {/if}
                <button
                  class="icon-button icon-button--tiny"
                  type="button"
                  aria-label="Retirer cet élément"
                  onclick={() => removeItem(item.id)}
                >
                  <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <div class="shop-slot-picker-tabs" role="tablist" aria-label="Type d’élément à ajouter">
      <button
        class={["btn btn--sm", pickerTab === "recipe" ? "btn--dark" : "btn--soft"]}
        type="button"
        role="tab"
        aria-selected={pickerTab === "recipe"}
        onclick={() => (pickerTab = "recipe")}
      >
        <ChefHat size={14} strokeWidth={1.8} aria-hidden="true" />Recettes ({recipes.length})
      </button>
      <button
        class={["btn btn--sm", pickerTab === "product" ? "btn--dark" : "btn--soft"]}
        type="button"
        role="tab"
        aria-selected={pickerTab === "product"}
        onclick={() => {
          pickerTab = "product";
          if (directProduct) void ensureVariants(directProduct.id);
        }}
      >
        <Apple size={14} strokeWidth={1.8} aria-hidden="true" />Produit direct ({products.length})
      </button>
    </div>

    {#if pickerTab === "recipe"}
      {#if recipes.length === 0}
        <div class="empty-state">
          <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>
            {shopping.recipes.length === 0
              ? "Aucune recette"
              : "Aucune recette autorisée dans les menus"}
          </strong>
          <span>Créez une recette ou ajoutez directement un produit alimentaire.</span>
          <button
            class="btn btn--primary btn--sm"
            type="button"
            onclick={() => openModal({ type: "shopping-recipe" })}
          >
            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Créer une recette
          </button>
        </div>
      {:else}
        <div class="shop-slot-options">
          {#each recipes as recipe (recipe.id)}
            {const nut = $derived(
              recipeNutrition(recipe, shopping.products, allNutritionEntries, shopping.lots)
            )}
            <button
              class="shop-recipe-option"
              type="button"
              disabled={app.saving}
              onclick={() => addRecipeItem(recipe.id)}
            >
              <span class="shop-recipe-option-icon">
                <ChefHat size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span class="shop-recipe-option-copy">
                <strong>{recipe.name}</strong>
                <small>
                  {recipe.kind === "dessert" ? "Dessert" : "Plat"} · {recipe.servings}
                  portion{recipe.servings > 1 ? "s" : ""}
                  {#if nut.perPortion}
                    · {formatNumber(nut.perPortion.energyKcal, 0)} kcal/part
                  {/if}
                </small>
              </span>
              <span class="shop-recipe-option-cost">
                {formatMoney(recipeCostPerPortion(shopping, recipe), 2)}
                <small>/ part</small>
              </span>
            </button>
          {/each}
        </div>
      {/if}
    {:else if products.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Apple size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun produit autorisé dans les menus</strong>
        <span>Ajoutez un produit alimentaire pour l’inclure directement dans un repas.</span>
      </div>
    {:else}
      <div class="shop-slot-direct-form">
        <p class="form-help">
          Idéal pour un aliment simple sans créer de recette : 2 œufs mollets, 1 yaourt
          nature, 1 pomme, 30 g d’amandes…
        </p>
        <div class="form-grid">
          <label class="field">
            <span>Produit</span>
            <select bind:value={directProductId} onchange={onDirectProductChange}>
              {#each products as product (product.id)}
                <option value={product.id}>{product.name}</option>
              {/each}
            </select>
          </label>
          <label class="field">
            <span>Quantité</span>
            <span class="input-suffix">
              <input
                type="text"
                inputmode="decimal"
                bind:value={directQuantity}
                aria-label="Quantité du produit direct"
              />
              <select bind:value={directUnit} aria-label="Unité du produit direct">
                {#each directUnitChoices as choice (choice)}
                  <option value={choice}>{choice}</option>
                {/each}
              </select>
            </span>
          </label>
        </div>

        <div class="shop-ingredient-cooking-grid">
          <label class="field">
            <span><Flame size={12} strokeWidth={1.8} aria-hidden="true" /> Cuisson <em>facultatif</em></span>
            <select bind:value={directCooking} onchange={() => void onDirectCookingChange()}>
              <option value="">Par défaut (tel qu’acheté)</option>
              {#each COOKING_METHODS as method (method.id)}
                <option value={method.id}>{method.label}</option>
              {/each}
            </select>
          </label>
          <label class="field">
            <span>Base de pesée</span>
            <select bind:value={directWeightBasis}>
              <option value="raw">Poids cru / acheté</option>
              <option value="cooked">Poids cuit</option>
            </select>
          </label>
          <label class="field">
            <span>Rendement cuit / cru</span>
            <input
              type="text"
              inputmode="decimal"
              placeholder="1,0"
              bind:value={directYield}
            />
          </label>
        </div>

        {#if directVariants.length > 0}
          <label class="field">
            <span>Fiche nutritionnelle cuite (CIQUAL)</span>
            <select
              value={directNutritionId === null ? "" : String(directNutritionId)}
              onchange={(event) => {
                const val = event.currentTarget.value;
                directNutritionId = val ? Number(val) : null;
              }}
            >
              <option value="">Fiche du produit par défaut</option>
              {#each directVariants as variant (variant.id)}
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

        <button class="btn btn--soft btn--sm" type="button" onclick={addDirectProductItem}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter au repas
        </button>
      </div>
    {/if}

    {#if otherPeople.length > 0 && items.length > 0}
      <div class="shop-slot-share-box">
        <span class="shop-slot-share-label">Planifier aussi ce repas pour :</span>
        <div class="shop-slot-share-list">
          {#each otherPeople as other (other.id)}
            {const otherSlot = $derived(
              menuSlotFor(shopping, weekStart, dayIndex, meal, other.id)
            )}
            {const locked = $derived(otherSlot?.status === "done")}
            <label class={["shop-check shop-check--sm", locked && "is-disabled"]}>
              <input
                type="checkbox"
                disabled={locked}
                bind:checked={alsoApplyTo[other.id]}
              />
              <i class="shop-cat-dot" style={`--cat:${other.color}`}></i>
              <span>
                {other.name}
                {#if locked}
                  <em>(déjà validé)</em>
                {:else if otherSlot && slotHasContent(shopping, otherSlot)}
                  <em>(remplacera son repas prévu)</em>
                {/if}
              </span>
            </label>
          {/each}
        </div>
      </div>
    {/if}

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if current}
        <button
          class="btn btn--soft"
          type="button"
          disabled={app.saving}
          onclick={() => void removeSlot()}
        >
          Vider ce créneau
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button
        class="btn btn--primary"
        type="button"
        disabled={app.saving}
        onclick={() => void saveSlot()}
      >
        Enregistrer le repas
      </button>
    </div>
  </div>
</BaseModal>
