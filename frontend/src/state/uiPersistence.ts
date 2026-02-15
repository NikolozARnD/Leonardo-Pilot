import type { UiState } from "./editorSlice";

const UI_STATE_KEY = "leonardo_ui_state_v1";
const VIEWPORT_STATE_KEY = "leonardo_viewport_v1";
const VIEWPORT_PER_CANVAS_KEY = "leonardo_viewport_per_canvas_v1";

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

export type DefaultArea = {
  x: number;
  y: number;
  zoom: number;
};

const DEFAULT_AREA_KEY = "leonardo_default_area_v1";

export function loadDefaultArea(): DefaultArea | null {
  try {
    const raw = window.localStorage.getItem(DEFAULT_AREA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number" || typeof parsed.zoom !== "number") return null;
    return parsed as DefaultArea;
  } catch {
    return null;
  }
}

export function saveDefaultArea(area: DefaultArea) {
  try {
    window.localStorage.setItem(DEFAULT_AREA_KEY, JSON.stringify(area));
  } catch {
    // ignore quota errors
  }
}

// Per-canvas viewport persistence
type PerCanvasViewports = Record<string, PersistedViewport>;

function loadPerCanvasViewports(): PerCanvasViewports {
  try {
    const raw = window.localStorage.getItem(VIEWPORT_PER_CANVAS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as PerCanvasViewports;
  } catch {
    return {};
  }
}

function savePerCanvasViewports(viewports: PerCanvasViewports) {
  try {
    window.localStorage.setItem(VIEWPORT_PER_CANVAS_KEY, JSON.stringify(viewports));
  } catch {
    // ignore quota errors
  }
}

export function loadCanvasViewport(canvasKey: string): PersistedViewport | null {
  const all = loadPerCanvasViewports();
  const vp = all[canvasKey];
  if (!vp || typeof vp.zoom !== "number") return null;
  if (!vp.pan || typeof vp.pan.x !== "number" || typeof vp.pan.y !== "number") return null;
  return vp;
}

export function saveCanvasViewport(canvasKey: string, viewport: PersistedViewport) {
  const all = loadPerCanvasViewports();
  all[canvasKey] = viewport;
  savePerCanvasViewports(all);
}
