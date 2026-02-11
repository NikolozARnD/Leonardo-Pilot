// frontend/src/lib/projects.ts
import { API_ROOT, authHeaders } from "../components/lib/auth";
import { safeJsonStringify } from "./assertSerializable";
import type { MultiCanvasState } from "./editor";
import type { RackLayoutState } from "./racks";

async function extractErr(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try { const j = JSON.parse(text); if (j && typeof j.detail === "string") return j.detail; } catch {}
  return text || `${fallback} (${res.status})`;
}

// ---- Types ----
// Project state now supports both legacy single-graph data and
// newer multi-canvas graph plus rack layout metadata.
export type ProjectStateV1 = {
  // legacy single-graph fields
  devices?: any[];
  connections?: any[];
  policy?: string;
  cables?: any[];
  labelCounters?: Record<string, number>;
  labelPrefixMap?: Record<string, string>;

  // NEW
  graphsByCanvas?: MultiCanvasState;
  rackLayout?: RackLayoutState;
  // allow any extra backend fields to remain
  [key: string]: any;
};

export type SourceOfTruth = "netbox" | "sotdb";

export type ProjectDTO = {
  id: string;
  name?: string | null;
  ownerId?: string | null;
  sharedWith?: string[];
  createdAt: string;
  updatedAt: string;
  state: ProjectStateV1;
  version?: number;
  storage?: "remote" | "local";
  filename?: string;
  sourceOfTruth?: SourceOfTruth;
  sotdbSiteId?: number | null;
  sotdbLocationIds?: number[] | null;
};

export type ProjectSummary = {
  id: string;
  name?: string | null;
  ownerId?: string | null;
  sharedWith?: string[];
  createdAt: string;
  updatedAt: string;
  stateSummary?: { deviceCount?: number; connectionCount?: number } | null;
  sourceOfTruth?: SourceOfTruth;
};

export type PresenceEntry = { userId: string; lastSeen: string };

// ---- Constants ----
const BASE = `${API_ROOT}/projects`;
const DEV_MODE = typeof process !== "undefined" && process.env?.NODE_ENV !== "production";
const PROJECT_UPDATE_DEBOUNCE_MS = 600;

type ProjectUpdatePatch = Partial<Pick<ProjectDTO, "name" | "state">>;
type PendingProjectUpdate = {
  timer: ReturnType<typeof setTimeout> | null;
  merged: ProjectUpdatePatch;
  resolvers: ((value: ProjectDTO) => void)[];
  rejecters: ((error: any) => void)[];
};

const pendingProjectUpdates = new Map<string, PendingProjectUpdate>();

function dropNonSerializable(value: any, seen: WeakSet<object>, path: string, notes: string[]): any {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) {
    notes.push(`${path}: removed circular reference`);
    return undefined;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((v, idx) => dropNonSerializable(v, seen, `${path}[${idx}]`, notes));
  }

  const maybeDom = value as any;
  if (typeof maybeDom.nodeType === "number" && typeof maybeDom.cloneNode === "function") {
    notes.push(`${path}: dropped DOM-like value`);
    return undefined;
  }

  const out: Record<string, any> = {};
  Object.entries(value).forEach(([key, val]) => {
    if (typeof val === "function") {
      notes.push(`${path}.${key}: dropped function`);
      return;
    }
    const cleaned = dropNonSerializable(val, seen, `${path}.${key}`, notes);
    if (cleaned !== undefined) out[key] = cleaned;
  });
  return out;
}

export function sanitizeProjectStateForApi(state: any): any {
  const notes: string[] = [];
  const base = dropNonSerializable(state ?? {}, new WeakSet(), "state", notes) ?? {};

  const routes = Array.isArray((base as any).routes) ? (base as any).routes : [];
  if (!Array.isArray((base as any).routes)) {
    notes.push("state.routes: coerced to []");
  }

  const routeStyleCandidate = (base as any).routeStyle;
  const routeStyle =
    routeStyleCandidate && typeof routeStyleCandidate === "object" && !Array.isArray(routeStyleCandidate)
      ? { ...routeStyleCandidate }
      : {};
  if (!routeStyleCandidate || typeof routeStyleCandidate !== "object" || Array.isArray(routeStyleCandidate)) {
    notes.push("state.routeStyle: coerced to {}");
  }

  if (DEV_MODE && notes.length) {
    console.warn("[projects] Sanitized project state for API:", notes.join("; "));
  }

  return {
    ...base,
    routes,
    routeStyle,
  };
}

function withSanitizedState(
  patch: Partial<Pick<ProjectDTO, "name" | "state">>
): Partial<Pick<ProjectDTO, "name" | "state">> {
  if (!("state" in patch)) return patch;
  return {
    ...patch,
    state: sanitizeProjectStateForApi((patch as any).state),
  };
}

function mergeProjectPatch(previous: ProjectUpdatePatch, next: ProjectUpdatePatch): ProjectUpdatePatch {
  const merged: ProjectUpdatePatch = { ...previous };

  if ("state" in next) {
    if (previous.state && next.state) {
      merged.state = { ...previous.state, ...next.state };
    } else {
      merged.state = next.state;
    }
  }

  if (typeof next.name === "string" && next.name.trim() !== "") {
    merged.name = next.name;
  }

  return merged;
}

async function sendPendingProjectUpdate(id: string, pending: PendingProjectUpdate): Promise<void> {
  if (pending.timer) {
    clearTimeout(pending.timer);
  }
  pendingProjectUpdates.delete(id);
  try {
    const result = await updateProject(id, pending.merged);
    pending.resolvers.forEach((resolve) => resolve(result));
  } catch (error) {
    pending.rejecters.forEach((reject) => reject(error));
  }
}

// ---- API ----
export async function createProject(
  name?: string,
  state?: any,
  sourceOfTruth: SourceOfTruth = "netbox",
  opts?: { sotdbSiteId?: number; sotdbLocationIds?: number[] }
): Promise<ProjectDTO> {
  const normalizedName = name?.trim();
  const payload: {
    name?: string;
    state?: any;
    sourceOfTruth?: SourceOfTruth;
    sotdbSiteId?: number;
    sotdbLocationIds?: number[];
  } = {};
  if (normalizedName) payload.name = normalizedName;
  if (state !== undefined) payload.state = sanitizeProjectStateForApi(state);
  payload.sourceOfTruth = sourceOfTruth;
  if (opts?.sotdbSiteId) payload.sotdbSiteId = opts.sotdbSiteId;
  if (opts?.sotdbLocationIds?.length) payload.sotdbLocationIds = opts.sotdbLocationIds;

  const res = await fetch(BASE, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: safeJsonStringify(payload, "projects.createProject"),
  });
  if (!res.ok) {
    throw new Error(await extractErr(res, "Creating project failed"));
  }
  return res.json();
}

export async function getProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErr(res, "Loading project failed"));
  return res.json();
}

export async function exportProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}/export`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErr(res, "Exporting project failed"));
  return res.json();
}

export async function listProjects(includeDetails = false): Promise<ProjectSummary[]> {
  const res = await fetch(`${BASE}?include_details=${includeDetails ? "true" : "false"}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Listing projects failed"));
  return res.json();
}

export async function importProjectFromJSON(file: File): Promise<ProjectDTO> {
  const text = await file.text();
  const res = await fetch(`${BASE}/import`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: text, // send the file contents directly
  });
  if (!res.ok) throw new Error(await extractErr(res, "Importing project failed"));
  return res.json();
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`${BASE}/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Deleting project failed"));
}

export async function updateProject(
  id: string,
  patch: ProjectUpdatePatch
): Promise<ProjectDTO> {
  const sanitized = withSanitizedState(patch);
  const res = await fetch(`${BASE}/${id}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: safeJsonStringify(sanitized, "projects.updateProject"),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Updating project failed"));
  return res.json();
}

export function updateProjectDebounced(
  id: string,
  patch: ProjectUpdatePatch,
  opts?: { flush?: boolean }
): Promise<ProjectDTO> {
  return new Promise<ProjectDTO>((resolve, reject) => {
    const pending = pendingProjectUpdates.get(id) ?? {
      timer: null,
      merged: {},
      resolvers: [],
      rejecters: [],
    };

    pending.merged = mergeProjectPatch(pending.merged, patch);
    pending.resolvers.push(resolve);
    pending.rejecters.push(reject);
    pendingProjectUpdates.set(id, pending);

    if (opts?.flush) {
      void sendPendingProjectUpdate(id, pending);
      return;
    }

    if (pending.timer) {
      clearTimeout(pending.timer);
    }
    pending.timer = setTimeout(() => {
      void sendPendingProjectUpdate(id, pending);
    }, PROJECT_UPDATE_DEBOUNCE_MS);
  });
}

export function flushProjectUpdate(id: string): Promise<ProjectDTO> | undefined {
  const pending = pendingProjectUpdates.get(id);
  if (!pending) return undefined;
  return new Promise<ProjectDTO>((resolve, reject) => {
    pending.resolvers.push(resolve);
    pending.rejecters.push(reject);
    void sendPendingProjectUpdate(id, pending);
  });
}

export async function heartbeatPresence(projectId: string): Promise<PresenceEntry[]> {
  const res = await fetch(`${BASE}/${projectId}/presence`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Presence heartbeat failed"));
  return res.json();
}

export async function fetchPresence(projectId: string): Promise<PresenceEntry[]> {
  const res = await fetch(`${BASE}/${projectId}/presence`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Fetching presence failed"));
  return res.json();
}

// ---- Delta Sync Types & API (Phase 1 Collaboration) ----

/**
 * Represents a change to a single entity (device, connection, vertex, etc.)
 */
export type EntityChange = {
  op: "add" | "update" | "delete";
  entityId: string;
  entity?: any; // Full entity for add/update, undefined for delete
  canvas?: string; // Canvas context for multi-canvas state (e.g., "master", "video", "audio")
};

/**
 * Delta response for efficient sync.
 *
 * Returns either:
 * - fullState: Complete project state (client too far behind)
 * - changes: Granular changes by entity type
 */
export type ProjectDelta = {
  version: number;
  fullState?: ProjectStateV1; // Fallback if client too far behind
  changes?: {
    devices?: EntityChange[];
    connections?: EntityChange[];
    deviceVertices?: EntityChange[];
    routes?: EntityChange[];
    cables?: EntityChange[];
    rackLayout?: EntityChange[];
  };
};

/**
 * Fetch delta changes since a specific version.
 *
 * Returns null if client is up to date (204 response).
 * Returns ProjectDelta with either fullState or changes.
 *
 * This reduces network traffic by ~85% compared to full state fetches.
 */
export async function getProjectDelta(
  projectId: string,
  sinceVersion: number
): Promise<ProjectDelta | null> {
  const res = await fetch(
    `${BASE}/${projectId}/delta?since_version=${sinceVersion}`,
    {
      method: "GET",
      headers: authHeaders(),
    }
  );

  // 204 No Content means client is up to date
  if (res.status === 204) {
    return null;
  }

  if (!res.ok) {
    throw new Error(await extractErr(res, "Fetching project delta failed"));
  }

  return res.json();
}

// ---- Phase 2: Operational Transform Types & API ----

/**
 * Server operation record (from GET /operations endpoint)
 */
export type ServerOperation = {
  id: string;
  op_type: string;
  target_id: string;
  canvas: string | null;
  payload: Record<string, any>;
  user_id: string;
  client_seq: number;
  server_seq: number;
  base_version: number;
  timestamp: string | null;
};

/**
 * Response from GET /operations endpoint
 */
export type OperationsResponse = {
  operations: ServerOperation[];
  currentVersion: number;
};

/**
 * Fetch operations applied to a project since a specific version.
 *
 * Useful for clients that need to catch up on missed operations
 * without fetching full state.
 */
export async function getProjectOperations(
  projectId: string,
  sinceVersion: number = 0
): Promise<OperationsResponse> {
  const res = await fetch(
    `${BASE}/${projectId}/operations?since_version=${sinceVersion}`,
    {
      method: "GET",
      headers: authHeaders(),
    }
  );

  if (!res.ok) {
    throw new Error(await extractErr(res, "Fetching operations failed"));
  }

  return res.json();
}
