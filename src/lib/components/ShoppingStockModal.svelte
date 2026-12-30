<script lang="ts">
  import { untrack } from "svelte";
  import { PackageMinus, SlidersHorizontal, X } from "@lucide/svelte";
  import { formatNumber, parseAmount } from "../domain";
  import {
    baseUnitOf,
    consumeStock,
    formatQuantity,
    pluralUnit,
    quantityLabel,
    recordInventory,
    stockOf,
  } from "../shopping";
  import { app, closeModal, showToast, updateShopping } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let {
    productId,
    mode,
  }: { productId: number; mode: "consume" | "inventory" } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const product = $derived(shopping.products.find((item) => item.id === productId));
  const baseUnit = $derived(product ? baseUnitOf(shopping, product.id) : "unité");
  const stock = $derived(product ? stockOf(shopping, product.id) : 0);
  const hasLots = $derived(shopping.lots.some((lot) => lot.productId === productId));
  const isConsume = $derived(mode === "consume");

  const initial = untrack(() => ({
    value: mode === "inventory" ? formatNumber(stock, 2) : "1",
    date: data.today,
  }));

  let value = $state(initial.value);
  let date = $state(initial.date);
  let label = $state("");
  let error = $state("");

  const parsed = $derived(parseAmount(value));
  const remaining = $derived(
    isConsume && parsed !== null ? Math.max(0, stock - parsed) : null
  );

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!product) {
      error = "Le produit est introuvable.";
      return;
    }
    if (parsed === null || !Number.isFinite(parsed)) {
      error = "Saisissez une quantité valide.";
      return;
    }
    if (!date) {
      error = "La date est obligatoire.";
      return;
    }
    if (isConsume) {
      if (parsed <= 0) {
        error = "La quantité à consommer doit être positive.";
        return;
      }
      if (parsed > stock + 1e-9) {
        error = `Stock insuffisant : ${quantityLabel(baseUnit, stock)} disponible.`;
        return;
      }
    } else if (parsed < 0) {
      error = "Le stock cible doit être positif.";
      return;
    } else if (parsed > stock && !hasLots) {
      error = "Aucun lot n’existe pour ce produit : enregistrez d’abord un achat.";
      return;
    }

    let failure = "";
    const ok = await updateShopping((next) => {
      const result = isConsume
        ? consumeStock(next, product.id, parsed, {
            date,
            label: label.trim() || undefined,
          })
        : recordInventory(next, product.id, parsed, { date });
      if (!result.ok) failure = result.error ?? "L’opération n’a pas pu être enregistrée.";
    });
    if (!ok) return;
    if (failure) {
      error = failure;
      return;
    }
    showToast(isConsume ? "Sortie de stock enregistrée." : "Inventaire enregistré.");
    closeModal();
  }
</script>

<BaseModal labelId="shopping-stock-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Stock</p>
        <h2 id="shopping-stock-modal-title">
          {isConsume ? "Consommer du stock" : "Corriger par inventaire"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if !product}
      <div class="empty-state">
        <strong>Produit introuvable</strong>
        <span>Ce produit n’existe plus dans le stock.</span>
      </div>
    {:else}
      <div class="shop-lot-total">
        <span>{product.name} · stock actuel</span>
        <strong>{quantityLabel(baseUnit, stock)}</strong>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>{isConsume ? "Quantité consommée" : "Stock après inventaire"}</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              required
              bind:value={value}
              aria-label={isConsume ? "Quantité consommée" : "Stock après inventaire"}
            />
            <span>{pluralUnit(baseUnit, parsed ?? 0)}</span>
          </span>
        </label>
        <label class="field">
          <span>Date</span>
          <input type="date" required bind:value={date} />
        </label>
      </div>

      {#if isConsume}
        <label class="field">
          <span>Libellé <em>facultatif</em></span>
          <input
            type="text"
            maxlength="90"
            placeholder="Consommation"
            bind:value={label}
          />
        </label>
        {#if remaining !== null}
          <p class="form-help">
            Stock restant après sortie : <strong>{formatQuantity(remaining)}</strong>.
            Aucun stock négatif n’est autorisé.
          </p>
        {/if}
      {:else}
        <p class="form-help">
          L’inventaire crée un événement qui ajuste le stock total au niveau saisi.
          À la baisse, les lots sont consommés par DLC la plus proche ; à la hausse,
          l’écart est ajouté au lot le plus récent.
        </p>
      {/if}

      {#if error}
        <p class="form-error">{error}</p>
      {/if}

      <div class="dialog-actions">
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        <button class="btn btn--primary" type="submit" disabled={app.saving}>
          {#if isConsume}
            <PackageMinus size={15} strokeWidth={1.75} aria-hidden="true" />Consommer
          {:else}
            <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />Enregistrer l’inventaire
          {/if}
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
