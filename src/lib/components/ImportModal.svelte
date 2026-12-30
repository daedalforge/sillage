<script lang="ts">
  import { FileUp, X } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { api } from "../api";
  import {
    buildImportRows,
    decodeBankFile,
    parseBankExport,
    suggestImportAccountId,
    type ImportPreviewRow,
    type ParsedBankExport,
  } from "../bankImport";
  import {
    accountCurrentBalance,
    cashAccounts,
    categoriesOf,
    formatMoney,
    formatSignedMoney,
    normalizeText,
    plural,
  } from "../domain";
  import {
    app,
    closeModal,
    errorMessage,
    handleMutation,
    navigate,
    showToast,
  } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  const data = $derived(app.data!);
  const accounts = $derived(cashAccounts(data));
  const expenseCategories = $derived(categoriesOf(data, "expense"));
  const incomeCategories = $derived(categoriesOf(data, "income"));

  function preferredAccountId(): string {
    const chosen = accounts.find(
      (account) => account.id === data.settings.defaultAccountId
    );
    const societeGenerale = accounts.find((account) =>
      normalizeText(`${account.name} ${account.provider} ${account.note}`).includes("societe generale")
    );
    return String((chosen ?? societeGenerale ?? accounts[0])?.id ?? "");
  }

  function preferredCategoryId(
    categories: Array<{ id: number; name: string }>,
    preferredNames: string[]
  ): string {
    const chosen =
      categories.find((category) => preferredNames.includes(category.name)) ?? categories[0];
    return chosen ? String(chosen.id) : "";
  }

  let accountId = $state(untrack(() => preferredAccountId()));
  let expenseCategoryId = $state(
    untrack(() =>
      preferredCategoryId(expenseCategories, [
        "Divers",
        "Miscellaneous",
        "Autres",
        "Other",
      ])
    )
  );
  let incomeCategoryId = $state(
    untrack(() =>
      preferredCategoryId(incomeCategories, [
        "Autres revenus",
        "Other income",
        "Remboursements",
        "Reimbursements",
      ])
    )
  );
  let fileName = $state("");
  let parsed = $state<ParsedBankExport | null>(null);
  let rows = $state<ImportPreviewRow[]>([]);
  let parseError = $state("");
  let formError = $state("");
  let keepBalance = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let accountTouched = $state(false);
  let accountSuggested = $state(false);

  const selectedRows = $derived(
    rows.filter((row) => row.selected && row.status !== "imported")
  );
  const selectedCount = $derived(selectedRows.length);
  const selectedNet = $derived(
    selectedRows.reduce((total, row) => total + row.amount, 0)
  );
  const currentAccount = $derived(
    accounts.find((account) => account.id === Number(accountId))
  );
  const newCount = $derived(rows.filter((row) => row.status === "new").length);
  const similarCount = $derived(rows.filter((row) => row.status === "similar").length);
  const importedCount = $derived(
    rows.filter((row) => row.status === "imported").length
  );
  const projectedBalance = $derived(
    currentAccount ? currentAccount.balance + (keepBalance ? 0 : selectedNet) : 0
  );
  const canImport = $derived(
    parsed !== null &&
      selectedCount > 0 &&
      Boolean(accountId) &&
      Boolean(expenseCategoryId) &&
      Boolean(incomeCategoryId) &&
      !app.saving
  );

  function rebuildRows(): void {
    const targetAccountId = Number(accountId);
    if (!parsed || !targetAccountId) {
      rows = [];
      return;
    }
    rows = buildImportRows(parsed.transactions, targetAccountId, data.transactions, {
      expenseCategoryId: expenseCategoryId ? Number(expenseCategoryId) : undefined,
      incomeCategoryId: incomeCategoryId ? Number(incomeCategoryId) : undefined,
    }, data.envelopes);
  }

  function defaultCategoryFor(amount: number): number {
    return Number(amount < 0 ? expenseCategoryId : incomeCategoryId);
  }

  function applyDefaultCategories(): void {
    rows = rows.map((row) =>
      row.categorySource === "default"
        ? { ...row, categoryId: defaultCategoryFor(row.amount) }
        : row
    );
  }

  function handleExpenseDefaultChange(event: Event): void {
    expenseCategoryId = (event.currentTarget as HTMLSelectElement).value;
    applyDefaultCategories();
  }

  function handleIncomeDefaultChange(event: Event): void {
    incomeCategoryId = (event.currentTarget as HTMLSelectElement).value;
    applyDefaultCategories();
  }

  function handleRowCategory(row: ImportPreviewRow, event: Event): void {
    const categoryId = Number((event.currentTarget as HTMLSelectElement).value);
    rows = rows.map((candidate) =>
      candidate.key === row.key
        ? { ...candidate, categoryId, categorySource: "manual" }
        : candidate
    );
  }

  function handleAccountChange(event: Event): void {
    accountId = (event.currentTarget as HTMLSelectElement).value;
    accountTouched = true;
    accountSuggested = false;
    formError = "";
    rebuildRows();
  }

  async function handleFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    fileName = file.name;
    parseError = "";
    formError = "";
    parsed = null;
    rows = [];
    try {
      const buffer = await file.arrayBuffer();
      const next = parseBankExport(decodeBankFile(buffer), file.name);
      parsed = next;
      rebuildRows();
      if (!accountTouched && data.settings.defaultAccountId == null) {
        const suggestion = suggestImportAccountId(
          next.transactions,
          accounts,
          data.transactions,
          data.envelopes
        );
        const suggestionId = suggestion !== null ? String(suggestion) : preferredAccountId();
        accountSuggested = suggestion !== null && suggestionId !== preferredAccountId();
        if (suggestionId !== accountId) {
          accountId = suggestionId;
          rebuildRows();
        }
      }
      if (next.transactions.length === 0) {
        parseError = "Aucune opération exploitable n’a été trouvée dans ce fichier.";
      }
    } catch (error) {
      parseError = errorMessage(error);
    } finally {
      input.value = "";
    }
  }

  function selectNewRows(): void {
    rows = rows.map((row) => ({
      ...row,
      selected: row.status === "new",
    }));
  }

  function clearSelection(): void {
    rows = rows.map((row) => ({ ...row, selected: false }));
  }

  function statementDate(isoDate: string): string {
    const [year, month, day] = isoDate.split("-");
    return `${day}/${month}/${year}`;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    formError = "";
    if (!parsed) {
      formError = "Choisissez d’abord un fichier CSV.";
      return;
    }
    if (!accountId || !currentAccount) {
      formError = "Choisissez le compte à importer.";
      return;
    }
    if (!expenseCategoryId || !incomeCategoryId) {
      formError = "Choisissez une catégorie pour les dépenses et pour les revenus.";
      return;
    }
    if (selectedRows.length === 0) {
      formError = "Sélectionnez au moins une opération.";
      return;
    }
    const currentParsed = parsed;
    const count = selectedRows.length;
    const ok = await handleMutation(() =>
      api.importTransactions({
        accountId: Number(accountId),
        expenseCategoryId: Number(expenseCategoryId),
        incomeCategoryId: Number(incomeCategoryId),
        source: currentParsed.format === "sg-csv" ? "Société Générale (CSV)" : "Import CSV",
        keepBalance,
        transactions: selectedRows.map((row) => ({
          date: row.date,
          label: row.label,
          amount: row.amount,
          key: row.key,
          categoryId: row.categoryId ?? defaultCategoryFor(row.amount),
        })),
      })
    );
    if (!ok) return;
    showToast(`${count} ${plural(count, "opération importée", "opérations importées")}.`);
    closeModal();
  }
</script>

<BaseModal labelId="import-modal-title" wide>
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Relevé bancaire</p>
        <h2 id="import-modal-title">Importer un relevé Société Générale</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    {#if accounts.length === 0}
      <div class="empty-state empty-state--import">
        <strong>Aucun compte courant ou livret</strong>
        <span>Créez d’abord un compte dans Comptes, puis revenez importer votre relevé.</span>
        <button class="btn btn--soft btn--sm" type="button" onclick={() => navigate("comptes")}>
          Ouvrir les comptes
        </button>
      </div>
    {:else if expenseCategories.length === 0 || incomeCategories.length === 0}
      <div class="empty-state empty-state--import">
        <strong>Il manque une catégorie</strong>
        <span>Un import a besoin d’une catégorie de dépense et d’une catégorie de revenu.</span>
        <button class="btn btn--soft btn--sm" type="button" onclick={() => navigate("categories")}>
          Ouvrir les catégories
        </button>
      </div>
    {:else}
      <p class="section-sub">
        Dans l’espace client Société Générale, ouvrez le compte, puis utilisez
        « Télécharger » / « Exporter mes opérations » au format CSV, et choisissez le fichier
        ci-dessous.
      </p>

      <div class="import-file">
        <button class="btn btn--outline" type="button" onclick={() => fileInput?.click()}>
          <FileUp size={16} strokeWidth={1.8} aria-hidden="true" />Choisir un fichier CSV
        </button>
        <input
          bind:this={fileInput}
          class="sr-only"
          type="file"
          accept=".csv,.CSV,.txt,text/csv,text/plain"
          aria-label="Fichier CSV du relevé Société Générale"
          tabindex="-1"
          onchange={handleFile}
        />
        <span class="import-file-name">{fileName || "Aucun fichier choisi"}</span>
      </div>
      {#if parseError}
        <p class="form-error">{parseError}</p>
      {/if}

      <label class="field">
        <span>Compte cible</span>
        <select value={accountId} onchange={handleAccountChange}>
          {#each accounts as account (account.id)}
            <option value={String(account.id)}>
              {account.name}{account.provider ? ` (${account.provider})` : ""} ·
              {formatMoney(accountCurrentBalance(data, account), 2)}
            </option>
          {/each}
        </select>
      </label>
      {#if accountSuggested}
        <p class="form-help">
          Compte proposé d’après les opérations déjà présentes dans l’application. Vous pouvez
          le changer.
        </p>
      {/if}

      <div class="form-grid">
        <label class="field">
          <span>Catégorie par défaut des dépenses</span>
          <select value={expenseCategoryId} onchange={handleExpenseDefaultChange}>
            {#each expenseCategories as category (category.id)}
              <option value={String(category.id)}>{category.name}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          <span>Catégorie par défaut des revenus</span>
          <select value={incomeCategoryId} onchange={handleIncomeDefaultChange}>
            {#each incomeCategories as category (category.id)}
              <option value={String(category.id)}>{category.name}</option>
            {/each}
          </select>
        </label>
      </div>
      <p class="form-help">
        Les libellés déjà connus reprennent automatiquement leur catégorie. Les autres
        utilisent la catégorie par défaut ci-dessus ; chaque ligne reste modifiable dans
        l’aperçu.
      </p>

      <label class="check-field">
        <input type="checkbox" bind:checked={keepBalance} />
        <span>Conserver le solde actuel du compte</span>
      </label>
      <p class="form-help">
        Le solde initial est ajusté pour que le solde affiché ne change pas. Activez cette
        option si le solde du compte est déjà à jour.
      </p>

      {#if parsed && rows.length > 0}
        <div class="import-meta">
          <span>
            {rows.length} {plural(rows.length, "opération détectée", "opérations détectées")}
          </span>
          {#if parsed.accountNumber}
            <span>Compte du relevé : {parsed.accountNumber}</span>
          {/if}
          {#if parsed.periodStart && parsed.periodEnd}
            <span>
              Du {statementDate(parsed.periodStart)} au {statementDate(parsed.periodEnd)}
            </span>
          {/if}
        </div>
        {#if parsed.skipped > 0}
          <p class="form-help">
            {parsed.skipped} {plural(parsed.skipped, "ligne ignorée", "lignes ignorées")}
            (montant illisible ou devise autre que l’euro).
          </p>
        {/if}

        <div class="import-preview-head">
          <div>
            <strong>Vérifier avant d’importer</strong>
            <span>
              {newCount} {plural(newCount, "nouvelle", "nouvelles")} · {similarCount}
              {plural(similarCount, "déjà présente", "déjà présentes")} · {importedCount}
              {plural(importedCount, "déjà importée", "déjà importées")}
            </span>
          </div>
          <div class="import-selection-actions">
            <button class="btn btn--outline btn--sm" type="button" onclick={selectNewRows}>
              Sélectionner les nouvelles
            </button>
            <button class="btn btn--outline btn--sm" type="button" onclick={clearSelection}>
              Tout désélectionner
            </button>
          </div>
        </div>

        <div class="import-preview">
          <div class="table-wrap">
            <table class="ledger import-table">
              <thead>
                <tr>
                  <th scope="col"><span class="sr-only">Sélection</span></th>
                  <th scope="col">Date</th>
                  <th scope="col">Libellé</th>
                  <th scope="col">Catégorie</th>
                  <th scope="col" class="num">Montant</th>
                  <th scope="col">État</th>
                </tr>
              </thead>
              <tbody>
                {#each rows as row (row.key)}
                  <tr class={row.status === "imported" ? "import-row--ignored" : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        bind:checked={row.selected}
                        disabled={row.status === "imported"}
                        aria-label={`Importer ${row.label}`}
                      />
                    </td>
                    <td class="op-date">{statementDate(row.date)}</td>
                    <td class="import-label">{row.label}</td>
                    <td class="import-category-cell">
                      <select
                        class="import-category-select"
                        value={row.categoryId ?? ""}
                        disabled={row.status === "imported"}
                        aria-label={`Catégorie pour ${row.label}`}
                        title={row.categorySource === "history"
                          ? "Catégorie reprise d’une opération déjà enregistrée"
                          : row.categorySource === "manual"
                            ? "Catégorie choisie"
                            : "Catégorie par défaut"}
                        onchange={(event) => handleRowCategory(row, event)}
                      >
                        {#each (row.amount < 0 ? expenseCategories : incomeCategories) as category (category.id)}
                          <option value={category.id}>{category.name}</option>
                        {/each}
                      </select>
                    </td>
                    <td class="num">
                      <span class={`amount${row.amount > 0 ? " amount--income" : ""}`}>
                        {formatSignedMoney(row.amount, 2)}
                      </span>
                    </td>
                    <td class="import-status-cell">
                      {#if row.status === "new"}
                        <span class="status status--good">Nouvelle</span>
                      {:else if row.status === "similar"}
                        <span class="status status--warn">Déjà présente</span>
                        {#if row.similarLabel}
                          <span class="import-status-note">
                            Comme « {row.similarLabel} »{#if row.similarDate}
                              le {statementDate(row.similarDate)}{/if}
                          </span>
                        {/if}
                      {:else}
                        <span class="status">Déjà importée</span>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>

        <p class="form-help">
          Les libellés sont nettoyés pour ne garder que le commerçant ou le tiers, sans
          numéro de carte, date ni référence bancaire. Les opérations déjà présentes dans
          l’application sont décochées par défaut ; cochez-les uniquement si vous voulez les
          ajouter à nouveau. Les virements internes restent à convertir en transfert depuis
          la fiche de l’opération.
        </p>
      {/if}

      {#if parsed && rows.length > 0 && currentAccount}
        <div class="import-balance">
          <div>
            <span>
              {selectedCount} {plural(selectedCount, "opération sélectionnée", "opérations sélectionnées")}
            </span>
            <small>
              Solde de {currentAccount.name} après import :
              <strong>{formatMoney(projectedBalance, 2)}</strong>
              {#if keepBalance && selectedCount > 0} (inchangé){/if}
            </small>
          </div>
        </div>
      {/if}

      {#if formError}
        <p class="form-error">{formError}</p>
      {/if}

      <div class="dialog-actions">
        <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
        <button class="btn btn--primary" type="submit" disabled={!canImport}>
          <FileUp size={16} strokeWidth={1.8} aria-hidden="true" />Importer
          {selectedCount > 0 ? ` ${selectedCount}` : ""}
        </button>
      </div>
    {/if}
  </form>
</BaseModal>
