import type { UiState } from "./editorSlice";

const UI_STATE_KEY = "leonardo_ui_state_v1";
const VIEWPORT_STATE_KEY = "leonardo_viewport_v1";

export function loadUiState(): Partial<UiState> | null {
  try {
    const raw = window.localStorage.getItem(UI_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveUiState(ui: UiState) {
  try {
    window.localStorage.setItem(UI_STATE_KEY, JSON.stringify(ui));
  } catch {
    // ignore quota errors
  }
}

export type PersistedViewport = {
  zoom: number;
  pan: { x: number; y: number };
};

export function loadViewportState(): PersistedViewport | null {
  try {
    const raw = window.localStorage.getItem(VIEWPORT_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.zoom !== "number") return null;
    if (!parsed.pan || typeof parsed.pan.x !== "number" || typeof parsed.pan.y !== "number") return null;
    return parsed as PersistedViewport;
  } catch {
    return null;
  }
}

export function saveViewportState(viewport: PersistedViewport) {
  try {
    window.localStorage.setItem(VIEWPORT_STATE_KEY, JSON.stringify(viewport));
  } catch {
    // ignore quota errors
  }
}
