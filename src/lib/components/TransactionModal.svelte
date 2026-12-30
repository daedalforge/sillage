<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountCurrentBalance,
    cashAccounts,
    categoriesOf,
    defaultCashAccount,
    envelopeKindLabel,
    formatMoney,
    formatNumber,
    isRecurringTransaction,
    labelSuggestions,
    parseAmount,
    recurrencePresetFromTransaction,
  } from "../domain";
  import type { LabelSuggestion } from "../domain";
  import { app, closeModal, handleMutation, navigate, openModal, requestConfirm, showToast } from "../store.svelte";
  import type {
    Transaction,
    TransactionInput,
    TransactionKind,
  } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    transaction,
    preset,
  }: {
    transaction?: Transaction;
    preset?: Partial<TransactionInput>;
  } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(transaction));
  const sourceAccounts = $derived(cashAccounts(data));
  const initial = untrack(() => ({
    kind: (transaction?.kind ?? preset?.kind ?? "expense") as TransactionKind,
    date:
      transaction?.date ??
      preset?.date ??
      (app.month === data.currentMonth ? data.today : `${app.month}-01`),
    label: transaction?.label ?? preset?.label ?? "",
    amount: transaction
      ? formatNumber(transaction.amount, 2)
      : preset?.amount
        ? formatNumber(preset.amount, 2)
        : "",
    accountId: String(
      transaction?.accountId ?? preset?.accountId ?? defaultCashAccount(data)?.id ?? ""
    ),
    categoryId: transaction?.categoryId
      ? String(transaction.categoryId)
      : preset?.categoryId
        ? String(preset.categoryId)
        : "",
    destination: transaction?.toAccountId
      ? `account:${transaction.toAccountId}`
      : transaction?.toEnvelopeId
        ? `envelope:${transaction.toEnvelopeId}`
        : preset?.toAccountId
          ? `account:${preset.toAccountId}`
          : preset?.toEnvelopeId
            ? `envelope:${preset.toEnvelopeId}`
            : "",
    creditId: transaction?.creditId
      ? String(transaction.creditId)
      : preset?.creditId
        ? String(preset.creditId)
        : "",
    note: transaction?.note ?? "",
  }));

  let kind = $state<TransactionKind>(initial.kind);
  let date = $state(initial.date);
  let label = $state(initial.label);
  let amount = $state(initial.amount);
  let accountId = $state(initial.accountId);
  let categoryId = $state(initial.categoryId);
  let destination = $state(initial.destination);
  let creditId = $state(initial.creditId);
  let note = $state(initial.note);
  let error = $state("");
  let labelMatchesOpen = $state(false);
  let activeSuggestion = $state(-1);
  let labelSuggestRoot: HTMLDivElement;
  let labelList = $state<HTMLUListElement>();

  const categories = $derived(kind === "income" ? categoriesOf(data, "income") : categoriesOf(data, "expense"));
  const labelMatches = $derived(labelSuggestions(data, kind, label));
  const showLabelMatches = $derived(labelMatchesOpen && label.trim().length > 0);
  const destinationOptions = $derived.by(() => {
    const options: Array<{ value: string; label: string }> = [];
    const sourceId = Number(accountId);
    for (const account of sourceAccounts) {
      if (account.id === sourceId) continue;
      options.push({
        value: `account:${account.id}`,
        label: `Compte ${account.name}, ${formatMoney(accountCurrentBalance(data, account))}`,
      });
    }
    for (const envelope of data.envelopes) {
      options.push({
        value: `envelope:${envelope.id}`,
        label: `${envelopeKindLabel(envelope.kind)} ${envelope.name}`,
      });
    }
    return options;
  });
  const destinationIsProvision = $derived.by(() => {
    if (kind !== "transfer" || !destination.startsWith("envelope:")) return false;
    const envelopeId = Number(destination.split(":")[1]);
    return data.envelopes.find((envelope) => envelope.id === envelopeId)?.kind === "provision";
  });

  $effect(() => {
    if (!showLabelMatches || activeSuggestion < 0) return;
    labelList?.querySelectorAll<HTMLElement>('[role="option"]')[activeSuggestion]?.scrollIntoView({
      block: "nearest",
    });
  });

  function closeLabelMatches(): void {
    labelMatchesOpen = false;
    activeSuggestion = -1;
  }

  function handleLabelInput(event: Event & { currentTarget: HTMLInputElement }): void {
    label = event.currentTarget.value;
    activeSuggestion = -1;
    labelMatchesOpen = label.trim().length > 0;
  }

  function handleLabelKeydown(event: KeyboardEvent): void {
    if (!showLabelMatches) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeLabelMatches();
      return;
    }
    if (event.key === "Tab") {
      closeLabelMatches();
      return;
    }
    if (labelMatches.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeSuggestion = activeSuggestion < labelMatches.length - 1 ? activeSuggestion + 1 : 0;
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      activeSuggestion = activeSuggestion > 0 ? activeSuggestion - 1 : labelMatches.length - 1;
    } else if (event.key === "Enter" && activeSuggestion >= 0) {
      event.preventDefault();
      const suggestion = labelMatches[activeSuggestion];
      if (suggestion) applyLabelSuggestion(suggestion);
    }
  }

  function handleLabelBlur(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && labelSuggestRoot && !labelSuggestRoot.contains(next)) closeLabelMatches();
  }

  function handleWindowPointerDown(event: PointerEvent): void {
    if (!showLabelMatches) return;
    const target = event.target as Node | null;
    if (target && labelSuggestRoot && !labelSuggestRoot.contains(target)) closeLabelMatches();
  }

  function applyLabelSuggestion(suggestion: LabelSuggestion): void {
    label = suggestion.label;
    if (
      suggestion.categoryId !== null &&
      categories.some((category) => category.id === suggestion.categoryId)
    ) {
      categoryId = String(suggestion.categoryId);
    }
    if (kind === "expense") {
      creditId =
        suggestion.creditId !== null && data.credits.some((credit) => credit.id === suggestion.creditId)
          ? String(suggestion.creditId)
          : "";
    }
    note = suggestion.note;
    closeLabelMatches();
  }

  function selectKind(next: TransactionKind): void {
    if (kind === next) return;
    kind = next;
    categoryId = "";
    creditId = "";
    closeLabelMatches();
    if (next !== "transfer") destination = "";
  }

  function changeAccount(next: string): void {
    accountId = next;
    if (kind === "transfer" && destination === `account:${next}`) destination = "";
  }

  function payload(): TransactionInput | null {
    const parsedAmount = parseAmount(amount);
    if (!label.trim()) {
      error = "Le libellé est obligatoire.";
      return null;
    }
    if (parsedAmount === null || parsedAmount <= 0) {
      error = "Le montant doit être un nombre strictement positif.";
      return null;
    }
    if (!accountId) {
      error = "Choisissez un compte.";
      return null;
    }
    if (kind !== "transfer" && !categoryId) {
      error = "Choisissez une catégorie.";
      return null;
    }
    if (kind === "transfer" && !destination) {
      error = "Choisissez une destination pour le transfert.";
      return null;
    }
    const [destinationType, destinationId] = destination.split(":");
    return {
      id: transaction?.id ?? null,
      date,
      label: label.trim(),
      amount: parsedAmount,
      kind,
      categoryId: kind === "transfer" ? null : Number(categoryId),
      accountId: Number(accountId),
      toAccountId: kind === "transfer" && destinationType === "account" ? Number(destinationId) : null,
      toEnvelopeId: kind === "transfer" && destinationType === "envelope" ? Number(destinationId) : null,
      creditId: kind === "expense" && creditId ? Number(creditId) : null,
      note: note.trim(),
      recurring: transaction?.recurring ?? false,
    };
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    const input = payload();
    if (!input) return;
    const ok = await handleMutation(() => api.saveTransaction(input));
    if (!ok) return;
    showToast(editing ? "Opération modifiée." : "Opération ajoutée.");
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!transaction) return;
    const confirmed = await requestConfirm({
      title: `Supprimer « ${transaction.label} » ?`,
      message: "Cette opération sera retirée du journal et le solde du compte sera mis à jour.",
      confirmLabel: "Supprimer",
      tone: "danger",
    });
    if (!confirmed) return;
    const ok = await handleMutation(() => api.deleteTransaction(transaction.id));
    if (!ok) return;
    showToast("Opération supprimée.");
    closeModal();
  }
</script>

<svelte:window onpointerdown={handleWindowPointerDown} />

<BaseModal labelId="transaction-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Mouvement</p>
        <h2 id="transaction-modal-title">{editing ? "Modifier le mouvement" : "Ajouter un mouvement"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if sourceAccounts.length === 0}
      <p class="form-error">Ajoutez d’abord un compte courant, un livret ou des espèces pour saisir une opération.</p>
    {/if}

    <fieldset class="type-switch">
      <legend class="sr-only">Type d’opération</legend>
      <label class="type-option"><input type="radio" name="operation-kind" value="expense" checked={kind === "expense"} onchange={() => selectKind("expense")} /><span>Dépense</span></label>
      <label class="type-option"><input type="radio" name="operation-kind" value="income" checked={kind === "income"} onchange={() => selectKind("income")} /><span>Revenu</span></label>
      <label class="type-option"><input type="radio" name="operation-kind" value="transfer" checked={kind === "transfer"} onchange={() => selectKind("transfer")} /><span>Transfert</span></label>
    </fieldset>

    <label class="amount-field">
      <span>Montant</span>
      <span class="amount-input">
        <input type="text" inputmode="decimal" placeholder="0,00" required bind:value={amount} aria-label="Montant de l’opération" />
        <span>€</span>
      </span>
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Date</span>
        <input type="date" required bind:value={date} />
      </label>
      <label class="field">
        <span>Compte</span>
        <select value={accountId} onchange={(event) => changeAccount(event.currentTarget.value)} disabled={sourceAccounts.length === 0} aria-label="Compte de l’opération">
          {#each sourceAccounts as account (account.id)}
            <option value={String(account.id)}>{account.name}, {formatMoney(accountCurrentBalance(data, account))}</option>
          {/each}
        </select>
      </label>
    </div>

    <div class="field">
      <label for="transaction-label">Libellé</label>
      <div class="label-suggest" bind:this={labelSuggestRoot}>
        <input
          id="transaction-label"
          type="text"
          required
          placeholder={kind === "transfer" ? "Ex. Virement vers Livret A" : "Ex. Carrefour Market"}
          autocomplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showLabelMatches}
          aria-controls={showLabelMatches && labelMatches.length > 0
            ? "transaction-label-options"
            : undefined}
          aria-activedescendant={showLabelMatches && activeSuggestion >= 0
            ? `transaction-label-option-${activeSuggestion}`
            : undefined}
          value={label}
          oninput={handleLabelInput}
          onkeydown={handleLabelKeydown}
          onblur={handleLabelBlur}
        />
        {#if showLabelMatches}
          {#if labelMatches.length > 0}
            <ul
              id="transaction-label-options"
              class="label-suggest-list"
              role="listbox"
              aria-label="Libellés existants"
              bind:this={labelList}
            >
              {#each labelMatches as suggestion, index (suggestion.label)}
                <li
                  id={`transaction-label-option-${index}`}
                  class={`label-suggest-option${index === activeSuggestion ? " is-active" : ""}`}
                  role="option"
                  aria-selected={index === activeSuggestion}
                  onmousedown={(event) => event.preventDefault()}
                  onclick={() => applyLabelSuggestion(suggestion)}
                  onkeydown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      applyLabelSuggestion(suggestion);
                    }
                  }}
                >
                  {suggestion.label}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="label-suggest-empty">
              Aucun libellé existant ne commence par « {label.trim()} ». Ce nouveau libellé sera
              créé avec l’opération.
            </p>
          {/if}
        {/if}
      </div>
    </div>

    {#if kind === "transfer"}
      <label class="field">
        <span>Vers</span>
        <select bind:value={destination} required aria-label="Destination du transfert">
          <option value="" disabled>Choisir une destination</option>
          {#each destinationOptions as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <p class="form-help">
        {#if destinationIsProvision}
          Ce virement sort l’argent du compte source et l’ajoute à la provision, sans créer de
          dépense.
        {:else}
          Un transfert déplace de l’argent sans compter comme une dépense dans votre budget.
        {/if}
      </p>
    {:else}
      <label class="field">
        <span>Catégorie</span>
        <select bind:value={categoryId} required aria-label="Catégorie de l’opération">
          <option value="" disabled>Choisir une catégorie</option>
          {#each categories as category (category.id)}
            <option value={String(category.id)}>{category.name}</option>
          {/each}
        </select>
      </label>
    {/if}

    {#if kind === "expense"}
      <label class="field">
        <span>Crédit remboursé <em>facultatif</em></span>
        <select bind:value={creditId} aria-label="Crédit remboursé par cette opération">
          <option value="">Aucun crédit associé</option>
          {#each data.credits as credit (credit.id)}
            <option value={String(credit.id)}>{credit.name} — {formatMoney(credit.remaining)} restants</option>
          {/each}
        </select>
      </label>
    {/if}

    <label class="field">
      <span>Note <em>facultatif</em></span>
      <textarea rows="2" placeholder="Un détail à retenir plus tard…" bind:value={note}></textarea>
    </label>

    {#if transaction?.recurrenceId}
      <p class="form-help">
        Cette opération a été enregistrée par une récurrence. Modifiez la récurrence pour changer les prochaines échéances.
      </p>
    {:else}
      <p class="form-help">Une opération qui revient ? Elle se gère dans les récurrences.</p>
      {#if transaction && !isRecurringTransaction(transaction)}
        <button
          class="link-button"
          type="button"
          onclick={() =>
            openModal({
              type: "recurrence",
              preset: recurrencePresetFromTransaction(transaction),
            })}
        >
          Créer une récurrence avec les champs de cette opération
        </button>
      {/if}
    {/if}
    <button class="link-button" type="button" onclick={() => navigate("recurrences")}>
      Ouvrir les récurrences
    </button>

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if editing}
        <button class="btn btn--danger" type="button" disabled={app.saving} onclick={() => void remove()}>
          <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Supprimer
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving || sourceAccounts.length === 0}>
        {editing ? "Enregistrer" : "Ajouter l’opération"}
      </button>
    </div>
  </form>
</BaseModal>
