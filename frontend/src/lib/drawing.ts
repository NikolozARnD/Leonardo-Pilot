// frontend/src/lib/drawing.ts
// Drawing tool types and utilities for canvas annotations

import type { LayerId } from "../state/editorSlice";

export type DrawingObjectType = "rectangle" | "textbox" | "arrow";

export interface DrawingObjectBase {
  id: string;
  type: DrawingObjectType;
  x: number;
  y: number;
  layerId: LayerId;
  color: string;
  zIndex?: number;
}

export interface RectangleObject extends DrawingObjectBase {
  type: "rectangle";
  width: number;
  height: number;
  strokeWidth: number;
  fillColor?: string;
  fillOpacity?: number;
}

export interface TextBoxObject extends DrawingObjectBase {
  type: "textbox";
  width: number;
  height: number;
  text: string;
  fontSize: number;
  backgroundColor?: string;
  borderColor?: string;
}

export interface ArrowObject extends DrawingObjectBase {
  type: "arrow";
  endX: number;
  endY: number;
  strokeWidth: number;
  headSize?: number;
}

export type DrawingObject = RectangleObject | TextBoxObject | ArrowObject;

export interface DrawingsState {
  objects: DrawingObject[];
}

export const DRAWING_COLORS = [
  "#ef4444", // red
  "#f97316", // orange
  "#eab308", // yellow
  "#22c55e", // green
  "#3b82f6", // blue
  "#8b5cf6", // purple
  "#ec4899", // pink
  "#ffffff", // white
  "#94a3b8", // slate
];

export const DEFAULT_DRAWING_STATE: DrawingsState = {
  objects: [],
};

let drawingIdCounter = 0;

export function generateDrawingId(type: DrawingObjectType): string {
  return `drawing-${type}-${Date.now()}-${++drawingIdCounter}`;
}

export function createRectangle(
  layerId: LayerId,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string = "#3b82f6"
): RectangleObject {
  return {
    id: generateDrawingId("rectangle"),
    type: "rectangle",
    layerId,
    x,
    y,
    width,
    height,
    color,
    strokeWidth: 2,
    fillOpacity: 0,
  };
}

export function createTextBox(
  layerId: LayerId,
  x: number,
  y: number,
  text: string = "Note",
  color: string = "#eab308"
): TextBoxObject {
  return {
    id: generateDrawingId("textbox"),
    type: "textbox",
    layerId,
    x,
    y,
    width: 150,
    height: 40,
    text,
    fontSize: 14,
    color,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderColor: color,
  };
}

export function createArrow(
  layerId: LayerId,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  color: string = "#ef4444"
): ArrowObject {
  return {
    id: generateDrawingId("arrow"),
    type: "arrow",
    layerId,
    x: startX,
    y: startY,
    endX,
    endY,
    color,
    strokeWidth: 2,
    headSize: 10,
  };
}

export function moveDrawingObject(
  obj: DrawingObject,
  dx: number,
  dy: number
): DrawingObject {
  if (obj.type === "arrow") {
    return {
      ...obj,
      x: obj.x + dx,
      y: obj.y + dy,
      endX: obj.endX + dx,
      endY: obj.endY + dy,
    };
  }
  return {
    ...obj,
    x: obj.x + dx,
    y: obj.y + dy,
  };
}

export function resizeDrawingObject(
  obj: DrawingObject,
  newWidth: number,
  newHeight: number
): DrawingObject {
  if (obj.type === "rectangle" || obj.type === "textbox") {
    return {
      ...obj,
      width: Math.max(20, newWidth),
      height: Math.max(20, newHeight),
    };
  }
  return obj;
}

export function updateDrawingText(
  obj: TextBoxObject,
  text: string
): TextBoxObject {
  return { ...obj, text };
}

export function updateDrawingColor(
  obj: DrawingObject,
  color: string
): DrawingObject {
  const updated = { ...obj, color };
  if (obj.type === "textbox") {
    return { ...updated, borderColor: color } as TextBoxObject;
  }
  return updated;
}

export function addDrawingObject(
  state: DrawingsState,
  obj: DrawingObject
): DrawingsState {
  return {
    ...state,
    objects: [...state.objects, obj],
  };
}

export function removeDrawingObject(
  state: DrawingsState,
  id: string
): DrawingsState {
  return {
    ...state,
    objects: state.objects.filter((o) => o.id !== id),
  };
}

export function removeDrawingObjects(
  state: DrawingsState,
  ids: Set<string>
): DrawingsState {
  return {
    ...state,
    objects: state.objects.filter((o) => !ids.has(o.id)),
  };
}

export function updateDrawingObject(
  state: DrawingsState,
  id: string,
  updater: (obj: DrawingObject) => DrawingObject
): DrawingsState {
  return {
    ...state,
    objects: state.objects.map((o) => (o.id === id ? updater(o) : o)),
  };
}

export function getDrawingsForLayer(
  state: DrawingsState,
  layerId: LayerId
): DrawingObject[] {
  return state.objects.filter((o) => o.layerId === layerId);
}

export function cloneDrawingsState(state: DrawingsState): DrawingsState {
  return {
    objects: state.objects.map((o) => ({ ...o })),
  };
}

// Serialization
export function serializeDrawings(state: DrawingsState): string {
  return JSON.stringify(state);
}

export function deserializeDrawings(json: string): DrawingsState {
  try {
    const parsed = JSON.parse(json);
    if (parsed && Array.isArray(parsed.objects)) {
      return parsed as DrawingsState;
    }
  } catch {
    // ignore parse errors
  }
  return DEFAULT_DRAWING_STATE;
}
