<script lang="ts">
  import { app } from "../store.svelte";
</script>

<div class="toast" class:is-visible={Boolean(app.toast)} role="status" aria-live="polite">
  {app.toast}
</div>
