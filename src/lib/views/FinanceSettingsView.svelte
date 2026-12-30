<script lang="ts">
  import { untrack } from "svelte";
  import { ArrowRight, Wallet } from "@lucide/svelte";
  import { api } from "../api";
  import {
    budgetSummary,
    computeBudgetGoals,
    formatMoney,
    formatNumber,
    parseAmount,
  } from "../domain";
  import {
    app,
    handleMutation,
    navigate,
    showToast,
  } from "../store.svelte";

  const data = $derived(app.data!);
  const initialGoals = untrack(() => ({
    emergencyMonths: formatNumber(data.settings.emergencySavingsMonths, 0),
    savingsRate: formatNumber(data.settings.emergencySavingsRate, 2),
    investmentRate: formatNumber(data.settings.investmentRate, 2),
  }));
  let emergencyMonths = $state(initialGoals.emergencyMonths);
  let savingsRate = $state(initialGoals.savingsRate);
  let investmentRate = $state(initialGoals.investmentRate);
  let goalsError = $state("");

  const space = $derived(app.space);
  const isOwner = $derived(space ? space.isOwner : true);
  const currentSummary = $derived(budgetSummary(data, data.currentMonth));
  const currentMonthGoal = $derived(
    data.monthGoals.find((goal) => goal.month === data.currentMonth)
  );
  const goalsPreview = $derived.by(() => {
    const months = parseAmount(emergencyMonths);
    const savings = parseAmount(savingsRate);
    const investment = parseAmount(investmentRate);
    if (
      months === null ||
      !Number.isInteger(months) ||
      months < 0 ||
      months > 120 ||
      savings === null ||
      savings < 0 ||
      savings > 100 ||
      investment === null ||
      investment < 0 ||
      investment > 100
    ) {
      return null;
    }
    return computeBudgetGoals({
      emergencyMonths: months,
      savingsRate: savings,
      investmentRate: investment,
      netIncome: currentSummary.netIncome,
      fixedTotal: currentSummary.fixedTotal,
      variableRecurringTotal: currentSummary.variableRecurringTotal,
      openingBankDeficit: currentSummary.openingBankDeficit,
      provisionTotal: currentSummary.provisionTotal,
      variableBudget: currentSummary.totalBudget,
      emergencyBalance: currentSummary.goals.emergencyBalance,
      savingsPlanned: currentSummary.savingsTotal,
      investmentPlanned: currentSummary.investmentTotal,
      savingsOverride: currentMonthGoal?.savings ?? null,
      investmentOverride: currentMonthGoal?.investment ?? null,
    });
  });

  async function saveGoals(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    goalsError = "";
    const months = parseAmount(emergencyMonths);
    const savings = parseAmount(savingsRate);
    const investment = parseAmount(investmentRate);
    if (months === null || !Number.isInteger(months) || months < 0 || months > 120) {
      goalsError = "Le nombre de mois doit être un entier compris entre 0 et 120.";
      return;
    }
    if (savings === null || savings < 0 || savings > 100) {
      goalsError = "La part à épargner doit être comprise entre 0 et 100 %.";
      return;
    }
    if (investment === null || investment < 0 || investment > 100) {
      goalsError = "La part à investir doit être comprise entre 0 et 100 %.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveGoals({
        emergencySavingsMonths: months,
        emergencySavingsRate: savings,
        investmentRate: investment,
      })
    );
    if (ok) {
      const saved = app.data!.settings;
      emergencyMonths = formatNumber(saved.emergencySavingsMonths, 0);
      savingsRate = formatNumber(saved.emergencySavingsRate, 2);
      investmentRate = formatNumber(saved.investmentRate, 2);
      showToast("Objectifs enregistrés.");
    }
  }
</script>

<section class="view is-active" data-view-panel="finance-settings">
  <div class="settings-layout">
    <div class="stack">
      {#if isOwner}
        <article class="panel settings-panel">
          <header class="section-head">
            <div>
              <h2 class="section-title">Objectifs d’épargne et d’investissement</h2>
              <p class="section-sub">
                Réservés avant le budget variable, après les charges fixes, les dépenses variables
                récurrentes, le découvert bancaire et les provisions.
              </p>
            </div>
          </header>
          <form onsubmit={saveGoals}>
            <div class="settings-row">
              <div class="settings-row-copy" id="goal-savings-help">
                <strong>Épargne de précaution</strong>
                <span>
                  Objectif en nombre de mois de charges fixes, de dépenses variables récurrentes et
                  de budget variable. La part à épargner est calculée sur les revenus nets et
                  réservée tant que la cible n’est pas atteinte. Seuls les comptes de type épargne
                  comptent. Le découvert bancaire du début de mois réduit ce qui reste disponible.
                </span>
              </div>
              <div class="field-row goal-fields">
                <label class="field">
                  <span>Objectif d’épargne</span>
                  <span class="input-suffix">
                    <input
                      type="text"
                      inputmode="numeric"
                      bind:value={emergencyMonths}
                      aria-describedby="goal-savings-help"
                    />
                    <span>mois</span>
                  </span>
                </label>
                <label class="field">
                  <span>À épargner</span>
                  <span class="input-suffix">
                    <input
                      type="text"
                      inputmode="decimal"
                      bind:value={savingsRate}
                      aria-describedby="goal-savings-help"
                    />
                    <span>%</span>
                  </span>
                </label>
              </div>
            </div>
            <div class="settings-row">
              <div class="settings-row-copy" id="goal-investment-help">
                <strong>Investissement</strong>
                <span>
                  Part des revenus nets à investir chaque mois, réservée après l’épargne de
                  précaution et limitée à ce qui reste après les charges fixes, les dépenses
                  variables récurrentes, le découvert bancaire et les provisions.
                </span>
              </div>
              <div class="field-row goal-fields">
                <label class="field">
                  <span>À investir</span>
                  <span class="input-suffix">
                    <input
                      type="text"
                      inputmode="decimal"
                      bind:value={investmentRate}
                      aria-describedby="goal-investment-help"
                    />
                    <span>%</span>
                  </span>
                </label>
              </div>
            </div>
            {#if goalsPreview}
              <div class="budget-form-facts">
                <div>
                  <span>Cible d’épargne</span>
                  <strong>{formatMoney(goalsPreview.emergencyTarget)}</strong>
                </div>
                <div>
                  <span>Épargne disponible</span>
                  <strong>{formatMoney(goalsPreview.emergencyBalance)}</strong>
                </div>
                <div>
                  <span>Investissement mensuel</span>
                  <strong>{formatMoney(goalsPreview.investmentMonthlyGoal)}</strong>
                </div>
                <div>
                  <span>Disponible avant budget variable</span>
                  <strong>{formatMoney(goalsPreview.disposable)}</strong>
                </div>
              </div>
            {/if}
            {#if goalsError}
              <p class="form-error" role="alert">{goalsError}</p>
            {/if}
            <div class="form-submit-row">
              <button class="btn btn--dark btn--sm" type="submit" disabled={app.saving}>
                Enregistrer les objectifs
              </button>
            </div>
          </form>
          <p class="settings-note">
            Les pourcentages à 0 désactivent l’alimentation correspondante. La cible en mois se
            calcule sur les charges fixes, les dépenses variables récurrentes et le budget variable
            du mois courant. Pour ajuster un mois précis, utilisez « Ajuster » dans la vue Budgets :
            l’application y propose une recommandation.
          </p>
        </article>
      {:else}
        <article class="panel settings-panel">
          <header class="section-head">
            <div>
              <h2 class="section-title">Objectifs financiers (lecture seule)</h2>
              <p class="section-sub">
                Ce compte est relié à la base de {space?.ownerEmail}. Seul le propriétaire de
                l’espace peut modifier les objectifs d’épargne de précaution et d’investissement.
              </p>
            </div>
          </header>
        </article>
      {/if}
    </div>

    <div class="stack">
      <article class="panel settings-hero">
        <p class="eyebrow">Pilotage mensuel</p>
        <h2 class="section-title">Lien avec vos budgets et catégories</h2>
        <p class="section-sub">
          Vos objectifs d’épargne et d’investissement s’appliquent automatiquement chaque mois dans
          la cascade budgétaire, avant le calcul du reste à vivre.
        </p>
        <div class="settings-actions">
          <button
            class="btn btn--outline btn--sm"
            type="button"
            onclick={() => navigate("budgets")}
          >
            <Wallet size={15} strokeWidth={1.75} aria-hidden="true" />
            Voir les budgets
          </button>
          <button
            class="btn btn--outline btn--sm"
            type="button"
            onclick={() => navigate("categories")}
          >
            Gérer les catégories
            <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </article>
    </div>
  </div>
</section>
