// frontend/src/lib/cables.ts
import { getUserId } from "./userId"; // if you don't have this yet, ping me or inline a local getUserId()
const BASE = "/api/projects";

function authHeaders() {
  return { "X-User-Id": getUserId() };
}

export type PortEndpoint = {
  deviceId: string;
  portId?: string | null;
  portName?: string | null;
};

export type CableRecord = {
  label: string;           // e.g., DV0001
  prefix: string;          // e.g., DV
  number: number;          // e.g., 1
  connectionType: string;  // "SDI" | "IP" | ...
  a: PortEndpoint;
  b: PortEndpoint;
  notes?: string | null;
  createdAt: string;
};

export async function previewNextLabel(projectId: string, prefix: string) {
  const res = await fetch(`${BASE}/${projectId}/labels/preview?prefix=${encodeURIComponent(prefix)}`, {
    headers: { ...authHeaders() },
  });
  if (!res.ok) throw new Error(`previewNextLabel failed: ${res.status}`);
  return res.json() as Promise<{ label: string; number: number }>;
}

export async function listCables(projectId: string) {
  const res = await fetch(`${BASE}/${projectId}/cables`, { headers: { ...authHeaders() } });
  if (!res.ok) throw new Error(`listCables failed: ${res.status}`);
  return res.json() as Promise<CableRecord[]>;
}

export async function allocateCable(
  projectId: string,
  connectionType: string,
  a: PortEndpoint,
  b: PortEndpoint,
  opts?: { prefix?: string; customLabel?: string; notes?: string }
) {
  const res = await fetch(`${BASE}/${projectId}/cables`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ connectionType, a, b, ...opts }),
  });
  if (!res.ok) throw new Error(`allocateCable failed: ${res.status}`);
  return res.json() as Promise<CableRecord>;
}

export async function renameCable(projectId: string, currentLabel: string, newLabel: string, notes?: string) {
  const res = await fetch(`${BASE}/${projectId}/cables/${encodeURIComponent(currentLabel)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ newLabel, notes }),
  });
  if (!res.ok) throw new Error(`renameCable failed: ${res.status}`);
  return res.json() as Promise<CableRecord>;
}
