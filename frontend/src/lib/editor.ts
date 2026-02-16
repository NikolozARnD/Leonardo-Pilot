// frontend/src/lib/editor.ts
import { DEFAULT_ROUTE_STYLE, type RouteShape, type RouteStyle } from "./routes";
import type { LayerId } from "../state/editorSlice";
import { portDirectionFromText, getPortDirection } from "./portDirection";
import { getPortTypeColor } from "./portTypeStyles";
import { checkPortCompatibility } from "./portCompatibility";

export type PortDirection = "IN" | "OUT";
export type PortType = string;

export type VertexSide = "left" | "right";

export interface DeviceVertex {
  id: string;
  deviceId: string;
  side: VertexSide;
  x: number;
  y?: number;
  yTop: number;
  yBottom: number;
}

export interface DeviceCrossPoint {
  id: string;
  fromPortId: string;
  fromPortName: string;
  toPortId: string;
  toPortName: string;
  label?: string;
  color?: string;
}

export interface DeviceBayInstance {
  id: string;
  templateId?: string;
  name: string;
  position?: number;
  occupantDeviceId?: string;
  netboxId?: number;
}

export interface DeviceParenting {
  parentDeviceId: string;
  bayId: string;
}

export interface ModuleBayInstance {
  id: string;
  templateId?: string;
  name: string;
  position?: number;
  occupantModuleId?: string;
  netboxId?: number;
}

export interface LeonardoModule {
  id: string;
  netboxId?: number;
  moduleTypeId: number;
  parentModuleBayId: string;
  parentDeviceId: string;
}

export interface SerializedDeviceVertex {
  id: string;
  deviceId: string;
  side: "left" | "right";
  x: number;
  yTop: number;
  yBottom: number;
}

export type PortTag = "video" | "audio" | "network" | "ip" | "fiber" | "power" | "control" | "monitoring" | "sync";

/** A freely-positionable comment text box inside a device body */
export interface DeviceComment {
  id: string;
  text: string;
  /** X offset relative to device body top-left (pixels) */
  x: number;
  /** Y offset relative to device body top-left (pixels) */
  y: number;
  /** CSS colour for the text */
  color: string;
  /** Font size in pixels */
  fontSize: number;
}

export interface Port {
  id: string;
  name: string;
  type: PortType;
  direction: PortDirection;
  family?: string | null;
  nb_family?: "interface" | "rear_port" | "front_port" | null;
  commentIn?: string | null;
  commentOut?: string | null;
  kind?: "interface" | "rear_port" | "front_port" | "power_port" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power" | null;
  source?: "netbox" | "leonardo" | null;
  netboxObjectType?: string | null;
  netboxObjectId?: number | null;
  netboxTemplateId?: number | null;
  description?: string | null;
  label?: string | null;
  rearPortName?: string | null;
  rearPortPosition?: number | null;
  positions?: number | null;
  tags?: PortTag[];
  /** Stores the original port type before locking so it can be restored on unlock */
  _preLockType?: string | null;
}

export type DeviceNetboxPosition =
  | number
  | null
  | {
      rackId?: string | number | null;
      rackName?: string | null;
      face?: "front" | "rear" | string | null;
      uStart?: number | null;
      uEnd?: number | null;
    };

export type DeviceNetboxMeta = {
  id?: number | string | null;
  siteSlug?: string;
  siteId?: number | string | null;
  locationId?: number | null;
  rackId?: number | string | null;
  rackName?: string | null;
  position?: DeviceNetboxPosition;
  face?: "front" | "rear" | null;

  manufacturerId?: number | null;
  deviceTypeId?: number | null;
  deviceRoleId?: number | null;

  // Legacy snapshots preserved for display/back-compat
  site?: { id?: number | string; name?: string; slug?: string | null } | null;
  role?: { id?: number | string; name?: string; slug?: string | null; color?: string | null } | null;
  manufacturer?: { id?: number | string; name?: string; slug?: string | null } | null;
  deviceType?: { id?: number | string; name?: string | null; model?: string | null; slug?: string | null } | null;
  rack?: { id?: number | string; name?: string | null } | null;
  placement?: {
    rackId?: string | number | null;
    rackName?: string | null;
    face?: "front" | "rear" | string | null;
    uStart?: number | null;
    uEnd?: number | null;
  } | null;
  lastImportedRackVersion?: string | null;

  // Extended NetBox metadata from device imports
  location?: { id?: number | string; name?: string; slug?: string } | null;
  tenant?: any;
  status?: any;
  tags?: any;
  custom_fields?: Record<string, any> | null;
};

export interface Device {
  id: string;
  type: string;
  x: number;     // BODY top-left X
  y: number;     // BODY top-left Y
  w: number;     // BODY width
  h: number;     // BODY height
  color?: string;
  netboxRoleColor?: string | null;
  name?: string;
  customName?: string;
  role?: string;
  manufacturer?: string;
  model?: string;
  deviceType?: string;
  deviceTypeId?: string | number;
  deviceTypeRole?: "parent" | "child" | "neither";
  uHeight?: number | null;
  deviceBays?: DeviceBayInstance[];
  moduleBays?: ModuleBayInstance[];
  installedIn?: DeviceParenting;
  parentDeviceId?: string;
  parentBayId?: string;
  ports: Port[];
  /** Separator line positions within the port array. Each value is the index
   *  of the port AFTER which a horizontal separator is drawn (0-based).
   *  E.g. [2] means a line appears after port index 2, splitting ports into
   *  two visual groups on the canvas. */
  portSeparators?: number[];
  // Cross-points for internal routing (input to output mappings)
  crossPoints?: DeviceCrossPoint[];
  // Bay unified device: when a Bay's children are sent to canvas as one device
  bayUnified?: {
    bayDeviceId: number;     // SoT-DB bay (parent) device id
    bayName: string;         // Bay device name (e.g., "RTR.01")
    sections: Array<{
      sotDeviceId: number;   // SoT-DB child device id
      childName: string;     // Child device name
      bayRole: string;       // "card" or "module"
      deviceType?: string;   // Device type model name (e.g., "NVS-3102")
      portIds: string[];     // Port IDs belonging to this section
      customHeight?: number; // User-defined section height (pixels); when set, overrides proportional sizing
    }>;
  };
  // Card slot info: when an individual card is sent to canvas from a frame
  cardSlotInfo?: {
    frameName: string;       // Parent frame device name
    slotNumber: number;      // 1-based slot position in the frame
    totalSlots: number;      // Total number of slots on the frame
    frameDeviceId: number;   // SoT-DB frame device id
  };
  // Optional NetBox metadata snapshot preserved across canvases
  netbox?: DeviceNetboxMeta;
  netboxDeviceId?: number | string | null;
  netboxId?: number | string | null;
  /** Freely-positionable comment text boxes inside the device body */
  comments?: DeviceComment[];
}

export interface ConnectionEnd {
  deviceId: string;
  portName: string;
  /** Stable internal port id for robust matching; optional for backwards compat */
  portId?: string | null;
  /** Optional NetBox termination family hint */
  nbFamily?: "interface" | "rear" | "front" | null;
  /** Alternate legacy hint for backend inference */
  portKind?: "interface" | "rear" | "front" | null;
}

export type PatchPanelPortPick = {
  row: "A" | "B";
  index: number;
  netboxPortId: number;
  netboxPortName?: string;
};

export type PatchPanelPortRef = {
  ppType?: string;
  row: "A" | "B" | string;
  port?: number;
  index?: number;
  netboxPortId?: number;
  netboxPortName?: string;
};

export type PatchPanelInsert = {
  enabled: true;
  ppNetboxDeviceId?: number;
  ppNetboxDeviceName?: string;
  ppType?: string;
  mapping?: {
    A: PatchPanelPortPick[];
    B: PatchPanelPortPick[];
  };
  netboxDeviceId?: number;
  netboxDeviceName?: string;
  in?: PatchPanelPortRef;
  out?: PatchPanelPortRef;
  breakT?: number;
  splitLabel?: string | null;
};

export interface Connection {
  id: string;
  from: ConnectionEnd; // OUT
  to: ConnectionEnd;   // IN
  // optional cable metadata managed by the Control tab / ConnectionInspector
  label?: string | null;
  connectionType?: string | null;
  /** cable stroke color (saved to JSON) */
  color?: string | null;
  family?: string | null;
  type?: string | null;
  sourceVertexId?: string | null;
  targetVertexId?: string | null;
  patchPanel?: PatchPanelInsert;
  /** True when this is a loopback connection between two ports on the same device */
  isLoop?: boolean;
}

export interface SerializedConnection {
  id: string;
  from: ConnectionEnd;
  to: ConnectionEnd;
  label?: string | null;
  connectionType?: string | null;
  color?: string | null;
  family?: string | null;
  type?: string | null;
  sourceVertexId?: string | null;
  targetVertexId?: string | null;
  patchPanel?: PatchPanelInsert;
  isLoop?: boolean;
}

export interface GraphState {
  devices: Device[];
  connections: Connection[];
  deviceVertices?: DeviceVertex[];
  routes?: RouteShape[];
  routeStyle?: RouteStyle;
  policy?: string;
}

export interface SerializedGraph {
  devices: Device[];
  connections: SerializedConnection[];
  deviceVertices?: SerializedDeviceVertex[];
  routes?: RouteShape[];
  routeStyle?: RouteStyle;
  policy?: string;
}

export type CanvasKind = "master" | "layer" | "3d";

/**
 * Metadata for an extra layer (additional canvas of an existing type).
 * Extra layers use IDs like "video:2", "audio:3", etc.
 */
export interface ExtraLayerInfo {
  /** Unique canvas ID, e.g. "video:2" */
  id: string;
  /** The base canvas type this layer inherits from */
  baseType: LayerId;
  /** Display label, e.g. "Video 2" */
  label: string;
}

export interface MultiCanvasState {
  master: GraphState;
  layers: Record<string, GraphState>;
  /** Metadata for additional layers beyond the 9 base canvases */
  extraLayers?: ExtraLayerInfo[];
}

// ---- Extra-layer helpers ----

const BASE_LAYER_IDS: readonly string[] = [
  "video", "audio", "fiber", "power", "sync", "network", "ip", "control", "monitoring",
];

/** Return true when a canvas ID refers to an extra layer (e.g. "video:2"). */
export function isExtraLayerId(id: string): boolean {
  return id.includes(":");
}

/** Extract the base LayerId from a canvas ID. "video:2" → "video", "audio" → "audio". */
export function getBaseLayerId(canvasId: string): LayerId {
  const base = canvasId.split(":")[0];
  if (BASE_LAYER_IDS.includes(base)) return base as LayerId;
  return "video"; // fallback
}

/** Generate the next extra-layer ID for a given base type within a MultiCanvasState. */
export function nextExtraLayerId(mc: MultiCanvasState, baseType: LayerId): string {
  const extras = (mc.extraLayers ?? []).filter((e) => e.baseType === baseType);
  let maxIdx = 1; // base layer is implicitly "1"
  for (const e of extras) {
    const parts = e.id.split(":");
    const idx = Number(parts[1]);
    if (idx > maxIdx) maxIdx = idx;
  }
  return `${baseType}:${maxIdx + 1}`;
}

/** Add a new extra layer of the given base type and return updated state. */
export function addExtraLayer(mc: MultiCanvasState, baseType: LayerId): { mc: MultiCanvasState; newLayerId: string } {
  const newId = nextExtraLayerId(mc, baseType);
  const baseLabel = (
    { video: "Video", audio: "Audio", fiber: "Fiber", power: "Power",
      sync: "Sync", network: "Network", ip: "KVM/IP", control: "Control",
      monitoring: "Monitoring" } as Record<LayerId, string>
  )[baseType] ?? baseType;
  const idx = newId.split(":")[1];
  const info: ExtraLayerInfo = { id: newId, baseType, label: `${baseLabel} ${idx}` };
  return {
    mc: {
      ...mc,
      layers: { ...mc.layers, [newId]: createEmptyGraph() },
      extraLayers: [...(mc.extraLayers ?? []), info],
    },
    newLayerId: newId,
  };
}

/** Remove an extra layer and return updated state. Only extra layers can be removed. */
export function removeExtraLayer(mc: MultiCanvasState, layerId: string): MultiCanvasState {
  if (!isExtraLayerId(layerId)) return mc; // can't remove base layers
  const { [layerId]: _removed, ...rest } = mc.layers;
  return {
    ...mc,
    layers: rest,
    extraLayers: (mc.extraLayers ?? []).filter((e) => e.id !== layerId),
  };
}

export function ensureDeviceInMaster(mc: MultiCanvasState, device: Device): MultiCanvasState {
  const exists = mc.master.devices.some((d) => d.id === device.id);
  if (exists) return mc;
  return {
    ...mc,
    master: {
      ...mc.master,
      devices: [...mc.master.devices, { ...device }],
    },
  };
}

export function removeDeviceEverywhere(
  mc: MultiCanvasState,
  deviceId: string,
): MultiCanvasState {
  const prune = (g: GraphState): GraphState => ({
    ...g,
    devices: g.devices.filter((d) => d.id !== deviceId),
    connections: g.connections.filter(
      (c) => c.from.deviceId !== deviceId && c.to.deviceId !== deviceId,
    ),
    deviceVertices: (g.deviceVertices ?? []).filter(
      (v) => v.deviceId !== deviceId,
    ),
    routes: (g.routes ?? []).map((route) => ({
      ...route,
      anchors: route.anchors?.map((a) => ({
        ...a,
        links: a.links?.filter((l) => l.deviceId !== deviceId),
      })),
    })),
  });
  return {
    ...mc,
    master: prune(mc.master),
    layers: Object.fromEntries(
      Object.entries(mc.layers).map(([k, g]) => [k, prune(g as GraphState)]),
    ) as MultiCanvasState["layers"],
  };
}

export function createEmptyGraph(): GraphState {
  return {
    devices: [],
    connections: [],
    deviceVertices: [],
    routes: [],
    routeStyle: DEFAULT_ROUTE_STYLE,
    policy: "mixed-allowed",
  };
}

export function createInitialMultiCanvas(): MultiCanvasState {
  const layers = (
    [
      "video",
      "audio",
      "fiber",
      "power",
      "sync",
      "network",
      "ip",
      "control",
      "monitoring",
    ] as LayerId[]
  ).reduce(
    (acc, layerId) => ({ ...acc, [layerId]: createEmptyGraph() }),
    {} as Record<LayerId, GraphState>
  );

  return {
    master: createEmptyGraph(),
    layers,
  };
}

export function getGraphForCanvas(
  mc: MultiCanvasState,
  kind: CanvasKind,
  activeLayer: LayerId | string,
): GraphState {
  if (kind === "master") return mc.master;
  return mc.layers[activeLayer] ?? createEmptyGraph();
}

export function updateGraphForCanvas(
  mc: MultiCanvasState,
  kind: CanvasKind,
  activeLayer: LayerId | string,
  next: GraphState,
): MultiCanvasState {
  if (kind === "master") {
    return { ...mc, master: next };
  }
  return {
    ...mc,
    layers: { ...mc.layers, [activeLayer]: next },
  };
}

export function cloneGraph(g: GraphState): GraphState {
  return deserializeGraph(serializeGraph(g));
}

const LAYER_FAMILIES: Record<LayerId, string[]> = {
  video: ["SDI", "HDMI", "VIDEO", "BNC"],
  audio: ["AES", "MADI", "ANALOG_AUDIO", "AUDIO"],
  fiber: ["FIBER", "FIBRE"],
  power: ["POWER", "AC", "DC"],
  sync: ["SYNC", "REF", "GENLOCK"],
  network: ["ETH", "ETHERNET", "LAN", "NETWORK"],
  ip: ["IP", "IP_VIDEO", "IP_AUDIO"],
  control: ["CTRL", "CONTROL", "GPI", "TALLY", "RS422", "SERIAL"],
  monitoring: ["MONITOR", "MON", "MULTIVIEW"],
};

export function isFamilyInLayer(
  family: string | null | undefined,
  layer: LayerId | string,
): boolean {
  // Resolve extra-layer IDs to their base type for family matching
  const resolvedLayer: LayerId = isExtraLayerId(layer as string)
    ? getBaseLayerId(layer as string)
    : (layer as LayerId);
  // If there is no family, show the port/connection on all layers.
  if (!family) return true;

  const f = family.toUpperCase().trim();

  if (f.includes("ROUTE") || f.includes("RIVER")) {
    // Always show routes/rivers on every layer.
    return true;
  }

  // Try to find which layers this family "belongs" to by substring, not exact match.
  let matchedLayers: LayerId[] = [];

  (Object.entries(LAYER_FAMILIES) as [LayerId, string[]][]).forEach(
    ([layerId, tokens]) => {
      const hit = tokens.some((token) => f.includes(token.toUpperCase()));
      if (hit) {
        matchedLayers.push(layerId);
      }
    }
  );

  // If we didn't match any configured layer, treat it as "generic" → show everywhere.
  if (matchedLayers.length === 0) {
    return true;
  }

  // Otherwise, visible only on the layers it matched.
  return matchedLayers.includes(resolvedLayer);
}

// ---------- Utils ----------
export function clampZoom(z: number, min = 0.25, max = 2.5) {
  return Math.min(max, Math.max(min, z));
}

const TYPE_PREFIX: Record<string, string> = {
  camera: "CAM",
  router: "RTR",
  "vision mixer": "VMX",
  mixer: "VMX",
  server: "SRV",
  "camera control unit": "CCU",
  ccu: "CCU",
  embeder: "EMB",
  embedder: "EMB",
  encoder: "ENC",
  "replay system": "SLO",
  monitors: "MON",
  monitor: "MON",
};

function uid(prefix = "p") {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now()
    .toString(36)
    .slice(-4)}`;
}

export function nextDeviceIdForType(state: GraphState, type: string) {
  const prefix = TYPE_PREFIX[type?.toLowerCase()] || "DEV";
  const rx = new RegExp(`^${prefix}\\.(\\d+)$`, "i");
  let n = 0;
  for (const d of state.devices) {
    const m = d.id.match(rx);
    if (m) n = Math.max(n, parseInt(m[1], 10) || 0);
  }
  return `${prefix}.${String(n + 1).padStart(2, "0")}`;
}

export function nextDeviceId(baseId: string, existingIds: string[]): string {
  const used = new Set(existingIds);

  const match = baseId.match(/^(.*?)(\d+)$/);
  let prefix: string;
  let numStr: string;

  if (match && match[2]) {
    prefix = match[1];
    numStr = match[2];
  } else {
    prefix = baseId.endsWith(".") ? baseId : `${baseId}.`;
    numStr = "0";
  }

  let num = parseInt(numStr, 10);
  const width = match ? numStr.length : Math.max(2, numStr.length);

  let candidate: string;
  do {
    num += 1;
    const padded = num.toString().padStart(width, "0");
    candidate = `${prefix}${padded}`;
  } while (used.has(candidate));

  return candidate;
}

export function nextConnectionIdFor(state: GraphState) {
  const rx = /^CONN-(\d+)$/i;
  let n = 0;
  for (const c of state.connections) {
    const m = c.id.match(rx);
    if (m) n = Math.max(n, parseInt(m[1], 10) || 0);
  }
  return `CONN-${String(n + 1).padStart(4, "0")}`;
}

export function normalizePorts(ports: Partial<Port>[]): Port[] {
  return (ports || []).map((p) => ({
    id: p.id || uid("port"),
    name: p.name || "PORT",
    type: (p.type || "GEN").toUpperCase(),
    direction: ((p.direction as PortDirection) || portDirectionFromText(p.name, (p as any).description)),
    family: p.family ?? null,
    commentIn: p.commentIn ?? null,
    commentOut: p.commentOut ?? null,
    kind: (p as any).kind ?? (p as any).netboxObjectType ?? null,
    nb_family: (p as any).nb_family ?? null,
    signal_kind: (p as any).signal_kind ?? null,
    source: (p as any).source ?? "leonardo",
    netboxObjectType: (p as any).netboxObjectType ?? (p as any).kind ?? null,
    netboxObjectId: (p as any).netboxObjectId ?? null,
    netboxTemplateId: (p as any).netboxTemplateId ?? null,
    description: (p as any).description ?? null,
    label: (p as any).label ?? null,
    rearPortName: (p as any).rearPortName ?? null,
    rearPortPosition: (p as any).rearPortPosition ?? null,
    positions: (p as any).positions ?? null,
    tags: Array.isArray((p as any).tags) ? (p as any).tags : undefined,
  }));
}

export function normalizeVisualPorts(
  ports: Array<
    Partial<Port> & {
      description?: string | null;
      rearPortName?: string | null;
      rearPortPosition?: number | null;
      positions?: number | null;
      netboxTemplateId?: number | null;
      kind?: Port["kind"] | null;
      netboxObjectType?: Port["netboxObjectType"] | null;
      source?: Port["source"] | null;
    }
  >
): Port[] {
  return normalizePorts(
    ports.map((p) => {
      const dir = (p.direction as PortDirection) || portDirectionFromText(p.name, (p as any).description);
      const kind = (p as any).kind ?? (p as any).netboxObjectType ?? null;
      return {
        ...p,
        direction: dir || "IN",
        kind,
        netboxObjectType: (p as any).netboxObjectType ?? kind,
        source: (p as any).source ?? "leonardo",
      };
    })
  );
}

export function withPortIds(state: GraphState): GraphState {
  return {
    ...state,
    devices: state.devices.map((d) => ({
      ...d,
      ports: normalizePorts(d.ports),
    })),
    deviceVertices: state.deviceVertices ?? [],
  };
}

// ---------- Movement ----------
export function moveDevice(
  d: Device,
  dx: number,
  dy: number,
  opts?: { snapToGrid?: boolean; gridSize?: number }
): Device {
  const nx = (d.x ?? 0) + dx;
  const ny = (d.y ?? 0) + dy;
  if (opts?.snapToGrid) {
    const g = opts.gridSize ?? 16;
    return { ...d, x: Math.round(nx / g) * g, y: Math.round(ny / g) * g };
  }
  return { ...d, x: nx, y: ny };
}

// ---------- Mutators (BODY-only sizing; header not considered anywhere) ----------
export function addDevice(
  state: GraphState,
  payload: {
    type: string;
    count?: number;
    x?: number;  // BODY top-left X
    y?: number;  // BODY top-left Y
    w?: number;  // BODY width
    h?: number;  // BODY height
    color?: string;
    customNameBase?: string;
    defaultPorts?: Partial<Port>[];
    role?: string;
    manufacturer?: string;
    model?: string;
    deviceTypeId?: string | number;
    deviceTypeRole?: "parent" | "child" | "neither";
    uHeight?: number | null;
    deviceBays?: DeviceBayInstance[];
    moduleBays?: ModuleBayInstance[];
    installedIn?: DeviceParenting;
    parentDeviceId?: string;
    parentBayId?: string;
    netbox?: DeviceNetboxMeta;
  }
): GraphState {
  const {
    type,
    count = 1,
    x = 80,
    y = 80,
    w,
    h,
    color = "#334155",
    customNameBase,
    defaultPorts = [],
    role,
    manufacturer,
    model,
    deviceTypeId,
    deviceTypeRole,
    uHeight,
    deviceBays,
    moduleBays,
    installedIn,
    parentDeviceId,
    parentBayId,
    netbox,
  } = payload;

  const portsNorm = normalizePorts(defaultPorts);
  const INs = portsNorm.filter((p) => getPortDirection(p) === "IN");
  const OUTs = portsNorm.filter((p) => getPortDirection(p) === "OUT");
  const maxPorts = Math.max(INs.length, OUTs.length);

  // BODY-only sizing (no header)
  const PORT_FONT = 10;
  const PIN_INSET = 7;
  const BODY_PAD_TOP = 15;
  const BODY_PAD_BOTTOM = 15;

  const minPortSpacing = 24;
  const minInnerHeight = maxPorts > 1 ? (maxPorts - 1) * minPortSpacing : 20;
  const autoH = Math.max(80, BODY_PAD_TOP + BODY_PAD_BOTTOM + minInnerHeight);

  const CHAR_W = Math.ceil(PORT_FONT * 0.6);
  const leftLen = INs.reduce((m, p) => Math.max(m, (p.name || "").length), 0);
  const rightLen = OUTs.reduce((m, p) => Math.max(m, (p.name || "").length), 0);
  const MIDDLE_GAP = 24;
  const PIN_AND_TEXT = 2 * (PIN_INSET + 9);
  const autoW = Math.max(
    160,
    PIN_AND_TEXT + leftLen * CHAR_W + rightLen * CHAR_W + MIDDLE_GAP
  );

  let draft: GraphState = withPortIds({ ...state });
  for (let i = 0; i < count; i++) {
    const id = nextDeviceIdForType(draft, type);
    draft = {
      ...draft,
      devices: [
        ...draft.devices,
        {
          id,
          type,
          x: x + i * 40,
          y: y + i * 40,
          w: Math.max(w ?? 0, autoW),
          h: Math.max(h ?? 0, autoH),
          color,
          customName: customNameBase ? `${customNameBase} ${i + 1}` : undefined,
          role,
          manufacturer,
          model,
          deviceTypeId,
          deviceTypeRole,
          uHeight,
          deviceBays: deviceBays?.map((b) => ({ ...b })),
          moduleBays: moduleBays?.map((b) => ({ ...b })),
          installedIn,
          parentDeviceId,
          parentBayId,
          ports: portsNorm,
          netbox: netbox ? { ...netbox } : undefined,
        },
      ],
    };
  }
  return draft;
}

export function deleteSelectedDevices(
  state: GraphState,
  selectedIds: Set<string>
): GraphState {
  const keep = new Set(
    state.devices.filter((d) => !selectedIds.has(d.id)).map((d) => d.id)
  );
  const devicesCleaned = state.devices
    .filter((d) => keep.has(d.id))
    .map((d) => {
      const bays = d.deviceBays?.map((b) =>
        keep.has(b.occupantDeviceId || "") ? b : { ...b, occupantDeviceId: undefined }
      );
      const installedIn = d.installedIn && keep.has(d.installedIn.parentDeviceId)
        ? { ...d.installedIn }
        : undefined;
      const parentDeviceId = d.parentDeviceId && keep.has(d.parentDeviceId) ? d.parentDeviceId : undefined;
      const parentBayId = parentDeviceId ? d.parentBayId : undefined;
      return {
        ...d,
        deviceBays: bays,
        installedIn,
        parentDeviceId,
        parentBayId,
      } as Device;
    });
  return {
    ...state,
    devices: devicesCleaned,
    connections: state.connections.filter(
      (c) => keep.has(c.from.deviceId) && keep.has(c.to.deviceId)
    ),
    deviceVertices: (state.deviceVertices ?? []).filter((v) => keep.has(v.deviceId)),
  };
}

export function copySelectedDevices(state: GraphState, selectedIds: Set<string>) {
  return state.devices
    .filter((d) => selectedIds.has(d.id))
    .map((d) => ({ ...d, ports: d.ports.map((p) => ({ ...p })) }));
}

const netboxIdentityKeys = new Set([
  "netboxId",
  "netboxDeviceId",
  "externalId",
  "netbox_id",
  "external_id",
]);
const netboxDerivedIdentityKeys = new Set(["__nb_device_id", "__nb_id"]);

const newCanvasId = (prefix = "id") => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now()
    .toString(36)
    .slice(-4)}`;
};

function stripNetboxIdentity(device: Device): Device {
  const cleaned: any = { ...device };
  // Strip NetBox identity keys
  Object.keys(cleaned).forEach((key) => {
    if (netboxIdentityKeys.has(key) || netboxDerivedIdentityKeys.has(key)) {
      delete cleaned[key];
    }
  });
  // Strip only the SoT-DB device ID (keep metadata like site/role/device type so clones inherit them)
  delete cleaned.sotDbDeviceId;
  if (cleaned.netbox && typeof cleaned.netbox === "object") {
    const netbox = { ...cleaned.netbox } as Record<string, unknown>;
    Object.keys(netbox).forEach((key) => {
      if (netboxIdentityKeys.has(key) || netboxDerivedIdentityKeys.has(key)) {
        delete netbox[key];
      }
    });
    cleaned.netbox = netbox;
  }
  return cleaned as Device;
}

// ─── GUARD: Leonardo signal-kind resolution for device/port cloning ───────
// Leonardo uses signal kinds: video, audio, sync, communication, ip, fiber, control, power.
// NetBox uses: interface, rear_port, front_port — that classification is ONLY for NetBox sync.
// Cloned/pasted ports MUST use Leonardo signal kinds. NEVER assign interface/rear_port/front_port
// as the port kind — that is NetBox logic and must not leak into normal Leonardo operations.
const _CLONE_TAG_TO_KIND: Record<string, string> = {
  video: "video", audio: "audio", sync: "sync", network: "ip", ip: "ip",
  fiber: "fiber", control: "control", power: "power",
};
// Comprehensive port-type → signal-kind mapping (mirrors backend SoT-DB type choices).
// Keys are NORMALIZED: lowercase, spaces/dashes/underscores/parens stripped.
// IMPORTANT: Use exact matching only — never .includes() to avoid false positives
// (e.g. "blackburst".includes("st") would incorrectly match fiber "st").
const _CLONE_TYPE_TO_KIND: Record<string, string> = {
  // ── Video ──
  sdi: "video", hdsdi: "video", "3gsdi": "video", "12gsdi": "video", "6gsdi": "video",
  hdmi: "video", displayport: "video", vga: "video", dvi: "video",
  ndi: "video", srt: "video", bnc: "video", coax: "video",
  // ── Audio ──
  xlr: "audio", xlranalog: "audio", xlraes: "audio", madi: "audio",
  dante: "audio", aes67: "audio", aes: "audio", spdif: "audio",
  toslink: "audio", jack: "audio", trs: "audio",
  // ── Sync ──
  genlock: "sync", blackburst: "sync", trilevel: "sync", trilevelsync: "sync",
  wordclock: "sync", ptp: "sync", ltc: "sync", vitc: "sync",
  "10mhz": "sync", gps: "sync", "1pps": "sync", gps1pps: "sync",
  ntp: "sync", othersync: "sync", bncsync: "sync", bncsyncbb: "sync",
  ieee1588: "sync", ltctimecode: "sync", vitctimecode: "sync",
  "10mhzreference": "sync",
  // ── Communication ──
  intercom2wire: "communication", intercom4wire: "communication",
  intercomdigitalip: "communication", intercomdigital: "communication",
  partyline: "communication", ifb: "communication", tally: "communication",
  tslumd: "communication", xlrintercom: "communication",
  rj45intercom: "communication", othercomm: "communication",
  othercommunication: "communication",
  // ── IP/Network ──
  ethernet: "ip", rj45: "ip", "1000baset": "ip", "10gbaset": "ip",
  "100basetx": "ip", "25gbaset": "ip", "5gbaset": "ip",
  "8p8c": "ip", "8p6c": "ip", "8p4c": "ip", "8p2c": "ip",
  "6p6c": "ip", "6p4c": "ip", "6p2c": "ip", "4p4c": "ip", "4p2c": "ip",
  virtual: "ip", bridge: "ip", lag: "ip",
  "1000basexgbic": "ip", "1000basexsfp": "ip",
  "10gbasexsfpp": "ip", "10gbasexfp": "ip",
  "25gbasexsfp28": "ip", "40gbasexqsfpp": "ip",
  "100gbasexqsfp28": "ip", "400gbasexqsfpdd": "ip",
  // ── Fiber ──
  lc: "fiber", lcpc: "fiber", lcupc: "fiber", lcapc: "fiber",
  sc: "fiber", scpc: "fiber", scupc: "fiber", scapc: "fiber",
  st: "fiber", mpo: "fiber", mtrj: "fiber", fiber: "fiber",
  sfp: "fiber", "sfp+": "fiber", sfp28: "fiber", qsfp: "fiber",
  lsh: "fiber", lshpc: "fiber", lshupc: "fiber", lshapc: "fiber",
  cs: "fiber", sn: "fiber", splice: "fiber",
  sma905: "fiber", sma906: "fiber",
  // ── Control ──
  usb: "control", usba: "control", usbb: "control", usbc: "control",
  serial: "control", gpio: "control", gpi: "control", midi: "control",
  rs232: "control", rs422: "control", rs485: "control",
  kvm: "control", firewire: "control",
  // ── Power ──
  powercon: "power", iec: "power", "iec60320c6": "power",
  cee: "power", psu: "power", wago: "power",
};
const _KIND_TO_TAG: Record<string, string> = {
  video: "video", audio: "audio", sync: "sync", ip: "network",
  fiber: "fiber", control: "control", power: "power", communication: "network",
};
/** Normalize a port type string for lookup: lowercase, strip spaces/dashes/underscores/parens. */
const _normalizeCloneType = (t: string): string => t.toLowerCase().replace(/[-_ ()]/g, "");
function resolveSignalKindForClone(port: Port): string | undefined {
  const sk = (port as any).signal_kind;
  if (sk && SIGNAL_KINDS.has(sk)) return sk;
  const kind = (port.kind || "").toString().toLowerCase();
  if (SIGNAL_KINDS.has(kind)) return kind;
  if (port.tags) {
    for (const t of port.tags) {
      const mapped = _CLONE_TAG_TO_KIND[t];
      if (mapped) return mapped;
    }
  }
  // Exact lookup on normalized port type — no .includes() to avoid false positives.
  const rawType = (port.type || "").toString();
  if (rawType) {
    const normalized = _normalizeCloneType(rawType);
    const result = _CLONE_TYPE_TO_KIND[normalized];
    if (result) return result;
  }
  return undefined;
}

export function cloneDeviceForCanvas(
  sourceDevice: Device,
  opts?: { offset?: { x: number; y: number } }
): Device {
  const offsetX = opts?.offset?.x ?? 0;
  const offsetY = opts?.offset?.y ?? 0;
  const cleaned = stripNetboxIdentity(sourceDevice);
  const newDeviceId = newCanvasId("dev");
  // GUARD: Resolve Leonardo signal kinds for cloned ports. NEVER let NetBox
  // interface/rear_port/front_port classification leak into cloned ports.
  const ports = normalizePorts(
    (cleaned.ports ?? []).map((port) => {
      const leonardoKind = resolveSignalKindForClone(port);
      const tag = leonardoKind ? _KIND_TO_TAG[leonardoKind] : undefined;
      const existingTags: string[] = ((port as any).tags || []) as string[];
      const tags = tag && !existingTags.includes(tag)
        ? [...existingTags, tag]
        : existingTags.length > 0 ? existingTags : undefined;
      return {
        ...port,
        id: newCanvasId("port"),
        kind: leonardoKind || port.kind || undefined,
        nb_family: leonardoKind || undefined,
        signal_kind: leonardoKind || (port as any).signal_kind || undefined,
        tags,
        netboxObjectId: null,
        netboxObjectType: undefined,
        source: "leonardo" as const,
        ...((port as any).deviceId ? { deviceId: newDeviceId } : {}),
      } as any;
    })
  );
  const deviceBays = cleaned.deviceBays?.map((bay) => ({ ...bay }));
  const moduleBays = cleaned.moduleBays?.map((bay) => ({ ...bay }));
  const installedIn = cleaned.installedIn ? { ...cleaned.installedIn } : undefined;
  return {
    ...cleaned,
    id: newDeviceId,
    x: (cleaned.x ?? 0) + offsetX,
    y: (cleaned.y ?? 0) + offsetY,
    deviceBays,
    moduleBays,
    installedIn,
    ports,
  };
}

export function pasteDevices(
  state: GraphState,
  clipboard: Device[],
  offset = { x: 40, y: 40 }
): GraphState {
  let draft = withPortIds({ ...state });
  const usedNames = new Set(draft.devices.map((d) => d.customName ?? (d as any).name ?? d.id));
  clipboard.forEach((d, i) => {
    const baseName = d.customName ?? (d as any).name ?? d.id;
    const nextName = nextDeviceId(baseName, Array.from(usedNames));
    usedNames.add(nextName);
    const cloned = cloneDeviceForCanvas(d, {
      offset: { x: offset.x * (i + 1), y: offset.y * (i + 1) },
    });
    draft = {
      ...draft,
      devices: [
        ...draft.devices,
        {
          ...cloned,
          customName: nextName,
        },
      ],
    };
  });
  return draft;
}

function resolvePort(
  dev: Device,
  end: ConnectionEnd,
  expectedDir: PortDirection
): Port | undefined {
  // Prefer stable id
  if (end.portId) {
    const byId = dev.ports.find((p) => p.id === end.portId);
    if (byId && getPortDirection(byId) === expectedDir) return byId;
  }

  // Fallback: match by name + direction (for legacy graphs)
  const byName = dev.ports.find(
    (p) => p.name === end.portName && getPortDirection(p) === expectedDir
  );
  if (byName) return byName;

  // As an extra fallback for malformed data, ignore direction here
  if (end.portId) {
    const loose = dev.ports.find((p) => p.id === end.portId);
    if (loose) return loose;
  }
  return undefined;
}

const SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);

/**
 * Infer the NetBox port family for CONNECTION endpoint metadata.
 * This is ONLY used for connection/cable sync to NetBox/SoT-DB — it does NOT
 * determine the port's Leonardo kind. Leonardo signal kinds (video, audio, etc.)
 * map to "interface" in NetBox because that's the SoT-DB table they live in.
 * IMPORTANT: Do NOT use this function to classify ports for Leonardo display.
 * Use port.kind (signal kind) for Leonardo operations instead.
 */
function inferNetboxFamily(port: Port | undefined): ConnectionEnd["nbFamily"] {
  if (!port) return null;
  const explicit = (port.nb_family || (port as any).nbFamily || "").toString().toLowerCase();
  if (explicit.includes("rear")) return "rear";
  if (explicit.includes("front")) return "front";
  if (explicit.includes("interface")) return "interface";
  const kind = (port.kind || (port as any).netboxObjectType || "").toString().toLowerCase();
  if (kind.includes("rear")) return "rear";
  if (kind.includes("front")) return "front";
  if (kind.includes("interface")) return "interface";
  // Leonardo signal kinds (video, audio, etc.) are stored as interfaces in SoT DB
  if (SIGNAL_KINDS.has(kind)) return "interface";
  const family = (port.family || "").toString().toUpperCase();
  if (family === "SDI") return "rear";
  if (family) return "interface";
  return null;
}

// Connections: OUT→IN only, no fan-out, no multi-in duplicates.
// Same-device loopback connections are allowed when isLoop is set.
export function addConnection(
  state: GraphState,
  from: ConnectionEnd,
  to: ConnectionEnd,
  color?: string | null,
  meta?: {
    label?: string | null;
    family?: string | null;
    type?: string | null;
    sourceVertexId?: string | null;
    targetVertexId?: string | null;
    forceConnect?: boolean;
    isLoop?: boolean;
  }
): GraphState {
  const fromDev = state.devices.find((d) => d.id === from.deviceId);
  const toDev = state.devices.find((d) => d.id === to.deviceId);
  if (!fromDev || !toDev) return state;

  const isSameDevice = from.deviceId === to.deviceId;
  const isLoop = meta?.isLoop && isSameDevice;

  // For loopback connections on the same device, resolve ports by ID without direction constraint
  let fromPort: Port | undefined;
  let toPort: Port | undefined;
  if (isLoop) {
    fromPort = fromDev.ports.find((p) => p.id === from.portId || p.name === from.portName);
    toPort = toDev.ports.find((p) => p.id === to.portId || p.name === to.portName);
  } else {
    fromPort = resolvePort(fromDev, from, "OUT");
    toPort = resolvePort(toDev, to, "IN");
  }
  if (!fromPort || !toPort) return state;
  if (!isLoop && !(getPortDirection(fromPort) === "OUT" && getPortDirection(toPort) === "IN")) return state;

  // Port physical compatibility check — skip for loopbacks, reject incompatible connector types (unless forced)
  if (!isLoop) {
    const compat = checkPortCompatibility(fromPort, toPort);
    if (!compat.compatible && !meta?.forceConnect) {
      console.warn(
        `[Leonardo] Connection blocked: ${compat.reason}`,
        { from: fromPort.type, to: toPort.type }
      );
      return state;
    }
    if (compat.warning) {
      console.info(`[Leonardo] Connection warning: ${compat.warning}`);
    }
  }

  // Normalize endpoints so we always have portId where possible
  const fromKeyId = from.portId || fromPort.id;
  const toKeyId = to.portId || toPort.id;

  const fromNorm: ConnectionEnd = {
    deviceId: from.deviceId,
    portName: from.portName || fromPort.name,
    portId: fromKeyId,
    nbFamily: from.nbFamily ?? inferNetboxFamily(fromPort),
    portKind: from.portKind ?? inferNetboxFamily(fromPort),
  };

  const toNorm: ConnectionEnd = {
    deviceId: to.deviceId,
    portName: to.portName || toPort.name,
    portId: toKeyId,
    nbFamily: to.nbFamily ?? inferNetboxFamily(toPort),
    portKind: to.portKind ?? inferNetboxFamily(toPort),
  };

  // prevent duplicates (check both directions for loops)
  const dupe = state.connections.some((c) => {
    const cFromId = c.from.portId || c.from.portName;
    const cToId = c.to.portId || c.to.portName;
    const fwdMatch =
      c.from.deviceId === fromNorm.deviceId &&
      c.to.deviceId === toNorm.deviceId &&
      cFromId === (fromNorm.portId || fromNorm.portName) &&
      cToId === (toNorm.portId || toNorm.portName);
    if (fwdMatch) return true;
    // For loops, also check the reverse direction
    if (isLoop) {
      return (
        c.from.deviceId === toNorm.deviceId &&
        c.to.deviceId === fromNorm.deviceId &&
        cFromId === (toNorm.portId || toNorm.portName) &&
        cToId === (fromNorm.portId || fromNorm.portName)
      );
    }
    return false;
  });
  if (dupe) return state;

  // For loops, only check that neither port is already in another loop
  if (isLoop) {
    const loopPortUsed = state.connections.some((c) => {
      if (!c.isLoop) return false;
      const cFromId = c.from.portId || c.from.portName;
      const cToId = c.to.portId || c.to.portName;
      const fromId = fromNorm.portId || fromNorm.portName;
      const toId = toNorm.portId || toNorm.portName;
      return (
        (c.from.deviceId === fromNorm.deviceId && (cFromId === fromId || cToId === fromId)) ||
        (c.to.deviceId === toNorm.deviceId && (cFromId === toId || cToId === toId))
      );
    });
    if (loopPortUsed) return state;
  } else {
    // forbid fan-out on OUT
    const outUsed = state.connections.some((c) => {
      const cFromId = c.from.portId || c.from.portName;
      return (
        c.from.deviceId === fromNorm.deviceId &&
        cFromId === (fromNorm.portId || fromNorm.portName)
      );
    });
    if (outUsed) return state;

    // forbid multiple connections into one IN
    const inUsed = state.connections.some((c) => {
      const cToId = c.to.portId || c.to.portName;
      return (
        c.to.deviceId === toNorm.deviceId &&
        cToId === (toNorm.portId || toNorm.portName)
      );
    });
    if (inUsed) return state;
  }

  const id = nextConnectionIdFor(state);
  return {
    ...state,
    connections: [
      ...state.connections,
      {
        id,
        from: fromNorm,
        to: toNorm,
        color: color ?? null,
        label: meta?.label ?? null,
        family: meta?.family ?? null,
        type: meta?.type ?? null,
        sourceVertexId: meta?.sourceVertexId ?? null,
        targetVertexId: meta?.targetVertexId ?? null,
        isLoop: isLoop || undefined,
      },
    ],
  };
}

export interface CreateConnectionsFromVertexMappingPayload {
  sourceDeviceId: string;
  sourceVertexId: string;
  targetVertexId?: string | null;
  targetDeviceId?: string;
  mapping: {
    sourcePortId: string;
    targetVertexId?: string | null;
    targetPortId?: string | null;
    targetLabel?: string | null;
  }[];
  labelPrefix: string;
  startNumber: number;
  family?: string | null;
  /** When "pointer", new connections render as pointers instead of full lines. */
  renderMode?: "line" | "pointer";
}

export function createConnectionsFromVertexMapping(
  state: GraphState,
  payload: CreateConnectionsFromVertexMappingPayload
) {
  const {
    sourceDeviceId,
    sourceVertexId,
    mapping,
    labelPrefix,
    startNumber,
    family,
    targetDeviceId,
    targetVertexId,
  } = payload;

  const source = state.devices.find((d) => d.id === sourceDeviceId);
  if (!source) return state;

  let n = startNumber;
  const deviceVertices = state.deviceVertices ?? [];
  let nextState = { ...state, deviceVertices } as GraphState;

  for (const row of mapping) {
    const rowTargetVertexId = row.targetVertexId ?? targetVertexId ?? null;
    const rowTargetPortId = row.targetPortId ?? null;
    if (!rowTargetVertexId || !rowTargetPortId) continue;

    const targetVertex = deviceVertices.find((v) => v.id === rowTargetVertexId);
    const targetDevice = targetVertex
      ? state.devices.find((d) => d.id === targetVertex.deviceId)
      : targetDeviceId
        ? state.devices.find((d) => d.id === targetDeviceId)
        : null;
    if (!targetVertex || !targetDevice) continue;

    const fromPort = source.ports.find((p) => p.id === row.sourcePortId);
    const toPort = targetDevice.ports.find((p) => p.id === rowTargetPortId);
    if (!fromPort || !toPort) continue;

    const sourceIsOut = getPortDirection(fromPort) === "OUT" && getPortDirection(toPort) === "IN";
    const reversed = getPortDirection(fromPort) === "IN" && getPortDirection(toPort) === "OUT";
    if (!sourceIsOut && !reversed) continue;

    const actualFromPort = reversed ? toPort : fromPort;
    const actualToPort = reversed ? fromPort : toPort;
    const actualFromDevice = reversed ? targetDevice : source;
    const actualToDevice = reversed ? source : targetDevice;
    const actualSourceVertexId = reversed ? targetVertex.id : sourceVertexId;
    const actualTargetVertexId = reversed ? sourceVertexId : targetVertex.id;

    const alreadyExists = (nextState.connections ?? []).some((conn) => {
      const sourceVertexMatch = (conn.sourceVertexId ?? null) === actualSourceVertexId;
      const targetVertexMatch = (conn.targetVertexId ?? null) === actualTargetVertexId;
      const sourcePortMatch = conn.from.portId
        ? conn.from.portId === actualFromPort.id
        : conn.from.portName === actualFromPort.name;
      const targetPortMatch = conn.to.portId
        ? conn.to.portId === actualToPort.id
        : conn.to.portName === actualToPort.name;
      return sourceVertexMatch && targetVertexMatch && sourcePortMatch && targetPortMatch;
    });
    if (alreadyExists) continue;

    const explicitLabel = (row.targetLabel || "").trim();
    const hasPrefix = !!labelPrefix.trim();
    const label = explicitLabel
      ? explicitLabel
      : hasPrefix
        ? `${labelPrefix}${String(n).padStart(4, "0")}`
        : String(n);
    n += 1;

    const autoColor = getPortTypeColor(actualFromPort);

    nextState = addConnection(
      nextState,
      {
        deviceId: actualFromDevice.id,
        portName: actualFromPort.name,
        portId: actualFromPort.id,
        nbFamily: inferNetboxFamily(actualFromPort),
        portKind: inferNetboxFamily(actualFromPort),
      },
      {
        deviceId: actualToDevice.id,
        portName: actualToPort.name,
        portId: actualToPort.id,
        nbFamily: inferNetboxFamily(actualToPort),
        portKind: inferNetboxFamily(actualToPort),
      },
      autoColor,
      {
        label,
        family: family ?? actualFromPort.family ?? actualToPort.family ?? null,
        sourceVertexId: actualSourceVertexId,
        targetVertexId: actualTargetVertexId,
      }
    );
  }

  return nextState;
}

// ---------- Save ----------
function serializeConnection(c: Connection): SerializedConnection {
  return {
    id: c.id,
    from: c.from,
    to: c.to,
    label: c.label ?? null,
    connectionType: c.connectionType ?? null,
    color: c.color ?? null,
    family: c.family ?? null,
    type: c.type ?? null,
    sourceVertexId: c.sourceVertexId ?? null,
    targetVertexId: c.targetVertexId ?? null,
    patchPanel: c.patchPanel ? { ...c.patchPanel } : undefined,
    isLoop: c.isLoop || undefined,
  };
}

function serializeDeviceVertex(v: DeviceVertex): SerializedDeviceVertex {
  return {
    id: v.id,
    deviceId: v.deviceId,
    side: v.side,
    x: v.x,
    yTop: v.yTop,
    yBottom: v.yBottom,
  };
}

export function serializeGraph(graph: GraphState): SerializedGraph {
  return {
    devices: (graph.devices ?? []).map((d) => ({ ...d })),
    connections: (graph.connections ?? []).map(serializeConnection),
    deviceVertices: graph.deviceVertices?.map(serializeDeviceVertex) ?? [],
    routes: graph.routes ?? [],
    routeStyle: graph.routeStyle,
    policy: graph.policy,
  };
}

function deserializeConnection(raw: SerializedConnection): Connection {
  return {
    ...raw,
    label: raw.label ?? null,
    connectionType: raw.connectionType ?? null,
    color: raw.color ?? null,
    family: raw.family ?? null,
    type: raw.type ?? null,
    sourceVertexId: raw.sourceVertexId ?? null,
    targetVertexId: raw.targetVertexId ?? null,
    patchPanel: raw.patchPanel ? { ...raw.patchPanel } : undefined,
    isLoop: raw.isLoop || undefined,
  };
}

function deserializeDeviceVertex(raw: SerializedDeviceVertex): DeviceVertex {
  return {
    id: raw.id,
    deviceId: raw.deviceId,
    side: raw.side,
    x: raw.x,
    yTop: raw.yTop,
    yBottom: raw.yBottom,
  };
}

export function deserializeGraph(raw: SerializedGraph): GraphState {
  const graph: GraphState = {
    devices: (raw.devices ?? []).map((d) => ({ ...d, ports: normalizePorts(d.ports ?? []), crossPoints: Array.isArray(d.crossPoints) ? d.crossPoints : [] })),
    connections: (raw.connections ?? []).map(deserializeConnection),
    deviceVertices: (raw.deviceVertices ?? []).map(deserializeDeviceVertex),
    routes: raw.routes ?? [],
    routeStyle: raw.routeStyle,
    policy: raw.policy,
  };

  return withPortIds(graph);
}

export function serialize(state: GraphState) {
  return JSON.stringify(serializeGraph(state), null, 2);
}

export function downloadJson(filename: string, jsonText: string) {
  const blob = new Blob([jsonText], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function saveProject(state: GraphState, filename = "project.json") {
  downloadJson(filename, serialize(state));
}
