import type { ViewId } from "./types";

export interface ViewMeta {
  title: string;
  subtitle: string;
  month: boolean;
}

export const VIEW_META: Record<ViewId, ViewMeta> = {
  dashboard: {
    title: "Vue d’ensemble",
    subtitle: "Le mois en cours et le patrimoine, sans détour.",
    month: true,
  },
  operations: {
    title: "Opérations",
    subtitle: "Tous les mouvements, filtrables et classés.",
    month: true,
  },
  recurrences: {
    title: "Récurrences",
    subtitle: "Vos opérations qui reviennent et leur prochaine échéance.",
    month: false,
  },
  budgets: {
    title: "Budgets",
    subtitle: "Ce que vous avez prévu, ce qu’il reste, ce qui dépasse.",
    month: true,
  },
  projection: {
    title: "Projection",
    subtitle: "Votre trajectoire à 12 mois, avec des hypothèses claires.",
    month: false,
  },
  patrimoine: {
    title: "Patrimoine",
    subtitle: "Ce que vous possédez, ce que vous devez, ce qui reste.",
    month: false,
  },
  comptes: {
    title: "Comptes",
    subtitle: "Vos comptes, provisions, placements et biens.",
    month: false,
  },
  investissements: {
    title: "Investissements",
    subtitle: "PEA, assurance vie, versements et supports.",
    month: false,
  },
  credits: {
    title: "Crédits",
    subtitle: "Capital restant dû, mensualités et dates de fin.",
    month: false,
  },
  categories: {
    title: "Catégories",
    subtitle: "Les dépenses et les revenus, rangés à votre façon.",
    month: false,
  },
  "shopping": {
    title: "Courses du mois",
    subtitle: "Le plan d'achat et le bon de commande mensuel.",
    month: true,
  },
  "shopping-menus": {
    title: "Menus",
    subtitle: "Planifiez vos repas et gérez vos recettes.",
    month: true,
  },
  "shopping-stock": {
    title: "Stock",
    subtitle: "Produits, lots, prix et historique des mouvements.",
    month: false,
  },
  "shopping-settings": {
    title: "Paramètres",
    subtitle: "Catégories et unités des courses.",
    month: false,
  },
  settings: {
    title: "Réglages",
    subtitle: "Vos données locales, vos sauvegardes et votre espace.",
    month: false,
  },
};

export const NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  { label: "Piloter", items: ["dashboard", "budgets", "projection"] },
  { label: "Suivre", items: ["operations", "recurrences", "comptes"] },
  { label: "Capital", items: ["patrimoine", "investissements", "credits"] },
  { label: "Courses", items: ["shopping", "shopping-menus", "shopping-stock", "shopping-settings"] },
  { label: "Organiser", items: ["categories", "settings"] },
];
