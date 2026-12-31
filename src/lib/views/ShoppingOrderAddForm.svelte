<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import { formatDateShort, formatMoney, formatNumber } from "../domain";
  import { formatQuantity, pluralUnit, referencePriceScale, type ReferencePriceScale } from "../shopping";
  import { isDiscretePackUnit } from "../units";
  import type { ShoppingLot, ShoppingProduct } from "../types";

  let {
    choices,
    knownStores,
    isReturn = false,
    lots = [],
    lotId = $bindable(""),
    productId = $bindable(),
    store = $bindable(),
    quantity = $bindable(),
    price = $bindable(),
    unit = "",
    priceScale = { factor: 1, label: "unité", fieldLabel: "Prix unitaire" },
    suggestedPrice,
    error,
    saving,
    validating,
    onSubmit,
    onCancel,
  }: {
    choices: ShoppingProduct[];
    knownStores: string[];
    isReturn?: boolean;
    lots?: ShoppingLot[];
    lotId?: string;
    productId: string;
    store: string;
    quantity: string;
    price: string;
    unit?: string;
    priceScale?: ReferencePriceScale;
    suggestedPrice: number | null;
    error: string;
    saving: boolean;
    validating: boolean;
    onSubmit: () => void;
    onCancel: () => void;
  } = $props();

  const selectedLot = $derived(
    isReturn ? lots.find((lot) => String(lot.id) === lotId) ?? null : null
  );

  function lotOptionLabel(lot: ShoppingLot): string {
    const scale = !isDiscretePackUnit(lot.unit)
      ? referencePriceScale(lot.unit)
      : { factor: 1, label: lot.unit };
    const refPrice =
      scale.factor === 1
        ? lot.unitPrice
        : Math.round(lot.unitPrice * scale.factor * 1e9) / 1e9;
    const parts = [
      lot.store || "Enseigne inconnue",
      `${formatQuantity(lot.quantity)} ${pluralUnit(lot.unit, lot.quantity, lot.unitPlural)} dispo`,
      `${formatMoney(refPrice, 2)} / ${scale.label}`,
      `acheté le ${formatDateShort(lot.purchaseDate)}`,
    ];
    if (lot.expiryDate) parts.push(`DLC ${formatDateShort(lot.expiryDate)}`);
    return parts.join(" · ");
  }
</script>

<section class="panel shop-card shop-order-add-panel" aria-label="Ajouter une ligne au bon">
  <form
    class="shop-order-add"
    onsubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <label class="field shop-order-add-product">
      <span>Produit</span>
      <select bind:value={productId} disabled={saving || choices.length === 0}>
        {#each choices as product (product.id)}
          <option value={String(product.id)}>{product.name}</option>
        {/each}
      </select>
    </label>
    {#if isReturn}
      <label class="field shop-order-add-lot">
        <span>Lot à retourner{lots.length > 1 ? ` (${lots.length} disponibles)` : ""}</span>
        <select bind:value={lotId} disabled={saving || lots.length <= 1}>
          {#each lots as lot (lot.id)}
            <option value={String(lot.id)}>{lotOptionLabel(lot)}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>Enseigne</span>
        <input
          type="text"
          value={selectedLot?.store ?? ""}
          readonly
          disabled
        />
      </label>
      <label class="field">
        <span>
          Quantité{unit ? ` (${unit})` : ""}{selectedLot ? ` · max ${formatQuantity(selectedLot.quantity)}` : ""}
        </span>
        <input
          type="text"
          inputmode="decimal"
          value={quantity}
          oninput={(event) => (quantity = event.currentTarget.value)}
          disabled={saving || !selectedLot}
        />
      </label>
      <label class="field">
        <span>{priceScale.fieldLabel} (€ / {priceScale.label})</span>
        <input
          type="text"
          value={suggestedPrice === null ? "—" : formatNumber(suggestedPrice, 2)}
          readonly
          disabled
        />
      </label>
    {:else}
      <label class="field">
        <span>Enseigne</span>
        <input
          type="text"
          list="shop-order-store-options"
          required
          placeholder="Ex. Carrefour Market"
          bind:value={store}
          disabled={saving}
        />
      </label>
      <label class="field">
        <span>Quantité{unit ? ` (${unit})` : ""}</span>
        <input
          type="text"
          inputmode="decimal"
          value={quantity}
          oninput={(event) => (quantity = event.currentTarget.value)}
          disabled={saving}
        />
      </label>
      <label class="field">
        <span>{priceScale.fieldLabel} (€ / {priceScale.label})</span>
        <input
          type="text"
          inputmode="decimal"
          placeholder={suggestedPrice === null ? "—" : formatNumber(suggestedPrice, 2)}
          value={price}
          oninput={(event) => (price = event.currentTarget.value)}
          disabled={saving}
        />
      </label>
    {/if}
    <div class="shop-order-add-actions">
      <button
        class="btn btn--primary btn--sm"
        type="submit"
        disabled={saving || validating || (isReturn && !selectedLot)}
      >
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />Ajouter
      </button>
      <button class="btn btn--soft btn--sm" type="button" onclick={onCancel}>
        Annuler
      </button>
    </div>
    {#if error}
      <p class="form-error shop-order-add-error" role="alert">{error}</p>
    {/if}
  </form>
  {#if !isReturn}
    <datalist id="shop-order-store-options">
      {#each knownStores as option (option)}
        <option value={option}></option>
      {/each}
    </datalist>
  {/if}
</section>
