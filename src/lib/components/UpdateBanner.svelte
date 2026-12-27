<script lang="ts">
  import { Download, X } from "@lucide/svelte";
  import { app, dismissUpdate, installUpdate, openUpdateRelease } from "../store.svelte";

  const visible = $derived(
    Boolean(app.update && app.update.version !== app.updateDismissedVersion)
  );
  const percent = $derived(
    app.updateTotal > 0
      ? Math.min(100, Math.round((app.updateDownloaded / app.updateTotal) * 100))
      : null
  );
</script>

{#if visible && app.update}
  <div class="update-banner" role="status">
    <div class="update-banner-copy">
      <strong>{app.update.title} est disponible</strong>
      <span>
        {app.canSelfUpdate
          ? "L’application peut installer cette mise à jour automatiquement."
          : "Ouvrez la release GitHub pour télécharger la nouvelle version."}
      </span>
    </div>
    {#if app.updateInstalling}
      <div class="update-banner-progress">
        <span>Installation en cours… {percent !== null ? `${percent}\u00A0%` : ""}</span>
        {#if percent !== null}
          <div class="meter meter--thin"><span style={`width: ${percent}%`}></span></div>
        {/if}
      </div>
    {:else}
      <button
        class="btn btn--primary btn--sm"
        type="button"
        onclick={() => void (app.canSelfUpdate ? installUpdate() : openUpdateRelease())}
      >
        <Download size={15} strokeWidth={1.75} aria-hidden="true" />
        {app.canSelfUpdate ? "Installer" : "Télécharger"}
      </button>
      <button
        class="icon-button icon-button--tiny"
        type="button"
        aria-label="Masquer cette mise à jour"
        onclick={dismissUpdate}
      >
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    {/if}
  </div>
{/if}
