<script lang="ts">
  import { onMount } from "svelte";
  import {
    Check,
    House,
    LogOut,
    Moon,
    Search,
    ShoppingBasket,
    Sun,
    Wallet,
    X,
  } from "@lucide/svelte";
  import {
    navGroupsForWorkspace,
    VIEW_META,
    workspaceOf,
    type DomainWorkspaceId,
  } from "../navigation";
  import { NAV_ICONS } from "../navIcons";
  import {
    app,
    closeMobileMenu,
    navigate,
    openPalette,
    startLogout,
    toggleTheme,
  } from "../store.svelte";
  import { dueRecurrenceCount, initials } from "../domain";
  import { emptyShoppingState, getPlanSummary } from "../shopping";

  const initialWorkspace: DomainWorkspaceId =
    workspaceOf(app.view) === "shopping"
      ? "shopping"
      : workspaceOf(app.view) === "finance"
        ? "finance"
        : app.lastDomainWorkspace;
  let selectedWorkspace = $state<DomainWorkspaceId>(initialWorkspace);
  let dialog: HTMLDialogElement;

  const visibleGroups = $derived(navGroupsForWorkspace(selectedWorkspace));
  const profileName = $derived(
    app.data?.settings.profileName || app.user?.displayName || "Mon espace"
  );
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

  onMount(() => {
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  });

  function handleBackdrop(event: MouseEvent): void {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedInsidePanel =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!clickedInsidePanel) closeMobileMenu();
  }
</script>

<dialog
  bind:this={dialog}
  class="mobile-nav-dialog"
  aria-labelledby="mobile-nav-title"
  onclose={closeMobileMenu}
  onclick={handleBackdrop}
>
  <div class="mobile-nav-sheet">
    <div class="mobile-nav-header">
      <div class="mobile-nav-brand">
        <span class="brand-mark mobile-nav-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
            <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
            <circle cx="24.2" cy="6.8" r="1.6" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <div>
          <h2 id="mobile-nav-title" class="mobile-nav-title">sillage</h2>
          <p class="mobile-nav-subtitle">Navigation & raccourcis</p>
        </div>
      </div>
      <button
        class="icon-button mobile-nav-close"
        type="button"
        aria-label="Fermer le menu"
        onclick={closeMobileMenu}
      >
        <X size={18} strokeWidth={1.85} aria-hidden="true" />
      </button>
    </div>

    <div class="mobile-nav-home-wrap">
      <button
        class={["mobile-nav-item", app.view === "home" && "is-active"]}
        type="button"
        aria-current={app.view === "home" ? "page" : undefined}
        onclick={() => navigate("home")}
      >
        <span class="mobile-nav-item-icon">
          <House size={18} strokeWidth={app.view === "home" ? 1.95 : 1.7} aria-hidden="true" />
        </span>
        <span class="mobile-nav-item-copy">
          <span class="mobile-nav-item-label">{VIEW_META.home.title}</span>
          <span class="mobile-nav-item-desc">{VIEW_META.home.subtitle}</span>
        </span>
        {#if app.view === "home"}
          <span class="mobile-nav-active-check" aria-hidden="true">
            <Check size={15} strokeWidth={2.2} />
          </span>
        {/if}
      </button>
    </div>

    <div class="mobile-nav-workspace" role="tablist" aria-label="Choisir un espace">
      <button
        class={["mobile-nav-workspace-btn", selectedWorkspace === "finance" && "is-active"]}
        type="button"
        role="tab"
        aria-selected={selectedWorkspace === "finance"}
        onclick={() => (selectedWorkspace = "finance")}
      >
        <Wallet size={15} strokeWidth={1.8} aria-hidden="true" />
        <span>Finances</span>
        {#if dueCount > 0}
          <span class="mobile-nav-workspace-badge" aria-label={`${dueCount} échéances`}>
            {dueCount}
          </span>
        {/if}
      </button>
      <button
        class={["mobile-nav-workspace-btn", selectedWorkspace === "shopping" && "is-active"]}
        type="button"
        role="tab"
        aria-selected={selectedWorkspace === "shopping"}
        onclick={() => (selectedWorkspace = "shopping")}
      >
        <ShoppingBasket size={15} strokeWidth={1.8} aria-hidden="true" />
        <span>Courses</span>
        {#if shoppingCount > 0}
          <span class="mobile-nav-workspace-badge mobile-nav-workspace-badge--soft" aria-label={`${shoppingCount} articles`}>
            {shoppingCount}
          </span>
        {/if}
      </button>
    </div>

    <nav class="mobile-nav-list" aria-label="Sous-menus">
      {#each visibleGroups as group}
        <div class="mobile-nav-group">
          <p class="mobile-nav-group-label">{group.label}</p>
          <div class="mobile-nav-group-items">
            {#each group.items as item}
              {const Icon = $derived(NAV_ICONS[item])}
              {const isActive = $derived(app.view === item)}
              <button
                class={["mobile-nav-item", isActive && "is-active"]}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onclick={() => navigate(item)}
              >
                <span class="mobile-nav-item-icon">
                  <Icon size={18} strokeWidth={isActive ? 1.95 : 1.7} aria-hidden="true" />
                </span>
                <span class="mobile-nav-item-copy">
                  <span class="mobile-nav-item-label">{VIEW_META[item].title}</span>
                  <span class="mobile-nav-item-desc">{VIEW_META[item].subtitle}</span>
                </span>
                {#if item === "recurrences" && dueCount > 0}
                  <span class="mobile-nav-count" aria-label={`${dueCount} échéances`}>{dueCount}</span>
                {:else if item === "shopping" && shoppingCount > 0}
                  <span class="mobile-nav-count mobile-nav-count--soft" aria-label={`${shoppingCount} articles`}>{shoppingCount}</span>
                {:else if isActive}
                  <span class="mobile-nav-active-check" aria-hidden="true">
                    <Check size={15} strokeWidth={2.2} />
                  </span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </nav>

    <div class="mobile-nav-foot">
      <button
        class="mobile-nav-palette-btn"
        type="button"
        onclick={openPalette}
      >
        <Search size={15} strokeWidth={1.8} aria-hidden="true" />
        <span>Palette de commandes & saisie rapide…</span>
      </button>

      <div class="mobile-nav-profile">
        <span class="avatar mobile-nav-avatar" aria-hidden="true">{profileInitials}</span>
        <div class="mobile-nav-profile-copy">
          <strong>{profileName}</strong>
          <span>{profileLabel}</span>
        </div>
        <div class="mobile-nav-profile-actions">
          <button
            class="icon-button icon-button--sm"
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
            class="icon-button icon-button--sm"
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
  </div>
</dialog>
