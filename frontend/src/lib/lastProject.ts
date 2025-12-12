export type ProjectPointer = { id: string; source: "remote" | "local" };

const KEY = "leonardo:lastProject";

export function loadLastProject(): ProjectPointer | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ProjectPointer) : null;
  } catch {
    return null;
  }
}

export function saveLastProject(pointer: ProjectPointer | null) {
  if (typeof window === "undefined") return;
  try {
    if (!pointer) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(pointer));
  } catch {
    // ignore
  }
}

