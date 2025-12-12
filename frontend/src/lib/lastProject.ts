const KEY = "leonardo:lastProject";

export function loadLastProject(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveLastProject(id: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (!id) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, id);
  } catch {
    // ignore
  }
}
