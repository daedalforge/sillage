<script lang="ts">
  import { untrack } from "svelte";
  import { ChefHat, TriangleExclamationPoint, X } from "@lucide/svelte";
  import { formatNumber, parseAmount } from "../domain";
  import {
    baseUnitOf,
    lotContentInBase,
    mealLabelOf,
    menuPeopleOf,
    menuPersonById,
    menuSlotFor,
    normalizePersonId,
    planMenuConsumption,
    quantityLabel,
    slotItems,
    slotLabel,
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
    personId,
  }: { weekStart: string; dayIndex: number; meal: MenuMeal; personId?: string } = $props();

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping);
  const activePersonId = $derived(normalizePersonId(personId));
  const people = $derived(menuPeopleOf(shopping));
  const activePerson = $derived(menuPersonById(shopping, activePersonId));
  const day = $derived(weekDaysFor(weekStart)[dayIndex]);
  const slot = $derived(menuSlotFor(shopping, weekStart, dayIndex, meal, activePersonId));
  const items = $derived(slot ? slotItems(shopping, slot) : []);
  const mealLabel = $derived(mealLabelOf(meal));
  const titleLabel = $derived(slot ? slotLabel(shopping, slot) : "");

  const initial = untrack(() => {
    const map: Record<number, string> = {};
    for (const item of items) {
      if (item.kind === "recipe") {
        const recipe = item.recipeId
          ? shopping.recipes.find((r) => r.id === item.recipeId)
          : undefined;
        map[item.id] = formatNumber(item.plannedPortions ?? recipe?.servings ?? 1, 2);
      } else {
        map[item.id] = formatNumber(item.quantity ?? 1, 2);
      }
    }
    return {
      itemValues: map,
      date: data.today,
    };
  });

  let itemValues = $state<Record<number, string>>(initial.itemValues);
  let date = $state(initial.date);
  let allowMissing = $state(false);
  let error = $state("");

  const parsedMap = $derived.by(() => {
    const result: Record<number, number> = {};
    let valid = true;
    for (const item of items) {
      const parsed = parseAmount(itemValues[item.id] ?? "");
      if (parsed === null || parsed <= 0) {
        valid = false;
      } else {
        result[item.id] = parsed;
      }
    }
    return { valid, values: result };
  });

  const plan = $derived(
    parsedMap.valid
      ? planMenuConsumption(
          shopping,
          weekStart,
          dayIndex,
          meal,
          parsedMap.values,
          activePersonId
        )
      : null
  );

  function lineNeed(line: { items: { lotId: number; delta: number }[]; shortage: number }): number {
    let total = line.shortage;
    for (const item of line.items) {
      const lot = shopping.lots.find((entry) => entry.id === item.lotId);
      if (lot) total += -item.delta * lotContentInBase(shopping, lot);
    }
    return total;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!slot || items.length === 0) {
      error = "Aucun élément planifié sur ce créneau.";
      return;
    }
    if (!parsedMap.valid) {
      error = "Toutes les portions et quantités doivent être strictement positives.";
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
        itemPortions: parsedMap.values,
        allowMissing,
        personId: activePersonId,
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
        <p class="eyebrow">
          {day?.label} {day?.shortDate} · {mealLabel}
          {#if people.length > 1 && activePerson}
            · {activePerson.name}
          {/if}
        </p>
        <h2 id="shopping-meal-modal-title">Valider le repas</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if items.length === 0}
      <div class="empty-state">
        <span class="empty-icon"><ChefHat size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun repas planifié</strong>
        <span>Ajoutez une recette ou un produit dans ce créneau avant de valider.</span>
      </div>
    {:else}
      <p class="form-help">
        <strong>{titleLabel}</strong>. La validation crée un événement par ingrédient et
        déduit les lots par DLC la plus proche.
      </p>

      <div class="shop-meal-items-inputs">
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
          <label class="field">
            <span>
              {#if recipe}
                {recipe.name} <em>(recette de {recipe.servings} parts)</em>
              {:else if product}
                {product.name}
              {/if}
            </span>
            <span class="input-suffix">
              <input
                type="text"
                inputmode="decimal"
                required
                bind:value={itemValues[item.id]}
              />
              <span>{recipe ? "portions" : item.unit ?? ""}</span>
            </span>
          </label>
        {/each}
      </div>

      <label class="field">
        <span>Date</span>
        <input type="date" required bind:value={date} />
      </label>

      {#if !parsedMap.valid}
        <p class="form-error">Saisissez des quantités strictement positives.</p>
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
            !parsedMap.valid ||
            ((plan?.shortages.length ?? 0) > 0 && !allowMissing)}
        >
          Valider le repas
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
