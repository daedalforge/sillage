<script lang="ts">
  import { untrack } from "svelte";
  import { app } from "../store.svelte";
  import { emptyShoppingState, weekStartOf } from "../shopping";
  import ShoppingMenus from "./ShoppingMenus.svelte";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const month = $derived(app.month);

  let weekStart = $state(untrack(() => weekStartOf(data.today)));
</script>

<section class="view is-active" data-view-panel="shopping-menus">
  <ShoppingMenus
    {shopping}
    {month}
    {weekStart}
    onWeekChange={(next) => (weekStart = next)}
  />
</section>
