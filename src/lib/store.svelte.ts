import { api } from "./api";
import { VIEW_META } from "./navigation";
import { cloneShoppingState, emptyShoppingState } from "./shopping";
import type { AppState, ModalState, ShoppingState, ViewId } from "./types";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdateStatus = "idle" | "checking" | "available" | "up-to-date" | "error";

export interface AvailableUpdate {
  version: string;
  title: string;
  url: string;
}

export interface AppStore {
  data: AppState | null;
  loading: boolean;
  error: string | null;
  view: ViewId;
  month: string;
  modal: ModalState | null;
  toast: string;
  saving: boolean;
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

export const app = $state<AppStore>({
  data: null,
  loading: true,
  error: null,
  view: "dashboard",
  month: "",
  modal: null,
  toast: "",
  saving: false,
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

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Une erreur inattendue est survenue.";
}

export function showToast(message: string, duration = 3600): void {
  app.toast = message;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    app.toast = "";
  }, duration);
}

export function clearToast(): void {
  app.toast = "";
  if (toastTimer) window.clearTimeout(toastTimer);
}

export function showError(error: unknown): void {
  showToast(errorMessage(error), 5000);
}

export function openModal(modal: ModalState): void {
  app.modal = modal;
}

export function closeModal(): void {
  app.modal = null;
}

export async function loadApp(): Promise<void> {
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
  app.modal = null;
  window.scrollTo({ top: 0, behavior: "auto" });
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
