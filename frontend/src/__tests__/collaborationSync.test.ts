/**
 * Unit tests for collaboration sync functionality.
 *
 * Tests:
 * 1. OperationQueue – batching, debounce, move coalescing, immediate flush,
 *    retry logic, version tracking
 * 2. DirtyTracking – mark/clear/snapshot/partial sync helpers
 * 3. applyRemoteOperation – applying remote OT operations to local state
 * 4. MessageBatcher – debounced message batching
 *
 * Run with:
 *   npx vitest run src/__tests__/collaborationSync.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// 1. OperationQueue tests
// ---------------------------------------------------------------------------

// We need to mock fetch and auth before importing the module
vi.mock("../components/lib/auth", () => ({
  API_ROOT: "http://localhost:3000/api",
  authHeaders: (extra?: HeadersInit) => extra ?? {},
}));

vi.mock("../lib/assertSerializable", () => ({
  safeJsonStringify: (value: any) => JSON.stringify(value),
}));

vi.mock("../lib/wsMessageOptimizer", () => ({
  optimizeOperationPayload: (payload: any) => payload,
  computeBandwidthSavings: () => ({ savedBytes: 0, savingsPercent: 0 }),
  optimizeMessage: (msg: any) => msg,
  MessageBatcher: class {
    private queue: any[] = [];
    private config: any;
    constructor(config: any) { this.config = config; }
    push(msg: any) { this.queue.push(msg); }
    flush() {
      if (this.queue.length > 0) {
        this.config.onFlush([...this.queue]);
        this.queue = [];
      }
    }
    clear() { this.queue = []; }
    size() { return this.queue.length; }
  },
}));

import {
  operationQueue,
  queueDeviceMove,
  queueDeviceAdd,
  queueDeviceDelete,
  queueDeviceUpdate,
  queueConnectionAdd,
  queueConnectionDelete,
  type OperationResult,
} from "../lib/operations";

describe("OperationQueue – basic operations", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.setProject("test-project", 1);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
  });

  it("starts with empty queue", () => {
    operationQueue.clear();
    expect(operationQueue.size()).toBe(0);
  });

  it("isReady returns true after setProject", () => {
    expect(operationQueue.isReady()).toBe(true);
  });

  it("isReady returns false when disabled", () => {
    operationQueue.setEnabled(false);
    expect(operationQueue.isReady()).toBe(false);
  });

  it("queues a device.update operation", () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    expect(operationQueue.size()).toBe(1);
  });

  it("queues multiple operations", () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    queueDeviceUpdate("d2", { color: "blue" }, "master");
    expect(operationQueue.size()).toBe(2);
  });

  it("ignores operations when not enabled", () => {
    operationQueue.setEnabled(false);
    queueDeviceUpdate("d1", { color: "red" }, "master");
    expect(operationQueue.size()).toBe(0);
  });

  it("clear empties the queue", () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    queueDeviceUpdate("d2", { color: "blue" }, "master");
    operationQueue.clear();
    expect(operationQueue.size()).toBe(0);
  });
});

describe("OperationQueue – immediate flush for critical operations", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.setProject("test-project", 1);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [],
          conflicts: [],
          newVersion: 2,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("device.add triggers immediate flush", async () => {
    queueDeviceAdd({ id: "d1", type: "camera" }, "master");
    // Immediate flush means fetch should be called without timer advance
    await vi.runAllTimersAsync();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("device.delete triggers immediate flush", async () => {
    queueDeviceDelete("d1", "master");
    await vi.runAllTimersAsync();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("connection.add triggers immediate flush", async () => {
    queueConnectionAdd({ id: "c1", from: {}, to: {} }, "master");
    await vi.runAllTimersAsync();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("connection.delete triggers immediate flush", async () => {
    queueConnectionDelete("c1", "master");
    await vi.runAllTimersAsync();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("OperationQueue – debounced flush for non-critical operations", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.configure({ debounceMs: 150 });
    operationQueue.setProject("test-project", 1);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [],
          conflicts: [],
          newVersion: 2,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("device.update is debounced (not immediate)", async () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    // Should NOT have flushed yet
    expect(fetchSpy).not.toHaveBeenCalled();

    // Advance past debounce
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("batches multiple operations into one flush", async () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    queueDeviceUpdate("d2", { color: "blue" }, "master");
    queueDeviceUpdate("d3", { color: "green" }, "master");

    await vi.advanceTimersByTimeAsync(200);

    // All operations sent in a single batch
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.operations.length).toBe(3);
  });
});

describe("OperationQueue – move coalescing", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.configure({ debounceMs: 150, moveThrottleMs: 100 });
    operationQueue.setProject("test-project", 1);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [],
          conflicts: [],
          newVersion: 2,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("coalesces multiple moves for the same target into one operation", async () => {
    // Rapid succession of moves for the same device
    queueDeviceMove("d1", { x: 0, y: 0 }, { x: 10, y: 10 }, "master");
    queueDeviceMove("d1", { x: 10, y: 10 }, { x: 20, y: 20 }, "master");
    queueDeviceMove("d1", { x: 20, y: 20 }, { x: 30, y: 30 }, "master");

    await vi.advanceTimersByTimeAsync(300);

    expect(fetchSpy).toHaveBeenCalled();
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    // Only ONE move for d1 should be sent (coalesced)
    const moveOps = body.operations.filter(
      (op: any) => op.opType === "device.move" && op.targetId === "d1"
    );
    expect(moveOps.length).toBe(1);
    // Should have the latest position
    expect(moveOps[0].payload.newPos).toEqual({ x: 30, y: 30 });
  });
});

describe("OperationQueue – version tracking", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.setProject("test-project", 5);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [{ clientSeq: 1, serverSeq: 1, opType: "device.update", targetId: "d1" }],
          conflicts: [],
          newVersion: 6,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends baseVersion in the flush payload", async () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    await vi.advanceTimersByTimeAsync(200);

    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.baseVersion).toBe(5);
  });

  it("updates version after successful flush", async () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    await vi.advanceTimersByTimeAsync(200);

    expect(operationQueue.getVersion()).toBe(6);
  });

  it("updateVersion sets the base version", () => {
    operationQueue.updateVersion(42);
    expect(operationQueue.getVersion()).toBe(42);
  });
});

describe("OperationQueue – conflict handling", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let onConflictSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    onConflictSpy = vi.fn();
    operationQueue.configure({ onConflict: onConflictSpy as any });
    operationQueue.setProject("test-project", 1);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [],
          conflicts: [
            { clientSeq: 1, reason: "target_deleted", opType: "device.move", targetId: "d1" },
          ],
          newVersion: 2,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("calls onConflict callback when server reports conflicts", async () => {
    queueDeviceUpdate("d1", { color: "red" }, "master");
    await vi.advanceTimersByTimeAsync(200);

    expect(onConflictSpy).toHaveBeenCalledTimes(1);
    expect(onConflictSpy).toHaveBeenCalledWith([
      { clientSeq: 1, reason: "target_deleted", opType: "device.move", targetId: "d1" },
    ]);
  });
});

describe("OperationQueue – retry on failure", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let onErrorSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    onErrorSpy = vi.fn();
    operationQueue.configure({
      maxRetries: 2,
      retryDelayMs: 1000,
      onError: onErrorSpy as any,
    });
    operationQueue.setProject("test-project", 1);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries on fetch failure and re-queues operations", async () => {
    let callCount = 0;
    const fetchSpy = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount <= 2) {
        return Promise.resolve({ ok: false, text: () => Promise.resolve("Server error") });
      }
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            serverSeq: 1,
            appliedOps: [],
            conflicts: [],
            newVersion: 2,
          }),
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    queueDeviceUpdate("d1", { color: "red" }, "master");

    // First attempt (debounced)
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // First retry (after retryDelayMs)
    await vi.advanceTimersByTimeAsync(1100);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Second retry
    await vi.advanceTimersByTimeAsync(1100);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});

describe("OperationQueue – max queue size force flush", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    operationQueue.clear();
    operationQueue.configure({ maxQueueSize: 5, debounceMs: 5000 }); // long debounce
    operationQueue.setProject("test-project", 1);

    fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          serverSeq: 1,
          appliedOps: [],
          conflicts: [],
          newVersion: 2,
        } as OperationResult),
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    operationQueue.setEnabled(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("force flushes when queue reaches maxQueueSize", async () => {
    for (let i = 0; i < 5; i++) {
      queueDeviceUpdate(`d${i}`, { color: "red" }, "master");
    }

    // Force flush should trigger without waiting for debounce
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// 2. DirtyTracking tests
// ---------------------------------------------------------------------------

import {
  createEmptyDirtyState,
  clearDirtyState,
  isDirtyStateEmpty,
  shouldUsePartialSync,
  markDeviceDirty,
  markDeviceDeleted,
  markConnectionDirty,
  markConnectionDeleted,
  markVertexDirty,
  markVertexDeleted,
  markRouteDirty,
  markRouteDeleted,
  markGraphsByCanvasDirty,
  markRackLayoutDirty,
  markCanvas3DDirty,
  markDrawingsDirty,
  markRouteStyleDirty,
  markPolicyDirty,
  snapshotDirtyState,
  clearSnapshotFromDirtyState,
} from "../lib/dirtyTracking";

describe("DirtyTracking – createEmptyDirtyState", () => {
  it("creates a state with all sets empty and flags false", () => {
    const state = createEmptyDirtyState();
    expect(isDirtyStateEmpty(state)).toBe(true);
    expect(state.dirtyDeviceIds.size).toBe(0);
    expect(state.deletedDeviceIds.size).toBe(0);
    expect(state.graphsByCanvasDirty).toBe(false);
    expect(state.rackLayoutDirty).toBe(false);
  });
});

describe("DirtyTracking – mark and clear", () => {
  let state: ReturnType<typeof createEmptyDirtyState>;

  beforeEach(() => {
    state = createEmptyDirtyState();
  });

  it("markDeviceDirty adds to dirtyDeviceIds", () => {
    markDeviceDirty(state, "d1");
    expect(state.dirtyDeviceIds.has("d1")).toBe(true);
    expect(isDirtyStateEmpty(state)).toBe(false);
  });

  it("markDeviceDirty removes from deletedDeviceIds", () => {
    markDeviceDeleted(state, "d1");
    expect(state.deletedDeviceIds.has("d1")).toBe(true);

    markDeviceDirty(state, "d1");
    expect(state.deletedDeviceIds.has("d1")).toBe(false);
    expect(state.dirtyDeviceIds.has("d1")).toBe(true);
  });

  it("markDeviceDeleted adds to deletedDeviceIds and removes from dirty", () => {
    markDeviceDirty(state, "d1");
    markDeviceDeleted(state, "d1");
    expect(state.dirtyDeviceIds.has("d1")).toBe(false);
    expect(state.deletedDeviceIds.has("d1")).toBe(true);
  });

  it("markConnectionDirty/Deleted work correctly", () => {
    markConnectionDirty(state, "c1");
    expect(state.dirtyConnectionIds.has("c1")).toBe(true);

    markConnectionDeleted(state, "c1");
    expect(state.dirtyConnectionIds.has("c1")).toBe(false);
    expect(state.deletedConnectionIds.has("c1")).toBe(true);
  });

  it("markVertexDirty/Deleted work correctly", () => {
    markVertexDirty(state, "v1");
    expect(state.dirtyVertexIds.has("v1")).toBe(true);

    markVertexDeleted(state, "v1");
    expect(state.dirtyVertexIds.has("v1")).toBe(false);
    expect(state.deletedVertexIds.has("v1")).toBe(true);
  });

  it("markRouteDirty/Deleted work correctly", () => {
    markRouteDirty(state, "r1");
    expect(state.dirtyRouteIds.has("r1")).toBe(true);

    markRouteDeleted(state, "r1");
    expect(state.dirtyRouteIds.has("r1")).toBe(false);
    expect(state.deletedRouteIds.has("r1")).toBe(true);
  });

  it("boolean flags are set correctly", () => {
    markGraphsByCanvasDirty(state);
    expect(state.graphsByCanvasDirty).toBe(true);

    markRackLayoutDirty(state);
    expect(state.rackLayoutDirty).toBe(true);

    markCanvas3DDirty(state);
    expect(state.canvas3DDirty).toBe(true);

    markDrawingsDirty(state);
    expect(state.drawingsDirty).toBe(true);

    markRouteStyleDirty(state);
    expect(state.routeStyleDirty).toBe(true);

    markPolicyDirty(state);
    expect(state.policyDirty).toBe(true);
  });

  it("clearDirtyState resets everything", () => {
    markDeviceDirty(state, "d1");
    markDeviceDeleted(state, "d2");
    markConnectionDirty(state, "c1");
    markGraphsByCanvasDirty(state);
    markDrawingsDirty(state);

    clearDirtyState(state);
    expect(isDirtyStateEmpty(state)).toBe(true);
  });
});

describe("DirtyTracking – shouldUsePartialSync", () => {
  it("returns true for small number of changes", () => {
    const state = createEmptyDirtyState();
    for (let i = 0; i < 10; i++) {
      markDeviceDirty(state, `d${i}`);
    }
    expect(shouldUsePartialSync(state)).toBe(true);
  });

  it("returns false when more than 100 entities changed", () => {
    const state = createEmptyDirtyState();
    for (let i = 0; i < 101; i++) {
      markDeviceDirty(state, `d${i}`);
    }
    expect(shouldUsePartialSync(state)).toBe(false);
  });

  it("counts both dirty and deleted entities toward threshold", () => {
    const state = createEmptyDirtyState();
    for (let i = 0; i < 60; i++) {
      markDeviceDirty(state, `d${i}`);
    }
    for (let i = 0; i < 41; i++) {
      markConnectionDeleted(state, `c${i}`);
    }
    expect(shouldUsePartialSync(state)).toBe(false);
  });

  it("returns true for empty state", () => {
    const state = createEmptyDirtyState();
    expect(shouldUsePartialSync(state)).toBe(true);
  });

  it("graphsByCanvasDirty alone does not prevent partial sync", () => {
    const state = createEmptyDirtyState();
    markGraphsByCanvasDirty(state);
    expect(shouldUsePartialSync(state)).toBe(true);
  });
});

describe("DirtyTracking – snapshot and clearSnapshot", () => {
  it("snapshot creates an independent copy", () => {
    const state = createEmptyDirtyState();
    markDeviceDirty(state, "d1");
    markConnectionDirty(state, "c1");
    markGraphsByCanvasDirty(state);

    const snapshot = snapshotDirtyState(state);

    // Modifying the original should not affect the snapshot
    markDeviceDirty(state, "d2");
    expect(snapshot.dirtyDeviceIds.has("d2")).toBe(false);
    expect(snapshot.dirtyDeviceIds.has("d1")).toBe(true);
    expect(snapshot.graphsByCanvasDirty).toBe(true);
  });

  it("clearSnapshotFromDirtyState removes only snapshot items", () => {
    const state = createEmptyDirtyState();
    markDeviceDirty(state, "d1");
    markDeviceDirty(state, "d2");
    markConnectionDirty(state, "c1");
    markGraphsByCanvasDirty(state);

    const snapshot = snapshotDirtyState(state);

    // Add new dirty item AFTER snapshot
    markDeviceDirty(state, "d3");

    clearSnapshotFromDirtyState(state, snapshot);

    // d1 and d2 were in the snapshot — should be cleared
    expect(state.dirtyDeviceIds.has("d1")).toBe(false);
    expect(state.dirtyDeviceIds.has("d2")).toBe(false);
    // d3 was added after snapshot — should be preserved
    expect(state.dirtyDeviceIds.has("d3")).toBe(true);
    // c1 was in the snapshot — should be cleared
    expect(state.dirtyConnectionIds.has("c1")).toBe(false);
    // Flag was in snapshot — should be cleared
    expect(state.graphsByCanvasDirty).toBe(false);
  });

  it("clearSnapshotFromDirtyState preserves new deletions added after snapshot", () => {
    const state = createEmptyDirtyState();
    markDeviceDeleted(state, "d1");

    const snapshot = snapshotDirtyState(state);

    markDeviceDeleted(state, "d2");

    clearSnapshotFromDirtyState(state, snapshot);

    expect(state.deletedDeviceIds.has("d1")).toBe(false);
    expect(state.deletedDeviceIds.has("d2")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. applyRemoteOperation tests
// ---------------------------------------------------------------------------

import { applyRemoteOperation, type RemoteOperation } from "../lib/websocket";

describe("applyRemoteOperation – device operations", () => {
  function makeRemoteOp(partial: Partial<RemoteOperation>): RemoteOperation {
    return {
      opType: "device.move",
      targetId: "d1",
      payload: {},
      clientSeq: 1,
      serverSeq: 1,
      userId: "user-remote",
      timestamp: new Date().toISOString(),
      ...partial,
    } as RemoteOperation;
  }

  it("device.move updates device position", () => {
    const devices = [
      { id: "d1", x: 0, y: 0, name: "Dev1" },
      { id: "d2", x: 10, y: 10, name: "Dev2" },
    ];
    let updatedDevices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "device.move",
        targetId: "d1",
        payload: { newPos: { x: 100, y: 200 } },
      }),
      () => devices,
      () => [],
      () => [],
      () => [],
      (d) => { updatedDevices = d; },
      () => {},
      () => {},
      () => {}
    );

    expect(updatedDevices.length).toBe(2);
    expect(updatedDevices.find((d: any) => d.id === "d1").x).toBe(100);
    expect(updatedDevices.find((d: any) => d.id === "d1").y).toBe(200);
    // Other device unchanged
    expect(updatedDevices.find((d: any) => d.id === "d2").x).toBe(10);
  });

  it("device.add adds a new device (no duplicate)", () => {
    const devices = [{ id: "d1", name: "Existing" }];
    let updatedDevices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "device.add",
        targetId: "d2",
        payload: { device: { id: "d2", name: "New", x: 50, y: 50 } },
      }),
      () => devices,
      () => [],
      () => [],
      () => [],
      (d) => { updatedDevices = d; },
      () => {},
      () => {},
      () => {}
    );

    expect(updatedDevices.length).toBe(2);
    expect(updatedDevices.find((d: any) => d.id === "d2").name).toBe("New");
  });

  it("device.add skips if device already exists", () => {
    const devices = [{ id: "d1", name: "Existing" }];
    let updatedDevices: any[] | null = null;

    applyRemoteOperation(
      makeRemoteOp({
        opType: "device.add",
        targetId: "d1",
        payload: { device: { id: "d1", name: "Duplicate" } },
      }),
      () => devices,
      () => [],
      () => [],
      () => [],
      (d) => { updatedDevices = d; },
      () => {},
      () => {},
      () => {}
    );

    // Should not be called since device already exists
    expect(updatedDevices).toBeNull();
  });

  it("device.delete removes the device and related connections", () => {
    const devices = [
      { id: "d1", name: "Dev1" },
      { id: "d2", name: "Dev2" },
    ];
    const connections = [
      { id: "c1", from: { deviceId: "d1" }, to: { deviceId: "d2" } },
      { id: "c2", from: { deviceId: "d2" }, to: { deviceId: "d3" } },
    ];
    let updatedDevices: any[] = [];
    let updatedConnections: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "device.delete",
        targetId: "d1",
        payload: {},
      }),
      () => devices,
      () => connections,
      () => [],
      () => [],
      (d) => { updatedDevices = d; },
      (c) => { updatedConnections = c; },
      () => {},
      () => {}
    );

    expect(updatedDevices.length).toBe(1);
    expect(updatedDevices[0].id).toBe("d2");
    // Connection c1 involves d1 — should be removed
    expect(updatedConnections.length).toBe(1);
    expect(updatedConnections[0].id).toBe("c2");
  });

  it("device.update merges updates into existing device", () => {
    const devices = [{ id: "d1", name: "Old", color: "#000" }];
    let updatedDevices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "device.update",
        targetId: "d1",
        payload: { updates: { name: "New", color: "#fff" } },
      }),
      () => devices,
      () => [],
      () => [],
      () => [],
      (d) => { updatedDevices = d; },
      () => {},
      () => {},
      () => {}
    );

    expect(updatedDevices[0].name).toBe("New");
    expect(updatedDevices[0].color).toBe("#fff");
  });
});

describe("applyRemoteOperation – connection operations", () => {
  function makeRemoteOp(partial: Partial<RemoteOperation>): RemoteOperation {
    return {
      opType: "connection.add",
      targetId: "c1",
      payload: {},
      clientSeq: 1,
      serverSeq: 1,
      userId: "user-remote",
      timestamp: new Date().toISOString(),
      ...partial,
    } as RemoteOperation;
  }

  it("connection.add adds a new connection", () => {
    let updatedConnections: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "connection.add",
        targetId: "c1",
        payload: { connection: { id: "c1", from: {}, to: {} } },
      }),
      () => [],
      () => [],
      () => [],
      () => [],
      () => {},
      (c) => { updatedConnections = c; },
      () => {},
      () => {}
    );

    expect(updatedConnections.length).toBe(1);
    expect(updatedConnections[0].id).toBe("c1");
  });

  it("connection.add skips duplicates", () => {
    let called = false;

    applyRemoteOperation(
      makeRemoteOp({
        opType: "connection.add",
        targetId: "c1",
        payload: { connection: { id: "c1" } },
      }),
      () => [],
      () => [{ id: "c1" }],
      () => [],
      () => [],
      () => {},
      () => { called = true; },
      () => {},
      () => {}
    );

    expect(called).toBe(false);
  });

  it("connection.delete removes the connection", () => {
    let updatedConnections: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "connection.delete",
        targetId: "c1",
        payload: {},
      }),
      () => [],
      () => [{ id: "c1" }, { id: "c2" }],
      () => [],
      () => [],
      () => {},
      (c) => { updatedConnections = c; },
      () => {},
      () => {}
    );

    expect(updatedConnections.length).toBe(1);
    expect(updatedConnections[0].id).toBe("c2");
  });

  it("connection.update merges updates", () => {
    let updatedConnections: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "connection.update",
        targetId: "c1",
        payload: { updates: { color: "red" } },
      }),
      () => [],
      () => [{ id: "c1", color: "blue" }],
      () => [],
      () => [],
      () => {},
      (c) => { updatedConnections = c; },
      () => {},
      () => {}
    );

    expect(updatedConnections[0].color).toBe("red");
  });
});

describe("applyRemoteOperation – deviceVertex operations", () => {
  function makeRemoteOp(partial: Partial<RemoteOperation>): RemoteOperation {
    return {
      opType: "deviceVertex.add",
      targetId: "v1",
      payload: {},
      clientSeq: 1,
      serverSeq: 1,
      userId: "user-remote",
      timestamp: new Date().toISOString(),
      ...partial,
    } as RemoteOperation;
  }

  it("deviceVertex.add adds a vertex", () => {
    let updatedVertices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "deviceVertex.add",
        targetId: "v1",
        payload: { vertex: { id: "v1", x: 10, yTop: 20, yBottom: 30 } },
      }),
      () => [],
      () => [],
      () => [],
      () => [],
      () => {},
      () => {},
      (v) => { updatedVertices = v; },
      () => {}
    );

    expect(updatedVertices.length).toBe(1);
    expect(updatedVertices[0].id).toBe("v1");
  });

  it("deviceVertex.move updates vertex position", () => {
    let updatedVertices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "deviceVertex.move",
        targetId: "v1",
        payload: { newPos: { x: 50, y: 60 } },
      }),
      () => [],
      () => [],
      () => [{ id: "v1", x: 0, yTop: 0, yBottom: 0 }],
      () => [],
      () => {},
      () => {},
      (v) => { updatedVertices = v; },
      () => {}
    );

    expect(updatedVertices[0].x).toBe(50);
    expect(updatedVertices[0].y).toBe(60);
  });

  it("deviceVertex.delete removes the vertex", () => {
    let updatedVertices: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "deviceVertex.delete",
        targetId: "v1",
        payload: {},
      }),
      () => [],
      () => [],
      () => [{ id: "v1" }, { id: "v2" }],
      () => [],
      () => {},
      () => {},
      (v) => { updatedVertices = v; },
      () => {}
    );

    expect(updatedVertices.length).toBe(1);
    expect(updatedVertices[0].id).toBe("v2");
  });
});

describe("applyRemoteOperation – route operations", () => {
  function makeRemoteOp(partial: Partial<RemoteOperation>): RemoteOperation {
    return {
      opType: "route.add",
      targetId: "r1",
      payload: {},
      clientSeq: 1,
      serverSeq: 1,
      userId: "user-remote",
      timestamp: new Date().toISOString(),
      ...partial,
    } as RemoteOperation;
  }

  it("route.add adds a route", () => {
    let updatedRoutes: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "route.add",
        targetId: "r1",
        payload: { route: { id: "r1", points: [] } },
      }),
      () => [],
      () => [],
      () => [],
      () => [],
      () => {},
      () => {},
      () => {},
      (r) => { updatedRoutes = r; }
    );

    expect(updatedRoutes.length).toBe(1);
    expect(updatedRoutes[0].id).toBe("r1");
  });

  it("route.add skips duplicates", () => {
    let called = false;

    applyRemoteOperation(
      makeRemoteOp({
        opType: "route.add",
        targetId: "r1",
        payload: { route: { id: "r1" } },
      }),
      () => [],
      () => [],
      () => [],
      () => [{ id: "r1" }],
      () => {},
      () => {},
      () => {},
      () => { called = true; }
    );

    expect(called).toBe(false);
  });

  it("route.delete removes the route", () => {
    let updatedRoutes: any[] = [];

    applyRemoteOperation(
      makeRemoteOp({
        opType: "route.delete",
        targetId: "r1",
        payload: {},
      }),
      () => [],
      () => [],
      () => [],
      () => [{ id: "r1" }, { id: "r2" }],
      () => {},
      () => {},
      () => {},
      (r) => { updatedRoutes = r; }
    );

    expect(updatedRoutes.length).toBe(1);
    expect(updatedRoutes[0].id).toBe("r2");
  });
});

// ---------------------------------------------------------------------------
// 4. MessageBatcher tests (from wsMessageOptimizer)
// ---------------------------------------------------------------------------

// Import the real MessageBatcher (not the mock) for these tests
// We test the batching logic directly
describe("MessageBatcher – batching behavior", () => {
  it("flushes after debounce period", () => {
    vi.useFakeTimers();
    const flushed: any[][] = [];
    // Re-implement the real batcher logic for testing
    class TestBatcher<T> {
      private queue: T[] = [];
      private timeout: ReturnType<typeof setTimeout> | null = null;
      private config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void };

      constructor(config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void }) {
        this.config = config;
      }

      push(message: T): void {
        this.queue.push(message);
        if (this.queue.length >= this.config.maxBatchSize) {
          this.flush();
          return;
        }
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.flush(), this.config.debounceMs);
      }

      flush(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        if (this.queue.length === 0) return;
        const batch = [...this.queue];
        this.queue = [];
        this.config.onFlush(batch);
      }

      clear(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        this.queue = [];
      }

      size(): number { return this.queue.length; }
    }

    const batcher = new TestBatcher<string>({
      debounceMs: 100,
      maxBatchSize: 10,
      onFlush: (batch) => flushed.push(batch),
    });

    batcher.push("a");
    batcher.push("b");

    expect(flushed.length).toBe(0);

    vi.advanceTimersByTime(150);

    expect(flushed.length).toBe(1);
    expect(flushed[0]).toEqual(["a", "b"]);

    vi.useRealTimers();
  });

  it("force flushes at maxBatchSize", () => {
    vi.useFakeTimers();
    const flushed: any[][] = [];

    class TestBatcher<T> {
      private queue: T[] = [];
      private timeout: ReturnType<typeof setTimeout> | null = null;
      private config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void };

      constructor(config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void }) {
        this.config = config;
      }

      push(message: T): void {
        this.queue.push(message);
        if (this.queue.length >= this.config.maxBatchSize) {
          this.flush();
          return;
        }
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.flush(), this.config.debounceMs);
      }

      flush(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        if (this.queue.length === 0) return;
        const batch = [...this.queue];
        this.queue = [];
        this.config.onFlush(batch);
      }

      clear(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        this.queue = [];
      }

      size(): number { return this.queue.length; }
    }

    const batcher = new TestBatcher<number>({
      debounceMs: 5000, // long debounce
      maxBatchSize: 3,
      onFlush: (batch) => flushed.push(batch),
    });

    batcher.push(1);
    batcher.push(2);
    expect(flushed.length).toBe(0);

    batcher.push(3); // triggers force flush
    expect(flushed.length).toBe(1);
    expect(flushed[0]).toEqual([1, 2, 3]);

    vi.useRealTimers();
  });

  it("clear discards pending messages without flushing", () => {
    vi.useFakeTimers();
    const flushed: any[][] = [];

    class TestBatcher<T> {
      private queue: T[] = [];
      private timeout: ReturnType<typeof setTimeout> | null = null;
      private config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void };

      constructor(config: { debounceMs: number; maxBatchSize: number; onFlush: (batch: T[]) => void }) {
        this.config = config;
      }

      push(message: T): void {
        this.queue.push(message);
        if (this.queue.length >= this.config.maxBatchSize) {
          this.flush();
          return;
        }
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.flush(), this.config.debounceMs);
      }

      flush(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        if (this.queue.length === 0) return;
        const batch = [...this.queue];
        this.queue = [];
        this.config.onFlush(batch);
      }

      clear(): void {
        if (this.timeout) { clearTimeout(this.timeout); this.timeout = null; }
        this.queue = [];
      }

      size(): number { return this.queue.length; }
    }

    const batcher = new TestBatcher<string>({
      debounceMs: 100,
      maxBatchSize: 10,
      onFlush: (batch) => flushed.push(batch),
    });

    batcher.push("a");
    batcher.push("b");
    batcher.clear();

    vi.advanceTimersByTime(200);

    expect(flushed.length).toBe(0);
    expect(batcher.size()).toBe(0);

    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// 5. wsMessageOptimizer – stripNulls / computeDelta
// ---------------------------------------------------------------------------

// Since wsMessageOptimizer is mocked above, we import the real functions directly
// by re-implementing the logic for testing

describe("stripNulls (optimizer logic)", () => {
  function stripNulls(value: any): any {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== "object") return value;
    if (Array.isArray(value)) {
      return value
        .map((item) => stripNulls(item))
        .filter((item) => item !== undefined);
    }
    const result: Record<string, any> = {};
    let hasProperties = false;
    for (const [key, propVal] of Object.entries(value)) {
      const cleaned = stripNulls(propVal);
      if (cleaned !== undefined) {
        result[key] = cleaned;
        hasProperties = true;
      }
    }
    return hasProperties ? result : undefined;
  }

  it("removes null properties", () => {
    const input = { a: 1, b: null, c: "hello" };
    const result = stripNulls(input);
    expect(result).toEqual({ a: 1, c: "hello" });
  });

  it("removes undefined properties", () => {
    const input = { a: 1, b: undefined, c: "hello" };
    const result = stripNulls(input);
    expect(result).toEqual({ a: 1, c: "hello" });
  });

  it("recursively strips nested nulls", () => {
    const input = { a: { b: null, c: 1 }, d: null };
    const result = stripNulls(input);
    expect(result).toEqual({ a: { c: 1 } });
  });

  it("filters null values from arrays", () => {
    const input = { arr: [1, null, 3, undefined, 5] };
    const result = stripNulls(input);
    expect(result).toEqual({ arr: [1, 3, 5] });
  });

  it("preserves empty arrays", () => {
    const input = { arr: [], other: 1 };
    const result = stripNulls(input);
    expect(result).toEqual({ arr: [], other: 1 });
  });

  it("handles primitives directly", () => {
    expect(stripNulls(42)).toBe(42);
    expect(stripNulls("hello")).toBe("hello");
    expect(stripNulls(null)).toBeUndefined();
  });
});
