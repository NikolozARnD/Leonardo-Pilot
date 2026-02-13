/**
 * WebSocket Client for Real-Time Collaboration (Phase 3)
 *
 * This module provides:
 * 1. WebSocket connection management per project
 * 2. Automatic reconnection with exponential backoff
 * 3. Message handling and subscription system
 * 4. Cursor position broadcasting (throttled)
 * 5. Heartbeat/ping for connection health
 *
 * Usage:
 *   wsClient.connect(projectId, userId);
 *   const unsubscribe = wsClient.subscribe((message) => { ... });
 *   wsClient.sendCursor({ x: 100, y: 200 });
 *   wsClient.disconnect();
 */

import { API_ROOT } from "../components/lib/auth";
import type { Operation } from "./operations";
import { optimizeMessage, MessageBatcher, computeBandwidthSavings } from "./wsMessageOptimizer";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RemoteOperation = Operation & {
  serverSeq: number;
  userId: string;
  timestamp: string;
};

export type WebSocketMessage =
  | { type: "connected"; projectId: string; userId: string; connectedUsers: string[]; timestamp: string }
  | { type: "operation"; operation: RemoteOperation; newVersion: number }
  | { type: "state_sync"; state: any; newVersion: number; userId: string; timestamp: string }
  | { type: "user_joined"; userId: string; timestamp: string }
  | { type: "user_left"; userId: string; timestamp: string }
  | {
      type: "cursor";
      userId: string;
      position: { x: number; y: number };
      timestamp: string;
    }
  | { type: "pong"; timestamp: string }
  | { type: "error"; code: number; message: string; timestamp: string }
  | { type: "command_result"; commandId: string; status: string; action?: string; reason?: string; version?: number; timestamp: string }
  | { type: "server_state_update"; action: string; payload: any; userId: string; version: number; timestamp: string }
  | { type: "server_state_push"; state: any; version: number; triggeredBy: string; action: string; timestamp: string }
  | { type: "server_state_push_ack"; version: number; action: string; timestamp: string };

export type MessageHandler = (message: WebSocketMessage) => void;

export type WebSocketClientConfig = {
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  pingIntervalMs?: number;
  cursorThrottleMs?: number;
};

export type ConnectionStatus = "connected" | "connecting" | "disconnected" | "reconnecting";

export type ConnectionStatusHandler = (status: ConnectionStatus) => void;

// ---------------------------------------------------------------------------
// WebSocket Client Class
// ---------------------------------------------------------------------------

class WebSocketClient {
  private ws: WebSocket | null = null;
  private projectId: string | null = null;
  private userId: string | null = null;
  private handlers: Set<MessageHandler> = new Set();
  private statusHandlers: Set<ConnectionStatusHandler> = new Set();
  private reconnectAttempts = 0;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private pingInterval: ReturnType<typeof setTimeout> | null = null;
  private isManualDisconnect = false;
  private lastCursorSent = 0;
  private cursorBatcher: MessageBatcher<{ x: number; y: number }>;
  private _connectionStatus: ConnectionStatus = "disconnected";
  // Per-target throttle for high-frequency transient operations (device.move etc.)
  private lastOpSentByTarget: Map<string, number> = new Map();
  // Circuit breaker: track recent connection timestamps to detect rapid reconnection loops
  private recentConnectTimestamps: number[] = [];
  private static readonly CIRCUIT_BREAKER_WINDOW_MS = 30_000; // 30 second window
  private static readonly CIRCUIT_BREAKER_MAX_CONNECTS = 8; // max connections in window
  private static readonly CIRCUIT_BREAKER_COOLDOWN_MS = 60_000; // 1 minute cooldown
  private circuitBreakerUntil = 0; // timestamp until which new connections are blocked

  // Configuration
  private config: Required<WebSocketClientConfig> = {
    maxReconnectAttempts: 10,
    reconnectBaseDelayMs: 1000,
    reconnectMaxDelayMs: 30000,
    pingIntervalMs: 30000,
    cursorThrottleMs: 100, // Max 10 cursor updates per second (100ms debounce)
  };

  constructor() {
    // Initialize cursor batcher with 100ms debounce for non-critical updates
    this.cursorBatcher = new MessageBatcher({
      debounceMs: 100,
      maxBatchSize: 1, // Send immediately after debounce (only latest position matters)
      onFlush: (batch) => {
        // Only send the most recent cursor position (last in batch)
        if (batch.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
          const latestPosition = batch[batch.length - 1] as { x: number; y: number };
          const message = optimizeMessage({
            type: "cursor",
            position: latestPosition,
          });
          this.ws.send(JSON.stringify(message));
        }
      },
    });
  }

  /**
   * Configure the WebSocket client.
   */
  configure(config: WebSocketClientConfig): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Connect to a project's WebSocket endpoint.
   */
  connect(projectId: string, userId: string): void {
    // If already connected or connecting to the same project, do nothing
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) &&
      this.projectId === projectId &&
      this.userId === userId
    ) {
      console.debug("[WebSocket] Already connected/connecting to project", projectId);
      return;
    }

    // Cancel any pending reconnection – the explicit connect() call takes over
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    // If connected to a different project, disconnect first
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.disconnect();
    }

    this.projectId = projectId;
    this.userId = userId;
    this.isManualDisconnect = false;

    this.doConnect();
  }

  private doConnect(): void {
    if (!this.projectId || !this.userId) {
      console.warn("[WebSocket] Cannot connect: missing projectId or userId");
      return;
    }

    // Circuit breaker: prevent rapid reconnection loops (e.g. after sleep/wake)
    const now = Date.now();
    if (now < this.circuitBreakerUntil) {
      console.warn(
        `[WebSocket] Circuit breaker active - cooling down for ${Math.round((this.circuitBreakerUntil - now) / 1000)}s`
      );
      this.setConnectionStatus("disconnected");
      return;
    }

    // Track connection frequency
    this.recentConnectTimestamps.push(now);
    this.recentConnectTimestamps = this.recentConnectTimestamps.filter(
      (t) => now - t < WebSocketClient.CIRCUIT_BREAKER_WINDOW_MS
    );
    if (this.recentConnectTimestamps.length > WebSocketClient.CIRCUIT_BREAKER_MAX_CONNECTS) {
      console.error(
        `[WebSocket] Too many connections (${this.recentConnectTimestamps.length}) in ${WebSocketClient.CIRCUIT_BREAKER_WINDOW_MS / 1000}s window - activating circuit breaker`
      );
      this.circuitBreakerUntil = now + WebSocketClient.CIRCUIT_BREAKER_COOLDOWN_MS;
      this.recentConnectTimestamps = [];
      this.setConnectionStatus("disconnected");
      return;
    }

    // Clean up the previous WebSocket if it still exists.
    // Detach event handlers to prevent its onclose from triggering another reconnect.
    if (this.ws) {
      const oldWs = this.ws;
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onerror = null;
      oldWs.onclose = null;
      this.ws = null;
      try {
        if (oldWs.readyState === WebSocket.OPEN || oldWs.readyState === WebSocket.CONNECTING) {
          oldWs.close(1000, "Superseded by new connection");
        }
      } catch {
        // Already closed / broken – ignore
      }
    }

    // Set status to connecting (or reconnecting if we have attempts)
    this.setConnectionStatus(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");

    // Convert HTTP(S) URL to WS(S) URL
    const wsUrl = API_ROOT.replace(/^http/, "ws");
    const url = `${wsUrl}/projects/${this.projectId}/ws?user_id=${encodeURIComponent(this.userId)}`;

    console.debug("[WebSocket] Connecting to", url);

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (error) {
      console.error("[WebSocket] Failed to create WebSocket:", error);
      this.setConnectionStatus("disconnected");
      this.scheduleReconnect();
      return;
    }

    this.ws = ws;

    ws.onopen = () => {
      // Guard: if this socket was superseded while connecting, ignore its onopen
      if (this.ws !== ws) return;
      console.log(
        `[WebSocket] Connected to project ${this.projectId} as user ${this.userId}`
      );
      this.reconnectAttempts = 0;
      this.setConnectionStatus("connected");
      this.startPing();
    };

    ws.onmessage = (event) => {
      // Guard: only process messages from the current socket
      if (this.ws !== ws) return;
      try {
        const message: WebSocketMessage = JSON.parse(event.data);
        this.handlers.forEach((handler) => {
          try {
            handler(message);
          } catch (error) {
            console.error("[WebSocket] Handler error:", error);
          }
        });
      } catch (error) {
        console.error("[WebSocket] Failed to parse message:", error);
      }
    };

    ws.onerror = (error) => {
      console.error("[WebSocket] Error:", error);
    };

    ws.onclose = (event) => {
      console.log(
        "[WebSocket] Connection closed:",
        event.code,
        event.reason || "(no reason)"
      );

      // If this is not the current socket (superseded), do nothing
      if (this.ws !== ws) return;

      this.stopPing();

      // Don't reconnect if:
      // 1. This was a manual disconnect
      // 2. The server closed the connection because it was replaced by a newer one
      const replacedByServer = event.reason === "Replaced by new connection";
      if (this.isManualDisconnect || replacedByServer) {
        if (replacedByServer) {
          console.debug("[WebSocket] Closed by server (replaced) - not reconnecting");
        }
        this.setConnectionStatus("disconnected");
      } else {
        this.setConnectionStatus("reconnecting");
        this.scheduleReconnect();
      }
    };
  }

  /**
   * Disconnect from the current project.
   */
  disconnect(): void {
    this.isManualDisconnect = true;

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    this.stopPing();

    // Flush any pending cursor updates before disconnecting
    this.cursorBatcher.flush();
    this.cursorBatcher.clear();

    if (this.ws) {
      try {
        this.ws.close(1000, "Client disconnect");
      } catch (error) {
        console.warn("[WebSocket] Error closing connection:", error);
      }
      this.ws = null;
    }

    this.projectId = null;
    this.userId = null;
    this.reconnectAttempts = 0;
    this.setConnectionStatus("disconnected");

    console.debug("[WebSocket] Disconnected");
  }

  /**
   * Subscribe to WebSocket messages.
   * Returns an unsubscribe function.
   */
  subscribe(handler: MessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  /**
   * Subscribe to connection status changes.
   * Returns an unsubscribe function.
   */
  subscribeStatus(handler: ConnectionStatusHandler): () => void {
    this.statusHandlers.add(handler);
    // Immediately notify of current status
    handler(this._connectionStatus);
    return () => this.statusHandlers.delete(handler);
  }

  /**
   * Get the current connection status.
   */
  get connectionStatus(): ConnectionStatus {
    return this._connectionStatus;
  }

  /**
   * Set connection status and notify handlers.
   */
  private setConnectionStatus(status: ConnectionStatus): void {
    if (this._connectionStatus !== status) {
      this._connectionStatus = status;
      this.statusHandlers.forEach((handler) => {
        try {
          handler(status);
        } catch (error) {
          console.error("[WebSocket] Status handler error:", error);
        }
      });
    }
  }

  /**
   * Send cursor position to other users.
   * Uses 100ms debounced batching to reduce message frequency.
   * Only the latest cursor position is sent after the debounce period.
   */
  sendCursor(position: { x: number; y: number }): void {
    const now = Date.now();
    if (now - this.lastCursorSent < this.config.cursorThrottleMs) {
      return; // Throttled
    }

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.lastCursorSent = now;
      // Queue cursor update with debouncing - only latest position will be sent
      this.cursorBatcher.push(position);
    }
  }

  /**
   * Send a transient operation via WebSocket for immediate real-time updates.
   * These operations are NOT persisted - the auto-save handles persistence.
   * Used when OT queue is disabled to still get instant visual feedback.
   */
  sendTransientOperation(operation: {
    opType: string;
    targetId: string;
    payload: Record<string, any>;
    canvas: string;
  }): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;

    // Throttle high-frequency move operations per target (~60ms = ~16 ops/sec)
    if (operation.opType === "device.move" || operation.opType === "deviceVertex.move") {
      const now = Date.now();
      const key = `${operation.opType}:${operation.targetId}`;
      const last = this.lastOpSentByTarget.get(key) ?? 0;
      if (now - last < 60) return;
      this.lastOpSentByTarget.set(key, now);
    }

    this.ws.send(
      JSON.stringify({
        type: "operation",
        operation,
      })
    );
  }

  /**
   * Immediately flush any pending cursor updates.
   * Call this before disconnecting to ensure final position is sent.
   */
  flushCursor(): void {
    this.cursorBatcher.flush();
  }

  /**
   * Check if currently connected.
   */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Send a raw JSON string via WebSocket.
   * Used by CommandBus for server-authoritative mode commands.
   */
  sendRaw(data: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(data);
    }
  }

  /**
   * Get the current project ID.
   */
  getProjectId(): string | null {
    return this.projectId;
  }

  /**
   * Get connection status for debugging.
   */
  getStatus(): {
    connected: boolean;
    projectId: string | null;
    reconnectAttempts: number;
  } {
    return {
      connected: this.isConnected(),
      projectId: this.projectId,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  // ---------------------------------------------------------------------------
  // Private methods
  // ---------------------------------------------------------------------------

  private startPing(): void {
    this.stopPing();

    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: "ping" }));
      }
    }, this.config.pingIntervalMs);
  }

  private stopPing(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.isManualDisconnect) {
      return;
    }

    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      console.error(
        `[WebSocket] Max reconnect attempts (${this.config.maxReconnectAttempts}) reached. Giving up.`
      );
      // Mark as disconnected when we've given up on reconnecting
      this.setConnectionStatus("disconnected");
      // Notify handlers about connection failure
      this.handlers.forEach((handler) => {
        try {
          handler({
            type: "user_left",
            userId: this.userId || "unknown",
            timestamp: new Date().toISOString(),
          });
        } catch (error) {
          console.error("[WebSocket] Handler error:", error);
        }
      });
      return;
    }

    // Exponential backoff with jitter
    const delay = Math.min(
      this.config.reconnectBaseDelayMs * Math.pow(2, this.reconnectAttempts) +
        Math.random() * 1000,
      this.config.reconnectMaxDelayMs
    );

    this.reconnectAttempts++;

    console.log(
      `[WebSocket] Reconnecting in ${Math.round(delay)}ms (attempt ${this.reconnectAttempts}/${this.config.maxReconnectAttempts})`
    );

    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      this.doConnect();
    }, delay);
  }
}

// ---------------------------------------------------------------------------
// Singleton Instance
// ---------------------------------------------------------------------------

export const wsClient = new WebSocketClient();

// ---------------------------------------------------------------------------
// Helper hook for React components
// ---------------------------------------------------------------------------

/**
 * Apply a remote operation to the local store state.
 * This function is called when receiving an operation via WebSocket.
 *
 * @param operation - The remote operation received from the server
 * @param storeState - The current store state
 * @returns The updated store state
 */
export function applyRemoteOperation(
  operation: RemoteOperation,
  getDevices: () => any[],
  getConnections: () => any[],
  getDeviceVertices: () => any[],
  getRoutes: () => any[],
  updateDevices: (devices: any[]) => void,
  updateConnections: (connections: any[]) => void,
  updateDeviceVertices: (vertices: any[]) => void,
  updateRoutes: (routes: any[]) => void
): void {
  const { opType, targetId, payload } = operation;

  switch (opType) {
    case "device.move": {
      const devices = getDevices();
      const updated = devices.map((d) =>
        d.id === targetId
          ? { ...d, x: payload.newPos.x, y: payload.newPos.y }
          : d
      );
      updateDevices(updated);
      break;
    }

    case "device.add": {
      const devices = getDevices();
      if (!devices.find((d) => d.id === targetId)) {
        updateDevices([...devices, payload.device]);
      }
      break;
    }

    case "device.delete": {
      const devices = getDevices();
      const connections = getConnections();
      updateDevices(devices.filter((d) => d.id !== targetId));
      // Also remove connections to/from this device
      updateConnections(
        connections.filter(
          (c) =>
            c.from?.deviceId !== targetId && c.to?.deviceId !== targetId
        )
      );
      break;
    }

    case "device.update": {
      const devices = getDevices();
      const updated = devices.map((d) =>
        d.id === targetId ? { ...d, ...payload.updates } : d
      );
      updateDevices(updated);
      break;
    }

    case "connection.add": {
      const connections = getConnections();
      if (!connections.find((c) => c.id === targetId)) {
        updateConnections([...connections, payload.connection]);
      }
      break;
    }

    case "connection.delete": {
      const connections = getConnections();
      updateConnections(connections.filter((c) => c.id !== targetId));
      break;
    }

    case "connection.update": {
      const connections = getConnections();
      const updated = connections.map((c) =>
        c.id === targetId ? { ...c, ...payload.updates } : c
      );
      updateConnections(updated);
      break;
    }

    case "deviceVertex.add": {
      const vertices = getDeviceVertices();
      if (!vertices.find((v) => v.id === targetId)) {
        updateDeviceVertices([...vertices, payload.vertex]);
      }
      break;
    }

    case "deviceVertex.move": {
      const vertices = getDeviceVertices();
      const updated = vertices.map((v) =>
        v.id === targetId
          ? { ...v, x: payload.newPos.x, y: payload.newPos.y }
          : v
      );
      updateDeviceVertices(updated);
      break;
    }

    case "deviceVertex.delete": {
      const vertices = getDeviceVertices();
      updateDeviceVertices(vertices.filter((v) => v.id !== targetId));
      break;
    }

    case "route.add": {
      const routes = getRoutes();
      if (!routes.find((r) => r.id === targetId)) {
        updateRoutes([...routes, payload.route]);
      }
      break;
    }

    case "route.delete": {
      const routes = getRoutes();
      updateRoutes(routes.filter((r) => r.id !== targetId));
      break;
    }

    default:
      console.warn(`[WebSocket] Unknown operation type: ${opType}`);
  }
}
