import { api } from "./api";
import { VIEW_META, workspaceOf, type WorkspaceId } from "./navigation";
import { cloneShoppingState, emptyShoppingState } from "./shopping";
import type { AppState, ModalState, ShoppingState, ViewId } from "./types";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdateStatus = "idle" | "checking" | "available" | "up-to-date" | "error";
export type ThemeMode = "light" | "dark";

export interface AvailableUpdate {
  version: string;
  title: string;
  url: string;
}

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
  loading: boolean;
  error: string | null;
  view: ViewId;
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
  version: string;
  canSelfUpdate: boolean;
  update: AvailableUpdate | null;
  updateStatus: UpdateStatus;
  updateError: string | null;
  updateDismissedVersion: string | null;
  updateInstalling: boolean;
  updateDownloaded: number;
  updateTotal: number;
}

const DISMISSED_UPDATE_KEY = "sillage.dismissedUpdateVersion";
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
  loading: true,
  error: null,
  view: "dashboard",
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
  version: "",
  canSelfUpdate: false,
  update: null,
  updateStatus: "idle",
  updateError: null,
  updateDismissedVersion: null,
  updateInstalling: false,
  updateDownloaded: 0,
  updateTotal: 0,
});

let pendingUpdate: Update | null = null;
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
  showToast(errorMessage(error), 5000);
}

export function openModal(modal: ModalState): void {
  app.paletteOpen = false;
  app.modal = modal;
}

export function closeModal(): void {
  app.modal = null;
}

export function openPalette(): void {
  app.paletteOpen = true;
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

export async function loadApp(): Promise<void> {
  app.theme = readStoredTheme();
  app.sidebarCollapsed = readStoredSidebar();
  applyThemeDocument(app.theme);
  app.loading = true;
  app.error = null;
  try {
    const data = await api.loadState();
    app.data = data;
    app.month = data.currentMonth;
    try {
      app.version = await api.appVersion();
    } catch {
      app.version = "";
    }
    try {
      app.canSelfUpdate = await api.canSelfUpdate();
    } catch {
      app.canSelfUpdate = false;
    }
    try {
      app.updateDismissedVersion = window.localStorage.getItem(DISMISSED_UPDATE_KEY);
    } catch {
      app.updateDismissedVersion = null;
    }
    void checkForUpdates(true);
  } catch (error) {
    app.error = errorMessage(error);
  } finally {
    app.loading = false;
  }
}

export async function retryLoad(): Promise<void> {
  await loadApp();
}

export async function checkForUpdates(silent = true): Promise<void> {
  if (app.updateStatus === "checking") return;
  app.updateStatus = "checking";
  app.updateError = null;
  try {
    const update = await check({ timeout: 10_000 });
    const previous = pendingUpdate;
    pendingUpdate = update;
    if (previous && previous !== update) {
      void previous.close().catch(() => {});
    }
    if (update) {
      const version = update.version.replace(/^v/i, "");
      app.update = {
        version,
        title: `Sillage ${version}`,
        url: `https://github.com/daedalforge/sillage/releases/tag/v${version}`,
      };
      app.updateStatus = "available";
    } else {
      app.update = null;
      app.updateStatus = "up-to-date";
    }
  } catch (error) {
    app.updateStatus = "error";
    app.updateError = errorMessage(error);
    if (!silent) showError("Impossible de vérifier les mises à jour.");
  }
}

export async function installUpdate(): Promise<void> {
  if (!pendingUpdate || app.updateInstalling || !app.canSelfUpdate) return;
  app.updateInstalling = true;
  app.updateError = null;
  app.updateDownloaded = 0;
  app.updateTotal = 0;
  try {
    await pendingUpdate.downloadAndInstall((event) => {
      if (event.event === "Started") {
        app.updateTotal = event.data.contentLength ?? 0;
        app.updateDownloaded = 0;
      } else if (event.event === "Progress") {
        app.updateDownloaded += event.data.chunkLength;
      } else if (event.event === "Finished") {
        if (app.updateTotal > 0) app.updateDownloaded = app.updateTotal;
      }
    });
    await relaunch();
  } catch (error) {
    app.updateInstalling = false;
    app.updateError = errorMessage(error);
    showError("Impossible d’installer la mise à jour.");
  }
}

export function dismissUpdate(): void {
  if (!app.update || app.updateInstalling) return;
  app.updateDismissedVersion = app.update.version;
  try {
    window.localStorage.setItem(DISMISSED_UPDATE_KEY, app.update.version);
  } catch {
    // The notice is still hidden for this session.
  }
}

export async function openUpdateRelease(): Promise<void> {
  if (!app.update) return;
  try {
    await api.openReleaseUrl(app.update.url);
  } catch (error) {
    showError(error);
  }
}

export function navigate(view: ViewId): void {
  if (!VIEW_META[view]) return;
  app.view = view;
  if (workspaceOf(view) === "shopping") {
    app.lastShoppingView = view;
  } else {
    app.lastFinanceView = view;
  }
  app.modal = null;
  app.paletteOpen = false;
  window.scrollTo({ top: 0, behavior: "auto" });
}

export function switchWorkspace(workspace: WorkspaceId): void {
  if (workspace === "shopping") {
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
