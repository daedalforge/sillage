<script lang="ts">
  import {
    ArrowRight,
    Check,
    FileUp,
    Moon,
    Package,
    Plus,
    Repeat2,
    Search,
    Sparkles,
    Sun,
    X,
  } from "@lucide/svelte";
  import { api } from "../api";
  import {
    defaultCashAccount,
    dueRecurrenceCount,
    formatDateShort,
    formatSignedMoney,
    normalizeText,
    plural,
    transactionCategory,
    transactionDisplayAmount,
  } from "../domain";
  import { VIEW_META } from "../navigation";
  import { parseQuickTransaction } from "../quickParse";
  import {
    app,
    closePalette,
    handleMutation,
    navigate,
    openModal,
    showError,
    showToast,
    showToastWithUndo,
    toggleTheme,
  } from "../store.svelte";
  import type { Transaction, ViewId } from "../types";

  let query = $state("");
  let inputEl: HTMLInputElement | undefined = $state();
  let submitting = $state(false);

  const data = $derived(app.data);
  const dueCount = $derived(data ? dueRecurrenceCount(data) : 0);
  const defaultAccount = $derived(data ? defaultCashAccount(data) : undefined);

  const parsedQuick = $derived.by(() => {
    if (!data) return null;
    return parseQuickTransaction(query, data.categories);
  });

  const allViews: Array<{ id: ViewId; title: string; subtitle: string; module: string }> = (
    Object.keys(VIEW_META) as ViewId[]
  ).map((id) => ({
    id,
    title: VIEW_META[id].title,
    subtitle: VIEW_META[id].subtitle,
    module:
      VIEW_META[id].workspace === "shopping"
        ? "nutrition courses"
        : VIEW_META[id].workspace === "finance"
          ? "finances"
          : "",
  }));

  const needle = $derived(normalizeText(query.trim()));

  const matchingViews = $derived.by(() => {
    if (!needle) return allViews.slice(0, 6);
    return allViews
      .filter((view) =>
        normalizeText(`${view.title} ${view.subtitle} ${view.module} ${view.id}`).includes(needle)
      )
      .slice(0, 8);
  });

  const matchingTransactions = $derived.by(() => {
    if (!data || !needle || parsedQuick) return [] as Transaction[];
    return data.transactions
      .filter((transaction) => {
        const category = transactionCategory(data, transaction);
        return normalizeText(`${transaction.label} ${category.name} ${transaction.note}`).includes(needle);
      })
      .slice(0, 4);
  });

  $effect(() => {
    if (app.paletteOpen) {
      query = "";
      window.setTimeout(() => {
        inputEl?.focus();
      }, 20);
    }
  });

  async function submitQuickTransaction(): Promise<void> {
    if (!data || !parsedQuick || submitting) return;
    if (!defaultAccount) {
      showError("Ajoutez d’abord un compte courant, un livret ou des espèces.");
      return;
    }
    if (!parsedQuick.category) {
      showError("Aucune catégorie disponible pour ce type de mouvement.");
      return;
    }

    const previousIds = new Set(data.transactions.map((item) => item.id));
    submitting = true;
    try {
      const ok = await handleMutation(() =>
        api.saveTransaction({
          id: null,
          date: data.today,
          label: parsedQuick.label,
          amount: parsedQuick.amount,
          kind: parsedQuick.kind,
          categoryId: parsedQuick.category!.id,
          accountId: defaultAccount.id,
          toAccountId: null,
          toEnvelopeId: null,
          creditId: null,
          note: "",
          recurring: false,
        })
      );
      if (!ok) return;

      const created = app.data?.transactions.find((item) => !previousIds.has(item.id));
      const signed = parsedQuick.kind === "income" ? parsedQuick.amount : -parsedQuick.amount;
      const label = parsedQuick.label;
      closePalette();

      if (created) {
        showToastWithUndo(
          `« ${label} » (${formatSignedMoney(signed, 2)}) ajoutée.`,
          async () => {
            const undone = await handleMutation(() => api.deleteTransaction(created.id));
            if (undone) showToast(`Opération « ${label} » annulée.`);
          }
        );
      } else {
        showToast(`« ${label} » (${formatSignedMoney(signed, 2)}) ajoutée.`);
      }
    } finally {
      submitting = false;
    }
  }

  async function postAllDueFromPalette(): Promise<void> {
    if (!data || dueCount === 0) return;
    const count = dueCount;
    const ok = await handleMutation(() => api.postDueRecurrences());
    if (!ok) return;
    closePalette();
    showToast(`${count} ${plural(count, "échéance enregistrée", "échéances enregistrées")}.`);
  }

  function fillExample(example: string): void {
    query = example;
    inputEl?.focus();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!app.paletteOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
      return;
    }
    if (event.key === "Enter" && parsedQuick) {
      event.preventDefault();
      void submitQuickTransaction();
      return;
    }
    if (event.key === "Enter" && !parsedQuick && matchingViews.length > 0 && needle) {
      event.preventDefault();
      navigate(matchingViews[0].id);
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if app.paletteOpen && data}
  <div
    class="palette-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget) closePalette();
    }}
  >
    <div
      class="palette-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Palette de commandes et saisie rapide"
    >
      <div class="palette-input-row">
        <Search size={17} strokeWidth={1.8} aria-hidden="true" />
        <input
          bind:this={inputEl}
          type="text"
          autocomplete="off"
          placeholder="Saisir « Boulangerie 6,40 #Alimentation » ou aller à une vue…"
          bind:value={query}
        />
        <button
          class="icon-button icon-button--tiny"
          type="button"
          aria-label="Fermer la palette"
          onclick={closePalette}
        >
          <X size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      <div class="palette-body">
        {#if parsedQuick}
          <button
            class="palette-quick-preview"
            type="button"
            disabled={submitting || !defaultAccount || !parsedQuick.category}
            onclick={() => void submitQuickTransaction()}
          >
            <div class="palette-quick-copy">
              <span class="palette-quick-eyebrow">
                <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
                Saisie express · appuyez sur Entrée pour enregistrer
              </span>
              <strong>{parsedQuick.label}</strong>
              <span class="palette-quick-meta">
                {#if parsedQuick.category}
                  <span class="category-chip">
                    <i class="cat-dot" style={`--cat:${parsedQuick.category.color}`}></i>
                    {parsedQuick.category.name}
                  </span>
                {/if}
                {#if defaultAccount}
                  <span>· {defaultAccount.name}</span>
                {/if}
                <span>· Aujourd’hui</span>
              </span>
            </div>
            <span class={`palette-quick-amount${parsedQuick.kind === "income" ? " is-positive" : ""}`}>
              {formatSignedMoney(
                parsedQuick.kind === "income" ? parsedQuick.amount : -parsedQuick.amount,
                2
              )}
            </span>
          </button>
        {:else if !needle}
          <div class="palette-section">
            <p class="palette-section-label">Saisie rapide en langage naturel</p>
            <div class="palette-examples">
              <button type="button" onclick={() => fillExample("Boulangerie 6,40 #Alimentation")}>
                Boulangerie 6,40 #Alimentation
              </button>
              <button type="button" onclick={() => fillExample("SNCF 24,50 #Transport")}>
                SNCF 24,50 #Transport
              </button>
              <button type="button" onclick={() => fillExample("+320 Mission #Freelance")}>
                +320 Mission #Freelance
              </button>
            </div>
          </div>
        {/if}

        {#if !parsedQuick}
          <div class="palette-section">
            <p class="palette-section-label">Actions rapides</p>
            <div class="palette-list">
              {#if dueCount > 0}
                <button
                  class="palette-item palette-item--accent"
                  type="button"
                  onclick={() => void postAllDueFromPalette()}
                >
                  <span class="palette-item-main">
                    <Check size={15} strokeWidth={1.9} aria-hidden="true" />
                    <span>Confirmer {dueCount} {plural(dueCount, "échéance en attente", "échéances en attente")}</span>
                  </span>
                  <span class="palette-item-hint">1 clic</span>
                </button>
              {/if}
              <button
                class="palette-item"
                type="button"
                onclick={() => openModal({ type: "transaction" })}
              >
                <span class="palette-item-main">
                  <Plus size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>Ajouter une opération détaillée</span>
                </span>
                <kbd class="kbd-chip">N</kbd>
              </button>
              <button
                class="palette-item"
                type="button"
                onclick={() => openModal({ type: "shopping-lot" })}
              >
                <span class="palette-item-main">
                  <Package size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>Ajouter un lot au stock courses</span>
                </span>
                <span class="palette-item-hint">Stock</span>
              </button>
              <button
                class="palette-item"
                type="button"
                onclick={() => openModal({ type: "import" })}
              >
                <span class="palette-item-main">
                  <FileUp size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>Importer un relevé bancaire (CSV)</span>
                </span>
                <span class="palette-item-hint">Relevé</span>
              </button>
              <button
                class="palette-item"
                type="button"
                onclick={() => openModal({ type: "recurrence" })}
              >
                <span class="palette-item-main">
                  <Repeat2 size={15} strokeWidth={1.8} aria-hidden="true" />
                  <span>Créer une récurrence</span>
                </span>
                <span class="palette-item-hint">Planning</span>
              </button>
              <button
                class="palette-item"
                type="button"
                onclick={() => {
                  toggleTheme();
                  closePalette();
                }}
              >
                <span class="palette-item-main">
                  {#if app.theme === "dark"}
                    <Sun size={15} strokeWidth={1.8} aria-hidden="true" />
                    <span>Basculer vers le thème Papier clair</span>
                  {:else}
                    <Moon size={15} strokeWidth={1.8} aria-hidden="true" />
                    <span>Basculer vers le thème Carnet de nuit</span>
                  {/if}
                </span>
                <span class="palette-item-hint">Apparence</span>
              </button>
            </div>
          </div>

          {#if matchingTransactions.length > 0}
            <div class="palette-section">
              <p class="palette-section-label">Opérations correspondantes</p>
              <div class="palette-list">
                {#each matchingTransactions as transaction (transaction.id)}
                  {const category = $derived(transactionCategory(data, transaction))}
                  <button
                    class="palette-item"
                    type="button"
                    onclick={() => openModal({ type: "transaction", transaction })}
                  >
                    <span class="palette-item-main">
                      <i class="cat-dot" style={`--cat:${category.color}`}></i>
                      <span>{transaction.label}</span>
                      <span class="palette-item-sub">{formatDateShort(transaction.date)}</span>
                    </span>
                    <span class={`amount${transaction.kind === "income" ? " amount--income" : ""}`}>
                      {formatSignedMoney(transactionDisplayAmount(transaction), 2)}
                    </span>
                  </button>
                {/each}
              </div>
            </div>
          {/if}

          {#if matchingViews.length > 0}
            <div class="palette-section">
              <p class="palette-section-label">Aller à une vue</p>
              <div class="palette-list">
                {#each matchingViews as view (view.id)}
                  <button
                    class="palette-item"
                    type="button"
                    onclick={() => navigate(view.id)}
                  >
                    <span class="palette-item-main">
                      <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
                      <span>{view.title}</span>
                      <span class="palette-item-sub">{view.subtitle}</span>
                    </span>
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        {/if}
      </div>

      <footer class="palette-foot">
        <span>Raccourcis : <kbd>Ctrl K</kbd> palette · <kbd>N</kbd> opération · <kbd>[</kbd> <kbd>]</kbd> mois</span>
        <span><kbd>Échap</kbd> fermer</span>
      </footer>
    </div>
  </div>
{/if}
