// frontend/src/lib/drawing.ts
// Drawing tool types and utilities for canvas annotations

import type { LayerId } from "../state/editorSlice";

export type DrawingObjectType = "rectangle" | "textbox" | "arrow" | "shape" | "line";

// Shape preset types for the shape picker
export type ShapePresetType =
  // Basic shapes
  | "circle" | "ellipse" | "triangle" | "pentagon" | "hexagon" | "octagon"
  | "star" | "star6" | "diamond" | "cross" | "plus" | "heart"
  // IT Equipment
  | "monitor" | "laptop" | "desktop" | "server" | "rack" | "router" | "switch"
  | "keyboard" | "mouse" | "usb" | "hdmi" | "speaker" | "microphone" | "camera"
  | "headphones" | "phone" | "tablet" | "printer" | "hdd" | "ssd" | "cloud"
  // Broadcast Equipment
  | "broadcast-camera" | "broadcast-monitor" | "mixer" | "antenna" | "satellite"
  // Symbols
  | "checkmark" | "xmark" | "warning" | "info" | "question" | "power";

// Line/Arrow variant types
export type LineVariantType =
  | "arrow" | "double-arrow" | "line" | "dashed-line" | "dashed-arrow"
  | "double-dashed-arrow" | "elbow" | "elbow-arrow" | "curved-arrow";

export interface DrawingObjectBase {
  id: string;
  type: DrawingObjectType;
  x: number;
  y: number;
  layerId: LayerId;
  color: string;
  zIndex: number;
  aboveDevices?: boolean; // When true, drawing renders above device boxes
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
  variant?: LineVariantType;
}

// Shape object for preset shapes (circle, star, IT equipment, etc.)
export interface ShapeObject extends DrawingObjectBase {
  type: "shape";
  shapeType: ShapePresetType;
  width: number;
  height: number;
  strokeWidth: number;
  fillColor?: string;
  fillOpacity?: number;
  rotation?: number;
}

// Line object for simple lines without arrow heads
export interface LineObject extends DrawingObjectBase {
  type: "line";
  endX: number;
  endY: number;
  strokeWidth: number;
  variant: LineVariantType;
  dashed?: boolean;
}

export type DrawingObject = RectangleObject | TextBoxObject | ArrowObject | ShapeObject | LineObject;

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

// Shape preset definitions with categories
export interface ShapePresetDefinition {
  type: ShapePresetType;
  label: string;
  category: "basic" | "it" | "broadcast" | "symbol";
}

export const SHAPE_PRESETS: ShapePresetDefinition[] = [
  // Basic shapes
  { type: "circle", label: "Circle", category: "basic" },
  { type: "ellipse", label: "Ellipse", category: "basic" },
  { type: "triangle", label: "Triangle", category: "basic" },
  { type: "pentagon", label: "Pentagon", category: "basic" },
  { type: "hexagon", label: "Hexagon", category: "basic" },
  { type: "octagon", label: "Octagon", category: "basic" },
  { type: "star", label: "Star (5)", category: "basic" },
  { type: "star6", label: "Star (6)", category: "basic" },
  { type: "diamond", label: "Diamond", category: "basic" },
  { type: "cross", label: "Cross", category: "basic" },
  { type: "plus", label: "Plus", category: "basic" },
  { type: "heart", label: "Heart", category: "basic" },
  // IT Equipment
  { type: "monitor", label: "Monitor", category: "it" },
  { type: "laptop", label: "Laptop", category: "it" },
  { type: "desktop", label: "Desktop PC", category: "it" },
  { type: "server", label: "Server", category: "it" },
  { type: "rack", label: "Rack", category: "it" },
  { type: "router", label: "Router", category: "it" },
  { type: "switch", label: "Switch", category: "it" },
  { type: "keyboard", label: "Keyboard", category: "it" },
  { type: "mouse", label: "Mouse", category: "it" },
  { type: "usb", label: "USB", category: "it" },
  { type: "hdmi", label: "HDMI", category: "it" },
  { type: "hdd", label: "HDD", category: "it" },
  { type: "ssd", label: "SSD", category: "it" },
  { type: "cloud", label: "Cloud", category: "it" },
  { type: "printer", label: "Printer", category: "it" },
  { type: "phone", label: "Phone", category: "it" },
  { type: "tablet", label: "Tablet", category: "it" },
  // Broadcast Equipment
  { type: "broadcast-camera", label: "Camera", category: "broadcast" },
  { type: "broadcast-monitor", label: "B-Monitor", category: "broadcast" },
  { type: "speaker", label: "Speaker", category: "broadcast" },
  { type: "microphone", label: "Microphone", category: "broadcast" },
  { type: "camera", label: "Webcam", category: "broadcast" },
  { type: "headphones", label: "Headphones", category: "broadcast" },
  { type: "mixer", label: "Mixer", category: "broadcast" },
  { type: "antenna", label: "Antenna", category: "broadcast" },
  { type: "satellite", label: "Satellite", category: "broadcast" },
  // Symbols
  { type: "checkmark", label: "Checkmark", category: "symbol" },
  { type: "xmark", label: "X Mark", category: "symbol" },
  { type: "warning", label: "Warning", category: "symbol" },
  { type: "info", label: "Info", category: "symbol" },
  { type: "question", label: "Question", category: "symbol" },
  { type: "power", label: "Power", category: "symbol" },
];

// Line/Arrow variant definitions
export interface LineVariantDefinition {
  type: LineVariantType;
  label: string;
  hasStartHead: boolean;
  hasEndHead: boolean;
  dashed: boolean;
  curved?: boolean;
}

export const LINE_VARIANTS: LineVariantDefinition[] = [
  { type: "line", label: "Line", hasStartHead: false, hasEndHead: false, dashed: false },
  { type: "arrow", label: "Arrow", hasStartHead: false, hasEndHead: true, dashed: false },
  { type: "double-arrow", label: "Double Arrow", hasStartHead: true, hasEndHead: true, dashed: false },
  { type: "dashed-line", label: "Dashed Line", hasStartHead: false, hasEndHead: false, dashed: true },
  { type: "dashed-arrow", label: "Dashed Arrow", hasStartHead: false, hasEndHead: true, dashed: true },
  { type: "double-dashed-arrow", label: "Double Dashed", hasStartHead: true, hasEndHead: true, dashed: true },
  { type: "elbow", label: "Elbow", hasStartHead: false, hasEndHead: false, dashed: false },
  { type: "elbow-arrow", label: "Elbow Arrow", hasStartHead: false, hasEndHead: true, dashed: false },
  { type: "curved-arrow", label: "Curved Arrow", hasStartHead: false, hasEndHead: true, dashed: false, curved: true },
];

export const DEFAULT_DRAWING_STATE: DrawingsState = {
  objects: [],
};

let drawingIdCounter = 0;
let globalZIndex = 0;

export function generateDrawingId(type: DrawingObjectType): string {
  return `drawing-${type}-${Date.now()}-${++drawingIdCounter}`;
}

export function getNextZIndex(): number {
  return ++globalZIndex;
}

export function initZIndexFromState(state: DrawingsState): void {
  const maxZ = state.objects.reduce((max, obj) => Math.max(max, obj.zIndex || 0), 0);
  globalZIndex = maxZ;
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
    zIndex: getNextZIndex(),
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
    zIndex: getNextZIndex(),
  };
}

export function createArrow(
  layerId: LayerId,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  color: string = "#ef4444",
  variant: LineVariantType = "arrow"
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
    zIndex: getNextZIndex(),
    variant,
  };
}

export function createShape(
  layerId: LayerId,
  x: number,
  y: number,
  width: number,
  height: number,
  shapeType: ShapePresetType,
  color: string = "#3b82f6"
): ShapeObject {
  return {
    id: generateDrawingId("shape"),
    type: "shape",
    layerId,
    x,
    y,
    width,
    height,
    shapeType,
    color,
    strokeWidth: 2,
    fillOpacity: 0.1,
    fillColor: color,
    zIndex: getNextZIndex(),
  };
}

export function createLine(
  layerId: LayerId,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  color: string = "#94a3b8",
  variant: LineVariantType = "line"
): LineObject {
  return {
    id: generateDrawingId("line"),
    type: "line",
    layerId,
    x: startX,
    y: startY,
    endX,
    endY,
    color,
    strokeWidth: 2,
    variant,
    dashed: variant.includes("dashed"),
    zIndex: getNextZIndex(),
  };
}

export function moveDrawingObject(
  obj: DrawingObject,
  dx: number,
  dy: number
): DrawingObject {
  if (obj.type === "arrow" || obj.type === "line") {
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
  if (obj.type === "rectangle" || obj.type === "textbox" || obj.type === "shape") {
    return {
      ...obj,
      width: Math.max(20, newWidth),
      height: Math.max(20, newHeight),
    };
  }
  return obj;
}

// Z-index management functions
export function sendToBack(state: DrawingsState, id: string): DrawingsState {
  const minZ = state.objects.reduce((min, obj) => Math.min(min, obj.zIndex || 0), Infinity);
  return {
    ...state,
    objects: state.objects.map((o) =>
      o.id === id ? { ...o, zIndex: minZ - 1, aboveDevices: false } : o
    ),
  };
}

export function bringToFront(state: DrawingsState, id: string): DrawingsState {
  const newZ = getNextZIndex();
  return {
    ...state,
    objects: state.objects.map((o) =>
      o.id === id ? { ...o, zIndex: newZ, aboveDevices: true } : o
    ),
  };
}

export function sendBackward(state: DrawingsState, id: string): DrawingsState {
  const obj = state.objects.find((o) => o.id === id);
  if (!obj) return state;

  // Find the object just below this one
  const sortedObjs = [...state.objects].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  const currentIndex = sortedObjs.findIndex((o) => o.id === id);

  if (currentIndex <= 0) return state; // Already at bottom

  const belowObj = sortedObjs[currentIndex - 1];

  // Swap z-indices
  return {
    ...state,
    objects: state.objects.map((o) => {
      if (o.id === id) return { ...o, zIndex: belowObj.zIndex };
      if (o.id === belowObj.id) return { ...o, zIndex: obj.zIndex };
      return o;
    }),
  };
}

export function bringForward(state: DrawingsState, id: string): DrawingsState {
  const obj = state.objects.find((o) => o.id === id);
  if (!obj) return state;

  // Find the object just above this one
  const sortedObjs = [...state.objects].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  const currentIndex = sortedObjs.findIndex((o) => o.id === id);

  if (currentIndex >= sortedObjs.length - 1) return state; // Already at top

  const aboveObj = sortedObjs[currentIndex + 1];

  // Swap z-indices
  return {
    ...state,
    objects: state.objects.map((o) => {
      if (o.id === id) return { ...o, zIndex: aboveObj.zIndex };
      if (o.id === aboveObj.id) return { ...o, zIndex: obj.zIndex };
      return o;
    }),
  };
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
