import type { ViewId } from "./types";

export type DomainWorkspaceId = "finance" | "shopping";
export type WorkspaceId = "home" | DomainWorkspaceId | "settings";

export interface ViewMeta {
  title: string;
  subtitle: string;
  month: boolean;
  workspace: WorkspaceId;
}

export const VIEW_META: Record<ViewId, ViewMeta> = {
  home: {
    title: "Tableau de bord",
    subtitle: "L’essentiel de vos finances et de votre nutrition en un coup d’œil.",
    month: false,
    workspace: "home",
  },
  dashboard: {
    title: "Vue finances",
    subtitle: "Le mois en cours, vos actions prioritaires et le patrimoine.",
    month: true,
    workspace: "finance",
  },
  operations: {
    title: "Opérations",
    subtitle: "Tous les mouvements, groupés par jour et classés en un clic.",
    month: true,
    workspace: "finance",
  },
  recurrences: {
    title: "Récurrences",
    subtitle: "Vos opérations qui reviennent et leur prochaine échéance.",
    month: false,
    workspace: "finance",
  },
  budgets: {
    title: "Budgets",
    subtitle: "Du brut au reste à vivre, avec enveloppes ajustables en direct.",
    month: true,
    workspace: "finance",
  },
  projection: {
    title: "Projection",
    subtitle: "Votre trajectoire à 12 mois et simulateur d’hypothèses.",
    month: false,
    workspace: "finance",
  },
  patrimoine: {
    title: "Patrimoine",
    subtitle: "Ce que vous possédez, ce que vous devez, ce qui reste.",
    month: false,
    workspace: "finance",
  },
  comptes: {
    title: "Comptes",
    subtitle: "Vos comptes, provisions, placements et biens.",
    month: false,
    workspace: "finance",
  },
  investissements: {
    title: "Investissements",
    subtitle: "PEA, assurance vie, versements et supports.",
    month: false,
    workspace: "finance",
  },
  credits: {
    title: "Crédits",
    subtitle: "Capital restant dû, mensualités et dates de fin.",
    month: false,
    workspace: "finance",
  },
  categories: {
    title: "Catégories",
    subtitle: "Les dépenses et les revenus, rangés à votre façon.",
    month: false,
    workspace: "finance",
  },
  shopping: {
    title: "Courses",
    subtitle: "Le plan d’achat relié à votre budget.",
    month: true,
    workspace: "shopping",
  },
  "shopping-menus": {
    title: "Menus",
    subtitle: "Planifiez vos repas de la semaine.",
    month: true,
    workspace: "shopping",
  },
  "shopping-recipes": {
    title: "Recettes",
    subtitle: "Gérez vos recettes et ingrédients.",
    month: false,
    workspace: "shopping",
  },
  "shopping-stock": {
    title: "Stock",
    subtitle: "Produits, lots, prix et historique des mouvements.",
    month: false,
    workspace: "shopping",
  },
  "shopping-order": {
    title: "Bon de commande",
    subtitle: "Préparez et validez vos bons de commande par enseigne.",
    month: false,
    workspace: "shopping",
  },
  "shopping-settings": {
    title: "Réglages nutrition",
    subtitle: "Catégories, compte par défaut et objectifs nutritionnels.",
    month: false,
    workspace: "shopping",
  },
  "finance-settings": {
    title: "Paramètres finances",
    subtitle: "Objectifs d’épargne de précaution et part à investir.",
    month: false,
    workspace: "finance",
  },
  settings: {
    title: "Réglages",
    subtitle: "Votre espace, apparence, comptes reliés et sauvegardes.",
    month: false,
    workspace: "settings",
  },
};

export const FINANCE_NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  { label: "Piloter", items: ["dashboard", "budgets", "projection"] },
  { label: "Suivre", items: ["operations", "recurrences", "comptes"] },
  { label: "Capital", items: ["patrimoine", "investissements", "credits"] },
  { label: "Organiser", items: ["categories", "finance-settings"] },
];

export const SHOPPING_NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  {
    label: "Nutrition",
    items: [
      "shopping-menus",
      "shopping-recipes",
      "shopping-stock",
      "shopping",
      "shopping-order",
      "shopping-settings",
    ],
  },
];

export const NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  { label: "Accueil", items: ["home"] },
  ...FINANCE_NAV_GROUPS,
  ...SHOPPING_NAV_GROUPS,
  { label: "Application", items: ["settings"] },
];

export const NAV_MODULES: Array<{ id: DomainWorkspaceId; label: string; groups: Array<{ label: string; items: ViewId[] }> }> = [
  { id: "finance", label: "Finances", groups: FINANCE_NAV_GROUPS },
  { id: "shopping", label: "Nutrition", groups: SHOPPING_NAV_GROUPS },
];

export const MOBILE_NAV_BREAKPOINT = "(max-width: 940px)";

export const WORKSPACE_HOME_VIEW: Record<WorkspaceId, ViewId> = {
  home: "home",
  finance: "dashboard",
  shopping: "shopping",
  settings: "settings",
};

export function workspaceOf(view: ViewId): WorkspaceId {
  const meta = VIEW_META[view];
  if (!meta) return "home";
  return meta.workspace;
}

export function navGroupsForWorkspace(
  workspace: WorkspaceId
): Array<{ label: string; items: ViewId[] }> {
  if (workspace === "shopping") return SHOPPING_NAV_GROUPS;
  if (workspace === "settings" || workspace === "home") return [];
  return FINANCE_NAV_GROUPS;
}
