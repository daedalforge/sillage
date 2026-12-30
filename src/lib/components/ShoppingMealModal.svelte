<script lang="ts">
  import { untrack } from "svelte";
  import { ChefHat, TriangleExclamationPoint, X } from "@lucide/svelte";
  import { formatNumber, parseAmount } from "../domain";
  import {
    baseUnitOf,
    formatQuantity,
    lotContent,
    menuSlotFor,
    planMenuConsumption,
    quantityLabel,
    stockOf,
    validateMenuSlot,
    weekDaysFor,
  } from "../shopping";
  import { app, closeModal, showToast, updateShopping } from "../store.svelte";
  import type { MenuMeal } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    weekStart,
    dayIndex,
    meal,
  }: { weekStart: string; dayIndex: number; meal: MenuMeal } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const day = $derived(weekDaysFor(weekStart)[dayIndex]);
  const slot = $derived(menuSlotFor(shopping, weekStart, dayIndex, meal));
  const recipe = $derived(slot ? shopping.recipes.find((item) => item.id === slot.recipeId) : undefined);
  const mealLabel = $derived(
    meal === "breakfast" ? "Matin" : meal === "lunch" ? "Midi" : "Soir"
  );

  const initial = untrack(() => ({
    portions: recipe ? formatNumber(recipe.servings, 2) : "1",
    date: data.today,
  }));

  let portions = $state(initial.portions);
  let date = $state(initial.date);
  let allowMissing = $state(false);
  let error = $state("");

  const parsed = $derived(parseAmount(portions));
  const plan = $derived(
    parsed !== null && parsed > 0
      ? planMenuConsumption(shopping, weekStart, dayIndex, meal, parsed)
      : null
  );
  const invalidPortions = $derived(
    recipe !== undefined &&
      (parsed === null || parsed <= 0 || parsed > recipe.servings + 1e-9)
  );

  function lineNeed(line: { items: { lotId: number; delta: number }[]; shortage: number }): number {
    let total = line.shortage;
    for (const item of line.items) {
      const lot = shopping.lots.find((entry) => entry.id === item.lotId);
      if (lot) total += -item.delta * lotContent(lot);
    }
    return total;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!recipe) {
      error = "La recette de ce repas est introuvable.";
      return;
    }
    if (parsed === null || invalidPortions) {
      error = `Le nombre de portions doit être compris entre 0 et ${formatQuantity(recipe.servings)}.`;
      return;
    }
    if (!date) {
      error = "La date de consommation est obligatoire.";
      return;
    }
    if ((plan?.shortages.length ?? 0) > 0 && !allowMissing) {
      error = "Confirmez la validation malgré le stock insuffisant.";
      return;
    }

    const hadShortage = (plan?.shortages.length ?? 0) > 0;
    let failure = "";
    const ok = await updateShopping((next) => {
      const result = validateMenuSlot(next, weekStart, dayIndex, meal, {
        date,
        portions: parsed,
        allowMissing,
      });
      if (!result.ok) failure = result.error ?? "Le repas n’a pas pu être validé.";
    });
    if (!ok) return;
    if (failure) {
      error = failure;
      return;
    }
    showToast(
      hadShortage
        ? "Repas validé : le stock disponible a été déduit."
        : "Repas validé, stock mis à jour."
    );
    closeModal();
  }
</script>

<BaseModal labelId="shopping-meal-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">{day?.label} {day?.shortDate} · {mealLabel}</p>
        <h2 id="shopping-meal-modal-title">Valider le repas</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if !recipe}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucune recette planifiée</strong>
        <span>Choisissez une recette dans ce créneau avant de valider le repas.</span>
      </div>
    {:else}
      <p class="form-help">
        <strong>{recipe.name}</strong> prévoit {formatQuantity(recipe.servings)}
        portion{recipe.servings > 1 ? "s" : ""}. La validation crée un événement
        par ingrédient et déduit les lots par DLC la plus proche.
      </p>

      <div class="form-grid">
        <label class="field">
          <span>Portions consommées</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              required
              bind:value={portions}
              aria-label="Portions consommées"
            />
            <span>portions</span>
          </span>
        </label>
        <label class="field">
          <span>Date</span>
          <input type="date" required bind:value={date} />
        </label>
      </div>

      {#if invalidPortions}
        <p class="form-error">
          Saisissez entre 0 et {formatQuantity(recipe.servings)} portions.
        </p>
      {/if}

      {#if plan && plan.lines.length > 0}
        <div class="shop-stock-preview">
          <span class="eyebrow">Ingrédients à déduire</span>
          <ul>
            {#each plan.lines as line (line.product.id)}
              {const baseUnit = $derived(baseUnitOf(shopping, line.product.id))}
              <li>
                <span>
                  <strong>{line.product.name}</strong>
                  <small>
                    besoin {quantityLabel(baseUnit, lineNeed(line))} · stock
                    {quantityLabel(baseUnit, stockOf(shopping, line.product.id))}
                  </small>
                </span>
                {#if line.shortage > 0}
                  <span class="shop-pill shop-pill--rupture">
                    manque {quantityLabel(baseUnit, line.shortage)}
                  </span>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if plan && plan.shortages.length > 0}
        <div class="shop-menu-coverage is-warning">
          <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>
            Le stock ne couvre pas tous les ingrédients. Les lots disponibles seront
            vidés et le manque ne sera pas inventé.
          </span>
        </div>
        <label class="shop-check">
          <input type="checkbox" bind:checked={allowMissing} />
          <span>Valider quand même et déduire le stock disponible</span>
        </label>
      {/if}

      {#if error}
        <p class="form-error">{error}</p>
      {/if}

      <div class="dialog-actions">
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        <button
          class="btn btn--primary"
          type="submit"
          disabled={app.saving ||
            invalidPortions ||
            ((plan?.shortages.length ?? 0) > 0 && !allowMissing)}
        >
          Valider le repas
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
