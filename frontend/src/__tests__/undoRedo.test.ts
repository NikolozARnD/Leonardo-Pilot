/**
 * Unit tests for undo/redo functionality.
 *
 * Tests the core undo/redo logic extracted from App.tsx:
 * - Stack-based history management
 * - Push/pop behavior for undo and redo stacks
 * - History size limit (max 100)
 * - History locking during multi-step operations
 * - State cloning (deep copy) for snapshots
 * - Redo stack cleared on new action
 * - Undo/redo sync diff for collaboration broadcast
 *
 * Run with:
 *   npx vitest run src/__tests__/undoRedo.test.ts
 */
import { describe, it, expect, beforeEach } from "vitest";

import {
  type GraphState,
  type MultiCanvasState,
  createEmptyGraph,
  createInitialMultiCanvas,
  cloneGraph,
} from "../lib/editor";
import {
  type DrawingsState,
  DEFAULT_DRAWING_STATE,
  cloneDrawingsState,
} from "../lib/drawing";

// ---------------------------------------------------------------------------
// Extracted undo/redo engine mirroring App.tsx logic
// ---------------------------------------------------------------------------

type HistoryItem = { graphs: MultiCanvasState; drawings: DrawingsState };

function cloneMultiCanvasState(state: MultiCanvasState): MultiCanvasState {
  return {
    master: cloneGraph(state.master),
    layers: Object.fromEntries(
      Object.entries(state.layers).map(([key, g]) => [key, cloneGraph(g as GraphState)])
    ) as MultiCanvasState["layers"],
  };
}

/**
 * Minimal undo/redo manager that mirrors the ref-based logic in App.tsx.
 * This is NOT a React hook – it exercises the same push/pop/lock logic.
 */
class UndoRedoManager {
  undoStack: HistoryItem[] = [];
  redoStack: HistoryItem[] = [];
  historyLocked = false;
  pendingHistory: HistoryItem | null = null;

  currentGraphs: MultiCanvasState;
  currentDrawings: DrawingsState;

  constructor(graphs?: MultiCanvasState, drawings?: DrawingsState) {
    this.currentGraphs = graphs ?? createInitialMultiCanvas();
    this.currentDrawings = drawings ?? { ...DEFAULT_DRAWING_STATE };
  }

  /** Same as pushHistory in App.tsx */
  pushHistory(graphState?: MultiCanvasState, drawingState?: DrawingsState): void {
    const snapshot: HistoryItem = {
      graphs: cloneMultiCanvasState(graphState ?? this.currentGraphs),
      drawings: cloneDrawingsState(drawingState ?? this.currentDrawings),
    };
    this.undoStack.push(snapshot);
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Same as requestHistoryCheckpoint */
  requestHistoryCheckpoint(): void {
    if (this.historyLocked) return;
    this.pendingHistory = {
      graphs: cloneMultiCanvasState(this.currentGraphs),
      drawings: cloneDrawingsState(this.currentDrawings),
    };
    this.historyLocked = true;
  }

  /** Same as releaseHistoryLock */
  releaseHistoryLock(): void {
    if (this.pendingHistory) {
      this.pushHistory(this.pendingHistory.graphs, this.pendingHistory.drawings);
      this.pendingHistory = null;
    }
    this.historyLocked = false;
  }

  /** Mutate the graph with optional history recording (mirrors updateGraphsWithHistory) */
  updateGraphs(
    updater: (mc: MultiCanvasState) => MultiCanvasState,
    opts?: { skipHistory?: boolean }
  ): void {
    if (!opts?.skipHistory && !this.historyLocked) {
      this.pushHistory(this.currentGraphs, this.currentDrawings);
    }
    this.currentGraphs = updater(this.currentGraphs);
  }

  /** Mutate drawings with optional history recording (mirrors updateDrawingsWithHistory) */
  updateDrawings(
    updater: (d: DrawingsState) => DrawingsState,
    opts?: { skipHistory?: boolean }
  ): void {
    if (!opts?.skipHistory && !this.historyLocked) {
      this.pushHistory(this.currentGraphs, this.currentDrawings);
    }
    this.currentDrawings = updater(this.currentDrawings);
  }

  /** Mirrors Ctrl+Z handler */
  undo(): { before: MultiCanvasState; after: MultiCanvasState } | null {
    if (this.undoStack.length === 0) return null;

    const prev = this.undoStack.pop()!;
    const beforeGraphs = this.currentGraphs;

    this.redoStack.push({
      graphs: cloneMultiCanvasState(beforeGraphs),
      drawings: cloneDrawingsState(this.currentDrawings),
    });

    this.currentGraphs = prev.graphs;
    this.currentDrawings = prev.drawings;

    return { before: beforeGraphs, after: prev.graphs };
  }

  /** Mirrors Ctrl+Y / Ctrl+Shift+Z handler */
  redo(): { before: MultiCanvasState; after: MultiCanvasState } | null {
    if (this.redoStack.length === 0) return null;

    const nxt = this.redoStack.pop()!;
    const beforeGraphs = this.currentGraphs;

    this.undoStack.push({
      graphs: cloneMultiCanvasState(beforeGraphs),
      drawings: cloneDrawingsState(this.currentDrawings),
    });

    this.currentGraphs = nxt.graphs;
    this.currentDrawings = nxt.drawings;

    return { before: beforeGraphs, after: nxt.graphs };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDevice(id: string, x = 0, y = 0) {
  return {
    id,
    type: "generic",
    name: id,
    x,
    y,
    w: 160,
    h: 120,
    color: "#334155",
    ports: [],
  };
}

function makeGraphWithDevices(devices: ReturnType<typeof makeDevice>[]): MultiCanvasState {
  const mc = createInitialMultiCanvas();
  return {
    ...mc,
    master: { ...mc.master, devices: devices as any },
  };
}

function makeDrawingState(objectCount: number): DrawingsState {
  return {
    objects: Array.from({ length: objectCount }, (_, i) => ({
      id: `drawing-rect-${i}`,
      type: "rectangle" as const,
      layerId: "master" as any,
      x: i * 10,
      y: i * 10,
      width: 100,
      height: 50,
      strokeWidth: 2,
      color: "#ef4444",
      zIndex: i,
      label: "",
      fontSize: 14,
      opacity: 1,
    })),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("UndoRedo – basic stack operations", () => {
  let mgr: UndoRedoManager;

  beforeEach(() => {
    mgr = new UndoRedoManager();
  });

  it("starts with empty stacks", () => {
    expect(mgr.undoStack.length).toBe(0);
    expect(mgr.redoStack.length).toBe(0);
  });

  it("undo on empty stack returns null", () => {
    expect(mgr.undo()).toBeNull();
  });

  it("redo on empty stack returns null", () => {
    expect(mgr.redo()).toBeNull();
  });

  it("pushHistory adds one entry to undo stack and clears redo", () => {
    mgr.pushHistory();
    expect(mgr.undoStack.length).toBe(1);
    expect(mgr.redoStack.length).toBe(0);
  });

  it("updateGraphs auto-pushes history", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1") as any] },
    }));
    expect(mgr.undoStack.length).toBe(1);
  });

  it("updateGraphs with skipHistory does NOT push history", () => {
    mgr.updateGraphs(
      (mc) => ({
        ...mc,
        master: { ...mc.master, devices: [makeDevice("d1") as any] },
      }),
      { skipHistory: true }
    );
    expect(mgr.undoStack.length).toBe(0);
  });
});

describe("UndoRedo – undo and redo", () => {
  let mgr: UndoRedoManager;

  beforeEach(() => {
    mgr = new UndoRedoManager(makeGraphWithDevices([makeDevice("d1", 0, 0)]));
  });

  it("undo restores previous state", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 200) as any] },
    }));
    expect(mgr.currentGraphs.master.devices[0].x).toBe(100);

    const result = mgr.undo();
    expect(result).not.toBeNull();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(0);
  });

  it("undo moves entry to redo stack", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 200) as any] },
    }));

    expect(mgr.undoStack.length).toBe(1);
    expect(mgr.redoStack.length).toBe(0);

    mgr.undo();

    expect(mgr.undoStack.length).toBe(0);
    expect(mgr.redoStack.length).toBe(1);
  });

  it("redo restores the undone state", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 200) as any] },
    }));

    mgr.undo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(0);

    mgr.redo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(100);
  });

  it("redo moves entry back to undo stack", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 200) as any] },
    }));

    mgr.undo();
    expect(mgr.undoStack.length).toBe(0);
    expect(mgr.redoStack.length).toBe(1);

    mgr.redo();
    expect(mgr.undoStack.length).toBe(1);
    expect(mgr.redoStack.length).toBe(0);
  });

  it("new action after undo clears the redo stack", () => {
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 50, 50) as any] },
    }));
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 100) as any] },
    }));

    mgr.undo(); // back to x=50
    expect(mgr.redoStack.length).toBe(1);

    // New action should clear redo
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 200, 200) as any] },
    }));
    expect(mgr.redoStack.length).toBe(0);
  });

  it("multiple undo/redo in sequence", () => {
    const positions = [10, 20, 30, 40, 50];
    for (const x of positions) {
      mgr.updateGraphs((mc) => ({
        ...mc,
        master: { ...mc.master, devices: [makeDevice("d1", x, 0) as any] },
      }));
    }

    expect(mgr.undoStack.length).toBe(5); // initial + 5 updates = 5 entries (one for each push before update)
    expect(mgr.currentGraphs.master.devices[0].x).toBe(50);

    // Undo 3 times: 50 -> 40 -> 30 -> 20
    mgr.undo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(40);
    mgr.undo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(30);
    mgr.undo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(20);

    expect(mgr.redoStack.length).toBe(3);

    // Redo 2 times: 20 -> 30 -> 40
    mgr.redo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(30);
    mgr.redo();
    expect(mgr.currentGraphs.master.devices[0].x).toBe(40);

    expect(mgr.redoStack.length).toBe(1);
    expect(mgr.undoStack.length).toBe(4);
  });
});

describe("UndoRedo – history size limit", () => {
  it("caps undo stack at 100 entries", () => {
    const mgr = new UndoRedoManager();
    for (let i = 0; i < 120; i++) {
      mgr.pushHistory();
    }
    expect(mgr.undoStack.length).toBe(100);
  });

  it("oldest entry is removed when stack exceeds 100", () => {
    const mgr = new UndoRedoManager(
      makeGraphWithDevices([makeDevice("d-initial", 0, 0)])
    );

    // Push 100 entries. pushHistory snapshots currentGraphs at call time.
    // First push captures "d-initial", then we change currentGraphs for subsequent pushes.
    mgr.pushHistory(); // captures d-initial
    for (let i = 0; i < 99; i++) {
      mgr.currentGraphs = makeGraphWithDevices([makeDevice(`d-${i}`, i, 0)]);
      mgr.pushHistory();
    }
    expect(mgr.undoStack.length).toBe(100);

    // The first (oldest) entry should have device d-initial
    const oldest = mgr.undoStack[0];
    expect(oldest.graphs.master.devices[0].id).toBe("d-initial");

    // Push one more — oldest should be shifted off
    mgr.currentGraphs = makeGraphWithDevices([makeDevice("d-100", 100, 0)]);
    mgr.pushHistory();
    expect(mgr.undoStack.length).toBe(100);

    // Now the oldest entry is d-0 (d-initial was shifted off)
    const newOldest = mgr.undoStack[0];
    expect(newOldest.graphs.master.devices[0].id).toBe("d-0");
  });
});

describe("UndoRedo – history locking (multi-step operations)", () => {
  let mgr: UndoRedoManager;

  beforeEach(() => {
    mgr = new UndoRedoManager(makeGraphWithDevices([makeDevice("d1", 0, 0)]));
  });

  it("requestHistoryCheckpoint locks history", () => {
    mgr.requestHistoryCheckpoint();
    expect(mgr.historyLocked).toBe(true);
  });

  it("locked updates do not push individual history entries", () => {
    mgr.requestHistoryCheckpoint();

    // Multiple updates while locked — none should push to undo stack directly
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 10, 0) as any] },
    }));
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 20, 0) as any] },
    }));
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 30, 0) as any] },
    }));

    // No entries pushed during lock
    expect(mgr.undoStack.length).toBe(0);
  });

  it("releaseHistoryLock pushes the checkpoint (pre-lock state)", () => {
    mgr.requestHistoryCheckpoint();

    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 50, 50) as any] },
    }));

    mgr.releaseHistoryLock();

    // Should push exactly one entry for the entire locked batch
    expect(mgr.undoStack.length).toBe(1);
    expect(mgr.historyLocked).toBe(false);

    // The stored entry is the state BEFORE the lock started (x=0, y=0)
    expect(mgr.undoStack[0].graphs.master.devices[0].x).toBe(0);
  });

  it("nested requestHistoryCheckpoint is a no-op if already locked", () => {
    mgr.requestHistoryCheckpoint();
    const pendingBefore = mgr.pendingHistory;

    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 99, 0) as any] },
    }));

    // Second checkpoint should be ignored
    mgr.requestHistoryCheckpoint();
    expect(mgr.pendingHistory).toBe(pendingBefore);
  });

  it("releaseHistoryLock without checkpoint is a no-op", () => {
    mgr.releaseHistoryLock();
    expect(mgr.undoStack.length).toBe(0);
    expect(mgr.historyLocked).toBe(false);
  });
});

describe("UndoRedo – deep cloning", () => {
  it("snapshots are deep clones (mutating current does not affect history)", () => {
    const mgr = new UndoRedoManager(
      makeGraphWithDevices([makeDevice("d1", 0, 0)])
    );

    mgr.pushHistory();

    // Mutate current state
    (mgr.currentGraphs.master.devices[0] as any).x = 999;

    // The undo stack entry should NOT reflect the mutation
    expect(mgr.undoStack[0].graphs.master.devices[0].x).toBe(0);
  });

  it("drawings are deep cloned independently", () => {
    const drawings = makeDrawingState(2);
    const mgr = new UndoRedoManager(createInitialMultiCanvas(), drawings);

    mgr.pushHistory();

    // Mutate current drawings
    mgr.currentDrawings.objects[0].x = 999;

    expect(mgr.undoStack[0].drawings.objects[0].x).toBe(0);
  });

  it("undo restores both graphs and drawings", () => {
    const mgr = new UndoRedoManager(
      makeGraphWithDevices([makeDevice("d1", 0, 0)]),
      makeDrawingState(1)
    );

    // Change both
    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 100) as any] },
    }));
    mgr.updateDrawings((d) => ({
      objects: d.objects.map((o) => ({ ...o, x: 500 })),
    }));

    // The first updateGraphs recorded state at (0,0) with drawings at x=0
    // The second updateDrawings recorded state at (100,100) with drawings at x=0
    expect(mgr.undoStack.length).toBe(2);

    // Undo the drawing change: should restore drawings to x=0
    mgr.undo();
    expect(mgr.currentDrawings.objects[0].x).toBe(0);
    expect(mgr.currentGraphs.master.devices[0].x).toBe(100);
  });
});

describe("UndoRedo – undo/redo returns before/after for collaboration sync", () => {
  it("undo returns before and after MultiCanvasState", () => {
    const mgr = new UndoRedoManager(makeGraphWithDevices([makeDevice("d1", 0, 0)]));

    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 0) as any] },
    }));

    const result = mgr.undo()!;
    expect(result).not.toBeNull();

    // "before" is the state we were at before undo (x=100)
    expect(result.before.master.devices[0].x).toBe(100);
    // "after" is the state we restored to (x=0)
    expect(result.after.master.devices[0].x).toBe(0);
  });

  it("redo returns before and after MultiCanvasState", () => {
    const mgr = new UndoRedoManager(makeGraphWithDevices([makeDevice("d1", 0, 0)]));

    mgr.updateGraphs((mc) => ({
      ...mc,
      master: { ...mc.master, devices: [makeDevice("d1", 100, 0) as any] },
    }));

    mgr.undo();
    const result = mgr.redo()!;
    expect(result).not.toBeNull();

    // "before" is x=0 (current before redo)
    expect(result.before.master.devices[0].x).toBe(0);
    // "after" is x=100 (restored by redo)
    expect(result.after.master.devices[0].x).toBe(100);
  });
});

describe("UndoRedo – syncUndoRedoChanges diff logic", () => {
  /**
   * Mirrors syncUndoRedoChanges from App.tsx:
   * Diffs before/after states across all canvases and returns
   * the entity-level changes that would be broadcast to collaborators.
   */
  function normalizeGraphState(g: GraphState): GraphState {
    return {
      ...g,
      devices: g.devices || [],
      connections: g.connections || [],
      deviceVertices: g.deviceVertices ?? [],
    };
  }

  type EntityChange = {
    type: "device.add" | "device.delete" | "device.move" | "connection.add" | "connection.delete";
    targetId: string;
    canvas: string;
  };

  function diffGraphChanges(
    prev: GraphState,
    next: GraphState,
    canvas: string
  ): EntityChange[] {
    const changes: EntityChange[] = [];
    const prevDeviceIds = new Set(prev.devices.map((d) => d.id));
    const nextDeviceIds = new Set(next.devices.map((d) => d.id));
    const prevDeviceMap = new Map(prev.devices.map((d) => [d.id, d]));

    for (const device of next.devices) {
      if (!prevDeviceIds.has(device.id)) {
        changes.push({ type: "device.add", targetId: device.id, canvas });
      }
    }

    for (const device of prev.devices) {
      if (!nextDeviceIds.has(device.id)) {
        changes.push({ type: "device.delete", targetId: device.id, canvas });
      }
    }

    for (const device of next.devices) {
      const prevDevice = prevDeviceMap.get(device.id);
      if (prevDevice) {
        if ((prevDevice.x ?? 0) !== (device.x ?? 0) || (prevDevice.y ?? 0) !== (device.y ?? 0)) {
          changes.push({ type: "device.move", targetId: device.id, canvas });
        }
      }
    }

    const prevConnIds = new Set(prev.connections.map((c) => c.id));
    const nextConnIds = new Set(next.connections.map((c) => c.id));

    for (const conn of next.connections) {
      if (!prevConnIds.has(conn.id)) {
        changes.push({ type: "connection.add", targetId: conn.id, canvas });
      }
    }

    for (const conn of prev.connections) {
      if (!nextConnIds.has(conn.id)) {
        changes.push({ type: "connection.delete", targetId: conn.id, canvas });
      }
    }

    return changes;
  }

  function syncUndoRedoChanges(
    beforeGraphs: MultiCanvasState,
    afterGraphs: MultiCanvasState
  ): EntityChange[] {
    const changes: EntityChange[] = [];
    const emptyGraph: GraphState = { devices: [], connections: [], deviceVertices: [], routes: [] };

    changes.push(
      ...diffGraphChanges(
        normalizeGraphState(beforeGraphs.master),
        normalizeGraphState(afterGraphs.master),
        "master"
      )
    );

    const allLayerIds = new Set([
      ...Object.keys(beforeGraphs.layers),
      ...Object.keys(afterGraphs.layers),
    ]);
    for (const layerId of allLayerIds) {
      const lid = layerId as keyof typeof beforeGraphs.layers;
      const beforeLayer = normalizeGraphState(beforeGraphs.layers[lid] ?? emptyGraph);
      const afterLayer = normalizeGraphState(afterGraphs.layers[lid] ?? emptyGraph);
      changes.push(...diffGraphChanges(beforeLayer, afterLayer, layerId));
    }

    return changes;
  }

  it("detects device added by undo", () => {
    const before = createInitialMultiCanvas();
    const after: MultiCanvasState = {
      ...before,
      master: { ...before.master, devices: [makeDevice("d1", 10, 20) as any] },
    };

    const changes = syncUndoRedoChanges(before, after);
    expect(changes).toContainEqual({ type: "device.add", targetId: "d1", canvas: "master" });
  });

  it("detects device deleted by undo", () => {
    const before: MultiCanvasState = {
      ...createInitialMultiCanvas(),
      master: {
        ...createEmptyGraph(),
        devices: [makeDevice("d1", 10, 20) as any],
      },
    };
    const after = createInitialMultiCanvas();

    const changes = syncUndoRedoChanges(before, after);
    expect(changes).toContainEqual({ type: "device.delete", targetId: "d1", canvas: "master" });
  });

  it("detects device moved by undo", () => {
    const base = createInitialMultiCanvas();
    const before: MultiCanvasState = {
      ...base,
      master: { ...base.master, devices: [makeDevice("d1", 0, 0) as any] },
    };
    const after: MultiCanvasState = {
      ...base,
      master: { ...base.master, devices: [makeDevice("d1", 100, 200) as any] },
    };

    const changes = syncUndoRedoChanges(before, after);
    expect(changes).toContainEqual({ type: "device.move", targetId: "d1", canvas: "master" });
  });

  it("detects changes across layer canvases", () => {
    const base = createInitialMultiCanvas();
    const before = base;
    const after: MultiCanvasState = {
      ...base,
      layers: {
        ...base.layers,
        video: {
          ...createEmptyGraph(),
          devices: [makeDevice("d-video", 50, 50) as any],
        },
      },
    };

    const changes = syncUndoRedoChanges(before, after);
    expect(changes).toContainEqual({ type: "device.add", targetId: "d-video", canvas: "video" });
  });

  it("detects no changes when before and after are identical", () => {
    const state = makeGraphWithDevices([makeDevice("d1", 10, 10)]);
    const changes = syncUndoRedoChanges(state, state);
    expect(changes.length).toBe(0);
  });
});

describe("UndoRedo – project load resets stacks", () => {
  it("stacks should be clearable (simulates project load)", () => {
    const mgr = new UndoRedoManager();
    mgr.pushHistory();
    mgr.pushHistory();
    mgr.pushHistory();

    // Simulate what applyLoadedProject does
    mgr.undoStack = [];
    mgr.redoStack = [];

    expect(mgr.undoStack.length).toBe(0);
    expect(mgr.redoStack.length).toBe(0);
  });
});
