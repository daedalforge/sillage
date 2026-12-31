<script lang="ts">
  import { app } from "../store.svelte";
  import { emptyShoppingState } from "../shopping";
  import ShoppingOrder from "./ShoppingOrder.svelte";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
</script>

<section class="view is-active" data-view-panel="shopping-order">
  <ShoppingOrder {shopping} today={data.today} />
</section>
