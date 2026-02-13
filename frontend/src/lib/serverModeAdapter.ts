import { commandBus } from "./commandBus";
import {
  DEVICE_ADD, DEVICE_MOVE, DEVICE_DELETE, DEVICE_UPDATE,
  CONNECTION_ADD, CONNECTION_DELETE,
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

// Throttle map: deviceId -> timeout handle
const moveThrottles = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Returns true while device move commands are queued but not yet sent.
 * Used by App.tsx to skip server_state_push during active drag operations.
 */
export function hasPendingMoves(): boolean { return moveThrottles.size > 0; }

export async function serverMoveDevice(
  deviceId: string,
  position: { x: number; y: number }
): Promise<void> {
  // Cancel any pending move for this device
  const existing = moveThrottles.get(deviceId);
  if (existing) clearTimeout(existing);

  // Debounce: only send after 150ms of no new moves (drag end)
  const timeout = setTimeout(async () => {
    moveThrottles.delete(deviceId);
    lastCommandTimestamp = Date.now();
    try {
      await commandBus.sendCommand(DEVICE_MOVE, { deviceId, position });
    } catch (e) {
      console.warn("[ServerMode] DEVICE_MOVE failed:", e);
    }
  }, 150);

  moveThrottles.set(deviceId, timeout);
}

export async function serverAddDevice(
  device: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(DEVICE_ADD, { device });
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

export async function serverUpdateDevice(
  deviceId: string,
  updates: Record<string, any>
): Promise<void> {
  lastCommandTimestamp = Date.now();
  try {
    await commandBus.sendCommand(DEVICE_UPDATE, { deviceId, updates });
  } catch (e) {
    console.warn("[ServerMode] DEVICE_UPDATE failed:", e);
  }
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
