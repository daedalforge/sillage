<script lang="ts">
  import { onMount } from "svelte";
  import { Lock, ShieldCheck } from "@lucide/svelte";
  import CommandPalette from "./lib/components/CommandPalette.svelte";
  import ConfirmDialog from "./lib/components/ConfirmDialog.svelte";
  import MobileBottomNav from "./lib/components/MobileBottomNav.svelte";
  import MobileNavModal from "./lib/components/MobileNavModal.svelte";
  import Sidebar from "./lib/components/Sidebar.svelte";
  import Toast from "./lib/components/Toast.svelte";
  import Topbar from "./lib/components/Topbar.svelte";
  import AccountModal from "./lib/components/AccountModal.svelte";
  import BudgetModal from "./lib/components/BudgetModal.svelte";
  import CategoryModal from "./lib/components/CategoryModal.svelte";
  import CreditModal from "./lib/components/CreditModal.svelte";
  import CreditScheduleModal from "./lib/components/CreditScheduleModal.svelte";
  import EnvelopeModal from "./lib/components/EnvelopeModal.svelte";
  import ImportModal from "./lib/components/ImportModal.svelte";
  import MonthGoalsModal from "./lib/components/MonthGoalsModal.svelte";
  import RecurrenceModal from "./lib/components/RecurrenceModal.svelte";
  import ShoppingLotModal from "./lib/components/ShoppingLotModal.svelte";
  import ShoppingMealModal from "./lib/components/ShoppingMealModal.svelte";
  import ShoppingOrderExportModal from "./lib/components/ShoppingOrderExportModal.svelte";
  import ShoppingProductDetailModal from "./lib/components/ShoppingProductDetailModal.svelte";
  import ShoppingProductModal from "./lib/components/ShoppingProductModal.svelte";
  import ShoppingRecipeDetailModal from "./lib/components/ShoppingRecipeDetailModal.svelte";
  import ShoppingRecipeModal from "./lib/components/ShoppingRecipeModal.svelte";
  import ShoppingSlotModal from "./lib/components/ShoppingSlotModal.svelte";
  import ShoppingStockModal from "./lib/components/ShoppingStockModal.svelte";
  import TransactionModal from "./lib/components/TransactionModal.svelte";
  import { app, loadApp, retryLoad, startGoogleLogin } from "./lib/store.svelte";
  import BudgetsView from "./lib/views/BudgetsView.svelte";
  import CategoriesView from "./lib/views/CategoriesView.svelte";
  import ComptesView from "./lib/views/ComptesView.svelte";
  import CreditsView from "./lib/views/CreditsView.svelte";
  import DashboardView from "./lib/views/DashboardView.svelte";
  import GlobalDashboardView from "./lib/views/GlobalDashboardView.svelte";
  import InvestissementsView from "./lib/views/InvestissementsView.svelte";
  import OperationsView from "./lib/views/OperationsView.svelte";
  import PatrimoineView from "./lib/views/PatrimoineView.svelte";
  import ProjectionView from "./lib/views/ProjectionView.svelte";
  import RecurrencesView from "./lib/views/RecurrencesView.svelte";
  import SettingsView from "./lib/views/SettingsView.svelte";
  import FinanceSettingsView from "./lib/views/FinanceSettingsView.svelte";
  import ShoppingView from "./lib/views/ShoppingView.svelte";
  import ShoppingMenusView from "./lib/views/ShoppingMenusView.svelte";
  import ShoppingOrderView from "./lib/views/ShoppingOrderView.svelte";
  import ShoppingRecipesView from "./lib/views/ShoppingRecipesView.svelte";
  import ShoppingSettingsView from "./lib/views/ShoppingSettingsView.svelte";
  import ShoppingStockView from "./lib/views/ShoppingStockView.svelte";

  onMount(() => {
    void loadApp();
  });
</script>

{#if app.loading}
  <div class="boot-screen" aria-busy="true">
    <span class="brand-mark boot-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
        <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
        <circle cx="24.2" cy="6.8" r="1.6" fill="currentColor" stroke="none" />
      </svg>
    </span>
    <h1 class="boot-title">sillage</h1>
    <p class="boot-text">Préparation de vos comptes…</p>
    <span class="boot-loader" aria-hidden="true"></span>
  </div>
{:else if app.authRequired}
  <div class="boot-screen">
    <article class="panel auth-card" aria-labelledby="sillage-login-title">
      <span class="brand-mark boot-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
          <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
          <circle cx="24.2" cy="6.8" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <h1 class="boot-title" id="sillage-login-title">sillage</h1>
      <p class="boot-text auth-card-lead">
        Suivi clair de votre budget, de vos projets d’épargne, de votre patrimoine et de vos courses.
      </p>
      <div class="auth-badges">
        <span class="status status--good">
          <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
          Base isolée par compte
        </span>
        <span class="status">
          <Lock size={13} strokeWidth={1.8} aria-hidden="true" />
          Chiffrée AES-256 au repos
        </span>
      </div>
      <button class="btn btn--primary auth-google-btn" type="button" onclick={startGoogleLogin}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="currentColor" d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.25-.93 2.31-1.99 3.01v2.5h3.22c1.89-1.74 2.98-4.3 2.98-7.35 0-.72-.07-1.41-.3-2.08z" />
          <path fill="currentColor" d="M12.17 21c2.7 0 4.96-.9 6.62-2.43l-3.22-2.5c-.9.6-2.04.96-3.4.96-2.61 0-4.82-1.76-5.61-4.13H3.23v2.59A9.99 9.99 0 0 0 12.17 21z" opacity=".82" />
          <path fill="currentColor" d="M6.56 12.9a5.98 5.98 0 0 1 0-3.8V6.51H3.23a10 10 0 0 0 0 8.98l3.33-2.59z" opacity=".68" />
          <path fill="currentColor" d="M12.17 6.97c1.47 0 2.79.51 3.83 1.5l2.87-2.87C17.12 3.99 14.87 3 12.17 3A9.99 9.99 0 0 0 3.23 6.51l3.33 2.59c.79-2.37 3-4.13 5.61-4.13z" opacity=".9" />
        </svg>
        Continuer avec Google
      </button>
      <p class="auth-card-note">
        Authentification centralisée DaedalForge — aucun mot de passe stocké par Sillage.
      </p>
    </article>
  </div>
{:else if app.error}
  <div class="boot-screen">
    <span class="brand-mark boot-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
        <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
      </svg>
    </span>
    <h1 class="boot-title">sillage</h1>
    <p class="boot-text">Votre espace financier n’a pas pu être chargé.</p>
    <p class="boot-error">{app.error}</p>
    <button class="btn btn--primary" type="button" onclick={() => void retryLoad()}>Réessayer</button>
  </div>
{:else if app.data}
  <div class={["app-shell", app.sidebarCollapsed && "is-sidebar-collapsed"]}>
    <Sidebar />
    <div class="main-shell">
      <Topbar />
      <main class="main" id="main-content">
        {#if app.view === "home"}
          <GlobalDashboardView />
        {:else if app.view === "dashboard"}
          <DashboardView />
        {:else if app.view === "operations"}
          <OperationsView />
        {:else if app.view === "recurrences"}
          <RecurrencesView />
        {:else if app.view === "budgets"}
          <BudgetsView />
        {:else if app.view === "projection"}
          <ProjectionView />
        {:else if app.view === "patrimoine"}
          <PatrimoineView />
        {:else if app.view === "comptes"}
          <ComptesView />
        {:else if app.view === "investissements"}
          <InvestissementsView />
        {:else if app.view === "credits"}
          <CreditsView />
        {:else if app.view === "shopping"}
          <ShoppingView />
        {:else if app.view === "shopping-menus"}
          <ShoppingMenusView />
        {:else if app.view === "shopping-recipes"}
          <ShoppingRecipesView />
        {:else if app.view === "shopping-stock"}
          <ShoppingStockView />
        {:else if app.view === "shopping-order"}
          <ShoppingOrderView />
        {:else if app.view === "shopping-settings"}
          <ShoppingSettingsView />
        {:else if app.view === "categories"}
          <CategoriesView />
        {:else if app.view === "finance-settings"}
          <FinanceSettingsView />
        {:else if app.view === "settings"}
          <SettingsView />
        {/if}
      </main>
    </div>
  </div>
  <MobileBottomNav />
  {#if app.mobileMenuOpen}
    <MobileNavModal />
  {/if}
  {#if app.modal?.type === "transaction"}
    <TransactionModal transaction={app.modal.transaction} preset={app.modal.preset} />
  {:else if app.modal?.type === "recurrence"}
    <RecurrenceModal recurrence={app.modal.recurrence} preset={app.modal.preset} />
  {:else if app.modal?.type === "category"}
    <CategoryModal category={app.modal.category} presetKind={app.modal.presetKind} />
  {:else if app.modal?.type === "account"}
    <AccountModal account={app.modal.account} presetKind={app.modal.presetKind} />
  {:else if app.modal?.type === "import"}
    <ImportModal />
  {:else if app.modal?.type === "credit"}
    <CreditModal credit={app.modal.credit} />
  {:else if app.modal?.type === "credit-schedule"}
    <CreditScheduleModal credit={app.modal.credit} />
  {:else if app.modal?.type === "envelope"}
    <EnvelopeModal envelope={app.modal.envelope} presetKind={app.modal.presetKind} />
  {:else if app.modal?.type === "budget"}
    <BudgetModal month={app.modal.month} />
  {:else if app.modal?.type === "month-goals"}
    <MonthGoalsModal month={app.modal.month} />
  {:else if app.modal?.type === "shopping-product"}
    <ShoppingProductModal productId={app.modal.productId} />
  {:else if app.modal?.type === "shopping-product-detail"}
    <ShoppingProductDetailModal productId={app.modal.productId} />
  {:else if app.modal?.type === "shopping-lot"}
    <ShoppingLotModal lotId={app.modal.lotId} presetProductId={app.modal.presetProductId} />
  {:else if app.modal?.type === "shopping-stock"}
    <ShoppingStockModal productId={app.modal.productId} mode={app.modal.mode} />
  {:else if app.modal?.type === "shopping-meal"}
    <ShoppingMealModal
      weekStart={app.modal.weekStart}
      dayIndex={app.modal.dayIndex}
      meal={app.modal.meal}
      personId={app.modal.personId}
    />
  {:else if app.modal?.type === "shopping-recipe"}
    <ShoppingRecipeModal recipeId={app.modal.recipeId} />
  {:else if app.modal?.type === "shopping-recipe-detail"}
    <ShoppingRecipeDetailModal recipeId={app.modal.recipeId} weekStart={app.modal.weekStart} />
  {:else if app.modal?.type === "shopping-slot"}
    <ShoppingSlotModal
      weekStart={app.modal.weekStart}
      dayIndex={app.modal.dayIndex}
      meal={app.modal.meal}
      personId={app.modal.personId}
    />
  {:else if app.modal?.type === "shopping-order-export"}
    <ShoppingOrderExportModal
      startDate={app.modal.startDate}
      orderId={app.modal.orderId ?? null}
    />
  {/if}
  <CommandPalette />
  <ConfirmDialog />
  <Toast />
{/if}
