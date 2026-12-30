<script lang="ts">
  import { ArrowDownRight, ArrowRight, ArrowUpRight } from "@lucide/svelte";
  import Chart from "../components/Chart.svelte";
  import { makeAxis, type LineChartSpec } from "../charts";
  import { creditIcon } from "../creditIcons";
  import {
    assetAccounts,
    assetsAndLiabilities,
    creditPaidPercent,
    currentNetWorthChange,
    envelopeValue,
    formatDateLong,
    formatMoney,
    formatMonthLong,
    formatMonthShort,
    investmentEnvelopes,
    netWorth,
    previousSnapshot,
    snapshotSeries,
    snapshotXAxis,
    treasurySummary,
    totalCreditMonthlyPayment,
    totalCreditRemaining,
  } from "../domain";
  import { app, navigate } from "../store.svelte";

  const data = $derived(app.data!);
  const totals = $derived(assetsAndLiabilities(data));
  const treasury = $derived(treasurySummary(data));
  const change = $derived(currentNetWorthChange(data));
  const previous = $derived(previousSnapshot(data));
  const snapshots = $derived(snapshotSeries(data, 12));
  const hasHistory = $derived(snapshots.length > 1);
  const axis = $derived(makeAxis(snapshots.map((snapshot) => snapshot.value), 4));
  const historyChart: LineChartSpec = $derived.by(() => ({
    theme: "light",
    series: [{ values: snapshots.map((snapshot) => snapshot.value), active: true }],
    yMin: axis.min,
    yMax: axis.max,
    yTicks: axis.ticks,
    xTicks: snapshotXAxis(snapshots.map((snapshot) => snapshot.month)),
    pointLabels: snapshots.map((snapshot) => formatMonthLong(snapshot.month)),
    area: true,
    left: 42,
    right: 12,
    bottom: 25,
  }));
  const historyFirst = $derived(snapshots[0]);
  const historyLast = $derived(snapshots[snapshots.length - 1]);
  const historyTitle = $derived(snapshots.length >= 12 ? "Un an de patrimoine net" : "Votre patrimoine dans le temps");
  const historySubtitle = $derived(
    historyFirst && historyLast && snapshots.length > 1
      ? `De ${formatMoney(historyFirst.value)} en ${formatMonthShort(historyFirst.month)} à ${formatMoney(historyLast.value)} aujourd’hui.`
      : "L’historique se construira au fil des mois."
  );

  const physicalAccounts = $derived(assetAccounts(data));
  const placements = $derived(investmentEnvelopes(data));

  const placementsAmount = $derived(placements.reduce((total, envelope) => total + envelopeValue(envelope), 0));
  const physicalAmount = $derived(physicalAccounts.reduce((total, account) => total + account.balance, 0));
  const allocations = $derived([
    {
      name: "Placements",
      amount: placementsAmount,
      color: "#1e4d3b",
      detail: placements.map((envelope) => `${envelope.name} ${formatMoney(envelopeValue(envelope))}`).join(", ") || "Aucun placement",
    },
    {
      name: "Biens",
      amount: physicalAmount,
      color: "#c7a356",
      detail: physicalAccounts.map((account) => `${account.name} ${formatMoney(account.balance)}`).join(", ") || "Aucun bien",
    },
  ]);

  function creditBadgeColor(icon: string): string {
    if (icon === "car") return "mini-badge--blue";
    if (icon === "laptop") return "mini-badge--gold";
    if (icon === "user") return "mini-badge--green";
    return "";
  }
</script>

<section class="view is-active" data-view-panel="patrimoine">
  <div class="wealth-top-grid">
    <article class="panel balance-panel">
      <header class="section-head">
        <div>
          <p class="eyebrow">Bilan au {formatDateLong(data.today)}</p>
          <h2 class="section-title">Ce que vous possédez, ce que vous devez</h2>
        </div>
        {#if previous}
          <span class={`status ${change >= 0 ? "status--good" : "status--warn"}`}>
            {#if change >= 0}
              <ArrowUpRight size={13} strokeWidth={1.8} aria-hidden="true" />
            {:else}
              <ArrowDownRight size={13} strokeWidth={1.8} aria-hidden="true" />
            {/if}
            {change >= 0 ? "+" : ""}{formatMoney(change)} ce mois
          </span>
        {/if}
      </header>
      <div class="balance-ledger">
        <div class="balance-row">
          <span class="balance-label"><i class="legend-dot legend-dot--forest"></i>Placements et biens</span>
          <strong>{formatMoney(totals.assets)}</strong>
        </div>
        <div class="balance-row">
          <span class="balance-label"><i class="legend-dot legend-dot--coral"></i>Passifs</span>
          <strong>− {formatMoney(totals.liabilities)}</strong>
        </div>
        <div class="balance-row balance-row--total">
          <span class="balance-label">Patrimoine net</span>
          <strong>{formatMoney(netWorth(data))}</strong>
        </div>
      </div>
      <p class="section-sub balance-note">
        Dont {formatMoney(totals.investments)} en placements et {formatMoney(totals.goods)} en biens.
        Les comptes et les provisions sont de la trésorerie : ils ne sont pas comptés ici.
      </p>
    </article>

    <article class="panel wealth-history-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">{historyTitle}</h2>
          <p class="section-sub">{historySubtitle}</p>
        </div>
      </header>
      {#if hasHistory}
        <Chart spec={historyChart} label="Évolution du patrimoine net sur les derniers mois." className="chart-wrap--history" />
      {:else}
        <div class="chart-empty">L’historique se construira au fil des mois.</div>
      {/if}
    </article>
  </div>

  <div class="wealth-detail-grid">
    <article class="panel allocation-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">D’où vient votre patrimoine</h2>
          <p class="section-sub">{formatMoney(totals.assets)} répartis en {allocations.length} familles.</p>
        </div>
        <button class="text-link" type="button" onclick={() => navigate("comptes")}>
          Voir les comptes <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>
      <div class="allocation-bar" aria-hidden="true">
        {#each allocations as allocation (allocation.name)}
          <span style={`width: ${totals.assets > 0 ? (allocation.amount / totals.assets) * 100 : 0}%; background: ${allocation.color}`}></span>
        {/each}
      </div>
      <div class="allocation-list">
        {#each allocations as allocation (allocation.name)}
          <div class="allocation-row">
            <span class="allocation-label">
              <i class="legend-dot" style={`background:${allocation.color}`}></i>
              <span><strong>{allocation.name}</strong><small>{allocation.detail}</small></span>
            </span>
            <strong class="allocation-amount">{formatMoney(allocation.amount)}</strong>
          </div>
        {/each}
      </div>
    </article>

    <article class="panel debts-panel">
      <header class="section-head">
        <div>
          <h2 class="section-title">Ce qu’il reste à rembourser</h2>
          <p class="section-sub">{formatMoney(totalCreditRemaining(data))} sur {formatMoney(data.credits.reduce((total, credit) => total + credit.initialAmount, 0))} empruntés.</p>
        </div>
        <button class="text-link" type="button" onclick={() => navigate("credits")}>
          Gérer les crédits <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>
      {#if data.credits.length === 0}
        <div class="empty-state empty-state--compact">
          <strong>Aucun crédit en cours</strong>
          <span>Les crédits ajoutés apparaîtront ici comme passifs.</span>
        </div>
      {:else}
        <div class="debt-summary">
          <div>
            <strong>{formatMoney(totalCreditRemaining(data))}</strong>
            <span>capital restant dû</span>
          </div>
          <div class="debt-summary-aside">
            <strong>{formatMoney(totalCreditMonthlyPayment(data))}</strong>
            <span>par mois</span>
          </div>
        </div>
        <div class="debt-list">
          {#each data.credits as credit (credit.id)}
            {const Icon = $derived(creditIcon(credit.icon))}
            {const percent = $derived(creditPaidPercent(credit))}
            <div class="debt-item">
              <div class="debt-item-top">
                <span class={`mini-badge ${creditBadgeColor(credit.icon)}`}><Icon size={15} strokeWidth={1.75} aria-hidden="true" /></span>
                <div><strong>{credit.name}</strong><span>Fin {formatMonthLong(credit.endDate.slice(0, 7)).toLowerCase()}</span></div>
                <strong class="debt-item-amount">{formatMoney(credit.remaining)}</strong>
              </div>
              <div class="meter meter--thin"><span style={`width: ${percent}%`}></span></div>
            </div>
          {/each}
        </div>
      {/if}
    </article>
  </div>

  <article class="panel treasury-panel">
    <header class="section-head">
      <div>
        <p class="eyebrow">Hors patrimoine</p>
        <h2 class="section-title">Votre trésorerie du quotidien</h2>
        <p class="section-sub">
          Les comptes contiennent votre argent disponible, et les provisions sont des réserves
          autonomes hors de ces comptes. L’ensemble forme la trésorerie, hors patrimoine.
        </p>
      </div>
      <button class="text-link" type="button" onclick={() => navigate("comptes")}>
        Voir les comptes <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </header>
    <div class="portfolio-facts treasury-facts">
      <div><span>Solde des comptes</span><strong>{formatMoney(treasury.accounts)}</strong></div>
      <div><span>Provisions réservées</span><strong>{formatMoney(treasury.provisions)}</strong></div>
      <div><span>Trésorerie totale</span><strong>{formatMoney(treasury.total)}</strong></div>
    </div>
  </article>
</section>
