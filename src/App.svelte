<script lang="ts">
  import { onMount } from "svelte";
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
  import ShoppingCategoriesModal from "./lib/components/ShoppingCategoriesModal.svelte";
  import ShoppingMealModal from "./lib/components/ShoppingMealModal.svelte";
  import ShoppingOrderExportModal from "./lib/components/ShoppingOrderExportModal.svelte";
  import ShoppingProductDetailModal from "./lib/components/ShoppingProductDetailModal.svelte";
  import ShoppingProductModal from "./lib/components/ShoppingProductModal.svelte";
  import ShoppingRecipeDetailModal from "./lib/components/ShoppingRecipeDetailModal.svelte";
  import ShoppingRecipeModal from "./lib/components/ShoppingRecipeModal.svelte";
  import ShoppingSlotModal from "./lib/components/ShoppingSlotModal.svelte";
  import ShoppingStockModal from "./lib/components/ShoppingStockModal.svelte";
  import TransactionModal from "./lib/components/TransactionModal.svelte";
  import UpdateBanner from "./lib/components/UpdateBanner.svelte";
  import { app, loadApp, retryLoad } from "./lib/store.svelte";
  import BudgetsView from "./lib/views/BudgetsView.svelte";
  import CategoriesView from "./lib/views/CategoriesView.svelte";
  import ComptesView from "./lib/views/ComptesView.svelte";
  import CreditsView from "./lib/views/CreditsView.svelte";
  import DashboardView from "./lib/views/DashboardView.svelte";
  import InvestissementsView from "./lib/views/InvestissementsView.svelte";
  import OperationsView from "./lib/views/OperationsView.svelte";
  import PatrimoineView from "./lib/views/PatrimoineView.svelte";
  import ProjectionView from "./lib/views/ProjectionView.svelte";
  import RecurrencesView from "./lib/views/RecurrencesView.svelte";
  import SettingsView from "./lib/views/SettingsView.svelte";
  import ShoppingView from "./lib/views/ShoppingView.svelte";
  import ShoppingMenusView from "./lib/views/ShoppingMenusView.svelte";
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
{:else if app.error}
  <div class="boot-screen">
    <span class="brand-mark boot-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M5.5 22.5c4.3-.7 7.3-3.3 9.4-7.9 1.8-3.9 4.7-6.3 8.6-7.1" />
        <path d="M8.5 26.2c5.8-.8 9.8-4.4 12.3-10.3 1.6-3.7 4-5.8 7-6.4" opacity=".55" />
      </svg>
    </span>
    <h1 class="boot-title">sillage</h1>
    <p class="boot-text">La base de données n’a pas pu être ouverte.</p>
    <p class="boot-error">{app.error}</p>
    <button class="btn btn--primary" type="button" onclick={() => void retryLoad()}>Réessayer</button>
  </div>
{:else if app.data}
  <div class="app-shell">
    <Sidebar />
    <div class="main-shell">
      <Topbar />
      <main class="main" id="main-content">
        <UpdateBanner />
        {#if app.view === "dashboard"}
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
        {:else if app.view === "shopping-stock"}
          <ShoppingStockView />
        {:else if app.view === "categories"}
          <CategoriesView />
        {:else if app.view === "settings"}
          <SettingsView />
        {:else}
          <section class="view is-active">
            <article class="panel">
              <div class="empty-state empty-state--panel">
                <strong>Cette vue arrive dans la prochaine étape du développement.</strong>
                <span>Les opérations, budgets, comptes et patrimoine sont déjà disponibles dans la maquette validée.</span>
              </div>
            </article>
          </section>
        {/if}
      </main>
    </div>
  </div>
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
  {:else if app.modal?.type === "shopping-categories"}
    <ShoppingCategoriesModal />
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
    />
  {:else if app.modal?.type === "shopping-order-export"}
    <ShoppingOrderExportModal
      startDate={app.modal.startDate}
      orderId={app.modal.orderId ?? null}
    />
  {/if}
  <Toast />
{/if}
