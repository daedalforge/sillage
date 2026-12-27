import { api } from "./api";
import { VIEW_META } from "./navigation";
import { fetchLatestRelease, isNewerVersion, type ReleaseInfo } from "./updates";
import type { AppState, ModalState, ViewId } from "./types";

export type UpdateStatus = "idle" | "checking" | "available" | "up-to-date" | "error";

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
  update: ReleaseInfo | null;
  updateStatus: UpdateStatus;
  updateError: string | null;
  updateDismissedVersion: string | null;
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
  update: null,
  updateStatus: "idle",
  updateError: null,
  updateDismissedVersion: null,
});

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
  if (!app.version) {
    try {
      app.version = await api.appVersion();
    } catch {
      app.version = "";
    }
  }
  if (!app.version) {
    app.updateStatus = "error";
    app.updateError = "Version de l’application indisponible.";
    if (!silent) showError(app.updateError);
    return;
  }
  app.updateStatus = "checking";
  app.updateError = null;
  try {
    const release = await fetchLatestRelease();
    if (isNewerVersion(release.version, app.version)) {
      app.update = release;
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

export function dismissUpdate(): void {
  if (!app.update) return;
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

export function closeModalAfterSuccess(): void {
  app.modal = null;
}
