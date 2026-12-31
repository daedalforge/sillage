<script lang="ts">
  import { GripVertical, Plus, Trash } from "@lucide/svelte";
  import { formatAmountInput, formatMoney, plural } from "../domain";
  import { formatQuantity, pluralUnit, referencePriceScale, storeColor } from "../shopping";
  import { isDiscretePackUnit } from "../units";
  import type { WeeklyOrderRow, WeeklyOrderStoreGroup } from "../shoppingOrder";

  let {
    group,
    groupCount,
    editable,
    isReturn = false,
    canAdd,
    busy,
    isDropTarget,
    dragProductId,
    moveTargets,
    onAdd,
    onDragOver,
    onDragLeave,
    onDrop,
    onLineDragStart,
    onLineDragEnd,
    onUpdateQuantity,
    onUpdateUnitPrice,
    onMoveLine,
    onDeleteLine,
    onUpdateDiscount,
  }: {
    group: WeeklyOrderStoreGroup;
    groupCount: number;
    editable: boolean;
    isReturn?: boolean;
    canAdd: boolean;
    busy: boolean;
    isDropTarget: boolean;
    dragProductId: number | null;
    moveTargets: string[];
    onAdd: (store: string) => void;
    onDragOver: (event: DragEvent, store: string) => void;
    onDragLeave: (event: DragEvent, store: string) => void;
    onDrop: (event: DragEvent, store: string) => void;
    onLineDragStart: (event: DragEvent, item: WeeklyOrderRow) => void;
    onLineDragEnd: () => void;
    onUpdateQuantity: (item: WeeklyOrderRow, input: HTMLInputElement) => void;
    onUpdateUnitPrice: (item: WeeklyOrderRow, input: HTMLInputElement) => void;
    onMoveLine: (item: WeeklyOrderRow, targetStore: string) => void;
    onDeleteLine: (item: WeeklyOrderRow) => void;
    onUpdateDiscount: (group: WeeklyOrderStoreGroup, input: HTMLInputElement) => void;
  } = $props();
</script>

<section
  class={["shop-order-store", isDropTarget && "is-drop-target"]}
  aria-label={`${isReturn ? "Retours" : "Commandes"} pour ${group.store}`}
  ondragover={(event) => onDragOver(event, group.store)}
  ondragleave={(event) => onDragLeave(event, group.store)}
  ondrop={(event) => onDrop(event, group.store)}
>
  <div class="shop-order-store-head">
    <strong>
      <span class="shop-store" style={`--store:${storeColor(group.store)}`}>{group.store}</span>
    </strong>
    <span>
      {group.items.length} {plural(group.items.length, "article", "articles")} ·
      {formatMoney(group.total, 2)}
      {#if group.discount > 0}
        · remise −{formatMoney(group.discount, 2)}
      {/if}
      {#if group.unpriced > 0}
        · {group.unpriced} sans prix
      {/if}
    </span>
    {#if editable && canAdd}
      <button
        class="btn btn--soft btn--sm shop-order-store-add"
        type="button"
        disabled={busy}
        aria-label={`Ajouter une ligne chez ${group.store}`}
        onclick={() => onAdd(group.store)}
      >
        <Plus size={13} strokeWidth={1.8} aria-hidden="true" />Ajouter
      </button>
    {/if}
  </div>
  <div class="table-wrap shop-table-wrap">
    <table class="shop-table shop-order-table">
      <thead>
        <tr>
          <th scope="col" class="shop-order-drag-col">
            <span class="sr-only">Déplacer</span>
          </th>
          <th scope="col">Produit</th>
          <th scope="col" class="num">Stock</th>
          <th scope="col" class="num">Besoin 7 j</th>
          <th scope="col" class="num">{isReturn ? "À retourner" : "À commander"}</th>
          <th scope="col" class="num">Prix unit.</th>
          <th scope="col" class="num">Total</th>
          <th scope="col"><span class="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody>
        {#each group.items as item (item.lotId ? `${item.product.id}:${item.lotId}` : String(item.product.id))}
          {const priceScale = $derived(
            !isDiscretePackUnit(item.unit)
              ? referencePriceScale(item.unit)
              : { factor: 1, label: item.unit }
          )}
          <tr class={dragProductId === item.product.id ? "is-dragging" : undefined}>
            <td class="shop-order-drag-cell">
              {#if editable && !isReturn && groupCount > 1}
                <button
                  class="shop-order-drag-handle"
                  type="button"
                  tabindex="-1"
                  aria-hidden="true"
                  title="Glisser pour changer d’enseigne"
                  draggable={!busy}
                  disabled={busy}
                  ondragstart={(event) => onLineDragStart(event, item)}
                  ondragend={onLineDragEnd}
                >
                  <GripVertical size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
              {/if}
            </td>
            <td>
              <div class="shop-order-product">
                <strong>{item.product.name}</strong>
                {#if isReturn && item.lotId}
                  <small>Lot #{item.lotId}</small>
                {:else if item.added}
                  <small>Ligne ajoutée</small>
                {/if}
              </div>
            </td>
            <td class="num">
              {formatQuantity(item.stock)} {pluralUnit(item.baseUnit, item.stock)}
            </td>
            <td class="num">
              {formatQuantity(item.usage)} {pluralUnit(item.baseUnit, item.usage)}
            </td>
            <td class="num">
              <span class="shop-order-qty">
                <input
                  type="text"
                  inputmode="decimal"
                  value={item.quantity}
                  aria-label={`Quantité à ${isReturn ? "retourner" : "commander"} pour ${item.product.name} chez ${group.store}`}
                  disabled={!editable || busy}
                  onchange={(event) => onUpdateQuantity(item, event.currentTarget)}
                />
                <small>{pluralUnit(item.unit, item.quantity, item.unitPlural)}</small>
              </span>
            </td>
            <td class="num">
              <span class="shop-order-price">
                <input
                  type="text"
                  inputmode="decimal"
                  value={item.unitPrice === null
                    ? ""
                    : formatAmountInput(
                        priceScale.factor === 1
                          ? item.unitPrice
                          : Math.round(item.unitPrice * priceScale.factor * 1e9) / 1e9
                      )}
                  placeholder="—"
                  aria-label={`Prix unitaire pour ${item.product.name}`}
                  disabled={!editable || isReturn || busy}
                  onchange={(event) => onUpdateUnitPrice(item, event.currentTarget)}
                />
                <small>/ {priceScale.label}</small>
              </span>
            </td>
            <td class="num">
              {#if item.unitPrice === null}
                <span class="shop-cell-muted">—</span>
              {:else}
                <span class="shop-plan-total">
                  {isReturn ? `+${formatMoney(item.cost, 2)}` : formatMoney(item.cost, 2)}
                </span>
              {/if}
            </td>
            <td>
              <div class="shop-order-row-actions">
                {#if editable && !isReturn && moveTargets.length > 0}
                  <select
                    class="shop-order-move"
                    value=""
                    aria-label={`Déplacer ${item.product.name} vers une autre enseigne`}
                    disabled={busy}
                    onchange={(event) => {
                      const picker = event.currentTarget;
                      const targetStore = picker.value;
                      picker.value = "";
                      if (targetStore) onMoveLine(item, targetStore);
                    }}
                  >
                    <option value="">Déplacer…</option>
                    {#each moveTargets as targetStore (targetStore)}
                      <option value={targetStore}>{targetStore}</option>
                    {/each}
                  </select>
                {/if}
                {#if editable}
                  <button
                    class="icon-button icon-button--tiny"
                    type="button"
                    aria-label={`Supprimer ${item.product.name} du bon`}
                    title="Supprimer la ligne"
                    disabled={busy}
                    onclick={() => onDeleteLine(item)}
                  >
                    <Trash size={14} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                {/if}
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="shop-order-store-discount">
    <label class="shop-order-discount-field">
      <span>Remise</span>
      <span class="shop-order-discount-input">
        <input
          type="text"
          inputmode="decimal"
          value={group.discount > 0 ? group.discount : ""}
          placeholder="0,00"
          aria-label={`Remise sur ${group.store}`}
          disabled={!editable || busy}
          onchange={(event) => onUpdateDiscount(group, event.currentTarget)}
        />
        <small>€</small>
      </span>
    </label>
    {#if group.discount > 0}
      <span class="shop-order-discount-note">
        Sous-total {formatMoney(group.subtotal, 2)} ·
        remise −{formatMoney(group.discount, 2)}
      </span>
    {/if}
  </div>
</section>
