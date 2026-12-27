<script lang="ts">
  import { X } from "@lucide/svelte";
  import {
    creditSchedule,
    formatMoney,
    formatMonthLong,
    formatPaymentDate,
    monthShift,
    nextCreditPaymentDate,
  } from "../domain";
  import { app, closeModal, openModal } from "../store.svelte";
  import type { Credit } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let { credit }: { credit: Credit } = $props();
  const data = $derived(app.data!);
  const schedule = $derived(creditSchedule(credit, 12));
  const totalInterest = $derived(schedule.reduce((total, entry) => total + entry.interest, 0));
  const totalPrincipal = $derived(schedule.reduce((total, entry) => total + entry.principal, 0));
  const nextPayment = $derived(nextCreditPaymentDate(credit, data.today));
  const creditCategory = $derived(data.categories.find((category) => category.name.toLowerCase() === "crédits"));

  function recordPayment(): void {
    openModal({
      type: "transaction",
      preset: {
        kind: "expense",
        date: nextPayment,
        label: credit.name,
        amount: credit.monthlyPayment,
        categoryId: creditCategory?.id ?? null,
        creditId: credit.id,
      },
    });
  }
</script>

<BaseModal labelId="credit-schedule-modal-title" wide>
  <div class="modal-form">
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Échéancier</p>
        <h2 id="credit-schedule-modal-title">{credit.name}</h2>
        <p class="section-sub">
          Prochaine échéance : {formatPaymentDate(nextPayment)}. Fin prévue : {formatMonthLong(credit.endDate.slice(0, 7)).toLowerCase()}.
        </p>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <div class="credit-schedule-summary">
      <div><span>Capital restant dû</span><strong>{formatMoney(credit.remaining)}</strong></div>
      <div><span>Capital remboursé sur 12 mois</span><strong>{formatMoney(totalPrincipal)}</strong></div>
      <div><span>Intérêts sur 12 mois</span><strong>{formatMoney(totalInterest)}</strong></div>
    </div>

    <div class="credit-schedule-table">
      <table class="ledger">
        <thead>
          <tr>
            <th scope="col">Mois</th>
            <th scope="col" class="num">Intérêts</th>
            <th scope="col" class="num">Capital</th>
            <th scope="col" class="num">Restant dû</th>
          </tr>
        </thead>
        <tbody>
          {#each schedule as entry, index}
            <tr>
              <td>{formatMonthLong(monthShift(data.currentMonth, index))}</td>
              <td class="num">{formatMoney(entry.interest)}</td>
              <td class="num">{formatMoney(entry.principal)}</td>
              <td class="num">{formatMoney(entry.remaining)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <p class="fine-print">
      Échéancier indicatif calculé à partir de la mensualité et du taux saisis. Les intérêts sont une dépense ;
      le capital rembourse la dette.
    </p>

    <div class="dialog-actions">
      <button class="btn btn--outline" type="button" onclick={closeModal}>Fermer</button>
      <button class="btn btn--primary" type="button" onclick={recordPayment}>Saisir l’échéance</button>
    </div>
  </div>
</BaseModal>
