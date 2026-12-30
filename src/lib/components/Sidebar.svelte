<script lang="ts">
  import type { Component } from "svelte";
  import {
    ArrowLeftRight,
    ChartCandlestick,
    ChartPie,
    ChefHat,
    CreditCard,
    Landmark,
    LayoutDashboard,
    Moon,
    PanelLeftClose,
    PanelLeftOpen,
    Repeat2,
    Search,
    Settings,
    ShieldCheck,
    ShoppingBasket,
    SlidersHorizontal,
    Sun,
    Tags,
    TrendingUp,
    Warehouse,
    Wallet,
  } from "@lucide/svelte";
  import {
    FINANCE_NAV_GROUPS,
    SHOPPING_NAV_GROUPS,
    VIEW_META,
    workspaceOf,
  } from "../navigation";
  import {
    app,
    navigate,
    openPalette,
    switchWorkspace,
    toggleSidebar,
    toggleTheme,
  } from "../store.svelte";
  import { dueRecurrenceCount, initials } from "../domain";
  import { emptyShoppingState, getPlanSummary } from "../shopping";
  import type { ViewId } from "../types";

  const navIcons: Record<ViewId, Component> = {
    dashboard: LayoutDashboard,
    operations: ArrowLeftRight,
    recurrences: Repeat2,
    budgets: Wallet,
    projection: TrendingUp,
    patrimoine: ChartPie,
    comptes: Landmark,
    investissements: ChartCandlestick,
    credits: CreditCard,
    categories: Tags,
    shopping: ShoppingBasket,
    "shopping-menus": ChefHat,
    "shopping-stock": Warehouse,
    "shopping-settings": SlidersHorizontal,
    settings: Settings,
  };

  const profileName = $derived(app.data?.settings.profileName || "Mon espace");
  const profileInitials = $derived(initials(profileName));
  const profileLabel = $derived(app.data?.settings.demo ? "Données de démonstration" : "Données locales");
  const dueCount = $derived(app.data ? dueRecurrenceCount(app.data) : 0);
  const shoppingCount = $derived.by(() => {
    if (!app.data) return 0;
    const shopping = app.data.shopping ?? emptyShoppingState();
    return getPlanSummary(shopping, app.month || app.data.currentMonth).rows.length;
  });
  const activeWorkspace = $derived(workspaceOf(app.view));
  const visibleGroups = $derived(
    activeWorkspace === "shopping" ? SHOPPING_NAV_GROUPS : FINANCE_NAV_GROUPS
  );

  let navElement: HTMLElement;

  $effect(() => {
    void app.view;
    if (!navElement || !window.matchMedia("(max-width: 940px)").matches) return;
    const active = navElement.querySelector<HTMLElement>(".nav-item.is-active");
    if (!active) return;
    const navRect = navElement.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    navElement.scrollLeft +=
      activeRect.left - navRect.left - (navRect.width - activeRect.width) / 2;
  });
</script>

<aside class={["sidebar", app.sidebarCollapsed && "is-collapsed"]} aria-label="Navigation principale">
  <div class="sidebar-top">
    <button
      class="brand"
      type="button"
      aria-label="Sillage, revenir à la vue d’ensemble"
      title="Sillage — Vue d’ensemble"
      onclick={() => navigate("dashboard")}
    >
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
          <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
          <circle cx="24.2" cy="6.8" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <span class="brand-text">
        <span class="brand-name">sillage</span>
        <span class="brand-tagline">finances personnelles</span>
      </span>
    </button>

    <button
      class="sidebar-collapse-btn"
      type="button"
      aria-label={app.sidebarCollapsed ? "Déplier la barre latérale" : "Replier la barre latérale"}
      title={app.sidebarCollapsed ? "Déplier la barre latérale" : "Replier la barre latérale"}
      onclick={toggleSidebar}
    >
      {#if app.sidebarCollapsed}
        <PanelLeftOpen size={16} strokeWidth={1.75} aria-hidden="true" />
      {:else}
        <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true" />
      {/if}
    </button>
  </div>

  <div class="workspace-switcher" role="tablist" aria-label="Changer d’espace">
    <button
      class={["workspace-tab", activeWorkspace === "finance" && "is-active"]}
      type="button"
      role="tab"
      aria-selected={activeWorkspace === "finance"}
      title="Espace Finances"
      onclick={() => switchWorkspace("finance")}
    >
      <Wallet size={15} strokeWidth={1.75} aria-hidden="true" />
      <span class="workspace-tab-label">Finances</span>
      {#if dueCount > 0}
        <span class="workspace-badge" aria-label={`${dueCount} échéances à enregistrer`}>{dueCount}</span>
      {/if}
    </button>
    <button
      class={["workspace-tab", activeWorkspace === "shopping" && "is-active"]}
      type="button"
      role="tab"
      aria-selected={activeWorkspace === "shopping"}
      title="Espace Courses"
      onclick={() => switchWorkspace("shopping")}
    >
      <ShoppingBasket size={15} strokeWidth={1.75} aria-hidden="true" />
      <span class="workspace-tab-label">Courses</span>
      {#if shoppingCount > 0}
        <span class="workspace-badge workspace-badge--soft" aria-label={`${shoppingCount} produits à acheter`}>{shoppingCount}</span>
      {/if}
    </button>
  </div>

  <nav class="nav" aria-label="Vues" bind:this={navElement}>
    {#each visibleGroups as group}
      <div class="nav-group">
        <p class="nav-group-label">{group.label}</p>
        {#each group.items as item}
          {const Icon = $derived(navIcons[item])}
          <button
            class={["nav-item", app.view === item && "is-active"]}
            type="button"
            aria-current={app.view === item ? "page" : undefined}
            title={VIEW_META[item].title}
            onclick={() => navigate(item)}
          >
            <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
            <span class="nav-item-label">{VIEW_META[item].title}</span>
            {#if item === "recurrences" && dueCount > 0}
              <span class="nav-count" aria-label={`${dueCount} échéances à enregistrer`}>{dueCount}</span>
            {/if}
            {#if item === "shopping" && shoppingCount > 0}
              <span class="nav-count nav-count--soft" aria-label={`${shoppingCount} articles à acheter`}>{shoppingCount}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
  </nav>

  <div class="sidebar-foot">
    <button
      class="sidebar-palette-btn"
      type="button"
      title="Palette de commandes et saisie rapide (Ctrl+K)"
      onclick={openPalette}
    >
      <Search size={15} strokeWidth={1.8} aria-hidden="true" />
      <span class="sidebar-palette-text">Palette & saisie…</span>
      <kbd class="sidebar-kbd">Ctrl K</kbd>
    </button>

    <div class="local-note">
      <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <strong>100 % local</strong>
        <span>Aucun compte connecté.</span>
      </div>
    </div>

    <div class="profile-row">
      <div class="profile">
        <span class="avatar" aria-hidden="true">{profileInitials}</span>
        <div class="profile-copy">
          <strong>{profileName}</strong>
          <span>{profileLabel}</span>
        </div>
      </div>
      <button
        class="theme-toggle-btn"
        type="button"
        aria-label={app.theme === "dark" ? "Passer en thème papier clair" : "Passer en thème Carnet de nuit"}
        title={app.theme === "dark" ? "Thème Papier clair" : "Thème Carnet de nuit"}
        onclick={toggleTheme}
      >
        {#if app.theme === "dark"}
          <Sun size={16} strokeWidth={1.8} aria-hidden="true" />
        {:else}
          <Moon size={16} strokeWidth={1.8} aria-hidden="true" />
        {/if}
      </button>
    </div>
  </div>
</aside>
