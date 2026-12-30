<script lang="ts">
  import { untrack } from "svelte";
  import { app } from "../store.svelte";
  import { emptyShoppingState, weekStartOf } from "../shopping";
  import ShoppingMenus from "./ShoppingMenus.svelte";
  import ShoppingRecipes from "./ShoppingRecipes.svelte";

  type ShoppingTab = "menus" | "recipes";

  const tabs: Array<{ id: ShoppingTab; label: string }> = [
    { id: "menus", label: "Menus" },
    { id: "recipes", label: "Recettes" },
  ];

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const month = $derived(app.month);

  let tab = $state<ShoppingTab>("menus");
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
      document.getElementById(`shopping-menus-tab-${tabs[next].id}`)?.focus();
    });
  }
</script>

<section class="view is-active" data-view-panel="shopping-menus">
  <div class="shop-tabs" role="tablist" aria-label="Vues des menus">
    {#each tabs as item (item.id)}
      <button
        class="shop-tab"
        id={`shopping-menus-tab-${item.id}`}
        type="button"
        role="tab"
        aria-selected={tab === item.id}
        aria-controls={`shopping-menus-panel-${item.id}`}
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
    id="shopping-menus-panel-menus"
    role="tabpanel"
    aria-labelledby="shopping-menus-tab-menus"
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
    id="shopping-menus-panel-recipes"
    role="tabpanel"
    aria-labelledby="shopping-menus-tab-recipes"
    tabindex="0"
    hidden={tab !== "recipes"}
  >
    <ShoppingRecipes {shopping} {weekStart} />
  </div>
</section>
