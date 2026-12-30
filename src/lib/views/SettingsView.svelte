<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import {
    Download,
    Lock,
    LockOpen,
    LogOut,
    Moon,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Sun,
    Trash,
    TriangleExclamationPoint,
    Upload,
    UserPlus,
    Users,
    X,
  } from "@lucide/svelte";
  import { api } from "../api";
  import { plural } from "../domain";
  import {
    app,
    handleMutation,
    requestConfirm,
    setTheme,
    showError,
    showToast,
    startLogout,
  } from "../store.svelte";

  type ResetMode = "demo" | "blank";

  const RESET_PHRASES: Record<ResetMode, string> = {
    demo: "REMPLACER PAR DEMO",
    blank: "TOUT EFFACER",
  };

  const data = $derived(app.data!);
  let profileName = $state(untrack(() => data.settings.profileName));
  let lastBackup = $state("");
  let restoreInput: HTMLInputElement | undefined = $state();
  let inviteEmail = $state("");
  let inviteError = $state("");

  let dangerZoneUnlocked = $state(false);
  let pendingResetMode = $state<ResetMode | null>(null);
  let resetAcknowledged = $state(false);
  let resetTypedPhrase = $state("");
  let resetCooldown = $state(0);
  let resetDialog: HTMLDialogElement | undefined = $state();
  let resetCancelBtn: HTMLButtonElement | undefined = $state();
  let cooldownTimer: number | undefined;

  const space = $derived(app.space);
  const isOwner = $derived(space ? space.isOwner : true);

  const inventorySummary = $derived.by(() => {
    const txCount = data.transactions.length;
    const accCount = data.accounts.length;
    const prodCount = data.shopping?.products.length ?? 0;
    const recipeCount = data.shopping?.recipes.length ?? 0;
    return `${txCount} ${plural(txCount, "opération", "opérations")}, ${accCount} ${plural(accCount, "compte", "comptes")}, ${prodCount} ${plural(prodCount, "produit", "produits")} et ${recipeCount} ${plural(recipeCount, "recette", "recettes")}`;
  });

  function normalizePhrase(value: string): string {
    return value
      .trim()
      .replace(/[éèêëÉÈÊË]/g, "E")
      .toUpperCase()
      .split(/\s+/)
      .filter(Boolean)
      .join(" ");
  }

  const expectedPhrase = $derived(
    pendingResetMode ? RESET_PHRASES[pendingResetMode] : ""
  );
  const phraseMatches = $derived(
    Boolean(expectedPhrase) && normalizePhrase(resetTypedPhrase) === expectedPhrase
  );
  const canConfirmReset = $derived(
    Boolean(pendingResetMode) &&
      resetAcknowledged &&
      phraseMatches &&
      resetCooldown === 0 &&
      !app.saving
  );

  function clearCooldownTimer(): void {
    if (cooldownTimer !== undefined) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = undefined;
    }
  }

  onDestroy(() => {
    clearCooldownTimer();
  });

  $effect(() => {
    if (!resetDialog) return;
    if (pendingResetMode && !resetDialog.open) {
      resetDialog.showModal();
      resetCancelBtn?.focus();
    } else if (!pendingResetMode && resetDialog.open) {
      resetDialog.close();
    }
  });

  function openResetGuard(mode: ResetMode): void {
    clearCooldownTimer();
    pendingResetMode = mode;
    resetAcknowledged = false;
    resetTypedPhrase = "";
    resetCooldown = 3;
    cooldownTimer = window.setInterval(() => {
      if (resetCooldown <= 1) {
        resetCooldown = 0;
        clearCooldownTimer();
      } else {
        resetCooldown -= 1;
      }
    }, 1000);
  }

  function closeResetGuard(): void {
    clearCooldownTimer();
    pendingResetMode = null;
    resetAcknowledged = false;
    resetTypedPhrase = "";
    resetCooldown = 0;
  }

  async function saveProfile(): Promise<void> {
    if (!profileName.trim()) {
      showError("Le nom affiché est obligatoire.");
      return;
    }
    const ok = await handleMutation(() => api.saveSettings({ profileName: profileName.trim() }));
    if (ok) showToast("Nom enregistré.");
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
      const filename = await api.exportBackup();
      lastBackup = filename;
      showToast(`Sauvegarde téléchargée : ${filename}`, 5500);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function sendInvite(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    inviteError = "";
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes("@") || !email.includes(".")) {
      inviteError = "Indiquez une adresse e-mail Google valide.";
      return;
    }
    app.saving = true;
    try {
      app.space = await api.createAccountInvite(email);
      inviteEmail = "";
      showToast(`Invitation créée pour ${email}.`);
    } catch (error) {
      inviteError = error instanceof Error ? error.message : String(error);
    } finally {
      app.saving = false;
    }
  }

  async function revokeInvite(inviteId: number, email: string): Promise<void> {
    app.saving = true;
    try {
      app.space = await api.revokeAccountInvite(inviteId);
      showToast(`Invitation vers ${email} annulée.`);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function declineInvite(inviteId: number): Promise<void> {
    app.saving = true;
    try {
      app.space = await api.declineAccountInvite(inviteId);
      showToast("Invitation refusée.");
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function acceptInvite(inviteId: number, invitedByName: string, invitedByEmail: string): Promise<void> {
    const confirmed = await requestConfirm({
      title: `Rejoindre la base de ${invitedByName} ?`,
      message: `Votre compte sera relié uniquement à la base de données de ${invitedByName} (${invitedByEmail}). Votre propre base de données actuelle sera définitivement supprimée et ne pourra pas être récupérée.`,
      confirmLabel: "Accepter et supprimer ma base",
      tone: "danger",
    });
    if (!confirmed) return;

    app.saving = true;
    try {
      const result = await api.acceptAccountInvite(inviteId);
      app.space = result.space;
      app.data = result.state;
      app.month = result.state.currentMonth;
      profileName = result.state.settings.profileName;
      lastBackup = "";
      showToast(`Vous êtes maintenant relié à la base de ${invitedByName}.`, 5500);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function removeMember(sub: string, email: string): Promise<void> {
    const confirmed = await requestConfirm({
      title: `Retirer ${email} ?`,
      message: `Ce compte n’aura plus accès à cette base de données partagée. Il repartira avec un espace personnel vierge.`,
      confirmLabel: "Retirer le compte",
      tone: "danger",
    });
    if (!confirmed) return;

    app.saving = true;
    try {
      app.space = await api.removeSpaceMember(sub);
      showToast(`${email} a été retiré de la base.`);
    } catch (error) {
      showError(error);
    } finally {
      app.saving = false;
    }
  }

  async function executeHardenedReset(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!pendingResetMode || !canConfirmReset) return;
    const mode = pendingResetMode;
    const isDemo = mode === "demo";

    app.saving = true;
    try {
      const result = await api.resetData({
        mode,
        confirmPhrase: expectedPhrase,
      });
      app.data = result.state;
      app.month = result.state.currentMonth;
      profileName = result.state.settings.profileName;
      lastBackup = result.safetyBackupPath;
      dangerZoneUnlocked = false;
      closeResetGuard();
      showToast(
        isDemo
          ? "Données de démonstration chargées (copie de sécurité chiffrée conservée sur le serveur)."
          : "Espace vierge prêt (copie de sécurité chiffrée conservée sur le serveur).",
        5500
      );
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
            <p class="section-sub">Le nom affiché et l’apparence de l’application.</p>
          </div>
        </header>
        {#if isOwner}
          <div class="settings-row">
            <div class="settings-row-copy">
              <strong>Nom du profil</strong>
              <span>Utilisé dans la navigation et les sauvegardes.</span>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="sr-only">Nom du profil</span>
                <input type="text" bind:value={profileName} maxlength="60" />
              </label>
              <button class="btn btn--dark btn--sm" type="button" disabled={app.saving} onclick={() => void saveProfile()}>Enregistrer</button>
            </div>
          </div>
        {:else}
          <div class="settings-row">
            <div class="settings-row-copy">
              <strong>Espace partagé (lecture seule pour les réglages)</strong>
              <span>
                Ce compte est relié à la base de {space?.ownerEmail}. Seul le propriétaire peut
                modifier les réglages de l’espace, les comptes reliés, les sauvegardes et la
                réinitialisation.
              </span>
            </div>
          </div>
        {/if}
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
            <h2 class="section-title">Compte connecté</h2>
            <p class="section-sub">Authentification Google centralisée DaedalForge.</p>
          </div>
          <button
            class="btn btn--outline btn--sm"
            type="button"
            onclick={startLogout}
          >
            <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />Se déconnecter
          </button>
        </header>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>Adresse Google</strong>
            <span>{app.user?.email || "Session locale"}</span>
          </div>
          <span class="status status--good">v{app.version || "0.42.0"}</span>
        </div>
      </article>

      {#if isOwner || (space && space.incomingInvites.length > 0)}
      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Comptes reliés</h2>
            <p class="section-sub">
              Invitez un autre compte Google pour partager cette même base de données (finances,
              courses, recettes et stock). Chaque compte ne possède qu’une seule base : lorsqu’une
              invitation est acceptée, l’ancienne base de l’invité est supprimée.
            </p>
          </div>
          {#if space?.isShared}
            <span class="status status--good">
              <Users size={13} strokeWidth={1.8} aria-hidden="true" />{space.members.length} comptes
            </span>
          {/if}
        </header>

        {#if space && space.incomingInvites.length > 0}
          <div class="stack" style="gap: 0.6rem; margin-bottom: 1rem;">
            {#each space.incomingInvites as invite (invite.id)}
              <div class="settings-row" style="border: 1px solid var(--accent, #27745a); border-radius: 0.65rem; padding: 0.75rem;">
                <div class="settings-row-copy">
                  <strong>Invitation de {invite.invitedByName}</strong>
                  <span>{invite.invitedByEmail} vous invite à partager sa base de données.</span>
                </div>
                <div class="settings-actions">
                  <button
                    class="btn btn--outline btn--sm"
                    type="button"
                    disabled={app.saving}
                    onclick={() => void declineInvite(invite.id)}
                  >
                    Refuser
                  </button>
                  <button
                    class="btn btn--danger btn--sm"
                    type="button"
                    disabled={app.saving}
                    onclick={() => void acceptInvite(invite.id, invite.invitedByName, invite.invitedByEmail)}
                  >
                    Accepter
                  </button>
                </div>
              </div>
            {/each}
          </div>
        {/if}

        {#if isOwner && space}
          {#each space.members as member (member.sub)}
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>
                  {member.displayName}
                  {#if member.isMe} (vous){/if}
                </strong>
                <span>{member.email} · {member.isOwner ? "Propriétaire" : "Compte relié"}</span>
              </div>
              {#if !member.isOwner}
                <button
                  class="icon-button icon-button--sm"
                  type="button"
                  disabled={app.saving}
                  aria-label={`Retirer ${member.email}`}
                  title={`Retirer ${member.email} de la base partagée`}
                  onclick={() => void removeMember(member.sub, member.email)}
                >
                  <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              {/if}
            </div>
          {/each}

          {#if space.outgoingInvites.length > 0}
            {#each space.outgoingInvites as invite (invite.id)}
              <div class="settings-row">
                <div class="settings-row-copy">
                  <strong>{invite.invitedEmail}</strong>
                  <span>Invitation en attente</span>
                </div>
                <button
                  class="btn btn--outline btn--sm"
                  type="button"
                  disabled={app.saving}
                  onclick={() => void revokeInvite(invite.id, invite.invitedEmail)}
                >
                  Annuler
                </button>
              </div>
            {/each}
          {/if}
        {/if}

        {#if isOwner}
          <form class="settings-row" onsubmit={sendInvite}>
            <div class="settings-row-copy">
              <strong>Inviter un compte Google</strong>
              <span>La personne verra l’invitation dans Sillage dès sa connexion.</span>
            </div>
            <div class="field-row">
              <label class="field">
                <span class="sr-only">Adresse e-mail Google à inviter</span>
                <input
                  type="email"
                  placeholder="exemple@gmail.com"
                  maxlength="254"
                  bind:value={inviteEmail}
                />
              </label>
              <button class="btn btn--dark btn--sm" type="submit" disabled={app.saving}>
                <UserPlus size={14} strokeWidth={1.8} aria-hidden="true" />Inviter
              </button>
            </div>
          </form>
          {#if inviteError}
            <p class="form-error" role="alert">{inviteError}</p>
          {/if}
        {/if}
      </article>
      {/if}
    </div>

    <div class="stack">
      <article class="panel settings-hero">
        <p class="eyebrow">Sécurité & confidentialité</p>
        <h2 class="section-title">Espace isolé et chiffré</h2>
        <p class="section-sub">
          Aucun compte bancaire connecté. Votre compte Google dispose de sa propre base SQLite
          dédiée, chiffrée en AES-256 (SQLCipher) sur le serveur.
        </p>
        <div class="settings-actions">
          <span class="status status--good"><ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />AES-256 · Base dédiée</span>
        </div>
      </article>

      {#if isOwner}
      <article class="panel settings-panel">
        <header class="section-head">
          <div>
            <h2 class="section-title">Sauvegarde</h2>
            <p class="section-sub">Exportez ou restaurez une copie complète de votre base au format SQLite standard.</p>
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
            <strong>Stockage actif</strong>
            <span>Base chiffrée rattachée uniquement à votre identifiant Google.</span>
            <div class="path-box">{data.databasePath}</div>
            {#if lastBackup}
              <div class="path-box">{lastBackup}</div>
            {/if}
          </div>
        </div>
        <p class="settings-note">
          Vous pouvez également importer ici une sauvegarde <code>.db</code> issue de l’ancienne version bureau de Sillage.
        </p>
      </article>

      <article class={["panel", "settings-panel", "danger-zone-panel", dangerZoneUnlocked && "is-unlocked"]}>
        <header class="section-head">
          <div>
            <h2 class="section-title">Zone critique · Réinitialisation & démo</h2>
            <p class="section-sub">
              Actions irréversibles protégées par verrouillage, délai de sécurité et phrase de confirmation.
            </p>
          </div>
          {#if dangerZoneUnlocked}
            <button
              class="btn btn--outline btn--sm"
              type="button"
              onclick={() => (dangerZoneUnlocked = false)}
            >
              <Lock size={14} strokeWidth={1.8} aria-hidden="true" />
              Reverrouiller
            </button>
          {:else}
            <span class="status">
              <Lock size={12} strokeWidth={1.9} aria-hidden="true" />
              Verrouillée
            </span>
          {/if}
        </header>

        {#if !dangerZoneUnlocked}
          <div class="danger-lock-box">
            <p>
              Pour éviter tout écrasement accidentel en production, le chargement des données de
              démonstration et la remise à zéro complète sont désactivés tant que cette zone n’est
              pas déverrouillée.
            </p>
            <button
              class="btn btn--outline btn--sm"
              type="button"
              disabled={app.saving}
              onclick={() => (dangerZoneUnlocked = true)}
            >
              <LockOpen size={14} strokeWidth={1.8} aria-hidden="true" />
              Déverrouiller les actions critiques…
            </button>
          </div>
        {:else}
          <div class="danger-inventory" role="status">
            <TriangleExclamationPoint size={16} strokeWidth={1.85} aria-hidden="true" />
            <div>
              <strong>
                {data.settings.demo ? "Mode démonstration actuellement actif" : "Attention : espace contenant vos données personnelles"}
              </strong>
              <span>Contenu actuel : {inventorySummary}.</span>
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-copy">
              <strong>Charger les données de démonstration</strong>
              <span>Écrase toute la base actuelle et la remplace par un jeu fictif d’essai.</span>
            </div>
            <button
              class="btn btn--outline btn--sm"
              type="button"
              disabled={app.saving}
              onclick={() => openResetGuard("demo")}
            >
              <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
              Préparer la démo…
            </button>
          </div>

          <div class="settings-row">
            <div class="settings-row-copy">
              <strong>Repartir de zéro</strong>
              <span>Supprime comptes, crédits, placements, opérations, menus, recettes et stock.</span>
            </div>
            <button
              class="btn btn--danger btn--sm"
              type="button"
              disabled={app.saving}
              onclick={() => openResetGuard("blank")}
            >
              <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
              Repartir de zéro…
            </button>
          </div>

          <p class="settings-note">
            Une copie de sécurité chiffrée est aussi créée automatiquement sur le serveur avant toute réinitialisation.
          </p>
        {/if}
      </article>
      {/if}
    </div>
  </div>
</section>

{#if pendingResetMode}
  <dialog
    bind:this={resetDialog}
    class="confirm-dialog reset-guard-dialog"
    aria-labelledby="reset-guard-title"
    aria-describedby="reset-guard-desc"
    oncancel={(event) => {
      event.preventDefault();
      closeResetGuard();
    }}
  >
    <form class="confirm-dialog-body" onsubmit={executeHardenedReset}>
      <header class="confirm-dialog-head">
        <div class="confirm-dialog-title-row">
          <span class="confirm-dialog-icon confirm-dialog-icon--danger" aria-hidden="true">
            <TriangleExclamationPoint size={17} strokeWidth={1.85} />
          </span>
          <h1 id="reset-guard-title" class="reset-guard-heading">
            {pendingResetMode === "demo"
              ? "Remplacer vos données par la démonstration ?"
              : "Effacer toutes vos données et repartir de zéro ?"}
          </h1>
        </div>
        <button
          class="icon-button icon-button--tiny"
          type="button"
          aria-label="Fermer"
          onclick={closeResetGuard}
        >
          <X size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>

      <p id="reset-guard-desc" class="confirm-dialog-message">
        {#if pendingResetMode === "demo"}
          Cette opération va écraser <strong>{inventorySummary}</strong> pour les remplacer par le
          jeu de démonstration fictif.
        {:else}
          Cette opération va supprimer <strong>{inventorySummary}</strong> et ne conserver que les
          catégories par défaut d’un espace vierge.
        {/if}
      </p>

      <div class="reset-guard-backup-box">
        <div>
          <strong>Étape recommandée : exporter une sauvegarde locale</strong>
          <span>Une copie chiffrée est également archivée automatiquement sur le serveur.</span>
        </div>
        <button
          class="btn btn--outline btn--sm"
          type="button"
          disabled={app.saving}
          onclick={() => void exportBackup()}
        >
          <Download size={14} strokeWidth={1.8} aria-hidden="true" />
          Sauvegarder (.db)
        </button>
      </div>

      <label class="reset-check-label">
        <input type="checkbox" bind:checked={resetAcknowledged} />
        <span>
          Je comprends que toutes les données actuelles de cet espace ({inventorySummary}) seront
          remplacées.
        </span>
      </label>

      <div class="reset-phrase-field">
        <label for="reset-confirm-phrase">
          Pour confirmer, saisissez manuellement <code class="reset-phrase-code">{expectedPhrase}</code> :
        </label>
        <input
          id="reset-confirm-phrase"
          type="text"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          placeholder={expectedPhrase}
          bind:value={resetTypedPhrase}
          onpaste={(event) => event.preventDefault()}
        />
      </div>

      <div class="confirm-dialog-actions">
        <button
          bind:this={resetCancelBtn}
          class="btn btn--outline btn--sm"
          type="button"
          onclick={closeResetGuard}
        >
          Annuler
        </button>
        <button
          class="btn btn--danger btn--sm"
          type="submit"
          disabled={!canConfirmReset}
        >
          {#if resetCooldown > 0}
            Patientez ({resetCooldown} s)…
          {:else if pendingResetMode === "demo"}
            Remplacer par la démo
          {:else}
            Tout effacer définitivement
          {/if}
        </button>
      </div>
    </form>
  </dialog>
{/if}
