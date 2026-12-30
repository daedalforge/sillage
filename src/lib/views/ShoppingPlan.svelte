<script lang="ts">
  import { CircleCheck, Copy, TriangleExclamationPoint } from "@lucide/svelte";
  import {
    formatMoney,
    formatMonthLong,
    formatNumber,
    parseAmount,
    plural,
  } from "../domain";
  import {
    basePriceLabel,
    formatNeed,
    formatQuantity,
    getPlanSummary,
    groupPlanRowsByStore,
    pluralUnit,
    quantityLabel,
    shoppingCategoryColor,
    shoppingCategoryLabel,
    stockOf,
    storeColor,
  } from "../shopping";
  import { app, showToast, updateShopping } from "../store.svelte";
  import type { ShoppingPlanOverride, ShoppingState } from "../types";

  let { shopping, month }: { shopping: ShoppingState; month: string } = $props();

  const summary = $derived(getPlanSummary(shopping, month));
  const groups = $derived(groupPlanRowsByStore(summary.rows));
  const overBudget = $derived(summary.total > summary.budget);
  const ratio = $derived(Math.min(100, Math.max(0, summary.ratio)));
  const monthName = $derived(formatMonthLong(month));

  async function setBudget(raw: string): Promise<void> {
    const value = parseAmount(raw);
    if (value === null || value < 0) {
      showToast("Le budget doit être un nombre positif.");
      return;
    }
    await updateShopping((next) => {
      next.monthlyBudget = value;
    });
  }

  async function setOverride(
    productId: number,
    patch: Partial<Pick<ShoppingPlanOverride, "quantity" | "store" | "included">>
  ): Promise<void> {
    await updateShopping((next) => {
      let override = next.planOverrides.find(
        (item) => item.month === month && item.productId === productId
      );
      if (!override) {
        override = {
          month,
          productId,
          quantity: null,
          store: null,
          included: true,
        };
        next.planOverrides.push(override);
      }
      Object.assign(override, patch);
    });
  }

  function updateQuantity(productId: number, raw: string): void {
    if (!raw.trim()) {
      void setOverride(productId, { quantity: null });
      return;
    }
    const value = parseAmount(raw);
    if (value === null || value < 0) {
      showToast("La quantité doit être un nombre positif.");
      return;
    }
    void setOverride(productId, { quantity: value });
  }

  function buildShoppingList(): string {
    if (!groups.length) return "";
    const lines = [`Liste de courses — ${monthName}`, ""];
    for (const group of groups) {
      lines.push(`${group.store} — ${formatMoney(group.total, 2)}`);
      for (const row of group.items) {
        lines.push(`- ${row.product.name} : ${quantityLabel(row.unit, row.quantity)}`);
      }
      lines.push("");
    }
    lines.push(`Total : ${formatMoney(summary.total, 2)}`);
    return lines.join("\n");
  }

  async function copyText(value: string): Promise<boolean> {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch {
        // Le presse-papiers peut être refusé hors contexte sécurisé.
      }
    }
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    textarea.remove();
    return copied;
  }

  async function copyList(): Promise<void> {
    const list = buildShoppingList();
    if (!list) {
      showToast("Aucune ligne chiffrée à copier.");
      return;
    }
    const copied = await copyText(list);
    showToast(copied ? "Liste de courses copiée." : "La copie est indisponible dans cet aperçu.");
  }
</script>

<div class="shop-panel">
  <section class="panel shop-card shop-plan-summary" aria-labelledby="shopping-plan-summary-title">
    <div class="shop-panel-head">
      <div>
        <p class="eyebrow">Courses de {monthName.toLowerCase()}</p>
        <h2 class="shop-panel-title" id="shopping-plan-summary-title">Le plan du mois</h2>
        <p class="shop-panel-sub">
          Les besoins viennent des recettes des repas prévus dans les menus ; le stock
          actuel est déduit.
        </p>
      </div>
      {#if overBudget}
        <span class="status shop-pill--rupture">
          <TriangleExclamationPoint size={13} strokeWidth={1.8} aria-hidden="true" />Dépassement
        </span>
      {:else}
        <span class="status status--good">
          <CircleCheck size={13} strokeWidth={1.8} aria-hidden="true" />Dans le budget
        </span>
      {/if}
    </div>

    <div class="shop-plan-summary-grid">
      <div>
        <span class="shop-plan-label">Total prévisionnel</span>
        <p class="shop-plan-amount">{formatMoney(summary.total, 2)}</p>
        <p class="shop-plan-note">
          {#if overBudget}
            Le plan dépasse le budget de {formatMoney(Math.abs(summary.remaining), 2)}.
          {:else}
            Il reste {formatMoney(summary.remaining, 2)} sur les {formatMoney(summary.budget, 2)} prévus.
          {/if}
        </p>
        {#if summary.unpriced > 0}
          <p class="shop-plan-note">
            {summary.unpriced} produit{summary.unpriced > 1 ? "s" : ""} sans prix connu
            {summary.unpriced > 1 ? "ne sont pas comptés" : "n’est pas compté"} dans le total.
          </p>
        {/if}
      </div>
      <div class="shop-plan-budget">
        <label class="field">
          <span>Budget courses du mois</span>
          <span class="input-suffix">
            <input
              type="text"
              inputmode="decimal"
              value={formatNumber(summary.budget, 2)}
              aria-label="Budget courses du mois"
              disabled={app.saving}
              onchange={(event) => void setBudget(event.currentTarget.value)}
            />
            <span>€</span>
          </span>
        </label>
        <div
          class="meter shop-plan-meter"
          role="progressbar"
          aria-label="Budget courses consommé"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={Math.round(ratio)}
        >
          <span style={`width:${ratio}%`}></span>
        </div>
        <div class="shop-plan-meter-meta">
          <span>{formatNumber(summary.ratio, 1)} % du budget</span>
          <strong>{formatMoney(summary.budget, 2)}</strong>
        </div>
      </div>
    </div>
  </section>

  <div class="shop-plan-layout">
    <section class="panel shop-list-panel" aria-labelledby="shopping-plan-table-title">
      <div class="shop-list-head">
        <div>
          <p class="eyebrow">Achats du mois</p>
          <h2 class="shop-panel-title" id="shopping-plan-table-title">Produits à acheter</h2>
        </div>
        <span class="result-count">
          {summary.rows.length} produit{summary.rows.length > 1 ? "s" : ""}
        </span>
      </div>

      {#if summary.rows.length === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>Rien à acheter ce mois-ci</strong>
          <span>Votre stock couvre les ingrédients des repas prévus.</span>
        </div>
      {:else}
        <div class="table-wrap shop-table-wrap">
          <table class="shop-table shop-plan-table">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Inclure</span></th>
                <th scope="col">Produit</th>
                <th scope="col" class="num">Stock</th>
                <th scope="col" class="num">Besoin</th>
                <th scope="col" class="num">Quantité</th>
                <th scope="col">Enseigne</th>
                <th scope="col" class="num" title="Prix unitaire">Prix unit.</th>
                <th scope="col" class="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {#each summary.rows as row (row.product.id)}
                {const color = $derived(shoppingCategoryColor(shopping, row.product.category))}
                {const stock = $derived(stockOf(shopping, row.product.id))}
                <tr class={!row.included ? "is-excluded" : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      checked={row.included}
                      aria-label={`Inclure ${row.product.name} dans la liste de courses`}
                      disabled={app.saving}
                      onchange={(event) => void setOverride(row.product.id, { included: event.currentTarget.checked })}
                    />
                  </td>
                  <td>
                    <div class="shop-plan-product">
                      <span class="shop-product-mark" style={`color:${color};background:${color}1f`} aria-hidden="true">
                        {row.product.name.charAt(0).toUpperCase()}
                      </span>
                      <div>
                        <strong>{row.product.name}</strong>
                        <small>{shoppingCategoryLabel(shopping, row.product.category)}</small>
                      </div>
                    </div>
                  </td>
                  <td class="num">
                    <div class="shop-stock">
                      <strong>{formatQuantity(stock)}</strong>
                      <span>{pluralUnit(row.unit, stock)}</span>
                    </div>
                  </td>
                  <td class="num">
                    <div class="shop-stock">
                      <strong>{formatNeed(row.need)}</strong>
                      <span>{pluralUnit(row.unit, row.need)}</span>
                    </div>
                  </td>
                  <td class="num">
                    <span class="shop-plan-qty">
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={row.quantity}
                        aria-label={`Quantité à acheter pour ${row.product.name}`}
                        disabled={app.saving}
                        onchange={(event) => updateQuantity(row.product.id, event.currentTarget.value)}
                      />
                      <span>{pluralUnit(row.unit, row.quantity)}</span>
                    </span>
                  </td>
                  <td>
                    {#if row.prices.length > 0}
                      <span class="shop-plan-store">
                        <select
                          aria-label={`Enseigne pour ${row.product.name}`}
                          value={row.store ?? ""}
                          disabled={app.saving}
                          onchange={(event) => void setOverride(row.product.id, { store: event.currentTarget.value })}
                        >
                          {#each row.prices as price (price.store)}
                            <option value={price.store}>{price.store}</option>
                          {/each}
                        </select>
                      </span>
                    {:else}
                      <span class="shop-cell-muted">Ajoutez un lot</span>
                    {/if}
                  </td>
                  <td class="num">
                    {#if row.unitPrice === null}
                      <span class="shop-cell-muted">—</span>
                    {:else}
                      <span class="shop-unit-price">
                        {basePriceLabel(row.unitPrice, row.unit)}
                      </span>
                    {/if}
                  </td>
                  <td class="num">
                    <span class="shop-plan-total">{row.unitPrice === null ? "—" : formatMoney(row.cost, 2)}</span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <aside class="panel shop-card shop-plan-side" aria-label="Liste de courses">
      <div class="shop-plan-side-head">
        <div>
          <p class="eyebrow">Liste de courses</p>
          <h2 class="shop-panel-title">Par enseigne</h2>
        </div>
        {#if groups.length > 0}
          <button class="btn btn--soft btn--sm" type="button" onclick={() => void copyList()}>
            <Copy size={14} strokeWidth={1.8} aria-hidden="true" />Copier
          </button>
        {/if}
      </div>

      {#if groups.length === 0}
        <div class="empty-state">
          <span class="empty-icon"><CircleCheck size={17} strokeWidth={1.8} aria-hidden="true" /></span>
          <strong>
            {summary.rows.length === 0
              ? "Rien à acheter"
              : summary.included === 0
                ? "Aucune ligne retenue"
                : "Aucun achat chiffré"}
          </strong>
          <span>
            {summary.rows.length === 0
              ? "Votre stock couvre les ingrédients des repas prévus."
              : summary.included === 0
                ? "Cochez une ligne du plan pour l’ajouter à la liste."
                : "Renseignez un prix en ajoutant un lot à un produit."}
          </span>
        </div>
      {:else}
        {#each groups as group (group.store)}
          <section class="shop-cart-group">
            <div class="shop-cart-group-head">
              <strong>
                <span class="shop-store" style={`--store:${storeColor(group.store)}`}>{group.store}</span>
              </strong>
              <span>{group.items.length} {plural(group.items.length, "article", "articles")} · {formatMoney(group.total, 2)}</span>
            </div>
            <ul class="shop-cart-items">
              {#each group.items as item (item.product.id)}
                <li class="shop-cart-item">
                  <span>{item.product.name}</span>
                  <span>{quantityLabel(item.unit, item.quantity)}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      {/if}

      {#if summary.included === 0 && summary.rows.length > 0}
        <ul class="shop-plan-note-list">
          <li>
            <TriangleExclamationPoint size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Toutes les lignes sont exclues du plan.</span>
          </li>
        </ul>
      {/if}
    </aside>
  </div>
</div>
