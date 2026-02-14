import type { CanvasKind } from "./editor";
import type { CanvasLayerId } from "../state/editorSlice";

const UI_STORAGE_KEY = (projectId: string) => `leonardo-ui-${projectId}`;

export type PersistedUiView = {
  canvasKind: CanvasKind;
  activeLayer: CanvasLayerId;
};

export function loadUiView(projectId: string): PersistedUiView | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(UI_STORAGE_KEY(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.canvasKind !== "master" && parsed.canvasKind !== "layer") return null;
    if (!parsed.activeLayer || typeof parsed.activeLayer !== "string") return null;
    return parsed as PersistedUiView;
  } catch {
    return null;
  }
}

export function saveUiView(projectId: string, view: PersistedUiView) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(UI_STORAGE_KEY(projectId), JSON.stringify(view));
  } catch {
    // ignore quota errors
  }
}
