<script lang="ts">
  import { app, clearToast } from "../store.svelte";

  async function runAction(): Promise<void> {
    const action = app.toastAction;
    if (!action) return;
    clearToast();
    await action.onClick();
  }
</script>

<div class={["toast", Boolean(app.toast) && "is-visible"]} role="status" aria-live="polite">
  <span class="toast-message">{app.toast}</span>
  {#if app.toastAction}
    <button class="toast-action" type="button" onclick={() => void runAction()}>
      {app.toastAction.label}
    </button>
  {/if}
</div>
