<script lang="ts">
  import { untrack } from "svelte";
  import { Sparkles, X } from "@lucide/svelte";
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

  let { month }: { month: string } = $props();

  const initial = untrack(() => {
    const initialData = app.data!;
    const initialSummary = budgetSummary(initialData, month);
    const initialGoal = initialData.monthGoals.find((goal) => goal.month === month);
    return {
      savingsInput: formatNumber(
        initialGoal?.savings ?? initialSummary.goals.savingsMonthlyGoal,
        2
      ),
      investmentInput: formatNumber(
        initialGoal?.investment ?? initialSummary.goals.investmentRecommended,
        2
      ),
    };
  });
  const data = $derived(app.data!);
  const summary = $derived(budgetSummary(data, month));
  const monthName = $derived(formatMonthLong(month));
  const recommendedSavings = $derived(summary.goals.savingsMonthlyGoal);
  const recommendedInvestment = $derived(summary.goals.investmentRecommended);

  let savingsInput = $state(initial.savingsInput);
  let investmentInput = $state(initial.investmentInput);
  let error = $state("");

  const parsedSavings = $derived(parseAmount(savingsInput || "0"));
  const parsedInvestment = $derived(parseAmount(investmentInput || "0"));
  const previewGoals = $derived.by(() => {
    if (
      parsedSavings === null ||
      parsedSavings < 0 ||
      parsedInvestment === null ||
      parsedInvestment < 0
    ) {
      return null;
    }
    return computeBudgetGoals({
      emergencyMonths: data.settings.emergencySavingsMonths,
      savingsRate: data.settings.emergencySavingsRate,
      investmentRate: data.settings.investmentRate,
      netIncome: summary.netIncome,
      fixedTotal: summary.fixedTotal,
      variableRecurringTotal: summary.variableRecurringTotal,
      openingBankDeficit: summary.openingBankDeficit,
      provisionTotal: summary.provisionTotal,
      variableBudget: summary.totalBudget,
      emergencyBalance: summary.goals.emergencyBalance,
      savingsPlanned: summary.savingsTotal,
      investmentPlanned: summary.investmentTotal,
      savingsOverride: parsedSavings,
      investmentOverride: parsedInvestment,
    });
  });
  const previewMargin = $derived(
    previewGoals ? round2(previewGoals.disposable - summary.totalBudget) : 0
  );
  const zeroGoalMargin = $derived(
    previewGoals ? round2(previewGoals.availableBeforeSavings - summary.totalBudget) : 0
  );

  function useRecommendation(): void {
    savingsInput = formatNumber(recommendedSavings, 2);
    investmentInput = formatNumber(recommendedInvestment, 2);
    error = "";
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (parsedSavings === null || parsedSavings < 0) {
      error = "Le montant d’épargne doit être un nombre positif.";
      return;
    }
    if (parsedInvestment === null || parsedInvestment < 0) {
      error = "Le montant d’investissement doit être un nombre positif.";
      return;
    }
    const savings = round2(parsedSavings);
    const investment = round2(parsedInvestment);
    const ok = await handleMutation(() =>
      api.saveMonthGoals({
        month,
        savings: savings === round2(recommendedSavings) ? null : savings,
        investment: investment === round2(recommendedInvestment) ? null : investment,
      })
    );
    if (!ok) return;
    showToast(`Objectifs d’épargne et d’investissement enregistrés pour ${monthName.toLowerCase()}.`);
    closeModal();
  }
</script>

<BaseModal labelId="month-goals-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Objectifs du mois</p>
        <h2 id="month-goals-modal-title">Épargne et investissement</h2>
        <p class="section-sub">{monthName}</p>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <p class="form-help">
      L’application réserve d’abord l’épargne de précaution, puis l’investissement avec ce qui
      reste après les charges, le découvert bancaire et les provisions. Les virements récurrents
      déjà prévus restent réservés.
    </p>

    <p class="form-help">
      <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
      Recommandation de l’application : {formatMoney(recommendedSavings)} d’épargne, puis
      {formatMoney(recommendedInvestment)} d’investissement.
      <button class="text-link" type="button" onclick={useRecommendation}>
        Utiliser la recommandation
      </button>
    </p>

    <div class="form-grid">
      <label class="field">
        <span>Épargne du mois</span>
        <span class="input-suffix">
          <input
            type="text"
            inputmode="decimal"
            bind:value={savingsInput}
            aria-label="Montant d’épargne du mois"
          />
          <span>€</span>
        </span>
      </label>
      <label class="field">
        <span>Investissement du mois</span>
        <span class="input-suffix">
          <input
            type="text"
            inputmode="decimal"
            bind:value={investmentInput}
            aria-label="Montant d’investissement du mois"
          />
          <span>€</span>
        </span>
      </label>
    </div>

    {#if previewGoals}
      <div class="budget-form-facts">
        <div>
          <span>Disponible avant objectifs</span>
          <strong>{formatMoney(previewGoals.availableBeforeSavings)}</strong>
        </div>
        <div>
          <span>Épargne réservée</span>
          <strong>{formatMoney(previewGoals.savingsReserved)}</strong>
        </div>
        <div>
          <span>Investissement réservé</span>
          <strong>{formatMoney(previewGoals.investmentReserved)}</strong>
        </div>
        <div>
          <span>Reste à vivre</span>
          <strong class={previewGoals.disposable < 0 ? "text-danger" : undefined}>
            {formatMoney(previewGoals.disposable)}
          </strong>
        </div>
        <div>
          <span>Budget variable prévu</span>
          <strong>{formatMoney(summary.totalBudget)}</strong>
        </div>
        <div>
          <span>Marge non affectée</span>
          <strong class={previewMargin < 0 ? "text-danger" : undefined}>{formatMoney(previewMargin)}</strong>
        </div>
      </div>
      {#if previewGoals.savingsOverridden && previewGoals.savingsReserved < previewGoals.savingsTarget}
        <p class="form-help">
          L’épargne demandée est plafonnée par le disponible : {formatMoney(previewGoals.savingsReserved)}
          réservés sur {formatMoney(previewGoals.savingsTarget)}.
        </p>
      {/if}
      {#if previewGoals.investmentOverridden && previewGoals.investmentPossible < previewGoals.investmentTarget}
        <p class="form-help">
          L’investissement demandé est plafonné par ce qui reste : {formatMoney(
            previewGoals.investmentReserved
          )} réservés sur {formatMoney(previewGoals.investmentTarget)}.
        </p>
      {/if}
      {#if previewMargin < 0}
        <p class="form-help">
          Avec ces montants, le budget variable prévu dépasse le reste à vivre de
          {formatMoney(-previewMargin)}.
          {#if zeroGoalMargin < 0}
            Même sans épargne ni investissement, il manquerait
            {formatMoney(-zeroGoalMargin)} : il faut aussi réduire le budget variable ou les
            charges.
          {:else}
            Réduis l’épargne ou l’investissement de {formatMoney(-previewMargin)} pour couvrir le
            budget variable.
          {/if}
        </p>
      {/if}
    {/if}

    {#if error}
      <p class="form-error" role="alert">{error}</p>
    {/if}

    <div class="dialog-actions">
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        Enregistrer les objectifs du mois
      </button>
    </div>
  </form>
</BaseModal>
