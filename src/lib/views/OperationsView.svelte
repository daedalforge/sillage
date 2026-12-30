<script lang="ts">
  import {
    ArrowLeftRight,
    ChevronDown,
    FileUp,
    Landmark,
    Pencil,
    Plus,
    Repeat2,
    Search,
    Tags,
    Trash,
    X,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    accountAvailableOnDate,
    cashAccounts,
    cashFlow,
    cashFlowOf,
    categoriesOf,
    formatDateLong,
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
  import {
    app,
    handleMutation,
    openModal,
    requestConfirm,
    showToast,
    showToastWithUndo,
  } from "../store.svelte";
  import type { Transaction, TransactionInput } from "../types";

  type QuickPill = "all" | "expense" | "income" | "transfer" | "recurring" | "review";

  const data = $derived(app.data!);
  let search = $state("");
  let accountFilter = $state("");
  let categoryFilter = $state("");
  let typeFilter = $state("");
  let quickPill = $state<QuickPill>("all");
  let showAll = $state(false);
  let selectedIds = $state<number[]>([]);
  let openCategoryPopoverId = $state<number | null>(null);
  let bulkCategoryId = $state("");

  const month = $derived(app.month);
  const transactions = $derived(monthTransactions(data, month));
  const summary = $derived(cashFlow(data, month));
  const expenseCount = $derived(transactions.filter((transaction) => transaction.kind === "expense").length);
  const incomeCount = $derived(transactions.filter((transaction) => transaction.kind === "income").length);
  const transferCount = $derived(transactions.filter((transaction) => transaction.kind === "transfer").length);
  const recurringCount = $derived(transactions.filter((transaction) => isRecurringTransaction(transaction)).length);

  const reviewCategoryIds = $derived(
    new Set(
      data.categories
        .filter((category) =>
          ["divers", "autres", "other", "miscellaneous"].includes(normalizeText(category.name))
        )
        .map((category) => category.id)
    )
  );
  const reviewCount = $derived(
    transactions.filter(
      (transaction) =>
        transaction.kind !== "transfer" &&
        (transaction.categoryId === null || reviewCategoryIds.has(transaction.categoryId))
    ).length
  );

  const monthName = $derived(formatMonthLong(month));
  const limit = 24;
  const filtersActive = $derived(
    Boolean(search.trim() || accountFilter || categoryFilter || typeFilter || quickPill !== "all")
  );

  const filtered = $derived.by(() => {
    const needle = normalizeText(search.trim());
    return transactions.filter((transaction) => {
      if (quickPill === "expense" && transaction.kind !== "expense") return false;
      if (quickPill === "income" && transaction.kind !== "income") return false;
      if (quickPill === "transfer" && transaction.kind !== "transfer") return false;
      if (quickPill === "recurring" && !isRecurringTransaction(transaction)) return false;
      if (
        quickPill === "review" &&
        (transaction.kind === "transfer" ||
          (transaction.categoryId !== null && !reviewCategoryIds.has(transaction.categoryId)))
      ) {
        return false;
      }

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

  const groupedVisible = $derived.by(() => {
    const groups: Array<{ date: string; label: string; total: number; items: Transaction[] }> = [];
    const yesterdayDate = (() => {
      const parsed = new Date(`${data.today}T12:00:00`);
      parsed.setDate(parsed.getDate() - 1);
      return parsed.toISOString().slice(0, 10);
    })();

    for (const transaction of visible) {
      let group = groups.find((entry) => entry.date === transaction.date);
      if (!group) {
        let label = formatDateLong(transaction.date);
        if (transaction.date === data.today) {
          label = `Aujourd’hui · ${formatDateShort(transaction.date)}`;
        } else if (transaction.date === yesterdayDate) {
          label = `Hier · ${formatDateShort(transaction.date)}`;
        }
        group = { date: transaction.date, label, total: 0, items: [] };
        groups.push(group);
      }
      group.items.push(transaction);
      if (transaction.kind !== "transfer") {
        group.total += transactionDisplayAmount(transaction);
      }
    }
    return groups;
  });

  const selectedSet = $derived(new Set(selectedIds));
  const selectedTransactions = $derived(
    transactions.filter((transaction) => selectedSet.has(transaction.id))
  );
  const bulkKind = $derived.by(() => {
    if (selectedTransactions.length === 0) return null;
    const kinds = new Set(selectedTransactions.map((item) => item.kind));
    if (kinds.size !== 1) return null;
    const only = selectedTransactions[0].kind;
    return only === "transfer" ? null : only;
  });
  const bulkCategories = $derived(bulkKind ? categoriesOf(data, bulkKind) : []);

  $effect(() => {
    month;
    showAll = false;
    selectedIds = [];
    openCategoryPopoverId = null;
  });

  function resetShowAll(): void {
    showAll = false;
  }

  function setQuickPill(next: QuickPill): void {
    quickPill = next;
    if (next === "expense" || next === "income" || next === "transfer") {
      typeFilter = "";
    }
    resetShowAll();
  }

  function editTransaction(transaction: Transaction): void {
    openModal({ type: "transaction", transaction });
  }

  function createRecurrence(transaction: Transaction): void {
    openModal({ type: "recurrence", preset: recurrencePresetFromTransaction(transaction) });
  }

  function toTransactionInput(transaction: Transaction, categoryId: number | null): TransactionInput {
    return {
      id: transaction.id,
      date: transaction.date,
      label: transaction.label,
      amount: transaction.amount,
      kind: transaction.kind,
      categoryId,
      accountId: transaction.accountId,
      toAccountId: transaction.toAccountId,
      toEnvelopeId: transaction.toEnvelopeId,
      creditId: transaction.creditId,
      note: transaction.note,
      recurring: transaction.recurring,
    };
  }

  function toggleCategoryPopover(event: MouseEvent, id: number): void {
    event.stopPropagation();
    openCategoryPopoverId = openCategoryPopoverId === id ? null : id;
  }

  async function quickRecategorize(transaction: Transaction, nextCategoryId: number): Promise<void> {
    openCategoryPopoverId = null;
    if (transaction.categoryId === nextCategoryId) return;
    const previousCategoryId = transaction.categoryId;
    const nextCategoryName =
      data.categories.find((cat) => cat.id === nextCategoryId)?.name ?? "la catégorie";
    const ok = await handleMutation(() =>
      api.saveTransaction(toTransactionInput(transaction, nextCategoryId))
    );
    if (!ok) return;
    showToastWithUndo(`« ${transaction.label} » classée dans ${nextCategoryName}.`, async () => {
      const undone = await handleMutation(() =>
        api.saveTransaction(toTransactionInput(transaction, previousCategoryId))
      );
      if (undone) showToast("Catégorie précédente rétablie.");
    });
  }

  function toggleSelect(id: number): void {
    if (selectedSet.has(id)) {
      selectedIds = selectedIds.filter((item) => item !== id);
    } else {
      selectedIds = [...selectedIds, id];
    }
  }

  function toggleSelectAllVisible(): void {
    const visibleIds = visible.map((item) => item.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
    if (allSelected) {
      selectedIds = [];
    } else {
      selectedIds = visibleIds;
    }
  }

  function clearSelection(): void {
    selectedIds = [];
    bulkCategoryId = "";
  }

  async function applyBulkCategory(): Promise<void> {
    const nextCatId = Number(bulkCategoryId);
    if (!nextCatId || selectedTransactions.length === 0) return;
    const targets = selectedTransactions.filter((item) => item.kind !== "transfer");
    if (targets.length === 0) return;
    const previousState = targets.map((item) => ({ item, previousCategoryId: item.categoryId }));
    const categoryName = data.categories.find((cat) => cat.id === nextCatId)?.name ?? "la catégorie";
    app.saving = true;
    try {
      for (const item of targets) {
        const next = await api.saveTransaction(toTransactionInput(item, nextCatId));
        app.data = next;
      }
      clearSelection();
      showToastWithUndo(
        `${targets.length} ${plural(targets.length, "opération classée", "opérations classées")} dans ${categoryName}.`,
        async () => {
          app.saving = true;
          try {
            for (const entry of previousState) {
              app.data = await api.saveTransaction(
                toTransactionInput(entry.item, entry.previousCategoryId)
              );
            }
            showToast("Catégories précédentes rétablies.");
          } finally {
            app.saving = false;
          }
        }
      );
    } finally {
      app.saving = false;
    }
  }

  async function deleteBulk(): Promise<void> {
    if (selectedTransactions.length === 0) return;
    const count = selectedTransactions.length;
    const confirmed = await requestConfirm({
      title: `Supprimer ${count} ${plural(count, "opération", "opérations")} ?`,
      message: "Ces mouvements seront retirés définitivement du journal et les soldes seront recalculés.",
      confirmLabel: "Supprimer",
      tone: "danger",
    });
    if (!confirmed) return;
    const ids = [...selectedIds];
    app.saving = true;
    try {
      for (const id of ids) {
        app.data = await api.deleteTransaction(id);
      }
      clearSelection();
      showToast(`${count} ${plural(count, "opération supprimée", "opérations supprimées")}.`);
    } finally {
      app.saving = false;
    }
  }
</script>

<svelte:window onclick={() => (openCategoryPopoverId = null)} />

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

  <div class="quick-pills" role="group" aria-label="Filtres rapides">
    <button class={["quick-pill", quickPill === "all" && "is-active"]} type="button" onclick={() => setQuickPill("all")}>
      Toutes <span>{transactions.length}</span>
    </button>
    <button class={["quick-pill", quickPill === "expense" && "is-active"]} type="button" onclick={() => setQuickPill("expense")}>
      Dépenses <span>{expenseCount}</span>
    </button>
    <button class={["quick-pill", quickPill === "income" && "is-active"]} type="button" onclick={() => setQuickPill("income")}>
      Revenus <span>{incomeCount}</span>
    </button>
    <button class={["quick-pill", quickPill === "transfer" && "is-active"]} type="button" onclick={() => setQuickPill("transfer")}>
      Transferts <span>{transferCount}</span>
    </button>
    <button class={["quick-pill", quickPill === "recurring" && "is-active"]} type="button" onclick={() => setQuickPill("recurring")}>
      Récurrentes <span>{recurringCount}</span>
    </button>
    {#if reviewCount > 0}
      <button class={["quick-pill quick-pill--warn", quickPill === "review" && "is-active"]} type="button" onclick={() => setQuickPill("review")}>
        À vérifier <span>{reviewCount}</span>
      </button>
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
        <p class="section-sub">
          Groupé par jour. Cliquez une catégorie pour la changer en 1 clic, ou cochez plusieurs lignes.
        </p>
      </div>
      <div class="goal-actions">
        {#if visible.length > 0}
          <button class="btn btn--soft btn--sm" type="button" onclick={toggleSelectAllVisible}>
            {selectedIds.length === visible.length ? "Tout désélectionner" : "Tout sélectionner"}
          </button>
        {/if}
        <button class="btn btn--outline btn--sm" type="button" onclick={() => openModal({ type: "import" })}>
          <FileUp size={15} strokeWidth={1.75} aria-hidden="true" />Importer un relevé
        </button>
      </div>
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
      <div class="table-wrap table-wrap--popover">
        <table class="ledger operations-table">
          <thead>
            <tr>
              <th scope="col" class="col-check"><span class="sr-only">Sélection</span></th>
              <th scope="col">Libellé</th>
              <th scope="col">Catégorie</th>
              <th scope="col">Compte</th>
              <th scope="col" class="num">Montant</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each groupedVisible as group (group.date)}
              <tr class="day-group-row">
                <td colspan="4" class="day-group-label">{group.label}</td>
                <td class="num day-group-total">
                  {#if Math.abs(group.total) >= 0.005}
                    {formatSignedMoney(group.total, 2)}
                  {:else}
                    —
                  {/if}
                </td>
                <td></td>
              </tr>
              {#each group.items as transaction (transaction.id)}
                {const category = $derived(transactionCategory(data, transaction))}
                {const checked = $derived(selectedSet.has(transaction.id))}
                {const popOpen = $derived(openCategoryPopoverId === transaction.id)}
                {const choices = $derived(
                  transaction.kind === "income"
                    ? categoriesOf(data, "income")
                    : categoriesOf(data, "expense")
                )}
                <tr class={checked ? "is-selected" : undefined}>
                  <td class="col-check">
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Sélectionner ${transaction.label}`}
                      onchange={() => toggleSelect(transaction.id)}
                    />
                  </td>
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
                  <td class="op-category-cell">
                    {#if transaction.kind === "transfer"}
                      <span class="category-chip"><i class="cat-dot" style={`--cat:${category.color}`}></i>{category.name}</span>
                    {:else}
                      <div class="cat-quick-wrap">
                        <button
                          class="cat-quick-trigger"
                          type="button"
                          aria-expanded={popOpen}
                          title="Changer de catégorie en 1 clic"
                          onclick={(event) => toggleCategoryPopover(event, transaction.id)}
                        >
                          <i class="cat-dot" style={`--cat:${category.color}`}></i>
                          <span>{category.name}</span>
                          <ChevronDown size={12} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                        {#if popOpen}
                          <div
                            class="cat-quick-popover"
                            role="menu"
                            tabindex="-1"
                            onclick={(event) => event.stopPropagation()}
                            onkeydown={(event) => {
                              if (event.key === "Escape") openCategoryPopoverId = null;
                            }}
                          >
                            {#each choices as choice (choice.id)}
                              <button
                                class={["cat-quick-option", choice.id === transaction.categoryId && "is-current"]}
                                type="button"
                                role="menuitem"
                                disabled={app.saving}
                                onclick={() => void quickRecategorize(transaction, choice.id)}
                              >
                                <i class="cat-dot" style={`--cat:${choice.color}`}></i>
                                <span>{choice.name}</span>
                              </button>
                            {/each}
                          </div>
                        {/if}
                      </div>
                    {/if}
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
            {/each}
          </tbody>
        </table>
      </div>
      {#if filtered.length > limit}
        <div class="table-footer">
          <button class="btn btn--outline btn--sm" type="button" onclick={() => (showAll = !showAll)}>
            {showAll ? "Réduire la liste" : `Afficher les ${filtered.length} opérations`}
          </button>
        </div>
      {/if}
    {/if}
  </article>

  {#if selectedIds.length > 0}
    <div class="bulk-bar" role="region" aria-label="Actions groupées">
      <strong class="bulk-bar-count">
        {selectedIds.length} {plural(selectedIds.length, "sélectionnée", "sélectionnées")}
      </strong>
      {#if bulkCategories.length > 0}
        <div class="bulk-bar-group">
          <select bind:value={bulkCategoryId} aria-label="Nouvelle catégorie pour la sélection">
            <option value="">Changer catégorie…</option>
            {#each bulkCategories as cat (cat.id)}
              <option value={String(cat.id)}>{cat.name}</option>
            {/each}
          </select>
          <button
            class="btn btn--primary btn--sm"
            type="button"
            disabled={!bulkCategoryId || app.saving}
            onclick={() => void applyBulkCategory()}
          >
            Appliquer
          </button>
        </div>
      {/if}
      <button
        class="btn btn--danger btn--sm"
        type="button"
        disabled={app.saving}
        onclick={() => void deleteBulk()}
      >
        <Trash size={14} strokeWidth={1.8} aria-hidden="true" />Supprimer
      </button>
      <button
        class="bulk-bar-close"
        type="button"
        aria-label="Annuler la sélection"
        onclick={clearSelection}
      >
        <X size={15} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  {/if}
</section>
