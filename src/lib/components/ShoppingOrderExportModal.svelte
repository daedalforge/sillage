<script lang="ts">
  import {
    Download,
    FileText,
    Image as ImageIcon,
    NotebookPen,
    X,
  } from "@lucide/svelte";
  import { api } from "../api";
  import { formatMoney, plural } from "../domain";
  import {
    buildOrderExportFile,
    bytesToBase64,
    orderExportFilename,
    type OrderExportFormat,
  } from "../orderExport";
  import { weekRangeLabel } from "../shopping";
  import { getOrder, getOrderSummary, getWeeklyOrder } from "../shoppingOrder";
  import { app, closeModal, showError, showToast } from "../store.svelte";
  import BaseModal from "./BaseModal.svelte";

  let { startDate, orderId = null }: { startDate: string; orderId?: number | null } = $props();

  const data = $derived(app.data!);
  const savedOrder = $derived(
    orderId === null ? undefined : getOrder(data.shopping, orderId)
  );
  const order = $derived(
    savedOrder
      ? getOrderSummary(data.shopping, savedOrder)
      : getWeeklyOrder(data.shopping, startDate)
  );
  const exportStart = $derived(savedOrder?.startDate ?? startDate);
  const rangeLabel = $derived(weekRangeLabel(exportStart));
  const hasRows = $derived(order.rows.length > 0);
  const validated = $derived(savedOrder?.validatedAt != null);

  const FORMAT_OPTIONS = [
    {
      id: "pdf" as OrderExportFormat,
      label: "PDF",
      description: "Mise en page prête à lire ou à imprimer, idéale sur téléphone.",
    },
    {
      id: "png" as OrderExportFormat,
      label: "Image PNG",
      description: "Image nette à zoomer, sans application supplémentaire.",
    },
    {
      id: "text" as OrderExportFormat,
      label: "Texte",
      description: "Fichier léger, lisible et modifiable dans une application de notes.",
    },
  ];

  let format = $state<OrderExportFormat>("pdf");
  let exporting = $state(false);
  const filename = $derived(orderExportFilename(exportStart, format));

  async function exportOrder(): Promise<void> {
    if (!hasRows || exporting || app.saving) return;
    exporting = true;
    let savedPath = "";
    let failure: unknown = null;
    try {
      const file = await buildOrderExportFile(
        order,
        exportStart,
        rangeLabel,
        format,
        validated
      );
      savedPath = await api.saveOrderExport(
        file.filename,
        bytesToBase64(file.bytes)
      );
    } catch (error) {
      failure = error;
    } finally {
      exporting = false;
    }

    if (failure) {
      showError(failure);
      return;
    }
    if (savedPath) {
      showToast(`Bon de commande enregistré : ${savedPath}`, 7000);
      closeModal();
    }
  }
</script>

<BaseModal labelId="shopping-order-export-title">
  <form
    class="modal-form order-export-form"
    onsubmit={(event) => {
      event.preventDefault();
      void exportOrder();
    }}
  >
    <header class="dialog-head">
      <div>
        <p class="eyebrow">Bon de commande</p>
        <h2 id="shopping-order-export-title">
          {validated ? "Exporter le bon validé" : "Exporter avant validation"}
        </h2>
      </div>
      <button class="icon-button" type="button" aria-label="Fermer" onclick={closeModal}>
        <X size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>

    <p class="section-sub">
      {#if validated}
        Le bon est validé. Choisissez un format pour conserver ou imprimer ses lignes.
      {:else}
        Choisissez un format lisible sur votre téléphone. Le bon n’est pas validé :
        toutes les lignes restent modifiables dans Sillage.
      {/if}
    </p>

    <div class="order-export-summary" aria-label="Bon à exporter">
      <div>
        <span>{rangeLabel}</span>
        <small>
          {order.itemCount} {plural(order.itemCount, "article", "articles")} ·
          {order.storeCount} {plural(order.storeCount, "enseigne", "enseignes")}
        </small>
      </div>
      <strong>{formatMoney(order.total, 2)}</strong>
    </div>

    {#if !hasRows}
      <div class="empty-state order-export-empty">
        <strong>Rien à exporter sur cette période</strong>
        <span>Ajoutez une ligne au bon de commande pour pouvoir l’exporter.</span>
      </div>
    {:else}
      <fieldset class="order-export-formats" disabled={exporting}>
        <legend>Format du fichier</legend>
        {#each FORMAT_OPTIONS as option (option.id)}
          <label class={["order-export-option", format === option.id && "is-selected"]}>
            <input
              type="radio"
              name="order-export-format"
              value={option.id}
              bind:group={format}
            />
            <span class="order-export-option-icon" aria-hidden="true">
              {#if option.id === "pdf"}
                <FileText size={18} strokeWidth={1.8} />
              {:else if option.id === "png"}
                <ImageIcon size={18} strokeWidth={1.8} />
              {:else}
                <NotebookPen size={18} strokeWidth={1.8} />
              {/if}
            </span>
            <span class="order-export-option-copy">
              <strong>{option.label}</strong>
              <small>{option.description}</small>
            </span>
          </label>
        {/each}
      </fieldset>

      {#if order.unpriced > 0}
        <p class="form-help order-export-warning">
          {order.unpriced} ligne{order.unpriced > 1 ? "s" : ""} sans prix connu
          {order.unpriced > 1 ? "ne sont pas comptées" : "n’est pas comptée"} dans le
          total.
        </p>
      {/if}
    {/if}

    <p class="form-help order-export-note">
      Le fichier <strong>{filename}</strong> est enregistré dans votre dossier de
      téléchargements. Un nom déjà utilisé ne sera jamais écrasé.
    </p>

    <div class="dialog-actions">
      <button class="btn btn--soft" type="button" onclick={closeModal}>Annuler</button>
      <button
        class="btn btn--primary"
        type="submit"
        disabled={exporting || !hasRows || app.saving}
      >
        <Download size={15} strokeWidth={1.8} aria-hidden="true" />
        {exporting ? "Export en cours…" : "Exporter le bon"}
      </button>
    </div>
  </form>
</BaseModal>
