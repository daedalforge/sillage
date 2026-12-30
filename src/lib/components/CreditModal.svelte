<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import { addMonthsIso, formatNumber, parseAmount } from "../domain";
  import { app, closeModal, handleMutation, requestConfirm, showToast } from "../store.svelte";
  import type { Credit } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let { credit }: { credit?: Credit } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(credit));
  const usedCount = $derived(
    credit ? data.transactions.filter((transaction) => transaction.creditId === credit.id).length : 0
  );
  const initial = untrack(() => ({
    name: credit?.name ?? "",
    lender: credit?.lender ?? "",
    initialAmount: credit ? formatNumber(credit.initialAmount, 2) : "",
    remaining: credit ? formatNumber(credit.remaining, 2) : "",
    rate: credit ? formatNumber(credit.rate, 2) : "0,00",
    monthlyPayment: credit ? formatNumber(credit.monthlyPayment, 2) : "",
    startDate: credit?.startDate ?? data.today,
    endDate: credit?.endDate ?? addMonthsIso(data.today, 12),
    icon: credit?.icon ?? "credit-card",
  }));
  let name = $state(initial.name);
  let lender = $state(initial.lender);
  let initialAmount = $state(initial.initialAmount);
  let remaining = $state(initial.remaining);
  let rate = $state(initial.rate);
  let monthlyPayment = $state(initial.monthlyPayment);
  let startDate = $state(initial.startDate);
  let endDate = $state(initial.endDate);
  let icon = $state(initial.icon);
  let error = $state("");

  const iconOptions = [
    { value: "car", label: "Véhicule" },
    { value: "laptop", label: "Ordinateur" },
    { value: "user", label: "Prêt personnel" },
    { value: "credit-card", label: "Autre crédit" },
  ];

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!name.trim()) {
      error = "Le nom du crédit est obligatoire.";
      return;
    }
    const values = {
      initialAmount: parseAmount(initialAmount),
      remaining: parseAmount(remaining),
      rate: parseAmount(rate),
      monthlyPayment: parseAmount(monthlyPayment),
    };
    if (Object.values(values).some((value) => value === null)) {
      error = "Les montants et le taux doivent être des nombres valides.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveCredit({
        id: credit?.id ?? null,
        name: name.trim(),
        lender: lender.trim(),
        initialAmount: values.initialAmount as number,
        remaining: values.remaining as number,
        rate: values.rate as number,
        monthlyPayment: values.monthlyPayment as number,
        startDate,
        endDate,
        icon,
      })
    );
    if (!ok) return;
    showToast(editing ? "Crédit modifié." : "Crédit ajouté.");
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!credit || usedCount > 0) return;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${credit.name} » ?`,
        message: "Ce crédit sera retiré définitivement.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() => api.deleteCredit(credit.id));
    if (!ok) return;
    showToast("Crédit supprimé.");
    closeModal();
  }
</script>

<BaseModal labelId="credit-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Passif</p>
        <h2 id="credit-modal-title">{editing ? "Modifier le crédit" : "Ajouter un crédit"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <div class="form-grid">
      <label class="field">
        <span>Nom</span>
        <input type="text" required maxlength="80" placeholder="Ex. Crédit auto" bind:value={name} />
      </label>
      <label class="field">
        <span>Prêteur <em>facultatif</em></span>
        <input type="text" maxlength="80" placeholder="Ex. BoursoBank" bind:value={lender} />
      </label>
    </div>

    <label class="field">
      <span>Type de crédit</span>
      <select bind:value={icon}>
        {#each iconOptions as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
    </label>

    <div class="form-grid">
      <label class="field">
        <span>Capital emprunté</span>
        <span class="input-suffix"><input type="text" inputmode="decimal" required bind:value={initialAmount} /><span>€</span></span>
      </label>
      <label class="field">
        <span>Capital restant dû</span>
        <span class="input-suffix"><input type="text" inputmode="decimal" required bind:value={remaining} /><span>€</span></span>
      </label>
    </div>

    <div class="form-grid">
      <label class="field">
        <span>Taux annuel</span>
        <span class="input-suffix"><input type="text" inputmode="decimal" bind:value={rate} /><span>%</span></span>
      </label>
      <label class="field">
        <span>Mensualité</span>
        <span class="input-suffix"><input type="text" inputmode="decimal" required bind:value={monthlyPayment} /><span>€</span></span>
      </label>
    </div>

    <div class="form-grid">
      <label class="field">
        <span>Début</span>
        <input type="date" required bind:value={startDate} />
      </label>
      <label class="field">
        <span>Fin</span>
        <input type="date" required bind:value={endDate} />
      </label>
    </div>

    <p class="form-help">
      Le capital restant dû est mis à jour quand une opération de catégorie « Crédits » est associée à ce crédit.
    </p>

    {#if usedCount > 0}
      <p class="form-help">
        Ce crédit est lié à {usedCount} {usedCount > 1 ? "opérations" : "opération"}. Il ne peut pas être supprimé tant que
        ces opérations existent.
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
        {editing ? "Enregistrer" : "Créer le crédit"}
      </button>
    </div>
  </form>
</BaseModal>
