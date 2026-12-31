<script lang="ts">
  import { untrack, type Component } from "svelte";
  import {
    ArrowDown,
    Banknote,
    Car,
    ChartCandlestick,
    ChartLine,
    ChartPie,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    HandCoins,
    House,
    ListChecks,
    Package,
    Pencil,
    PiggyBank,
    Plus,
    ShieldCheck,
    Star,
    Trash2,
    WalletCards,
    X,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountCurrentBalance,
    accountFlow,
    accountFlowOnDate,
    accountKindLabel,
    cashAccounts,
    defaultCashAccount,
    envelopeGain,
    envelopeKindLabel,
    envelopeValue,
    formatAmountInput,
    formatDateShort,
    formatMoney,
    formatMonthLong,
    investmentEnvelopes,
    isDefaultCashAccount,
    monthShift,
    provisionEnvelopes,
    parseAmount,
    plural,
    round2,
    treasurySummary,
  } from "../domain";
  import {
    allTransferPresets,
    computeAccountAutoForecast,
    createCustomTransferPreset,
    loadCustomTransferPresets,
    saveCustomTransferPresets,
    type TransferPreset,
  } from "../transferPresets";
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

  const totalChecking = $derived(checkingAccounts.reduce((total, account) => total + accountCurrentBalance(data, account), 0));
  const totalSavings = $derived(savingsAccounts.reduce((total, account) => total + accountCurrentBalance(data, account), 0));
  const totalCash = $derived(cashOnlyAccounts.reduce((total, account) => total + accountCurrentBalance(data, account), 0));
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

  const initialTransfer = untrack(() => ({
    sourceId: defaultCashAccount(data)?.id ?? null,
    transferDate: data.today,
  }));
  let sourceId = $state<number | null>(initialTransfer.sourceId);
  let destinationValue = $state("");
  let transferAmount = $state("300,00");
  let transferDate = $state(initialTransfer.transferDate);

  let customPresets = $state<TransferPreset[]>(loadCustomTransferPresets());
  let activePresetId = $state<string>("free");
  let forecastMonth = $state<string>(untrack(() => data.currentMonth));
  let targetOverride = $state<string>("");
  let manualAmountEdited = $state(false);
  let showCalcDetails = $state(false);
  let showNewPresetForm = $state(false);
  let newPresetName = $state("");
  let newPresetTarget = $state("10");
  let newPresetIncludeIncomes = $state(true);
  let newPresetIncludeYearly = $state(true);

  let batchDialog = $state<HTMLDialogElement | null>(null);
  let batchSelected = $state<Record<number, boolean>>({});
  let batchSubmitting = $state(false);

  const presets = $derived(allTransferPresets(customPresets));
  const activePreset = $derived(
    presets.find((preset) => preset.id === activePresetId) ?? presets[0]
  );
  const effectiveTarget = $derived.by(() => {
    if (activePreset.targetBalance === null) return null;
    const parsed = parseAmount(targetOverride);
    return parsed !== null ? round2(parsed) : activePreset.targetBalance;
  });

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
        label: `${account.name}, ${formatMoney(accountCurrentBalance(data, account))}`,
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
  const destinationAccount = $derived(
    destination?.toAccountId != null
      ? sourceAccounts.find((account) => account.id === destination.toAccountId) ?? null
      : null
  );
  const destinationIsProvision = $derived.by(() => {
    const envelopeId = destination?.toEnvelopeId;
    if (!envelopeId) return false;
    return data.envelopes.find((envelope) => envelope.id === envelopeId)?.kind === "provision";
  });

  const autoForecast = $derived.by(() => {
    if (effectiveTarget === null || !destinationAccount) return null;
    return computeAccountAutoForecast(data, destinationAccount, {
      month: forecastMonth,
      targetBalance: effectiveTarget,
      includeIncomes: activePreset.includeIncomes,
      includeYearly: activePreset.includeYearly,
    });
  });

  const batchPreset = $derived(
    activePreset.targetBalance !== null
      ? activePreset
      : presets.find((preset) => preset.targetBalance !== null) ?? activePreset
  );
  const batchTarget = $derived(
    activePreset.targetBalance !== null && effectiveTarget !== null
      ? effectiveTarget
      : batchPreset.targetBalance ?? 10
  );
  const batchRows = $derived.by(() => {
    if (!source) return [];
    return sourceAccounts
      .filter((account) => account.id !== source.id)
      .map((account) => ({
        account,
        forecast: computeAccountAutoForecast(data, account, {
          month: forecastMonth,
          targetBalance: batchTarget,
          includeIncomes: batchPreset.includeIncomes,
          includeYearly: batchPreset.includeYearly,
        }),
      }));
  });
  const batchTotal = $derived(
    round2(
      batchRows.reduce(
        (sum, row) => (batchSelected[row.account.id] ? sum + row.forecast.recommendedTransfer : sum),
        0
      )
    )
  );
  const batchSelectedCount = $derived(
    batchRows.filter((row) => batchSelected[row.account.id] && row.forecast.recommendedTransfer > 0).length
  );

  const previewAmount = $derived(parseAmount(transferAmount) ?? 0);
  const previewSourceAfter = $derived(
    source ? round2(accountCurrentBalance(data, source) - previewAmount) : 0
  );
  const previewDestEnd = $derived(
    autoForecast ? round2(autoForecast.projectedBalance + previewAmount) : null
  );

  $effect(() => {
    if (!autoForecast || manualAmountEdited) return;
    transferAmount = formatAmountInput(autoForecast.recommendedTransfer);
  });

  function selectPreset(preset: TransferPreset): void {
    activePresetId = preset.id;
    targetOverride = preset.targetBalance === null ? "" : String(preset.targetBalance).replace(".", ",");
    manualAmountEdited = false;
    if (preset.targetBalance === null) {
      showCalcDetails = false;
      transferAmount = "300,00";
    }
  }

  function saveNewPreset(): void {
    const name = newPresetName.trim();
    const target = parseAmount(newPresetTarget);
    if (!name) {
      showToast("Donnez un nom au pré-réglage.");
      return;
    }
    if (target === null) {
      showToast("Indiquez un solde cible valide.");
      return;
    }
    const created = createCustomTransferPreset({
      name,
      targetBalance: target,
      includeIncomes: newPresetIncludeIncomes,
      includeYearly: newPresetIncludeYearly,
    });
    customPresets = [...customPresets, created];
    saveCustomTransferPresets(customPresets);
    newPresetName = "";
    newPresetTarget = "10";
    showNewPresetForm = false;
    selectPreset(created);
    showToast(`Pré-réglage « ${created.name} » enregistré.`);
  }

  function deleteCustomPreset(id: string): void {
    customPresets = customPresets.filter((preset) => preset.id !== id);
    saveCustomTransferPresets(customPresets);
    if (activePresetId === id) {
      selectPreset(presets[0]);
    }
    showToast("Pré-réglage supprimé.");
  }

  function shiftForecastMonth(delta: number): void {
    forecastMonth = monthShift(forecastMonth, delta);
    manualAmountEdited = false;
  }

  function openBatchModal(): void {
    const next: Record<number, boolean> = {};
    for (const row of batchRows) {
      next[row.account.id] = row.account.kind === "checking" && row.forecast.recommendedTransfer > 0;
    }
    batchSelected = next;
    batchDialog?.showModal();
  }

  function closeBatchModal(): void {
    batchDialog?.close();
  }

  function handleBatchBackdrop(event: MouseEvent): void {
    if (!batchDialog || event.target !== batchDialog) return;
    const rect = batchDialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) closeBatchModal();
  }

  async function submitBatchTransfers(): Promise<void> {
    if (!source) return;
    const toCreate = batchRows.filter(
      (row) => batchSelected[row.account.id] && row.forecast.recommendedTransfer > 0
    );
    if (toCreate.length === 0) {
      showToast("Sélectionnez au moins un compte avec un montant positif.");
      return;
    }
    batchSubmitting = true;
    let createdCount = 0;
    let createdTotal = 0;
    try {
      for (const row of toCreate) {
        const input: TransactionInput = {
          id: null,
          date: transferDate,
          label: `Virement vers ${row.account.name}`,
          amount: row.forecast.recommendedTransfer,
          kind: "transfer",
          categoryId: null,
          accountId: source.id,
          toAccountId: row.account.id,
          toEnvelopeId: null,
          creditId: null,
          note: `Pré-réglage ${batchPreset.name} (${formatMonthLong(forecastMonth)})`,
          recurring: false,
        };
        const ok = await handleMutation(() => api.saveTransaction(input));
        if (!ok) break;
        createdCount += 1;
        createdTotal = round2(createdTotal + row.forecast.recommendedTransfer);
      }
    } finally {
      batchSubmitting = false;
    }
    if (createdCount > 0) {
      closeBatchModal();
      manualAmountEdited = false;
      showToast(
        `${createdCount} ${plural(createdCount, "virement enregistré", "virements enregistrés")} (${formatMoney(createdTotal, 2)}).`
      );
    }
  }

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
      note:
        activePreset.targetBalance !== null
          ? `Pré-réglage ${activePreset.name} (${formatMonthLong(forecastMonth)})`
          : "",
      recurring: false,
    };
    const ok = await handleMutation(() => api.saveTransaction(input));
    if (!ok) return;
    showToast("Virement enregistré.");
    manualAmountEdited = false;
    if (activePreset.targetBalance === null) {
      transferAmount = "300,00";
    }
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
    return envelope.provider.trim() || "Réserve hors comptes";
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
    const current = accountCurrentBalance(data, account);
    const projected = account.balance;
    const movement =
      Math.abs(flow) < 0.005
        ? "Aucun mouvement aujourd’hui"
        : `Aujourd’hui ${flow > 0 ? "+" : ""}${formatMoney(flow)}`;
    const projection =
      Math.abs(projected - current) > 0.005
        ? ` · solde projeté ${formatMoney(projected)}`
        : "";
    return `${movement}${projection}`;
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
          Les comptes courants, livrets et espèces contiennent votre argent disponible. Les
          provisions sont des réserves autonomes, hors de vos comptes, pour les dépenses à venir.
          Seuls les placements et les biens composent votre patrimoine, moins les crédits.
        </p>
      </div>
    </header>
    <div class="portfolio-facts treasury-facts">
      <div><span>Solde des comptes</span><strong>{formatMoney(treasury.accounts)}</strong></div>
      <div><span>Provisions réservées</span><strong>{formatMoney(treasury.provisions)}</strong></div>
      <div><span>Trésorerie totale</span><strong>{formatMoney(treasury.total)}</strong></div>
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
            {const Icon = $derived(accountIcons[account.kind])}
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
              </div>
              <div class="account-balance">
                <strong>{formatMoney(accountCurrentBalance(data, account))}</strong>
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
            {const Icon = $derived(accountIcons[account.kind])}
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
              </div>
              <div class="account-balance">
                <strong>{formatMoney(accountCurrentBalance(data, account))}</strong>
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
            {const Icon = $derived(accountIcons[account.kind])}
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
              </div>
              <div class="account-balance">
                <strong>{formatMoney(accountCurrentBalance(data, account))}</strong>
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
            {const Icon = $derived(envelopeIcons[envelope.kind])}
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
            Réserves hors de vos comptes : elles font partie de la trésorerie, jamais du patrimoine.
          </p>
        </div>
      {/if}

      {#if investments.length > 0}
        <div class="account-group">
          <div class="account-group-head"><span>Patrimoine · placements</span><strong>{formatMoney(totalInvestments)}</strong></div>
          {#each investments as envelope (envelope.id)}
            {const Icon = $derived(envelopeIcons[envelope.kind])}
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
            {const Icon = $derived(accountIcons[account.kind])}
            <div class="account-row">
              <span class={`account-badge ${accountBadgeClasses[account.kind]}`}><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
              <div class="account-main"><strong>{account.name}</strong><span>{accountSubtitle(account)}</span></div>
              <div class="account-balance">
                <strong>{formatMoney(accountCurrentBalance(data, account))}</strong>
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
        <div class="transfer-panel-head">
          <div>
            <p class="eyebrow">Virement interne</p>
            <h2 class="section-title">Déplacer de l’argent</h2>
          </div>
          {#if sourceAccounts.length > 1}
            <button
              class="btn btn--soft btn--sm transfer-batch-btn"
              type="button"
              title="Préparer plusieurs virements de début de mois"
              onclick={openBatchModal}
            >
              <ListChecks size={14} strokeWidth={1.75} aria-hidden="true" />
              Multi-comptes
            </button>
          {/if}
        </div>
        <p class="section-sub">Entre deux comptes, sans créer de dépense supplémentaire.</p>
        {#if sourceAccounts.length === 0}
          <div class="empty-state empty-state--compact">
            <strong>Ajoutez d’abord un compte courant ou un livret</strong>
            <span>Les virements sont possibles entre vos comptes et vos placements.</span>
          </div>
        {:else}
          <div class="transfer-presets">
            <div class="transfer-presets-head">
              <span>Pré-réglage</span>
              <button
                type="button"
                class="transfer-preset-add"
                onclick={() => (showNewPresetForm = !showNewPresetForm)}
              >
                {showNewPresetForm ? "Fermer" : "+ Nouveau"}
              </button>
            </div>
            <div class="transfer-preset-pills" role="group" aria-label="Pré-réglages de virement">
              {#each presets as preset (preset.id)}
                <div class={["transfer-preset-chip", preset.id === activePresetId && "is-active"]}>
                  <button
                    type="button"
                    class="transfer-preset-btn"
                    onclick={() => selectPreset(preset)}
                  >
                    {preset.name}
                  </button>
                  {#if !preset.builtIn}
                    <button
                      type="button"
                      class="transfer-preset-del"
                      aria-label={`Supprimer le pré-réglage ${preset.name}`}
                      onclick={() => deleteCustomPreset(preset.id)}
                    >
                      <Trash2 size={11} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  {/if}
                </div>
              {/each}
            </div>

            {#if showNewPresetForm}
              <div class="transfer-new-preset">
                <div class="transfer-new-preset-grid">
                  <label class="field">
                    <span>Nom</span>
                    <input type="text" placeholder="Ex. Coussin 50 €" bind:value={newPresetName} />
                  </label>
                  <label class="field">
                    <span>Cible fin de mois (€)</span>
                    <input type="text" inputmode="decimal" bind:value={newPresetTarget} />
                  </label>
                </div>
                <label class="transfer-check">
                  <input type="checkbox" bind:checked={newPresetIncludeIncomes} />
                  <span>Inclure les revenus et virements entrants automatiques</span>
                </label>
                <label class="transfer-check">
                  <input type="checkbox" bind:checked={newPresetIncludeYearly} />
                  <span>Inclure les récurrences annuelles du mois</span>
                </label>
                <div class="transfer-new-preset-actions">
                  <button type="button" class="btn btn--soft btn--sm" onclick={() => (showNewPresetForm = false)}>
                    Annuler
                  </button>
                  <button type="button" class="btn btn--dark btn--sm" onclick={saveNewPreset}>
                    Enregistrer
                  </button>
                </div>
              </div>
            {/if}
          </div>

          <form class="transfer-form" onsubmit={(event) => { event.preventDefault(); void submitTransfer(); }}>
            <label class="field">
              <span>Depuis</span>
              <select
                value={source?.id ?? ""}
                onchange={(event) => {
                  sourceId = Number(event.currentTarget.value);
                  manualAmountEdited = false;
                }}
              >
                {#each sourceAccounts as account (account.id)}
                  <option value={account.id}>{account.name}, {formatMoney(accountCurrentBalance(data, account))}</option>
                {/each}
              </select>
            </label>
            <div class="transfer-arrow" aria-hidden="true"><ArrowDown size={15} strokeWidth={1.75} /></div>
            <label class="field">
              <span>Vers</span>
              <select
                value={destination?.value ?? ""}
                onchange={(event) => {
                  destinationValue = event.currentTarget.value;
                  manualAmountEdited = false;
                }}
                disabled={destinations.length === 0}
              >
                {#each destinations as item (item.value)}
                  <option value={item.value}>{item.label}</option>
                {/each}
              </select>
            </label>

            {#if activePreset.targetBalance !== null}
              {#if autoForecast}
                <div class="transfer-calc">
                  <div class="transfer-calc-head">
                    <div class="transfer-month-nav" role="group" aria-label="Mois du pré-calcul">
                      <button
                        type="button"
                        class="transfer-month-btn"
                        aria-label="Mois précédent"
                        onclick={() => shiftForecastMonth(-1)}
                      >
                        <ChevronLeft size={13} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                      <span class="transfer-month-label">{formatMonthLong(forecastMonth)}</span>
                      <button
                        type="button"
                        class="transfer-month-btn"
                        aria-label="Mois suivant"
                        onclick={() => shiftForecastMonth(1)}
                      >
                        <ChevronRight size={13} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </div>
                    <label class="transfer-calc-target">
                      <span>Cible</span>
                      <input
                        type="text"
                        inputmode="decimal"
                        aria-label="Solde cible en fin de mois"
                        bind:value={targetOverride}
                        oninput={() => (manualAmountEdited = false)}
                      />
                      <span>€</span>
                    </label>
                  </div>

                  <div class="transfer-calc-rows">
                    <div class="transfer-calc-row">
                      <span>Solde actuel</span>
                      <strong>{formatMoney(autoForecast.currentBalance, 2)}</strong>
                    </div>
                    <div class="transfer-calc-row">
                      <span>Sorties prévues ({autoForecast.expenseCount})</span>
                      <strong class="is-negative">−{formatMoney(autoForecast.expensesTotal, 2)}</strong>
                    </div>
                    {#if autoForecast.includeIncomes && autoForecast.incomeCount > 0}
                      <div class="transfer-calc-row">
                        <span>Entrées prévues ({autoForecast.incomeCount})</span>
                        <strong class="is-positive">+{formatMoney(autoForecast.incomesTotal, 2)}</strong>
                      </div>
                    {/if}
                    <div class="transfer-calc-row transfer-calc-row--total">
                      <span>Solde projeté sans virement</span>
                      <strong class={autoForecast.projectedBalance < autoForecast.targetBalance ? "is-negative" : "is-positive"}>
                        {formatMoney(autoForecast.projectedBalance, 2)}
                      </strong>
                    </div>
                  </div>

                  <div class={["transfer-calc-result", autoForecast.recommendedTransfer > 0 ? "is-needed" : "is-covered"]}>
                    <span>
                      {autoForecast.recommendedTransfer > 0
                        ? `À virer pour finir à ${formatMoney(autoForecast.targetBalance, 2)}`
                        : "Objectif déjà couvert"}
                    </span>
                    <strong>{formatMoney(autoForecast.recommendedTransfer, 2)}</strong>
                  </div>

                  {#if autoForecast.items.length > 0}
                    <button
                      type="button"
                      class="transfer-calc-toggle"
                      onclick={() => (showCalcDetails = !showCalcDetails)}
                    >
                      {#if showCalcDetails}
                        <ChevronUp size={13} strokeWidth={1.8} aria-hidden="true" />
                        Masquer le détail des {autoForecast.items.length} échéances
                      {:else}
                        <ChevronDown size={13} strokeWidth={1.8} aria-hidden="true" />
                        Voir le détail des {autoForecast.items.length} échéances
                      {/if}
                    </button>
                    {#if showCalcDetails}
                      <ul class="transfer-calc-list">
                        {#each autoForecast.items as item (item.key)}
                          <li class={item.alreadyPosted ? "is-posted" : ""}>
                            <span class="transfer-calc-item-label">
                              <span>{formatDateShort(item.date)} · {item.label}</span>
                              {#if item.alreadyPosted}
                                <em>déjà passé</em>
                              {:else if item.source === "planned"}
                                <em>prévu</em>
                              {:else if item.frequency === "yearly"}
                                <em>annuel</em>
                              {/if}
                            </span>
                            <strong class={item.signedAmount >= 0 ? "is-positive" : "is-negative"}>
                              {item.signedAmount >= 0 ? "+" : "−"}{formatMoney(Math.abs(item.signedAmount), 2)}
                            </strong>
                          </li>
                        {/each}
                      </ul>
                    {/if}
                  {/if}
                </div>
              {:else}
                <p class="transfer-calc-hint">
                  Le pré-calcul est disponible pour les comptes courants, livrets et espèces.
                </p>
              {/if}
            {/if}

            <label class="field">
              <span>Montant</span>
              <span class="input-suffix">
                <input
                  type="text"
                  inputmode="decimal"
                  bind:value={transferAmount}
                  oninput={() => (manualAmountEdited = true)}
                  aria-label="Montant du virement"
                />
                <span>€</span>
              </span>
            </label>
            <label class="field">
              <span>Date</span>
              <input type="date" bind:value={transferDate} aria-label="Date du virement" />
            </label>

            {#if previewAmount > 0 && source}
              <div class="transfer-preview">
                <span>Source après : <strong>{formatMoney(previewSourceAfter, 2)}</strong></span>
                {#if previewDestEnd !== null}
                  <span>Fin de mois dest. : <strong>{formatMoney(previewDestEnd, 2)}</strong></span>
                {/if}
              </div>
            {/if}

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
            Un virement vers une provision sort l’argent du compte source et l’ajoute à la
            réserve, sans créer de dépense.
          {:else if activePreset.targetBalance !== null}
            Inclut les récurrences actives et les opérations déjà prévues pour le mois
            sélectionné. Un virement ne modifie pas votre budget.
          {:else}
            Un virement n’est pas une dépense : il ne modifie pas votre budget.
          {/if}
        </p>
      </article>

      <dialog
        bind:this={batchDialog}
        class="dialog dialog--wide"
        aria-labelledby="transfer-batch-title"
        onclick={handleBatchBackdrop}
      >
        <div class="modal-head">
          <div>
            <p class="eyebrow">Virements de début de mois</p>
            <h2 class="section-title" id="transfer-batch-title">Alimenter plusieurs comptes</h2>
          </div>
          <div class="transfer-batch-head-controls">
            <div class="transfer-month-nav" role="group" aria-label="Mois du calcul">
              <button
                type="button"
                class="transfer-month-btn"
                aria-label="Mois précédent"
                onclick={() => shiftForecastMonth(-1)}
              >
                <ChevronLeft size={13} strokeWidth={1.9} aria-hidden="true" />
              </button>
              <span class="transfer-month-label">{formatMonthLong(forecastMonth)}</span>
              <button
                type="button"
                class="transfer-month-btn"
                aria-label="Mois suivant"
                onclick={() => shiftForecastMonth(1)}
              >
                <ChevronRight size={13} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </div>
            <button class="icon-button icon-button--tiny" type="button" aria-label="Fermer" onclick={closeBatchModal}>
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
        <p class="section-sub">
          Depuis <strong>{source?.name ?? "—"}</strong> avec le pré-réglage
          <strong>{batchPreset.name}</strong> (cible {formatMoney(batchTarget, 2)}).
          Inclut les récurrences actives et les opérations déjà prévues pour le mois sélectionné.
        </p>
        <div class="table-wrap transfer-batch-table-wrap">
          <table class="ledger transfer-batch-table">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Inclure</span></th>
                <th scope="col">Compte</th>
                <th scope="col" class="num">Solde actuel</th>
                <th scope="col" class="num">Auto. du mois</th>
                <th scope="col" class="num">Projeté</th>
                <th scope="col" class="num">À virer</th>
              </tr>
            </thead>
            <tbody>
              {#each batchRows as row (row.account.id)}
                {const autoNet = $derived(round2(row.forecast.incomesTotal - row.forecast.expensesTotal))}
                <tr class={batchSelected[row.account.id] ? "" : "is-muted"}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Inclure ${row.account.name}`}
                      checked={Boolean(batchSelected[row.account.id])}
                      onchange={(event) => {
                        batchSelected = {
                          ...batchSelected,
                          [row.account.id]: event.currentTarget.checked,
                        };
                      }}
                    />
                  </td>
                  <td>
                    <span class="op-label">{row.account.name}</span>
                    <span class="op-account">{accountKindLabel(row.account.kind)}</span>
                  </td>
                  <td class="num">{formatMoney(row.forecast.currentBalance, 2)}</td>
                  <td class={["num", autoNet < 0 ? "is-negative" : autoNet > 0 ? "is-positive" : ""]}>
                    {autoNet === 0 ? "—" : `${autoNet > 0 ? "+" : "−"}${formatMoney(Math.abs(autoNet), 2)}`}
                  </td>
                  <td class={["num", row.forecast.projectedBalance < batchTarget ? "is-negative" : "is-positive"]}>
                    {formatMoney(row.forecast.projectedBalance, 2)}
                  </td>
                  <td class="num">
                    <strong>{row.forecast.recommendedTransfer > 0 ? formatMoney(row.forecast.recommendedTransfer, 2) : "—"}</strong>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <div class="transfer-batch-footer">
          <div class="transfer-batch-summary">
            <span>Total à virer : <strong>{formatMoney(batchTotal, 2)}</strong></span>
            {#if source}
              <span>
                Solde de {source.name} après :
                <strong>{formatMoney(round2(accountCurrentBalance(data, source) - batchTotal), 2)}</strong>
              </span>
            {/if}
          </div>
          <div class="transfer-batch-actions">
            <button class="btn btn--soft btn--sm" type="button" onclick={closeBatchModal}>Annuler</button>
            <button
              class="btn btn--dark btn--sm"
              type="button"
              disabled={batchSubmitting || app.saving || batchSelectedCount === 0}
              onclick={() => void submitBatchTransfers()}
            >
              {batchSubmitting
                ? "Enregistrement…"
                : `Enregistrer ${batchSelectedCount} ${plural(batchSelectedCount, "virement", "virements")}`}
            </button>
          </div>
        </div>
      </dialog>

      <article class="panel local-panel">
        <span class="local-panel-icon"><ShieldCheck size={17} strokeWidth={1.75} aria-hidden="true" /></span>
        <h2 class="section-title">Aucune connexion bancaire</h2>
        <p class="section-sub">Les soldes sont mis à jour manuellement. Rien ne quitte cet ordinateur.</p>
      </article>
    </div>
  </div>
</section>
