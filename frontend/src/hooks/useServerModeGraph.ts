import { useCallback } from "react";
import type { GraphState, Device } from "../lib/editor";
import {
  serverMoveDevice,
  serverAddDevice,
  serverDeleteDevices,
  serverDeleteConnection,
  serverAddConnection,
} from "../lib/serverModeAdapter";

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
  getCurrentGraph: () => GraphState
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

      // Build set of previous device IDs and positions
      const prevIds = new Set(prevDevices.map((d: Device) => d.id));
      const prevConnIds = new Set(prevConnections.map((c) => c.id));

      // Apply optimistic local update (so UI feels instant)
      originalUpdateGraph(update, opts);

      // Compute the resulting state to detect what changed
      const nextGraph = typeof update === "function" ? update(prevGraph) : update;
      const nextDevices = nextGraph.devices || [];
      const nextConnections = nextGraph.connections || [];
      const nextIds = new Set(nextDevices.map((d: Device) => d.id));
      const nextConnIds = new Set(nextConnections.map((c) => c.id));

      // Detect ADDED devices
      const addedDevices = nextDevices.filter((d: Device) => !prevIds.has(d.id));
      for (const device of addedDevices) {
        serverAddDevice(device as Record<string, any>);
      }

      // Detect DELETED devices
      const deletedIds = [...prevIds].filter((id) => !nextIds.has(id));
      if (deletedIds.length > 0) {
        serverDeleteDevices(deletedIds);
      }

      // Detect MOVED devices (position changed for existing device)
      for (const nextDev of nextDevices) {
        if (!prevIds.has(nextDev.id)) continue; // Already handled as add
        const prevDev = prevDevices.find((d: Device) => d.id === nextDev.id);
        if (!prevDev) continue;
        const prevX = prevDev.x ?? 0;
        const prevY = prevDev.y ?? 0;
        const nextX = nextDev.x ?? 0;
        const nextY = nextDev.y ?? 0;
        // Only send move if position actually changed (avoid noise from re-renders)
        if (Math.abs(prevX - nextX) > 0.5 || Math.abs(prevY - nextY) > 0.5) {
          serverMoveDevice(nextDev.id, { x: nextX, y: nextY });
        }
      }

      // Detect ADDED connections
      const addedConns = nextConnections.filter((c) => !prevConnIds.has(c.id));
      for (const conn of addedConns) {
        serverAddConnection(conn as Record<string, any>);
      }

      // Detect DELETED connections
      const deletedConnIds = [...prevConnIds].filter((id) => !nextConnIds.has(id));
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
    },
    [isServerMode, originalUpdateGraph, getCurrentGraph]
  );

  return wrappedUpdateGraph;
}
