import { API_ROOT, authHeaders } from "../components/lib/auth";
import type { ProjectDTO } from "./projects";

async function extractErr(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try { const j = JSON.parse(text); if (j && typeof j.detail === "string") return j.detail; } catch {}
  return text || `${fallback} (${res.status})`;
}

export type LocalProjectSummary = {
  id: string;
  name: string;
  filename: string;
  updatedAt: string;
};

const BASE = `${API_ROOT}/local-projects`;

export async function listLocalProjects(): Promise<LocalProjectSummary[]> {
  const res = await fetch(BASE, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErr(res, "Listing projects failed"));
  return res.json();
}

export async function getLocalProject(id: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErr(res, "Loading project failed"));
  const proj = await res.json();
  return { ...proj, storage: "local" } as ProjectDTO;
}

export async function createLocalProject(name: string): Promise<ProjectDTO> {
  const res = await fetch(BASE, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Creating project failed"));
  const proj = await res.json();
  return { ...proj, storage: "local" } as ProjectDTO;
}

export async function saveLocalProject(id: string, project: ProjectDTO): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}`, {
    method: "PUT",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ project }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Saving project failed"));
  const proj = await res.json();
  return { ...proj, storage: "local" } as ProjectDTO;
}

export async function renameLocalProject(id: string, name: string): Promise<ProjectDTO> {
  const res = await fetch(`${BASE}/${id}/rename`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await extractErr(res, "Renaming project failed"));
  const proj = await res.json();
  return { ...proj, storage: "local" } as ProjectDTO;
}

