// frontend/src/lib/operations.ts
/**
 * Operation Queue for Phase 2 OT Collaboration
 *
 * This module provides:
 * 1. Operation capture and queuing
 * 2. Debounced batch submission to server
 * 3. Conflict handling and retry logic
 * 4. Optimistic update support
 *
 * Key insight: Instead of sending full state, clients send discrete operations
 * that can be transformed and merged for conflict-free multi-user editing.
 */

import { API_ROOT, authHeaders } from "../components/lib/auth";
import { safeJsonStringify } from "./assertSerializable";
import { optimizeOperationPayload, computeBandwidthSavings } from "./wsMessageOptimizer";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OperationType =
  | "device.move"
  | "device.add"
  | "device.delete"
  | "device.update"
  | "connection.add"
  | "connection.delete"
  | "connection.update"
  | "deviceVertex.add"
  | "deviceVertex.move"
  | "deviceVertex.delete"
  | "route.add"
  | "route.delete";

export type Operation = {
  opType: OperationType;
  targetId: string;
  payload: Record<string, any>;
  clientSeq: number;
  canvas?: string; // "master", "video", "audio", etc.
  timestamp: number;
};

export type AppliedOperation = {
  clientSeq: number;
  serverSeq: number;
  opType: string;
  targetId: string;
};

export type OperationConflict = {
  clientSeq: number;
  reason: string;
  opType: string;
  targetId: string;
};

export type OperationResult = {
  serverSeq: number;
  appliedOps: AppliedOperation[];
  conflicts: OperationConflict[];
  newVersion: number;
};

export type OperationQueueConfig = {
  debounceMs?: number; // Delay before flushing (default: 150ms for fast sync)
  maxQueueSize?: number; // Max operations before force flush (default: 100)
  retryDelayMs?: number; // Delay before retrying failed flush (default: 2000ms)
  maxRetries?: number; // Max retries before giving up (default: 3)
  moveThrottleMs?: number; // Throttle device moves per target (default: 100ms)
  onConflict?: (conflicts: OperationConflict[]) => void;
  onError?: (error: Error) => void;
  onFlush?: (result: OperationResult) => void;
};

// Operation types that should flush immediately (no debounce)
const IMMEDIATE_FLUSH_OPS: Set<OperationType> = new Set([
  "device.delete",
  "device.add",
  "connection.delete",
  "connection.add",
  "deviceVertex.delete",
  "route.delete",
  "route.add",
]);

// ---------------------------------------------------------------------------
// Operation Queue Class
// ---------------------------------------------------------------------------

class OperationQueue {
  private queue: Operation[] = [];
  private nextSeq = 1;
  private pendingFlush: ReturnType<typeof setTimeout> | null = null;
  private projectId: string | null = null;
  private baseVersion: number = 1;
  private isEnabled = false;
  private isFlushing = false;
  private retryCount = 0;
  // Track last move timestamp per target for throttling
  private lastMoveByTarget: Map<string, number> = new Map();
  // Track pending moves per target for coalescing
  private pendingMoves: Map<string, Operation> = new Map();

  // Configuration - optimized for fast sync (150ms debounce, 100ms move throttle)
  private config: Required<OperationQueueConfig> = {
    debounceMs: 150, // Reduced from 500ms for faster sync
    maxQueueSize: 100,
    retryDelayMs: 2000,
    maxRetries: 3,
    moveThrottleMs: 100, // Throttle moves per target
    onConflict: () => {},
    onError: () => {},
    onFlush: () => {},
  };

  /**
   * Configure the operation queue.
   */
  configure(config: OperationQueueConfig): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Set the current project context.
   * Must be called before pushing operations.
   */
  setProject(projectId: string, version: number): void {
    // If switching projects, flush any pending operations first
    if (this.projectId && this.projectId !== projectId && this.queue.length > 0) {
      this.flush();
    }

    this.projectId = projectId;
    this.baseVersion = version;
    this.isEnabled = true;
    this.retryCount = 0;

    console.debug(
      `[OperationQueue] Set project: ${projectId} at version ${version}`
    );
  }

  /**
   * Update the base version (after receiving server update).
   */
  updateVersion(version: number): void {
    this.baseVersion = version;
  }

  /**
   * Enable or disable the operation queue.
   * When disabled, operations are not queued (fallback to full state sync).
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  /**
   * Check if the operation queue is enabled and ready.
   */
  isReady(): boolean {
    return this.isEnabled && this.projectId !== null;
  }

  /**
   * Push an operation to the queue.
   * Operations are automatically batched and sent to the server.
   *
   * Optimizations for fast sync:
   * - Immediate flush for critical operations (delete, add)
   * - Move coalescing: only sends latest position per target
   * - Throttled move updates (max 10/sec per target)
   */
  push(
    opType: OperationType,
    targetId: string,
    payload: Record<string, any>,
    canvas?: string
  ): void {
    if (!this.isEnabled || !this.projectId) {
      console.debug(
        `[OperationQueue] Not ready, skipping operation: ${opType} on ${targetId}`
      );
      return;
    }

    const now = Date.now();

    // Handle move operations with coalescing and throttling
    if (opType === "device.move" || opType === "deviceVertex.move") {
      const moveKey = `${opType}:${targetId}:${canvas || "master"}`;
      const lastMove = this.lastMoveByTarget.get(moveKey) || 0;

      // Coalesce moves: update pending move with latest position
      const pendingMove = this.pendingMoves.get(moveKey);
      if (pendingMove) {
        // Update the pending move's payload with new position
        pendingMove.payload = payload;
        pendingMove.timestamp = now;

        // Check throttle - if enough time has passed, schedule flush
        if (now - lastMove >= this.config.moveThrottleMs) {
          this.lastMoveByTarget.set(moveKey, now);
          this.scheduleFlush();
        }
        return;
      }

      // Create new pending move
      const op: Operation = {
        opType,
        targetId,
        payload,
        clientSeq: this.nextSeq++,
        canvas,
        timestamp: now,
      };
      this.pendingMoves.set(moveKey, op);
      this.lastMoveByTarget.set(moveKey, now);

      console.debug(
        `[OperationQueue] Pending move: ${opType} on ${targetId}`
      );

      this.scheduleFlush();
      return;
    }

    // Regular operation handling
    const op: Operation = {
      opType,
      targetId,
      payload,
      clientSeq: this.nextSeq++,
      canvas,
      timestamp: now,
    };

    this.queue.push(op);

    console.debug(
      `[OperationQueue] Queued: ${opType} on ${targetId} (seq: ${op.clientSeq}, queue size: ${this.queue.length})`
    );

    // Force flush if queue is too large
    if (this.queue.length >= this.config.maxQueueSize) {
      console.debug(
        `[OperationQueue] Queue full (${this.queue.length}), forcing flush`
      );
      this.flush();
      return;
    }

    // Immediate flush for critical operations (delete, add) - no debounce delay
    if (IMMEDIATE_FLUSH_OPS.has(opType)) {
      console.debug(
        `[OperationQueue] Immediate flush for critical op: ${opType}`
      );
      this.flush();
      return;
    }

    this.scheduleFlush();
  }

  /**
   * Schedule a debounced flush.
   */
  private scheduleFlush(): void {
    if (this.pendingFlush) {
      clearTimeout(this.pendingFlush);
    }

    this.pendingFlush = setTimeout(() => {
      this.flush();
    }, this.config.debounceMs);
  }

  /**
   * Immediately flush all queued operations to the server.
   * Includes both regular queued operations and pending coalesced moves.
   */
  async flush(): Promise<OperationResult | null> {
    if (this.pendingFlush) {
      clearTimeout(this.pendingFlush);
      this.pendingFlush = null;
    }

    // Collect pending moves into the queue before checking if empty
    if (this.pendingMoves.size > 0) {
      for (const op of this.pendingMoves.values()) {
        this.queue.push(op);
      }
      this.pendingMoves.clear();
    }

    if (this.queue.length === 0) {
      return null;
    }

    if (!this.projectId) {
      console.warn("[OperationQueue] Cannot flush: no project set");
      return null;
    }

    if (this.isFlushing) {
      console.debug("[OperationQueue] Already flushing, will retry");
      this.scheduleFlush();
      return null;
    }

    this.isFlushing = true;

    // Take current queue and clear it
    const batch = [...this.queue];
    this.queue = [];

    try {
      const result = await this.sendBatch(batch);

      // Update base version from server response
      if (result.newVersion > this.baseVersion) {
        this.baseVersion = result.newVersion;
      }

      // Handle conflicts
      if (result.conflicts.length > 0) {
        console.warn(
          `[OperationQueue] ${result.conflicts.length} conflicts:`,
          result.conflicts
        );
        this.config.onConflict(result.conflicts);
      }

      // Reset retry count on success
      this.retryCount = 0;

      this.config.onFlush(result);

      console.debug(
        `[OperationQueue] Flushed ${batch.length} operations: ${result.appliedOps.length} applied, ${result.conflicts.length} conflicts`
      );

      return result;
    } catch (error) {
      console.error("[OperationQueue] Flush failed:", error);

      // Re-queue failed operations at the front
      this.queue.unshift(...batch);

      this.retryCount++;

      if (this.retryCount <= this.config.maxRetries) {
        console.debug(
          `[OperationQueue] Will retry in ${this.config.retryDelayMs}ms (attempt ${this.retryCount}/${this.config.maxRetries})`
        );
        setTimeout(() => this.flush(), this.config.retryDelayMs);
      } else {
        console.error(
          `[OperationQueue] Max retries (${this.config.maxRetries}) exceeded`
        );
        this.config.onError(
          error instanceof Error ? error : new Error(String(error))
        );
      }

      return null;
    } finally {
      this.isFlushing = false;
    }
  }

  /**
   * Send a batch of operations to the server.
   * Optimizes payloads by stripping null/undefined values to reduce bandwidth.
   */
  private async sendBatch(batch: Operation[]): Promise<OperationResult> {
    const url = `${API_ROOT}/projects/${this.projectId}/operations`;

    // Optimize each operation's payload to strip null/undefined values
    const optimizedOperations = batch.map((op) => {
      const optimizedPayload = optimizeOperationPayload(op.payload);
      return {
        opType: op.opType,
        targetId: op.targetId,
        payload: optimizedPayload,
        clientSeq: op.clientSeq,
        // Only include canvas if defined (not null/undefined)
        ...(op.canvas !== undefined && op.canvas !== null ? { canvas: op.canvas } : {}),
        timestamp: new Date(op.timestamp).toISOString(),
      };
    });

    const body = {
      operations: optimizedOperations,
      baseVersion: this.baseVersion,
    };

    // Log bandwidth savings in development mode
    if (process.env.NODE_ENV !== "production") {
      const originalBody = {
        operations: batch.map((op) => ({
          opType: op.opType,
          targetId: op.targetId,
          payload: op.payload,
          clientSeq: op.clientSeq,
          canvas: op.canvas,
          timestamp: new Date(op.timestamp).toISOString(),
        })),
        baseVersion: this.baseVersion,
      };
      const savings = computeBandwidthSavings(originalBody, body);
      if (savings.savedBytes > 0) {
        console.debug(
          `[OperationQueue] Bandwidth saved: ${savings.savedBytes} bytes (${savings.savingsPercent}%)`
        );
      }
    }

    const res = await fetch(url, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: safeJsonStringify(body, "operations.sendBatch"),
    });

    if (!res.ok) {
      const details = await res.text().catch(() => "");
      let detail = details;
      try { const j = JSON.parse(details); if (j && typeof j.detail === "string") detail = j.detail; } catch {}
      throw new Error(detail || `Operation flush failed (${res.status})`);
    }

    return res.json();
  }

  /**
   * Clear all queued operations without sending.
   */
  clear(): void {
    if (this.pendingFlush) {
      clearTimeout(this.pendingFlush);
      this.pendingFlush = null;
    }
    this.queue = [];
    this.pendingMoves.clear();
    this.lastMoveByTarget.clear();
    this.retryCount = 0;
  }

  /**
   * Get the current queue size (including pending coalesced moves).
   */
  size(): number {
    return this.queue.length + this.pendingMoves.size;
  }

  /**
   * Get the current base version.
   */
  getVersion(): number {
    return this.baseVersion;
  }
}

// ---------------------------------------------------------------------------
// Singleton Instance
// ---------------------------------------------------------------------------

export const operationQueue = new OperationQueue();

// ---------------------------------------------------------------------------
// Helper Functions for Common Operations
// ---------------------------------------------------------------------------

/**
 * Queue a device move operation.
 */
export function queueDeviceMove(
  deviceId: string,
  oldPos: { x: number; y: number },
  newPos: { x: number; y: number },
  canvas?: string
): void {
  operationQueue.push("device.move", deviceId, { oldPos, newPos }, canvas);
}

/**
 * Queue a device add operation.
 */
export function queueDeviceAdd(
  device: Record<string, any>,
  canvas?: string
): void {
  operationQueue.push("device.add", device.id, { device }, canvas);
}

/**
 * Queue a device delete operation.
 */
export function queueDeviceDelete(deviceId: string, canvas?: string): void {
  operationQueue.push("device.delete", deviceId, {}, canvas);
}

/**
 * Queue a device update operation.
 */
export function queueDeviceUpdate(
  deviceId: string,
  updates: Record<string, any>,
  canvas?: string
): void {
  operationQueue.push("device.update", deviceId, { updates }, canvas);
}

/**
 * Queue a connection add operation.
 */
export function queueConnectionAdd(
  connection: Record<string, any>,
  canvas?: string
): void {
  operationQueue.push("connection.add", connection.id, { connection }, canvas);
}

/**
 * Queue a connection delete operation.
 */
export function queueConnectionDelete(
  connectionId: string,
  canvas?: string
): void {
  operationQueue.push("connection.delete", connectionId, {}, canvas);
}

/**
 * Queue a connection update operation.
 */
export function queueConnectionUpdate(
  connectionId: string,
  updates: Record<string, any>,
  canvas?: string
): void {
  operationQueue.push("connection.update", connectionId, { updates }, canvas);
}

/**
 * Queue a device vertex add operation.
 */
export function queueDeviceVertexAdd(
  vertex: Record<string, any>,
  canvas?: string
): void {
  operationQueue.push("deviceVertex.add", vertex.id, { vertex }, canvas);
}

/**
 * Queue a device vertex move operation.
 */
export function queueDeviceVertexMove(
  vertexId: string,
  oldPos: { x: number; y: number },
  newPos: { x: number; y: number },
  canvas?: string
): void {
  operationQueue.push("deviceVertex.move", vertexId, { oldPos, newPos }, canvas);
}

/**
 * Queue a device vertex delete operation.
 */
export function queueDeviceVertexDelete(
  vertexId: string,
  canvas?: string
): void {
  operationQueue.push("deviceVertex.delete", vertexId, {}, canvas);
}

/**
 * Queue a route add operation.
 */
export function queueRouteAdd(route: Record<string, any>, canvas?: string): void {
  operationQueue.push("route.add", route.id, { route }, canvas);
}

/**
 * Queue a route delete operation.
 */
export function queueRouteDelete(routeId: string, canvas?: string): void {
  operationQueue.push("route.delete", routeId, {}, canvas);
}
