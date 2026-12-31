import { api, UnauthorizedError } from "./api";
import { hasStaleTrackedSupports } from "./domain";
import {
  VIEW_META,
  workspaceOf,
  WORKSPACE_HOME_VIEW,
  type WorkspaceId,
} from "./navigation";
import type {
  AppState,
  AuthSessionUser,
  ModalState,
  SpaceInfo,
  ViewId,
} from "./types";

export type ThemeMode = "light" | "dark";

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
}

export interface AppStore {
  data: AppState | null;
  user: AuthSessionUser | null;
  space: SpaceInfo | null;
  authRequired: boolean;
  loginUrl: string;
  logoutUrl: string;
  loading: boolean;
  error: string | null;
  view: ViewId;
  lastFinanceView: ViewId;
  month: string;
  modal: ModalState | null;
  paletteOpen: boolean;
  confirmDialog: ConfirmDialogOptions | null;
  toast: string;
  toastAction: ToastAction | null;
  saving: boolean;
  quotesRefreshing: boolean;
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  version: string;
}

const THEME_KEY = "sillage.theme";
const SIDEBAR_KEY = "sillage.sidebarCollapsed";

function readStoredTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // Fallback to light theme when storage is unavailable.
  }
  return "light";
}

function readStoredSidebar(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

export function applyThemeDocument(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export const app = $state<AppStore>({
  data: null,
  user: null,
  space: null,
  authRequired: false,
  loginUrl: "/login",
  logoutUrl: "/logout",
  loading: true,
  error: null,
  view: "dashboard",
  lastFinanceView: "dashboard",
  month: "",
  modal: null,
  paletteOpen: false,
  confirmDialog: null,
  toast: "",
  toastAction: null,
  saving: false,
  quotesRefreshing: false,
  theme: "light",
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  version: "",
});

let toastTimer: number | undefined;
let confirmResolver: ((accepted: boolean) => void) | null = null;

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Une erreur inattendue est survenue.";
}

export function showToast(
  message: string,
  duration = 3600,
  action: ToastAction | null = null
): void {
  app.toast = message;
  app.toastAction = action;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    app.toast = "";
    app.toastAction = null;
  }, duration);
}

export function showToastWithUndo(
  message: string,
  onUndo: () => void | Promise<void>,
  duration = 5500
): void {
  showToast(message, duration, { label: "Annuler", onClick: onUndo });
}

export function clearToast(): void {
  app.toast = "";
  app.toastAction = null;
  if (toastTimer) window.clearTimeout(toastTimer);
}

export function showError(error: unknown): void {
  if (error instanceof UnauthorizedError) {
    app.authRequired = true;
    app.user = null;
    app.data = null;
    app.modal = null;
    return;
  }
  showToast(errorMessage(error), 5000);
}

export function openModal(modal: ModalState): void {
  app.paletteOpen = false;
  app.modal = modal;
  app.mobileMenuOpen = false;
}

export function closeModal(): void {
  app.modal = null;
}

export function openPalette(): void {
  app.paletteOpen = true;
  app.mobileMenuOpen = false;
}

export function closePalette(): void {
  app.paletteOpen = false;
}

export function togglePalette(): void {
  app.paletteOpen = !app.paletteOpen;
}

export function requestConfirm(options: ConfirmDialogOptions): Promise<boolean> {
  if (confirmResolver) {
    confirmResolver(false);
    confirmResolver = null;
  }
  app.confirmDialog = options;
  return new Promise<boolean>((resolve) => {
    confirmResolver = resolve;
  });
}

export function resolveConfirm(accepted: boolean): void {
  const resolver = confirmResolver;
  confirmResolver = null;
  app.confirmDialog = null;
  if (resolver) resolver(accepted);
}

export function setTheme(theme: ThemeMode): void {
  app.theme = theme;
  applyThemeDocument(theme);
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Theme still applies for the active session.
  }
}

export function toggleTheme(): void {
  setTheme(app.theme === "light" ? "dark" : "light");
}

export function toggleSidebar(): void {
  app.sidebarCollapsed = !app.sidebarCollapsed;
  try {
    window.localStorage.setItem(SIDEBAR_KEY, app.sidebarCollapsed ? "1" : "0");
  } catch {
    // Preference still applies for the active session.
  }
}

export function startGoogleLogin(): void {
  const returnTo = encodeURIComponent(window.location.href);
  window.location.assign(`${app.loginUrl}?return_to=${returnTo}`);
}

export function startLogout(): void {
  const returnTo = encodeURIComponent(window.location.origin);
  window.location.assign(`${app.logoutUrl}?return_to=${returnTo}`);
}

export async function refreshSpaceInfo(): Promise<void> {
  if (!app.user) return;
  try {
    app.space = await api.getSpaceInfo();
  } catch (error) {
    showError(error);
  }
}

export async function loadApp(): Promise<void> {
  app.theme = readStoredTheme();
  app.sidebarCollapsed = readStoredSidebar();
  applyThemeDocument(app.theme);
  app.loading = true;
  app.error = null;
  try {
    const session = await api.getSession();
    app.version = session.version;
    app.loginUrl = session.loginUrl;
    app.logoutUrl = session.logoutUrl;
    app.user = session.user;
    app.space = session.space ?? null;

    if (!session.user) {
      app.authRequired = true;
      app.data = null;
      app.space = null;
      return;
    }

    app.authRequired = false;
    const data = await api.loadState();
    app.data = data;
    app.month = data.currentMonth;
    if (!data.settings.demo && hasStaleTrackedSupports(data)) {
      void refreshMarketQuotes({ force: false, silent: true });
    }
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      app.authRequired = true;
      app.user = null;
      app.data = null;
    } else {
      app.error = errorMessage(error);
    }
  } finally {
    app.loading = false;
  }
}

export async function retryLoad(): Promise<void> {
  await loadApp();
}

export function navigate(view: ViewId): void {
  if (!VIEW_META[view]) return;
  app.view = view;
  if (workspaceOf(view) === "finance") {
    app.lastFinanceView = view;
  }
  app.modal = null;
  app.paletteOpen = false;
  app.mobileMenuOpen = false;
  window.scrollTo({ top: 0, behavior: "auto" });
}

export function switchWorkspace(workspace: WorkspaceId): void {
  if (workspace === "settings") {
    navigate("settings");
    return;
  }
  if (workspaceOf(app.view) === workspace) {
    navigate(WORKSPACE_HOME_VIEW[workspace]);
  } else {
    navigate(app.lastFinanceView || "dashboard");
  }
}

export function setMonth(month: string): void {
  app.month = month;
}

export async function applyMutation(action: () => Promise<AppState>): Promise<AppState> {
  const next = await action();
  app.data = next;
  return next;
}

export async function handleMutation(action: () => Promise<AppState>): Promise<boolean> {
  app.saving = true;
  try {
    await applyMutation(action);
    return true;
  } catch (error) {
    showError(error);
    return false;
  } finally {
    app.saving = false;
  }
}

export async function refreshMarketQuotes(
  options: { envelopeId?: number | null; force?: boolean; silent?: boolean } = {}
): Promise<void> {
  if (app.quotesRefreshing || !app.user) return;
  app.quotesRefreshing = true;
  try {
    const result = await api.refreshQuotes({
      envelopeId: options.envelopeId,
      force: options.force ?? false,
    });
    app.data = result.state;
    if (!options.silent) {
      if (result.errors.length > 0 && result.updatedCount === 0) {
        showToast(result.errors[0], 5000);
      } else if (result.errors.length > 0) {
        showToast(
          `${result.updatedCount} cours mis à jour (${result.errors.length} indisponible).`,
          4500
        );
      } else if (result.updatedCount > 0) {
        showToast(
          `Cours actualisés (${result.updatedCount} ${result.updatedCount > 1 ? "supports" : "support"}).`
        );
      } else {
        showToast(
          "Aucun support coté à actualiser (renseignez un code ISIN/ticker et une quantité).",
          4500
        );
      }
    }
  } catch (error) {
    if (!options.silent) {
      showError(error);
    }
  } finally {
    app.quotesRefreshing = false;
  }
}

export function closeModalAfterSuccess(): void {
  app.modal = null;
}

export function openMobileMenu(): void {
  app.mobileMenuOpen = true;
}

export function closeMobileMenu(): void {
  app.mobileMenuOpen = false;
}

export function toggleMobileMenu(): void {
  app.mobileMenuOpen = !app.mobileMenuOpen;
}
