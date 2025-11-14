// frontend/src/lib/projects.ts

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
const BASE = "/api/projects"; // nginx proxies this to the backend

// ---- Stable per-browser userId + X-User-Id header (3.2) ----
const USER_KEY = "leonardo:userId";

function getUserId(): string {
  try {
    let id = localStorage.getItem(USER_KEY);
    if (!id) {
      // Prefer crypto.randomUUID if available
      // @ts-ignore
      id = typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
      localStorage.setItem(USER_KEY, id);
    }
    return id;
  } catch {
    // Fallback if storage is blocked
    // @ts-ignore
    return typeof crypto !== "undefined" && (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : Math.random().toString(36).slice(2);
  }
}

function authHeaders() {
  return { "X-User-Id": getUserId() };
}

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
