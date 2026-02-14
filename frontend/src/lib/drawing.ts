// frontend/src/lib/drawing.ts
// Drawing tool types and utilities for canvas annotations

import type { CanvasLayerId } from "../state/editorSlice";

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
  layerId: CanvasLayerId;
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

// ---- Shared shape path generators (used by DrawingToolbar preview + SVG export) ----

function createPolygonPathScaled(cx: number, cy: number, r: number, sides: number): string {
  const points: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (i * 2 * Math.PI) / sides - Math.PI / 2;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    points.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
  }
  return points.join(" ") + " Z";
}

function createStarPathScaled(cx: number, cy: number, outerR: number, innerR: number, points: number): string {
  const path: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    path.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
  }
  return path.join(" ") + " Z";
}

/**
 * Get an SVG path string for a shape preview at 16x16 viewBox.
 * Used by DrawingToolbar for shape picker previews.
 */
export function getShapePreviewPath(shapeType: ShapePresetType): string {
  const size = 16;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 2;

  switch (shapeType) {
    case "circle":
      return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r}`;
    case "ellipse":
      return `M ${cx} ${cy - r * 0.7} A ${r} ${r * 0.7} 0 1 1 ${cx} ${cy + r * 0.7} A ${r} ${r * 0.7} 0 1 1 ${cx} ${cy - r * 0.7}`;
    case "triangle":
      return `M ${cx} 2 L ${size - 2} ${size - 2} L 2 ${size - 2} Z`;
    case "pentagon":
      return createPolygonPathScaled(cx, cy, r, 5);
    case "hexagon":
      return createPolygonPathScaled(cx, cy, r, 6);
    case "octagon":
      return createPolygonPathScaled(cx, cy, r, 8);
    case "star":
      return createStarPathScaled(cx, cy, r, r * 0.4, 5);
    case "star6":
      return createStarPathScaled(cx, cy, r, r * 0.5, 6);
    case "diamond":
      return `M ${cx} 2 L ${size - 2} ${cy} L ${cx} ${size - 2} L 2 ${cy} Z`;
    case "cross":
      return `M 5 2 L 11 2 L 11 5 L 14 5 L 14 11 L 11 11 L 11 14 L 5 14 L 5 11 L 2 11 L 2 5 L 5 5 Z`;
    case "plus":
      return `M 6 2 L 10 2 L 10 6 L 14 6 L 14 10 L 10 10 L 10 14 L 6 14 L 6 10 L 2 10 L 2 6 L 6 6 Z`;
    case "heart":
      return `M 8 14 C 3 10 2 6 4 4 C 6 2 8 4 8 5 C 8 4 10 2 12 4 C 14 6 13 10 8 14`;
    case "monitor":
      return `M 2 3 L 14 3 L 14 11 L 2 11 Z M 6 11 L 10 11 L 10 14 L 6 14 Z`;
    case "laptop":
      return `M 3 4 L 13 4 L 13 10 L 3 10 Z M 1 11 L 15 11 L 15 13 L 1 13 Z`;
    case "desktop":
      return `M 4 2 L 12 2 L 12 10 L 4 10 Z M 2 11 L 14 11 L 14 14 L 2 14 Z`;
    case "server":
      return `M 2 2 L 14 2 L 14 6 L 2 6 Z M 2 7 L 14 7 L 14 11 L 2 11 Z M 2 12 L 14 12 L 14 14 L 2 14 Z`;
    case "rack":
      return `M 3 1 L 13 1 L 13 15 L 3 15 Z M 4 3 L 12 3 M 4 6 L 12 6 M 4 9 L 12 9 M 4 12 L 12 12`;
    case "router":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 L 6 7 L 6 9 L 4 9 Z`;
    case "switch":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 A 1 1 0 1 1 4 9 A 1 1 0 1 1 4 7`;
    case "keyboard":
      return `M 1 6 L 15 6 L 15 12 L 1 12 Z M 3 8 L 5 8 M 6 8 L 8 8 M 9 8 L 11 8`;
    case "mouse":
      return `M 8 2 C 5 2 3 4 3 7 L 3 10 C 3 13 5 14 8 14 C 11 14 13 13 13 10 L 13 7 C 13 4 11 2 8 2 M 8 2 L 8 6`;
    case "usb":
      return `M 5 2 L 11 2 L 11 4 L 5 4 Z M 6 4 L 6 14 L 10 14 L 10 4`;
    case "hdmi":
      return `M 3 4 L 13 4 L 14 6 L 14 10 L 13 12 L 3 12 L 2 10 L 2 6 Z`;
    case "hdd":
      return `M 2 4 L 14 4 L 14 12 L 2 12 Z M 10 7 A 2 2 0 1 1 10 9 A 2 2 0 1 1 10 7`;
    case "ssd":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 L 8 7 L 8 9 L 4 9 Z`;
    case "cloud":
      return `M 4 10 C 2 10 1 9 1 7 C 1 5 3 4 5 4 C 5 3 7 2 9 2 C 12 2 14 4 14 7 C 15 7 15 9 14 10 Z`;
    case "printer":
      return `M 4 2 L 12 2 L 12 5 L 4 5 Z M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 11 L 12 11 L 12 14 L 4 14 Z`;
    case "phone":
      return `M 5 1 L 11 1 L 11 15 L 5 15 Z M 7 13 L 9 13`;
    case "tablet":
      return `M 3 2 L 13 2 L 13 14 L 3 14 Z M 7 12 L 9 12`;
    case "broadcast-camera":
      return `M 2 4 L 10 4 L 10 12 L 2 12 Z M 10 6 L 14 4 L 14 12 L 10 10`;
    case "broadcast-monitor":
      return `M 1 3 L 15 3 L 15 11 L 1 11 Z M 3 5 A 1 1 0 1 1 5 5 L 3 7`;
    case "speaker":
      return `M 6 3 L 4 3 L 4 13 L 6 13 L 10 15 L 10 1 Z M 12 5 Q 14 8 12 11`;
    case "microphone":
      return `M 5 2 L 11 2 L 11 8 C 11 10 9 11 8 11 C 7 11 5 10 5 8 Z M 8 11 L 8 14 M 5 14 L 11 14`;
    case "camera":
      return `M 8 4 A 4 4 0 1 1 8 12 A 4 4 0 1 1 8 4 M 2 4 L 4 2 L 6 4`;
    case "headphones":
      return `M 3 8 C 3 4 5 2 8 2 C 11 2 13 4 13 8 M 2 8 L 2 12 L 4 12 L 4 8 Z M 12 8 L 12 12 L 14 12 L 14 8 Z`;
    case "mixer":
      return `M 2 3 L 14 3 L 14 13 L 2 13 Z M 4 5 L 4 11 M 8 5 L 8 11 M 12 5 L 12 11`;
    case "antenna":
      return `M 8 6 L 8 14 M 4 2 L 8 6 L 12 2 M 6 4 L 8 6 L 10 4`;
    case "satellite":
      return `M 6 6 A 6 6 0 0 1 12 12 M 4 8 A 8 8 0 0 1 10 14 M 2 10 A 10 10 0 0 1 8 14`;
    case "checkmark":
      return `M 2 8 L 6 12 L 14 3`;
    case "xmark":
      return `M 3 3 L 13 13 M 13 3 L 3 13`;
    case "warning":
      return `M 8 2 L 14 14 L 2 14 Z M 8 6 L 8 10 M 8 12 L 8 12.5`;
    case "info":
      return `M 8 3 A 5 5 0 1 1 8 13 A 5 5 0 1 1 8 3 M 8 6 L 8 6.5 M 8 8 L 8 11`;
    case "question":
      return `M 8 3 A 5 5 0 1 1 8 13 A 5 5 0 1 1 8 3 M 6 6 Q 6 4 8 4 Q 10 4 10 6 Q 10 7 8 8 L 8 9 M 8 11 L 8 11.5`;
    case "power":
      return `M 8 2 L 8 8 M 4 4 A 6 6 0 1 0 12 4`;
    default:
      return `M 2 2 L 14 2 L 14 14 L 2 14 Z`;
  }
}

/**
 * Get an SVG path string for a shape at arbitrary width/height.
 * The path is defined in a 16x16 coordinate space.
 * Use with <g transform="translate(x,y) scale(w/16, h/16)"> to render at actual size.
 */
export function getShapeSvgPath(shapeType: ShapePresetType, _width: number, _height: number): string {
  return getShapePreviewPath(shapeType);
}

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
  layerId: CanvasLayerId,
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
  layerId: CanvasLayerId,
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
  layerId: CanvasLayerId,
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
  layerId: CanvasLayerId,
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
  layerId: CanvasLayerId,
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
  layerId: CanvasLayerId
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
