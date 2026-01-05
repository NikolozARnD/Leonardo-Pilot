import { getSessionProjectId } from "../lib/projectSession";
import type { NetboxState } from "../store/useStore";

const PREFIX = "leonardo_netbox_registry_v2";

const storageKey = (projectId?: string | null) =>
  projectId ? `${PREFIX}_${projectId}` : `${PREFIX}_global`;

type PersistedNetboxState = { netbox: NetboxState; savedAt: number };

export function loadNetboxState(projectId?: string | null): PersistedNetboxState | null {
  const pid = projectId ?? getSessionProjectId();
  const key = storageKey(pid);
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.netbox || typeof parsed.netbox !== "object") return null;
    return { netbox: parsed.netbox as NetboxState, savedAt: Number(parsed.savedAt) || 0 };
  } catch {
    return null;
  }
}

export function saveNetboxState(netbox: NetboxState, projectId?: string | null) {
  const pid = projectId ?? getSessionProjectId();
  const key = storageKey(pid);
  try {
    if (typeof window === "undefined") return;
    const payload: PersistedNetboxState = { netbox, savedAt: Date.now() };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}
