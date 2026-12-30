import { api, UnauthorizedError } from "./api";
import {
  VIEW_META,
  workspaceOf,
  WORKSPACE_HOME_VIEW,
  type DomainWorkspaceId,
  type WorkspaceId,
} from "./navigation";
import { cloneShoppingState, DEFAULT_MENU_PERSON_ID, emptyShoppingState } from "./shopping";
import type {
  AppState,
  AuthSessionUser,
  ModalState,
  ShoppingState,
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
  lastDomainWorkspace: DomainWorkspaceId;
  lastFinanceView: ViewId;
  lastShoppingView: ViewId;
  month: string;
  modal: ModalState | null;
  paletteOpen: boolean;
  confirmDialog: ConfirmDialogOptions | null;
  toast: string;
  toastAction: ToastAction | null;
  saving: boolean;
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
  view: "home",
  lastDomainWorkspace: "finance",
  lastFinanceView: "dashboard",
  lastShoppingView: "shopping",
  month: "",
  modal: null,
  paletteOpen: false,
  confirmDialog: null,
  toast: "",
  toastAction: null,
  saving: false,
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

export function myMenuPersonId(): string {
  return app.space?.myMenuPersonId || DEFAULT_MENU_PERSON_ID;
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
  const ws = workspaceOf(view);
  if (ws === "shopping") {
    app.lastShoppingView = view;
    app.lastDomainWorkspace = "shopping";
  } else if (ws === "finance") {
    app.lastFinanceView = view;
    app.lastDomainWorkspace = "finance";
  }
  app.modal = null;
  app.paletteOpen = false;
  app.mobileMenuOpen = false;
  window.scrollTo({ top: 0, behavior: "auto" });
}

export function switchWorkspace(workspace: WorkspaceId): void {
  if (workspace === "home") {
    navigate("home");
    return;
  }
  if (workspace === "settings") {
    navigate("settings");
    return;
  }
  if (workspaceOf(app.view) === workspace) {
    navigate(WORKSPACE_HOME_VIEW[workspace]);
  } else if (workspace === "shopping") {
    navigate(app.lastShoppingView || "shopping");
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

export async function updateShopping(
  mutate: (shopping: ShoppingState) => void,
  successMessage?: string
): Promise<boolean> {
  if (!app.data) return false;
  const shopping = cloneShoppingState(app.data.shopping ?? emptyShoppingState());
  mutate(shopping);
  const ok = await handleMutation(() => api.saveShopping(shopping));
  if (ok && successMessage) showToast(successMessage);
  return ok;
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
