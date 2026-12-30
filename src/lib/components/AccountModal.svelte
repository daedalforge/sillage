<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountCurrentBalance,
    accountKindLabel,
    formatMoney,
    formatNumber,
    parseAmount,
  } from "../domain";
  import { app, closeModal, handleMutation, requestConfirm, showToast } from "../store.svelte";
  import type { Account, AccountKind } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    account,
    presetKind,
  }: {
    account?: Account;
    presetKind?: AccountKind;
  } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(account));
  const usedCount = $derived(
    account
      ? data.transactions.filter(
          (transaction) => transaction.accountId === account.id || transaction.toAccountId === account.id
        ).length
      : 0
  );
  const cashKinds: AccountKind[] = ["checking", "savings", "cash"];
  const assetKinds: AccountKind[] = ["vehicle", "property", "other_asset"];

  const initial = untrack(() => ({
    name: account?.name ?? "",
    kind: (account?.kind ?? presetKind ?? "checking") as AccountKind,
    provider: account?.provider ?? "",
    initialBalance: account ? formatNumber(account.initialBalance, 2) : "0,00",
    note: account?.note ?? "",
  }));

  let name = $state(initial.name);
  let kind = $state<AccountKind>(initial.kind);
  let provider = $state(initial.provider);
  let initialBalance = $state(initial.initialBalance);
  let note = $state(initial.note);
  let error = $state("");

  const isCashKind = $derived(cashKinds.includes(kind));
  const parsedInitial = $derived(parseAmount(initialBalance));
  const currentPreview = $derived(
    parsedInitial === null
      ? null
      : account
        ? accountCurrentBalance(data, account) + (parsedInitial - account.initialBalance)
        : parsedInitial
  );

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!name.trim()) {
      error = "Le nom du compte est obligatoire.";
      return;
    }
    if (parsedInitial === null) {
      error = "Le montant doit être un nombre valide.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveAccount({
        id: account?.id ?? null,
        name: name.trim(),
        kind,
        provider: provider.trim(),
        initialBalance: parsedInitial,
        note: note.trim(),
      })
    );
    if (!ok) return;
    showToast(editing ? "Compte modifié." : "Compte ajouté.");
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!account || usedCount > 0) return;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${account.name} » ?`,
        message: "Ce compte sera supprimé définitivement.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() => api.deleteAccount(account.id));
    if (!ok) return;
    showToast("Compte supprimé.");
    closeModal();
  }
</script>

<BaseModal labelId="account-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">{accountKindLabel(kind)}</p>
        <h2 id="account-modal-title">{editing ? "Modifier le compte" : "Ajouter un compte"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <label class="field">
      <span>Type</span>
      <select bind:value={kind} disabled={usedCount > 0}>
        <optgroup label="Comptes">
          {#each cashKinds as option (option)}
            <option value={option}>{accountKindLabel(option)}</option>
          {/each}
        </optgroup>
        <optgroup label="Biens">
          {#each assetKinds as option (option)}
            <option value={option}>{accountKindLabel(option)}</option>
          {/each}
        </optgroup>
      </select>
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Nom</span>
        <input type="text" required maxlength="80" placeholder="Ex. Compte courant" bind:value={name} />
      </label>
      <label class="field">
        <span>{isCashKind ? "Solde initial" : "Valeur estimée"}</span>
        <span class="input-suffix">
          <input type="text" inputmode="decimal" placeholder="0,00" bind:value={initialBalance} />
          <span>€</span>
        </span>
      </label>
    </div>

    {#if isCashKind}
      <div class="account-balance-preview">
        <div>
          <span>Solde actuel calculé</span>
          <small>Solde initial + opérations du compte</small>
        </div>
        <strong>{currentPreview === null ? "—" : formatMoney(currentPreview, 2)}</strong>
      </div>
    {:else}
      <p class="form-help">La valeur estimée d’un bien est saisie manuellement.</p>
    {/if}

    {#if isCashKind}
      <label class="field">
        <span>Établissement <em>facultatif</em></span>
        <input type="text" placeholder="Ex. BoursoBank" bind:value={provider} />
      </label>
    {/if}

    <label class="field">
      <span>Note <em>facultatif</em></span>
      <textarea rows="2" placeholder="Un détail à retenir…" bind:value={note}></textarea>
    </label>

    {#if usedCount > 0}
      <p class="form-help">
        Ce compte est utilisé par {usedCount} {usedCount > 1 ? "opérations" : "opération"}. Son type ne peut plus changer et
        il ne peut pas être supprimé tant que ces opérations existent.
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
        {editing ? "Enregistrer" : "Créer le compte"}
      </button>
    </div>
  </form>
</BaseModal>
