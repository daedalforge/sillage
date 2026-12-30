<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountCurrentBalance,
    advanceRecurrenceDate,
    cashAccounts,
    categoriesOf,
    defaultCashAccount,
    envelopeKindLabel,
    formatDateShort,
    formatMoney,
    formatNumber,
    parseAmount,
    RECURRENCE_FREQUENCY_LABELS,
  } from "../domain";
  import { app, closeModal, handleMutation, requestConfirm, showToast } from "../store.svelte";
  import type {
    Recurrence,
    RecurrenceFrequency,
    RecurrenceInput,
    TransactionKind,
  } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    recurrence,
    preset,
  }: { recurrence?: Recurrence; preset?: Partial<RecurrenceInput> } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(recurrence));
  const sourceAccounts = $derived(cashAccounts(data));
  const sourceTransaction = $derived(
    preset?.sourceTransactionId != null
      ? data.transactions.find((transaction) => transaction.id === preset.sourceTransactionId)
      : undefined
  );
  const initial = untrack(() => {
    const initialKind = (recurrence?.kind ?? preset?.kind ?? "expense") as TransactionKind;
    const initialFrequency = (recurrence?.frequency ?? preset?.frequency ?? "monthly") as RecurrenceFrequency;
    const initialNextDate = recurrence?.nextDate
      ? recurrence.nextDate
      : preset?.nextDate
        ? preset.nextDate
        : sourceTransaction
          ? advanceRecurrenceDate(sourceTransaction.date, initialFrequency)
          : data.today;
    return {
      kind: initialKind,
      label: recurrence?.label ?? preset?.label ?? "",
      amount: recurrence
        ? formatNumber(recurrence.amount, 2)
        : preset?.amount != null
          ? formatNumber(preset.amount, 2)
          : "",
      accountId: String(recurrence?.accountId ?? preset?.accountId ?? defaultCashAccount(data)?.id ?? ""),
      categoryId: recurrence?.categoryId
        ? String(recurrence.categoryId)
        : preset?.categoryId != null
          ? String(preset.categoryId)
          : "",
      destination: recurrence?.toAccountId
        ? `account:${recurrence.toAccountId}`
        : recurrence?.toEnvelopeId
          ? `envelope:${recurrence.toEnvelopeId}`
          : preset?.toAccountId
            ? `account:${preset.toAccountId}`
            : preset?.toEnvelopeId
              ? `envelope:${preset.toEnvelopeId}`
              : "",
      creditId: recurrence?.creditId
        ? String(recurrence.creditId)
        : preset?.creditId
          ? String(preset.creditId)
          : "",
      note: recurrence?.note ?? preset?.note ?? "",
      frequency: initialFrequency,
      nextDate: initialNextDate,
      nextDateAuto: !recurrence && preset?.sourceTransactionId != null,
      endDate: recurrence?.endDate ?? preset?.endDate ?? "",
      fixed: recurrence?.fixed ?? preset?.fixed ?? true,
    };
  });

  let kind = $state<TransactionKind>(initial.kind);
  let label = $state(initial.label);
  let amount = $state(initial.amount);
  let accountId = $state(initial.accountId);
  let categoryId = $state(initial.categoryId);
  let destination = $state(initial.destination);
  let creditId = $state(initial.creditId);
  let note = $state(initial.note);
  let frequency = $state<RecurrenceFrequency>(initial.frequency);
  let nextDate = $state(initial.nextDate);
  let nextDateAuto = $state(initial.nextDateAuto);
  let endDate = $state(initial.endDate);
  let fixed = $state(initial.fixed);
  let error = $state("");

  const categories = $derived(
    kind === "income" ? categoriesOf(data, "income") : categoriesOf(data, "expense")
  );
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

  function selectKind(next: TransactionKind): void {
    if (kind === next) return;
    kind = next;
    categoryId = "";
    creditId = "";
    if (next !== "transfer") destination = "";
  }

  function changeAccount(next: string): void {
    accountId = next;
    if (kind === "transfer" && destination === `account:${next}`) destination = "";
  }

  function changeFrequency(next: RecurrenceFrequency): void {
    frequency = next;
    if (nextDateAuto && sourceTransaction) {
      nextDate = advanceRecurrenceDate(sourceTransaction.date, next);
    }
  }

  function changeCredit(next: string): void {
    creditId = next;
    if (next) fixed = true;
  }

  function payload(): RecurrenceInput | null {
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
    if (!nextDate) {
      error = "Choisissez la prochaine échéance.";
      return null;
    }
    if (endDate && endDate < nextDate) {
      error = "La date de fin doit être postérieure ou égale à la prochaine échéance.";
      return null;
    }
    const [destinationType, destinationId] = destination.split(":");
    return {
      id: recurrence?.id ?? null,
      label: label.trim(),
      amount: parsedAmount,
      kind,
      categoryId: kind === "transfer" ? null : Number(categoryId),
      accountId: Number(accountId),
      toAccountId:
        kind === "transfer" && destinationType === "account" ? Number(destinationId) : null,
      toEnvelopeId:
        kind === "transfer" && destinationType === "envelope" ? Number(destinationId) : null,
      creditId: kind === "expense" && creditId ? Number(creditId) : null,
      note: note.trim(),
      frequency,
      nextDate,
      endDate: endDate || null,
      active: recurrence?.active ?? true,
      fixed: kind === "expense" && !creditId ? fixed : true,
      sourceTransactionId: recurrence ? null : preset?.sourceTransactionId ?? null,
    };
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    const input = payload();
    if (!input) return;
    const ok = await handleMutation(() => api.saveRecurrence(input));
    if (!ok) return;
    showToast(
      editing
        ? "Récurrence modifiée."
        : sourceTransaction
          ? "Récurrence créée et opération rattachée."
          : "Récurrence créée."
    );
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!recurrence) return;
    if (
      !(await requestConfirm({
        title: `Supprimer la récurrence « ${recurrence.label} » ?`,
        message: "Les opérations déjà enregistrées sont conservées.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() => api.deleteRecurrence(recurrence.id));
    if (!ok) return;
    showToast("Récurrence supprimée.");
    closeModal();
  }
</script>

<BaseModal labelId="recurrence-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Récurrence</p>
        <h2 id="recurrence-modal-title">
          {editing ? "Modifier la récurrence" : "Nouvelle récurrence"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if sourceAccounts.length === 0}
      <p class="form-error">
        Ajoutez d’abord un compte courant, un livret ou des espèces pour créer une récurrence.
      </p>
    {/if}

    {#if !editing && sourceTransaction}
      <p class="form-help">
        Les champs sont repris de l’opération « {sourceTransaction.label} » du
        {formatDateShort(sourceTransaction.date)} Elle sera rattachée à la récurrence ;
        la prochaine échéance est fixée après elle pour éviter un doublon.
      </p>
    {/if}

    <fieldset class="type-switch">
      <legend class="sr-only">Type de récurrence</legend>
      <label class="type-option">
        <input
          type="radio"
          name="recurrence-kind"
          value="expense"
          checked={kind === "expense"}
          disabled={Boolean(sourceTransaction)}
          onchange={() => selectKind("expense")}
        />
        <span>Dépense</span>
      </label>
      <label class="type-option">
        <input
          type="radio"
          name="recurrence-kind"
          value="income"
          checked={kind === "income"}
          disabled={Boolean(sourceTransaction)}
          onchange={() => selectKind("income")}
        />
        <span>Revenu</span>
      </label>
      <label class="type-option">
        <input
          type="radio"
          name="recurrence-kind"
          value="transfer"
          checked={kind === "transfer"}
          disabled={Boolean(sourceTransaction)}
          onchange={() => selectKind("transfer")}
        />
        <span>Transfert</span>
      </label>
    </fieldset>

    <label class="amount-field">
      <span>Montant</span>
      <span class="amount-input">
        <input
          type="text"
          inputmode="decimal"
          placeholder="0,00"
          required
          bind:value={amount}
          aria-label="Montant de la récurrence"
        />
        <span>€</span>
      </span>
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Prochaine échéance</span>
        <input
          type="date"
          required
          value={nextDate}
          oninput={(event) => {
            nextDate = event.currentTarget.value;
            nextDateAuto = false;
          }}
        />
      </label>
      <label class="field">
        <span>Compte</span>
        <select
          value={accountId}
          onchange={(event) => changeAccount(event.currentTarget.value)}
          disabled={sourceAccounts.length === 0}
          aria-label="Compte de la récurrence"
        >
          {#each sourceAccounts as account (account.id)}
            <option value={String(account.id)}>{account.name}, {formatMoney(accountCurrentBalance(data, account))}</option>
          {/each}
        </select>
      </label>
    </div>

    <label class="field">
      <span>Libellé</span>
      <input
        type="text"
        required
        placeholder={kind === "transfer" ? "Ex. Épargne mensuelle" : "Ex. Loyer"}
        bind:value={label}
      />
    </label>

    {#if kind === "transfer"}
      <label class="field">
        <span>Vers</span>
        <select bind:value={destination} required aria-label="Destination de la récurrence">
          <option value="" disabled>Choisir une destination</option>
          {#each destinationOptions as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <p class="form-help">
        {#if destinationIsProvision}
          Cette récurrence sort l’argent du compte source et l’ajoute à la provision, sans créer
          de dépense.
        {:else}
          Un transfert déplace de l’argent sans compter comme une dépense dans votre budget.
        {/if}
      </p>
    {:else}
      <label class="field">
        <span>Catégorie</span>
        <select bind:value={categoryId} required aria-label="Catégorie de la récurrence">
          <option value="" disabled>Choisir une catégorie</option>
          {#each categories as category (category.id)}
            <option value={String(category.id)}>{category.name}</option>
          {/each}
        </select>
      </label>
    {/if}

    <div class="form-grid">
      <label class="field">
        <span>Rythme</span>
        <select
          value={frequency}
          onchange={(event) => changeFrequency(event.currentTarget.value as RecurrenceFrequency)}
          aria-label="Fréquence de la récurrence"
        >
          {#each Object.entries(RECURRENCE_FREQUENCY_LABELS) as [value, frequencyLabel] (value)}
            <option {value}>{frequencyLabel}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>Fin <em>facultatif</em></span>
        <input type="date" bind:value={endDate} aria-label="Date de fin de la récurrence" />
      </label>
    </div>

    {#if kind === "expense"}
      <label class="field">
        <span>Crédit remboursé <em>facultatif</em></span>
        <select
          value={creditId}
          aria-label="Crédit remboursé par cette récurrence"
          onchange={(event) => changeCredit(event.currentTarget.value)}
        >
          <option value="">Aucun crédit associé</option>
          {#each data.credits as credit (credit.id)}
            <option value={String(credit.id)}>
              {credit.name} — {formatMoney(credit.remaining)} restants
            </option>
          {/each}
        </select>
      </label>
      <fieldset class="type-switch type-switch--spaced" aria-describedby="recurrence-fixed-help">
        <legend class="sr-only">Nature de la dépense</legend>
        <label class="type-option">
          <input
            type="radio"
            name="recurrence-fixed"
            value="fixed"
            checked={fixed}
            disabled={Boolean(creditId)}
            onchange={() => (fixed = true)}
          />
          <span>Charge fixe</span>
        </label>
        <label class="type-option">
          <input
            type="radio"
            name="recurrence-fixed"
            value="variable"
            checked={!fixed}
            disabled={Boolean(creditId)}
            onchange={() => (fixed = false)}
          />
          <span>Dépense variable</span>
        </label>
      </fieldset>
      <p class="form-help" id="recurrence-fixed-help">
        {#if creditId}
          Un remboursement de crédit reste une charge fixe.
        {:else}
          Une charge fixe entre dans le pré-calcul du reste à vivre ; une dépense variable reste à budgéter.
        {/if}
      </p>
    {/if}

    <label class="field">
      <span>Note <em>facultatif</em></span>
      <textarea rows="2" placeholder="Un détail à retenir plus tard…" bind:value={note}></textarea>
    </label>

    <p class="form-help">
      Les échéances ne sont pas créées automatiquement. Chaque échéance est confirmée dans
      l’onglet Récurrences : le solde et le budget ne changent qu’à ce moment-là.
    </p>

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
        {editing ? "Enregistrer" : "Créer la récurrence"}
      </button>
    </div>
  </form>
</BaseModal>
