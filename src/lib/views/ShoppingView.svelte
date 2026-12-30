<script lang="ts">
  import { app } from "../store.svelte";
  import {
    emptyShoppingState,
    weekStartOf,
  } from "../shopping";
  import ShoppingLots from "./ShoppingLots.svelte";
  import ShoppingJournal from "./ShoppingJournal.svelte";
  import ShoppingMenus from "./ShoppingMenus.svelte";
  import ShoppingOverview from "./ShoppingOverview.svelte";
  import ShoppingOrder from "./ShoppingOrder.svelte";
  import ShoppingPlan from "./ShoppingPlan.svelte";
  import ShoppingProducts from "./ShoppingProducts.svelte";
  import ShoppingRecipes from "./ShoppingRecipes.svelte";

  type ShoppingTab =
    | "overview"
    | "products"
    | "lots"
    | "menus"
    | "recipes"
    | "order"
    | "journal"
    | "plan";

  const tabs: Array<{ id: ShoppingTab; label: string }> = [
    { id: "overview", label: "Vue d’ensemble" },
    { id: "products", label: "Produits" },
    { id: "lots", label: "Lots & prix" },
    { id: "menus", label: "Menus" },
    { id: "recipes", label: "Recettes" },
    { id: "order", label: "Bon de commande" },
    { id: "journal", label: "Journal" },
    { id: "plan", label: "À acheter" },
  ];

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const month = $derived(app.month);

  let tab = $state<ShoppingTab>("overview");
  let weekStart = $state(weekStartOf(data.today));

  function moveTab(event: KeyboardEvent, current: ShoppingTab): void {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.findIndex((item) => item.id === current);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    tab = tabs[next].id;
    requestAnimationFrame(() => {
      document.getElementById(`shopping-tab-${tabs[next].id}`)?.focus();
    });
  }
</script>

<section class="view is-active" data-view-panel="shopping">
  <div class="shop-tabs" role="tablist" aria-label="Vues de Shopping">
    {#each tabs as item (item.id)}
      <button
        class="shop-tab"
        id={`shopping-tab-${item.id}`}
        type="button"
        role="tab"
        aria-selected={tab === item.id}
        aria-controls={`shopping-panel-${item.id}`}
        tabindex={tab === item.id ? 0 : -1}
        onclick={() => (tab = item.id)}
        onkeydown={(event) => moveTab(event, item.id)}
      >
        {item.label}
      </button>
    {/each}
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-overview"
    role="tabpanel"
    aria-labelledby="shopping-tab-overview"
    tabindex="0"
    hidden={tab !== "overview"}
  >
    <ShoppingOverview
      {shopping}
      {month}
      {weekStart}
      onTab={(next) => (tab = next)}
    />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-products"
    role="tabpanel"
    aria-labelledby="shopping-tab-products"
    tabindex="0"
    hidden={tab !== "products"}
  >
    <ShoppingProducts {shopping} {month} />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-lots"
    role="tabpanel"
    aria-labelledby="shopping-tab-lots"
    tabindex="0"
    hidden={tab !== "lots"}
  >
    <ShoppingLots {shopping} />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-menus"
    role="tabpanel"
    aria-labelledby="shopping-tab-menus"
    tabindex="0"
    hidden={tab !== "menus"}
  >
    <ShoppingMenus
      {shopping}
      {month}
      {weekStart}
      onWeekChange={(next) => (weekStart = next)}
    />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-recipes"
    role="tabpanel"
    aria-labelledby="shopping-tab-recipes"
    tabindex="0"
    hidden={tab !== "recipes"}
  >
    <ShoppingRecipes {shopping} {weekStart} />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-plan"
    role="tabpanel"
    aria-labelledby="shopping-tab-plan"
    tabindex="0"
    hidden={tab !== "plan"}
  >
    <ShoppingPlan {shopping} {month} />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-order"
    role="tabpanel"
    aria-labelledby="shopping-tab-order"
    tabindex="0"
    hidden={tab !== "order"}
  >
    <ShoppingOrder {shopping} today={data.today} />
  </div>

  <div
    class="shop-panel"
    id="shopping-panel-journal"
    role="tabpanel"
    aria-labelledby="shopping-tab-journal"
    tabindex="0"
    hidden={tab !== "journal"}
  >
    <ShoppingJournal {shopping} />
  </div>
</section>
