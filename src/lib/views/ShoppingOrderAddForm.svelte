<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import { formatNumber } from "../domain";
  import type { ReferencePriceScale } from "../shopping";
  import type { ShoppingProduct } from "../types";

  let {
    choices,
    knownStores,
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
      <select bind:value={productId} disabled={saving}>
        {#each choices as product (product.id)}
          <option value={String(product.id)}>{product.name}</option>
        {/each}
      </select>
    </label>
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
    <div class="shop-order-add-actions">
      <button
        class="btn btn--primary btn--sm"
        type="submit"
        disabled={saving || validating}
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
  <datalist id="shop-order-store-options">
    {#each knownStores as option (option)}
      <option value={option}></option>
    {/each}
  </datalist>
</section>
