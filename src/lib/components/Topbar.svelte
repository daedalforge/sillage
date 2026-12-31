<script lang="ts">
  import { ChevronLeft, ChevronRight, Moon, Package, Plus, Search, Sun } from "@lucide/svelte";
  import { VIEW_META } from "../navigation";
  import { app, openModal, openPalette, setMonth, togglePalette, toggleTheme } from "../store.svelte";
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

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return target.isContentEditable;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      togglePalette();
      return;
    }

    if (app.modal || app.paletteOpen || app.confirmDialog || isEditableTarget(event.target)) {
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        openModal({ type: "transaction" });
      } else if (event.key === "[" && meta.month) {
        event.preventDefault();
        changeMonth(-1);
      } else if (event.key === "]" && meta.month) {
        event.preventDefault();
        changeMonth(1);
      }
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
        <button class="icon-button icon-button--sm" type="button" aria-label="Mois précédent" title="Mois précédent ([)" onclick={() => changeMonth(-1)}>
          <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <span class="month-label"><strong>{monthParts[0]}</strong><span>{monthParts[1]}</span></span>
        <button class="icon-button icon-button--sm" type="button" aria-label="Mois suivant" title="Mois suivant (])" onclick={() => changeMonth(1)}>
          <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    {/if}

    {#if app.view !== "home"}
      <button
        class="btn btn--outline btn--palette"
        type="button"
        aria-label="Ouvrir la palette de commandes et la saisie rapide"
        title="Palette de commandes & saisie rapide (Ctrl K)"
        onclick={openPalette}
      >
        <Search size={15} strokeWidth={1.8} aria-hidden="true" />
        <span class="palette-btn-label">Commande</span>
        <kbd class="kbd-chip">Ctrl K</kbd>
      </button>

      <button
        class="icon-button topbar-theme-btn"
        type="button"
        aria-label={app.theme === "dark" ? "Passer en thème papier clair" : "Passer en thème Carnet de nuit"}
        title={app.theme === "dark" ? "Thème Papier clair" : "Thème Carnet de nuit"}
        onclick={toggleTheme}
      >
        {#if app.theme === "dark"}
          <Sun size={17} strokeWidth={1.75} aria-hidden="true" />
        {:else}
          <Moon size={17} strokeWidth={1.75} aria-hidden="true" />
        {/if}
      </button>
    {/if}

    {#if app.view === "shopping-stock"}
      <button class="btn btn--outline" type="button" aria-haspopup="dialog" onclick={() => openModal({ type: "shopping-product" })}>
        <Package size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter un produit</span>
      </button>
      <button class="btn btn--primary" type="button" aria-haspopup="dialog" onclick={() => openModal({ type: "shopping-lot" })}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter un lot</span>
      </button>
    {:else if app.view !== "home" && app.view !== "shopping" && app.view !== "shopping-menus" && app.view !== "shopping-recipes" && app.view !== "shopping-order" && app.view !== "shopping-settings" && app.view !== "finance-settings" && app.view !== "settings"}
      <button class="btn btn--primary" type="button" aria-haspopup="dialog" title="Ajouter une opération (N)" onclick={() => openModal({ type: "transaction" })}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" /><span>Ajouter une opération</span>
      </button>
    {/if}
  </div>
</header>
