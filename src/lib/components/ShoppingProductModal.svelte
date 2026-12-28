<script lang="ts">
  import { Trash, X } from "@lucide/svelte";
  import { formatNumber, parseAmount } from "../domain";
  import { formatQuantity, pluralizeUnitName, productHasStockHistory } from "../shopping";
  import { app, closeModal, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingCategory } from "../types";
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
  let consumption = $state(product ? formatNumber(product.consumption, 2) : "1");
  let error = $state("");

  const unitPlural = $derived(pluralizeUnitName(unit));
  const safety = $derived((parseAmount(consumption) ?? 0) / 10);
  const unitChoices = $derived.by(() => {
    const choices = [...data.settings.shoppingUnits];
    if (unit && !choices.includes(unit)) choices.push(unit);
    return choices;
  });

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
    const parsedConsumption = parseAmount(consumption);
    if (parsedConsumption === null || parsedConsumption < 0) {
      error = "La consommation doit être un nombre positif.";
      return;
    }
    if (usedByRecipes.length > 0 && category !== "food") {
      error = "Ce produit est utilisé dans des recettes : il doit rester un produit alimentaire.";
      return;
    }

    const ok = await updateShopping((next) => {
      const values = {
        name: trimmedName,
        category,
        unit: trimmedUnit,
        unitPlural: pluralizeUnitName(trimmedUnit),
        consumption: parsedConsumption,
        safety: parsedConsumption / 10,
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
    });
    if (!ok) return;
    showToast("Produit supprimé.");
    closeModal();
  }
</script>

<BaseModal labelId="shopping-product-modal-title">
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

    <div class="form-grid">
      <label class="field">
        <span>Consommation prévue</span>
        <span class="input-suffix">
          <input type="text" inputmode="decimal" required bind:value={consumption} aria-label="Consommation prévue par mois" />
          <span>/ mois</span>
        </span>
      </label>
      <label class="field">
        <span>Seuil de sécurité</span>
        <span class="input-suffix">
          <input
            type="text"
            readonly
            value={formatQuantity(safety)}
            aria-label="Seuil de sécurité calculé"
          />
          <span>{safety > 1 ? unitPlural : unit || "unités"}</span>
        </span>
      </label>
    </div>
    <p class="form-help">
      Le seuil de sécurité est calculé automatiquement : 10 % de la consommation mensuelle.
      Le besoin du mois additionne la consommation et le seuil, puis retire le stock de tous les lots.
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
