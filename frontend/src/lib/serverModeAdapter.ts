import { commandBus } from "./commandBus";
import {
  DEVICE_ADD, DEVICE_MOVE, DEVICE_DELETE, DEVICE_UPDATE,
  CONNECTION_ADD, CONNECTION_DELETE,
  VERTEX_ADD, VERTEX_DELETE, VERTEX_MOVE,
  GRAPH_REPLACE,
  RACK_UPDATE, DRAWINGS_UPDATE,
} from "./modeConstants";

/**
 * Server Mode Adapter
 *
 * Translates frontend graph mutations into CommandBus commands.
 * Each method fires-and-forgets — the server_state_push handler
 * in App.tsx will apply the authoritative result.
 *
 * Error handling: commands that fail are logged. The local optimistic
 * state will be overwritten by the next server_state_push anyway,
 * so failed commands effectively "roll back" automatically.
 */

// Timestamp of the last command actually sent to the server
// (used by App.tsx to suppress snap-back from stale state pushes)
let lastCommandTimestamp = 0;
export function getLastCommandTimestamp(): number { return lastCommandTimestamp; }

// Throttle/debounce maps for batching rapid operations
const moveThrottles = new Map<string, ReturnType<typeof setTimeout>>();
const updateThrottles = new Map<string, ReturnType<typeof setTimeout>>();
const vertexMoveThrottles = new Map<string, ReturnType<typeof setTimeout>>();

// Batch move: when multiple devices/vertices move in the same update,
// collect them and flush as a single GRAPH_REPLACE to avoid intermediate
// state broadcasts that cause flickering on other clients.
let batchMoveTimer: ReturnType<typeof setTimeout> | null = null;
let batchMoveGraphGetter: (() => Record<string, any> | null) | null = null;

// Once a multi-entity drag is detected, ALL subsequent per-frame moves
// (including grid-snap "leak" frames where only 1 entity snaps) should
// funnel into the batch timer instead of creating individual commands.
// The flag auto-clears when the batch timer fires (drag pause / drag end).
let batchModeActive = false;
export function isBatchMoveActive(): boolean { return batchModeActive; }

/**
 * (Re)start the batch debounce timer. When it fires, it sends a single
 * GRAPH_REPLACE with the latest state and clears batch mode.
 */
function resetBatchTimer(): void {
  if (batchMoveTimer) clearTimeout(batchMoveTimer);
  batchMoveTimer = setTimeout(async () => {
    batchMoveTimer = null;
    batchModeActive = false;
    const getter = batchMoveGraphGetter;
    batchMoveGraphGetter = null;
    if (!getter) return;
    const graph = getter();
    if (!graph) return;
    lastCommandTimestamp = Date.now();
    inFlightCommandCount++;
    try {
      await commandBus.sendCommand(GRAPH_REPLACE, { graph });
    } catch (e) {
      console.warn("[ServerMode] batch GRAPH_REPLACE failed:", e);
    } finally {
      inFlightCommandCount = Math.max(0, inFlightCommandCount - 1);
    }
  }, 150);
}

// Track commands that have been sent but whose server_state_push hasn't
// been received yet.  This closes the gap where debounce timers have fired
// (so hasPendingMoves would return false) but the server push hasn't
// arrived — applying the push in that window causes flickering.
let inFlightCommandCount = 0;
export function markCommandInFlight(): void { inFlightCommandCount++; }
export function markCommandLanded(): void { inFlightCommandCount = Math.max(0, inFlightCommandCount - 1); }
export function hasInFlightCommands(): boolean { return inFlightCommandCount > 0; }

/**
 * Returns true while debounced commands are queued but not yet sent,
 * OR while commands are in-flight (sent but push not yet received).
 * Used by App.tsx to skip server_state_push during active drag operations.
 */
export function hasPendingMoves(): boolean {
  return moveThrottles.size > 0 || updateThrottles.size > 0 || vertexMoveThrottles.size > 0 || inFlightCommandCount > 0 || batchMoveTimer !== null;
}

/**
 * Schedule a debounced GRAPH_REPLACE for multi-entity moves.
 * When multiple devices/vertices move simultaneously (group drag),
 * this sends a single atomic state update instead of individual
 * DEVICE_MOVE/VERTEX_MOVE commands, eliminating intermediate-state
 * flickering on other clients.
 *
 * @param getFullState - callback returning { devices, connections, graphsByCanvas }
 */
export function serverScheduleBatchMove(
  getFullState: () => Record<string, any> | null
): void {
  // Cancel any pending per-entity move timers — the batch replaces them
  for (const t of moveThrottles.values()) clearTimeout(t);
  moveThrottles.clear();
  for (const t of vertexMoveThrottles.values()) clearTimeout(t);
  vertexMoveThrottles.clear();

  batchModeActive = true;
  batchMoveGraphGetter = getFullState;
  resetBatchTimer();
}

export async function serverMoveDevice(
  deviceId: string,
  position: { x: number; y: number }
): Promise<void> {
  // If batch mode is active (multi-entity drag in progress), funnel into
  // the batch timer instead of creating an individual debounce.  This
  // prevents grid-snap "leak" frames from emitting individual DEVICE_MOVE
  // commands that cause flickering on other clients.
  if (batchModeActive && batchMoveGraphGetter) {
    // Just reset the batch timer countdown — the getter already captures
    // the latest state via getCurrentGraph() at call time.
    resetBatchTimer();
    return;
  }

  // Cancel any pending move for this device
  const existing = moveThrottles.get(deviceId);
  if (existing) clearTimeout(existing);

  // Debounce: only send after 150ms of no new moves (drag end)
  const timeout = setTimeout(async () => {
    moveThrottles.delete(deviceId);
    lastCommandTimestamp = Date.now();
    inFlightCommandCount++;
    try {
      await commandBus.sendCommand(DEVICE_MOVE, { deviceId, position });
    } catch (e) {
      console.warn("[ServerMode] DEVICE_MOVE failed:", e);
    } finally {
      inFlightCommandCount = Math.max(0, inFlightCommandCount - 1);
    }
  }, 150);

  moveThrottles.set(deviceId, timeout);
}

export async function serverAddDevice(
  device: Record<string, any>,
  canvasId?: string
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(DEVICE_ADD, { device, canvasId: canvasId ?? "master" });
  } catch (e) {
    console.warn("[ServerMode] DEVICE_ADD failed:", e);
  }
}

export async function serverDeleteDevices(
  deviceIds: string[]
): Promise<void> {
  lastCommandTimestamp = Date.now();
  // Send individual delete commands for each device
  // (CommandRouter handles one device at a time)
  for (const deviceId of deviceIds) {
    try {
      await commandBus.sendCommand(DEVICE_DELETE, { deviceId });
    } catch (e) {
      console.warn("[ServerMode] DEVICE_DELETE failed for", deviceId, e);
    }
  }
}

export function serverUpdateDevice(
  deviceId: string,
  updates: Record<string, any>
): void {
  // Cancel any pending update for this device
  const existing = updateThrottles.get(deviceId);
  if (existing) clearTimeout(existing);

  // Debounce: only send after 150ms of no new updates (e.g. resize drag end)
  const timeout = setTimeout(async () => {
    updateThrottles.delete(deviceId);
    lastCommandTimestamp = Date.now();
    inFlightCommandCount++;
    try {
      await commandBus.sendCommand(DEVICE_UPDATE, { deviceId, updates });
    } catch (e) {
      console.warn("[ServerMode] DEVICE_UPDATE failed:", e);
    } finally {
      inFlightCommandCount = Math.max(0, inFlightCommandCount - 1);
    }
  }, 150);

  updateThrottles.set(deviceId, timeout);
}

export function serverAddVertex(
  vertex: Record<string, any>
): void {
  lastCommandTimestamp = Date.now();
  commandBus.sendCommand(VERTEX_ADD, { vertex }).catch((e) => {
    console.warn("[ServerMode] VERTEX_ADD failed:", e);
  });
}

export function serverDeleteVertex(
  vertexId: string
): void {
  lastCommandTimestamp = Date.now();
  commandBus.sendCommand(VERTEX_DELETE, { vertexId }).catch((e) => {
    console.warn("[ServerMode] VERTEX_DELETE failed:", e);
  });
}

export function serverMoveVertex(
  vertexId: string,
  position: { x: number; yTop: number; yBottom: number }
): void {
  // If batch mode is active, funnel into the batch timer (same as serverMoveDevice).
  if (batchModeActive && batchMoveGraphGetter) {
    resetBatchTimer();
    return;
  }

  const existing = vertexMoveThrottles.get(vertexId);
  if (existing) clearTimeout(existing);

  const timeout = setTimeout(async () => {
    vertexMoveThrottles.delete(vertexId);
    lastCommandTimestamp = Date.now();
    inFlightCommandCount++;
    try {
      await commandBus.sendCommand(VERTEX_MOVE, { vertexId, position });
    } catch (e) {
      console.warn("[ServerMode] VERTEX_MOVE failed:", e);
    } finally {
      inFlightCommandCount = Math.max(0, inFlightCommandCount - 1);
    }
  }, 150);

  vertexMoveThrottles.set(vertexId, timeout);
}

export async function serverAddConnection(
  connection: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(CONNECTION_ADD, { connection });
  } catch (e) {
    console.warn("[ServerMode] CONNECTION_ADD failed:", e);
  }
}

export async function serverDeleteConnection(
  connectionId: string,
  fromDevice?: string,
  fromPort?: string,
  toDevice?: string,
  toPort?: string
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(CONNECTION_DELETE, {
      connectionId, fromDevice, fromPort, toDevice, toPort,
    });
  } catch (e) {
    console.warn("[ServerMode] CONNECTION_DELETE failed:", e);
  }
}

export async function serverReplaceGraph(
  graph: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(GRAPH_REPLACE, { graph });
  } catch (e) {
    console.warn("[ServerMode] GRAPH_REPLACE failed:", e);
  }
}

export async function serverUpdateRackLayout(
  rackLayout: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(RACK_UPDATE, { rackLayout });
  } catch (e) {
    console.warn("[ServerMode] RACK_UPDATE failed:", e);
  }
}

export async function serverUpdateDrawings(
  drawings: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(DRAWINGS_UPDATE, { drawings });
  } catch (e) {
    console.warn("[ServerMode] DRAWINGS_UPDATE failed:", e);
  }
}
