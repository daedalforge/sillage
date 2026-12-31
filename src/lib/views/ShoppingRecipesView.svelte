<script lang="ts">
  import { untrack } from "svelte";
  import { app } from "../store.svelte";
  import { emptyShoppingState, weekStartOf } from "../shopping";
  import ShoppingRecipes from "./ShoppingRecipes.svelte";

  const data = $derived(app.data!);
  const shopping = $derived(data.shopping ?? emptyShoppingState());
  const weekStart = $state(untrack(() => weekStartOf(data.today)));
</script>

<section class="view is-active" data-view-panel="shopping-recipes">
  <ShoppingRecipes {shopping} {weekStart} />
</section>
