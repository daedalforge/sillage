import type { ViewId } from "./types";

export type WorkspaceId = "finance" | "shopping";

export interface ViewMeta {
  title: string;
  subtitle: string;
  month: boolean;
  workspace: WorkspaceId;
}

export const VIEW_META: Record<ViewId, ViewMeta> = {
  dashboard: {
    title: "Vue d’ensemble",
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
    title: "Courses du mois",
    subtitle: "Le plan d’achat et le bon de commande relié à votre budget.",
    month: true,
    workspace: "shopping",
  },
  "shopping-menus": {
    title: "Menus",
    subtitle: "Planifiez vos repas et gérez vos recettes.",
    month: true,
    workspace: "shopping",
  },
  "shopping-stock": {
    title: "Stock",
    subtitle: "Produits, lots, prix et historique des mouvements.",
    month: false,
    workspace: "shopping",
  },
  "shopping-settings": {
    title: "Paramètres courses",
    subtitle: "Catégories et réglages des courses.",
    month: false,
    workspace: "shopping",
  },
  settings: {
    title: "Réglages",
    subtitle: "Vos données locales, apparence, sauvegardes et objectifs.",
    month: false,
    workspace: "finance",
  },
};

export const FINANCE_NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  { label: "Piloter", items: ["dashboard", "budgets", "projection"] },
  { label: "Suivre", items: ["operations", "recurrences", "comptes"] },
  { label: "Capital", items: ["patrimoine", "investissements", "credits"] },
  { label: "Organiser", items: ["categories", "settings"] },
];

export const SHOPPING_NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  { label: "Planifier & acheter", items: ["shopping", "shopping-menus", "shopping-stock"] },
  { label: "Organiser", items: ["shopping-settings"] },
];

export const NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  ...FINANCE_NAV_GROUPS.slice(0, 3),
  { label: "Courses", items: ["shopping", "shopping-menus", "shopping-stock", "shopping-settings"] },
  FINANCE_NAV_GROUPS[3],
];

export function workspaceOf(view: ViewId): WorkspaceId {
  return VIEW_META[view]?.workspace ?? "finance";
}
