import type { NetboxState } from "../store/useStore";

const KEY = "leonardo_netbox_registry_v1";

type PersistedNetboxState = { netbox: NetboxState; savedAt: number };

export function loadNetboxState(): PersistedNetboxState | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(KEY) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.netbox || typeof parsed.netbox !== "object") return null;
    return { netbox: parsed.netbox as NetboxState, savedAt: Number(parsed.savedAt) || 0 };
  } catch {
    return null;
  }
}

export function saveNetboxState(netbox: NetboxState) {
  try {
    if (typeof window === "undefined") return;
    const payload: PersistedNetboxState = { netbox, savedAt: Date.now() };
    window.localStorage.setItem(KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}
