<script lang="ts">
  import { untrack } from "svelte";
  import { X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    budgetSummary,
    computeBudgetGoals,
    formatMoney,
    formatMonthLong,
    formatNumber,
    parseAmount,
    round2,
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
  const monthGoal = $derived(data.monthGoals.find((goal) => goal.month === month));
  const monthName = $derived(formatMonthLong(month));
  const initial = untrack(() => ({
    expectedIncome: formatNumber(
      summary.monthPlanExists ? summary.expectedIncome : summary.referenceIncome,
      2
    ),
    rows: summary.rows.map((row) => ({
      categoryId: row.category.id,
      name: row.category.name,
      color: row.category.color,
      amount: formatNumber(row.budget, 2),
    })),
    withholdingRows: summary.withholdingRows.map((row) => ({
      categoryId: row.category.id,
      name: row.category.name,
      color: row.category.color,
      amount: formatNumber(row.amount, 2),
    })),
  }));
  let expectedIncome = $state(initial.expectedIncome);
  let rows = $state<BudgetDraft[]>(initial.rows);
  const withholdingRows = $state<BudgetDraft[]>(initial.withholdingRows);
  let error = $state("");

  const plannedTotal = $derived(rows.reduce((total, row) => total + (parseAmount(row.amount) ?? 0), 0));
  const plannedWithholding = $derived(
    withholdingRows.reduce((total, row) => total + (parseAmount(row.amount) ?? 0), 0)
  );
  const plannedIncome = $derived(parseAmount(expectedIncome) ?? 0);
  const hasWithholding = $derived(withholdingRows.length > 0);
  const localReference = $derived(
    plannedIncome > 0
      ? plannedIncome
      : summary.recurringIncome > 0
        ? summary.recurringIncome
        : summary.actualIncome
  );
  const localGoals = $derived(
    computeBudgetGoals({
      emergencyMonths: data.settings.emergencySavingsMonths,
      savingsRate: data.settings.emergencySavingsRate,
      investmentRate: data.settings.investmentRate,
      netIncome: round2(localReference - plannedWithholding),
      fixedTotal: summary.fixedTotal,
      variableRecurringTotal: summary.variableRecurringTotal,
      openingBankDeficit: summary.openingBankDeficit,
      provisionTotal: summary.provisionTotal,
      variableBudget: round2(plannedTotal),
      emergencyBalance: summary.goals.emergencyBalance,
      savingsPlanned: summary.savingsTotal,
      investmentPlanned: summary.investmentTotal,
      savingsOverride: monthGoal?.savings ?? null,
      investmentOverride: monthGoal?.investment ?? null,
    })
  );
  const localDisposable = $derived(localGoals.disposable);
  const localMargin = $derived(round2(localDisposable - plannedTotal));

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
        error = `Le budget variable de « ${row.name} » doit être un nombre positif.`;
        return;
      }
      lines.push({ categoryId: row.categoryId, amount });
    }
    for (const row of withholdingRows) {
      const amount = parseAmount(row.amount || "0");
      if (amount === null || amount < 0) {
        error = `Le prélèvement sur revenu « ${row.name} » doit être un nombre positif.`;
        return;
      }
      lines.push({ categoryId: row.categoryId, amount });
    }
    const ok = await handleMutation(() =>
      api.saveBudget({ month, expectedIncome: income, lines })
    );
    if (!ok) return;
    showToast(`Budget variable de ${monthName.toLowerCase()} enregistré.`);
    closeModal();
  }
</script>

<BaseModal labelId="budget-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Budget variable</p>
        <h2 id="budget-modal-title">
          {summary.hasBudget ? "Ajuster" : "Définir"} {monthName.toLowerCase()}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if summary.legacyAdjusted}
      <p class="form-help">
        Les charges fixes et les dépenses variables récurrentes ont été retirées de vos anciens
        montants pour afficher le budget variable. Enregistrez pour conserver cette répartition.
      </p>
    {/if}

    <label class="field">
      <span>Revenus {hasWithholding ? "bruts" : "prévus"} pour le mois</span>
      <span class="input-suffix">
        <input type="text" inputmode="decimal" bind:value={expectedIncome} aria-label="Revenus prévus pour le mois" />
        <span>€</span>
      </span>
    </label>
    <p class="form-help">
      Le reste à vivre est calculé avec ce revenu{#if hasWithholding}, les prélèvements sur
      revenu{/if}, les charges fixes, les provisions et les objectifs d’épargne et d’investissement.
    </p>

    <div class="budget-form-facts">
      {#if hasWithholding}
        <div><span>Prélèvements sur revenu</span><strong>{plannedWithholding > 0 ? `−${formatMoney(plannedWithholding)}` : formatMoney(0)}</strong></div>
      {/if}
      <div><span>Charges fixes</span><strong>{formatMoney(summary.fixedTotal)}</strong></div>
      <div>
        <span>Dépenses variables récurrentes</span>
        <strong>{formatMoney(summary.variableRecurringTotal)}</strong>
      </div>
      <div>
        <span>Découvert bancaire (début de mois)</span>
        <strong>{formatMoney(summary.openingBankDeficit)}</strong>
      </div>
      <div><span>Épargne de précaution</span><strong>{formatMoney(localGoals.savingsReserved)}</strong></div>
      <div><span>Investissement</span><strong>{formatMoney(localGoals.investmentReserved)}</strong></div>
      <div><span>Provisions</span><strong>{formatMoney(summary.provisionTotal)}</strong></div>
      <div><span>Reste à vivre</span><strong>{formatMoney(localDisposable)}</strong></div>
    </div>

    {#if hasWithholding}
      <section class="form-section">
        <h3>Prélèvements sur revenu</h3>
        <p class="section-sub">
          Cotisations sociales et retenues obligatoires déduites de vos revenus bruts. Elles ne
          sont ni des charges fixes ni des dépenses variables à budgéter.
        </p>
        <div class="budget-form-list">
          {#each withholdingRows as row (row.categoryId)}
            <div class="budget-form-row">
              <span class="category-inline"><i class="cat-dot" style={`--cat:${row.color}`}></i>{row.name}</span>
              <label class="field">
                <span class="sr-only">Prélèvement sur revenu de {row.name}</span>
                <span class="input-suffix">
                  <input type="text" inputmode="decimal" bind:value={row.amount} />
                  <span>€</span>
                </span>
              </label>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="form-section">
      <h3>Dépenses variables prévues</h3>
      <p class="section-sub">
        Les charges fixes, crédits compris, et les dépenses variables récurrentes sont calculées à
        partir des récurrences et des crédits, puis déduites du reste à vivre. Le découvert
        bancaire du début de mois est également déduit. Un montant à zéro retire la catégorie du
        suivi budgétaire.
      </p>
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

    <div
      class={["envelope-form-summary budget-form-summary", localMargin < 0 && "is-negative"]}
    >
      <span>Budget variable total et marge non affectée</span>
      <strong>{formatMoney(plannedTotal)} · {formatMoney(localMargin)}</strong>
    </div>

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        Enregistrer le budget variable
      </button>
    </div>
  </form>
</BaseModal>
