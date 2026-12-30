<script lang="ts">
  import { app } from "../store.svelte";
</script>

<div class={["toast", Boolean(app.toast) && "is-visible"]} role="status" aria-live="polite">
  {app.toast}
</div>
