<script lang="ts">
  import type { Component } from "svelte";
  import {
    ArrowDown,
    Banknote,
    Car,
    ChartCandlestick,
    ChartLine,
    ChartPie,
    HandCoins,
    House,
    Package,
    Pencil,
    PiggyBank,
    Plus,
    ShieldCheck,
    Star,
    WalletCards,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountAvailable,
    accountAvailableOnDate,
    accountFlow,
    accountFlowOnDate,
    accountKindLabel,
    accountProvisioned,
    cashAccounts,
    defaultCashAccount,
    envelopeGain,
    envelopeKindLabel,
    envelopeValue,
    formatMoney,
    investmentEnvelopes,
    isDefaultCashAccount,
    provisionEnvelopes,
    parseAmount,
    plural,
    treasurySummary,
  } from "../domain";
  import { app, handleMutation, openModal, showToast } from "../store.svelte";
  import type {
    Account,
    AccountKind,
    Envelope,
    EnvelopeKind,
    TransactionInput,
  } from "../types";

  const data = $derived(app.data!);
  const treasury = $derived(treasurySummary(data));
  const currentMonth = $derived(data.currentMonth);
  const accountIcons: Record<AccountKind, Component> = {
    checking: WalletCards,
    savings: PiggyBank,
    cash: Banknote,
    vehicle: Car,
    property: House,
    other_asset: Package,
  };
  const envelopeIcons: Record<EnvelopeKind, Component> = {
    pea: ChartCandlestick,
    av: ShieldCheck,
    cto: ChartLine,
    other: ChartPie,
    provision: HandCoins,
  };
  const accountBadgeClasses: Record<AccountKind, string> = {
    checking: "account-badge--green",
    savings: "account-badge--blue",
    cash: "account-badge--slate",
    vehicle: "account-badge--rose",
    property: "account-badge--gold",
    other_asset: "account-badge--slate",
  };
  const envelopeBadgeClasses: Record<EnvelopeKind, string> = {
    pea: "account-badge--green",
    av: "account-badge--gold",
    cto: "account-badge--blue",
    other: "account-badge--slate",
    provision: "account-badge--gold",
  };

  const checkingAccounts = $derived(data.accounts.filter((account) => account.kind === "checking"));
  const savingsAccounts = $derived(data.accounts.filter((account) => account.kind === "savings"));
  const cashOnlyAccounts = $derived(data.accounts.filter((account) => account.kind === "cash"));
  const physicalAccounts = $derived(data.accounts.filter((account) => ["vehicle", "property", "other_asset"].includes(account.kind)));
  const investments = $derived(investmentEnvelopes(data));
  const provisions = $derived(provisionEnvelopes(data));
  const sourceAccounts = $derived(cashAccounts(data));

  const totalChecking = $derived(checkingAccounts.reduce((total, account) => total + account.balance, 0));
  const totalSavings = $derived(savingsAccounts.reduce((total, account) => total + account.balance, 0));
  const totalCash = $derived(cashOnlyAccounts.reduce((total, account) => total + account.balance, 0));
  const totalPhysical = $derived(physicalAccounts.reduce((total, account) => total + account.balance, 0));
  const totalInvestments = $derived(investments.reduce((total, envelope) => total + envelopeValue(envelope), 0));
  const totalProvisions = $derived(provisions.reduce((total, envelope) => total + envelopeValue(envelope), 0));
  const accountsCount = $derived(checkingAccounts.length + savingsAccounts.length + cashOnlyAccounts.length);
  const investmentsCount = $derived(investments.length);
  const provisionsCount = $derived(provisions.length);
  const physicalCount = $derived(physicalAccounts.length);
  const subtitle = $derived.by(() => {
    const parts = [
      accountsCount > 0 ? `${accountsCount} ${plural(accountsCount, "compte", "comptes")}` : "",
      investmentsCount > 0 ? `${investmentsCount} ${plural(investmentsCount, "placement", "placements")}` : "",
      provisionsCount > 0 ? `${provisionsCount} ${plural(provisionsCount, "provision", "provisions")}` : "",
      physicalCount > 0 ? `${physicalCount} ${plural(physicalCount, "bien", "biens")}` : "",
    ].filter(Boolean);
    if (parts.length === 0) return "Ajoutez un compte, une provision ou un bien pour commencer.";
    const last = parts.pop();
    return `${parts.join(", ")}${parts.length > 0 ? " et " : ""}${last}, avec leur dernière valeur.`;
  });

  let sourceId = $state<number | null>(defaultCashAccount(data)?.id ?? null);
  let destinationValue = $state("");
  let transferAmount = $state("300,00");
  let transferDate = $state(data.today);

  const source = $derived(
    sourceAccounts.find((account) => account.id === sourceId) ||
      defaultCashAccount(data) ||
      sourceAccounts[0]
  );
  const destinations = $derived.by(() => {
    const list: Array<{ value: string; label: string; name: string; toAccountId?: number; toEnvelopeId?: number }> = [];
    for (const account of sourceAccounts) {
      if (account.id === source?.id) continue;
      list.push({
        value: `account:${account.id}`,
        label: `${account.name}, ${formatMoney(account.balance)}`,
        name: account.name,
        toAccountId: account.id,
      });
    }
    for (const envelope of data.envelopes) {
      list.push({
        value: `envelope:${envelope.id}`,
        label: `${envelope.name}, ${formatMoney(envelopeValue(envelope))}`,
        name: envelope.name,
        toEnvelopeId: envelope.id,
      });
    }
    return list;
  });
  const destination = $derived(destinations.find((item) => item.value === destinationValue) || destinations[0]);
  const destinationIsProvision = $derived.by(() => {
    const envelopeId = destination?.toEnvelopeId;
    if (!envelopeId) return false;
    return data.envelopes.find((envelope) => envelope.id === envelopeId)?.kind === "provision";
  });

  async function submitTransfer(): Promise<void> {
    const amount = parseAmount(transferAmount);
    if (!source || !destination) {
      showToast("Ajoutez un compte source et une destination pour enregistrer un virement.");
      return;
    }
    if (amount === null || amount <= 0) {
      showToast("Le montant du virement doit être positif.");
      return;
    }
    const input: TransactionInput = {
      id: null,
      date: transferDate,
      label: `Virement vers ${destination.name}`,
      amount,
      kind: "transfer",
      categoryId: null,
      accountId: source.id,
      toAccountId: destination.toAccountId ?? null,
      toEnvelopeId: destination.toEnvelopeId ?? null,
      creditId: null,
      note: "",
      recurring: false,
    };
    const ok = await handleMutation(() => api.saveTransaction(input));
    if (!ok) return;
    showToast("Virement enregistré.");
    transferAmount = "300,00";
  }

  function openAccountEditor(account: Account): void {
    openModal({ type: "account", account });
  }

  async function setDefaultAccount(account: Account): Promise<void> {
    if (data.settings.defaultAccountId === account.id) {
      showToast(`${account.name} est déjà le compte par défaut.`);
      return;
    }
    const ok = await handleMutation(() => api.setDefaultAccount(account.id));
    if (!ok) return;
    showToast(`${account.name} sera sélectionné par défaut dans les opérations.`);
  }

  function openEnvelopeEditor(envelope: Envelope): void {
    openModal({ type: "envelope", envelope });
  }

  function accountSubtitle(account: Account): string {
    const parts = [account.provider.trim(), accountKindLabel(account.kind)];
    if (account.note.trim()) parts.push(account.note.trim());
    return parts.filter(Boolean).join(", ");
  }

  function envelopeSubtitle(envelope: Envelope): string {
    return [envelope.provider.trim(), envelopeKindLabel(envelope.kind)].filter(Boolean).join(", ");
  }

  function provisionSubtitle(envelope: Envelope): string {
    const holder = envelope.accountId != null ? data.accounts.find((account) => account.id === envelope.accountId) : undefined;
    return [holder ? `Sur ${holder.name}` : "", envelope.provider.trim()].filter(Boolean).join(", ");
  }

  function isCashAccount(account: Account): boolean {
    return ["checking", "savings", "cash"].includes(account.kind);
  }

  function accountVariation(account: Account): string {
    if (!["checking", "savings", "cash"].includes(account.kind)) return "valeur estimée";
    const flow = accountFlow(data, account.id, currentMonth);
    if (Math.abs(flow) < 0.005) return "stable";
    return `${flow > 0 ? "+" : ""}${formatMoney(flow)} ce mois`;
  }

  function accountDayLine(account: Account): string {
    const flow = accountFlowOnDate(data, account.id, data.today);
    const balance = accountAvailableOnDate(data, account, data.today);
    const movement =
      Math.abs(flow) < 0.005
        ? "Aucun mouvement aujourd’hui"
        : `Aujourd’hui ${flow > 0 ? "+" : ""}${formatMoney(flow)}`;
    return `${movement} · solde du jour ${formatMoney(balance)}`;
  }

  function envelopeVariation(envelope: Envelope): string {
    const gain = envelopeGain(envelope);
    return `${gain >= 0 ? "+" : ""}${formatMoney(gain)} de plus-value`;
  }

  function provisionVariation(envelope: Envelope): string {
    const gap = envelopeValue(envelope) - envelope.contributions;
    if (Math.abs(gap) < 0.005) return "mis de côté";
    return `${gap > 0 ? "+" : ""}${formatMoney(gap)} d’écart`;
  }
</script>

<section class="view is-active" data-view-panel="comptes">
  <div class="page-actions">
    <p class="section-sub">{subtitle}</p>
    <div class="page-actions-buttons">
      <button class="btn btn--soft btn--sm" type="button" onclick={() => openModal({ type: "account", presetKind: "vehicle" })}>
        <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un bien
      </button>
      <button class="btn btn--soft btn--sm" type="button" onclick={() => openModal({ type: "envelope", presetKind: "provision" })}>
        <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter une provision
      </button>
      <button class="btn btn--dark btn--sm" type="button" onclick={() => openModal({ type: "account", presetKind: "checking" })}>
        <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un compte
      </button>
    </div>
  </div>

  <article class="panel treasury-banner">
    <header class="section-head">
      <div>
        <p class="eyebrow">Hors patrimoine</p>
        <h2 class="section-title">Comptes et provisions : votre trésorerie</h2>
        <p class="section-sub">
          Les comptes courants, livrets, espèces et provisions servent aux dépenses à venir :
          ce ne sont pas des actifs et ils ne comptent pas dans votre patrimoine. Seuls les
          placements et les biens le composent, moins les crédits.
        </p>
      </div>
    </header>
    <div class="portfolio-facts treasury-facts">
      <div><span>Solde des comptes</span><strong>{formatMoney(treasury.accounts)}</strong></div>
      <div><span>Provisions réservées</span><strong>{formatMoney(treasury.provisions)}</strong></div>
      <div><span>Disponible</span><strong>{formatMoney(treasury.available)}</strong></div>
    </div>
  </article>

  <div class="accounts-layout">
    <article class="panel accounts-panel">
      {#if data.accounts.length === 0 && data.envelopes.length === 0}
        <div class="empty-state empty-state--panel">
          <span class="empty-icon"><WalletCards size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Aucun compte pour le moment</strong>
          <span>Ajoutez un compte courant, un livret ou un bien pour commencer.</span>
          <button class="btn btn--soft btn--sm empty-action" type="button" onclick={() => openModal({ type: "account", presetKind: "checking" })}>
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter un compte
          </button>
        </div>
      {/if}

      {#if checkingAccounts.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Trésorerie · comptes bancaires</span><strong>{formatMoney(totalChecking)}</strong></div>
          {#each checkingAccounts as account (account.id)}
            {@const Icon = accountIcons[account.kind]}
            <div class="account-row account-row--cash">
              <span class={`account-badge ${accountBadgeClasses[account.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main">
                <strong>
                  {account.name}
                  {#if isDefaultCashAccount(data, account.id)}
                    <span class="account-default-label">Par défaut</span>
                  {/if}
                </strong>
                <span>{accountSubtitle(account)}</span>
                {#if isCashAccount(account)}
                  <span class="account-initial">Solde initial {formatMoney(account.initialBalance)}</span>
                {/if}
                {#if accountProvisioned(data, account.id) > 0}
                  <span class="account-initial">
                    Dont {formatMoney(accountProvisioned(data, account.id))} en provisions · disponible {formatMoney(accountAvailable(data, account))}
                  </span>
                {/if}
              </div>
              <div class="account-balance">
                <strong>{formatMoney(account.balance)}</strong>
                <span class={accountFlow(data, account.id, currentMonth) > 0 ? "is-positive" : accountFlow(data, account.id, currentMonth) < 0 ? "is-negative" : "is-stable"}>
                  {accountVariation(account)}
                </span>
                <span class="account-day">{accountDayLine(account)}</span>
              </div>
              <button
                class={isDefaultCashAccount(data, account.id)
                  ? "icon-button icon-button--tiny account-default-button is-default"
                  : "icon-button icon-button--tiny account-default-button"}
                type="button"
                aria-label={`Définir ${account.name} comme compte par défaut`}
                title={isDefaultCashAccount(data, account.id) ? "Compte par défaut" : "Définir comme compte par défaut"}
                disabled={app.saving}
                onclick={() => void setDefaultAccount(account)}
              >
                <Star size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${account.name}`} onclick={() => openAccountEditor(account)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      {/if}

      {#if savingsAccounts.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Trésorerie · épargne</span><strong>{formatMoney(totalSavings)}</strong></div>
          {#each savingsAccounts as account (account.id)}
            {@const Icon = accountIcons[account.kind]}
            <div class="account-row account-row--cash">
              <span class={`account-badge ${accountBadgeClasses[account.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main">
                <strong>
                  {account.name}
                  {#if isDefaultCashAccount(data, account.id)}
                    <span class="account-default-label">Par défaut</span>
                  {/if}
                </strong>
                <span>{accountSubtitle(account)}</span>
                {#if isCashAccount(account)}
                  <span class="account-initial">Solde initial {formatMoney(account.initialBalance)}</span>
                {/if}
                {#if accountProvisioned(data, account.id) > 0}
                  <span class="account-initial">
                    Dont {formatMoney(accountProvisioned(data, account.id))} en provisions · disponible {formatMoney(accountAvailable(data, account))}
                  </span>
                {/if}
              </div>
              <div class="account-balance">
                <strong>{formatMoney(account.balance)}</strong>
                <span class={accountFlow(data, account.id, currentMonth) > 0 ? "is-positive" : accountFlow(data, account.id, currentMonth) < 0 ? "is-negative" : "is-stable"}>
                  {accountVariation(account)}
                </span>
                <span class="account-day">{accountDayLine(account)}</span>
              </div>
              <button
                class={isDefaultCashAccount(data, account.id)
                  ? "icon-button icon-button--tiny account-default-button is-default"
                  : "icon-button icon-button--tiny account-default-button"}
                type="button"
                aria-label={`Définir ${account.name} comme compte par défaut`}
                title={isDefaultCashAccount(data, account.id) ? "Compte par défaut" : "Définir comme compte par défaut"}
                disabled={app.saving}
                onclick={() => void setDefaultAccount(account)}
              >
                <Star size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${account.name}`} onclick={() => openAccountEditor(account)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      {/if}

      {#if cashOnlyAccounts.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Trésorerie · espèces</span><strong>{formatMoney(totalCash)}</strong></div>
          {#each cashOnlyAccounts as account (account.id)}
            {@const Icon = accountIcons[account.kind]}
            <div class="account-row account-row--cash">
              <span class={`account-badge ${accountBadgeClasses[account.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main">
                <strong>
                  {account.name}
                  {#if isDefaultCashAccount(data, account.id)}
                    <span class="account-default-label">Par défaut</span>
                  {/if}
                </strong>
                <span>{accountSubtitle(account)}</span>
                {#if isCashAccount(account)}
                  <span class="account-initial">Solde initial {formatMoney(account.initialBalance)}</span>
                {/if}
                {#if accountProvisioned(data, account.id) > 0}
                  <span class="account-initial">
                    Dont {formatMoney(accountProvisioned(data, account.id))} en provisions · disponible {formatMoney(accountAvailable(data, account))}
                  </span>
                {/if}
              </div>
              <div class="account-balance">
                <strong>{formatMoney(account.balance)}</strong>
                <span class={accountFlow(data, account.id, currentMonth) > 0 ? "is-positive" : accountFlow(data, account.id, currentMonth) < 0 ? "is-negative" : "is-stable"}>
                  {accountVariation(account)}
                </span>
                <span class="account-day">{accountDayLine(account)}</span>
              </div>
              <button
                class={isDefaultCashAccount(data, account.id)
                  ? "icon-button icon-button--tiny account-default-button is-default"
                  : "icon-button icon-button--tiny account-default-button"}
                type="button"
                aria-label={`Définir ${account.name} comme compte par défaut`}
                title={isDefaultCashAccount(data, account.id) ? "Compte par défaut" : "Définir comme compte par défaut"}
                disabled={app.saving}
                onclick={() => void setDefaultAccount(account)}
              >
                <Star size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${account.name}`} onclick={() => openAccountEditor(account)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      {/if}

      {#if provisions.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Trésorerie · provisions et acomptes</span><strong>{formatMoney(totalProvisions)}</strong></div>
          {#each provisions as envelope (envelope.id)}
            {@const Icon = envelopeIcons[envelope.kind]}
            <div class="account-row">
              <span class={`account-badge ${envelopeBadgeClasses[envelope.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main"><strong>{envelope.name}</strong><span>{provisionSubtitle(envelope)}</span></div>
              <div class="account-balance">
                <strong>{formatMoney(envelopeValue(envelope))}</strong>
                <span class="is-stable">{provisionVariation(envelope)}</span>
              </div>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier la provision ${envelope.name}`} onclick={() => openEnvelopeEditor(envelope)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
          <p class="form-help">
            Montants réservés sur les comptes : ils font partie de la trésorerie, jamais du patrimoine.
          </p>
        </div>
      {/if}

      {#if investments.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Patrimoine · placements</span><strong>{formatMoney(totalInvestments)}</strong></div>
          {#each investments as envelope (envelope.id)}
            {@const Icon = envelopeIcons[envelope.kind]}
            <div class="account-row">
              <span class={`account-badge ${envelopeBadgeClasses[envelope.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main"><strong>{envelope.name}</strong><span>{envelopeSubtitle(envelope)}</span></div>
              <div class="account-balance">
                <strong>{formatMoney(envelopeValue(envelope))}</strong>
                <span class={envelopeGain(envelope) >= 0 ? "is-positive" : "is-negative"}>{envelopeVariation(envelope)}</span>
              </div>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier l’enveloppe ${envelope.name}`} onclick={() => openEnvelopeEditor(envelope)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      {/if}

      {#if physicalAccounts.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Patrimoine · biens</span><strong>{formatMoney(totalPhysical)}</strong></div>
          {#each physicalAccounts as account (account.id)}
            {@const Icon = accountIcons[account.kind]}
            <div class="account-row">
              <span class={`account-badge ${accountBadgeClasses[account.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main"><strong>{account.name}</strong><span>{accountSubtitle(account)}</span></div>
              <div class="account-balance">
                <strong>{formatMoney(account.balance)}</strong>
                <span class="is-stable">{accountVariation(account)}</span>
              </div>
              <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${account.name}`} onclick={() => openAccountEditor(account)}>
                <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </article>

    <div class="stack">
      <article class="panel transfer-panel">
        <p class="eyebrow">Virement interne</p>
        <h2 class="section-title">Déplacer de l’argent</h2>
        <p class="section-sub">Entre deux comptes, sans créer de dépense supplémentaire.</p>
        {#if sourceAccounts.length === 0}
          <div class="empty-state empty-state--compact">
            <strong>Ajoutez d’abord un compte courant ou un livret</strong>
            <span>Les virements sont possibles entre vos comptes et vos placements.</span>
          </div>
        {:else}
          <form class="transfer-form" onsubmit={(event) => { event.preventDefault(); void submitTransfer(); }}>
            <label class="field">
              <span>Depuis</span>
              <select value={source?.id ?? ""} onchange={(event) => (sourceId = Number(event.currentTarget.value))}>
                {#each sourceAccounts as account (account.id)}
                  <option value={account.id}>{account.name}, {formatMoney(account.balance)}</option>
                {/each}
              </select>
            </label>
            <div class="transfer-arrow" aria-hidden="true"><ArrowDown size={15} strokeWidth={1.75} /></div>
            <label class="field">
              <span>Vers</span>
              <select value={destination?.value ?? ""} onchange={(event) => (destinationValue = event.currentTarget.value)} disabled={destinations.length === 0}>
                {#each destinations as item (item.value)}
                  <option value={item.value}>{item.label}</option>
                {/each}
              </select>
            </label>
            <label class="field">
              <span>Montant</span>
              <span class="input-suffix">
                <input type="text" inputmode="decimal" bind:value={transferAmount} aria-label="Montant du virement" />
                <span>€</span>
              </span>
            </label>
            <label class="field">
              <span>Date</span>
              <input type="date" bind:value={transferDate} aria-label="Date du virement" />
            </label>
            <button class="btn btn--dark btn--block" type="submit" disabled={app.saving || !destination}>
              Enregistrer le virement
            </button>
          </form>
        {/if}
        <p class="form-note">
          <svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
          {#if destinationIsProvision}
            Une provision réserve une part du solde de son compte. Le montant réservé n’est plus
            disponible, sans créer de dépense.
          {:else}
            Un virement n’est pas une dépense : il ne modifie pas votre budget.
          {/if}
        </p>
      </article>

      <article class="panel local-panel">
        <span class="local-panel-icon"><ShieldCheck size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <h2 class="section-title">Aucune connexion bancaire</h2>
        <p class="section-sub">Les soldes sont mis à jour manuellement. Rien ne quitte cet ordinateur.</p>
      </article>
    </div>
  </div>
</section>
