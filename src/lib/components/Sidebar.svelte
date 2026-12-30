<script lang="ts">
  import { onMount } from "svelte";
  import {
    ChevronDown,
    House,
    LogOut,
    Menu,
    Moon,
    PanelLeftClose,
    PanelLeftOpen,
    Search,
    Settings,
    ShieldCheck,
    ShoppingBasket,
    Sun,
    Wallet,
  } from "@lucide/svelte";
  import {
    MOBILE_NAV_BREAKPOINT,
    navGroupsForWorkspace,
    VIEW_META,
    workspaceOf,
  } from "../navigation";
  import { NAV_ICONS } from "../navIcons";
  import {
    app,
    closeMobileMenu,
    navigate,
    openPalette,
    startLogout,
    switchWorkspace,
    toggleMobileMenu,
    toggleSidebar,
    toggleTheme,
  } from "../store.svelte";
  import { dueRecurrenceCount, initials } from "../domain";
  import { emptyShoppingState, getPlanSummary } from "../shopping";

  let isMobileNav = $state(false);

  onMount(() => {
    const mql = window.matchMedia(MOBILE_NAV_BREAKPOINT);
    const sync = (matches: boolean): void => {
      isMobileNav = matches;
      if (!matches && app.mobileMenuOpen) {
        closeMobileMenu();
      }
    };
    sync(mql.matches);
    const handleChange = (event: MediaQueryListEvent): void => sync(event.matches);
    mql.addEventListener("change", handleChange);
    return () => mql.removeEventListener("change", handleChange);
  });

  const profileName = $derived(app.data?.settings.profileName || app.user?.displayName || "Mon espace");
  const profileInitials = $derived(initials(profileName));
  const profileLabel = $derived(
    app.data?.settings.demo
      ? "Données de démonstration"
      : app.user?.email || "Espace chiffré"
  );
  const dueCount = $derived(app.data ? dueRecurrenceCount(app.data) : 0);
  const shoppingCount = $derived.by(() => {
    if (!app.data) return 0;
    const shopping = app.data.shopping ?? emptyShoppingState();
    return getPlanSummary(shopping, app.month || app.data.currentMonth).rows.length;
  });
  const invitesCount = $derived(app.space?.incomingInvites.length ?? 0);
  const activeWorkspace = $derived(workspaceOf(app.view));
  const displayedDomainWorkspace = $derived(
    activeWorkspace === "shopping"
      ? "shopping"
      : activeWorkspace === "finance"
        ? "finance"
        : app.lastDomainWorkspace
  );
  const visibleGroups = $derived(navGroupsForWorkspace(displayedDomainWorkspace));
  const currentViewTitle = $derived(VIEW_META[app.view].title);

  function handleBrandClick(): void {
    if (isMobileNav) {
      toggleMobileMenu();
    } else {
      navigate("home");
    }
  }
</script>

<aside class={["sidebar", app.sidebarCollapsed && "is-collapsed"]} aria-label="Navigation principale">
  <div class="sidebar-top">
    <button
      class="brand"
      type="button"
      aria-label={isMobileNav ? "Sillage — Ouvrir le menu de navigation" : "Sillage, revenir au tableau de bord global"}
      aria-haspopup={isMobileNav ? "dialog" : undefined}
      aria-expanded={isMobileNav ? app.mobileMenuOpen : undefined}
      title={isMobileNav ? "Ouvrir le menu Sillage" : "Sillage — Tableau de bord global"}
      onclick={handleBrandClick}
    >
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
          <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
          <circle cx="24.2" cy="6.8" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <span class="brand-text">
        <span class="brand-name-row">
          <span class="brand-name">sillage</span>
          <span class={["brand-chevron", app.mobileMenuOpen && "is-open"]} aria-hidden="true">
            <ChevronDown size={15} strokeWidth={2} />
          </span>
        </span>
        <span class="brand-tagline">finances personnelles</span>
      </span>
    </button>

    <button
      class="mobile-menu-trigger"
      type="button"
      aria-label={`Menu : ${currentViewTitle}`}
      aria-haspopup="dialog"
      aria-expanded={app.mobileMenuOpen}
      onclick={toggleMobileMenu}
    >
      <span class="mobile-menu-trigger-label">{currentViewTitle}</span>
      <Menu size={16} strokeWidth={1.85} aria-hidden="true" />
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

  <button
    class={["sidebar-home-btn", app.view === "home" && "is-active"]}
    type="button"
    aria-current={app.view === "home" ? "page" : undefined}
    title="Tableau de bord global (Finances & Courses)"
    onclick={() => navigate("home")}
  >
    <House size={16} strokeWidth={1.8} aria-hidden="true" />
    <span class="sidebar-home-label">Tableau de bord</span>
  </button>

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

  <nav class="nav" aria-label="Vues">
    {#each visibleGroups as group}
      <div class="nav-group">
        <p class="nav-group-label">{group.label}</p>
        {#each group.items as item}
          {const Icon = $derived(NAV_ICONS[item])}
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
      class={["sidebar-palette-btn", "sidebar-settings-btn", app.view === "settings" && "is-active"]}
      type="button"
      aria-current={app.view === "settings" ? "page" : undefined}
      title="Réglages de l’application"
      onclick={() => navigate("settings")}
    >
      <Settings size={15} strokeWidth={1.8} aria-hidden="true" />
      <span class="sidebar-palette-text">Réglages</span>
      {#if invitesCount > 0}
        <span class="workspace-badge" aria-label={`${invitesCount} invitations en attente`}>
          {invitesCount}
        </span>
      {/if}
    </button>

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
        <strong>Chiffré AES-256</strong>
        <span>Base isolée par compte.</span>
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
      <div class="profile-actions">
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
        <button
          class="theme-toggle-btn"
          type="button"
          aria-label="Se déconnecter"
          title="Se déconnecter"
          onclick={startLogout}
        >
          <LogOut size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</aside>
