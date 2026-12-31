import { addDaysIso, daysInMonth, formatMoney, parseDate, round2 } from "./domain";
import { normalizedSlotItems, rawQuantityForStock } from "./nutrition";
import { convertQuantity } from "./units";
import type {
  MenuMeal,
  MenuPerson,
  MenuSlot,
  MenuSlotItem,
  MenuSlotRef,
  MenuSlotStatus,
  NutritionGoals,
  Recipe,
  RecipeKind,
  ShoppingCategory,
  ShoppingLot,
  ShoppingPlanOverride,
  ShoppingProduct,
  ShoppingState,
  StockEvent,
  StockEventItem,
  StockEventKind,
} from "./types";

export interface StorePrice {
  store: string;
  /** Prix rapporté à l’unité de base du stock (g, ml, pièce…). */
  unitPrice: number;
  /** Prix d’un conditionnement, tel qu’affiché en rayon. */
  packPrice: number;
  brand: string;
  unit: string;
  unitPlural: string;
  netQuantity: number;
  netUnit: string;
  lotId: number;
}

export interface ShoppingStatus {
  key: "rupture" | "missing" | "ok";
  label: string;
}

export interface ShoppingPlanRow {
  product: ShoppingProduct;
  need: number;
  quantity: number;
  store: string | null;
  unitPrice: number | null;
  unit: string;
  included: boolean;
  prices: StorePrice[];
  cost: number;
}

export interface ShoppingPlanSummary {
  rows: ShoppingPlanRow[];
  total: number;
  budget: number;
  remaining: number;
  ratio: number;
  unpriced: number;
  included: number;
}

export interface PlanStoreGroup {
  store: string;
  items: ShoppingPlanRow[];
  total: number;
}

export interface MenuGap {
  product: ShoppingProduct;
  need: number;
  stock: number;
  toBuy: number;
  best: StorePrice | null;
  worst: StorePrice | null;
  cost: number;
  worstCost: number;
}

export interface MenuSummary {
  plannedCount: number;
  doneCount: number;
  skippedCount: number;
  remainingCount: number;
  totalSlots: number;
  totalCost: number;
  missingItems: MenuGap[];
  missingCount: number;
  missingCost: number;
  savings: number;
  unpriced: number;
  usedProducts: number;
}

export interface StockShortage {
  product: ShoppingProduct;
  missing: number;
}

export interface StockConsumptionLine {
  product: ShoppingProduct;
  items: StockEventItem[];
  shortage: number;
}

export interface StockConsumptionPlan {
  lines: StockConsumptionLine[];
  shortages: StockShortage[];
}

export interface MenuConsumptionPlan {
  recipe?: Recipe;
  label: string;
  portions: number;
  lines: StockConsumptionLine[];
  shortages: StockShortage[];
}

export interface StockEventResult {
  ok: boolean;
  error?: string;
  event?: StockEvent;
}

export interface MenuValidationResult {
  ok: boolean;
  error?: string;
  recipe?: Recipe;
  portions?: number;
  events: StockEvent[];
  shortages: StockShortage[];
}

export interface MenuDayValidationResult {
  ok: boolean;
  error?: string;
  validated: number;
  events: StockEvent[];
  shortages: StockShortage[];
}

export interface UndoEventResult {
  ok: boolean;
  error?: string;
  event?: StockEvent;
  restoredLots: number;
  missingLots: number;
}

export interface MenuReopenResult {
  ok: boolean;
  restoredLots: number;
  missingLots: number;
  events: StockEvent[];
}

export interface PurchaseInput {
  productId: number;
  store: string;
  brand?: string;
  unit?: string;
  unitPlural?: string;
  netQuantity?: number;
  netUnit?: string;
  quantity: number;
  unitPrice: number;
  portions?: number | null;
  portionQuantity?: number | null;
  purchaseDate: string;
  expiryDate: string | null;
  label?: string;
  orderId?: number | null;
}

export interface PurchaseOrderReceiptRow {
  productId: number;
  lotId?: number | null;
  store: string | null;
  brand?: string;
  unit?: string;
  unitPlural?: string;
  netQuantity?: number;
  netUnit?: string;
  quantity: number;
  unitPrice: number | null;
}

export interface PurchaseOrderReceiptResult {
  ok: boolean;
  error?: string;
  purchased: number;
  skipped: number;
  events: StockEvent[];
}

export interface MenuStoreGroup {
  store: string;
  items: MenuGap[];
  total: number;
}

export interface MenuPlanCoverage {
  uncoveredItems: number;
  remainingCost: number;
  covered: boolean;
}

export interface ShoppingStats {
  productCount: number;
  stockValue: number;
  ruptureCount: number;
  toBuyCount: number;
}

export interface ShoppingWeekDay {
  index: number;
  iso: string;
  label: string;
  shortDate: string;
}

const quantityFormatter = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 3,
});
const needFormatter = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const weekdayFormatter = new Intl.DateTimeFormat("fr-FR", { weekday: "long" });
const shortDateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
});
const rangeFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
});
const rangeYearFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const storePalette = [
  "#5f8c53",
  "#4b7c9b",
  "#a25e85",
  "#a4713e",
  "#7f6b9e",
  "#c06a55",
  "#2a684a",
  "#7d8b82",
];
const knownStoreColors: Record<string, string> = {
  "E.Leclerc": "#2f5f9f",
  "Carrefour Market": "#c0483c",
  Monoprix: "#7a2c46",
  Biocoop: "#3c7a4d",
};

export const MENU_MEALS: MenuMeal[] = ["breakfast", "lunch", "dinner"];
export const ALL_MENU_MEALS: MenuMeal[] = ["breakfast", "lunch", "snack", "dinner"];
export const STOCK_EPSILON = 1e-9;
export const DEFAULT_MENU_PERSON_ID = "default";
export const MENU_PERSON_COLORS = [
  "#27745a",
  "#a25e85",
  "#4b7c9b",
  "#a4713e",
  "#7f6b9e",
  "#c06a55",
];

export function normalizePersonId(personId?: string | null): string {
  const clean = personId?.trim();
  return clean ? clean : DEFAULT_MENU_PERSON_ID;
}

export function slotPersonId(
  slot: Pick<MenuSlot, "personId"> | Pick<MenuSlotRef, "personId">
): string {
  return normalizePersonId(slot.personId);
}

export function defaultMenuPeople(): MenuPerson[] {
  return [
    {
      id: DEFAULT_MENU_PERSON_ID,
      name: "Moi",
      color: MENU_PERSON_COLORS[0],
      nutritionGoals: null,
    },
  ];
}

export function menuPeopleOf(state: ShoppingState): MenuPerson[] {
  if (state.menuPeople && state.menuPeople.length > 0) {
    return state.menuPeople;
  }
  return [
    {
      id: DEFAULT_MENU_PERSON_ID,
      name: "Moi",
      color: MENU_PERSON_COLORS[0],
      nutritionGoals: state.nutritionGoals ?? null,
    },
  ];
}

export function menuPersonById(
  state: ShoppingState,
  personId?: string | null
): MenuPerson | undefined {
  const target = normalizePersonId(personId);
  return menuPeopleOf(state).find((person) => person.id === target);
}

export function personNutritionGoals(
  state: ShoppingState,
  personId?: string | null
): NutritionGoals | null {
  const target = normalizePersonId(personId);
  const person = menuPersonById(state, target);
  if (person?.nutritionGoals) return person.nutritionGoals;
  if (target === DEFAULT_MENU_PERSON_ID) return state.nutritionGoals ?? null;
  return null;
}

export function nextMenuPersonColor(state: ShoppingState): string {
  const used = new Set(
    menuPeopleOf(state).map((person) => person.color.toLowerCase())
  );
  return (
    MENU_PERSON_COLORS.find((color) => !used.has(color.toLowerCase())) ??
    MENU_PERSON_COLORS[menuPeopleOf(state).length % MENU_PERSON_COLORS.length]
  );
}

export function visibleMenuMeals(state: ShoppingState): MenuMeal[] {
  const hasSnack =
    Boolean(state.showSnacks) ||
    state.menuSlots.some((slot) => slot.meal === "snack");
  return hasSnack ? ALL_MENU_MEALS : MENU_MEALS;
}

export function mealLabelOf(meal: MenuMeal): string {
  switch (meal) {
    case "breakfast":
      return "Matin";
    case "lunch":
      return "Midi";
    case "snack":
      return "Collation";
    case "dinner":
      return "Soir";
  }
}

export function emptyShoppingState(): ShoppingState {
  return {
    defaultOrderAccountId: null,
    products: [],
    lots: [],
    recipes: [],
    menuPeople: defaultMenuPeople(),
    menuSlots: [],
    monthlyBudget: 0,
    planOverrides: [],
    orderOverrides: [],
    orderDiscounts: [],
    orders: [],
    stockEvents: [],
    categoryConfigs: [
      { id: "food", name: "Alimentation", color: "#5f8c53", usedInRecipes: true, usedInMenus: true },
      { id: "hygiene", name: "Hygiène", color: "#4b7c9b", usedInRecipes: false, usedInMenus: false },
      { id: "home", name: "Maison", color: "#a4713e", usedInRecipes: false, usedInMenus: false },
      { id: "chat", name: "Chat", color: "#a25e85", usedInRecipes: false, usedInMenus: false },
    ],
  };
}

export function cloneShoppingState(shopping: ShoppingState): ShoppingState {
  return JSON.parse(JSON.stringify(shopping)) as ShoppingState;
}

export function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

export function productById(state: ShoppingState, id: number): ShoppingProduct | undefined {
  return state.products.find((product) => product.id === id);
}

export function shoppingCategoryConfig(state: ShoppingState, category: string) {
  return state.categoryConfigs?.find((config) => config.id === category);
}

/** Catégorie de produit autorisée dans les recettes (alimentaire). */
export function isRecipeCategory(state: ShoppingState, category: string): boolean {
  return shoppingCategoryConfig(state, category)?.usedInRecipes ?? false;
}

/** Catégorie de produit autorisée dans les menus (recettes planifiées). */
export function isMenuCategory(state: ShoppingState, category: string): boolean {
  return shoppingCategoryConfig(state, category)?.usedInMenus ?? false;
}

/** Compare deux produits par ordre alphabétique français (puis par identifiant). */
export function compareProductsByName(
  left: Pick<ShoppingProduct, "id" | "name">,
  right: Pick<ShoppingProduct, "id" | "name">
): number {
  return left.name.localeCompare(right.name, "fr") || left.id - right.id;
}

/** Produits filterés pour les recettes : catégorie avec usedInRecipes === true. */
export function recipeProducts(state: ShoppingState): ShoppingProduct[] {
  return state.products
    .filter((product) => isRecipeCategory(state, product.category))
    .sort(compareProductsByName);
}

/** Produits filterés pour les menus : catégorie avec usedInMenus === true. */
export function menuProducts(state: ShoppingState): ShoppingProduct[] {
  return state.products
    .filter((product) => isMenuCategory(state, product.category))
    .sort(compareProductsByName);
}

/** Une recette ne peut être planifiée dans un menu que si tous ses produits sont autorisés. */
export function recipeAllowedInMenus(state: ShoppingState, recipe: Recipe): boolean {
  return recipe.ingredients.every((ingredient) => {
    const product = productById(state, ingredient.productId);
    return !product || isMenuCategory(state, product.category);
  });
}

export function menuRecipes(state: ShoppingState): Recipe[] {
  return state.recipes.filter((recipe) => recipeAllowedInMenus(state, recipe));
}

/** Contenance nette d’un conditionnement, avec repli sûr pour les anciens lots. */
export function lotContent(lot: ShoppingLot): number {
  return Number.isFinite(lot.netQuantity) && lot.netQuantity > 0 ? lot.netQuantity : 1;
}

/** Quantité de stock exprimée dans l’unité de base du produit. */
export function lotBaseQuantity(lot: ShoppingLot): number {
  return lot.quantity * lotContent(lot);
}

export function lotBaseUnit(lot: ShoppingLot): string {
  return lot.netUnit?.trim() || lot.unit?.trim() || "unité";
}

/**
 * Unité de base d’un produit : celle de ses lots, à défaut celle de ses
 * ingrédients de recette, à défaut l’unité standard de sa catégorie.
 * Le produit lui-même ne porte plus d’unité.
 */
export function baseUnitOf(state: ShoppingState, productId: number): string {
  const lot = state.lots.find(
    (entry) => entry.productId === productId && entry.netUnit.trim().length > 0
  );
  if (lot) return lot.netUnit.trim();
  for (const recipe of state.recipes) {
    for (const ingredient of recipe.ingredients) {
      if (ingredient.productId === productId && ingredient.unit.trim().length > 0) {
        return ingredient.unit.trim();
      }
    }
  }
  const product = state.products.find((entry) => entry.id === productId);
  return product && isRecipeCategory(state, product.category) ? "g" : "pièce";
}

/** Contenance d’un lot exprimée dans l’unité de base canonique du produit. */
export function lotContentInBase(state: ShoppingState, lot: ShoppingLot): number {
  const raw = lotContent(lot);
  const product = productById(state, lot.productId);
  const target = baseUnitOf(state, lot.productId);
  const converted = convertQuantity(raw, lotBaseUnit(lot), target, product);
  return converted ? converted.value : raw;
}

/** Prix au conditionnement rapporté à l’unité de base canonique du produit. */
export function lotPricePerBaseIn(state: ShoppingState, lot: ShoppingLot): number {
  const content = lotContentInBase(state, lot);
  return content > 0 ? lot.unitPrice / content : lot.unitPrice;
}

/** Prix au conditionnement rapporté à l’unité de base (€/g, €/pc…). */
export function lotPricePerBase(lot: ShoppingLot): number {
  return lot.unitPrice / lotContent(lot);
}

/** Quantité d’un ingrédient / produit direct convertie en quantité crue dans l’unité de base du stock. */
export function quantityInProductBase(
  state: ShoppingState,
  productId: number,
  quantity: number,
  unit: string,
  options?: {
    weightBasis?: "raw" | "cooked" | null;
    yieldFactor?: number | null;
    cookingMethod?: MenuSlotItem["cookingMethod"];
  }
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const product = productById(state, productId);
  const rawQty = rawQuantityForStock(quantity, {
    weightBasis: options?.weightBasis,
    yieldFactor: options?.yieldFactor,
    cookingMethod: options?.cookingMethod,
    product,
  });
  const baseUnit = baseUnitOf(state, productId);
  const converted = convertQuantity(rawQty, unit, baseUnit, product);
  return converted ? converted.value : rawQty;
}

export function slotItems(state: ShoppingState, slot: MenuSlot): MenuSlotItem[] {
  const recipesById = new Map(state.recipes.map((recipe) => [recipe.id, recipe]));
  return normalizedSlotItems(slot, recipesById).filter((item) => {
    if (item.kind === "recipe") {
      return Boolean(item.recipeId && recipesById.has(item.recipeId));
    }
    return Boolean(
      item.productId &&
        productById(state, item.productId) &&
        item.quantity &&
        item.quantity > 0
    );
  });
}

export function slotHasContent(state: ShoppingState, slot: MenuSlot | undefined): boolean {
  return Boolean(slot && slotItems(state, slot).length > 0);
}

export function slotUsesRecipe(slot: MenuSlot, recipeId: number): boolean {
  if (slot.items && slot.items.length > 0) {
    return slot.items.some((item) => item.kind === "recipe" && item.recipeId === recipeId);
  }
  return slot.recipeId === recipeId;
}

export function slotUsesProduct(
  state: ShoppingState,
  slot: MenuSlot,
  productId: number
): boolean {
  return slotItems(state, slot).some((item) => {
    if (item.kind === "product") return item.productId === productId;
    if (item.kind === "recipe" && item.recipeId) {
      const recipe = recipeById(state, item.recipeId);
      return Boolean(recipe?.ingredients.some((ing) => ing.productId === productId));
    }
    return false;
  });
}

export function removeRecipeFromMenus(state: ShoppingState, recipeId: number): void {
  const next: MenuSlot[] = [];
  for (const slot of state.menuSlots) {
    if (slot.items && slot.items.length > 0) {
      const remaining = slot.items.filter(
        (item) => !(item.kind === "recipe" && item.recipeId === recipeId)
      );
      if (remaining.length > 0) {
        slot.items = remaining;
        if (slot.recipeId === recipeId) {
          const firstRecipe = remaining.find((item) => item.kind === "recipe");
          slot.recipeId = firstRecipe?.recipeId ?? 0;
        }
        next.push(slot);
      }
    } else if (slot.recipeId !== recipeId) {
      next.push(slot);
    }
  }
  state.menuSlots = next;
}

export function recipeVersionNumber(recipe: Pick<Recipe, "version">): number {
  return typeof recipe.version === "number" && Number.isInteger(recipe.version) && recipe.version >= 1
    ? recipe.version
    : 1;
}

/** Retourne la version demandée d’une recette (ou la version courante si absente). */
export function resolveRecipeVersion(recipe: Recipe, version?: number | null): Recipe {
  const currentVersion = recipeVersionNumber(recipe);
  if (version == null || version === currentVersion) {
    return recipe;
  }
  const archived = recipe.versions?.find((item) => item.version === version);
  if (!archived) {
    return recipe;
  }
  return {
    id: recipe.id,
    name: archived.name,
    kind: archived.kind,
    servings: archived.servings,
    description: archived.description,
    ingredients: archived.ingredients.map((ing) => ({ ...ing })),
    version: archived.version,
    versions: recipe.versions,
  };
}

function normalizedIngredientKey(ingredient: Recipe["ingredients"][number]): string {
  return JSON.stringify([
    ingredient.productId,
    Number(ingredient.quantity),
    ingredient.unit.trim().toLowerCase(),
    ingredient.cookingMethod ?? null,
    ingredient.weightBasis ?? null,
    ingredient.yieldFactor ?? null,
    ingredient.nutritionId ?? null,
  ]);
}

function recipeContentEquals(
  left: Pick<Recipe, "name" | "kind" | "servings" | "description" | "ingredients">,
  right: Pick<Recipe, "name" | "kind" | "servings" | "description" | "ingredients">
): boolean {
  if (
    left.name.trim() !== right.name.trim() ||
    left.kind !== right.kind ||
    Math.abs(left.servings - right.servings) > 1e-9 ||
    left.description.trim() !== right.description.trim() ||
    left.ingredients.length !== right.ingredients.length
  ) {
    return false;
  }
  const leftKeys = left.ingredients.map(normalizedIngredientKey).sort();
  const rightKeys = right.ingredients.map(normalizedIngredientKey).sort();
  return leftKeys.every((key, index) => key === rightKeys[index]);
}

/**
 * Met à jour une recette en mode versionning append-only :
 * l’état précédent est archivé dans `versions` et `version` est incrémentée.
 * Retourne `true` si une nouvelle version a été créée.
 */
export function commitRecipeUpdate(
  target: Recipe,
  values: Pick<Recipe, "name" | "kind" | "servings" | "description" | "ingredients">,
  createdAt: string = new Date().toISOString()
): boolean {
  if (recipeContentEquals(target, values)) {
    return false;
  }
  const currentVersion = recipeVersionNumber(target);
  const history = Array.isArray(target.versions) ? [...target.versions] : [];
  if (!history.some((item) => item.version === currentVersion)) {
    history.push({
      version: currentVersion,
      createdAt,
      name: target.name,
      kind: target.kind,
      servings: target.servings,
      description: target.description,
      ingredients: target.ingredients.map((ing) => ({ ...ing })),
    });
  }
  target.versions = history;
  target.version = currentVersion + 1;
  target.name = values.name;
  target.kind = values.kind;
  target.servings = values.servings;
  target.description = values.description;
  target.ingredients = values.ingredients.map((ing) => ({ ...ing }));
  return true;
}

export function slotLabel(state: ShoppingState, slot: MenuSlot): string {
  const names: string[] = [];
  for (const item of slotItems(state, slot)) {
    if (item.kind === "recipe" && item.recipeId) {
      const base = recipeById(state, item.recipeId);
      if (!base) continue;
      const recipe =
        slot.status === "done"
          ? resolveRecipeVersion(base, item.recipeVersion ?? slot.recipeVersion)
          : base;
      names.push(recipe.name);
    } else if (item.kind === "product" && item.productId) {
      const product = productById(state, item.productId);
      if (product) names.push(product.name);
    }
  }
  return names.join(" + ") || "Repas";
}

export function slotCost(state: ShoppingState, slot: MenuSlot): number {
  let total = 0;
  for (const item of slotItems(state, slot)) {
    if (item.kind === "recipe" && item.recipeId) {
      const base = recipeById(state, item.recipeId);
      if (!base) continue;
      const recipe =
        slot.status === "done"
          ? resolveRecipeVersion(base, item.recipeVersion ?? slot.recipeVersion)
          : base;
      if (recipe.servings <= 0) continue;
      const portions =
        slot.status === "done"
          ? item.consumedPortions ?? slot.portions ?? item.plannedPortions ?? recipe.servings
          : item.plannedPortions ?? recipe.servings;
      const frozenPerPortion =
        slot.status === "done"
          ? item.frozenCostPerPortion ?? slot.frozenCostPerPortion
          : null;
      const perPortion =
        typeof frozenPerPortion === "number" &&
        Number.isFinite(frozenPerPortion) &&
        frozenPerPortion >= 0
          ? frozenPerPortion
          : recipeCostPerPortion(state, recipe);
      total += perPortion * portions;
    } else if (item.kind === "product" && item.productId && item.quantity && item.unit) {
      if (
        slot.status === "done" &&
        typeof item.frozenCost === "number" &&
        Number.isFinite(item.frozenCost) &&
        item.frozenCost >= 0
      ) {
        total += item.frozenCost;
        continue;
      }
      const best = recommendation(state, item.productId);
      if (!best) continue;
      const qtyInBase = quantityInProductBase(
        state,
        item.productId,
        item.quantity,
        item.unit,
        {
          weightBasis: item.weightBasis,
          yieldFactor: item.yieldFactor,
          cookingMethod: item.cookingMethod,
        }
      );
      total += qtyInBase * best.unitPrice;
    }
  }
  return total;
}

function addSlotDemand(
  state: ShoppingState,
  slot: MenuSlot,
  demand: Map<number, number>,
  overrides?: {
    portions?: number;
    itemPortions?: Record<number, number>;
  }
): void {
  const items = slotItems(state, slot);
  for (const item of items) {
    if (item.kind === "recipe" && item.recipeId) {
      const recipe = recipeById(state, item.recipeId);
      if (!recipe || recipe.servings <= 0) continue;
      const overridePortion = overrides?.itemPortions?.[item.id];
      const wanted =
        overridePortion !== undefined
          ? overridePortion
          : overrides?.portions !== undefined && items.length === 1
            ? overrides.portions
            : item.plannedPortions ?? recipe.servings;
      if (!Number.isFinite(wanted) || wanted <= STOCK_EPSILON) continue;
      const ratio = wanted / recipe.servings;
      for (const ingredient of recipe.ingredients) {
        if (!productById(state, ingredient.productId)) continue;
        const baseQty =
          quantityInProductBase(
            state,
            ingredient.productId,
            ingredient.quantity,
            ingredient.unit,
            {
              weightBasis: ingredient.weightBasis,
              yieldFactor: ingredient.yieldFactor,
              cookingMethod: ingredient.cookingMethod,
            }
          ) * ratio;
        if (baseQty > STOCK_EPSILON) {
          demand.set(
            ingredient.productId,
            (demand.get(ingredient.productId) ?? 0) + baseQty
          );
        }
      }
    } else if (item.kind === "product" && item.productId && item.quantity && item.unit) {
      if (!productById(state, item.productId)) continue;
      const overrideQty = overrides?.itemPortions?.[item.id];
      const qty = overrideQty !== undefined ? overrideQty : item.quantity;
      if (!Number.isFinite(qty) || qty <= STOCK_EPSILON) continue;
      const baseQty = quantityInProductBase(state, item.productId, qty, item.unit, {
        weightBasis: item.weightBasis,
        yieldFactor: item.yieldFactor,
        cookingMethod: item.cookingMethod,
      });
      if (baseQty > STOCK_EPSILON) {
        demand.set(item.productId, (demand.get(item.productId) ?? 0) + baseQty);
      }
    }
  }
}

export function lotById(state: ShoppingState, id: number): ShoppingLot | undefined {
  return state.lots.find((lot) => lot.id === id);
}

export function recipeById(state: ShoppingState, id: number): Recipe | undefined {
  return state.recipes.find((recipe) => recipe.id === id);
}

export function menuSlotFor(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  personId: string = DEFAULT_MENU_PERSON_ID
): MenuSlot | undefined {
  const targetPerson = normalizePersonId(personId);
  return state.menuSlots.find(
    (slot) =>
      slot.weekStart === weekStart &&
      slot.dayIndex === dayIndex &&
      slot.meal === meal &&
      slotPersonId(slot) === targetPerson
  );
}

export function menuSlotStatusLabel(status: MenuSlotStatus): string {
  if (status === "done") return "Fait";
  if (status === "skipped") return "Sauté";
  return "À venir";
}

export function stockEventKindLabel(kind: StockEventKind): string {
  switch (kind) {
    case "purchase":
      return "Achat";
    case "return":
      return "Retour";
    case "menu":
      return "Menu";
    case "consumption":
      return "Consommation";
    case "waste":
      return "Perte";
    case "inventory":
      return "Inventaire";
    case "zero":
      return "Mise à zéro";
    case "reversal":
      return "Annulation";
  }
}

function stockEventById(state: ShoppingState, eventId: number): StockEvent | undefined {
  return state.stockEvents.find((event) => event.id === eventId);
}

function quantitiesEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= STOCK_EPSILON;
}

function cleanQuantity(value: number): number {
  const rounded = Math.round(value * 1e9) / 1e9;
  return Math.abs(rounded) <= STOCK_EPSILON ? 0 : rounded;
}

function menuRefMatches(
  ref: NonNullable<StockEvent["menu"]>,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  personId: string = DEFAULT_MENU_PERSON_ID
): boolean {
  return (
    ref.weekStart === weekStart &&
    ref.dayIndex === dayIndex &&
    ref.meal === meal &&
    slotPersonId(ref) === normalizePersonId(personId)
  );
}

function fefoLots(state: ShoppingState, productId: number): ShoppingLot[] {
  return state.lots
    .filter((lot) => lot.productId === productId && lot.quantity > STOCK_EPSILON)
    .slice()
    .sort((left, right) => {
      const leftExpiry = left.expiryDate ?? "9999-12-31";
      const rightExpiry = right.expiryDate ?? "9999-12-31";
      return (
        leftExpiry.localeCompare(rightExpiry) ||
        left.purchaseDate.localeCompare(right.purchaseDate) ||
        left.id - right.id
      );
    });
}

function applyEventItems(state: ShoppingState, items: StockEventItem[]): number {
  let restored = 0;
  for (const item of items) {
    const lot = lotById(state, item.lotId);
    if (!lot) continue;
    lot.quantity = cleanQuantity(Math.max(0, lot.quantity + item.delta));
    restored += 1;
  }
  return restored;
}

function pushStockEvent(
  state: ShoppingState,
  input: Omit<StockEvent, "id" | "reversed" | "reversesEventId"> & {
    reversesEventId?: number | null;
  }
): StockEvent {
  const event: StockEvent = {
    ...input,
    id: nextId(state.stockEvents),
    reversesEventId: input.reversesEventId ?? null,
    reversed: false,
  };
  state.stockEvents.push(event);
  return event;
}

export function stockOf(state: ShoppingState, productId: number): number {
  return state.lots
    .filter((lot) => lot.productId === productId)
    .reduce((total, lot) => total + lot.quantity * lotContentInBase(state, lot), 0);
}

export function stockValueOf(state: ShoppingState, productId: number): number {
  return state.lots
    .filter((lot) => lot.productId === productId)
    .reduce((total, lot) => total + lot.quantity * lot.unitPrice, 0);
}

export function averageUnitPrice(state: ShoppingState, productId: number): number | null {
  const stock = stockOf(state, productId);
  if (stock <= 0) return null;
  return stockValueOf(state, productId) / stock;
}

function roundedNeed(raw: number): number {
  if (raw <= 1e-9) return 0;
  return Math.ceil(raw * 10 - 1e-9) / 10;
}

/**
 * Ingrédients des repas prévus (statut « À venir ») dont la date tombe dans
 * l’intervalle demandé, proportionnels aux portions planifiées et produits directs.
 */
export function plannedMenuDemand(
  state: ShoppingState,
  startDate: string,
  endDate: string
): Map<number, number> {
  const demand = new Map<number, number>();
  for (const slot of state.menuSlots) {
    if (slot.status !== "planned") continue;
    const date = addDaysIso(slot.weekStart, slot.dayIndex);
    if (date < startDate || date > endDate) continue;
    addSlotDemand(state, slot, demand);
  }
  return demand;
}

export function monthMenuDemand(
  state: ShoppingState,
  month: string
): Map<number, number> {
  const lastDay = String(daysInMonth(month)).padStart(2, "0");
  return plannedMenuDemand(state, `${month}-01`, `${month}-${lastDay}`);
}

/**
 * Jours calendaires couverts par les repas prévus du mois : du premier au
 * dernier jour portant un créneau « À venir » actif, bornes incluses.
 */
export function monthMenuPlanDays(state: ShoppingState, month: string): number {
  const monthStart = `${month}-01`;
  const lastDay = String(daysInMonth(month)).padStart(2, "0");
  const monthEnd = `${month}-${lastDay}`;
  let first: string | null = null;
  let last: string | null = null;
  for (const slot of state.menuSlots) {
    if (slot.status !== "planned") continue;
    if (!slotHasContent(state, slot)) continue;
    const date = addDaysIso(slot.weekStart, slot.dayIndex);
    if (date < monthStart || date > monthEnd) continue;
    if (first === null || date < first) first = date;
    if (last === null || date > last) last = date;
  }
  if (first === null || last === null) return 0;
  const elapsed = parseDate(last).getTime() - parseDate(first).getTime();
  return Math.round(elapsed / 86_400_000) + 1;
}

export function needOf(
  state: ShoppingState,
  product: ShoppingProduct,
  month: string
): number {
  const demand = monthMenuDemand(state, month).get(product.id) ?? 0;
  return roundedNeed(demand - stockOf(state, product.id));
}

export function statusOf(
  state: ShoppingState,
  product: ShoppingProduct,
  month: string
): ShoppingStatus {
  const stock = stockOf(state, product.id);
  if (stock <= 0) return { key: "rupture", label: "Rupture" };
  if (needOf(state, product, month) > 0) return { key: "missing", label: "À acheter" };
  return { key: "ok", label: "Stock suffisant" };
}

export function storePrices(state: ShoppingState, productId: number): StorePrice[] {
  const prices = new Map<string, StorePrice>();
  for (const lot of state.lots) {
    if (lot.productId !== productId) continue;
    const unitPrice = lotPricePerBaseIn(state, lot);
    const current = prices.get(lot.store);
    if (current === undefined || unitPrice < current.unitPrice) {
      prices.set(lot.store, {
        store: lot.store,
        unitPrice,
        packPrice: lot.unitPrice,
        brand: lot.brand ?? "",
        unit: lot.unit,
        unitPlural: lot.unitPlural,
        netQuantity: lotContent(lot),
        netUnit: lotBaseUnit(lot),
        lotId: lot.id,
      });
    }
  }
  return [...prices.values()]
    .sort(
      (left, right) =>
        left.unitPrice - right.unitPrice || left.store.localeCompare(right.store, "fr")
    );
}

export function recommendation(
  state: ShoppingState,
  productId: number
): StorePrice | null {
  return storePrices(state, productId)[0] ?? null;
}

export function planStockConsumption(
  state: ShoppingState,
  demand: ReadonlyMap<number, number>
): StockConsumptionPlan {
  const lines: StockConsumptionLine[] = [];
  const shortages: StockShortage[] = [];
  for (const [productId, rawQuantity] of demand) {
    const product = productById(state, productId);
    if (!product || !Number.isFinite(rawQuantity) || rawQuantity <= STOCK_EPSILON) continue;
    let remaining = rawQuantity;
    const items: StockEventItem[] = [];
    for (const lot of fefoLots(state, productId)) {
      if (remaining <= STOCK_EPSILON) break;
      const content = lotContentInBase(state, lot);
      const available = lot.quantity * content;
      const take = Math.min(remaining, available);
      if (take <= STOCK_EPSILON) continue;
      items.push({ lotId: lot.id, delta: -cleanQuantity(take / content) });
      remaining = cleanQuantity(remaining - take);
    }
    const shortage = remaining > STOCK_EPSILON ? cleanQuantity(remaining) : 0;
    lines.push({ product, items, shortage });
    if (shortage > STOCK_EPSILON) {
      shortages.push({ product, missing: shortage });
    }
  }
  return { lines, shortages };
}

export function formatQuantity(value: number): string {
  return quantityFormatter.format(Number(value) || 0);
}

export function formatNeed(value: number): string {
  return needFormatter.format(Number(value) || 0);
}

export function pluralizeUnitName(unit: string): string {
  const clean = unit.trim();
  if (!clean) return "";
  if (/(s|x|z)$/i.test(clean)) return clean;
  if (!/[aeiouyàâäéèêëîïôöùûü]/i.test(clean)) return clean;
  return `${clean}s`;
}

export function pluralUnit(unit: string, quantity: number, unitPlural?: string): string {
  const clean = unit.trim() || "unité";
  const plural = (unitPlural ?? "").trim() || pluralizeUnitName(clean);
  return quantity > 1 ? plural : clean;
}

export function quantityLabel(
  unit: string,
  quantity: number,
  unitPlural?: string
): string {
  return `${formatQuantity(quantity)} ${pluralUnit(unit, quantity, unitPlural)}`;
}

/** Contenu d’un conditionnement, omis quand il recopie l’unité historique. */
export function packagingContentLabel(
  netQuantity: number,
  netUnit: string,
  unit?: string
): string {
  const cleanUnit = (unit ?? "").trim().toLowerCase();
  const cleanNetUnit = netUnit.trim();
  if (
    cleanUnit &&
    cleanUnit === cleanNetUnit.toLowerCase() &&
    Math.abs(netQuantity - 1) <= STOCK_EPSILON
  ) {
    return "";
  }
  return `${formatQuantity(netQuantity)} ${cleanNetUnit}`.trim();
}

export function lotPackLabel(lot: ShoppingLot): string {
  const content = packagingContentLabel(lotContent(lot), lotBaseUnit(lot), lot.unit);
  return content ? `${lot.unit} de ${content}` : lot.unit;
}

/** Indique si le lot porte un conditionnement distinct de son unité de mesure (ex. paquet de 500 g). */
export function lotHasDistinctPack(lot: ShoppingLot): boolean {
  return packagingContentLabel(lotContent(lot), lotBaseUnit(lot), lot.unit).length > 0;
}

/** Quantité correspondant à une portion dans l’unité de base du lot (`netUnit`), si renseignée. */
export function lotPortionQuantity(lot: ShoppingLot): number | null {
  return typeof lot.portionQuantity === "number" &&
    Number.isFinite(lot.portionQuantity) &&
    lot.portionQuantity > 0
    ? lot.portionQuantity
    : null;
}

/** Nombre de portions restantes dans ce lot selon son stock actuel. */
export function lotRemainingPortions(lot: ShoppingLot): number | null {
  const portionQty = lotPortionQuantity(lot);
  if (portionQty === null) return null;
  return cleanQuantity(lotBaseQuantity(lot) / portionQty);
}

/** Prix d’une portion de ce lot, si le nombre de portions a été renseigné. */
export function lotPortionPrice(lot: ShoppingLot): number | null {
  const portionQty = lotPortionQuantity(lot);
  if (portionQty === null) return null;
  return lotPricePerBase(lot) * portionQty;
}

/** Quantité d’une portion convertie dans l’unité de base du produit, issue du premier lot actif renseigné. */
export function productPortionInBase(
  state: ShoppingState,
  productId: number
): number | null {
  const activeWithPortion = fefoLots(state, productId).find(
    (lot) => lotPortionQuantity(lot) !== null
  );
  const fallback =
    activeWithPortion ??
    state.lots
      .filter((lot) => lot.productId === productId && lotPortionQuantity(lot) !== null)
      .slice()
      .sort(
        (left, right) =>
          right.purchaseDate.localeCompare(left.purchaseDate) || right.id - left.id
      )[0];
  if (!fallback) return null;
  const portionQty = lotPortionQuantity(fallback)!;
  const product = productById(state, productId);
  const targetUnit = baseUnitOf(state, productId);
  const converted = convertQuantity(portionQty, lotBaseUnit(fallback), targetUnit, product);
  const raw = converted && converted.value > 0 ? converted.value : portionQty;
  return cleanQuantity(raw);
}

export function packQuantityLabel(
  quantity: number,
  unit: string,
  unitPlural: string,
  netQuantity: number,
  netUnit: string
): string {
  const base = quantityLabel(unit, quantity, unitPlural);
  const content = packagingContentLabel(netQuantity, netUnit, unit);
  return content ? `${base} de ${content}` : base;
}

export interface ReferencePriceScale {
  /** Nombre d’unités contenues dans 1 unité de prix de référence (ex. 1000 pour g -> kg). */
  factor: number;
  /** Unité de référence affichée après « € / » (ex. « kg », « L », « unité »). */
  label: string;
  /** Libellé lisible du champ de prix. */
  fieldLabel: string;
}

const priceScales: Record<string, ReferencePriceScale> = {
  mg: { factor: 1_000_000, label: "kg", fieldLabel: "Prix au kilo" },
  g: { factor: 1000, label: "kg", fieldLabel: "Prix au kilo" },
  kg: { factor: 1, label: "kg", fieldLabel: "Prix au kilo" },
  ml: { factor: 1000, label: "L", fieldLabel: "Prix au litre" },
  cl: { factor: 100, label: "L", fieldLabel: "Prix au litre" },
  dl: { factor: 10, label: "L", fieldLabel: "Prix au litre" },
  l: { factor: 1, label: "L", fieldLabel: "Prix au litre" },
  pièce: { factor: 1, label: "unité", fieldLabel: "Prix à l’unité" },
  piece: { factor: 1, label: "unité", fieldLabel: "Prix à l’unité" },
  unité: { factor: 1, label: "unité", fieldLabel: "Prix à l’unité" },
  unite: { factor: 1, label: "unité", fieldLabel: "Prix à l’unité" },
};

/** Retourne l’échelle de prix de référence (€/kg, €/L ou €/unité) pour une unité donnée. */
export function referencePriceScale(unit: string): ReferencePriceScale {
  const clean = unit.trim();
  return (
    priceScales[clean.toLowerCase()] ?? {
      factor: 1,
      label: clean || "unité",
      fieldLabel: "Prix à l’unité",
    }
  );
}

/** Affiche un prix normalisé dans une unité lisible (€/kg, €/L, €/unité). */
export function basePriceLabel(pricePerBase: number, baseUnit: string): string {
  const scale = referencePriceScale(baseUnit);
  return `${formatMoney(pricePerBase * scale.factor, 2)} / ${scale.label}`;
}

export function coverageLabel(
  state: ShoppingState,
  product: ShoppingProduct,
  month: string
): string {
  const demand = monthMenuDemand(state, month).get(product.id) ?? 0;
  if (demand <= 0) return "—";
  const stock = stockOf(state, product.id);
  if (stock <= 0) return "0 jour";
  const planDays = monthMenuPlanDays(state, month);
  if (planDays <= 0) return "—";
  const days = (stock * planDays) / demand;
  if (days >= 90) {
    return `≈ ${formatQuantity(Math.round((days / 30) * 10) / 10)} mois`;
  }
  const rounded = days >= 10 ? Math.round(days) : Math.round(days * 10) / 10;
  return `≈ ${formatQuantity(rounded)} jour${rounded > 1 ? "s" : ""}`;
}

function overrideFor(
  state: ShoppingState,
  month: string,
  productId: number
): ShoppingPlanOverride | undefined {
  return state.planOverrides.find(
    (override) => override.month === month && override.productId === productId
  );
}

export function getPlanRows(state: ShoppingState, month: string): ShoppingPlanRow[] {
  const rows: ShoppingPlanRow[] = [];
  for (const product of state.products) {
    const need = needOf(state, product, month);
    if (need <= 0) continue;
    const prices = storePrices(state, product.id);
    const override = overrideFor(state, month, product.id);
    const selectedPrice =
      (override?.store
        ? prices.find((entry) => entry.store === override.store)
        : undefined) ?? prices[0];
    const quantity =
      override?.quantity !== null && override?.quantity !== undefined
        ? Math.max(0, override.quantity)
        : need;
    const included = override?.included ?? true;
    const unitPrice = selectedPrice ? selectedPrice.unitPrice : null;
    const store = selectedPrice ? selectedPrice.store : null;
    rows.push({
      product,
      need,
      quantity,
      store,
      unitPrice,
      unit: baseUnitOf(state, product.id),
      included,
      prices,
      cost: included && unitPrice !== null ? round2(quantity * unitPrice) : 0,
    });
  }
  return rows.sort((left, right) => compareProductsByName(left.product, right.product));
}

export function getPlanSummary(state: ShoppingState, month: string): ShoppingPlanSummary {
  const rows = getPlanRows(state, month);
  const total = round2(rows.reduce((sum, row) => sum + row.cost, 0));
  const budget = state.monthlyBudget;
  const included = rows.filter((row) => row.included).length;
  return {
    rows,
    total,
    budget,
    remaining: round2(budget - total),
    ratio: budget > 0 ? (total / budget) * 100 : total > 0 ? 100 : 0,
    unpriced: rows.filter((row) => row.included && row.unitPrice === null).length,
    included,
  };
}

export function groupPlanRowsByStore(rows: ShoppingPlanRow[]): PlanStoreGroup[] {
  const groups = new Map<string, ShoppingPlanRow[]>();
  for (const row of rows) {
    if (!row.included || row.unitPrice === null || row.quantity <= 0 || !row.store) {
      continue;
    }
    const items = groups.get(row.store) ?? [];
    items.push(row);
    groups.set(row.store, items);
  }
  return [...groups.entries()]
    .map(([store, items]) => ({
      store,
      items: items
        .slice()
        .sort(
          (left, right) =>
            right.cost - left.cost ||
            left.product.name.localeCompare(right.product.name, "fr")
        ),
      total: round2(items.reduce((sum, item) => sum + item.cost, 0)),
    }))
    .sort((left, right) => right.total - left.total || left.store.localeCompare(right.store, "fr"));
}

export function recipeCost(state: ShoppingState, recipe: Recipe): number {
  return recipe.ingredients.reduce((total, ingredient) => {
    const best = recommendation(state, ingredient.productId);
    if (!best) return total;
    const qtyInBase = quantityInProductBase(
      state,
      ingredient.productId,
      ingredient.quantity,
      ingredient.unit,
      {
        weightBasis: ingredient.weightBasis,
        yieldFactor: ingredient.yieldFactor,
        cookingMethod: ingredient.cookingMethod,
      }
    );
    return total + qtyInBase * best.unitPrice;
  }, 0);
}

export function recipeCostPerPortion(state: ShoppingState, recipe: Recipe): number {
  if (!recipe.servings || recipe.servings <= 0) return 0;
  return recipeCost(state, recipe) / recipe.servings;
}

export function recipeUsageCount(
  state: ShoppingState,
  recipeId: number,
  weekStart: string,
  personId?: string
): number {
  const targetPerson = personId !== undefined ? normalizePersonId(personId) : null;
  return state.menuSlots.filter(
    (slot) =>
      slot.weekStart === weekStart &&
      (targetPerson === null || slotPersonId(slot) === targetPerson) &&
      slotUsesRecipe(slot, recipeId)
  ).length;
}

export function menuDemand(
  state: ShoppingState,
  weekStart: string,
  personId?: string
): Map<number, number> {
  const targetPerson = personId !== undefined ? normalizePersonId(personId) : null;
  const demand = new Map<number, number>();
  for (const slot of state.menuSlots) {
    if (slot.weekStart !== weekStart || slot.status !== "planned") continue;
    if (targetPerson !== null && slotPersonId(slot) !== targetPerson) continue;
    addSlotDemand(state, slot, demand);
  }
  return demand;
}

export function planMenuConsumption(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  portionsOrItems?: number | Record<number, number>,
  personId: string = DEFAULT_MENU_PERSON_ID
): MenuConsumptionPlan | null {
  const slot = menuSlotFor(state, weekStart, dayIndex, meal, personId);
  if (!slot || slot.status !== "planned") return null;
  const items = slotItems(state, slot);
  if (items.length === 0) return null;

  const isNumeric = typeof portionsOrItems === "number";
  const singleRecipe =
    items.length === 1 && items[0].kind === "recipe" && items[0].recipeId
      ? recipeById(state, items[0].recipeId)
      : undefined;

  if (isNumeric && singleRecipe) {
    const wanted = portionsOrItems;
    if (
      !Number.isFinite(wanted) ||
      wanted <= STOCK_EPSILON ||
      wanted > singleRecipe.servings + STOCK_EPSILON
    ) {
      return null;
    }
  }

  const demand = new Map<number, number>();
  addSlotDemand(
    state,
    slot,
    demand,
    isNumeric
      ? { portions: portionsOrItems }
      : portionsOrItems
        ? { itemPortions: portionsOrItems }
        : undefined
  );
  const plan = planStockConsumption(state, demand);
  const totalPortions = isNumeric
    ? portionsOrItems
    : items.reduce((sum, item) => {
        if (item.kind === "recipe") {
          const override = !isNumeric && portionsOrItems ? portionsOrItems[item.id] : undefined;
          const recipe = item.recipeId ? recipeById(state, item.recipeId) : undefined;
          return sum + (override ?? item.plannedPortions ?? recipe?.servings ?? 1);
        }
        return sum + 1;
      }, 0);

  return {
    recipe: singleRecipe,
    label: slotLabel(state, slot),
    portions: totalPortions,
    lines: plan.lines,
    shortages: plan.shortages,
  };
}

export function planMenuDayConsumption(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  personId?: string
): StockConsumptionPlan {
  const targetPerson = personId !== undefined ? normalizePersonId(personId) : null;
  const demand = new Map<number, number>();
  for (const slot of state.menuSlots) {
    if (slot.weekStart !== weekStart || slot.dayIndex !== dayIndex || slot.status !== "planned") {
      continue;
    }
    if (targetPerson !== null && slotPersonId(slot) !== targetPerson) continue;
    addSlotDemand(state, slot, demand);
  }
  return planStockConsumption(state, demand);
}

export function getMenuGaps(state: ShoppingState, weekStart: string): MenuGap[] {
  const gaps: MenuGap[] = [];
  for (const [productId, need] of menuDemand(state, weekStart)) {
    const product = productById(state, productId);
    if (!product) continue;
    const stock = stockOf(state, productId);
    const difference = need - stock;
    if (difference <= 1e-9) continue;
    const toBuy = Math.max(1, Math.ceil(difference - 1e-9));
    const prices = storePrices(state, productId);
    const best = prices[0] ?? null;
    const worst = prices[prices.length - 1] ?? null;
    gaps.push({
      product,
      need,
      stock,
      toBuy,
      best,
      worst,
      cost: best ? round2(toBuy * best.unitPrice) : 0,
      worstCost: worst ? round2(toBuy * worst.unitPrice) : 0,
    });
  }
  return gaps.sort(
    (left, right) =>
      right.cost - left.cost ||
      left.product.name.localeCompare(right.product.name, "fr")
  );
}

export function getMenuSummary(
  state: ShoppingState,
  weekStart: string,
  personId?: string
): MenuSummary {
  const targetPerson = personId !== undefined ? normalizePersonId(personId) : null;
  const demand = menuDemand(state, weekStart, personId);
  // Les manques sont toujours évalués sur l’ensemble des menus face au stock commun.
  const missingItems = getMenuGaps(state, weekStart);
  const weekSlots = state.menuSlots.filter(
    (slot) =>
      slot.weekStart === weekStart &&
      (targetPerson === null || slotPersonId(slot) === targetPerson) &&
      slotHasContent(state, slot)
  );
  const plannedCount = weekSlots.length;
  const doneCount = weekSlots.filter((slot) => slot.status === "done").length;
  const skippedCount = weekSlots.filter((slot) => slot.status === "skipped").length;
  const remainingCount = weekSlots.filter((slot) => slot.status === "planned").length;
  let totalCost = 0;
  for (const [productId, need] of demand) {
    const best = recommendation(state, productId);
    if (best) totalCost += need * best.unitPrice;
  }
  const missingCost = missingItems.reduce((sum, item) => sum + item.cost, 0);
  const savings = missingItems.reduce(
    (sum, item) => sum + Math.max(0, item.worstCost - item.cost),
    0
  );
  const personFactor = targetPerson === null ? menuPeopleOf(state).length : 1;
  return {
    plannedCount,
    doneCount,
    skippedCount,
    remainingCount,
    totalSlots: visibleMenuMeals(state).length * 7 * personFactor,
    totalCost: round2(totalCost),
    missingItems,
    missingCount: missingItems.length,
    missingCost: round2(missingCost),
    savings: round2(savings),
    unpriced: missingItems.filter((item) => !item.best).length,
    usedProducts: demand.size,
  };
}

function shortageDetail(state: ShoppingState, shortages: StockShortage[]): string {
  const totals = new Map<number, StockShortage>();
  for (const shortage of shortages) {
    const current = totals.get(shortage.product.id);
    if (current) current.missing += shortage.missing;
    else totals.set(shortage.product.id, { ...shortage });
  }
  return [...totals.values()]
    .map(
      (shortage) =>
        `${quantityLabel(baseUnitOf(state, shortage.product.id), shortage.missing)} de ${shortage.product.name}`
    )
    .join(", ");
}

function createMenuEvent(
  state: ShoppingState,
  label: string,
  productId: number,
  items: StockEventItem[],
  menu: NonNullable<StockEvent["menu"]>,
  date: string
): StockEvent {
  return pushStockEvent(state, {
    date,
    kind: "menu",
    label,
    productId,
    items,
    menu,
    orderId: null,
  });
}

export function validateMenuSlot(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  options: {
    date: string;
    portions?: number;
    itemPortions?: Record<number, number>;
    allowMissing?: boolean;
    personId?: string;
  }
): MenuValidationResult {
  const personId = normalizePersonId(options.personId);
  const slot = menuSlotFor(state, weekStart, dayIndex, meal, personId);
  if (!slot) {
    return { ok: false, error: "Aucun repas n’est planifié sur ce créneau.", events: [], shortages: [] };
  }
  if (slot.status === "done") {
    return { ok: false, error: "Ce repas est déjà validé.", events: [], shortages: [] };
  }
  if (slot.status === "skipped") {
    return { ok: false, error: "Ce repas est marqué comme sauté.", events: [], shortages: [] };
  }
  if (!options.date) {
    return { ok: false, error: "La date du repas est obligatoire.", events: [], shortages: [] };
  }
  const items = slotItems(state, slot);
  if (items.length === 0) {
    return { ok: false, error: "La recette de ce repas est introuvable.", events: [], shortages: [] };
  }

  const singleRecipe =
    items.length === 1 && items[0].kind === "recipe" && items[0].recipeId
      ? recipeById(state, items[0].recipeId)
      : undefined;

  if (options.portions !== undefined && singleRecipe) {
    const wanted = options.portions;
    if (
      !Number.isFinite(wanted) ||
      wanted <= STOCK_EPSILON ||
      wanted > singleRecipe.servings + STOCK_EPSILON
    ) {
      return {
        ok: false,
        error: `Le nombre de portions doit être compris entre 0 et ${formatQuantity(singleRecipe.servings)}.`,
        recipe: singleRecipe,
        portions: wanted,
        events: [],
        shortages: [],
      };
    }
  }

  const plan = planMenuConsumption(
    state,
    weekStart,
    dayIndex,
    meal,
    options.itemPortions ?? options.portions,
    personId
  );
  if (!plan) {
    return { ok: false, error: "Impossible de calculer les ingrédients de ce repas.", events: [], shortages: [] };
  }
  if (plan.shortages.length > 0 && !options.allowMissing) {
    return {
      ok: false,
      error: `Stock insuffisant : ${shortageDetail(state, plan.shortages)}.`,
      recipe: singleRecipe,
      portions: plan.portions,
      events: [],
      shortages: plan.shortages,
    };
  }
  const menu: MenuSlotRef = { weekStart, dayIndex, meal, personId };
  const label = slotLabel(state, slot);
  const events: StockEvent[] = [];
  for (const line of plan.lines) {
    if (line.items.length === 0) continue;
    applyEventItems(state, line.items);
    events.push(createMenuEvent(state, label, line.product.id, line.items, menu, options.date));
  }
  slot.status = "done";
  slot.consumedAt = options.date;
  if (slot.items && slot.items.length > 0) {
    for (const item of slot.items) {
      if (item.kind === "recipe") {
        const recipe = item.recipeId ? recipeById(state, item.recipeId) : undefined;
        item.consumedPortions =
          options.itemPortions?.[item.id] ??
          (slot.items.length === 1 && options.portions !== undefined ? options.portions : undefined) ??
          item.plannedPortions ??
          recipe?.servings ??
          1;
        if (recipe) {
          item.recipeVersion = recipeVersionNumber(recipe);
          item.frozenCostPerPortion = recipeCostPerPortion(state, recipe);
        }
        item.frozenCost = null;
      } else if (item.kind === "product") {
        if (options.itemPortions?.[item.id] !== undefined) {
          item.quantity = options.itemPortions[item.id];
        }
        item.recipeVersion = null;
        item.frozenCostPerPortion = null;
        if (item.productId && item.quantity && item.unit) {
          const best = recommendation(state, item.productId);
          if (best) {
            const qtyInBase = quantityInProductBase(
              state,
              item.productId,
              item.quantity,
              item.unit,
              {
                weightBasis: item.weightBasis,
                yieldFactor: item.yieldFactor,
                cookingMethod: item.cookingMethod,
              }
            );
            item.frozenCost = qtyInBase * best.unitPrice;
          } else {
            item.frozenCost = 0;
          }
        }
      }
    }
    slot.portions = singleRecipe ? plan.portions : null;
    slot.recipeVersion = singleRecipe ? recipeVersionNumber(singleRecipe) : null;
    slot.frozenCostPerPortion = singleRecipe ? recipeCostPerPortion(state, singleRecipe) : null;
  } else {
    slot.portions = plan.portions;
    slot.recipeVersion = singleRecipe ? recipeVersionNumber(singleRecipe) : null;
    slot.frozenCostPerPortion = singleRecipe ? recipeCostPerPortion(state, singleRecipe) : null;
  }
  return {
    ok: true,
    recipe: singleRecipe,
    portions: plan.portions,
    events,
    shortages: plan.shortages,
  };
}

export function validateMenuDay(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  options: { date: string; allowMissing?: boolean; personId?: string }
): MenuDayValidationResult {
  const targetPerson =
    options.personId !== undefined ? normalizePersonId(options.personId) : null;
  const slots = state.menuSlots.filter(
    (slot) =>
      slot.weekStart === weekStart &&
      slot.dayIndex === dayIndex &&
      (targetPerson === null || slotPersonId(slot) === targetPerson) &&
      slot.status === "planned" &&
      slotHasContent(state, slot)
  );
  if (slots.length === 0) {
    return { ok: true, validated: 0, events: [], shortages: [] };
  }
  const combined = planMenuDayConsumption(state, weekStart, dayIndex, options.personId);
  if (combined.shortages.length > 0 && !options.allowMissing) {
    return {
      ok: false,
      error: `Stock insuffisant : ${shortageDetail(state, combined.shortages)}.`,
      validated: 0,
      events: [],
      shortages: combined.shortages,
    };
  }
  const events: StockEvent[] = [];
  const shortages: StockShortage[] = [];
  let validated = 0;
  for (const slot of slots) {
    const result = validateMenuSlot(state, weekStart, dayIndex, slot.meal, {
      date: options.date,
      allowMissing: true,
      personId: slotPersonId(slot),
    });
    if (result.ok) {
      validated += 1;
      events.push(...result.events);
      shortages.push(...result.shortages);
    }
  }
  return { ok: true, validated, events, shortages };
}

export function skipMenuSlot(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  personId: string = DEFAULT_MENU_PERSON_ID
): boolean {
  const slot = menuSlotFor(state, weekStart, dayIndex, meal, personId);
  if (!slot || slot.status !== "planned") return false;
  slot.status = "skipped";
  slot.consumedAt = null;
  slot.portions = null;
  slot.recipeVersion = null;
  slot.frozenCostPerPortion = null;
  if (slot.items) {
    for (const item of slot.items) {
      item.consumedPortions = null;
      item.recipeVersion = null;
      item.frozenCostPerPortion = null;
      item.frozenCost = null;
    }
  }
  return true;
}

export function reopenMenuSlot(
  state: ShoppingState,
  weekStart: string,
  dayIndex: number,
  meal: MenuMeal,
  options: { date: string; personId?: string }
): MenuReopenResult {
  const personId = normalizePersonId(options.personId);
  const slot = menuSlotFor(state, weekStart, dayIndex, meal, personId);
  if (!slot) {
    return { ok: false, restoredLots: 0, missingLots: 0, events: [] };
  }
  if (slot.status === "planned") {
    return { ok: false, restoredLots: 0, missingLots: 0, events: [] };
  }
  const events: StockEvent[] = [];
  let restoredLots = 0;
  let missingLots = 0;
  if (slot.status === "done") {
    const originals = state.stockEvents.filter(
      (event) =>
        event.kind === "menu" &&
        !event.reversed &&
        event.menu !== null &&
        menuRefMatches(event.menu, weekStart, dayIndex, meal, personId)
    );
    for (const original of originals) {
      const inverseItems = original.items.map((item) => ({
        lotId: item.lotId,
        delta: -item.delta,
      }));
      missingLots += inverseItems.filter((item) => !lotById(state, item.lotId)).length;
      restoredLots += applyEventItems(state, inverseItems);
      original.reversed = true;
      events.push(
        pushStockEvent(state, {
          date: options.date,
          kind: "reversal",
          label: "Annulation",
          productId: original.productId,
          items: inverseItems,
          menu: null,
          orderId: null,
          reversesEventId: original.id,
        })
      );
    }
  }
  slot.status = "planned";
  slot.consumedAt = null;
  slot.portions = null;
  slot.recipeVersion = null;
  slot.frozenCostPerPortion = null;
  if (slot.items) {
    for (const item of slot.items) {
      item.consumedPortions = null;
      item.recipeVersion = null;
      item.frozenCostPerPortion = null;
      item.frozenCost = null;
    }
  }
  return { ok: true, restoredLots, missingLots, events };
}

export function getMenuCoverage(
  state: ShoppingState,
  weekStart: string,
  month: string
): MenuPlanCoverage {
  const planned = new Map(
    getPlanRows(state, month)
      .filter((row) => row.included)
      .map((row) => [row.product.id, row.quantity])
  );
  let uncoveredItems = 0;
  let remainingCost = 0;
  for (const item of getMenuGaps(state, weekStart)) {
    const plannedQuantity = planned.get(item.product.id) ?? 0;
    const remaining = Math.max(0, item.toBuy - plannedQuantity);
    if (remaining > 1e-9) {
      uncoveredItems += 1;
      remainingCost += remaining * (item.best?.unitPrice ?? 0);
    }
  }
  return {
    uncoveredItems,
    remainingCost: round2(remainingCost),
    covered: uncoveredItems === 0,
  };
}

export function groupMenuGapsByStore(items: MenuGap[]): MenuStoreGroup[] {
  const groups = new Map<string, MenuGap[]>();
  for (const item of items) {
    if (!item.best) continue;
    const group = groups.get(item.best.store) ?? [];
    group.push(item);
    groups.set(item.best.store, group);
  }
  return [...groups.entries()]
    .map(([store, group]) => ({
      store,
      items: group
        .slice()
        .sort(
          (left, right) =>
            right.cost - left.cost ||
            left.product.name.localeCompare(right.product.name, "fr")
        ),
      total: round2(group.reduce((sum, item) => sum + item.cost, 0)),
    }))
    .sort((left, right) => right.total - left.total || left.store.localeCompare(right.store, "fr"));
}

export function assignedSlotCount(
  state: ShoppingState,
  weekStart: string,
  personId?: string
): number {
  const targetPerson = personId !== undefined ? normalizePersonId(personId) : null;
  return state.menuSlots.filter(
    (slot) =>
      slot.weekStart === weekStart &&
      (targetPerson === null || slotPersonId(slot) === targetPerson) &&
      slotHasContent(state, slot)
  ).length;
}

/**
 * Copie les repas actifs d’une semaine d’une personne vers une autre, sans
 * toucher aux créneaux déjà validés (« Fait ») de la personne cible.
 */
export function copyMenuWeekToPerson(
  state: ShoppingState,
  weekStart: string,
  fromPersonId: string,
  toPersonId: string
): number {
  const sourceId = normalizePersonId(fromPersonId);
  const targetId = normalizePersonId(toPersonId);
  if (sourceId === targetId) return 0;

  const sourceSlots = state.menuSlots.filter(
    (slot) =>
      slot.weekStart === weekStart &&
      slotPersonId(slot) === sourceId &&
      slot.status !== "skipped" &&
      slotHasContent(state, slot)
  );
  let copied = 0;
  for (const source of sourceSlots) {
    const existing = menuSlotFor(state, weekStart, source.dayIndex, source.meal, targetId);
    if (existing && existing.status === "done") continue;

    const normalizedItems = slotItems(state, source).map((item, idx) => ({
      ...item,
      id: idx + 1,
      consumedPortions: null,
    }));
    const firstRecipe = normalizedItems.find((item) => item.kind === "recipe");
    if (existing) {
      existing.personId = targetId;
      existing.recipeId = firstRecipe?.recipeId ?? 0;
      existing.plannedPortions = firstRecipe?.plannedPortions ?? null;
      existing.items = normalizedItems;
      existing.status = "planned";
      existing.consumedAt = null;
      existing.portions = null;
    } else {
      state.menuSlots.push({
        weekStart,
        dayIndex: source.dayIndex,
        meal: source.meal,
        personId: targetId,
        recipeId: firstRecipe?.recipeId ?? 0,
        plannedPortions: firstRecipe?.plannedPortions ?? null,
        items: normalizedItems,
        status: "planned",
        consumedAt: null,
        portions: null,
      });
    }
    copied += 1;
  }
  return copied;
}

export function shoppingStats(state: ShoppingState, month: string): ShoppingStats {
  let stockValue = 0;
  let ruptureCount = 0;
  let toBuyCount = 0;
  for (const product of state.products) {
    const stock = stockOf(state, product.id);
    stockValue += stockValueOf(state, product.id);
    if (stock <= 0) ruptureCount += 1;
    if (needOf(state, product, month) > 0) toBuyCount += 1;
  }
  return {
    productCount: state.products.length,
    stockValue: round2(stockValue),
    ruptureCount,
    toBuyCount,
  };
}

export function weekStartOf(isoDate: string): string {
  const date = parseDate(isoDate);
  const day = date.getDay();
  const offset = day === 0 ? 6 : day - 1;
  return addDaysIso(isoDate, -offset);
}

export function weekShift(weekStart: string, weeks: number): string {
  return addDaysIso(weekStart, weeks * 7);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function weekDaysFor(weekStart: string): ShoppingWeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDaysIso(weekStart, index);
    return {
      index,
      iso,
      label: capitalize(weekdayFormatter.format(parseDate(iso))),
      shortDate: shortDateFormatter.format(parseDate(iso)),
    };
  });
}

export function weekRangeLabel(weekStart: string): string {
  const start = parseDate(weekStart);
  const end = parseDate(addDaysIso(weekStart, 6));
  if (start.getFullYear() === end.getFullYear()) {
    return `${rangeFormatter.format(start)} – ${rangeFormatter.format(end)}`;
  }
  return `${rangeYearFormatter.format(start)} – ${rangeYearFormatter.format(end)}`;
}

export function shoppingCategoryLabel(state: ShoppingState, category: ShoppingCategory): string {
  const config = shoppingCategoryConfig(state, category);
  if (config) return config.name;
  // Rétrocompatibilité avec les anciennes catégories
  if (category === "food") return "Alimentation";
  if (category === "hygiene") return "Hygiène";
  if (category === "home") return "Maison";
  if (category === "chat") return "Chat";
  return category;
}

export function shoppingCategoryColor(state: ShoppingState, category: ShoppingCategory): string {
  const config = shoppingCategoryConfig(state, category);
  if (config) return config.color;
  const knownColors: Record<string, string> = {
    food: "#5f8c53",
    hygiene: "#4b7c9b",
    home: "#a4713e",
    chat: "#a25e85",
  };
  return knownColors[category] ?? "#888";
}

export function recipeKindLabel(kind: RecipeKind): string {
  return kind === "plat" ? "Plat" : "Dessert";
}

export function storeColor(store: string): string {
  const known = knownStoreColors[store];
  if (known) return known;
  const hash = [...store].reduce((total, character) => total + character.charCodeAt(0), 0);
  return storePalette[hash % storePalette.length];
}

export function purchaseStock(state: ShoppingState, input: PurchaseInput): StockEventResult {
  const product = productById(state, input.productId);
  if (!product) return { ok: false, error: "Le produit de l’achat est introuvable." };
  if (!input.store.trim()) return { ok: false, error: "L’enseigne de l’achat est obligatoire." };
  if (!Number.isFinite(input.quantity) || input.quantity <= STOCK_EPSILON) {
    return { ok: false, error: "La quantité achetée doit être positive." };
  }
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) {
    return { ok: false, error: "Le prix unitaire doit être positif." };
  }
  if (!input.purchaseDate) return { ok: false, error: "La date d’achat est obligatoire." };
  const unit = input.unit?.trim() || baseUnitOf(state, product.id);
  const netUnit = input.netUnit?.trim() || unit;
  const netQuantity =
    input.netQuantity !== undefined && input.netQuantity !== null
      ? input.netQuantity
      : 1;
  if (!Number.isFinite(netQuantity) || netQuantity <= 0) {
    return { ok: false, error: "La contenance d’un conditionnement doit être positive." };
  }
  const lotId = nextId(state.lots);
  const quantity = cleanQuantity(input.quantity);
  let portionQuantity: number | null = null;
  if (input.portionQuantity !== undefined && input.portionQuantity !== null) {
    if (!Number.isFinite(input.portionQuantity) || input.portionQuantity <= 0) {
      return { ok: false, error: "La quantité d’une portion doit être strictement positive." };
    }
    portionQuantity = cleanQuantity(input.portionQuantity);
  } else if (input.portions !== undefined && input.portions !== null) {
    if (!Number.isFinite(input.portions) || input.portions <= 0) {
      return { ok: false, error: "Le nombre de portions doit être strictement positif." };
    }
    portionQuantity = cleanQuantity((quantity * netQuantity) / input.portions);
  }
  const lot: ShoppingLot = {
    id: lotId,
    productId: product.id,
    store: input.store.trim(),
    brand: input.brand?.trim() || "",
    unit,
    unitPlural: input.unitPlural?.trim() || pluralizeUnitName(unit),
    quantity,
    netQuantity,
    netUnit,
    unitPrice: input.unitPrice,
    purchaseDate: input.purchaseDate,
    expiryDate: input.expiryDate || null,
    ...(portionQuantity !== null ? { portionQuantity } : {}),
  };
  state.lots.push(lot);
  const event = pushStockEvent(state, {
    date: input.purchaseDate,
    kind: "purchase",
    label: input.label?.trim() || "Achat",
    productId: product.id,
    items: [{ lotId, delta: quantity }],
    menu: null,
    orderId: input.orderId ?? null,
  });
  return { ok: true, event };
}

export function receivePurchaseOrder(
  state: ShoppingState,
  rows: PurchaseOrderReceiptRow[],
  options: { date: string; label?: string; orderId?: number | null }
): PurchaseOrderReceiptResult {
  if (!options.date) {
    return {
      ok: false,
      error: "La date de réception du bon de commande est obligatoire.",
      purchased: 0,
      skipped: 0,
      events: [],
    };
  }
  const valid: PurchaseOrderReceiptRow[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (
      !productById(state, row.productId) ||
      !row.store?.trim() ||
      row.unitPrice === null ||
      !Number.isFinite(row.unitPrice) ||
      row.unitPrice < 0 ||
      !Number.isFinite(row.quantity) ||
      row.quantity <= STOCK_EPSILON
    ) {
      skipped += 1;
      continue;
    }
    valid.push(row);
  }
  const events: StockEvent[] = [];
  for (const row of valid) {
    const result = purchaseStock(state, {
      productId: row.productId,
      store: row.store!.trim(),
      brand: row.brand,
      unit: row.unit,
      unitPlural: row.unitPlural,
      netQuantity: row.netQuantity,
      netUnit: row.netUnit,
      quantity: row.quantity,
      unitPrice: row.unitPrice!,
      purchaseDate: options.date,
      expiryDate: null,
      label: options.label?.trim() || "Bon de commande",
      orderId: options.orderId ?? null,
    });
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Un achat du bon de commande n’a pas pu être enregistré.",
        purchased: events.length,
        skipped,
        events,
      };
    }
    if (result.event) events.push(result.event);
  }
  return { ok: true, purchased: events.length, skipped, events };
}

export function returnPurchaseOrder(
  state: ShoppingState,
  rows: PurchaseOrderReceiptRow[],
  options: { date: string; label?: string; orderId?: number | null }
): PurchaseOrderReceiptResult {
  if (!options.date) {
    return {
      ok: false,
      error: "La date de validation du bon de retour est obligatoire.",
      purchased: 0,
      skipped: 0,
      events: [],
    };
  }
  const valid: PurchaseOrderReceiptRow[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (
      !productById(state, row.productId) ||
      !row.store?.trim() ||
      row.unitPrice === null ||
      !Number.isFinite(row.unitPrice) ||
      row.unitPrice < 0 ||
      !Number.isFinite(row.quantity) ||
      row.quantity <= STOCK_EPSILON
    ) {
      skipped += 1;
      continue;
    }
    valid.push(row);
  }

  // Planifie toutes les sorties avant de muter l'état pour garantir l'atomicité.
  const planned: Array<{ productId: number; items: StockEventItem[] }> = [];
  const reservedByLot = new Map<number, number>();
  for (const row of valid) {
    const product = productById(state, row.productId);
    if (!product) continue;
    const baseUnit = baseUnitOf(state, row.productId);
    const rawContent =
      row.netQuantity !== undefined && row.netQuantity > 0 ? row.netQuantity : 1;
    const converted = convertQuantity(rawContent, row.netUnit || baseUnit, baseUnit, product);
    const contentInBase = converted && converted.value > 0 ? converted.value : rawContent;
    let remaining = cleanQuantity(row.quantity * contentInBase);
    const targetStore = row.store!.trim().toLocaleLowerCase();

    let candidateLots: ShoppingLot[];
    if (typeof row.lotId === "number" && row.lotId > 0) {
      const targetLot = state.lots.find((lot) => lot.id === row.lotId);
      if (!targetLot || targetLot.productId !== row.productId) {
        return {
          ok: false,
          error: `Le lot sélectionné pour « ${product.name} » est introuvable.`,
          purchased: 0,
          skipped,
          events: [],
        };
      }
      candidateLots = [targetLot];
    } else {
      candidateLots = state.lots
        .filter((lot) => lot.productId === row.productId && lot.quantity > STOCK_EPSILON)
        .slice()
        .sort((left, right) => {
          const leftSameStore = left.store.trim().toLocaleLowerCase() === targetStore ? 0 : 1;
          const rightSameStore = right.store.trim().toLocaleLowerCase() === targetStore ? 0 : 1;
          if (leftSameStore !== rightSameStore) return leftSameStore - rightSameStore;
          return right.purchaseDate.localeCompare(left.purchaseDate) || right.id - left.id;
        });
    }

    const items: StockEventItem[] = [];
    for (const lot of candidateLots) {
      if (remaining <= STOCK_EPSILON) break;
      const alreadyTaken = reservedByLot.get(lot.id) ?? 0;
      const remainingLotQty = Math.max(0, lot.quantity - alreadyTaken);
      if (remainingLotQty <= STOCK_EPSILON) continue;
      const lotContent = lotContentInBase(state, lot);
      const availableBase = remainingLotQty * lotContent;
      const takeBase = Math.min(remaining, availableBase);
      if (takeBase <= STOCK_EPSILON) continue;
      const deltaQty = cleanQuantity(takeBase / lotContent);
      if (deltaQty <= STOCK_EPSILON) continue;
      items.push({ lotId: lot.id, delta: -deltaQty });
      reservedByLot.set(lot.id, alreadyTaken + deltaQty);
      remaining = cleanQuantity(remaining - takeBase);
    }

    if (remaining > STOCK_EPSILON) {
      return {
        ok: false,
        error: `Stock insuffisant pour retourner « ${product.name} » (${quantityLabel(baseUnit, remaining)} manquant${remaining > 1 ? "s" : ""}).`,
        purchased: 0,
        skipped,
        events: [],
      };
    }
    planned.push({ productId: row.productId, items });
  }

  const events: StockEvent[] = [];
  for (const entry of planned) {
    applyEventItems(state, entry.items);
    const event = pushStockEvent(state, {
      date: options.date,
      kind: "return",
      label: options.label?.trim() || "Bon de retour",
      productId: entry.productId,
      items: entry.items,
      menu: null,
      orderId: options.orderId ?? null,
    });
    events.push(event);
  }
  return { ok: true, purchased: events.length, skipped, events };
}

export function consumeStock(
  state: ShoppingState,
  productId: number,
  quantity: number,
  options: { date: string; label?: string }
): StockEventResult {
  const product = productById(state, productId);
  if (!product) return { ok: false, error: "Le produit est introuvable." };
  if (!Number.isFinite(quantity) || quantity <= STOCK_EPSILON) {
    return { ok: false, error: "La quantité à consommer doit être positive." };
  }
  if (!options.date) return { ok: false, error: "La date de la sortie est obligatoire." };
  const plan = planStockConsumption(state, new Map([[productId, quantity]]));
  if (plan.shortages.length > 0) {
    return {
      ok: false,
      error: `Stock insuffisant : ${shortageDetail(state, plan.shortages)}.`,
    };
  }
  const line = plan.lines[0];
  if (!line || line.items.length === 0) {
    return { ok: false, error: "Aucun lot à décrémenter pour ce produit." };
  }
  applyEventItems(state, line.items);
  const event = pushStockEvent(state, {
    date: options.date,
    kind: "consumption",
    label: options.label?.trim() || "Consommation",
    productId,
    items: line.items,
    menu: null,
    orderId: null,
  });
  return { ok: true, event };
}

export function wasteStockLot(
  state: ShoppingState,
  lotId: number,
  options: { date: string }
): StockEventResult {
  const lot = lotById(state, lotId);
  if (!lot) return { ok: false, error: "Le lot est introuvable." };
  if (lot.quantity <= STOCK_EPSILON) {
    return { ok: false, error: "Ce lot est déjà vide." };
  }
  if (!options.date) return { ok: false, error: "La date de la perte est obligatoire." };
  const items = [{ lotId, delta: -cleanQuantity(lot.quantity) }];
  applyEventItems(state, items);
  const event = pushStockEvent(state, {
    date: options.date,
    kind: "waste",
    label: "Lot jeté",
    productId: lot.productId,
    items,
    menu: null,
    orderId: null,
  });
  return { ok: true, event };
}

export function zeroStock(
  state: ShoppingState,
  productId: number,
  options: { date: string }
): StockEventResult {
  const product = productById(state, productId);
  if (!product) return { ok: false, error: "Le produit est introuvable." };
  if (!options.date) return { ok: false, error: "La date de la mise à zéro est obligatoire." };
  const lots = state.lots.filter(
    (lot) => lot.productId === productId && lot.quantity > STOCK_EPSILON
  );
  if (lots.length === 0) return { ok: false, error: "Le stock est déjà à zéro." };
  const items = lots.map((lot) => ({ lotId: lot.id, delta: -cleanQuantity(lot.quantity) }));
  applyEventItems(state, items);
  const event = pushStockEvent(state, {
    date: options.date,
    kind: "zero",
    label: "Stock mis à zéro",
    productId,
    items,
    menu: null,
    orderId: null,
  });
  return { ok: true, event };
}

export function recordInventory(
  state: ShoppingState,
  productId: number,
  target: number,
  options: { date: string }
): StockEventResult {
  const product = productById(state, productId);
  if (!product) return { ok: false, error: "Le produit est introuvable." };
  if (!Number.isFinite(target) || target < 0) {
    return { ok: false, error: "Le stock cible doit être un nombre positif." };
  }
  if (!options.date) return { ok: false, error: "La date de l’inventaire est obligatoire." };
  const current = stockOf(state, productId);
  const wanted = cleanQuantity(target);
  if (quantitiesEqual(current, wanted)) return { ok: true };
  if (wanted < current) {
    const plan = planStockConsumption(state, new Map([[productId, current - wanted]]));
    const line = plan.lines[0];
    if (!line || line.items.length === 0) {
      return { ok: false, error: "Impossible de retirer le stock manquant." };
    }
    applyEventItems(state, line.items);
    const event = pushStockEvent(state, {
      date: options.date,
      kind: "inventory",
      label: "Inventaire",
      productId,
      items: line.items,
      menu: null,
      orderId: null,
    });
    return { ok: true, event };
  }
  const lots = state.lots
    .filter((lot) => lot.productId === productId)
    .slice()
    .sort(
      (left, right) =>
        right.purchaseDate.localeCompare(left.purchaseDate) || right.id - left.id
    );
  const targetLot = lots[0];
  if (!targetLot) {
    return {
      ok: false,
      error: "Aucun lot n’existe pour ce produit : ajoutez d’abord un achat.",
    };
  }
  const items = [
    {
      lotId: targetLot.id,
      delta: cleanQuantity((wanted - current) / lotContentInBase(state, targetLot)),
    },
  ];
  applyEventItems(state, items);
  const event = pushStockEvent(state, {
    date: options.date,
    kind: "inventory",
    label: "Inventaire",
    productId,
    items,
    menu: null,
    orderId: null,
  });
  return { ok: true, event };
}

export function undoStockEvent(
  state: ShoppingState,
  eventId: number,
  options: { date: string }
): UndoEventResult {
  const original = stockEventById(state, eventId);
  if (!original) {
    return { ok: false, error: "L’événement est introuvable.", restoredLots: 0, missingLots: 0 };
  }
  if (original.reversed) {
    return { ok: false, error: "Cet événement est déjà annulé.", restoredLots: 0, missingLots: 0 };
  }
  if (original.kind === "reversal") {
    return { ok: false, error: "Une annulation ne peut pas être annulée.", restoredLots: 0, missingLots: 0 };
  }
  if (original.kind === "menu") {
    return {
      ok: false,
      error: "Annulez ce repas depuis le menu pour restaurer tous ses ingrédients.",
      restoredLots: 0,
      missingLots: 0,
    };
  }
  if (!options.date) {
    return { ok: false, error: "La date d’annulation est obligatoire.", restoredLots: 0, missingLots: 0 };
  }
  for (const item of original.items) {
    const lot = lotById(state, item.lotId);
    if (!lot) {
      return { ok: false, error: "Un lot de cet événement a disparu.", restoredLots: 0, missingLots: 1 };
    }
    if (lot.quantity - item.delta < -STOCK_EPSILON) {
      return {
        ok: false,
        error: "Le stock actuel ne permet pas d’annuler cet événement.",
        restoredLots: 0,
        missingLots: 0,
      };
    }
  }
  const inverseItems = original.items.map((item) => ({
    lotId: item.lotId,
    delta: -item.delta,
  }));
  applyEventItems(state, inverseItems);
  original.reversed = true;
  const event = pushStockEvent(state, {
    date: options.date,
    kind: "reversal",
    label: "Annulation",
    productId: original.productId,
    items: inverseItems,
    menu: null,
    orderId: null,
    reversesEventId: original.id,
  });
  return { ok: true, event, restoredLots: inverseItems.length, missingLots: 0 };
}

export function productHasStockHistory(state: ShoppingState, productId: number): boolean {
  return (
    state.lots.some((lot) => lot.productId === productId) ||
    state.stockEvents.some((event) => event.productId === productId)
  );
}

export function planOverrideFor(
  state: ShoppingState,
  month: string,
  productId: number
): ShoppingPlanOverride | undefined {
  return overrideFor(state, month, productId);
}
