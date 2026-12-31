<script lang="ts">
  import { House, Search, Settings, ShoppingBasket, Wallet } from "@lucide/svelte";
  import { dueRecurrenceCount } from "../domain";
  import { workspaceOf } from "../navigation";
  import { emptyShoppingState, getPlanSummary } from "../shopping";
  import { app, switchWorkspace, togglePalette } from "../store.svelte";

  const dueCount = $derived(app.data ? dueRecurrenceCount(app.data) : 0);
  const shoppingCount = $derived.by(() => {
    if (!app.data) return 0;
    const shopping = app.data.shopping ?? emptyShoppingState();
    return getPlanSummary(shopping, app.month || app.data.currentMonth).rows.length;
  });
  const invitesCount = $derived(app.space?.incomingInvites.length ?? 0);
  const activeWorkspace = $derived(workspaceOf(app.view));
</script>

<nav class="mobile-bottom-nav" aria-label="Navigation principale mobile">
  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && activeWorkspace === "home" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && activeWorkspace === "home" ? "page" : undefined}
    aria-label="Accueil — Tableau de bord global"
    onclick={() => switchWorkspace("home")}
  >
    <span class="mobile-bottom-nav__icon">
      <House
        size={19}
        strokeWidth={!app.paletteOpen && activeWorkspace === "home" ? 2 : 1.75}
        aria-hidden="true"
      />
    </span>
    <span class="mobile-bottom-nav__label">Accueil</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && activeWorkspace === "finance" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && activeWorkspace === "finance" ? "page" : undefined}
    aria-label={dueCount > 0 ? `Finances, ${dueCount} échéances à enregistrer` : "Finances"}
    onclick={() => switchWorkspace("finance")}
  >
    <span class="mobile-bottom-nav__icon">
      <Wallet
        size={19}
        strokeWidth={!app.paletteOpen && activeWorkspace === "finance" ? 2 : 1.75}
        aria-hidden="true"
      />
      {#if dueCount > 0}
        <span class="mobile-bottom-nav__badge" aria-hidden="true">{dueCount}</span>
      {/if}
    </span>
    <span class="mobile-bottom-nav__label">Finances</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", "mobile-bottom-nav__item--command", app.paletteOpen && "is-active"]}
    type="button"
    aria-haspopup="dialog"
    aria-expanded={app.paletteOpen}
    aria-label="Commande globale et saisie rapide"
    onclick={togglePalette}
  >
    <span class="mobile-bottom-nav__icon mobile-bottom-nav__icon--command">
      <Search
        size={18}
        strokeWidth={app.paletteOpen ? 2.1 : 1.9}
        aria-hidden="true"
      />
    </span>
    <span class="mobile-bottom-nav__label">Commande</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && activeWorkspace === "shopping" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && activeWorkspace === "shopping" ? "page" : undefined}
    aria-label={shoppingCount > 0 ? `Nutrition, ${shoppingCount} produits à acheter` : "Nutrition"}
    onclick={() => switchWorkspace("shopping")}
  >
    <span class="mobile-bottom-nav__icon">
      <ShoppingBasket
        size={19}
        strokeWidth={!app.paletteOpen && activeWorkspace === "shopping" ? 2 : 1.75}
        aria-hidden="true"
      />
      {#if shoppingCount > 0}
        <span class="mobile-bottom-nav__badge mobile-bottom-nav__badge--soft" aria-hidden="true">
          {shoppingCount}
        </span>
      {/if}
    </span>
    <span class="mobile-bottom-nav__label">Nutrition</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && activeWorkspace === "settings" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && activeWorkspace === "settings" ? "page" : undefined}
    aria-label={
      invitesCount > 0
        ? `Réglages, ${invitesCount} invitation${invitesCount > 1 ? "s" : ""} en attente`
        : "Réglages"
    }
    onclick={() => switchWorkspace("settings")}
  >
    <span class="mobile-bottom-nav__icon">
      <Settings
        size={19}
        strokeWidth={!app.paletteOpen && activeWorkspace === "settings" ? 2 : 1.75}
        aria-hidden="true"
      />
      {#if invitesCount > 0}
        <span class="mobile-bottom-nav__badge" aria-hidden="true">{invitesCount}</span>
      {/if}
    </span>
    <span class="mobile-bottom-nav__label">Réglages</span>
  </button>
</nav>
