import type { ViewId } from "./types";

export type WorkspaceId = "finance" | "settings";

export interface ViewMeta {
  title: string;
  subtitle: string;
  month: boolean;
  workspace: WorkspaceId;
}

export const VIEW_META: Record<ViewId, ViewMeta> = {
  dashboard: {
    title: "Tableau de bord",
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

export const NAV_GROUPS: Array<{ label: string; items: ViewId[] }> = [
  ...FINANCE_NAV_GROUPS,
  { label: "Application", items: ["settings"] },
];

export const MOBILE_NAV_BREAKPOINT = "(max-width: 940px)";

export const WORKSPACE_HOME_VIEW: Record<WorkspaceId, ViewId> = {
  finance: "dashboard",
  settings: "settings",
};

export function workspaceOf(view: ViewId): WorkspaceId {
  const meta = VIEW_META[view];
  if (!meta) return "finance";
  return meta.workspace;
}

export function navGroupsForWorkspace(
  workspace: WorkspaceId
): Array<{ label: string; items: ViewId[] }> {
  if (workspace === "settings") return [];
  return FINANCE_NAV_GROUPS;
}
