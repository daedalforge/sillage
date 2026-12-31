<script lang="ts">
  import { untrack } from "svelte";
  import { Lock, Plus, RefreshCw, Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import {
    envelopeKindLabel,
    envelopeKindOptions,
    formatAmountInput,
    formatMoney,
    formatNumber,
    formatPercent,
    formatSignedMoney,
    formatUnitPrice,
    parseAmount,
    round2,
  } from "../domain";
  import {
    app,
    closeModal,
    errorMessage,
    handleMutation,
    requestConfirm,
    showToast,
  } from "../store.svelte";
  import type { Envelope, EnvelopeKind, EnvelopeSupportInput } from "../types";
  import BaseModal from "./BaseModal.svelte";

  interface SupportDraft {
    key: string;
    name: string;
    value: string;
    color: string;
    isCash: boolean;
    symbol: string;
    resolvedSymbol: string;
    quantity: string;
    pru: string;
    investedAmount: string;
    unitPrice: number | null;
    quoteCurrency: string;
    quotedAt: string | null;
    quoteLoading: boolean;
    quoteHint: string;
    quoteError: string;
  }

  let {
    envelope,
    presetKind,
  }: {
    envelope?: Envelope;
    presetKind?: EnvelopeKind;
  } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(envelope));
  const usedCount = $derived(
    envelope
      ? data.transactions.filter((transaction) => transaction.toEnvelopeId === envelope.id).length +
        data.recurrences.filter((recurrence) => recurrence.toEnvelopeId === envelope.id).length
      : 0
  );
  const palette = ["#1e4d3b", "#4e8a6a", "#6b7e9c", "#c49a4a", "#a25e85", "#4b7c9b", "#7f6b9e"];

  function initialPruText(quantity?: number | null, invested?: number | null): string {
    if (
      quantity != null &&
      quantity > 0 &&
      invested != null &&
      Number.isFinite(invested) &&
      invested >= 0
    ) {
      return formatAmountInput(Math.round((invested / quantity) * 10000) / 10000);
    }
    return "";
  }

  const initial = untrack(() => ({
    name: envelope?.name ?? "",
    kind: (envelope?.kind ?? presetKind ?? "pea") as EnvelopeKind,
    provider: envelope?.provider ?? "",
    contributions: envelope ? formatNumber(envelope.contributions, 2) : "0,00",
    supports: (envelope?.supports ?? []).map((support) => ({
      key: `support-${support.id}`,
      name: support.name,
      value: formatNumber(support.value, 2),
      color: support.color,
      isCash: support.isCash,
      symbol: support.symbol ?? "",
      resolvedSymbol: support.resolvedSymbol ?? "",
      quantity:
        support.quantity != null && support.quantity > 0
          ? formatAmountInput(support.quantity)
          : "",
      pru: initialPruText(support.quantity, support.investedAmount),
      investedAmount:
        support.investedAmount != null && Number.isFinite(support.investedAmount)
          ? formatNumber(support.investedAmount, 2)
          : "",
      unitPrice: support.unitPrice ?? null,
      quoteCurrency: support.quoteCurrency ?? "",
      quotedAt: support.quotedAt ?? null,
      quoteLoading: false,
      quoteHint:
        support.unitPrice != null && support.unitPrice > 0
          ? `Dernier cours : ${formatUnitPrice(support.unitPrice)}`
          : "",
      quoteError: "",
    })),
  }));

  let name = $state(initial.name);
  let kind = $state<EnvelopeKind>(initial.kind);
  const isProvision = $derived(kind === "provision");
  const kindOptions = $derived.by(() => {
    let options = envelopeKindOptions();
    if (editing) {
      const provision = envelope?.kind === "provision";
      options = options.filter((option) => (option === "provision") === provision);
    } else if (app.view === "investissements" && kind !== "provision") {
      options = options.filter((option) => option !== "provision");
    }
    return options;
  });
  let provider = $state(initial.provider);
  let contributions = $state(initial.contributions);
  let supports = $state<SupportDraft[]>(initial.supports);
  let error = $state("");

  const hasCashSupport = $derived(supports.some((support) => support.isCash));
  const supportTotal = $derived(
    supports.reduce((total, support) => total + (parseAmount(support.value) ?? 0), 0)
  );
  const contributionTotal = $derived(parseAmount(contributions) ?? 0);
  const nonCashWithCost = $derived(
    supports.filter(
      (support) =>
        !support.isCash &&
        support.investedAmount.trim() !== "" &&
        (parseAmount(support.investedAmount) ?? -1) >= 0
    )
  );
  const investedSupportsTotal = $derived(
    round2(
      nonCashWithCost.reduce(
        (sum, support) => sum + (parseAmount(support.investedAmount) ?? 0),
        0
      )
    )
  );
  const comparedSupportsValue = $derived(
    round2(
      nonCashWithCost.reduce((sum, support) => sum + (parseAmount(support.value) ?? 0), 0)
    )
  );
  const summaryGain = $derived(
    nonCashWithCost.length > 0
      ? round2(comparedSupportsValue - investedSupportsTotal)
      : round2(supportTotal - contributionTotal)
  );

  function addSupport(isCash = false): void {
    const index = supports.length;
    supports = [
      ...supports,
      {
        key: `new-${Date.now()}-${index}`,
        name: isCash ? "Liquidités" : "",
        value: "0,00",
        color: isCash ? "#c9d8cc" : palette[index % palette.length],
        isCash,
        symbol: "",
        resolvedSymbol: "",
        quantity: "",
        pru: "",
        investedAmount: "",
        unitPrice: null,
        quoteCurrency: "",
        quotedAt: null,
        quoteLoading: false,
        quoteHint: "",
        quoteError: "",
      },
    ];
  }

  function removeSupport(key: string): void {
    supports = supports.filter((support) => support.key !== key);
  }

  function onSymbolInput(support: SupportDraft): void {
    support.quoteError = "";
    if (!support.symbol.trim()) {
      support.resolvedSymbol = "";
      support.unitPrice = null;
      support.quoteCurrency = "";
      support.quotedAt = null;
      support.quoteHint = "";
    }
  }

  function onQuantityInput(support: SupportDraft): void {
    const qty = parseAmount(support.quantity);
    if (qty != null && qty > 0) {
      if (support.unitPrice != null && support.unitPrice > 0 && support.symbol.trim()) {
        support.value = formatNumber(round2(qty * support.unitPrice), 2);
      }
      const pru = parseAmount(support.pru);
      if (pru != null && pru >= 0) {
        support.investedAmount = formatNumber(round2(qty * pru), 2);
      } else {
        const inv = parseAmount(support.investedAmount);
        if (inv != null && inv >= 0) {
          support.pru = formatAmountInput(Math.round((inv / qty) * 10000) / 10000);
        }
      }
    }
  }

  function onPruInput(support: SupportDraft): void {
    const pru = parseAmount(support.pru);
    const qty = parseAmount(support.quantity);
    if (pru != null && pru >= 0 && qty != null && qty > 0) {
      support.investedAmount = formatNumber(round2(qty * pru), 2);
    } else if (!support.pru.trim() && qty != null && qty > 0) {
      support.investedAmount = "";
    }
  }

  function onInvestedInput(support: SupportDraft): void {
    const inv = parseAmount(support.investedAmount);
    const qty = parseAmount(support.quantity);
    if (inv != null && inv >= 0 && qty != null && qty > 0) {
      support.pru = formatAmountInput(Math.round((inv / qty) * 10000) / 10000);
    } else if (!support.investedAmount.trim()) {
      support.pru = "";
    }
  }

  async function verifyQuote(support: SupportDraft): Promise<void> {
    const clean = support.symbol.trim();
    if (!clean) {
      support.quoteError = "Saisissez un code ISIN ou ticker (ex. CW8.PA).";
      return;
    }
    support.quoteLoading = true;
    support.quoteError = "";
    try {
      const quote = await api.lookupQuote(clean, true);
      support.symbol = clean.toUpperCase();
      support.resolvedSymbol = quote.resolvedSymbol;
      support.unitPrice = quote.unitPrice;
      support.quoteCurrency = quote.currency;
      support.quotedAt = quote.quotedAt;
      if (!support.name.trim() && quote.name) {
        support.name = quote.name.slice(0, 80);
      }
      const qty = parseAmount(support.quantity);
      if (qty != null && qty > 0) {
        support.value = formatNumber(round2(qty * quote.unitPrice), 2);
      }
      support.quoteHint = `${quote.resolvedSymbol} · ${formatUnitPrice(quote.unitPrice)}`;
    } catch (err) {
      support.quoteError = errorMessage(err);
    } finally {
      support.quoteLoading = false;
    }
  }

  function draftGainInfo(support: SupportDraft): { gain: number; percent: number | null } | null {
    if (support.isCash || !support.investedAmount.trim()) return null;
    const val = parseAmount(support.value);
    const inv = parseAmount(support.investedAmount);
    if (val == null || inv == null || inv < 0) return null;
    const gain = round2(val - inv);
    const percent = inv > 0 ? (gain / inv) * 100 : null;
    return { gain, percent };
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!name.trim()) {
      error = isProvision
        ? "Le nom de la provision est obligatoire."
        : "Le nom de l’enveloppe est obligatoire.";
      return;
    }
    const parsedContributions = parseAmount(contributions);
    if (parsedContributions === null || parsedContributions < 0) {
      error = isProvision
        ? "Le montant réservé doit être un nombre positif."
        : "Les versements doivent être un nombre positif.";
      return;
    }
    const parsedSupports: EnvelopeSupportInput[] = [];
    if (isProvision) {
      parsedSupports.push({
        name: "Liquidités",
        value: parsedContributions,
        color: "#c9d8cc",
        isCash: true,
      });
    } else {
      for (const support of supports) {
        const value = parseAmount(support.value);
        if (!support.name.trim()) {
          error = "Chaque support doit avoir un nom.";
          return;
        }
        if (value === null) {
          error = `La valeur de « ${support.name.trim()} » est invalide.`;
          return;
        }
        if (support.isCash) {
          parsedSupports.push({
            name: support.name.trim(),
            value,
            color: support.color,
            isCash: true,
          });
          continue;
        }

        const cleanSymbol = support.symbol.trim().toUpperCase();
        let parsedQty: number | null = null;
        if (support.quantity.trim() !== "") {
          const q = parseAmount(support.quantity);
          if (q === null || q <= 0) {
            error = `La quantité de « ${support.name.trim()} » doit être strictement positive.`;
            return;
          }
          parsedQty = q;
        }
        if (cleanSymbol && parsedQty === null) {
          error = `Indiquez le nombre de parts pour « ${support.name.trim()} » afin de calculer sa valeur depuis le cours.`;
          return;
        }

        let parsedInvested: number | null = null;
        if (support.investedAmount.trim() !== "") {
          const inv = parseAmount(support.investedAmount);
          if (inv === null || inv < 0) {
            error = `Le montant acheté de « ${support.name.trim()} » doit être positif.`;
            return;
          }
          parsedInvested = round2(inv);
        } else if (support.pru.trim() !== "" && parsedQty !== null) {
          const pru = parseAmount(support.pru);
          if (pru === null || pru < 0) {
            error = `Le PRU de « ${support.name.trim()} » doit être positif.`;
            return;
          }
          parsedInvested = round2(parsedQty * pru);
        }

        parsedSupports.push({
          name: support.name.trim(),
          value,
          color: support.color,
          isCash: false,
          symbol: cleanSymbol,
          resolvedSymbol: cleanSymbol ? support.resolvedSymbol : "",
          quantity: parsedQty,
          investedAmount: parsedInvested,
          unitPrice: cleanSymbol ? support.unitPrice : null,
          quoteCurrency: cleanSymbol ? support.quoteCurrency : "",
          quotedAt: cleanSymbol ? support.quotedAt : null,
        });
      }
    }

    const ok = await handleMutation(() =>
      api.saveEnvelopeFull({
        id: envelope?.id ?? null,
        name: name.trim(),
        kind,
        provider: provider.trim(),
        contributions: parsedContributions,
        supports: parsedSupports,
      })
    );
    if (!ok) return;
    showToast(
      editing
        ? isProvision
          ? "Provision modifiée."
          : "Enveloppe modifiée."
        : isProvision
          ? "Provision ajoutée."
          : "Enveloppe ajoutée."
    );
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!envelope || usedCount > 0) return;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${envelope.name} » ?`,
        message: "L’enveloppe et tous ses supports associés seront supprimés.",
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() => api.deleteEnvelope(envelope.id));
    if (!ok) return;
    showToast(isProvision ? "Provision supprimée." : "Enveloppe supprimée.");
    closeModal();
  }
</script>

<BaseModal labelId="envelope-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">{isProvision ? "Provision / acompte" : "Investissement"}</p>
        <h2 id="envelope-modal-title">
          {editing
            ? isProvision
              ? "Modifier la provision"
              : "Modifier l’enveloppe"
            : isProvision
              ? "Nouvelle provision"
              : "Nouvelle enveloppe"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <div class="form-grid">
      <label class="field">
        <span>Type</span>
        <select bind:value={kind}>
          {#each kindOptions as option (option)}
            <option value={option}>{envelopeKindLabel(option)}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>Nom</span>
        <input
          type="text"
          required
          maxlength="80"
          placeholder={isProvision ? "Ex. Impôt sur le revenu" : "Ex. Bourse Direct"}
          bind:value={name}
        />
      </label>
    </div>

    {#if isProvision}
      <label class="field">
        <span>Montant réservé</span>
        <span class="input-suffix">
          <input type="text" inputmode="decimal" required bind:value={contributions} />
          <span>€</span>
        </span>
      </label>
      <label class="field">
        <span>Précision <em>facultatif</em></span>
        <input type="text" maxlength="80" placeholder="Ex. échéance septembre" bind:value={provider} />
      </label>
    {:else}
      <div class="form-grid">
        <label class="field">
          <span>Établissement <em>facultatif</em></span>
          <input
            type="text"
            maxlength="80"
            placeholder={kind === "pea" ? "Ex. BoursoBank, Bourse Direct, Fortuneo" : "Ex. Linxea"}
            bind:value={provider}
          />
        </label>
        <label class="field">
          <span>Versements cumulés</span>
          <span class="input-suffix">
            <input type="text" inputmode="decimal" required bind:value={contributions} />
            <span>€</span>
          </span>
        </label>
      </div>
    {/if}

    {#if isProvision}
      <p class="form-help">
        Une provision est une réserve autonome, hors de vos comptes, pour une dépense future.
        Pour la financer, faites un virement depuis le compte de votre choix. Elle ne compte ni
        dans votre patrimoine ni dans vos investissements : c’est de la trésorerie réservée.
      </p>
    {:else}
      <section class="form-section">
        <div class="support-head support-head--modal">
          <div>
            <h3>Supports</h3>
            <p class="section-sub">
              Renseignez un code ISIN ou ticker (ex. <code>CW8.PA</code> ou <code>LU1681043599</code>),
              vos parts et votre PRU / montant acheté pour actualiser automatiquement les cours.
            </p>
          </div>
          <div class="support-modal-actions">
            {#if !hasCashSupport}
              <button class="btn btn--outline btn--sm" type="button" onclick={() => addSupport(true)}>
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />Poche espèces
              </button>
            {/if}
            <button class="btn btn--soft btn--sm" type="button" onclick={() => addSupport(false)}>
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />Ajouter un support
            </button>
          </div>
        </div>

        {#if supports.length === 0}
          <p class="empty-inline">
            Aucun support. Ajoutez un ETF, une action, un fonds ou une poche de liquidités.
          </p>
        {:else}
          <div class="supports-editor">
            {#each supports as support (support.key)}
              {const gainInfo = $derived(draftGainInfo(support))}
              {const isAutoValued = $derived(
                !support.isCash &&
                  Boolean(support.symbol.trim()) &&
                  support.unitPrice != null &&
                  support.unitPrice > 0 &&
                  (parseAmount(support.quantity) ?? 0) > 0
              )}
              <div class={["support-draft-card", support.isCash && "support-draft-card--cash"]}>
                <div class="support-edit-row">
                  <input type="color" bind:value={support.color} aria-label="Couleur du support" />
                  <label class="field">
                    <span class="sr-only">Nom du support</span>
                    <input
                      type="text"
                      placeholder={support.isCash ? "Liquidités" : "Nom du support (ex. Amundi MSCI World)"}
                      bind:value={support.name}
                    />
                  </label>
                  <label class="field">
                    <span class="sr-only">Valeur actuelle du support</span>
                    <span class="input-suffix" title={isAutoValued ? "Calculé depuis Quantité × Cours actuel" : "Valeur actuelle"}>
                      <input
                        type="text"
                        inputmode="decimal"
                        readonly={isAutoValued}
                        class={isAutoValued ? "is-computed" : undefined}
                        bind:value={support.value}
                      />
                      <span>€</span>
                    </span>
                  </label>
                  {#if support.isCash && usedCount > 0}
                    <span class="support-lock" title="Poche de liquidités liée aux transferts">
                      <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                  {:else}
                    <button
                      class="icon-button icon-button--tiny"
                      type="button"
                      aria-label={`Supprimer le support ${support.name || "sans nom"}`}
                      onclick={() => removeSupport(support.key)}
                    >
                      <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  {/if}
                </div>

                {#if !support.isCash}
                  <div class="support-market-grid">
                    <div class="field">
                      <span>ISIN ou ticker <em>auto</em></span>
                      <div class="symbol-lookup-row">
                        <input
                          type="text"
                          maxlength="24"
                          placeholder="CW8.PA ou LU1681043599"
                          bind:value={support.symbol}
                          oninput={() => onSymbolInput(support)}
                        />
                        <button
                          class="btn btn--outline btn--sm symbol-lookup-btn"
                          type="button"
                          disabled={support.quoteLoading || !support.symbol.trim()}
                          title="Récupérer le cours actuel sur Yahoo Finance"
                          onclick={() => void verifyQuote(support)}
                        >
                          <RefreshCw
                            size={13}
                            strokeWidth={1.85}
                            class={support.quoteLoading ? "is-spinning" : undefined}
                            aria-hidden="true"
                          />
                          <span>Cours</span>
                        </button>
                      </div>
                    </div>

                    <label class="field">
                      <span>Quantité (parts)</span>
                      <input
                        type="text"
                        inputmode="decimal"
                        placeholder="Ex. 32"
                        bind:value={support.quantity}
                        oninput={() => onQuantityInput(support)}
                      />
                    </label>

                    <label class="field">
                      <span>PRU / part</span>
                      <span class="input-suffix">
                        <input
                          type="text"
                          inputmode="decimal"
                          placeholder="Ex. 450,00"
                          bind:value={support.pru}
                          oninput={() => onPruInput(support)}
                        />
                        <span>€</span>
                      </span>
                    </label>

                    <label class="field">
                      <span>Montant acheté</span>
                      <span class="input-suffix">
                        <input
                          type="text"
                          inputmode="decimal"
                          placeholder="Ex. 14 400,00"
                          bind:value={support.investedAmount}
                          oninput={() => onInvestedInput(support)}
                        />
                        <span>€</span>
                      </span>
                    </label>
                  </div>

                  {#if support.quoteError || support.quoteHint || gainInfo}
                    <div class="support-draft-meta">
                      {#if support.quoteError}
                        <span class="support-quote-err">{support.quoteError}</span>
                      {:else if support.quoteHint}
                        <span class="support-quote-ok">{support.quoteHint}</span>
                      {:else}
                        <span></span>
                      {/if}
                      {#if gainInfo}
                        <span class={["support-draft-gain", gainInfo.gain >= 0 ? "is-positive" : "text-danger"]}>
                          +/- value : {formatSignedMoney(gainInfo.gain, 2)}
                          {#if gainInfo.percent !== null}
                            ({gainInfo.gain >= 0 ? "+" : ""}{formatPercent(gainInfo.percent, 1)})
                          {/if}
                        </span>
                      {/if}
                    </div>
                  {/if}
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if !isProvision}
      <div class="budget-form-facts">
        <div>
          <span>Valeur totale</span>
          <strong>{formatMoney(supportTotal, 2)}</strong>
        </div>
        {#if nonCashWithCost.length > 0}
          <div>
            <span>Montant acheté (supports)</span>
            <strong>{formatMoney(investedSupportsTotal, 2)}</strong>
          </div>
        {/if}
        <div>
          <span>{nonCashWithCost.length > 0 ? "+/- value sur supports" : "Plus-value vs versements"}</span>
          <strong class={summaryGain >= 0 ? "is-positive" : "text-danger"}>
            {formatSignedMoney(summaryGain, 2)}
          </strong>
        </div>
      </div>
    {/if}

    {#if usedCount > 0}
      <p class="form-help">
        {isProvision ? "Cette provision reçoit" : "Cette enveloppe reçoit"} {usedCount} {usedCount > 1 ? "transferts" : "transfert"}.
        La poche de liquidités doit être conservée et {isProvision ? "la provision" : "l’enveloppe"} ne peut pas être supprimée.
      </p>
    {/if}

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if editing}
        <button
          class="btn btn--danger"
          type="button"
          disabled={app.saving || usedCount > 0}
          onclick={() => void remove()}
        >
          <Trash size={15} strokeWidth={1.75} aria-hidden="true" />Supprimer
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        {editing ? "Enregistrer" : isProvision ? "Créer la provision" : "Créer l’enveloppe"}
      </button>
    </div>
  </form>
</BaseModal>
