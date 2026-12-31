<script lang="ts">
  import { ArrowLeftRight, LayoutDashboard, Search, Settings, Wallet } from "@lucide/svelte";
  import { dueRecurrenceCount } from "../domain";
  import { app, navigate, togglePalette } from "../store.svelte";

  const dueCount = $derived(app.data ? dueRecurrenceCount(app.data) : 0);
  const invitesCount = $derived(app.space?.incomingInvites.length ?? 0);
</script>

<nav class="mobile-bottom-nav" aria-label="Navigation principale mobile">
  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && app.view === "dashboard" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && app.view === "dashboard" ? "page" : undefined}
    aria-label={dueCount > 0 ? `Tableau de bord, ${dueCount} échéances à enregistrer` : "Tableau de bord"}
    onclick={() => navigate("dashboard")}
  >
    <span class="mobile-bottom-nav__icon">
      <LayoutDashboard
        size={19}
        strokeWidth={!app.paletteOpen && app.view === "dashboard" ? 2 : 1.75}
        aria-hidden="true"
      />
      {#if dueCount > 0}
        <span class="mobile-bottom-nav__badge" aria-hidden="true">{dueCount}</span>
      {/if}
    </span>
    <span class="mobile-bottom-nav__label">Accueil</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && app.view === "operations" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && app.view === "operations" ? "page" : undefined}
    aria-label="Opérations"
    onclick={() => navigate("operations")}
  >
    <span class="mobile-bottom-nav__icon">
      <ArrowLeftRight
        size={19}
        strokeWidth={!app.paletteOpen && app.view === "operations" ? 2 : 1.75}
        aria-hidden="true"
      />
    </span>
    <span class="mobile-bottom-nav__label">Opérations</span>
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
    class={["mobile-bottom-nav__item", !app.paletteOpen && app.view === "budgets" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && app.view === "budgets" ? "page" : undefined}
    aria-label="Budgets"
    onclick={() => navigate("budgets")}
  >
    <span class="mobile-bottom-nav__icon">
      <Wallet
        size={19}
        strokeWidth={!app.paletteOpen && app.view === "budgets" ? 2 : 1.75}
        aria-hidden="true"
      />
    </span>
    <span class="mobile-bottom-nav__label">Budgets</span>
  </button>

  <button
    class={["mobile-bottom-nav__item", !app.paletteOpen && app.view === "settings" && "is-active"]}
    type="button"
    aria-current={!app.paletteOpen && app.view === "settings" ? "page" : undefined}
    aria-label={
      invitesCount > 0
        ? `Réglages, ${invitesCount} invitation${invitesCount > 1 ? "s" : ""} en attente`
        : "Réglages"
    }
    onclick={() => navigate("settings")}
  >
    <span class="mobile-bottom-nav__icon">
      <Settings
        size={19}
        strokeWidth={!app.paletteOpen && app.view === "settings" ? 2 : 1.75}
        aria-hidden="true"
      />
      {#if invitesCount > 0}
        <span class="mobile-bottom-nav__badge" aria-hidden="true">{invitesCount}</span>
      {/if}
    </span>
    <span class="mobile-bottom-nav__label">Réglages</span>
  </button>
</nav>
