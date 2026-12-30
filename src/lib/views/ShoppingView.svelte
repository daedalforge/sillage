<script lang="ts">
  import { untrack } from "svelte";
  import { app, navigate } from "../store.svelte";
  import { emptyShoppingState, weekStartOf } from "../shopping";
  import ShoppingOrder from "./ShoppingOrder.svelte";
  import ShoppingOverview from "./ShoppingOverview.svelte";
  import ShoppingPlan from "./ShoppingPlan.svelte";

  type ShoppingTab = "overview" | "plan" | "order";

  const tabs: Array<{ id: ShoppingTab; label: string }> = [
    { id: "overview", label: "Vue d’ensemble" },
    { id: "plan", label: "À acheter" },
    { id: "order", label: "Bon de commande" },
  ];

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const month = $derived(app.month);

  let tab = $state<ShoppingTab>("overview");
  let weekStart = $state(untrack(() => weekStartOf(data.today)));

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

  function handleOverviewTab(next: "plan" | "menus"): void {
    if (next === "menus") {
      navigate("shopping-menus");
      return;
    }
    tab = next;
  }
</script>

<section class="view is-active" data-view-panel="shopping">
  <div class="shop-tabs" role="tablist" aria-label="Vues des courses">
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
    <ShoppingOverview {shopping} {month} {weekStart} onTab={handleOverviewTab} />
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
</section>
