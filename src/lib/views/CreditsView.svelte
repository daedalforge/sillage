<script lang="ts">
  import { ArrowDownRight, Info, Pencil, Plus } from "@lucide/svelte";
  import Chart from "../components/Chart.svelte";
  import { makeAxis, type LineChartSpec } from "../charts";
  import { creditIcon } from "../creditIcons";
  import {
    creditPaidPercent,
    creditSchedule,
    formatMonthLong,
    formatMoney,
    formatPaymentDate,
    formatPercent,
    monthTransactions,
    monthShift,
    nextCreditPaymentDate,
    plural,
    projectionXAxis,
    totalCreditMonthlyPayment,
    totalCreditRemaining,
  } from "../domain";
  import { app, openModal } from "../store.svelte";

  const data = $derived(app.data!);
  const totalInitial = $derived(data.credits.reduce((total, credit) => total + credit.initialAmount, 0));
  const totalRemaining = $derived(totalCreditRemaining(data));
  const totalMonthly = $derived(totalCreditMonthlyPayment(data));
  const paidPercent = $derived(totalInitial > 0 ? ((totalInitial - totalRemaining) / totalInitial) * 100 : 0);
  const nextPaymentDate = $derived(
    data.credits
      .map((credit) => nextCreditPaymentDate(credit, data.today))
      .sort((a, b) => a.localeCompare(b))[0]
  );
  const lastEndDate = $derived(
    data.credits.map((credit) => credit.endDate).sort((a, b) => b.localeCompare(a))[0]
  );
  const principalPaidThisMonth = $derived(
    monthTransactions(data, data.currentMonth)
      .filter((transaction) => transaction.creditId != null)
      .reduce((total, transaction) => total + (transaction.creditPrincipal || 0), 0)
  );

  const months = $derived.by(() => {
    const list: string[] = [data.currentMonth];
    for (let index = 1; index <= 12; index += 1) list.push(monthShift(data.currentMonth, index));
    return list;
  });
  const schedules = $derived(data.credits.map((credit) => creditSchedule(credit, 12)));
  const debtSeries = $derived.by(() => {
    const values = [totalRemaining];
    let current = totalRemaining;
    for (let month = 0; month < 12; month += 1) {
      const principal = schedules.reduce((total, schedule) => total + (schedule[month]?.principal || 0), 0);
      current = Math.max(0, current - principal);
      values.push(Math.round(current * 100) / 100);
    }
    return values;
  });
  const afterTwelveMonths = $derived(debtSeries[debtSeries.length - 1]);
  const debtAxis = $derived(makeAxis([0, ...debtSeries], 5));
  const debtChart: LineChartSpec = $derived.by(() => ({
    theme: "light",
    series: [{ values: debtSeries, active: true, label: formatMoney(afterTwelveMonths) }],
    yMin: debtAxis.min,
    yMax: debtAxis.max,
    yTicks: debtAxis.ticks,
    xTicks: projectionXAxis(months),
    area: true,
    endLabels: true,
    left: 38,
    right: 68,
    bottom: 26,
  }));

  function badgeClass(icon: string): string {
    if (icon === "car") return "credit-badge--blue";
    if (icon === "laptop") return "credit-badge--gold";
    if (icon === "user") return "credit-badge--green";
    return "";
  }
</script>

<section class="view is-active" data-view-panel="credits">
  <div class="credit-top">
    <article class="panel credit-overview">
      <header class="section-head">
        <div>
          <p class="eyebrow">Capital restant dû</p>
          <p class="figure-xl">{formatMoney(totalRemaining)}</p>
          <p class="section-sub">
            sur {formatMoney(totalInitial)} empruntés. {formatPercent(paidPercent, 0)} déjà remboursé.
          </p>
        </div>
        {#if data.credits.length > 0 && principalPaidThisMonth > 0}
          <span class="status status--good">
            <ArrowDownRight size={13} strokeWidth={1.8} aria-hidden="true" />
            −{formatMoney(principalPaidThisMonth)} ce mois
          </span>
        {/if}
      </header>
      <div class="meter meter--lg" aria-hidden="true">
        <span style={`width: ${Math.min(100, paidPercent)}%`}></span>
      </div>
      <div class="credit-facts">
        <div><span>Mensualités</span><strong>{formatMoney(totalMonthly)} / mois</strong></div>
        <div><span>Prochaine échéance</span><strong>{nextPaymentDate ? formatPaymentDate(nextPaymentDate) : "—"}</strong></div>
        <div><span>Fin du dernier crédit</span><strong>{lastEndDate ? formatMonthLong(lastEndDate.slice(0, 7)).toLowerCase() : "—"}</strong></div>
      </div>
    </article>

    <article class="panel debt-trajectory-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">
            {#if data.credits.length > 0}
              Dans 12 mois, {formatMoney(afterTwelveMonths)} restants
            {:else}
              Votre trajectoire de remboursement
            {/if}
          </h2>
          <p class="section-sub">
            {#if data.credits.length > 0}
              Si vous poursuivez les échéances actuelles.
            {:else}
              Ajoutez un crédit pour visualiser sa fin.
            {/if}
          </p>
        </div>
      </header>
      {#if data.credits.length > 0}
        <Chart spec={debtChart} label="Projection du capital restant dû sur douze mois." className="chart-wrap--debt" />
      {:else}
        <div class="chart-empty">Aucun crédit en cours.</div>
      {/if}
    </article>
  </div>

  <header class="credit-section-head">
    <div>
      <h2 class="section-title">Vos crédits</h2>
      <p class="section-sub">
        {data.credits.length} {plural(data.credits.length, "crédit", "crédits")} en cours. Les intérêts des mensualités sont déjà intégrés au budget.
      </p>
    </div>
    <button class="btn btn--outline btn--sm" type="button" onclick={() => openModal({ type: "credit" })}>
      <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un crédit
    </button>
  </header>

  {#if data.credits.length === 0}
    <article class="panel">
      <div class="empty-state empty-state--panel">
        <span class="empty-icon"><Info size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <strong>Aucun crédit en cours</strong>
        <span>Ajoutez un crédit auto, un crédit ordinateur ou un prêt personnel pour suivre son capital restant dû.</span>
        <button class="btn btn--soft btn--sm empty-action" type="button" onclick={() => openModal({ type: "credit" })}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un crédit
        </button>
      </div>
    </article>
  {:else}
    <div class="credit-grid">
      {#each data.credits as credit (credit.id)}
        {const Icon = $derived(creditIcon(credit.icon))}
        {const paid = $derived(creditPaidPercent(credit))}
        {const nextPayment = $derived(nextCreditPaymentDate(credit, data.today))}
        <article class="panel credit-card">
          <header class="credit-card-head">
            <div class="credit-identity">
              <span class={`credit-badge ${badgeClass(credit.icon)}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div><h2>{credit.name}</h2><p>{credit.lender || "Crédit"}</p></div>
            </div>
            <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${credit.name}`} onclick={() => openModal({ type: "credit", credit })}>
              <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </header>
          <div class="credit-remaining">
            <span>Reste à rembourser</span>
            <strong>{formatMoney(credit.remaining)}</strong>
            <small>sur {formatMoney(credit.initialAmount)}</small>
          </div>
          <div class="meter meter--thin"><span style={`width: ${paid}%`}></span></div>
          <div class="credit-progress">
            <span>{formatPercent(paid, 0)} remboursé</span>
            <span>Fin {formatMonthLong(credit.endDate.slice(0, 7)).toLowerCase()}</span>
          </div>
          <dl class="credit-detail">
            <div><dt>Mensualité</dt><dd>{formatMoney(credit.monthlyPayment)}</dd></div>
            <div><dt>Taux</dt><dd>{formatPercent(credit.rate, 1)}</dd></div>
            <div><dt>Prochaine échéance</dt><dd>{formatPaymentDate(nextPayment)}</dd></div>
          </dl>
          <button class="link-button credit-link" type="button" onclick={() => openModal({ type: "credit-schedule", credit })}>
            Voir l’échéancier
          </button>
        </article>
      {/each}
    </div>
  {/if}
  <p class="fine-print credit-note">
    <Info size={14} strokeWidth={1.75} aria-hidden="true" />
    Un paiement de crédit apparaît dans votre budget. Seule la part d’intérêts est une dépense ; la part de capital rembourse votre dette.
  </p>
</section>
