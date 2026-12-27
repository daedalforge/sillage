import { api } from "./api";
import { VIEW_META } from "./navigation";
import type { AppState, ModalState, ViewId } from "./types";

export interface AppStore {
  data: AppState | null;
  loading: boolean;
  error: string | null;
  view: ViewId;
  month: string;
  modal: ModalState | null;
  toast: string;
  saving: boolean;
}

export const app = $state<AppStore>({
  data: null,
  loading: true,
  error: null,
  view: "dashboard",
  month: "",
  modal: null,
  toast: "",
  saving: false,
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
  } catch (error) {
    app.error = errorMessage(error);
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
