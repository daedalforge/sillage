<script lang="ts">
  import { Package, Plus, Trash, X } from "@lucide/svelte";
  import { formatMoney, formatNumber, parseAmount } from "../domain";
  import { pluralUnit, purchaseStock, wasteStockLot } from "../shopping";
  import { app, closeModal, openModal, showToast, updateShopping } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let {
    lotId,
    presetProductId,
  }: { lotId?: number; presetProductId?: number } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const lot = $derived(lotId ? shopping.lots.find((item) => item.id === lotId) : undefined);
  const editing = $derived(Boolean(lot));
  const defaultProduct = $derived(lot?.productId ?? presetProductId ?? shopping.products[0]?.id ?? 0);

  let productId = $state(defaultProduct);
  let store = $state(lot?.store ?? "");
  let quantity = $state(lot ? formatNumber(lot.quantity, 2) : "1");
  let unitPrice = $state(lot ? formatNumber(lot.unitPrice, 2) : "");
  let purchaseDate = $state(lot?.purchaseDate ?? data.today);
  let expiryDate = $state(lot?.expiryDate ?? "");
  let error = $state("");

  const product = $derived(shopping.products.find((item) => item.id === productId));
  const parsedQuantity = $derived(parseAmount(quantity));
  const parsedPrice = $derived(parseAmount(unitPrice));
  const total = $derived(
    parsedQuantity !== null && parsedPrice !== null ? parsedQuantity * parsedPrice : 0
  );
  const knownStores = $derived.by(() => {
    const stores = new Set(["E.Leclerc", "Carrefour Market", "Monoprix", "Biocoop"]);
    for (const item of shopping.lots) stores.add(item.store);
    return [...stores].sort((left, right) => left.localeCompare(right, "fr"));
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
          target.unitPrice = parsedPrice;
          target.purchaseDate = purchaseDate;
          target.expiryDate = expiryDate || null;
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
        quantity: parsedQuantity!,
        unitPrice: parsedPrice,
        purchaseDate,
        expiryDate: expiryDate || null,
      });
      if (!result.ok) failure = result.error ?? "L’achat n’a pas pu être enregistré.";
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
      !window.confirm(
        `Jeter tout le stock restant du lot de ${product?.name ?? "ce produit"} acheté chez ${lot.store} ? Cette sortie sera tracée dans le journal.`
      )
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
        <select bind:value={productId} disabled={editing}>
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
          <span>Date d’achat</span>
          <input type="date" required bind:value={purchaseDate} />
        </label>
      </div>

      <div class="form-grid">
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
            <span>{product ? pluralUnit(product, parsedQuantity ?? 0) : "unité"}</span>
          </span>
        </label>
        <label class="field">
          <span>Prix unitaire</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              required
              placeholder="0,00"
              bind:value={unitPrice}
              aria-label="Prix unitaire du lot"
            />
            <span>€</span>
          </span>
        </label>
      </div>

      <label class="field">
        <span>Date de péremption <em>facultatif</em></span>
        <input type="date" bind:value={expiryDate} />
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
