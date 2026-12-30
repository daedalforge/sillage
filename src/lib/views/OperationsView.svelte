<script lang="ts">
  import { ArrowLeftRight, ChevronDown, FileUp, Landmark, Pencil, Plus, Repeat2, Search, Tags } from "@lucide/svelte";
  import {
    accountAvailableOnDate,
    cashAccounts,
    cashFlow,
    cashFlowOf,
    categoriesOf,
    formatDateShort,
    formatMoney,
    formatMonthLong,
    formatSignedMoney,
    isRecurringTransaction,
    monthTransactions,
    normalizeText,
    plural,
    recurrencePresetFromTransaction,
    totalCashAvailableOnDate,
    transactionAccountLabel,
    transactionCategory,
    transactionDisplayAmount,
  } from "../domain";
  import { app, openModal } from "../store.svelte";
  import type { Transaction } from "../types";

  const data = $derived(app.data!);
  let search = $state("");
  let accountFilter = $state("");
  let categoryFilter = $state("");
  let typeFilter = $state("");
  let showAll = $state(false);

  const month = $derived(app.month);
  const transactions = $derived(monthTransactions(data, month));
  const summary = $derived(cashFlow(data, month));
  const expenseCount = $derived(transactions.filter((transaction) => transaction.kind === "expense").length);
  const incomeCount = $derived(transactions.filter((transaction) => transaction.kind === "income").length);
  const transferCount = $derived(transactions.filter((transaction) => transaction.kind === "transfer").length);
  const monthName = $derived(formatMonthLong(month));
  const limit = 12;
  const filtersActive = $derived(Boolean(search.trim() || accountFilter || categoryFilter || typeFilter));

  const filtered = $derived.by(() => {
    const needle = normalizeText(search.trim());
    return transactions.filter((transaction) => {
      if (accountFilter) {
        const [type, rawId] = accountFilter.split(":");
        const id = Number(rawId);
        if (type === "account" && transaction.accountId !== id && transaction.toAccountId !== id) return false;
        if (type === "envelope" && transaction.toEnvelopeId !== id) return false;
      }
      if (categoryFilter) {
        if (transaction.categoryId !== Number(categoryFilter)) return false;
      }
      if (typeFilter && transaction.kind !== typeFilter) return false;
      if (!needle) return true;
      const category = transactionCategory(data, transaction);
      const account = transactionAccountLabel(data, transaction);
      const haystack = normalizeText(
        [transaction.label, category.name, account, transaction.note].join(" ")
      );
      return haystack.includes(needle);
    });
  });
  const filteredFlow = $derived(cashFlowOf(filtered));
  const filteredDayBalance = $derived.by(() => {
    if (accountFilter.startsWith("account:")) {
      const id = Number(accountFilter.split(":")[1]);
      const account = data.accounts.find((item) => item.id === id);
      if (account) return accountAvailableOnDate(data, account, data.today);
    }
    return totalCashAvailableOnDate(data, data.today);
  });
  const visible = $derived(showAll ? filtered : filtered.slice(0, limit));

  $effect(() => {
    month;
    showAll = false;
  });

  function resetShowAll(): void {
    showAll = false;
  }

  function editTransaction(transaction: Transaction): void {
    openModal({ type: "transaction", transaction });
  }

  function createRecurrence(transaction: Transaction): void {
    openModal({ type: "recurrence", preset: recurrencePresetFromTransaction(transaction) });
  }
</script>

<section class="view is-active" data-view-panel="operations">
  <div class="stat-strip" aria-label={`Résumé de ${monthName}`}>
    <div class="stat">
      <span>Dépenses</span>
      <strong>{formatMoney(summary.expenses)}</strong>
      <small>{expenseCount} {plural(expenseCount, "opération", "opérations")}</small>
    </div>
    <div class="stat">
      <span>Revenus</span>
      <strong class="is-positive">{formatMoney(summary.income)}</strong>
      <small>{incomeCount} {plural(incomeCount, "entrée", "entrées")}</small>
    </div>
    <div class="stat">
      <span>Transferts</span>
      <strong>{formatMoney(summary.transfers)}</strong>
      <small>{transferCount} {plural(transferCount, "virement", "virements")}</small>
    </div>
    <div class="stat">
      <span>Solde du mois</span>
      <strong class={summary.balance >= 0 ? "is-positive" : undefined}>{formatMoney(summary.balance)}</strong>
      <small>revenus − dépenses</small>
    </div>
    {#if filtersActive}
      <div class="stat-filter" role="group" aria-label="Totaux des opérations filtrées">
        <span class="stat-filter-label">Filtré</span>
        <span>Dépenses <strong>{formatMoney(filteredFlow.expenses)}</strong></span>
        <span>Revenus <strong class="is-positive">{formatMoney(filteredFlow.income)}</strong></span>
        <span>Transferts <strong>{formatMoney(filteredFlow.transfers)}</strong></span>
        <span>
          Solde
          <strong class={filteredFlow.balance >= 0 ? "is-positive" : ""}>
            {formatMoney(filteredFlow.balance)}
          </strong>
        </span>
        <span>
          Solde du jour
          <strong class={filteredDayBalance >= 0 ? "is-positive" : ""}>
            {formatMoney(filteredDayBalance)}
          </strong>
        </span>
      </div>
    {/if}
  </div>

  <div class="toolbar">
    <label class="search-box">
      <span class="sr-only">Rechercher une opération</span>
      <Search size={15} strokeWidth={1.75} aria-hidden="true" />
      <input
        id="operation-search"
        type="search"
        placeholder="Rechercher un libellé, une catégorie…"
        autocomplete="off"
        bind:value={search}
        oninput={resetShowAll}
      />
    </label>
    <label class="select-box">
      <span class="sr-only">Filtrer par type</span>
      <ArrowLeftRight size={15} strokeWidth={1.75} aria-hidden="true" />
      <select bind:value={typeFilter} onchange={resetShowAll}>
        <option value="">Tous les types</option>
        <option value="expense">Dépenses</option>
        <option value="income">Revenus</option>
        <option value="transfer">Transferts</option>
      </select>
      <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
    </label>
    <label class="select-box">
      <span class="sr-only">Filtrer par compte</span>
      <Landmark size={15} strokeWidth={1.75} aria-hidden="true" />
      <select bind:value={accountFilter} onchange={resetShowAll}>
        <option value="">Tous les comptes</option>
        {#each cashAccounts(data) as account (account.id)}
          <option value={`account:${account.id}`}>{account.name}</option>
        {/each}
        {#each data.envelopes as envelope (envelope.id)}
          <option value={`envelope:${envelope.id}`}>{envelope.name}</option>
        {/each}
      </select>
      <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
    </label>
    <label class="select-box">
      <span class="sr-only">Filtrer par catégorie</span>
      <Tags size={15} strokeWidth={1.75} aria-hidden="true" />
      <select bind:value={categoryFilter} onchange={resetShowAll}>
        <option value="">Toutes les catégories</option>
        {#each [...categoriesOf(data, "expense"), ...categoriesOf(data, "income")] as category (category.id)}
          <option value={String(category.id)}>{category.name}</option>
        {/each}
      </select>
      <ChevronDown class="select-chevron" size={13} strokeWidth={1.75} aria-hidden="true" />
    </label>
    <span class="result-count">
      {filtered.length} {plural(filtered.length, "opération", "opérations")}
    </span>
  </div>

  <article class="panel panel--table operations-panel">
    <header class="section-head">
      <div>
        <h2 class="section-title">Journal de {monthName.toLowerCase()}</h2>
        <p class="section-sub">Tous les mouvements du mois, du plus récent au plus ancien.</p>
      </div>
      <button class="btn btn--outline btn--sm" type="button" onclick={() => openModal({ type: "import" })}>
        <FileUp size={15} strokeWidth={1.75} aria-hidden="true" />Importer un relevé
      </button>
    </header>

    {#if filtered.length === 0}
      <div class="empty-state">
        <span class="empty-icon">
          {#if transactions.length === 0}
            <Plus size={17} strokeWidth={1.75} aria-hidden="true" />
          {:else}
            <Search size={17} strokeWidth={1.75} aria-hidden="true" />
          {/if}
        </span>
        {#if transactions.length === 0}
          <strong>Aucune opération en {monthName.toLowerCase()}</strong>
          <span>Ajoutez votre premier mouvement pour commencer à suivre ce mois.</span>
          <button class="btn btn--soft btn--sm empty-action" type="button" onclick={() => openModal({ type: "transaction" })}>
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Ajouter une opération
          </button>
        {:else}
          <strong>Aucune opération ne correspond</strong>
          <span>Essayez un autre libellé ou retirez un filtre.</span>
        {/if}
      </div>
    {:else}
      <div class="table-wrap">
        <table class="ledger operations-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Libellé</th>
              <th scope="col">Catégorie</th>
              <th scope="col">Compte</th>
              <th scope="col" class="num">Montant</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each visible as transaction (transaction.id)}
              {const category = $derived(transactionCategory(data, transaction))}
              <tr>
                <td class="op-date">{formatDateShort(transaction.date)}</td>
                <td>
                  <span class="op-label">
                    {transaction.label}
                    {#if isRecurringTransaction(transaction)}
                      <span class="recurring-mark" title="Opération récurrente">
                        <Repeat2 size={13} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                    {/if}
                  </span>
                </td>
                <td>
                  <span class="category-chip"><i class="cat-dot" style={`--cat:${category.color}`}></i>{category.name}</span>
                </td>
                <td class="op-account">{transactionAccountLabel(data, transaction)}</td>
                <td class="num">
                  <span class={`amount${transaction.kind === "income" ? " amount--income" : transaction.kind === "transfer" ? " amount--transfer" : ""}`}>
                    {formatSignedMoney(transactionDisplayAmount(transaction), 2)}
                  </span>
                </td>
                <td class="op-actions operation-actions">
                  {#if !isRecurringTransaction(transaction)}
                    <button
                      class="icon-button icon-button--tiny"
                      type="button"
                      aria-label={`Créer une récurrence depuis ${transaction.label}`}
                      title="Créer une récurrence depuis cette opération"
                      onclick={() => createRecurrence(transaction)}
                    >
                      <Repeat2 size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  {/if}
                  <button class="icon-button icon-button--tiny" type="button" aria-label={`Modifier ${transaction.label}`} onclick={() => editTransaction(transaction)}>
                    <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if filtered.length > limit}
        <div class="table-footer">
          <button class="btn btn--outline btn--sm" type="button" onclick={() => (showAll = !showAll)}>
            {showAll ? "Réduire la liste" : "Afficher plus d’opérations"}
          </button>
        </div>
      {/if}
    {/if}
  </article>
</section>
