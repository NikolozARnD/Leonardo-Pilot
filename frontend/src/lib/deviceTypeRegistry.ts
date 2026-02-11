// Local registry helpers for Device Type metadata and bay templates
// The NetBox proxy may not expose every field we need (role, height, bay templates),
// so we persist lightweight extras in localStorage keyed by device-type id/slug.

export type SubdeviceRole = "parent" | "child" | "neither";

export type DeviceBayTemplate = {
  id: string;
  name: string;
  position?: number;
};

export type ModuleBayTemplate = {
  id: string;
  name: string;
  position?: number;
};

export type DeviceTypeExtras = {
  id?: number;
  deviceTypeId?: string | number;
  slug?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  uHeight?: number | null;
  deviceTypeRole?: SubdeviceRole;
  comments?: string | null;
  deviceBays?: DeviceBayTemplate[];
  moduleBays?: ModuleBayTemplate[];
  bays?: DeviceBayTemplate[];
  localOnly?: boolean;
};

const STORAGE_KEY = "leo.deviceTypeExtras";
const DEFAULT_PROJECT_KEY = "default";

function storageKeyForProject(projectId?: string | null) {
  return `${STORAGE_KEY}:${projectId || DEFAULT_PROJECT_KEY}`;
}

function loadAll(projectId?: string | null): DeviceTypeExtras[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKeyForProject(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((row) => {
      if (!row || typeof row !== "object") return row;
      const deviceBays = row.deviceBays ?? row.bays;
      return { ...row, deviceBays } as DeviceTypeExtras;
    }) as DeviceTypeExtras[];
  } catch {
    return [];
  }
}

function persist(rows: DeviceTypeExtras[], projectId?: string | null) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKeyForProject(projectId), JSON.stringify(rows));
  } catch {
    // ignore
  }
}

export function loadDeviceTypeExtrasMap(projectId?: string | null): Record<string, DeviceTypeExtras> {
  const map: Record<string, DeviceTypeExtras> = {};
  for (const row of loadAll(projectId)) {
    const key = deviceTypeKey(row);
    if (key) map[key] = row;
  }
  return map;
}

export function saveDeviceTypeExtrasMap(
  extrasMap: Record<string, DeviceTypeExtras>,
  projectId?: string | null,
) {
  persist(Object.values(extrasMap), projectId);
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

export function upsertDeviceTypeExtras(input: DeviceTypeExtras, projectId?: string | null) {
  const rows = loadAll(projectId);
  const key = deviceTypeKey(input);
  const next = rows.filter((r) => deviceTypeKey(r) && deviceTypeKey(r) !== key);
  next.push({ ...input });
  persist(next, projectId);
}

export function clearDeviceTypeExtrasMap(projectId?: string | null) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(storageKeyForProject(projectId));
  } catch {
    // ignore
  }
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
