<script lang="ts">
  import { app } from "../store.svelte";
  import { emptyShoppingState } from "../shopping";
  import ShoppingJournal from "./ShoppingJournal.svelte";
  import ShoppingLots from "./ShoppingLots.svelte";
  import ShoppingProducts from "./ShoppingProducts.svelte";

  type ShoppingTab = "products" | "lots" | "journal";

  const tabs: Array<{ id: ShoppingTab; label: string }> = [
    { id: "products", label: "Produits" },
    { id: "lots", label: "Lots & prix" },
    { id: "journal", label: "Journal" },
  ];

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const month = $derived(app.month);

  let tab = $state<ShoppingTab>("products");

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
      document.getElementById(`shopping-stock-tab-${tabs[next].id}`)?.focus();
    });
  }
</script>

<section class="view is-active" data-view-panel="shopping-stock">
  <div class="shop-tabs" role="tablist" aria-label="Vues du stock">
    {#each tabs as item (item.id)}
      <button
        class="shop-tab"
        id={`shopping-stock-tab-${item.id}`}
        type="button"
        role="tab"
        aria-selected={tab === item.id}
        aria-controls={`shopping-stock-panel-${item.id}`}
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
    id="shopping-stock-panel-products"
    role="tabpanel"
    aria-labelledby="shopping-stock-tab-products"
    tabindex="0"
    hidden={tab !== "products"}
  >
    <ShoppingProducts {shopping} {month} />
  </div>

  <div
    class="shop-panel"
    id="shopping-stock-panel-lots"
    role="tabpanel"
    aria-labelledby="shopping-stock-tab-lots"
    tabindex="0"
    hidden={tab !== "lots"}
  >
    <ShoppingLots {shopping} />
  </div>

  <div
    class="shop-panel"
    id="shopping-stock-panel-journal"
    role="tabpanel"
    aria-labelledby="shopping-stock-tab-journal"
    tabindex="0"
    hidden={tab !== "journal"}
  >
    <ShoppingJournal {shopping} />
  </div>
</section>
