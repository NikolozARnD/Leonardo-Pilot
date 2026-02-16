// frontend/src/components/Canvas.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ConnectionEnd,
  GraphState,
  Device,
  DeviceComment,
  Port,
  DeviceVertex,
  PatchPanelInsert,
} from "../lib/editor";
import { getDeviceUiName } from "../lib/deviceDisplay";
import { clampZoom, addConnection, moveDevice, isFamilyInLayer } from "../lib/editor";
import { checkPortCompatibility, isPortLocked } from "../lib/portCompatibility";
import { normalizeHexColor } from "../lib/colors";
import { formatPortTypeLabel, getPortTypeColor, getPortTypeColorFromType, getPortCategoryColor, getPortShape, type PortShapeType } from "../lib/portTypeStyles";
import { resolveSignalLineStyle } from "../lib/cableColorConfig";
import {
  eventToCanvasPoint,
  worldToScreen,
  viewportCssTransform,
  type Viewport,
} from "../lib/viewport";
import { makePortKey } from "../lib/ports";
import { getPortDirection } from "../lib/portDirection";
import type {
  RouteAnchor,
  RouteCross,
  RoutePoint,
  RouteShape,
  RouteStyle,
} from "../lib/routes";
import type { LayerId, CanvasLayerId } from "../state/editorSlice";
import { LAYER_META } from "../state/editorSlice";
import { useStore } from "../store/useStore";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useWebSocketStatus } from "../hooks/useWebSocketStatus";
import { DeviceNode } from "./DeviceNode";
import PatchPanelModal from "./modals/PatchPanelModal";
import DrawingsLayer from "./DrawingsLayer";
import CanvasBgPicker, { isLightColor } from "./CanvasBgPicker";
import type { DrawingsState, DrawingObject, ShapePresetType, LineVariantType } from "../lib/drawing";
import { createRectangle, createTextBox, createArrow, createShape, createLine } from "../lib/drawing";
import type { DrawingTool } from "./DrawingToolbar";

type Mode =
  | "selectAll"
  | "pan"
  | "connect"
  | "selectDevices"
  | "selectCables"
  | "selectVertices"
  | "routeDraw"
  | "routePick"
  | "vertexConnect"
  | "patchPanel"
  | "crossPoints"
  | "videoFlow"
  | "networkConfig";

type Props = {
  graph: GraphState;
  projectDevices?: Device[];
  selectedIds: Set<string>;
  selectedConnIds: Set<string>;
  selectedVertexIds?: Set<string>;
  onSelectVertex?: (
    ids: Set<string>,
    opts?: { preserveDevices?: boolean; preserveConnections?: boolean }
  ) => void;
  onSelectedConnectionsChange: (ids: Set<string>, opts?: { preserveDevices?: boolean }) => void;
  onSelectedVerticesChange?: (
    ids: Set<string>,
    opts?: { preserveDevices?: boolean; preserveConnections?: boolean }
  ) => void;
  focusedPorts: string[];
  onFocusedPortsChange: (ports: string[]) => void;
  onClearFocusedPorts: () => void;

  /** visual routes */
  routes: RouteShape[];
  onRoutesChange: (
    next: RouteShape[] | ((prev: RouteShape[]) => RouteShape[]),
    opts?: { skipHistory?: boolean }
  ) => void;
  /** style coming from Control tab */
  routeStyle: RouteStyle;

  /** allow Canvas to request a history checkpoint before a drag */
  onHistoryCheckpoint?: () => void;
  /** signal that a drag/resize gesture finished so history can unlock */
  onHistoryComplete?: () => void;

  mode: Mode;
  onToggleSelect: (id: string, additive: boolean, opts?: { preserveConnections?: boolean }) => void;
  onClearSelection: () => void;
  onChange: (next: GraphState, opts?: { skipHistory?: boolean; markDirty?: boolean }) => void;

  onLayerSelect?: (layerId: CanvasLayerId) => void;
  onOpenInLayer?: (deviceId: string, layer: CanvasLayerId) => void;

  showGrid: boolean;
  zoom: number;
  pan: { x: number; y: number };
  onViewChange: (v: { zoom?: number; pan?: { x: number; y: number } }) => void;

  snapEnabled?: boolean;
  gridSize?: number;

  /** let App know which anchor was clicked/selected */
  onAnchorSelect?: (payload: { routeId: string; anchorId: string } | null) => void;

  /** external abort signal (e.g., Escape pressed in parent) */
  abortToken?: number;

  /** central relabel hook App can use too (we'll call it locally as well) */
  onRelabelSegment?: (routeId: string, segIndex: number) => void;

  patchPanelOpen?: boolean;
  onPatchPanelClose?: () => void;
  designatedPatchPanelDeviceId?: number | null;

  /** Video flow tracing state */
  videoFlowHighlight?: { deviceId: string; portId: string } | null;
  onVideoFlowHighlight?: (highlight: { deviceId: string; portId: string } | null) => void;

  /** Drawing tool props */
  drawings?: DrawingsState;
  selectedDrawingIds?: Set<string>;
  drawingMode?: boolean;
  drawingTool?: DrawingTool;
  drawingColor?: string;
  activeLayer?: CanvasLayerId;
  activeShape?: ShapePresetType;
  activeLineVariant?: LineVariantType;
  onSelectDrawing?: (id: string, additive: boolean) => void;
  onClearDrawingSelection?: () => void;
  onUpdateDrawing?: (id: string, updater: (obj: DrawingObject) => DrawingObject) => void;
  onAddDrawing?: (obj: DrawingObject) => void;
  onDeleteDrawings?: (ids: Set<string>) => void;
  /** Black & white filter mode - applies grayscale to devices, texts, drawings (wires remain colored) */
  bwMode?: boolean;

  /** Remote cursor positions for collaborative editing */
  remoteCursors?: Map<string, { x: number; y: number; lastSeen: number }>;
  /** Callback when local cursor moves on canvas (for broadcasting to other users) */
  onCursorMove?: (position: { x: number; y: number }) => void;

  /** Canvas background color for the color picker feature */
  canvasBgColor?: string;
  onCanvasBgColorChange?: (color: string) => void;

  /** Extra layers whose ports should be visible on the current canvas */
  extraVisibleLayers?: Set<CanvasLayerId>;

  /** Callback when connections are deleted — passes labels of removed connections */
  onConnectionsDeleted?: (labels: string[]) => void;

  /** Per-cable pointer mode — cables in this set render as pointers independently of the global toggle */
  pointerCableIds?: Set<string>;

  /** Port label sizing */
  portLabelBasePx?: number;
  portLabelScale?: number;

  /** Bay module section selection */
  selectedBaySectionIdx?: number | null;
  onBaySectionSelect?: (deviceId: string, sectionIdx: number | null) => void;

  /** Default area — saved world-coordinate center the user can jump to */
  defaultArea?: { x: number; y: number; zoom: number } | null;
  onDefaultAreaChange?: (area: { x: number; y: number; zoom: number }) => void;
};

const BOX_W = 160;
// IMPORTANT: `h` and `w` refer to the BODY ONLY (no header).
const BOX_H = 128;
const ID_BADGE_ZOOM_THRESHOLD = 0.5;

// Pin geometry (within body only)
const PIN_INSET = 7;
const PORT_FONT = 14;
const BODY_PAD_TOP = 72;
const BODY_PAD_BOTTOM = 18;

/**
 * Compensated scale factor for ports & labels when zoomed out.
 * At zoom < 1 the ports/text shrink less aggressively (30 % offset).
 * Formula: effectiveScale = zoom + (1 - zoom) * 0.3  (clamped to zoom >= effectiveScale)
 * Returns a multiplier to apply *inside* the already-scaled world so that
 * world-space sizes visually appear at `effectiveScale` instead of `zoom`.
 *   factor = effectiveScale / zoom   (1.0 at zoom=1, 1.3 at zoom=0.5, etc.)
 */
function portCompensationFactor(zoom: number): number {
  if (zoom >= 1) return 1;
  const effective = zoom + (1 - zoom) * 0.3;
  return effective / zoom;
}

// Zima Blue — universal selection accent
const ZIMA = "#00b4d8";
const DEBUG_PATCH_PANEL_MAINRUN = false;

/**
 * Natural sort key for port names - extracts numeric suffix for proper ordering.
 * "SDI 1" -> ["SDI ", 1], "SDI 24" -> ["SDI ", 24]
 * "SDI 1 In" -> ["SDI ", 1], "SDI 24 Out" -> ["SDI ", 24]
 * This ensures ports are ordered 1, 2, 3... instead of 1, 10, 11, 2, 3...
 * Handles optional direction suffix (" In" or " Out") in port names.
 */
function naturalSortKey(name: string): [string, number] {
  // Match port names with optional direction suffix: "SDI 1", "SDI 1 In", "SDI 1 Out"
  const match = (name || "").match(/^(.*?)(\d+)(?:\s+(?:In|Out))?\s*$/i);
  if (match) {
    return [match[1], parseInt(match[2], 10)];
  }
  return [name || "", 0];
}

function comparePortsNaturally(a: Port, b: Port): number {
  const [prefixA, numA] = naturalSortKey(a.name || "");
  const [prefixB, numB] = naturalSortKey(b.name || "");
  if (prefixA !== prefixB) return prefixA.localeCompare(prefixB);
  return numA - numB;
}

const newId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
};

function looksLikeUuid(s?: string | null) {
  return !!s &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
}

function stripNetboxIdentity(device: Device): Device {
  const { netbox, netboxId, externalId, netboxDeviceId, netbox_id, external_id, ...rest } =
    device as any;
  const cleaned: any = { ...rest };
  Object.keys(cleaned).forEach((key) => {
    if (key.startsWith("__nb_")) {
      delete cleaned[key];
    }
  });
  return cleaned as Device;
}

function getNetboxIdentityTokens(device: Device): string[] {
  const tokens: string[] = [];
  const anyDevice = device as any;
  const fields = ["netboxId", "externalId", "netboxDeviceId", "netbox_id", "external_id"];
  fields.forEach((key) => {
    const value = anyDevice[key];
    if (value !== undefined && value !== null) {
      tokens.push(`${key}:${value}`);
    }
  });
  if (anyDevice.netbox?.id !== undefined && anyDevice.netbox?.id !== null) {
    tokens.push(`netbox.id:${anyDevice.netbox.id}`);
  }
  if (anyDevice.netbox?.deviceId !== undefined && anyDevice.netbox?.deviceId !== null) {
    tokens.push(`netbox.deviceId:${anyDevice.netbox.deviceId}`);
  }
  if (anyDevice.__nb_device_id !== undefined && anyDevice.__nb_device_id !== null) {
    tokens.push(`__nb_device_id:${anyDevice.__nb_device_id}`);
  }
  if (anyDevice.__nb_id !== undefined && anyDevice.__nb_id !== null) {
    tokens.push(`__nb_id:${anyDevice.__nb_id}`);
  }
  return tokens;
}

function isTypingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === "input" || tagName === "textarea" || target.isContentEditable;
}

/** Pin Y inside the BODY with even spacing incl. symmetric end margins */
function pinYLocalBody(bodyH: number, count: number, idx: number): number {
  const innerTop = BODY_PAD_TOP;
  const innerH = Math.max(0, bodyH - (BODY_PAD_TOP + BODY_PAD_BOTTOM));
  if (count <= 1) return innerTop + innerH / 2;
  // N pins -> N+1 even gaps; place pins at the middle of each interior gap
  const gap = innerH / (count + 1);
  return innerTop + gap * (idx + 1);
}

// ---- Port separator helpers ----
const SEP_DIVIDER_H = 12;

/** Build a section map and layout from portSeparators. Returns null if no separators. */
function computeSepSections(
  device: Device,
  visiblePorts: Port[],
  bodyH: number
): {
  sectionMap: Map<string, number>;
  sectionLayout: Array<{ yStart: number; yEnd: number; sectionH: number }>;
  dividerYs: number[];
} | null {
  const seps = device.portSeparators;
  if (!seps || seps.length === 0) return null;
  const fullPorts = device.ports ?? [];
  if (fullPorts.length === 0) return null;

  // Build section map from device's full port array
  const sectionMap = new Map<string, number>();
  let secIdx = 0;
  for (let i = 0; i < fullPorts.length; i++) {
    sectionMap.set(fullPorts[i].id, secIdx);
    if (seps.includes(i) && i < fullPorts.length - 1) secIdx++;
  }
  const numSections = secIdx + 1;

  // Compute section weights from visible ports
  const sectionWeights: number[] = [];
  for (let s = 0; s < numSections; s++) {
    const secPorts = visiblePorts.filter((p) => sectionMap.get(p.id) === s);
    const inCount = secPorts.filter((p) => getPortDirection(p) === "IN").length;
    const outCount = secPorts.filter((p) => getPortDirection(p) === "OUT").length;
    sectionWeights.push(Math.max(inCount, outCount, 1));
  }
  const totalWeight = sectionWeights.reduce((a, b) => a + b, 0) || 1;

  const availableH = bodyH - BODY_PAD_TOP - BODY_PAD_BOTTOM;
  const totalDividerSpace = (numSections - 1) * SEP_DIVIDER_H;
  const portAreaH = Math.max(0, availableH - totalDividerSpace);

  const sectionLayout: Array<{ yStart: number; yEnd: number; sectionH: number }> = [];
  const dividerYs: number[] = [];
  let yOffset = BODY_PAD_TOP;

  for (let i = 0; i < numSections; i++) {
    const sectionH = Math.max(20, (sectionWeights[i] / totalWeight) * portAreaH);
    sectionLayout.push({ yStart: yOffset, yEnd: yOffset + sectionH, sectionH });
    yOffset += sectionH;
    if (i < numSections - 1) {
      dividerYs.push(yOffset + SEP_DIVIDER_H / 2);
      yOffset += SEP_DIVIDER_H;
    }
  }

  return { sectionMap, sectionLayout, dividerYs };
}

/** Compute Y for a port within a separator section */
function pinYSepSection(
  sectionLayout: { yStart: number; sectionH: number },
  count: number,
  idx: number
): number {
  const { yStart, sectionH } = sectionLayout;
  if (count <= 1) return yStart + sectionH / 2;
  const gap = sectionH / (count + 1);
  return yStart + gap * (idx + 1);
}

function deviceCenter(device?: Device) {
  const w = device?.w ?? BOX_W;
  const h = device?.h ?? BOX_H;
  return {
    x: (device?.x ?? 0) + w / 2,
    y: (device?.y ?? 0) + h / 2,
  };
}

function getPortWorldPosition(
  device: Device,
  port: Port,
  portsOverride?: Port[]
) {
  const ports = portsOverride ?? device.ports ?? [];
  const portDir = getPortDirection(port);
  // Preserve array order to match rendering (user-defined ordering from Control tab)
  const byDir = ports.filter((p) => getPortDirection(p) === portDir);
  const idx = byDir.findIndex((p) => p.id === port.id || p.name === port.name);
  if (idx === -1) return deviceCenter(device);

  const w = device.w ?? BOX_W; // BODY width
  const h = device.h ?? BOX_H; // BODY height

  // Separator-aware Y positioning
  const sepSections = computeSepSections(device, ports, h);
  let y: number;
  if (sepSections) {
    const secIdx = sepSections.sectionMap.get(port.id) ?? 0;
    const sec = sepSections.sectionLayout[secIdx];
    if (sec) {
      const portsInSec = byDir.filter((p) => sepSections.sectionMap.get(p.id) === secIdx);
      const idxInSec = portsInSec.findIndex((p) => p.id === port.id || p.name === port.name);
      y = (device.y ?? 0) + pinYSepSection(sec, portsInSec.length, Math.max(0, idxInSec));
    } else {
      y = (device.y ?? 0) + pinYLocalBody(h, byDir.length, idx);
    }
  } else {
    y = (device.y ?? 0) + pinYLocalBody(h, byDir.length, idx);
  }

  const x = portDir === "IN"
    ? (device.x ?? 0) + PIN_INSET
    : (device.x ?? 0) + w - PIN_INSET;

  return { x, y };
}

/** World position for a given port (BODY coordinates only) */
function portWorldPos(
  device: Device,
  portName: string,
  dir: "IN" | "OUT",
  portsOverride?: Port[]
) {
  const ports = portsOverride ?? device.ports ?? [];
  const port = ports.find(
    (p) => getPortDirection(p) === dir && (p.name === portName || p.id === portName)
  );
  if (!port) return deviceCenter(device);
  return getPortWorldPosition(device, port, ports);
}

function projectPointOnSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number
) {
  const vx = bx - ax,
    vy = by - ay;
  const wx = px - ax,
    wy = py - ay;
  const len2 = vx * vx + vy * vy || 1;
  let t = (wx * vx + wy * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: ax + t * vx, y: ay + t * vy, t };
}

/** Minimum BODY size for pins/labels (no header here) */
function minBodySizeForDevice(d: Device, portsOverride?: Port[]) {
  const ports = portsOverride ?? d.ports ?? [];
  const INs = ports.filter((p) => getPortDirection(p) === "IN");
  const OUTs = ports.filter((p) => getPortDirection(p) === "OUT");
  const maxPorts = Math.max(INs.length, OUTs.length);

  const minPortSpacing = 24;
  const minInnerHeight = maxPorts > 1 ? (maxPorts - 1) * minPortSpacing : 20;
  // Add space for separator dividers
  const sepCount = (d.portSeparators ?? []).length;
  const sepSpace = sepCount * SEP_DIVIDER_H;
  const minH = Math.max(BOX_H, BODY_PAD_TOP + BODY_PAD_BOTTOM + minInnerHeight + sepSpace); // BODY ONLY

  // Width: rough text width on both sides + pins + middle gap
  const CHAR_W = Math.ceil(PORT_FONT * 0.6);
  const leftLen = INs.reduce((m, p) => Math.max(m, (p.name || "").length), 0);
  const rightLen = OUTs.reduce((m, p) => Math.max(m, (p.name || "").length), 0);
  const MIDDLE_GAP = 24;
  const PIN_AND_TEXT = 2 * (PIN_INSET + 9);
  const minW = Math.max(
    160,
    PIN_AND_TEXT + leftLen * CHAR_W + rightLen * CHAR_W + MIDDLE_GAP
  );

  return { minW, minH };
}

function approxLabelSize(text: string) {
  // crude but good enough; keeps a minimum pill
  const w = Math.max(28, 10 + (text || "").length * 7);
  const h = 18;
  return { w, h };
}

type Point = { x: number; y: number };

function buildVertexConnectionPoints(
  fromPortPos: Point,
  toPortPos: Point,
  fromVertex: DeviceVertex | null,
  toVertex: DeviceVertex | null
): Point[] {
  let points: Point[] = [];

  // Both endpoints have vertices: stub to each vertex, horizontal bus between, then down/up to port
  if (fromVertex && toVertex) {
    const yLine = fromPortPos.y;
    points = [
      fromPortPos,
      { x: fromVertex.x, y: fromPortPos.y },
      { x: fromVertex.x, y: yLine },
      { x: toVertex.x, y: yLine },
      { x: toVertex.x, y: toPortPos.y },
      toPortPos,
    ];
  } else if (fromVertex && !toVertex) {
    // Only the source is vertex routed: port -> vertex -> vertical to destination Y -> destination
    points = [
      fromPortPos,
      { x: fromVertex.x, y: fromPortPos.y },
      { x: fromVertex.x, y: toPortPos.y },
      toPortPos,
    ];
  } else if (!fromVertex && toVertex) {
    // Only the destination is vertex routed: source -> vertical to dest vertex X -> vertex -> dest
    points = [
      fromPortPos,
      { x: toVertex.x, y: fromPortPos.y },
      { x: toVertex.x, y: toPortPos.y },
      toPortPos,
    ];
  } else {
    points = [fromPortPos, toPortPos];
  }

  // Drop consecutive duplicates to avoid zero-length segments
  return points.filter((p, idx) => {
    const prev = points[idx - 1];
    if (!prev) return true;
    return prev.x !== p.x || prev.y !== p.y;
  });
}

function pathFromPoints(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  let d = `M ${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i].x},${points[i].y}`;
  }
  return d;
}

export function Canvas({
  graph,
  projectDevices,
  selectedIds,
  selectedConnIds,
  selectedVertexIds,
  onSelectVertex,
  onSelectedConnectionsChange,
  onSelectedVerticesChange,
  focusedPorts,
  onFocusedPortsChange,
  onClearFocusedPorts,
  routes,
  onRoutesChange,
  routeStyle,

  onHistoryCheckpoint,
  onHistoryComplete,
  mode,
  onToggleSelect,
  onClearSelection,
  onChange,
  onLayerSelect,
  onOpenInLayer,
  showGrid,
  zoom,
  pan,
  onViewChange,
  snapEnabled = true,
  gridSize = 16,
  onAnchorSelect,
  abortToken,
  patchPanelOpen,
  onPatchPanelClose,
  designatedPatchPanelDeviceId,
  videoFlowHighlight,
  onVideoFlowHighlight,
  // Drawing props
  drawings,
  selectedDrawingIds,
  drawingMode,
  drawingTool,
  drawingColor,
  activeLayer: activeLayerProp,
  activeShape,
  activeLineVariant,
  onSelectDrawing,
  onClearDrawingSelection,
  onUpdateDrawing,
  onAddDrawing,
  onDeleteDrawings,
  bwMode,
  remoteCursors,
  onCursorMove,
  canvasBgColor = "#080810",
  onCanvasBgColorChange,
  extraVisibleLayers,
  onConnectionsDeleted,
  pointerCableIds,
  selectedBaySectionIdx,
  onBaySectionSelect,
  defaultArea,
  onDefaultAreaChange,
}: Props) {
  const [connIdsSafe, setConnIdsSafe] = useState<Set<string>>(
    selectedConnIds ?? new Set<string>()
  );
  const vertexIdsSafe = useMemo(
    () => selectedVertexIds ?? new Set<string>(),
    [selectedVertexIds]
  );

  // WebSocket connection status for real-time sync indicator
  const wsStatus = useWebSocketStatus();

  const updateVertexSelection = useCallback(
    (
      next: Set<string>,
      opts?: { preserveDevices?: boolean; preserveConnections?: boolean }
    ) => {
      if (onSelectedVerticesChange) {
        onSelectedVerticesChange(next, opts);
        return;
      }
      onSelectVertex?.(next, opts);
    },
    [onSelectVertex, onSelectedVerticesChange]
  );

  const clearVertexSelection = useCallback(
    (opts?: { preserveDevices?: boolean; preserveConnections?: boolean }) => {
      updateVertexSelection(new Set(), {
        preserveDevices: true,
        preserveConnections: true,
        ...opts,
      });
    },
    [updateVertexSelection]
  );

  // Drawing interaction state
  const [drawingInProgress, setDrawingInProgress] = useState<{
    type: "rectangle" | "textbox" | "arrow" | "shape" | "line";
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Use activeLayer from props or fallback to store
  const activeLayerStore = useStore((s) => s.ui.activeLayer);
  const activeLayerResolved = activeLayerProp ?? activeLayerStore;

  const devices = graph.devices;
  const deviceVertices = graph.deviceVertices ?? [];
  const verticesById = useMemo(
    () => Object.fromEntries(deviceVertices.map((v) => [v.id, v])),
    [deviceVertices]
  );
  const deviceMap = useMemo(
    () => new Map(devices.map((d) => [d.id, d] as const)),
    [devices]
  );
  const prevDevicesRef = useRef<Device[]>(devices);

  useEffect(() => {
    const prevDevices = prevDevicesRef.current;
    const prevIds = new Set(prevDevices.map((d) => d.id));
    const prevPortIds = new Set(
      prevDevices.flatMap((d) => (d.ports ?? []).map((p) => p.id).filter(Boolean))
    );
    const prevNetboxTokens = new Set(prevDevices.flatMap((d) => getNetboxIdentityTokens(d)));

    const seenIds = new Set<string>();
    let changed = false;

    const nextDevices = graph.devices.map((device) => {
      const isDuplicateId = seenIds.has(device.id);
      const isNew = !prevIds.has(device.id);
      const portIds = (device.ports ?? []).map((p) => p.id).filter(Boolean);
      const hasPortOverlap = isNew && portIds.some((id) => prevPortIds.has(id));
      const netboxTokens = getNetboxIdentityTokens(device);
      const hasNetboxOverlap = isNew && netboxTokens.some((token) => prevNetboxTokens.has(token));

      if (!isDuplicateId && !hasPortOverlap && !hasNetboxOverlap) {
        seenIds.add(device.id);
        return device;
      }

      const nextDeviceId = newId();
      const base = stripNetboxIdentity(device);
      const nextPorts = (device.ports ?? []).map((port) => ({
        ...port,
        id: newId(),
        ...((port as any).deviceId ? { deviceId: nextDeviceId } : {}),
      }));
      const customName = base.customName === device.id ? "Device" : base.customName ?? "Device";

      changed = true;
      seenIds.add(nextDeviceId);
      return {
        ...base,
        id: nextDeviceId,
        customName,
        ports: nextPorts,
      };
    });

    if (changed) {
      onChange({ ...graph, devices: nextDevices }, { skipHistory: true, markDirty: true });
    }

    prevDevicesRef.current = graph.devices;
  }, [graph, onChange]);

  const activeLayer = useStore((state) => state.ui.activeLayer);
  const hideVertexLines = useStore((state) => state.ui.hideVertexLines);
  const hideVertexStems = useStore((state) => state.ui.hideVertexStems);
  const setActiveLayer = useStore((state) => state.setActiveLayer);
  const { roles: netboxRoles } = useNetboxRegistry();

  const roleColorLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const bySlug = new Map<string, string>();
    (netboxRoles || []).forEach((role) => {
      const color = normalizeHexColor((role as any)?.color ?? (role as any)?.colour ?? null);
      if (!color) return;
      if (role.id != null) byId.set(String(role.id), color);
      const slug = (role.slug || role.name || (role as any)?.label || (role as any)?.display || "")
        .toString()
        .toLowerCase();
      if (slug) bySlug.set(slug, color);
    });
    return { byId, bySlug };
  }, [netboxRoles]);

  const resolveRoleColorFromRegistry = useCallback(
    (role?: { id?: number | string | null; slug?: string | null; name?: string | null } | string | number | null) => {
      if (!role) return null;
      if (typeof role === "string" || typeof role === "number") {
        const asString = String(role);
        const byIdDirect = roleColorLookup.byId.get(asString);
        if (byIdDirect) return byIdDirect;
        const slugDirect = asString.toLowerCase();
        if (slugDirect && roleColorLookup.bySlug.has(slugDirect)) {
          return roleColorLookup.bySlug.get(slugDirect) ?? null;
        }
      }
      const byId = (role as any).id != null ? roleColorLookup.byId.get(String((role as any).id)) : null;
      if (byId) return byId;
      const slug = ((role as any).slug || (role as any).name || (role as any)?.value || (role as any)?.label || "")
        .toString()
        .toLowerCase();
      if (slug && roleColorLookup.bySlug.has(slug)) {
        return roleColorLookup.bySlug.get(slug) ?? null;
      }
      return null;
    },
    [roleColorLookup],
  );

  const visiblePortsByDevice = useMemo(() => {
    const map = new Map<string, Port[]>();
    for (const d of devices) {
      const ports = (d.ports ?? []).filter((p) => {
        // If the port has explicit tags, use those for layer visibility
        if (p.tags && p.tags.length > 0) {
          if (p.tags.includes(activeLayer as any)) return true;
          if (extraVisibleLayers && extraVisibleLayers.size > 0) {
            for (const layer of extraVisibleLayers) {
              if (p.tags.includes(layer as any)) return true;
            }
          }
          return false;
        }
        // Otherwise fall back to family-based heuristic
        const family = p.family || p.type || p.name;
        if (isFamilyInLayer(family, activeLayer)) return true;
        if (extraVisibleLayers && extraVisibleLayers.size > 0) {
          for (const layer of extraVisibleLayers) {
            if (isFamilyInLayer(family, layer)) return true;
          }
        }
        return false;
      });
      map.set(d.id, ports);
    }
    return map;
  }, [devices, activeLayer, extraVisibleLayers]);

  const visiblePortIds = useMemo(() => {
    const set = new Set<string>();

    visiblePortsByDevice.forEach((ports, deviceId) => {
      ports.forEach((p) => {
        const key = makePortKey(deviceId, p.id ?? null, p.name ?? null);
        if (key) {
          set.add(key);
        }
      });
    });

    return set;
  }, [visiblePortsByDevice]);

  const visibleConnections = useMemo(
    () =>
      (graph.connections ?? []).filter((c) => {
        const fromKey = makePortKey(c.from.deviceId, c.from.portId ?? null, c.from.portName);
        const toKey = makePortKey(c.to.deviceId, c.to.portId ?? null, c.to.portName);

        if (!fromKey || !toKey) return false;

        return visiblePortIds.has(fromKey) && visiblePortIds.has(toKey);
      }),
    [graph.connections, visiblePortIds]
  );

  const selectedConnectionId = useMemo(() => {
    const first = selectedConnIds?.values().next();
    if (!first || first.done) return null;
    return first.value ?? null;
  }, [selectedConnIds]);

  const focusedPortSet = useMemo(
    () => new Set(focusedPorts ?? []),
    [focusedPorts]
  );

  // Video Flow signal tracing - compute the full signal path
  const videoFlowPath = useMemo(() => {
    if (!videoFlowHighlight) return { connectionIds: new Set<string>(), portKeys: new Set<string>() };

    const connectionIds = new Set<string>();
    const portKeys = new Set<string>();
    const visitedPorts = new Set<string>(); // To prevent infinite loops

    // Helper to trace from a specific port
    const traceFromPort = (deviceId: string, portId: string, direction: "forward" | "backward") => {
      const portKey = `${deviceId}:${portId}`;
      if (visitedPorts.has(portKey)) return;
      visitedPorts.add(portKey);
      portKeys.add(portKey);

      const device = graph.devices.find((d) => d.id === deviceId);
      if (!device) return;

      const port = device.ports?.find((p) => p.id === portId);
      if (!port) return;

      // Find connections involving this port
      const connections = graph.connections.filter((c) => {
        const fromMatch = c.from.deviceId === deviceId && (c.from.portId === portId || c.from.portName === port.name);
        const toMatch = c.to.deviceId === deviceId && (c.to.portId === portId || c.to.portName === port.name);
        return fromMatch || toMatch;
      });

      for (const conn of connections) {
        connectionIds.add(conn.id);

        // Determine the other end of the connection
        const isFrom = conn.from.deviceId === deviceId && (conn.from.portId === portId || conn.from.portName === port.name);
        const otherEnd = isFrom ? conn.to : conn.from;

        // Add the other port to the path
        const otherDevice = graph.devices.find((d) => d.id === otherEnd.deviceId);
        const otherPort = otherDevice?.ports?.find(
          (p) => (otherEnd.portId && p.id === otherEnd.portId) || p.name === otherEnd.portName
        );

        if (otherPort) {
          const otherPortKey = `${otherEnd.deviceId}:${otherPort.id}`;
          portKeys.add(otherPortKey);

          // Check for cross-points in the other device
          const crossPoints = Array.isArray(otherDevice?.crossPoints) ? otherDevice.crossPoints : [];
          for (const xp of crossPoints) {
            // If signal comes into an input port, check if there's a cross-point routing to an output
            if (getPortDirection(otherPort) === "IN" && xp.fromPortId === otherPort.id) {
              traceFromPort(otherEnd.deviceId, xp.toPortId, "forward");
            }
            // If we're going backward and hit an output, check if there's a cross-point from an input
            if (getPortDirection(otherPort) === "OUT" && xp.toPortId === otherPort.id) {
              traceFromPort(otherEnd.deviceId, xp.fromPortId, "backward");
            }
          }
        }
      }

      // Also check cross-points within the starting device
      const crossPoints = Array.isArray(device.crossPoints) ? device.crossPoints : [];
      for (const xp of crossPoints) {
        if (getPortDirection(port) === "IN" && xp.fromPortId === portId) {
          // This input goes to an output via cross-point
          traceFromPort(deviceId, xp.toPortId, "forward");
        }
        if (getPortDirection(port) === "OUT" && xp.toPortId === portId) {
          // This output is fed from an input via cross-point
          traceFromPort(deviceId, xp.fromPortId, "backward");
        }
      }
    };

    // Start tracing from the highlighted port
    traceFromPort(videoFlowHighlight.deviceId, videoFlowHighlight.portId, "forward");
    traceFromPort(videoFlowHighlight.deviceId, videoFlowHighlight.portId, "backward");

    return { connectionIds, portKeys };
  }, [videoFlowHighlight, graph.devices, graph.connections]);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);

  const viewport = useMemo<Viewport>(() => ({ pan, zoom }), [pan, zoom]);

  useEffect(() => {
    setConnIdsSafe(selectedConnIds ?? new Set<string>());
  }, [selectedConnIds]);

  const updateConnectionSelection = useCallback(
    (next: Set<string>, opts?: { preserveDevices?: boolean }) => {
      setConnIdsSafe(next);
      onSelectedConnectionsChange(next, opts);
    },
    [onSelectedConnectionsChange]
  );

  const handlePatchPanelApply = useCallback(
    ({
      patchPanelsByConnection,
    }: {
      patchPanelsByConnection: Record<string, PatchPanelInsert>;
    }) => {
      onChange(
        {
          ...graph,
          connections: graph.connections.map((conn) => {
            const patchPanel = patchPanelsByConnection[conn.id];
            if (!patchPanel) return conn;
            return { ...conn, patchPanel };
          }),
        },
        { markDirty: true },
      );
      onPatchPanelClose?.();
    },
    [graph, onChange, onPatchPanelClose],
  );

  const vertexCrosspoints = useMemo(() => {
    // Show crosspoint labels when vertex lines are globally hidden OR
    // when specific connections are auto-hidden (source right of target).
    const elements: React.ReactNode[] = [];
    deviceVertices.forEach((vertex) => {
      const dev = deviceMap.get(vertex.deviceId);
      if (!dev) return;

      const vertexConnections = visibleConnections.filter(
        (c) => c.sourceVertexId === vertex.id || c.targetVertexId === vertex.id
      );
      if (!vertexConnections.length) return;

      vertexConnections.forEach((conn) => {
        const fromDev = deviceMap.get(conn.from.deviceId);
        const toDev = deviceMap.get(conn.to.deviceId);
        const fromPort = findPort(fromDev, conn.from);
        const toPort = findPort(toDev, conn.to);
        if (!fromDev || !toDev || !fromPort || !toPort) return;

        // Only show crosspoint labels when lines are hidden for this connection
        const hasVertex = Boolean(conn.sourceVertexId || conn.targetVertexId);
        const sourceRightOfTarget = hasVertex && fromDev.x + fromDev.w / 2 > toDev.x + toDev.w / 2;
        if (!hideVertexLines && !pointerCableIds?.has(conn.id) && !sourceRightOfTarget) return;

        const isSourceSide = conn.sourceVertexId === vertex.id;

        const fromPorts = visiblePortsByDevice.get(fromDev.id) ?? fromDev.ports ?? [];
        const toPorts = visiblePortsByDevice.get(toDev.id) ?? toDev.ports ?? [];
        const portPos = isSourceSide
          ? getPortWorldPosition(fromDev, fromPort, fromPorts)
          : getPortWorldPosition(toDev, toPort, toPorts);

        const attach = { x: vertex.x, y: portPos.y };
        const screen = worldToScreen(attach, viewport);

        // Vertex label: prefer cable label (e.g. DV0601), fallback to local port name.
        // Never show UUID-looking text.
        const preferredCableLabel =
          typeof conn.label === "string" &&
          conn.label.trim() &&
          !looksLikeUuid(conn.label)
            ? conn.label.trim()
            : "";

        const localPortLabel = isSourceSide ? fromPort.name : toPort.name;
        const labelText = preferredCableLabel || localPortLabel;

        // remote label should use human device name, never device.id UUID
        const remoteDev = isSourceSide ? toDev : fromDev;
        const remotePort = isSourceSide ? toPort : fromPort;
        const remoteText = `${deviceUiLabel(remoteDev)} / ${remotePort.name}`;
        // Use "><" for IP/network ports (bidirectional), ">" for everything else.
        // Never use "<" — signal always flows into the cable, shown as ">".
        const isIpPort =
          fromPort.kind === "ip" || toPort.kind === "ip" ||
          (fromPort.type && /\b(RJ45|ETHERNET|NETWORK|BASET|DANTE|RAVENNA|AES67)\b/i.test(String(fromPort.type))) ||
          (toPort.type && /\b(RJ45|ETHERNET|NETWORK|BASET|DANTE|RAVENNA|AES67)\b/i.test(String(toPort.type)));
        const arrow = isIpPort ? "><" : ">";

        const isActiveById = selectedConnectionId === conn.id;
        let isActive = isActiveById;
        if (focusedPortSet.size > 0) {
          const srcKey = makePortKey(
            conn.from.deviceId,
            conn.from.portId ?? null,
            conn.from.portName
          );
          const dstKey = makePortKey(
            conn.to.deviceId,
            conn.to.portId ?? null,
            conn.to.portName
          );
          if (srcKey && dstKey && focusedPortSet.has(srcKey) && focusedPortSet.has(dstKey)) {
            isActive = true;
          }
        }
        const scale = viewport.zoom;
        const compensated = scale * portCompensationFactor(scale);
        const offsetX = (vertex.side === "right" ? 6 : -6) * compensated;
        const alignStyle = vertex.side === "right"
          ? { transform: "translateY(-50%)" }
          : { transform: "translateX(-100%) translateY(-50%)" };
        const fontSize = PORT_FONT * compensated;
        const gap = 4 * compensated;
        const buttonSize = 12 * compensated;

        elements.push(
          <div
            key={conn.id + "-" + vertex.id}
            className={`absolute flex items-center ${
              isActive ? "text-emerald-300" : "text-emerald-200"
            }`}
            style={{
              left: screen.x + offsetX,
              top: screen.y,
              pointerEvents: "auto",
              fontSize,
              gap,
              ...alignStyle,
            }}
            onMouseDown={(e) => {
              // prevent vertex from also handling this click
              e.stopPropagation();
            }}
          >
            <button
              type="button"
              className={`rounded-[2px] border transition-colors ${
                isActive
                  ? "bg-lime-400 border-lime-500 shadow-[0_0_4px_rgba(190,242,100,.8)]"
                  : "bg-slate-800 border-emerald-500 hover:bg-emerald-500"
              }`}
              style={{ width: buttonSize, height: buttonSize }}
              onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                updateConnectionSelection(new Set([conn.id]));
                clearVertexSelection({ preserveDevices: true, preserveConnections: true });
                const sourceKey = makePortKey(
                  conn.from.deviceId,
                  conn.from.portId ?? null,
                  conn.from.portName
                );
                const targetKey = makePortKey(
                  conn.to.deviceId,
                  conn.to.portId ?? null,
                  conn.to.portName
                );
                const keys = [sourceKey, targetKey].filter(Boolean) as string[];
                onFocusedPortsChange(keys);
              }}
            />

            {isSourceSide ? (
              <>
                {/* DV0601 */}
                <span className="text-cyan-300 whitespace-nowrap">{labelText}</span>
                {/* "> CCU.07 / UHD-A" or ">< CCU.07 / UHD-A" for IP */}
                <span className="text-sky-200 whitespace-nowrap">
                  {arrow} {remoteText}
                </span>
              </>
            ) : (
              <>
                {/* "CCU.08 / UHD-A >" or "CCU.08 / UHD-A ><" for IP */}
                <span className="text-sky-200 whitespace-nowrap">
                  {remoteText} {arrow}
                </span>
                {/* "DV0601" */}
                <span className="text-cyan-300 whitespace-nowrap">{labelText}</span>
              </>
            )}
          </div>
        );
      });
    });

    return elements.length > 0 ? elements : null;
    }, [
      deviceVertices,
      deviceMap,
      devices,
      hideVertexLines,
      pointerCableIds,
      focusedPortSet,
      clearVertexSelection,
      onFocusedPortsChange,
      selectedConnectionId,
      updateConnectionSelection,
      viewport,
      visibleConnections,
      visiblePortsByDevice,
    ]);

  type LabelAnchor = { point: { x: number; y: number }; side: DeviceVertex["side"] };
  type LabelLayout = {
    text: string;
    stubStart: Point;
    stubEnd: Point;
    textPoint: Point;
    textAnchor: "start" | "end";
  };

  type ConnectionPath = { d: string; thin?: boolean };
  type ConnectionGeometry = {
    paths: ConnectionPath[];
    fromLabel: LabelAnchor | null;
    toLabel: LabelAnchor | null;
  };

  function normalizeVector(dx: number, dy: number) {
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  function distance(a: Point, b: Point) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function endpointDirection(
    segments: Point[][],
    endpoint: Point,
    side: "from" | "to",
    fallbackSide: "left" | "right"
  ) {
    const tolerance = 0.5;
    let chosen: Point[] | null = null;
    for (const pts of segments) {
      if (!pts.length) continue;
      const start = pts[0];
      const end = pts[pts.length - 1];
      if (side === "from" && distance(start, endpoint) <= tolerance) {
        chosen = pts;
        break;
      }
      if (side === "to" && distance(end, endpoint) <= tolerance) {
        chosen = pts;
        break;
      }
    }
    if (!chosen && segments.length) {
      chosen = side === "from" ? segments[0] : segments[segments.length - 1];
    }
    if (chosen && chosen.length >= 2) {
      if (side === "from") {
        return normalizeVector(chosen[1].x - chosen[0].x, chosen[1].y - chosen[0].y);
      }
      const last = chosen.length - 1;
      return normalizeVector(
        chosen[last - 1].x - chosen[last].x,
        chosen[last - 1].y - chosen[last].y
      );
    }
    return fallbackSide === "right" ? { x: 1, y: 0 } : { x: -1, y: 0 };
  }

  function buildEndpointLabelLayout(
    conn: GraphState["connections"][number],
    dev: Device | undefined,
    end: ConnectionEnd,
    side: "from" | "to",
    endpoint: Point,
    segments: Point[][],
    fallbackSide: "left" | "right"
  ): LabelLayout | null {
    const text = endPortLabel(conn, dev, end, side);
    if (!text) return null;
    const dir = endpointDirection(segments, endpoint, side, fallbackSide);
    let normal = { x: -dir.y, y: dir.x };
    if (normal.y > 0) {
      normal = { x: -normal.x, y: -normal.y };
    }
    const stubLen = 10;
    const textGap = 4;
    const normalOffset = 6;
    const stubStart = endpoint;
    const stubEnd = {
      x: endpoint.x + dir.x * stubLen,
      y: endpoint.y + dir.y * stubLen,
    };
    const textPoint = {
      x: endpoint.x + dir.x * (stubLen + textGap) + normal.x * normalOffset,
      y: endpoint.y + dir.y * (stubLen + textGap) + normal.y * normalOffset,
    };
    const textAnchor = dir.x >= 0 ? "start" : "end";
    return { text, stubStart, stubEnd, textPoint, textAnchor };
  }

  function buildConnectionGeometry(
    c: typeof visibleConnections[number]
  ): ConnectionGeometry | null {
    const Adev = deviceMap.get(c.from.deviceId);
    const Bdev = deviceMap.get(c.to.deviceId);
    const Aports = visiblePortsByDevice.get(Adev?.id ?? "") ?? Adev?.ports ?? [];
    const Bports = visiblePortsByDevice.get(Bdev?.id ?? "") ?? Bdev?.ports ?? [];
    const Aport = resolvePortForDevice(Adev, c.from, Aports);
    const Bport = resolvePortForDevice(Bdev, c.to, Bports);

    if (!Adev || !Bdev) return null;

    const A = Aport ? getPortWorldPosition(Adev, Aport, Aports) : deviceCenter(Adev);
    const B = Bport ? getPortWorldPosition(Bdev, Bport, Bports) : deviceCenter(Bdev);

    // Loopback connection: both endpoints on the same device → straight line inside the device
    if (c.isLoop && Adev.id === Bdev.id) {
      const d = `M ${A.x},${A.y} L ${B.x},${B.y}`;
      return { paths: [{ d }], fromLabel: null, toLabel: null };
    }

    const fromVertex = c.sourceVertexId ? verticesById[c.sourceVertexId] ?? null : null;
    const toVertex = c.targetVertexId ? verticesById[c.targetVertexId] ?? null : null;
    const hasVertexRouting = Boolean(fromVertex || toVertex);

    const fromLabel: LabelAnchor | null = fromVertex
      ? { point: { x: fromVertex.x, y: A.y }, side: fromVertex.side }
      : null;
    const toLabel: LabelAnchor | null = toVertex
      ? { point: { x: toVertex.x, y: B.y }, side: toVertex.side }
      : null;

    // Auto-hide vertex lines when source device is to the right of the target.
    // This mimics the "vertex lines hidden" behaviour per-connection:
    // when the OUT device sits on the right and the IN device on the left,
    // the cross-vertex segment is hidden so cables are not drawn backwards.
    const sourceRightOfTarget =
      hasVertexRouting && Adev.x + Adev.w / 2 > Bdev.x + Bdev.w / 2;

    if ((hideVertexLines || pointerCableIds?.has(c.id) || sourceRightOfTarget) && hasVertexRouting) {
      const paths: ConnectionPath[] = [];
      if (fromVertex) {
        paths.push({
          d: pathFromPoints([A, { x: fromVertex.x, y: A.y }]),
          thin: true,
        });
      }

      if (toVertex) {
        paths.push({
          d: pathFromPoints([{ x: toVertex.x, y: B.y }, B]),
          thin: true,
        });
      }

      return { paths, fromLabel, toLabel };
    }

    if (hasVertexRouting) {
      const points = buildVertexConnectionPoints(A, B, fromVertex, toVertex);
      return { paths: [{ d: pathFromPoints(points) }], fromLabel, toLabel };
    }

    const midX = (A.x + B.x) / 2;
    const d = `M ${A.x},${A.y} C ${midX},${A.y} ${midX},${B.y} ${B.x},${B.y}`;
    return { paths: [{ d }], fromLabel, toLabel };
  }

  function getConnectionPoints(
    c: typeof visibleConnections[number]
  ): { points: { x: number; y: number }[]; A: { x: number; y: number }; B: { x: number; y: number } } | null {
    const Adev = deviceMap.get(c.from.deviceId);
    const Bdev = deviceMap.get(c.to.deviceId);
    const Aports = visiblePortsByDevice.get(Adev?.id ?? "") ?? Adev?.ports ?? [];
    const Bports = visiblePortsByDevice.get(Bdev?.id ?? "") ?? Bdev?.ports ?? [];
    const Aport = resolvePortForDevice(Adev, c.from, Aports);
    const Bport = resolvePortForDevice(Bdev, c.to, Bports);

    if (!Adev || !Bdev) return null;

    const A = Aport ? getPortWorldPosition(Adev, Aport, Aports) : deviceCenter(Adev);
    const B = Bport ? getPortWorldPosition(Bdev, Bport, Bports) : deviceCenter(Bdev);

    // Loop connections: straight line inside the device
    if (c.isLoop && Adev.id === Bdev.id) {
      return { points: [A, B], A, B };
    }

    const fromVertex = c.sourceVertexId ? verticesById[c.sourceVertexId] ?? null : null;
    const toVertex = c.targetVertexId ? verticesById[c.targetVertexId] ?? null : null;
    const hasVertexRouting = Boolean(fromVertex || toVertex);

    const points = hasVertexRouting
      ? buildVertexConnectionPoints(A, B, fromVertex, toVertex)
      : sampleCurvePoints(A, B);

    return { points, A, B };
  }

  function sampleCurvePointsWithControlPoints(
    A: { x: number; y: number },
    c1: { x: number; y: number },
    c2: { x: number; y: number },
    B: { x: number; y: number },
  ) {
    const steps = 32;
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x =
        mt * mt * mt * A.x +
        3 * mt * mt * t * c1.x +
        3 * mt * t * t * c2.x +
        t * t * t * B.x;
      const y =
        mt * mt * mt * A.y +
        3 * mt * mt * t * c1.y +
        3 * mt * t * t * c2.y +
        t * t * t * B.y;
      points.push({ x, y });
    }
    return points;
  }

  function sampleCurvePoints(A: { x: number; y: number }, B: { x: number; y: number }) {
    const midX = (A.x + B.x) / 2;
    const c1 = { x: midX, y: A.y };
    const c2 = { x: midX, y: B.y };
    const steps = 32;
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x =
        mt * mt * mt * A.x +
        3 * mt * mt * t * c1.x +
        3 * mt * t * t * c2.x +
        t * t * t * B.x;
      const y =
        mt * mt * mt * A.y +
        3 * mt * mt * t * c1.y +
        3 * mt * t * t * c2.y +
        t * t * t * B.y;
      points.push({ x, y });
    }
    return points;
  }

  function splitPolylineAtT(points: { x: number; y: number }[], t: number) {
    if (points.length < 2) return null;
    const clampedT = Math.max(0, Math.min(1, t));
    const lengths: number[] = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      const len = Math.hypot(dx, dy);
      lengths.push(len);
      total += len;
    }
    if (total === 0) return null;
    const target = total * clampedT;
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      const len = lengths[i - 1];
      if (acc + len >= target) {
        const ratio = len === 0 ? 0 : (target - acc) / len;
        const a = points[i - 1];
        const b = points[i];
        const x = a.x + (b.x - a.x) * ratio;
        const y = a.y + (b.y - a.y) * ratio;
        const before = [...points.slice(0, i), { x, y }];
        const after = [{ x, y }, ...points.slice(i)];
        const tangentLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const tangent = { x: (b.x - a.x) / tangentLen, y: (b.y - a.y) / tangentLen };
        return { before, after, point: { x, y }, tangent };
      }
      acc += len;
    }
    const last = points[points.length - 1];
    const prev = points[points.length - 2];
    const tangentLen = Math.hypot(last.x - prev.x, last.y - prev.y) || 1;
    const tangent = { x: (last.x - prev.x) / tangentLen, y: (last.y - prev.y) / tangentLen };
    return { before: points, after: [last], point: last, tangent };
  }

  function polylineLength(points: { x: number; y: number }[]) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return total;
  }

  function getMainRunPoints(points: { x: number; y: number }[]) {
    if (points.length < 3) return null;
    const AXIS_EPS = 1e-6;
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const next = points[i + 1];
      const prevAxis =
        Math.abs(prev.x - curr.x) < AXIS_EPS
          ? "v"
          : Math.abs(prev.y - curr.y) < AXIS_EPS
          ? "h"
          : null;
      const nextAxis =
        Math.abs(curr.x - next.x) < AXIS_EPS
          ? "v"
          : Math.abs(curr.y - next.y) < AXIS_EPS
          ? "h"
          : null;
      if (!prevAxis || !nextAxis || prevAxis === nextAxis) continue;
      return points.slice(0, i + 1);
    }
    return null;
  }

  function getPatchPanelIndex(pick: PatchPanelInsert["in"] | PatchPanelInsert["out"]) {
    const index = pick?.index ?? (pick as any)?.port;
    if (!pick?.row || index == null) return null;
    return { row: pick.row, index };
  }

  function getPatchPanelName(patchPanel?: PatchPanelInsert | null) {
    return patchPanel?.ppNetboxDeviceName || patchPanel?.netboxDeviceName || "Patch Panel";
  }

  function tForPointOnPolyline(points: { x: number; y: number }[], p: { x: number; y: number }) {
    if (points.length < 2) return 0;
    const segmentLengths: number[] = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      segmentLengths.push(len);
      total += len;
    }
    if (total === 0) return 0;
    let closest = { dist: Number.POSITIVE_INFINITY, length: 0 };
    let accumulated = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const proj = projectPointOnSegment(a.x, a.y, b.x, b.y, p.x, p.y);
      const dx = p.x - proj.x;
      const dy = p.y - proj.y;
      const dist = dx * dx + dy * dy;
      if (dist < closest.dist) {
        closest = {
          dist,
          length: accumulated + proj.t * segmentLengths[i - 1],
        };
      }
      accumulated += segmentLengths[i - 1];
    }
    return Math.max(0, Math.min(1, closest.length / total));
  }

  const debugMainRunLoggedRef = useRef(false);

  function splitPolylineAtMainRun(
    points: { x: number; y: number }[],
    t: number,
    connectionId?: string
  ) {
    const mainRunPoints = getMainRunPoints(points);
    const runPoints = mainRunPoints ?? points;
    const splitOnRun = splitPolylineAtT(runPoints, t);
    if (!splitOnRun) return null;
    const split = mainRunPoints
      ? splitPolylineAtT(points, tForPointOnPolyline(points, splitOnRun.point)) ?? splitOnRun
      : splitOnRun;
    if (DEBUG_PATCH_PANEL_MAINRUN && !debugMainRunLoggedRef.current) {
      debugMainRunLoggedRef.current = true;
      console.debug("[patch-panel] mainRunLength vs fullLength", {
        connectionId,
        mainRunLength: polylineLength(runPoints),
        fullLength: polylineLength(points),
      });
    }
    return split;
  }

  // --- Route drawing (draft) ---
  const [routeDraft, setRouteDraft] = useState<null | { points: RoutePoint[] }>(
    null
  );
  const [cursorRoute, setCursorRoute] = useState<null | { x: number; y: number }>(
    null
  );

  // --- Route selection ---
  const [selectedRouteSeg, setSelectedRouteSeg] =
    useState<null | { routeId: string; segIndex: number }>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  // selected anchor
  const [selectedAnchor, setSelectedAnchor] =
    useState<null | { routeId: string; anchorId: string }>(null);

  // pending anchor when chaining anchor -> anchor (Pick/E mode)
  const [pendingAnchor, setPendingAnchor] =
    useState<null | { routeId: string; anchorId: string }>(null);

  // drag-move entire route
  const [routeMove, setRouteMove] = useState<null | {
    routeId: string;
    start: { x: number; y: number };
    origPoints: RoutePoint[];
  }>(null);

  // drag a single route vertex
  const [routePointDrag, setRoutePointDrag] = useState<
    | null
    | {
        routeId: string;
        pointIndex: number;
        startWorldX: number;
        startWorldY: number;
        originalPointX: number;
        originalPointY: number;
      }
  >(null);

  const routeDragHistoryPushed = useRef(false);

  const deviceDragHistoryPushed = useRef(false);
  const vertexDragHistoryPushed = useRef(false);
  const resizeHistoryPushed = useRef(false);

  // resize FREE end of a vertical segment (V*)
  const [vertResize, setVertResize] = useState<null | {
    routeId: string;
    pointIndex: number;      // 0 or pts.length - 1
    startClientY: number;    // screen coords for consistent dx/dy at any zoom
    origY: number;           // original Y of the endpoint
  }>(null);

  // Marquee (area selection in world coords)
  const [marqueeStart, setMarqueeStart] = useState<Point | null>(null);
  const [marqueeCurrent, setMarqueeCurrent] = useState<Point | null>(null);
  const [isMarqueeActive, setIsMarqueeActive] = useState(false);

  // Connect (OUT → IN)
  const [pending, setPending] =
    useState<
      null | { from: { deviceId: string; portName: string; portId?: string } }
    >(null);
  const [cursorWorld, setCursorWorld] = useState<null | { x: number; y: number }>(
    null
  );

  // Port compatibility warning modal state
  const [compatWarning, setCompatWarning] = useState<null | {
    reason: string;
    fromEnd: ConnectionEnd;
    toEnd: ConnectionEnd;
    color: string;
  }>(null);

  const ensureRouteHistoryCheckpoint = useCallback(() => {
    if (routeDragHistoryPushed.current) return;
    onHistoryCheckpoint?.();
    routeDragHistoryPushed.current = true;
  }, [onHistoryCheckpoint]);

  const markHistoryComplete = useCallback(() => {
    onHistoryComplete?.();
  }, [onHistoryComplete]);

  function resolvePortForDevice(
    dev: Device | undefined,
    end: { portId?: string | null; portName?: string },
    portsOverride?: Port[]
  ) {
    if (!dev) return undefined;
    const ports = portsOverride ?? dev.ports ?? [];
    if (end.portId) {
      const byId = ports.find((p) => p.id === end.portId);
      if (byId) return byId;
    }
    if (end.portName) {
      const byName = ports.find((p) => p.name === end.portName);
      if (byName) return byName;
    }
    return undefined;
  }

  function getDeviceVertexForConnection(
    device?: Device,
    other?: Device,
    explicitId?: string | null
  ): DeviceVertex | null {
    if (!device) return null;
    if (explicitId) {
      const byId = deviceVertices.find((v) => v.id === explicitId);
      if (byId) return byId;
    }
    const candidates = deviceVertices.filter((v) => v.deviceId === device.id);
    if (!candidates.length) return null;
    if (!other) return candidates[0];

    const centerX = (device.x ?? 0) + (device.w ?? BOX_W) / 2;
    const otherX = (other?.x ?? 0) + (other?.w ?? BOX_W) / 2;
    const preferredSide = otherX >= centerX ? "right" : "left";

    return candidates.find((v) => v.side === preferredSide) ?? candidates[0];
  }

  function findPort(device: Device | undefined, end: ConnectionEnd) {
    if (!device) return undefined;
    return (device.ports ?? []).find(
      (p) => (end.portId && p.id === end.portId) || p.name === end.portName
    );
  }

  function deviceUiLabel(d?: Device): string {
    if (!d) return "";
    const ui = getDeviceUiName(d);
    const name = (d as any)?.name;
    return (ui && !looksLikeUuid(ui) ? ui : "") ||
      (name && !looksLikeUuid(name) ? String(name) : "") ||
      "";
  }

  function cableLabelForSide(conn: GraphState["connections"][number], side: "from" | "to") {
    const baseLabel = typeof conn.label === "string" ? conn.label.trim() : "";
    const splitLabel =
      typeof conn.patchPanel?.splitLabel === "string" ? conn.patchPanel.splitLabel.trim() : "";
    if (conn.patchPanel?.enabled && splitLabel) {
      return side === "from" ? baseLabel : splitLabel;
    }
    return baseLabel;
  }

  function endPortLabel(
    conn: GraphState["connections"][number],
    dev: Device | undefined,
    end: ConnectionEnd,
    side: "from" | "to"
  ): string {
    const p = findPort(dev, end);
    const typeLabel = (conn.type || conn.connectionType || formatPortTypeLabel(p) || "").trim();
    const cableLabel = cableLabelForSide(conn, side);
    const fallback = end.portName ? String(end.portName) : "";
    const out =
      typeLabel && cableLabel
        ? `${typeLabel} / ${cableLabel}`
        : typeLabel || cableLabel || fallback;
    return looksLikeUuid(out) ? "" : out;
  }

  // convert client coords -> world coords
  function clientToWorld(
    e: MouseEvent | PointerEvent | React.MouseEvent | React.PointerEvent,
    vp: Viewport
  ) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const native = "nativeEvent" in e ? (e as React.MouseEvent).nativeEvent : e;
    return eventToCanvasPoint(native as MouseEvent, vp, rect);
  }

  function orthogonalFrom(a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    // default to the dominant axis
    return dx >= dy ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  }

  const EPS = 1e-6;
  function isVertical(a: {x:number,y:number}, b:{x:number,y:number}) {
    return Math.abs(a.x - b.x) < EPS;
  }

  /* ===== Marquee + cable hit helpers ===== */
  function normRect(x1: number, y1: number, x2: number, y2: number) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const right = Math.max(x1, x2);
    const bottom = Math.max(y1, y2);
    return { left, top, right, bottom };
  }
  function deviceIntersectsRect(
    device: Device,
    rect: { left: number; top: number; right: number; bottom: number }
  ) {
    const w = device.w ?? BOX_W;
    const h = device.h ?? BOX_H;
    const dx1 = device.x ?? 0;
    const dy1 = device.y ?? 0;
    const dx2 = dx1 + w;
    const dy2 = dy1 + h;

    return dx1 < rect.right && dx2 > rect.left && dy1 < rect.bottom && dy2 > rect.top;
  }
  function vertexIntersectsRect(
    vertex: DeviceVertex,
    rect: { left: number; top: number; right: number; bottom: number }
  ) {
    const pad = 10;
    const vx1 = vertex.x - pad;
    const vx2 = vertex.x + pad;
    const vy1 = Math.min(vertex.yTop, vertex.yBottom);
    const vy2 = Math.max(vertex.yTop, vertex.yBottom);

    return vx1 < rect.right && vx2 > rect.left && vy1 < rect.bottom && vy2 > rect.top;
  }
  function pointInRect(
    px: number,
    py: number,
    r: { left: number; top: number; right: number; bottom: number }
  ) {
    return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
  }
  function segIntersectsRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: { left: number; top: number; right: number; bottom: number }
  ) {
    // quick reject by bbox
    const minX = Math.min(x1, x2),
      maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2),
      maxY = Math.max(y1, y2);
    if (maxX < r.left || minX > r.right || maxY < r.top || minY > r.bottom)
      return false;

    // if any endpoint inside rect -> hit
    if (pointInRect(x1, y1, r) || pointInRect(x2, y2, r)) return true;

    // line vs each rect edge (Cohen–Sutherland-lite using orientation)
    function cross(
      ax: number,
      ay: number,
      bx: number,
      by: number,
      cx: number,
      cy: number
    ) {
      return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    }
    function segSeg(
      a1x: number,
      a1y: number,
      a2x: number,
      a2y: number,
      b1x: number,
      b1y: number,
      b2x: number,
      b2y: number
    ) {
      const d1 = cross(a1x, a1y, a2x, a2y, b1x, b1y);
      const d2 = cross(a1x, a1y, a2x, a2y, b2x, b2y);
      const d3 = cross(b1x, b1y, b2x, b2y, a1x, a1y);
      const d4 = cross(b1x, b1y, b2x, b2y, a2x, a2y);
      return d1 === 0 && d2 === 0
        ? // colinear -> rely on bbox overlap
          !(
            Math.max(a1x, a2x) < Math.min(b1x, b2x) ||
            Math.min(a1x, a2x) > Math.max(b1x, b2x) ||
            Math.max(a1y, a2y) < Math.min(b1y, b2y) ||
            Math.min(a1y, a2y) > Math.max(b1y, b2y)
          )
        : d1 * d2 <= 0 && d3 * d4 <= 0;
    }
    const { left, top, right, bottom } = r;
    return (
      segSeg(x1, y1, x2, y2, left, top, right, top) ||
      segSeg(x1, y1, x2, y2, right, top, right, bottom) ||
      segSeg(x1, y1, x2, y2, right, bottom, left, bottom) ||
      segSeg(x1, y1, x2, y2, left, bottom, left, top)
    );
  }

  function connectionSegmentsForSelection(c: typeof visibleConnections[number]) {
    const Adev = deviceMap.get(c.from.deviceId);
    const Bdev = deviceMap.get(c.to.deviceId);
    const Aports = visiblePortsByDevice.get(Adev?.id ?? "") ?? Adev?.ports ?? [];
    const Bports = visiblePortsByDevice.get(Bdev?.id ?? "") ?? Bdev?.ports ?? [];
    const Aport = resolvePortForDevice(Adev, c.from, Aports);
    const Bport = resolvePortForDevice(Bdev, c.to, Bports);

    if (!Adev || !Bdev) return [] as Point[][];

    const A = Aport ? getPortWorldPosition(Adev, Aport, Aports) : deviceCenter(Adev);
    const B = Bport ? getPortWorldPosition(Bdev, Bport, Bports) : deviceCenter(Bdev);

    const fromVertex = c.sourceVertexId ? verticesById[c.sourceVertexId] ?? null : null;
    const toVertex = c.targetVertexId ? verticesById[c.targetVertexId] ?? null : null;
    const hasVertexRouting = Boolean(fromVertex || toVertex);

    if ((hideVertexLines || pointerCableIds?.has(c.id)) && hasVertexRouting) {
      const segments: Point[][] = [];

      if (fromVertex) segments.push([A, { x: fromVertex.x, y: A.y }]);
      if (toVertex) segments.push([{ x: toVertex.x, y: B.y }, B]);

      return segments;
    }

    if (hasVertexRouting) {
      return [buildVertexConnectionPoints(A, B, fromVertex, toVertex)];
    }

    const sample: Point[] = [];
    const p0 = A;
    const p3 = B;
    const midX = (p0.x + p3.x) / 2;
    const p1 = { x: midX, y: p0.y };
    const p2 = { x: midX, y: p3.y };
    const STEPS = 24;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const mt = 1 - t;
      const x =
        mt * mt * mt * p0.x +
        3 * mt * mt * t * p1.x +
        3 * mt * t * t * p2.x +
        t * t * t * p3.x;
      const y =
        mt * mt * mt * p0.y +
        3 * mt * mt * t * p1.y +
        3 * mt * t * t * p2.y +
        t * t * t * p3.y;
      sample.push({ x, y });
    }

    return [sample];
  }

  function connectionIntersectsRect(
    c: typeof visibleConnections[number],
    rect: { left: number; top: number; right: number; bottom: number }
  ) {
    const segments = connectionSegmentsForSelection(c);
    if (!segments.length) return false;

    const { left, top, right, bottom } = rect;

    for (const pts of segments) {
      if (pts.length < 2) continue;

      const xCoords = pts.map((p) => p.x);
      const yCoords = pts.map((p) => p.y);
      const minX = Math.min(...xCoords);
      const maxX = Math.max(...xCoords);
      const minY = Math.min(...yCoords);
      const maxY = Math.max(...yCoords);

      const bboxIntersects = minX <= right && maxX >= left && minY <= bottom && maxY >= top;
      if (!bboxIntersects) continue;

      const anyInside = pts.some((p) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom);
      if (anyInside) return true;

      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        if (segIntersectsRect(a.x, a.y, b.x, b.y, rect)) return true;
      }
    }

    return false;
  }

  /** River geometry helpers (parametric anchors) */
  function segEndpoints(route: RouteShape, segIndex: number) {
    const a = route.points[segIndex];
    const b = route.points[segIndex + 1];
    if (!a || !b) return null;
    return { ax: a.x, ay: a.y, bx: b.x, by: b.y };
  }

  function anchorXY(route: RouteShape, anc: RouteAnchor) {
    const s = segEndpoints(route, anc.segIndex);
    if (!s) return { x: 0, y: 0 };
    const x = s.ax + (s.bx - s.ax) * anc.t;
    const y = s.ay + (s.by - s.ay) * anc.t;
    return { x, y };
  }

  /** Determine whether a route point should drag horizontally or vertically. */
  function pointDragKind(route: RouteShape, idx: number): "H" | "V" {
    const pts = route.points ?? [];
    const cur = pts[idx];
    const prev = pts[idx - 1];
    const next = pts[idx + 1];

    const EPS = 1e-6;
    const verticalAligned =
      (prev && Math.abs(prev.x - cur.x) < EPS) || (next && Math.abs(next.x - cur.x) < EPS);
    const horizontalAligned =
      (prev && Math.abs(prev.y - cur.y) < EPS) || (next && Math.abs(next.y - cur.y) < EPS);

    if (verticalAligned && !horizontalAligned) return "V";
    if (horizontalAligned && !verticalAligned) return "H";

    // If both directions exist (corner) or neither is aligned, fallback to the dominant delta.
    const ref = next || prev || cur;
    const dx = Math.abs((ref?.x ?? cur.x) - cur.x);
    const dy = Math.abs((ref?.y ?? cur.y) - cur.y);
    return dx >= dy ? "H" : "V";
  }

  // Remove an anchor by id (and clean cross refs)
  function removeAnchorById(routeId: string, anchorId: string) {
    const idxRoute = routes.findIndex((r) => r.id === routeId);
    if (idxRoute < 0) return;

    const rr = routes[idxRoute];
    const nextAnchors = (rr.anchors ?? []).filter((a) => a.id !== anchorId);
    // ALSO clean any cross mappings that referenced this anchor
    const nextCross = (rr.cross ?? []).filter(
      (c) => c.fromAnchorId !== anchorId && c.toAnchorId !== anchorId
    );

    const nextRoutes = routes.slice();
    nextRoutes[idxRoute] = { ...rr, anchors: nextAnchors, cross: nextCross };
    onRoutesChange(nextRoutes);
  }

  /** pick a nice t value so new point doesn't stack on others */
  function nextEvenT(existing: RouteAnchor[], segIndex: number) {
    const arr = existing
      .filter((a) => a.segIndex === segIndex)
      .map((a) => a.t)
      .sort((a, b) => a - b);
    if (arr.length === 0) return 0.5;
    let bestT = 0.5,
      bestGap = 0;
    let prev = 0;
    for (const tt of [...arr, 1]) {
      const mid = (prev + tt) / 2;
      const gap = tt - prev;
      if (gap > bestGap) {
        bestGap = gap;
        bestT = mid;
      }
      prev = tt;
    }
    return Math.max(0.02, Math.min(0.98, bestT));
  }

  /** Relabel all anchors on a segment by ascending t: A,B,C... (visually top→bottom or left→right) */
  function relabelSegment(route: RouteShape, segIndex: number): RouteShape {
    const anchors = [...(route.anchors ?? [])];
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const s = segEndpoints(route, segIndex);
    if (!s) return { ...route, anchors };

    const segAnch = anchors.filter((a) => a.segIndex === segIndex);

    // Sort visually (independent of path direction)
    segAnch.sort((a, b) => {
      const pa = anchorXY(route, a);
      const pb = anchorXY(route, b);
      const vertical = Math.abs(s.bx - s.ax) < Math.abs(s.by - s.ay);
      return vertical ? pa.y - pb.y : pa.x - pb.x;
    });

    // assign labels sequentially A, B, C, ...
    segAnch.forEach((a, idx) => {
      let n = idx;
      let label = "";
      do {
        label = letters[n % 26] + label;
        n = Math.floor(n / 26) - 1;
      } while (n >= 0);
      a.label = label;
    });

    return { ...route, anchors };
  }

  /** helper: upsert one cross mapping (kept for River tab interop; not invoked automatically) */
  function upsertCross(route: RouteShape, aId: string, bId: string): RouteShape {
    const anchors = route.anchors ?? [];
    const A = anchors.find((x) => x.id === aId);
    const B = anchors.find((x) => x.id === bId);
    if (!A || !B) return route;

    // keep left→right or top→bottom intent:
    const from = A.segIndex <= B.segIndex ? A : B;
    const to = from === A ? B : A;

    let cross = [...(route.cross ?? [])];
    // remove any existing pair that references either endpoint
    cross = cross.filter(
      (c) =>
        c.fromAnchorId !== from.id &&
        c.toAnchorId !== from.id &&
        c.fromAnchorId !== to.id &&
        c.toAnchorId !== to.id
    );
    cross.push({
      fromAnchorId: from.id,
      toAnchorId: to.id,
      fromLabel: from.label,
      toLabel: to.label,
    });

    return { ...route, cross };
  }

  /** Optional helper for default A↔A pairing (not auto-applied here) */
  function ensureDefaultCrossPairs(route: RouteShape): RouteShape {
    const anchors = route.anchors ?? [];
    if (!anchors.length) return route;
    if ((route.cross?.length ?? 0) > 0) return route; // respect user mapping

    const firstSeg = 0;
    const lastSeg = Math.max(0, route.points.length - 2);
    if (lastSeg === firstSeg) return route;

    const left = anchors.filter((a) => a.segIndex === firstSeg && a.label);
    const right = anchors.filter((a) => a.segIndex === lastSeg && a.label);
    if (left.length === 0 || right.length === 0) return route;

    const byLabel = new Map(right.map((r) => [r.label!, r]));
    const cross: RouteCross[] = [];
    for (const L of left) {
      const R = byLabel.get(L.label!);
      if (R) {
        cross.push({
          fromAnchorId: L.id,
          toAnchorId: R.id,
          fromLabel: L.label,
          toLabel: R.label,
        });
      }
    }
    if (!cross.length) return route;
    return { ...route, cross };
  }

  // ** Port Helper for River */
  function removePortFromAllAnchors(
    routes: RouteShape[],
    deviceId: string,
    portName: string
  ): RouteShape[] {
    return routes.map(r => {
      const anchors = (r.anchors || []).map(a => {
        const links = (a.links || []).filter(l => !(l.deviceId === deviceId && l.portName === portName));
        return links.length === (a.links || []).length ? a : { ...a, links };
      });
      return anchors === r.anchors ? r : { ...r, anchors };
    });
  }

  // Grid
  const gridCell = Math.max(8, Math.round(24 * zoom));
  const gridPosX = ((pan.x % gridCell) + gridCell) % gridCell;
  const gridPosY = ((pan.y % gridCell) + gridCell) % gridCell;

  // Drag devices
  const [drag, setDrag] = useState<{
    ids: string[];
    moveIds?: string[];
    startX: number;
    startY: number;
    orig: Record<string, { x: number; y: number }>;
    vertexIds?: string[];
    vertexOrig?: Record<string, DeviceVertex>;
    raf?: number;
  } | null>(null);

  const [vertexDrag, setVertexDrag] = useState<{
    vertexId: string;
    vertexIds: string[];
    mode: "move" | "resize-top" | "resize-bottom";
    start: { x: number; y: number };
    orig: Record<string, DeviceVertex>;
    deviceIds?: string[];
    deviceOrig?: Record<string, { x: number; y: number }>;
  } | null>(null);

  // Comment drag state – tracks dragging a DeviceComment within its device body
  const [commentDrag, setCommentDrag] = useState<{
    deviceId: string;
    commentId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const commentDragHistoryPushed = useRef(false);

  useEffect(() => {
    if (!drag) deviceDragHistoryPushed.current = false;
  }, [drag]);

  useEffect(() => {
    if (!vertexDrag) vertexDragHistoryPushed.current = false;
  }, [vertexDrag]);

  useEffect(() => {
    if (!commentDrag) commentDragHistoryPushed.current = false;
  }, [commentDrag]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!drag) return;
      if (!deviceDragHistoryPushed.current) {
        onHistoryCheckpoint?.();
        deviceDragHistoryPushed.current = true;
      }
      const dx = (e.clientX - drag.startX) / zoom;
      const dy = (e.clientY - drag.startY) / zoom;
      const moveIds = drag.moveIds || drag.ids;
      cancelAnimationFrame(drag.raf ?? 0);
      const raf = requestAnimationFrame(() => {
        // Compute device positions first so we can derive snapped deltas
        const deviceDeltas = new Map<string, { dx: number; dy: number }>();
        const nextDevices = graph.devices.map((d) => {
          if (!moveIds.includes(d.id)) return d;
          const start = drag.orig[d.id] ?? { x: d.x ?? 0, y: d.y ?? 0 };
          const moved = moveDevice({ ...d, x: start.x, y: start.y }, dx, dy, {
            snapToGrid: snapEnabled,
            gridSize,
          });
          deviceDeltas.set(d.id, {
            dx: (moved.x ?? 0) - start.x,
            dy: (moved.y ?? 0) - start.y,
          });
          return moved;
        });
        const next: GraphState = {
          ...graph,
          devices: nextDevices,
          deviceVertices: (graph.deviceVertices ?? []).map((v) => {
            const orig = drag.vertexOrig?.[v.id];
            if (!orig) return v;
            // Use the parent device's snapped delta so vertex stays in sync
            const dd = deviceDeltas.get(orig.deviceId);
            if (dd) {
              return { ...v, x: orig.x + dd.dx, yTop: orig.yTop + dd.dy, yBottom: orig.yBottom + dd.dy };
            }
            return { ...v, x: orig.x + dx, yTop: orig.yTop + dy, yBottom: orig.yBottom + dy };
          }),
        };
        onChange(next, { skipHistory: true, markDirty: true });
      });
      setDrag((r) => (r ? { ...r, raf } : r));
    }
    function onUp() {
      if (drag?.raf) cancelAnimationFrame(drag.raf);
      if (deviceDragHistoryPushed.current) {
        markHistoryComplete();
        deviceDragHistoryPushed.current = false;
      }
      setDrag(null);
    }
    if (drag) {
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [
    drag,
    graph,
    onChange,
    onHistoryCheckpoint,
    markHistoryComplete,
    zoom,
    snapEnabled,
    gridSize,
  ]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!vertexDrag) return;
      if (!vertexDragHistoryPushed.current) {
        onHistoryCheckpoint?.();
        vertexDragHistoryPushed.current = true;
      }
      const p = clientToWorld(e, viewport);
      const dx = p.x - vertexDrag.start.x;
      const dy = p.y - vertexDrag.start.y;

      const updatedVertices = (graph.deviceVertices ?? []).map((v) => {
        const orig = vertexDrag.orig[v.id];
        if (!orig) return v;

        if (vertexDrag.mode === "move") return { ...v, x: orig.x + dx };
        if (vertexDrag.vertexId !== v.id) return v;

        if (vertexDrag.mode === "resize-top") {
          const nextTop = Math.min(orig.yBottom - 8, orig.yTop + dy);
          return { ...v, yTop: nextTop };
        }
        const nextBottom = Math.max(orig.yTop + 8, orig.yBottom + dy);
        return { ...v, yBottom: nextBottom };
      });

      const updatedDevices =
        vertexDrag.mode === "move" && vertexDrag.deviceOrig
          ? graph.devices.map((d) => {
              const orig = vertexDrag.deviceOrig?.[d.id];
              if (!orig) return d;
              return moveDevice({ ...d, x: orig.x, y: orig.y }, dx, dy, {
                snapToGrid: snapEnabled,
                gridSize,
              });
            })
          : graph.devices;

      onChange(
        { ...graph, devices: updatedDevices, deviceVertices: updatedVertices },
        { skipHistory: true, markDirty: true }
      );
    }

    function onUp() {
      if (vertexDragHistoryPushed.current) {
        markHistoryComplete();
        vertexDragHistoryPushed.current = false;
      }
      setVertexDrag(null);
    }

    if (vertexDrag) {
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [
    clientToWorld,
    graph,
    gridSize,
    onChange,
    onHistoryCheckpoint,
    markHistoryComplete,
    snapEnabled,
    vertexDrag,
    viewport,
  ]);

  // Comment drag movement handling
  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!commentDrag) return;
      if (!commentDragHistoryPushed.current) {
        onHistoryCheckpoint?.();
        commentDragHistoryPushed.current = true;
      }
      const dx = (e.clientX - commentDrag.startClientX) / zoom;
      const dy = (e.clientY - commentDrag.startClientY) / zoom;
      const dev = graph.devices.find((d) => d.id === commentDrag.deviceId);
      if (!dev) return;
      const bw = dev.w ?? BOX_W;
      const bh = dev.h ?? BOX_H;
      // Clamp within device body bounds (with small padding)
      const nx = Math.max(2, Math.min(bw - 2, commentDrag.origX + dx));
      const ny = Math.max(10, Math.min(bh - 4, commentDrag.origY + dy));
      const nextDevices = graph.devices.map((d) =>
        d.id === commentDrag.deviceId
          ? {
              ...d,
              comments: (d.comments ?? []).map((c) =>
                c.id === commentDrag.commentId ? { ...c, x: nx, y: ny } : c
              ),
            }
          : d
      );
      onChange({ ...graph, devices: nextDevices }, { skipHistory: true, markDirty: true });
    }
    function onUp() {
      if (commentDragHistoryPushed.current) {
        markHistoryComplete();
        commentDragHistoryPushed.current = false;
      }
      setCommentDrag(null);
    }
    if (commentDrag) {
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [commentDrag, graph, onChange, onHistoryCheckpoint, markHistoryComplete, zoom]);

  // Resize BODY
  const [resizing, setResizing] = useState<null | {
    id: string;
    sx: number;
    sy: number;
    w: number;
    h: number;
    raf?: number;
  }>(null);

  useEffect(() => {
    if (!resizing) resizeHistoryPushed.current = false;
  }, [resizing]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!resizing) return;
      if (!resizeHistoryPushed.current) {
        onHistoryCheckpoint?.();
        resizeHistoryPushed.current = true;
      }
      const dx = (e.clientX - resizing.sx) / zoom;
      const dy = (e.clientY - resizing.sy) / zoom;
      cancelAnimationFrame(resizing.raf ?? 0);
      const raf = requestAnimationFrame(() => {
        // Compute updated devices first
        const updatedDevices = graph.devices.map((d) => {
          if (d.id !== resizing.id) return d;
          const visiblePorts = visiblePortsByDevice.get(d.id) ?? d.ports ?? [];
          const { minW, minH } = minBodySizeForDevice(d, visiblePorts);
          return {
            ...d,
            w: Math.max(minW, Math.round(resizing.w + dx)),
            h: Math.max(minH, Math.round(resizing.h + dy)), // BODY height
          };
        });

        // Push vertex lines down if the device body now extends past them
        const resizedDevice = updatedDevices.find((d) => d.id === resizing.id);
        const updatedVertices =
          resizedDevice && (graph.deviceVertices ?? []).length > 0
            ? (graph.deviceVertices ?? []).map((v) => {
                if (v.deviceId !== resizing.id) return v;
                const bodyBottom =
                  (resizedDevice.y ?? 0) + (resizedDevice.h ?? BOX_H);
                const pad = 8;
                if (v.yBottom < bodyBottom + pad) {
                  return { ...v, yBottom: bodyBottom + pad };
                }
                return v;
              })
            : graph.deviceVertices;

        const next: GraphState = {
          ...graph,
          devices: updatedDevices,
          deviceVertices: updatedVertices,
        };
        onChange(next, { skipHistory: true, markDirty: true });
      });
      setResizing((r) => (r ? { ...r, raf } : r));
    }
    function onUp() {
      if (resizing?.raf) cancelAnimationFrame(resizing.raf);

      // Persist vertex yBottom extension after resize completes
      if (resizing) {
        const dev = graph.devices.find((d) => d.id === resizing.id);
        if (dev) {
          const bodyBottom = (dev.y ?? 0) + (dev.h ?? BOX_H);
          const pad = 8;
          const verts = graph.deviceVertices ?? [];
          const needsPush = verts.some(
            (v) => v.deviceId === resizing.id && v.yBottom < bodyBottom + pad
          );
          if (needsPush) {
            onChange(
              {
                ...graph,
                deviceVertices: verts.map((v) => {
                  if (v.deviceId !== resizing.id) return v;
                  if (v.yBottom < bodyBottom + pad) {
                    return { ...v, yBottom: bodyBottom + pad };
                  }
                  return v;
                }),
              },
              { markDirty: true }
            );
          }
        }
      }

      if (resizeHistoryPushed.current) {
        markHistoryComplete();
        resizeHistoryPushed.current = false;
      }
      setResizing(null);
    }
    if (resizing) {
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    }
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [
    resizing,
    graph,
    onChange,
    onHistoryCheckpoint,
    markHistoryComplete,
    zoom,
    visiblePortsByDevice,
  ]);

  // Pan / zoom
  const [panning, setPanning] = useState<
    | null
    | {
        sx: number;
        sy: number;
        px: number;
        py: number;
        lastX: number;
        lastY: number;
        vx: number;
        vy: number;
      }
  >(null);

  const panningRef = useRef<typeof panning>(null);
  useEffect(() => {
    panningRef.current = panning;
  }, [panning]);

  const panRef = useRef(pan);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  const inertiaRef = useRef<{ vx: number; vy: number; raf?: number } | null>(null);
  const stopInertia = () => {
    if (inertiaRef.current?.raf) cancelAnimationFrame(inertiaRef.current.raf);
    inertiaRef.current = null;
  };

  useEffect(() => () => stopInertia(), []);

  const startInertia = (vx: number, vy: number) => {
    stopInertia();
    inertiaRef.current = { vx, vy };

    const step = () => {
      if (!inertiaRef.current) return;
      const friction = 0.9;
      const { vx: curVx, vy: curVy } = inertiaRef.current;
      const speed = Math.hypot(curVx, curVy);
      if (speed < 0.1) {
        stopInertia();
        return;
      }

      const nextPan = { x: panRef.current.x + curVx, y: panRef.current.y + curVy };
      onViewChange({ pan: nextPan });

      inertiaRef.current.vx *= friction;
      inertiaRef.current.vy *= friction;
      inertiaRef.current.raf = requestAnimationFrame(step);
    };

    inertiaRef.current.raf = requestAnimationFrame(step);
  };

  const finishPan = () => {
    const p = panningRef.current;
    setPanning(null);
    if (p && mode === "pan") {
      const speed = Math.hypot(p.vx, p.vy);
      if (speed >= 0.1) startInertia(p.vx, p.vy);
    }
  };

  const startPan = (clientX: number, clientY: number) => {
    stopInertia();
    const currentPan = panRef.current;
    setPanning({
      sx: clientX,
      sy: clientY,
      px: currentPan.x,
      py: currentPan.y,
      lastX: clientX,
      lastY: clientY,
      vx: 0,
      vy: 0,
    });
  };

  const onWheel: React.WheelEventHandler = (e) => {
    stopInertia();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    const next = clampZoom(zoom * factor);
    if (next === zoom) return;
    // Mouse-point oriented zoom: keep the point under cursor fixed
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) {
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      // World point under cursor: wx = (mx - pan.x) / zoom
      const wx = (mx - pan.x) / zoom;
      const wy = (my - pan.y) / zoom;
      // New pan so that same world point stays under cursor
      const newPanX = mx - wx * next;
      const newPanY = my - wy * next;
      onViewChange({ zoom: next, pan: { x: newPanX, y: newPanY } });
    } else {
      onViewChange({ zoom: next });
    }
  };

  const cancelRouteMove = useCallback(() => {
    if (!routeMove) return;
    const idx = routes.findIndex((rr) => rr.id === routeMove.routeId);
    if (idx >= 0) {
      const r0 = routes[idx];
      const next = routes.slice();
      next[idx] = { ...r0, points: routeMove.origPoints.map((pt) => ({ ...pt })) };
      onRoutesChange(next, { skipHistory: true });
    }
    if (routeDragHistoryPushed.current) {
      markHistoryComplete();
      routeDragHistoryPushed.current = false;
    }
    setRouteMove(null);
  }, [markHistoryComplete, onRoutesChange, routeMove, routes]);

  const cancelVertResize = useCallback(() => {
    if (!vertResize) return;
    const idx = routes.findIndex((rr) => rr.id === vertResize.routeId);
    if (idx >= 0) {
      const r0 = routes[idx];
      const pts = r0.points.slice();
      if (pts[vertResize.pointIndex]) {
        pts[vertResize.pointIndex] = { ...pts[vertResize.pointIndex], y: vertResize.origY };
        const next = routes.slice();
        next[idx] = { ...r0, points: pts };
        onRoutesChange(next, { skipHistory: true });
      }
    }
    if (routeDragHistoryPushed.current) {
      markHistoryComplete();
      routeDragHistoryPushed.current = false;
    }
    setVertResize(null);
  }, [markHistoryComplete, onRoutesChange, routes, vertResize]);

  const cancelRoutePointDrag = useCallback(() => {
    if (!routePointDrag) return;
    const idx = routes.findIndex((rr) => rr.id === routePointDrag.routeId);
    if (idx >= 0) {
      const r0 = routes[idx];
      const pts = r0.points.slice();
      if (pts[routePointDrag.pointIndex]) {
        pts[routePointDrag.pointIndex] = {
          ...pts[routePointDrag.pointIndex],
          x: routePointDrag.originalPointX,
          y: routePointDrag.originalPointY,
        };
        const next = routes.slice();
        next[idx] = { ...r0, points: pts };
        onRoutesChange(next, { skipHistory: true });
      }
    }
    if (routeDragHistoryPushed.current) {
      markHistoryComplete();
      routeDragHistoryPushed.current = false;
    }
    setRoutePointDrag(null);
  }, [markHistoryComplete, onRoutesChange, routePointDrag, routes]);

  const cancelVertexDrag = useCallback(() => {
    if (!vertexDrag) return;
    const updatedVertices = (graph.deviceVertices ?? []).map((v) => {
      const orig = vertexDrag.orig[v.id];
      if (!orig) return v;
      return { ...v, x: orig.x, yTop: orig.yTop, yBottom: orig.yBottom };
    });

    const updatedDevices = vertexDrag.deviceOrig
      ? graph.devices.map((d) => {
          const orig = vertexDrag.deviceOrig?.[d.id];
          if (!orig) return d;
          return { ...d, x: orig.x, y: orig.y };
        })
      : graph.devices;

    onChange({ ...graph, devices: updatedDevices, deviceVertices: updatedVertices });
    if (vertexDragHistoryPushed.current) {
      markHistoryComplete();
      vertexDragHistoryPushed.current = false;
    }
    setVertexDrag(null);
  }, [graph, markHistoryComplete, onChange, vertexDrag]);

  const cancelDeviceDrag = useCallback(() => {
    if (!drag) return;
    if (drag.raf) cancelAnimationFrame(drag.raf);
    const next: GraphState = {
      ...graph,
      devices: graph.devices.map((d) => {
        if (!drag.ids.includes(d.id)) return d;
        const start = drag.orig[d.id];
        return { ...d, x: start.x, y: start.y };
      }),
      deviceVertices: (graph.deviceVertices ?? []).map((v) => {
        const orig = drag.vertexOrig?.[v.id];
        if (!orig) return v;
        return { ...v, x: orig.x, yTop: orig.yTop, yBottom: orig.yBottom };
      }),
    };
    onChange(next);
    if (deviceDragHistoryPushed.current) {
      markHistoryComplete();
      deviceDragHistoryPushed.current = false;
    }
    setDrag(null);
  }, [drag, graph, markHistoryComplete, onChange]);

  const cancelResizing = useCallback(() => {
    if (!resizing) return;
    if (resizing.raf) cancelAnimationFrame(resizing.raf);
    const next: GraphState = {
      ...graph,
      devices: graph.devices.map((d) => {
        if (d.id !== resizing.id) return d;
        return { ...d, w: resizing.w, h: resizing.h };
      }),
    };
    onChange(next);
    if (resizeHistoryPushed.current) {
      markHistoryComplete();
      resizeHistoryPushed.current = false;
    }
    setResizing(null);
  }, [graph, markHistoryComplete, onChange, resizing]);

  // ── Section resize (per-module height inside bay unified devices) ──
  const sectionResizeHistoryPushed = useRef(false);
  const [sectionResizing, setSectionResizing] = useState<null | {
    deviceId: string;
    sectionIdx: number;
    sy: number;           // starting clientY
    origHeights: number[]; // original heights of ALL sections
    raf?: number;
  }>(null);

  // Port separator line dragging state
  const [sepLineDrag, setSepLineDrag] = useState<null | {
    deviceId: string;
    sepArrayIdx: number; // index within portSeparators array
    origSepValue: number; // the original separator value (port index)
    sy: number; // starting clientY
    lastApplied: number; // last applied separator value
  }>(null);
  const sepDragHistoryPushed = useRef(false);

  useEffect(() => {
    if (!sepLineDrag) { sepDragHistoryPushed.current = false; return; }
    function onMove(e: MouseEvent) {
      if (!sepLineDrag) return;
      if (!sepDragHistoryPushed.current) {
        onHistoryCheckpoint?.();
        sepDragHistoryPushed.current = true;
      }
      const dy = (e.clientY - sepLineDrag.sy) / zoom;
      const device = graph.devices.find((dd) => dd.id === sepLineDrag.deviceId);
      if (!device) return;
      const portCount = device.ports.length;
      // Each port step is roughly (bodyH - paddings) / portCount
      const bodyH = device.h ?? BOX_H;
      const innerH = bodyH - BODY_PAD_TOP - BODY_PAD_BOTTOM;
      const stepSize = portCount > 1 ? innerH / portCount : 30;
      const steps = Math.round(dy / stepSize);
      let newVal = Math.max(0, Math.min(portCount - 2, sepLineDrag.origSepValue + steps));
      if (newVal === sepLineDrag.lastApplied) return;
      // Check for collision with other separators
      const otherSeps = (device.portSeparators ?? []).filter((_, i) => i !== sepLineDrag.sepArrayIdx);
      if (otherSeps.includes(newVal)) return;
      setSepLineDrag((prev) => prev ? { ...prev, lastApplied: newVal } : null);
      const allSeps = [...otherSeps, newVal].sort((a, b) => a - b);
      const updatedDevices = graph.devices.map((dd) =>
        dd.id === sepLineDrag.deviceId ? { ...dd, portSeparators: allSeps } : dd
      );
      onChange({ ...graph, devices: updatedDevices }, { skipHistory: true, markDirty: true });
    }
    function onUp() {
      if (sepDragHistoryPushed.current) {
        markHistoryComplete();
        sepDragHistoryPushed.current = false;
      }
      setSepLineDrag(null);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [sepLineDrag, graph, zoom, onChange, onHistoryCheckpoint, markHistoryComplete]);

  useEffect(() => {
    if (!sectionResizing) sectionResizeHistoryPushed.current = false;
  }, [sectionResizing]);

  useEffect(() => {
    if (!sectionResizing) return;
    const SECTION_LABEL_H = zoom >= ID_BADGE_ZOOM_THRESHOLD ? 42 : 22;
    const SECTION_DIVIDER_H = 6;
    const MIN_SECTION_H = 30; // minimum section port-area height

    function onMove(e: MouseEvent) {
      if (!sectionResizing) return;
      if (!sectionResizeHistoryPushed.current) {
        onHistoryCheckpoint?.();
        sectionResizeHistoryPushed.current = true;
      }
      const dy = (e.clientY - sectionResizing.sy) / zoom;
      cancelAnimationFrame(sectionResizing.raf ?? 0);
      const raf = requestAnimationFrame(() => {
        const { deviceId, sectionIdx, origHeights } = sectionResizing;
        // Compute new heights: only the dragged section changes
        const newHeights = origHeights.map((oh, i) => {
          if (i === sectionIdx) return Math.max(MIN_SECTION_H, Math.round(oh + dy));
          return oh;
        });

        // Compute new total device body height
        const numSections = newHeights.length;
        const totalLabelSpace = numSections * SECTION_LABEL_H;
        const totalDividerSpace = (numSections - 1) * SECTION_DIVIDER_H;
        const totalH = BODY_PAD_TOP + totalLabelSpace + totalDividerSpace +
          newHeights.reduce((a, b) => a + b, 0) + BODY_PAD_BOTTOM;

        const updatedDevices = graph.devices.map((d) => {
          if (d.id !== deviceId) return d;
          const updatedSections = (d.bayUnified?.sections ?? []).map((sec: any, i: number) => ({
            ...sec,
            customHeight: newHeights[i],
          }));
          return {
            ...d,
            h: totalH,
            bayUnified: d.bayUnified ? { ...d.bayUnified, sections: updatedSections } : d.bayUnified,
          };
        });

        // Push vertex lines down if needed
        const resizedDevice = updatedDevices.find((dd) => dd.id === deviceId);
        const updatedVertices =
          resizedDevice && (graph.deviceVertices ?? []).length > 0
            ? (graph.deviceVertices ?? []).map((v) => {
                if (v.deviceId !== deviceId) return v;
                const bodyBottom = (resizedDevice.y ?? 0) + (resizedDevice.h ?? BOX_H);
                const pad = 8;
                if (v.yBottom < bodyBottom + pad) return { ...v, yBottom: bodyBottom + pad };
                return v;
              })
            : graph.deviceVertices;

        const next: GraphState = { ...graph, devices: updatedDevices, deviceVertices: updatedVertices };
        onChange(next, { skipHistory: true, markDirty: true });
      });
      setSectionResizing((r) => (r ? { ...r, raf } : r));
    }

    function onUp() {
      if (sectionResizing?.raf) cancelAnimationFrame(sectionResizing.raf);
      if (sectionResizeHistoryPushed.current) {
        markHistoryComplete();
        sectionResizeHistoryPushed.current = false;
      }
      setSectionResizing(null);
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [sectionResizing, graph, zoom, onChange, onHistoryCheckpoint, markHistoryComplete]);

  const cancelAllCanvasActions = useCallback(() => {
    if (pending) {
      setPending(null);
      setCursorWorld(null);
      onClearFocusedPorts();
    }

    if (pendingAnchor) {
      setPendingAnchor(null);
    }

    if (routeDraft) {
      setRouteDraft(null);
      setCursorRoute(null);
    }

    if (isMarqueeActive || marqueeStart || marqueeCurrent) {
      setIsMarqueeActive(false);
      setMarqueeStart(null);
      setMarqueeCurrent(null);
    }

    if (panning) {
      finishPan();
      stopInertia();
    }

    if (routeMove) cancelRouteMove();
    if (vertResize) cancelVertResize();
    if (routePointDrag) cancelRoutePointDrag();

    cancelDeviceDrag();
    cancelVertexDrag();
    cancelResizing();
    if (sectionResizing) setSectionResizing(null);
    if (sepLineDrag) setSepLineDrag(null);

    setSelectedRouteSeg(null);
    setSelectedRouteId(null);
    setSelectedAnchor(null);
  }, [
    cancelDeviceDrag,
    cancelResizing,
    cancelRouteMove,
    cancelRoutePointDrag,
    cancelVertResize,
    finishPan,
    isMarqueeActive,
    marqueeCurrent,
    marqueeStart,
    onClearFocusedPorts,
    panning,
    pending,
    pendingAnchor,
    routeDraft,
    routeMove,
    routePointDrag,
    sectionResizing,
    sepLineDrag,
    setSelectedAnchor,
    setSelectedRouteId,
    setSelectedRouteSeg,
    stopInertia,
    vertResize,
  ]);

  // Keep a stable reference to avoid re-triggering aborts when the callback identity changes
  const cancelAllRef = useRef(cancelAllCanvasActions);
  useEffect(() => {
    cancelAllRef.current = cancelAllCanvasActions;
  }, [cancelAllCanvasActions]);

  useEffect(() => {
    if (abortToken === undefined) return;
    cancelAllRef.current();
  }, [abortToken]);

  const toggleDeviceSelection = useCallback(
    (id: string, preserveConnections = false) => {
      clearVertexSelection({ preserveDevices: true, preserveConnections: true });
      if (!preserveConnections) {
        updateConnectionSelection(new Set());
      }
      onToggleSelect(id, true, { preserveConnections });
    },
    [clearVertexSelection, onToggleSelect, updateConnectionSelection]
  );

  const selectDevicesByIds = useCallback(
    (
      ids: string[],
      additive = false,
      preserveConnections = false,
      opts?: { preserveVertices?: boolean }
    ) => {
      if (!opts?.preserveVertices) {
        clearVertexSelection({ preserveDevices: true, preserveConnections: true });
      }
      if (!preserveConnections) {
        updateConnectionSelection(new Set());
      }

      if (ids.length === 0) {
        if (!preserveConnections) {
          onClearSelection();
        }
        return;
      }

      const targetIds = additive ? Array.from(new Set([...Array.from(selectedIds), ...ids])) : ids;

      const [first, ...rest] = targetIds;
      if (first) {
        onToggleSelect(first, false, { preserveConnections });
        rest.forEach((id) => onToggleSelect(id, true, { preserveConnections }));
      }
    },
    [
      onClearSelection,
      clearVertexSelection,
      onToggleSelect,
      selectedIds,
      updateConnectionSelection,
    ]
  );

  const selectConnectionsByIds = useCallback(
    (ids: string[], additive = false, preserveDevices = false) => {
      clearVertexSelection({ preserveDevices: true, preserveConnections: true });

      const next = additive ? new Set(connIdsSafe) : new Set<string>();
      ids.forEach((id) => next.add(id));

      updateConnectionSelection(next, { preserveDevices });
      return next;
    },
    [clearVertexSelection, connIdsSafe, updateConnectionSelection]
  );

  const hitTestDevice = useCallback(
    (p: Point) => {
      for (let i = devices.length - 1; i >= 0; i--) {
        const d = devices[i];
        const w = d.w ?? BOX_W;
        const h = d.h ?? BOX_H;
        const x = d.x ?? 0;
        const y = d.y ?? 0;

        const withinX = p.x >= x && p.x <= x + w;
        const withinY = p.y >= y && p.y <= y + h;
        if (withinX && withinY) return d;
      }
      return null;
    },
    [devices]
  );

  const toggleConnectionSelection = useCallback(
    (id: string, preserveDevices = false) => {
      clearVertexSelection({ preserveDevices: true, preserveConnections: true });

      const next = new Set(connIdsSafe);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      updateConnectionSelection(next, { preserveDevices });
      return next;
    },
    [clearVertexSelection, connIdsSafe, updateConnectionSelection]
  );

  const handleDeviceMouseDown = useCallback(
    (d: Device, e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      if (e.button !== 0) return;

      e.stopPropagation();
      e.preventDefault();

      const additive = e.ctrlKey || e.metaKey;
      const isSelected = selectedIds.has(d.id);
      const currentSelection = Array.from(selectedIds);
      const currentVertexSelection = Array.from(vertexIdsSafe);

      let ids: string[];

      if (additive) {
        if (isSelected) {
          ids = currentSelection.filter((id) => id !== d.id);
        } else {
          ids = [...currentSelection, d.id];
        }
      } else if (isSelected) {
        ids = currentSelection;
      } else {
        ids = [d.id];
      }

      const preserveVertices = !additive && isSelected;
      const preserveConnections = additive || isSelected;
      selectDevicesByIds(ids, false, preserveConnections, { preserveVertices });

      if (ids.length === 0) return;

      const childIds = devices
        .filter((device) => {
          const parentId = device.parentDeviceId || (device as any).installedIn?.parentDeviceId;
          return parentId ? ids.includes(parentId) : false;
        })
        .map((device) => device.id);
      const moveIds = Array.from(new Set([...ids, ...childIds]));

      const vertexOrig = Object.fromEntries(
        deviceVertices
          .filter((vertex) => moveIds.includes(vertex.deviceId) || currentVertexSelection.includes(vertex.id))
          .map((vertex) => [vertex.id, vertex])
      );

      setDrag({
        ids,
        moveIds,
        startX: e.clientX,
        startY: e.clientY,
        orig: Object.fromEntries(
          moveIds.map((id) => {
            const dev = devices.find((x) => x.id === id)!;
            return [id, { x: dev.x ?? 0, y: dev.y ?? 0 }];
          })
        ),
        vertexIds: currentVertexSelection,
        vertexOrig,
      });
    },
    [devices, deviceVertices, selectDevicesByIds, selectedIds, vertexIdsSafe]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as Element | null;

      const isConnectionPath =
        target instanceof SVGPathElement && target.hasAttribute("data-connection-id");

      if (e.button === 2 || e.button === 1 || mode === "pan") {
        startPan(e.clientX, e.clientY);
        return;
      }

      const isSvgBackground =
        target instanceof SVGElement &&
        target.tagName.toLowerCase() === "svg" &&
        target.hasAttribute("data-world-overlay");

      if (e.button === 0) {
        if (
          mode === "routeDraw" &&
          (target === canvasRef.current ||
            target === worldRef.current ||
            isSvgBackground ||
            (target instanceof Element && target.hasAttribute("data-world-background")) ||
            (target instanceof Element && target.closest("[data-world-overlay]")))
        ) {
          const p = clientToWorld(e, viewport);
          if (!routeDraft) {
            setRouteDraft({ points: [p] });
            setCursorRoute(p);
          } else {
            const last = routeDraft.points[routeDraft.points.length - 1];
            const snapped = orthogonalFrom(last, p);
            setRouteDraft({ points: [...routeDraft.points, snapped] });
            setCursorRoute(snapped);
          }
          return;
        }

        // Drawing tool handling
        if (
          drawingMode &&
          drawingTool &&
          drawingTool !== "select" &&
          (target === canvasRef.current ||
            target === worldRef.current ||
            isSvgBackground ||
            (target instanceof Element && target.hasAttribute("data-world-background")) ||
            (target instanceof Element && target.closest("[data-world-overlay]")))
        ) {
          const p = clientToWorld(e, viewport);
          onHistoryCheckpoint?.();
          setDrawingInProgress({
            type: drawingTool as "rectangle" | "textbox" | "arrow" | "shape" | "line",
            startX: p.x,
            startY: p.y,
            currentX: p.x,
            currentY: p.y,
          });
          // Clear any existing drawing selection
          onClearDrawingSelection?.();
          return;
        }

      const isBackgroundTarget =
        target === canvasRef.current ||
        target === worldRef.current ||
        isSvgBackground ||
        (target instanceof Element && target.hasAttribute("data-world-background"));

        if (
          isBackgroundTarget &&
          !(drawingMode && drawingTool && drawingTool !== "select") &&
          (mode === "selectAll" || mode === "selectCables" || mode === "selectDevices" || mode === "selectVertices")
        ) {
          const p0 = clientToWorld(e, viewport);
          setMarqueeStart(p0);
          setMarqueeCurrent(p0);
          setIsMarqueeActive(true);
          return;
        }

        if (isBackgroundTarget && !isConnectionPath && !(drawingMode && drawingTool && drawingTool !== "select")) {
          onClearSelection();
          updateConnectionSelection(new Set());
          onClearFocusedPorts();
          setSelectedRouteSeg(null);
          setSelectedRouteId(null);
          setSelectedAnchor(null);
          if (pending) {
            setPending(null);
            setCursorWorld(null);
          }
        }
      }
    },
    [
      clientToWorld,
      mode,
      onClearSelection,
      onClearFocusedPorts,
      orthogonalFrom,
      pending,
      startPan,
      routeDraft,
      updateConnectionSelection,
      viewport,
      drawingMode,
      drawingTool,
      onClearDrawingSelection,
      onHistoryCheckpoint,
    ]
  );

  const handlePointerMove = useCallback(
    (evt: PointerEvent | React.PointerEvent<HTMLDivElement>) => {
      const e = "nativeEvent" in evt ? (evt as React.PointerEvent).nativeEvent : (evt as PointerEvent);

      // Broadcast cursor position for collaborative editing
      if (onCursorMove) {
        const worldPos = clientToWorld(e, viewport);
        onCursorMove(worldPos);
      }

      if (routePointDrag) {
        const {
          routeId,
          pointIndex,
          startWorldX,
          startWorldY,
          originalPointX,
          originalPointY,
        } = routePointDrag;
        const pWorld = clientToWorld(e, viewport);
        const dx = pWorld.x - startWorldX;
        const dy = pWorld.y - startWorldY;
        const idx = routes.findIndex((r) => r.id === routeId);
        if (idx >= 0) {
          const r0 = routes[idx];
          const pts = r0.points.slice();
          const cur = pts[pointIndex];
          if (cur) {
            const kind = pointDragKind(r0, pointIndex);
            let nextX = originalPointX;
            let nextY = originalPointY;
            if (kind === "H") {
              nextX = originalPointX + dx;
            } else if (kind === "V") {
              nextY = originalPointY + dy;
            } else {
              nextX = originalPointX + dx;
              nextY = originalPointY + dy;
            }

            if (snapEnabled) {
              const g = gridSize ?? 16;
              if (kind === "H") {
                nextX = Math.round(nextX / g) * g;
              } else if (kind === "V") {
                nextY = Math.round(nextY / g) * g;
              } else {
                nextX = Math.round(nextX / g) * g;
                nextY = Math.round(nextY / g) * g;
              }
            }

            pts[pointIndex] = { ...cur, x: nextX, y: nextY };
            const nextRoutes = routes.slice();
            nextRoutes[idx] = { ...r0, points: pts };
            onRoutesChange(nextRoutes, { skipHistory: true });
          }
        }
        return;
      }

      if (vertResize) {
        const { routeId, pointIndex, startClientY, origY } = vertResize;
        const dy = (e.clientY - startClientY) / zoom;

        let newY = origY + dy;
        if (snapEnabled) {
          const g = gridSize ?? 16;
          newY = Math.round(newY / g) * g;
        }

        const idx = routes.findIndex(r => r.id === routeId);
        if (idx >= 0) {
          const r0 = routes[idx];
          const pts = r0.points.slice();
          pts[pointIndex] = { x: pts[pointIndex].x, y: newY };

          const next = routes.slice();
          next[idx] = { ...r0, points: pts };
          onRoutesChange(next, { skipHistory: true });
        }
        return;
      }

      if (routeMove) {
        const p0 = clientToWorld(e, viewport);
        const rdx = p0.x - routeMove.start.x;
        const rdy = p0.y - routeMove.start.y;
        const idx = routes.findIndex((rr) => rr.id === routeMove.routeId);
        if (idx >= 0) {
          const r0 = routes[idx];
          const moved = routeMove.origPoints.map((pt) => ({ x: pt.x + rdx, y: pt.y + rdy }));
          const nextRoutes = routes.slice();
          nextRoutes[idx] = { ...r0, points: moved };
          onRoutesChange(nextRoutes, { skipHistory: true });
        }
      }

      if (mode === "routeDraw" && routeDraft) {
        const p = clientToWorld(e, viewport);
        setCursorRoute(p);
      }

      if (isMarqueeActive && marqueeStart) {
        const p1 = clientToWorld(e, viewport);
        setMarqueeCurrent(p1);
      }

      if (pending) {
        const { x: worldX, y: worldY } = clientToWorld(e, viewport);
        setCursorWorld({ x: worldX, y: worldY });
      }

      // Update drawing in progress
      if (drawingInProgress) {
        const p = clientToWorld(e, viewport);
        setDrawingInProgress((prev) =>
          prev ? { ...prev, currentX: p.x, currentY: p.y } : null
        );
      }

      if (panning) {
        setPanning((p) => {
          if (!p) return p;
          const pdx = (e.clientX - p.sx) / zoom;
          const pdy = (e.clientY - p.sy) / zoom;
          const vx = (e.clientX - p.lastX) / zoom;
          const vy = (e.clientY - p.lastY) / zoom;
          onViewChange({ pan: { x: p.px + pdx, y: p.py + pdy } });
          return { ...p, lastX: e.clientX, lastY: e.clientY, vx, vy };
        });
      }
    },
    [
      clientToWorld,
      gridSize,
      isMarqueeActive,
      marqueeStart,
      mode,
      onRoutesChange,
      onViewChange,
      pending,
      panning,
      pointDragKind,
      routeDraft,
      routeMove,
      routePointDrag,
      routes,
      snapEnabled,
      vertResize,
      viewport,
      zoom,
      drawingInProgress,
      onCursorMove,
    ]
  );

  const handlePointerUp = useCallback(
    (evt: PointerEvent | React.PointerEvent<HTMLDivElement>) => {
      // Finish drawing in progress
      if (drawingInProgress && onAddDrawing) {
        const { type, startX, startY, currentX, currentY } = drawingInProgress;
        const width = Math.abs(currentX - startX);
        const height = Math.abs(currentY - startY);
        const x = Math.min(startX, currentX);
        const y = Math.min(startY, currentY);

        // Only create if the shape has meaningful size
        if (type === "rectangle" && width > 10 && height > 10) {
          onAddDrawing(createRectangle(activeLayerResolved, x, y, width, height, drawingColor || "#3b82f6"));
        } else if (type === "textbox") {
          const w = Math.max(100, width);
          const h = Math.max(30, height);
          const textObj = createTextBox(activeLayerResolved, x, y, "", drawingColor || "#eab308");
          onAddDrawing(textObj);
          // Trigger auto-edit for the new textbox
          setTimeout(() => {
            const startTextEdit = (window as any).__drawingsLayerStartTextEdit;
            if (startTextEdit) startTextEdit(textObj.id);
          }, 50);
        } else if (type === "arrow") {
          const length = Math.hypot(currentX - startX, currentY - startY);
          if (length > 20) {
            onAddDrawing(createArrow(activeLayerResolved, startX, startY, currentX, currentY, drawingColor || "#ef4444", activeLineVariant || "arrow"));
          }
        } else if (type === "shape" && width > 10 && height > 10) {
          onAddDrawing(createShape(activeLayerResolved, x, y, width, height, activeShape || "circle", drawingColor || "#3b82f6"));
        } else if (type === "line") {
          const length = Math.hypot(currentX - startX, currentY - startY);
          if (length > 20) {
            onAddDrawing(createLine(activeLayerResolved, startX, startY, currentX, currentY, drawingColor || "#94a3b8", activeLineVariant || "line"));
          }
        }

        setDrawingInProgress(null);
        onHistoryComplete?.();
        return;
      }

      let clearedRouteDrag = false;
      if (routeMove) {
        setRouteMove(null);
        clearedRouteDrag = true;
      }
      if (vertResize) {
        setVertResize(null);
        clearedRouteDrag = true;
      }
      if (routePointDrag) {
        setRoutePointDrag(null);
        if (routeDragHistoryPushed.current) {
          markHistoryComplete();
          routeDragHistoryPushed.current = false;
        }
        return;
      }
      if (clearedRouteDrag) {
        if (routeDragHistoryPushed.current) {
          markHistoryComplete();
        }
        routeDragHistoryPushed.current = false;
      }
      finishPan();
      if (!(isMarqueeActive && marqueeStart && marqueeCurrent)) return;

      const additive = evt.ctrlKey || evt.metaKey;

      const x1 = Math.min(marqueeStart.x, marqueeCurrent.x);
      const x2 = Math.max(marqueeStart.x, marqueeCurrent.x);
      const y1 = Math.min(marqueeStart.y, marqueeCurrent.y);
      const y2 = Math.max(marqueeStart.y, marqueeCurrent.y);

      const rect = normRect(x1, y1, x2, y2);

      const deviceIds = graph.devices
        .filter((device) => deviceIntersectsRect(device, rect))
        .map((device) => device.id);

      const connectionIds = visibleConnections
        .filter((conn) => connectionIntersectsRect(conn, rect))
        .map((conn) => conn.id);

      const vertexIds = deviceVertices
        .filter((vertex) => vertexIntersectsRect(vertex, rect))
        .map((vertex) => vertex.id);

      if (mode === "selectDevices") {
        selectDevicesByIds(deviceIds, additive, additive);
        onClearFocusedPorts();
      } else if (mode === "selectCables") {
        selectConnectionsByIds(connectionIds, additive, true);
      } else if (mode === "selectVertices") {
        if (!additive) {
          onClearSelection();
        }
        const nextVertices = additive ? new Set(vertexIdsSafe) : new Set<string>();
        vertexIds.forEach((id) => nextVertices.add(id));
        if (vertexIds.length || !additive) {
          updateVertexSelection(nextVertices, {
            preserveDevices: additive,
            preserveConnections: additive,
          });
        }
      } else if (mode === "selectAll") {
        if (!additive) {
          onClearSelection();
        }
        selectDevicesByIds(deviceIds, additive, true);
        selectConnectionsByIds(connectionIds, additive, true);
        const nextVertices = additive ? new Set(vertexIdsSafe) : new Set<string>();
        vertexIds.forEach((id) => nextVertices.add(id));
        updateVertexSelection(nextVertices, {
          preserveDevices: true,
          preserveConnections: true,
        });
        onClearFocusedPorts();
      }

      setIsMarqueeActive(false);
      setMarqueeStart(null);
      setMarqueeCurrent(null);
    },
    [
      finishPan,
      graph.devices,
      isMarqueeActive,
      marqueeCurrent,
      marqueeStart,
      visibleConnections,
      mode,
      onClearSelection,
      onClearFocusedPorts,
      routePointDrag,
      routeMove,
      vertResize,
      selectDevicesByIds,
      connectionIntersectsRect,
      selectConnectionsByIds,
      deviceIntersectsRect,
      deviceVertices,
      updateVertexSelection,
      vertexIdsSafe,
      markHistoryComplete,
      drawingInProgress,
      onAddDrawing,
      activeLayerResolved,
      drawingColor,
      activeShape,
      activeLineVariant,
      onHistoryComplete,
    ]
  );

  const handlePointerLeave = useCallback(() => {
    if (panning) finishPan();
  }, [finishPan, panning]);

  const handleConnectionMouseDown = useCallback(
    (
      conn: typeof visibleConnections[number],
      e: React.MouseEvent<SVGPathElement, MouseEvent>
    ) => {
      if (e.button !== 0) return;

      e.stopPropagation();
      e.preventDefault();

      if (mode === "selectDevices") {
        const p = clientToWorld(e, viewport);
        const hitDevice = hitTestDevice(p);
        if (hitDevice) {
          handleDeviceMouseDown(hitDevice, e as any);
          return;
        }
      }

      const additive = e.ctrlKey || e.metaKey;
      const nextSelection = additive
        ? toggleConnectionSelection(conn.id, true)
        : selectConnectionsByIds([conn.id], false);

      const sourceKey = makePortKey(conn.from.deviceId, conn.from.portId ?? null, conn.from.portName);
      const targetKey = makePortKey(conn.to.deviceId, conn.to.portId ?? null, conn.to.portName);
      const keys = [sourceKey, targetKey].filter(Boolean) as string[];

      if (nextSelection.has(conn.id) && keys.length) {
        onFocusedPortsChange(keys);
      } else if (nextSelection.size === 0) {
        onClearFocusedPorts();
      }

      setSelectedRouteSeg(null);
      setSelectedRouteId(null);
      setSelectedAnchor(null);
    },
    [
      onClearFocusedPorts,
      onFocusedPortsChange,
      mode,
      clientToWorld,
      viewport,
      hitTestDevice,
      handleDeviceMouseDown,
      selectConnectionsByIds,
      setSelectedAnchor,
      setSelectedRouteId,
      setSelectedRouteSeg,
      toggleConnectionSelection,
    ]
  );

  useEffect(() => {
    if (!(panning || isMarqueeActive || routeMove || vertResize || routePointDrag)) return;
    const onMove = (e: PointerEvent) => {
      if (canvasRef.current?.contains(e.target as Node)) return;
      handlePointerMove(e);
    };
    const onUp = (e: PointerEvent) => {
      if (canvasRef.current?.contains(e.target as Node)) return;
      handlePointerUp(e);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [handlePointerMove, handlePointerUp, isMarqueeActive, panning, routeMove, routePointDrag, vertResize]);

  useEffect(() => {
    if (!pending) return;
    const onMove = (e: PointerEvent) => {
      if (canvasRef.current?.contains(e.target as Node)) return;
      setCursorWorld(clientToWorld(e, viewport));
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [clientToWorld, pending, viewport]);

    // --- Connection color picking (aligned with signal-type bible) ---
  const DEFAULT_CONN_COLORS = [
    { name: "Video",   hex: "#a855f7" },
    { name: "Audio",   hex: "#10b981" },
    { name: "Network", hex: "#0ea5e9" },
    { name: "Control", hex: "#06b6d4" },
    { name: "Fiber",   hex: "#f59e0b" },
    { name: "Power",   hex: "#ef4444" },
    { name: "General", hex: "#eab308" },
  ];
  // default when user hasn’t picked anything yet
  const FALLBACK_CONN_COLOR = "#94a3b8";
  const [pendingConnColor, setPendingConnColor] = useState<string>(DEFAULT_CONN_COLORS[0].hex);

  /** Toggle port lock on double-click: locks the port (type → "LOCK") or unlocks (restores original type) */
  function handlePortDoubleClick(d: Device, p: Port) {
    const locked = isPortLocked(p);
    const updatedDevices = graph.devices.map((dev) => {
      if (dev.id !== d.id) return dev;
      return {
        ...dev,
        ports: dev.ports.map((port) => {
          if (port.id !== p.id) return port;
          if (locked) {
            // Unlock: restore original type
            const restored = (port as any)._preLockType || port.type;
            const { _preLockType, ...rest } = port as any;
            return { ...rest, type: restored };
          } else {
            // Lock: save current type and set to LOCK
            return { ...port, type: "LOCK" as any, _preLockType: port.type };
          }
        }),
      };
    });
    onChange({ ...graph, devices: updatedDevices });
  }

  function handlePortClick(d: Device, p: Port) {
    // Video Flow mode: trace signal path from this port
    if (mode === "videoFlow" && onVideoFlowHighlight) {
      onVideoFlowHighlight({ deviceId: d.id, portId: p.id });
      return;
    }

    // NEW: if a river point is pending (anchor->port), link this port to that anchor
    if (mode === "routePick" && pendingAnchor) {
      const { routeId, anchorId } = pendingAnchor;
      const idx = routes.findIndex((r) => r.id === routeId);
      if (idx >= 0) {
        const r0 = routes[idx];
        const anchors = (r0.anchors ?? []).map((a) => {
          if (a.id !== anchorId) return a;
          const links = [...(a.links ?? [])];
          links.push({ deviceId: d.id, portName: p.name });
          return { ...a, links };
        });
        const next = routes.slice();
        next[idx] = { ...r0, anchors };
        onRoutesChange(next);
      }
      setPendingAnchor(null); // finish anchor->port
      return;
    }

    if (!pending) {
      setPending({ from: { deviceId: d.id, portName: p.name, portId: p.id } });
      // keep last used color OR reset to default palette color (your call)
      // setPendingConnColor(DEFAULT_CONN_COLORS[2].hex); // <- uncomment to reset to Blue every time
      setCursorWorld(null);
      return;
    }
    if (
      pending.from.deviceId === d.id &&
      (pending.from.portId ? pending.from.portId === p.id : pending.from.portName === p.name)
    ) {
      setPending(null);
      setCursorWorld(null);
      return;
    }

    const aDev = graph.devices.find((x) => x.id === pending.from.deviceId);
    const aPort = resolvePortForDevice(aDev, pending.from);
    const bDev = d;
    const bPort = p;

    if (!aDev || !aPort) {
      setPending(null);
      setCursorWorld(null);
      return;
    }

    // Same-device loopback: when both ports are on the same device
    const isSameDevice = aDev.id === bDev.id;
    if (isSameDevice) {
      const loopFromEnd: ConnectionEnd = { deviceId: aDev.id, portName: aPort.name, portId: aPort.id };
      const loopToEnd: ConnectionEnd = { deviceId: bDev.id, portName: bPort.name, portId: bPort.id };
      const autoColor = getPortTypeColor(aPort) ?? getPortTypeColor(bPort) ?? pendingConnColor ?? FALLBACK_CONN_COLOR;
      onChange(addConnection(graph, loopFromEnd, loopToEnd, autoColor, { isLoop: true }));
      setPending(null);
      setCursorWorld(null);
      return;
    }

    let fromEnd: ConnectionEnd;
    let toEnd: ConnectionEnd;

    if (getPortDirection(aPort) === "OUT" && getPortDirection(bPort) === "IN") {
      fromEnd = { deviceId: aDev.id, portName: aPort.name, portId: aPort.id };
      toEnd = { deviceId: bDev.id, portName: bPort.name, portId: bPort.id };
    } else if (getPortDirection(aPort) === "IN" && getPortDirection(bPort) === "OUT") {
      fromEnd = { deviceId: bDev.id, portName: bPort.name, portId: bPort.id };
      toEnd = { deviceId: aDev.id, portName: aPort.name, portId: aPort.id };
    } else {
      setPending({ from: { deviceId: d.id, portName: p.name, portId: p.id } });
      return;
    }

    // Check port compatibility before connecting
    const fromPort = getPortDirection(aPort) === "OUT" ? aPort : bPort;
    const toPort = getPortDirection(aPort) === "IN" ? aPort : bPort;
    const compat = checkPortCompatibility(fromPort, toPort);
    // Auto-assign cable color from the OUT port's signal type
    const autoColor = getPortTypeColor(fromPort) ?? getPortTypeColor(toPort) ?? pendingConnColor ?? FALLBACK_CONN_COLOR;
    if (!compat.compatible) {
      // Show compatibility warning modal instead of silently blocking
      setCompatWarning({
        reason: compat.reason || "Incompatible port types",
        fromEnd,
        toEnd,
        color: autoColor,
      });
      setPending(null);
      setCursorWorld(null);
      return;
    }

    onChange(addConnection(graph, fromEnd, toEnd, autoColor));
    setPending(null);
    setCursorWorld(null);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = (e.composedPath?.()[0] ?? e.target) as EventTarget | null;
      const isTypingTarget = isTypingInField(target);
      if (isTypingTarget) {
        return;
      }

      // Finish current route draft
      if (e.key === "Enter" && routeDraft && routeDraft.points.length >= 2) {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        onRoutesChange([
          ...routes,
          {
            id,
            points: routeDraft.points,
            anchors: [],  // ✅ initialize anchors array
            cross: [],    // ✅ initialize cross array
          },
        ]);
        setRouteDraft(null);
        setCursorRoute(null);
        return;
      }

      // Pressing "-" removes the currently selected River point (anchor)
      if (e.key === "-" || e.key === "_") {
        if (selectedAnchor) {
          const { routeId, anchorId } = selectedAnchor;
          removeAnchorById(routeId, anchorId);
          setSelectedAnchor(null);
          e.preventDefault();
        }
        return;
      }

      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        e.stopPropagation();
        cancelAllCanvasActions();
        return;
      }

      // Delete key: cables first (if any), else selected route segment
      if (e.key === "Delete" || e.key === "Backspace") {
        if (isTypingTarget) {
          return; // allow normal typing; do NOT delete connections
        }
        // 1) delete selected cables
        if (selectedConnIds.size > 0) {
          const toDelete = new Set(selectedConnIds);
          // Collect labels from connections being deleted for SoT DB cleanup
          const deletedLabels = graph.connections
            .filter((c) => toDelete.has(c.id) && c.label)
            .map((c) => c.label!);
          const next: GraphState = {
            ...graph,
            connections: graph.connections.filter((c) => !toDelete.has(c.id)),
          };
          updateConnectionSelection(new Set());
          onChange(next);
          if (deletedLabels.length > 0 && onConnectionsDeleted) {
            onConnectionsDeleted(deletedLabels);
          }
          return;
        }

        // 2) delete whole route if selected
        if (selectedRouteId) {
          const nextRoutes = routes.filter((r) => r.id !== selectedRouteId);
          onRoutesChange(nextRoutes);
          setSelectedRouteId(null);
          return;
        }

        // 3) delete selected route segment
        if (selectedRouteSeg) {
          const { routeId, segIndex } = selectedRouteSeg;
          const idxRoute = routes.findIndex((r) => r.id === routeId);
          if (idxRoute >= 0) {
            const r = routes[idxRoute];
            const pts = r.points;

            // Nothing to do if malformed
            if (pts.length < 2) {
              // remove whole route
              onRoutesChange(routes.filter(rr => rr.id !== routeId));
              setSelectedRouteSeg(null);
              return;
            }

            // Determine orientation of the selected segment
            const p0 = pts[segIndex];
            const p1 = pts[segIndex + 1];
            if (!p0 || !p1) {
              setSelectedRouteSeg(null);
              return;
            }
            const EPS = 1e-6;
            const isHorizontal = Math.abs(p0.y - p1.y) < EPS;

            if (!isHorizontal) {
              // Default behavior for vertical: remove the endpoint point (previous behavior)
              if (pts.length <= 2) {
                const nextRoutes = routes.filter((rr) => rr.id !== routeId);
                onRoutesChange(nextRoutes);
              } else {
                const removePt = segIndex + 1; // end point of that segment
                const nextPts = pts.filter((_, i) => i !== removePt);

                // Clean anchors: drop any that sat on removed segment, and remap segIndex >= removePt
                const removedSeg = segIndex;
                const remappedAnchors = (r.anchors ?? []).filter(a => a.segIndex !== removedSeg).map(a => {
                  // Segments after removed one shift left by 1
                  return a.segIndex > removedSeg ? { ...a, segIndex: a.segIndex - 1 } : a;
                });
                // Clean cross refs
                const keptAnchorIds = new Set(remappedAnchors.map(a => a.id));
                const nextCross = (r.cross ?? []).filter(c => keptAnchorIds.has(c.fromAnchorId) && keptAnchorIds.has(c.toAnchorId));

                const nextRoutes = routes.slice();
                nextRoutes[idxRoute] = { ...r, points: nextPts, anchors: remappedAnchors, cross: nextCross };
                onRoutesChange(nextRoutes);
              }
            } else {
              // *** HORIZONTAL CASCADE DELETE ***
              // Delete V(left) + H + V(right) -> remove points [h] and [h+1].
              // (Segments removed: [segIndex-1, segIndex, segIndex+1])
              const h = segIndex;

              // If removing h,h+1 leaves < 2 points, delete the whole route
              if (pts.length - 2 < 2) {
                const nextRoutes = routes.filter((rr) => rr.id !== routeId);
                onRoutesChange(nextRoutes);
                setSelectedRouteSeg(null);
                return;
              }

              // Build new points: drop indices h and h+1
              const nextPts = pts.filter((_, i) => i !== h && i !== h + 1);

              // === Anchor & cross cleanup ===
              // Segments removed: s in [h-1, h+1]
              const removedSegStart = Math.max(0, h - 1);
              const removedSegEnd   = Math.min(pts.length - 2, h + 1);
              const removedCount    = (removedSegEnd - removedSegStart + 1); // normally 3

              // Keep anchors not on removed segments, and remap indices after the removed range
              const keptAnchors = (r.anchors ?? []).filter(a => {
                return !(a.segIndex >= removedSegStart && a.segIndex <= removedSegEnd);
              }).map(a => {
                // Segments after removedSegEnd shift left by removedCount
                if (a.segIndex > removedSegEnd) {
                  return { ...a, segIndex: a.segIndex - removedCount };
                }
                return a;
              });

              // Drop cross entries that reference removed anchors
              const keptAnchorIds = new Set(keptAnchors.map(a => a.id));
              const nextCross = (r.cross ?? []).filter(c => keptAnchorIds.has(c.fromAnchorId) && keptAnchorIds.has(c.toAnchorId));

              const nextRoutes = routes.slice();
              nextRoutes[idxRoute] = { ...r, points: nextPts, anchors: keptAnchors, cross: nextCross };
              onRoutesChange(nextRoutes);
            }
          }

          setSelectedRouteSeg(null);
          return;
        }
        // 4) delete selected anchor (if any)
        if (selectedAnchor) {
          const { routeId, anchorId } = selectedAnchor;
          removeAnchorById(routeId, anchorId);
          setSelectedAnchor(null);
          return;
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    }, [
      cancelAllCanvasActions,
      graph,
      onChange,
      onRoutesChange,
      removeAnchorById,
      routeDraft,
      routes,
      selectedAnchor,
      selectedConnIds,
      selectedRouteId,
      selectedRouteSeg,
      setSelectedAnchor,
      setSelectedRouteSeg,
      updateConnectionSelection,
    ]);

  // BODY ports SVG (header is a separate element and irrelevant here)
  function DevicePortsSVG({ d }: { d: Device }) {
    const ports = visiblePortsByDevice.get(d.id) ?? [];
    const w = d.w ?? BOX_W; // BODY width
    const h = d.h ?? BOX_H; // BODY height
    // Compensated scale factor so ports/text stay readable when zoomed out
    const pf = portCompensationFactor(zoom);
    const scaledPortFont = PORT_FONT * pf;
    const scaledXyFont = 12 * pf;
    // Preserve manual port array order (user can reorder in Control tab).
    // Use getPortDirection to properly infer direction from port data (handles fallback to description/name)
    const INs = ports.filter((p) => getPortDirection(p) === "IN");
    const OUTs = ports.filter((p) => getPortDirection(p) === "OUT");
    const armed = pending?.from?.deviceId === d.id ? pending.from.portName : null;

    // Bay unified: compute section-based Y positions for ports
    const bayUnified = (d as any).bayUnified as Device["bayUnified"] | undefined;
    const showSectionDetails = zoom >= ID_BADGE_ZOOM_THRESHOLD;
    const SECTION_LABEL_H = showSectionDetails ? 42 : 22; // Taller when showing device type
    const SECTION_DIVIDER_H = 6; // Divider gap between sections

    // Build a map of portId → sectionIndex for bay unified devices
    const portSectionMap = new Map<string, number>();
    if (bayUnified) {
      bayUnified.sections.forEach((section, sIdx) => {
        for (const pid of section.portIds) {
          portSectionMap.set(pid, sIdx);
        }
      });
    }

    // Compute per-section layout for bay unified devices
    type SectionLayout = { yStart: number; yEnd: number; label: string; childName: string; deviceType: string; sectionIdx: number; portAreaH: number };
    let sectionLayouts: SectionLayout[] = [];
    if (bayUnified && bayUnified.sections.length > 0) {
      const numSections = bayUnified.sections.length;
      const hasAnyCustomHeight = bayUnified.sections.some((s: any) => s.customHeight != null);

      if (hasAnyCustomHeight) {
        // Use custom heights stored per section
        let yOffset = BODY_PAD_TOP;
        for (let i = 0; i < numSections; i++) {
          const sec = bayUnified.sections[i] as any;
          const sectionPortH = sec.customHeight ?? 60;
          const cName = sec.childName || "";
          const dType = sec.deviceType || "";
          const sectionLabel = dType ? `${cName} - ${dType}` : cName;
          sectionLayouts.push({
            yStart: yOffset,
            yEnd: yOffset + SECTION_LABEL_H + sectionPortH,
            label: sectionLabel,
            childName: cName,
            deviceType: dType,
            sectionIdx: i,
            portAreaH: sectionPortH,
          });
          yOffset += SECTION_LABEL_H + sectionPortH + SECTION_DIVIDER_H;
        }
      } else {
        // Distribute port area proportionally to port count per section (original behavior)
        const availableH = h - BODY_PAD_TOP - BODY_PAD_BOTTOM;
        const totalLabelSpace = numSections * SECTION_LABEL_H;
        const totalDividerSpace = (numSections - 1) * SECTION_DIVIDER_H;
        const portAreaH = Math.max(0, availableH - totalLabelSpace - totalDividerSpace);

        const sectionPortCounts = bayUnified.sections.map((sec) => {
          return ports.filter((p) => sec.portIds.includes(p.id)).length;
        });
        const totalPortCount = sectionPortCounts.reduce((a, b) => a + b, 0) || 1;

        let yOffset = BODY_PAD_TOP;
        for (let i = 0; i < numSections; i++) {
          const sectionPortH = Math.max(24, (sectionPortCounts[i] / totalPortCount) * portAreaH);
          const sec = bayUnified.sections[i];
          const cName = sec.childName || "";
          const dType = sec.deviceType || "";
          const sectionLabel = dType ? `${cName} - ${dType}` : cName;
          sectionLayouts.push({
            yStart: yOffset,
            yEnd: yOffset + SECTION_LABEL_H + sectionPortH,
            label: sectionLabel,
            childName: cName,
            deviceType: dType,
            sectionIdx: i,
            portAreaH: sectionPortH,
          });
          yOffset += SECTION_LABEL_H + sectionPortH + SECTION_DIVIDER_H;
        }
      }
    }

    // Helper: compute Y for a port within its bay section
    function pinYBaySection(portId: string, portsInSection: number, idxInSection: number): number {
      const sIdx = portSectionMap.get(portId);
      if (sIdx == null || !sectionLayouts[sIdx]) return pinYLocalBody(h, portsInSection, idxInSection);
      const sec = sectionLayouts[sIdx];
      const portAreaStart = sec.yStart + SECTION_LABEL_H;
      const portAreaH = sec.yEnd - portAreaStart;
      if (portsInSection <= 1) return portAreaStart + portAreaH / 2;
      const gap = portAreaH / (portsInSection + 1);
      return portAreaStart + gap * (idxInSection + 1);
    }

    // For bay unified, group ports by section to compute per-section indices
    let inPortSectionIndices = new Map<string, { count: number; idx: number }>();
    let outPortSectionIndices = new Map<string, { count: number; idx: number }>();
    if (bayUnified) {
      // Group IN ports by section
      const inBySection = new Map<number, Port[]>();
      for (const p of INs) {
        const sIdx = portSectionMap.get(p.id) ?? -1;
        if (!inBySection.has(sIdx)) inBySection.set(sIdx, []);
        inBySection.get(sIdx)!.push(p);
      }
      for (const [sIdx, sectionPorts] of inBySection) {
        sectionPorts.forEach((p, idx) => {
          inPortSectionIndices.set(p.id, { count: sectionPorts.length, idx });
        });
      }
      // Group OUT ports by section
      const outBySection = new Map<number, Port[]>();
      for (const p of OUTs) {
        const sIdx = portSectionMap.get(p.id) ?? -1;
        if (!outBySection.has(sIdx)) outBySection.set(sIdx, []);
        outBySection.get(sIdx)!.push(p);
      }
      for (const [sIdx, sectionPorts] of outBySection) {
        sectionPorts.forEach((p, idx) => {
          outPortSectionIndices.set(p.id, { count: sectionPorts.length, idx });
        });
      }
    }

    // Port separator sections (when not bay unified)
    const sepSections = !bayUnified ? computeSepSections(d, ports, h) : null;
    let inSepSectionIndices = new Map<string, { count: number; idx: number; secIdx: number }>();
    let outSepSectionIndices = new Map<string, { count: number; idx: number; secIdx: number }>();
    if (sepSections) {
      // Group IN ports by separator section
      const inBySec = new Map<number, Port[]>();
      for (const p of INs) {
        const s = sepSections.sectionMap.get(p.id) ?? 0;
        if (!inBySec.has(s)) inBySec.set(s, []);
        inBySec.get(s)!.push(p);
      }
      for (const [s, secPorts] of inBySec) {
        secPorts.forEach((p, idx) => {
          inSepSectionIndices.set(p.id, { count: secPorts.length, idx, secIdx: s });
        });
      }
      // Group OUT ports by separator section
      const outBySec = new Map<number, Port[]>();
      for (const p of OUTs) {
        const s = sepSections.sectionMap.get(p.id) ?? 0;
        if (!outBySec.has(s)) outBySec.set(s, []);
        outBySec.get(s)!.push(p);
      }
      for (const [s, secPorts] of outBySec) {
        secPorts.forEach((p, idx) => {
          outSepSectionIndices.set(p.id, { count: secPorts.length, idx, secIdx: s });
        });
      }
    }

    // Calculate position info for IN ports with X-Y names
    const inPortPositions = INs.map((p, idx) => {
      const xyName = (p.commentIn ?? "").trim();
      const portNameWidth = Math.max(0, (p.name?.length ?? 0) * scaledPortFont * 0.6);
      const xyNameWidth = xyName ? xyName.length * scaledXyFont * 0.6 : 0;
      // Total text width: port circle + gap + port name + gap + xy name
      const totalTextEndX = PIN_INSET + 9 * pf + portNameWidth + (xyName ? 8 * pf + xyNameWidth : 0);
      const secInfo = inPortSectionIndices.get(p.id);
      const sepInfo = inSepSectionIndices.get(p.id);
      const cy = bayUnified && secInfo
        ? pinYBaySection(p.id, secInfo.count, secInfo.idx)
        : sepSections && sepInfo
          ? pinYSepSection(sepSections.sectionLayout[sepInfo.secIdx], sepInfo.count, sepInfo.idx)
          : pinYLocalBody(h, INs.length, idx);
      return {
        port: p,
        cx: PIN_INSET,
        cy,
        xyName,
        portNameWidth,
        xyNameWidth,
        totalTextEndX: totalTextEndX + 8, // Add safe margin
      };
    });

    // Calculate position info for OUT ports with X-Y names
    const outPortPositions = OUTs.map((p, idx) => {
      const xyName = (p.commentOut ?? "").trim();
      const portNameWidth = Math.max(0, (p.name?.length ?? 0) * scaledPortFont * 0.6);
      const xyNameWidth = xyName ? xyName.length * scaledXyFont * 0.6 : 0;
      // Total text start position from the right
      const totalTextStartX = (w - PIN_INSET) - 9 * pf - portNameWidth - (xyName ? 8 * pf + xyNameWidth : 0);
      const secInfo = outPortSectionIndices.get(p.id);
      const sepInfo = outSepSectionIndices.get(p.id);
      const cy = bayUnified && secInfo
        ? pinYBaySection(p.id, secInfo.count, secInfo.idx)
        : sepSections && sepInfo
          ? pinYSepSection(sepSections.sectionLayout[sepInfo.secIdx], sepInfo.count, sepInfo.idx)
          : pinYLocalBody(h, OUTs.length, idx);
      return {
        port: p,
        cx: w - PIN_INSET,
        cy,
        xyName,
        portNameWidth,
        xyNameWidth,
        totalTextStartX: totalTextStartX - 8, // Add safe margin
      };
    });

    // Calculate middle X for vertical routing (like vertex connect)
    const midX = w / 2;

    // Check if a cross-point is in the video flow path
    const isXpInVideoFlow = (xp: { fromPortId: string; toPortId: string }) => {
      const fromKey = `${d.id}:${xp.fromPortId}`;
      const toKey = `${d.id}:${xp.toPortId}`;
      return videoFlowPath.portKeys.has(fromKey) && videoFlowPath.portKeys.has(toKey);
    };

    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="absolute inset-0"
        style={{ overflow: "visible" }}
      >
        {/* Cross-point internal routing lines - rendered first (behind ports) */}
        {(Array.isArray(d.crossPoints) ? d.crossPoints : []).map((xp) => {
          const inPos = inPortPositions.find((p) => p.port.id === xp.fromPortId);
          const outPos = outPortPositions.find((p) => p.port.id === xp.toPortId);
          if (!inPos || !outPos) return null;

          const color = xp.color || "#94a3b8";
          const isHighlighted = mode === "videoFlow" && videoFlowHighlight && isXpInVideoFlow(xp);
          const baseOpacity = mode === "videoFlow" && videoFlowHighlight ? (isHighlighted ? 0.9 : 0.1) : 0.15;

          // Safe start X: after all input port text
          const safeStartX = Math.max(inPos.totalTextEndX, midX - 20);
          // Safe end X: before all output port text
          const safeEndX = Math.min(outPos.totalTextStartX, midX + 20);

          const startY = inPos.cy;
          const endY = outPos.cy;

          // Vertical-Horizontal routing through middle vertex
          // Path: startX,startY -> midX,startY -> midX,endY -> endX,endY
          const pathD = `M ${safeStartX} ${startY} H ${midX} V ${endY} H ${safeEndX}`;

          return (
            <g key={xp.id}>
              <path
                d={pathD}
                fill="none"
                stroke={isHighlighted ? color : "#64748b"}
                strokeWidth={isHighlighted ? 2 : 1}
                strokeDasharray={isHighlighted ? "none" : "3,2"}
                opacity={baseOpacity}
                pointerEvents="none"
              />
            </g>
          );
        })}

        {/* Loopback connection lines — rendered inside device body so they appear on top of the background */}
        {visibleConnections
          .filter((c) => c.isLoop && c.from.deviceId === d.id && c.to.deviceId === d.id)
          .map((c) => {
            // Find port positions in device-local coordinates
            const fromPort = ports.find((p) => p.id === c.from.portId || p.name === c.from.portName);
            const toPort = ports.find((p) => p.id === c.to.portId || p.name === c.to.portName);
            if (!fromPort || !toPort) return null;

            const fromDir = getPortDirection(fromPort);
            const toDir = getPortDirection(toPort);
            const fromByDir = ports.filter((p) => getPortDirection(p) === fromDir);
            const toByDir = ports.filter((p) => getPortDirection(p) === toDir);
            const fromIdx = fromByDir.findIndex((p) => p.id === fromPort.id || p.name === fromPort.name);
            const toIdx = toByDir.findIndex((p) => p.id === toPort.id || p.name === toPort.name);
            if (fromIdx < 0 || toIdx < 0) return null;

            // Compute local Y using the same logic as port positions
            const fromInfo = fromDir === "IN"
              ? inPortPositions.find((pp) => pp.port.id === fromPort.id)
              : outPortPositions.find((pp) => pp.port.id === fromPort.id);
            const toInfo = toDir === "IN"
              ? inPortPositions.find((pp) => pp.port.id === toPort.id)
              : outPortPositions.find((pp) => pp.port.id === toPort.id);
            if (!fromInfo || !toInfo) return null;

            const fx = fromInfo.cx;
            const fy = fromInfo.cy;
            const tx = toInfo.cx;
            const ty = toInfo.cy;

            const isSelected = selectedConnIds.has(c.id);
            const cableColor = isSelected
              ? "rgba(59,130,246,0.95)"
              : c.color ?? "rgba(148,163,184,0.9)";

            // Route: horizontal 20% inward from each port, then vertical, then to target
            const inset = w * 0.2;
            const fromBendX = fromDir === "IN" ? fx + inset : fx - inset;
            const toBendX = toDir === "IN" ? tx + inset : tx - inset;
            const pathD = fromBendX === toBendX
              ? `M ${fx} ${fy} H ${fromBendX} V ${ty} H ${tx}`
              : `M ${fx} ${fy} H ${fromBendX} V ${(fy + ty) / 2} H ${toBendX} V ${ty} H ${tx}`;

            return (
              <g key={`loop-${c.id}`}>
                {/* Fat transparent hit area for selection */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={10}
                  pointerEvents="stroke"
                  style={{ cursor: "pointer" }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    handleConnectionMouseDown(c, e);
                  }}
                />
                {/* Visible cable line */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={cableColor}
                  strokeWidth={isSelected ? 3 : 2}
                  pointerEvents="none"
                />
              </g>
            );
          })}

        {/* Bay unified section backgrounds and labels */}
        {bayUnified && sectionLayouts.map((sec, sIdx) => {
          const isSelectedSection = selectedBaySectionIdx === sec.sectionIdx;
          return (
            <g key={`bay-section-${sIdx}`}>
              {/* Section clickable background */}
              <rect
                x={2}
                y={sec.yStart}
                width={w - 4}
                height={sec.yEnd - sec.yStart}
                rx={4}
                fill={isSelectedSection ? "rgba(0,180,216,0.08)" : "rgba(255,255,255,0.015)"}
                stroke={isSelectedSection ? "rgba(0,180,216,0.4)" : "transparent"}
                strokeWidth={1}
                strokeDasharray={isSelectedSection ? "none" : "none"}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  onBaySectionSelect?.(d.id, isSelectedSection ? null : sec.sectionIdx);
                }}
              />
              {/* Section label bar */}
              <rect
                x={4}
                y={sec.yStart + 1}
                width={w - 8}
                height={SECTION_LABEL_H - 2}
                rx={3}
                fill={isSelectedSection ? "rgba(0,180,216,0.15)" : "rgba(148,163,184,0.06)"}
                pointerEvents="none"
              />
              {/* Section module name (always visible — matches header name sizing) */}
              <text
                x={8}
                y={sec.yStart + (showSectionDetails ? 16 : SECTION_LABEL_H * 0.55)}
                fontSize={showSectionDetails ? 15 * pf : 10 * pf}
                fill={isSelectedSection ? "#ffffff" : "rgb(241,245,249)"}
                dominantBaseline="middle"
                textAnchor="start"
                fontWeight="600"
                pointerEvents="none"
                style={isSelectedSection ? {
                  filter: `drop-shadow(0 0 6px ${ZIMA}) drop-shadow(0 0 12px ${ZIMA}60)`,
                } : {
                  filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))",
                }}
              >
                {sec.childName}
              </text>
              {/* Section device type (hidden when zoomed out — matches header device type sizing) */}
              {showSectionDetails && sec.deviceType ? (
                <text
                  x={8}
                  y={sec.yStart + 34}
                  fontSize={12 * pf}
                  fill={isSelectedSection ? "rgba(255,255,255,0.95)" : "rgba(203,213,225,0.8)"}
                  dominantBaseline="middle"
                  textAnchor="start"
                  fontWeight="400"
                  pointerEvents="none"
                  style={isSelectedSection ? {
                    filter: `drop-shadow(0 0 4px ${ZIMA}80)`,
                  } : undefined}
                >
                  {sec.deviceType}
                </text>
              ) : null}
              {/* Section resize handle (drag bar at bottom of section) */}
              <rect
                x={10}
                y={sec.yEnd - 4}
                width={w - 20}
                height={8}
                rx={2}
                fill="transparent"
                style={{ cursor: "ns-resize" }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  // Compute current port-area heights for all sections
                  const origHeights = sectionLayouts.map((sl) => sl.portAreaH);
                  setSectionResizing({
                    deviceId: d.id,
                    sectionIdx: sec.sectionIdx,
                    sy: e.clientY,
                    origHeights,
                  });
                }}
              />
              {/* Small visual indicator for resize handle on hover */}
              <line
                x1={w * 0.35}
                y1={sec.yEnd - 1}
                x2={w * 0.65}
                y2={sec.yEnd - 1}
                stroke="rgba(148,163,184,0.25)"
                strokeWidth={2}
                strokeLinecap="round"
                pointerEvents="none"
              />
              {/* Separator line between sections (not after the last one) */}
              {sIdx < sectionLayouts.length - 1 && (
                <line
                  x1={6}
                  y1={sec.yEnd + SECTION_DIVIDER_H * 0.5}
                  x2={w - 6}
                  y2={sec.yEnd + SECTION_DIVIDER_H * 0.5}
                  stroke="rgba(148,163,184,0.35)"
                  strokeWidth={1}
                  strokeDasharray="4,3"
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}

        {/* Port separator lines (non-bay-unified devices) */}
        {sepSections && sepSections.dividerYs.map((divY, i) => {
          const seps = d.portSeparators ?? [];
          return (
            <g key={`port-sep-${i}`}>
              {/* Visible separator line */}
              <line
                x1={6}
                y1={divY}
                x2={w - 6}
                y2={divY}
                stroke="rgba(251,146,60,0.55)"
                strokeWidth={1.5}
                strokeDasharray="6,4"
                pointerEvents="none"
              />
              {/* Wider invisible grab handle for dragging */}
              <rect
                x={4}
                y={divY - 5}
                width={w - 8}
                height={10}
                fill="transparent"
                style={{ cursor: "ns-resize" }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setSepLineDrag({
                    deviceId: d.id,
                    sepArrayIdx: i,
                    origSepValue: seps[i],
                    sy: e.clientY,
                    lastApplied: seps[i],
                  });
                }}
              />
            </g>
          );
        })}

        {/* IN Ports */}
        {inPortPositions.map(({ port, cx, cy, xyName, portNameWidth }) => {
          const locked = isPortLocked(port);
          const selected = armed === port.name;
          const portKey = makePortKey(d.id, port.id ?? null, port.name ?? null);
          const isSelectedPort = portKey ? focusedPortSet.has(portKey) : false;
          const videoFlowPortKey = `${d.id}:${port.id}`;
          const isInVideoFlow = videoFlowPath.portKeys.has(videoFlowPortKey);
          const baseRadius = selected || isSelectedPort || isInVideoFlow ? 7 : 6;
          const radius = baseRadius * pf;
          const categoryColor = getPortCategoryColor(port) ?? "#94a3b8";
          const fillColor = locked ? "#64748b" : isInVideoFlow ? "#06b6d4" : categoryColor;
          const strokeColor = locked ? "#475569" : isInVideoFlow ? "#22d3ee" : isSelectedPort ? "#bef264" : selected ? "#34d399" : "rgba(255,255,255,0.7)";
          const sw = (selected || isSelectedPort || isInVideoFlow ? 3 : 1.5) * pf;
          const shapeInfo = getPortShape(port);
          return (
            <g
              key={port.id}
              className={locked ? "cursor-not-allowed" : "cursor-crosshair"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (!locked) handlePortClick(d, port);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                handlePortDoubleClick(d, port);
              }}
            >
              {shapeInfo.shape === "lock" && (<>
                {/* Locked port: horizontal dashed line ending in a small circle  ---o */}
                <line x1={cx} y1={cy} x2={cx + radius * 2.5} y2={cy} stroke={strokeColor} strokeWidth={sw} strokeDasharray={`${radius * 0.6},${radius * 0.35}`} />
                <circle cx={cx + radius * 2.5 + radius * 0.6} cy={cy} r={radius * 0.55} fill="none" stroke={strokeColor} strokeWidth={sw} />
              </>)}
              {shapeInfo.shape === "circle" && (
                <circle cx={cx} cy={cy} r={radius} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "rectangle" && (
                <rect x={cx - radius} y={cy - radius * 0.7} width={radius * 2} height={radius * 1.4} rx={1} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "trapezoid" && (
                <polygon points={`${cx - radius * 0.7},${cy - radius * 0.8} ${cx + radius * 0.7},${cy - radius * 0.8} ${cx + radius},${cy + radius * 0.8} ${cx - radius},${cy + radius * 0.8}`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "diamond" && (
                <polygon points={`${cx},${cy - radius} ${cx + radius},${cy} ${cx},${cy + radius} ${cx - radius},${cy}`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "d-shape" && (
                <path d={`M ${cx - radius * 0.5},${cy - radius} L ${cx + radius * 0.3},${cy - radius} A ${radius * 0.7} ${radius} 0 0 1 ${cx + radius * 0.3},${cy + radius} L ${cx - radius * 0.5},${cy + radius} Z`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "square" && (
                <rect x={cx - radius * 0.85} y={cy - radius * 0.85} width={radius * 1.7} height={radius * 1.7} rx={1} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "square-letter" && (<>
                <rect x={cx - radius} y={cy - radius} width={radius * 2} height={radius * 2} rx={1} fill="#1e293b" stroke={strokeColor} strokeWidth={sw} />
                <text x={cx} y={cy + 0.5} fontSize={radius * 1.3} fill="#fff" dominantBaseline="middle" textAnchor="middle" fontWeight="bold" pointerEvents="none">{shapeInfo.letter}</text>
              </>)}
              <text x={cx + 9 * pf} y={cy + 0.5} fontSize={scaledPortFont} fill={locked ? "#64748b" : "#e2e8f0"} dominantBaseline="middle">
                {port.name}
              </text>
            </g>
          );
        })}

        {/* Movable device comments — clipped to body, hidden below 60 % zoom */}
        {zoom >= 0.6 && (d.comments ?? []).length > 0 && (
          <>
            <defs>
              <clipPath id={`comment-clip-${d.id}`}>
                <rect x={0} y={0} width={w} height={h} />
              </clipPath>
            </defs>
            <g clipPath={`url(#comment-clip-${d.id})`}>
              {(d.comments ?? []).map((comment) => (
                <text
                  key={comment.id}
                  x={comment.x}
                  y={comment.y}
                  fontSize={comment.fontSize * pf}
                  fill={comment.color}
                  dominantBaseline="middle"
                  style={{ cursor: "move", userSelect: "none" }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setCommentDrag({
                      deviceId: d.id,
                      commentId: comment.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: comment.x,
                      origY: comment.y,
                    });
                  }}
                >
                  {comment.text}
                </text>
              ))}
            </g>
          </>
        )}

        {/* OUT Ports */}
        {outPortPositions.map(({ port, cx, cy, xyName, portNameWidth }) => {
          const locked = isPortLocked(port);
          const selected = armed === port.name;
          const portKey = makePortKey(d.id, port.id ?? null, port.name ?? null);
          const isSelectedPort = portKey ? focusedPortSet.has(portKey) : false;
          const videoFlowPortKey = `${d.id}:${port.id}`;
          const isInVideoFlow = videoFlowPath.portKeys.has(videoFlowPortKey);
          const baseRadius = selected || isSelectedPort || isInVideoFlow ? 7 : 6;
          const radius = baseRadius * pf;
          const categoryColor = getPortCategoryColor(port) ?? "#94a3b8";
          const fillColor = locked ? "#64748b" : isInVideoFlow ? "#06b6d4" : categoryColor;
          const strokeColor = locked ? "#475569" : isInVideoFlow ? "#22d3ee" : isSelectedPort ? "#bef264" : selected ? "#60a5fa" : "rgba(255,255,255,0.7)";
          const sw = (selected || isSelectedPort || isInVideoFlow ? 3 : 1.5) * pf;
          const shapeInfo = getPortShape(port);

          // Position text to the left of the port
          const labelX = cx - 9 * pf;
          const xyNameX = labelX - portNameWidth - 6 * pf;

          return (
            <g
              key={port.id}
              className={locked ? "cursor-not-allowed" : "cursor-crosshair"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (!locked) handlePortClick(d, port);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                handlePortDoubleClick(d, port);
              }}
            >
              {shapeInfo.shape === "lock" && (<>
                {/* Locked port: small circle followed by horizontal dashed line  o---  (mirrored for OUT side) */}
                <circle cx={cx - radius * 2.5 - radius * 0.6} cy={cy} r={radius * 0.55} fill="none" stroke={strokeColor} strokeWidth={sw} />
                <line x1={cx - radius * 2.5} y1={cy} x2={cx} y2={cy} stroke={strokeColor} strokeWidth={sw} strokeDasharray={`${radius * 0.6},${radius * 0.35}`} />
              </>)}
              {shapeInfo.shape === "circle" && (
                <circle cx={cx} cy={cy} r={radius} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "rectangle" && (
                <rect x={cx - radius} y={cy - radius * 0.7} width={radius * 2} height={radius * 1.4} rx={1} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "trapezoid" && (
                <polygon points={`${cx - radius * 0.7},${cy - radius * 0.8} ${cx + radius * 0.7},${cy - radius * 0.8} ${cx + radius},${cy + radius * 0.8} ${cx - radius},${cy + radius * 0.8}`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "diamond" && (
                <polygon points={`${cx},${cy - radius} ${cx + radius},${cy} ${cx},${cy + radius} ${cx - radius},${cy}`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "d-shape" && (
                <path d={`M ${cx - radius * 0.5},${cy - radius} L ${cx + radius * 0.3},${cy - radius} A ${radius * 0.7} ${radius} 0 0 1 ${cx + radius * 0.3},${cy + radius} L ${cx - radius * 0.5},${cy + radius} Z`} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "square" && (
                <rect x={cx - radius * 0.85} y={cy - radius * 0.85} width={radius * 1.7} height={radius * 1.7} rx={1} fill={fillColor} stroke={strokeColor} strokeWidth={sw} />
              )}
              {shapeInfo.shape === "square-letter" && (<>
                <rect x={cx - radius} y={cy - radius} width={radius * 2} height={radius * 2} rx={1} fill="#1e293b" stroke={strokeColor} strokeWidth={sw} />
                <text x={cx} y={cy + 0.5} fontSize={radius * 1.3} fill="#fff" dominantBaseline="middle" textAnchor="middle" fontWeight="bold" pointerEvents="none">{shapeInfo.letter}</text>
              </>)}
              <text
                x={labelX}
                y={cy + 0.5}
                fontSize={scaledPortFont}
                fill={locked ? "#64748b" : "#e2e8f0"}
                dominantBaseline="middle"
                textAnchor="end"
              >
                {port.name}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  // Pre-compute connection geometries once per render to avoid duplicate calculations
  // in the visual pass and interactive pass
  const geometryCache = new Map<string, ConnectionGeometry | null>();
  for (const c of visibleConnections) {
    geometryCache.set(c.id, buildConnectionGeometry(c));
  }

  return (
    <div
      ref={canvasRef}
      className="absolute inset-0 overflow-hidden select-none"
      style={{ backgroundColor: canvasBgColor }}
      onWheel={onWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2">
        <div
          className="inline-flex rounded-full border border-white/[0.06] shadow-lg"
          style={{ background: "rgba(15,23,42,0.75)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}
        >
          {LAYER_META.map((layer) => {
            const tabColorMap: Record<string, string> = {
              video: "#a855f7", audio: "#10b981", network: "#0ea5e9",
              ip: "#6366f1", fiber: "#f59e0b", power: "#ef4444",
              control: "#06b6d4", monitoring: "#84cc16", sync: "#64748b",
            };
            const lc = tabColorMap[layer.id] || "#0ea5e9";
            const isActive = activeLayer === layer.id;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onLayerSelect) {
                    onLayerSelect(layer.id);
                  } else {
                    setActiveLayer(layer.id);
                  }
                }}
                className={`pointer-events-auto px-3 py-1 text-[11px] font-medium first:rounded-l-full last:rounded-r-full transition-all duration-200 ${
                  isActive ? "text-white" : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
                }`}
                style={isActive ? {
                  background: `${lc}30`,
                  boxShadow: `0 0 12px ${lc}20, inset 0 1px 0 ${lc}25`,
                } : undefined}
              >
                {`${layer.label} (${layer.key})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Zoom navigation controls – top-right */}
      <div className="pointer-events-none absolute right-3 top-2 z-20">
        <div
          className="pointer-events-auto inline-flex items-center gap-0.5 rounded-lg border border-white/[0.06] px-1 py-0.5 shadow-lg"
          style={{ background: "rgba(15,23,42,0.80)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}
        >
          <button
            type="button"
            className="grid h-6 w-6 place-items-center rounded text-slate-300 transition hover:bg-white/10 hover:text-white"
            title="Zoom out"
            onClick={() => {
              const next = clampZoom(zoom / 1.2);
              if (next === zoom) return;
              const rect = canvasRef.current?.getBoundingClientRect();
              if (rect) {
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                const wx = (cx - pan.x) / zoom;
                const wy = (cy - pan.y) / zoom;
                onViewChange({ zoom: next, pan: { x: cx - wx * next, y: cy - wy * next } });
              } else {
                onViewChange({ zoom: next });
              }
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>

          <button
            type="button"
            className="min-w-[44px] px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums text-slate-200 rounded transition hover:bg-white/10 hover:text-white"
            title="Reset to 100%"
            onClick={() => {
              const rect = canvasRef.current?.getBoundingClientRect();
              if (rect) {
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                const wx = (cx - pan.x) / zoom;
                const wy = (cy - pan.y) / zoom;
                onViewChange({ zoom: 1, pan: { x: cx - wx, y: cy - wy } });
              } else {
                onViewChange({ zoom: 1 });
              }
            }}
          >
            {Math.round(zoom * 100)}%
          </button>

          <button
            type="button"
            className="grid h-6 w-6 place-items-center rounded text-slate-300 transition hover:bg-white/10 hover:text-white"
            title="Zoom in"
            onClick={() => {
              const next = clampZoom(zoom * 1.2);
              if (next === zoom) return;
              const rect = canvasRef.current?.getBoundingClientRect();
              if (rect) {
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                const wx = (cx - pan.x) / zoom;
                const wy = (cy - pan.y) / zoom;
                onViewChange({ zoom: next, pan: { x: cx - wx * next, y: cy - wy * next } });
              } else {
                onViewChange({ zoom: next });
              }
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>

          <div className="mx-0.5 h-4 w-px bg-white/10" />

          <button
            type="button"
            className="grid h-6 w-6 place-items-center rounded text-slate-300 transition hover:bg-white/10 hover:text-white"
            title="Fit to view"
            onClick={() => {
              if (devices.length === 0) return;
              const rect = canvasRef.current?.getBoundingClientRect();
              if (!rect) return;
              let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
              for (const d of devices) {
                const dw = d.w ?? BOX_W;
                const dh = (d.h ?? BOX_H) + BODY_PAD_TOP;
                minX = Math.min(minX, d.x);
                minY = Math.min(minY, d.y);
                maxX = Math.max(maxX, d.x + dw);
                maxY = Math.max(maxY, d.y + dh);
              }
              const contentW = maxX - minX || 1;
              const contentH = maxY - minY || 1;
              const pad = 60;
              const fitZoom = clampZoom(Math.min(
                (rect.width - pad * 2) / contentW,
                (rect.height - pad * 2) / contentH,
              ));
              const cx = (minX + maxX) / 2;
              const cy = (minY + maxY) / 2;
              onViewChange({
                zoom: fitZoom,
                pan: {
                  x: rect.width / 2 - cx * fitZoom,
                  y: rect.height / 2 - cy * fitZoom,
                },
              });
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          </button>

          <div className="mx-0.5 h-4 w-px bg-white/10" />

          <button
            type="button"
            className={`grid h-6 w-6 place-items-center rounded transition hover:bg-white/10 hover:text-white ${defaultArea ? "text-sky-400" : "text-slate-300"}`}
            title={defaultArea ? "Go to home area (Shift+click to set)" : "Go to devices (Shift+click to set home area)"}
            onClick={(e) => {
              if (e.shiftKey) {
                const rect = canvasRef.current?.getBoundingClientRect();
                if (!rect) return;
                const centerX = (rect.width / 2 - pan.x) / zoom;
                const centerY = (rect.height / 2 - pan.y) / zoom;
                onDefaultAreaChange?.({ x: centerX, y: centerY, zoom });
              } else if (defaultArea) {
                // Navigate to saved default area
                const rect = canvasRef.current?.getBoundingClientRect();
                if (!rect) return;
                onViewChange({
                  zoom: defaultArea.zoom,
                  pan: {
                    x: rect.width / 2 - defaultArea.x * defaultArea.zoom,
                    y: rect.height / 2 - defaultArea.y * defaultArea.zoom,
                  },
                });
              } else if (devices.length > 0) {
                // No default area set — fit to devices (same as "Fit to View")
                const rect = canvasRef.current?.getBoundingClientRect();
                if (!rect) return;
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                for (const d of devices) {
                  const dw = d.w ?? BOX_W;
                  const dh = (d.h ?? BOX_H) + BODY_PAD_TOP;
                  minX = Math.min(minX, d.x);
                  minY = Math.min(minY, d.y);
                  maxX = Math.max(maxX, d.x + dw);
                  maxY = Math.max(maxY, d.y + dh);
                }
                const contentW = maxX - minX || 1;
                const contentH = maxY - minY || 1;
                const pad = 60;
                const fitZoom = clampZoom(Math.min(
                  (rect.width - pad * 2) / contentW,
                  (rect.height - pad * 2) / contentH,
                ));
                const cx = (minX + maxX) / 2;
                const cy = (minY + maxY) / 2;
                onViewChange({
                  zoom: fitZoom,
                  pan: {
                    x: rect.width / 2 - cx * fitZoom,
                    y: rect.height / 2 - cy * fitZoom,
                  },
                });
              } else {
                // No devices, no default area — go to origin where new devices will appear
                const rect = canvasRef.current?.getBoundingClientRect();
                if (!rect) return;
                const originZoom = 1;
                // Devices are placed starting at (80, 80), center view there
                onViewChange({
                  zoom: originZoom,
                  pan: {
                    x: rect.width / 2 - 80 * originZoom,
                    y: rect.height / 2 - 80 * originZoom,
                  },
                });
              }
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
          </button>
        </div>
      </div>

      {showGrid && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              `linear-gradient(to right, ${isLightColor(canvasBgColor) ? "rgba(0,0,0,0.06)" : "rgba(100,116,139,0.15)"} 1px, transparent 1px), linear-gradient(to bottom, ${isLightColor(canvasBgColor) ? "rgba(0,0,0,0.06)" : "rgba(100,116,139,0.15)"} 1px, transparent 1px)`,
            backgroundSize: `${gridCell}px ${gridCell}px`,
            backgroundPosition: `${gridPosX}px ${gridPosY}px`,
          }}
        />
      )}

      <div className="absolute inset-0">
        <div className="absolute inset-0" data-world-background />
        {/* World wrapper */}
        <div
          ref={worldRef}
          className="absolute inset-0"
          style={{
            // Apply world transform ONCE to everything inside: the canvas and label overlays
            // must share this single viewport transform so they stay aligned.
            transform: viewportCssTransform(viewport),
            transformOrigin: "0 0",
            overflow: "visible",
          }}
        >
        {/* === Everything below is now inside the transformed world === */}

        {/* Device vertices (layout helpers) — hidden when hideVertexStems is on */}
        {!hideVertexStems && deviceVertices.map((v) => {
          // Ensure vertex line always extends past its owning device body
          const ownerDev = deviceMap.get(v.deviceId);
          const devBottom = ownerDev
            ? (ownerDev.y ?? 0) + (ownerDev.h ?? BOX_H) + 8
            : 0;
          const effectiveYBottom = Math.max(v.yBottom, devBottom);
          const lineH = Math.max(4, effectiveYBottom - v.yTop);
          const handleSize = 10;
          const isSelected = vertexIdsSafe.has(v.id);

          const startDrag = (
            e: React.MouseEvent<HTMLDivElement, MouseEvent>,
            dragMode: "move" | "resize-top" | "resize-bottom"
          ) => {
            e.stopPropagation();
            e.preventDefault();
            const additive = e.ctrlKey || e.metaKey;
            const start = clientToWorld(e, viewport);
            onClearFocusedPorts();

            const isSelected = vertexIdsSafe.has(v.id);
            const currentSelection = Array.from(vertexIdsSafe);

            let ids: string[];

            if (additive) {
              if (isSelected) {
                ids = currentSelection.filter((id) => id !== v.id);
              } else {
                ids = [...currentSelection, v.id];
              }
            } else if (isSelected) {
              ids = currentSelection;
            } else {
              ids = [v.id];
            }

            const nextSelection = new Set(ids);

            const preserveExisting = additive || isSelected;

            updateVertexSelection(nextSelection, {
              preserveDevices: preserveExisting,
              preserveConnections: preserveExisting,
            });

            const selectedVertices = (graph.deviceVertices ?? []).filter((vertex) =>
              nextSelection.has(vertex.id)
            );

            const deviceIds = dragMode === "move" ? Array.from(selectedIds) : [];

            setVertexDrag({
              vertexId: v.id,
              vertexIds: ids,
              mode: dragMode,
              start,
              orig: Object.fromEntries(selectedVertices.map((vertex) => [vertex.id, vertex])),
              deviceIds,
              deviceOrig: Object.fromEntries(
                deviceIds
                  .map((id) => {
                    const dev = devices.find((d) => d.id === id);
                    return dev ? [id, { x: dev.x ?? 0, y: dev.y ?? 0 }] : null;
                  })
                  .filter(Boolean) as [string, { x: number; y: number }][],
              ),
            });
          };

          const hitPad = 8; // extra px each side for easier clicking
          return (
            <React.Fragment key={v.id}>
              {/* Wider transparent hit area for easier selection */}
              <div
                className="absolute"
                style={{
                  left: v.x - hitPad,
                  top: v.yTop,
                  width: 2 + hitPad * 2,
                  height: lineH,
                  cursor: "ew-resize",
                  zIndex: 9,
                }}
                onMouseDown={(e) => startDrag(e, "move")}
              />
              {/* Visible vertex line */}
              <div
                className="absolute pointer-events-none"
                style={{
                  left: v.x,
                  top: v.yTop,
                  width: 2,
                  height: lineH,
                  backgroundColor: "#22c55e",
                  opacity: isSelected ? 1 : 0.7,
                  zIndex: 10,
                }}
              />

              <div
                className="absolute bg-emerald-400 border border-emerald-900"
                style={{
                  width: handleSize,
                  height: handleSize,
                  left: v.x - handleSize / 2,
                  top: v.yTop - handleSize / 2,
                  cursor: "ns-resize",
                  zIndex: 11,
                }}
                onMouseDown={(e) => startDrag(e, "resize-top")}
              />

              <div
                className="absolute bg-emerald-400 border border-emerald-900"
                style={{
                  width: handleSize,
                  height: handleSize,
                  left: v.x - handleSize / 2,
                  top: v.yTop + lineH - handleSize / 2,
                  cursor: "ns-resize",
                  zIndex: 11,
                }}
                onMouseDown={(e) => startDrag(e, "resize-bottom")}
              />
            </React.Fragment>
          );
        })}

        {/* Device-to-device connections (existing graph.connections) */}
        {visibleConnections.map((c) => {
          // Skip loopback connections — they are rendered inside DevicePortsSVG
          if (c.isLoop && c.from.deviceId === c.to.deviceId) return null;
          const geom = geometryCache.get(c.id);
          if (!geom) return null;

          const hasVertexRouting = Boolean(c.sourceVertexId || c.targetVertexId);
          const patchPanel = c.patchPanel;
          const terminationIn = patchPanel?.in;
          const terminationOut = patchPanel?.out;
          const inIndex = getPatchPanelIndex(terminationIn);
          const outIndex = getPatchPanelIndex(terminationOut);
          const shouldShowPatchPanel =
            patchPanel?.enabled &&
            !!inIndex?.row &&
            !!outIndex?.row &&
            inIndex?.index != null &&
            outIndex?.index != null;
          const breakT = Math.max(0.02, Math.min(0.98, patchPanel?.breakT ?? 0.5));
          const patchPanelGeometry = shouldShowPatchPanel ? getConnectionPoints(c) : null;
          const split = patchPanelGeometry
            ? splitPolylineAtMainRun(patchPanelGeometry.points, breakT, c.id)
            : null;

          const effectiveHideLines = hideVertexLines || pointerCableIds?.has(c.id);
          const hidePatchPanelLine = effectiveHideLines && shouldShowPatchPanel;
          const renderPaths = hidePatchPanelLine
            ? hasVertexRouting
              ? geom.paths
              : []
            : split
            ? [{ d: pathFromPoints(split.before) }, { d: pathFromPoints(split.after) }]
            : geom.paths;

          const isInVideoFlow = videoFlowPath.connectionIds.has(c.id);

          // Detect power cable (double-line style) from connected port types
          const _fromDev = deviceMap.get(c.from.deviceId);
          const _toDev = deviceMap.get(c.to.deviceId);
          const _fromPort = _fromDev ? resolvePortForDevice(_fromDev, c.from, visiblePortsByDevice.get(_fromDev.id) ?? _fromDev.ports ?? []) : null;
          const _toPort = _toDev ? resolvePortForDevice(_toDev, c.to, visiblePortsByDevice.get(_toDev.id) ?? _toDev.ports ?? []) : null;
          const isPowerCable = (_fromPort?.type && resolveSignalLineStyle(String(_fromPort.type)) === "double") ||
                               (_toPort?.type && resolveSignalLineStyle(String(_toPort.type)) === "double");
          const cableColor = isInVideoFlow ? "#22d3ee" : c.color ?? "rgba(148,163,184,0.9)";
          const flowOpacity = mode === "videoFlow" && videoFlowHighlight && !isInVideoFlow ? 0.2 : 1;

          return renderPaths.map((path, idx) =>
            isPowerCable && !isInVideoFlow ? (
              <g key={`${c.id}-${idx}`}>
                <path d={path.d} fill="none" stroke={cableColor} strokeWidth={path.thin ? 3 : 5} pointerEvents="none" opacity={flowOpacity} />
                <path d={path.d} fill="none" stroke={canvasBgColor} strokeWidth={path.thin ? 1 : 1.5} pointerEvents="none" opacity={flowOpacity} />
              </g>
            ) : (
              <path
                key={`${c.id}-${idx}`}
                d={path.d}
                fill="none"
                stroke={cableColor}
                strokeWidth={isInVideoFlow ? 3 : path.thin ? 1.5 : 2}
                pointerEvents="none"
                opacity={flowOpacity}
              />
            )
          );
        })}

        {/* Connection + routes overlay */}
        <svg
          data-world-overlay
          width="100%"
          height="100%"
          className="absolute inset-0"
          style={{ overflow: "visible" }}
        >
          {/* Device-to-device connections (interactive + selectable) */}
          <g pointerEvents="visibleStroke">
            {visibleConnections.map((c) => {
              // Skip loopback connections — they are rendered inside DevicePortsSVG
              if (c.isLoop && c.from.deviceId === c.to.deviceId) return null;
              const geom = geometryCache.get(c.id);
              const Adev = deviceMap.get(c.from.deviceId);
              const Bdev = deviceMap.get(c.to.deviceId);
              if (!geom) return null;
              const Aports = visiblePortsByDevice.get(Adev?.id ?? "") ?? Adev?.ports ?? [];
              const Bports = visiblePortsByDevice.get(Bdev?.id ?? "") ?? Bdev?.ports ?? [];
              const Aport = resolvePortForDevice(Adev, c.from, Aports);
              const Bport = resolvePortForDevice(Bdev, c.to, Bports);
              const A = Aport ? getPortWorldPosition(Adev!, Aport, Aports) : deviceCenter(Adev);
              const B = Bport ? getPortWorldPosition(Bdev!, Bport, Bports) : deviceCenter(Bdev);
              const isSelected = selectedConnIds.has(c.id);
              const hasVertexRouting = Boolean(c.sourceVertexId || c.targetVertexId);
              const effectiveHideLines = hideVertexLines || pointerCableIds?.has(c.id);
              const hideLegacyLabels = hasVertexRouting && effectiveHideLines;
              const patchPanel = c.patchPanel;
              const terminationIn = patchPanel?.in;
              const terminationOut = patchPanel?.out;
              const inIndex = getPatchPanelIndex(terminationIn);
              const outIndex = getPatchPanelIndex(terminationOut);
              const shouldShowPatchPanel =
                patchPanel?.enabled &&
                !!inIndex?.row &&
                !!outIndex?.row &&
                inIndex?.index != null &&
                outIndex?.index != null;
              const patchPanelGeometry = shouldShowPatchPanel ? getConnectionPoints(c) : null;
              const breakT = Math.max(0.02, Math.min(0.98, patchPanel?.breakT ?? 0.5));
              const split = patchPanelGeometry
                ? splitPolylineAtMainRun(patchPanelGeometry.points, breakT, c.id)
                : null;
              const patchPanelColor =
                getPortTypeColorFromType(patchPanel?.ppType || terminationIn?.ppType || terminationOut?.ppType) ??
                c.color ??
                "rgba(148,163,184,0.9)";
              const labelSegments = connectionSegmentsForSelection(c);
              const labelOffset = 14;
              const markerOffset = 8;
              const leftMarkerPoint = split
                ? {
                    x: split.point.x - split.tangent.x * markerOffset,
                    y: split.point.y - split.tangent.y * markerOffset,
                  }
                : null;
              const rightMarkerPoint = split
                ? {
                    x: split.point.x + split.tangent.x * markerOffset,
                    y: split.point.y + split.tangent.y * markerOffset,
                  }
                : null;
              const leftLabelPoint = leftMarkerPoint
                ? {
                    x: leftMarkerPoint.x - split!.tangent.x * labelOffset,
                    y: leftMarkerPoint.y - split!.tangent.y * labelOffset,
                  }
                : null;
              const rightLabelPoint = rightMarkerPoint
                ? {
                    x: rightMarkerPoint.x + split!.tangent.x * labelOffset,
                    y: rightMarkerPoint.y + split!.tangent.y * labelOffset,
                  }
                : null;
              const patchPanelName = getPatchPanelName(patchPanel);
              const leftCableLabel = cableLabelForSide(c, "from");
              const rightCableLabel = cableLabelForSide(c, "to");
              const hidePatchPanelLine = effectiveHideLines && shouldShowPatchPanel;
              const renderPaths = hidePatchPanelLine
                ? hasVertexRouting
                  ? geom.paths
                  : []
                : split
                ? [{ d: pathFromPoints(split.before) }, { d: pathFromPoints(split.after) }]
                : geom.paths;
              // Suppress labels for loopback (internal device) connections
              const fromLabelLayout = c.isLoop ? null : buildEndpointLabelLayout(
                c,
                Adev,
                c.from,
                "from",
                A,
                labelSegments,
                geom.fromLabel?.side ?? (B.x >= A.x ? "right" : "left")
              );
              const toLabelLayout = c.isLoop ? null : buildEndpointLabelLayout(
                c,
                Bdev,
                c.to,
                "to",
                B,
                labelSegments,
                geom.toLabel?.side ?? (A.x >= B.x ? "right" : "left")
              );
              const inlineLabelFont = Math.max(10, PORT_FONT - 2);
              const inlinePaddingX = 6;
              const inlinePaddingY = 4;
              const inlineGap = 6;
              const leftInlineText = inIndex
                ? `${inIndex.row}-${inIndex.index}${leftCableLabel ? ` ${leftCableLabel}` : ""}`
                : null;
              const rightInlineText = outIndex
                ? `${outIndex.row}-${outIndex.index}${rightCableLabel ? ` ${rightCableLabel}` : ""}`
                : null;
              const leftTextWidth = leftInlineText ? leftInlineText.length * inlineLabelFont * 0.6 : 0;
              const rightTextWidth = rightInlineText
                ? rightInlineText.length * inlineLabelFont * 0.6
                : 0;
              const inlineBoxHeight = inlineLabelFont + inlinePaddingY * 2;
              const leftBoxWidth = leftInlineText ? leftTextWidth + inlinePaddingX * 2 : 0;
              const rightBoxWidth = rightInlineText ? rightTextWidth + inlinePaddingX * 2 : 0;
              const inlineTotalWidth =
                leftBoxWidth + rightBoxWidth + (leftInlineText && rightInlineText ? inlineGap : 0);
              const inlineCenter = split?.point ?? { x: 0, y: 0 };
              const inlineDir = split?.tangent ?? { x: 1, y: 0 };
              const leftBoxCenter = leftInlineText
                ? {
                    x: inlineCenter.x - inlineDir.x * (inlineTotalWidth / 2 - leftBoxWidth / 2),
                    y: inlineCenter.y - inlineDir.y * (inlineTotalWidth / 2 - leftBoxWidth / 2),
                  }
                : inlineCenter;
              const rightBoxCenter = rightInlineText
                ? {
                    x: inlineCenter.x + inlineDir.x * (inlineTotalWidth / 2 - rightBoxWidth / 2),
                    y: inlineCenter.y + inlineDir.y * (inlineTotalWidth / 2 - rightBoxWidth / 2),
                  }
                : inlineCenter;
              const leftBoxX = leftBoxCenter.x - leftBoxWidth / 2;
              const leftBoxY = leftBoxCenter.y - inlineBoxHeight / 2;
              const rightBoxX = rightBoxCenter.x - rightBoxWidth / 2;
              const rightBoxY = rightBoxCenter.y - inlineBoxHeight / 2;
              const inlineBoundsX = Math.min(leftBoxX, rightBoxX);
              const inlineBoundsY = Math.min(leftBoxY, rightBoxY);
              const inlineBoundsWidth =
                Math.max(leftBoxX + leftBoxWidth, rightBoxX + rightBoxWidth) - inlineBoundsX;
              const inlineBoundsHeight = inlineBoxHeight;

              const isInVideoFlow = videoFlowPath.connectionIds.has(c.id);
              const isPowerCableInteractive =
                (Aport?.type && resolveSignalLineStyle(String(Aport.type)) === "double") ||
                (Bport?.type && resolveSignalLineStyle(String(Bport.type)) === "double");
              const interactiveCableColor = isSelected
                ? "rgba(59,130,246,0.95)"
                : isInVideoFlow
                ? "#22d3ee"
                : c.color ?? "rgba(148,163,184,0.9)";
              const interactiveFlowOpacity = mode === "videoFlow" && videoFlowHighlight && !isInVideoFlow ? 0.2 : 1;
              return (
                <g key={c.id}>
                  {renderPaths.map((path, idx) => (
                    <g key={`${c.id}-${idx}`}>
                      {/* fat, transparent hit area */}
                      <path
                        d={path.d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={12}
                        pointerEvents="stroke"
                        data-connection-id={c.id}
                        style={{ cursor: "pointer" }}
                        onMouseDown={(e) => handleConnectionMouseDown(c, e)}
                      />
                      {/* visible cable (double line for power, single for others) */}
                      {isPowerCableInteractive && !isSelected && !isInVideoFlow ? (
                        <>
                          <path d={path.d} fill="none" stroke={interactiveCableColor} strokeWidth={path.thin ? 3 : 5} data-connection-id={c.id} pointerEvents="none" opacity={interactiveFlowOpacity} />
                          <path d={path.d} fill="none" stroke={canvasBgColor} strokeWidth={path.thin ? 1 : 1.5} pointerEvents="none" opacity={interactiveFlowOpacity} />
                        </>
                      ) : (
                        <path
                          d={path.d}
                          fill="none"
                          stroke={interactiveCableColor}
                          strokeWidth={isSelected ? (path.thin ? 2 : 3) : isInVideoFlow ? 3 : path.thin ? 1.5 : 2}
                          data-connection-id={c.id}
                          pointerEvents="none"
                          opacity={interactiveFlowOpacity}
                        />
                      )}
                    </g>
                  ))}

                  {fromLabelLayout && !hideLegacyLabels ? (
                    <g pointerEvents="none">
                      <line
                        x1={fromLabelLayout.stubStart.x}
                        y1={fromLabelLayout.stubStart.y}
                        x2={fromLabelLayout.stubEnd.x}
                        y2={fromLabelLayout.stubEnd.y}
                        stroke="#bbf7d0"
                        strokeWidth={1}
                      />
                      <text
                        x={fromLabelLayout.textPoint.x}
                        y={fromLabelLayout.textPoint.y}
                        fontSize={PORT_FONT}
                        fill="#bbf7d0"
                        textAnchor={fromLabelLayout.textAnchor}
                        dominantBaseline="middle"
                      >
                        {fromLabelLayout.text}
                      </text>
                    </g>
                  ) : null}
                  {toLabelLayout && !hideLegacyLabels ? (
                    <g pointerEvents="none">
                      <line
                        x1={toLabelLayout.stubStart.x}
                        y1={toLabelLayout.stubStart.y}
                        x2={toLabelLayout.stubEnd.x}
                        y2={toLabelLayout.stubEnd.y}
                        stroke="#bbf7d0"
                        strokeWidth={1}
                      />
                      <text
                        x={toLabelLayout.textPoint.x}
                        y={toLabelLayout.textPoint.y}
                        fontSize={PORT_FONT}
                        fill="#bbf7d0"
                        textAnchor={toLabelLayout.textAnchor}
                        dominantBaseline="middle"
                      >
                        {toLabelLayout.text}
                      </text>
                    </g>
                  ) : null}

                  {shouldShowPatchPanel && split ? (
                    <>
                      <circle
                        cx={split.point.x}
                        cy={split.point.y}
                        r={8}
                        fill="transparent"
                        pointerEvents={mode === "patchPanel" ? "visible" : "none"}
                        style={{ cursor: mode === "patchPanel" ? "ew-resize" : "default" }}
                        onMouseDown={(e) => {
                          if (mode !== "patchPanel") return;
                          e.stopPropagation();
                          if (e.button !== 0) return;
                          onHistoryCheckpoint?.();
                          function onMove(ev: MouseEvent) {
                            if (!patchPanelGeometry) return;
                            const world = clientToWorld(ev, viewport);
                            const mainRunPoints =
                              getMainRunPoints(patchPanelGeometry.points) ??
                              patchPanelGeometry.points;
                            const nextT = tForPointOnPolyline(mainRunPoints, world);
                            const clamped = Math.max(0.02, Math.min(0.98, nextT));
                            onChange(
                              {
                                ...graph,
                                connections: graph.connections.map((conn) => {
                                  if (conn.id !== c.id) return conn;
                                  if (!conn.patchPanel?.enabled) return conn;
                                  return {
                                    ...conn,
                                    patchPanel: {
                                      ...conn.patchPanel,
                                      breakT: clamped,
                                    },
                                  };
                                }),
                              },
                              { skipHistory: true, markDirty: true }
                            );
                          }
                          function onUp() {
                            markHistoryComplete();
                            window.removeEventListener("mousemove", onMove);
                            window.removeEventListener("mouseup", onUp);
                          }
                          window.addEventListener("mousemove", onMove);
                          window.addEventListener("mouseup", onUp);
                        }}
                      />
                      {effectiveHideLines ? (
                        <>
                          {leftInlineText ? (
                            <>
                              <rect
                                x={leftBoxX}
                                y={leftBoxY}
                                width={leftBoxWidth}
                                height={inlineBoxHeight}
                                rx={4}
                                fill="#22c55e"
                                stroke="#15803d"
                                strokeWidth={1}
                                pointerEvents="none"
                              />
                              <text
                                x={leftBoxCenter.x}
                                y={leftBoxCenter.y}
                                fontSize={inlineLabelFont}
                                fill="#ffffff"
                                textAnchor="middle"
                                dominantBaseline="middle"
                                pointerEvents="none"
                              >
                                {leftInlineText}
                              </text>
                            </>
                          ) : null}
                          {rightInlineText ? (
                            <>
                              <rect
                                x={rightBoxX}
                                y={rightBoxY}
                                width={rightBoxWidth}
                                height={inlineBoxHeight}
                                rx={4}
                                fill="#3b82f6"
                                stroke="#1e3a8a"
                                strokeWidth={1}
                                pointerEvents="none"
                              />
                              <text
                                x={rightBoxCenter.x}
                                y={rightBoxCenter.y}
                                fontSize={inlineLabelFont}
                                fill="#ffffff"
                                textAnchor="middle"
                                dominantBaseline="middle"
                                pointerEvents="none"
                              >
                                {rightInlineText}
                              </text>
                            </>
                          ) : null}
                          <rect
                            x={inlineBoundsX}
                            y={inlineBoundsY}
                            width={inlineBoundsWidth}
                            height={inlineBoundsHeight}
                            fill="transparent"
                            data-connection-id={c.id}
                            pointerEvents="all"
                            onMouseDown={(e) => handleConnectionMouseDown(c, e)}
                          />
                        </>
                      ) : (
                        <>
                          {leftMarkerPoint ? (
                            <circle
                              cx={leftMarkerPoint.x}
                              cy={leftMarkerPoint.y}
                              r={6}
                              fill={patchPanelColor}
                              stroke="#0f172a"
                              strokeWidth={1}
                              pointerEvents="none"
                            />
                          ) : null}
                          {rightMarkerPoint ? (
                            <circle
                              cx={rightMarkerPoint.x}
                              cy={rightMarkerPoint.y}
                              r={6}
                              fill={patchPanelColor}
                              stroke="#0f172a"
                              strokeWidth={1}
                              pointerEvents="none"
                            />
                          ) : null}
                          {leftLabelPoint && inIndex ? (
                            <text
                              x={leftLabelPoint.x}
                              y={leftLabelPoint.y - 6}
                              fontSize={PORT_FONT}
                              fill={patchPanelColor}
                              textAnchor="end"
                              pointerEvents="none"
                            >
                              {`${patchPanelName} ${inIndex.row}-${inIndex.index}${
                                leftCableLabel ? ` ${leftCableLabel}` : ""
                              }`}
                            </text>
                          ) : null}
                          {rightLabelPoint && outIndex ? (
                            <text
                              x={rightLabelPoint.x}
                              y={rightLabelPoint.y - 6}
                              fontSize={PORT_FONT}
                              fill={patchPanelColor}
                              textAnchor="start"
                              pointerEvents="none"
                            >
                              {`${patchPanelName} ${outIndex.row}-${outIndex.index}${
                                rightCableLabel ? ` ${rightCableLabel}` : ""
                              }`}
                            </text>
                          ) : null}
                        </>
                      )}
                    </>
                  ) : null}
                </g>
              );
            })}
          </g>

          {/* --- Main Routes (interactive + anchors) --- */}
          {routes &&
            routes.map((route) => {
              const routeId = route.id;
              const pts = route.points ?? [];
              if (pts.length < 2) return null;

              const segs: Array<[RoutePoint, RoutePoint]> = [];
              for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]]);

              const wholeSelected = selectedRouteId === routeId;
              const showHandles = wholeSelected || selectedRouteSeg?.routeId === routeId;

              return (
                <g key={routeId} pointerEvents="visibleStroke">
                  {/* --- Route Segments --- */}
                  {segs.map(([p0, p1], idx) => {
                    const segSelected =
                      !!selectedRouteSeg &&
                      selectedRouteSeg.routeId === routeId &&
                      selectedRouteSeg.segIndex === idx;

                    const stroke =
                      wholeSelected || segSelected ? "rgba(59,130,246,0.95)" : routeStyle.color;

                    const width =
                      wholeSelected || segSelected ? Math.max(routeStyle.width, 3) + 2 : routeStyle.width;

                    return (
                      <line
                        key={idx}
                        x1={p0.x}
                        y1={p0.y}
                        x2={p1.x}
                        y2={p1.y}
                        stroke={stroke}
                        strokeWidth={width}
                        strokeLinecap="round"
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();

                          if (mode === "routePick") {
                            const p = clientToWorld(e, viewport);
                            const idxRoute = routes.findIndex((rr) => rr.id === routeId);
                            if (idxRoute >= 0) {
                              const rr = routes[idxRoute];
                              const anchors = [...(rr.anchors ?? [])];

                              // --- Case 1: Armed port (connect port -> point) ---
                              if (pending) {
                                const { deviceId, portName } = pending.from;
                                const A = deviceMap.get(deviceId);
                                if (A) {
                                  // get actual port direction by name
                                  const ports = visiblePortsByDevice.get(deviceId) ?? A.ports ?? [];
                                  const portObj = resolvePortForDevice(A, pending.from, ports);
                                  const portW =
                                    A && portObj
                                      ? getPortWorldPosition(A, portObj, ports)
                                      : deviceCenter(A);

                                  // nearest anchor on this segment
                                  const SEG_ANCH = anchors.filter((a) => a.segIndex === idx);
                                  const NEAR_RADIUS = 10; // px in world units
                                  let nearest: typeof SEG_ANCH[number] | null = null;
                                  let best = Infinity;

                                  for (const aa of SEG_ANCH) {
                                    const { x: ax, y: ay } = anchorXY(rr, aa);
                                    const d = Math.hypot(ax - p.x, ay - p.y);
                                    if (d < best) {
                                      best = d;
                                      nearest = aa;
                                    }
                                  }

                                  if (nearest && best <= NEAR_RADIUS) {
                                    // Link to existing nearby anchor (no new point)
                                    const linked = anchors.map((a) => {
                                      if (a.id !== nearest!.id) return a;
                                      const already = (a.links ?? []).some(
                                        (lnk) => lnk.deviceId === deviceId && lnk.portName === portName
                                      );
                                      if (already) return a; // prevent duplicate same-port link
                                      const links = [...(a.links ?? []), { deviceId, portName }];
                                      return { ...a, links };
                                    });
                                    const updated = relabelSegment({ ...rr, anchors: linked }, nearest.segIndex);
                                    const next = routes.slice();
                                    next[idxRoute] = updated;
                                    onRoutesChange(next);

                                    // clear pending/ghost and select the anchor
                                    setPending(null);
                                    setCursorWorld(null);
                                    setSelectedAnchor({ routeId, anchorId: nearest.id });
                                    onAnchorSelect?.({ routeId, anchorId: nearest.id });
                                    setSelectedRouteSeg(null);
                                    setSelectedRouteId(null);
                                    return;
                                  }

                                  // --- Create new aligned anchor linked to the port ---
                                  // Always align HORIZONTALLY to the port (same Y), regardless of segment orientation.
                                  // If the segment is perfectly horizontal (no Δy), fall back to clamping by X.
                                  const p0x = p0.x,
                                    p0y = p0.y,
                                    p1x = p1.x,
                                    p1y = p1.y;
                                  let tAligned: number;

                                  const dyTotal = p1y - p0y;
                                  if (Math.abs(dyTotal) > 1e-6) {
                                    // Put the anchor at the intersection of the segment with y = portW.y
                                    const segYmin = Math.min(p0y, p1y),
                                      segYmax = Math.max(p0y, p1y);
                                    const clampedY = Math.max(segYmin, Math.min(segYmax, portW.y));
                                    tAligned = (clampedY - p0y) / dyTotal;
                                  } else {
                                    // Segment is horizontal -> no y variation to match. Choose closest X to the port.
                                    const dxTotal = p1x - p0x;
                                    const segXmin = Math.min(p0x, p1x),
                                      segXmax = Math.max(p0x, p1x);
                                    const clampedX = Math.max(segXmin, Math.min(segXmax, portW.x));
                                    tAligned = dxTotal === 0 ? 0.5 : (clampedX - p0x) / dxTotal;
                                  }

                                  const anchorId = `${Date.now()
                                    .toString(36)}${Math.random().toString(36).slice(2, 6)}`;
                                  const t = Math.max(0.02, Math.min(0.98, tAligned));
                                  anchors.push({
                                    id: anchorId,
                                    segIndex: idx,
                                    t,
                                    links: [{ deviceId, portName }],
                                  });

                                  const updated = relabelSegment({ ...rr, anchors }, idx);
                                  const next = routes.slice();
                                  next[idxRoute] = updated;
                                  onRoutesChange(next);

                                  // finish connection: clear ghost + select
                                  setPending(null);
                                  setCursorWorld(null);
                                  setSelectedAnchor({ routeId, anchorId });
                                  onAnchorSelect?.({ routeId, anchorId });
                                  setSelectedRouteSeg(null);
                                  setSelectedRouteId(null);
                                  return;
                                }
                              }

                              // --- Case 2: No port armed -> add new point normally ---
                              const proj = projectPointOnSegment(p0.x, p0.y, p1.x, p1.y, p.x, p.y);
                              const anchorId = `${Date.now()
                                .toString(36)}${Math.random().toString(36).slice(2, 6)}`;
                              const evenT = nextEvenT(anchors, idx);
                              const t = anchors.some((a) => a.segIndex === idx) ? evenT : proj.t;

                              anchors.push({
                                id: anchorId,
                                segIndex: idx,
                                t: Math.max(0.02, Math.min(0.98, t)),
                              });
                              const updated = relabelSegment({ ...rr, anchors }, idx);
                              const next = routes.slice();
                              next[idxRoute] = updated;
                              onRoutesChange(next);

                              setSelectedAnchor({ routeId, anchorId });
                              onAnchorSelect?.({ routeId, anchorId });
                              setSelectedRouteSeg(null);
                              setSelectedRouteId(null);
                            }
                            return;
                          }

                          // --- Default: select segment ---
                          setSelectedRouteSeg({ routeId, segIndex: idx });
                          setSelectedRouteId(null);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setSelectedRouteId(routeId);
                          setSelectedRouteSeg(null);
                        }}
                        onMouseDown={(e) => {
                          if (!(selectedRouteId === routeId || selectedRouteSeg?.routeId === routeId)) return;
                          if (routePointDrag) return;
                          if (e.button !== 0 || e.detail > 1) return; // ignore dblclick second tap
                          e.stopPropagation();
                          e.preventDefault();
                          ensureRouteHistoryCheckpoint();
                          const p1 = clientToWorld(e, viewport);
                          setRouteMove({
                            routeId,
                            start: p1,
                            origPoints: pts.map((pt) => ({ ...pt })),
                          });
                        }}
                      />
                    );
                  })}

                  {/* --- Vertex handles (drag single point) --- */}
                  {showHandles &&
                    pts.map((pt, idx) => {
                      const kind = pointDragKind(route, idx);
                      return (
                        <rect
                          key={`${routeId}-pt-${idx}`}
                          x={pt.x - 4}
                          y={pt.y - 4}
                          width={8}
                          height={8}
                          rx={2}
                          ry={2}
                          fill="#34d399"
                          stroke="#065f46"
                          strokeWidth={1.5}
                          style={{ cursor: kind === "H" ? "ew-resize" : "ns-resize" }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            if (e.button !== 0) return;
                            ensureRouteHistoryCheckpoint();
                            setSelectedRouteId(routeId);
                            setSelectedRouteSeg(null);
                            const start = clientToWorld(e, viewport);
                            setRoutePointDrag({
                              routeId,
                              pointIndex: idx,
                              startWorldX: start.x,
                              startWorldY: start.y,
                              originalPointX: pt.x,
                              originalPointY: pt.y,
                            });
                          }}
                        />
                      );
                    })}

                  {/* --- Free-end resize handles for boundary vertical segments --- */}
                  {wholeSelected && pts.length >= 2 && (
                    <>
                      {/* First segment: V1 free end is pts[0] if [0]-[1] is vertical */}
                      {isVertical(pts[0], pts[1]) && (
                        <circle
                          cx={pts[0].x}
                          cy={pts[0].y}
                          r={6}
                          fill="#f0f9ff"
                          stroke="rgba(59,130,246,0.95)"
                          strokeWidth={2}
                          style={{ cursor: "ns-resize" }}
                          onMouseDown={(e) => {
                            // start vertical resize on FREE end
                            e.stopPropagation();
                            if (e.button !== 0) return;
                            e.preventDefault();
                            ensureRouteHistoryCheckpoint();
                            setVertResize({
                              routeId,
                              pointIndex: 0,
                              startClientY: e.clientY,
                              origY: pts[0].y,
                            });
                          }}
                        />
                      )}

                      {/* Last segment: Vn free end is pts[last] if [last-1]-[last] is vertical */}
                      {isVertical(pts[pts.length - 2], pts[pts.length - 1]) && (
                        <circle
                          cx={pts[pts.length - 1].x}
                          cy={pts[pts.length - 1].y}
                          r={6}
                          fill="#f0f9ff"
                          stroke="rgba(59,130,246,0.95)"
                          strokeWidth={2}
                          style={{ cursor: "ns-resize" }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.button !== 0) return;
                            e.preventDefault();
                            ensureRouteHistoryCheckpoint();
                            setVertResize({
                              routeId,
                              pointIndex: pts.length - 1,
                              startClientY: e.clientY,
                              origY: pts[pts.length - 1].y,
                            });
                          }}
                        />
                      )}
                    </>
                  )}

                  {/* --- Anchors (interactive points) --- */}
                  {(route.anchors ?? []).map((a) => {
                    const isSel =
                      selectedAnchor?.routeId === routeId && selectedAnchor.anchorId === a.id;
                    const { x: ax, y: ay } = anchorXY(route, a);

                    return (
                      <g key={a.id} style={{ cursor: pending ? "crosshair" : "pointer" }}>
                        <circle
                          cx={ax}
                          cy={ay}
                          r={isSel ? 6 : 5}
                          fill={isSel ? "rgba(59,130,246,1)" : "rgba(203,213,225,1)"}
                          stroke="rgba(15,23,42,0.9)"
                          strokeWidth={1.5}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAnchor({ routeId, anchorId: a.id });
                            onAnchorSelect?.({ routeId, anchorId: a.id });
                            setSelectedRouteSeg(null);
                            setSelectedRouteId(null);

                            // --- Pick tool interactions ---
                            if (mode !== "routePick") return;

                            // 1) Port → Anchor (if a port is armed)
                            if (pending) {
                              const deviceId = pending.from.deviceId;
                              const portName = pending.from.portName;

                              // 🧹 Step 1: Remove this port from all anchors globally
                              let nextAll = removePortFromAllAnchors(routes, deviceId, portName);

                              // 🧲 Step 2: Add the port to the clicked anchor
                              const ix = nextAll.findIndex((r) => r.id === routeId);
                              if (ix >= 0) {
                                const r0 = nextAll[ix];
                                const anchors = (r0.anchors ?? []).map((aa) => {
                                  if (aa.id !== a.id) return aa;
                                  const links = [{ deviceId, portName }]; // ensure one link only
                                  return { ...aa, links };
                                });
                                nextAll = nextAll.slice();
                                nextAll[ix] = { ...r0, anchors };
                                onRoutesChange(nextAll);
                              }

                              setPending(null);
                              setCursorWorld(null);
                              return;
                            }

                            // 2) Anchor → Anchor chaining (Cross-Point)
                            if (!pendingAnchor) {
                              // start chain
                              setPendingAnchor({ routeId, anchorId: a.id });
                              return;
                            }

                            // complete chain (only if same route and not the same anchor)
                            const start = pendingAnchor;
                            setPendingAnchor(null);
                            if (start.routeId !== routeId || start.anchorId === a.id) return;

                            const ix = routes.findIndex((r) => r.id === routeId);
                            if (ix < 0) return;

                            const r0 = routes[ix];
                            const A = (r0.anchors ?? []).find((x) => x.id === start.anchorId);
                            const B = (r0.anchors ?? []).find((x) => x.id === a.id);
                            if (!A || !B) return;

                            // normalize order: left→right or top→bottom by segIndex,
                            // so pairs are consistent regardless of click order
                            const from = A.segIndex <= B.segIndex ? A : B;
                            const to = from === A ? B : A;

                            let cross = [...(r0.cross ?? [])];

                            // de-dupe same pair
                            const exists = cross.some(
                              (c) =>
                                c.fromAnchorId === from.id &&
                                c.toAnchorId === to.id
                            );
                            if (!exists) {
                              cross.push({
                                fromAnchorId: from.id,
                                toAnchorId: to.id,
                                fromLabel: from.label,
                                toLabel: to.label,
                              });
                              const next = routes.slice();
                              next[ix] = { ...r0, cross };
                              onRoutesChange(next);
                            }
                          }}
                          onMouseDown={(e) => {
                            // DRAG the point along its segment (update t)
                            if (e.button !== 0) return;
                            e.stopPropagation();

                            const start = { x: e.clientX, y: e.clientY };
                            const routeIndex = routes.findIndex((r) => r.id === routeId);
                            if (routeIndex < 0) return;

                            function onMove(ev: MouseEvent) {
                              const dx = (ev.clientX - start.x) / zoom;
                              const dy = (ev.clientY - start.y) / zoom;

                              const cur = anchorXY(routes[routeIndex], a);
                              const px = cur.x + dx;
                              const py = cur.y + dy;

                              const seg = segEndpoints(routes[routeIndex], a.segIndex);
                              if (!seg) return;

                              const proj = projectPointOnSegment(
                                seg.ax,
                                seg.ay,
                                seg.bx,
                                seg.by,
                                px,
                                py
                              );
                              const tNew = Math.max(0.02, Math.min(0.98, proj.t));

                              const r0 = routes[routeIndex];
                              const anchors = (r0.anchors ?? []).map((aa) =>
                                aa.id === a.id ? { ...aa, t: tNew } : aa
                              );

                              // relabel this segment after moving
                              const updated = relabelSegment({ ...r0, anchors }, a.segIndex);

                              const next = routes.slice();
                              next[routeIndex] = updated;
                              onRoutesChange(next);
                            }

                            function onUp() {
                              window.removeEventListener("mousemove", onMove);
                              window.removeEventListener("mouseup", onUp);
                            }
                            window.addEventListener("mousemove", onMove);
                            window.addEventListener("mouseup", onUp);
                          }}
                        />
                        {a.label ? (
                          <text
                            x={ax}
                            y={ay - 10 / zoom} // constant visual gap at any zoom
                            fontSize={10 / zoom} // constant label size on screen
                            fill="#cbd5e1"
                            textAnchor="middle"
                            dominantBaseline="auto"
                            style={{ userSelect: "none" }}
                          >
                            {a.label}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}

                  {/* --- Cross-Points (anchor ↔ anchor) --- */}
                  {(route.cross ?? []).map((cp, i) => {
                    const A = (route.anchors ?? []).find(a => a.id === cp.fromAnchorId);
                    const B = (route.anchors ?? []).find(a => a.id === cp.toAnchorId);
                    if (!A || !B) return null;
                    const aPos = anchorXY(route, A);
                    const bPos = anchorXY(route, B);
                    const midX = (aPos.x + bPos.x) / 2;

                    return (
                      <g key={`${route.id}-cross-${i}`} pointerEvents="none">
                        <path
                          d={`M ${aPos.x},${aPos.y} C ${midX},${aPos.y} ${midX},${bPos.y} ${bPos.x},${bPos.y}`}
                          fill="none"
                          stroke="rgba(99,102,241,0.95)" /* indigo */
                          strokeWidth={2}
                          strokeDasharray="4 4"
                        />
                        {/* optional tiny labels near ends */}
                        {cp.fromLabel ? (
                          <text
                            x={aPos.x}
                            y={aPos.y - 8 / zoom}
                            fontSize={9 / zoom}
                            fill="#a5b4fc"
                            textAnchor="end"
                          >
                            {cp.fromLabel}
                          </text>
                        ) : null}
                        {cp.toLabel ? (
                          <text
                            x={bPos.x}
                            y={bPos.y - 8 / zoom}
                            fontSize={9 / zoom}
                            fill="#a5b4fc"
                          >
                            {cp.toLabel}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}
                </g>
              );
            })}

          {/* --- Route draft (live preview while drawing) --- */}
          {routeDraft &&
            routeDraft.points.length >= 1 &&
            cursorRoute &&
            (() => {
              const pts = routeDraft.points;
              const last = pts[pts.length - 1];
              const snap = orthogonalFrom(last, cursorRoute);
              const all = [...pts, snap]; // include preview endpoint

              const segs: Array<[RoutePoint, RoutePoint]> = [];
              for (let i = 1; i < all.length; i++) segs.push([all[i - 1], all[i]]);

              return (
                <g pointerEvents="none">
                  {segs.map(([p0, p1], idx) => (
                    <line
                      key={idx}
                      x1={p0.x}
                      y1={p0.y}
                      x2={p1.x}
                      y2={p1.y}
                      stroke={routeStyle.color}
                      strokeOpacity={0.6}
                      strokeWidth={routeStyle.width}
                      strokeLinecap="round"
                      strokeDasharray="8 6"
                    />
                  ))}
                </g>
              );
            })()}

          {/* Port ⇄ Point cables */}
          {routes.map((route) =>
            (route.anchors ?? []).flatMap((a) => {
              const { x: ax, y: ay } = anchorXY(route, a);
              return (a.links ?? []).map((lnk, i) => {
                const dev = deviceMap.get(lnk.deviceId);
                if (!dev) return null;
                const ports = visiblePortsByDevice.get(dev.id) ?? dev.ports ?? [];
                const port = resolvePortForDevice(dev, { portName: lnk.portName }, ports);

                const P = dev && port
                  ? getPortWorldPosition(dev, port, ports)
                  : deviceCenter(dev);
                const midX = (P.x + ax) / 2;
                return (
                  <path
                    key={`${route.id}:${a.id}:${lnk.deviceId}:${lnk.portName}:${i}`}
                    d={`M ${P.x},${P.y} C ${midX},${P.y} ${midX},${ay} ${ax},${ay}`}
                    fill="none"
                    stroke="rgba(94,234,212,0.95)"
                    strokeWidth={2}
                    pointerEvents="none"
                  />
                );
              });
            })
          )}

          {/* Pending port ghost */}
          {pending &&
            cursorWorld &&
            (() => {
              const dev = deviceMap.get(pending.from.deviceId);
              if (!dev) return null;
              const ports = visiblePortsByDevice.get(dev.id) ?? dev.ports ?? [];
              const firstPort = resolvePortForDevice(dev, pending.from, ports);
              const A = dev && firstPort
                ? getPortWorldPosition(dev, firstPort, ports)
                : deviceCenter(dev);
              const B = cursorWorld;
              const midX = (A.x + B.x) / 2;
              // Auto-detect Bible color from port type, fall back to picker color
              const ghostColor = (firstPort ? getPortTypeColor(firstPort) : null) ?? pendingConnColor ?? FALLBACK_CONN_COLOR;
              return (
                <path
                  d={`M ${A.x},${A.y} C ${midX},${A.y} ${midX},${B.y} ${B.x},${B.y}`}
                  fill="none"
                  stroke={ghostColor}
                  strokeDasharray="6 6"
                  strokeWidth={2}
                  pointerEvents="none"
                />
              );
            })()}

          {/* Drawings Layer (below devices) */}
          {drawings && (
            <DrawingsLayer
              drawings={drawings}
              activeLayer={activeLayerResolved}
              zoom={zoom}
              pan={pan}
              selectedDrawingIds={selectedDrawingIds ?? new Set()}
              onSelectDrawing={onSelectDrawing ?? (() => {})}
              onClearDrawingSelection={onClearDrawingSelection ?? (() => {})}
              onUpdateDrawing={onUpdateDrawing ?? (() => {})}
              onDeleteDrawings={onDeleteDrawings ?? (() => {})}
              onHistoryCheckpoint={onHistoryCheckpoint}
              onHistoryComplete={onHistoryComplete}
              disabled={!drawingMode || drawingTool !== "select"}
              filterAboveDevices={false}
              bwMode={bwMode}
            />
          )}

          {/* Drawing in progress preview */}
          {drawingInProgress && (
            <>
              {drawingInProgress.type === "rectangle" && (
                <rect
                  x={Math.min(drawingInProgress.startX, drawingInProgress.currentX)}
                  y={Math.min(drawingInProgress.startY, drawingInProgress.currentY)}
                  width={Math.abs(drawingInProgress.currentX - drawingInProgress.startX)}
                  height={Math.abs(drawingInProgress.currentY - drawingInProgress.startY)}
                  stroke={drawingColor || "#3b82f6"}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  fill="none"
                  pointerEvents="none"
                />
              )}
              {drawingInProgress.type === "textbox" && (
                <rect
                  x={Math.min(drawingInProgress.startX, drawingInProgress.currentX)}
                  y={Math.min(drawingInProgress.startY, drawingInProgress.currentY)}
                  width={Math.max(50, Math.abs(drawingInProgress.currentX - drawingInProgress.startX))}
                  height={Math.max(30, Math.abs(drawingInProgress.currentY - drawingInProgress.startY))}
                  stroke={drawingColor || "#eab308"}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  fill="rgba(0,0,0,0.5)"
                  rx={4}
                  ry={4}
                  pointerEvents="none"
                />
              )}
              {drawingInProgress.type === "arrow" && (
                <line
                  x1={drawingInProgress.startX}
                  y1={drawingInProgress.startY}
                  x2={drawingInProgress.currentX}
                  y2={drawingInProgress.currentY}
                  stroke={drawingColor || "#ef4444"}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  pointerEvents="none"
                />
              )}
              {drawingInProgress.type === "shape" && (
                <rect
                  x={Math.min(drawingInProgress.startX, drawingInProgress.currentX)}
                  y={Math.min(drawingInProgress.startY, drawingInProgress.currentY)}
                  width={Math.abs(drawingInProgress.currentX - drawingInProgress.startX)}
                  height={Math.abs(drawingInProgress.currentY - drawingInProgress.startY)}
                  stroke={drawingColor || "#3b82f6"}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  fill="none"
                  pointerEvents="none"
                />
              )}
              {drawingInProgress.type === "line" && (
                <line
                  x1={drawingInProgress.startX}
                  y1={drawingInProgress.startY}
                  x2={drawingInProgress.currentX}
                  y2={drawingInProgress.currentY}
                  stroke={drawingColor || "#94a3b8"}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                  pointerEvents="none"
                />
              )}
            </>
          )}
        </svg>

        {/* Remote cursors (world coords) */}
        {remoteCursors && remoteCursors.size > 0 && Array.from(remoteCursors.entries()).map(([uid, cursor]) => {
          const CURSOR_COLORS = ["#f472b6", "#34d399", "#60a5fa", "#fbbf24", "#a78bfa", "#fb923c"];
          const colorIdx = Math.abs([...uid].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % CURSOR_COLORS.length;
          const color = CURSOR_COLORS[colorIdx];
          const shortName = uid.length > 6 ? uid.slice(0, 6) : uid;
          return (
            <div
              key={`cursor-${uid}`}
              style={{
                position: "absolute",
                left: cursor.x,
                top: cursor.y,
                pointerEvents: "none",
                zIndex: 9999,
                transition: "left 0.1s linear, top 0.1s linear",
              }}
            >
              {/* Cursor arrow SVG */}
              <svg width="20" height="20" viewBox="0 0 20 20" style={{ overflow: "visible" }}>
                <path
                  d="M0,0 L0,16 L4.5,12.5 L8,19 L10.5,17.5 L7,11 L12,11 Z"
                  fill={color}
                  stroke="#000"
                  strokeWidth="1"
                />
              </svg>
              {/* User label */}
              <div style={{
                position: "absolute",
                left: 14,
                top: 14,
                background: color,
                color: "#000",
                fontSize: 10,
                fontWeight: 600,
                padding: "1px 4px",
                borderRadius: 3,
                whiteSpace: "nowrap",
                lineHeight: "14px",
              }}>
                {shortName}
              </div>
            </div>
          );
        })}

        {/* Marquee overlay (world coords) */}
        {/* DEVICES */}
        {devices.map((d) => {
          const w = d.w ?? BOX_W; // BODY width
          const h = d.h ?? BOX_H; // BODY height
          const selected = selectedIds.has(d.id);
          const normalizedDeviceColor = normalizeHexColor((d as any)?.color);
          const normalizedRoleColor =
            normalizeHexColor((d as any)?.netboxRoleColor) ||
            normalizeHexColor((d as any)?.netbox?.role?.color) ||
            normalizeHexColor((d as any)?.netbox?.role?.colour);
          const registryRoleColor =
            resolveRoleColorFromRegistry((d as any)?.netbox?.role) ||
            resolveRoleColorFromRegistry((d as any)?.netbox?.deviceRoleId) ||
            resolveRoleColorFromRegistry((d as any)?.role ?? (d as any)?.__nb_role);
          const bodyColor =
            normalizedDeviceColor ??
            normalizedRoleColor ??
            registryRoleColor ??
            (d as any)?.color ??
            (d as any)?.netboxRoleColor ??
            "#334155";

          const netboxMeta = (d as any).netbox || {};
          const manufacturerRaw =
            (d as any).manufacturer ??
            netboxMeta.deviceType?.manufacturer?.name ??
            netboxMeta.deviceType?.manufacturer ??
            (d as any).device_type?.manufacturer?.name ??
            (d as any).device_type?.manufacturer ??
            "";
          const manufacturerLabel =
            typeof manufacturerRaw === "string"
              ? manufacturerRaw
              : manufacturerRaw?.name ?? manufacturerRaw?.label ?? manufacturerRaw?.slug ?? "";
          const modelLabel =
            (d as any).model ??
            (d as any).__nb_device_type?.model ??
            (d as any).device_type?.model ??
            (d as any).deviceType?.model ??
            netboxMeta.deviceType?.model ??
            "";
          const manufacturerModelLabel = [manufacturerLabel, modelLabel].filter(Boolean).join(" - ");
          const displayName = getDeviceUiName(d);

          // Card slot info for individual cards sent from a frame
          const cardSlotInfo = (d as any).cardSlotInfo as { frameName: string; slotNumber: number; totalSlots: number; frameDeviceId: number } | undefined;

          const roleRaw =
            (d as any).role ??
            netboxMeta.role ??
            netboxMeta.role?.name ??
            netboxMeta.role?.slug ??
            netboxMeta.role?.label ??
            "";
          const roleLabel =
            typeof roleRaw === "string"
              ? roleRaw
              : roleRaw?.name ?? roleRaw?.slug ?? roleRaw?.label ?? roleRaw?.display ?? "";
          const upperRoleLabel = roleLabel ? roleLabel.toString().toUpperCase() : "";

          const deviceTypeLabel =
            d.type || netboxMeta.deviceType?.model || netboxMeta.deviceType?.name || "";
          const displayDeviceTypeLabel =
            typeof deviceTypeLabel === "string" && deviceTypeLabel.trim().toLowerCase() === "device"
              ? ""
              : deviceTypeLabel;
          const rackName = (
            netboxMeta.rackName ||
            netboxMeta.rack?.name ||
            (typeof netboxMeta.position === "object" && netboxMeta.position ? netboxMeta.position.rackName : undefined) ||
            netboxMeta.placement?.rackName ||
            netboxMeta.rackId ||
            (d as any).__nb_rack_name ||
            (d as any).__nb_rack ||
            ""
          ).toString();
          const rackPosRaw =
            (typeof netboxMeta.position === "object" && netboxMeta.position
              ? netboxMeta.position.uStart
              : netboxMeta.position) ?? netboxMeta.placement?.uStart ?? (d as any).__nb_position;
          const rackPosText =
            rackPosRaw === undefined || rackPosRaw === null || rackPosRaw === ""
              ? ""
              : String(rackPosRaw);
          const hasRackName = rackName.trim().length > 0;
          const hasRackPos = rackPosText !== "";
          const hasRack = hasRackName || hasRackPos;
          const rackDisplay = hasRackName && hasRackPos
            ? `${rackName} - ${rackPosText}`
            : hasRackName
              ? rackName
              : rackPosText;

          const showDetails = zoom >= ID_BADGE_ZOOM_THRESHOLD;
          const headerMinHeight = showDetails ? 72 : 40;

          const x = d.x ?? 0; // BODY top-left X
          const y = d.y ?? 0; // BODY top-left Y

          return (
            <DeviceNode key={d.id} device={d} onOpenInLayer={onOpenInLayer}>
              <div
                className="absolute rounded-xl overflow-visible"
                style={{
                  left: x,
                  top: y,
                  width: w,
                  height: h,
                  background: `color-mix(in srgb, ${bodyColor} 25%, #0f172a)`,
                  border: selected
                    ? `2px solid ${ZIMA}`
                    : "1px solid rgba(148,163,184,0.15)",
                  boxShadow: selected
                    ? `0 0 0 2px ${ZIMA}70, 0 0 20px ${ZIMA}40, 0 0 40px ${ZIMA}18, 0 8px 32px rgba(0,0,0,0.4)`
                    : "0 2px 8px rgba(0,0,0,0.25), 0 4px 16px rgba(0,0,0,0.15)",
                  transition: "box-shadow 200ms ease, border-color 200ms ease, filter 200ms ease",
                  filter: bwMode ? "grayscale(100%)" : undefined,
                }}
                onMouseDown={(e) => handleDeviceMouseDown(d, e)}
              >
                <div className="relative w-full h-full">
                  <div
                    className="absolute inset-x-0 top-0 px-2 pt-1.5 pb-2 pointer-events-none z-10 rounded-t-xl"
                    style={{
                      background: selected
                        ? `linear-gradient(180deg, color-mix(in srgb, ${bodyColor} 55%, #000000) 0%, ${bodyColor} 60%, color-mix(in srgb, ${bodyColor} 70%, ${ZIMA}) 100%)`
                        : `linear-gradient(180deg, color-mix(in srgb, ${bodyColor} 80%, #000000) 0%, ${bodyColor} 100%)`,
                      border: selected ? `1px solid ${ZIMA}90` : `1px solid ${bodyColor}aa`,
                      borderBottom: selected ? `2px solid ${ZIMA}` : `1px solid ${bodyColor}60`,
                      borderRadius: "0.75rem 0.75rem 0 0",
                      boxShadow: selected
                        ? `inset 0 2px 4px rgba(0,0,0,0.4), inset 0 -2px 6px rgba(0,0,0,0.3), 0 2px 14px ${ZIMA}40`
                        : `inset 0 1px 0 rgba(0,0,0,0.3), 0 2px 12px ${bodyColor}40`,
                      minHeight: headerMinHeight,
                      fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
                      color: selected ? "#ffffff" : "rgb(241 245 249)",
                      transition: "background 200ms ease, box-shadow 200ms ease, border-color 200ms ease, color 200ms ease",
                    }}
                  >
                    <div className="flex items-start justify-between leading-tight gap-2" style={{ fontSize: 17 }}>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {showDetails && cardSlotInfo ? (
                          <div className="leading-tight truncate" style={{
                            fontSize: 11,
                            color: selected ? "rgba(255,255,255,0.85)" : "rgba(148,163,184,0.9)",
                            textShadow: selected ? `0 0 6px ${ZIMA}60` : undefined,
                            letterSpacing: "0.02em",
                          }}>
                            {cardSlotInfo.frameName}
                          </div>
                        ) : null}
                        {showDetails ? (
                          <div className="font-semibold truncate" style={{
                            textShadow: selected
                              ? `0 0 10px ${ZIMA}, 0 0 20px ${ZIMA}60, 0 1px 3px rgba(0,0,0,0.5)`
                              : "0 1px 3px rgba(0,0,0,0.5)",
                          }}>{displayName}</div>
                        ) : null}
                        {showDetails && displayDeviceTypeLabel ? (
                          <div className="leading-tight truncate" style={{
                            fontSize: 14,
                            color: selected ? "rgba(255,255,255,0.95)" : "rgba(203,213,225,0.8)",
                            textShadow: selected ? `0 0 6px ${ZIMA}80` : undefined,
                          }}>{displayDeviceTypeLabel}</div>
                        ) : null}
                        {showDetails && manufacturerModelLabel ? (
                          <div className="leading-tight truncate" style={{
                            fontSize: 14,
                            color: selected ? "rgba(255,255,255,0.95)" : "rgba(203,213,225,0.8)",
                            textShadow: selected ? `0 0 6px ${ZIMA}80` : undefined,
                          }}>
                            {manufacturerModelLabel}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {showDetails && cardSlotInfo ? (
                          <div
                            className="font-bold leading-tight tracking-wider"
                            style={{
                              fontSize: 12,
                              color: "#ffffff",
                              background: "rgba(6,182,212,0.35)",
                              padding: "2px 7px",
                              borderRadius: 4,
                              border: "1px solid rgba(6,182,212,0.5)",
                              backdropFilter: "blur(4px)",
                              letterSpacing: "0.03em",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {cardSlotInfo.slotNumber}/{cardSlotInfo.totalSlots}
                          </div>
                        ) : null}
                        {showDetails && upperRoleLabel ? (
                          <div
                            className="text-right font-bold uppercase leading-tight tracking-wider"
                            style={{
                              fontSize: 11,
                              color: "rgba(255,255,255,0.85)",
                              background: "rgba(0,0,0,0.25)",
                              padding: "2px 6px",
                              borderRadius: 4,
                              backdropFilter: "blur(4px)",
                              letterSpacing: "0.05em",
                            }}
                          >
                            {upperRoleLabel}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Ports (BODY-only SVG) */}
                  <DevicePortsSVG d={d} />
                  {hasRack && (
                    <div className="absolute bottom-1 left-0 right-0 flex justify-center pointer-events-none">
                      <div
                        className="px-3 py-0.5 text-[10px] rounded-full text-slate-300/80 shadow-sm"
                        style={{
                          background: "rgba(0,0,0,0.4)",
                          backdropFilter: "blur(4px)",
                          border: "1px solid rgba(255,255,255,0.06)",
                        }}
                      >
                        {rackDisplay}
                      </div>
                    </div>
                  )}
                </div>

                {/* Resize handle (BODY) */}
                <div
                  className="absolute w-3 h-3 right-0 bottom-0 translate-x-1 translate-y-1 rounded-sm cursor-nwse-resize"
                  style={{
                    border: "1px solid rgba(255,255,255,0.25)",
                    background: "rgba(255,255,255,0.08)",
                    backdropFilter: "blur(4px)",
                    transition: "background 150ms ease",
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setResizing({
                      id: d.id,
                      sx: e.clientX,
                      sy: e.clientY,
                      w,
                      h,
                    });
                  }}
                  title="Resize"
                />
              </div>
            </DeviceNode>
          );
        })}

        {isMarqueeActive && marqueeStart && marqueeCurrent && (
          (() => {
            const x = Math.min(marqueeStart.x, marqueeCurrent.x);
            const y = Math.min(marqueeStart.y, marqueeCurrent.y);
            const w = Math.abs(marqueeCurrent.x - marqueeStart.x);
            const h = Math.abs(marqueeCurrent.y - marqueeStart.y);
            return (
              <div
                className="absolute border border-sky-400/70 bg-sky-400/10"
                style={{
                  left: x,
                  top: y,
                  width: w,
                  height: h,
                  pointerEvents: "none",
                  boxShadow: "0 0 0 1px rgba(56,189,248,0.4) inset",
                  zIndex: 30,
                }}
              />
            );
          })()
        )}
      </div>

      {/* Drawings overlay layer (above devices) */}
      {drawings && drawings.objects.some((o) => o.aboveDevices && o.layerId === activeLayerResolved) && (
        <svg
          className="absolute inset-0 pointer-events-none"
          style={{
            width: "100%",
            height: "100%",
            overflow: "visible",
          }}
        >
          <g
            transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
            style={{ pointerEvents: drawingMode && drawingTool === "select" ? "auto" : "none" }}
          >
            <DrawingsLayer
              drawings={drawings}
              activeLayer={activeLayerResolved}
              zoom={zoom}
              pan={pan}
              selectedDrawingIds={selectedDrawingIds ?? new Set()}
              onSelectDrawing={onSelectDrawing ?? (() => {})}
              onClearDrawingSelection={onClearDrawingSelection ?? (() => {})}
              onUpdateDrawing={onUpdateDrawing ?? (() => {})}
              onDeleteDrawings={onDeleteDrawings ?? (() => {})}
              onHistoryCheckpoint={onHistoryCheckpoint}
              onHistoryComplete={onHistoryComplete}
              disabled={!drawingMode || drawingTool !== "select"}
              filterAboveDevices={true}
              bwMode={bwMode}
            />
          </g>
        </svg>
      )}

      {Array.isArray(vertexCrosspoints) && vertexCrosspoints.length > 0 ? (
        <div className="pointer-events-none absolute inset-0 z-20">
          {vertexCrosspoints}
        </div>
      ) : null}

      {/* Connection color picker (appears when a connection is pending) */}
      {pending && (
        <div
          className="absolute bottom-16 left-3 z-20 rounded-lg border border-white/15 bg-black/70 backdrop-blur px-2 py-2"
          style={{ boxShadow: "0 6px 20px rgba(0,0,0,0.4)" }}
        >
          <div className="text-[11px] text-slate-200 mb-1">Cable color</div>
          <div className="flex items-center gap-2">
            {DEFAULT_CONN_COLORS.map(c => (
              <button
                key={c.hex}
                title={c.name}
                className="w-5 h-5 rounded-full border border-white/40"
                style={{
                  background: c.hex,
                  outline: pendingConnColor === c.hex ? "2px solid rgba(59,130,246,0.9)" : "none",
                  boxShadow: pendingConnColor === c.hex ? "0 0 8px rgba(59,130,246,0.6)" : "none",
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setPendingConnColor(c.hex);
                }}
              />
            ))}
            <label className="ml-2 text-[10px] text-slate-300">Custom</label>
            <input
              type="color"
              value={pendingConnColor}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setPendingConnColor(e.target.value)}
              className="w-6 h-6 rounded border border-white/30 bg-transparent p-0"
              style={{ cursor: "pointer" }}
            />
          </div>
        </div>
      )}

      {patchPanelOpen ? (
        <PatchPanelModal
          open={patchPanelOpen}
          graph={graph}
          projectDevices={projectDevices}
          selectedConnectionIds={selectedConnIds}
          designatedPatchPanelDeviceId={designatedPatchPanelDeviceId}
          onClose={() => onPatchPanelClose?.()}
          onApply={handlePatchPanelApply}
        />
      ) : null}

      {mode === "patchPanel" && selectedConnIds.size === 0 ? (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 rounded border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs text-slate-200 shadow-lg pointer-events-none">
          Select one or more cables
        </div>
      ) : null}

      {/* Port Compatibility Warning Modal */}
      {compatWarning && (
        <div
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 100,
            background: "#0f172a",
            border: "1px solid #ef4444",
            borderRadius: 10,
            padding: "16px 20px",
            maxWidth: 420,
            boxShadow: "0 8px 32px rgba(0,0,0,.6)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 18 }}>&#9888;</span>
            <span style={{ color: "#ef4444", fontWeight: 600, fontSize: 14 }}>Incompatible Connection</span>
          </div>
          <p style={{ color: "#cbd5e1", fontSize: 12, lineHeight: 1.5, margin: "0 0 14px" }}>
            {compatWarning.reason}
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              onClick={() => setCompatWarning(null)}
              style={{
                padding: "6px 14px",
                borderRadius: 6,
                border: "1px solid #475569",
                background: "transparent",
                color: "#94a3b8",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              Cancel
            </button>
            <button
              onClick={() => {
                onChange(
                  addConnection(
                    graph,
                    compatWarning.fromEnd,
                    compatWarning.toEnd,
                    compatWarning.color,
                    { forceConnect: true },
                  )
                );
                setCompatWarning(null);
              }}
              style={{
                padding: "6px 14px",
                borderRadius: 6,
                border: "none",
                background: "#dc2626",
                color: "#fff",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 500,
              }}
            >
              Force Connect
            </button>
          </div>
        </div>
      )}

      {/* Diagnostics */}
      <div
        className="absolute bottom-2 right-3 text-[11px] text-slate-300 px-2.5 py-1 rounded-lg border border-white/[0.06] flex items-center gap-2"
        style={{ background: "rgba(15,23,42,0.6)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}
      >
        <span className="text-slate-400">{devices.length} devices</span>
        <span className="text-slate-600">&middot;</span>
        <span className="text-slate-400">{graph.connections.length} cables</span>
        {snapEnabled && <><span className="text-slate-600">&middot;</span><span className="text-emerald-400/70">snap</span></>}
        <span className="text-slate-600">|</span>
        {/* Real-time sync status indicator */}
        <span className="flex items-center gap-1" title={`Sync: ${wsStatus}`}>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              wsStatus === "connected"
                ? "bg-emerald-400"
                : wsStatus === "connecting" || wsStatus === "reconnecting"
                ? "bg-amber-400 animate-pulse"
                : "bg-red-400"
            }`}
          />
          <span className={wsStatus === "connected" ? "text-emerald-400/80" : wsStatus === "disconnected" ? "text-red-400/80" : "text-amber-400/80"}>
            {wsStatus === "connected" ? "live" : wsStatus === "reconnecting" ? "reconnecting..." : wsStatus === "connecting" ? "connecting..." : "offline"}
          </span>
        </span>
      </div>

      <div
        className="absolute bottom-2 left-3 text-[11px] text-slate-500 px-2.5 py-1 rounded-lg border border-white/[0.04] flex items-center gap-3"
        style={{ background: "rgba(15,23,42,0.45)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}
      >
        <span>Select/Move: Drag &middot; Pan: Right-drag / Pan tool &middot; Wheel: Zoom &middot; Connect: OUT → IN</span>
        {onCanvasBgColorChange && (
          <CanvasBgPicker color={canvasBgColor} onChange={onCanvasBgColorChange} />
        )}
      </div>
    </div>
    </div>
  );
}
