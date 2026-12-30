<script lang="ts">
  import { Check, Pause, Pencil, Play, Plus, Repeat2, SkipForward } from "@lucide/svelte";
  import { api } from "../api";
  import {
    formatDateShort,
    formatSignedMoney,
    pendingRecurrences,
    plural,
    recurrenceAccountLabel,
    recurrenceCategory,
    recurrenceFrequencyLabel,
    recurrenceStatus,
  } from "../domain";
  import { app, handleMutation, openModal, showToast } from "../store.svelte";
  import type { Recurrence } from "../types";

  const data = $derived(app.data!);
  const recurrences = $derived(data.recurrences);
  const pending = $derived(pendingRecurrences(data));
  const pendingCount = $derived(pending.reduce((total, item) => total + item.dates.length, 0));
  const activeCount = $derived(
    recurrences.filter((recurrence) => recurrenceStatus(recurrence) === "active").length
  );
  const pausedCount = $derived(
    recurrences.filter((recurrence) => recurrenceStatus(recurrence) === "paused").length
  );
  const finishedCount = $derived(
    recurrences.filter((recurrence) => recurrenceStatus(recurrence) === "finished").length
  );

  const statusLabel: Record<string, string> = {
    active: "Active",
    paused: "En pause",
    finished: "Terminée",
  };

  function createRecurrence(): void {
    openModal({ type: "recurrence" });
  }

  function editRecurrence(recurrence: Recurrence): void {
    openModal({ type: "recurrence", recurrence });
  }

  function signedAmount(recurrence: Recurrence): number {
    return recurrence.kind === "income" ? recurrence.amount : -recurrence.amount;
  }

  async function postOne(recurrence: Recurrence): Promise<void> {
    const ok = await handleMutation(() => api.postRecurrence(recurrence.id));
    if (!ok) return;
    showToast(`Échéance « ${recurrence.label} » enregistrée.`);
  }

  async function skipOne(recurrence: Recurrence): Promise<void> {
    const ok = await handleMutation(() => api.skipRecurrence(recurrence.id));
    if (!ok) return;
    showToast(`Échéance « ${recurrence.label} » passée.`);
  }

  async function postAll(): Promise<void> {
    const count = pendingCount;
    if (count === 0) return;
    const ok = await handleMutation(() => api.postDueRecurrences());
    if (!ok) return;
    showToast(`${count} ${plural(count, "échéance enregistrée", "échéances enregistrées")}.`);
  }

  async function toggleRecurrence(recurrence: Recurrence): Promise<void> {
    const nextActive = recurrenceStatus(recurrence) !== "active";
    const ok = await handleMutation(() => api.setRecurrenceActive(recurrence.id, nextActive));
    if (!ok) return;
    showToast(nextActive ? "Récurrence reprise." : "Récurrence mise en pause.");
  }
</script>

<section class="view is-active" data-view-panel="recurrences">
  <div class="stack">
    {#if pending.length > 0}
      <article class="panel panel--table recurrences-due-panel">
        <header class="section-head">
          <div>
            <p class="eyebrow">À confirmer</p>
            <h2 class="section-title">
              {pendingCount} {plural(pendingCount, "échéance en attente", "échéances en attente")}
            </h2>
            <p class="section-sub">
              Confirmez-les pour les inscrire dans le journal et mettre à jour les soldes.
            </p>
          </div>
          <button class="btn btn--primary btn--sm" type="button" disabled={app.saving} onclick={() => void postAll()}>
            <Check size={15} strokeWidth={1.75} aria-hidden="true" />Tout enregistrer
          </button>
        </header>

        <div class="table-wrap">
          <table class="ledger recurrences-table">
            <thead>
              <tr>
                <th scope="col">Échéance</th>
                <th scope="col">Libellé</th>
                <th scope="col">Catégorie</th>
                <th scope="col">Compte</th>
                <th scope="col" class="num">Montant</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {#each pending as item (item.recurrence.id)}
                {const recurrence = $derived(item.recurrence)}
                {const category = $derived(recurrenceCategory(data, recurrence))}
                <tr>
                  <td class="op-date">{formatDateShort(item.dates[0])}</td>
                  <td>
                    <span class="op-label">{recurrence.label}</span>
                    {#if item.dates.length > 1}
                      <span class="recurrence-sub">
                        {item.dates.length} échéances en attente
                      </span>
                    {/if}
                  </td>
                  <td>
                    <span class="category-chip">
                      <i class="cat-dot" style={`--cat:${category.color}`}></i>{category.name}
                    </span>
                  </td>
                  <td class="op-account">{recurrenceAccountLabel(data, recurrence)}</td>
                  <td class="num">
                    <span
                      class={`amount${recurrence.kind === "income" ? " amount--income" : recurrence.kind === "transfer" ? " amount--transfer" : ""}`}
                    >
                      {formatSignedMoney(signedAmount(recurrence), 2)}
                    </span>
                  </td>
                  <td class="op-actions recurrence-actions">
                    <button
                      class="btn btn--soft btn--sm"
                      type="button"
                      disabled={app.saving}
                      onclick={() => void postOne(recurrence)}
                    >
                      Enregistrer
                    </button>
                    <button
                      class="icon-button icon-button--tiny"
                      type="button"
                      disabled={app.saving}
                      aria-label={`Passer l’échéance de ${recurrence.label}`}
                      title="Passer cette échéance"
                      onclick={() => void skipOne(recurrence)}
                    >
                      <SkipForward size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </article>
    {/if}

    <article class="panel panel--table">
      <header class="section-head">
        <div>
          <p class="eyebrow">Planning</p>
          <h2 class="section-title">
            {recurrences.length} {plural(recurrences.length, "récurrence", "récurrences")}
          </h2>
          <p class="section-sub">
            {activeCount} {plural(activeCount, "active", "actives")}{#if pausedCount > 0}, {pausedCount} en pause{/if}{#if finishedCount > 0}, {finishedCount} {plural(finishedCount, "terminée", "terminées")}{/if}.
          </p>
        </div>
        <button class="btn btn--soft btn--sm" type="button" onclick={createRecurrence}>
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Nouvelle récurrence
        </button>
      </header>

      {#if recurrences.length === 0}
        <div class="empty-state">
          <span class="empty-icon"><Repeat2 size={17} strokeWidth={1.75} aria-hidden="true" /></span>
          <strong>Aucune récurrence pour l’instant</strong>
          <span>
            Le loyer, les abonnements ou le salaire peuvent revenir chaque semaine, chaque mois,
            chaque trimestre ou chaque année.
          </span>
          <button class="btn btn--soft btn--sm empty-action" type="button" onclick={createRecurrence}>
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" />Créer une récurrence
          </button>
        </div>
      {:else}
        <div class="table-wrap">
          <table class="ledger recurrences-table recurrences-list-table">
            <thead>
              <tr>
                <th scope="col">Libellé</th>
                <th scope="col">Catégorie</th>
                <th scope="col">Compte</th>
                <th scope="col" class="num">Montant</th>
                <th scope="col">Rythme</th>
                <th scope="col">Prochaine</th>
                <th scope="col">Statut</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {#each recurrences as recurrence (recurrence.id)}
                {const category = $derived(recurrenceCategory(data, recurrence))}
                {const status = $derived(recurrenceStatus(recurrence))}
                <tr>
                  <td>
                    <span class="op-label">{recurrence.label}</span>
                    {#if recurrence.kind === "expense"}
                      <span
                        class={["recurrence-nature", !recurrence.fixed && recurrence.creditId == null && "recurrence-nature--variable"]}
                      >
                        {recurrence.fixed || recurrence.creditId != null ? "Charge fixe" : "Dépense variable"}
                      </span>
                    {/if}
                  </td>
                  <td>
                    <span class="category-chip">
                      <i class="cat-dot" style={`--cat:${category.color}`}></i>{category.name}
                    </span>
                  </td>
                  <td class="op-account">{recurrenceAccountLabel(data, recurrence)}</td>
                  <td class="num">
                    <span
                      class={`amount${recurrence.kind === "income" ? " amount--income" : recurrence.kind === "transfer" ? " amount--transfer" : ""}`}
                    >
                      {formatSignedMoney(signedAmount(recurrence), 2)}
                    </span>
                  </td>
                  <td class="op-account">{recurrenceFrequencyLabel(recurrence.frequency)}</td>
                  <td class="op-date">{formatDateShort(recurrence.nextDate)}</td>
                  <td>
                    <span
                      class={`status${status === "active" ? " status--good" : status === "paused" ? " status--warn" : ""}`}
                    >
                      {statusLabel[status]}
                    </span>
                  </td>
                  <td class="op-actions recurrence-actions">
                    {#if status !== "finished"}
                      <button
                        class="icon-button icon-button--tiny"
                        type="button"
                        disabled={app.saving}
                        aria-label={status === "active"
                          ? `Mettre en pause ${recurrence.label}`
                          : `Reprendre ${recurrence.label}`}
                        title={status === "active" ? "Mettre en pause" : "Reprendre"}
                        onclick={() => void toggleRecurrence(recurrence)}
                      >
                        {#if status === "active"}
                          <Pause size={14} strokeWidth={1.75} aria-hidden="true" />
                        {:else}
                          <Play size={14} strokeWidth={1.75} aria-hidden="true" />
                        {/if}
                      </button>
                    {/if}
                    <button
                      class="icon-button icon-button--tiny"
                      type="button"
                      aria-label={`Modifier ${recurrence.label}`}
                      title="Modifier la récurrence"
                      onclick={() => editRecurrence(recurrence)}
                    >
                      <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </article>

    <article class="panel recurrences-help">
      <p class="eyebrow">Bon à savoir</p>
      <h2 class="section-title">Vous gardez la main sur les échéances</h2>
      <ul class="help-list">
        <li>
          <Check size={14} strokeWidth={2} aria-hidden="true" />
          <span>Une récurrence prépare les échéances ; rien n’est inscrit tant que vous ne confirmez pas.</span>
        </li>
        <li>
          <Check size={14} strokeWidth={2} aria-hidden="true" />
          <span>Mettre en pause ou supprimer une récurrence ne modifie pas les opérations déjà enregistrées.</span>
        </li>
        <li>
          <Check size={14} strokeWidth={2} aria-hidden="true" />
          <span>Un transfert vers une enveloppe ou un remboursement de crédit s’applique au moment de la confirmation.</span>
        </li>
      </ul>
    </article>
  </div>
</section>
