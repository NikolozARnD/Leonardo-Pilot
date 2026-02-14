import { useCallback } from "react";
import type { GraphState, Device, DeviceVertex } from "../lib/editor";
import {
  serverMoveDevice,
  serverAddDevice,
  serverDeleteDevices,
  serverUpdateDevice,
  serverDeleteConnection,
  serverAddConnection,
  serverAddVertex,
  serverDeleteVertex,
  serverMoveVertex,
  serverScheduleBatchMove,
  isBatchMoveActive,
} from "../lib/serverModeAdapter";

/**
 * Shallow-compare two device objects ignoring position fields (x, y).
 * Returns true if any non-position property differs.
 */
function devicePropsChanged(prev: Device, next: Device): boolean {
  // Check size
  if ((prev as any).w !== (next as any).w) return true;
  if ((prev as any).h !== (next as any).h) return true;
  // Check name/label
  if (prev.name !== next.name) return true;
  if ((prev as any).label !== (next as any).label) return true;
  // Check ports (compare by serialized form for simplicity)
  const prevPorts = JSON.stringify(prev.ports ?? []);
  const nextPorts = JSON.stringify(next.ports ?? []);
  if (prevPorts !== nextPorts) return true;
  // Check other common properties
  if ((prev as any).type !== (next as any).type) return true;
  if ((prev as any).color !== (next as any).color) return true;
  if ((prev as any).role !== (next as any).role) return true;
  if ((prev as any).rotation !== (next as any).rotation) return true;
  if ((prev as any).locked !== (next as any).locked) return true;
  if ((prev as any).visible !== (next as any).visible) return true;
  if ((prev as any).crossPoints?.length !== (next as any).crossPoints?.length) return true;
  if (JSON.stringify((prev as any).crossPoints) !== JSON.stringify((next as any).crossPoints)) return true;
  // Check SoT-DB metadata, source, and identity fields so server stays in sync
  if ((prev as any).customName !== (next as any).customName) return true;
  if ((prev as any).source !== (next as any).source) return true;
  if ((prev as any).sotDbDeviceId !== (next as any).sotDbDeviceId) return true;
  if (JSON.stringify((prev as any).sotDbMeta) !== JSON.stringify((next as any).sotDbMeta)) return true;
  if ((prev as any).model !== (next as any).model) return true;
  if ((prev as any).manufacturer !== (next as any).manufacturer) return true;
  if ((prev as any).uHeight !== (next as any).uHeight) return true;
  return false;
}

/**
 * Build an updates object with all device properties (excluding position).
 * This is sent to the server via DEVICE_UPDATE to keep the server in sync.
 */
function buildDeviceUpdates(device: Device): Record<string, any> {
  const { x, y, id, ...rest } = device as any;
  return rest;
}

/**
 * Returns a wrapped updateGraph that:
 * - In studio mode: calls the original updateGraph directly (no change)
 * - In server mode: applies optimistic local update AND sends command to server
 *
 * The hook detects what changed by comparing before/after states and sends
 * the appropriate commands. This avoids modifying Canvas.tsx or any other
 * component — they all flow through updateGraph.
 */
export function useServerModeGraph(
  isServerMode: boolean,
  originalUpdateGraph: (
    update: GraphState | ((prev: GraphState) => GraphState),
    opts?: { skipHistory?: boolean; markDirty?: boolean }
  ) => void,
  getCurrentGraph: () => GraphState,
  activeCanvasKey: string,
  getMultiCanvasState?: () => any
) {
  const wrappedUpdateGraph = useCallback(
    (
      update: GraphState | ((prev: GraphState) => GraphState),
      opts?: { skipHistory?: boolean; markDirty?: boolean }
    ) => {
      if (!isServerMode) {
        // Studio mode: pass through unchanged
        originalUpdateGraph(update, opts);
        return;
      }

      // Server mode: apply optimistic update locally, then detect changes
      // and send commands to server
      const prevGraph = getCurrentGraph();
      const prevDevices = prevGraph.devices || [];
      const prevConnections = prevGraph.connections || [];
      const prevVertices: DeviceVertex[] = prevGraph.deviceVertices ?? [];

      // Build set of previous device IDs and positions
      const prevIds = new Set(prevDevices.map((d: Device) => d.id));
      const prevConnIds = new Set(prevConnections.map((c) => c.id));
      const prevVertexIds = new Set(prevVertices.map((v) => v.id));

      // Apply optimistic local update (so UI feels instant)
      originalUpdateGraph(update, opts);

      // Compute the resulting state to detect what changed
      const nextGraph = typeof update === "function" ? update(prevGraph) : update;
      const nextDevices = nextGraph.devices || [];
      const nextConnections = nextGraph.connections || [];
      const nextVertices: DeviceVertex[] = nextGraph.deviceVertices ?? [];
      const nextIds = new Set(nextDevices.map((d: Device) => d.id));
      const nextConnIds = new Set(nextConnections.map((c) => c.id));
      const nextVertexIds = new Set(nextVertices.map((v) => v.id));

      // Detect ADDED devices
      const addedDevices = nextDevices.filter((d: Device) => !prevIds.has(d.id));
      for (const device of addedDevices) {
        serverAddDevice(device as Record<string, any>, activeCanvasKey);
      }

      // Detect DELETED devices
      const deletedIds = [...prevIds].filter((id) => !nextIds.has(id));
      if (deletedIds.length > 0) {
        serverDeleteDevices(deletedIds);
      }

      // Detect MOVED and UPDATED devices
      const movedDevices: { id: string; x: number; y: number }[] = [];
      for (const nextDev of nextDevices) {
        if (!prevIds.has(nextDev.id)) continue; // Already handled as add
        const prevDev = prevDevices.find((d: Device) => d.id === nextDev.id);
        if (!prevDev) continue;

        const prevX = prevDev.x ?? 0;
        const prevY = prevDev.y ?? 0;
        const nextX = nextDev.x ?? 0;
        const nextY = nextDev.y ?? 0;

        // Collect moved devices for potential batching
        if (Math.abs(prevX - nextX) > 0.5 || Math.abs(prevY - nextY) > 0.5) {
          movedDevices.push({ id: nextDev.id, x: nextX, y: nextY });
        }

        // Send update if any non-position property changed (size, ports, name, etc.)
        if (devicePropsChanged(prevDev, nextDev)) {
          serverUpdateDevice(nextDev.id, buildDeviceUpdates(nextDev));
        }
      }

      // Detect ADDED connections
      const addedConns = nextConnections.filter((c) => !prevConnIds.has(c.id));
      for (const conn of addedConns) {
        serverAddConnection(conn as Record<string, any>);
      }

      // Detect DELETED connections — skip connections whose endpoints are
      // deleted devices, since DEVICE_DELETE on the server already cascades
      // and removes those connections automatically.
      const deletedDeviceIdSet = new Set(deletedIds);
      const deletedConnIds = [...prevConnIds].filter((id) => {
        if (nextConnIds.has(id)) return false;
        const conn = prevConnections.find((c) => c.id === id);
        if (conn && (deletedDeviceIdSet.has(conn.from?.deviceId) || deletedDeviceIdSet.has(conn.to?.deviceId))) {
          return false; // cascade-deleted by DEVICE_DELETE on server
        }
        return true;
      });
      for (const connId of deletedConnIds) {
        const prevConn = prevConnections.find((c) => c.id === connId);
        serverDeleteConnection(
          connId,
          prevConn?.from?.deviceId,
          prevConn?.from?.portId ?? undefined,
          prevConn?.to?.deviceId,
          prevConn?.to?.portId ?? undefined
        );
      }

      // Detect ADDED vertices
      const addedVertices = nextVertices.filter((v) => !prevVertexIds.has(v.id));
      for (const vertex of addedVertices) {
        serverAddVertex(vertex as Record<string, any>);
      }

      // Detect DELETED vertices — skip vertices owned by deleted devices,
      // since DEVICE_DELETE on the server already cascades and removes them.
      const deletedVertexIds = [...prevVertexIds].filter((id) => {
        if (nextVertexIds.has(id)) return false;
        const vertex = prevVertices.find((v) => v.id === id);
        if (vertex && deletedDeviceIdSet.has((vertex as any).deviceId)) {
          return false; // cascade-deleted by DEVICE_DELETE on server
        }
        return true;
      });
      for (const vertexId of deletedVertexIds) {
        serverDeleteVertex(vertexId);
      }

      // Detect MOVED vertices (position changed for existing vertex)
      const movedVertices: { id: string; x: number; yTop: number; yBottom: number }[] = [];
      for (const nextV of nextVertices) {
        if (!prevVertexIds.has(nextV.id)) continue;
        const prevV = prevVertices.find((v) => v.id === nextV.id);
        if (!prevV) continue;
        const xChanged = Math.abs((prevV.x ?? 0) - (nextV.x ?? 0)) > 0.5;
        const yTopChanged = Math.abs((prevV.yTop ?? 0) - (nextV.yTop ?? 0)) > 0.5;
        const yBottomChanged = Math.abs((prevV.yBottom ?? 0) - (nextV.yBottom ?? 0)) > 0.5;
        if (xChanged || yTopChanged || yBottomChanged) {
          movedVertices.push({
            id: nextV.id,
            x: nextV.x ?? 0,
            yTop: nextV.yTop ?? 0,
            yBottom: nextV.yBottom ?? 0,
          });
        }
      }

      // Flush move commands: batch multi-entity moves into a single
      // GRAPH_REPLACE to avoid intermediate-state flickering on other
      // clients; single-entity moves use individual commands.
      // Also stay in batch mode if already active (catches grid-snap
      // "leak" frames where only 1 entity snaps in a given frame).
      const totalMoved = movedDevices.length + movedVertices.length;
      if ((totalMoved > 1 || (totalMoved > 0 && isBatchMoveActive())) && getMultiCanvasState) {
        // Multi-entity move → debounced GRAPH_REPLACE (single broadcast)
        serverScheduleBatchMove(() => {
          const graphs = getMultiCanvasState();
          const currentGraph = getCurrentGraph();
          return {
            devices: currentGraph.devices,
            connections: currentGraph.connections,
            graphsByCanvas: graphs,
          };
        });
      } else {
        // Single entity → individual commands (current behavior)
        for (const dev of movedDevices) {
          serverMoveDevice(dev.id, { x: dev.x, y: dev.y });
        }
        for (const v of movedVertices) {
          serverMoveVertex(v.id, { x: v.x, yTop: v.yTop, yBottom: v.yBottom });
        }
      }
    },
    [isServerMode, originalUpdateGraph, getCurrentGraph, activeCanvasKey, getMultiCanvasState]
  );

  return wrappedUpdateGraph;
}
