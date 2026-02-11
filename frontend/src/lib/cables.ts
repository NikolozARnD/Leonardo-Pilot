// frontend/src/lib/cables.ts
import { API_ROOT, authHeaders } from "../components/lib/auth";
const BASE = `${API_ROOT}/projects`;

async function extractErr(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try { const j = JSON.parse(text); if (j && typeof j.detail === "string") return j.detail; } catch {}
  return text || `${fallback} (${res.status})`;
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
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Preview label failed"));
  return res.json() as Promise<{ label: string; number: number }>;
}

export async function listCables(projectId: string) {
  const res = await fetch(`${BASE}/${projectId}/cables`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErr(res, "Listing cables failed"));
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
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ connectionType, a, b, ...opts }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Allocating cable failed"));
  return res.json() as Promise<CableRecord>;
}

export async function renameCable(projectId: string, currentLabel: string, newLabel: string, notes?: string) {
  const res = await fetch(`${BASE}/${projectId}/cables/${encodeURIComponent(currentLabel)}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ newLabel, notes }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Renaming cable failed"));
  return res.json() as Promise<CableRecord>;
}

export async function deleteCable(projectId: string, label: string) {
  const res = await fetch(`${BASE}/${projectId}/cables/${encodeURIComponent(label)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok && res.status !== 404) throw new Error(await extractErr(res, "Deleting cable failed"));
  return res.json() as Promise<{ deleted: string }>;
}

export async function bulkDeleteCables(projectId: string, labels: string[]) {
  const res = await fetch(`${BASE}/${projectId}/cables/bulk-delete`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ labels }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Bulk deleting cables failed"));
  return res.json() as Promise<{ deleted: string[] }>;
}

export type BulkCableItem = {
  connectionType: string;
  a: PortEndpoint;
  b: PortEndpoint;
  label?: string;
  prefix?: string;
  notes?: string;
};

export async function bulkRegisterCables(projectId: string, cables: BulkCableItem[]) {
  const res = await fetch(`${BASE}/${projectId}/cables/bulk`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ cables }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Bulk registering cables failed"));
  return res.json() as Promise<CableRecord[]>;
}
