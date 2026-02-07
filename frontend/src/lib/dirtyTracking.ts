/**
 * Dirty Tracking for Partial State Sync
 *
 * Tracks which entities have changed since the last successful save,
 * enabling efficient delta sync (~900KB → ~1-5KB per save).
 *
 * Instead of sending the entire project state on every auto-save,
 * we only send the entities that actually changed.
 */

export interface DirtyState {
  /** Device IDs that were added or updated */
  dirtyDeviceIds: Set<string>;
  /** Device IDs that were deleted */
  deletedDeviceIds: Set<string>;
  /** Connection IDs that were added or updated */
  dirtyConnectionIds: Set<string>;
  /** Connection IDs that were deleted */
  deletedConnectionIds: Set<string>;
  /** Vertex IDs that were added or updated */
  dirtyVertexIds: Set<string>;
  /** Vertex IDs that were deleted */
  deletedVertexIds: Set<string>;
  /** Route IDs that were added or updated */
  dirtyRouteIds: Set<string>;
  /** Route IDs that were deleted */
  deletedRouteIds: Set<string>;
  /** Whether graphsByCanvas changed (requires full replacement) */
  graphsByCanvasDirty: boolean;
  /** Whether rackLayout changed (requires full replacement) */
  rackLayoutDirty: boolean;
  /** Whether canvas3D changed (requires full replacement) */
  canvas3DDirty: boolean;
  /** Whether drawings changed (requires full replacement) */
  drawingsDirty: boolean;
  /** Whether routeStyle changed */
  routeStyleDirty: boolean;
  /** Whether policy changed */
  policyDirty: boolean;
}

export function createEmptyDirtyState(): DirtyState {
  return {
    dirtyDeviceIds: new Set(),
    deletedDeviceIds: new Set(),
    dirtyConnectionIds: new Set(),
    deletedConnectionIds: new Set(),
    dirtyVertexIds: new Set(),
    deletedVertexIds: new Set(),
    dirtyRouteIds: new Set(),
    deletedRouteIds: new Set(),
    graphsByCanvasDirty: false,
    rackLayoutDirty: false,
    canvas3DDirty: false,
    drawingsDirty: false,
    routeStyleDirty: false,
    policyDirty: false,
  };
}

export function clearDirtyState(state: DirtyState): void {
  state.dirtyDeviceIds.clear();
  state.deletedDeviceIds.clear();
  state.dirtyConnectionIds.clear();
  state.deletedConnectionIds.clear();
  state.dirtyVertexIds.clear();
  state.deletedVertexIds.clear();
  state.dirtyRouteIds.clear();
  state.deletedRouteIds.clear();
  state.graphsByCanvasDirty = false;
  state.rackLayoutDirty = false;
  state.canvas3DDirty = false;
  state.drawingsDirty = false;
  state.routeStyleDirty = false;
  state.policyDirty = false;
}

export function isDirtyStateEmpty(state: DirtyState): boolean {
  return (
    state.dirtyDeviceIds.size === 0 &&
    state.deletedDeviceIds.size === 0 &&
    state.dirtyConnectionIds.size === 0 &&
    state.deletedConnectionIds.size === 0 &&
    state.dirtyVertexIds.size === 0 &&
    state.deletedVertexIds.size === 0 &&
    state.dirtyRouteIds.size === 0 &&
    state.deletedRouteIds.size === 0 &&
    !state.graphsByCanvasDirty &&
    !state.rackLayoutDirty &&
    !state.canvas3DDirty &&
    !state.drawingsDirty &&
    !state.routeStyleDirty &&
    !state.policyDirty
  );
}

/**
 * Check if partial sync is feasible given the dirty state.
 * Returns false if too many entities changed (better to send full state).
 */
export function shouldUsePartialSync(state: DirtyState): boolean {
  // graphsByCanvasDirty is allowed in partial sync — buildPartialStatePayload()
  // includes the full graphsByCanvas when this flag is set.  Falling back to
  // full state replacement would overwrite concurrent changes from other users,
  // which is worse for collaboration than a larger partial payload.

  // If more than 50% of a typical project changed, full state might be more efficient
  const totalDirtyEntities =
    state.dirtyDeviceIds.size +
    state.deletedDeviceIds.size +
    state.dirtyConnectionIds.size +
    state.deletedConnectionIds.size +
    state.dirtyVertexIds.size +
    state.deletedVertexIds.size;

  // Threshold: if more than 100 entities changed, use full state
  // (This is a heuristic - partial sync overhead becomes significant with many changes)
  if (totalDirtyEntities > 100) {
    return false;
  }

  return true;
}

// ---- Mutation helpers ----

export function markDeviceDirty(state: DirtyState, deviceId: string): void {
  state.dirtyDeviceIds.add(deviceId);
  // If it was marked as deleted, it's now being re-added
  state.deletedDeviceIds.delete(deviceId);
}

export function markDeviceDeleted(state: DirtyState, deviceId: string): void {
  state.deletedDeviceIds.add(deviceId);
  // No longer need to track as dirty
  state.dirtyDeviceIds.delete(deviceId);
}

export function markConnectionDirty(state: DirtyState, connectionId: string): void {
  state.dirtyConnectionIds.add(connectionId);
  state.deletedConnectionIds.delete(connectionId);
}

export function markConnectionDeleted(state: DirtyState, connectionId: string): void {
  state.deletedConnectionIds.add(connectionId);
  state.dirtyConnectionIds.delete(connectionId);
}

export function markVertexDirty(state: DirtyState, vertexId: string): void {
  state.dirtyVertexIds.add(vertexId);
  state.deletedVertexIds.delete(vertexId);
}

export function markVertexDeleted(state: DirtyState, vertexId: string): void {
  state.deletedVertexIds.add(vertexId);
  state.dirtyVertexIds.delete(vertexId);
}

export function markRouteDirty(state: DirtyState, routeId: string): void {
  state.dirtyRouteIds.add(routeId);
  state.deletedRouteIds.delete(routeId);
}

export function markRouteDeleted(state: DirtyState, routeId: string): void {
  state.deletedRouteIds.add(routeId);
  state.dirtyRouteIds.delete(routeId);
}

export function markGraphsByCanvasDirty(state: DirtyState): void {
  state.graphsByCanvasDirty = true;
}

export function markRackLayoutDirty(state: DirtyState): void {
  state.rackLayoutDirty = true;
}

export function markCanvas3DDirty(state: DirtyState): void {
  state.canvas3DDirty = true;
}

export function markDrawingsDirty(state: DirtyState): void {
  state.drawingsDirty = true;
}

export function markRouteStyleDirty(state: DirtyState): void {
  state.routeStyleDirty = true;
}

export function markPolicyDirty(state: DirtyState): void {
  state.policyDirty = true;
}

/**
 * Snapshot of dirty state at the time a save was initiated.
 * Used to only clear the items that were actually included in the save,
 * preserving any new changes that arrived during the in-flight save.
 */
export interface DirtySnapshot {
  dirtyDeviceIds: Set<string>;
  deletedDeviceIds: Set<string>;
  dirtyConnectionIds: Set<string>;
  deletedConnectionIds: Set<string>;
  dirtyVertexIds: Set<string>;
  deletedVertexIds: Set<string>;
  dirtyRouteIds: Set<string>;
  deletedRouteIds: Set<string>;
  graphsByCanvasDirty: boolean;
  rackLayoutDirty: boolean;
  canvas3DDirty: boolean;
  drawingsDirty: boolean;
  routeStyleDirty: boolean;
  policyDirty: boolean;
}

/**
 * Take a snapshot of the current dirty state.
 * Call this BEFORE building the save payload so we know exactly
 * which items were included in the save.
 */
export function snapshotDirtyState(state: DirtyState): DirtySnapshot {
  return {
    dirtyDeviceIds: new Set(state.dirtyDeviceIds),
    deletedDeviceIds: new Set(state.deletedDeviceIds),
    dirtyConnectionIds: new Set(state.dirtyConnectionIds),
    deletedConnectionIds: new Set(state.deletedConnectionIds),
    dirtyVertexIds: new Set(state.dirtyVertexIds),
    deletedVertexIds: new Set(state.deletedVertexIds),
    dirtyRouteIds: new Set(state.dirtyRouteIds),
    deletedRouteIds: new Set(state.deletedRouteIds),
    graphsByCanvasDirty: state.graphsByCanvasDirty,
    rackLayoutDirty: state.rackLayoutDirty,
    canvas3DDirty: state.canvas3DDirty,
    drawingsDirty: state.drawingsDirty,
    routeStyleDirty: state.routeStyleDirty,
    policyDirty: state.policyDirty,
  };
}

/**
 * Clear only the items from the dirty state that were included in the snapshot.
 * Any new dirty items added AFTER the snapshot was taken are preserved.
 */
export function clearSnapshotFromDirtyState(
  state: DirtyState,
  snapshot: DirtySnapshot,
): void {
  for (const id of snapshot.dirtyDeviceIds) state.dirtyDeviceIds.delete(id);
  for (const id of snapshot.deletedDeviceIds) state.deletedDeviceIds.delete(id);
  for (const id of snapshot.dirtyConnectionIds) state.dirtyConnectionIds.delete(id);
  for (const id of snapshot.deletedConnectionIds) state.deletedConnectionIds.delete(id);
  for (const id of snapshot.dirtyVertexIds) state.dirtyVertexIds.delete(id);
  for (const id of snapshot.deletedVertexIds) state.deletedVertexIds.delete(id);
  for (const id of snapshot.dirtyRouteIds) state.dirtyRouteIds.delete(id);
  for (const id of snapshot.deletedRouteIds) state.deletedRouteIds.delete(id);
  if (snapshot.graphsByCanvasDirty) state.graphsByCanvasDirty = false;
  if (snapshot.rackLayoutDirty) state.rackLayoutDirty = false;
  if (snapshot.canvas3DDirty) state.canvas3DDirty = false;
  if (snapshot.drawingsDirty) state.drawingsDirty = false;
  if (snapshot.routeStyleDirty) state.routeStyleDirty = false;
  if (snapshot.policyDirty) state.policyDirty = false;
}
