<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { closeModal } from "../store.svelte";

  let {
    children,
    labelId,
    wide = false,
  }: {
    children: Snippet;
    labelId: string;
    wide?: boolean;
  } = $props();

  let dialog: HTMLDialogElement;

  onMount(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  function handleBackdrop(event: MouseEvent): void {
    if (event.target === dialog) closeModal();
  }
</script>

<dialog
  bind:this={dialog}
  class="dialog"
  class:dialog--wide={wide}
  aria-labelledby={labelId}
  onclose={closeModal}
  onclick={handleBackdrop}
>
  {@render children()}
</dialog>
