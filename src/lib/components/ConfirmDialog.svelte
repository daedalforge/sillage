<script lang="ts">
  import { TriangleExclamationPoint, X } from "@lucide/svelte";
  import { app, resolveConfirm } from "../store.svelte";

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (app.confirmDialog && !dialog.open) {
      dialog.showModal();
    } else if (!app.confirmDialog && dialog.open) {
      dialog.close();
    }
  });

  function handleBackdrop(event: MouseEvent): void {
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) resolveConfirm(false);
  }
</script>

{#if app.confirmDialog}
  <dialog
    bind:this={dialog}
    class="confirm-dialog"
    aria-labelledby="confirm-dialog-title"
    aria-describedby="confirm-dialog-message"
    oncancel={(event) => {
      event.preventDefault();
      resolveConfirm(false);
    }}
    onclick={handleBackdrop}
  >
    <div class="confirm-dialog-body">
      <header class="confirm-dialog-head">
        <div class="confirm-dialog-title-row">
          {#if app.confirmDialog.tone === "danger"}
            <span class="confirm-dialog-icon confirm-dialog-icon--danger" aria-hidden="true">
              <TriangleExclamationPoint size={17} strokeWidth={1.8} />
            </span>
          {/if}
          <h2 id="confirm-dialog-title">{app.confirmDialog.title}</h2>
        </div>
        <button
          class="icon-button icon-button--tiny"
          type="button"
          aria-label="Fermer"
          onclick={() => resolveConfirm(false)}
        >
          <X size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </header>

      <p id="confirm-dialog-message" class="confirm-dialog-message">
        {app.confirmDialog.message}
      </p>

      {#if app.confirmDialog.details && app.confirmDialog.details.length > 0}
        <ul class="confirm-dialog-details">
          {#each app.confirmDialog.details as detail, index (index)}
            <li>{detail}</li>
          {/each}
        </ul>
      {/if}

      <div class="confirm-dialog-actions">
        <button
          class="btn btn--outline btn--sm"
          type="button"
          onclick={() => resolveConfirm(false)}
        >
          {app.confirmDialog.cancelLabel ?? "Annuler"}
        </button>
        <button
          class={app.confirmDialog.tone === "danger"
            ? "btn btn--danger btn--sm"
            : "btn btn--primary btn--sm"}
          type="button"
          onclick={() => resolveConfirm(true)}
        >
          {app.confirmDialog.confirmLabel ?? "Confirmer"}
        </button>
      </div>
    </div>
  </dialog>
{/if}
