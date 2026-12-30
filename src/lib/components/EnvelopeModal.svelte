<script lang="ts">
  import { untrack } from "svelte";
  import { Lock, Plus, Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    envelopeKindOptions,
    envelopeKindLabel,
    formatMoney,
    formatNumber,
    parseAmount,
  } from "../domain";
  import { app, closeModal, handleMutation, requestConfirm, showToast } from "../store.svelte";
  import type { Envelope, EnvelopeKind, EnvelopeSupportInput } from "../types";
  import BaseModal from "./BaseModal.svelte";

  interface SupportDraft {
    key: string;
    name: string;
    value: string;
    color: string;
    isCash: boolean;
  }

  let {
    envelope,
    presetKind,
  }: {
    envelope?: Envelope;
    presetKind?: EnvelopeKind;
  } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(envelope));
  const usedCount = $derived(
    envelope
      ? data.transactions.filter((transaction) => transaction.toEnvelopeId === envelope.id).length +
        data.recurrences.filter((recurrence) => recurrence.toEnvelopeId === envelope.id).length
      : 0
  );
  const palette = ["#5f8771", "#6b7e9c", "#c49a4a", "#a25e85", "#4b7c9b", "#7f6b9e"];
  const initial = untrack(() => ({
    name: envelope?.name ?? "",
    kind: (envelope?.kind ?? presetKind ?? "pea") as EnvelopeKind,
    provider: envelope?.provider ?? "",
    contributions: envelope ? formatNumber(envelope.contributions, 2) : "0,00",
    supports: (envelope?.supports ?? []).map((support) => ({
      key: `support-${support.id}`,
      name: support.name,
      value: formatNumber(support.value, 2),
      color: support.color,
      isCash: support.isCash,
    })),
  }));
  let name = $state(initial.name);
  let kind = $state<EnvelopeKind>(initial.kind);
  const isProvision = $derived(kind === "provision");
  const kindOptions = $derived.by(() => {
    let options = envelopeKindOptions();
    if (editing) {
      const provision = envelope?.kind === "provision";
      options = options.filter((option) => (option === "provision") === provision);
    } else if (app.view === "investissements" && kind !== "provision") {
      options = options.filter((option) => option !== "provision");
    }
    return options;
  });
  let provider = $state(initial.provider);
  let contributions = $state(initial.contributions);
  let supports = $state<SupportDraft[]>(initial.supports);
  let error = $state("");

  const supportTotal = $derived(
    supports.reduce((total, support) => total + (parseAmount(support.value) ?? 0), 0)
  );
  const contributionTotal = $derived(parseAmount(contributions) ?? 0);

  function addSupport(): void {
    const index = supports.length;
    supports = [
      ...supports,
      {
        key: `new-${Date.now()}-${index}`,
        name: "",
        value: "0,00",
        color: palette[index % palette.length],
        isCash: false,
      },
    ];
  }

  function removeSupport(key: string): void {
    supports = supports.filter((support) => support.key !== key);
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!name.trim()) {
      error = isProvision ? "Le nom de la provision est obligatoire." : "Le nom de l’enveloppe est obligatoire.";
      return;
    }
    const parsedContributions = parseAmount(contributions);
    if (parsedContributions === null || parsedContributions < 0) {
      error = isProvision
        ? "Le montant réservé doit être un nombre positif."
        : "Les versements doivent être un nombre positif.";
      return;
    }
    const parsedSupports: EnvelopeSupportInput[] = [];
    if (isProvision) {
      parsedSupports.push({
        name: "Liquidités",
        value: parsedContributions,
        color: "#c9d8cc",
        isCash: true,
      });
    } else {
      for (const support of supports) {
        const value = parseAmount(support.value);
        if (!support.name.trim()) {
          error = "Chaque support doit avoir un nom.";
          return;
        }
        if (value === null) {
          error = "Chaque support doit avoir une valeur valide.";
          return;
        }
        parsedSupports.push({
          name: support.name.trim(),
          value,
          color: support.color,
          isCash: support.isCash,
        });
      }
    }
    const ok = await handleMutation(() =>
      api.saveEnvelopeFull({
        id: envelope?.id ?? null,
        name: name.trim(),
        kind,
        provider: provider.trim(),
        contributions: parsedContributions,
        supports: parsedSupports,
      })
    );
    if (!ok) return;
    showToast(
      editing
        ? isProvision
          ? "Provision modifiée."
          : "Enveloppe modifiée."
        : isProvision
          ? "Provision ajoutée."
          : "Enveloppe ajoutée."
    );
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!envelope || usedCount > 0) return;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${envelope.name} » ?`,
        message: "L’enveloppe et tous ses supports associés seront supprimés.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() => api.deleteEnvelope(envelope.id));
    if (!ok) return;
    showToast(isProvision ? "Provision supprimée." : "Enveloppe supprimée.");
    closeModal();
  }
</script>

<BaseModal labelId="envelope-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">{isProvision ? "Provision / acompte" : "Investissement"}</p>
        <h2 id="envelope-modal-title">
          {editing
            ? isProvision
              ? "Modifier la provision"
              : "Modifier l’enveloppe"
            : isProvision
              ? "Nouvelle provision"
              : "Nouvelle enveloppe"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <div class="form-grid">
      <label class="field">
        <span>Type</span>
        <select bind:value={kind}>
          {#each kindOptions as option (option)}
            <option value={option}>{envelopeKindLabel(option)}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>Nom</span>
        <input type="text" required maxlength="80" placeholder={isProvision ? "Ex. Impôt sur le revenu" : "Ex. Bourse Direct"} bind:value={name} />
      </label>
    </div>

    {#if isProvision}
      <label class="field">
        <span>Montant réservé</span>
        <span class="input-suffix"><input type="text" inputmode="decimal" required bind:value={contributions} /><span>€</span></span>
      </label>
      <label class="field">
        <span>Précision <em>facultatif</em></span>
        <input type="text" maxlength="80" placeholder="Ex. échéance septembre" bind:value={provider} />
      </label>
    {:else}
      <div class="form-grid">
        <label class="field">
          <span>Établissement <em>facultatif</em></span>
          <input type="text" maxlength="80" placeholder="Ex. Linxea" bind:value={provider} />
        </label>
        <label class="field">
          <span>Versements cumulés</span>
          <span class="input-suffix"><input type="text" inputmode="decimal" required bind:value={contributions} /><span>€</span></span>
        </label>
      </div>
    {/if}

    {#if isProvision}
      <p class="form-help">
        Une provision est une réserve autonome, hors de vos comptes, pour une dépense future.
        Pour la financer, faites un virement depuis le compte de votre choix. Elle ne compte ni
        dans votre patrimoine ni dans vos investissements : c’est de la trésorerie réservée.
      </p>
    {:else}
    <section class="form-section">
      <div class="support-head">
        <div>
          <h3>Supports</h3>
          <p class="section-sub">La valeur actuelle est la somme des supports : {formatMoney(supportTotal)}.</p>
        </div>
        <button class="btn btn--soft btn--sm" type="button" onclick={addSupport}>
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />Ajouter un support
        </button>
      </div>

      {#if supports.length === 0}
        <p class="empty-inline">Aucun support. Ajoutez un ETF, un fonds, des liquidités ou un autre support.</p>
      {:else}
        <div class="supports-editor">
          <div class="support-edit-row support-edit-head" aria-hidden="true">
            <span>Support</span>
            <span>Valeur</span>
            <span>Couleur</span>
            <span></span>
          </div>
          {#each supports as support (support.key)}
            <div class="support-edit-row">
              <label class="field">
                <span class="sr-only">Nom du support</span>
                <input type="text" placeholder="Ex. ETF MSCI World" bind:value={support.name} />
              </label>
              <label class="field">
                <span class="sr-only">Valeur du support</span>
                <span class="input-suffix">
                  <input type="text" inputmode="decimal" bind:value={support.value} />
                  <span>€</span>
                </span>
              </label>
              <input type="color" bind:value={support.color} aria-label="Couleur du support" />
              {#if support.isCash}
                <span class="support-lock" title="Poche de liquidités liée aux transferts">
                  <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
                </span>
              {:else}
                <button class="icon-button icon-button--tiny" type="button" aria-label={`Supprimer le support ${support.name || "sans nom"}`} onclick={() => removeSupport(support.key)}>
                  <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </section>
    {/if}

    {#if !isProvision}
      <div class="envelope-form-summary">
        <span>Plus-value calculée</span>
        <strong>{formatMoney(supportTotal - contributionTotal)}</strong>
      </div>
    {/if}

    {#if usedCount > 0}
      <p class="form-help">
        {isProvision ? "Cette provision reçoit" : "Cette enveloppe reçoit"} {usedCount} {usedCount > 1 ? "transferts" : "transfert"}.
        La poche de liquidités doit être conservée et {isProvision ? "la provision" : "l’enveloppe"} ne peut pas être supprimée.
      </p>
    {/if}

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if editing}
        <button class="btn btn--danger" type="button" disabled={app.saving || usedCount > 0} onclick={() => void remove()}>
          <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Supprimer
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        {editing ? "Enregistrer" : isProvision ? "Créer la provision" : "Créer l’enveloppe"}
      </button>
    </div>
  </form>
</BaseModal>
