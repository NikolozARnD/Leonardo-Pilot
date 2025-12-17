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

// ---- API ----
export async function createProject(name?: string, state?: any): Promise<ProjectDTO> {
  const normalizedName = name?.trim();
  const payload: { name?: string; state?: any } = {};
  if (normalizedName) payload.name = normalizedName;
  if (state !== undefined) payload.state = state;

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
  const res = await fetch(`${BASE}/${id}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: safeJsonStringify(patch, "projects.updateProject"),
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
