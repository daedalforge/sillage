<script lang="ts">
  import { untrack } from "svelte";
  import { Download, Moon, RefreshCw, RotateCcw, ShieldCheck, Sparkles, Sun, Upload } from "@lucide/svelte";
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
    checkForUpdates,
    handleMutation,
    installUpdate,
    openUpdateRelease,
    requestConfirm,
    setTheme,
    showError,
    showToast,
  } from "../store.svelte";

  const data = $derived(app.data!);
  const initialSettings = untrack(() => ({
    profileName: data.settings.profileName,
    emergencyMonths: formatNumber(data.settings.emergencySavingsMonths, 0),
    savingsRate: formatNumber(data.settings.emergencySavingsRate, 2),
    investmentRate: formatNumber(data.settings.investmentRate, 2),
  }));
  let profileName = $state(initialSettings.profileName);
  let emergencyMonths = $state(initialSettings.emergencyMonths);
  let savingsRate = $state(initialSettings.savingsRate);
  let investmentRate = $state(initialSettings.investmentRate);
  let goalsError = $state("");
  let lastBackup = $state("");
  let restoreInput: HTMLInputElement | undefined = $state();
  const updatePercent = $derived(
    app.updateTotal > 0
      ? Math.min(100, Math.round((app.updateDownloaded / app.updateTotal) * 100))
      : null
  );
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

  async function saveProfile(): Promise<void> {
    if (!profileName.trim()) {
      showError("Le nom affiché est obligatoire.");
      return;
    }
    const ok = await handleMutation(() => api.saveSettings({ profileName: profileName.trim() }));
    if (ok) showToast("Nom enregistré.");
  }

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

  function encodeBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
    }
    return btoa(chunks.join(""));
  }

  function openRestorePicker(): void {
    restoreInput?.click();
  }

  async function handleRestoreFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const confirmed = await requestConfirm({
      title: `Restaurer « ${file.name} » ?`,
      message:
        "Une copie de sécurité de vos données actuelles sera créée automatiquement avant le remplacement.",
      confirmLabel: "Restaurer la sauvegarde",
      tone: "danger",
    });
    if (!confirmed) return;

    app.saving = true;
    try {
      const buffer = await file.arrayBuffer();
      const result = await api.restoreBackup(encodeBase64(new Uint8Array(buffer)));
      app.data = result.state;
      app.month = result.state.currentMonth;
      profileName = result.state.settings.profileName;
      emergencyMonths = formatNumber(result.state.settings.emergencySavingsMonths, 0);
      savingsRate = formatNumber(result.state.settings.emergencySavingsRate, 2);
      investmentRate = formatNumber(result.state.settings.investmentRate, 2);
      lastBackup = result.safetyBackupPath;
      showToast("Sauvegarde restaurée. Une copie de sécurité de l’ancienne base a été créée.", 5500);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function exportBackup(): Promise<void> {
    app.saving = true;
    try {
      const path = await api.exportBackup();
      lastBackup = path;
      showToast(`Sauvegarde créée : ${path}`, 5500);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function reset(mode: "demo" | "blank"): Promise<void> {
    const isDemo = mode === "demo";
    const confirmed = await requestConfirm({
      title: isDemo ? "Recharger les données de démonstration ?" : "Repartir de zéro ?",
      message: isDemo
        ? "Toutes vos données actuelles seront remplacées par le jeu de démonstration."
        : "Tous les comptes, crédits, placements et opérations seront supprimés. Les catégories par défaut seront recréées.",
      confirmLabel: isDemo ? "Recharger" : "Tout effacer",
      tone: "danger",
    });
    if (!confirmed) return;
    app.saving = true;
    try {
      const next = await api.resetData({ mode });
      app.data = next;
      app.month = next.currentMonth;
      profileName = next.settings.profileName;
      emergencyMonths = formatNumber(next.settings.emergencySavingsMonths, 0);
      savingsRate = formatNumber(next.settings.emergencySavingsRate, 2);
      investmentRate = formatNumber(next.settings.investmentRate, 2);
      lastBackup = "";
      showToast(isDemo ? "Données de démonstration rechargées." : "Espace vierge prêt. Ajoutez vos comptes pour commencer.");
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }
</script>

<section class="view is-active" data-view-panel="settings">
  <div class="settings-layout">
    <div class="stack">
      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Votre espace</h2>
            <p class="section-sub">Le nom affiché dans l’application.</p>
          </div>
        </header>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Nom du profil</strong>
            <span>Utilisé dans la barre latérale et les sauvegardes.</span>
          </div>
          <div class="field-row">
            <label class="field">
              <span class="sr-only">Nom du profil</span>
              <input type="text" bind:value={profileName} maxlength="60" />
            </label>
            <button class="btn btn--dark btn--sm" type="button" disabled={app.saving} onclick={() => void saveProfile()}>Enregistrer</button>
          </div>
        </div>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Apparence</strong>
            <span>Choisissez entre le papier pointillé clair et le thème sombre Carnet de nuit.</span>
          </div>
          <div class="segmented-control" role="group" aria-label="Thème de l’application">
            <button
              class={`segmented-button${app.theme === "light" ? " is-active" : ""}`}
              type="button"
              aria-pressed={app.theme === "light"}
              onclick={() => setTheme("light")}
            >
              <Sun size={14} strokeWidth={1.8} aria-hidden="true" />
              Papier clair
            </button>
            <button
              class={`segmented-button${app.theme === "dark" ? " is-active" : ""}`}
              type="button"
              aria-pressed={app.theme === "dark"}
              onclick={() => setTheme("dark")}
            >
              <Moon size={14} strokeWidth={1.8} aria-hidden="true" />
              Carnet de nuit
            </button>
          </div>
        </div>
      </article>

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
          du mois courant. Pour ajuster un mois précis, utilisez « Ajuster » dans la vue Budget :
          l’application y propose une recommandation.
        </p>
      </article>
    </div>

    <div class="stack">
      <article class="panel settings-hero">
        <p class="eyebrow">Données locales</p>
        <h2 class="section-title">Vos finances restent ici</h2>
        <p class="section-sub">
          Aucun compte bancaire connecté, aucun serveur, aucune synchronisation. Sillage fonctionne avec un fichier
          SQLite sur cet ordinateur.
        </p>
        <div class="settings-actions">
          <span class="status status--good"><ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />100 % local</span>
        </div>
      </article>

      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Mises à jour</h2>
            <p class="section-sub">Vérifie les nouvelles versions publiées sur GitHub Releases.</p>
          </div>
          <button
            class="btn btn--outline btn--sm"
            type="button"
            disabled={app.updateStatus === "checking" || app.updateInstalling}
            onclick={() => void checkForUpdates(false)}
          >
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />Vérifier
          </button>
        </header>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Version installée</strong>
            <span>{app.version || "Version inconnue"}</span>
          </div>
          {#if app.updateInstalling}
            <span class="status">Installation…</span>
          {:else if app.updateStatus === "checking"}
            <span class="status">Recherche…</span>
          {:else if app.updateStatus === "available" && app.update}
            <span class="status status--warn">Mise à jour disponible</span>
          {:else if app.updateStatus === "up-to-date"}
            <span class="status status--good">À jour</span>
          {:else if app.updateStatus === "error"}
            <span class="status status--warn">Vérification impossible</span>
          {/if}
        </div>
        {#if app.updateStatus === "available" && app.update}
          <div class="settings-row">
            <div class="settings-row-copy">
              <strong>{app.update.title}</strong>
              <span>
                {app.canSelfUpdate
                  ? "L’application peut installer cette mise à jour automatiquement."
                  : "La nouvelle version est disponible sur GitHub Releases."}
              </span>
            </div>
            {#if app.updateInstalling}
              <div class="update-settings-progress">
                <span>Installation en cours… {updatePercent !== null ? `${updatePercent}\u00A0%` : ""}</span>
                {#if updatePercent !== null}
                  <div class="meter meter--thin"><span style={`width: ${updatePercent}%`}></span></div>
                {/if}
              </div>
            {:else}
              <button
                class="btn btn--dark btn--sm"
                type="button"
                onclick={() => void (app.canSelfUpdate ? installUpdate() : openUpdateRelease())}
              >
                <Download size={15} strokeWidth={1.75} aria-hidden="true" />
                {app.canSelfUpdate ? "Installer" : "Télécharger"}
              </button>
            {/if}
          </div>
        {:else if app.updateStatus === "error" && app.updateError}
          <p class="form-error">{app.updateError}</p>
        {/if}
        <p class="settings-note">
          L’installation automatique est disponible pour l’AppImage ; les paquets système se
          mettent à jour via leur gestionnaire. La vérification contacte GitHub Releases ;
          aucune donnée financière n’est envoyée.
        </p>
      </article>

      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Sauvegarde</h2>
            <p class="section-sub">Une copie complète de votre base locale, au format SQLite.</p>
          </div>
          <div class="settings-actions">
            <input
              bind:this={restoreInput}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              hidden
              onchange={(event) => void handleRestoreFile(event)}
            />
            <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={openRestorePicker}>
              <Upload size={15} strokeWidth={1.75} aria-hidden="true" />Restaurer
            </button>
            <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={() => void exportBackup()}>
              <Download size={15} strokeWidth={1.75} aria-hidden="true" />Exporter
            </button>
          </div>
        </header>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Base de données</strong>
            <span>Fichier SQLite utilisé par Sillage.</span>
            <div class="path-box">{data.databasePath}</div>
          </div>
        </div>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Dossier des sauvegardes</strong>
            <span>Les exports sont déposés dans ce dossier avec la date et l’heure.</span>
            <div class="path-box">{data.backupDirectory}</div>
            {#if lastBackup}
              <div class="path-box">{lastBackup}</div>
            {/if}
          </div>
        </div>
        <p class="settings-note">
          La sauvegarde n’est jamais envoyée sur Internet. Conservez régulièrement une copie du fichier en lieu sûr.
        </p>
      </article>

      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Données de démonstration</h2>
            <p class="section-sub">Pour découvrir l’application, vous pouvez recharger un jeu de données fictif.</p>
          </div>
        </header>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Recharger la démonstration</strong>
            <span>Remplace toutes vos données par le jeu de démonstration.</span>
          </div>
          <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={() => void reset("demo")}>
            <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />Recharger
          </button>
        </div>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Repartir de zéro</strong>
            <span>Supprime les données et recrée uniquement les catégories par défaut.</span>
          </div>
          <button class="btn btn--danger btn--sm" type="button" disabled={app.saving} onclick={() => void reset("blank")}>
            <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />Repartir de zéro
          </button>
        </div>
        <p class="settings-note">Faites une sauvegarde avant de réinitialiser vos données.</p>
      </article>
    </div>
  </div>
</section>
