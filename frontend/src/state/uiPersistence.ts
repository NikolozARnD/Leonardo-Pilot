import type { UiState } from "./editorSlice";

const UI_STATE_KEY = "leonardo_ui_state_v1";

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
