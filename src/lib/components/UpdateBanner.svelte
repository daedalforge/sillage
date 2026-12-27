<script lang="ts">
  import { Download, X } from "@lucide/svelte";
  import { app, dismissUpdate, openUpdateRelease } from "../store.svelte";

  const visible = $derived(
    Boolean(app.update && app.update.version !== app.updateDismissedVersion)
  );
</script>

{#if visible && app.update}
  <div class="update-banner" role="status">
    <div class="update-banner-copy">
      <strong>{app.update.title} est disponible</strong>
      <span>Ouvrez la release GitHub pour télécharger la nouvelle version.</span>
    </div>
    <button class="btn btn--primary btn--sm" type="button" onclick={() => void openUpdateRelease()}>
      <Download size={15} strokeWidth={1.75} aria-hidden="true" />Télécharger
    </button>
    <button
      class="icon-button icon-button--tiny"
      type="button"
      aria-label="Masquer cette mise à jour"
      onclick={dismissUpdate}
    >
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </div>
{/if}
