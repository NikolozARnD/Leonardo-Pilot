// Local registry helpers for Device Type metadata and bay templates
// The NetBox proxy may not expose every field we need (role, height, bay templates),
// so we persist lightweight extras in localStorage keyed by device-type id/slug.

export type DeviceTypeRole = "parent" | "child" | "neither";

export type DeviceBayTemplate = {
  id: string;
  name: string;
  position: number;
};

export type DeviceTypeExtras = {
  deviceTypeId?: string | number;
  slug?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  uHeight?: number | null;
  deviceTypeRole?: DeviceTypeRole;
  comments?: string | null;
  bays?: DeviceBayTemplate[];
  localOnly?: boolean;
};

const STORAGE_KEY = "leo.deviceTypeExtras";

function loadAll(): DeviceTypeExtras[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as DeviceTypeExtras[];
  } catch {
    return [];
  }
}

function persist(rows: DeviceTypeExtras[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // ignore
  }
}

export function loadDeviceTypeExtrasMap(): Record<string, DeviceTypeExtras> {
  const map: Record<string, DeviceTypeExtras> = {};
  for (const row of loadAll()) {
    const key = deviceTypeKey(row);
    if (key) map[key] = row;
  }
  return map;
}

export function deviceTypeKey(row: { id?: number; slug?: string | null; model?: string | null } | DeviceTypeExtras) {
  if (!row) return "";
  if (row.id !== undefined && row.id !== null) return String((row as any).id);
  if ((row as any).deviceTypeId !== undefined && (row as any).deviceTypeId !== null) {
    return String((row as any).deviceTypeId);
  }
  if ((row as any).slug) return String((row as any).slug);
  if ((row as any).model) return String((row as any).model);
  return "";
}

export function upsertDeviceTypeExtras(input: DeviceTypeExtras) {
  const rows = loadAll();
  const key = deviceTypeKey(input);
  const next = rows.filter((r) => deviceTypeKey(r) && deviceTypeKey(r) !== key);
  next.push({ ...input });
  persist(next);
}

export function mergeExtras<T extends { id?: number; slug?: string | null; model?: string | null }>(
  list: T[],
  extrasMap: Record<string, DeviceTypeExtras>
): Array<T & DeviceTypeExtras> {
  return list.map((row) => {
    const key = deviceTypeKey(row);
    const extra = key ? extrasMap[key] : undefined;
    return { ...row, ...extra } as T & DeviceTypeExtras;
  });
}

