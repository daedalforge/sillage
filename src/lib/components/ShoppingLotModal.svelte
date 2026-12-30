<script lang="ts">
  import { untrack } from "svelte";
  import { Package, Plus, Trash, X } from "@lucide/svelte";
  import { formatAmountInput, formatMoney, formatNumber, parseAmount } from "../domain";
  import {
    baseUnitOf,
    isRecipeCategory,
    pluralUnit,
    pluralizeUnitName,
    purchaseStock,
    wasteStockLot,
  } from "../shopping";
  import { compatibleUnitChoices } from "../units";
  import { app, closeModal, openModal, requestConfirm, showToast, updateShopping } from "../store.svelte";
  import type { NutritionEntry } from "../types";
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
  const defaultProduct = $derived(lot?.productId ?? presetProductId ?? shopping.products[0]?.id ?? 0);

  const initial = untrack(() => ({
    productId: defaultProduct,
    store: lot?.store ?? "",
    brand: lot?.brand ?? "",
    unit: lot?.unit ?? "",
    netQuantity: lot ? formatNumber(lot.netQuantity, 2) : "1",
    netUnit: lot?.netUnit ?? "",
    quantity: lot ? formatNumber(lot.quantity, 2) : "1",
    unitPrice: lot ? formatAmountInput(lot.unitPrice) : "",
    purchaseDate: lot?.purchaseDate ?? data.today,
    expiryDate: lot?.expiryDate ?? "",
    nutritionId: lot?.nutritionId ?? null,
    selectedNutrition:
      lot?.nutritionId != null
        ? data.nutrition.find((entry) => entry.id === lot.nutritionId)
        : undefined,
  }));

  let productId = $state(initial.productId);
  let store = $state(initial.store);
  let brand = $state(initial.brand);
  let unit = $state(initial.unit);
  let netQuantity = $state(initial.netQuantity);
  let netUnit = $state(initial.netUnit);
  let quantity = $state(initial.quantity);
  let unitPrice = $state(initial.unitPrice);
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
  const parsedQuantity = $derived(parseAmount(quantity));
  const parsedPrice = $derived(parseAmount(unitPrice));
  const parsedNetQuantity = $derived(parseAmount(netQuantity));
  const unitPlural = $derived(pluralizeUnitName(unit));
  const total = $derived(
    parsedQuantity !== null && parsedPrice !== null ? parsedQuantity * parsedPrice : 0
  );
  const knownStores = $derived.by(() => {
    const stores = new Set(["E.Leclerc", "Carrefour Market", "Monoprix", "Biocoop"]);
    for (const item of shopping.lots) stores.add(item.store);
    return [...stores].sort((left, right) => left.localeCompare(right, "fr"));
  });
  const unitChoices = $derived.by(() => {
    const units = new Set<string>([
      "paquet",
      "boîte",
      "sachet",
      "bouteille",
      "pot",
      "flacon",
      "tube",
      "pièce",
    ]);
    for (const item of shopping.lots) units.add(item.unit);
    if (unit) units.add(unit);
    return [...units].filter((entry) => entry.trim().length > 0);
  });
  const netUnitChoices = $derived.by(() => {
    const existingLot = shopping.lots.find((item) => item.productId === productId);
    if (existingLot) {
      return compatibleUnitChoices(existingLot.netUnit, product, netUnit);
    }
    const units = new Set<string>(["g", "kg", "ml", "cl", "L", "pièce"]);
    if (netUnit) units.add(netUnit);
    return [...units].filter((entry) => entry.trim().length > 0);
  });

  function applyProductDefaults(): void {
    if (editing) return;
    const existing = shopping.lots.find((item) => item.productId === productId);
    if (existing) {
      unit = existing.unit;
      netQuantity = formatNumber(existing.netQuantity, 2);
      netUnit = existing.netUnit;
      return;
    }
    const base = baseUnitOf(shopping, productId);
    unit = base;
    netQuantity = "1";
    netUnit = base;
  }

  $effect(() => {
    if (editing) return;
    if (!productId) return;
    if (unit || netUnit) return;
    applyProductDefaults();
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
      error = "Indiquez le conditionnement acheté (paquet, boîte…).";
      return;
    }
    if (parsedNetQuantity === null || parsedNetQuantity <= 0) {
      error = "La contenance d’un conditionnement doit être un nombre positif.";
      return;
    }
    if (!netUnit.trim()) {
      error = "Indiquez l’unité de la contenance (g, ml, pièce…).";
      return;
    }
    if (!editing && (parsedQuantity === null || parsedQuantity < 0)) {
      error = "La quantité doit être un nombre positif.";
      return;
    }
    if (!editing && parsedQuantity === 0) {
      error = "La quantité d’un nouveau lot doit être supérieure à 0.";
      return;
    }
    if (parsedPrice === null || parsedPrice < 0) {
      error = "Le prix unitaire doit être un nombre positif.";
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
          target.unit = unit.trim();
          target.unitPlural = pluralizeUnitName(unit);
          target.netQuantity = parsedNetQuantity;
          target.netUnit = netUnit.trim();
          target.unitPrice = parsedPrice;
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
      const result = purchaseStock(next, {
        productId: product.id,
        store: store.trim(),
        brand: brand.trim(),
        unit: unit.trim(),
        unitPlural: pluralizeUnitName(unit),
        netQuantity: parsedNetQuantity,
        netUnit: netUnit.trim(),
        quantity: parsedQuantity!,
        unitPrice: parsedPrice,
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

    {#if shopping.products.length === 0}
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
          {#each shopping.products as item (item.id)}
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
          <span>Conditionnement</span>
          <input
            type="text"
            required
            list="shopping-lot-units"
            placeholder="Ex. paquet, boîte, sachet"
            aria-label="Conditionnement du lot"
            bind:value={unit}
          />
          <datalist id="shopping-lot-units">
            {#each unitChoices as item (item)}
              <option value={item}></option>
            {/each}
          </datalist>
        </label>
        <label class="field">
          <span>Quantité</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              required
              bind:value={quantity}
              aria-label="Quantité du lot"
              readonly={editing}
            />
            <span>{pluralUnit(unit || "unité", parsedQuantity ?? 0, unitPlural)}</span>
          </span>
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>Contenance d’un conditionnement</span>
          <input
            type="text"
            inputmode="decimal"
            required
            placeholder="Ex. 500"
            aria-label="Contenance d’un conditionnement"
            bind:value={netQuantity}
          />
        </label>
        <label class="field">
          <span>Unité de contenance</span>
          <select bind:value={netUnit} aria-label="Unité de contenance du lot">
            {#each netUnitChoices as choice (choice)}
              <option value={choice}>{choice}</option>
            {/each}
          </select>
        </label>
      </div>

      <label class="field">
        <span>Prix du conditionnement</span>
        <span class="input-suffix">
          <input
            type="text"
            inputmode="decimal"
            required
            placeholder="0,00"
            bind:value={unitPrice}
            aria-label="Prix du conditionnement du lot"
          />
          <span>€ / {unit || "unité"}</span>
        </span>
      </label>

      {#if editing}
        <p class="form-help">
          La quantité ne se modifie pas ici : elle change uniquement par un événement
          de stock (achat, repas, consommation, perte, inventaire ou mise à zéro).
        </p>
      {:else}
        <p class="form-help">
          Cet ajout crée un événement d’achat dans le journal du stock. Pour un
          réapprovisionnement complet, validez plutôt un bon de commande.
        </p>
      {/if}

      <div class="shop-lot-total">
        <span>Total du lot</span>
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
