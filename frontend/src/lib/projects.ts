// frontend/src/lib/projects.ts
import { API_ROOT, authHeaders } from "../components/lib/auth";
import { safeJsonStringify } from "./assertSerializable";
import type { MultiCanvasState } from "./editor";
import type { RackLayoutState } from "./racks";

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
};

export type ProjectSummary = {
  id: string;
  name?: string | null;
  ownerId?: string | null;
  sharedWith?: string[];
  createdAt: string;
  updatedAt: string;
  stateSummary?: { deviceCount?: number; connectionCount?: number } | null;
};

export type PresenceEntry = { userId: string; lastSeen: string };

// ---- Constants ----
const BASE = `${API_ROOT}/projects`;
const DEV_MODE = typeof process !== "undefined" && process.env?.NODE_ENV !== "production";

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

// ---- API ----
export async function createProject(name?: string, state?: any): Promise<ProjectDTO> {
  const normalizedName = name?.trim();
  const payload: { name?: string; state?: any } = {};
  if (normalizedName) payload.name = normalizedName;
  if (state !== undefined) payload.state = sanitizeProjectStateForApi(state);

  const res = await fetch(BASE, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: safeJsonStringify(payload, "projects.createProject"),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => "");
    throw new Error(`createProject failed: ${res.status} ${details}`.trim());
  }
  return res.json();
}

export async function getProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`getProject failed: ${res.status}`);
  return res.json();
}

export async function exportProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}/export`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`exportProject failed: ${res.status}`);
  return res.json();
}

export async function listProjects(includeDetails = false): Promise<ProjectSummary[]> {
  const res = await fetch(`${BASE}?include_details=${includeDetails ? "true" : "false"}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`listProjects failed: ${res.status}`);
  return res.json();
}

export async function importProjectFromJSON(file: File): Promise<ProjectDTO> {
  const text = await file.text();
  const res = await fetch(`${BASE}/import`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: text, // send the file contents directly
  });
  if (!res.ok) throw new Error(`importProject failed: ${res.status}`);
  return res.json();
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`${BASE}/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`deleteProject failed: ${res.status}`);
}

export async function updateProject(
  id: string,
  patch: Partial<Pick<ProjectDTO, "name" | "state">>
): Promise<ProjectDTO> {
  const sanitized = withSanitizedState(patch);
  const res = await fetch(`${BASE}/${id}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: safeJsonStringify(sanitized, "projects.updateProject"),
  });
  if (!res.ok) throw new Error(`updateProject failed: ${res.status}`);
  return res.json();
}

export async function heartbeatPresence(projectId: string): Promise<void> {
  const res = await fetch(`${BASE}/${projectId}/presence`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`presence heartbeat failed: ${res.status}`);
}

export async function fetchPresence(projectId: string): Promise<PresenceEntry[]> {
  const res = await fetch(`${BASE}/${projectId}/presence`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`presence fetch failed: ${res.status}`);
  return res.json();
}
