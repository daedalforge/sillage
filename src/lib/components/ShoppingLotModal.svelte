<script lang="ts">
  import { untrack } from "svelte";
  import { Package, Plus, Trash, X } from "@lucide/svelte";
  import { formatAmountInput, formatMoney, parseAmount } from "../domain";
  import {
    baseUnitOf,
    compareProductsByName,
    isRecipeCategory,
    lotBaseQuantity,
    lotBaseUnit,
    lotPortionQuantity,
    lotPricePerBase,
    pluralizeUnitName,
    purchaseStock,
    quantityLabel,
    referencePriceScale,
    wasteStockLot,
  } from "../shopping";
  import { compatibleUnitChoices } from "../units";
  import {
    app,
    closeModal,
    openModal,
    requestConfirm,
    showToast,
    updateShopping,
  } from "../store.svelte";
  import type { NutritionEntry, ShoppingLot, ShoppingState } from "../types";
  import BaseModal from "./BaseModal.svelte";
  import NutritionPicker from "./NutritionPicker.svelte";

  let {
    lotId,
    presetProductId,
  }: { lotId?: number; presetProductId?: number } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const lot = $derived(lotId ? shopping.lots.find((item) => item.id === lotId) : undefined);
  const editing = $derived(Boolean(lot));
  const products = $derived(shopping.products.slice().sort(compareProductsByName));
  const defaultProduct = $derived(lot?.productId ?? presetProductId ?? products[0]?.id ?? 0);

  function roundInputPrice(value: number): number {
    return Math.round(value * 1e6) / 1e6;
  }

  function initialLotReferenceQuantity(state: ShoppingState, target: ShoppingLot): number {
    const current = lotBaseQuantity(target);
    if (current > 0) return current;
    const purchaseEvent = state.stockEvents.find(
      (event) =>
        event.kind === "purchase" &&
        !event.reversed &&
        event.items.some((item) => item.lotId === target.id && item.delta > 0)
    );
    const delta = purchaseEvent?.items.find((item) => item.lotId === target.id)?.delta ?? 0;
    return delta > 0 ? delta * (target.netQuantity > 0 ? target.netQuantity : 1) : 0;
  }

  function unitOptionLabel(choice: string): string {
    if (choice === "pièce") return "pièce (unité)";
    return choice;
  }

  const initial = untrack(() => {
    const initialUnit = lot ? lotBaseUnit(lot) : baseUnitOf(shopping, defaultProduct);
    const scale = referencePriceScale(initialUnit);
    const initialQty = lot ? formatAmountInput(lotBaseQuantity(lot)) : "1";
    const initialPrice = lot
      ? formatAmountInput(roundInputPrice(lotPricePerBase(lot) * scale.factor))
      : "";
    const pQty = lot ? lotPortionQuantity(lot) : null;
    const refQty = lot ? initialLotReferenceQuantity(shopping, lot) : 0;
    const initialPortions =
      pQty !== null && refQty > 0
        ? formatAmountInput(Math.round((refQty / pQty) * 1000) / 1000)
        : "";
    return {
      productId: defaultProduct,
      store: lot?.store ?? "",
      brand: lot?.brand ?? "",
      unit: initialUnit,
      quantity: initialQty,
      referencePrice: initialPrice,
      portions: initialPortions,
      purchaseDate: lot?.purchaseDate ?? data.today,
      expiryDate: lot?.expiryDate ?? "",
      nutritionId: lot?.nutritionId ?? null,
      selectedNutrition:
        lot?.nutritionId != null
          ? data.nutrition.find((entry) => entry.id === lot.nutritionId)
          : undefined,
    };
  });

  let productId = $state(initial.productId);
  let store = $state(initial.store);
  let brand = $state(initial.brand);
  let unit = $state(initial.unit);
  let quantity = $state(initial.quantity);
  let referencePrice = $state(initial.referencePrice);
  let portions = $state(initial.portions);
  let purchaseDate = $state(initial.purchaseDate);
  let expiryDate = $state(initial.expiryDate);
  let nutritionId = $state<number | null>(initial.nutritionId);
  let selectedNutrition = $state<NutritionEntry | undefined>(initial.selectedNutrition);
  let showNutritionOverride = $state(Boolean(initial.nutritionId));
  let error = $state("");

  const product = $derived(shopping.products.find((item) => item.id === productId));
  const productIsFood = $derived(
    product ? isRecipeCategory(shopping, product.category) : false
  );
  const selectedLotNutrition = $derived(
    selectedNutrition ??
      (nutritionId !== null
        ? data.nutrition.find((entry) => entry.id === nutritionId)
        : undefined)
  );
  const priceScale = $derived(referencePriceScale(unit));
  const parsedQuantity = $derived(parseAmount(quantity));
  const effectiveQuantity = $derived(
    editing && lot ? lotBaseQuantity(lot) : parsedQuantity
  );
  const parsedPrice = $derived(parseAmount(referencePrice));
  const pricePerUnit = $derived(
    parsedPrice !== null ? parsedPrice / priceScale.factor : null
  );
  const total = $derived(
    effectiveQuantity !== null && pricePerUnit !== null
      ? effectiveQuantity * pricePerUnit
      : 0
  );
  const parsedPortions = $derived(portions.trim() ? parseAmount(portions) : null);
  const canEditPortions = $derived(
    !editing || !lot || initialLotReferenceQuantity(shopping, lot) > 0
  );
  const portionSummary = $derived.by(() => {
    if (editing && lot && !canEditPortions) {
      const pQty = lotPortionQuantity(lot);
      if (pQty === null) return null;
      return {
        portionQty: pQty,
        portionCost: pricePerUnit !== null ? pQty * pricePerUnit : null,
      };
    }
    if (parsedPortions === null || parsedPortions <= 0) return null;
    const refQty =
      editing && lot
        ? initialLotReferenceQuantity(shopping, lot)
        : effectiveQuantity ?? 0;
    if (refQty <= 0) return null;
    const portionQty = refQty / parsedPortions;
    const portionCost = pricePerUnit !== null ? portionQty * pricePerUnit : null;
    return {
      portionQty,
      portionCost,
    };
  });
  const knownStores = $derived.by(() => {
    const stores = new Set(["E.Leclerc", "Carrefour Market", "Monoprix", "Biocoop"]);
    for (const item of shopping.lots) stores.add(item.store);
    return [...stores].sort((left, right) => left.localeCompare(right, "fr"));
  });
  const unitChoices = $derived.by(() => {
    const existingLot = shopping.lots.find((item) => item.productId === productId);
    if (existingLot) {
      return compatibleUnitChoices(lotBaseUnit(existingLot), product, unit);
    }
    for (const recipe of shopping.recipes) {
      const ingredient = recipe.ingredients.find((item) => item.productId === productId);
      if (ingredient && ingredient.unit.trim()) {
        return compatibleUnitChoices(ingredient.unit, product, unit);
      }
    }
    const units = new Set<string>(["g", "kg", "ml", "cl", "L", "pièce"]);
    if (unit) units.add(unit);
    return [...units].filter((entry) => entry.trim().length > 0);
  });

  function applyProductDefaults(): void {
    if (editing) return;
    unit = baseUnitOf(shopping, productId);
  }

  $effect(() => {
    if (editing) return;
    if (!productId && products.length > 0) {
      productId = products[0].id;
      applyProductDefaults();
      return;
    }
    if (productId && !unit) {
      applyProductDefaults();
    }
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!product) {
      error = "Choisissez un produit.";
      return;
    }
    if (!store.trim()) {
      error = "Indiquez l’enseigne du lot.";
      return;
    }
    if (!unit.trim()) {
      error = "Choisissez une unité.";
      return;
    }
    if (!editing && (parsedQuantity === null || parsedQuantity <= 0)) {
      error = "La quantité d’un nouveau lot doit être supérieure à 0.";
      return;
    }
    if (parsedPrice === null || parsedPrice < 0) {
      error = "Le prix doit être un nombre positif.";
      return;
    }
    if (portions.trim() && (parsedPortions === null || parsedPortions <= 0)) {
      error = "Le nombre de portions doit être supérieur à 0.";
      return;
    }
    if (!purchaseDate) {
      error = "La date d’achat est obligatoire.";
      return;
    }

    if (editing) {
      const ok = await updateShopping((next) => {
        const target = next.lots.find((item) => item.id === lotId);
        if (target) {
          target.store = store.trim();
          target.brand = brand.trim();
          const content = target.netQuantity > 0 ? target.netQuantity : 1;
          target.unitPrice = (parsedPrice / priceScale.factor) * content;
          if (canEditPortions) {
            if (!portions.trim()) {
              target.portionQuantity = null;
            } else if (parsedPortions !== null && parsedPortions > 0) {
              const refQty = initialLotReferenceQuantity(next, target);
              if (refQty > 0) {
                target.portionQuantity = Math.round((refQty / parsedPortions) * 1e9) / 1e9;
              }
            }
          }
          target.purchaseDate = purchaseDate;
          target.expiryDate = expiryDate || null;
          target.nutritionId = productIsFood ? nutritionId ?? null : null;
        }
      });
      if (!ok) return;
      showToast("Lot modifié.");
      closeModal();
      return;
    }

    let failure = "";
    const ok = await updateShopping((next) => {
      const cleanUnit = unit.trim();
      const result = purchaseStock(next, {
        productId: product.id,
        store: store.trim(),
        brand: brand.trim(),
        unit: cleanUnit,
        unitPlural: pluralizeUnitName(cleanUnit),
        netQuantity: 1,
        netUnit: cleanUnit,
        quantity: parsedQuantity!,
        unitPrice: parsedPrice / priceScale.factor,
        portions: parsedPortions,
        purchaseDate,
        expiryDate: expiryDate || null,
      });
      if (!result.ok) {
        failure = result.error ?? "L’achat n’a pas pu être enregistré.";
        return;
      }
      if (productIsFood && nutritionId !== null) {
        const createdLot = next.lots[next.lots.length - 1];
        if (createdLot) createdLot.nutritionId = nutritionId;
      }
    });
    if (!ok) return;
    if (failure) {
      error = failure;
      return;
    }
    showToast("Achat enregistré.");
    closeModal();
  }

  async function waste(): Promise<void> {
    if (!lot) return;
    if (
      !(await requestConfirm({
        title: `Jeter le lot de ${product?.name ?? "ce produit"} ?`,
        message: `Tout le stock restant acheté chez ${lot.store} sera sorti et tracé dans le journal.`,
        confirmLabel: "Jeter le lot",
        tone: "danger",
      }))
    ) {
      return;
    }
    let failure = "";
    const ok = await updateShopping((next) => {
      const result = wasteStockLot(next, lot.id, { date: app.data!.today });
      if (!result.ok) failure = result.error ?? "Le lot n’a pas pu être jeté.";
    });
    if (!ok) return;
    if (failure) {
      error = failure;
      return;
    }
    showToast("Lot jeté.");
    closeModal();
  }
</script>

<BaseModal labelId="shopping-lot-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Stock</p>
        <h2 id="shopping-lot-modal-title">{editing ? "Modifier le lot" : "Ajouter un achat"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if products.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><Package size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun produit pour l’instant</strong>
        <span>Ajoutez un produit avant d’enregistrer un lot et son prix.</span>
        <button class="btn btn--primary btn--sm" type="button" onclick={() => openModal({ type: "shopping-product" })}>
          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter un produit
        </button>
      </div>
    {:else}
      <label class="field">
        <span>Produit</span>
        <select bind:value={productId} disabled={editing} onchange={applyProductDefaults}>
          {#each products as item (item.id)}
            <option value={item.id}>{item.name}</option>
          {/each}
        </select>
      </label>

      <div class="form-grid">
        <label class="field">
          <span>Enseigne</span>
          <input
            type="text"
            required
            list="shopping-store-options"
            placeholder="Ex. E.Leclerc"
            bind:value={store}
          />
          <datalist id="shopping-store-options">
            {#each knownStores as item (item)}
              <option value={item}></option>
            {/each}
          </datalist>
        </label>
        <label class="field">
          <span>Marque <em>facultatif</em></span>
          <input
            type="text"
            maxlength="60"
            placeholder="Ex. Barilla"
            bind:value={brand}
          />
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>Date d’achat</span>
          <input type="date" required bind:value={purchaseDate} />
        </label>
        <label class="field">
          <span>Date de péremption <em>facultatif</em></span>
          <input type="date" bind:value={expiryDate} />
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>Quantité</span>
          <input
            type="text"
            inputmode="decimal"
            required
            placeholder="Ex. 500"
            bind:value={quantity}
            aria-label="Quantité du lot"
            readonly={editing}
          />
        </label>
        <label class="field">
          <span>Unité</span>
          <select bind:value={unit} disabled={editing} aria-label="Unité du lot">
            {#each unitChoices as choice (choice)}
              <option value={choice}>{unitOptionLabel(choice)}</option>
            {/each}
          </select>
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>{priceScale.fieldLabel}</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              required
              placeholder="0,00"
              bind:value={referencePrice}
              aria-label={priceScale.fieldLabel}
            />
            <span>€ / {priceScale.label}</span>
          </span>
        </label>
        <label class="field">
          <span>Portions <em>facultatif</em></span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              placeholder="Ex. 4"
              bind:value={portions}
              aria-label="Nombre de portions dans ce lot"
              disabled={!canEditPortions}
            />
            <span>portions</span>
          </span>
        </label>
      </div>

      {#if editing}
        <p class="form-help">
          La quantité ne se modifie pas ici : elle change uniquement par un événement
          de stock (achat, repas, consommation, perte, inventaire ou mise à zéro).
        </p>
      {:else}
        <p class="form-help">
          Saisissez directement votre quantité, l’unité et le prix au kilo, au litre
          ou à l’unité : le total du lot est calculé automatiquement.
        </p>
      {/if}

      <div class="shop-lot-total">
        <div>
          <span>Total du lot</span>
          {#if portionSummary}
            <small style="display:block;opacity:0.8">
              1 portion = {quantityLabel(unit || "unité", portionSummary.portionQty)}{#if portionSummary.portionCost !== null}
                {" "}· {formatMoney(portionSummary.portionCost, 2)} / portion
              {/if}
            </small>
          {/if}
        </div>
        <strong>{formatMoney(total, 2)}</strong>
      </div>

      {#if productIsFood}
        <details class="nutrition-lot-details" bind:open={showNutritionOverride}>
          <summary>
            Valeurs nutritionnelles spécifiques à ce lot <em>facultatif</em>
            {#if selectedLotNutrition}
              <span class="shop-pill shop-pill--ok">Associée</span>
            {/if}
          </summary>
          <p class="form-help">
            Utile si cette marque ou gamme diffère du produit générique (ex. steak haché
            5 % vs 15 %, yaourt grec, marque OpenFoodFacts). Sinon la fiche du produit
            s’applique automatiquement.
          </p>
          <NutritionPicker
            selected={selectedLotNutrition}
            defaultQuery={[product?.name ?? "", brand.trim()].filter(Boolean).join(" ")}
            context="lot"
            onSelect={(entry) => {
              nutritionId = entry.id;
              selectedNutrition = entry;
            }}
            onClear={() => {
              nutritionId = null;
              selectedNutrition = undefined;
            }}
          />
        </details>
      {/if}

      {#if error}
        <p class="form-error">{error}</p>
      {/if}

      <div class="dialog-actions">
        {#if editing && lot && lot.quantity > 0}
          <button class="btn btn--danger" type="button" disabled={app.saving} onclick={() => void waste()}>
            <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Jeter le lot
          </button>
        {/if}
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        <button class="btn btn--primary" type="submit" disabled={app.saving}>
          {editing ? "Enregistrer" : "Ajouter l’achat"}
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
