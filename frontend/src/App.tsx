// frontend/src/App.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
// flushSync removed for better canvas performance during device drag operations
import { Canvas } from "./components/Canvas";
import MasterCanvas from "./components/MasterCanvas";
import AddEquipmentModal from "./components/AddEquipmentModal";
import LoginScreen from "./components/LoginScreen";
import Chat from "./components/Chat";
import CollapsiblePanel from "./components/layout/CollapsiblePanel";
import PropertiesTab from "./components/PropertiesTab";
import RiverPortOverview from "./components/RiverPortOverview";
import {
  LuMousePointer,
  LuBoxSelect,
  LuCable,
  LuGitBranch,
  LuPlug,
  LuHand,
  LuLink2,
  LuMilestone,
  LuGrid,
  LuActivity,
  LuNetwork,
  LuPencil,
} from "react-icons/lu";
import { TbGridDots, TbCube, TbColorFilter } from "react-icons/tb";
import { useStore } from "./store/useStore";
import { SearchableSelect } from "./components/common/SearchableSelect";
import { LAYER_META, type LayerId, type CanvasLayerId } from "./state/editorSlice";

// 🔧 NEW: Project toolbar + tab-scoped session helpers
import ProjectToolbar from "./components/ProjectToolbar";

// Modals 
import NetboxImportModal from "./components/modals/NetboxImportModal";
import RegistrySiteModal from "./components/modals/RegistrySiteModal";
import RegistryLocationModal from "./components/modals/RegistryLocationModal";
import RegistryRackModal from "./components/modals/RegistryRackModal";
import RegistryManufacturerModal from "./components/modals/RegistryManufacturerModal";
import RegistryDeviceTypeModal from "./components/modals/RegistryDeviceTypeModal";
import RegistryRoleModal from "./components/modals/RegistryRoleModal";
import CreateDeviceModal from "./components/modals/CreateDeviceModal";
import BayManagerModal from "./components/modals/BayManagerModal";
import DeviceTypeManagerModal from "./components/modals/DeviceTypeManagerModal";
import NetboxExportCanvasModal from "./components/modals/NetboxExportCanvasModal";
import NetboxExportPortsModal from "./components/modals/NetboxExportPortsModal";
import NBPortModal from "./components/modals/NBPortModal";
import BulkPortModal from "./components/modals/BulkPortModal";
import BulkAssignSiteLocationModal from "./components/modals/BulkAssignSiteLocationModal";
import { getNextExportSessionKey } from "./components/modals/exportSessionKey";

import NetboxExportDeviceModal from "./components/NetboxExportDeviceModal";
import VertexConnectModal from "./components/modals/VertexConnectModal";
import { bulkRegisterCables, bulkDeleteCables, type BulkCableItem } from "./lib/cables";
import RiverConnectionsModal from "./components/modals/RiverConnectionsModal";
import CrossPointsModal from "./components/modals/CrossPointsModal";
import NetworkConfigModal from "./components/modals/NetworkConfigModal";
import HelpModal from "./components/modals/HelpModal";
import DummyDeviceModal, { SearchableCreatableSelect } from "./components/modals/DummyDeviceModal";
import PortCableBibleModal from "./components/modals/PortCableBibleModal";
import ExportCanvasPdfModal from "./components/modals/ExportCanvasPdfModal";
import DrawingToolbar, { type DrawingTool } from "./components/DrawingToolbar";
import {
  type DrawingsState,
  type DrawingObject,
  type ShapePresetType,
  type LineVariantType,
  DEFAULT_DRAWING_STATE,
  cloneDrawingsState,
  createRectangle,
  createTextBox,
  createArrow,
  createShape,
  createLine,
  addDrawingObject,
  removeDrawingObjects,
  updateDrawingObject,
  getDrawingsForLayer,
  serializeDrawings,
  deserializeDrawings,
  sendToBack,
  bringToFront,
  sendBackward,
  bringForward,
} from "./lib/drawing";

import {
  addDevice,
  cloneDeviceForCanvas,
  copySelectedDevices,
  pasteDevices,
  deleteSelectedDevices,
  saveProject,
  deserializeGraph,
  serializeGraph,
  normalizePorts,
  normalizeVisualPorts,
  withPortIds,
  type GraphState,
  type Device,
  type DeviceComment,
  type Port,
  type PortTag,
  type DeviceVertex,
  type VertexSide,
  createConnectionsFromVertexMapping,
  type MultiCanvasState,
  createInitialMultiCanvas,
  getGraphForCanvas,
  updateGraphForCanvas,
  type CanvasKind,
  cloneGraph,
  ensureDeviceInMaster,
  nextDeviceId,
  removeDeviceEverywhere,
  addExtraLayer,
  removeExtraLayer,
  isExtraLayerId,
  getBaseLayerId,
  type ExtraLayerInfo,
} from "./lib/editor";
import { getDeviceUiName } from "./lib/deviceDisplay";
import { normalizeHexColor } from "./lib/colors";
import {
  updateSotDevice,
  updateSotDeviceType,
  fetchSotDevice,
  fetchSotDevices,
  createSotDevice,
  createSotInterface,
  updateSotInterface,
  deleteSotInterface,
  createSotRearPort,
  updateSotRearPort,
  deleteSotRearPort,
  createSotFrontPort,
  updateSotFrontPort,
  deleteSotFrontPort,
  fetchSotInterfaces,
  fetchSotRearPorts,
  fetchSotFrontPorts,
  fetchSotChoices,
  fetchSotSites,
  fetchSotLocations,
  fetchSotManufacturers,
  fetchSotRoles,
  fetchSotDeviceTypes,
  createSotSite,
  createSotLocation,
  createSotManufacturer,
  createSotRole,
  createSotDeviceType,
  createSotInterfaceTemplate,
  createSotRearPortTemplate,
  createSotFrontPortTemplate,
  type SotDevice,
  type SotSite,
  type SotLocation,
  type SotManufacturer,
  type SotDeviceRole,
  type SotDeviceType,
  type SotCable,
  reresolveSotCables,
  fetchSotCables,
  deleteSotCable,
  createSotCable,
  fetchSotSnapshots,
  createSotSnapshot,
  type SotDeviceSnapshot,
} from "./lib/sotdb";
import { DEFAULT_ROUTE_STYLE, RouteAnchor, RoutePoint, RouteShape, RouteStyle } from "./lib/routes";
import { createEmptyRackLayout, type Rack, type RackLayoutState } from "./lib/racks";
import { portDirectionFromText } from "./lib/portDirection";

import {
  fetchNetboxDevicesBySite,
  fetchNetboxRacks,
  fetchNetboxDeviceWithPorts,
  fetchDevicePorts,
  fetchNetboxChoices,
  prepareNetboxDevice,
  createNetboxDeviceFromPayload,
  createInterfaces,
  createRearPorts,
  createFrontPorts,
  createNetboxCable,
  ensureNetboxSite,
  ensureNetboxLocation,
  ensureNetboxManufacturer,
  ensureNetboxDeviceType,
  ensureNetboxRole,
  fetchNetboxLocations,
  fetchMcpHealth,
  type NetboxDevice,
  type NetboxSite,
  type NetboxRole,
  type NetboxManufacturer,
  type NetboxDeviceType,
  type NetboxRack,
  type InterfaceInput,
  type RearPortInput,
  type FrontPortInput,
} from "./lib/api";
import { loadDeviceTypeExtrasMap, mergeExtras, type DeviceTypeExtras } from "./lib/deviceTypeRegistry";
import { getProject, getProjectDelta, sanitizeProjectStateForApi, type ProjectDelta, type EntityChange } from "./lib/projects";
import {
  operationQueue,
  queueDeviceMove,
  queueDeviceAdd,
  queueDeviceDelete,
  queueDeviceUpdate,
  queueConnectionAdd,
  queueConnectionDelete,
  queueDeviceVertexAdd,
  queueDeviceVertexMove,
  queueDeviceVertexDelete,
  queueRouteAdd,
  queueRouteDelete,
  type OperationConflict,
} from "./lib/operations";
import { wsClient, type WebSocketMessage, type RemoteOperation } from "./lib/websocket";
import { API_ROOT, AuthUser, authHeaders, loadAuthUser, setCurrentUser } from "./components/lib/auth";
import { getSessionProjectId, setSessionProjectId } from "./lib/projectSession";
import { viewportCssTransform } from "./lib/viewport";
import { safeJsonStringify } from "./lib/assertSerializable";
import { loadUiView, saveUiView } from "./lib/uiPersistence";
import { loadViewportState, saveViewportState, loadDefaultArea, saveDefaultArea, type DefaultArea, loadCanvasViewport, saveCanvasViewport } from "./state/uiPersistence";
import { NetboxRegistryProvider, useNetboxRegistry } from "./hooks/useNetboxRegistry";
import { loadLastProject, saveLastProject } from "./lib/lastProject";
import { useProjectPresence } from "./hooks/useProjectPresence";
import { cacheManager } from "./lib/cacheManager";
import {
  type DirtyState,
  createEmptyDirtyState,
  clearDirtyState,
  isDirtyStateEmpty,
  shouldUsePartialSync,
  snapshotDirtyState,
  clearSnapshotFromDirtyState,
  markDeviceDirty,
  markDeviceDeleted,
  markConnectionDirty,
  markConnectionDeleted,
  markVertexDirty,
  markVertexDeleted,
  markRackLayoutDirty,
  markCanvas3DDirty,
  markDrawingsDirty,
  markGraphsByCanvasDirty,
  markRouteDirty,
  markRouteDeleted,
  markRouteStyleDirty,
} from "./lib/dirtyTracking";

// Server mode hooks (Phase 3B)
import { useServerModeGraph } from "./hooks/useServerModeGraph";
import { useServerMode } from "./hooks/useServerMode";
import { getLastCommandTimestamp, hasPendingMoves, serverAddDevice, serverDeleteDevices } from "./lib/serverModeAdapter";

// 3D Canvas imports
import { ThreeCanvas } from "./components/ThreeCanvas";
import { Toolbar3D } from "./components/ThreeCanvas/Toolbar3D";
import { PropertiesPanel3D } from "./components/ThreeCanvas/PropertiesPanel3D";
import { Canvas3DState, ViewMode, MovementAxis, MineSurface, MinePlacement, createEmpty3DCanvas } from "./lib/canvas3d";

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

/** Local project storage key (legacy autosave for canvas content) */
const LS_KEY = "leonardo.graph.v1";

/* ===== Text tweaks persistence ===== */
const TWEAKS_LS_KEY = "leonardo.textTweaks.v1";
type TextTweaks = {
  portBasePx: number;
  portMinScale: number;
  portSensitivity: number;
  portMaxScale: number;
  portSelector: string;
  idBasePx: number;
  idMinScale: number;
  idSensitivity: number;
  idMaxScale: number;
  idOverlayThreshold: number;
  idOpacityFactor: number;
};

function loadTweaks(): TextTweaks | null {
  try {
    const raw = localStorage.getItem(TWEAKS_LS_KEY);
    return raw ? (JSON.parse(raw) as TextTweaks) : null;
  } catch {
    return null;
  }
} // ← this closing brace was missing

/* ===== small helpers ===== */
function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = (el.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable === true;
}
function extractId(obj: any): number | undefined {
  if (!obj) return undefined;
  const cands: any[] = [obj?.id, obj?.device?.id, obj?.data?.id, obj?.result?.id, obj?.pk];
  for (const c of cands) {
    const n = typeof c === "string" ? parseInt(c, 10) : c;
    if (Number.isFinite(n) && n > 0) return n as number;
  }
  return undefined;
}
function mkUid() {
  // @ts-ignore
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function normalizeLayerId(raw?: string | null): CanvasLayerId {
  const fallback: LayerId = "video";
  if (!raw) return fallback;
  const value = raw.toString().toLowerCase().trim();
  // Support extra-layer IDs like "video:2" — pass through if the base is valid
  if (isExtraLayerId(value)) {
    const base = getBaseLayerId(value);
    if (LAYER_META.some((m) => m.id === base)) return value;
  }
  const direct = LAYER_META.find((meta) => meta.id === (value as LayerId));
  if (direct) return direct.id;
  const labelMatch = LAYER_META.find((meta) => meta.label.toLowerCase() === value);
  if (labelMatch) return labelMatch.id;
  const condensed = value.replace(/[^a-z]/g, "");
  const condensedMatch = LAYER_META.find((meta) => meta.id === (condensed as LayerId));
  if (condensedMatch) return condensedMatch.id;
  if (condensed === "kvmip" || condensed === "kvm") return "ip";
  for (const meta of LAYER_META) {
    const label = meta.label.toLowerCase();
    if (value.includes(meta.id) || value.includes(label)) return meta.id;
  }
  return fallback;
}

function nbRoleToLocal(role?: string | null): "parent" | "child" | "neither" {
  if (role === "parent" || role === "child") return role;
  return "neither";
}

function normalizeGraphState(g: GraphState): GraphState {
  return {
    ...g,
    devices: g.devices || [],
    connections: g.connections || [],
    deviceVertices: g.deviceVertices ?? [],
  };
}
/** pick a nice t value so a new anchor doesn't stack on others of the same segment */
function nextEvenT(existing: RouteAnchor[], segIndex: number) {
  const arr = (existing || [])
    .filter(a => a.segIndex === segIndex)
    .map(a => a.t)
    .sort((a, b) => a - b);
  if (arr.length === 0) return 0.5;
  let bestT = 0.5, bestGap = 0;
  let prev = 0;
  for (const tt of [...arr, 1]) {
    const mid = (prev + tt) / 2;
    const gap = tt - prev;
    if (gap > bestGap) { bestGap = gap; bestT = mid; }
    prev = tt;
  }
  // keep a little margin so dots don't overlap segment corners
  return Math.max(0.02, Math.min(0.98, bestT));
}

/* =========================================================
   App
========================================================= */
type AppProps = {
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
  initialProjectId: string | null;
  currentProjectId: string | null;
  setCurrentProjectId: (id: string | null) => void;
};

function LeonardoApp({
  user,
  setUser,
  initialProjectId,
  currentProjectId,
  setCurrentProjectId,
}: AppProps) {
  const { isServer: isServerMode } = useServerMode();
  const [projectStorage, setProjectStorage] = useState<"remote" | "local">("remote");
  const [currentProjectVersion, setCurrentProjectVersion] = useState<number | null>(null);
  // Ref to track current version in WebSocket closures (avoids stale closure issue)
  // IMPORTANT: updated synchronously alongside state to prevent race conditions
  // where state_sync from self arrives before the useEffect runs.
  const projectVersionRef = useRef<number | null>(currentProjectVersion);
  const setCurrentProjectVersionSync = useCallback((v: number | null) => {
    projectVersionRef.current = v;
    setCurrentProjectVersion(v);
  }, []);
  const [isDirty, setIsDirty] = useState(false);
  const [presentUsers, setPresentUsers] = useState<string[]>([]);
  // Remote cursor positions for collaborative editing (userId -> {x, y, lastSeen})
  const [remoteCursors, setRemoteCursors] = useState<Map<string, { x: number; y: number; lastSeen: number }>>(new Map());
  // Extra layers whose ports should be visible on each canvas (keyed by canvas layer id)
  // Persisted in localStorage so visibility survives canvas switches, saves, and reloads.
  const [extraVisibleLayersByCanvas, setExtraVisibleLayersByCanvas] = useState<Record<string, string[]>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem("leonardo-extraVisibleLayers");
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return {};
  });
  const [graphs, setGraphsRaw] = useState<MultiCanvasState>(() => createInitialMultiCanvas());
  const graphsRef = useRef(graphs);
  // Synchronous wrapper: update the ref immediately so that WebSocket handlers
  // (state_sync merge, updateGraph diff detection) always see the latest state.
  // Without this, graphsRef.current lags behind by one render cycle because
  // useEffect is deferred, causing merge-protection logic to use stale data
  // and devices to snap back to old positions.
  const setGraphs = useCallback((next: MultiCanvasState | ((prev: MultiCanvasState) => MultiCanvasState)) => {
    if (typeof next === "function") {
      setGraphsRaw((prev) => {
        const resolved = next(prev);
        graphsRef.current = resolved;
        return resolved;
      });
    } else {
      graphsRef.current = next;
      setGraphsRaw(next);
    }
  }, []);
  const autosaveInFlightRef = useRef(false);
  // Counter to force the auto-save effect to re-run when dirty state remains
  // after an in-flight save completes.  Changing a ref alone doesn't trigger
  // a re-render, so we use this state counter as an effect dependency.
  const [autosaveRetrigger, setAutosaveRetrigger] = useState(0);
  const lastAutosaveErrorRef = useRef(0);
  const currentProjectRef = useRef<any>(null);
  // Prevent concurrent sync requests - only one sync should happen at a time
  const syncInProgressRef = useRef(false);
  // Track dirty entities for partial sync (reduces payload from ~900KB to ~1-5KB)
  const dirtyStateRef = useRef<DirtyState>(createEmptyDirtyState());
  // Track entities recently updated by transient operations from other users.
  // When state_sync arrives, these entities keep their local (transient) position
  // to prevent snap-back from a stale state_sync that was in-flight during the drag.
  //
  // Position-aware protection: we record the project version, the transient
  // position, and a timestamp.  Protection expires when ALL of:
  //   1. The remote version > recorded + 1 (server saw a save after the move)
  //   2. The remote state's device position MATCHES the local position
  //      (confirming the save propagated correctly)
  // Fallback: after 10 seconds, protection always expires (prevents permanent lock).
  const recentTransientRef = useRef<
    Map<string, {
      id: string;
      canvas: string;
      entityType: "device" | "vertex";
      version: number;
      timestamp: number;
    }>
  >(new Map());
  const [rackLayout, setRackLayout] = useState<RackLayoutState>(() => createEmptyRackLayout());
  const rackLayoutRef = useRef<RackLayoutState>(rackLayout);
  useEffect(() => { rackLayoutRef.current = rackLayout; }, [rackLayout]);
  const [canvasBgColor, setCanvasBgColor] = useState<string>("#080810");
  const canvasBgColorRef = useRef<string>(canvasBgColor);
  useEffect(() => { canvasBgColorRef.current = canvasBgColor; }, [canvasBgColor]);
  const [canvas3D, setCanvas3D] = useState<Canvas3DState>(() => createEmpty3DCanvas());
  const canvas3DRef = useRef<Canvas3DState>(canvas3D);
  useEffect(() => { canvas3DRef.current = canvas3D; }, [canvas3D]);
  const [viewMode3D, setViewMode3D] = useState<ViewMode>('perspective');
  const [movementAxis3D, setMovementAxis3D] = useState<MovementAxis>('free');
  const [mineSurface3D, setMineSurface3D] = useState<MineSurface>('floor');
  const [minePlacement3D, setMinePlacement3D] = useState<MinePlacement>('inside');
  const [focusedRack, setFocusedRack] = useState<{ rackId: string | null; deviceId: string | null }>({
    rackId: null,
    deviceId: null,
  });
  const initialRackLoadRef = useRef(false);
  const [canvasKind, setCanvasKind] = useState<CanvasKind>(() => {
    // Restore canvas kind from localStorage synchronously to avoid a flash
    // of the Video (layer) canvas when the user refreshes (F5) while on Master.
    if (initialProjectId) {
      const persisted = loadUiView(initialProjectId);
      if (persisted) return persisted.canvasKind;
    }
    return "layer";
  });
  const canvasKindRef = useRef(canvasKind);
  useEffect(() => { canvasKindRef.current = canvasKind; }, [canvasKind]);
  const [bwMode, setBwMode] = useState(false); // Black & white filter mode
  const activeLayer = useStore((s) => s.ui.activeLayer);
  const setActiveLayer = useStore((s) => s.setActiveLayer);
  const normalizedActiveLayer = useMemo(() => normalizeLayerId(activeLayer), [activeLayer]);
  const activeLayerRef = useRef(normalizedActiveLayer);
  useEffect(() => {
    activeLayerRef.current = normalizedActiveLayer;
  }, [normalizedActiveLayer]);
  useEffect(() => {
    if (normalizedActiveLayer !== activeLayer) {
      setActiveLayer(normalizedActiveLayer);
    }
  }, [activeLayer, normalizedActiveLayer, setActiveLayer]);

  // Derived: the extra visible layers for the CURRENT canvas
  const extraVisibleLayers = useMemo(() => {
    const arr = extraVisibleLayersByCanvas[normalizedActiveLayer] ?? [];
    return new Set<CanvasLayerId>(arr as CanvasLayerId[]);
  }, [extraVisibleLayersByCanvas, normalizedActiveLayer]);
  // Helper to update extra visible layers for a specific canvas (defaults to current)
  const setExtraVisibleLayers = useCallback((updater: Set<CanvasLayerId> | ((prev: Set<CanvasLayerId>) => Set<CanvasLayerId>), canvasKey?: string) => {
    const key = canvasKey ?? normalizedActiveLayer;
    setExtraVisibleLayersByCanvas((prev) => {
      const currentSet = new Set<CanvasLayerId>((prev[key] ?? []) as CanvasLayerId[]);
      const next = typeof updater === "function" ? updater(currentSet) : updater;
      const nextArr = Array.from(next);
      const updated = { ...prev, [key]: nextArr };
      try { window.localStorage.setItem("leonardo-extraVisibleLayers", JSON.stringify(updated)); } catch { /* ignore */ }
      return updated;
    });
  }, [normalizedActiveLayer]);

  // Track dirty state for complex fields (rackLayout, canvas3D)
  // Skip initial mount to avoid marking everything dirty on load
  const isInitialMountRef = useRef(true);
  useEffect(() => {
    if (isInitialMountRef.current) return;
    markRackLayoutDirty(dirtyStateRef.current);
  }, [rackLayout]);
  useEffect(() => {
    if (isInitialMountRef.current) return;
    markCanvas3DDirty(dirtyStateRef.current);
  }, [canvas3D]);
  // Mark initial mount complete after first render cycle
  useEffect(() => {
    // Delay to ensure all initial state is set
    const timer = setTimeout(() => {
      isInitialMountRef.current = false;
    }, 100);
    return () => clearTimeout(timer);
  }, []);
  const setCanvasView = useCallback(
    (nextCanvasKind: CanvasKind, nextLayer: CanvasLayerId | string) => {
      const normalizedLayer = normalizeLayerId(nextLayer);

      // Save current canvas viewport before switching (read from refs to avoid TDZ)
      const currentCanvasKey = canvasKindRef.current === "master" ? "master" : activeLayerRef.current;
      saveCanvasViewport(currentCanvasKey, { zoom: zoomRef.current, pan: panRef.current });

      setCanvasKind(nextCanvasKind);
      setActiveLayer(normalizedLayer);

      // Restore viewport for the target canvas
      const nextCanvasKey = nextCanvasKind === "master" ? "master" : normalizedLayer;
      const savedVp = loadCanvasViewport(nextCanvasKey);
      if (savedVp) {
        setZoom(savedVp.zoom);
        setPan(savedVp.pan);
        saveViewportState(savedVp);
      } else {
        // No saved viewport — auto-fit to content
        const targetGraph = nextCanvasKind === "master"
          ? graphsRef.current.master
          : graphsRef.current.layers[normalizedLayer];
        const devices = targetGraph?.devices ?? [];
        if (devices.length > 0) {
          // Calculate bounding box of all devices
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const d of devices) {
            const dx = typeof d.x === "number" && isFinite(d.x) ? d.x : 0;
            const dy = typeof d.y === "number" && isFinite(d.y) ? d.y : 0;
            const dw = d.w ?? 160;
            const dh = d.h ?? 128;
            minX = Math.min(minX, dx);
            minY = Math.min(minY, dy);
            maxX = Math.max(maxX, dx + dw);
            maxY = Math.max(maxY, dy + dh);
          }
          // We don't know the exact canvas dimensions here, so use a
          // reasonable default (the viewport will be refined once the
          // canvas component mounts and the user can hit "Fit to View").
          const estW = window.innerWidth * 0.6;
          const estH = window.innerHeight * 0.8;
          const pad = 80;
          const contentW = maxX - minX || 1;
          const contentH = maxY - minY || 1;
          const fitZoom = Math.min(1, Math.min(
            (estW - pad * 2) / contentW,
            (estH - pad * 2) / contentH,
          ));
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const fitPan = {
            x: estW / 2 - cx * fitZoom,
            y: estH / 2 - cy * fitZoom,
          };
          setZoom(fitZoom);
          setPan(fitPan);
          saveViewportState({ zoom: fitZoom, pan: fitPan });
        } else {
          // Empty canvas — reset to default viewport
          setZoom(1);
          setPan({ x: 0, y: 0 });
          saveViewportState({ zoom: 1, pan: { x: 0, y: 0 } });
        }
      }

      // No longer clear extra visible layers on switch — they are persisted per-canvas
      if (currentProjectId) {
        saveUiView(currentProjectId, {
          canvasKind: nextCanvasKind,
          activeLayer: normalizedLayer,
        });
      }
    },
    [currentProjectId, setActiveLayer]
  );

  useEffect(() => {
    if (!initialProjectId) return;
    let cancelled = false;

    async function restoreLastProject() {
      try {
        const proj = await getProject(initialProjectId!);
        if (!cancelled) applyLoadedProject(proj, proj.name || "Imported Project");
      } catch (e) {
        console.warn("Failed to restore last project", e);
        saveLastProject(null);
      }
    }

    restoreLastProject();
    return () => {
      cancelled = true;
    };
  }, [initialProjectId]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedVertexIds, setSelectedVertexIds] = useState<Set<string>>(new Set());
  const [focusedPorts, setFocusedPorts] = useState<string[]>([]);
  const [mcpOnline, setMcpOnline] = useState(false);
  const primarySelectedDeviceId = selectedIds.size ? Array.from(selectedIds)[0] : null;
  const [connectionsModal, setConnectionsModal] = useState<
    { vertexId: string; side: VertexSide } | null
  >(null);

  // Debug logging removed - was causing excessive console spam during state_sync

  const currentGraph = getGraphForCanvas(graphs, canvasKind, normalizedActiveLayer);
  const activeCanvasKey = canvasKind === "master" ? "master" : normalizedActiveLayer;
  // Keep this alias near the top so hooks that depend on `graph` don't hit a TDZ when evaluating deps.
  const graph = currentGraph;
  const projectDevices = useMemo(() => {
    const map = new Map<string, Device>();
    const addDevices = (devices?: Device[]) => {
      (devices ?? []).forEach((device) => {
        if (!device?.id) return;
        if (!map.has(device.id)) map.set(device.id, device);
      });
    };

    addDevices(graphs.master.devices ?? []);
    Object.values(graphs.layers ?? {}).forEach((layer) => addDevices(layer.devices ?? []));

    if (rackLayout?.racks?.length) {
      const byNetboxId = new Map<number, Device>();
      map.forEach((device) => {
        const nbIdRaw = (device as any)?.netboxDeviceId ?? (device as any)?.netbox?.id;
        const nbId = typeof nbIdRaw === "number" ? nbIdRaw : Number(nbIdRaw);
        if (Number.isFinite(nbId)) {
          byNetboxId.set(nbId, device);
        }
      });

      rackLayout.racks.forEach((rack) => {
        rack.devices?.forEach((slot) => {
          if (map.has(slot.deviceId)) return;
          const nbIdRaw = slot.netboxDeviceId;
          const nbId = typeof nbIdRaw === "number" ? nbIdRaw : Number(nbIdRaw);
          if (Number.isFinite(nbId)) {
            const fallback = byNetboxId.get(nbId);
            if (fallback) map.set(fallback.id, fallback);
          }
        });
      });
    }

    return Array.from(map.values());
  }, [graphs, rackLayout]);
  const selectedDeviceUiName = useMemo(() => {
    if (!primarySelectedDeviceId) return "";
    const selectedDevice = graph.devices.find((d) => d.id === primarySelectedDeviceId);
    return getDeviceUiName(selectedDevice);
  }, [graph.devices, primarySelectedDeviceId]);

  useEffect(() => {
    setDraftDeviceName(selectedDeviceUiName);
    setDeviceNameEdited(false);
    setIsEditingDeviceName(false);
  }, [primarySelectedDeviceId, selectedDeviceUiName]);
  const handleRackLayoutChange = useCallback(
    (updater: React.SetStateAction<RackLayoutState>) => {
      setIsDirty(true);
      let resolvedNext: RackLayoutState | undefined;
      setRackLayout((prev) => {
        const next =
          typeof updater === "function" ? (updater as (prev: RackLayoutState) => RackLayoutState)(prev) : updater;
        resolvedNext = next;
        return next;
      });
      // Phase 4B: In server mode, send rack layout update to the server
      if (resolvedNext !== undefined) {
        const modeFromSession = sessionStorage.getItem("leonardo_mode");
        if (modeFromSession === "server") {
          import("./lib/serverModeAdapter").then(({ serverUpdateRackLayout }) => {
            serverUpdateRackLayout(resolvedNext!);
          });
        }
      }
    },
    []
  );

  const handleOpenMasterCanvas = useCallback(() => {
    setCanvasView("master", activeLayerRef.current ?? activeLayer);
  }, [activeLayer, setCanvasView]);

  const handleOpen3DCanvas = useCallback(() => {
    setCanvasKind("3d");
  }, []);

  const handleBack2DFromCanvas = useCallback(() => {
    setCanvasKind("layer");
  }, []);

  const handleRackFocusConsumed = useCallback(() => {
    setFocusedRack({ rackId: null, deviceId: null });
  }, []);
  const handleLayerSelect = useCallback(
    (layerId: CanvasLayerId) => {
      setCanvasView("layer", layerId);
    },
    [setCanvasView]
  );

  /** Add a new extra layer of the given base type and switch to it. */
  const handleAddExtraLayer = useCallback(
    (baseType: LayerId) => {
      let newId = "";
      updateGraphsWithHistory((prev) => {
        const result = addExtraLayer(prev, baseType);
        newId = result.newLayerId;
        return result.mc;
      });
      // Switch to the new layer after creation
      if (newId) {
        setCanvasView("layer", newId);
      }
    },
    [setCanvasView],
  );

  /** Remove an extra layer. Switches to the base layer of that type. */
  const handleRemoveExtraLayer = useCallback(
    (layerId: string) => {
      if (!isExtraLayerId(layerId)) return;
      const baseType = getBaseLayerId(layerId);
      updateGraphsWithHistory((prev) => removeExtraLayer(prev, layerId));
      // Switch to the base layer of the same type
      setCanvasView("layer", baseType);
    },
    [setCanvasView],
  );

  function buildNetboxSnapshot(sourceDevice: Device): Device["netbox"] {
    const base = sourceDevice.netbox ? { ...sourceDevice.netbox } : {};

    const clone = (obj: any) => (obj ? { ...obj } : undefined);
    const snapshot: Device["netbox"] = {
      site: clone(base.site),
      role: clone(base.role),
      manufacturer: clone(base.manufacturer) ?? (sourceDevice.manufacturer ? { name: sourceDevice.manufacturer } : undefined),
      deviceType:
        clone(base.deviceType) ??
        (sourceDevice.deviceTypeId || sourceDevice.model || sourceDevice.type
          ? {
              id: sourceDevice.deviceTypeId ?? undefined,
              name: sourceDevice.model ?? undefined,
              model: sourceDevice.model ?? sourceDevice.type ?? undefined,
              slug: typeof sourceDevice.type === "string" ? sourceDevice.type : undefined,
            }
          : undefined),
      siteSlug: base.siteSlug,
      siteId: base.siteId,
      locationId: base.locationId,
      manufacturerId: base.manufacturerId,
      deviceTypeId: base.deviceTypeId,
      deviceRoleId: base.deviceRoleId,
      rack: undefined,
      rackId: undefined,
      rackName: undefined,
      position: undefined,
      placement: null,
      face: null,
    };

    const rackMatch = rackLayout.racks.find((r) => r.devices.some((d) => d.deviceId === sourceDevice.id));
    const rackDevice = rackMatch?.devices.find((d) => d.deviceId === sourceDevice.id) ?? null;
    if (rackMatch && rackDevice) {
      const placement = {
        rackId: rackMatch.netboxRackId ?? rackMatch.id,
        rackName: rackMatch.name,
        face: rackDevice.face,
        uStart: rackDevice.uStart,
        uEnd: rackDevice.uStart + (rackDevice.height ?? 1) - 1,
      };

      snapshot.rack = { id: placement.rackId, name: placement.rackName };
      snapshot.rackId = placement.rackId;
      snapshot.rackName = placement.rackName;
      snapshot.position = placement;
      snapshot.placement = placement;
      snapshot.face = placement.face as any;
      snapshot.site =
        snapshot.site ??
        (rackMatch.netboxSiteId || rackMatch.site
          ? { id: rackMatch.netboxSiteId ?? rackMatch.site ?? undefined, name: rackMatch.site ?? undefined, slug: rackMatch.site ?? undefined }
          : undefined);
    }

    const hasData = Object.values(snapshot).some((v) => v !== undefined && v !== null);
    return hasData ? snapshot : undefined;
  }

  const syncNetboxPlacementFromRackLayout = useCallback(
    (mc: MultiCanvasState, _layout: RackLayoutState): MultiCanvasState => {
      const syncGraph = (graph: GraphState): GraphState => {
        let changed = false;
        const devices = graph.devices.map((device) => {
          const nextNetbox = buildNetboxSnapshot(device);
          const prevNetbox = device.netbox;
          const prevSerialized = safeJsonStringify(prevNetbox ?? null, "netbox.prev");
          const nextSerialized = safeJsonStringify(nextNetbox ?? null, "netbox.next");
          const identical = prevSerialized === nextSerialized;
          if (identical) return device;
          changed = true;
          return { ...device, netbox: nextNetbox } as Device;
        });
        return changed ? { ...graph, devices } : graph;
      };

      let changed = false;
      const nextMaster = syncGraph(mc.master);
      if (nextMaster !== mc.master) changed = true;
      const nextLayersEntries = Object.entries(mc.layers).map(([layerId, graph]) => {
        const synced = syncGraph(graph);
        if (synced !== graph) changed = true;
        return [layerId, synced];
      });
      const nextLayers = Object.fromEntries(nextLayersEntries) as MultiCanvasState["layers"];

      return changed ? { ...mc, master: nextMaster, layers: nextLayers } : mc;
    },
    [buildNetboxSnapshot],
  );

  // --- ROUTES ---
  const [routes, setRoutes] = useState<RouteShape[]>([]);

  // Route drawing style (applies to saved + draft for now)
  const [routeStyle, setRouteStyle] = useState<RouteStyle>(DEFAULT_ROUTE_STYLE);

  const isLeftPanelCollapsed = useStore((state) => state.isLeftPanelCollapsed);
  const isRightPanelCollapsed = useStore((state) => state.isRightPanelCollapsed);
  const aiExpanded = useStore((state) => state.ui.aiExpanded);
  const hideVertexLines = useStore((state) => state.ui.hideVertexLines);
  const hideVertexStems = useStore((state) => state.ui.hideVertexStems);
  const setLeftPanelCollapsed = useStore((state) => state.setLeftPanelCollapsed);
  const setRightPanelCollapsed = useStore((state) => state.setRightPanelCollapsed);
  const setAiExpanded = useStore((state) => state.setAiExpanded);
  const setHideVertexLines = useStore((state) => state.setHideVertexLines);
  const setHideVertexStems = useStore((state) => state.setHideVertexStems);

  useEffect(() => {
    function onLayerShortcut(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;

      const match = LAYER_META.find((meta) => meta.key === e.key);
      if (!match || canvasKind === "master") return;

      e.preventDefault();
      handleLayerSelect(match.id);
    }

    window.addEventListener("keydown", onLayerShortcut);
    return () => window.removeEventListener("keydown", onLayerShortcut);
  }, [canvasKind, handleLayerSelect]);

  const cloneMultiCanvasState = useCallback(
    (state: MultiCanvasState): MultiCanvasState => ({
      master: cloneGraph(state.master),
      layers: Object.fromEntries(
        Object.entries(state.layers).map(([key, g]) => [key, cloneGraph(g as GraphState)])
      ) as MultiCanvasState["layers"],
    }),
    []
  );


  function addDefaultRoute() {
    // simple V -> H -> V “river”
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    // rough initial placement; we’ll improve later to center on current view
    const centerX = 400;
    const topY = 120;
    const rightX = 900;
    const botY = 600;
    const pts: RoutePoint[] = [
      { x: centerX, y: topY },  // vertical A
      { x: rightX, y: topY },  // horizontal
      { x: rightX, y: botY },  // vertical B
    ];
    updateRoutes((r) => [...r, { id, points: pts }]);
  }

  const [showRightPanel, setShowRightPanel] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [abortCanvasToken, setAbortCanvasToken] = useState(0);
  const [mode, setMode] = useState<Mode>("selectAll");
  // …other state…
  const [projectName, setProjectName] = useState<string | null>(null);
  const rightTab = useStore((state) => state.ui.rightSidebarTab);
  const setRightTab = useStore((state) => state.setRightSidebarTab);
  const netboxActivated = useStore((s) => s.ui.netboxActivated);
  const [showNetboxRegistry, setShowNetboxRegistry] = useState(false);
  const [showNetboxFields, setShowNetboxFields] = useState(false);
  // Detachable Control tab sections: sections promoted to standalone tabs
  const [pinnedSections, setPinnedSections] = useState<string[]>([]);
  const [activePinnedSection, setActivePinnedSection] = useState<string | null>(null);
  // Collapsible control-tab windows – tracks which sections are collapsed
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const toggleSectionCollapse = (key: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };
  const [draftDeviceName, setDraftDeviceName] = useState("");
  const [isEditingDeviceName, setIsEditingDeviceName] = useState(false);
  const [deviceNameEdited, setDeviceNameEdited] = useState(false);
  const [syncingWithDb, setSyncingWithDb] = useState(false);
  const [syncResult, setSyncResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [registeringToDb, setRegisteringToDb] = useState(false);
  const [registerResult, setRegisterResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [snapshotResult, setSnapshotResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [showLoadSnapshot, setShowLoadSnapshot] = useState(false);
  const [availableSnapshots, setAvailableSnapshots] = useState<SotDeviceSnapshot[]>([]);

  // "Edit in database" modal state for Control tab

  const [zoom, setZoom] = useState(() => {
    const vp = loadViewportState();
    return vp?.zoom ?? 1;
  });
  const [pan, setPan] = useState<{ x: number; y: number }>(() => {
    const vp = loadViewportState();
    return vp?.pan ?? { x: 0, y: 0 };
  });
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => { panRef.current = pan; }, [pan]);

  const [defaultArea, setDefaultArea] = useState<DefaultArea | null>(() => loadDefaultArea());

  const lastNonPanTool = useRef<Mode>("selectAll");
  const previousToolBeforePan = useRef<Mode | null>(null);
  const spacePanActive = useRef(false);

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  /** NEW: currently selected route anchor (for the right panel) */
  const [crossUi, setCrossUi] = useState<
    Record<string, { srcSeg: number; srcAnchor: string; dstSeg: number; dstAnchor: string }>
  >({});
  const [selectedAnchor, setSelectedAnchor] = useState<
    { routeId: string; anchorId: string } | null
  >(null);

  // NetBox dropdown caches for the Control tab
  const [nbSites, setNbSites] = useState<NetboxSite[]>([]);
  const [nbRoles, setNbRoles] = useState<NetboxRole[]>([]);
  const [nbManufacturers, setNbManufacturers] = useState<NetboxManufacturer[]>([]);
  const [nbTypes, setNbTypes] = useState<NetboxDeviceType[]>([]);
  // Refs for fallback values in refresh callbacks — avoids including state in useCallback deps
  // which would cause identity changes and re-trigger the Control tab loading useEffect.
  const nbSitesRef = useRef(nbSites);
  nbSitesRef.current = nbSites;
  const nbRolesRef = useRef(nbRoles);
  nbRolesRef.current = nbRoles;
  const nbManufacturersRef = useRef(nbManufacturers);
  nbManufacturersRef.current = nbManufacturers;
  const nbTypesRef = useRef(nbTypes);
  nbTypesRef.current = nbTypes;
  const [nbRacksBySite, setNbRacksBySite] = useState<Record<string, NetboxRack[]>>({});
  type NetboxSelection = { siteSlug: string | null; locationId: string | null };
  const [netboxSelection, setNetboxSelection] = useState<NetboxSelection>({
    siteSlug: null,
    locationId: null,
  });
  const {
    sites: registrySites,
    roles: registryRoles,
    manufacturers: registryManufacturers,
    deviceTypes: registryDeviceTypes,
    refreshAll: refreshRegistryAll,
    reloadSites: reloadRegistrySites,
    reloadRoles: reloadRegistryRoles,
    reloadManufacturers: reloadRegistryManufacturers,
    reloadDeviceTypes: reloadRegistryDeviceTypes,
    reloadRacks: reloadRegistryRacks,
  } = useNetboxRegistry();
  const [nbLoaded, setNbLoaded] = useState(false);
  const [deviceTypeExtras, setDeviceTypeExtras] = useState<Record<string, DeviceTypeExtras>>(() =>
    loadDeviceTypeExtrasMap(currentProjectId)
  );
  const lastRegistryProjectId = useRef<string | null>(null);
  useEffect(() => {
    if (!currentProjectId) {
      lastRegistryProjectId.current = null;
      return;
    }
    if (lastRegistryProjectId.current === currentProjectId) return;
    lastRegistryProjectId.current = currentProjectId;
    void refreshRegistryAll({ force: true });
  }, [currentProjectId, refreshRegistryAll]);

  useEffect(() => {
    setDeviceTypeExtras(loadDeviceTypeExtrasMap(currentProjectId));
  }, [currentProjectId]);

  // -- Control tab NetBox lists --
  const updateNetboxSelection = useCallback(
    (next: Partial<NetboxSelection>) => {
      setNetboxSelection((prev) => {
        const merged = {
          siteSlug: next.siteSlug === undefined ? prev.siteSlug : next.siteSlug,
          locationId: next.locationId === undefined ? prev.locationId : next.locationId,
        };
        return prev.siteSlug === merged.siteSlug && prev.locationId === merged.locationId ? prev : merged;
      });
    },
    [],
  );
  const handleNetboxSelectionChange = useCallback(
    (selection: NetboxSelection) => {
      updateNetboxSelection({
        siteSlug: selection.siteSlug ?? null,
        locationId: selection.locationId ?? null,
      });
    },
    [updateNetboxSelection],
  );

  const [nbSitesList, setNbSitesList] = useState<NetboxSite[]>([]);
  const [nbRolesList, setNbRolesList] = useState<NetboxRole[]>([]);
  const [nbMfgsList, setNbMfgsList] = useState<NetboxManufacturer[]>([]);
  const [nbTypesList, setNbTypesList] = useState<NetboxDeviceType[]>([]);

  const refreshNbSites = useCallback(async (force = false) => {
    const previous = nbSitesRef.current;
    try {
      const sites = await reloadRegistrySites({ force });
      if (sites) {
        setNbSites(sites);
        setNbSitesList(sites);
      }
      return sites ?? previous;
    } catch (err) {
      console.warn("[NetBox] control sites refresh failed", err);
      return previous;
    }
  }, [reloadRegistrySites]);

  const refreshNbRoles = useCallback(async (force = false) => {
    const previous = nbRolesRef.current;
    try {
      const roles = await reloadRegistryRoles({ force });
      if (roles) {
        setNbRoles(roles);
        setNbRolesList(roles);
      }
      return roles ?? previous;
    } catch (err) {
      console.warn("[NetBox] control roles refresh failed", err);
      return previous;
    }
  }, [reloadRegistryRoles]);

  const refreshNbManufacturers = useCallback(async (force = false) => {
    const previous = nbManufacturersRef.current;
    try {
      const mfgs = await reloadRegistryManufacturers({ force });
      if (mfgs) {
        setNbManufacturers(mfgs);
        setNbMfgsList(mfgs);
      }
      return mfgs ?? previous;
    } catch (err) {
      console.warn("[NetBox] control manufacturers refresh failed", err);
      return previous;
    }
  }, [reloadRegistryManufacturers]);

  const refreshNbTypes = useCallback(async (force = false) => {
    const previous = nbTypesRef.current as NetboxDeviceType[];
    try {
      const extras = loadDeviceTypeExtrasMap(currentProjectId);
      setDeviceTypeExtras(extras);
      const types = await reloadRegistryDeviceTypes({ force });
      const merged = mergeExtras(types || [], extras);
      setNbTypes(merged as NetboxDeviceType[]);
      setNbTypesList(merged as NetboxDeviceType[]);
      return (merged as NetboxDeviceType[]) ?? previous;
    } catch (err) {
      console.warn("[NetBox] control device types refresh failed", err);
      return previous;
    }
  }, [currentProjectId, reloadRegistryDeviceTypes]);

  // Sync NetBox registry data into control tab local state - only when activated
  useEffect(() => {
    if (!netboxActivated) return;
    if (registrySites?.length) {
      setNbSites(registrySites);
      setNbSitesList(registrySites);
    }
  }, [netboxActivated, registrySites]);

  useEffect(() => {
    if (!netboxActivated) return;
    if (registryRoles?.length) {
      setNbRoles(registryRoles);
      setNbRolesList(registryRoles);
    }
  }, [netboxActivated, registryRoles]);

  useEffect(() => {
    if (!netboxActivated) return;
    if (registryManufacturers?.length) {
      setNbManufacturers(registryManufacturers);
      setNbMfgsList(registryManufacturers);
    }
  }, [netboxActivated, registryManufacturers]);

  useEffect(() => {
    if (!netboxActivated) return;
    if (registryDeviceTypes?.length) {
      setDeviceTypeExtras(loadDeviceTypeExtrasMap(currentProjectId));
      setNbTypes(registryDeviceTypes as NetboxDeviceType[]);
      setNbTypesList(registryDeviceTypes as NetboxDeviceType[]);
    }
  }, [netboxActivated, currentProjectId, registryDeviceTypes]);

  const refreshNbRacks = useCallback(async (siteSlug: string) => {
    if (!siteSlug) return [] as NetboxRack[];
    const previous = nbRacksBySite[siteSlug] ?? [];
    try {
      const racks = await reloadRegistryRacks({ site: siteSlug });
      if (racks) {
        setNbRacksBySite((prev) => ({ ...prev, [siteSlug]: racks }));
      }
      return racks ?? previous;
    } catch (err) {
      console.warn("[NetBox] control racks refresh failed", err);
      return previous;
    }
  }, [nbRacksBySite, reloadRegistryRacks]);

  const [clipboard, setClipboard] = useState<Device[]>([]);
  const [portClipboard, setPortClipboard] = useState<Port[]>([]);
  const commentClipboardRef = useRef<DeviceComment | null>(null);
  // Combined history type for undo/redo (includes drawings)
  type HistoryItem = { graphs: MultiCanvasState; drawings: DrawingsState };
  const undoStack = useRef<HistoryItem[]>([]);
  const redoStack = useRef<HistoryItem[]>([]);
  const historyLocked = useRef(false);
  const pendingHistory = useRef<HistoryItem | null>(null);
  // Cache of SoT DB cables deleted from canvas, keyed by label, for undo restoration
  const deletedSotCablesCache = useRef<Map<string, SotCable>>(new Map());
  // Pending undo/redo sync: stores the before/after state so a useEffect can
  // broadcast the diff to collaborators with current (non-stale) function refs.
  const pendingUndoRedoSync = useRef<{ before: MultiCanvasState; after: MultiCanvasState } | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [dummyDeviceOpen, setDummyDeviceOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportSessionKey, setExportSessionKey] = useState(0);
  const [exportDeviceOpen, setExportDeviceOpen] = useState(false);
  const [exportPortsOpen, setExportPortsOpen] = useState(false);
  const [vertexConnectOpen, setVertexConnectOpen] = useState(false);
  const [crossPointsModalOpen, setCrossPointsModalOpen] = useState(false);
  const [networkConfigModalOpen, setNetworkConfigModalOpen] = useState(false);
  const [videoFlowHighlight, setVideoFlowHighlight] = useState<{ deviceId: string; portId: string } | null>(null);
  const [patchPanelOpen, setPatchPanelOpen] = useState(false);
  const [selectedCableIds, setSelectedCableIds] = useState<Set<string>>(new Set());
  const [pointerCableIds, setPointerCableIds] = useState<Set<string>>(new Set());
  const [selectedPortIds, setSelectedPortIds] = useState<Set<string>>(new Set());
  const [portDragIdx, setPortDragIdx] = useState<number | null>(null);
  const [expandedControlCards, setExpandedControlCards] = useState<Set<string>>(new Set());
  const [controlSotChildren, setControlSotChildren] = useState<SotDevice[]>([]);
  // Bay unified: which module section is selected within a bay device (null = whole device)
  const [selectedBaySectionIdx, setSelectedBaySectionIdx] = useState<number | null>(null);

  // SoT-DB reference data for Control tab searchable fields
  const [ctrlSotSites, setCtrlSotSites] = useState<SotSite[]>([]);
  const [ctrlSotLocations, setCtrlSotLocations] = useState<SotLocation[]>([]);
  const [ctrlSotManufacturers, setCtrlSotManufacturers] = useState<SotManufacturer[]>([]);
  const [ctrlSotRoles, setCtrlSotRoles] = useState<SotDeviceRole[]>([]);
  const [ctrlSotDeviceTypes, setCtrlSotDeviceTypes] = useState<SotDeviceType[]>([]);
  const [ctrlSotLoaded, setCtrlSotLoaded] = useState(false);
  const [ctrlSelSite, setCtrlSelSite] = useState("");
  const [ctrlSelLocation, setCtrlSelLocation] = useState("");
  const [ctrlSelManufacturer, setCtrlSelManufacturer] = useState("");
  const [ctrlSelRole, setCtrlSelRole] = useState("");
  const [ctrlSelDeviceType, setCtrlSelDeviceType] = useState("");

  // Designated patch panel device (selected via Cross Points tab "Set as Patch Panel" button)
  const [designatedPatchPanelDeviceId, setDesignatedPatchPanelDeviceId] = useState<number | null>(null);

  useEffect(() => {
    if (mode !== "patchPanel") {
      setPatchPanelOpen(false);
      return;
    }
    if (selectedCableIds.size === 0) {
      setPatchPanelOpen(false);
      return;
    }
    setPatchPanelOpen(true);
  }, [mode, selectedCableIds]);

  // bulk assign modal
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  // NetBox Registry modals
  const [registrySiteOpen, setRegistrySiteOpen] = useState(false);
  const [registryLocationOpen, setRegistryLocationOpen] = useState(false);
  const [registryRackOpen, setRegistryRackOpen] = useState(false);
  const [registryMfgOpen, setRegistryMfgOpen] = useState(false);
  const [registryTypeOpen, setRegistryTypeOpen] = useState(false);
  const [registryTypeManagerOpen, setRegistryTypeManagerOpen] = useState(false);
  const [registryRoleOpen, setRegistryRoleOpen] = useState(false);
  const [registryDeviceOpen, setRegistryDeviceOpen] = useState(false);
  const [bayManagerOpen, setBayManagerOpen] = useState(false);

  // Help modal
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [bibleModalOpen, setBibleModalOpen] = useState(false);
  const [exportPdfOpen, setExportPdfOpen] = useState(false);

  // Drawing mode state
  const [drawingMode, setDrawingMode] = useState(false);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>("select");
  const [drawingColor, setDrawingColor] = useState("#3b82f6");
  const [drawings, setDrawings] = useState<DrawingsState>(DEFAULT_DRAWING_STATE);
  const [selectedDrawingIds, setSelectedDrawingIds] = useState<Set<string>>(new Set());
  const [activeShape, setActiveShape] = useState<ShapePresetType>("circle");
  const [activeLineVariant, setActiveLineVariant] = useState<LineVariantType>("arrow");
  const drawingsRef = useRef<DrawingsState>(drawings);
  useEffect(() => { drawingsRef.current = drawings; }, [drawings]);
  // Track drawings dirty state for partial sync
  useEffect(() => {
    if (isInitialMountRef.current) return;
    markDrawingsDirty(dirtyStateRef.current);
  }, [drawings]);

  // NB port modal
  const [portModalOpen, setPortModalOpen] = useState(false);
  const [bulkPortModalOpen, setBulkPortModalOpen] = useState(false);
  const [portKind, setPortKind] = useState<"interface" | "rear" | "front" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power">("interface");
  const [nbChoices, setNbChoices] = useState<{
    interface_types: { value: string; label: string }[];
    rear_port_types: { value: string; label: string }[];
    front_port_types: { value: string; label: string }[];
  }>({ interface_types: [], front_port_types: [], rear_port_types: [] });

  /* === UI-tweakable text parameters (with persistence) === */
  // Ports (UI)
  const [portBasePx, setPortBasePx] = useState<number>(12);
  const [portMinScale, setPortMinScale] = useState<number>(1);
  const [portSensitivity, setPortSensitivity] = useState<number>(0.9);
  const [portMaxScale, setPortMaxScale] = useState<number>(2.25);
  const [portSelector, setPortSelector] = useState<string>(
    '.port-label, .port-name, [data-role="port-label"], [data-port-label="true"], svg text.port-label, svg [data-port-label="true"]'
  );

  // Device ID overlay
  const [idBasePx, setIdBasePx] = useState<number>(12);
  const [idMinScale, setIdMinScale] = useState<number>(1);
  const [idSensitivity, setIdSensitivity] = useState<number>(0.9);
  const [idMaxScale, setIdMaxScale] = useState<number>(2.25);
  const [idOverlayThreshold, setIdOverlayThreshold] = useState<number>(0.95);
  const [idOpacityFactor, setIdOpacityFactor] = useState<number>(2);

  // --- Cable control state (Control tab) ---
  const [cablePrefix, setCablePrefix] = useState<string>("DV, IP, SYS, MGMT, USB, PWR, CON, AUX, SER, AA, HDMI, DP, VGA, DVI, LC, SC, ST, FC, MPO, RJ45");
  const [cableSeed, setCableSeed] = useState<string>("");

  useEffect(() => {
    if (selectedCableIds.size === 0) {
      setPatchPanelOpen(false);
    }
  }, [selectedCableIds]);



  // persist selection for any legacy helpers
  useEffect(() => {
    (window as any)._leonardoSelectedIds = new Set(selectedIds);
  }, [selectedIds]);

  // load graph from localStorage
  useEffect(() => {
    try {
      const txt = localStorage.getItem(LS_KEY);
      if (txt) updateGraph(deserializeGraph(JSON.parse(txt)), { skipHistory: true });
    } catch { }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // load saved text tweaks on mount
  useEffect(() => {
    const t = loadTweaks();
    if (!t) return;
    setPortBasePx(t.portBasePx);
    setPortMinScale(t.portMinScale);
    setPortSensitivity(t.portSensitivity);
    setPortMaxScale(t.portMaxScale);
    setPortSelector(t.portSelector || portSelector);
    setIdBasePx(t.idBasePx);
    setIdMinScale(t.idMinScale);
    setIdSensitivity(t.idSensitivity);
    setIdMaxScale(t.idMaxScale);
    setIdOverlayThreshold(t.idOverlayThreshold);
    setIdOpacityFactor(t.idOpacityFactor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Check MCP health once to drive the status indicator
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const health = await fetchMcpHealth();
        if (!alive) return;
        setMcpOnline(Boolean(health?.ok));
      } catch {
        if (alive) setMcpOnline(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("leonardo.routes.v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) updateRoutes(parsed, { skipHistory: true });
      }
      const rawStyle = localStorage.getItem("leonardo.routeStyle.v1");
      if (rawStyle) {
        const st = JSON.parse(rawStyle);
        if (st && typeof st.width === "number" && typeof st.color === "string") {
          updateRouteStyle(st, { skipHistory: true });
        }
      }
    } catch (e) {
      console.warn("Failed to restore routes from localStorage:", e);
    }
    // no deps: run once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("leonardo.routes.v1", JSON.stringify(routes));
    } catch { }
  }, [routes]);

  useEffect(() => {
    try {
      localStorage.setItem("leonardo.routeStyle.v1", JSON.stringify(routeStyle));
    } catch { }
  }, [routeStyle]);

  // Persist drawings to localStorage (project-scoped to prevent cross-project contamination)
  useEffect(() => {
    try {
      const key = currentProjectId
        ? `leonardo.drawings.v1.${currentProjectId}`
        : "leonardo.drawings.v1";
      localStorage.setItem(key, serializeDrawings(drawings));
    } catch { }
  }, [drawings, currentProjectId]);

  // Load drawings from localStorage on mount (project-scoped with global fallback)
  useEffect(() => {
    try {
      const projectKey = initialProjectId ? `leonardo.drawings.v1.${initialProjectId}` : null;
      const raw = (projectKey && localStorage.getItem(projectKey)) || localStorage.getItem("leonardo.drawings.v1");
      if (raw) {
        const parsed = deserializeDrawings(raw);
        setDrawings(parsed);
      }
    } catch { }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isAnyModalOpen =
    addOpen ||
    importOpen ||
    isExportOpen ||
    exportDeviceOpen ||
    exportPortsOpen ||
    vertexConnectOpen ||
    crossPointsModalOpen ||
    networkConfigModalOpen ||
    bulkAssignOpen ||
    registrySiteOpen ||
    registryLocationOpen ||
    registryRackOpen ||
    registryMfgOpen ||
    registryTypeOpen ||
    registryTypeManagerOpen ||
    registryRoleOpen ||
    portModalOpen ||
    bulkPortModalOpen ||
    Boolean(connectionsModal);

  // autosave graph
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(LS_KEY, safeJsonStringify(graph, "graph.autosave"));
      } catch { }
    }, 250);
    return () => clearTimeout(id);
  }, [graph]);

  // Flush pending dirty state to the server on page close/refresh.
  // This prevents data loss (e.g. rack layout) when Docker rebuilds cause
  // a page reload before the debounced auto-save has fired.
  useEffect(() => {
    const handleBeforeUnload = () => {
      // Always save drawings to project-scoped localStorage as a safety net.
      // The keepalive fetch may silently fail for large payloads (>64KB limit),
      // so localStorage provides a fallback recovery mechanism for drawings.
      try {
        const pid = currentProjectRef.current?.id;
        const key = pid ? `leonardo.drawings.v1.${pid}` : "leonardo.drawings.v1";
        localStorage.setItem(key, serializeDrawings(drawingsRef.current));
      } catch { /* ignore quota errors */ }

      const projectId = currentProjectRef.current?.id;
      if (!projectId) return;

      const dirty = dirtyStateRef.current;
      if (isDirtyStateEmpty(dirty)) return;

      // Build the payload synchronously (we're about to unload).
      // Use keepalive so the request completes after the page closes.
      try {
        const payload = buildProjectStatePayload();
        fetch(`${API_ROOT}/projects/${projectId}`, {
          method: "PATCH",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ state: payload }),
          keepalive: true,
        });
        console.debug("[BeforeUnload] Flushed pending state via keepalive fetch");
      } catch (e) {
        console.warn("[BeforeUnload] Failed to flush state:", e);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // DISABLED: HTTP presence polling removed - WebSocket handles presence via user_joined/user_left events
  // This eliminates HTTP requests every 30 seconds, reducing network traffic significantly
  const presencePollingEnabled = false; // Was: Boolean(currentProjectId && user && projectStorage === "remote" && !isAnyModalOpen)

  const updateProjectRemote = useCallback(
    async (
      projectId: string,
      patch: Partial<{ name: string; state: any }>,
    ) => {
      const sanitizedPatch =
        patch && typeof patch === "object" && "state" in patch
          ? { ...patch, state: sanitizeProjectStateForApi((patch as any).state) }
          : patch;

      const res = await fetch(`${API_ROOT}/projects/${projectId}`, {
        method: "PATCH",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: safeJsonStringify(sanitizedPatch, "projects.updateProject"),
      });

      let bodyText = "";
      try {
        bodyText = await res.text();
      } catch (err) {
        console.warn("Failed reading updateProject response", err);
      }

      let parsedBody: any = null;
      if (bodyText) {
        try {
          parsedBody = JSON.parse(bodyText);
        } catch {
          parsedBody = bodyText;
        }
      }

      if (!res.ok) {
        const error: any = new Error(`updateProject failed: ${res.status}`);
        error.status = res.status;
        error.body = parsedBody ?? bodyText;
        throw error;
      }

      return parsedBody as any;
    },
    [],
  );

  useEffect(() => {
    // In server mode, the server persists state — no client auto-save
    const modeFromSession = sessionStorage.getItem("leonardo_mode");
    if (modeFromSession === "server") return;

    if (!currentProjectId) return;
    if (!isDirty) return;
    if (isEditingDeviceName) return;
    if (autosaveInFlightRef.current) return;

    // Guard: skip save if dirty state is actually empty (can happen when
    // isDirty was set by a side-effect like rackLayout sync after receiving
    // a remote state_sync, but no actual entities were changed).
    if (isDirtyStateEmpty(dirtyStateRef.current)) {
      setIsDirty(false);
      return;
    }

    // Reduced cooldown for faster real-time sync (was 2000ms)
    const cooldownMs = 500;
    const now = Date.now();
    const delay = Math.max(200, cooldownMs - (now - lastAutosaveErrorRef.current));

    const timeout = window.setTimeout(async () => {
      // Snapshot which dirty items we're about to save.  Any new changes
      // that arrive while the request is in-flight will NOT be in this
      // snapshot and will be preserved for the next save cycle.
      const dirty = dirtyStateRef.current;
      const snapshot = snapshotDirtyState(dirty);

      try {
        autosaveInFlightRef.current = true;

        // Try partial sync first (reduces ~900KB → ~1-5KB for typical saves).
        // The snapshot ensures changes made during the in-flight request
        // are preserved and not cleared when the save completes.
        const partialResult = buildPartialStatePayload();
        let payload: Record<string, any>;
        let syncMode: string;

        // Record device positions at save time so we can detect changes
        // during the in-flight save and re-dirty those entities.
        const sentDevicePositions = new Map<string, { x: number; y: number }>();

        if (partialResult) {
          payload = { partialState: partialResult.partialState };
          syncMode = "partial";
          // Track sent positions for re-dirty check
          const sentDevices = partialResult.partialState?.devices;
          if (Array.isArray(sentDevices)) {
            for (const d of sentDevices) {
              if (d.id != null) sentDevicePositions.set(d.id, { x: d.x ?? 0, y: d.y ?? 0 });
            }
          }
          console.debug(
            `[Sync] Partial auto-save: ${dirty.dirtyDeviceIds.size} devices, ` +
            `${dirty.dirtyConnectionIds.size} connections, ` +
            `${dirty.deletedDeviceIds.size} deleted devices`
          );
        } else {
          // Fall back to full state (graphsByCanvas changed or too many entities)
          payload = { state: buildProjectStatePayload() };
          syncMode = "full";
          console.debug(`[Sync] Full auto-save (partial sync not applicable)`);
        }

        const updated = await updateProjectRemote(currentProjectId, payload as any);
        console.debug(`[Sync] Auto-save complete (${syncMode}), new version: ${updated?.version}`);

        // Only clear the items that were included in this save.
        // Any new dirty items added during the in-flight save are preserved.
        clearSnapshotFromDirtyState(dirty, snapshot);

        // Re-dirty devices whose position changed DURING the in-flight save.
        // The snapshot mechanism clears entities by ID, but can't distinguish
        // between "dirty before save" and "re-dirtied during save" (Set.add
        // is idempotent).  Compare the positions we sent with the current
        // graphsRef.current to detect any drift.
        if (sentDevicePositions.size > 0) {
          const currentDevices = graphsRef.current.master.devices;
          for (const [id, sentPos] of sentDevicePositions) {
            const current = currentDevices.find((d) => d.id === id);
            if (current && ((current.x ?? 0) !== sentPos.x || (current.y ?? 0) !== sentPos.y)) {
              markDeviceDirty(dirty, id);
            }
          }
        }

        setCurrentProjectVersionSync(updated?.version ?? null);

        // Only set isDirty to false if there are no remaining dirty items.
        // If the user made changes during the in-flight save, those changes
        // are still in the dirty state and need another save cycle.
        if (isDirtyStateEmpty(dirty)) {
          setIsDirty(false);
        }
        lastAutosaveErrorRef.current = 0;
      } catch (e) {
        lastAutosaveErrorRef.current = Date.now();
        const status = (e as any)?.status ?? null;
        if (status === 422) {
          console.warn("Auto-save updateProject 422 response:", (e as any)?.body ?? e);
        }
        console.warn("Auto-save updateProject failed:", e);
      } finally {
        autosaveInFlightRef.current = false;
        // If dirty state remains (e.g., entity re-dirtied during in-flight
        // save or new changes arrived), force the auto-save effect to re-run.
        // Changing a ref doesn't trigger re-render, so we bump this counter
        // which is in the effect's dependency array.
        if (!isDirtyStateEmpty(dirtyStateRef.current)) {
          setAutosaveRetrigger((c) => c + 1);
        }
      }
    }, delay);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [
    graphs,
    rackLayout,
    routes,
    routeStyle,
    currentProjectId,
    isDirty,
    projectName,
    updateProjectRemote,
    isEditingDeviceName,
    autosaveRetrigger,
  ]);

  const syncProjectFromServer = useCallback(
    async (shouldContinue: () => boolean = () => true) => {
      if (document.visibilityState !== "visible") return;
      if (!currentProjectId) return;

      // Prevent concurrent sync requests - only one at a time
      if (syncInProgressRef.current) {
        console.debug("[Sync] Sync already in progress, skipping duplicate request");
        return;
      }
      syncInProgressRef.current = true;

      try {
      function applyIncomingState(state: any) {
        const nextGraphs = buildGraphsFromState(state);
        const nextRackLayout = buildRackLayoutFromState(state);

        setRackLayout(nextRackLayout);
        if (!initialRackLoadRef.current) {
          const persistedView = currentProjectId ? loadUiView(currentProjectId) : null;
          const inferredCanvasKind =
            persistedView?.canvasKind ?? (nextRackLayout.racks.length > 0 ? "master" : "layer");
          const inferredActiveLayer = normalizeLayerId(
            persistedView?.activeLayer ?? activeLayerRef.current ?? "video"
          );

          setCanvasView(inferredCanvasKind, inferredActiveLayer);
          initialRackLoadRef.current = true;
        }
        applyGraphsState(nextGraphs, { source: "remote" });
      }

      // Try delta sync first for efficiency (~85% network reduction)
      const currentVer = currentProjectVersion ?? 0;
      if (currentVer > 0) {
        try {
          const delta = await getProjectDelta(currentProjectId, currentVer);
          if (!shouldContinue()) return;

          // null means client is up to date (204 response)
          if (!delta) {
            return;
          }

          // Server sent full state (client too far behind)
          if (delta.fullState) {
            setCurrentProjectVersionSync(delta.version);
            applyIncomingState(delta.fullState);
            setIsDirty(false);
            return;
          }

          // Apply delta changes
          if (delta.changes) {
            applyDeltaChanges(delta.changes);
            setCurrentProjectVersionSync(delta.version);
            setIsDirty(false);
            return;
          }

          // Delta has version but no changes - just update version
          setCurrentProjectVersionSync(delta.version);
          return;
        } catch (e: any) {
          // Delta sync failed - fall back to full fetch
          console.warn("Delta sync failed, falling back to full fetch:", e);
        }
      }

      // Full fetch fallback (initial load or delta sync failed)
      try {
        const proj = await getProject(currentProjectId);
        if (!shouldContinue()) return;
        const prev = projectVersionRef.current;
        const incomingVersion = proj.version ?? prev ?? 1;
        if (prev == null) {
          if (shouldContinue()) applyIncomingState(proj.state);
          setIsDirty(false);
          setCurrentProjectVersionSync(incomingVersion);
        } else if (incomingVersion > prev) {
          if (shouldContinue()) {
            applyIncomingState(proj.state);
            setIsDirty(false);
          }
          setCurrentProjectVersionSync(incomingVersion);
        }
      } catch (e: any) {
        console.warn("poll getProject failed:", e);
        if (!shouldContinue()) return;
        const message = e?.message || "";
        if (message.includes("404") || message.includes("Not Found")) {
          // Stop polling a project that no longer exists
          setCurrentProjectId(null);
          setSessionProjectId(null);
          setIsDirty(false);
        }
      }
      } finally {
        // Always reset the sync flag when done
        syncInProgressRef.current = false;
      }
    },
    [currentProjectId, currentProjectVersion, setCanvasView],
  );

  const refreshProjectFromServer = useCallback(() => {
    void syncProjectFromServer();
  }, [syncProjectFromServer]);

  useProjectPresence({
    projectId: currentProjectId,
    enabled: presencePollingEnabled,
    intervalMs: 30000,
    onPresence: setPresentUsers,
  });

  // ---- Phase 2: Operation Queue Configuration ----
  // Configure the operation queue with optimized settings for fast sync
  // - 150ms debounce for sub-second sync (down from 500ms)
  // - 100ms move throttle per target for smooth dragging
  // - Immediate flush for critical ops (delete, add)
  useEffect(() => {
    operationQueue.configure({
      debounceMs: 150, // Fast sync: 150ms debounce (was 500ms)
      maxQueueSize: 100,
      retryDelayMs: 500, // Reduced from 2000ms - auto-save will handle fallback
      maxRetries: 1, // Reduced from 3 - fail fast, auto-save handles fallback
      moveThrottleMs: 100, // Throttle moves per target (max 10/sec per device)
      onConflict: (conflicts: OperationConflict[]) => {
        // Log conflicts and mark dirty for auto-save fallback
        console.warn("[OT] Operation conflicts detected:", conflicts.length);
        setIsDirty(true); // Trigger auto-save as fallback
      },
      onError: (error: Error) => {
        // Operation queue failed - trigger auto-save as fallback
        console.error("[OT] Operation queue failed, falling back to auto-save:", error.message);
        setIsDirty(true); // This triggers the auto-save mechanism
      },
      onFlush: (result) => {
        // Update the local version after successful flush
        if (result.newVersion > (currentProjectVersion ?? 0)) {
          setCurrentProjectVersionSync(result.newVersion);
        }
        console.debug(
          `[OT] Flushed operations: ${result.appliedOps.length} applied, ${result.conflicts.length} conflicts, new version: ${result.newVersion}`
        );
      },
    });
  }, [currentProjectId, currentProjectVersion]);

  // Initialize operation queue when project or version changes
  // DISABLED: OT operation queue causes conflicts and requires 'operations' table
  // Using simpler state_sync + auto-save instead for real-time collaboration
  useEffect(() => {
    // Always keep operation queue disabled - use state_sync for real-time sync
    operationQueue.setEnabled(false);
    if (currentProjectId && currentProjectVersion !== null) {
      console.debug(
        `[Sync] Using state_sync for project ${currentProjectId} (OT queue disabled)`
      );
    }
  }, [currentProjectId, currentProjectVersion]);

  useEffect(() => {
    // Reset the flag when switching projects so initial rack layout sets the canvas
    initialRackLoadRef.current = false;
  }, [currentProjectId]);

  // ---- Phase 3: WebSocket Real-Time Sync ----
  // Connect to WebSocket for real-time updates when project and user are available
  useEffect(() => {
    if (!currentProjectId || !user || projectStorage !== "remote") {
      wsClient.disconnect();
      return;
    }

    // Connect to the project's WebSocket
    wsClient.connect(currentProjectId, user.id);

    // Subscribe to WebSocket messages
    const unsubscribe = wsClient.subscribe(async (message: WebSocketMessage) => {
      switch (message.type) {
        case "connected":
          console.log(`[WebSocket] Connected to project ${message.projectId}`);
          // The server sends the list of users already connected to the
          // project.  Without this, we would only learn about users who
          // connect AFTER us (via user_joined), leading to asymmetric
          // presence where we don't see users who connected before us.
          if (Array.isArray(message.connectedUsers)) {
            setPresentUsers(message.connectedUsers);
          }
          break;

        case "operation": {
          // Apply remote operation to local state
          const op = message.operation;
          // Use ref to get current version (avoids stale closure in WebSocket callback)
          const localVersion = projectVersionRef.current ?? 0;
          const remoteVersion = message.newVersion;
          // Transient operations (serverSeq=0) are non-persisted real-time
          // broadcasts; skip version tracking to avoid stale version issues.
          const isTransient = op.serverSeq === 0;

          console.debug(`[WebSocket] Received remote operation: ${op.opType} on ${op.targetId} (canvas: ${op.canvas || "master"}, transient: ${isTransient}, local version: ${localVersion}, remote version: ${remoteVersion})`);

          // Only update version for persisted (non-transient) operations
          if (!isTransient && remoteVersion > localVersion) {
            setCurrentProjectVersionSync(remoteVersion);
            operationQueue.updateVersion(remoteVersion);
          }

          // Track transient operations so state_sync doesn't overwrite them.
          // Store the current project version and timestamp.  Protection
          // expires when the remote state's version is high enough AND the
          // remote device position matches the local one (confirming the
          // save propagated correctly), or after a 10-second fallback.
          if (isTransient && op.targetId) {
            const entityType = op.opType === "deviceVertex.move" ? "vertex" : "device";
            const canvasKey = op.canvas || "master";
            const transientKey = `${entityType}:${canvasKey}:${op.targetId}`;
            recentTransientRef.current.set(transientKey, {
              id: op.targetId,
              canvas: canvasKey,
              entityType,
              version: projectVersionRef.current ?? 0,
              timestamp: Date.now(),
            });
          }

          // Apply the operation to local state
          // Let React 18+ batch state updates naturally for better performance
          // during device drag operations (avoids forced synchronous DOM updates)
          applyRemoteOperationToState(op);
          break;
        }

        case "state_sync": {
          // Cross-tab sync: another user saved the project, apply the full state
          const remoteState = message.state;
          const remoteVersion = message.newVersion;
          const remoteUserId = message.userId;
          // Use ref to get current version (avoids stale closure in WebSocket callback)
          const localVersion = projectVersionRef.current ?? 0;
          const isFromSameUser = remoteUserId === user?.id;

          // Diagnostic: log remote device positions
          {
            const incomingDevices: any[] =
              remoteState?.graphsByCanvas?.master?.devices ??
              remoteState?.devices ?? [];
            const incomingPositions = incomingDevices.slice(0, 12).map(
              (d: any) => `${String(d.id ?? "").slice(-6)}:(${Math.round(d.x ?? 0)},${Math.round(d.y ?? 0)})`
            ).join(", ");
            const localDevices = graphsRef.current.master.devices;
            const localPositions = localDevices.slice(0, 12).map(
              (d) => `${d.id?.slice(-6)}:(${Math.round(d.x ?? 0)},${Math.round(d.y ?? 0)})`
            ).join(", ");
            console.debug(
              `[WebSocket] Received state_sync from ${remoteUserId} (v${localVersion}→${remoteVersion}, self=${isFromSameUser})\n` +
              `  Remote devices: [${incomingPositions}]\n` +
              `  Local devices:  [${localPositions}]`
            );
          }

          // For state_sync from OTHER users: always apply (collaboration sync)
          // For state_sync from SAME user: only apply if version is newer (cross-tab sync)
          if (isFromSameUser && remoteVersion <= localVersion) {
            console.debug(`[WebSocket] Skipping state_sync from self: local version ${localVersion} >= remote ${remoteVersion}`);
            break;
          }

          // If we have an auto-save in-flight from THIS tab and the state_sync
          // is from the same user, it's our own save echoing back.  Applying it
          // would overwrite any local changes made while the save was in-flight
          // and clear the dirty tracking, causing those changes to be lost.
          // Just update the version so subsequent saves use the correct base.
          if (isFromSameUser && autosaveInFlightRef.current) {
            console.debug(`[WebSocket] Skipping state_sync from self (autosave in-flight), updating version ${localVersion} → ${remoteVersion}`);
            setCurrentProjectVersionSync(remoteVersion);
            operationQueue.updateVersion(remoteVersion);
            break;
          }

          // Always apply state_sync from other users for real-time collaboration
          if (!isFromSameUser) {
            console.log(`[WebSocket] Applying state_sync from other user ${remoteUserId} (version ${remoteVersion})`);
          }

          // Clear pending operations before applying full state to prevent conflicts
          operationQueue.clear();

          // Invalidate SoT-DB caches so next load picks up any remote changes
          cacheManager.invalidateByPattern("sotdb:");

          const dirty = dirtyStateRef.current;
          const hasLocalDirtyChanges = !isFromSameUser && !isDirtyStateEmpty(dirty);

          // Position-aware transient protection for devices/vertices on the
          // exact canvas where the transient move happened. Protection is released when:
          //   1. Remote position matches local (save propagated correctly), OR
          //   2. Version > recorded + 2 (fallback for missing entities), OR
          //   3. 15-second hard timeout (prevents indefinite lock)
          //
          const transientProtectionByCanvas = new Map<string, {
            deviceIds: Set<string>;
            vertexIds: Set<string>;
          }>();
          const getTransientBucket = (canvas: string) => {
            if (!transientProtectionByCanvas.has(canvas)) {
              transientProtectionByCanvas.set(canvas, {
                deviceIds: new Set<string>(),
                vertexIds: new Set<string>(),
              });
            }
            return transientProtectionByCanvas.get(canvas)!;
          };
          const getRemoteGraphForCanvas = (state: any, canvas: string) => {
            if (canvas === "master") {
              return state?.graphsByCanvas?.master ?? {
                devices: state?.devices ?? [],
                deviceVertices: state?.deviceVertices ?? [],
              };
            }
            return state?.graphsByCanvas?.layers?.[canvas] ?? null;
          };
          const getLocalGraphForCanvas = (state: MultiCanvasState, canvas: string) => {
            return canvas === "master" ? state.master : state.layers?.[canvas as keyof typeof state.layers] ?? null;
          };

          for (const [key, info] of recentTransientRef.current) {
            const versionExpired = remoteVersion > info.version + 1;
            const timeExpired = Date.now() - info.timestamp > 15_000; // 15-second hard timeout

            if (timeExpired) {
              recentTransientRef.current.delete(key);
              continue;
            }

            const remoteGraph = getRemoteGraphForCanvas(remoteState, info.canvas);
            const localGraph = getLocalGraphForCanvas(graphsRef.current, info.canvas);
            const remoteDevice = info.entityType === "device"
              ? (remoteGraph?.devices ?? []).find((d: any) => d?.id === info.id)
              : undefined;
            const localDevice = info.entityType === "device"
              ? (localGraph?.devices ?? []).find((d: any) => d?.id === info.id)
              : undefined;
            const remoteVertex = info.entityType === "vertex"
              ? (remoteGraph?.deviceVertices ?? []).find((v: any) => v?.id === info.id)
              : undefined;
            const localVertex = info.entityType === "vertex"
              ? (localGraph?.deviceVertices ?? []).find((v: any) => v?.id === info.id)
              : undefined;

            const isDevice = info.entityType === "device";
            const isVertex = info.entityType === "vertex";
            const entityExists = isDevice
              ? !!(remoteDevice || localDevice)
              : !!(remoteVertex || localVertex);

            if (!entityExists) {
              // Entity doesn't exist anywhere on this canvas, clean up
              recentTransientRef.current.delete(key);
              continue;
            }

            if (versionExpired) {
              // Version says remote should include the saved position.
              // Double-check by comparing remote vs local positions.
              let positionsMatch = false;

              if (isDevice && remoteDevice && localDevice) {
                positionsMatch =
                  (remoteDevice.x ?? 0) === (localDevice.x ?? 0) &&
                  (remoteDevice.y ?? 0) === (localDevice.y ?? 0);
              } else if (isVertex && remoteVertex && localVertex) {
                positionsMatch =
                  (remoteVertex.x ?? 0) === (localVertex.x ?? 0) &&
                  (remoteVertex.yTop ?? remoteVertex.y ?? 0) === (localVertex.yTop ?? localVertex.y ?? 0);
              }

              if (positionsMatch) {
                // Remote and local agree → save propagated correctly, drop protection
                recentTransientRef.current.delete(key);
              } else {
                // Remote and local DISAGREE → server state is stale, keep protection
                const entityType = isDevice ? "Device" : "Vertex";
                const r = isDevice ? remoteDevice : remoteVertex;
                const l = isDevice ? localDevice : localVertex;
                console.warn(
                  `[SnapBack Guard] ${entityType} ${info.id.slice(-8)}@${info.canvas}: remote (${r?.x},${r?.y ?? (r as any)?.yTop}) != local (${l?.x},${l?.y ?? (l as any)?.yTop}) at v${remoteVersion} (recorded v${info.version}). Keeping protection.`
                );
                const bucket = getTransientBucket(info.canvas);
                if (isDevice) bucket.deviceIds.add(info.id);
                if (isVertex) bucket.vertexIds.add(info.id);
              }
            } else {
              // Version not yet expired → keep protection
              const bucket = getTransientBucket(info.canvas);
              if (isDevice) bucket.deviceIds.add(info.id);
              if (isVertex) bucket.vertexIds.add(info.id);
            }
          }
          const recentTransientCount = Array.from(transientProtectionByCanvas.values()).reduce(
            (sum, bucket) => sum + bucket.deviceIds.size + bucket.vertexIds.size,
            0,
          );
          const hasRecentTransient = !isFromSameUser && recentTransientCount > 0;
          const needsMerge = hasLocalDirtyChanges || hasRecentTransient;

          // Apply the remote state - let React batch naturally for better perf
          {
            const remoteGraphs = buildGraphsFromState(remoteState);

            if (needsMerge) {
              // Build a synthetic dirty state that includes both actual dirty
              // IDs and recently-transient-updated IDs, so the merge function
              // preserves both.
              const mergeProtect: DirtyState = hasLocalDirtyChanges
                ? dirty
                : createEmptyDirtyState();
              const merged = mergeRemoteGraphsPreservingLocal(
                remoteGraphs,
                graphsRef.current,
                mergeProtect,
                transientProtectionByCanvas,
              );
              applyGraphsState(merged, { source: "remote", preserveDirty: hasLocalDirtyChanges });
              console.debug(`[WebSocket] Merged remote state preserving dirty=${hasLocalDirtyChanges}, transient=${recentTransientCount}`);
            } else {
              // No local changes and no recent transient ops - apply remote state directly
              applyGraphsState(remoteGraphs, { source: "remote" });
            }

            // Apply rack layout
            const nextRackLayout = buildRackLayoutFromState(remoteState);
            setRackLayout(nextRackLayout);

            // Apply 3D canvas state if present
            if (remoteState?.canvas3D) {
              setCanvas3D(remoteState.canvas3D);
            }

            // Apply drawings if present
            if (remoteState?.drawings) {
              setDrawings(remoteState.drawings);
            }

            // Update version
            setCurrentProjectVersionSync(remoteVersion);
            operationQueue.updateVersion(remoteVersion);

            // Only clear dirty state if there are no local changes pending
            if (!hasLocalDirtyChanges) {
              setIsDirty(false);
              clearDirtyState(dirty);
            }
            // If hasLocalDirtyChanges: keep isDirty=true so auto-save fires
          }

          // Diagnostic: log applied state summary
          console.debug(
            `[WebSocket] Applied state_sync from ${remoteUserId?.slice(0,8)} v${remoteVersion}. ` +
            `Mode: ${needsMerge ? "merge" : "direct"}, protected: ${recentTransientCount}.`
          );
          break;
        }

        case "user_joined":
          console.log(`[WebSocket] User ${message.userId} joined the project`);
          // Update presence list directly from WebSocket event (no HTTP polling needed)
          setPresentUsers((prev: string[]) => {
            if (prev.includes(message.userId)) return prev;
            return [...prev, message.userId];
          });
          break;

        case "user_left":
          console.log(`[WebSocket] User ${message.userId} left the project`);
          // Update presence list directly from WebSocket event (no HTTP polling needed)
          setPresentUsers((prev: string[]) => prev.filter((id: string) => id !== message.userId));
          // Remove their cursor
          setRemoteCursors((prev) => {
            const next = new Map(prev);
            next.delete(message.userId);
            return next;
          });
          break;

        case "cursor":
          // Handle remote cursor position updates - show on canvas
          // Skip our own cursor to prevent duplication (can happen with
          // multi-instance Redis relay or stale connections after restart)
          if (message.userId === user?.id) break;
          setRemoteCursors((prev) => {
            const next = new Map(prev);
            next.set(message.userId, {
              x: message.position.x,
              y: message.position.y,
              lastSeen: Date.now(),
            });
            return next;
          });
          break;

        case "pong":
          // Heartbeat response - connection is healthy
          break;

        case "error":
          // Server-side validation error (e.g., invalid user, no access)
          console.error(`[WebSocket] Server error: ${message.message} (code: ${message.code})`);
          // The connection will be closed by the server after sending this error
          break;

        case "command_result": {
          // Forward to CommandBus for promise resolution
          const { commandBus } = await import("./lib/commandBus");
          commandBus.handleResult(message);
          break;
        }

        case "server_state_update": {
          // Server-authoritative: another client's command was applied
          // (Legacy Phase 2 message — kept for backwards compatibility)
          console.log(
            `[ServerMode] State update from ${message.userId}: ${message.action} (v${message.version})`
          );
          break;
        }

        case "server_state_push": {
          // Server-authoritative: apply full state from server
          // This is the canonical state — no merge, no conflict resolution
          console.log(
            `[ServerMode] Authoritative state push: ${message.action} by ${message.triggeredBy} (v${message.version})`
          );

          // Skip pushes while device moves are queued (user is actively dragging)
          // or commands are in-flight (sent but response not yet received).
          const isFromSelf = message.triggeredBy === user?.id;
          if (hasPendingMoves()) {
            console.debug(
              `[ServerMode] Skipping state push (pending moves / in-flight commands)`
            );
            setCurrentProjectVersionSync(message.version);
            break;
          }

          // Grace period: suppress pushes (from self OR others) shortly after
          // we sent a command.  Intermediate pushes from rapid sequential
          // commands (e.g. multi-device drag) carry partially-updated state
          // that causes visible flickering when applied.
          const msSinceLastCommand = Date.now() - getLastCommandTimestamp();
          if (msSinceLastCommand < 300) {
            console.debug(
              `[ServerMode] Skipping state push (${msSinceLastCommand}ms since last command, from ${isFromSelf ? "self" : "other"})`
            );
            setCurrentProjectVersionSync(message.version);
            break;
          }

          const serverState = message.state;
          if (serverState) {
            const nextGraphs = buildGraphsFromState(serverState);
            const nextRackLayout = buildRackLayoutFromState(serverState);
            setRackLayout(nextRackLayout);
            applyGraphsState(nextGraphs, { source: "remote" });
            // Phase 4B: Apply drawings from server state push
            if (serverState.drawings) {
              setDrawings(serverState.drawings);
            }
            setCurrentProjectVersionSync(message.version);

            // Clear dirty state — server is authoritative, no local changes to preserve
            if (dirtyStateRef.current) {
              clearDirtyState(dirtyStateRef.current);
            }
            setIsDirty(false);
          }
          break;
        }

        case "server_state_push_ack": {
          // Lightweight ack from server after our own command was applied.
          // The server no longer echoes the full state back to the sender
          // (which caused flickering).  Just update the version so our
          // local state stays in sync with the server's version counter.
          console.debug(
            `[ServerMode] Push ack: ${message.action} v${message.version}`
          );
          setCurrentProjectVersionSync(message.version);
          break;
        }

        default:
          console.debug("[WebSocket] Unknown message type:", message);
      }
    });

    return () => {
      unsubscribe();
      wsClient.disconnect();
    };
  }, [currentProjectId, user, projectStorage]);

  // ---- Stale cursor cleanup ----
  // Remove cursors that haven't been updated in 5 seconds
  useEffect(() => {
    if (remoteCursors.size === 0) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setRemoteCursors((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [uid, cursor] of next) {
          if (now - cursor.lastSeen > 5000) {
            next.delete(uid);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => clearInterval(interval);
  }, [remoteCursors.size]);

  // ---- Tab Visibility Handler ----
  // When the browser tab becomes visible after being hidden (e.g. after PC
  // sleep / wake), reconnect the WebSocket if needed.  The wsClient.connect()
  // method is idempotent – it checks for existing OPEN/CONNECTING sockets,
  // cancels pending scheduled reconnects, and has a circuit breaker to
  // prevent rapid reconnection storms.
  useEffect(() => {
    if (!currentProjectId || !user || projectStorage !== "remote") return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // wsClient.connect() is safe to call even if already connected – it
        // will no-op in that case.  Calling it unconditionally is cleaner
        // than checking isConnected() here, because the socket may be in a
        // half-dead state (readyState still OPEN but TCP is gone after sleep).
        console.debug("[Visibility] Tab active - ensuring WebSocket connection...");
        wsClient.connect(currentProjectId, user.id);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [currentProjectId, user, projectStorage]);

  /**
   * Apply a remote operation received via WebSocket to the local state.
   * This is similar to applyDeltaChanges but handles individual operations.
   */
  function applyRemoteOperationToState(op: RemoteOperation) {
    const { opType, targetId, payload, canvas } = op;

    // Determine which canvas/layer to update
    const targetCanvas = canvas || "master";

    setGraphs((prevGraphs) => {
      const updatedGraphs: MultiCanvasState = {
        master: { ...prevGraphs.master },
        layers: { ...prevGraphs.layers },
      };

      // Get the appropriate graph based on canvas
      let targetGraph: GraphState;
      if (targetCanvas === "master") {
        targetGraph = { ...updatedGraphs.master };
      } else {
        targetGraph = { ...(updatedGraphs.layers[targetCanvas as LayerId] || { devices: [], connections: [], deviceVertices: [], routes: [] }) };
      }

      // Ensure arrays exist
      targetGraph.devices = [...(targetGraph.devices || [])];
      targetGraph.connections = [...(targetGraph.connections || [])];
      targetGraph.deviceVertices = [...(targetGraph.deviceVertices || [])];
      targetGraph.routes = [...(targetGraph.routes || [])];

      switch (opType) {
        case "device.move": {
          const idx = targetGraph.devices.findIndex((d) => d.id === targetId);
          if (idx >= 0 && payload.newPos) {
            targetGraph.devices[idx] = {
              ...targetGraph.devices[idx],
              x: payload.newPos.x,
              y: payload.newPos.y,
            };
            console.debug(`[OT] Applied device.move: ${targetId} to (${payload.newPos.x}, ${payload.newPos.y}) on canvas: ${targetCanvas}`);
          } else {
            console.warn(`[OT] device.move failed: device ${targetId} not found in canvas ${targetCanvas} (${targetGraph.devices.length} devices in graph)`);
          }
          break;
        }

        case "device.add": {
          if (payload.device && !targetGraph.devices.find((d) => d.id === targetId)) {
            targetGraph.devices.push(payload.device);
          }
          break;
        }

        case "device.delete": {
          targetGraph.devices = targetGraph.devices.filter((d) => d.id !== targetId);
          // Also remove connections to/from this device
          targetGraph.connections = targetGraph.connections.filter(
            (c) => c.from?.deviceId !== targetId && c.to?.deviceId !== targetId
          );
          // NOTE: Canvas deletion must NOT affect SoT DB.
          // SoT DB cables are only deleted when devices are removed from SoT DB,
          // not when they are removed from the canvas.
          break;
        }

        case "device.update": {
          const idx = targetGraph.devices.findIndex((d) => d.id === targetId);
          if (idx >= 0 && payload.updates) {
            targetGraph.devices[idx] = {
              ...targetGraph.devices[idx],
              ...payload.updates,
            };
          }
          break;
        }

        case "connection.add": {
          if (payload.connection && !targetGraph.connections.find((c) => c.id === targetId)) {
            targetGraph.connections.push(payload.connection);
          }
          break;
        }

        case "connection.delete": {
          targetGraph.connections = targetGraph.connections.filter((c) => c.id !== targetId);
          break;
        }

        case "connection.update": {
          const idx = targetGraph.connections.findIndex((c) => c.id === targetId);
          if (idx >= 0 && payload.updates) {
            targetGraph.connections[idx] = {
              ...targetGraph.connections[idx],
              ...payload.updates,
            };
          }
          break;
        }

        case "deviceVertex.add": {
          if (payload.vertex && !targetGraph.deviceVertices.find((v) => v.id === targetId)) {
            targetGraph.deviceVertices.push(payload.vertex);
          }
          break;
        }

        case "deviceVertex.move": {
          const idx = targetGraph.deviceVertices.findIndex((v) => v.id === targetId);
          if (idx >= 0 && payload.newPos) {
            const prev = targetGraph.deviceVertices[idx];
            targetGraph.deviceVertices[idx] = {
              ...prev,
              x: payload.newPos.x,
              // Support both yTop/yBottom (transient ops) and plain y (legacy OT ops)
              yTop: payload.newPos.yTop ?? payload.newPos.y ?? prev.yTop,
              yBottom: payload.newPos.yBottom ?? prev.yBottom,
            };
          }
          break;
        }

        case "deviceVertex.delete": {
          targetGraph.deviceVertices = targetGraph.deviceVertices.filter((v) => v.id !== targetId);
          break;
        }

        case "route.add": {
          if (payload.route && !targetGraph.routes.find((r) => r.id === targetId)) {
            targetGraph.routes.push(payload.route);
          }
          break;
        }

        case "route.delete": {
          targetGraph.routes = targetGraph.routes.filter((r) => r.id !== targetId);
          break;
        }

        default:
          console.warn(`[WebSocket] Unknown operation type: ${opType}`);
          return prevGraphs; // Return unchanged state
      }

      // Update the graph in the appropriate location
      if (targetCanvas === "master") {
        updatedGraphs.master = targetGraph;
      } else {
        updatedGraphs.layers[targetCanvas as LayerId] = targetGraph;
      }

      return updatedGraphs;
    });
  }

  function applyGraphsState(next: MultiCanvasState, opts?: { source?: "remote" | "local"; preserveDirty?: boolean }) {
    const source = opts?.source ?? "local";
    const preserveDirty = opts?.preserveDirty ?? false;

    const nextCurrent = getGraphForCanvas(next, canvasKind, normalizedActiveLayer);
    const nextDevices = Array.isArray(nextCurrent.devices) ? nextCurrent.devices : [];
    const nextConnections = Array.isArray(nextCurrent.connections) ? nextCurrent.connections : [];
    const nextVertices = Array.isArray(nextCurrent.deviceVertices) ? nextCurrent.deviceVertices : [];
    const nextDeviceIds = new Set(nextDevices.map((d) => d.id));
    const nextCableIds = new Set(nextConnections.map((c) => c.id));
    const nextVertexIds = new Set(nextVertices.map((v) => v.id));
    const nextRoutes = Array.isArray(nextCurrent.routes) ? nextCurrent.routes : [];
    const nextRouteIds = new Set(nextRoutes.map((r) => r.id));

    // Let React batch state updates naturally for better canvas performance
    const updateState = () => {
      setGraphs(next);
      setRoutes(nextRoutes);
      setRouteStyle(nextCurrent.routeStyle ?? DEFAULT_ROUTE_STYLE);
    };

    updateState();

    if (source === "remote") {
      // Use functional updaters to read the CURRENT selection state.
      // applyGraphsState may be called from WebSocket handlers whose
      // closure captured a stale selectedIds / selectedCableIds / etc.
      // Reading from the previous state via the updater function
      // guarantees we preserve the user's actual selection.
      setSelectedIds((prev: Set<string>) => {
        const filtered = new Set(Array.from(prev).filter((id: string) => nextDeviceIds.has(id)));
        return filtered.size === prev.size ? prev : filtered;
      });
      setSelectedCableIds((prev: Set<string>) => {
        const filtered = new Set(Array.from(prev).filter((id: string) => nextCableIds.has(id)));
        return filtered.size === prev.size ? prev : filtered;
      });
      setSelectedVertexIds((prev: Set<string>) => {
        const filtered = new Set(Array.from(prev).filter((id: string) => nextVertexIds.has(id)));
        return filtered.size === prev.size ? prev : filtered;
      });
      setSelectedRouteId((prev: string | null) => prev && nextRouteIds.has(prev) ? prev : null);
      setSelectedAnchor((prev: { routeId: string; anchorId: string } | null) =>
        prev && nextRouteIds.has(prev.routeId) ? prev : null,
      );
      // Only clear isDirty if we're NOT preserving local dirty changes
      if (!preserveDirty) {
        setIsDirty(false);
      }
      return;
    }

    setSelectedIds(new Set());
    setSelectedCableIds(new Set());
    setSelectedVertexIds(new Set());
    setSelectedRouteId(null);
    setSelectedAnchor(null);
    setIsDirty(true);
  }

  /**
   * Apply delta changes from the server to the current state.
   *
   * This function efficiently merges incremental changes into the current
   * multi-canvas state without replacing the entire state tree.
   * Reduces network traffic by ~85% compared to full state fetches.
   */
  function applyDeltaChanges(changes: NonNullable<ProjectDelta["changes"]>) {
    // Clone current graphs state for immutable update
    const updatedGraphs: MultiCanvasState = {
      master: { ...graphsRef.current.master },
      layers: { ...graphsRef.current.layers },
    };

    // Helper to apply entity changes to a specific list
    function applyEntityChanges<T extends { id: string }>(
      list: T[],
      entityChanges: EntityChange[]
    ): T[] {
      const entityMap = new Map(list.map((e) => [e.id, e]));

      for (const change of entityChanges) {
        if (change.op === "add") {
          if (change.entity) {
            entityMap.set(change.entityId, change.entity as T);
          }
        } else if (change.op === "update") {
          if (change.entity) {
            // Merge with existing entity to avoid losing fields from partial updates
            const existing = entityMap.get(change.entityId);
            if (existing) {
              entityMap.set(change.entityId, { ...existing, ...(change.entity as T) });
            } else {
              entityMap.set(change.entityId, change.entity as T);
            }
          }
        } else if (change.op === "delete") {
          entityMap.delete(change.entityId);
        }
      }

      return Array.from(entityMap.values());
    }

    // Helper to get graph for a canvas key
    function getGraphForKey(key: string): GraphState {
      if (key === "master") {
        return updatedGraphs.master;
      }
      const layerKey = key as keyof typeof updatedGraphs.layers;
      return updatedGraphs.layers[layerKey] || { devices: [], connections: [], deviceVertices: [] };
    }

    // Helper to set graph for a canvas key
    function setGraphForKey(key: string, graph: GraphState) {
      if (key === "master") {
        updatedGraphs.master = graph;
      } else {
        const layerKey = key as keyof typeof updatedGraphs.layers;
        updatedGraphs.layers = {
          ...updatedGraphs.layers,
          [layerKey]: graph,
        };
      }
    }

    // Process device changes
    if (changes.devices?.length) {
      // Group changes by canvas
      const changesByCanvas = new Map<string, EntityChange[]>();
      for (const change of changes.devices) {
        const canvas = change.canvas || "master";
        if (!changesByCanvas.has(canvas)) {
          changesByCanvas.set(canvas, []);
        }
        changesByCanvas.get(canvas)!.push(change);
      }

      // Apply changes to each canvas
      for (const [canvasKey, canvasChanges] of changesByCanvas) {
        const graph = getGraphForKey(canvasKey);
        const updatedDevices = applyEntityChanges(graph.devices || [], canvasChanges);
        setGraphForKey(canvasKey, { ...graph, devices: updatedDevices });
      }
    }

    // Process connection changes
    if (changes.connections?.length) {
      const changesByCanvas = new Map<string, EntityChange[]>();
      for (const change of changes.connections) {
        const canvas = change.canvas || "master";
        if (!changesByCanvas.has(canvas)) {
          changesByCanvas.set(canvas, []);
        }
        changesByCanvas.get(canvas)!.push(change);
      }

      for (const [canvasKey, canvasChanges] of changesByCanvas) {
        const graph = getGraphForKey(canvasKey);
        const updatedConnections = applyEntityChanges(graph.connections || [], canvasChanges);
        setGraphForKey(canvasKey, { ...graph, connections: updatedConnections });
      }
    }

    // Process device vertex changes
    if (changes.deviceVertices?.length) {
      const changesByCanvas = new Map<string, EntityChange[]>();
      for (const change of changes.deviceVertices) {
        const canvas = change.canvas || "master";
        if (!changesByCanvas.has(canvas)) {
          changesByCanvas.set(canvas, []);
        }
        changesByCanvas.get(canvas)!.push(change);
      }

      for (const [canvasKey, canvasChanges] of changesByCanvas) {
        const graph = getGraphForKey(canvasKey);
        const updatedVertices = applyEntityChanges(graph.deviceVertices || [], canvasChanges);
        setGraphForKey(canvasKey, { ...graph, deviceVertices: updatedVertices });
      }
    }

    // Process route changes
    if (changes.routes?.length) {
      const changesByCanvas = new Map<string, EntityChange[]>();
      for (const change of changes.routes) {
        const canvas = change.canvas || "master";
        if (!changesByCanvas.has(canvas)) {
          changesByCanvas.set(canvas, []);
        }
        changesByCanvas.get(canvas)!.push(change);
      }

      for (const [canvasKey, canvasChanges] of changesByCanvas) {
        const graph = getGraphForKey(canvasKey);
        const updatedRoutes = applyEntityChanges((graph.routes || []) as any[], canvasChanges);
        setGraphForKey(canvasKey, { ...graph, routes: updatedRoutes });
      }
    }

    // Apply the updated graphs state
    applyGraphsState(updatedGraphs, { source: "remote" });

    // Process rack layout changes
    if (changes.rackLayout?.length) {
      for (const change of changes.rackLayout) {
        if ((change.op === "add" || change.op === "update") && change.entity) {
          setRackLayout(buildRackLayoutFromState({ rackLayout: change.entity }));
        }
      }
    }
  }

  function sanitizeGraphForSave(g: GraphState): GraphState {
    const normalizedRoutes = Array.isArray(g.routes) ? g.routes : [];
    const normalizedDevices = Array.isArray(g.devices) ? g.devices.map((d) => ({ ...d })) : [];
    const normalizedConnections = Array.isArray(g.connections) ? g.connections.map((c) => ({ ...c })) : [];
    const normalizedVertices = Array.isArray(g.deviceVertices)
      ? g.deviceVertices.map((v) => ({ ...v }))
      : [];

    return withPortIds(
      normalizeGraphState({
        ...g,
        devices: normalizedDevices,
        connections: normalizedConnections,
        deviceVertices: normalizedVertices,
        routes: normalizedRoutes.map((r) => ({ ...r })),
        routeStyle:
          g.routeStyle && typeof g.routeStyle === "object"
            ? { ...g.routeStyle }
            : DEFAULT_ROUTE_STYLE,
        policy: g.policy ?? "mixed-allowed",
      } as GraphState)
    );
  }

  function prepareGraphForSave(g: GraphState): GraphState {
    return sanitizeGraphForSave(g);
  }

  function sanitizeRackLayoutForSave(layout: RackLayoutState): RackLayoutState {
    const racks = Array.isArray(layout.racks)
      ? layout.racks.map((r) => ({
          ...r,
          devices: Array.isArray(r.devices) ? r.devices.map((d) => ({ ...d })) : [],
        }))
      : [];

    return {
      racks,
      selectedRackId: layout.selectedRackId ?? null,
      defaultSite: layout.defaultSite ?? null,
      defaultLocation: layout.defaultLocation ?? null,
      ui: layout.ui ? { ...layout.ui } : undefined,
    };
  }

  function stripNonSerializable(value: any): any {
    if (value instanceof Map) {
      return Array.from(value.entries()).map(([k, v]) => [k, stripNonSerializable(v)]);
    }
    if (value instanceof Set) {
      return Array.from(value).map((v) => stripNonSerializable(v));
    }
    if (Array.isArray(value)) {
      return value.map((v) => stripNonSerializable(v));
    }
    if (value && typeof value === "object") {
      const maybeDom = value as any;
      if (typeof maybeDom?.nodeType === "number" && typeof maybeDom?.cloneNode === "function") {
        return undefined;
      }

      const out: Record<string, any> = {};
      Object.entries(value).forEach(([key, val]) => {
        if (typeof val === "function") return;
        const cleaned = stripNonSerializable(val);
        if (cleaned !== undefined) out[key] = cleaned;
      });
      return out;
    }
    return value;
  }

  function buildGraphsFromState(state: any): MultiCanvasState {
    const initial = createInitialMultiCanvas();

    if (state?.graphsByCanvas) {
      const incoming = state.graphsByCanvas as MultiCanvasState;
      const masterGraph = incoming.master
        ? withPortIds(normalizeGraphState(deserializeGraph(incoming.master as any)))
        : initial.master;
      const layers = { ...initial.layers } as Record<string, GraphState>;

      // Load all layers from incoming state — both base layers AND extra layers (e.g. "video:2")
      if (incoming.layers) {
        for (const [key, rawLayer] of Object.entries(incoming.layers)) {
          if (rawLayer) {
            layers[key] = withPortIds(normalizeGraphState(deserializeGraph(rawLayer as any)));
          }
        }
      }

      // Restore extra layer metadata if present
      const extraLayers = Array.isArray(incoming.extraLayers) ? incoming.extraLayers : undefined;

      return { master: masterGraph, layers, ...(extraLayers ? { extraLayers } : {}) };
    }

    if (state?.devices || state?.connections) {
      const legacyGraph = withPortIds(
        normalizeGraphState({
          devices: state?.devices ?? [],
          connections: state?.connections ?? [],
          deviceVertices: state?.deviceVertices ?? [],
          routes: state?.routes ?? [],
          routeStyle: state?.routeStyle ?? DEFAULT_ROUTE_STYLE,
          policy: state?.policy ?? "mixed-allowed",
        } as GraphState)
      );

      return {
        master: legacyGraph,
        layers: { ...initial.layers, video: cloneGraph(legacyGraph) },
      };
    }

    return initial;
  }

  /**
   * Merge remote graphs with local state, preserving locally dirty entities.
   * Remote state is used as the base, but any device/connection/vertex that
   * is locally dirty keeps its local version so unsaved changes aren't lost.
   */
  function mergeRemoteGraphsPreservingLocal(
    remoteGraphs: MultiCanvasState,
    localGraphs: MultiCanvasState,
    dirty: DirtyState,
    transientByCanvas: Map<string, { deviceIds: Set<string>; vertexIds: Set<string> }>,
  ): MultiCanvasState {
    const mergeGraph = (
      remote: GraphState,
      local: GraphState,
      transientProtect?: { deviceIds: Set<string>; vertexIds: Set<string> },
    ): GraphState => {
      const protectedDeviceIds = new Set<string>([
        ...dirty.dirtyDeviceIds,
        ...(transientProtect?.deviceIds ?? []),
      ]);
      const protectedVertexIds = new Set<string>([
        ...dirty.dirtyVertexIds,
        ...(transientProtect?.vertexIds ?? []),
      ]);

      // Start with remote devices, then overlay protected local ones
      const localDeviceMap = new Map(local.devices.map((d) => [d.id, d]));
      const mergedDevices = remote.devices.map((d) => {
        if (protectedDeviceIds.has(d.id)) {
          return localDeviceMap.get(d.id) ?? d;
        }
        return d;
      });
      // Also include locally added devices that don't exist in remote
      for (const id of protectedDeviceIds) {
        if (!mergedDevices.find((d) => d.id === id)) {
          const localDevice = localDeviceMap.get(id);
          if (localDevice) mergedDevices.push(localDevice);
        }
      }

      // Connections still follow true dirty state only
      const localConnMap = new Map(local.connections.map((c) => [c.id, c]));
      const mergedConnections = remote.connections.map((c) => {
        if (dirty.dirtyConnectionIds.has(c.id)) {
          return localConnMap.get(c.id) ?? c;
        }
        return c;
      });
      for (const id of dirty.dirtyConnectionIds) {
        if (!mergedConnections.find((c) => c.id === id)) {
          const localConn = localConnMap.get(id);
          if (localConn) mergedConnections.push(localConn);
        }
      }

      // Vertices: preserve dirty + transient protected ones
      const localVertexMap = new Map((local.deviceVertices ?? []).map((v) => [v.id, v]));
      const remoteVertices = remote.deviceVertices ?? [];
      const mergedVertices = remoteVertices.map((v) => {
        if (protectedVertexIds.has(v.id)) {
          return localVertexMap.get(v.id) ?? v;
        }
        return v;
      });
      for (const id of protectedVertexIds) {
        if (!mergedVertices.find((v) => v.id === id)) {
          const localVertex = localVertexMap.get(id);
          if (localVertex) mergedVertices.push(localVertex);
        }
      }

      return {
        ...remote,
        devices: mergedDevices,
        connections: mergedConnections,
        deviceVertices: mergedVertices,
      };
    };

    const mergedMaster = mergeGraph(
      remoteGraphs.master,
      localGraphs.master,
      transientByCanvas.get("master"),
    );
    const mergedLayers = { ...remoteGraphs.layers };
    for (const key of Object.keys(mergedLayers)) {
      const layerKey = key as keyof typeof mergedLayers;
      if (localGraphs.layers[layerKey]) {
        mergedLayers[layerKey] = mergeGraph(
          mergedLayers[layerKey],
          localGraphs.layers[layerKey],
          transientByCanvas.get(layerKey),
        );
      }
    }

    return {
      master: mergedMaster,
      layers: mergedLayers,
      // Preserve extra layer metadata from remote (authoritative)
      ...(remoteGraphs.extraLayers?.length ? { extraLayers: remoteGraphs.extraLayers } : {}),
    };
  }

  function buildRackLayoutFromState(state: any): RackLayoutState {
    const incoming = state?.rackLayout;
    if (incoming && Array.isArray(incoming.racks)) {
      const normalizedRacks: Rack[] = (incoming.racks as Rack[]).map((r) => ({
        ...r,
        source: r.source ?? (r.netboxRackId ? "netbox" : "manual"),
        siteId: r.siteId ?? (r.netboxSiteId as any) ?? null,
        locationId: r.locationId ?? (r.netboxLocationId as any) ?? null,
      }));

      const uiState = incoming.ui ?? {
        netboxSiteId: incoming.defaultSite ?? null,
        netboxSiteName: incoming.ui?.netboxSiteName ?? null,
        netboxLocationId: incoming.defaultLocation ?? null,
        netboxLocationName: incoming.ui?.netboxLocationName ?? null,
        activeRackId: incoming.selectedRackId ?? null,
      };

      return {
        racks: normalizedRacks,
        selectedRackId: incoming.selectedRackId ?? null,
        defaultSite: incoming.defaultSite ?? null,
        defaultLocation: incoming.defaultLocation ?? null,
        ui: uiState,
      };
    }
    return createEmptyRackLayout();
  }

  function buildProjectStatePayload(): GraphState & {
    graphsByCanvas: MultiCanvasState;
    rackLayout: RackLayoutState;
    canvas3D?: Canvas3DState;
    drawings?: DrawingsState;
  } {
    // Read from graphsRef.current instead of the closure's `graphs` to avoid
    // stale positions when the auto-save callback fires from an older render.
    const currentGraphs = graphsRef.current;
    const masterGraph = prepareGraphForSave(currentGraphs.master);
    const graphsByCanvas = {
      master: serializeGraph(masterGraph),
      layers: Object.fromEntries(
        Object.entries(currentGraphs.layers).map(([key, g]) => [key, serializeGraph(prepareGraphForSave(g))])
      ),
      // Persist extra layer metadata so extra layers survive reload
      ...(currentGraphs.extraLayers?.length ? { extraLayers: currentGraphs.extraLayers } : {}),
    } as MultiCanvasState;

    const baseState = {
      devices: masterGraph.devices ?? [],
      connections: masterGraph.connections ?? [],
      deviceVertices: masterGraph.deviceVertices ?? [],
      routes: Array.isArray(masterGraph.routes) ? masterGraph.routes : [],
      routeStyle: masterGraph.routeStyle ?? DEFAULT_ROUTE_STYLE,
      policy: masterGraph.policy || "mixed-allowed",
      graphsByCanvas,
      rackLayout: sanitizeRackLayoutForSave(rackLayoutRef.current),
      canvas3D: canvas3DRef.current,  // Include 3D canvas state in project save
      drawings: drawingsRef.current,  // Include drawings in project save
      canvasBgColor: canvasBgColorRef.current,  // Include canvas background color in project save
    } as GraphState & { graphsByCanvas: MultiCanvasState; rackLayout: RackLayoutState; canvas3D?: Canvas3DState; drawings?: DrawingsState };

    return stripNonSerializable(baseState);
  }

  /**
   * Build a partial state payload containing only changed entities.
   * Used for efficient delta sync (~900KB → ~1-5KB per typical save).
   */
  function buildPartialStatePayload(): {
    partialState: Record<string, any>;
    isPartial: true;
  } | null {
    const dirty = dirtyStateRef.current;

    // Check if partial sync is appropriate
    if (!shouldUsePartialSync(dirty)) {
      return null; // Caller should use full state instead
    }

    // Read from graphsRef.current instead of the closure's `graphs` to avoid
    // stale positions when the auto-save callback fires from an older render.
    const currentGraphs = graphsRef.current;
    const masterGraph = prepareGraphForSave(currentGraphs.master);
    const allDevices = masterGraph.devices ?? [];
    const allConnections = masterGraph.connections ?? [];
    const allVertices = masterGraph.deviceVertices ?? [];

    // Build partial payload with only dirty entities
    const partial: Record<string, any> = {};

    // Devices: include full device objects for dirty IDs
    if (dirty.dirtyDeviceIds.size > 0) {
      partial.devices = allDevices.filter((d) => dirty.dirtyDeviceIds.has(d.id));
    }
    if (dirty.deletedDeviceIds.size > 0) {
      partial.deletedDeviceIds = Array.from(dirty.deletedDeviceIds);
    }

    // Connections: include full connection objects for dirty IDs
    if (dirty.dirtyConnectionIds.size > 0) {
      partial.connections = allConnections.filter((c) => dirty.dirtyConnectionIds.has(c.id));
    }
    if (dirty.deletedConnectionIds.size > 0) {
      partial.deletedConnectionIds = Array.from(dirty.deletedConnectionIds);
    }

    // Vertices: include full vertex objects for dirty IDs
    if (dirty.dirtyVertexIds.size > 0) {
      partial.deviceVertices = allVertices.filter((v) => dirty.dirtyVertexIds.has(v.id));
    }
    if (dirty.deletedVertexIds.size > 0) {
      partial.deletedVertexIds = Array.from(dirty.deletedVertexIds);
    }

    // Scalar fields: include if dirty
    if (dirty.routeStyleDirty) {
      partial.routeStyle = masterGraph.routeStyle ?? DEFAULT_ROUTE_STYLE;
    }
    if (dirty.policyDirty) {
      partial.policy = masterGraph.policy || "mixed-allowed";
    }

    // Complex fields: include full replacement if dirty
    if (dirty.rackLayoutDirty) {
      partial.rackLayout = sanitizeRackLayoutForSave(rackLayoutRef.current);
    }
    if (dirty.canvas3DDirty) {
      partial.canvas3D = canvas3DRef.current;
    }
    if (dirty.drawingsDirty) {
      partial.drawings = drawingsRef.current;
    }
    if (dirty.graphsByCanvasDirty) {
      // If graphsByCanvas changed, we need to send it fully
      const graphsByCanvas = {
        master: serializeGraph(masterGraph),
        layers: Object.fromEntries(
          Object.entries(currentGraphs.layers).map(([key, g]) => [key, serializeGraph(prepareGraphForSave(g))])
        ),
        // Persist extra layer metadata so extra layers survive reload
        ...(currentGraphs.extraLayers?.length ? { extraLayers: currentGraphs.extraLayers } : {}),
      };
      partial.graphsByCanvas = graphsByCanvas;
    }

    return {
      partialState: stripNonSerializable(partial),
      isPartial: true,
    };
  }

  function applyLoadedProject(proj: any, fallbackName: string) {
    const state = proj.state as any;
    undoStack.current = [];
    redoStack.current = [];
    initialRackLoadRef.current = false;
    applyGraphsState(buildGraphsFromState(state), { source: "remote" });
    const nextRackLayout = buildRackLayoutFromState(state);
    setRackLayout(nextRackLayout);
    // Restore 3D canvas state if present
    if (state?.canvas3D) {
      setCanvas3D(state.canvas3D);
    } else {
      setCanvas3D(createEmpty3DCanvas());
    }
    // Restore drawings if present, with localStorage fallback for recovery
    if (state?.drawings) {
      setDrawings(state.drawings);
    } else {
      // Remote state has no drawings — try project-scoped localStorage before defaulting to empty.
      // This recovers drawings when the remote save was incomplete (e.g. keepalive fetch > 64KB).
      let recovered = false;
      try {
        const lsKey = proj.id ? `leonardo.drawings.v1.${proj.id}` : "leonardo.drawings.v1";
        const raw = localStorage.getItem(lsKey);
        if (raw) {
          const parsed = deserializeDrawings(raw);
          setDrawings(parsed);
          recovered = true;
          console.debug("[applyLoadedProject] Recovered drawings from localStorage fallback");
        }
      } catch { /* ignore */ }
      if (!recovered) {
        setDrawings(DEFAULT_DRAWING_STATE);
      }
    }
    // Restore canvas background color
    setCanvasBgColor(state?.canvasBgColor || "#080810");
    const persistedView = proj.id ? loadUiView(proj.id) : null;
    if (persistedView) {
      setCanvasView(persistedView.canvasKind, normalizeLayerId(persistedView.activeLayer));
    } else if (nextRackLayout.racks.length > 0) {
      setCanvasKind("master");
    }
    // Reset viewport when loading a project without a saved canvas view.
    // Without this, the viewport from a previous project persists via
    // localStorage, causing the canvas to show an empty area far from
    // where devices are actually placed (origin ~80,80).
    if (!persistedView) {
      const loadedGraphs = buildGraphsFromState(state);
      const masterDevices = loadedGraphs.master?.devices ?? [];
      if (masterDevices.length > 0) {
        // Fit viewport to existing devices
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const d of masterDevices) {
          const dx = typeof d.x === "number" && isFinite(d.x) ? d.x : 0;
          const dy = typeof d.y === "number" && isFinite(d.y) ? d.y : 0;
          const dw = d.w ?? 160;
          const dh = d.h ?? 128;
          minX = Math.min(minX, dx);
          minY = Math.min(minY, dy);
          maxX = Math.max(maxX, dx + dw);
          maxY = Math.max(maxY, dy + dh);
        }
        const estW = window.innerWidth * 0.6;
        const estH = window.innerHeight * 0.8;
        const pad = 80;
        const contentW = maxX - minX || 1;
        const contentH = maxY - minY || 1;
        const fitZoom = Math.min(1, Math.min(
          (estW - pad * 2) / contentW,
          (estH - pad * 2) / contentH,
        ));
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        setZoom(fitZoom);
        setPan({ x: estW / 2 - cx * fitZoom, y: estH / 2 - cy * fitZoom });
        saveViewportState({ zoom: fitZoom, pan: { x: estW / 2 - cx * fitZoom, y: estH / 2 - cy * fitZoom } });
      } else {
        // Empty project — center viewport at origin where new devices appear
        setZoom(1);
        setPan({ x: 0, y: 0 });
        saveViewportState({ zoom: 1, pan: { x: 0, y: 0 } });
      }
    }
    // Mark initial rack load as done so syncProjectFromServer doesn't
    // re-apply the canvas view and potentially override what we just set.
    initialRackLoadRef.current = true;
    setSelectedIds(new Set());
    setProjectName(proj.name || fallbackName);
    setCurrentProjectId(proj.id);
    setCurrentProjectVersionSync(proj.version ?? 1);
    setProjectStorage("remote");
    setIsDirty(false);
    clearDirtyState(dirtyStateRef.current);  // Clear partial sync dirty tracking
    setSessionProjectId(proj.id);
    saveLastProject(proj.id);
    currentProjectRef.current = { ...proj, storage: "remote" };
    // Note: Do NOT reset presentUsers here. The WebSocket "connected" message
    // provides the authoritative list of connected users. Resetting to [user.id]
    // here races with the WebSocket handler and can overwrite the correct list,
    // causing users to not see each other's presence.
  }

  function handleLogout() {
    // Clear persisted auth + project session
    setCurrentUser(null);
    setSessionProjectId(null);

    // Reset React state
    setUser(null);
    setCurrentProjectId(null);
    setCurrentProjectVersionSync(null);
    setPresentUsers([]);
    setIsDirty(false);
    setRackLayout(createEmptyRackLayout());
    initialRackLoadRef.current = false;

    // Optionally clear the canvas so we don't show stale data
    applyGraphsState(createInitialMultiCanvas());
  }

  const pushHistory = useCallback(
    (graphState?: MultiCanvasState, drawingState?: DrawingsState) => {
      const snapshot: HistoryItem = {
        graphs: cloneMultiCanvasState(graphState ?? graphsRef.current),
        drawings: cloneDrawingsState(drawingState ?? drawingsRef.current),
      };
      undoStack.current.push(snapshot);
      if (undoStack.current.length > 100) undoStack.current.shift();
      redoStack.current = [];
    },
    [cloneMultiCanvasState]
  );

  const requestHistoryCheckpoint = useCallback(() => {
    if (historyLocked.current) return;
    pendingHistory.current = {
      graphs: cloneMultiCanvasState(graphsRef.current),
      drawings: cloneDrawingsState(drawingsRef.current),
    };
    historyLocked.current = true;
  }, [cloneMultiCanvasState]);

  const releaseHistoryLock = useCallback(() => {
    if (pendingHistory.current) {
      pushHistory(pendingHistory.current.graphs, pendingHistory.current.drawings);
      pendingHistory.current = null;
    }
    historyLocked.current = false;
  }, [pushHistory]);

  const updateGraphsWithHistory = useCallback(
    (
      updater: (mc: MultiCanvasState) => MultiCanvasState,
      opts?: { skipHistory?: boolean; markDirty?: boolean }
    ) => {
      if (!opts?.skipHistory || opts?.markDirty) {
        setIsDirty(true);
      }

      setGraphs((prev) => {
        if (!opts?.skipHistory && !historyLocked.current) {
          pushHistory(prev, drawingsRef.current);
        }
        return updater(prev);
      });
    },
    [pushHistory]
  );

  // Update drawings with history support
  const updateDrawingsWithHistory = useCallback(
    (
      updater: (d: DrawingsState) => DrawingsState,
      opts?: { skipHistory?: boolean }
    ) => {
      setIsDirty(true);
      let resolvedNext: DrawingsState | undefined;
      setDrawings((prev) => {
        if (!opts?.skipHistory && !historyLocked.current) {
          pushHistory(graphsRef.current, prev);
        }
        const next = updater(prev);
        resolvedNext = next;
        return next;
      });
      // Phase 4B: In server mode, send drawings update to the server
      if (resolvedNext !== undefined) {
        const modeFromSession = sessionStorage.getItem("leonardo_mode");
        if (modeFromSession === "server") {
          import("./lib/serverModeAdapter").then(({ serverUpdateDrawings }) => {
            serverUpdateDrawings(resolvedNext!);
          });
        }
      }
    },
    [pushHistory]
  );

  // Keep this effect after syncNetboxPlacementFromRackLayout is defined to avoid TDZ errors.
  // Only sync NetBox placement metadata when NetBox integration is activated.
  useEffect(() => {
    if (!netboxActivated) return;
    let changed = false;
    updateGraphsWithHistory(
      (prev) => {
        const next = syncNetboxPlacementFromRackLayout(prev, rackLayout);
        changed = changed || next !== prev;
        return next;
      },
      { skipHistory: true, markDirty: false },
    );
    if (changed) setIsDirty(true);
  }, [netboxActivated, rackLayout, syncNetboxPlacementFromRackLayout, updateGraphsWithHistory]);

  /**
   * Detect changes between two graph states.
   * - Always tracks dirty entities for partial sync (reduces ~900KB → ~1-5KB)
   * - Queues OT operations if the queue is enabled (currently disabled)
   */
  function trackGraphChanges(
    prev: GraphState,
    next: GraphState,
    canvas: string
  ) {
    const dirty = dirtyStateRef.current;

    // Non-master canvas changes require sending graphsByCanvas in the save
    // payload because the flat-level partial arrays (devices, deviceVertices,
    // connections) only cover the master canvas.  Without this flag,
    // buildPartialStatePayload() reads entities only from the master graph,
    // so changes on video/audio/other canvases are silently lost on save
    // and the broadcast sends stale positions to other users.
    if (canvas !== "master") {
      markGraphsByCanvasDirty(dirty);
    }

    const otReady = operationQueue.isReady();

    const prevDeviceIds = new Set(prev.devices.map((d) => d.id));
    const nextDeviceIds = new Set(next.devices.map((d) => d.id));
    const prevDeviceMap = new Map(prev.devices.map((d) => [d.id, d]));

    // Detect added devices
    for (const device of next.devices) {
      if (!prevDeviceIds.has(device.id)) {
        markDeviceDirty(dirty, device.id);
        if (otReady) {
          queueDeviceAdd(device as Record<string, any>, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "device.add",
            targetId: device.id,
            payload: { device: device as Record<string, any> },
            canvas,
          });
        }
      }
    }

    // Detect deleted devices
    for (const device of prev.devices) {
      if (!nextDeviceIds.has(device.id)) {
        markDeviceDeleted(dirty, device.id);
        if (otReady) {
          queueDeviceDelete(device.id, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "device.delete",
            targetId: device.id,
            payload: {},
            canvas,
          });
        }
      }
    }

    // Detect moved/updated devices
    for (const nextDevice of next.devices) {
      const prevDevice = prevDeviceMap.get(nextDevice.id);
      if (prevDevice) {
        // Check for position change
        const posChanged =
          (prevDevice.x ?? 0) !== (nextDevice.x ?? 0) ||
          (prevDevice.y ?? 0) !== (nextDevice.y ?? 0);
        // Check for size change
        const sizeChanged =
          (prevDevice.w ?? 0) !== (nextDevice.w ?? 0) ||
          (prevDevice.h ?? 0) !== (nextDevice.h ?? 0);
        // Check for any property change (simple JSON comparison for other props)
        const propsChanged =
          prevDevice.color !== nextDevice.color ||
          prevDevice.role !== nextDevice.role ||
          prevDevice.customName !== nextDevice.customName;

        if (posChanged || sizeChanged || propsChanged) {
          markDeviceDirty(dirty, nextDevice.id);
          if (otReady && posChanged) {
            queueDeviceMove(
              nextDevice.id,
              { x: prevDevice.x ?? 0, y: prevDevice.y ?? 0 },
              { x: nextDevice.x ?? 0, y: nextDevice.y ?? 0 },
              canvas
            );
          } else if (!otReady && posChanged) {
            wsClient.sendTransientOperation({
              opType: "device.move",
              targetId: nextDevice.id,
              payload: {
                oldPos: { x: prevDevice.x ?? 0, y: prevDevice.y ?? 0 },
                newPos: { x: nextDevice.x ?? 0, y: nextDevice.y ?? 0 },
              },
              canvas,
            });
          } else if (!otReady && (sizeChanged || propsChanged)) {
            wsClient.sendTransientOperation({
              opType: "device.update",
              targetId: nextDevice.id,
              payload: { updates: { x: nextDevice.x, y: nextDevice.y, w: nextDevice.w, h: nextDevice.h, color: nextDevice.color, role: nextDevice.role, customName: nextDevice.customName } },
              canvas,
            });
          }
        }
      }
    }

    // Detect connection changes
    const prevConnIds = new Set(prev.connections.map((c) => c.id));
    const nextConnIds = new Set(next.connections.map((c) => c.id));
    const prevConnMap = new Map(prev.connections.map((c) => [c.id, c]));

    // Detect added connections
    for (const conn of next.connections) {
      if (!prevConnIds.has(conn.id)) {
        markConnectionDirty(dirty, conn.id);
        if (otReady) {
          queueConnectionAdd(conn as Record<string, any>, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "connection.add",
            targetId: conn.id,
            payload: { connection: conn as Record<string, any> },
            canvas,
          });
        }
      }
    }

    // Detect deleted connections
    for (const conn of prev.connections) {
      if (!nextConnIds.has(conn.id)) {
        markConnectionDeleted(dirty, conn.id);
        if (otReady) {
          queueConnectionDelete(conn.id, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "connection.delete",
            targetId: conn.id,
            payload: {},
            canvas,
          });
        }
      }
    }

    // Detect updated connections
    for (const nextConn of next.connections) {
      const prevConn = prevConnMap.get(nextConn.id);
      if (prevConn) {
        // Simple change detection - any difference marks it dirty
        if (JSON.stringify(prevConn) !== JSON.stringify(nextConn)) {
          markConnectionDirty(dirty, nextConn.id);
          if (!otReady) {
            wsClient.sendTransientOperation({
              opType: "connection.update",
              targetId: nextConn.id,
              payload: { updates: nextConn as Record<string, any> },
              canvas,
            });
          }
        }
      }
    }

    // Detect device vertex changes
    const prevVertices = prev.deviceVertices ?? [];
    const nextVertices = next.deviceVertices ?? [];
    const prevVertexIds = new Set(prevVertices.map((v) => v.id));
    const nextVertexIds = new Set(nextVertices.map((v) => v.id));
    const prevVertexMap = new Map(prevVertices.map((v) => [v.id, v]));

    // Detect added vertices
    for (const vertex of nextVertices) {
      if (!prevVertexIds.has(vertex.id)) {
        markVertexDirty(dirty, vertex.id);
        if (otReady) {
          queueDeviceVertexAdd(vertex as Record<string, any>, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "deviceVertex.add",
            targetId: vertex.id,
            payload: { vertex: vertex as Record<string, any> },
            canvas,
          });
        }
      }
    }

    // Detect deleted vertices
    for (const vertex of prevVertices) {
      if (!nextVertexIds.has(vertex.id)) {
        markVertexDeleted(dirty, vertex.id);
        if (otReady) {
          queueDeviceVertexDelete(vertex.id, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "deviceVertex.delete",
            targetId: vertex.id,
            payload: {},
            canvas,
          });
        }
      }
    }

    // Detect moved/updated vertices
    for (const nextVertex of nextVertices) {
      const prevVertex = prevVertexMap.get(nextVertex.id);
      if (prevVertex) {
        const posChanged =
          (prevVertex.x ?? 0) !== (nextVertex.x ?? 0) ||
          (prevVertex.yTop ?? 0) !== (nextVertex.yTop ?? 0) ||
          (prevVertex.yBottom ?? 0) !== (nextVertex.yBottom ?? 0);
        if (posChanged) {
          markVertexDirty(dirty, nextVertex.id);
          if (otReady) {
            queueDeviceVertexMove(
              nextVertex.id,
              { x: prevVertex.x ?? 0, y: prevVertex.yTop ?? 0 },
              { x: nextVertex.x ?? 0, y: nextVertex.yTop ?? 0 },
              canvas
            );
          } else {
            wsClient.sendTransientOperation({
              opType: "deviceVertex.move",
              targetId: nextVertex.id,
              payload: {
                newPos: {
                  x: nextVertex.x ?? 0,
                  y: nextVertex.yTop ?? 0,
                  yTop: nextVertex.yTop ?? 0,
                  yBottom: nextVertex.yBottom ?? 0,
                },
              },
              canvas,
            });
          }
        }
      }
    }

    // Detect route changes
    const prevRoutes = prev.routes ?? [];
    const nextRoutes2 = next.routes ?? [];
    const prevRouteIds = new Set(prevRoutes.map((r) => r.id));
    const nextRouteIds = new Set(nextRoutes2.map((r) => r.id));

    // Detect added routes
    for (const route of nextRoutes2) {
      if (!prevRouteIds.has(route.id)) {
        markRouteDirty(dirty, route.id);
        if (otReady) {
          queueRouteAdd(route as Record<string, any>, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "route.add",
            targetId: route.id,
            payload: { route: route as Record<string, any> },
            canvas,
          });
        }
      }
    }

    // Detect deleted routes
    for (const route of prevRoutes) {
      if (!nextRouteIds.has(route.id)) {
        markRouteDeleted(dirty, route.id);
        if (otReady) {
          queueRouteDelete(route.id, canvas);
        } else {
          wsClient.sendTransientOperation({
            opType: "route.delete",
            targetId: route.id,
            payload: {},
            canvas,
          });
        }
      }
    }

    // Detect route style changes
    const prevRouteStyle = prev.routeStyle;
    const nextRouteStyle = next.routeStyle;
    if (JSON.stringify(prevRouteStyle) !== JSON.stringify(nextRouteStyle)) {
      markRouteStyleDirty(dirty);
    }
  }

  function updateGraph(
    next: GraphState | ((prev: GraphState) => GraphState),
    opts?: { skipHistory?: boolean; markDirty?: boolean }
  ) {
    // Get the current state before the update for diff detection
    const prevGraphs = graphsRef.current;
    const currentForCanvas = getGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer);
    const prevGraph = normalizeGraphState(currentForCanvas);

    // Compute the next state
    const resolved =
      typeof next === "function" ? (next as any)(prevGraph) : next;
    const nextGraph = normalizeGraphState({
      ...resolved,
      routes: resolved.routes ?? routes,
      routeStyle: resolved.routeStyle ?? routeStyle,
    });

    // Track dirty entities for partial sync + queue OT operations if enabled
    // Use the correct canvas key: "master" when on master canvas, otherwise the layer ID
    const effectiveCanvas = canvasKind === "master" ? "master" : normalizedActiveLayer;
    trackGraphChanges(prevGraph, nextGraph, effectiveCanvas);

    // Update state with history tracking
    updateGraphsWithHistory(
      (prevGraphs) => {
        const prevIds = new Set(currentForCanvas.devices.map((d) => d.id));
        const addedDevices = nextGraph.devices.filter((d) => !prevIds.has(d.id));
        const deletedDeviceIds = new Set(
          currentForCanvas.devices
            .filter((d) => !nextGraph.devices.some((nd) => nd.id === d.id))
            .map((d) => d.id)
        );

        let nextGraphs = updateGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer, nextGraph);

        nextGraphs = addedDevices.reduce(
          (acc, device) => ensureDeviceInMaster(acc, device),
          nextGraphs,
        );

        // When devices are deleted, also prune orphaned connections from
        // OTHER canvases that reference those devices (prevents ghost cables).
        if (deletedDeviceIds.size > 0) {
          const pruneOrphaned = (g: GraphState): GraphState => {
            const cleaned = g.connections.filter(
              (c) => !deletedDeviceIds.has(c.from.deviceId) && !deletedDeviceIds.has(c.to.deviceId)
            );
            return cleaned.length === g.connections.length ? g : { ...g, connections: cleaned };
          };

          const currentKey = canvasKind === "master" ? "master" : normalizedActiveLayer;
          let layersChanged = false;

          // Prune master if we're NOT on master
          const prunedMaster = currentKey !== "master" ? pruneOrphaned(nextGraphs.master) : nextGraphs.master;

          // Prune all layer canvases except the current one
          const prunedLayers = Object.fromEntries(
            Object.entries(nextGraphs.layers).map(([k, g]) => {
              if (k === currentKey) return [k, g];
              const pruned = pruneOrphaned(g as GraphState);
              if (pruned !== g) layersChanged = true;
              return [k, pruned];
            })
          ) as MultiCanvasState["layers"];

          if (prunedMaster !== nextGraphs.master || layersChanged) {
            nextGraphs = { master: prunedMaster, layers: prunedLayers };
            markGraphsByCanvasDirty(dirtyStateRef.current);
          }
        }

        return nextGraphs;
      },
      opts,
    );
  }

  // ---- Phase 3B: Server-mode graph wrapper ----
  // Wraps updateGraph so that in server mode, canvas interactions also
  // dispatch commands via the CommandBus. Studio mode is unaffected.
  const getCurrentGraphRef = useCallback(() => {
    return getGraphForCanvas(graphsRef.current, canvasKind, normalizedActiveLayer);
  }, [canvasKind, normalizedActiveLayer]);

  const getMultiCanvasState = useCallback(() => graphsRef.current, []);

  const serverAwareUpdateGraph = useServerModeGraph(
    isServerMode,
    updateGraph,
    getCurrentGraphRef,
    activeCanvasKey,
    getMultiCanvasState
  );

  // ---- Phase 4B: Server-mode multi-canvas sync helper ----
  // After user-initiated updateGraphsWithHistory calls, send the full
  // multi-canvas state to the server via GRAPH_REPLACE so other clients
  // see layer operations, cross-canvas changes, and route edits.
  // IMPORTANT: Include rackLayout and drawings so the server state stays
  // complete and rack devices are not lost during collaboration sync.
  const serverSyncAfterMultiCanvasUpdate = useCallback(() => {
    const modeFromSession = sessionStorage.getItem("leonardo_mode");
    if (modeFromSession !== "server") return;
    setTimeout(async () => {
      const { serverReplaceGraph } = await import("./lib/serverModeAdapter");
      const currentGraphs = graphsRef.current;
      const masterGraph = currentGraphs.master;
      serverReplaceGraph({
        devices: masterGraph.devices ?? [],
        connections: masterGraph.connections ?? [],
        graphsByCanvas: currentGraphs,
        rackLayout: rackLayoutRef.current,
        drawings: drawingsRef.current,
      });
    }, 50);
  }, []);

  // ---- Phase 2: Operation-aware update helpers ----
  // These helpers both update local state AND queue operations for OT sync

  // Compute the effective canvas key for OT operations:
  // "master" when on master canvas, otherwise the layer ID
  const effectiveCanvasKey = canvasKind === "master" ? "master" : normalizedActiveLayer;

  /**
   * Move a device and queue the operation for OT sync.
   * Use this instead of directly updating device position when you want
   * the change to be synced via Operational Transform.
   */
  const moveDeviceWithOT = useCallback(
    (
      deviceId: string,
      oldPos: { x: number; y: number },
      newPos: { x: number; y: number },
      canvas?: string
    ) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceMove(deviceId, oldPos, newPos, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Add a device and queue the operation for OT sync.
   */
  const addDeviceWithOT = useCallback(
    (device: Device, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceAdd(device as Record<string, any>, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Delete a device and queue the operation for OT sync.
   */
  const deleteDeviceWithOT = useCallback(
    (deviceId: string, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceDelete(deviceId, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Update device properties and queue the operation for OT sync.
   */
  const updateDeviceWithOT = useCallback(
    (deviceId: string, updates: Partial<Device>, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceUpdate(deviceId, updates as Record<string, any>, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Add a connection and queue the operation for OT sync.
   */
  const addConnectionWithOT = useCallback(
    (connection: { id: string; from: any; to: any; [key: string]: any }, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueConnectionAdd(connection, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Delete a connection and queue the operation for OT sync.
   */
  const deleteConnectionWithOT = useCallback(
    (connectionId: string, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueConnectionDelete(connectionId, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Add a device vertex and queue the operation for OT sync.
   */
  const addDeviceVertexWithOT = useCallback(
    (vertex: DeviceVertex, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceVertexAdd(vertex as Record<string, any>, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Move a device vertex and queue the operation for OT sync.
   */
  const moveDeviceVertexWithOT = useCallback(
    (
      vertexId: string,
      oldPos: { x: number; y: number },
      newPos: { x: number; y: number },
      canvas?: string
    ) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceVertexMove(vertexId, oldPos, newPos, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  /**
   * Delete a device vertex and queue the operation for OT sync.
   */
  const deleteDeviceVertexWithOT = useCallback(
    (vertexId: string, canvas?: string) => {
      // Queue the operation for OT sync
      if (operationQueue.isReady()) {
        queueDeviceVertexDelete(vertexId, canvas || effectiveCanvasKey);
      }
    },
    [effectiveCanvasKey]
  );

  async function assignDeviceToLayerFromMaster(deviceId: string, layer: CanvasLayerId) {
    console.log("[assignDeviceToLayerFromMaster] request", { deviceId, layer });

    // Get current state to check if ports need to be fetched
    let needsPortFetch = false;
    let deviceNetboxId: number | null = null;

    // Check if the device needs lazy port loading
    updateGraphsWithHistory((prev) => {
      const sourceDevice = prev.master.devices.find((d) => d.id === deviceId);
      if (sourceDevice && (sourceDevice.ports === null || sourceDevice.ports === undefined)) {
        needsPortFetch = true;
        deviceNetboxId = sourceDevice.netboxId != null ? Number(sourceDevice.netboxId) : null;
      }
      return prev; // No change yet
    }, { skipHistory: true, markDirty: false });

    // If ports need to be fetched from NetBox, do it only when activated
    if (needsPortFetch && deviceNetboxId && netboxActivated) {
      console.log("[assignDeviceToLayerFromMaster] lazy-loading ports for device", deviceId, "netboxId:", deviceNetboxId);
      try {
        const ports = await fetchDevicePorts(deviceNetboxId);
        console.log("[assignDeviceToLayerFromMaster] fetched", ports.length, "ports for device", deviceId);

        // Update the device in master with the fetched ports
        updateGraphsWithHistory((prev) => {
          const deviceIndex = prev.master.devices.findIndex((d) => d.id === deviceId);
          if (deviceIndex === -1) return prev;

          const updatedDevices = [...prev.master.devices];
          updatedDevices[deviceIndex] = {
            ...updatedDevices[deviceIndex],
            ports: ports.map((p) => ({
              id: p.id,
              name: p.name,
              type: p.type || "GEN",
              direction: p.direction || "IN",
            })),
          };

          return {
            ...prev,
            master: {
              ...prev.master,
              devices: updatedDevices,
            },
          };
        }, { skipHistory: true, markDirty: false });
      } catch (err) {
        console.error("[assignDeviceToLayerFromMaster] failed to fetch ports:", err);
        // Continue without ports - they'll show as empty
      }
    }

    // Now perform the actual assignment
    updateGraphsWithHistory((prev) => {
      const mc = prev;
      const sourceDevice = mc.master.devices.find((d) => d.id === deviceId);
      console.log("[assignDeviceToLayerFromMaster] sourceDevice", sourceDevice);
      if (!sourceDevice) {
        console.warn("[assignDeviceToLayerFromMaster] device not in master.devices", deviceId);
        return mc;
      }

      const targetGraph = mc.layers[layer];
      if (!targetGraph) {
        console.warn("[assignDeviceToLayerFromMaster] missing target layer", layer);
        return mc;
      }

      console.log(
        "[assignDeviceToLayerFromMaster] before count",
        targetGraph.devices.length,
      );

      if (targetGraph.devices.some((d) => d.id === deviceId)) {
        console.log("[assignDeviceToLayerFromMaster] already present on layer");
        return mc; // already there
      }

      const index = targetGraph.devices.length;
      const columns = 6;
      const col = index % columns;
      const row = Math.floor(index / columns);
      const offsetX = col * 260;
      const offsetY = row * 180;

      // Place devices relative to default area center if set, otherwise use fixed origin
      const area = defaultArea;
      const gridW = columns * 260;
      const gridH = 180; // approximate single-row height for centering
      const baseX = area ? area.x - gridW / 2 : 80;
      const baseY = area ? area.y - gridH / 2 : 80;

      const placedDevice: Device = {
        ...sourceDevice,
        x: baseX + offsetX,
        y: baseY + offsetY,
        netbox: netboxActivated ? buildNetboxSnapshot(sourceDevice) : sourceDevice.netbox,
      };

      const nextGraph: GraphState = {
        ...targetGraph,
        devices: [...targetGraph.devices, placedDevice],
      };

      console.log(
        "[assignDeviceToLayerFromMaster] after count",
        nextGraph.devices.length,
      );

      return {
        ...mc,
        layers: {
          ...mc.layers,
          [layer]: nextGraph,
        },
      };
    });
    serverSyncAfterMultiCanvasUpdate();
  }

  function setCurrentGraph(next: GraphState | ((g: GraphState) => GraphState)) {
    updateGraphsWithHistory((prev) => {
      const current = getGraphForCanvas(prev, canvasKind, normalizedActiveLayer);
      const updated =
        typeof next === "function" ? (next as (g: GraphState) => GraphState)(current) : next;
      const prevIds = new Set(current.devices.map((d) => d.id));
      const addedDevices = updated.devices.filter((d) => !prevIds.has(d.id));

      const nextGraphs = updateGraphForCanvas(prev, canvasKind, normalizedActiveLayer, updated);

      return addedDevices.reduce(
        (acc, device) => ensureDeviceInMaster(acc, device),
        nextGraphs,
      );
    });
    serverSyncAfterMultiCanvasUpdate();
  }

  const setGraph = serverAwareUpdateGraph;

  const handleOpenInLayer = useCallback(
    (deviceId: string, layer: CanvasLayerId) => {
      setCanvasView("layer", layer);

      updateGraphsWithHistory((prev) => {
        const mc = prev;
        const target = mc.layers[layer];
        if (!target) return mc;

        const already = target.devices.some((d) => d.id === deviceId);
        if (already) return mc;

        const sourceDevice =
          mc.master.devices.find((d) => d.id === deviceId) ??
          getGraphForCanvas(mc, canvasKind, normalizedActiveLayer).devices.find((d) => d.id === deviceId);
        if (!sourceDevice) return mc;

        const usedNames = new Set<string>();
        const addUsedNames = (graph: GraphState) => {
          graph.devices.forEach((d) => usedNames.add(d.customName ?? d.id));
        };
        addUsedNames(mc.master);
        Object.values(mc.layers).forEach((layerGraph) => addUsedNames(layerGraph as GraphState));

        const baseName = sourceDevice.customName ?? sourceDevice.id;
        const customName = nextDeviceId(baseName, Array.from(usedNames));
        const cloned = {
          ...cloneDeviceForCanvas(sourceDevice, {
            offset: { x: 40, y: 40 },
          }),
          customName,
        };
        return {
          ...mc,
          layers: {
            ...mc.layers,
            [layer]: {
              ...target,
              devices: [...target.devices, cloned],
            },
          },
        };
      });
      serverSyncAfterMultiCanvasUpdate();
    },
    [canvasKind, normalizedActiveLayer, serverSyncAfterMultiCanvasUpdate, setCanvasView, updateGraphsWithHistory]
  );
  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectedCableIds(new Set());
    setSelectedVertexIds(new Set());
    setFocusedPorts([]);
    setSelectedBaySectionIdx(null);
  }, []);

  const clearFocusedPorts = useCallback(() => setFocusedPorts([]), []);

  const deselectVertex = useCallback(() => setSelectedVertexIds(new Set()), []);

    const deselectConnections = useCallback(() => {
      setSelectedCableIds(new Set());
      setFocusedPorts([]);
    }, []);

    const handleMasterDeviceSelected = useCallback(
      (deviceId: string | null) => {
        deselectConnections();
        deselectVertex();
        setSelectedIds(deviceId ? new Set([deviceId]) : new Set());
      },
      [deselectConnections, deselectVertex],
    );

    const focusDeviceInMasterRack = useCallback(
      (deviceId: string) => {
        const rackMatch = rackLayout.racks.find((r) => r.devices.some((d) => d.deviceId === deviceId));
        if (!rackMatch) return;
        setFocusedRack({ rackId: rackMatch.id, deviceId });
        setCanvasView("master", activeLayerRef.current ?? activeLayer);
        handleMasterDeviceSelected(deviceId);
      },
      [activeLayer, handleMasterDeviceSelected, rackLayout.racks, setCanvasView],
    );

  // Use a ref so the Canvas `onChange` callback is truly stable.
  // Without this, the duplicate-ID-fix useEffect in Canvas.tsx re-runs on
  // every render (because its `[graph, onChange]` dep sees a new function),
  // which can overwrite the graph with stale closure values during rebuild.
  const serverAwareUpdateGraphRef = useRef(serverAwareUpdateGraph);
  serverAwareUpdateGraphRef.current = serverAwareUpdateGraph;

  const onCanvasChange = useCallback(
    (next: GraphState, opts?: { skipHistory?: boolean; markDirty?: boolean }) =>
      serverAwareUpdateGraphRef.current(next, opts),
    []
  );

  const handleSelectedVerticesChange = useCallback(
    (ids: Set<string>, opts?: { preserveDevices?: boolean; preserveConnections?: boolean }) => {
      if (!opts?.preserveDevices) {
        setSelectedIds(new Set());
      }
      if (!opts?.preserveConnections) {
        setSelectedCableIds(new Set());
      }
      setSelectedVertexIds(new Set(ids));
    },
    []
  );

  const handleSelectVertex = handleSelectedVerticesChange;

  useEffect(() => {
    const available = new Set((graph.deviceVertices ?? []).map((v) => v.id));
    setSelectedVertexIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => available.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [graph.deviceVertices]);

  function updateRoutes(
    next: RouteShape[] | ((prev: RouteShape[]) => RouteShape[]),
    opts?: { skipHistory?: boolean }
  ) {
    const resolved = typeof next === "function" ? (next as any)(routes) : next;
    updateGraphsWithHistory(
      (prevGraphs) => {
        const current = normalizeGraphState(getGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer));
        const updated = { ...current, routes: resolved };
        return updateGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer, updated);
      },
      opts,
    );
    setRoutes(resolved);
    serverSyncAfterMultiCanvasUpdate();
  }

  function updateRouteStyle(
    next: RouteStyle | ((prev: RouteStyle) => RouteStyle),
    opts?: { skipHistory?: boolean }
  ) {
    const resolved = typeof next === "function" ? (next as any)(routeStyle) : next;
    updateGraphsWithHistory(
      (prevGraphs) => {
        const current = normalizeGraphState(getGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer));
        const updated = { ...current, routeStyle: resolved };
        return updateGraphForCanvas(prevGraphs, canvasKind, normalizedActiveLayer, updated);
      },
      opts,
    );
    setRouteStyle(resolved);
    serverSyncAfterMultiCanvasUpdate();
  }

  const emitDeviceVertex = useCallback(
    (deviceId: string, side: VertexSide) => {
      let nextSelected: string | null = null;
      serverAwareUpdateGraph((prev) => {
        const base = normalizeGraphState(prev);
        const device = base.devices.find((d) => d.id === deviceId);
        if (!device) return base;

        const vertices = base.deviceVertices ?? [];
        const existing = vertices.find((v) => v.deviceId === deviceId && v.side === side);
        if (existing) {
          nextSelected = existing.id;
          return base;
        }

        const offset = 40;
        const width = device.w ?? 160;
        const height = device.h ?? 80;
        const yTop = device.y ?? 0;
        const yBottom = yTop + height;
        const x =
          side === "right" ? (device.x ?? 0) + width + offset : (device.x ?? 0) - offset;

        const vertex: DeviceVertex = {
          id: mkUid(),
          deviceId,
          side,
          x,
          yTop,
          yBottom,
        };

        nextSelected = vertex.id;
        return { ...base, deviceVertices: [...vertices, vertex] };
      });

      if (nextSelected) {
        setSelectedIds(new Set());
        setSelectedCableIds(new Set());
        setSelectedVertexIds(new Set([nextSelected]));
      }
    },
    [setSelectedCableIds, setSelectedIds, serverAwareUpdateGraph]
  );

  const handleCreateVertexConnections = useCallback(
    async (payload: Parameters<typeof createConnectionsFromVertexMapping>[1]) => {
      // Track new connection IDs so we can apply pointer mode if requested.
      let newConnectionIds: string[] = [];
      serverAwareUpdateGraph((g) => {
        const normalized = normalizeGraphState(g);
        const oldIds = new Set((normalized.connections ?? []).map((c) => c.id));
        const result = createConnectionsFromVertexMapping(normalized, payload);
        newConnectionIds = (result.connections ?? [])
          .filter((c) => !oldIds.has(c.id))
          .map((c) => c.id);
        return result;
      });

      // If "pointer" mode was selected, add the new connections to pointerCableIds
      if (payload.renderMode === "pointer" && newConnectionIds.length > 0) {
        setPointerCableIds((prev) => {
          const next = new Set(prev);
          for (const id of newConnectionIds) next.add(id);
          return next;
        });
      }

      // Register cables with the backend for label tracking + SoT DB sync.
      // Only when a label prefix is provided (cables require a prefix for
      // the backend labelling system).
      const hasPrefix = !!payload.labelPrefix.trim();
      const projectId = getSessionProjectId();
      if (projectId && hasPrefix) {
        const items: BulkCableItem[] = [];
        let n = payload.startNumber;
        for (const row of payload.mapping) {
          if (!row.targetPortId) continue;
          const label = (row.targetLabel || "").trim() ||
            `${payload.labelPrefix}${String(n).padStart(4, "0")}`;
          n += 1;
          items.push({
            connectionType: "SDI",
            a: { deviceId: payload.sourceDeviceId, portId: row.sourcePortId },
            b: {
              deviceId: (() => {
                const vId = row.targetVertexId ?? payload.targetVertexId;
                const v = (graph.deviceVertices ?? []).find((vv) => vv.id === vId);
                return v?.deviceId ?? "";
              })(),
              portId: row.targetPortId ?? undefined,
            },
            label,
            prefix: payload.labelPrefix,
          });
        }
        if (items.length > 0) {
          await bulkRegisterCables(projectId, items);
        }
      }
    },
    [serverAwareUpdateGraph, graph.deviceVertices, setPointerCableIds]
  );

  const handleDeleteVertices = useCallback(
    (vertexIds: Set<string>) => {
      if (!vertexIds.size) return;

      let remainingIds: Set<string> | null = null;
      const removeIds = new Set(vertexIds);

      serverAwareUpdateGraph((g) => {
        const base = normalizeGraphState(g);
        const nextVertices = (base.deviceVertices ?? []).filter((v) => !removeIds.has(v.id));
        const nextConnections = (base.connections ?? []).filter(
          (c) => !removeIds.has(c.sourceVertexId ?? "") && !removeIds.has(c.targetVertexId ?? "")
        );
        remainingIds = new Set(nextConnections.map((c) => c.id));
        return { ...base, deviceVertices: nextVertices, connections: nextConnections };
      });

      if (remainingIds) {
        setSelectedCableIds((prev) => {
          const next = new Set<string>();
          prev.forEach((id) => {
            if (remainingIds && remainingIds.has(id)) next.add(id);
          });
          return next;
        });
      }

      setSelectedVertexIds((prev) => {
        const next = new Set(prev);
        removeIds.forEach((id) => next.delete(id));
        return next;
      });
    },
    [setSelectedCableIds, serverAwareUpdateGraph]
  );

  const handleDeleteVertex = useCallback(
    (vertexId: string) => handleDeleteVertices(new Set([vertexId])),
    [handleDeleteVertices]
  );

  function renameConnectionLabel(connId: string, label: string) {
    const trimmed = (label ?? "").trim();
    serverAwareUpdateGraph((g) => ({
      ...g,
      connections: g.connections.map((c: any) =>
        c.id === connId ? { ...c, label: trimmed } : c
      ),
    }));
  }

  /**
   * After undo/redo restores a snapshot, diff the before/after states across
   * all canvases and broadcast the changes to other collaborators via
   * trackGraphChanges (which queues OT operations + marks entities dirty).
   *
   * Called from a useEffect (not the keyboard handler) to ensure we always
   * have fresh, non-stale function references for trackGraphChanges/wsClient.
   */
  function syncUndoRedoChanges(
    beforeGraphs: MultiCanvasState,
    afterGraphs: MultiCanvasState
  ) {
    const emptyGraph: GraphState = { devices: [], connections: [], deviceVertices: [], routes: [] };

    // Track changes on the master canvas
    trackGraphChanges(
      normalizeGraphState(beforeGraphs.master),
      normalizeGraphState(afterGraphs.master),
      "master"
    );

    // Track changes on every layer canvas that existed before or after
    const allLayerIds = new Set([
      ...Object.keys(beforeGraphs.layers),
      ...Object.keys(afterGraphs.layers),
    ]);
    for (const layerId of allLayerIds) {
      const lid = layerId as keyof typeof beforeGraphs.layers;
      const beforeLayer = normalizeGraphState(beforeGraphs.layers[lid] ?? emptyGraph);
      const afterLayer = normalizeGraphState(afterGraphs.layers[lid] ?? emptyGraph);
      trackGraphChanges(beforeLayer, afterLayer, layerId);
    }
  }

  // Process pending undo/redo sync AFTER React has applied the state update.
  // This runs with current (non-stale) function references and ensures
  // trackGraphChanges correctly marks entities dirty and queues OT operations
  // so that other collaborators see the undo/redo changes in real-time.
  useEffect(() => {
    const sync = pendingUndoRedoSync.current;
    if (!sync) return;
    pendingUndoRedoSync.current = null;

    // Broadcast entity-level changes (connections, devices, vertices, routes)
    syncUndoRedoChanges(sync.before, sync.after);

    // Also mark graphsByCanvas dirty as a failsafe — ensures the next auto-save
    // includes the full graph state, even if entity-level dirty tracking has a
    // gap (e.g. due to race with an in-flight save clearing snapshot items).
    markGraphsByCanvasDirty(dirtyStateRef.current);

    // Sync SoT DB cables on undo/redo: restore deleted cables or re-delete restored ones
    const collectConnLabels = (mc: MultiCanvasState): Set<string> => {
      const labels = new Set<string>();
      const scan = (g: GraphState) => { for (const c of g.connections) { if (c.label) labels.add(c.label); } };
      scan(mc.master);
      for (const g of Object.values(mc.layers)) scan(g as GraphState);
      return labels;
    };
    const beforeLabels = collectConnLabels(sync.before);
    const afterLabels = collectConnLabels(sync.after);
    // Labels restored by undo → re-create SoT cables from cache
    const restoredLabels = [...afterLabels].filter((l) => !beforeLabels.has(l));
    for (const label of restoredLabels) {
      const cached = deletedSotCablesCache.current.get(label);
      if (cached) {
        deletedSotCablesCache.current.delete(label);
        const { id: _id, ...data } = cached;
        createSotCable(data as Parameters<typeof createSotCable>[0]).catch((err) =>
          console.warn("[cable-undo] SoT cable restore failed:", err)
        );
      }
    }
    // Labels removed by redo → delete SoT cables again
    const removedLabels = [...beforeLabels].filter((l) => !afterLabels.has(l));
    if (removedLabels.length > 0 && currentProjectId) {
      fetchSotCables({ project_id: currentProjectId }).then((allCables) => {
        const labelSet = new Set(removedLabels);
        const matching = allCables.filter((c) => c.label && labelSet.has(c.label));
        for (const cable of matching) {
          if (cable.label) deletedSotCablesCache.current.set(cable.label, cable);
          deleteSotCable(cable.id).catch((err) =>
            console.warn("[cable-redo] SoT cable delete failed:", err)
          );
        }
      }).catch((err) =>
        console.warn("[cable-redo] SoT cable lookup failed:", err)
      );
    }
  }, [graphs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        if (undoStack.current.length) {
          const prev = undoStack.current.pop()!;
          // Capture the state BEFORE undo via ref (always current, no stale closure)
          const beforeGraphs = graphsRef.current;
          pendingUndoRedoSync.current = { before: beforeGraphs, after: prev.graphs };
          redoStack.current.push({
            graphs: cloneMultiCanvasState(beforeGraphs),
            drawings: cloneDrawingsState(drawingsRef.current),
          });
          applyGraphsState(prev.graphs);
          setDrawings(prev.drawings);
          // In server mode, push the undone state to the server
          const undoMode = sessionStorage.getItem("leonardo_mode");
          if (undoMode === "server") {
            const undoneGraph = getGraphForCanvas(prev.graphs, canvasKind, normalizedActiveLayer);
            import("./lib/serverModeAdapter").then(({ serverReplaceGraph: replaceGraph }) => {
              replaceGraph({
                devices: undoneGraph.devices,
                connections: undoneGraph.connections,
                graphsByCanvas: prev.graphs,
                rackLayout: rackLayoutRef.current,
                drawings: drawingsRef.current,
              });
            });
          }
        }
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        if (redoStack.current.length) {
          const nxt = redoStack.current.pop()!;
          // Capture the state BEFORE redo via ref (always current, no stale closure)
          const beforeGraphs = graphsRef.current;
          pendingUndoRedoSync.current = { before: beforeGraphs, after: nxt.graphs };
          undoStack.current.push({
            graphs: cloneMultiCanvasState(beforeGraphs),
            drawings: cloneDrawingsState(drawingsRef.current),
          });
          applyGraphsState(nxt.graphs);
          setDrawings(nxt.drawings);
          // In server mode, push the redone state to the server
          const redoMode = sessionStorage.getItem("leonardo_mode");
          if (redoMode === "server") {
            const redoneGraph = getGraphForCanvas(nxt.graphs, canvasKind, normalizedActiveLayer);
            import("./lib/serverModeAdapter").then(({ serverReplaceGraph: replaceGraph }) => {
              replaceGraph({
                devices: redoneGraph.devices,
                connections: redoneGraph.connections,
                graphsByCanvas: nxt.graphs,
                rackLayout: rackLayoutRef.current,
                drawings: drawingsRef.current,
              });
            });
          }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        setClipboard(copySelectedDevices(graph, selectedIds));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        if (!clipboard.length) return;
        serverAwareUpdateGraph(pasteDevices(graph, clipboard));
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        // Delete selected drawings first (if in drawing mode)
        if (selectedDrawingIds.size && drawingMode) {
          e.preventDefault();
          updateDrawingsWithHistory((d) => removeDrawingObjects(d, selectedDrawingIds));
          setSelectedDrawingIds(new Set());
          return;
        }
        // Combined deletion: handle vertices, devices, and cables in a single
        // graph update to avoid stale-closure overwrites and ensure SoT DB cleanup
        // runs for ALL removed connections regardless of selection mix.
        const hasVertices = selectedVertexIds.size > 0;
        const hasDevices = selectedIds.size > 0;
        const hasCables = selectedCableIds.size > 0;

        if (hasVertices || hasDevices || hasCables) {
          e.preventDefault();
          // Stop propagation so Canvas.tsx's bubble-phase handler doesn't
          // double-process the same Delete event with a stale graph snapshot.
          e.stopPropagation();

          const vertexIdsToRemove = new Set(selectedVertexIds);
          const deviceIdsToRemove = new Set(selectedIds);
          const cableIdsToRemove = new Set(selectedCableIds);

          // Collect cable labels BEFORE modifying the graph (for SoT DB cleanup)
          const cableLabelsToDelete: string[] = [];

          if (hasVertices) {
            graph.connections
              .filter(
                (c) =>
                  (vertexIdsToRemove.has(c.sourceVertexId ?? "") ||
                    vertexIdsToRemove.has(c.targetVertexId ?? "")) &&
                  c.label
              )
              .forEach((c) => cableLabelsToDelete.push(c.label!));
          }

          if (hasCables) {
            graph.connections
              .filter((c) => cableIdsToRemove.has(c.id) && c.label)
              .forEach((c) => cableLabelsToDelete.push(c.label!));
          }

          if (hasDevices) {
            graph.connections
              .filter(
                (c) =>
                  (deviceIdsToRemove.has(c.from.deviceId) ||
                    deviceIdsToRemove.has(c.to.deviceId)) &&
                  c.label
              )
              .forEach((c) => cableLabelsToDelete.push(c.label!));
          }

          // Single graph update combining all deletions
          serverAwareUpdateGraph((g) => {
            let result = normalizeGraphState(g);

            // 1. Remove vertices and connections referencing them
            if (hasVertices) {
              result = {
                ...result,
                deviceVertices: (result.deviceVertices ?? []).filter(
                  (v) => !vertexIdsToRemove.has(v.id)
                ),
                connections: (result.connections ?? []).filter(
                  (c) =>
                    !vertexIdsToRemove.has(c.sourceVertexId ?? "") &&
                    !vertexIdsToRemove.has(c.targetVertexId ?? "")
                ),
              };
            }

            // 2. Remove directly selected cables/connections
            if (hasCables) {
              result = {
                ...result,
                connections: result.connections.filter(
                  (c) => !cableIdsToRemove.has(c.id)
                ),
              };
            }

            // 3. Remove devices and cascade (connections, vertices for deleted devices)
            if (hasDevices) {
              result = deleteSelectedDevices(result, deviceIdsToRemove);
            }

            return result;
          });

          // Clear all selections
          if (hasVertices) setSelectedVertexIds(new Set());
          if (hasCables) setSelectedCableIds(new Set());
          if (hasDevices) setSelectedIds(new Set());

          // Clean up cables from SoT DB and cache for undo
          const uniqueLabels = [...new Set(cableLabelsToDelete)];
          if (uniqueLabels.length > 0 && currentProjectId) {
            bulkDeleteCables(currentProjectId, uniqueLabels).catch((err) =>
              console.warn("[cable-delete] SoT DB cleanup failed:", err)
            );
            // Also delete matching SoT DB cables and cache them for undo
            fetchSotCables({ project_id: currentProjectId })
              .then((allCables) => {
                const labelSet = new Set(uniqueLabels);
                const matching = allCables.filter(
                  (c) => c.label && labelSet.has(c.label)
                );
                for (const cable of matching) {
                  if (cable.label)
                    deletedSotCablesCache.current.set(cable.label, cable);
                  deleteSotCable(cable.id).catch((err) =>
                    console.warn("[cable-delete] SoT cable delete failed:", err)
                  );
                }
              })
              .catch((err) =>
                console.warn("[cable-delete] SoT cable lookup failed:", err)
              );
          }
        }
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, { capture: true } as any);
  }, [
    clipboard,
    graph,
    handleDeleteVertex,
    handleDeleteVertices,
    routes,
    routeStyle,
    selectedIds,
    selectedVertexIds,
    selectedCableIds,
    selectedDrawingIds,
    drawingMode,
    updateDrawingsWithHistory,
    currentProjectId,
  ]);

  useEffect(() => {
    if (mode !== "pan") {
      lastNonPanTool.current = mode;
      if (!spacePanActive.current) {
        previousToolBeforePan.current = null;
      }
    }
  }, [mode]);

  // Clear video flow highlight when leaving videoFlow mode
  useEffect(() => {
    if (mode !== "videoFlow") {
      setVideoFlowHighlight(null);
    }
  }, [mode]);

  // Clear drawing mode when not on layer canvas
  useEffect(() => {
    if (canvasKind !== "layer") {
      setDrawingMode(false);
      setSelectedDrawingIds(new Set());
    }
  }, [canvasKind]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;

      const key = e.key.toLowerCase();

      if (e.ctrlKey || e.metaKey) return;

      if (key === "escape") {
        if (spacePanActive.current) {
          spacePanActive.current = false;
          const prev = previousToolBeforePan.current;
          if (mode === "pan" && prev && prev !== "pan") {
            setMode(prev);
          }
          previousToolBeforePan.current = null;
        }
        setAbortCanvasToken((tok) => tok + 1);
        setSelectedIds(new Set());
        setSelectedCableIds(new Set());
        return;
      }

      if (e.key === " " && !e.repeat) {
        if (mode !== "pan") {
          spacePanActive.current = true;
          previousToolBeforePan.current = mode;
          setMode("pan");
          e.preventDefault();
        }
        return;
      }

      if (key === "z") {
        e.preventDefault();
        if (spacePanActive.current) return;
        if (mode === "pan") {
          const fallback =
            lastNonPanTool.current === "pan" ? "selectAll" : lastNonPanTool.current || "selectAll";
          setMode(fallback);
        } else {
          setMode("pan");
        }
        return;
      }

      if (canvasKind === "layer") {
        const selectedDeviceId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;

        if (key === "i" && selectedDeviceId) {
          e.preventDefault();
          emitDeviceVertex(selectedDeviceId, "left");
          return;
        }

        if (key === "o" && selectedDeviceId) {
          e.preventDefault();
          emitDeviceVertex(selectedDeviceId, "right");
          return;
        }

        if (key === "h") {
          e.preventDefault();
          setHideVertexLines(!hideVertexLines);
          return;
        }
      }

      if (key === "v") setMode("selectAll");
      if (key === "d") setMode("selectDevices");
      if (key === "c") setMode("selectCables");
      if (key === "f") setMode("selectVertices");
      if (key === "r") {
        e.preventDefault();
        setMode("routeDraw");
      }
      if (key === "e") setMode("routePick");
      if (key === "g") {
        setMode("vertexConnect");
        setVertexConnectOpen(true);
      }
      if (key === "y") {
        setMode("crossPoints");
        setCrossPointsModalOpen(true);
      }
      if (key === "n") {
        setMode("networkConfig");
        setNetworkConfigModalOpen(true);
      }
      if (key === "u") {
        setMode("videoFlow");
      }
      // Drawing mode toggle (P for Paint/Pencil) - only on layer canvases
      if (key === "p" && canvasKind === "layer") {
        e.preventDefault();
        setDrawingMode((prev) => !prev);
        if (!drawingMode) {
          setDrawingTool("select");
          setSelectedDrawingIds(new Set());
        }
      }
      // Escape exits drawing mode
      if (key === "Escape" && drawingMode) {
        setDrawingMode(false);
        setSelectedDrawingIds(new Set());
      }
      // Drawing tool shortcuts when in drawing mode
      if (drawingMode) {
        if (key === "v") { setDrawingTool("select"); e.preventDefault(); }
        if (key === "r") { setDrawingTool("rectangle"); e.preventDefault(); }
        if (key === "s") { setDrawingTool("shape"); e.preventDefault(); }
        if (key === "t") { setDrawingTool("textbox"); e.preventDefault(); }
        if (key === "a") { setDrawingTool("arrow"); e.preventDefault(); }
        if (key === "l") { setDrawingTool("line"); e.preventDefault(); }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;

      if (e.key === " ") {
        if (spacePanActive.current) {
          spacePanActive.current = false;
          const prev = previousToolBeforePan.current;
          if (mode === "pan") {
            const fallback =
              prev && prev !== "pan"
                ? prev
                : lastNonPanTool.current === "pan"
                  ? "selectAll"
                  : lastNonPanTool.current || "selectAll";
            setMode(fallback);
          }
          previousToolBeforePan.current = null;
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    canvasKind,
    emitDeviceVertex,
    hideVertexLines,
    mode,
    selectedIds,
    setHideVertexLines,
    drawingMode,
  ]);

  const handleSaveFile = () => saveProject(graph, "project.json");

  const nbRoleOptions = useMemo(
    () => [
      { value: "", label: "— select —" },
      ...nbRolesList.map((r) => ({
        value: String(r.id ?? r.slug ?? r.name ?? ""),
        label: r.name || r.slug || "",
      })),
      { value: "__custom__", label: "Custom …" },
    ],
    [nbRolesList]
  );

  const nbManufacturerOptions = useMemo(
    () => [
      { value: "", label: "— select —" },
      ...nbMfgsList.map((m) => ({ value: String(m.id ?? m.name ?? ""), label: m.name })),
      { value: "__custom__", label: "Custom …" },
    ],
    [nbMfgsList]
  );

  const nbDeviceTypeOptions = useMemo(
    () => [
      { value: "", label: "— select —" },
      ...nbTypesList.map((t) => ({ value: String(t.id ?? t.slug ?? t.model ?? ""), label: t.model || t.slug || "" })),
      { value: "__custom__", label: "Custom …" },
    ],
    [nbTypesList]
  );

  const selectedDeviceRackMeta = useMemo(() => {
    const id = Array.from(selectedIds)[0];
    const dev = graph.devices.find((d) => d.id === id);
    if (!dev) {
      return { siteSlug: "", rackValue: "", rackLabel: "" };
    }
    const netboxMeta = dev.netbox || {};
    const siteSlug =
      netboxMeta.siteSlug ||
      netboxMeta.site?.slug ||
      (dev as any).siteSlug ||
      (dev as any).site ||
      "";
    const rackValueRaw =
      netboxMeta.rackId ??
      netboxMeta.rack?.id ??
      (typeof netboxMeta.position === "object" && netboxMeta.position ? netboxMeta.position.rackId : undefined) ??
      netboxMeta.placement?.rackId ??
      (dev as any).__nb_rack ??
      null;
    const rackValue = rackValueRaw != null ? String(rackValueRaw) : "";
    const rackLabel =
      netboxMeta.rackName ||
      netboxMeta.rack?.name ||
      (typeof netboxMeta.position === "object" && netboxMeta.position ? netboxMeta.position.rackName : undefined) ||
      netboxMeta.placement?.rackName ||
      (dev as any).__nb_rack_name ||
      rackValue ||
      "";
    return { siteSlug, rackValue, rackLabel };
  }, [graph.devices, selectedIds]);

  const selectedDeviceRacks = useMemo(
    () => selectedDeviceRackMeta.siteSlug
      ? (nbRacksBySite[selectedDeviceRackMeta.siteSlug] ?? [])
      : [],
    [nbRacksBySite, selectedDeviceRackMeta.siteSlug]
  );

  const nbRackOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [
      { value: "", label: "— select —" },
      ...selectedDeviceRacks.map((r) => ({
        value: String(r.id ?? r.slug ?? r.name ?? ""),
        label: r.name || r.slug || `Rack ${r.id}`,
      })),
    ];

    const hasCurrent =
      !!selectedDeviceRackMeta.rackValue &&
      opts.some((o) => o.value === selectedDeviceRackMeta.rackValue);
    if (!hasCurrent && selectedDeviceRackMeta.rackValue) {
      opts.push({
        value: selectedDeviceRackMeta.rackValue,
        label: selectedDeviceRackMeta.rackLabel || selectedDeviceRackMeta.rackValue,
      });
    }
    return opts;
  }, [selectedDeviceRackMeta.rackLabel, selectedDeviceRackMeta.rackValue, selectedDeviceRacks]);

  const selectedDevicePlacement = useMemo(() => {
    const id = selectedIds.size ? Array.from(selectedIds)[0] : null;
    if (!id) return null;
    const rack = rackLayout.racks.find((r) => r.devices.some((d) => d.deviceId === id));
    if (!rack) return null;
    const placement =
      rack.devices.find((d) => d.deviceId === id && !(d as any).isGhost) ||
      rack.devices.find((d) => d.deviceId === id);
    if (!placement) return null;
    return {
      rackId: rack.netboxRackId ?? rack.id,
      rackName: rack.name,
      face: placement.face,
      uStart: placement.uStart,
      uEnd: placement.uStart + (placement.height ?? 1) - 1,
    };
  }, [rackLayout.racks, selectedIds]);

  const updateDeviceNetboxMeta = useCallback(
    (deviceId: string, patch: Partial<Device["netbox"]>) => {
      serverAwareUpdateGraph((g) => {
        const idx = g.devices.findIndex((d) => d.id === deviceId);
        if (idx < 0) return g;
        const target = g.devices[idx];
        const mergedNetbox = { ...(target.netbox ?? {}), ...patch } as Device["netbox"];
        const devices = g.devices.slice();
        devices[idx] = { ...target, netbox: mergedNetbox };
        return { ...g, devices };
      });
    },
    [serverAwareUpdateGraph],
  );

  const readDeviceUnitHeight = useCallback((device: any): number | null => {
    if (!device) return null;
    const explicit = device.uHeight ?? device.unitHeight ?? device.unit_height ?? device.u_height;
    const nbDeviceTypeHeight = device.__nb_device_type?.u_height ?? device.__nb_device_type?.unit_height;
    const deviceTypeHeight = device.device_type?.u_height ?? device.device_type?.unit_height ?? device.u_height;
    const height = explicit ?? nbDeviceTypeHeight ?? deviceTypeHeight;
    if (typeof height === "number") return height;
    if (height != null && !Number.isNaN(Number(height))) return Number(height);
    return null;
  }, []);

  const updateDeviceUnitHeight = useCallback(
    (deviceId: string, rawHeight: number) => {
      const nextHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.round(rawHeight) : 1;

      let rackChangeApplied = false;
      let rackHasPlacement = false;
      handleRackLayoutChange((prev) => {
        let changed = false;
        const nextRacks = (prev.racks || []).map((rack) => {
          if (!rack.devices?.some((d) => d.deviceId === deviceId)) return rack;
          rackHasPlacement = true;
          const realSlots = (rack.devices || []).filter((d) => !(d as any).isGhost);
          let rackChanged = false;
          const updatedDevices = (rack.devices || []).map((slot) => {
            if (slot.deviceId !== deviceId) return slot;
            const newEnd = slot.uStart + nextHeight - 1;
            if (rack.uHeight && newEnd > rack.uHeight) return slot;
            const overlaps = realSlots.some((other) => {
              if (other.deviceId === slot.deviceId) return false;
              if (other.face !== slot.face) return false;
              const aStart = other.uStart;
              const aEnd = other.uStart + other.height - 1;
              const bStart = slot.uStart;
              const bEnd = newEnd;
              return aStart <= bEnd && bStart <= aEnd;
            });
            if (overlaps) return slot;
            rackChanged = true;
            return { ...slot, height: nextHeight };
          });

          if (!rackChanged) return rack;
          changed = true;
          return { ...rack, devices: updatedDevices };
        });

        if (changed) {
          rackChangeApplied = true;
          return { ...prev, racks: nextRacks };
        }
        return prev;
      });

      // If the device is racked and the height change could not be applied (overlap/overflow), keep graphs unchanged.
      const shouldUpdateGraphHeight = !rackHasPlacement || rackChangeApplied;
      if (!shouldUpdateGraphHeight) return;

      updateGraphsWithHistory((prev) => {
        const updateGraphHeights = (graph: GraphState): GraphState => {
          let changed = false;
          const devices = graph.devices.map((d) => {
            if (d.id !== deviceId) return d;
            const prevHeight = (d as any).uHeight ?? (d as any).u_height;
            if (prevHeight === nextHeight) return d;
            changed = true;
            return { ...d, uHeight: nextHeight };
          });
          return changed ? { ...graph, devices } : graph;
        };

        const nextMaster = updateGraphHeights(prev.master);
        let layersChanged = false;
        const nextLayersEntries = Object.entries(prev.layers).map(([key, graph]) => {
          const updated = updateGraphHeights(graph);
          if (updated !== graph) layersChanged = true;
          return [key, updated];
        });
        const nextLayers = layersChanged
          ? (Object.fromEntries(nextLayersEntries) as MultiCanvasState["layers"])
          : prev.layers;

        if (nextMaster === prev.master && !layersChanged) return prev;
        return { ...prev, master: nextMaster, layers: nextLayers };
      });
      serverSyncAfterMultiCanvasUpdate();
    },
    [handleRackLayoutChange, serverSyncAfterMultiCanvasUpdate, updateGraphsWithHistory],
  );

  const nbLoadingRef = useRef(false);
  useEffect(() => {
    if (!(rightTab === "control" && showRightPanel)) return;
    if (nbLoaded || nbLoadingRef.current) return;
    nbLoadingRef.current = true;
    (async () => {
      try {
        await Promise.all([
          refreshNbSites(),
          refreshNbRoles(),
          refreshNbManufacturers(),
          refreshNbTypes(),
        ]);
        setNbLoaded(true);
      } finally {
        nbLoadingRef.current = false;
      }
    })();
  }, [rightTab, showRightPanel, nbLoaded, refreshNbSites, refreshNbRoles, refreshNbManufacturers, refreshNbTypes]);

  // Load racks for the selected device's site when Control tab is active
  useEffect(() => {
    if (!(rightTab === "control" && showRightPanel)) return;
    if (!selectedDeviceRackMeta.siteSlug) return;
    if (Object.prototype.hasOwnProperty.call(nbRacksBySite, selectedDeviceRackMeta.siteSlug)) return;
    refreshNbRacks(selectedDeviceRackMeta.siteSlug);
  }, [nbRacksBySite, refreshNbRacks, rightTab, selectedDeviceRackMeta.siteSlug, showRightPanel]);

  function patchSelectedDevice(patch: Record<string, any>) {
    serverAwareUpdateGraph((g) => {
      const id = Array.from(selectedIds)[0];
      const i = g.devices.findIndex((d) => d.id === id);
      if (i < 0) return g;
      const copy: any = { ...g.devices[i], ...patch };
      const devices = g.devices.slice();
      devices[i] = copy;
      return { ...g, devices };
    });
  }

  // Reset cable selection whenever the selected device changes or we leave the Control tab
  useEffect(() => {
    if (rightTab !== "control") return;
    if (!selectedIds.size) return;
    const first = Array.from(selectedIds)[0] || "";
    // keep selection only for current device's cables
    setSelectedCableIds((prev) => {
      const next = new Set<string>();
      const idsForThis = new Set(
        graph.connections
          .filter(c => c.from?.deviceId === first || c.to?.deviceId === first)
          .map(c => c.id)
      );
      for (const id of prev) if (idsForThis.has(id)) next.add(id);
      return next;
    });
  }, [rightTab, selectedIds, graph.connections]);

  useEffect(() => {
    if (rightTab === "control") return;
    setSelectedCableIds(new Set());
  }, [rightTab]);

  // Stable sotDbId for the selected device — only changes when the selection
  // or the device's sotDbDeviceId actually changes, NOT on every position update.
  const controlSotDbId = useMemo(() => {
    const devId = Array.from(selectedIds)[0];
    const dev = graph.devices.find((d) => d.id === devId);
    return (dev as any)?.sotDbDeviceId ?? null;
  }, [selectedIds, graph.devices]);

  // Fetch SoT-DB children for the selected device (for Cards/Modules in Control tab)
  useEffect(() => {
    if (!controlSotDbId) {
      setControlSotChildren([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const sotDev = await fetchSotDevice(controlSotDbId);
        if (cancelled) return;
        const role = sotDev.bay_role;
        if (role === "frame" || role === "holder") {
          const allDevices = await fetchSotDevices(
            sotDev.site_id ? { site_id: sotDev.site_id } : undefined
          );
          if (cancelled) return;
          setControlSotChildren(allDevices.filter((d) => d.parent_device_id === sotDev.id));
        } else {
          setControlSotChildren([]);
        }
      } catch {
        if (!cancelled) setControlSotChildren([]);
      }
    })();
    return () => { cancelled = true; };
  }, [controlSotDbId]);

  // Load SoT-DB reference data for Control tab searchable fields
  useEffect(() => {
    if (ctrlSotLoaded) return;
    let cancelled = false;
    (async () => {
      try {
        const [s, l, m, r, dt] = await Promise.all([
          fetchSotSites(), fetchSotLocations(), fetchSotManufacturers(), fetchSotRoles(), fetchSotDeviceTypes(),
        ]);
        if (cancelled) return;
        setCtrlSotSites(s); setCtrlSotLocations(l); setCtrlSotManufacturers(m); setCtrlSotRoles(r); setCtrlSotDeviceTypes(dt);
        setCtrlSotLoaded(true);
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [ctrlSotLoaded]);

  // Sync Control tab SoT-DB field selections when device selection changes
  useEffect(() => {
    const devId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;
    const dev = devId ? graph.devices.find((d) => d.id === devId) : null;
    if (!dev) {
      setCtrlSelSite(""); setCtrlSelLocation(""); setCtrlSelManufacturer(""); setCtrlSelRole(""); setCtrlSelDeviceType("");
      return;
    }
    const meta = (dev as any).sotDbMeta;
    if (meta) {
      setCtrlSelSite(meta.site?.id ? String(meta.site.id) : meta.site?.name ? `__new__:${meta.site.name}` : "");
      setCtrlSelLocation(meta.location?.id ? String(meta.location.id) : meta.location?.name ? `__new__:${meta.location.name}` : "");
      setCtrlSelManufacturer(
        meta.manufacturer?.id ? String(meta.manufacturer.id)
        : meta.manufacturer?.name ? `__new__:${meta.manufacturer.name}`
        : meta.deviceType?.manufacturer?.id ? String(meta.deviceType.manufacturer.id)
        : meta.deviceType?.manufacturer?.name ? `__new__:${meta.deviceType.manufacturer.name}`
        : ""
      );
      setCtrlSelRole(meta.role?.id ? String(meta.role.id) : meta.role?.name ? `__new__:${meta.role.name}` : "");
      setCtrlSelDeviceType(meta.deviceType?.id ? String(meta.deviceType.id) : meta.deviceType?.model ? `__new__:${meta.deviceType.model}` : "");
    } else {
      const asAny = dev as any;
      setCtrlSelManufacturer(asAny.manufacturer ? `__new__:${asAny.manufacturer}` : "");
      setCtrlSelDeviceType(asAny.model ? `__new__:${asAny.model}` : "");
      setCtrlSelRole(asAny.role ? `__new__:${asAny.role}` : "");
      setCtrlSelSite(""); setCtrlSelLocation("");
    }
  }, [selectedIds, graph.devices]);

  // Helper to parse __new__ values for Control tab
  const ctrlParseVal = useCallback((val: string): { id: number | null; name: string; isNew: boolean } => {
    if (val.startsWith("__new__:")) return { id: null, name: val.slice(8), isNew: true };
    const numId = parseInt(val, 10);
    return { id: isNaN(numId) ? null : numId, name: "", isNew: false };
  }, []);

  // Filtered lists for Control tab
  const ctrlFilteredLocations = useMemo(() => {
    const { id: siteId } = ctrlParseVal(ctrlSelSite);
    if (!siteId) return ctrlSotLocations;
    return ctrlSotLocations.filter((l) => l.site_id === siteId);
  }, [ctrlSotLocations, ctrlSelSite, ctrlParseVal]);

  const ctrlFilteredDeviceTypes = useMemo(() => {
    const { id: mfgId } = ctrlParseVal(ctrlSelManufacturer);
    if (!mfgId) return ctrlSotDeviceTypes;
    return ctrlSotDeviceTypes.filter((dt) => dt.manufacturer_id === mfgId);
  }, [ctrlSotDeviceTypes, ctrlSelManufacturer, ctrlParseVal]);

  // Commit SoT-DB field changes from Control tab
  const commitCtrlSotField = useCallback(async (field: string, val: string, isNew: boolean) => {
    const devId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : null;
    const dev = devId ? graph.devices.find((d) => d.id === devId) : null;
    if (!dev) return;

    switch (field) {
      case "site": setCtrlSelSite(val); setCtrlSelLocation(""); break;
      case "location": setCtrlSelLocation(val); break;
      case "manufacturer": setCtrlSelManufacturer(val); setCtrlSelDeviceType(""); break;
      case "role": setCtrlSelRole(val); break;
      case "deviceType": setCtrlSelDeviceType(val); break;
    }

    const currentMeta = (dev as any).sotDbMeta || {};
    const updates: Record<string, unknown> = {};
    const parsed = ctrlParseVal(val);

    if (isNew) {
      const customName = val.startsWith("__new__:") ? val.slice(8) : val;
      try {
        if (field === "site") {
          const created = await createSotSite({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setCtrlSotSites((prev) => [...prev, created]);
          setCtrlSelSite(String(created.id));
          updates.sotDbMeta = { ...currentMeta, site: { id: created.id, name: created.name, slug: created.slug } };
        } else if (field === "location") {
          const siteId = ctrlParseVal(ctrlSelSite).id;
          if (siteId) {
            const created = await createSotLocation({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-"), site_id: siteId });
            setCtrlSotLocations((prev) => [...prev, created]);
            setCtrlSelLocation(String(created.id));
            updates.sotDbMeta = { ...currentMeta, location: { id: created.id, name: created.name, slug: created.slug } };
          }
        } else if (field === "manufacturer") {
          const created = await createSotManufacturer({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setCtrlSotManufacturers((prev) => [...prev, created]);
          setCtrlSelManufacturer(String(created.id));
          updates.manufacturer = customName;
          updates.sotDbMeta = { ...currentMeta, manufacturer: { id: created.id, name: created.name } };
        } else if (field === "role") {
          const created = await createSotRole({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setCtrlSotRoles((prev) => [...prev, created]);
          setCtrlSelRole(String(created.id));
          updates.role = customName;
          updates.sotDbMeta = { ...currentMeta, role: { id: created.id, name: created.name, slug: created.slug } };
        } else if (field === "deviceType") {
          const mfgId = ctrlParseVal(ctrlSelManufacturer).id;
          if (mfgId) {
            const created = await createSotDeviceType({ model: customName, slug: customName.toLowerCase().replace(/\s+/g, "-"), manufacturer_id: mfgId });
            setCtrlSotDeviceTypes((prev) => [...prev, created]);
            setCtrlSelDeviceType(String(created.id));
            updates.model = customName;
            updates.sotDbMeta = { ...currentMeta, deviceType: { id: created.id, model: created.model, slug: created.slug, manufacturer: created.manufacturer } };
          }
        }
      } catch { /* creation failed */ }
    } else {
      if (field === "site") {
        const site = parsed.id ? ctrlSotSites.find((s) => s.id === parsed.id) : null;
        updates.sotDbMeta = { ...currentMeta, site: site ? { id: site.id, name: site.name, slug: site.slug } : undefined };
      } else if (field === "location") {
        const loc = parsed.id ? ctrlSotLocations.find((l) => l.id === parsed.id) : null;
        updates.sotDbMeta = { ...currentMeta, location: loc ? { id: loc.id, name: loc.name, slug: loc.slug } : undefined };
      } else if (field === "manufacturer") {
        const mfg = parsed.id ? ctrlSotManufacturers.find((m) => m.id === parsed.id) : null;
        updates.manufacturer = mfg?.name || undefined;
        updates.sotDbMeta = { ...currentMeta, manufacturer: mfg ? { id: mfg.id, name: mfg.name } : undefined };
      } else if (field === "role") {
        const role = parsed.id ? ctrlSotRoles.find((r) => r.id === parsed.id) : null;
        updates.role = role?.name || undefined;
        updates.sotDbMeta = { ...currentMeta, role: role ? { id: role.id, name: role.name, slug: role.slug, color: role.color } : undefined };
      } else if (field === "deviceType") {
        const dt = parsed.id ? ctrlSotDeviceTypes.find((d) => d.id === parsed.id) : null;
        updates.model = dt?.model || undefined;
        updates.sotDbMeta = { ...currentMeta, deviceType: dt ? { id: dt.id, model: dt.model, slug: dt.slug, u_height: dt.u_height, manufacturer: dt.manufacturer } : undefined };
      }
    }

    if (Object.keys(updates).length > 0) {
      patchSelectedDevice(updates);
    }
  }, [selectedIds, graph.devices, ctrlSelSite, ctrlSelManufacturer, ctrlSotSites, ctrlSotLocations, ctrlSotManufacturers, ctrlSotRoles, ctrlSotDeviceTypes, ctrlParseVal, patchSelectedDevice]);

  // Get all connections touching a device, decorated with "other end"
  function getDeviceCables(devId: string) {
    return graph.connections
      .filter(c => c.from?.deviceId === devId || c.to?.deviceId === devId)
      .map(c => {
        const fromSel = c.from?.deviceId === devId;
        const other = fromSel ? c.to?.deviceId : c.from?.deviceId;
        const thisPort = fromSel ? (c.from?.portName || c.from?.portId) : (c.to?.portName || c.to?.portId);
        const otherPort = fromSel ? (c.to?.portName || c.to?.portId) : (c.from?.portName || c.from?.portId);
        return {
          id: c.id,
          label: c.label || "",
          otherDeviceId: other || "",
          thisPort: String(thisPort || ""),
          otherPort: String(otherPort || ""),
          type: c.connectionType || "",
        };
      });
  }

  // Produce next free labels with optional start+pad, skipping duplicates globally
  function makeSequentialCableLabels(prefix: string, count: number, start: number = 1, pad: number = 2) {
    const match = prefix.match(/^(.*?)(\d+)$/);
    let base = prefix;
    let suffix = "";
    let suffixLen = 0;

    if (match) {
      base = match[1];
      suffix = match[2];
      suffixLen = suffix.length;
    }

    const labels: string[] = [];

    for (let i = 0; i < count; i++) {
      const n = start + i;

      if (suffixLen === 0) {
        labels.push(`${base}${String(n).padStart(4, "0")}`);
      } else if (suffixLen < 4) {
        labels.push(`${base}${suffix}${String(n).padStart(2, "0")}`);
      } else {
        labels.push(`${base}${suffix}${n}`);
      }
    }

    return labels;
  }

  // Bulk-apply labels to selected cables with the current prefix
  function applyCableLabels(prefix: string) {
    const ids = Array.from(selectedCableIds);
    if (!ids.length) return;

    // deterministic order for stable numbering
    ids.sort((a, b) => a.localeCompare(b));

    const parsed = parseCableSeed(cableSeed, prefix);
    const pfx = parsed ? parsed.prefix : prefix;
    const start = parsed?.start;
    const pad = parsed?.pad;

    const labels = makeSequentialCableLabels(pfx, ids.length, start, pad);

    serverAwareUpdateGraph((g) => {
      const map = new Map<string, string>();
      ids.forEach((id, i) => map.set(id, labels[i]));
      return {
        ...g,
        connections: g.connections.map(c => map.has(c.id) ? { ...c, label: map.get(c.id)! } : c),
      };
    });
  }

  function escapeRegex(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Parse a seed like "DV0105" or "0105" -> { prefix, start, pad }
  // start is *next* number (0106 in those examples)
  function parseCableSeed(seed: string, prefix: string) {
    if (!seed) {
      return {
        prefix,
        start: 1,
        pad: 2,
      };
    }

    const s = seed.trim().toUpperCase();

    if (s.startsWith(prefix)) {
      const rest = s.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        return {
          prefix,
          start: parseInt(rest, 10),
          pad: Math.max(2, rest.length),
        };
      }
    }

    if (/^\d+$/.test(s)) {
      return {
        prefix,
        start: parseInt(s, 10),
        pad: Math.max(2, s.length),
      };
    }

    return {
      prefix,
      start: 1,
      pad: 2,
    };
  }

  // Handler for Dummy Device modal - adds a configurable device to canvas
  function handleDummyDeviceSubmit(payload: {
    name: string;
    manufacturer?: string;
    model?: string;
    role?: string;
    uHeight?: number;
    color?: string;
    ports: Array<{ name: string; type: string; direction: "IN" | "OUT"; kind: string; family?: string }>;
    sotDbMeta?: any;
    sotDbDeviceId?: number;
  }) {
    const SIGNAL_KINDS = ["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"];
    const defaultPorts = payload.ports.map((p) => ({
      name: p.name,
      type: p.type,
      direction: p.direction as "IN" | "OUT",
      kind: (p.kind || "video") as Port["kind"],
      family: p.family || null,
      signal_kind: SIGNAL_KINDS.includes(p.kind) ? p.kind : undefined,
      tags: (p.kind === "video" ? ["video"] : p.kind === "audio" ? ["audio"] : p.kind === "sync" ? ["sync"] : p.kind === "ip" ? ["network"] : p.kind === "fiber" ? ["fiber"] : p.kind === "control" ? ["control"] : p.kind === "power" ? ["power"] : []) as any[],
    }));

    const newGraph = addDevice(graph, {
      type: payload.role || "device",
      customNameBase: payload.name,
      count: 1,
      color: payload.color || "#475569",
      manufacturer: payload.manufacturer,
      model: payload.model,
      role: payload.role,
      uHeight: payload.uHeight || 1,
      defaultPorts,
      netbox: {
        manufacturer: payload.sotDbMeta?.manufacturer || undefined,
        deviceType: payload.sotDbMeta?.deviceType || undefined,
        role: payload.sotDbMeta?.role || undefined,
        site: payload.sotDbMeta?.site || undefined,
      } as any,
    });

    // Find the newly added device and attach sotDbMeta & sotDbDeviceId
    const addedDevice = newGraph.devices[newGraph.devices.length - 1];
    if (addedDevice) {
      (addedDevice as any).sotDbMeta = payload.sotDbMeta || {};
      if (payload.sotDbDeviceId) {
        (addedDevice as any).sotDbDeviceId = payload.sotDbDeviceId;
        (addedDevice as any).source = "sotdb";
      }
      // Set customName directly (addDevice may append a number)
      addedDevice.customName = payload.name;
    }

    serverAwareUpdateGraph(newGraph);
    setDummyDeviceOpen(false);
  }

  // Accepts both the old modal payload and the new AddEquipmentModal payload
  function handleAddSubmit(p: {
    // old fields (backwards-compat)
    type: string;
    quantity: number;
    customNameBase?: string;
    w?: number;
    h?: number;
    color?: string;
    manufacturer?: string;
    model?: string;
    manufacturerId?: number;
    inPorts?: { type: string; quantity: number };
    outPorts?: { type: string; quantity: number };

    // new fields
    site?: string;                // optional tag we keep on the device
    deviceIdOverride?: string;    // first device only
    deviceTypeId?: number;
    deviceTypeRole?: "parent" | "child" | "neither";
    uHeight?: number;
    deviceRoleId?: number;
    deviceRoleName?: string;
    deviceRoleColor?: string;
    deviceRoleSlug?: string;
    locationId?: number;
    roleSource?: "netbox" | "custom";
    customRole?: string;
    manufacturerSource?: "netbox" | "custom";
    customManufacturer?: string;
    deviceTypeSource?: "netbox" | "custom";
    customDeviceType?: string;
    customModel?: string;
    netboxManufacturerName?: string;
    netboxDeviceTypeModel?: string;
    // single-group (back-compat)
    interfaces?: { type: string; quantity: number; direction?: "IN" | "OUT" | "BIDI" | "BOTH" };
    rearPorts?: { type: string; quantity: number; direction?: "IN" | "OUT" };
    // optional custom bases for the single-group UI
    ifaceNameBase?: string;
    rearNameBase?: string;
    // multi-group plan (each entry is either interface or rear)
    portPlans?: Array<{
      kind: "interface" | "rear";
      baseName: string;
      type: string;
      quantity: number;
      direction?: "BIDI" | "IN" | "OUT"; // only for kind==="interface"
    }>;
    ports?: Array<{
      id?: string;
      name: string;
      type?: string;
      direction?: "IN" | "OUT" | null;
      kind: "interface" | "rear_port" | "front_port" | "power_port";
      source?: "netbox" | "leonardo";
      netboxTemplateId?: number;
      description?: string;
      label?: string;
      rearPortName?: string;
      rearPortPosition?: number;
      positions?: number;
    }>;
  }) {
    setAddOpen(false);

    serverAwareUpdateGraph((g) => {
      let next = g;

      const qty = Math.max(1, Number(p.quantity || 1));
      const baseType = p.type?.trim() || "Device";
      const roleColorRaw = (() => {
        const raw = (p.deviceRoleColor || "").replace(/^#/, "");
        return /^[0-9a-fA-F]{6}$/.test(raw) ? raw : "";
      })();
      const roleColorHex = roleColorRaw ? `#${roleColorRaw}` : undefined;
      const color = p.color || roleColorHex || "#334155";
      const W = p.w ?? 160;
      const H = p.h ?? 80;

      // Build port plan rows from the new modal payload when provided; otherwise
      // fall back to the legacy plan builder.
      type PortRow = {
        id?: string;
        name: string;
        type?: string;
        direction?: "IN" | "OUT";
        kind: "interface" | "rear_port" | "front_port" | "power_port";
        source?: "netbox" | "leonardo";
        netboxTemplateId?: number;
        description?: string;
        label?: string;
        rearPortName?: string;
        rearPortPosition?: number;
        positions?: number;
      };

      const portRows: PortRow[] = [];

      if (Array.isArray(p.ports) && p.ports.length) {
        for (const row of p.ports) {
          if (!row?.name) continue;
          const dirRaw = (row.direction as any) || undefined;
          const dir = typeof dirRaw === "string" ? dirRaw.toUpperCase() : undefined;
          portRows.push({
            id: row.id,
            name: row.name,
            type: row.type,
            direction: dir === "OUT" ? "OUT" : dir === "IN" ? "IN" : undefined,
            kind: row.kind,
            source: row.source || "leonardo",
            netboxTemplateId: row.netboxTemplateId,
            description: row.description,
            label: row.label,
            rearPortName: row.rearPortName,
            rearPortPosition: row.rearPortPosition,
            positions: row.positions,
          });
        }
      } else {
        type Plan = { kind: "interface" | "rear"; baseName: string; type: string; qty: number; dir?: "BIDI" | "IN" | "OUT" };
        const plans: Plan[] = [];

        if (Array.isArray(p.portPlans) && p.portPlans.length) {
          for (const row of p.portPlans) {
            if (!row?.type || !row?.baseName || !row?.quantity) continue;
            plans.push({
              kind: row.kind,
              baseName: row.baseName.trim(),
              type: row.type.trim(),
              qty: Math.max(0, Number(row.quantity || 0)),
              dir: row.kind === "interface" ? (row.direction || "BIDI") : undefined,
            });
          }
        } else {
          if (p.interfaces?.quantity) {
            plans.push({
              kind: "interface",
              baseName: (p.ifaceNameBase || "ETH").trim(),
              type: String(p.interfaces.type || "IFACE").trim(),
              qty: Math.max(0, Number(p.interfaces.quantity || 0)),
              dir: (p.interfaces.direction || "BIDI").toUpperCase() as "BIDI" | "IN" | "OUT",
            });
          }
          if (p.rearPorts?.quantity) {
            plans.push({
              kind: "rear",
              baseName: (p.rearNameBase || "BNC").trim(),
              type: String(p.rearPorts.type || "REAR").trim(),
              qty: Math.max(0, Number(p.rearPorts.quantity || 0)),
              dir: (p.rearPorts.direction || "IN") as "IN" | "OUT",
            });
          }
          if (p.inPorts?.quantity) {
            plans.push({ kind: "rear", baseName: "IN", type: String(p.inPorts.type || "GEN"), qty: p.inPorts.quantity, dir: "IN" });
          }
          if (p.outPorts?.quantity) {
            plans.push({ kind: "rear", baseName: "OUT", type: String(p.outPorts.type || "GEN"), qty: p.outPorts.quantity, dir: "OUT" });
          }
        }

        const NAME = (base: string, i: number) => `${base} ${i}`;

        for (const row of plans) {
          if (row.qty <= 0) continue;
          const nbType = (row.type || "gen").trim();
          const visType = (nbType || "gen").toUpperCase();
          const base = row.baseName || visType;
          if (row.kind === "interface") {
            const d = (row.dir || "BIDI").toUpperCase();
            for (let i = 1; i <= row.qty; i++) {
              const label = NAME(base, i);
              if (d === "BIDI") {
                portRows.push({ name: label, type: nbType, direction: "IN", kind: "interface" });
                portRows.push({ name: label, type: nbType, direction: "OUT", kind: "interface" });
              } else {
                portRows.push({ name: label, type: nbType, direction: d === "OUT" ? "OUT" : "IN", kind: "interface" });
              }
            }
          } else {
            const dir = (row.dir || "IN").toUpperCase() as "IN" | "OUT";
            for (let i = 1; i <= row.qty; i++) {
              const label = NAME(base, i);
              portRows.push({ name: label, type: nbType, direction: dir, kind: "rear_port" });
            }
          }
        }
      }

      const buildVisualPorts = () =>
        normalizeVisualPorts(
          portRows.map((port) => ({
            id: port.id || mkUid(),
            name: port.name,
            type: String(port.type || "GEN").toUpperCase(),
            direction: port.direction,
            kind: port.kind,
            source: port.source || "leonardo",
            netboxObjectType: port.kind,
            netboxObjectId: undefined,
            netboxTemplateId: port.netboxTemplateId,
            description: port.description,
            label: port.label,
            rearPortName: port.rearPortName,
            rearPortPosition: port.rearPortPosition,
            positions: port.positions,
          }))
        );

      const addDir = (desc: string | undefined, dir: string | undefined) => {
        const tag = dir ? `dir=${dir.toLowerCase()}` : "";
        return [tag, desc].filter(Boolean).join(" ").trim();
      };

      const nbInterfaces = portRows
        .filter((p) => p.kind === "interface")
        .map((p) => ({ name: p.name, type: p.type, description: addDir(p.description, p.direction) }));
      const nbRearPorts = portRows
        .filter((p) => p.kind === "rear_port")
        .map((p) => ({
          name: p.name,
          type: p.type,
          positions: p.positions || 1,
          description: addDir(p.description, p.direction),
        }));
      const nbFrontPorts = portRows
        .filter((p) => p.kind === "front_port")
        .map((p) => ({
          name: p.name,
          type: p.type,
          rear_port_name: p.rearPortName,
          rear_port_position: p.rearPortPosition,
          description: addDir(p.description, p.direction),
        }));
      const nbPowerPorts = portRows
        .filter((p) => p.kind === "power_port")
        .map((p) => ({
          name: p.name,
          type: p.type,
          description: addDir(p.description, p.direction),
        }));

      const typeExtras = p.deviceTypeId ? deviceTypeExtras[String(p.deviceTypeId)] : undefined;
      const nbType = p.deviceTypeId ? nbTypes.find((t) => t.id === p.deviceTypeId) : undefined;
      const typeRole = (p.deviceTypeRole as any) || typeExtras?.deviceTypeRole || nbRoleToLocal(nbType?.subdevice_role);
      const typeHeight = p.uHeight ?? typeExtras?.uHeight ?? (nbType?.u_height ?? 1);
      const bayTemplates = typeRole === "parent" ? (typeExtras?.deviceBays || typeExtras?.bays || []) : [];
      const moduleBayTemplates = typeRole === "parent" ? (typeExtras?.moduleBays || []) : [];
      const roleSource = p.roleSource ?? "netbox";
      const manufacturerSource = p.manufacturerSource ?? "netbox";
      const deviceTypeSource = p.deviceTypeSource ?? "netbox";
      const nbManufacturerValue =
        manufacturerSource === "netbox" ? p.netboxManufacturerName || p.manufacturer : undefined;
      const customManufacturerValue =
        manufacturerSource === "custom" ? p.customManufacturer || p.manufacturer : undefined;
      const nbDeviceTypeValue =
        deviceTypeSource === "netbox"
          ? { id: p.deviceTypeId, model: p.netboxDeviceTypeModel || p.customDeviceType || p.model }
          : undefined;
      const customDeviceTypeValue =
        deviceTypeSource === "custom" ? p.customDeviceType || p.model : undefined;
      const customModelValue = p.customModel || p.model || p.customDeviceType || undefined;
      const deviceRoleForDisplay =
        roleSource === "custom"
          ? p.customRole || p.deviceRoleName
          : p.deviceRoleSlug || p.deviceRoleName || p.customRole;

      // Helper to avoid duplicate ids
      function uniqueIdFor(newId: string) {
        let cand = newId.trim();
        let n = 2;
        while (next.devices.some((d) => d.id === cand)) cand = `${newId}-${n++}`;
        return cand;
      }

      // Add devices one-by-one so we can rename the first one if requested
      for (let i = 0; i < qty; i++) {
        // Convert the modal's port rows into the device shape the canvas expects
        const visualPorts = buildVisualPorts();

        const payload: any = {
          type: baseType,
          count: 1, // add one at a time
          customNameBase: p.customNameBase,
          w: W,
          h: H,
          color,
          role: deviceRoleForDisplay || undefined,
          roleMode: roleSource === "custom" ? "custom" : "select",
          manufacturer: customManufacturerValue ?? nbManufacturerValue ?? p.manufacturer,
          model: customModelValue ?? p.model,
          deviceTypeId:
            deviceTypeSource === "netbox" && p.deviceTypeId ? String(p.deviceTypeId) : undefined,
          deviceTypeRole: typeRole,
          uHeight: typeHeight,
          deviceBays:
            typeRole === "parent"
              ? bayTemplates.map((b) => ({
                  id: b.id || mkUid(),
                  name: b.name,
                  position: b.position,
                  occupantDeviceId: undefined,
                }))
              : undefined,
          moduleBays:
            typeRole === "parent"
              ? moduleBayTemplates.map((b) => ({
                  id: b.id || mkUid(),
                  name: b.name,
                  position: b.position,
                  occupantModuleId: undefined,
                }))
              : undefined,
          defaultPorts: visualPorts, // what Leonardo renders
          site: p.site || undefined,
          netbox: {
            siteSlug: p.site || undefined,
            manufacturerId:
              manufacturerSource === "netbox" ? p.manufacturerId ?? undefined : undefined,
            deviceTypeId:
              deviceTypeSource === "netbox" && p.deviceTypeId ? Number(p.deviceTypeId) : undefined,
            deviceRoleId: roleSource === "netbox" ? p.deviceRoleId ?? undefined : undefined,
            role: roleSource === "netbox" && (p.deviceRoleId || p.deviceRoleName)
              ? {
                  id: p.deviceRoleId ?? undefined,
                  name: p.deviceRoleName ?? undefined,
                  slug: p.deviceRoleSlug ?? undefined,
                  color: roleColorRaw || undefined,
                }
              : undefined,
          },
        };

        const before = next.devices.length;
        next = addDevice(next, payload);

        // rename the newly added device if requested
        if (i === 0 && p.deviceIdOverride?.trim()) {
          const newId = uniqueIdFor(p.deviceIdOverride);
          const lastIdx = next.devices.length - 1;
          const oldId = next.devices[lastIdx].id;

          next = {
            ...next,
            devices: next.devices.map((d, idx) => (idx === lastIdx ? { ...d, id: newId } : d)),
            connections: next.connections.map((c) => ({
              ...c,
              from: { ...c.from, deviceId: c.from.deviceId === oldId ? newId : c.from.deviceId },
              to: { ...c.to, deviceId: c.to.deviceId === oldId ? newId : c.to.deviceId },
            })),
          };
        }

        // Attach NetBox payloads to the just-added device so Export works
        const lastIdx = next.devices.length - 1;
        const dev = next.devices[lastIdx] as any;
        next = {
          ...next,
          devices: next.devices.map((d, idx) =>
            idx === lastIdx
              ? {
                ...dev,
                ports: visualPorts,
                // NEW: keep the site tag from the Add modal so Export can default it
                site: p.site || dev.site,
                role: deviceRoleForDisplay || dev.role,
                roleMode: roleSource === "custom" ? "custom" : dev.roleMode ?? "select",
                __nb_role: roleSource === "netbox"
                  ? p.deviceRoleSlug || p.deviceRoleName || dev.role
                  : undefined,
                __custom_role: roleSource === "custom" ? p.customRole || dev.role : undefined,
                __nb_manufacturer: nbManufacturerValue,
                __custom_manufacturer: customManufacturerValue,
                __nb_device_type: nbDeviceTypeValue,
                __custom_device_type: customDeviceTypeValue,
                __custom_model: customModelValue,
                customManufacturerName: customManufacturerValue ?? dev.customManufacturerName,
                customDeviceModel:
                  deviceTypeSource === "custom"
                    ? customModelValue ?? dev.customDeviceModel
                    : dev.customDeviceModel,
                customDeviceTypeSlug:
                  deviceTypeSource === "custom"
                    ? p.customDeviceType || dev.customDeviceTypeSlug
                    : dev.customDeviceTypeSlug,
                manufacturer: customManufacturerValue ?? nbManufacturerValue ?? dev.manufacturer,
                model: customModelValue ?? dev.model,
                devTypeMode: deviceTypeSource === "custom" ? "custom" : dev.devTypeMode ?? "select",
                netboxRoleColor: roleColorRaw ? `#${roleColorRaw}` : dev.netboxRoleColor,
                __nb_interfaces: nbInterfaces,
                __nb_rear_ports: nbRearPorts,
                __nb_front_ports: nbFrontPorts,
                __nb_power_ports: nbPowerPorts,
              }
              : d
          ),
        };

        // safety: ensure exactly one device was appended
        if (next.devices.length !== before + 1) {
          console.warn("addDevice did not append as expected");
        }
      }

      return next;
    });
  }

  function renameDeviceIdSafe(oldId: string, newIdRaw: string) {
    const newId = (newIdRaw ?? "").trim();
    if (newId === oldId) return;

    // reject duplicates (but allow blank IDs in the UI)
    if (
      newId &&
      [
        ...graphs.master.devices,
        ...Object.values(graphs.layers).flatMap((g) => g.devices),
      ].some((d) => d.id === newId)
    ) {
      alert(`Device id "${newId}" already exists.`);
      return;
    }

    const renameGraph = (g: GraphState): GraphState => ({
      ...g,
      devices: g.devices.map((d) => (d.id === oldId ? { ...d, id: newId } : d)),
      connections: g.connections.map((c) => ({
        ...c,
        from: { ...c.from, deviceId: c.from.deviceId === oldId ? newId : c.from.deviceId },
        to: { ...c.to, deviceId: c.to.deviceId === oldId ? newId : c.to.deviceId },
      })),
      deviceVertices: (g.deviceVertices ?? []).map((v) =>
        v.deviceId === oldId ? { ...v, deviceId: newId } : v
      ),
    });

    updateGraphsWithHistory(
      (prev) => ({
        ...prev,
        master: renameGraph(prev.master),
        layers: Object.fromEntries(
          Object.entries(prev.layers).map(([key, g]) => [key, renameGraph(g as GraphState)])
        ) as MultiCanvasState["layers"],
      }),
      { markDirty: true }
    );
    serverSyncAfterMultiCanvasUpdate();

    handleRackLayoutChange((prev) => ({
      ...prev,
      racks: prev.racks.map((rack) => ({
        ...rack,
        devices: rack.devices.map((slot) =>
          slot.deviceId === oldId ? { ...slot, deviceId: newId } : slot
        ),
      })),
    }));

    // keep selection consistent
    setSelectedIds((prev) => {
      const s = new Set(prev);
      if (s.delete(oldId)) s.add(newId);
      return s;
    });
  }

  const commitDeviceName = useCallback(
    (deviceId: string) => {
      if (!deviceNameEdited) return;
      const trimmed = draftDeviceName.trim();
      // Propagate name change across ALL canvases (master + layers)
      updateGraphsWithHistory((mc) => {
        const patchDevices = (devices: Device[]) =>
          devices.map((d) =>
            d.id === deviceId ? { ...d, customName: trimmed || undefined } : d
          );
        return {
          master: { ...mc.master, devices: patchDevices(mc.master.devices) },
          layers: Object.fromEntries(
            Object.entries(mc.layers).map(([k, g]) => [
              k,
              { ...(g as GraphState), devices: patchDevices((g as GraphState).devices) },
            ]),
          ) as MultiCanvasState["layers"],
        };
      });
      serverSyncAfterMultiCanvasUpdate();
      // Mark the device dirty so the name change is persisted by auto-save
      markDeviceDirty(dirtyStateRef.current, deviceId);
      setDeviceNameEdited(false);
    },
    [deviceNameEdited, draftDeviceName, serverSyncAfterMultiCanvasUpdate, updateGraphsWithHistory]
  );

  /** Sync device changes (name, height, ports) to Leonardo SoT-DB */
  const handleSyncWithSotDb = useCallback(
    async (device: any, placement?: { rackId?: string | number; uStart?: number; face?: string } | null) => {
      const sotDbDeviceId: number | undefined = device.sotDbDeviceId;
      if (!sotDbDeviceId) {
        setSyncResult({ ok: false, message: "Device has no SoT-DB link." });
        return;
      }
      setSyncingWithDb(true);
      setSyncResult(null);
      try {
        // 1. Sync device name
        const deviceName = (device.customName || device.name || "").trim();
        if (deviceName) {
          await updateSotDevice(sotDbDeviceId, { name: deviceName });
        }

        // 2. Sync unit height on the device type if available
        const uHeight = device.uHeight ?? device.unitHeight ?? device.u_height ?? null;
        const deviceTypeId = device.sotDbMeta?.deviceType?.id;
        if (deviceTypeId && typeof uHeight === "number" && uHeight > 0) {
          await updateSotDeviceType(deviceTypeId, { u_height: uHeight });
        }

        // 3. Sync location and rack position - prefer live placement from rack layout, fallback to netbox/meta
        const locationId = device.sotDbMeta?.location?.id ?? device.netbox?.locationId ?? device.netbox?.location?.id ?? null;
        const placementRackId = placement?.rackId ?? device.netbox?.rackId ?? device.sotDbMeta?.rack?.id ?? null;
        const placementPosition = placement?.uStart ?? (typeof device.netbox?.position === "number" ? device.netbox.position : null) ?? device.sotDbMeta?.position ?? null;
        const placementFace = placement?.face ?? device.netbox?.face ?? device.sotDbMeta?.face ?? null;
        const positionPatch: Record<string, any> = {};
        if (locationId != null) positionPatch.location_id = Number(locationId);
        if (placementRackId != null) positionPatch.rack_id = Number(placementRackId);
        if (typeof placementPosition === "number") positionPatch.position = placementPosition;
        if (placementFace) positionPatch.face = placementFace;
        if (Object.keys(positionPatch).length > 0) {
          await updateSotDevice(sotDbDeviceId, positionPatch);
        }

        // 4. Sync ports - compare canvas ports with SoT-DB ports
        const canvasPorts = device.ports || [];
        const [dbInterfaces, dbRearPorts, dbFrontPorts] = await Promise.all([
          fetchSotInterfaces({ device_id: sotDbDeviceId }),
          fetchSotRearPorts({ device_id: sotDbDeviceId }),
          fetchSotFrontPorts({ device_id: sotDbDeviceId }),
        ]);

        // Key by name:direction so same-name ports with different directions are distinct
        const syncPortKey = (name: string, dir?: string | null) => `${name}:${(dir || "").toUpperCase()}`;
        const canvasPortKeys = new Set(canvasPorts.map((p: any) => syncPortKey(p.name, p.direction)));

        // Build name:direction→record maps for existing DB ports
        const dbIfaceByKey = new Map(dbInterfaces.map((i) => [syncPortKey(i.name, i.direction), i]));
        const dbRearByKey = new Map(dbRearPorts.map((r) => [syncPortKey(r.name, r.direction), r]));
        const dbFrontByKey = new Map(dbFrontPorts.map((f) => [syncPortKey(f.name, f.direction), f]));

        // Create new ports or update existing ones with correct signal kind.
        // GUARD: Always resolve the Leonardo signal kind — ports must NEVER be
        // stored in SoT-DB without a kind when one can be inferred.
        const SYNC_SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);
        const syncResolveSignalKind = (port: any): string | undefined => {
          const k = (port.kind || "").toString().toLowerCase();
          if (SYNC_SIGNAL_KINDS.has(k)) return k;
          if (port.signal_kind && SYNC_SIGNAL_KINDS.has(port.signal_kind)) return port.signal_kind;
          if (port.tags?.includes("video")) return "video";
          if (port.tags?.includes("audio")) return "audio";
          if (port.tags?.includes("sync")) return "sync";
          if (port.tags?.includes("network")) return "ip";
          if (port.tags?.includes("fiber")) return "fiber";
          if (port.tags?.includes("control")) return "control";
          if (port.tags?.includes("power")) return "power";
          // Fallback: infer from port type (reuses _PASTE_TYPE_TO_KIND / _normalizeType)
          const rawType = (port.type || "").toString();
          if (rawType) {
            const normalized = _normalizeType(rawType);
            const result = _PASTE_TYPE_TO_KIND[normalized];
            if (result) return result;
          }
          return undefined;
        };
        for (const port of canvasPorts) {
          const kind = port.kind || "video";
          const signalKind = syncResolveSignalKind(port);
          const portDir = ((port as any).direction || "").toUpperCase() || undefined;
          const pk = syncPortKey(port.name, portDir);
          if (kind === "rear_port" || kind === "rearport") {
            const existing = dbRearByKey.get(pk);
            if (!existing) {
              await createSotRearPort({
                device_id: sotDbDeviceId,
                name: port.name,
                type: (port.type || "other").toLowerCase(),
                kind: signalKind,
                direction: portDir,
              });
            } else if (signalKind && !existing.kind) {
              await updateSotRearPort(existing.id, { kind: signalKind });
            }
          } else if (kind === "front_port" || kind === "frontport") {
            const existing = dbFrontByKey.get(pk);
            if (!existing) {
              await createSotFrontPort({
                device_id: sotDbDeviceId,
                name: port.name,
                type: (port.type || "other").toLowerCase(),
                kind: signalKind,
                direction: portDir,
              });
            } else if (signalKind && !existing.kind) {
              await updateSotFrontPort(existing.id, { kind: signalKind });
            }
          } else {
            // Default to interface
            const existing = dbIfaceByKey.get(pk);
            if (!existing) {
              await createSotInterface({
                device_id: sotDbDeviceId,
                name: port.name,
                type: (port.type || "other").toLowerCase(),
                kind: signalKind,
                direction: portDir,
              });
            } else if (signalKind && (!existing.kind || existing.kind === "interface")) {
              await updateSotInterface(existing.id, { kind: signalKind });
            }
          }
        }

        // Delete DB ports that are no longer on canvas
        for (const iface of dbInterfaces) {
          if (!canvasPortKeys.has(syncPortKey(iface.name, iface.direction))) {
            await deleteSotInterface(iface.id);
          }
        }
        for (const rp of dbRearPorts) {
          if (!canvasPortKeys.has(syncPortKey(rp.name, rp.direction))) {
            await deleteSotRearPort(rp.id);
          }
        }
        for (const fp of dbFrontPorts) {
          if (!canvasPortKeys.has(syncPortKey(fp.name, fp.direction))) {
            await deleteSotFrontPort(fp.id);
          }
        }

        // 5. Refresh sotDbMeta and netbox metadata from the updated DB record
        const refreshed = await fetchSotDevice(sotDbDeviceId);
        const deviceId = device.id;

        // Patch a single graph's devices with the refreshed metadata + synced name
        const patchGraph = (g: GraphState): GraphState => ({
          ...g,
          devices: g.devices.map((d) => {
            if (d.id !== deviceId) return d;
            const prevNetbox = (d as any).netbox ?? {};
            return {
              ...d,
              // Propagate the synced name so rack view, control tab, and all canvases stay consistent
              customName: deviceName || d.customName,
              // Update netbox metadata with synced location/rack/position so Control tab reflects changes
              netbox: {
                ...prevNetbox,
                locationId: refreshed.location_id ?? refreshed.location?.id ?? prevNetbox.locationId,
                location: refreshed.location ?? prevNetbox.location,
                rackId: refreshed.rack_id ?? refreshed.rack?.id ?? prevNetbox.rackId,
                rackName: refreshed.rack?.name ?? prevNetbox.rackName,
                position: refreshed.position ?? prevNetbox.position,
                face: refreshed.face ?? prevNetbox.face,
              },
              sotDbMeta: {
                site: refreshed.site ? { id: refreshed.site.id, name: refreshed.site.name, slug: refreshed.site.slug } : (d as any).sotDbMeta?.site,
                location: refreshed.location ? { id: refreshed.location.id, name: refreshed.location.name, slug: refreshed.location.slug } : (d as any).sotDbMeta?.location,
                role: refreshed.role ?? refreshed.device_role ?? (d as any).sotDbMeta?.role,
                deviceType: refreshed.device_type ? {
                  id: refreshed.device_type.id,
                  model: refreshed.device_type.model,
                  slug: refreshed.device_type.slug,
                  u_height: refreshed.device_type.u_height,
                  manufacturer: refreshed.device_type.manufacturer ?? null,
                } : (d as any).sotDbMeta?.deviceType,
                rack: refreshed.rack ?? (d as any).sotDbMeta?.rack,
                position: refreshed.position ?? (d as any).sotDbMeta?.position,
                face: refreshed.face ?? (d as any).sotDbMeta?.face,
              },
            } as any;
          }),
        });

        // Update device across ALL canvases (master + layers) so rack view and control tab reflect changes
        updateGraphsWithHistory((mc) => ({
          master: patchGraph(mc.master),
          layers: Object.fromEntries(
            Object.entries(mc.layers).map(([k, g]) => [k, patchGraph(g as GraphState)]),
          ) as MultiCanvasState["layers"],
        }));
        serverSyncAfterMultiCanvasUpdate();
        // Mark the device dirty so synced name/metadata is persisted by auto-save
        markDeviceDirty(dirtyStateRef.current, deviceId);

        // Re-resolve any SoT cables with unresolved terminations
        const pid = getSessionProjectId();
        if (pid) { try { await reresolveSotCables(pid); } catch { /* best effort */ } }

        setSyncResult({ ok: true, message: "Synced successfully." });
      } catch (err: any) {
        setSyncResult({ ok: false, message: err?.message || "Sync failed." });
      } finally {
        setSyncingWithDb(false);
      }
    },
    [updateGraphsWithHistory],
  );

  // Listen for SoT-DB device updates and propagate changes to all canvases
  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const sotDbDeviceId: number = detail?.deviceId;
      if (!sotDbDeviceId) return;
      try {
        const refreshed = await fetchSotDevice(sotDbDeviceId);
        const refreshedName = refreshed.name || "";

        const patchGraph = (g: GraphState): GraphState => ({
          ...g,
          devices: g.devices.map((d) => {
            if ((d as any).sotDbDeviceId !== sotDbDeviceId) return d;
            const prevNetbox = (d as any).netbox ?? {};
            return {
              ...d,
              customName: refreshedName || d.customName,
              name: refreshedName || d.name,
              uHeight: refreshed.device_type?.u_height ?? (d as any).uHeight,
              netbox: {
                ...prevNetbox,
                rackId: refreshed.rack_id ?? refreshed.rack?.id ?? prevNetbox.rackId,
                rackName: refreshed.rack?.name ?? prevNetbox.rackName,
                position: refreshed.position ?? prevNetbox.position,
                face: refreshed.face ?? prevNetbox.face,
              },
              sotDbMeta: {
                site: refreshed.site ? { id: refreshed.site.id, name: refreshed.site.name, slug: refreshed.site.slug } : (d as any).sotDbMeta?.site,
                location: refreshed.location ? { id: refreshed.location.id, name: refreshed.location.name, slug: refreshed.location.slug } : (d as any).sotDbMeta?.location,
                role: refreshed.role ?? refreshed.device_role ?? (d as any).sotDbMeta?.role,
                deviceType: refreshed.device_type ? {
                  id: refreshed.device_type.id,
                  model: refreshed.device_type.model,
                  slug: refreshed.device_type.slug,
                  u_height: refreshed.device_type.u_height,
                  manufacturer: refreshed.device_type.manufacturer ?? null,
                } : (d as any).sotDbMeta?.deviceType,
                rack: refreshed.rack ?? (d as any).sotDbMeta?.rack,
                position: refreshed.position ?? (d as any).sotDbMeta?.position,
                face: refreshed.face ?? (d as any).sotDbMeta?.face,
              },
            } as any;
          }),
        });

        updateGraphsWithHistory((mc) => ({
          master: patchGraph(mc.master),
          layers: Object.fromEntries(
            Object.entries(mc.layers).map(([k, g]) => [k, patchGraph(g as GraphState)]),
          ) as MultiCanvasState["layers"],
        }));
        serverSyncAfterMultiCanvasUpdate();

        // Mark all affected canvas devices dirty so auto-save persists
        // the refreshed name/metadata from the SoT-DB update
        const currentGraphs = graphsRef.current;
        for (const d of currentGraphs.master.devices) {
          if ((d as any).sotDbDeviceId === sotDbDeviceId) {
            markDeviceDirty(dirtyStateRef.current, d.id);
          }
        }
      } catch (err) {
        console.warn("[SoT-DB] Failed to propagate device update to canvases", err);
      }
    };

    window.addEventListener("sotdb-device-updated", handler);
    return () => window.removeEventListener("sotdb-device-updated", handler);
  }, [updateGraphsWithHistory]);

  // When devices are deleted from SoT-DB, remove them from all canvases
  useEffect(() => {
    const handler = (e: Event) => {
      const sotDbDeviceIds: number[] = (e as CustomEvent).detail?.sotDbDeviceIds;
      if (!sotDbDeviceIds || sotDbDeviceIds.length === 0) return;
      const sotIdSet = new Set(sotDbDeviceIds);
      updateGraphsWithHistory((mc) => {
        // Find canvas device IDs that match the deleted SoT-DB device IDs
        const canvasDeviceIds = new Set<string>();
        const collectIds = (g: GraphState) => {
          for (const d of g.devices) {
            if (sotIdSet.has((d as any).sotDbDeviceId)) {
              canvasDeviceIds.add(d.id);
            }
          }
        };
        collectIds(mc.master);
        for (const g of Object.values(mc.layers)) {
          collectIds(g as GraphState);
        }
        if (canvasDeviceIds.size === 0) return mc;
        let result = mc;
        for (const devId of canvasDeviceIds) {
          result = removeDeviceEverywhere(result, devId);
        }
        return result;
      });
      serverSyncAfterMultiCanvasUpdate();
    };
    window.addEventListener("sotdb-devices-deleted", handler);
    return () => window.removeEventListener("sotdb-devices-deleted", handler);
  }, [serverSyncAfterMultiCanvasUpdate, updateGraphsWithHistory]);

  // When cables are deleted from SoT-DB, remove matching connections from all canvases
  useEffect(() => {
    const handler = (e: Event) => {
      const deletedCables: Array<{ id: number; label?: string | null; termination_a_type: string; termination_a_id: number; termination_b_type: string; termination_b_id: number }> = (e as CustomEvent).detail?.cables;
      if (!deletedCables || deletedCables.length === 0) return;

      // Build a set of cable labels for matching
      const labelSet = new Set<string>();
      for (const cable of deletedCables) {
        if (cable.label) labelSet.add(cable.label);
      }

      if (labelSet.size === 0) return;

      updateGraphsWithHistory((mc) => {
        const pruneConnections = (g: GraphState): GraphState => ({
          ...g,
          connections: g.connections.filter((c) => !c.label || !labelSet.has(c.label)),
        });
        return {
          master: pruneConnections(mc.master),
          layers: Object.fromEntries(
            Object.entries(mc.layers).map(([k, g]) => [k, pruneConnections(g as GraphState)]),
          ) as MultiCanvasState["layers"],
        };
      });
      serverSyncAfterMultiCanvasUpdate();
    };
    window.addEventListener("sotdb-cables-deleted", handler);
    return () => window.removeEventListener("sotdb-cables-deleted", handler);
  }, [serverSyncAfterMultiCanvasUpdate, updateGraphsWithHistory]);

  // When ports are deleted from SoT-DB, remove matching ports from canvas devices and prune connections
  useEffect(() => {
    const handler = (e: Event) => {
      const deletedPorts: Array<{ id: number; name: string; device_id: number; portType: string }> = (e as CustomEvent).detail?.ports;
      if (!deletedPorts || deletedPorts.length === 0) return;

      // Group deleted ports by SoT-DB device_id → port names
      const portNamesByDeviceId = new Map<number, Set<string>>();
      for (const p of deletedPorts) {
        if (!portNamesByDeviceId.has(p.device_id)) portNamesByDeviceId.set(p.device_id, new Set());
        portNamesByDeviceId.get(p.device_id)!.add(p.name);
      }

      updateGraphsWithHistory((mc) => {
        const patchGraph = (g: GraphState): GraphState => {
          // Find canvas devices linked to the SoT-DB devices that had ports deleted
          const affectedDeviceIds = new Set<string>();
          const devicePortNames = new Map<string, Set<string>>();
          for (const d of g.devices) {
            const sotId = (d as any).sotDbDeviceId as number | undefined;
            if (sotId && portNamesByDeviceId.has(sotId)) {
              affectedDeviceIds.add(d.id);
              devicePortNames.set(d.id, portNamesByDeviceId.get(sotId)!);
            }
          }
          if (affectedDeviceIds.size === 0) return g;

          return {
            ...g,
            devices: g.devices.map((d) => {
              const portNames = devicePortNames.get(d.id);
              if (!portNames) return d;
              return { ...d, ports: d.ports.filter((p) => !portNames.has(p.name)) };
            }),
            connections: g.connections.filter((c) => {
              const fromPorts = devicePortNames.get(c.from.deviceId);
              if (fromPorts && c.from.portName && fromPorts.has(c.from.portName)) return false;
              const toPorts = devicePortNames.get(c.to.deviceId);
              if (toPorts && c.to.portName && toPorts.has(c.to.portName)) return false;
              return true;
            }),
          };
        };

        return {
          master: patchGraph(mc.master),
          layers: Object.fromEntries(
            Object.entries(mc.layers).map(([k, g]) => [k, patchGraph(g as GraphState)]),
          ) as MultiCanvasState["layers"],
        };
      });
      serverSyncAfterMultiCanvasUpdate();
    };
    window.addEventListener("sotdb-ports-deleted", handler);
    return () => window.removeEventListener("sotdb-ports-deleted", handler);
  }, [serverSyncAfterMultiCanvasUpdate, updateGraphsWithHistory]);

  /** Open the SoT-DB panel and navigate to the device's entry in the Devices tab */
  const handleEditInDatabase = useCallback(
    (device: any) => {
      const sotDbDeviceId: number | undefined = device.sotDbDeviceId;
      if (!sotDbDeviceId) return;
      window.dispatchEvent(
        new CustomEvent("open-sotdb-device", {
          detail: { deviceId: sotDbDeviceId },
        }),
      );
    },
    [],
  );

  /** Register one or more canvas devices to the SoT-DB using inherited metadata */
  const handleRegisterToSotDb = useCallback(
    async (deviceIds: string[]) => {
      setRegisteringToDb(true);
      setRegisterResult(null);
      let registered = 0;
      try {
        for (const deviceId of deviceIds) {
          const device = graph.devices.find((d) => d.id === deviceId);
          if (!device) continue;
          if ((device as any).sotDbDeviceId) continue; // already registered

          const meta = (device as any).sotDbMeta;
          // Resolve IDs from sotDbMeta first, fallback to current Control Tab selections
          const site_id = meta?.site?.id || (ctrlSelSite && !ctrlSelSite.startsWith("__new__:") ? parseInt(ctrlSelSite, 10) : null) || null;
          const role_id = meta?.role?.id || (ctrlSelRole && !ctrlSelRole.startsWith("__new__:") ? parseInt(ctrlSelRole, 10) : null) || null;
          const device_type_id = meta?.deviceType?.id || (ctrlSelDeviceType && !ctrlSelDeviceType.startsWith("__new__:") ? parseInt(ctrlSelDeviceType, 10) : null) || null;
          const location_id = meta?.location?.id || (ctrlSelLocation && !ctrlSelLocation.startsWith("__new__:") ? parseInt(ctrlSelLocation, 10) : null) || null;
          if (!site_id || !role_id || !device_type_id) {
            setRegisterResult({ ok: false, message: `Device "${device.customName || device.id}" is missing site, role, or device type metadata.` });
            continue;
          }

          const deviceName = (device.customName || (device as any).name || device.id).trim();

          // Create the device in SoT-DB with same site/role/device type/location as original
          const created = await createSotDevice({
            name: deviceName,
            device_type_id,
            role_id,
            site_id,
            ...(location_id ? { location_id } : {}),
          });

          // Build lookups for ports auto-created from device type templates.
          // GUARD: Always resolve Leonardo signal kind — ports must have a kind set.
          const REG_SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);
          const resolveSignalKind = (port: any): string | undefined => {
            const kind = (port.kind || "").toString().toLowerCase();
            if (REG_SIGNAL_KINDS.has(kind)) return kind;
            if (port.signal_kind && REG_SIGNAL_KINDS.has(port.signal_kind)) return port.signal_kind;
            if (port.tags?.includes("video")) return "video";
            if (port.tags?.includes("audio")) return "audio";
            if (port.tags?.includes("sync")) return "sync";
            if (port.tags?.includes("network")) return "ip";
            if (port.tags?.includes("fiber")) return "fiber";
            if (port.tags?.includes("control")) return "control";
            if (port.tags?.includes("power")) return "power";
            // Fallback: infer from port type (reuses _PASTE_TYPE_TO_KIND / _normalizeType)
            const rawType = (port.type || "").toString();
            if (rawType) {
              const normalized = _normalizeType(rawType);
              const result = _PASTE_TYPE_TO_KIND[normalized];
              if (result) return result;
            }
            return undefined;
          };

          // Key by name:direction so same-name ports with different directions are distinct
          const portKey = (name: string, dir?: string | null) => `${name}:${(dir || "").toUpperCase()}`;
          const existingIfaceByKey = new Map<string, { id: number; kind?: string | null }>();
          const existingRearByKey = new Map<string, { id: number; kind?: string | null }>();
          const existingFrontByKey = new Map<string, { id: number; kind?: string | null }>();
          if (created.interfaces) for (const p of created.interfaces) existingIfaceByKey.set(portKey(p.name, p.direction), { id: p.id, kind: p.kind });
          if (created.rear_ports) for (const p of created.rear_ports) existingRearByKey.set(portKey(p.name, p.direction), { id: p.id, kind: p.kind });
          if (created.front_ports) for (const p of created.front_ports) existingFrontByKey.set(portKey(p.name, p.direction), { id: p.id, kind: p.kind });

          for (const port of device.ports || []) {
            const portKind = (port as any).kind || "video";
            const signalKind = resolveSignalKind(port);
            const portDir = ((port as any).direction || "").toUpperCase() || undefined;
            const pk = portKey(port.name, portDir);
            try {
              if (portKind === "rear_port" || portKind === "rearport") {
                const existing = existingRearByKey.get(pk);
                if (existing) {
                  if (signalKind && existing.kind !== signalKind) {
                    await updateSotRearPort(existing.id, { kind: signalKind });
                  }
                } else {
                  await createSotRearPort({
                    device_id: created.id,
                    name: port.name,
                    type: (port.type || "other").toLowerCase(),
                    kind: signalKind,
                    direction: portDir,
                    description: port.description || undefined,
                  });
                }
              } else if (portKind === "front_port" || portKind === "frontport") {
                const existing = existingFrontByKey.get(pk);
                if (existing) {
                  if (signalKind && existing.kind !== signalKind) {
                    await updateSotFrontPort(existing.id, { kind: signalKind });
                  }
                } else {
                  await createSotFrontPort({
                    device_id: created.id,
                    name: port.name,
                    type: (port.type || "other").toLowerCase(),
                    kind: signalKind,
                    direction: portDir,
                    description: port.description || undefined,
                  });
                }
              } else {
                // Signal kinds and "interface" all stored as SotInterface
                const existing = existingIfaceByKey.get(pk);
                if (existing) {
                  if (signalKind && existing.kind !== signalKind) {
                    await updateSotInterface(existing.id, { kind: signalKind });
                  }
                } else {
                  await createSotInterface({
                    device_id: created.id,
                    name: port.name,
                    type: (port.type || "other").toLowerCase(),
                    kind: signalKind,
                    direction: portDir,
                    description: port.description || undefined,
                  });
                }
              }
            } catch {
              // Port may already exist (e.g. duplicate name) — skip silently
            }
          }

          // Fetch the full device record to get metadata
          const refreshed = await fetchSotDevice(created.id);

          // Update the canvas device with SoT-DB link
          const patchGraph = (g: GraphState): GraphState => ({
            ...g,
            devices: g.devices.map((d) => {
              if (d.id !== deviceId) return d;
              return {
                ...d,
                source: "sotdb",
                sotDbDeviceId: created.id,
                customName: deviceName || d.customName,
                sotDbMeta: {
                  site: refreshed.site ? { id: refreshed.site.id, name: refreshed.site.name, slug: refreshed.site.slug } : null,
                  location: refreshed.location ? { id: refreshed.location.id, name: refreshed.location.name, slug: refreshed.location.slug } : null,
                  role: refreshed.role ?? refreshed.device_role ?? null,
                  deviceType: refreshed.device_type ? {
                    id: refreshed.device_type.id,
                    model: refreshed.device_type.model,
                    slug: refreshed.device_type.slug,
                    u_height: refreshed.device_type.u_height,
                    manufacturer: refreshed.device_type.manufacturer ?? null,
                  } : null,
                  rack: refreshed.rack ?? null,
                  position: refreshed.position ?? null,
                  face: refreshed.face ?? null,
                },
              } as any;
            }),
          });

          updateGraphsWithHistory((mc) => ({
            master: patchGraph(mc.master),
            layers: Object.fromEntries(
              Object.entries(mc.layers).map(([k, g]) => [k, patchGraph(g as GraphState)]),
            ) as MultiCanvasState["layers"],
          }));
          serverSyncAfterMultiCanvasUpdate();
          // Mark the device dirty so the SoT-DB link is persisted by auto-save
          markDeviceDirty(dirtyStateRef.current, deviceId);
          registered++;
        }

        if (registered > 0) {
          // Re-resolve any SoT cables that have unresolved terminations (id=0)
          // now that the device and ports exist in the database
          const projectId = getSessionProjectId();
          if (projectId) {
            try { await reresolveSotCables(projectId); } catch { /* best effort */ }
          }
          setRegisterResult({ ok: true, message: `Registered ${registered} device(s) to SoT-DB.` });
        }
      } catch (err: any) {
        setRegisterResult({ ok: false, message: err?.message || "Registration failed." });
      } finally {
        setRegisteringToDb(false);
      }
    },
    [graph.devices, updateGraphsWithHistory, ctrlSelSite, ctrlSelLocation, ctrlSelRole, ctrlSelDeviceType],
  );

  const handleUpdateDevice = useCallback(
    (deviceId: string, updates: Record<string, unknown>) => {
      serverAwareUpdateGraph((g) => ({
        ...g,
        devices: g.devices.map((d) => (d.id === deviceId ? { ...d, ...updates } : d)),
      }));
    },
    [serverAwareUpdateGraph]
  );

  const getSelectedDevice = (): [Device | undefined, number] => {
    const id = Array.from(selectedIds)[0];
    const idx = graph.devices.findIndex((d) => d.id === id);
    return [idx >= 0 ? graph.devices[idx] : undefined, idx];
  };
  const ensureNBFields = (d: Device) => {
    if (!(d as any).__nb_interfaces) (d as any).__nb_interfaces = [] as InterfaceInput[];
    if (!(d as any).__nb_rear_ports) (d as any).__nb_rear_ports = [] as RearPortInput[];
    if (!(d as any).__nb_front_ports) (d as any).__nb_front_ports = [] as FrontPortInput[];
  };

  const openAddNBPort = async (kind: "interface" | "rear" | "front" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power") => {
    try {
      // Fetch SoT-DB choices (always available) and NetBox choices only when activated
      const emptyNbChoices = { interface_types: [], front_port_types: [], rear_port_types: [] };
      const [nbCh, sotCh] = await Promise.all([
        netboxActivated
          ? fetchNetboxChoices().catch(() => emptyNbChoices)
          : Promise.resolve(emptyNbChoices),
        fetchSotChoices().catch(() => null),
      ]);
      const merged: any = { ...nbCh };
      if (sotCh) {
        merged.video_port_types = sotCh.video_port_types || [];
        merged.audio_port_types = sotCh.audio_port_types || [];
        merged.sync_port_types = sotCh.sync_port_types || [];
        merged.communication_port_types = sotCh.communication_port_types || [];
        merged.ip_port_types = sotCh.ip_port_types || [];
        merged.fiber_port_types = sotCh.fiber_port_types || [];
        merged.control_port_types = sotCh.control_port_types || [];
        merged.power_port_types = sotCh.power_port_types || [];
      }
      setNbChoices(merged);
    } catch {
      setNbChoices({ interface_types: [], front_port_types: [], rear_port_types: [] });
    }
    setPortKind(kind);
    setPortModalOpen(true);
  };

  // ─── GUARD: Leonardo signal-kind resolution for port paste ───────────
  // Leonardo uses signal kinds: video, audio, sync, communication, ip, fiber, control, power.
  // NetBox uses: interface, rear_port, front_port — that classification is ONLY for NetBox sync
  // (i.e. when the user explicitly clicks the "Sync Netbox" button).
  // Pasted ports MUST use Leonardo signal kinds. NEVER create pasted ports as
  // "interface" / "rear_port" / "front_port" — that is NetBox logic and must not leak
  // into normal Leonardo operations like copy/paste.
  const _PASTE_SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);
  const _PASTE_TAG_TO_KIND: Record<string, string> = {
    video: "video", audio: "audio", sync: "sync", network: "ip", ip: "ip",
    fiber: "fiber", control: "control", power: "power",
  };
  // Comprehensive port-type → signal-kind mapping (mirrors backend SoT-DB type choices).
  // Keys are NORMALIZED: lowercase, with spaces/dashes/underscores/parens stripped.
  // IMPORTANT: Use exact matching only — never use .includes() to avoid false positives
  // (e.g. "blackburst".includes("st") would incorrectly match fiber connector "st").
  const _PASTE_TYPE_TO_KIND: Record<string, string> = {
    // ── Video ──
    sdi: "video", hdsdi: "video", "3gsdi": "video", "12gsdi": "video",
    hdmi: "video", displayport: "video", vga: "video", dvi: "video",
    ndi: "video", srt: "video", bnc: "video", coax: "video",
    "12gsdi": "video", "6gsdi": "video",
    // ── Audio ──
    xlr: "audio", xlranalog: "audio", xlraes: "audio", madi: "audio",
    dante: "audio", aes67: "audio", aes: "audio", spdif: "audio",
    toslink: "audio", jack: "audio", trs: "audio",
    // ── Sync (all official SoT-DB sync types + common variations) ──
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
    "6p6c": "ip", "6p4c": "ip", "6p2c": "ip",
    "4p4c": "ip", "4p2c": "ip",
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
  /** Normalize a port type string for lookup: lowercase, strip spaces/dashes/underscores/parens. */
  const _normalizeType = (t: string): string => t.toLowerCase().replace(/[-_ ()]/g, "");
  /** Resolve Leonardo signal kind for a port being pasted.
   *  Checks signal_kind → kind → tags → port-type exact lookup.
   *  Returns undefined only when no signal kind can be determined. */
  const resolveLeonardoKindForPaste = (p: Port): string | undefined => {
    const sk = (p as any).signal_kind;
    if (sk && _PASTE_SIGNAL_KINDS.has(sk)) return sk;
    const kind = (p.kind || "").toString().toLowerCase();
    if (_PASTE_SIGNAL_KINDS.has(kind)) return kind;
    if (p.tags) {
      for (const t of p.tags) {
        const mapped = _PASTE_TAG_TO_KIND[t];
        if (mapped) return mapped;
      }
    }
    // Exact lookup on normalized port type — no .includes() to avoid false positives.
    const rawType = (p.type || "").toString();
    if (rawType) {
      const normalized = _normalizeType(rawType);
      const result = _PASTE_TYPE_TO_KIND[normalized];
      if (result) return result;
      // Also try the raw lowercase (e.g. "bnc-sync" with dashes preserved)
      const lower = rawType.toLowerCase();
      const dashResult = _PASTE_TYPE_TO_KIND[lower.replace(/[ ()]/g, "")];
      if (dashResult) return dashResult;
    }
    return undefined;
  };
  const _KIND_TO_TAG: Record<string, string> = {
    video: "video", audio: "audio", sync: "sync", ip: "network",
    fiber: "fiber", control: "control", power: "power", communication: "network",
  };
  /** Build a normalized port for paste, enforcing Leonardo signal-kind logic. */
  const buildPastedPort = (p: Port): Port => {
    const leonardoKind = resolveLeonardoKindForPaste(p);
    const tag = leonardoKind ? _KIND_TO_TAG[leonardoKind] : undefined;
    const existingTags: string[] = (p.tags || []) as string[];
    const tags = tag && !existingTags.includes(tag)
      ? [...existingTags, tag]
      : existingTags.length > 0 ? existingTags : undefined;
    return {
      ...p,
      id: mkUid(),
      // GUARD: Use Leonardo signal kind as primary kind.
      // NEVER set kind to "interface"/"rear_port"/"front_port" here — that is NetBox logic.
      kind: leonardoKind || p.kind || undefined,
      nb_family: leonardoKind || undefined,
      signal_kind: leonardoKind || (p as any).signal_kind || undefined,
      tags: tags as any,
      // Clear all NetBox-specific references — pasted ports are fresh Leonardo ports
      netboxObjectId: undefined,
      netboxObjectType: undefined,
      netboxTemplateId: undefined,
      source: "leonardo" as const,
    } as any;
  };

  /** Auto-grow device body height when ports are added so separator lines keep their visual position. */
  const autoGrowDeviceForPorts = (oldDevice: Device, copy: any) => {
    if (!(copy.portSeparators?.length > 0)) return; // no separators – nothing to stabilise
    const oldPorts: Port[] = oldDevice.ports ?? [];
    const newPorts: Port[] = copy.ports ?? [];
    const oldINs = oldPorts.filter((p: Port) => p.direction === "IN").length;
    const oldOUTs = oldPorts.filter((p: Port) => p.direction === "OUT").length;
    const newINs = newPorts.filter((p: Port) => p.direction === "IN").length;
    const newOUTs = newPorts.filter((p: Port) => p.direction === "OUT").length;
    const oldMaxSide = Math.max(oldINs, oldOUTs, 1);
    const newMaxSide = Math.max(newINs, newOUTs, 1);
    if (newMaxSide <= oldMaxSide) return; // no growth needed
    const bodyH = copy.h ?? 128; // BOX_H default
    const innerH = bodyH - 72 - 18; // BODY_PAD_TOP, BODY_PAD_BOTTOM
    const sepSpace = (copy.portSeparators?.length ?? 0) * 12; // SEP_DIVIDER_H
    const portAreaH = Math.max(innerH - sepSpace, 0);
    const perPortSlot = oldMaxSide > 0 ? portAreaH / oldMaxSide : 24;
    copy.h = bodyH + (newMaxSide - oldMaxSide) * perPortSlot;
  };

  const addNBPort = (payload: any) => {
    serverAwareUpdateGraph((g) => {
      const selId = Array.from(selectedIds)[0];
      const idx = g.devices.findIndex((d) => d.id === selId);
      if (idx < 0) return g;
      const copy: any = { ...g.devices[idx] };
      ensureNBFields(copy);

      // __nb_* arrays are ONLY for NetBox sync (Sync Netbox button).
      // They store the raw payload for NetBox API calls.
      const nbFamily = (payload as any).nb_family || (payload as any).nbFamily || null;
      if ("rear_port_position" in payload) {
        copy.__nb_front_ports = [...copy.__nb_front_ports, payload as any];
      } else if ("positions" in payload) {
        copy.__nb_rear_ports = [...copy.__nb_rear_ports, payload as RearPortInput];
      } else {
        copy.__nb_interfaces = [...copy.__nb_interfaces, payload as InterfaceInput];
      }

      const vName = (payload as any).name || "PORT";
      const vType = String((payload as any).type || "GEN").toUpperCase();
      const vDesc = (payload as any).description || "";
      const vDir: "IN" | "OUT" =
        payload &&
          typeof payload.__direction === "string" &&
          payload.__direction.toLowerCase().startsWith("out")
          ? "OUT"
          : payload && typeof payload.__direction === "string"
            ? "IN"
            : portDirectionFromText(vName, vDesc);

      const signalKind = (payload as any).signal_kind || undefined;
      const signalTag = signalKind === "video" ? "video" : signalKind === "audio" ? "audio" : signalKind === "sync" ? "sync" : signalKind === "ip" ? "network" : signalKind === "fiber" ? "fiber" : signalKind === "control" ? "control" : signalKind === "power" ? "power" : undefined;
      const newPortId = mkUid();
      // GUARD: Visual port uses Leonardo signal kind as primary kind.
      // nb_family should be the signal kind (NOT "interface") for signal-kind ports.
      // The NetBox interface/rear_port/front_port classification is ONLY used in __nb_* arrays
      // above and resolved at Sync Netbox time.
      copy.ports = [
        ...(copy.ports || []),
        {
          id: newPortId,
          name: vName,
          type: vType,
          direction: vDir,
          kind: signalKind || nbFamily || undefined,
          nb_family: signalKind || nbFamily || undefined,
          signal_kind: signalKind,
          tags: signalTag ? [signalTag] : undefined,
        },
      ];

      // If a bay section is selected, add the port to that section's portIds
      if (copy.bayUnified && selectedBaySectionIdx != null && copy.bayUnified.sections[selectedBaySectionIdx]) {
        const sections = copy.bayUnified.sections.map((s: any, i: number) =>
          i === selectedBaySectionIdx ? { ...s, portIds: [...s.portIds, newPortId] } : s
        );
        copy.bayUnified = { ...copy.bayUnified, sections };
      }

      autoGrowDeviceForPorts(g.devices[idx], copy);

      const devices = g.devices.slice();
      devices[idx] = copy;
      return { ...g, devices };
    });
  };

  function directionForClone(copy: any, last: any): "IN" | "OUT" {
    if (typeof last?.__direction === "string") {
      return last.__direction.toLowerCase().startsWith("out") ? "OUT" : "IN";
    }
    const vis = (copy.ports || [])
      .slice()
      .reverse()
      .find((p: any) => p?.name === last?.name);
    if (vis?.direction === "IN" || vis?.direction === "OUT") return vis.direction;
    return portDirectionFromText(last?.name, last?.description);
  }
  
  const cloneLastNBPort = (kind: "interface" | "rear" | "front" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power") => {
    serverAwareUpdateGraph((g) => {
      const selId = Array.from(selectedIds)[0];
      const idx = g.devices.findIndex((d) => d.id === selId);
      if (idx < 0) return g;
      const copy: any = { ...g.devices[idx] };
      ensureNBFields(copy);

      const bump = (name: string) => {
        const m = name.match(/^(.*?)(\d+)\s*$/);
        if (!m) return `${name} 2`;
        const base = m[1].trim();
        const n = parseInt(m[2], 10);
        return `${base} ${n + 1}`;
      };

      const addVisual = (
        name: string,
        type: string,
        description?: string,
        forcedDir?: "IN" | "OUT",
        nbFamily?: string | null,
        signalKind?: string
      ): string => {
        const dir: "IN" | "OUT" = forcedDir || portDirectionFromText(name, description);
        const tag = signalKind === "video" ? "video" : signalKind === "audio" ? "audio" : signalKind === "sync" ? "sync" : signalKind === "ip" ? "network" : signalKind === "fiber" ? "fiber" : signalKind === "control" ? "control" : signalKind === "power" ? "power" : undefined;
        const newPortId = mkUid();
        copy.ports = [
          ...(copy.ports || []),
          {
            id: newPortId,
            name,
            type: String(type || "GEN").toUpperCase(),
            direction: dir,
            kind: signalKind || nbFamily || undefined,
            nb_family: nbFamily || undefined,
            signal_kind: signalKind || undefined,
            tags: tag ? [tag] : undefined,
          },
        ];
        // If a bay section is selected, register the port in that section
        if (copy.bayUnified && selectedBaySectionIdx != null && copy.bayUnified.sections[selectedBaySectionIdx]) {
          const sections = copy.bayUnified.sections.map((s: any, i: number) =>
            i === selectedBaySectionIdx ? { ...s, portIds: [...s.portIds, newPortId] } : s
          );
          copy.bayUnified = { ...copy.bayUnified, sections };
        }
        return newPortId;
      };

      const SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);

      if (SIGNAL_KINDS.has(kind)) {
        // Signal kinds use __nb_interfaces list, filter by signal_kind
        const arr = copy.__nb_interfaces as any[];
        const filtered = arr.filter((p: any) => p.signal_kind === kind);
        if (!filtered.length) return g;
        const last = filtered[filtered.length - 1];
        const next: any = { ...last, name: bump(last.name) };
        next.nb_family = kind;
        next.signal_kind = kind;
        const dir = directionForClone(copy, last);
        next.__direction = dir === "OUT" ? "out" : "in";
        copy.__nb_interfaces = [...arr, next];
        addVisual(next.name, next.type, next.description, dir, kind as any, kind);
      } else if (kind === "interface") {
        const arr = copy.__nb_interfaces as any[];
        if (!arr.length) return g;
        const last = arr[arr.length - 1];
        const next: any = { ...last, name: bump(last.name) };
        next.nb_family = next.nb_family || "interface";
        const dir = directionForClone(copy, last);
        next.__direction = dir === "OUT" ? "out" : "in";
        copy.__nb_interfaces = [...arr, next];
        addVisual(next.name, next.type, next.description, dir, next.nb_family);
      } else if (kind === "rear") {
        const arr = copy.__nb_rear_ports as any[];
        if (!arr.length) return g;
        const last = arr[arr.length - 1];
        const next: any = { ...last, name: bump(last.name) };
        next.nb_family = next.nb_family || "rear_port";
        const dir = directionForClone(copy, last);
        next.__direction = dir === "OUT" ? "out" : "in";
        copy.__nb_rear_ports = [...arr, next];
        addVisual(next.name, next.type, next.description, dir, next.nb_family);
      } else {
        const arr = copy.__nb_front_ports as any[];
        if (!arr.length) return g;
        const last = arr[arr.length - 1];
        const next: any = { ...last, name: bump(last.name) };
        next.nb_family = next.nb_family || "front_port";
        const dir = directionForClone(copy, last);
        next.__direction = dir === "OUT" ? "out" : "in";
        copy.__nb_front_ports = [...arr, next];
        addVisual(next.name, next.type, next.description, dir, next.nb_family);
      }

      autoGrowDeviceForPorts(g.devices[idx], copy);

      const devices = g.devices.slice();
      devices[idx] = copy;
      return { ...g, devices };
    });
  };

  // ── Bulk Port Modal helpers ──
  const openBulkPortModal = async () => {
    try {
      const emptyNbChoices = { interface_types: [], front_port_types: [], rear_port_types: [] };
      const [nbCh, sotCh] = await Promise.all([
        netboxActivated
          ? fetchNetboxChoices().catch(() => emptyNbChoices)
          : Promise.resolve(emptyNbChoices),
        fetchSotChoices().catch(() => null),
      ]);
      const merged: any = { ...nbCh };
      if (sotCh) {
        merged.video_port_types = sotCh.video_port_types || [];
        merged.audio_port_types = sotCh.audio_port_types || [];
        merged.sync_port_types = sotCh.sync_port_types || [];
        merged.communication_port_types = sotCh.communication_port_types || [];
        merged.ip_port_types = sotCh.ip_port_types || [];
        merged.fiber_port_types = sotCh.fiber_port_types || [];
        merged.control_port_types = sotCh.control_port_types || [];
        merged.power_port_types = sotCh.power_port_types || [];
      }
      setNbChoices(merged);
    } catch {
      setNbChoices({ interface_types: [], front_port_types: [], rear_port_types: [] });
    }
    setBulkPortModalOpen(true);
  };

  const handleBulkPortSubmit = (
    ports: Array<{ kind: string; name: string; type: string; direction: "in" | "out"; description: string }>,
    separatorAfterIndices: number[],
  ) => {
    serverAwareUpdateGraph((g) => {
      const selId = Array.from(selectedIds)[0];
      const idx = g.devices.findIndex((d) => d.id === selId);
      if (idx < 0) return g;
      const copy: any = { ...g.devices[idx] };
      ensureNBFields(copy);

      const existingPortCount = (copy.ports || []).length;
      const existingSeps: number[] = copy.portSeparators ? [...copy.portSeparators] : [];

      for (const p of ports) {
        const signalKind = p.kind; // Leonardo signal kind (video, audio, sync, ...)
        const dir = p.direction === "out" ? "out" : "in";
        const description =
          p.description && !/dir=/.test(p.description)
            ? `${p.description} | dir=${dir}`
            : p.description || `dir=${dir}`;

        // Store in NB interfaces array with signal_kind for SoT-DB sync
        copy.__nb_interfaces = [
          ...copy.__nb_interfaces,
          {
            name: p.name.trim(),
            type: p.type.trim(),
            description,
            __direction: dir,
            nb_family: signalKind,
            signal_kind: signalKind,
          },
        ];

        // Add visual port
        const vDir: "IN" | "OUT" = dir === "out" ? "OUT" : "IN";
        const signalTag = signalKind === "video" ? "video" : signalKind === "audio" ? "audio" : signalKind === "sync" ? "sync" : signalKind === "ip" ? "network" : signalKind === "fiber" ? "fiber" : signalKind === "control" ? "control" : signalKind === "power" ? "power" : undefined;
        const newPortId = mkUid();
        copy.ports = [
          ...(copy.ports || []),
          {
            id: newPortId,
            name: p.name.trim(),
            type: String(p.type || "GEN").toUpperCase(),
            direction: vDir,
            kind: signalKind,
            nb_family: signalKind,
            signal_kind: signalKind,
            tags: signalTag ? [signalTag] : undefined,
          },
        ];

        if (copy.bayUnified && selectedBaySectionIdx != null && copy.bayUnified.sections[selectedBaySectionIdx]) {
          const sections = copy.bayUnified.sections.map((s: any, i: number) =>
            i === selectedBaySectionIdx ? { ...s, portIds: [...s.portIds, newPortId] } : s
          );
          copy.bayUnified = { ...copy.bayUnified, sections };
        }
      }

      // Add separator lines: separatorAfterIndices are relative to the new ports,
      // so offset them by existingPortCount to get absolute indices
      const newSeps = separatorAfterIndices.map((i) => existingPortCount + i);
      copy.portSeparators = [...existingSeps, ...newSeps].sort((a, b) => a - b);
      if (copy.portSeparators.length === 0) delete copy.portSeparators;

      autoGrowDeviceForPorts(g.devices[idx], copy);

      const devices = g.devices.slice();
      devices[idx] = copy;
      return { ...g, devices };
    });
  };

  /* === Scales === */
  const idScale = Math.min(
    idMaxScale,
    Math.max(idMinScale, (1 / Math.max(zoom, 0.001)) * idSensitivity)
  );
  const portScale = Math.min(
    portMaxScale,
    Math.max(portMinScale, (1 / Math.max(zoom, 0.001)) * portSensitivity)
  );
  const showIdOverlay = zoom < idOverlayThreshold;
  const idOpacity = Math.min(1, Math.max(0, (1 - zoom) * idOpacityFactor));

  if (!user) {
    return <LoginScreen onLoggedIn={setUser} />;
  }

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100 zoom-scope"
      style={
        {
          "--z": Number.isFinite(zoom) ? zoom : 1,
          "--portBasePx": `${portBasePx}px`,
          "--portMinScale": portMinScale,
          "--portSensitivity": portSensitivity,
          "--portMaxScale": portMaxScale,
          background:
            "linear-gradient(135deg, rgb(15,23,42) 0%, rgb(30,41,59) 100%)",
        } as React.CSSProperties
      }
    >

      {/* DOM-only label scaling — canvas text is handled via props on <Canvas /> */}
      <style>{`
        ${portSelector} {
          --portScale: clamp(var(--portMinScale), calc((1 / var(--z)) * var(--portSensitivity)), var(--portMaxScale));
          font-size: calc(var(--portBasePx) * var(--portScale));
          line-height: 1.05;
          white-space: nowrap;
          transform-origin: left center;
        }
      `}</style>

      {/* Top */}
      <div className="flex items-center gap-3 justify-between w-full">
        <div className="flex items-center gap-3">
          {projectName ? (
            <div className="text-xs text-slate-300">
              {projectName}
            </div>
          ) : null}
          <ProjectToolbar
            onProjectCleared={() => {
              // IMPORTANT: Disconnect WebSocket FIRST, before clearing state.
              // If we clear the graph first, trackGraphChanges() detects all
              // devices as deleted and sends transient "device.delete" ops to
              // other users via the still-open WebSocket.  It can also trigger
              // an auto-save of empty state before React's batched
              // setCurrentProjectId(null) actually disconnects the socket.
              // By disconnecting synchronously upfront, no stale operations or
              // empty state_sync can leak to collaborators.
              wsClient.disconnect();
              setCurrentProjectId(null);
              setCurrentProjectVersionSync(null);
              setIsDirty(false);

              // Now safe to clear canvas state — WebSocket is already closed
              undoStack.current = [];
              redoStack.current = [];
              serverAwareUpdateGraph({ devices: [], connections: [], policy: "mixed-allowed" }, { skipHistory: true });
              updateRoutes([], { skipHistory: true });
              updateRouteStyle(DEFAULT_ROUTE_STYLE, { skipHistory: true });
              setSelectedIds(new Set());
              setRackLayout(createEmptyRackLayout());
              setCanvas3D(createEmpty3DCanvas());
              setProjectName("Untitled Project");
              setPresentUsers([]);
              setSessionProjectId(null);
              setProjectStorage("remote");
              saveLastProject(null);
              currentProjectRef.current = null;
              initialRackLoadRef.current = false;
            }}
            onProjectLoaded={(proj) => {
              applyLoadedProject(proj, proj.name || "Imported Project");
            }}
            getCurrentState={() => {
              return buildProjectStatePayload();
            }}
            setProjectName={(name) => setProjectName(name)}
            onOpenMasterCanvas={handleOpenMasterCanvas}
            onOpenLayerCanvas={handleLayerSelect}
            currentProjectName={projectName}
            currentProjectId={currentProjectId}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-slate-300">
          <div>
            <div>Signed in as {user.name || user.email} ({user.id})</div>
            {currentProjectId ? (
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <span>Editing:</span>
                {(presentUsers.length ? presentUsers : [user.id]).map((uid) => {
                  const PRESENCE_COLORS = ["#f472b6", "#34d399", "#60a5fa", "#fbbf24", "#a78bfa", "#fb923c"];
                  const colorIdx = Math.abs([...uid].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % PRESENCE_COLORS.length;
                  const color = PRESENCE_COLORS[colorIdx];
                  const isSelf = uid === user?.id;
                  const shortName = uid.length > 8 ? uid.slice(0, 8) + "..." : uid;
                  return (
                    <span key={uid} className="inline-flex items-center gap-0.5" title={uid}>
                      <span
                        className="inline-block w-2 h-2 rounded-full animate-pulse"
                        style={{ backgroundColor: color, animationDuration: isSelf ? "0s" : "2s" }}
                      />
                      <span style={{ color: isSelf ? "#94a3b8" : color }}>{isSelf ? "You" : shortName}</span>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExportPdfOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 flex items-center gap-1 text-xs transition-all duration-150 hover:shadow-sm"
              title="Export canvas as vector SVG/PDF"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => setHelpModalOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 flex items-center gap-1 text-xs transition-all duration-150 hover:shadow-sm"
              title="Help & Documentation"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Help
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs transition-all duration-150 hover:shadow-sm"
            >
              Log out
            </button>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Left tools */}
          <CollapsiblePanel
            side="left"
            title="Leonardo"
            isCollapsed={isLeftPanelCollapsed}
            onToggle={() => setLeftPanelCollapsed(!isLeftPanelCollapsed)}
            width="18rem"
          >
            <aside className="relative pl-12 p-4 overflow-y-auto h-full">
          {canvasKind === "3d" ? (
            /* 3D Canvas Toolbar */
            <Toolbar3D
              state={canvas3D}
              onStateChange={setCanvas3D}
              rackLayout={rackLayout}
              onBack={handleBack2DFromCanvas}
              viewMode={viewMode3D}
              onViewModeChange={setViewMode3D}
              movementAxis={movementAxis3D}
              onMovementAxisChange={setMovementAxis3D}
              mineSurface={mineSurface3D}
              onMineSurfaceChange={setMineSurface3D}
              minePlacement={minePlacement3D}
              onMinePlacementChange={setMinePlacement3D}
            />
          ) : (
            <>
          <h3 className="text-sm font-semibold text-slate-200 mb-3">Equipment</h3>

          {/* Thin vertical rail inside the left sidebar */}
          <div className="absolute left-0 top-0 bottom-0 w-12 border-r border-slate-700/40 bg-slate-950/70 p-2 flex flex-col items-center gap-1.5" style={{ backdropFilter: "blur(8px)" }}>
            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "selectAll" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("selectAll")}
              title="Just mouse (V)"
            >
              <LuMousePointer />
            </button>
            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "pan" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("pan")}
              title="Move canvas (Z)"
            >
              <LuHand />
            </button>
            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "selectDevices" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("selectDevices")}
              title="Device selector (D)"
            >
              <LuBoxSelect />
            </button>
            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "selectCables" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("selectCables")}
              title="Cable selector (C)"
            >
              <LuCable />
            </button>

            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "selectVertices" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("selectVertices")}
              title="Vertex selector (F)"
            >
              <LuMilestone />
            </button>

            <button
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "routeDraw" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("routeDraw")}
              title="Route draw (R)"
            >
              <LuGitBranch />
            </button>

            {/* Pick connection tool (E) */}
            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "routePick" ? "bg-sky-500/15 border-sky-500/50 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setMode("routePick")}
              title="Pick connection tool (E)"
            >
              <LuPlug />  {/* lucide-react */}
            </button>

            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "vertexConnect" || vertexConnectOpen ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => {
                setMode("vertexConnect");
                setVertexConnectOpen(true);
              }}
              title="Vertex Connect (G)"
            >
              <LuLink2 />
            </button>

            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "patchPanel" ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => {
                setMode("patchPanel");
                setPatchPanelOpen(selectedCableIds.size > 0);
              }}
              title="Patch panel"
            >
              <LuGrid />
            </button>

            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "crossPoints" || crossPointsModalOpen ? "bg-amber-500/15 border-amber-500/50 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => {
                setMode("crossPoints");
                setCrossPointsModalOpen(true);
              }}
              title="Cross Points (Y)"
            >
              <TbGridDots />
            </button>

            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "videoFlow" ? "bg-cyan-500/15 border-cyan-500/50 text-cyan-300 shadow-[0_0_8px_rgba(6,182,212,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => {
                setMode("videoFlow");
                setVideoFlowHighlight(null);
              }}
              title="Video Flow (U)"
            >
              <LuActivity />
            </button>

            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${mode === "networkConfig" || networkConfigModalOpen ? "bg-indigo-500/15 border-indigo-500/50 text-indigo-300 shadow-[0_0_8px_rgba(99,102,241,0.12)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => {
                setMode("networkConfig");
                setNetworkConfigModalOpen(true);
              }}
              title="Network Switch Configuration (N)"
            >
              <LuNetwork />
            </button>

            {/* Drawing Tool - only available on layer canvases */}
            {canvasKind === "layer" && (
              <button
                type="button"
                className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${drawingMode ? "bg-amber-500/20 border-amber-400/50 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.15)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
                onClick={() => {
                  setDrawingMode((prev) => !prev);
                  if (!drawingMode) {
                    setDrawingTool("select");
                    setSelectedDrawingIds(new Set());
                  }
                }}
                title="Drawing Tool (P) - Add notes, shapes, arrows"
              >
                <LuPencil />
              </button>
            )}

            {/* Separator */}
            <div className="w-6 border-t border-slate-700/40 my-0.5" />

            {/* 3D Canvas button */}
            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${(canvasKind as string) === "3d" ? "bg-orange-500/20 border-orange-400/50 text-orange-300 shadow-[0_0_8px_rgba(249,115,22,0.15)]" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={handleOpen3DCanvas}
              title="3D Canvas - Cable Length Calculator"
            >
              <TbCube />
            </button>

            {/* Black & White Filter button */}
            <button
              type="button"
              className={`w-8 h-8 grid place-items-center rounded-lg border transition-all duration-150 ${bwMode ? "bg-white/10 border-slate-400/50 text-slate-200" : "bg-slate-900/80 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600 hover:bg-slate-800/80"}`}
              onClick={() => setBwMode((prev) => !prev)}
              title="Black & White Mode - Toggle grayscale filter (wires remain colored)"
            >
              <TbColorFilter />
            </button>
          </div>

          {/* Leonardo Logo */}
          <div className="mb-4 flex flex-col items-center justify-center py-2">
            <div className="relative w-24 h-24 flex items-center justify-center">
              {/* Red circle - outermost, rotates clockwise with dissolving */}
              <div
                className="absolute w-20 h-20 rounded-full"
                style={{
                  border: "2px solid rgba(239, 68, 68, 0.8)",
                  animation: "logo-rotate-red 20s linear infinite"
                }}
              />
              {/* Green circle - middle, rotates counter-clockwise with dissolving */}
              <div
                className="absolute w-[4.5rem] h-[4.5rem] rounded-full"
                style={{
                  border: "2px solid rgba(34, 197, 94, 0.6)",
                  animation: "logo-rotate-green 25s linear infinite"
                }}
              />
              {/* Blue circle - inner, rotates clockwise with dissolving */}
              <div
                className="absolute w-16 h-16 rounded-full"
                style={{
                  border: "2px solid rgba(59, 130, 246, 0.4)",
                  animation: "logo-rotate-blue 30s linear infinite"
                }}
              />
              {/* White square - rotates smoothly */}
              <div
                className="absolute w-14 h-14"
                style={{
                  border: "2px solid rgba(255, 255, 255, 0.7)",
                  boxShadow: "0 0 15px rgba(255, 255, 255, 0.2)",
                  animation: "logo-rotate-square 25s linear infinite"
                }}
              />
              {/* Golden ratio spiral with animated gradient */}
              <svg className="absolute w-full h-full" viewBox="0 0 400 400" style={{ animation: "logo-spiral-glow 6s ease-in-out infinite" }}>
                <defs>
                  <linearGradient id="spiralGradientSidebar" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#EF4444" stopOpacity="0.6">
                      <animate attributeName="stop-color" values="#EF4444;#22C55E;#3B82F6;#EF4444" dur="6s" repeatCount="indefinite"/>
                    </stop>
                    <stop offset="50%" stopColor="#22C55E" stopOpacity="0.6">
                      <animate attributeName="stop-color" values="#22C55E;#3B82F6;#EF4444;#22C55E" dur="6s" repeatCount="indefinite"/>
                    </stop>
                    <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.6">
                      <animate attributeName="stop-color" values="#3B82F6;#EF4444;#22C55E;#3B82F6" dur="6s" repeatCount="indefinite"/>
                    </stop>
                  </linearGradient>
                </defs>
                <path
                  d="M 200 200 Q 200 150 250 150 Q 300 150 300 200 Q 300 280 220 280 Q 120 280 120 180 Q 120 80 220 80 Q 340 80 340 200"
                  fill="none"
                  stroke="url(#spiralGradientSidebar)"
                  strokeWidth="2"
                />
              </svg>
              {/* Technical sketch lines (RGB pulsing) */}
              <svg className="absolute w-full h-full" viewBox="0 0 400 400">
                <line x1="0" y1="200" x2="400" y2="200" stroke="#EF4444" strokeWidth="1" style={{ animation: "logo-pulse-red 3s ease-in-out infinite" }}/>
                <line x1="200" y1="0" x2="200" y2="400" stroke="#22C55E" strokeWidth="1" style={{ animation: "logo-pulse-green 3s ease-in-out infinite 1s" }}/>
                <line x1="50" y1="50" x2="350" y2="350" stroke="#3B82F6" strokeWidth="0.5" style={{ animation: "logo-pulse-blue 3s ease-in-out infinite 2s" }}/>
                <line x1="350" y1="50" x2="50" y2="350" stroke="#EF4444" strokeWidth="0.5" style={{ animation: "logo-pulse-red 3s ease-in-out infinite 0.5s" }}/>
              </svg>
              {/* Ornamental corners (RGB pulsing) */}
              <svg className="absolute w-full h-full" viewBox="0 0 400 400">
                <path d="M 20 20 L 80 20 L 80 30 L 30 30 L 30 80 L 20 80 Z" fill="#EF4444" style={{ animation: "logo-pulse-red 4s ease-in-out infinite" }}/>
                <path d="M 380 20 L 320 20 L 320 30 L 370 30 L 370 80 L 380 80 Z" fill="#22C55E" style={{ animation: "logo-pulse-green 4s ease-in-out infinite 1.3s" }}/>
                <path d="M 20 380 L 80 380 L 80 370 L 30 370 L 30 320 L 20 320 Z" fill="#3B82F6" style={{ animation: "logo-pulse-blue 4s ease-in-out infinite 2.6s" }}/>
                <path d="M 380 380 L 320 380 L 320 370 L 370 370 L 370 320 L 380 320 Z" fill="#EF4444" style={{ animation: "logo-pulse-red 4s ease-in-out infinite 0.7s" }}/>
              </svg>
              {/* Central Letter - WHITE with glow */}
              <span
                className="relative z-10 text-4xl font-light italic"
                style={{
                  color: "#FFFFFF",
                  fontFamily: "Garamond, Georgia, serif",
                  animation: "logo-glow-white 3s ease-in-out infinite"
                }}
              >
                L
              </span>
            </div>
            {/* Text below logo - WHITE */}
            <div
              className="mt-2 text-base font-light tracking-widest uppercase"
              style={{
                color: "#FFFFFF",
                fontFamily: "Garamond, Georgia, serif",
                textShadow: "0 2px 10px rgba(255, 255, 255, 0.3)"
              }}
            >
              LEONARDO
            </div>
            <div
              className="mt-1 text-xs tracking-wider uppercase font-light"
              style={{ color: "rgba(255, 255, 255, 0.6)" }}
            >
              Engineering Excellence
            </div>
          </div>

          {/* Master Canvas */}
          <button
            className="w-full mb-3 px-4 py-2 rounded-lg font-medium text-slate-50 transition-all duration-150 bg-blue-600/90 hover:bg-blue-500/90 hover:shadow-[0_0_12px_rgba(59,130,246,0.2)]"
            onClick={handleOpenMasterCanvas}
          >
            Master Canvas
          </button>
          <div className="space-y-1">
            {LAYER_META.map(({ id, label }) => {
              const colorMap: Record<string, string> = {
                video: "bg-purple-600/90 hover:bg-purple-500/90 hover:shadow-[0_0_10px_rgba(168,85,247,0.15)]",
                audio: "bg-emerald-600/90 hover:bg-emerald-500/90 hover:shadow-[0_0_10px_rgba(16,185,129,0.15)]",
                network: "bg-sky-600/90 hover:bg-sky-500/90 hover:shadow-[0_0_10px_rgba(14,165,233,0.15)]",
                ip: "bg-indigo-600/90 hover:bg-indigo-500/90 hover:shadow-[0_0_10px_rgba(99,102,241,0.15)]",
                fiber: "bg-amber-500/90 hover:bg-amber-400/90 hover:shadow-[0_0_10px_rgba(245,158,11,0.15)]",
                power: "bg-red-600/90 hover:bg-red-500/90 hover:shadow-[0_0_10px_rgba(239,68,68,0.15)]",
                control: "bg-cyan-600/90 hover:bg-cyan-500/90 hover:shadow-[0_0_10px_rgba(6,182,212,0.15)]",
                monitoring: "bg-lime-600/90 hover:bg-lime-500/90 hover:shadow-[0_0_10px_rgba(132,204,22,0.15)]",
                sync: "bg-slate-600/90 hover:bg-slate-500/90 hover:shadow-[0_0_10px_rgba(100,116,139,0.15)]",
              };
              // Collect extra layers for this base type
              const extras = (graphs.extraLayers ?? []).filter((e) => e.baseType === id);
              const isActive = normalizedActiveLayer === id && canvasKind === "layer";
              return (
                <div key={id}>
                  <div className="flex items-center gap-0.5">
                    <button
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-50 transition-all duration-150 ${colorMap[id] || "bg-slate-600/90 hover:bg-slate-500/90"} ${isActive ? "ring-1 ring-white/50" : ""}`}
                      onClick={() => handleLayerSelect(id)}
                    >
                      {label} canvas
                    </button>
                    <button
                      className="flex-none rounded-md px-1.5 py-1.5 text-[10px] font-bold text-slate-300 hover:text-white bg-slate-700/60 hover:bg-slate-600/80 transition-all duration-150"
                      onClick={() => handleAddExtraLayer(id)}
                      title={`Add another ${label} layer`}
                    >
                      +
                    </button>
                  </div>
                  {/* Render extra layers for this type */}
                  {extras.map((extra) => {
                    const isExtraActive = normalizedActiveLayer === extra.id && canvasKind === "layer";
                    return (
                      <div key={extra.id} className="flex items-center gap-0.5 ml-3 mt-0.5">
                        <button
                          className={`flex-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-all duration-150 ${colorMap[id]?.replace(/\/90/g, "/70") || "bg-slate-600/70 hover:bg-slate-500/70"} ${isExtraActive ? "ring-1 ring-white/50" : ""}`}
                          onClick={() => handleLayerSelect(extra.id)}
                        >
                          {extra.label}
                        </button>
                        <button
                          className="flex-none rounded-md px-1 py-1 text-[9px] font-bold text-slate-400 hover:text-red-300 bg-slate-700/40 hover:bg-red-900/40 transition-all duration-150"
                          onClick={() => handleRemoveExtraLayer(extra.id)}
                          title={`Remove ${extra.label}`}
                        >
                          x
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Dummy Device - create a configurable placeholder device */}
          <div className="mt-4 rounded-xl border border-emerald-700/40 bg-emerald-900/10 p-2.5">
            <div className="text-[10px] font-semibold text-emerald-500 uppercase tracking-wider mb-2">Dummy Device</div>
            <button
              type="button"
              className="w-full px-3 py-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-500/80 text-xs font-medium transition-all duration-150 hover:shadow-[0_0_8px_rgba(16,185,129,0.2)]"
              onClick={() => setDummyDeviceOpen(true)}
              title="Create a configurable dummy device on the canvas"
            >
              + Dummy Device
            </button>
          </div>

          {/* Bulk Add Ports button */}
          <div className="mt-4">
            <button
              type="button"
              className="w-full px-3 py-2.5 rounded-xl font-semibold text-sm transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed bg-gradient-to-r from-indigo-600/90 to-violet-600/90 hover:from-indigo-500/90 hover:to-violet-500/90 hover:shadow-[0_0_16px_rgba(99,102,241,0.25)] text-white border border-indigo-500/30"
              onClick={openBulkPortModal}
              disabled={!selectedIds.size}
              title="Open bulk port editor — add multiple ports of any kind with separator lines"
            >
              + Add Ports
            </button>
          </div>

          {/* Signal-kind port buttons (Video/Audio/Sync/Communication/IP/Fiber/Control/Power) - always visible */}
          <div className="mt-4 rounded-xl border border-slate-700/40 bg-slate-900/30 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Signal Ports</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" className="px-2 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(244,63,94,0.15)]" onClick={() => openAddNBPort("video")} disabled={!selectedIds.size} title="Add a Video port">+ Video</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(244,63,94,0.15)]" onClick={() => cloneLastNBPort("video")} disabled={!selectedIds.size} title="Clone last Video port">Clone Video</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(245,158,11,0.15)]" onClick={() => openAddNBPort("audio")} disabled={!selectedIds.size} title="Add an Audio port">+ Audio</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(245,158,11,0.15)]" onClick={() => cloneLastNBPort("audio")} disabled={!selectedIds.size} title="Clone last Audio port">Clone Audio</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-teal-600/80 hover:bg-teal-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(20,184,166,0.15)]" onClick={() => openAddNBPort("sync")} disabled={!selectedIds.size} title="Add a Sync port">+ Sync</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-teal-600/80 hover:bg-teal-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(20,184,166,0.15)]" onClick={() => cloneLastNBPort("sync")} disabled={!selectedIds.size} title="Clone last Sync port">Clone Sync</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-yellow-600/80 hover:bg-yellow-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(234,179,8,0.15)]" onClick={() => openAddNBPort("communication")} disabled={!selectedIds.size} title="Add a Communication port">+ Comm</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-yellow-600/80 hover:bg-yellow-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(234,179,8,0.15)]" onClick={() => cloneLastNBPort("communication")} disabled={!selectedIds.size} title="Clone last Communication port">Clone Comm</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-sky-600/80 hover:bg-sky-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(14,165,233,0.15)]" onClick={() => openAddNBPort("ip")} disabled={!selectedIds.size} title="Add an IP/Network port">+ IP</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-sky-600/80 hover:bg-sky-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(14,165,233,0.15)]" onClick={() => cloneLastNBPort("ip")} disabled={!selectedIds.size} title="Clone last IP/Network port">Clone IP</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-violet-600/80 hover:bg-violet-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(139,92,246,0.15)]" onClick={() => openAddNBPort("fiber")} disabled={!selectedIds.size} title="Add a Fiber port">+ Fiber</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-violet-600/80 hover:bg-violet-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(139,92,246,0.15)]" onClick={() => cloneLastNBPort("fiber")} disabled={!selectedIds.size} title="Clone last Fiber port">Clone Fiber</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-cyan-600/80 hover:bg-cyan-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(6,182,212,0.15)]" onClick={() => openAddNBPort("control")} disabled={!selectedIds.size} title="Add a Control port">+ Control</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-cyan-600/80 hover:bg-cyan-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(6,182,212,0.15)]" onClick={() => cloneLastNBPort("control")} disabled={!selectedIds.size} title="Clone last Control port">Clone Control</button>

              <button type="button" className="px-2 py-1.5 rounded-lg bg-slate-500/80 hover:bg-slate-400/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(100,116,139,0.15)]" onClick={() => openAddNBPort("power")} disabled={!selectedIds.size} title="Add a Power port">+ Power</button>
              <button type="button" className="px-2 py-1.5 rounded-lg bg-slate-500/80 hover:bg-slate-400/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(100,116,139,0.15)]" onClick={() => cloneLastNBPort("power")} disabled={!selectedIds.size} title="Clone last Power port">Clone Power</button>
            </div>
          </div>

          {/* NetBox port buttons (Interface/Rear/Front) - only visible when Sync NetBox is activated */}
          {netboxActivated && (
          <div className="mt-2 rounded-xl border border-slate-700/40 bg-slate-900/30 p-2.5">
            <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Interfaces / Rear / Front</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-blue-600/80 hover:bg-blue-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(59,130,246,0.15)]"
                onClick={() => openAddNBPort("interface")}
                disabled={!selectedIds.size}
                title="Add an Interface to the selected device"
              >
                + Interface
              </button>
              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-blue-600/80 hover:bg-blue-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(59,130,246,0.15)]"
                onClick={() => cloneLastNBPort("interface")}
                disabled={!selectedIds.size}
                title="Clone last added Interface"
              >
                Clone Interface
              </button>

              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-orange-600/80 hover:bg-orange-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(249,115,22,0.15)]"
                onClick={() => openAddNBPort("rear")}
                disabled={!selectedIds.size}
                title="Add a Rear Port to the selected device"
              >
                + Rear
              </button>
              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-orange-600/80 hover:bg-orange-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(249,115,22,0.15)]"
                onClick={() => cloneLastNBPort("rear")}
                disabled={!selectedIds.size}
                title="Clone last added Rear Port"
              >
                Clone Rear
              </button>

              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-purple-600/80 hover:bg-purple-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(168,85,247,0.15)]"
                onClick={() => openAddNBPort("front")}
                disabled={!selectedIds.size}
                title="Add a Front Port to the selected device"
              >
                + Front
              </button>
              <button
                type="button"
                className="px-2 py-1.5 rounded-lg bg-purple-600/80 hover:bg-purple-500/80 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 hover:shadow-[0_0_8px_rgba(168,85,247,0.15)]"
                onClick={() => cloneLastNBPort("front")}
                disabled={!selectedIds.size}
                title="Clone last added Front Port"
              >
                Clone Front
              </button>
            </div>
          </div>
          )}

          {/* NetBox Registry toggle - only visible when netbox is activated */}
          {netboxActivated && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowNetboxRegistry(!showNetboxRegistry)}
              className="w-full px-4 py-2 rounded-lg font-semibold bg-red-400 hover:bg-red-300 text-slate-900 text-sm"
              title="Toggle NetBox Registry tools"
            >
              {showNetboxRegistry ? "Hide NetBox Registry" : "NetBox Registry"}
            </button>

            {showNetboxRegistry && (
              <div className="mt-2 space-y-3">
                {/* Registry entries */}
                <div className="rounded-xl border border-slate-700/60 p-2">
                  <div className="text-xs font-semibold text-slate-300 mb-2">Registry</div>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() => setRegistrySiteOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-green-600 hover:bg-green-700"
                      title="Create or ensure a Site in NetBox"
                    >
                      Site
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryLocationOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create or ensure a Location in NetBox"
                    >
                      Location
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryRackOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create or ensure a Rack in NetBox"
                    >
                      Rack
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryTypeManagerOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create or ensure a Device Type in NetBox"
                    >
                      Device Type
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryDeviceOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create a Device in NetBox and import into this project"
                    >
                      Device
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryRoleOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create or ensure a Device Role in NetBox"
                    >
                      Device Role
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistryMfgOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Create or ensure a Manufacturer in NetBox"
                    >
                      Manufacturer
                    </button>
                    <button
                      type="button"
                      onClick={() => setBayManagerOpen(true)}
                      className="w-full px-3 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700"
                      title="Manage device/module bays for frames"
                    >
                      Bay Manager
                    </button>
                  </div>
                </div>

                {/* Equipment actions */}
                <div className="rounded-xl border border-slate-700/60 p-2">
                  <button
                    type="button"
                    className="w-full mb-3 bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg font-medium"
                    onClick={() => setAddOpen(true)}
                    title="Add a new device to the canvas"
                  >
                    + Add Equipment
                  </button>

                  <div className="grid grid-cols-3 gap-2 mb-3">
                    <button
                      type="button"
                      className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-2 rounded-lg text-sm"
                      onClick={() => setClipboard(copySelectedDevices(graph, selectedIds))}
                      disabled={!selectedIds.size}
                      title="Copy selected devices"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-2 rounded-lg text-sm"
                      onClick={() => clipboard.length && serverAwareUpdateGraph(pasteDevices(graph, clipboard))}
                      disabled={!clipboard.length}
                      title="Paste previously copied devices"
                    >
                      Paste
                    </button>
                    <button
                      type="button"
                      className="bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-2 rounded-lg text-sm"
                      onClick={() => {
                        if (selectedVertexIds.size) {
                          handleDeleteVertices(selectedVertexIds);
                          return;
                        }
                        if (!selectedIds.size) return;
                        serverAwareUpdateGraph(deleteSelectedDevices(graph, selectedIds));
                        setSelectedIds(new Set());
                      }}
                      disabled={!selectedIds.size && !selectedVertexIds.size}
                      title="Delete selected devices"
                    >
                      Delete
                    </button>
                  </div>

                  {/* NetBox actions */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setImportOpen(true)}
                      className="w-full px-4 py-2 rounded-lg font-medium bg-green-600 hover:bg-green-700"
                      title="Import devices from NetBox"
                    >
                      NetBox Import
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const first = Array.from(selectedIds)[0];
                        if (!first) return alert("Select one device on the canvas to export.");
                        setExportDeviceOpen(true);
                      }}
                      className="w-full px-4 py-2 rounded-lg font-medium bg-orange-600 hover:bg-orange-700"
                      title="Export the selected canvas device to NetBox"
                    >
                      Export Device
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportSessionKey((prev) => getNextExportSessionKey(prev));
                        setIsExportOpen(true);
                      }}
                      className="w-full px-4 py-2 rounded-lg font-medium bg-purple-600 hover:bg-purple-700"
                      title="Export entire canvas (site/device/ports)"
                    >
                      Export Canvas
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const first = Array.from(selectedIds)[0];
                        if (!first) return alert("Select one device on the canvas to export its ports.");
                        setExportPortsOpen(true);
                      }}
                      className="w-full px-4 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={!selectedIds.size}
                      title="Export ports of the selected canvas device to NetBox"
                    >
                      Export Ports
                    </button>
                  </div>
                </div>

                {/* Bulk actions */}
                <div className="rounded-xl border border-slate-700/60 p-2">
                  <div className="text-xs font-semibold text-slate-300 mb-2">Bulk Actions</div>
                  <button
                    type="button"
                    onClick={() => setBulkAssignOpen(true)}
                    disabled={!selectedIds.size}
                    className="w-full px-3 py-2 rounded-lg font-medium bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Assign Site/Location for all selected devices"
                  >
                    Assign Site / Location (selected)
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Port / Cable Bible button */}
          <div className="mt-4 mb-2">
            <button
              type="button"
              onClick={() => setBibleModalOpen(true)}
              className="w-full px-4 py-2 rounded-lg font-medium text-sm bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 border border-amber-500/30 transition-colors"
              title="Port shapes, signal colours and cable colour reference"
            >
              Port / Cable Bible
            </button>
          </div>
            </>
          )}
            </aside>
          </CollapsiblePanel>

          {/* Canvas + device ID overlay */}
          <main
            className="flex flex-col flex-1 min-w-0 min-h-0 p-4 overflow-hidden"
            style={{
              backgroundColor: bwMode ? "#ffffff" : "#0f172a",
              transition: "background-color 200ms ease",
            }}
          >
          <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
            {canvasKind === "3d" ? (
              <ThreeCanvas
                state={canvas3D}
                onStateChange={setCanvas3D}
                rackLayout={rackLayout}
                projectDevices={projectDevices}
                viewMode={viewMode3D}
                onViewModeChange={setViewMode3D}
                movementAxis={movementAxis3D}
                onMovementAxisChange={setMovementAxis3D}
                mineSurface={mineSurface3D}
                minePlacement={minePlacement3D}
              />
            ) : canvasKind === "master" ? (
              <MasterCanvas
                graphs={graphs}
                setGraphs={(updater) => { updateGraphsWithHistory((prev) => {
                  const next = updater(prev);
                  // Track device AND connection changes for partial sync dirty state.
                  // MasterCanvas may add/remove devices via setGraphs() directly
                  // (e.g. handleDropDeviceOnRack for SoT-DB devices, or
                  // handleDeleteDeviceEverywhere which cascades to connections),
                  // bypassing updateGraph() which normally calls trackGraphChanges().
                  const dirty = dirtyStateRef.current;
                  const prevIds = new Set(prev.master.devices.map(d => d.id));
                  const nextIds = new Set(next.master.devices.map(d => d.id));
                  const prevMap = new Map(prev.master.devices.map(d => [d.id, d]));
                  const addedDevices: Record<string, any>[] = [];
                  const deletedIds: string[] = [];
                  for (const device of next.master.devices) {
                    if (!prevIds.has(device.id)) {
                      markDeviceDirty(dirty, device.id);
                      addedDevices.push(device as Record<string, any>);
                    } else if (prevMap.get(device.id) !== device) {
                      markDeviceDirty(dirty, device.id);
                    }
                  }
                  for (const device of prev.master.devices) {
                    if (!nextIds.has(device.id)) {
                      markDeviceDeleted(dirty, device.id);
                      deletedIds.push(device.id);
                    }
                  }
                  // In server mode, send CommandBus commands so the server-side
                  // state cache stays in sync (setGraphs bypasses useServerModeGraph).
                  if (isServerMode) {
                    for (const device of addedDevices) {
                      serverAddDevice(device);
                    }
                    if (deletedIds.length > 0) {
                      serverDeleteDevices(deletedIds);
                    }
                    // Track connection deletions from master (e.g. cascaded by removeDeviceEverywhere)
                    const prevConnIds = new Set(prev.master.connections.map(c => c.id));
                    const nextConnIds = new Set(next.master.connections.map(c => c.id));
                    for (const conn of prev.master.connections) {
                      if (!nextConnIds.has(conn.id)) {
                        markConnectionDeleted(dirty, conn.id);
                      }
                    }
                    for (const conn of next.master.connections) {
                      if (!prevConnIds.has(conn.id)) {
                        markConnectionDirty(dirty, conn.id);
                      }
                    }
                    // If any layer canvas changed, mark graphsByCanvas dirty so the
                    // full multi-canvas state is saved (layers are not covered by
                    // flat-level partial sync fields).
                    for (const key of Object.keys(prev.layers)) {
                      if ((prev.layers as any)[key] !== (next.layers as any)[key]) {
                        markGraphsByCanvasDirty(dirty);
                        break;
                      }
                    }
                  }
                  return next;
                });
                  serverSyncAfterMultiCanvasUpdate();
                }}
                rackLayout={rackLayout}
                setRackLayout={handleRackLayoutChange}
                focusedRackId={focusedRack.rackId}
                focusedRackDeviceId={focusedRack.deviceId}
                onRackFocusConsumed={handleRackFocusConsumed}
                onAssignDeviceToLayer={assignDeviceToLayerFromMaster}
                projectId={currentProjectId}
                onDeviceSelected={handleMasterDeviceSelected}
                netboxSelection={netboxSelection}
                onNetboxSelectionChange={handleNetboxSelectionChange}
                onProjectRefresh={refreshProjectFromServer}
                projectSotdbSiteId={currentProjectRef.current?.sotdbSiteId ?? null}
              />
            ) : (
              <>
                <Canvas
                  graph={graph}
                  projectDevices={projectDevices}
                  selectedIds={selectedIds}
                  selectedConnIds={selectedCableIds}
                  selectedVertexIds={selectedVertexIds}
                  onSelectedConnectionsChange={(ids, opts) => {
                    if (!opts?.preserveDevices) setSelectedIds(new Set());
                    deselectVertex();
                    setSelectedCableIds(new Set(ids));
                  }}
                  onSelectedVerticesChange={handleSelectedVerticesChange}
                  focusedPorts={focusedPorts}
                  onFocusedPortsChange={setFocusedPorts}
                  onClearFocusedPorts={clearFocusedPorts}

                  /* Routes (visual “river”) */
                  routes={routes}
                  onRoutesChange={(next, opts) => updateRoutes(next, opts)}
                  routeStyle={routeStyle}
                  onHistoryCheckpoint={requestHistoryCheckpoint}
                  onHistoryComplete={releaseHistoryLock}

                  /* Modes & selection */
                  mode={mode}
                  onToggleSelect={(id, additive, opts) => {
                    if (!additive && !opts?.preserveConnections) {
                      deselectConnections();
                    }
                    deselectVertex();
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (additive) {
                        next.has(id) ? next.delete(id) : next.add(id);
                      } else {
                        next.clear();
                        next.add(id);
                      }
                      return next;
                    });
                  }}
                  onClearSelection={() => {
                    clearSelection();
                  }}

                  /* Graph changes from canvas (move devices, add connections, etc.) */
                  onChange={onCanvasChange}
                  onSelectVertex={handleSelectVertex}
                  onLayerSelect={handleLayerSelect}
                  onOpenInLayer={handleOpenInLayer}

                  /* ✅ view */
                  showGrid={showGrid}
                  zoom={zoom}
                  pan={pan}
                  onViewChange={(v) => {
                    const nextZoom = v.zoom !== undefined ? v.zoom : zoom;
                    const nextPan = v.pan !== undefined ? v.pan : pan;
                    if (v.zoom !== undefined) setZoom(v.zoom);
                    if (v.pan !== undefined) setPan(v.pan);
                    saveViewportState({ zoom: nextZoom, pan: nextPan });
                    // Also save per-canvas viewport
                    const canvasKey = canvasKind === "master" ? "master" : normalizedActiveLayer;
                    saveCanvasViewport(canvasKey, { zoom: nextZoom, pan: nextPan });
                  }}

                  snapEnabled={snapEnabled}
                  abortToken={abortCanvasToken}

                  gridSize={16}
                  /* (If your Canvas uses these) */
                  portLabelBasePx={portBasePx}
                  portLabelScale={portScale}
                  onAnchorSelect={setSelectedAnchor}
                  patchPanelOpen={patchPanelOpen}
                  onPatchPanelClose={() => {
                    setPatchPanelOpen(false);
                    if (mode === "patchPanel") setMode("selectAll");
                  }}
                  designatedPatchPanelDeviceId={designatedPatchPanelDeviceId}
                  videoFlowHighlight={videoFlowHighlight}
                  onVideoFlowHighlight={setVideoFlowHighlight}
                  // Drawing props
                  drawings={drawings}
                  selectedDrawingIds={selectedDrawingIds}
                  drawingMode={drawingMode}
                  drawingTool={drawingTool}
                  drawingColor={drawingColor}
                  activeLayer={normalizedActiveLayer}
                  activeShape={activeShape}
                  activeLineVariant={activeLineVariant}
                  onSelectDrawing={(id, additive) => {
                    if (additive) {
                      setSelectedDrawingIds((prev) => {
                        const next = new Set(prev);
                        next.has(id) ? next.delete(id) : next.add(id);
                        return next;
                      });
                    } else {
                      setSelectedDrawingIds(new Set([id]));
                    }
                  }}
                  onClearDrawingSelection={() => setSelectedDrawingIds(new Set())}
                  onUpdateDrawing={(id, updater) => {
                    updateDrawingsWithHistory((d) => updateDrawingObject(d, id, updater));
                  }}
                  onAddDrawing={(obj) => {
                    updateDrawingsWithHistory((d) => addDrawingObject(d, obj));
                  }}
                  onDeleteDrawings={(ids) => {
                    updateDrawingsWithHistory((d) => removeDrawingObjects(d, ids));
                    setSelectedDrawingIds(new Set());
                  }}
                  // Black & white filter mode
                  bwMode={bwMode}
                  // Remote cursors for collaborative editing
                  remoteCursors={remoteCursors}
                  onCursorMove={(pos) => wsClient.sendCursor(pos)}
                  // Canvas background color
                  canvasBgColor={canvasBgColor}
                  onCanvasBgColorChange={(c) => { setCanvasBgColor(c); setIsDirty(true); }}
                  // Extra layers to show ports from (toggled in Control tab)
                  extraVisibleLayers={extraVisibleLayers}
                  // Bay module section selection
                  selectedBaySectionIdx={selectedBaySectionIdx}
                  onBaySectionSelect={(deviceId, sectionIdx) => {
                    // Select the device if not already selected
                    setSelectedIds(new Set([deviceId]));
                    setSelectedBaySectionIdx(sectionIdx);
                  }}
                  // Cable deletion → SoT DB cleanup
                  pointerCableIds={pointerCableIds}
                  // Default area
                  defaultArea={defaultArea}
                  onDefaultAreaChange={(area) => {
                    setDefaultArea(area);
                    saveDefaultArea(area);
                  }}
                  onConnectionsDeleted={(labels) => {
                    const pid = currentProjectId;
                    if (pid && labels.length > 0) {
                      bulkDeleteCables(pid, labels).catch((err) =>
                        console.warn("[cable-delete] project cable cleanup failed:", err)
                      );
                      // Also delete matching SoT DB cables and cache them for undo
                      fetchSotCables({ project_id: pid }).then((allCables) => {
                        const labelSet = new Set(labels);
                        const matching = allCables.filter((c) => c.label && labelSet.has(c.label));
                        for (const cable of matching) {
                          if (cable.label) deletedSotCablesCache.current.set(cable.label, cable);
                          deleteSotCable(cable.id).catch((err) =>
                            console.warn("[cable-delete] SoT cable delete failed:", err)
                          );
                        }
                      }).catch((err) =>
                        console.warn("[cable-delete] SoT cable lookup failed:", err)
                      );
                    }
                  }}
                />

                {/* Drawing Toolbar (only when drawing mode is active) */}
                {drawingMode && (
                  <DrawingToolbar
                    activeTool={drawingTool}
                    onToolChange={setDrawingTool}
                    activeColor={drawingColor}
                    onColorChange={setDrawingColor}
                    selectedCount={selectedDrawingIds.size}
                    onDeleteSelected={() => {
                      updateDrawingsWithHistory((d) => removeDrawingObjects(d, selectedDrawingIds));
                      setSelectedDrawingIds(new Set());
                    }}
                    onClose={() => {
                      setDrawingMode(false);
                      setSelectedDrawingIds(new Set());
                    }}
                    activeShape={activeShape}
                    onShapeChange={setActiveShape}
                    activeLineVariant={activeLineVariant}
                    onLineVariantChange={setActiveLineVariant}
                    onSendToBack={() => {
                      if (selectedDrawingIds.size === 1) {
                        const id = [...selectedDrawingIds][0];
                        updateDrawingsWithHistory((d) => sendToBack(d, id));
                      }
                    }}
                    onBringToFront={() => {
                      if (selectedDrawingIds.size === 1) {
                        const id = [...selectedDrawingIds][0];
                        updateDrawingsWithHistory((d) => bringToFront(d, id));
                      }
                    }}
                    onSendBackward={() => {
                      if (selectedDrawingIds.size === 1) {
                        const id = [...selectedDrawingIds][0];
                        updateDrawingsWithHistory((d) => sendBackward(d, id));
                      }
                    }}
                    onBringForward={() => {
                      if (selectedDrawingIds.size === 1) {
                        const id = [...selectedDrawingIds][0];
                        updateDrawingsWithHistory((d) => bringForward(d, id));
                      }
                    }}
                  />
                )}

                {/* Floating presence indicator on canvas */}
                {presentUsers.length > 1 && (
                  <div className="absolute top-16 right-4 z-30 flex items-center gap-1 rounded-full bg-slate-900/80 border border-slate-700/60 backdrop-blur px-2.5 py-1 shadow-lg">
                    {presentUsers.filter((uid) => uid !== user?.id).map((uid) => {
                      const PRESENCE_COLORS = ["#f472b6", "#34d399", "#60a5fa", "#fbbf24", "#a78bfa", "#fb923c"];
                      const colorIdx = Math.abs([...uid].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % PRESENCE_COLORS.length;
                      const color = PRESENCE_COLORS[colorIdx];
                      const shortName = uid.length > 6 ? uid.slice(0, 6) : uid;
                      return (
                        <span key={uid} className="inline-flex items-center gap-1" title={`User: ${uid}`}>
                          <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: color, animationDuration: "2s" }} />
                          <span className="text-[11px] font-medium" style={{ color }}>{shortName}</span>
                        </span>
                      );
                    })}
                    <span className="text-[10px] text-slate-500 ml-0.5">online</span>
                  </div>
                )}

                {/* Route tool panel (only when Route Draw is active) */}
                {mode === "routeDraw" && (
                  <div className="absolute right-[24rem] top-16 z-20">
                    <div className="rounded-lg border border-slate-700/60 bg-slate-900/90 backdrop-blur px-3 py-2 shadow-lg min-w-[220px]">
                      <div className="text-slate-200 font-semibold text-sm mb-2">Route Tool</div>

                      <label className="block text-xs text-slate-400 mb-1">
                        Thickness: <span className="text-slate-200">{routeStyle.width}px</span>
                      </label>
                      <input
                        type="range"
                        min={2}           // min = current cable width
                        max={16}          // generous max
                        step={1}
                        value={routeStyle.width}
                        onChange={(e) => updateRouteStyle((s) => ({ ...s, width: Number(e.target.value) }))}
                        className="w-full mb-3"
                      />

                      <label className="block text-xs text-slate-400 mb-1">Color</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={routeStyle.color.startsWith("#") ? routeStyle.color : "#94a3b8"}
                          onChange={(e) => updateRouteStyle((s) => ({ ...s, color: e.target.value }))}
                          className="h-7 w-10 p-0 bg-transparent border border-slate-700 rounded"
                          title="Route color"
                        />
                        <input
                          type="text"
                          value={routeStyle.color}
                          onChange={(e) => updateRouteStyle((s) => ({ ...s, color: e.target.value }))}
                          className="flex-1 text-xs bg-slate-800 text-slate-200 border border-slate-700 rounded px-2 py-1"
                          placeholder="#94a3b8 or rgba(...)"
                          title="Hex or rgba()"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Device-ID overlay */}
                {showIdOverlay && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      pointerEvents: "none",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        // Use the same viewport transform as the canvas content so IDs never drift
                        // when panning/zooming.
                        transform: viewportCssTransform({ pan, zoom }),
                        transformOrigin: "top left",
                        opacity: idOpacity,
                      }}
                    >
                      {graph.devices.map((d) => {
                        const labelFontPx = idBasePx * idScale;
                        const left = (d.x ?? 0) + (d.w ?? 160) / 2;
                        const top = (d.y ?? 0) + 6;
                        return (
                          <div
                            key={`idlabel-${d.id}`}
                            style={{
                              position: "absolute",
                              left,
                              top,
                              transform: "translate(-50%, 0)",
                              fontSize: `${labelFontPx}px`,
                              lineHeight: 1.05,
                              fontWeight: 700,
                              color: "rgba(255,255,255,0.95)",
                              textShadow: "0 1px 2px rgba(0,0,0,0.7)",
                              whiteSpace: "nowrap",
                              padding: "1px 6px",
                              borderRadius: 6,
                              background: "rgba(2,6,23,0.45)",
                              border: "1px solid rgba(51,65,85,0.45)",
                            }}
                            title={getDeviceUiName(d)}
                          >
                            {getDeviceUiName(d)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </main>

          {/* Properties */}
          <CollapsiblePanel
            side="right"
            title="Properties"
            isCollapsed={isRightPanelCollapsed}
            onToggle={() => setRightPanelCollapsed(!isRightPanelCollapsed)}
            width="36rem"
          >
            <div className="h-full overflow-y-auto">
            <aside className="p-4 h-full">
          {canvasKind === "3d" ? (
            /* 3D Properties Panel */
            <PropertiesPanel3D
              state={canvas3D}
              onStateChange={setCanvas3D}
              rackLayout={rackLayout}
              projectDevices={projectDevices}
              onSelectObject={(id) => setCanvas3D(prev => ({
                ...prev,
                selectedObjectIds: [id],
                selectedRouteIds: [],
              }))}
              onDeleteObject={(id) => setCanvas3D(prev => ({
                ...prev,
                objects: prev.objects.filter(o => o.id !== id),
                selectedObjectIds: prev.selectedObjectIds.filter(i => i !== id),
              }))}
            />
          ) : (
            <>
          <div
            className="flex items-center gap-1.5 mb-3 flex-wrap"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-leonardo-section")) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={(e) => {
              const sectionId = e.dataTransfer.getData("application/x-leonardo-section");
              if (sectionId && !pinnedSections.includes(sectionId)) {
                setPinnedSections((prev) => [...prev, sectionId]);
                setActivePinnedSection("detached");
                setRightTab("control"); // keep underlying tab as control
              }
            }}
          >
              {([
                { key: "properties", label: "Properties", color: "sky" },
                { key: "control", label: "Control", color: "amber" },
                { key: "sotdb", label: "SoT-DB", color: "emerald" },
                { key: "crosspoints", label: "Cross Points", color: "violet" },
                { key: "river", label: "River", color: "teal" },
              ] as const).map((tab) => {
                const isActive = rightTab === tab.key && !activePinnedSection;
                const activeColors: Record<string, string> = {
                  sky: "bg-sky-500/15 text-sky-300 border-sky-500/40 shadow-[0_0_8px_rgba(56,189,248,0.08)]",
                  amber: "bg-amber-500/15 text-amber-300 border-amber-500/40 shadow-[0_0_8px_rgba(245,158,11,0.08)]",
                  emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-[0_0_8px_rgba(52,211,153,0.08)]",
                  violet: "bg-violet-500/15 text-violet-300 border-violet-500/40 shadow-[0_0_8px_rgba(139,92,246,0.08)]",
                  teal: "bg-teal-500/15 text-teal-300 border-teal-500/40 shadow-[0_0_8px_rgba(45,212,191,0.08)]",
                };
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => { setRightTab(tab.key); setActivePinnedSection(null); }}
                    className={`px-3 py-1.5 text-[11px] font-medium rounded-lg border transition-all duration-150 ${
                      isActive
                        ? activeColors[tab.color]
                        : "bg-slate-800/60 text-slate-400 border-slate-700/50 hover:bg-slate-700/60 hover:text-slate-300"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
              {/* Pinned (detached) section tab – single tab holding all detached sections */}
              {pinnedSections.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActivePinnedSection(activePinnedSection ? null : "detached")}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-all duration-150 flex items-center gap-1.5 ${
                    activePinnedSection
                      ? "bg-orange-500/15 text-orange-300 border-orange-500/40 shadow-[0_0_8px_rgba(251,146,60,0.08)]"
                      : "bg-slate-800/60 text-slate-400 border-slate-700/50 hover:bg-slate-700/60 hover:text-slate-300"
                  }`}
                >
                  Detached
                  <span className="bg-orange-500/15 text-orange-300 text-[9px] px-1.5 py-0.5 rounded-full border border-orange-500/20 tabular-nums">
                    {pinnedSections.length}
                  </span>
                </button>
              )}
          </div>

          {showRightPanel && (
            <>
              <div className={rightTab === "properties" && !activePinnedSection ? "h-full" : "hidden"}>
                <PropertiesTab
                  graph={graph}
                  selectedDeviceId={selectedIds.size ? Array.from(selectedIds)[0] : null}
                  mcpOnline={mcpOnline}
                  onUpdateDevice={handleUpdateDevice}
                />
              </div>

              {/* Control tab body */}
              <div className={(rightTab === "control" && !activePinnedSection) || activePinnedSection ? "space-y-4" : "hidden"}>
                {!activePinnedSection && (
                <div className="rounded-xl border border-amber-500/20 bg-gradient-to-r from-amber-500/5 via-transparent to-transparent px-3 py-2">
                  <div className="text-[10px] uppercase tracking-widest text-amber-400/70 font-semibold">Control</div>
                  <div className="text-xs text-slate-400 mt-0.5">Device configuration and port management.</div>
                </div>
                )}

                {(() => {
                  const id = Array.from(selectedIds)[0];
                  const devIdx = graph.devices.findIndex((d) => d.id === id);
                  if (devIdx < 0) return (
                    <div className="space-y-3">
                      <div className="text-slate-500 text-sm italic">No device selected.</div>

                      {/* Show Ports buttons - toggle visibility of ports from other canvases */}
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/60 to-slate-900/60 p-3">
                        <div className="text-[10px] uppercase tracking-wider text-amber-400/70 font-semibold mb-2">Cross-canvas port visibility</div>
                        <div className="flex flex-wrap gap-1.5">
                          {LAYER_META
                            .filter((meta) => meta.id !== normalizedActiveLayer)
                            .map((meta) => {
                              const isActive = extraVisibleLayers.has(meta.id);
                              return (
                                <button
                                  key={meta.id}
                                  className={`px-2 py-1 text-xs rounded border transition-colors ${
                                    isActive
                                      ? "bg-blue-600 border-blue-500 text-white"
                                      : "bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700"
                                  }`}
                                  onClick={() => {
                                    setExtraVisibleLayers((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(meta.id)) {
                                        next.delete(meta.id);
                                      } else {
                                        next.add(meta.id);
                                      }
                                      return next;
                                    });
                                  }}
                                  title={`${isActive ? "Hide" : "Show"} ${meta.label} ports`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          <button
                            className={`px-2 py-1 text-xs rounded border transition-colors ${
                              extraVisibleLayers.size === LAYER_META.length - 1
                                ? "bg-green-600 border-green-500 text-white"
                                : "bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700"
                            }`}
                            onClick={() => {
                              const allOtherLayers = LAYER_META
                                .filter((m) => m.id !== normalizedActiveLayer)
                                .map((m) => m.id);
                              setExtraVisibleLayers((prev) => {
                                if (prev.size === allOtherLayers.length) {
                                  return new Set();
                                }
                                return new Set(allOtherLayers);
                              });
                            }}
                            title="Toggle all ports from all canvases"
                          >
                            Show All
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                  const dev = graph.devices[devIdx];
                  const devNetbox = dev.netbox || {};
                  const ports = dev.ports || [];
                  const resolvedDeviceColor =
                    normalizeHexColor((dev as any).color) ??
                    normalizeHexColor((dev as any).netboxRoleColor) ??
                    normalizeHexColor(devNetbox?.role?.color ?? (devNetbox?.role as any)?.colour ?? null) ??
                    "#334155";
                  const placementFromNetbox =
                    typeof devNetbox.position === "object" && devNetbox.position
                      ? (devNetbox.position as any)
                      : devNetbox.placement;
                  const rackValueFromPlacement = placementFromNetbox?.rackId;
                  const rackNameFromPlacement = placementFromNetbox?.rackName;
                  const netboxPositionValue =
                    typeof devNetbox.position === "number"
                      ? devNetbox.position
                      : placementFromNetbox?.uStart ?? null;
                  const netboxFace =
                    devNetbox.face ??
                    (typeof placementFromNetbox?.face === "string"
                      ? (placementFromNetbox.face as "front" | "rear")
                      : null);
                  const rackValueForControl =
                    (devNetbox.rackId ?? rackValueFromPlacement ?? selectedDevicePlacement?.rackId) ?? "";
                  const rackLabelForControl =
                    rackNameFromPlacement ??
                    devNetbox.rackName ??
                    selectedDevicePlacement?.rackName ??
                    selectedDeviceRackMeta.rackLabel;
                  const positionValue = selectedDevicePlacement?.uStart ?? netboxPositionValue ?? "";
                  const rackControlsDisabled = canvasKind !== "master";
                  const resolvedUnitHeight = readDeviceUnitHeight(dev);
                  const resolveDeviceLabel = (deviceId?: string | null) => {
                    if (!deviceId || deviceId === "(unknown)") return "Unknown device";
                    const deviceMatch = graph.devices.find((d) => d.id === deviceId);
                    return getDeviceUiName(deviceMatch);
                  };

                  const applyIdentityPatch = (nextPatch: Record<string, any>) => {
                    const merged = { ...(dev as any), ...nextPatch };
                    const useCustom = merged.devTypeMode === "custom";
                    const manufacturerText = useCustom
                      ? merged.customManufacturerName || ""
                      : merged.manufacturer || "";
                    const modelText = useCustom ? merged.customDeviceModel || "" : merged.model || "";

                    patchSelectedDevice({
                      ...nextPatch,
                      manufacturer: manufacturerText,
                      model: modelText,
                    });
                  };

                  return (
                    <div className="space-y-3">
                      {!activePinnedSection && (<>
                      {/* Device Identity Card */}
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-amber-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-amber-500/5 flex items-center justify-between cursor-pointer select-none"
                          onClick={() => toggleSectionCollapse("deviceIdentity")}
                        >
                          <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            Device Identity
                          </div>
                          <span className={`text-amber-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("deviceIdentity") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                        </div>
                        {!collapsedSections.has("deviceIdentity") && (
                        <div className="p-3 space-y-3">
                      {/* Device Name / ID */}
                      <label className="block">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Device Name / ID</div>
                        <input
                          className="w-full mt-1 bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-sm text-slate-100 focus:border-amber-500/40 focus:ring-1 focus:ring-amber-500/20 transition-colors"
                          value={draftDeviceName}
                          onChange={(e) => {
                            setDraftDeviceName(e.target.value);
                            setDeviceNameEdited(true);
                          }}
                          onFocus={() => setIsEditingDeviceName(true)}
                          onBlur={() => {
                            commitDeviceName(dev.id);
                            setIsEditingDeviceName(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitDeviceName(dev.id);
                              e.currentTarget.blur();
                            }
                          }}
                          placeholder="Unnamed device"
                        />
                      </label>

                      {/* Color */}
                      <div className="block">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Color</div>
                        <div className="flex items-center gap-2 mt-1">
                          <input
                            type="color"
                            value={resolvedDeviceColor}
                            onChange={(e) => {
                              const color = e.target.value;
                              serverAwareUpdateGraph((g) => ({
                                ...g,
                                devices: g.devices.map((d) => (d.id === dev.id ? { ...d, color } : d)),
                              }));
                            }}
                            className="h-8 w-12 rounded-md bg-slate-900/60 border border-slate-700/60 cursor-pointer"
                            title="Device color"
                          />
                          <input
                            value={resolvedDeviceColor}
                            onChange={(e) => {
                              const color = e.target.value;
                              serverAwareUpdateGraph((g) => ({
                                ...g,
                                devices: g.devices.map((d) => (d.id === dev.id ? { ...d, color } : d)),
                              }));
                            }}
                            className="flex-1 bg-slate-900/60 border border-slate-700/60 rounded-md px-2 py-1 text-xs text-slate-100 font-mono"
                          />
                          {/* Role color toggle */}
                          {(() => {
                            const roleColor =
                              normalizeHexColor((dev as any).sotDbRoleColor) ??
                              normalizeHexColor((dev as any).sotDbMeta?.role?.color) ??
                              normalizeHexColor((dev as any).netboxRoleColor) ??
                              normalizeHexColor(devNetbox?.role?.color ?? (devNetbox?.role as any)?.colour ?? null);
                            if (!roleColor) return null;
                            return (
                              <button
                                type="button"
                                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium border border-slate-600 hover:border-slate-400 bg-slate-800 hover:bg-slate-700 transition-colors"
                                title="Use role color from database"
                                onClick={() => {
                                  serverAwareUpdateGraph((g) => ({
                                    ...g,
                                    devices: g.devices.map((d) =>
                                      d.id === dev.id ? { ...d, color: roleColor } : d
                                    ),
                                  }));
                                }}
                              >
                                <span
                                  className="inline-block w-3 h-3 rounded-sm border border-slate-500"
                                  style={{ backgroundColor: roleColor }}
                                />
                                <span className="whitespace-nowrap text-slate-300">Role</span>
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                        </div>
                        )}
                      </div>

                      {/* Modules / Cards Section */}
                      {((dev.bayUnified && dev.bayUnified.sections.length > 0) || controlSotChildren.length > 0) && (
                        <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-cyan-500/60 overflow-hidden">
                          <div
                            className="px-3 py-2 border-b border-slate-700/30 bg-cyan-500/5 flex items-center justify-between cursor-pointer select-none"
                            onClick={() => toggleSectionCollapse("modules")}
                          >
                            <div className="text-[11px] font-semibold text-cyan-300 flex items-center gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                              {controlSotChildren.length > 0 ? (
                                <>
                                  Cards / Modules
                                  <span className="bg-cyan-500/15 text-cyan-300 text-[10px] px-1.5 py-0.5 rounded-full border border-cyan-500/20 tabular-nums">
                                    {controlSotChildren.length}
                                  </span>
                                </>
                              ) : (
                                <>Modules ({dev.bayUnified!.sections.length})</>
                              )}
                            </div>
                            <span className={`text-cyan-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("modules") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                          </div>
                          {!collapsedSections.has("modules") && (
                          <div className="p-2 space-y-1">
                            {controlSotChildren.length > 0 ? (
                              (() => {
                                const frameRackName = (dev as any).sotDbMeta?.rack?.name || null;
                                const toggleControlCard = (key: string) => {
                                  setExpandedControlCards((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(key)) next.delete(key);
                                    else next.add(key);
                                    return next;
                                  });
                                };
                                return (
                                  <>
                                    {controlSotChildren.map((sotChild, idx) => {
                                      const canvasChild = graph.devices.find((d) => (d as any).sotDbDeviceId === sotChild.id) || null;
                                      const key = `sot-${sotChild.id}`;
                                      const slotNum = idx + 1;
                                      const name = canvasChild?.customName || canvasChild?.name || sotChild.name || "Device";
                                      const roleName = sotChild.bay_role || (canvasChild as any)?.role || "";
                                      const model = sotChild.device_type?.model || (canvasChild as any)?.model || "";
                                      const manufacturer = sotChild.device_type?.manufacturer?.name || (canvasChild as any)?.manufacturer || "";
                                      const rackName = frameRackName || "";
                                      const isExpanded = expandedControlCards.has(key);
                                      const childPorts = canvasChild?.ports ?? [];
                                      const childCables = canvasChild ? getDeviceCables(canvasChild.id) : [];
                                      const sotInterfaces = sotChild.interfaces ?? [];
                                      const sotRearPorts = sotChild.rear_ports ?? [];
                                      const sotFrontPorts = sotChild.front_ports ?? [];
                                      const hasSotPorts = sotInterfaces.length > 0 || sotRearPorts.length > 0 || sotFrontPorts.length > 0;

                                      return (
                                        <div key={key} className="rounded-md border border-slate-700/40 bg-slate-800/30 overflow-hidden">
                                          <div
                                            className="flex items-center justify-between px-2.5 py-1.5 text-[11px] cursor-pointer hover:bg-slate-700/30 transition-colors"
                                            onClick={() => toggleControlCard(key)}
                                          >
                                            <div className="flex items-center gap-2">
                                              <span
                                                className={`text-cyan-400/70 text-[10px] transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`}
                                                style={{ display: "inline-block", width: "10px" }}
                                              >
                                                ▶
                                              </span>
                                              <span className="bg-cyan-500/15 text-cyan-300 text-[9px] px-1.5 py-0.5 rounded-full border border-cyan-500/20 font-mono tabular-nums">{slotNum}</span>
                                              <span className="text-slate-100 font-medium truncate">{name}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                              {rackName && <span className="text-slate-500 text-[10px]">{rackName}</span>}
                                              <span className="text-slate-400">{roleName || model}</span>
                                              {canvasChild ? (
                                                <span className="text-slate-500 text-[9px]">{childPorts.length}P/{childCables.length}C</span>
                                              ) : hasSotPorts ? (
                                                <span className="text-slate-500 text-[9px]">{sotInterfaces.length + sotRearPorts.length + sotFrontPorts.length}P (db)</span>
                                              ) : null}
                                              {!canvasChild && <span className="bg-amber-500/10 text-amber-400/70 text-[9px] px-1.5 py-0.5 rounded-full border border-amber-500/20">db only</span>}
                                            </div>
                                          </div>
                                          {(manufacturer || model) && (
                                            <div className="ml-8 px-2.5 pb-1 text-[10px] text-slate-500">
                                              {[manufacturer, model].filter(Boolean).join(" • ")}
                                            </div>
                                          )}
                                          {isExpanded && (
                                            <div className="ml-2 mr-1 my-1 rounded border border-slate-700/50 bg-slate-800/30 p-2 space-y-2">
                                              <div>
                                                <div className="text-[10px] font-semibold text-slate-300 mb-1">
                                                  Ports ({canvasChild ? childPorts.length : sotInterfaces.length + sotRearPorts.length + sotFrontPorts.length})
                                                </div>
                                                {canvasChild && childPorts.length > 0 ? (
                                                  <div className="space-y-0.5 max-h-[200px] overflow-y-auto">
                                                    {childPorts.map((p) => (
                                                      <div key={p.id} className="flex items-center gap-1 text-[10px] rounded px-1 py-0.5 hover:bg-slate-700/30">
                                                        <input
                                                          value={p.name}
                                                          onChange={(e) => {
                                                            const pName = e.target.value;
                                                            const prevName = p.name;
                                                            serverAwareUpdateGraph((g) => ({
                                                              ...g,
                                                              devices: g.devices.map((d) => {
                                                                if (d.id !== canvasChild.id) return d;
                                                                return { ...d, ports: d.ports.map((port) => port.id === p.id ? { ...port, name: pName } : port) };
                                                              }),
                                                              connections: g.connections.map((c) => {
                                                                const updateEnd = (end: any) =>
                                                                  end.deviceId === canvasChild.id && (end.portId === p.id || end.portName === prevName)
                                                                    ? { ...end, portName: pName }
                                                                    : end;
                                                                return { ...c, from: updateEnd(c.from), to: updateEnd(c.to) };
                                                              }),
                                                            }));
                                                          }}
                                                          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-slate-100"
                                                        />
                                                        <span className="text-slate-500 text-[9px] whitespace-nowrap">({p.type || "—"})</span>
                                                        <span className="text-slate-600 text-[9px]">{p.direction}</span>
                                                        <button
                                                          className="px-1 py-0 rounded bg-slate-700 hover:bg-slate-600 text-[9px] text-slate-300"
                                                          onClick={() => {
                                                            serverAwareUpdateGraph((g) => ({
                                                              ...g,
                                                              devices: g.devices.map((d) => {
                                                                if (d.id !== canvasChild.id) return d;
                                                                return { ...d, ports: d.ports.map((port) => port.id === p.id ? { ...port, direction: port.direction === "IN" ? "OUT" as const : "IN" as const } : port) };
                                                              }),
                                                            }));
                                                          }}
                                                          title={`Switch to ${p.direction === "IN" ? "OUT" : "IN"}`}
                                                        >
                                                          {p.direction === "IN" ? ">" : "<"}
                                                        </button>
                                                        <button
                                                          className="px-1 py-0 rounded bg-slate-700 hover:bg-red-700 text-[9px] text-slate-300"
                                                          onClick={() => {
                                                            const deletedLabels = graph.connections
                                                              .filter((c) => {
                                                                const fh = c.from?.deviceId === canvasChild.id && (c.from?.portName === p.name || c.from?.portId === p.id);
                                                                const th = c.to?.deviceId === canvasChild.id && (c.to?.portName === p.name || c.to?.portId === p.id);
                                                                return (fh || th) && c.label;
                                                              })
                                                              .map((c) => c.label!);
                                                            serverAwareUpdateGraph((g) => ({
                                                              ...g,
                                                              devices: g.devices.map((d) => {
                                                                if (d.id !== canvasChild.id) return d;
                                                                const delIdx = d.ports.findIndex((x) => x.id === p.id);
                                                                const newSeps = (d.portSeparators ?? [])
                                                                  .map((s) => (s >= delIdx ? s - 1 : s))
                                                                  .filter((s) => s >= 0 && s < d.ports.length - 2);
                                                                return { ...d, ports: d.ports.filter((x) => x.id !== p.id), portSeparators: newSeps.length > 0 ? newSeps : undefined };
                                                              }),
                                                              connections: g.connections.filter((c) => {
                                                                const fh = c.from?.deviceId === canvasChild.id && (c.from?.portName === p.name || c.from?.portId === p.id);
                                                                const th = c.to?.deviceId === canvasChild.id && (c.to?.portName === p.name || c.to?.portId === p.id);
                                                                return !(fh || th);
                                                              }),
                                                            }));
                                                            if (deletedLabels.length > 0 && currentProjectId) {
                                                              bulkDeleteCables(currentProjectId, deletedLabels).catch(() => {});
                                                            }
                                                          }}
                                                          title="Remove port"
                                                        >
                                                          x
                                                        </button>
                                                      </div>
                                                    ))}
                                                  </div>
                                                ) : hasSotPorts ? (
                                                  <div className="space-y-0.5 max-h-[200px] overflow-y-auto text-[10px]">
                                                    {sotInterfaces.map((iface) => (
                                                      <div key={`if-${iface.id}`} className="flex justify-between px-1 py-0.5">
                                                        <span className="text-slate-100">{iface.name}</span>
                                                        <span className="text-slate-400">interface · {iface.type || "—"}</span>
                                                      </div>
                                                    ))}
                                                    {sotRearPorts.map((rp) => (
                                                      <div key={`rp-${rp.id}`} className="flex justify-between px-1 py-0.5">
                                                        <span className="text-slate-100">{rp.name}</span>
                                                        <span className="text-slate-400">rear · {rp.type || "—"}</span>
                                                      </div>
                                                    ))}
                                                    {sotFrontPorts.map((fp) => (
                                                      <div key={`fp-${fp.id}`} className="flex justify-between px-1 py-0.5">
                                                        <span className="text-slate-100">{fp.name}</span>
                                                        <span className="text-slate-400">front · {fp.type || "—"}</span>
                                                      </div>
                                                    ))}
                                                  </div>
                                                ) : (
                                                  <div className="text-slate-500 text-[10px]">No ports.</div>
                                                )}
                                              </div>
                                              <div>
                                                <div className="text-[10px] font-semibold text-slate-300 mb-1">Cables ({childCables.length})</div>
                                                {childCables.length === 0 ? (
                                                  <div className="text-slate-500 text-[10px]">No cables.</div>
                                                ) : (
                                                  <div className="space-y-0.5 max-h-[200px] overflow-y-auto">
                                                    {childCables.map((c) => (
                                                      <div key={c.id} className="flex items-center gap-1 text-[10px]">
                                                        <div className="flex-1 truncate">
                                                          <span className="text-slate-200">{c.thisPort}</span>
                                                          <span className="text-slate-500"> ⇄ </span>
                                                          <span className="text-slate-200">{resolveDeviceLabel(c.otherDeviceId)}</span>
                                                          <span className="text-slate-500">:</span>
                                                          <span className="text-slate-400">{c.otherPort}</span>
                                                        </div>
                                                        <input
                                                          value={c.label}
                                                          onChange={(e) => renameConnectionLabel(c.id, e.target.value)}
                                                          className="bg-slate-900 border border-slate-700 rounded px-1 py-0 text-[10px] w-24"
                                                          placeholder="Label"
                                                        />
                                                      </div>
                                                    ))}
                                                  </div>
                                                )}
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </>
                                );
                              })()
                            ) : (
                              <>
                                {/* "All" button to deselect module */}
                                <button
                                  type="button"
                                  className={`w-full text-left px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-all duration-150 border ${
                                    selectedBaySectionIdx === null
                                      ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                                      : "bg-slate-800/60 text-slate-400 border-slate-700/40 hover:bg-slate-700/60 hover:text-slate-300"
                                  }`}
                                  onClick={() => setSelectedBaySectionIdx(null)}
                                >
                                  {dev.bayUnified!.bayName} (All Modules)
                                </button>
                                {dev.bayUnified!.sections.map((sec, sIdx) => {
                                  const isActive = selectedBaySectionIdx === sIdx;
                                  const sectionPorts = (dev.ports || []).filter((p) => sec.portIds.includes(p.id));
                                  return (
                                    <button
                                      key={sIdx}
                                      type="button"
                                      className={`w-full text-left px-2.5 py-1.5 rounded-md text-[11px] transition-all duration-150 border ${
                                        isActive
                                          ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                                          : "bg-slate-800/60 text-slate-400 border-slate-700/40 hover:bg-slate-700/60 hover:text-slate-300"
                                      }`}
                                      onClick={() => setSelectedBaySectionIdx(sIdx)}
                                    >
                                      <div className="font-medium">
                                        {sec.childName}
                                        {sec.deviceType && (
                                          <span className="text-slate-500 font-normal ml-1">- {sec.deviceType}</span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        {sec.bayRole} · {sectionPorts.length} port{sectionPorts.length !== 1 ? "s" : ""}
                                      </div>
                                    </button>
                                  );
                                })}
                              </>
                            )}
                          </div>
                          )}
                        </div>
                      )}

                      {/* Leonardo SoT-DB – Editable Fields */}
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-emerald-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-emerald-500/5 flex items-center justify-between cursor-pointer select-none"
                          onClick={() => toggleSectionCollapse("sotdb")}
                        >
                          <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            Leonardo SoT-DB
                          </div>
                          <span className={`text-emerald-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("sotdb") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                        </div>
                        {!collapsedSections.has("sotdb") && (
                        <div className="p-3 space-y-2.5">
                          <div>
                            <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Site</div>
                            <SearchableCreatableSelect
                              options={ctrlSotSites.map((s) => ({ value: String(s.id), label: s.name }))}
                              value={ctrlSelSite}
                              onChange={(v, isNew) => commitCtrlSotField("site", v, isNew)}
                              placeholder="Select or create site..."
                            />
                          </div>
                          <div>
                            <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Location</div>
                            <SearchableCreatableSelect
                              options={ctrlFilteredLocations.map((l) => ({ value: String(l.id), label: `${l.name}${l.site?.name ? ` (${l.site.name})` : ""}` }))}
                              value={ctrlSelLocation}
                              onChange={(v, isNew) => commitCtrlSotField("location", v, isNew)}
                              placeholder="Select or create location..."
                            />
                          </div>
                          <div>
                            <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Manufacturer</div>
                            <SearchableCreatableSelect
                              options={ctrlSotManufacturers.map((m) => ({ value: String(m.id), label: m.name }))}
                              value={ctrlSelManufacturer}
                              onChange={(v, isNew) => commitCtrlSotField("manufacturer", v, isNew)}
                              placeholder="Select or create manufacturer..."
                            />
                          </div>
                          <div>
                            <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Device Role</div>
                            <SearchableCreatableSelect
                              options={ctrlSotRoles.map((r) => ({ value: String(r.id), label: r.name }))}
                              value={ctrlSelRole}
                              onChange={(v, isNew) => commitCtrlSotField("role", v, isNew)}
                              placeholder="Select or create role..."
                            />
                          </div>
                          <div>
                            <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Device Type</div>
                            <SearchableCreatableSelect
                              options={ctrlFilteredDeviceTypes.map((dt) => ({ value: String(dt.id), label: `${dt.manufacturer?.name ? dt.manufacturer.name + " " : ""}${dt.model}` }))}
                              value={ctrlSelDeviceType}
                              onChange={(v, isNew) => commitCtrlSotField("deviceType", v, isNew)}
                              placeholder="Select or create device type..."
                            />
                          </div>
                        </div>
                        )}
                      </div>

                      {/* Sync with database button - shown for SoT-DB devices */}
                      {(dev as any).source === "sotdb" && (dev as any).sotDbDeviceId && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={syncingWithDb}
                            className="w-full rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 disabled:from-emerald-800 disabled:to-emerald-800 disabled:cursor-wait px-3 py-2.5 text-sm font-semibold text-white transition-all shadow-lg shadow-emerald-500/10"
                            onClick={() => handleSyncWithSotDb(dev, selectedDevicePlacement)}
                          >
                            {syncingWithDb ? (
                              <span className="flex items-center justify-center gap-2">
                                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                </svg>
                                Syncing…
                              </span>
                            ) : (
                              "Sync with database"
                            )}
                          </button>
                          {syncResult && (
                            <div
                              className={`mt-1 text-xs px-2 py-1 rounded ${
                                syncResult.ok
                                  ? "text-emerald-300 bg-emerald-900/40"
                                  : "text-red-300 bg-red-900/40"
                              }`}
                            >
                              {syncResult.message}
                            </div>
                          )}
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 px-3 py-2.5 text-sm font-semibold text-white transition-all shadow-lg shadow-blue-500/10"
                            onClick={() => handleEditInDatabase(dev)}
                          >
                            Edit in database
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-violet-600 to-violet-500 hover:from-violet-500 hover:to-violet-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-violet-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) return;
                              const canvasW = dev.w ?? 160;
                              const canvasH = dev.h ?? 80;
                              try {
                                await updateSotDeviceType(deviceTypeId, {
                                  canvas_width: canvasW,
                                  canvas_height: canvasH,
                                });
                                // Sync all devices of the same device type on canvas to this size
                                setGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) =>
                                    (d as any).sotDbMeta?.deviceType?.id === deviceTypeId
                                      ? { ...d, w: canvasW, h: canvasH }
                                      : d
                                  ),
                                }));
                                const count = graph.devices.filter(
                                  (d) => (d as any).sotDbMeta?.deviceType?.id === deviceTypeId
                                ).length;
                                setSyncResult({ ok: true, message: `Default size set: ${canvasW} x ${canvasH} — synced ${count} device${count !== 1 ? "s" : ""} on canvas` });
                              } catch (e: any) {
                                setSyncResult({ ok: false, message: e?.message || "Failed to set default size" });
                              }
                            }}
                          >
                            Default Size
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-amber-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) return;
                              const snapshotName = prompt("Snapshot name:", `${dev.name || dev.id} snapshot`);
                              if (!snapshotName) return;
                              try {
                                const snapshotData = {
                                  w: dev.w ?? 160,
                                  h: dev.h ?? 80,
                                  ports: dev.ports.map((p: any) => ({
                                    id: p.id,
                                    name: p.name,
                                    type: p.type,
                                    direction: p.direction,
                                    family: p.family || null,
                                    kind: p.kind || null,
                                    tags: p.tags || [],
                                    commentIn: p.commentIn || null,
                                    commentOut: p.commentOut || null,
                                    description: p.description || null,
                                    label: p.label || null,
                                  })),
                                  portSeparators: dev.portSeparators || [],
                                  comments: (dev.comments || []).map((c: any) => ({
                                    id: c.id,
                                    text: c.text,
                                    x: c.x,
                                    y: c.y,
                                    color: c.color,
                                    fontSize: c.fontSize,
                                  })),
                                };
                                await createSotSnapshot({
                                  name: snapshotName,
                                  device_type_id: deviceTypeId,
                                  data: snapshotData,
                                });
                                setSnapshotResult({ ok: true, message: `Snapshot "${snapshotName}" created` });
                              } catch (e: any) {
                                setSnapshotResult({ ok: false, message: e?.message || "Failed to create snapshot" });
                              }
                            }}
                          >
                            Create Snapshot
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-cyan-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) {
                                setSnapshotResult({ ok: false, message: "No device type found" });
                                return;
                              }
                              try {
                                const snaps = await fetchSotSnapshots({ device_type_id: deviceTypeId });
                                if (snaps.length === 0) {
                                  setSnapshotResult({ ok: false, message: "No snapshots available for this device type" });
                                  setShowLoadSnapshot(false);
                                  return;
                                }
                                setAvailableSnapshots(snaps);
                                setShowLoadSnapshot(true);
                              } catch (e: any) {
                                setSnapshotResult({ ok: false, message: e?.message || "Failed to load snapshots" });
                              }
                            }}
                          >
                            Load Snapshot
                          </button>
                          {showLoadSnapshot && availableSnapshots.length > 0 && (
                            <div className="rounded-lg border border-cyan-700/40 bg-slate-800/90 p-2 space-y-1">
                              <div className="text-[10px] text-cyan-300/80 font-medium mb-1">Select snapshot to load:</div>
                              {availableSnapshots.map((snap) => (
                                <button
                                  key={snap.id}
                                  type="button"
                                  className="w-full text-left rounded px-2 py-1.5 text-xs text-slate-200 hover:bg-cyan-700/30 transition-colors"
                                  onClick={() => {
                                    const snapData = snap.data;
                                    if (!snapData) return;
                                    setGraph((g) => ({
                                      ...g,
                                      devices: g.devices.map((d) =>
                                        d.id === dev.id
                                          ? {
                                              ...d,
                                              w: snapData.w ?? d.w,
                                              h: snapData.h ?? d.h,
                                              ports: snapData.ports?.map((p: any) => ({
                                                ...p,
                                                id: p.id || `port-${Math.random().toString(36).slice(2, 8)}`,
                                              })) ?? d.ports,
                                              portSeparators: snapData.portSeparators ?? d.portSeparators,
                                              comments: snapData.comments?.map((c: any) => ({
                                                ...c,
                                                id: c.id || `cmt-${Math.random().toString(36).slice(2, 8)}`,
                                              })) ?? d.comments,
                                            }
                                          : d
                                      ),
                                    }));
                                    setShowLoadSnapshot(false);
                                    setSnapshotResult({ ok: true, message: `Loaded snapshot "${snap.name}"` });
                                  }}
                                >
                                  <span className="font-medium">{snap.name}</span>
                                  <span className="text-slate-400 ml-2">
                                    {snap.data.w}x{snap.data.h} &middot; {snap.data.ports?.length || 0} ports
                                  </span>
                                </button>
                              ))}
                              <button
                                type="button"
                                className="w-full text-center text-[10px] text-slate-400 hover:text-slate-200 mt-1"
                                onClick={() => setShowLoadSnapshot(false)}
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          {snapshotResult && (
                            <div
                              className={`mt-1 text-xs px-2 py-1 rounded ${
                                snapshotResult.ok
                                  ? "text-amber-300 bg-amber-900/40"
                                  : "text-red-300 bg-red-900/40"
                              }`}
                            >
                              {snapshotResult.message}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Register to SoT-DB button - shown for devices with SoT-DB metadata but no device ID (e.g. pasted copies) */}
                      {!(dev as any).sotDbDeviceId && (dev as any).sotDbMeta && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={registeringToDb}
                            className="w-full rounded-lg bg-gradient-to-r from-teal-600 to-teal-500 hover:from-teal-500 hover:to-teal-400 disabled:from-teal-800 disabled:to-teal-800 disabled:cursor-wait px-3 py-2.5 text-sm font-semibold text-white transition-all shadow-lg shadow-teal-500/10"
                            onClick={() => {
                              const ids = Array.from(selectedIds).filter((id) => {
                                const d = graph.devices.find((dd) => dd.id === id);
                                return d && !(d as any).sotDbDeviceId && (d as any).sotDbMeta;
                              });
                              if (ids.length === 0) ids.push(dev.id);
                              handleRegisterToSotDb(ids);
                            }}
                          >
                            {registeringToDb ? (
                              <span className="flex items-center justify-center gap-2">
                                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                </svg>
                                Registering…
                              </span>
                            ) : (
                              `Register ${selectedIds.size > 1 ? selectedIds.size + " devices" : "device"} to SoT-DB`
                            )}
                          </button>
                          {registerResult && (
                            <div
                              className={`mt-1 text-xs px-2 py-1 rounded ${
                                registerResult.ok
                                  ? "text-teal-300 bg-teal-900/40"
                                  : "text-red-300 bg-red-900/40"
                              }`}
                            >
                              {registerResult.message}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Placement Card */}
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-sky-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-sky-500/5 flex items-center justify-between cursor-pointer select-none"
                          onClick={() => toggleSectionCollapse("rackPlacement")}
                        >
                          <div className="text-[11px] font-semibold text-sky-300 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                            Rack Placement
                          </div>
                          <span className={`text-sky-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("rackPlacement") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                        </div>
                        {!collapsedSections.has("rackPlacement") && (
                        <div className="p-3 space-y-3">
                      <label className="block">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Height (U)</div>
                          <input
                            type="number"
                            min={1}
                            value={resolvedUnitHeight ?? ""}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              if (Number.isFinite(parsed) && parsed > 0) {
                                updateDeviceUnitHeight(dev.id, parsed);
                              }
                            }}
                            className="w-full mt-1 bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500/40 focus:ring-1 focus:ring-sky-500/20 transition-colors"
                          />
                      </label>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <SearchableSelect
                            label="Rack"
                            value={rackValueForControl ? String(rackValueForControl) : ""}
                            onChange={(v) => {
                              const val = v || "";
                              const match = selectedDeviceRacks.find(
                                (r) => String(r.id ?? r.slug ?? r.name ?? "") === val
                              );
                              const parsed = val ? Number(val) : NaN;
                              if (!rackControlsDisabled) {
                                updateDeviceNetboxMeta(dev.id, {
                                  rackId: Number.isFinite(parsed) ? parsed : val || undefined,
                                  rackName: match?.name,
                                  siteSlug: devNetbox.siteSlug || selectedDeviceRackMeta.siteSlug || undefined,
                                });
                              }
                            }}
                            options={nbRackOptions}
                            placeholder={selectedDeviceRackMeta.siteSlug ? "Search racks…" : "Select a site first"}
                            disabled={
                              rackControlsDisabled ||
                              (!selectedDeviceRackMeta.siteSlug &&
                                selectedDeviceRacks.length === 0 &&
                                !selectedDeviceRackMeta.rackValue)
                            }
                          />
                          {!selectedDeviceRackMeta.siteSlug && (
                            <div className="text-[10px] text-slate-400 mt-1">Choose a site to load racks.</div>
                          )}
                          {selectedDevicePlacement ? (
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                className="rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                                onClick={() => focusDeviceInMasterRack(dev.id)}
                              >
                                Open in Rack
                              </button>
                              <span className="text-[11px] text-slate-400">
                                Placement managed on the Master Canvas.
                              </span>
                            </div>
                          ) : null}
                        </div>
                        <label className="block">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Position</div>
                          <input
                            type="number"
                            value={positionValue}
                            readOnly
                            disabled={rackControlsDisabled}
                            className="w-full mt-1 bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-sm text-slate-100 disabled:opacity-60"
                          />
                          {netboxFace ? (
                            <div className="text-[10px] text-slate-500 mt-1">Face: <span className="text-sky-400/70">{netboxFace}</span></div>
                          ) : null}
                        </label>
                      </div>
                        </div>
                        )}
                      </div>
                      </>)}

                      {/* Port management with multi-select, tagging, reorder */}
                      {((activePinnedSection === "detached" && pinnedSections.includes("ports")) || !pinnedSections.includes("ports")) && (
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-amber-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-amber-500/5 flex items-center justify-between cursor-grab select-none"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-leonardo-section", "ports");
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          title="Drag to tab bar to detach as standalone tab"
                        >
                          <div className="flex items-center gap-2 flex-1" onClick={() => toggleSectionCollapse("ports")}>
                            <span className={`text-amber-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("ports") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            <span className="text-[11px] font-semibold text-amber-300">Ports</span>
                            <span className="bg-amber-500/15 text-amber-300 text-[10px] px-1.5 py-0.5 rounded-full border border-amber-500/20 tabular-nums">{dev.ports.length}</span>
                          </div>
                          {pinnedSections.includes("ports") && (
                            <button
                              className="text-[9px] text-slate-500 hover:text-red-400 ml-1 px-1"
                              onClick={(e) => { e.stopPropagation(); setPinnedSections((prev) => prev.filter((s) => s !== "ports")); if (pinnedSections.length <= 1) setActivePinnedSection(null); }}
                              title="Remove from detached tab"
                            >✕</button>
                          )}
                          {selectedPortIds.size > 0 && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-slate-400">{selectedPortIds.size} selected</span>
                              <button
                                className="px-1.5 py-0.5 rounded bg-red-900/60 hover:bg-red-800 text-[10px] text-red-300"
                                onClick={() => {
                                  const idsToRemove = selectedPortIds;
                                  // Collect labels from connections that will be removed
                                  const removedPorts = dev.ports.filter((p) => idsToRemove.has(p.id));
                                  const deletedLabels = graph.connections
                                    .filter((c) =>
                                      removedPorts.some((p) => {
                                        const fromHit = c.from?.deviceId === dev.id && (c.from?.portName === p.name || c.from?.portId === p.id);
                                        const toHit = c.to?.deviceId === dev.id && (c.to?.portName === p.name || c.to?.portId === p.id);
                                        return fromHit || toHit;
                                      }) && c.label
                                    )
                                    .map((c) => c.label!);
                                  serverAwareUpdateGraph((g) => ({
                                    ...g,
                                    devices: g.devices.map((d) =>
                                      d.id === dev.id ? { ...d, ports: d.ports.filter((x) => !idsToRemove.has(x.id)) } : d
                                    ),
                                    connections: g.connections.filter((c) => {
                                      const rp = dev.ports.filter((p) => idsToRemove.has(p.id));
                                      return !rp.some((p) => {
                                        const fromHit = c.from?.deviceId === dev.id && (c.from?.portName === p.name || c.from?.portId === p.id);
                                        const toHit = c.to?.deviceId === dev.id && (c.to?.portName === p.name || c.to?.portId === p.id);
                                        return fromHit || toHit;
                                      });
                                    }),
                                  }));
                                  if (deletedLabels.length > 0 && currentProjectId) {
                                    bulkDeleteCables(currentProjectId, deletedLabels).catch((err) =>
                                      console.warn("[cable-delete] SoT DB cleanup failed:", err)
                                    );
                                  }
                                  setSelectedPortIds(new Set());
                                }}
                                title="Delete selected ports"
                              >
                                Delete
                              </button>
                              <button
                                className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[10px] text-slate-300"
                                onClick={() => setSelectedPortIds(new Set())}
                                title="Clear selection"
                              >
                                Clear
                              </button>
                            </div>
                          )}
                        </div>
                        {!collapsedSections.has("ports") && (
                        <div className="p-2.5">
                        {/* Select All / Deselect All + Copy / Paste Ports */}
                        {dev.ports.length > 0 && (
                          <div className="flex gap-1 mb-2 flex-wrap">
                            <button
                              className="px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-[10px] text-slate-400 border border-slate-700/40 transition-colors"
                              onClick={() => setSelectedPortIds(new Set(dev.ports.map((p) => p.id)))}
                            >
                              Select All
                            </button>
                            <button
                              className="px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-[10px] text-slate-400 border border-slate-700/40 transition-colors"
                              onClick={() => setSelectedPortIds(new Set())}
                            >
                              Deselect
                            </button>
                            <button
                              className="px-2 py-1 rounded-md bg-amber-800/60 hover:bg-amber-700/60 text-[10px] text-amber-300 border border-amber-600/40 transition-colors"
                              onClick={() => {
                                // Copy selected ports, or all ports if none selected
                                const portsToCopy = selectedPortIds.size > 0
                                  ? dev.ports.filter((p) => selectedPortIds.has(p.id))
                                  : dev.ports;
                                setPortClipboard(portsToCopy.map((p) => ({ ...p })));
                              }}
                              title={selectedPortIds.size > 0 ? `Copy ${selectedPortIds.size} selected port(s)` : `Copy all ${dev.ports.length} port(s)`}
                            >
                              Copy Ports{selectedPortIds.size > 0 ? ` (${selectedPortIds.size})` : ""}
                            </button>
                            <button
                              className={`px-2 py-1 rounded-md text-[10px] border transition-colors ${
                                portClipboard.length > 0
                                  ? "bg-emerald-800/60 hover:bg-emerald-700/60 text-emerald-300 border-emerald-600/40"
                                  : "bg-slate-800/40 text-slate-600 border-slate-700/30 cursor-not-allowed"
                              }`}
                              disabled={portClipboard.length === 0}
                              onClick={() => {
                                if (portClipboard.length === 0) return;
                                // GUARD: Pasted ports use Leonardo signal-kind logic (video/audio/sync/…).
                                // NEVER classify pasted ports as interface/rear_port/front_port — that is
                                // NetBox logic and only applies during explicit Sync Netbox.
                                const newPorts: Port[] = portClipboard.map(buildPastedPort);
                                serverAwareUpdateGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) => {
                                    if (d.id !== dev.id) return d;
                                    return { ...d, ports: [...d.ports, ...newPorts] };
                                  }),
                                }));
                              }}
                              title={portClipboard.length > 0 ? `Paste ${portClipboard.length} port(s) onto this device` : "No ports in clipboard"}
                            >
                              Paste Ports{portClipboard.length > 0 ? ` (${portClipboard.length})` : ""}
                            </button>
                          </div>
                        )}
                        {/* Paste Ports when device has no ports yet */}
                        {dev.ports.length === 0 && portClipboard.length > 0 && (
                          <div className="flex gap-1 mb-2">
                            <button
                              className="px-2 py-1 rounded-md bg-emerald-800/60 hover:bg-emerald-700/60 text-[10px] text-emerald-300 border border-emerald-600/40 transition-colors"
                              onClick={() => {
                                // GUARD: Pasted ports use Leonardo signal-kind logic (video/audio/sync/…).
                                // NEVER classify pasted ports as interface/rear_port/front_port — that is
                                // NetBox logic and only applies during explicit Sync Netbox.
                                const newPorts: Port[] = portClipboard.map(buildPastedPort);
                                serverAwareUpdateGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) => {
                                    if (d.id !== dev.id) return d;
                                    return { ...d, ports: [...d.ports, ...newPorts] };
                                  }),
                                }));
                              }}
                              title={`Paste ${portClipboard.length} port(s) onto this device`}
                            >
                              Paste Ports ({portClipboard.length})
                            </button>
                          </div>
                        )}

                        {/* Tag selected ports */}
                        {selectedPortIds.size > 0 && (
                          <div className="mb-2 p-1.5 rounded border border-slate-600 bg-slate-800/50">
                            <div className="text-[10px] text-slate-400 mb-1">Tag selected ports:</div>
                            <div className="flex flex-wrap gap-1">
                              {(["video", "audio", "network", "ip", "fiber", "power", "control", "monitoring", "sync"] as PortTag[]).map((tag) => {
                                const selectedPorts = dev.ports.filter((p) => selectedPortIds.has(p.id));
                                const allHaveTag = selectedPorts.every((p) => p.tags?.includes(tag));
                                return (
                                  <button
                                    key={tag}
                                    className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                                      allHaveTag
                                        ? "bg-blue-600 border-blue-500 text-white"
                                        : "bg-slate-700 border-slate-600 text-slate-300 hover:bg-slate-600"
                                    }`}
                                    onClick={() => {
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) => {
                                          if (d.id !== dev.id) return d;
                                          return {
                                            ...d,
                                            ports: d.ports.map((port) => {
                                              if (!selectedPortIds.has(port.id)) return port;
                                              const currentTags = port.tags || [];
                                              const newTags = allHaveTag
                                                ? currentTags.filter((t) => t !== tag)
                                                : [...currentTags.filter((t) => t !== tag), tag];
                                              return { ...port, tags: newTags.length > 0 ? newTags : undefined };
                                            }),
                                          };
                                        }),
                                      }));
                                    }}
                                    title={`${allHaveTag ? "Remove" : "Add"} ${tag} tag`}
                                  >
                                    {tag === "ip" ? "KVM/IP" : tag.charAt(0).toUpperCase() + tag.slice(1)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Add Separator button */}
                        {dev.ports.length >= 2 && (
                          <div className="mb-2">
                            <button
                              className="px-2 py-1 rounded-md bg-orange-800/60 hover:bg-orange-700/60 text-[10px] text-orange-300 border border-orange-600/40 transition-colors"
                              onClick={() => {
                                // Add separator after the last selected port, or after the first port
                                const sorted = dev.ports
                                  .map((p, i) => ({ id: p.id, idx: i }))
                                  .filter((x) => selectedPortIds.has(x.id))
                                  .sort((a, b) => a.idx - b.idx);
                                const afterIdx = sorted.length > 0 ? sorted[sorted.length - 1].idx : 0;
                                if (afterIdx >= dev.ports.length - 1) return; // can't add after last port
                                const existing = dev.portSeparators ?? [];
                                if (existing.includes(afterIdx)) return; // already exists
                                serverAwareUpdateGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) =>
                                    d.id === dev.id
                                      ? { ...d, portSeparators: [...existing, afterIdx].sort((a, b) => a - b) }
                                      : d
                                  ),
                                }));
                              }}
                              title="Add a horizontal separator line between ports"
                            >
                              + Separator Line
                            </button>
                          </div>
                        )}
                        {dev.ports.length === 0 ? (
                          <div className="text-slate-500 text-sm">No ports.</div>
                        ) : (
                          <div className={`space-y-1 overflow-y-auto ${activePinnedSection === "ports" ? "" : "max-h-[300px]"}`}>
                            {dev.ports.map((p, portIdx) => {
                              const isSelected = selectedPortIds.has(p.id);
                              const hasSeparatorAfter = (dev.portSeparators ?? []).includes(portIdx);
                              return (
                                <React.Fragment key={p.id}>
                                <div
                                  draggable
                                  onDragStart={(e) => {
                                    setPortDragIdx(portIdx);
                                    e.dataTransfer.effectAllowed = "move";
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = "move";
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    if (portDragIdx !== null && portDragIdx !== portIdx) {
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) => {
                                          if (d.id !== dev.id) return d;
                                          const oldPorts = d.ports;
                                          const newPorts = [...oldPorts];
                                          const [moved] = newPorts.splice(portDragIdx, 1);
                                          newPorts.splice(portIdx, 0, moved);
                                          // Update separator indices to track the same ports after reorder
                                          let newSeps: number[] | undefined;
                                          if (d.portSeparators && d.portSeparators.length > 0) {
                                            newSeps = d.portSeparators.map((sepIdx) => {
                                              const portId = oldPorts[sepIdx]?.id;
                                              if (!portId) return sepIdx;
                                              const idx = newPorts.findIndex((p) => p.id === portId);
                                              return idx >= 0 ? idx : sepIdx;
                                            }).filter((s) => s >= 0 && s < newPorts.length - 1);
                                            newSeps = [...new Set(newSeps)].sort((a, b) => a - b);
                                            if (newSeps.length === 0) newSeps = undefined;
                                          }
                                          return { ...d, ports: newPorts, portSeparators: newSeps ?? d.portSeparators };
                                        }),
                                      }));
                                    }
                                    setPortDragIdx(null);
                                  }}
                                  onDragEnd={() => setPortDragIdx(null)}
                                  onClick={(e) => {
                                    // Don't toggle selection if clicking on input or button
                                    if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "BUTTON") return;
                                    setSelectedPortIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(p.id)) next.delete(p.id);
                                      else next.add(p.id);
                                      return next;
                                    });
                                  }}
                                  className={`flex items-center gap-1 text-sm rounded px-1 py-0.5 cursor-pointer select-none ${
                                    isSelected ? "bg-blue-900/30 border border-blue-700/50" : "hover:bg-slate-800/50"
                                  } ${portDragIdx === portIdx ? "opacity-40" : ""}`}
                                >
                                  {/* Drag handle */}
                                  <span className="cursor-grab text-slate-500 hover:text-slate-300 text-xs flex-shrink-0" title="Drag to reorder">⠿</span>
                                  {/* Selection indicator */}
                                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isSelected ? "bg-blue-500" : "bg-slate-600"}`} />
                                  <input
                                    value={p.name}
                                    onChange={(e) => {
                                      const name = e.target.value;
                                      const prevName = p.name;
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) => {
                                          if (d.id !== dev.id) return d;
                                          const next: any = {
                                            ...d,
                                            ports: d.ports.map((port) =>
                                              port.id === p.id ? { ...port, name } : port
                                            ),
                                          };
                                          if ((next as any).__nb_interfaces) {
                                            next.__nb_interfaces = (next as any).__nb_interfaces.map((nb: any) =>
                                              nb.name === prevName ? { ...nb, name } : nb
                                            );
                                          }
                                          if ((next as any).__nb_rear_ports) {
                                            next.__nb_rear_ports = (next as any).__nb_rear_ports.map((nb: any) =>
                                              nb.name === prevName ? { ...nb, name } : nb
                                            );
                                          }
                                          if ((next as any).__nb_front_ports) {
                                            next.__nb_front_ports = (next as any).__nb_front_ports.map((nb: any) =>
                                              nb.name === prevName ? { ...nb, name } : nb
                                            );
                                          }
                                          return next;
                                        }),
                                        connections: g.connections.map((c) => {
                                          const updateEnd = (end: any) =>
                                            end.deviceId === dev.id &&
                                            ((end.portId && end.portId === (p as any).id) || end.portName === prevName)
                                              ? { ...end, portName: name }
                                              : end;
                                          return { ...c, from: updateEnd(c.from), to: updateEnd(c.to) };
                                        }),
                                      }));
                                    }}
                                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-slate-100"
                                  />
                                  <span className="text-slate-500 text-[10px] whitespace-nowrap">({p.type})</span>
                                  <span className="text-slate-600 text-[10px]">{p.direction === "IN" ? "IN" : "OUT"}</span>
                                  {/* Port tags display */}
                                  {p.tags && p.tags.length > 0 && (
                                    <div className="flex gap-0.5 flex-shrink-0">
                                      {p.tags.map((t) => (
                                        <span key={t} className="px-1 py-0 rounded bg-blue-900/50 text-[8px] text-blue-300">{t === "ip" ? "KVM" : t.slice(0, 3)}</span>
                                      ))}
                                    </div>
                                  )}
                                  {/* Switch side (IN<->OUT) */}
                                  <button
                                    className="px-1 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[10px] text-slate-300"
                                    onClick={() => {
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) => {
                                          if (d.id !== dev.id) return d;
                                          return {
                                            ...d,
                                            ports: d.ports.map((port) =>
                                              port.id === p.id
                                                ? { ...port, direction: port.direction === "IN" ? "OUT" as const : "IN" as const }
                                                : port
                                            ),
                                          };
                                        }),
                                      }));
                                    }}
                                    title={`Switch to ${p.direction === "IN" ? "OUT" : "IN"} side`}
                                  >
                                    {p.direction === "IN" ? ">" : "<"}
                                  </button>
                                  <button
                                    className="px-1 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[10px] text-slate-300"
                                    onClick={() => {
                                      // Collect labels from connections removed with this port
                                      const deletedLabels = graph.connections
                                        .filter((c) => {
                                          const fromHit = c.from?.deviceId === dev.id && (c.from?.portName === p.name || c.from?.portId === (p as any).id);
                                          const toHit = c.to?.deviceId === dev.id && (c.to?.portName === p.name || c.to?.portId === (p as any).id);
                                          return (fromHit || toHit) && c.label;
                                        })
                                        .map((c) => c.label!);
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) => {
                                          if (d.id !== dev.id) return d;
                                          // Adjust separators when a port is removed
                                          const newSeps = (d.portSeparators ?? [])
                                            .map((s) => (s >= portIdx ? s - 1 : s))
                                            .filter((s) => s >= 0 && s < d.ports.length - 2);
                                          return { ...d, ports: d.ports.filter((x) => x.id !== p.id), portSeparators: newSeps.length > 0 ? newSeps : undefined };
                                        }),
                                        connections: g.connections.filter((c) => {
                                          const fromHit = c.from?.deviceId === dev.id && (c.from?.portName === p.name || c.from?.portId === (p as any).id);
                                          const toHit = c.to?.deviceId === dev.id && (c.to?.portName === p.name || c.to?.portId === (p as any).id);
                                          return !(fromHit || toHit);
                                        }),
                                      }));
                                      if (deletedLabels.length > 0 && currentProjectId) {
                                        bulkDeleteCables(currentProjectId, deletedLabels).catch((err) =>
                                          console.warn("[cable-delete] SoT DB cleanup failed:", err)
                                        );
                                      }
                                    }}
                                    title="Remove this port"
                                  >
                                    x
                                  </button>
                                </div>
                                {/* Separator line after this port */}
                                {hasSeparatorAfter && (
                                  <div className="flex items-center gap-1 py-0.5 group">
                                    <div className="flex-1 border-t-2 border-dashed border-orange-500/60" />
                                    <button
                                      className="px-1 py-0 rounded text-[9px] text-orange-400 hover:text-orange-200 opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => {
                                        // Move separator up (decrease index)
                                        if (portIdx <= 0) return;
                                        serverAwareUpdateGraph((g) => ({
                                          ...g,
                                          devices: g.devices.map((d) => {
                                            if (d.id !== dev.id) return d;
                                            const newSeps = (d.portSeparators ?? []).map((s) => (s === portIdx ? portIdx - 1 : s));
                                            return { ...d, portSeparators: [...new Set(newSeps)].sort((a, b) => a - b) };
                                          }),
                                        }));
                                      }}
                                      title="Move separator up"
                                    >
                                      ▲
                                    </button>
                                    <button
                                      className="px-1 py-0 rounded text-[9px] text-orange-400 hover:text-orange-200 opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => {
                                        // Move separator down (increase index)
                                        if (portIdx >= dev.ports.length - 2) return;
                                        serverAwareUpdateGraph((g) => ({
                                          ...g,
                                          devices: g.devices.map((d) => {
                                            if (d.id !== dev.id) return d;
                                            const newSeps = (d.portSeparators ?? []).map((s) => (s === portIdx ? portIdx + 1 : s));
                                            return { ...d, portSeparators: [...new Set(newSeps)].sort((a, b) => a - b) };
                                          }),
                                        }));
                                      }}
                                      title="Move separator down"
                                    >
                                      ▼
                                    </button>
                                    <button
                                      className="px-1 py-0 rounded text-[9px] text-red-400 hover:text-red-200 opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => {
                                        serverAwareUpdateGraph((g) => ({
                                          ...g,
                                          devices: g.devices.map((d) =>
                                            d.id === dev.id
                                              ? { ...d, portSeparators: (d.portSeparators ?? []).filter((s) => s !== portIdx) }
                                              : d
                                          ),
                                        }));
                                      }}
                                      title="Remove separator"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}
                        </div>
                        )}
                      </div>
                      )}

                      {/* Cables */}
                      {((activePinnedSection === "detached" && pinnedSections.includes("cables")) || !pinnedSections.includes("cables")) && (
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-sky-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-sky-500/5 cursor-grab flex items-center justify-between select-none"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-leonardo-section", "cables");
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          title="Drag to tab bar to detach as standalone tab"
                        >
                          <div className="flex items-center gap-2 flex-1" onClick={() => toggleSectionCollapse("cables")}>
                            <span className={`text-sky-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("cables") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                            <span className="text-[11px] font-semibold text-sky-300">Cables</span>
                          </div>
                          {pinnedSections.includes("cables") && (
                            <button
                              className="text-[9px] text-slate-500 hover:text-red-400 ml-1 px-1"
                              onClick={(e) => { e.stopPropagation(); setPinnedSections((prev) => prev.filter((s) => s !== "cables")); if (pinnedSections.length <= 1) setActivePinnedSection(null); }}
                              title="Remove from detached tab"
                            >✕</button>
                          )}
                        </div>
                        {!collapsedSections.has("cables") && (
                        <div className="p-2.5">

                        {(() => {
                          const cables = getDeviceCables(dev.id);
                          if (!cables.length) return <div className="text-slate-500 text-sm">No cables connected.</div>;

                          // group by other device for readability
                          const groups = new Map<string, typeof cables>();
                          for (const c of cables) {
                            const key = c.otherDeviceId || "(unknown)";
                            if (!groups.has(key)) groups.set(key, []);
                            groups.get(key)!.push(c);
                          }

                          return (
                            <div className="space-y-2">
                              {/* Prefix + actions */}
                              <div className="flex items-center gap-2 flex-wrap">
                                <label className="flex items-center gap-2 text-xs">
                                  <span className="text-slate-400">Prefix</span>
                                  <input
                                    value={cablePrefix}
                                    onKeyDownCapture={(e) => {
                                      e.stopPropagation();
                                      if (e.key === "Backspace" || e.key === "Delete") {
                                        e.preventDefault();
                                      }
                                    }}
                                    onChange={(e) => setCablePrefix(e.target.value.toUpperCase())}
                                    className="bg-slate-800 border border-slate-700 rounded px-2 py-1 w-24"
                                    placeholder="DV"
                                  />
                                </label>

                                <label className="flex items-center gap-2 text-xs">
                                  <span className="text-slate-400">Start from</span>
                                  <input
                                    value={cableSeed}
                                    onKeyDownCapture={(e) => {
                                      e.stopPropagation();
                                      if (e.key === "Backspace" || e.key === "Delete") {
                                        e.preventDefault();
                                      }
                                    }}
                                    onChange={(e) => setCableSeed(e.target.value.toUpperCase())}
                                    className="bg-slate-800 border border-slate-700 rounded px-2 py-1 w-32"
                                    placeholder="DV0105 or 0105"
                                    title="Last used label; numbering will start from the next number"
                                  />
                                </label>

                                <button
                                  className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-xs disabled:opacity-50"
                                  disabled={selectedCableIds.size === 0}
                                  onClick={() => applyCableLabels(cablePrefix)}
                                  title="Apply sequential labels to selected cables"
                                >
                                  Apply to Selected
                                </button>

                                <button
                                  className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs"
                                  onClick={() => {
                                    const all = new Set(
                                      graph.connections
                                        .filter(c => c.from?.deviceId === dev.id || c.to?.deviceId === dev.id)
                                        .map(c => c.id)
                                    );
                                    setSelectedCableIds(all);
                                  }}
                                  title="Select all cables of this device"
                                >
                                  Select All
                                </button>
                                <button
                                  className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs"
                                  onClick={() => setSelectedCableIds(new Set())}
                                  title="Clear cable selection"
                                >
                                  Clear
                                </button>
                              </div>

                              {/* Listing */}
                              {[...groups.entries()].map(([otherId, rows]) => (
                                <div key={otherId} className="border border-slate-700/70 rounded p-2">
                                  <div className="text-xs text-slate-400 mb-1">
                                    Connected to: <strong>{resolveDeviceLabel(otherId)}</strong>
                                  </div>
                                  <div className="space-y-1">
                                    {rows.map((c) => {
                                      const checked = selectedCableIds.has(c.id);
                                      return (
                                        <div key={c.id} className="flex items-center gap-2 text-sm">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) => {
                                              setSelectedCableIds((prev) => {
                                                const next = new Set(prev);
                                                if (e.target.checked) next.add(c.id);
                                                else next.delete(c.id);
                                                return next;
                                              });
                                            }}
                                            title="Select cable"
                                          />
                                          <div className="flex-1 truncate">
                                            <span className="text-slate-200">{c.thisPort}</span>
                                            <span className="text-slate-500"> ⇄ </span>
                                            <span className="text-slate-200">{resolveDeviceLabel(otherId)}</span>
                                            <span className="text-slate-500">:</span>
                                            <span className="text-slate-400">{c.otherPort}</span>
                                            {c.type ? <span className="ml-2 text-[11px] text-slate-500">({c.type})</span> : null}
                                          </div>
                                          <input
                                            value={c.label}
                                            onChange={(e) => renameConnectionLabel(c.id, e.target.value)}
                                            className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs w-36"
                                            placeholder="Label"
                                            title="Rename this cable's label"
                                          />
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                            ))}
                          </div>
                        );
                      })()}
                        </div>
                        )}
                      </div>
                      )}

                      {/* Device comments – movable text boxes inside the device body */}
                      {((activePinnedSection === "detached" && pinnedSections.includes("comments")) || !pinnedSections.includes("comments")) && (
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-violet-500/60 overflow-hidden">
                        <div
                          className="px-3 py-2 border-b border-slate-700/30 bg-violet-500/5 cursor-grab flex items-center justify-between select-none"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-leonardo-section", "comments");
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          title="Drag to tab bar to detach as standalone tab"
                        >
                          <div className="flex items-center gap-2 flex-1" onClick={() => toggleSectionCollapse("comments")}>
                            <span className={`text-violet-400/70 text-[10px] transition-transform duration-150 ${collapsedSections.has("comments") ? "" : "rotate-90"}`} style={{ display: "inline-block" }}>▶</span>
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-400" />
                            <span className="text-[11px] font-semibold text-violet-300">Comments</span>
                          </div>
                          {pinnedSections.includes("comments") && (
                            <button
                              className="text-[9px] text-slate-500 hover:text-red-400 ml-1 px-1"
                              onClick={(e) => { e.stopPropagation(); setPinnedSections((prev) => prev.filter((s) => s !== "comments")); if (pinnedSections.length <= 1) setActivePinnedSection(null); }}
                              title="Remove from detached tab"
                            >✕</button>
                          )}
                        </div>
                        {!collapsedSections.has("comments") && (
                        <div className="p-2.5 space-y-2">
                          <div className="text-[10px] text-slate-400 mb-1">
                            Drag comments on the canvas to position them inside the device.
                          </div>
                          <div className="max-h-60 overflow-y-auto space-y-2">
                            {(dev.comments ?? []).map((comment) => (
                              <div key={comment.id} className="rounded border border-slate-700/60 bg-slate-900/60 p-2 space-y-1.5">
                                <input
                                  value={comment.text}
                                  onChange={(e) => {
                                    const text = e.target.value;
                                    serverAwareUpdateGraph((g) => ({
                                      ...g,
                                      devices: g.devices.map((d) =>
                                        d.id === dev.id
                                          ? {
                                              ...d,
                                              comments: (d.comments ?? []).map((c) =>
                                                c.id === comment.id ? { ...c, text } : c
                                              ),
                                            }
                                          : d
                                      ),
                                    }));
                                  }}
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                                  placeholder="Comment text..."
                                />
                                <div className="flex items-center gap-2">
                                  <label className="text-[10px] text-slate-400">Color</label>
                                  <input
                                    type="color"
                                    value={comment.color}
                                    onChange={(e) => {
                                      const color = e.target.value;
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) =>
                                          d.id === dev.id
                                            ? {
                                                ...d,
                                                comments: (d.comments ?? []).map((c) =>
                                                  c.id === comment.id ? { ...c, color } : c
                                                ),
                                              }
                                            : d
                                        ),
                                      }));
                                    }}
                                    className="w-6 h-6 rounded border border-slate-600 bg-transparent cursor-pointer"
                                    title="Comment color"
                                  />
                                  <label className="text-[10px] text-slate-400 ml-2">Size</label>
                                  <select
                                    value={comment.fontSize}
                                    onChange={(e) => {
                                      const fontSize = Number(e.target.value);
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) =>
                                          d.id === dev.id
                                            ? {
                                                ...d,
                                                comments: (d.comments ?? []).map((c) =>
                                                  c.id === comment.id ? { ...c, fontSize } : c
                                                ),
                                              }
                                            : d
                                        ),
                                      }));
                                    }}
                                    className="bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-200"
                                  >
                                    <option value={8}>8px</option>
                                    <option value={10}>10px</option>
                                    <option value={12}>12px</option>
                                    <option value={14}>14px</option>
                                    <option value={16}>16px</option>
                                    <option value={18}>18px</option>
                                    <option value={20}>20px</option>
                                    <option value={24}>24px</option>
                                  </select>
                                  <button
                                    type="button"
                                    className="ml-auto text-[10px] text-sky-400 hover:text-sky-300 px-1.5 py-0.5 rounded hover:bg-sky-500/10 transition-colors"
                                    onClick={() => {
                                      commentClipboardRef.current = { ...comment };
                                    }}
                                    title="Copy comment (text, color, size)"
                                  >
                                    Copy
                                  </button>
                                  <button
                                    type="button"
                                    className="text-[10px] text-red-400 hover:text-red-300 px-1.5 py-0.5 rounded hover:bg-red-500/10 transition-colors"
                                    onClick={() => {
                                      serverAwareUpdateGraph((g) => ({
                                        ...g,
                                        devices: g.devices.map((d) =>
                                          d.id === dev.id
                                            ? {
                                                ...d,
                                                comments: (d.comments ?? []).filter((c) => c.id !== comment.id),
                                              }
                                            : d
                                        ),
                                      }));
                                    }}
                                    title="Delete comment"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium border border-violet-500/40 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20 transition-colors"
                              onClick={() => {
                                const bw = dev.w ?? 160;
                                const bh = dev.h ?? 128;
                                const newComment: DeviceComment = {
                                  id: mkUid(),
                                  text: "Comment",
                                  x: bw / 2,
                                  y: bh / 2,
                                  color: "#ffffff",
                                  fontSize: 12,
                                };
                                serverAwareUpdateGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) =>
                                    d.id === dev.id
                                      ? { ...d, comments: [...(d.comments ?? []), newComment] }
                                      : d
                                  ),
                                }));
                              }}
                            >
                              + Add Comment
                            </button>
                            <button
                              type="button"
                              className="flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              disabled={!commentClipboardRef.current}
                              onClick={() => {
                                const src = commentClipboardRef.current;
                                if (!src) return;
                                const bw = dev.w ?? 160;
                                const bh = dev.h ?? 128;
                                const pasted: DeviceComment = {
                                  ...src,
                                  id: mkUid(),
                                  x: bw / 2 + 10,
                                  y: bh / 2 + 10,
                                };
                                serverAwareUpdateGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) =>
                                    d.id === dev.id
                                      ? { ...d, comments: [...(d.comments ?? []), pasted] }
                                      : d
                                  ),
                                }));
                              }}
                              title="Paste copied comment"
                            >
                              Paste Comment
                            </button>
                          </div>
                        </div>
                        )}
                      </div>
                      )}

                      {/* NetBox Fields toggle - only visible when netbox is activated */}
                      {netboxActivated && (
                        <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-red-500/60 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setShowNetboxFields(!showNetboxFields)}
                            className="w-full px-3 py-2.5 flex items-center gap-2 bg-red-500/5 hover:bg-red-500/10 transition-colors"
                            title="Toggle NetBox fields"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                            <span className="text-[11px] font-semibold text-red-300">{showNetboxFields ? "Hide NetBox Fields" : "Show NetBox Fields"}</span>
                            <span className={`text-red-400/70 text-[10px] transition-transform duration-150 ml-auto ${showNetboxFields ? "rotate-90" : ""}`}>▶</span>
                          </button>
                          {showNetboxFields && (
                      <div className="p-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-red-400/70 font-semibold mb-2">NetBox Configuration</div>

                        {/* Site */}
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <div className="text-xs text-slate-400">Site</div>
                            <select
                              value={(dev as any).siteMode === "custom"
                                ? "__custom__"
                                : (devNetbox.siteSlug || devNetbox.site?.slug || (dev as any).siteSlug || "")}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (v === "__custom__") {
                                  patchSelectedDevice({ siteMode: "custom", siteSlug: "", customSiteName: (dev as any).customSiteName || "", customLocationName: (dev as any).customLocationName || "" });
                                  updateDeviceNetboxMeta(dev.id, { siteSlug: undefined, rackId: undefined, rackName: undefined, position: null });
                                } else {
                                  patchSelectedDevice({ siteMode: "select", siteSlug: v, customSiteName: "", customLocationName: "" });
                                  updateDeviceNetboxMeta(dev.id, { siteSlug: v || undefined, rackId: undefined, rackName: undefined, position: null });
                                }
                              }}
                              className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                            >
                              {nbSitesList.map((s) => (
                                <option key={s.id} value={s.slug || s.name}>
                                  {s.name} {s.slug ? `(${s.slug})` : ""}
                                </option>
                              ))}
                              <option value="__custom__">Custom …</option>
                            </select>
                          </label>

                          {(dev as any).siteMode === "custom" && (
                            <>
                              <label className="block">
                                <div className="text-xs text-slate-400">Custom Site name</div>
                                <input
                                  value={(dev as any).customSiteName || ""}
                                  onChange={(e) => patchSelectedDevice({ customSiteName: e.target.value })}
                                  placeholder="e.g. Studio A"
                                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                              <label className="block">
                                <div className="text-xs text-slate-400">Custom Location (optional)</div>
                                <input
                                  value={(dev as any).customLocationName || ""}
                                  onChange={(e) => patchSelectedDevice({ customLocationName: e.target.value })}
                                  placeholder="e.g. AUDIO RACK"
                                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                            </>
                          )}
                        </div>

                        {/* Role */}
                        <div className="block mt-2">
                          <SearchableSelect
                            label="Role"
                            value={
                              (dev as any).roleMode === "custom" ||
                              ((dev as any).__custom_role && !devNetbox.deviceRoleId)
                                ? "__custom__"
                                : devNetbox.deviceRoleId != null
                                  ? String(devNetbox.deviceRoleId)
                                  : (devNetbox.role?.id != null ? String(devNetbox.role?.id) : "")
                            }
                            onChange={(v) => {
                              if (v === "__custom__") {
                                patchSelectedDevice({ roleMode: "custom" });
                                updateDeviceNetboxMeta(dev.id, { deviceRoleId: undefined });
                                return;
                              }
                              const parsed = v ? Number(v) : NaN;
                              patchSelectedDevice({ roleMode: "select", role: v || (dev as any).role || "" });
                              updateDeviceNetboxMeta(dev.id, {
                                deviceRoleId: Number.isFinite(parsed) ? parsed : undefined,
                              });
                            }}
                            options={nbRoleOptions}
                            placeholder="Search roles…"
                          />
                          {((dev as any).roleMode === "custom" ||
                            ((dev as any).__custom_role && !devNetbox.deviceRoleId)) && (
                            <div className="mt-1 grid grid-cols-2 gap-2">
                              <label className="flex flex-col gap-1 col-span-2">
                                <div className="text-xs text-slate-400">Custom role</div>
                                <input
                                  value={(dev as any).__custom_role || (dev as any).role || ""}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    patchSelectedDevice({ __custom_role: val, roleMode: "custom", role: val });
                                  }}
                                  placeholder="Enter custom role"
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                            </div>
                          )}
                        </div>

                        {/* Manufacturer + Device Type */}
                        <div className="grid grid-cols-2 gap-2 mt-2">
                          {/* Manufacturer */}
                          <div className="block">
                            <SearchableSelect
                              label="Manufacturer"
                              value={(dev as any).devTypeMode === "custom"
                                ? "__custom__"
                                : (devNetbox.manufacturerId != null
                                  ? String(devNetbox.manufacturerId)
                                  : "")}
                              onChange={(v) => {
                                const selected = v ?? "";
                                if (selected === "__custom__") {
                                  applyIdentityPatch({
                                    devTypeMode: "custom",
                                    manufacturer: (dev as any).customManufacturerName || "",
                                    deviceTypeSlug: "",
                                    model: (dev as any).customDeviceModel || "",
                                    customManufacturerName: (dev as any).customManufacturerName || "",
                                    customDeviceModel: (dev as any).customDeviceModel || "",
                                  });
                                  updateDeviceNetboxMeta(dev.id, { manufacturerId: undefined });
                                } else {
                                  const selectedId = selected ? Number(selected) : NaN;
                                  const mfg = nbMfgsList.find((m) => String(m.id ?? m.name ?? "") === selected);
                                  applyIdentityPatch({
                                    devTypeMode: "select",
                                    manufacturer: mfg?.name || "",
                                    customManufacturerName: "",
                                    customDeviceModel: "",
                                  });
                                  updateDeviceNetboxMeta(dev.id, {
                                    manufacturerId: Number.isFinite(selectedId) ? selectedId : undefined,
                                  });
                                }
                              }}
                              options={nbManufacturerOptions}
                              placeholder="Search manufacturers…"
                            />
                          </div>

                          {/* Device Type */}
                          <div className="block">
                            <SearchableSelect
                              label="Device Type"
                              value={(dev as any).devTypeMode === "custom"
                                ? "__custom__"
                                : (devNetbox.deviceTypeId != null
                                  ? String(devNetbox.deviceTypeId)
                                  : "")}
                              onChange={(v) => {
                                const selected = v ?? "";
                                if (selected === "__custom__") {
                                  applyIdentityPatch({
                                    devTypeMode: "custom",
                                    deviceTypeSlug: "",
                                    model: (dev as any).customDeviceModel || (dev as any).model || "",
                                    manufacturer: (dev as any).customManufacturerName || (dev as any).manufacturer || "",
                                    customManufacturerName: (dev as any).customManufacturerName || (dev as any).manufacturer || "",
                                    customDeviceModel: (dev as any).customDeviceModel || (dev as any).model || "",
                                    customDeviceTypeSlug: (dev as any).customDeviceTypeSlug || "",
                                  });
                                  updateDeviceNetboxMeta(dev.id, { deviceTypeId: undefined });
                                } else {
                                  const t = nbTypesList.find((x) => String(x.id ?? x.slug ?? x.model ?? "") === selected);
                                  const mName = t?.manufacturer?.name || (dev as any).manufacturer || "";
                                  applyIdentityPatch({
                                    devTypeMode: "select",
                                    deviceTypeSlug: t?.slug || t?.model || selected,
                                    model: t?.model || selected,
                                    manufacturer: mName,
                                    customManufacturerName: "",
                                    customDeviceModel: "",
                                    customDeviceTypeSlug: "",
                                  });
                                  const parsed = selected ? Number(selected) : NaN;
                                  updateDeviceNetboxMeta(dev.id, {
                                    deviceTypeId: Number.isFinite(parsed) ? parsed : undefined,
                                  });
                                }
                              }}
                              options={nbDeviceTypeOptions}
                              placeholder="Search device types…"
                            />
                          </div>

                          {/* Custom Manufacturer / Model inputs */}
                          {(dev as any).devTypeMode === "custom" && (
                            <div className="mt-2 space-y-2">
                              <label className="flex flex-col gap-1">
                                <div className="text-xs text-slate-400">Custom Manufacturer</div>
                                <input
                                  value={(dev as any).customManufacturerName || ""}
                                  onChange={(e) => applyIdentityPatch({ customManufacturerName: e.target.value })}
                                  placeholder="e.g. SONY"
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                              <label className="flex flex-col gap-1">
                                <div className="text-xs text-slate-400">Custom Device Type (model)</div> {/* 🔁 renamed */}
                                <input
                                  value={(dev as any).customDeviceModel || ""}
                                  onChange={(e) => applyIdentityPatch({ customDeviceModel: e.target.value })}
                                  placeholder="e.g. HDC3500"
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                              <label className="flex flex-col gap-1">
                                <div className="text-xs text-slate-400">Custom Device Type Slug (optional)</div> {/* ✅ NEW */}
                                <input
                                  value={(dev as any).customDeviceTypeSlug || ""}
                                  onChange={(e) => patchSelectedDevice({ customDeviceTypeSlug: e.target.value })}
                                  placeholder="auto-generated if empty (e.g. hdc3500)"
                                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              {/* SoT-DB tab body */}
              <div className={rightTab === "sotdb" && !activePinnedSection ? "space-y-4" : "hidden"}>
                <div className="rounded-xl border border-emerald-500/20 bg-gradient-to-r from-emerald-500/5 via-transparent to-transparent px-3 py-2">
                  <div className="text-[10px] uppercase tracking-widest text-emerald-400/70 font-semibold">Leonardo Source of Truth</div>
                  <div className="text-xs text-slate-400 mt-0.5">Database information for the selected device.</div>
                </div>
                {(() => {
                  const id = Array.from(selectedIds)[0];
                  const devIdx = graph.devices.findIndex((d) => d.id === id);
                  if (devIdx < 0) return <div className="text-slate-500 text-sm italic">No device selected.</div>;
                  const dev = graph.devices[devIdx];
                  const sotDbMeta = (dev as any).sotDbMeta;
                  const isSotDbDevice = (dev as any).source === "sotdb";

                  if (!isSotDbDevice || !sotDbMeta) {
                    return (
                      <div className="rounded-lg border border-slate-700/50 bg-slate-800/40 p-4 text-center">
                        <div className="text-slate-500 text-sm">
                          {!isSotDbDevice
                            ? "This device is not from Leonardo SoT-DB."
                            : "No SoT-DB metadata available for this device."}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-emerald-500/60 overflow-hidden">
                        <div className="px-3 py-2 border-b border-slate-700/30 bg-emerald-500/5">
                          <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            SoT-DB Device Info
                          </div>
                        </div>
                        <div className="divide-y divide-slate-700/30 text-[11px]">
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Site</span><span className="text-slate-100">{sotDbMeta.site?.name || "—"}</span></div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Location</span><span className="text-slate-100">{sotDbMeta.location?.name || "—"}</span></div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Role</span><span className="text-slate-100">{sotDbMeta.role?.name || "—"}</span></div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Manufacturer</span><span className="text-slate-100">{sotDbMeta.deviceType?.manufacturer?.name || "—"}</span></div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Device Type</span><span className="text-slate-100">{sotDbMeta.deviceType?.model || "—"}</span></div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Rack</span><span className="text-slate-100">
                            {(() => {
                              if (sotDbMeta.rack?.name) return sotDbMeta.rack.name;
                              const parentSotId = sotDbMeta.parentDeviceId;
                              if (parentSotId) {
                                const parentDev = graph.devices.find((d) => (d as any).sotDbDeviceId === parentSotId);
                                const parentRack = (parentDev as any)?.sotDbMeta?.rack?.name;
                                if (parentRack) return <>{parentRack} <span className="text-slate-500 text-[9px]">(via frame)</span></>;
                              }
                              return "—";
                            })()}
                          </span>
                        </div>
                          <div className="px-3 py-1.5 flex justify-between items-center"><span className="text-slate-500">Position</span><span className="text-slate-100">
                            {(() => {
                              const pos = sotDbMeta.position;
                              const face = sotDbMeta.face;
                              if (pos == null && !face) {
                                const parentSotId = sotDbMeta.parentDeviceId;
                                if (parentSotId) {
                                  const parentDev = graph.devices.find((d) => (d as any).sotDbDeviceId === parentSotId);
                                  const pPos = (parentDev as any)?.sotDbMeta?.position;
                                  const pFace = (parentDev as any)?.sotDbMeta?.face;
                                  if (pPos != null || pFace) return <>{`${pFace || ""} U${pPos ?? "?"}`.trim()} <span className="text-emerald-400/50 text-[9px]">(frame)</span></>;
                                }
                                return "—";
                              }
                              return `${face || ""} U${pos ?? "?"}`.trim();
                            })()}
                          </span></div>
                        </div>
                      </div>
                      {(dev as any).sotDbDeviceId && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={syncingWithDb}
                            className="w-full rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 disabled:from-emerald-800 disabled:to-emerald-800 disabled:cursor-wait px-3 py-2.5 text-sm font-semibold text-white transition-all shadow-lg shadow-emerald-500/10"
                            onClick={() => handleSyncWithSotDb(dev, selectedDevicePlacement)}
                          >
                            {syncingWithDb ? (
                              <span className="flex items-center justify-center gap-2">
                                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                </svg>
                                Syncing…
                              </span>
                            ) : (
                              "Sync to SoT-DB"
                            )}
                          </button>
                          {syncResult && (
                            <div
                              className={`mt-1 text-xs px-2 py-1 rounded ${
                                syncResult.ok
                                  ? "text-emerald-300 bg-emerald-900/40"
                                  : "text-red-300 bg-red-900/40"
                              }`}
                            >
                              {syncResult.message}
                            </div>
                          )}
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 px-3 py-2.5 text-sm font-semibold text-white transition-all shadow-lg shadow-blue-500/10"
                            onClick={() => handleEditInDatabase(dev)}
                          >
                            Edit in database
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-violet-600 to-violet-500 hover:from-violet-500 hover:to-violet-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-violet-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) return;
                              const canvasW = dev.w ?? 160;
                              const canvasH = dev.h ?? 80;
                              try {
                                await updateSotDeviceType(deviceTypeId, {
                                  canvas_width: canvasW,
                                  canvas_height: canvasH,
                                });
                                // Sync all devices of the same device type on canvas to this size
                                setGraph((g) => ({
                                  ...g,
                                  devices: g.devices.map((d) =>
                                    (d as any).sotDbMeta?.deviceType?.id === deviceTypeId
                                      ? { ...d, w: canvasW, h: canvasH }
                                      : d
                                  ),
                                }));
                              } catch (e: any) {
                                console.warn("Failed to set default size", e);
                              }
                            }}
                          >
                            Default Size
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-amber-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) return;
                              const snapshotName = prompt("Snapshot name:", `${dev.name || dev.id} snapshot`);
                              if (!snapshotName) return;
                              try {
                                const snapshotData = {
                                  w: dev.w ?? 160,
                                  h: dev.h ?? 80,
                                  ports: dev.ports.map((p: any) => ({
                                    id: p.id,
                                    name: p.name,
                                    type: p.type,
                                    direction: p.direction,
                                    family: p.family || null,
                                    kind: p.kind || null,
                                    tags: p.tags || [],
                                    commentIn: p.commentIn || null,
                                    commentOut: p.commentOut || null,
                                    description: p.description || null,
                                    label: p.label || null,
                                  })),
                                  portSeparators: dev.portSeparators || [],
                                  comments: (dev.comments || []).map((c: any) => ({
                                    id: c.id,
                                    text: c.text,
                                    x: c.x,
                                    y: c.y,
                                    color: c.color,
                                    fontSize: c.fontSize,
                                  })),
                                };
                                await createSotSnapshot({
                                  name: snapshotName,
                                  device_type_id: deviceTypeId,
                                  data: snapshotData,
                                });
                                setSnapshotResult({ ok: true, message: `Snapshot "${snapshotName}" created` });
                              } catch (e: any) {
                                setSnapshotResult({ ok: false, message: e?.message || "Failed to create snapshot" });
                              }
                            }}
                          >
                            Create Snapshot
                          </button>
                          <button
                            type="button"
                            className="w-full rounded-lg bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 px-3 py-2 text-xs font-semibold text-white transition-all shadow-lg shadow-cyan-500/10"
                            onClick={async () => {
                              const deviceTypeId = (dev as any).sotDbMeta?.deviceType?.id;
                              if (!deviceTypeId) {
                                setSnapshotResult({ ok: false, message: "No device type found" });
                                return;
                              }
                              try {
                                const snaps = await fetchSotSnapshots({ device_type_id: deviceTypeId });
                                if (snaps.length === 0) {
                                  setSnapshotResult({ ok: false, message: "No snapshots available for this device type" });
                                  setShowLoadSnapshot(false);
                                  return;
                                }
                                setAvailableSnapshots(snaps);
                                setShowLoadSnapshot(true);
                              } catch (e: any) {
                                setSnapshotResult({ ok: false, message: e?.message || "Failed to load snapshots" });
                              }
                            }}
                          >
                            Load Snapshot
                          </button>
                          {showLoadSnapshot && availableSnapshots.length > 0 && (
                            <div className="rounded-lg border border-cyan-700/40 bg-slate-800/90 p-2 space-y-1">
                              <div className="text-[10px] text-cyan-300/80 font-medium mb-1">Select snapshot to load:</div>
                              {availableSnapshots.map((snap) => (
                                <button
                                  key={snap.id}
                                  type="button"
                                  className="w-full text-left rounded px-2 py-1.5 text-xs text-slate-200 hover:bg-cyan-700/30 transition-colors"
                                  onClick={() => {
                                    const snapData = snap.data;
                                    if (!snapData) return;
                                    setGraph((g) => ({
                                      ...g,
                                      devices: g.devices.map((d) =>
                                        d.id === dev.id
                                          ? {
                                              ...d,
                                              w: snapData.w ?? d.w,
                                              h: snapData.h ?? d.h,
                                              ports: snapData.ports?.map((p: any) => ({
                                                ...p,
                                                id: p.id || `port-${Math.random().toString(36).slice(2, 8)}`,
                                              })) ?? d.ports,
                                              portSeparators: snapData.portSeparators ?? d.portSeparators,
                                              comments: snapData.comments?.map((c: any) => ({
                                                ...c,
                                                id: c.id || `cmt-${Math.random().toString(36).slice(2, 8)}`,
                                              })) ?? d.comments,
                                            }
                                          : d
                                      ),
                                    }));
                                    setShowLoadSnapshot(false);
                                    setSnapshotResult({ ok: true, message: `Loaded snapshot "${snap.name}"` });
                                  }}
                                >
                                  <span className="font-medium">{snap.name}</span>
                                  <span className="text-slate-400 ml-2">
                                    {snap.data.w}x{snap.data.h} &middot; {snap.data.ports?.length || 0} ports
                                  </span>
                                </button>
                              ))}
                              <button
                                type="button"
                                className="w-full text-center text-[10px] text-slate-400 hover:text-slate-200 mt-1"
                                onClick={() => setShowLoadSnapshot(false)}
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          {snapshotResult && (
                            <div
                              className={`mt-1 text-xs px-2 py-1 rounded ${
                                snapshotResult.ok
                                  ? "text-amber-300 bg-amber-900/40"
                                  : "text-red-300 bg-red-900/40"
                              }`}
                            >
                              {snapshotResult.message}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Cross Points tab body */}
              <div className={rightTab === "crosspoints" && !activePinnedSection ? "space-y-4" : "hidden"}>
                <div className="rounded-xl border border-violet-500/20 bg-gradient-to-r from-violet-500/5 via-transparent to-transparent px-3 py-2">
                  <div className="text-[10px] uppercase tracking-widest text-violet-400/70 font-semibold">Cross Points</div>
                  <div className="text-xs text-slate-400 mt-0.5">Internal routing matrix for the selected device.</div>
                </div>
                {(() => {
                  const devId = Array.from(selectedIds)[0];
                  const dev = graph.devices.find((d) => d.id === devId);
                  if (!dev) {
                    return <div className="text-slate-500 text-sm italic">No device selected.</div>;
                  }
                  const crossPoints = Array.isArray(dev.crossPoints) ? dev.crossPoints : [];
                  const inputPorts = (dev.ports ?? []).filter((p) => p.direction === "IN");
                  const outputPorts = (dev.ports ?? []).filter((p) => p.direction === "OUT");

                  return (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 border-l-violet-500/60 p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="text-xs font-semibold text-violet-300 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-400" />
                            {getDeviceUiName(dev)}
                            <span className="bg-violet-500/15 text-violet-300 text-[10px] px-1.5 py-0.5 rounded-full border border-violet-500/20 tabular-nums">{crossPoints.length}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {(() => {
                              const nbId = (dev as any)?.netboxDeviceId ?? (dev as any)?.netbox?.id;
                              const nbIdNum = typeof nbId === "number" ? nbId : Number(nbId);
                              const isDesignatedPP = Number.isFinite(nbIdNum) && designatedPatchPanelDeviceId === nbIdNum;
                              const hasValidNetboxId = Number.isFinite(nbIdNum);
                              return hasValidNetboxId ? (
                                <button
                                  type="button"
                                  className={`px-2 py-1 text-xs rounded ${
                                    isDesignatedPP
                                      ? "bg-emerald-700 text-emerald-100 cursor-default"
                                      : "bg-emerald-600 hover:bg-emerald-500 text-white"
                                  }`}
                                  onClick={() => {
                                    if (!isDesignatedPP) {
                                      setDesignatedPatchPanelDeviceId(nbIdNum);
                                    }
                                  }}
                                  title={isDesignatedPP ? "This device is set as Patch Panel" : "Set this device as the Patch Panel for cable routing"}
                                >
                                  {isDesignatedPP ? "Patch Panel ✓" : "Set as Patch Panel"}
                                </button>
                              ) : null;
                            })()}
                            <button
                              type="button"
                              className="px-2 py-1 text-xs rounded bg-amber-600 hover:bg-amber-500 text-white"
                              onClick={() => setCrossPointsModalOpen(true)}
                            >
                              Open Matrix
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-400 mb-3">
                          <span className="bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/15">{inputPorts.length} IN</span>
                          <span className="text-slate-600">x</span>
                          <span className="bg-sky-500/10 text-sky-400 px-2 py-0.5 rounded border border-sky-500/15">{outputPorts.length} OUT</span>
                        </div>

                        {crossPoints.length === 0 ? (
                          <div className="text-xs text-slate-500 italic py-2">
                            No cross-points configured. Click "Open Matrix" to add.
                          </div>
                        ) : (
                          <div className="space-y-1 max-h-64 overflow-y-auto">
                            {crossPoints.map((xp) => (
                              <div
                                key={xp.id}
                                className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2.5 py-1.5 text-xs border border-slate-700/30 hover:bg-white/[0.02] transition-colors"
                              >
                                <div className="w-2.5 h-2.5 rounded-full flex-shrink-0 ring-2 ring-white/10" style={{ backgroundColor: xp.color || "#94a3b8" }} />
                                <span className="text-emerald-300 font-medium">{xp.fromPortName}</span>
                                <span className="text-violet-400/60">→</span>
                                <span className="text-sky-300 font-medium">{xp.toPortName}</span>
                                {xp.label && <span className="text-slate-500 ml-auto text-[10px]">{xp.label}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Color legend */}
                      {crossPoints.length > 0 && (
                        <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 p-3">
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Color Legend</div>
                          <div className="flex flex-wrap gap-1.5">
                            {Array.from(new Set(crossPoints.map((xp) => xp.color || "#94a3b8"))).map((color) => {
                              const count = crossPoints.filter((xp) => (xp.color || "#94a3b8") === color).length;
                              return (
                                <div key={color} className="flex items-center gap-1.5 bg-slate-800/60 rounded-lg px-2 py-1 text-[10px] border border-slate-700/30">
                                  <div className="w-2.5 h-2.5 rounded-full ring-1 ring-white/10" style={{ backgroundColor: color }} />
                                  <span className="text-slate-300 tabular-nums">{count}x</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* River tab body */}
              <div className={rightTab === "river" && !activePinnedSection ? "space-y-4" : "hidden"}>
                <div className="rounded-xl border border-teal-500/20 bg-gradient-to-r from-teal-500/5 via-transparent to-transparent px-3 py-2 mb-1">
                  <div className="text-[10px] uppercase tracking-widest text-teal-400/70 font-semibold">River</div>
                  <div className="text-xs text-slate-400 mt-0.5">Vertex routing and cable paths.</div>
                </div>
                <div className="rounded-xl border border-slate-700/60 bg-gradient-to-br from-slate-800/60 to-slate-900/60 border-l-2 border-l-teal-500/60 p-3">
                  <div className="text-[11px] font-semibold text-teal-300 mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
                    Port Overview
                  </div>

                  <RiverPortOverview
                    graph={graph}
                    selectedDeviceId={primarySelectedDeviceId}
                    onOpenVertexConnections={(vertexId, side) =>
                      setConnectionsModal({ vertexId, side })
                    }
                  />

                  {(() => {
                    const vertices = graph.deviceVertices ?? [];
                    const existingLeft = vertices.find(
                      (v) => v.deviceId === primarySelectedDeviceId && v.side === "left"
                    );
                    const existingRight = vertices.find(
                      (v) => v.deviceId === primarySelectedDeviceId && v.side === "right"
                    );

                    if (!primarySelectedDeviceId) return null;

                    return (
                      <div className="grid grid-cols-2 gap-2 mb-3">
                        <button
                          type="button"
                          className="px-2 py-1.5 text-[11px] font-medium rounded-lg bg-teal-600/80 hover:bg-teal-500/80 text-white border border-teal-500/30 transition-colors"
                          onClick={() => emitDeviceVertex(primarySelectedDeviceId, "left")}
                        >
                          {existingLeft ? "Select Left Vertex" : "Emit vertex (Left)"}
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1.5 text-[11px] font-medium rounded-lg bg-teal-600/80 hover:bg-teal-500/80 text-white border border-teal-500/30 transition-colors"
                          onClick={() => emitDeviceVertex(primarySelectedDeviceId, "right")}
                        >
                          {existingRight ? "Select Right Vertex" : "Emit vertex (Right)"}
                        </button>
                      </div>
                    );
                  })()}

                  <div className="mt-4 flex flex-col gap-2">
                    <button
                      type="button"
                      className={`w-full px-4 py-2 rounded-lg text-[11px] font-semibold border transition-all ${
                        hideVertexLines
                          ? "bg-teal-500/15 text-teal-300 border-teal-500/30 hover:bg-teal-500/25"
                          : "bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/25"
                      }`}
                      onClick={() => setHideVertexLines(!hideVertexLines)}
                    >
                      {hideVertexLines ? "Vertex lines hidden" : "Vertex lines visible"}
                    </button>
                    <button
                      type="button"
                      className={`w-full px-4 py-2 rounded-lg text-[11px] font-semibold border transition-all ${
                        hideVertexStems
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25"
                          : "bg-slate-500/15 text-slate-300 border-slate-500/30 hover:bg-slate-500/25"
                      }`}
                      onClick={() => setHideVertexStems(!hideVertexStems)}
                    >
                      {hideVertexStems ? "Vertex I/O hidden" : "Hide Vertex I/O"}
                    </button>
                    {(() => {
                      const selIds = Array.from(selectedCableIds);
                      const allAlreadyPointer = selIds.length > 0 && selIds.every((id) => pointerCableIds.has(id));
                      return (
                        <button
                          type="button"
                          disabled={selIds.length === 0}
                          className={`w-full px-4 py-2 rounded-lg text-[11px] font-semibold border transition-all ${
                            selIds.length === 0
                              ? "bg-slate-700/20 text-slate-500 border-slate-600/30 cursor-not-allowed"
                              : allAlreadyPointer
                              ? "bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25"
                              : "bg-slate-500/15 text-slate-300 border-slate-500/30 hover:bg-slate-500/25"
                          }`}
                          onClick={() => {
                            setPointerCableIds((prev) => {
                              const next = new Set(prev);
                              if (allAlreadyPointer) {
                                for (const id of selIds) next.delete(id);
                              } else {
                                for (const id of selIds) next.add(id);
                              }
                              return next;
                            });
                          }}
                        >
                          {allAlreadyPointer ? "Pointers to Lines" : "Lines to Pointers"}
                        </button>
                      );
                    })()}
                  </div>

                  {(() => {
                    if (selectedVertexIds.size !== 1) return null;
                    const [selectedVertexId] = Array.from(selectedVertexIds);
                    if (!selectedVertexId) return null;
                    const vertices = graph.deviceVertices ?? [];
                    const v = vertices.find((vv) => vv.id === selectedVertexId);
                    if (!v) return null;
                    const connCount = (graph.connections ?? []).filter(
                      (c) => c.sourceVertexId === v.id || c.targetVertexId === v.id
                    ).length;

                    return (
                      <button
                        type="button"
                        className="mt-2 px-3 py-1.5 rounded-lg bg-red-500/15 text-red-300 text-[11px] font-medium border border-red-500/30 hover:bg-red-500/25 transition-colors"
                        onClick={() => {
                          let ok = true;
                          if (connCount > 0) {
                            ok = window.confirm(
                              `Delete vertex and its ${connCount} connection(s)?`
                            );
                          }
                          if (ok) {
                            handleDeleteVertex(v.id);
                          }
                        }}
                      >
                        Delete vertex{connCount ? ` (${connCount})` : ""}
                      </button>
                    );
                  })()}

                  {/* Route chooser if multiple routes */}
                  <label className="block mt-4 mb-2 text-[10px] uppercase tracking-wider text-teal-400/70 font-semibold">Select Route</label>
                  <select
                    className="w-full bg-slate-900/60 border border-slate-700/60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:border-teal-500/40 outline-none transition-colors"
                    value={selectedRouteId || (routes[0]?.id ?? "")}
                    onChange={(e) => setSelectedRouteId(e.target.value || null)}
                  >
                    {routes.map((r, i) => (
                      <option key={r.id} value={r.id}>
                        {r.name?.trim() || `River ${i + 1}`}
                      </option>
                    ))}
                  </select>

                  {/* Editable river name */}
                  {(() => {
                    const rIdx = routes.findIndex(r => r.id === (selectedRouteId || routes[0]?.id));
                    if (rIdx < 0) return <div className="text-slate-500 text-sm mt-3">No route yet. Use Route draw (R) to create one.</div>;
                    const route = routes[rIdx];

                    // segment helpers
                    function segLabel(i: number) {
                      const a = route.points[i], b = route.points[i + 1];
                      if (!a || !b) return `S${i + 1}`;
                      const vertical = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? false : true;
                      const kind = vertical ? "V" : "H";
                      // count how many prior segments of same kind to index properly
                      let k = 0;
                      for (let j = 0; j <= i; j++) {
                        const aj = route.points[j], bj = route.points[j + 1];
                        if (!aj || !bj) continue;
                        const vj = Math.abs(aj.x - bj.x) <= Math.abs(aj.y - bj.y);
                        if ((vj && kind === "V") || (!vj && kind === "H")) k++;
                      }
                      return `${kind}${k}`;
                    }

                    // alpha labels A, B, ... Z, AA, AB...
                    function alpha(n: number) {
                      const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
                      let s = "";
                      n = Math.max(0, n);
                      do {
                        s = letters[n % 26] + s;
                        n = Math.floor(n / 26) - 1;
                      } while (n >= 0);
                      return s;
                    }

                    const anchorsBySeg: Record<number, RouteAnchor[]> = {};
                    (route.anchors || []).forEach((a) => {
                      if (a.segIndex == null) return;
                      if (!anchorsBySeg[a.segIndex]) anchorsBySeg[a.segIndex] = [];
                      anchorsBySeg[a.segIndex].push(a);
                    });
                    for (const k of Object.keys(anchorsBySeg)) {
                      anchorsBySeg[+k].sort((a, b) => a.t - b.t); // top->bottom or left->right order
                    }

                    return (
                      <div className="mt-3 space-y-3">
                        <label className="block">
                          <div className="text-[10px] uppercase tracking-wider text-teal-400/60 font-medium">River Name</div>
                          <input
                            className="w-full mt-1 bg-slate-900/60 border border-slate-700/60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:border-teal-500/40 outline-none transition-colors"
                            value={route.name ?? ""}
                            onChange={(e) => {
                              const name = e.target.value;
                              updateRoutes((rs) => rs.map((x, idx) => (idx === rIdx ? { ...x, name } : x)));
                            }}
                            placeholder="name"
                          />
                        </label>

                        {/* Vertices + Route points */}
                        <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/60 to-slate-900/60 p-2.5">
                          <div className="text-[10px] uppercase tracking-wider text-teal-400/70 font-semibold mb-2 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
                            Vertices & Route Points
                          </div>
                          {route.points.slice(0, -1).map((_, i) => (
                            <div key={i} className="mb-2">
                              <div className="font-semibold text-slate-200 text-xs mb-1">{segLabel(i)} Points:</div>

                              {(anchorsBySeg[i] ?? []).length === 0 ? (
                                <div className="text-[11px] text-slate-500 mb-1">None</div>
                              ) : null}

                              <div className="space-y-1">
                                {(anchorsBySeg[i] ?? []).map((a) => {
                                  const isSel = selectedAnchor && selectedAnchor.routeId === route.id && selectedAnchor.anchorId === a.id;

                                  // detect orientation
                                  const P = route.points[i], Q = route.points[i + 1];
                                  const vertical = Math.abs(P.x - Q.x) <= Math.abs(P.y - Q.y);

                                  return (
                                    <div key={a.id} className="grid grid-cols-[auto,1fr] items-center gap-2">
                                      {/* Select button shows the pill A/B/C */}
                                      <button
                                        type="button"
                                        className={`px-1.5 py-0.5 text-xs rounded border ${isSel ? "bg-sky-700/60 border-sky-500" : "bg-slate-700/70 border-slate-600"}`}
                                        onClick={() => setSelectedAnchor({ routeId: route.id, anchorId: a.id })}
                                        title="Select this point"
                                      >
                                        {a.label || "•"}
                                      </button>

                                      {/* Label + position control */}
                                      <div className="grid grid-cols-3 gap-2">
                                        <input
                                          className="col-span-1 text-xs bg-slate-800 border border-slate-700 rounded px-2 py-1"
                                          value={a.label || ""}
                                          onChange={(e) => {
                                            const v = e.target.value;
                                            updateRoutes((rs) =>
                                              rs.map((x) => {
                                                if (x.id !== route.id) return x;
                                                const anchors = (x.anchors || []).map((aa) =>
                                                  aa.id === a.id ? { ...aa, label: v } : aa
                                                );
                                                return { ...x, anchors };
                                              })
                                            );
                                          }}
                                          placeholder="label"
                                          title="Rename point"
                                        />

                                        {/* position along segment: we edit t (0..100%) */}
                                        <div className="col-span-2 flex items-center gap-2">
                                          <span className="text-[10px] text-slate-400">{vertical ? "Y" : "X"}</span>
                                          <input
                                            type="range"
                                            min={2}
                                            max={98}
                                            step={1}
                                            value={Math.round(a.t * 100)}
                                            onChange={(e) => {
                                              const tPct = Number(e.target.value);
                                              const tNew = Math.max(0.02, Math.min(0.98, tPct / 100));
                                              updateRoutes((rs) => rs.map((x) => {
                                                if (x.id !== route.id) return x;
                                                const anchors = (x.anchors || []).map(aa => aa.id === a.id ? { ...aa, t: tNew } : aa);

                                                // relabel to maintain A above B, etc.
                                                const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
                                                const segAnch = anchors
                                                  .filter(aa => aa.segIndex === i)
                                                  .sort((u, v) => u.t - v.t);
                                                segAnch.forEach((aa, j) => {
                                                  let n = j, s = "";
                                                  do { s = letters[n % 26] + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
                                                  aa.label = s;
                                                });

                                                return { ...x, anchors };
                                              }));
                                            }}
                                            className="flex-1"
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="mt-1">
                                <button
                                  type="button"
                                  className="px-2 py-1 text-xs rounded bg-slate-700 hover:bg-slate-600"
                                  onClick={() => {
                                    const id = `anc_${Math.random().toString(36).slice(2, 8)}`;
                                    updateRoutes((rs) => rs.map((x, idx) => {
                                      if (idx !== rIdx) return x;
                                      const anchors = [...(x.anchors || [])];
                                      const t = nextEvenT(anchors as RouteAnchor[], i);
                                      anchors.push({ id, segIndex: i, t, label: "" });

                                      const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
                                      const segAnch = anchors
                                        .filter(a => a.segIndex === i)
                                        .sort((a, b) => a.t - b.t);
                                      segAnch.forEach((a, j) => {
                                        let n = j, s = "";
                                        do { s = letters[n % 26] + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
                                        a.label = s;
                                      });

                                      return { ...x, anchors };
                                    }));
                                  }}
                                >
                                  + Add point
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Cross-Points (always available UI) */}
                        <div className="rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/60 to-slate-900/60 p-2.5">
                          <div className="text-[10px] uppercase tracking-wider text-violet-400/70 font-semibold mb-2 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-400" />
                            Cross-Points
                          </div>

                          {(() => {
                            // ---- helpers from above in your River tab ----
                            const segLabel = (i: number) => {
                              const a = route.points[i], b = route.points[i+1];
                              if (!a || !b) return `S${i+1}`;
                              const vertical = Math.abs(a.x - b.x) <= Math.abs(a.y - b.y);
                              const kind = vertical ? "V" : "H";
                              // count how many prior of same kind
                              let k = 0;
                              for (let j=0;j<=i;j++){
                                const aj = route.points[j], bj = route.points[j+1];
                                if (!aj || !bj) continue;
                                const vj = Math.abs(aj.x - bj.x) <= Math.abs(aj.y - bj.y);
                                if ((vj && kind==="V") || (!vj && kind==="H")) k++;
                              }
                              return `${kind}${k}`;
                            };

                            // Build anchors by segment
                            const anchorsBySeg: Record<number, RouteAnchor[]> = {};
                            (route.anchors || []).forEach(a => {
                              if (a.segIndex == null) return;
                              (anchorsBySeg[a.segIndex] ||= []).push(a);
                            });
                            for (const k of Object.keys(anchorsBySeg)) {
                              anchorsBySeg[+k].sort((a,b) => a.t - b.t);
                            }

                            // —— Cross-Points local UI state (NO hooks; uses top-level crossUi) ——
                            // Defaults for this route
                            const firstSeg = 0;
                            const lastSeg = Math.max(0, route.points.length - 2);
                            const defaultState = {
                              srcSeg: firstSeg,
                              dstSeg: lastSeg,
                              srcAnchor: anchorsBySeg[firstSeg]?.[0]?.id || "",
                              dstAnchor: anchorsBySeg[lastSeg]?.[0]?.id || "",
                            };

                            // Read + write from the per-route state bucket
                            const ui = crossUi[route.id] ?? defaultState;

                            const setUi = (patch: Partial<typeof defaultState>) =>
                              setCrossUi((prev) => ({
                                ...prev,
                                [route.id]: { ...(prev[route.id] ?? defaultState), ...patch },
                              }));

                            const setSrcSeg = (s: number) =>
                              setUi({ srcSeg: s, srcAnchor: anchorsBySeg[s]?.[0]?.id || "" });
                            const setSrcAnchor = (id: string) => setUi({ srcAnchor: id });

                            const setDstSeg = (s: number) =>
                              setUi({ dstSeg: s, dstAnchor: anchorsBySeg[s]?.[0]?.id || "" });
                            const setDstAnchor = (id: string) => setUi({ dstAnchor: id });

                            // tiny helper to show port linked to a point (first link wins)
                            const linkedPortLabel = (a?: RouteAnchor) => {
                              const l = a?.links?.[0];
                              if (!l) return "—";
                              return `${l.deviceId}:${l.portName}`;
                            };

                            const { srcSeg, srcAnchor, dstSeg, dstAnchor } = ui;

                            const canAdd =
                              !!srcAnchor && !!dstAnchor &&
                              (srcSeg !== dstSeg || srcAnchor !== dstAnchor);

                            const addCross = () => {
                              if (!canAdd) return;
                              // keep normalization same as Canvas: small → big by segIndex
                              const A = (route.anchors || []).find(x => x.id === srcAnchor);
                              const B = (route.anchors || []).find(x => x.id === dstAnchor);
                              if (!A || !B) return;

                              const from = A.segIndex <= B.segIndex ? A : B;
                              const to   = from === A ? B : A;

                              updateRoutes((rs) => rs.map(r => {
                                if (r.id !== route.id) return r;
                                const cross = [...(r.cross || [])];
                                const exists = cross.some(c => c.fromAnchorId === from.id && c.toAnchorId === to.id);
                                if (!exists) {
                                  cross.push({
                                    fromAnchorId: from.id,
                                    toAnchorId: to.id,
                                    fromLabel: from.label,
                                    toLabel: to.label,
                                  });
                                }
                                return { ...r, cross };
                              }));
                            };

                            return (
                              <div className="space-y-3">
                                {/* Source row */}
                                <div className="grid grid-cols-5 gap-2 items-end">
                                  <label className="col-span-2 block">
                                    <div className="text-[11px] text-slate-400">Source segment</div>
                                    <select
                                      value={ui.srcSeg}
                                      onChange={(e) => {
                                        const s = Number(e.target.value);
                                        setSrcSeg(s);
                                      }}
                                      className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                                    >
                                      {route.points.slice(0, -1).map((_, i) => (
                                        <option key={`src-seg-${i}`} value={i}>
                                          {segLabel(i)}
                                        </option>
                                      ))}
                                    </select>

                                    {/* SOURCE point */}
                                    <select
                                      value={ui.srcAnchor}
                                      onChange={(e) => setSrcAnchor(e.target.value)}
                                      className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                                    >
                                      {(anchorsBySeg[ui.srcSeg] || []).map((a) => (
                                        <option key={a.id} value={a.id}>
                                          {(a.label || "•")} [{linkedPortLabel(a)}]
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                </div>

                                {/* Destination row */}
                                <div className="grid grid-cols-5 gap-2 items-end">
                                  <label className="col-span-2 block">
                                    <div className="text-[11px] text-slate-400">Destination segment</div>
                                    <select
                                      value={ui.dstSeg}
                                      onChange={(e) => {
                                        const s = Number(e.target.value);
                                        setDstSeg(s);
                                      }}
                                      className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                                    >
                                      {route.points.slice(0, -1).map((_, i) => (
                                        <option key={`dst-seg-${i}`} value={i}>
                                          {segLabel(i)}
                                        </option>
                                      ))}
                                    </select>

                                    {/* DEST point */}
                                    <select
                                      value={ui.dstAnchor}
                                      onChange={(e) => setDstAnchor(e.target.value)}
                                      className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                                    >
                                      {(anchorsBySeg[ui.dstSeg] || []).map((a) => (
                                        <option key={a.id} value={a.id}>
                                          {(a.label || "•")} [{linkedPortLabel(a)}]
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                </div>

                                <button
                                  disabled={!canAdd}
                                  onClick={addCross}
                                  className="px-2 py-1 text-xs rounded bg-blue-600 enabled:hover:bg-blue-700 disabled:opacity-50"
                                >
                                  Add cross-point
                                </button>

                                {/* Existing mappings */}
                                <div className="mt-2 space-y-1">
                                  {!(route.cross?.length) ? (
                                    <div className="text-slate-500 text-xs">No cross-points yet.</div>
                                  ) : (
                                    route.cross!.map((x, idx) => (
                                      <div key={idx} className="flex items-center gap-2 text-xs bg-slate-800/40 border border-slate-700 rounded px-2 py-1">
                                        <div className="flex-1 truncate">
                                          <span className="text-sky-400 font-mono">{x.fromLabel || x.fromAnchorId}</span>
                                          <span className="text-slate-400 mx-1">→</span>
                                          <span className="text-teal-400 font-mono">{x.toLabel || x.toAnchorId}</span>
                                        </div>
                                        <button
                                          className="text-red-400 hover:text-red-300 text-[11px]"
                                          onClick={() => {
                                            updateRoutes((rs) => rs.map(r =>
                                              r.id === route.id
                                                ? { ...r, cross: (r.cross || []).filter((_, j) => j !== idx) }
                                                : r
                                            ));
                                          }}
                                          title="Remove mapping"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    ))
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </>
          )}
            </>
          )}
            </aside>
            </div>
          </CollapsiblePanel>
        </div>

        <CollapsiblePanel
          side="bottom"
          title="AI Assistant"
          isCollapsed={!aiExpanded}
          onToggle={() => setAiExpanded(!aiExpanded)}
          height="32rem"
        >
          <Chat
            currentUser={user}
            currentProjectId={currentProjectId}
            graph={graph}
            setGraph={setGraph}
          />
        </CollapsiblePanel>
      </div>

      {/* Modals */}
      {addOpen && (
        <AddEquipmentModal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAddSubmit}
        />
      )}

      {dummyDeviceOpen && (
        <DummyDeviceModal
          open={dummyDeviceOpen}
          onClose={() => setDummyDeviceOpen(false)}
          onAddToCanvas={handleDummyDeviceSubmit}
        />
      )}

      {/* NetBox export/import modals - only rendered when NetBox integration is activated */}
      {netboxActivated && (
        <>
          <NetboxExportCanvasModal
            key={exportSessionKey}
            open={isExportOpen}
            onClose={() => setIsExportOpen(false)}
            graph={graph}
          />

          <NetboxImportModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            graph={graph}
            setGraph={setGraph}
            activeCanvasKey={activeCanvasKey}
            onProjectRefresh={refreshProjectFromServer}
          />

          <NetboxExportDeviceModal
            open={exportDeviceOpen}
            onClose={() => setExportDeviceOpen(false)}
            sourceDevice={(function () {
              const id = Array.from(selectedIds)[0];
              return graph.devices.find((d) => d.id === id) || null;
            })()}
          />

          <NetboxExportPortsModal
            open={exportPortsOpen}
            onClose={() => setExportPortsOpen(false)}
            defaultName={(function () {
              const id = Array.from(selectedIds)[0];
              const dev = graph.devices.find((d) => d.id === id);
              return dev?.customName || dev?.name || dev?.id || "";
            })()}
          />
        </>
      )}

      {connectionsModal && (
        <RiverConnectionsModal
          graph={graph}
          vertexId={connectionsModal.vertexId}
          onClose={() => setConnectionsModal(null)}
        />
      )}

      <VertexConnectModal
        open={vertexConnectOpen}
        graph={graph}
        onClose={() => {
          setVertexConnectOpen(false);
          if (mode === "vertexConnect") setMode("selectAll");
        }}
        onCreate={async (payload) => {
          await handleCreateVertexConnections(payload);
          // Modal's handleSubmit calls onClose() after this resolves,
          // so don't close here — let the modal manage its own close.
        }}
      />

      <CrossPointsModal
        open={crossPointsModalOpen}
        graph={graph}
        selectedDeviceId={selectedIds.size === 1 ? Array.from(selectedIds)[0] : null}
        onClose={() => {
          setCrossPointsModalOpen(false);
          if (mode === "crossPoints") setMode("selectAll");
        }}
        onUpdateDevice={handleUpdateDevice}
      />

      <NetworkConfigModal
        open={networkConfigModalOpen}
        onClose={() => {
          setNetworkConfigModalOpen(false);
          if (mode === "networkConfig") setMode("selectAll");
        }}
        devices={graph.devices}
        projectId={currentProjectId}
      />

      {/* NetBox registry modals - only rendered when NetBox integration is activated */}
      {netboxActivated && (
        <>
          <RegistrySiteModal
            open={registrySiteOpen}
            onClose={() => setRegistrySiteOpen(false)}
            onCreated={() => {
              refreshNbSites(true);
            }}
          />

          <RegistryLocationModal
            open={registryLocationOpen}
            onClose={() => setRegistryLocationOpen(false)}
            onCreated={() => {
              refreshNbSites(true);
            }}
          />

          <RegistryRackModal
            open={registryRackOpen}
            onClose={() => setRegistryRackOpen(false)}
            defaultSiteSlug={netboxSelection.siteSlug ?? undefined}
            defaultLocationId={netboxSelection.locationId ?? undefined}
            onCreated={(rack, selection) => {
              refreshNbSites(true);
              const rackSiteSlug =
                selection?.siteSlug ||
                (rack as any)?.site?.slug ||
                (rack as any)?.site?.name ||
                (rack as any)?.site ||
                null;
              if (rackSiteSlug) {
                void refreshNbRacks(String(rackSiteSlug));
              }
              updateNetboxSelection({
                siteSlug: rackSiteSlug ?? null,
                locationId:
                  selection?.locationId != null
                    ? String(selection.locationId)
                    : netboxSelection.locationId,
              });
            }}
          />
        </>
      )}

      {bulkAssignOpen && (
        <BulkAssignSiteLocationModal
          open={bulkAssignOpen}
          onClose={() => setBulkAssignOpen(false)}
          onApply={(p) => {
            // write the same fields onto all selected devices
            serverAwareUpdateGraph((g) => {
              const devices = g.devices.map((d) => {
                if (!selectedIds.has(d.id)) return d;
                const patch: any = {};
                if (p.mode === "site-custom") {
                  patch.siteMode = "custom";
                  patch.customSiteName = p.customSiteName || "";
                  patch.siteSlug = "";
                } else {
                  patch.siteMode = "select";
                  patch.siteSlug = p.siteSlug || "";
                  patch.customSiteName = "";
                }

                // location
                if (p.locationMode === "location-none") {
                  patch.locationMode = undefined;
                  patch.locationSlug = "";
                  patch.customLocationName = "";
                } else if (p.locationMode === "location-select") {
                  patch.locationMode = "select";
                  patch.locationSlug = p.locationSlug || "";
                  patch.customLocationName = "";
                } else {
                  patch.locationMode = "custom";
                  patch.customLocationName = p.customLocationName || "";
                  patch.locationSlug = "";
                }

                return { ...(d as any), ...patch };
              });
              return { ...g, devices };
            });
          }}
        />
      )}

      {netboxActivated && (
        <>
          <RegistryManufacturerModal
            open={registryMfgOpen}
            onClose={() => setRegistryMfgOpen(false)}
            onCreated={() => {
              refreshNbManufacturers(true);
            }}
          />

          <DeviceTypeManagerModal
            open={registryTypeManagerOpen}
            onClose={() => setRegistryTypeManagerOpen(false)}
            onRefreshTypes={(list) => {
              setDeviceTypeExtras(loadDeviceTypeExtrasMap(currentProjectId));
              setNbTypes(list as NetboxDeviceType[]);
              setNbTypesList(list as NetboxDeviceType[]);
            }}
          />

          <RegistryDeviceTypeModal
            open={registryTypeOpen}
            onClose={() => setRegistryTypeOpen(false)}
            onCreated={() => {
              refreshNbManufacturers(true);
              refreshNbTypes(true);
            }}
          />

          <RegistryRoleModal
            open={registryRoleOpen}
            onClose={() => setRegistryRoleOpen(false)}
            onCreated={() => {
              refreshNbRoles(true);
            }}
          />

          <CreateDeviceModal
            open={registryDeviceOpen}
            onClose={() => setRegistryDeviceOpen(false)}
            projectId={currentProjectId}
            onProjectRefresh={refreshProjectFromServer}
          />

          <BayManagerModal
            isOpen={bayManagerOpen}
            onClose={() => setBayManagerOpen(false)}
            onProjectRefresh={refreshProjectFromServer}
          />
        </>
      )}

      <NBPortModal
        open={portModalOpen}
        onClose={() => setPortModalOpen(false)}
        kind={portKind}
        onCreate={addNBPort}
        choices={nbChoices}
        rearOptions={(() => {
          const id = Array.from(selectedIds)[0];
          const dev = graph.devices.find((d) => d.id === id) as any;
          const arr = dev?.__nb_rear_ports as RearPortInput[] | undefined;
          return (arr || []).map((r, i) => ({
            id: i + 1,
            name: r.name,
            positions: r.positions || 1,
          }));
        })()}
      />

      <BulkPortModal
        open={bulkPortModalOpen}
        onClose={() => setBulkPortModalOpen(false)}
        onSubmit={handleBulkPortSubmit}
        choices={nbChoices}
      />

      <HelpModal
        open={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
      />

      <PortCableBibleModal
        open={bibleModalOpen}
        onClose={() => setBibleModalOpen(false)}
      />

      <ExportCanvasPdfModal
        open={exportPdfOpen}
        onClose={() => setExportPdfOpen(false)}
        graph={graph}
        drawings={drawings}
        routes={routes}
        routeStyle={routeStyle}
        projectName={projectName || ""}
        canvasName={activeLayer || "master"}
        activeLayer={activeLayer}
        userName={user?.id || ""}
      />

    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => loadAuthUser());
  const initialProjectId = useMemo(() => loadLastProject(), []);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(
    () => initialProjectId ?? getSessionProjectId(),
  );

  return (
    <NetboxRegistryProvider projectId={currentProjectId}>
      <LeonardoApp
        user={user}
        setUser={setUser}
        initialProjectId={initialProjectId}
        currentProjectId={currentProjectId}
        setCurrentProjectId={setCurrentProjectId}
      />
    </NetboxRegistryProvider>
  );
}
