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
    Repeat2,
    Settings,
    ShieldCheck,
    ShoppingBasket,
    SlidersHorizontal,
    Tags,
    TrendingUp,
    Warehouse,
    Wallet,
  } from "@lucide/svelte";
  import { NAV_GROUPS, VIEW_META } from "../navigation";
  import { app, navigate } from "../store.svelte";
  import { dueRecurrenceCount, initials } from "../domain";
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

<aside class="sidebar" aria-label="Navigation principale">
  <button class="brand" type="button" aria-label="Sillage, revenir à la vue d’ensemble" onclick={() => navigate("dashboard")}>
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

  <nav class="nav" aria-label="Vues" bind:this={navElement}>
    {#each NAV_GROUPS as group}
      <div class="nav-group">
        <p class="nav-group-label">{group.label}</p>
        {#each group.items as item}
          {@const Icon = navIcons[item]}
          <button
            class="nav-item"
            class:is-active={app.view === item}
            type="button"
            aria-current={app.view === item ? "page" : undefined}
            onclick={() => navigate(item)}
          >
            <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
            <span>{VIEW_META[item].title}</span>
            {#if item === "recurrences" && dueCount > 0}
              <span class="nav-count" aria-label={`${dueCount} échéances à enregistrer`}>{dueCount}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
  </nav>

  <div class="sidebar-foot">
    <div class="local-note">
      <ShieldCheck size={17} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <strong>100 % local</strong>
        <span>Aucun compte connecté.</span>
      </div>
    </div>
    <div class="profile">
      <span class="avatar" aria-hidden="true">{profileInitials}</span>
      <div>
        <strong>{profileName}</strong>
        <span>{profileLabel}</span>
      </div>
    </div>
  </div>
</aside>
