<script lang="ts">
  import { ChevronLeft, ChevronRight, Package, Plus, Search } from "@lucide/svelte";
  import { VIEW_META } from "../navigation";
  import { app, navigate, openModal, setMonth } from "../store.svelte";
  import { formatMonthLong, monthShift } from "../domain";

  const meta = $derived(VIEW_META[app.view]);
  const monthParts = $derived.by(() => {
    if (!app.month) return ["", ""];
    const parts = formatMonthLong(app.month).split(" ");
    return [parts[0] || "", parts.slice(1).join(" ")];
  });

  function changeMonth(delta: number): void {
    setMonth(monthShift(app.month, delta));
  }

  function focusOperationsSearch(): void {
    if (app.view !== "operations") navigate("operations");
    window.setTimeout(() => {
      const input = document.getElementById("operation-search") as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }, 80);
  }

  function handleKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      focusOperationsSearch();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<header class="topbar">
  <div class="topbar-copy">
    <h1>{meta.title}</h1>
    <p class="topbar-subtitle">{meta.subtitle}</p>
  </div>
  <div class="topbar-actions">
    {#if meta.month}
      <div class="month-switcher" role="group" aria-label="Mois affiché">
        <button class="icon-button icon-button--sm" type="button" aria-label="Mois précédent" onclick={() => changeMonth(-1)}>
          <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <span class="month-label"><strong>{monthParts[0]}</strong><span>{monthParts[1]}</span></span>
        <button class="icon-button icon-button--sm" type="button" aria-label="Mois suivant" onclick={() => changeMonth(1)}>
          <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    {/if}
    {#if app.view === "shopping-stock"}
      <button class="btn btn--outline" type="button" aria-haspopup="dialog" onclick={() => openModal({ type: "shopping-product" })}>
        <Package size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter un produit</span>
      </button>
      <button class="btn btn--primary" type="button" aria-haspopup="dialog" onclick={() => openModal({ type: "shopping-lot" })}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter un lot</span>
      </button>
    {:else if app.view !== "shopping" && app.view !== "shopping-menus" && app.view !== "shopping-settings"}
      <button class="icon-button" type="button" aria-label="Rechercher une opération" title="Rechercher (Ctrl K)" onclick={focusOperationsSearch}>
        <Search size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button class="btn btn--primary" type="button" aria-haspopup="dialog" onclick={() => openModal({ type: "transaction" })}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter une opération</span>
      </button>
    {/if}
  </div>
</header>
