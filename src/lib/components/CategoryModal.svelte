<script lang="ts">
  import { untrack } from "svelte";
  import { Trash, X } from "@lucide/svelte";
  import { api } from "../api";
  import { app, closeModal, handleMutation, requestConfirm, showToast } from "../store.svelte";
  import type { Category, CategoryKind } from "../types";
  import BaseModal from "./BaseModal.svelte";

  let {
    category,
    presetKind,
  }: {
    category?: Category;
    presetKind?: CategoryKind;
  } = $props();

  const data = $derived(app.data!);
  const editing = $derived(Boolean(category));
  const usedCount = $derived(
    category ? data.transactions.filter((transaction) => transaction.categoryId === category.id).length : 0
  );
  const replacementOptions = $derived(
    category
      ? data.categories.filter((option) => option.id !== category.id && option.kind === category.kind)
      : []
  );
  const initial = untrack(() => {
    const initialKind = (category?.kind ?? presetKind ?? "expense") as CategoryKind;
    return {
      name: category?.name ?? "",
      kind: initialKind,
      color: category?.color ?? (initialKind === "expense" ? "#5f8c53" : "#27745a"),
      withholding: category?.withholding ?? false,
    };
  });
  let name = $state(initial.name);
  let kind = $state<CategoryKind>(initial.kind);
  let color = $state(initial.color);
  let withholding = $state(initial.withholding);
  let reassignTo = $state("");
  let error = $state("");

  const reassignTarget = $derived(
    replacementOptions.find((option) => String(option.id) === reassignTo) || replacementOptions[0]
  );

  function selectKind(next: CategoryKind): void {
    if (usedCount > 0 || kind === next) return;
    kind = next;
    if (next === "income") withholding = false;
    if (!category) color = next === "expense" ? "#5f8c53" : "#27745a";
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    error = "";
    if (!name.trim()) {
      error = "Le nom de la catégorie est obligatoire.";
      return;
    }
    const ok = await handleMutation(() =>
      api.saveCategory({
        id: category?.id ?? null,
        name: name.trim(),
        kind,
        color,
        withholding: kind === "expense" && withholding,
      })
    );
    if (!ok) return;
    showToast(editing ? "Catégorie modifiée." : "Catégorie ajoutée.");
    closeModal();
  }

  async function remove(): Promise<void> {
    if (!category) return;
    if (usedCount > 0 && !reassignTarget) {
      error = "Créez d’abord une autre catégorie du même type pour réaffecter ces opérations.";
      return;
    }
    const message =
      usedCount > 0
        ? `Supprimer « ${category.name} » et réaffecter ${usedCount} ${
            usedCount > 1 ? "opérations" : "opération"
          } vers « ${reassignTarget?.name} » ? Les budgets seront également repris.`
        : `Supprimer la catégorie « ${category.name} » ?`;
    if (
      !(await requestConfirm({
        title: `Supprimer « ${category.name} » ?`,
        message,
        confirmLabel: "Supprimer",
        tone: "danger",
      }))
    ) {
      return;
    }
    const ok = await handleMutation(() =>
      api.deleteCategory({
        id: category.id,
        reassignTo: usedCount > 0 ? reassignTarget?.id ?? null : null,
      })
    );
    if (!ok) return;
    showToast("Catégorie supprimée.");
    closeModal();
  }
</script>

<BaseModal labelId="category-modal-title">
  <form class="modal-form" onsubmit={submit}>
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Catégorie</p>
        <h2 id="category-modal-title">{editing ? "Modifier la catégorie" : "Nouvelle catégorie"}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <fieldset class="type-switch">
      <legend class="sr-only">Type de catégorie</legend>
      <label class="type-option">
        <input type="radio" name="category-kind" value="expense" checked={kind === "expense"} disabled={usedCount > 0} onchange={() => selectKind("expense")} />
        <span>Dépense</span>
      </label>
      <label class="type-option">
        <input type="radio" name="category-kind" value="income" checked={kind === "income"} disabled={usedCount > 0} onchange={() => selectKind("income")} />
        <span>Revenu</span>
      </label>
    </fieldset>

    <label class="field">
      <span>Nom</span>
      <input type="text" required maxlength="60" placeholder="Ex. Animaux" bind:value={name} />
    </label>

    <label class="field">
      <span>Couleur</span>
      <span class="color-field">
        <input type="color" bind:value={color} aria-label="Couleur de la catégorie" />
        <span class="color-preview"><i class="cat-dot" style={`--cat:${color}`}></i>{color}</span>
      </span>
    </label>

    {#if kind === "expense"}
      <fieldset class="type-switch type-switch--spaced" aria-describedby="category-withholding-help">
        <legend class="sr-only">Traitement de la catégorie de dépense</legend>
        <label class="type-option">
          <input
            type="radio"
            name="category-withholding"
            value="variable"
            checked={!withholding}
            onchange={() => (withholding = false)}
          />
          <span>Dépense variable</span>
        </label>
        <label class="type-option">
          <input
            type="radio"
            name="category-withholding"
            value="withholding"
            checked={withholding}
            onchange={() => (withholding = true)}
          />
          <span>Prélèvement sur revenu</span>
        </label>
      </fieldset>
      <p class="form-help" id="category-withholding-help">
        Un prélèvement sur revenu (cotisations sociales, retenue à la source…) est déduit de vos
        revenus bruts. Il n’entre ni dans les charges fixes ni dans le budget variable.
      </p>
    {/if}

    {#if usedCount > 0}
      <p class="form-help">
        Cette catégorie est utilisée par {usedCount} {usedCount > 1 ? "opérations" : "opération"}. Son type ne peut plus
        changer. Pour la supprimer, choisissez la catégorie qui reprendra ces opérations et leurs budgets.
      </p>
      {#if replacementOptions.length > 0}
        <label class="field">
          <span>Réaffecter les opérations vers</span>
          <select
            value={reassignTarget ? String(reassignTarget.id) : ""}
            onchange={(event) => (reassignTo = event.currentTarget.value)}
            aria-label="Catégorie de remplacement"
          >
            {#each replacementOptions as option (option.id)}
              <option value={String(option.id)}>{option.name}</option>
            {/each}
          </select>
        </label>
      {:else}
        <p class="form-error">Créez une autre catégorie du même type avant de supprimer celle-ci.</p>
      {/if}
    {/if}

    {#if error}
      <p class="form-error">{error}</p>
    {/if}

    <div class="dialog-actions">
      {#if editing}
        <button
          class="btn btn--danger"
          type="button"
          disabled={app.saving || (usedCount > 0 && replacementOptions.length === 0)}
          onclick={() => void remove()}
        >
          <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
          {usedCount > 0 ? "Supprimer et réaffecter" : "Supprimer"}
        </button>
      {/if}
      <button class="btn btn--outline" type="button" onclick={closeModal}>Annuler</button>
      <button class="btn btn--primary" type="submit" disabled={app.saving}>
        {editing ? "Enregistrer" : "Créer la catégorie"}
      </button>
    </div>
  </form>
</BaseModal>
