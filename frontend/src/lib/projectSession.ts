// src/lib/projectSession.ts
const KEY = "leonardo:projectId";

export function getSessionProjectId(): string | null {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}

export function setSessionProjectId(id: string | null) {
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {}
}
