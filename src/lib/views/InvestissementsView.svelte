<script lang="ts">
  import type { Component } from "svelte";
  import {
    ArrowRight,
    ChartCandlestick,
    ChartLine,
    ChartPie,
    HandCoins,
    Plus,
    RefreshCw,
    ShieldCheck,
  } from "@lucide/svelte";
  import {
    envelopeCostSummary,
    envelopeKindLabel,
    envelopeValue,
    formatDateShort,
    formatMoney,
    formatPercent,
    formatQuantity,
    formatSignedMoney,
    formatUnitPrice,
    hasTrackedSupports,
    investmentEnvelopes,
    lastContributionTo,
    plural,
    provisionEnvelopes,
    supportGain,
    supportTickerLabel,
  } from "../domain";
  import { app, navigate, openModal, refreshMarketQuotes } from "../store.svelte";
  import type { Envelope, EnvelopeKind } from "../types";

  const data = $derived(app.data!);
  const envelopes = $derived(investmentEnvelopes(data));
  const provisionCount = $derived(provisionEnvelopes(data).length);
  const canRefreshQuotes = $derived(hasTrackedSupports(data));
  const totalValue = $derived(
    envelopes.reduce((total, envelope) => total + envelopeValue(envelope), 0)
  );
  const totalContributions = $derived(
    envelopes.reduce((total, envelope) => total + envelope.contributions, 0)
  );
  const totalGain = $derived(
    envelopes.reduce((total, envelope) => total + envelopeCostSummary(envelope).gain, 0)
  );
  const totalBasis = $derived(
    envelopes.reduce((total, envelope) => total + envelopeCostSummary(envelope).investedBasis, 0)
  );
  const totalPerformance = $derived(totalBasis > 0 ? (totalGain / totalBasis) * 100 : 0);
  const supportCount = $derived(
    envelopes.reduce((total, envelope) => total + envelope.supports.length, 0)
  );

  const envelopeIcons: Record<EnvelopeKind, Component> = {
    pea: ChartCandlestick,
    av: ShieldCheck,
    cto: ChartLine,
    other: ChartPie,
    provision: HandCoins,
  };
  const envelopeBadgeClasses: Record<EnvelopeKind, string> = {
    pea: "envelope-badge--pea",
    av: "envelope-badge--av",
    cto: "account-badge--blue",
    other: "account-badge--slate",
    provision: "account-badge--gold",
  };

  function openEnvelope(envelope?: Envelope): void {
    openModal({ type: "envelope", envelope });
  }

  function openContribution(): void {
    openModal({ type: "transaction", preset: { kind: "transfer", date: data.today } });
  }
</script>

<section class="view is-active" data-view-panel="investissements">
  <article class="panel portfolio-panel">
    <div class="portfolio-top">
      <div>
        <p class="eyebrow">Portefeuille</p>
        <div class="portfolio-figure">{formatMoney(totalValue)}</div>
        <p class="section-sub">
          {#if envelopes.length > 0}
            <span class={totalGain < 0 ? "text-danger" : undefined}>
              {formatSignedMoney(totalGain, 0)} de {totalGain >= 0 ? "plus-value" : "moins-value"}
            </span>,
            soit {totalGain >= 0 ? "+" : ""}{formatPercent(totalPerformance, 1)}.
          {:else}
            Ajoutez une enveloppe pour suivre vos placements.
          {/if}
        </p>
      </div>
      <div class="portfolio-actions">
        {#if canRefreshQuotes}
          <button
            class="btn btn--outline btn--sm"
            type="button"
            disabled={app.quotesRefreshing}
            onclick={() => void refreshMarketQuotes({ force: true })}
          >
            <RefreshCw
              size={14}
              strokeWidth={1.8}
              class={app.quotesRefreshing ? "is-spinning" : undefined}
              aria-hidden="true"
            />
            {app.quotesRefreshing ? "Actualisation…" : "Actualiser les cours"}
          </button>
        {/if}
        <button class="btn btn--outline btn--sm" type="button" onclick={() => openEnvelope()}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter une enveloppe
        </button>
        <button class="btn btn--dark btn--sm" type="button" onclick={openContribution}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un versement
        </button>
      </div>
    </div>
    <div class="portfolio-facts">
      <div><span>Versements cumulés</span><strong>{formatMoney(totalContributions)}</strong></div>
      <div>
        <span>Plus/moins-value</span>
        <strong class={totalGain < 0 ? "text-danger" : "is-positive"}>
          {formatSignedMoney(totalGain, 0)}
        </strong>
      </div>
      <div>
        <span>Performance</span>
        <strong class={totalGain >= 0 ? "is-positive" : "is-negative"}>
          {totalGain >= 0 ? "+" : ""}{formatPercent(totalPerformance, 1)}
        </strong>
      </div>
      <div><span>Supports suivis</span><strong>{supportCount}</strong></div>
    </div>
  </article>

  <header class="envelopes-head">
    <div>
      <h2 class="section-title">Vos placements</h2>
      <p class="section-sub">
        {envelopes.length} {plural(envelopes.length, "placement", "placements")},
        {supportCount} {plural(supportCount, "support", "supports")}.
        {canRefreshQuotes
          ? "Cours cotés actualisés via Yahoo Finance, autres supports en saisie manuelle."
          : "Valeurs mises à jour manuellement ou par code ISIN / ticker."}
      </p>
    </div>
  </header>

  {#if envelopes.length === 0}
    <article class="panel">
      <div class="empty-state empty-state--panel">
        <span class="empty-icon">
          <ChartCandlestick size={17} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <strong>Aucun placement</strong>
        <span>Ajoutez un PEA, une assurance vie ou un compte-titres pour suivre vos supports.</span>
        <button class="btn btn--soft btn--sm empty-action" type="button" onclick={() => openEnvelope()}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter une enveloppe
        </button>
      </div>
    </article>
  {:else}
    <div class="envelopes-grid">
      {#each envelopes as envelope (envelope.id)}
        {const Icon = $derived(envelopeIcons[envelope.kind])}
        {const summary = $derived(envelopeCostSummary(envelope))}
        {const value = $derived(summary.totalValue)}
        {const performance = $derived(summary.gainPercent)}
        {const gain = $derived(summary.gain)}
        {const lastContribution = $derived(lastContributionTo(data, envelope.id))}
        <article class="panel envelope-card">
          <header class="envelope-head">
            <div class="envelope-identity">
              <span class={`envelope-badge ${envelopeBadgeClasses[envelope.kind]}`}>
                <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <div>
                <p class="eyebrow">{envelopeKindLabel(envelope.kind)}</p>
                <h2 class="envelope-name">{envelope.name}</h2>
              </div>
            </div>
            <span class={`status ${gain >= 0 ? "status--good" : "status--warn"}`}>
              {gain >= 0 ? "+" : ""}{formatPercent(performance, 1)}
            </span>
          </header>
          <div class="envelope-value">
            <strong>{formatMoney(value)}</strong>
            <span>valeur actuelle</span>
          </div>
          <div class="envelope-facts">
            <div>
              <span>{summary.basisMode === "contributions" ? "Versements" : "Montant acheté"}</span>
              <strong>{formatMoney(summary.investedBasis)}</strong>
            </div>
            <div>
              <span>+/- value</span>
              <strong class={gain < 0 ? "text-danger" : "is-positive"}>
                {formatSignedMoney(gain, 0)}
              </strong>
            </div>
            <div>
              <span>Dernier versement</span>
              <strong>
                {#if lastContribution}
                  {formatMoney(lastContribution.amount)} le {formatDateShort(lastContribution.date)}
                {:else}
                  Aucun
                {/if}
              </strong>
            </div>
          </div>
          <div class="support-head">
            <h3>Répartition</h3>
            <span>{envelope.supports.length} {plural(envelope.supports.length, "support", "supports")}</span>
          </div>
          {#if envelope.supports.length > 0}
            <div class="allocation-bar allocation-bar--support" aria-hidden="true">
              {#each envelope.supports as support (support.id)}
                <span
                  style={`width: ${value > 0 ? (support.value / value) * 100 : 0}%; background: ${support.color}`}
                ></span>
              {/each}
            </div>
            <div class="support-list">
              {#each envelope.supports as support (support.id)}
                {const ticker = $derived(supportTickerLabel(support))}
                {const lineGain = $derived(supportGain(support))}
                <div class="support-row support-row--rich">
                  <i class="legend-dot" style={`background:${support.color}`}></i>
                  <div class="support-row-main">
                    <span class="support-row-title">{support.name}</span>
                    {#if ticker || (support.quantity != null && support.quantity > 0)}
                      <small class="support-row-sub">
                        {#if ticker}<span class="ticker-pill">{ticker}</span>{/if}
                        {#if support.quantity != null && support.quantity > 0}
                          {formatQuantity(support.quantity)} {plural(support.quantity, "part", "parts")}
                          {#if support.unitPrice != null && support.unitPrice > 0}
                            × {formatUnitPrice(support.unitPrice)}
                          {/if}
                        {/if}
                      </small>
                    {/if}
                  </div>
                  <div class="support-row-figures">
                    <strong>{formatMoney(support.value)}</strong>
                    {#if lineGain !== null}
                      <small class={lineGain >= 0 ? "is-positive" : "text-danger"}>
                        {formatSignedMoney(lineGain, 0)}
                      </small>
                    {:else}
                      <small>{formatPercent(value > 0 ? (support.value / value) * 100 : 0, 0)}</small>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <p class="empty-inline">Aucun support renseigné pour cette enveloppe.</p>
          {/if}
          <button class="link-button envelope-link" type="button" onclick={() => openEnvelope(envelope)}>
            Gérer les supports <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </article>
      {/each}
    </div>
  {/if}
  <p class="fine-print investments-note">
    Les performances passées ne préjugent pas des performances futures.
    {canRefreshQuotes
      ? "Les cours boursiers proviennent de Yahoo Finance (avec léger différé selon la place de cotation)."
      : "Ajoutez un code ISIN ou ticker et un nombre de parts sur un support pour activer le suivi automatique des cours."}
  </p>
  {#if provisionCount > 0}
    <p class="fine-print investments-note">
      {provisionCount} {plural(provisionCount, "provision est une réserve hors de vos comptes", "provisions sont des réserves hors de vos comptes")}, hors investissements et hors patrimoine.
      <button class="text-link" type="button" onclick={() => navigate("comptes")}>
        Voir les comptes <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </p>
  {/if}
</section>
