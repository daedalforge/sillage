<script lang="ts">
  import { Download, RefreshCw, RotateCcw, ShieldCheck, Sparkles } from "@lucide/svelte";
  import { api } from "../api";
  import {
    app,
    checkForUpdates,
    handleMutation,
    installUpdate,
    openUpdateRelease,
    showError,
    showToast,
  } from "../store.svelte";

  const data = $derived(app.data!);
  let profileName = $state(data.settings.profileName);
  let lastBackup = $state("");
  const updatePercent = $derived(
    app.updateTotal > 0
      ? Math.min(100, Math.round((app.updateDownloaded / app.updateTotal) * 100))
      : null
  );

  async function saveProfile(): Promise<void> {
    if (!profileName.trim()) {
      showError("Le nom affiché est obligatoire.");
      return;
    }
    const ok = await handleMutation(() => api.saveSettings({ profileName: profileName.trim() }));
    if (ok) showToast("Nom enregistré.");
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
    const message = isDemo
      ? "Recharger les données de démonstration ? Toutes vos données actuelles seront remplacées."
      : "Repartir de zéro ? Tous les comptes, crédits, placements et opérations seront supprimés. Les catégories par défaut seront recréées.";
    if (!window.confirm(message)) return;
    app.saving = true;
    try {
      const next = await api.resetData({ mode });
      app.data = next;
      app.month = next.currentMonth;
      profileName = next.settings.profileName;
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
      </article>

      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Sauvegarde</h2>
            <p class="section-sub">Une copie complète de votre base locale, au format SQLite.</p>
          </div>
          <button class="btn btn--outline btn--sm" type="button" disabled={app.saving} onclick={() => void exportBackup()}>
            <Download size={15} strokeWidth={1.75} aria-hidden="true" />Exporter une sauvegarde
          </button>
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
