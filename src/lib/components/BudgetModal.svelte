<script lang="ts">
  import { X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    budgetSummary,
    categoriesOf,
    formatMoney,
    formatMonthLong,
    formatNumber,
    parseAmount,
  } from "../domain";
  import { app, closeModal, handleMutation, showToast } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  interface BudgetDraft {
    categoryId: number;
    name: string;
    color: string;
    amount: string;
  }

  let { month }: { month: string } = $props();

  const data = $derived(app.data!);
  const summary = $derived(budgetSummary(data, month));
  const monthName = $derived(formatMonthLong(month));
  let expectedIncome = $state(formatNumber(summary.expectedIncome, 2));
  const budgetMap = new Map(summary.rows.map((row) => [row.category.id, row.budget]));
  let rows = $state<BudgetDraft[]>(
    categoriesOf(data, "expense").map((category) => ({
      categoryId: category.id,
      name: category.name,
      color: category.color,
      amount: formatNumber(budgetMap.get(category.id) || 0, 2),
    }))
  );
  let error = $state("");

  const plannedTotal = $derived(rows.reduce((total, row) => total + (parseAmount(row.amount) ?? 0), 0));
  const plannedIncome = $derived(parseAmount(expectedIncome) ?? 0);

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    const income = parseAmount(expectedIncome || "0");
    if (income === null || income < 0) {
      error = "Le revenu prévu doit être un nombre positif.";
      return;
    }
    const lines: Array<{ categoryId: number; amount: number }> = [];
    for (const row of rows) {
      const amount = parseAmount(row.amount || "0");
      if (amount === null || amount < 0) {
        error = `Le budget de « ${row.name} » doit être un nombre positif.`;
        return;
      }
      lines.push({ categoryId: row.categoryId, amount });
    }
    const ok = await handleMutation(() =>
      api.saveBudget({ month, expectedIncome: income, lines })
    );
    if (!ok) return;
    showToast(`Budget de ${monthName.toLowerCase()} enregistré.`);
    closeModal();
  }
</script>

<BaseModal labelId="budget-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Budget mensuel</p>
        <h2 id="budget-modal-title">Ajuster {monthName.toLowerCase()}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <label class="field">
      <span>Revenus prévus pour le mois</span>
      <span class="input-suffix">
        <input type="text" inputmode="decimal" bind:value={expectedIncome} aria-label="Revenus prévus pour le mois" />
        <span>€</span>
      </span>
    </label>

    <section class="form-section">
      <h3>Dépenses prévues</h3>
      <p class="section-sub">Un montant à zéro retire la catégorie de votre suivi budgétaire.</p>
      <div class="budget-form-list">
        {#each rows as row (row.categoryId)}
          <div class="budget-form-row">
            <span class="category-inline"><i class="cat-dot" style={`--cat:${row.color}`}></i>{row.name}</span>
            <label class="field">
              <span class="sr-only">Budget de {row.name}</span>
              <span class="input-suffix">
                <input type="text" inputmode="decimal" bind:value={row.amount} />
                <span>€</span>
              </span>
            </label>
          </div>
        {/each}
      </div>
    </section>

    <div class="envelope-form-summary">
      <span>Budget total et épargne prévue</span>
      <strong>{formatMoney(plannedTotal)} · {formatMoney(plannedIncome - plannedTotal)}</strong>
    </div>

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>Enregistrer le budget</button>
    </div>
  </form>
</BaseModal>
