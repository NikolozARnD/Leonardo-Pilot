// frontend/src/lib/projects.ts
import { API_ROOT, authHeaders } from "../components/lib/auth";

// ---- Types ----
export type ProjectDTO = {
  id: string;
  name?: string | null;
  ownerId?: string | null;
  createdAt: string;
  updatedAt: string;
  state: {
    devices: any[];
    connections: any[];
    policy: string;
  };
};

// ---- Constants ----
const BASE = `${API_ROOT}/projects`;

// ---- API ----
export async function createProject(name?: string): Promise<ProjectDTO> {
  const res = await fetch(BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`createProject failed: ${res.status}`);
  return res.json();
}

export async function getProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, { headers: { ...authHeaders() } });
  if (!res.ok) throw new Error(`getProject failed: ${res.status}`);
  return res.json();
}

export async function exportProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}/export`, { headers: { ...authHeaders() } });
  if (!res.ok) throw new Error(`exportProject failed: ${res.status}`);
  return res.json();
}

export async function importProjectFromJSON(file: File): Promise<ProjectDTO> {
  const text = await file.text();
  const res = await fetch(`${BASE}/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: text, // send the file contents directly
  });
  if (!res.ok) throw new Error(`importProject failed: ${res.status}`);
  return res.json();
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`${BASE}/${id}`, {
    method: "DELETE",
    headers: { ...authHeaders() },
  });
  if (!res.ok) throw new Error(`deleteProject failed: ${res.status}`);
}

export async function updateProject(
  id: string,
  patch: Partial<Pick<ProjectDTO, "name" | "state">>
): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`updateProject failed: ${res.status}`);
  return res.json();
}
