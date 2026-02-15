import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { API_ROOT, authHeaders } from "../components/lib/auth";
import {
  fetchNetboxDeviceTypes,
  fetchNetboxLocations,
  fetchNetboxManufacturers,
  fetchNetboxRacks,
  fetchNetboxRoles,
  fetchNetboxSites,
  fetchNetboxBayParents,
  type NetboxDeviceType,
  type NetboxLocation,
  type NetboxManufacturer,
  type NetboxRack,
  type NetboxRole,
  type NetboxSite,
  type NetboxBayOccupancy,
  netboxSync,
  type NetboxSyncResult,
} from "../lib/api";
import {
  deviceTypeKey,
  loadDeviceTypeExtrasMap,
  saveDeviceTypeExtrasMap,
  type DeviceTypeExtras,
} from "../lib/deviceTypeRegistry";
import { initialNetboxSavedAt, useStore, type NetboxState } from "../store/useStore";
import { getSessionProjectId } from "../lib/projectSession";
import { loadNetboxState } from "../state/netboxPersistence";

/**
 * Check whether NetBox integration has been activated by the user
 * (double-click: first click unlocks, second click syncs).
 * All eager fetching and background refreshing is suppressed until this
 * returns `true`, keeping Leonardo fully independent of NetBox by default.
 */
function isNetboxActivated(): boolean {
  return useStore.getState().ui.netboxActivated === true;
}

type DatasetCache<T> = { data: T[]; lastFetchedAt: number };

export type NetboxSyncTotals = {
  sites: number;
  locations: number;
  racks: number;
  devices: number;
  cables: number;
};

type RegistryExpectedCounts = {
  sites?: number;
  locations?: number;
  racks?: number;
};

// Increased TTL from 30s to 5 minutes to reduce unnecessary re-fetches
// Static data like manufacturers, device types, roles rarely change
const TTL_MS = 5 * 60 * 1000; // 5 minutes
const NETBOX_REGISTRY_WAIT_INTERVAL_MS = 1_000;
const NETBOX_REGISTRY_WAIT_TIMEOUT_MS = 180_000;

type RegistryTotals = {
  siteCount: number;
  locationCount: number;
  rackCount: number;
};

export type BayOccupancySummary = {
  deviceId: number;
  deviceBaysTotal: number;
  deviceBaysUsed: number;
  moduleBaysTotal: number;
  moduleBaysUsed: number;
};

export type BayChildDeviceSummary = {
  parentNetboxDeviceId: number;
  bayId: number | null;
  bayName: string | null;
  bayType: "device" | "module" | null;
  occupantNetboxDeviceId: number;
  occupantName: string;
  occupantRoleSlug?: string | null;
  occupantRoleName?: string | null;
  occupantManufacturerName?: string | null;
  occupantModel?: string | null;
};

export type BayInstallationInfo = {
  parentId: number;
  parentName: string | null;
  bayName: string | null;
  bayPosition: number | null;
};

type WaitForRegistryTotalsArgs = {
  projectId: string;
  expectedSiteCount: number;
  expectedLocationCount: number;
  expectedRackCount: number;
  siteSlug?: string;
  timeoutMs?: number;
  intervalMs?: number;
};

const registryCache: {
  sites: DatasetCache<NetboxSite>;
  roles: DatasetCache<NetboxRole>;
  manufacturers: DatasetCache<NetboxManufacturer>;
  deviceTypes: DatasetCache<NetboxDeviceType>;
  locationsBySiteSlug: Map<string, DatasetCache<NetboxLocation>>;
  racksBySiteLocation: Map<string, DatasetCache<NetboxRack>>;
} = {
  sites: { data: [], lastFetchedAt: 0 },
  roles: { data: [], lastFetchedAt: 0 },
  manufacturers: { data: [], lastFetchedAt: 0 },
  deviceTypes: { data: [], lastFetchedAt: 0 },
  locationsBySiteSlug: new Map(),
  racksBySiteLocation: new Map(),
};

const ALL_LOCATIONS_KEY = "__all__";

const inflight = new Map<string, Promise<any>>();

let cachePrimedFromStore = false;
let cacheProjectId: string | null = null;
let registryInitializedFor: string | null = null;
let registryInitializer: Promise<void> | null = null;

const EMPTY_NETBOX_STATE = {
  sites: [],
  locations: [],
  racks: [],
  roles: [],
  manufacturers: [],
  deviceTypes: [],
  locationsLoadedForSiteSlug: null,
  racksLoadedForKey: null,
} satisfies NetboxState;

function resetRegistryCache() {
  registryCache.sites = { data: [], lastFetchedAt: 0 };
  registryCache.roles = { data: [], lastFetchedAt: 0 };
  registryCache.manufacturers = { data: [], lastFetchedAt: 0 };
  registryCache.deviceTypes = { data: [], lastFetchedAt: 0 };
  registryCache.locationsBySiteSlug.clear();
  registryCache.racksBySiteLocation.clear();
}

function primeCacheFromStore() {
  const currentProjectId = getSessionProjectId();
  if (cacheProjectId !== currentProjectId) {
    resetRegistryCache();
    cachePrimedFromStore = false;
    cacheProjectId = currentProjectId;
    registryInitializedFor = null;
    registryInitializer = null;
    useStore.setState((state) => ({ ...state, netbox: { ...EMPTY_NETBOX_STATE } }));
  }
  if (cachePrimedFromStore) return;
  cachePrimedFromStore = true;

  // Only hydrate cached NetBox data if the user has activated NetBox integration.
  // This keeps Leonardo fully independent at startup.
  if (!isNetboxActivated()) return;

  const persisted = loadNetboxState(currentProjectId);
  if (persisted) {
    useStore.setState((state) => ({
      ...state,
      netbox: { ...EMPTY_NETBOX_STATE, ...persisted.netbox },
    }));
  }
  const netbox = { ...EMPTY_NETBOX_STATE, ...(persisted?.netbox ?? useStore.getState().netbox) };
  const hydratedAt = (persisted?.savedAt ?? initialNetboxSavedAt) || Date.now();

  if ((netbox.sites ?? []).length) {
    registryCache.sites = { data: netbox.sites, lastFetchedAt: hydratedAt };
  }
  if ((netbox.roles ?? []).length) {
    registryCache.roles = { data: netbox.roles, lastFetchedAt: hydratedAt };
  }
  if ((netbox.manufacturers ?? []).length) {
    registryCache.manufacturers = { data: netbox.manufacturers, lastFetchedAt: hydratedAt };
  }
  if ((netbox.deviceTypes ?? []).length) {
    registryCache.deviceTypes = { data: netbox.deviceTypes, lastFetchedAt: hydratedAt };
  }
  const normalizedLocationsKey = netbox.locationsLoadedForSiteSlug
    ? normalizeSiteKey(netbox.locationsLoadedForSiteSlug)
    : null;

  if ((netbox.locations ?? []).length && normalizedLocationsKey) {
    registryCache.locationsBySiteSlug.set(normalizedLocationsKey, {
      data: netbox.locations,
      lastFetchedAt: hydratedAt,
    });
    if (normalizedLocationsKey !== ALL_LOCATIONS_KEY) {
      registryCache.locationsBySiteSlug.set(ALL_LOCATIONS_KEY, {
        data: netbox.locations,
        lastFetchedAt: hydratedAt,
      });
    }
  }
  if (normalizedLocationsKey && normalizedLocationsKey !== netbox.locationsLoadedForSiteSlug) {
    useStore.setState((state) => ({
      ...state,
      netbox: { ...state.netbox, locationsLoadedForSiteSlug: normalizedLocationsKey },
    }));
  }
  if ((netbox.racks ?? []).length && netbox.racksLoadedForKey) {
    registryCache.racksBySiteLocation.set(netbox.racksLoadedForKey, {
      data: netbox.racks,
      lastFetchedAt: hydratedAt,
    });
  }
}

function isStale(lastFetchedAt?: number, ttlMs: number = TTL_MS) {
  if (!lastFetchedAt) return true;
  return Date.now() - lastFetchedAt > ttlMs;
}

type SafeFetchResult<T> = { data: T[]; ok: boolean };

async function safeFetch<T>(fn: () => Promise<T[]>, fallback: T[] = []): Promise<SafeFetchResult<T>> {
  try {
    const rows = await fn();
    return { data: rows || fallback, ok: true };
  } catch (e) {
    if ((e as any)?.name === "AbortError") return { data: fallback, ok: false };
    console.warn("[NetBox] registry reload failed", e);
    return { data: fallback, ok: false };
  }
}

function withInflight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const task = fn().finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task as Promise<T>;
}

const normalizeSiteKey = (site: string) => {
  const raw = (site || "").trim();
  if (!raw) return "";
  const [slug] = raw.split(":");
  return (slug || raw).trim();
};

const dedupeDeviceTypes = (rows: NetboxDeviceType[]) => {
  const seen = new Set<string>();
  const next: NetboxDeviceType[] = [];
  for (const row of rows || []) {
    const id = (row as any)?.id;
    const manufacturerId =
      typeof (row as any)?.manufacturer === "number"
        ? (row as any).manufacturer
        : (row as any)?.manufacturer?.id;
    const fallbackKey = [
      manufacturerId ?? "",
      (row as any)?.model ?? "",
      (row as any)?.slug ?? "",
    ]
      .map((value) => String(value).trim())
      .join("|");
    const key = id != null ? `id:${String(id)}` : `fallback:${fallbackKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(row);
  }
  return next;
};

type RegistryContextValue = ReturnType<typeof buildRegistryApi>;

const NetboxRegistryContext = createContext<RegistryContextValue | null>(null);

function buildRegistryApi() {
  primeCacheFromStore();

  const sites = useStore((s) => s.netbox.sites);
  const locations = useStore((s) => s.netbox.locations);
  const racks = useStore((s) => s.netbox.racks);
  const locationsLoadedForSiteSlug = useStore((s) => s.netbox.locationsLoadedForSiteSlug);
  const racksLoadedForKey = useStore((s) => s.netbox.racksLoadedForKey);
  const roles = useStore((s) => s.netbox.roles);
  const manufacturers = useStore((s) => s.netbox.manufacturers);
  const deviceTypes = useStore((s) => s.netbox.deviceTypes);

  const setNetboxSites = useStore((s) => s.setNetboxSites);
  const setNetboxLocations = useStore((s) => s.setNetboxLocations);
  const setNetboxRacks = useStore((s) => s.setNetboxRacks);
  const setNetboxRoles = useStore((s) => s.setNetboxRoles);
  const setNetboxManufacturers = useStore((s) => s.setNetboxManufacturers);
  const setNetboxDeviceTypes = useStore((s) => s.setNetboxDeviceTypes);
  const setNetboxLocationsLoadedForSiteSlug = useStore(
    (s) => s.setNetboxLocationsLoadedForSiteSlug,
  );
  const setNetboxRacksLoadedForKey = useStore((s) => s.setNetboxRacksLoadedForKey);
  const [isSyncingNetbox, setIsSyncingNetbox] = useState(false);
  const [bayOccupancyByDeviceId, setBayOccupancyByDeviceId] = useState<Record<number, BayOccupancySummary>>({});
  const [bayChildrenByDeviceId, setBayChildrenByDeviceId] = useState<
    Record<number, BayChildDeviceSummary[]>
  >({});
  const [bayInstallationsByChildId, setBayInstallationsByChildId] = useState<
    Record<number, BayInstallationInfo>
  >({});
  const buildAuthedHeaders = useCallback(() => {
    const headers = new Headers(authHeaders());
    const projectId = getSessionProjectId();
    if (projectId && !headers.has("X-Project-Id")) {
      headers.set("X-Project-Id", projectId);
    }
    return headers;
  }, []);

  const initializedRef = useRef(false);
  const projectInitializedRef = useRef<string | null>(registryInitializedFor);
  const lastFetchedRef = useRef({
    sites: registryCache.sites.lastFetchedAt,
    roles: registryCache.roles.lastFetchedAt,
    manufacturers: registryCache.manufacturers.lastFetchedAt,
    deviceTypes: registryCache.deviceTypes.lastFetchedAt,
    locations: new Map<string, number>(),
    racks: new Map<string, number>(),
  });
  const inFlightRef = useRef({
    sites: null as Promise<NetboxSite[]> | null,
    roles: null as Promise<NetboxRole[]> | null,
    manufacturers: null as Promise<NetboxManufacturer[]> | null,
    deviceTypes: null as Promise<NetboxDeviceType[]> | null,
    locations: new Map<string, Promise<NetboxLocation[]>>(),
    racks: new Map<string, Promise<NetboxRack[]>>(),
  });

  const resetNetboxRegistry = useCallback(() => {
    resetRegistryCache();
    inflight.clear();
    cachePrimedFromStore = false;
    registryInitializedFor = null;
    registryInitializer = null;
    setBayOccupancyByDeviceId({});
    setBayChildrenByDeviceId({});
    setBayInstallationsByChildId({});
    lastFetchedRef.current = {
      sites: 0,
      roles: 0,
      manufacturers: 0,
      deviceTypes: 0,
      locations: new Map(),
      racks: new Map(),
    };
    inFlightRef.current = {
      sites: null,
      roles: null,
      manufacturers: null,
      deviceTypes: null,
      locations: new Map(),
      racks: new Map(),
    };
    initializedRef.current = false;
    projectInitializedRef.current = null;
    useStore.setState((state) => ({ ...state, netbox: { ...EMPTY_NETBOX_STATE } }));
  }, []);

  const refreshSites = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxSite[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.sites;
      const current = useStore.getState().netbox.sites;
      const lastFetchedAt = Math.max(
        registryCache.sites.lastFetchedAt,
        lastFetchedRef.current.sites || 0,
      );
      if (!force && registryCache.sites.data.length && !isStale(lastFetchedAt)) {
        if (!(current ?? []).length) setNetboxSites(registryCache.sites.data);
        return registryCache.sites.data;
      }
      if (!force && inFlightRef.current.sites) {
        return inFlightRef.current.sites;
      }

      const task = withInflight("sites", async () => {
        const currentState = useStore.getState().netbox.sites;
        const { data, ok } = await safeFetch(
          () => fetchNetboxSites(500),
          registryCache.sites.data.length ? registryCache.sites.data : (currentState ?? []),
        );
        if (!ok) {
          if (!data.length) return currentState;
          console.warn("[NetBox] sites refresh failed");
          setNetboxSites(data);
          return data;
        }
        const fetchedAt = Date.now();
        registryCache.sites = { data, lastFetchedAt: fetchedAt };
        lastFetchedRef.current.sites = fetchedAt;
        setNetboxSites(data);
        return data;
      });
      inFlightRef.current.sites = task;
      task.finally(() => {
        if (inFlightRef.current.sites === task) inFlightRef.current.sites = null;
      });
      return task;
    },
    [setNetboxSites],
  );

  const refreshRoles = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxRole[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.roles;
      const current = useStore.getState().netbox.roles;
      const lastFetchedAt = Math.max(
        registryCache.roles.lastFetchedAt,
        lastFetchedRef.current.roles || 0,
      );
      if (!force && registryCache.roles.data.length && !isStale(lastFetchedAt)) {
        if (!(current ?? []).length) setNetboxRoles(registryCache.roles.data);
        return registryCache.roles.data;
      }
      if (!force && inFlightRef.current.roles) {
        return inFlightRef.current.roles;
      }

      const task = withInflight("roles", async () => {
        const currentState = useStore.getState().netbox.roles;
        const { data, ok } = await safeFetch(
          () => fetchNetboxRoles(500),
          registryCache.roles.data.length ? registryCache.roles.data : (currentState ?? []),
        );
        if (!ok) {
          if (!data.length) return currentState;
          console.warn("[NetBox] roles refresh failed");
          setNetboxRoles(data);
          return data;
        }
        const fetchedAt = Date.now();
        registryCache.roles = { data, lastFetchedAt: fetchedAt };
        lastFetchedRef.current.roles = fetchedAt;
        setNetboxRoles(data);
        console.debug("[NetBox] roles refreshed", data.length);
        return data;
      });
      inFlightRef.current.roles = task;
      task.finally(() => {
        if (inFlightRef.current.roles === task) inFlightRef.current.roles = null;
      });
      return task;
    },
    [setNetboxRoles],
  );

  const refreshManufacturers = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxManufacturer[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.manufacturers;
      const current = useStore.getState().netbox.manufacturers;
      const lastFetchedAt = Math.max(
        registryCache.manufacturers.lastFetchedAt,
        lastFetchedRef.current.manufacturers || 0,
      );
      if (
        !force &&
        registryCache.manufacturers.data.length &&
        !isStale(lastFetchedAt)
      ) {
        if (!(current ?? []).length) setNetboxManufacturers(registryCache.manufacturers.data);
        return registryCache.manufacturers.data;
      }
      if (!force && inFlightRef.current.manufacturers) {
        return inFlightRef.current.manufacturers;
      }

      const task = withInflight("manufacturers", async () => {
        const currentState = useStore.getState().netbox.manufacturers;
        const { data, ok } = await safeFetch(
          () => fetchNetboxManufacturers(500),
          registryCache.manufacturers.data.length
            ? registryCache.manufacturers.data
            : (currentState ?? []),
        );
        if (!ok) {
          if (!data.length) return currentState;
          console.warn("[NetBox] manufacturers refresh failed");
          setNetboxManufacturers(data);
          return data;
        }
        const fetchedAt = Date.now();
        registryCache.manufacturers = { data, lastFetchedAt: fetchedAt };
        lastFetchedRef.current.manufacturers = fetchedAt;
        setNetboxManufacturers(data);
        return data;
      });
      inFlightRef.current.manufacturers = task;
      task.finally(() => {
        if (inFlightRef.current.manufacturers === task) inFlightRef.current.manufacturers = null;
      });
      return task;
    },
    [setNetboxManufacturers],
  );

  const refreshDeviceTypes = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxDeviceType[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.deviceTypes as NetboxDeviceType[];
      const current = useStore.getState().netbox.deviceTypes;
      const lastFetchedAt = Math.max(
        registryCache.deviceTypes.lastFetchedAt,
        lastFetchedRef.current.deviceTypes || 0,
      );
      if (
        !force &&
        registryCache.deviceTypes.data.length &&
        !isStale(lastFetchedAt)
      ) {
        if (!(current ?? []).length) setNetboxDeviceTypes(registryCache.deviceTypes.data);
        return registryCache.deviceTypes.data;
      }
      if (!force && inFlightRef.current.deviceTypes) {
        return inFlightRef.current.deviceTypes;
      }

      const task = withInflight("deviceTypes", async () => {
        const currentState = useStore.getState().netbox.deviceTypes as NetboxDeviceType[];
        const { data, ok } = await safeFetch(
          () => fetchNetboxDeviceTypes({ include_bays: true }),
          (registryCache.deviceTypes.data as NetboxDeviceType[]).length
            ? (registryCache.deviceTypes.data as NetboxDeviceType[])
            : (currentState ?? []),
        );
        const deduped = dedupeDeviceTypes(data);
        if (!ok) {
          const fallback = deduped.length ? deduped : dedupeDeviceTypes(currentState);
          if (!fallback.length) return currentState;
          console.warn("[NetBox] device types refresh failed");
          setNetboxDeviceTypes(fallback);
          return fallback;
        }
        const fetchedAt = Date.now();
        registryCache.deviceTypes = { data: deduped, lastFetchedAt: fetchedAt };
        lastFetchedRef.current.deviceTypes = fetchedAt;
        setNetboxDeviceTypes(deduped);
        if (deduped.length) {
          const projectId = getSessionProjectId();
          const extrasMap = loadDeviceTypeExtrasMap(projectId);
          let updated = false;
          deduped.forEach((dtype) => {
            const key = deviceTypeKey(dtype);
            if (!key) return;
            const deviceBays = (dtype as any).device_bays as Array<{ id?: number; name?: string; position?: number }>;
            const moduleBays = (dtype as any).module_bays as Array<{ id?: number; name?: string; position?: number }>;
            if (!deviceBays?.length && !moduleBays?.length) return;
            const existing = extrasMap[key] || ({} as DeviceTypeExtras);
            extrasMap[key] = {
              ...existing,
              deviceTypeId: existing.deviceTypeId ?? dtype.id,
              slug: existing.slug ?? dtype.slug,
              model: existing.model ?? dtype.model,
              manufacturer: existing.manufacturer ?? dtype.manufacturer?.name,
              deviceTypeRole: existing.deviceTypeRole ?? ((dtype.subdevice_role as any) || "neither"),
              deviceBays:
                deviceBays?.map((bay) => ({
                  id: String(bay.id ?? bay.name ?? ""),
                  name: bay.name || String(bay.id ?? "Bay"),
                  position: bay.position ?? undefined,
                })) || existing.deviceBays,
              moduleBays:
                moduleBays?.map((bay) => ({
                  id: String(bay.id ?? bay.name ?? ""),
                  name: bay.name || String(bay.id ?? "Module Bay"),
                  position: bay.position ?? undefined,
                })) || existing.moduleBays,
            };
            updated = true;
          });
          if (updated) saveDeviceTypeExtrasMap(extrasMap, projectId);
        }
        return deduped;
      });
      inFlightRef.current.deviceTypes = task;
      task.finally(() => {
        if (inFlightRef.current.deviceTypes === task) inFlightRef.current.deviceTypes = null;
      });
      return task;
    },
    [setNetboxDeviceTypes],
  );

  const refreshBayOccupancy = useCallback(async () => {
    if (!isNetboxActivated()) return {};
    try {
      const res = await fetchNetboxBayParents();
      const next: Record<number, BayOccupancySummary> = {};
      const nextChildren: Record<number, BayChildDeviceSummary[]> = {};
      const nextInstallations: Record<number, BayInstallationInfo> = {};
      const installedMap = res?.installed_by_device_id ?? {};
      Object.entries(installedMap).forEach(([childId, entry]) => {
        const childKey = Number(childId);
        if (!Number.isFinite(childKey)) return;
        nextInstallations[childKey] = {
          parentId: Number(entry?.parent_device_id),
          parentName: entry?.parent_name ?? null,
          bayName: entry?.bay_name ?? null,
          bayPosition: entry?.bay_position ?? null,
        };
      });
      (res.devices || []).forEach((dev) => {
        const parentId = dev.id != null ? Number(dev.id) : null;
        if (parentId == null) return;
        const occ = (dev as any)?.bay_occupancy || (dev as any)?.bayOccupancy;
        if (occ) {
          next[parentId] = {
            deviceId: parentId,
            deviceBaysTotal: Number(occ.device_bays_total ?? occ.deviceBaysTotal ?? 0),
            deviceBaysUsed: Number(occ.device_bays_used ?? occ.deviceBaysUsed ?? 0),
            moduleBaysTotal: Number(occ.module_bays_total ?? occ.moduleBaysTotal ?? 0),
            moduleBaysUsed: Number(occ.module_bays_used ?? occ.moduleBaysUsed ?? 0),
          };
        }

        const children: BayChildDeviceSummary[] = [];
        const deviceBays = ((dev as any)?.device_bays || []) as Array<any>;
        const moduleBays = ((dev as any)?.module_bays || []) as Array<any>;

        deviceBays.forEach((bay) => {
          const occupant =
            bay?.occupied_device || bay?.installed_device || bay?.occupied || bay?.occupant || null;
          if (!occupant) return;
          children.push({
            parentNetboxDeviceId: parentId,
            bayId: bay?.id ?? null,
            bayName: bay?.name ?? null,
            bayType: "device",
            occupantNetboxDeviceId: Number(occupant?.id),
            occupantName:
              occupant?.name ??
              occupant?.display ??
              occupant?.label ??
              `Device ${occupant?.id ?? "?"}`,
            occupantRoleSlug: occupant?.device_role?.slug ?? null,
            occupantRoleName: occupant?.device_role?.name ?? null,
            occupantManufacturerName: occupant?.manufacturer?.name ?? occupant?.manufacturer ?? null,
            occupantModel:
              occupant?.device_type?.model ??
              occupant?.device_type?.name ??
              occupant?.device_type ??
              null,
          });
        });

        moduleBays.forEach((bay) => {
          const occupant = bay?.installed_module || bay?.occupied_module || bay?.occupant || null;
          if (!occupant) return;
          children.push({
            parentNetboxDeviceId: parentId,
            bayId: bay?.id ?? null,
            bayName: bay?.name ?? null,
            bayType: "module",
            occupantNetboxDeviceId: Number(occupant?.id),
            occupantName:
              occupant?.name ??
              occupant?.display ??
              occupant?.label ??
              `Module ${occupant?.id ?? "?"}`,
            occupantRoleSlug: occupant?.role?.slug ?? null,
            occupantRoleName: occupant?.role?.name ?? null,
            occupantManufacturerName: occupant?.manufacturer?.name ?? occupant?.manufacturer ?? null,
            occupantModel:
              occupant?.module_type?.model ??
              occupant?.module_type?.name ??
              occupant?.module_type ??
              null,
          });
        });

        if (children.length) {
          nextChildren[parentId] = children;
        }
      });
      setBayOccupancyByDeviceId(next);
      setBayChildrenByDeviceId(nextChildren);
      setBayInstallationsByChildId(nextInstallations);
      return next;
    } catch (err) {
      console.warn("[NetBox] bay occupancy refresh failed", err);
      return {};
    }
  }, []);

  const filterLocationsForSite = useCallback((rows: NetboxLocation[], siteSlug?: string) => {
    const normalized = (siteSlug || "").trim().toLowerCase();
    if (!normalized) return rows;
    const scoped = rows.filter((loc) => {
      const site = loc.site || (loc as any).site_slug;
      const slug = typeof site === "string" ? site : (site?.slug || (loc as any).site_slug || "").toString();
      const id = (loc.site_id != null ? String(loc.site_id) : "") || (site as any)?.id;
      return (
        (slug && slug.toLowerCase() === normalized) ||
        (id && String(id) === normalized) ||
        (site && typeof site === "object" && (site as any).name?.toLowerCase() === normalized)
      );
    });
    return scoped.length ? scoped : rows;
  }, []);

  const refreshLocations = useCallback(
    async (
      siteSlug?: string,
      { force = false }: { force?: boolean } = {},
    ): Promise<NetboxLocation[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.locations;
      const siteKey = normalizeSiteKey(siteSlug || "");
      const cacheKey = siteKey || ALL_LOCATIONS_KEY;

      const cacheEntry = registryCache.locationsBySiteSlug.get(cacheKey);
      const allCache = registryCache.locationsBySiteSlug.get(ALL_LOCATIONS_KEY);
      const lastFetchedAt = Math.max(
        cacheEntry?.lastFetchedAt ?? 0,
        lastFetchedRef.current.locations.get(cacheKey) ?? 0,
      );
      const allFetchedAt = Math.max(
        allCache?.lastFetchedAt ?? 0,
        lastFetchedRef.current.locations.get(ALL_LOCATIONS_KEY) ?? 0,
      );
      const shouldUseCache = cacheEntry && !force && !isStale(lastFetchedAt);
      const canUseAllCache = !shouldUseCache && allCache && !force && !isStale(allFetchedAt);

      if (shouldUseCache || canUseAllCache) {
        const baseRows = shouldUseCache ? cacheEntry!.data : allCache!.data;
        const filtered = filterLocationsForSite(baseRows, siteKey);
        if (locationsLoadedForSiteSlug !== cacheKey || !shouldUseCache) {
          setNetboxLocations(filtered);
          setNetboxLocationsLoadedForSiteSlug(cacheKey);
        }
        return filtered;
      }
      const inflightLocations = inFlightRef.current.locations.get(cacheKey);
      if (!force && inflightLocations) {
        return inflightLocations;
      }

      const task = withInflight(`locations:${cacheKey}`, async () => {
        const currentLocations = useStore.getState().netbox.locations;
        const { data, ok } = await safeFetch(
          () => fetchNetboxLocations(siteKey || undefined, 500),
          cacheEntry?.data ?? allCache?.data ?? (currentLocations ?? []),
        );
        const filtered = filterLocationsForSite(data, siteKey);
        if (!ok) {
          if (filtered.length) {
            setNetboxLocations(filtered);
            setNetboxLocationsLoadedForSiteSlug(cacheKey);
          }
          console.warn("[NetBox] locations refresh failed");
          return filtered.length ? filtered : currentLocations;
        }
        const fetchedAt = Date.now();
        registryCache.locationsBySiteSlug.set(cacheKey, { data, lastFetchedAt: fetchedAt });
        lastFetchedRef.current.locations.set(cacheKey, fetchedAt);
        if (!siteKey) {
          registryCache.locationsBySiteSlug.set(ALL_LOCATIONS_KEY, { data, lastFetchedAt: fetchedAt });
          lastFetchedRef.current.locations.set(ALL_LOCATIONS_KEY, fetchedAt);
        }
        setNetboxLocations(filtered);
        setNetboxLocationsLoadedForSiteSlug(cacheKey);
        return filtered;
      });
      inFlightRef.current.locations.set(cacheKey, task);
      task.finally(() => {
        if (inFlightRef.current.locations.get(cacheKey) === task) {
          inFlightRef.current.locations.delete(cacheKey);
        }
      });
      return task;
    },
    [filterLocationsForSite, locationsLoadedForSiteSlug, setNetboxLocations, setNetboxLocationsLoadedForSiteSlug],
  );

  const refreshRacks = useCallback(
    async (
      siteSlug: string,
      locationId?: number,
      { force = false }: { force?: boolean } = {},
    ): Promise<NetboxRack[]> => {
      if (!force && !isNetboxActivated()) return useStore.getState().netbox.racks;
      const siteKey = normalizeSiteKey(siteSlug);
      if (!siteKey) return useStore.getState().netbox.racks;
      const key = `${siteKey}:${locationId ?? ""}`;

      const cacheEntry = registryCache.racksBySiteLocation.get(key);
      const lastFetchedAt = Math.max(
        cacheEntry?.lastFetchedAt ?? 0,
        lastFetchedRef.current.racks.get(key) ?? 0,
      );
      const shouldUseCache = cacheEntry && !force && !isStale(lastFetchedAt);
      if (shouldUseCache) {
        if (racksLoadedForKey !== key) {
          setNetboxRacks(cacheEntry.data);
          setNetboxRacksLoadedForKey(key);
        }
        return cacheEntry.data;
      }
      const inflightRacks = inFlightRef.current.racks.get(key);
      if (!force && inflightRacks) {
        return inflightRacks;
      }

      const task = withInflight(`racks:${key}`, async () => {
        const currentRacks = useStore.getState().netbox.racks;
        const { data, ok } = await safeFetch(
          () => fetchNetboxRacks({ site: siteKey, location_id: locationId, limit: 500 }),
          cacheEntry?.data ?? (currentRacks ?? []),
        );
        if (!ok) {
          if (data.length) {
            setNetboxRacks(data);
            setNetboxRacksLoadedForKey(key);
          }
          console.warn("[NetBox] racks refresh failed");
          return data.length ? data : currentRacks;
        }
        const fetchedAt = Date.now();
        registryCache.racksBySiteLocation.set(key, { data, lastFetchedAt: fetchedAt });
        lastFetchedRef.current.racks.set(key, fetchedAt);
        setNetboxRacks(data);
        setNetboxRacksLoadedForKey(key);
        return data;
      });
      inFlightRef.current.racks.set(key, task);
      task.finally(() => {
        if (inFlightRef.current.racks.get(key) === task) {
          inFlightRef.current.racks.delete(key);
        }
      });
      return task;
    },
    [racksLoadedForKey, setNetboxRacks, setNetboxRacksLoadedForKey],
  );

  const refreshAll = useCallback(
    async ({ force = false, siteSlug }: { force?: boolean; siteSlug?: string } = {}) => {
      const siteKey = normalizeSiteKey(siteSlug ?? locationsLoadedForSiteSlug ?? "");
      if (force) {
        resetRegistryCache();
        setNetboxLocationsLoadedForSiteSlug(null);
        setNetboxRacksLoadedForKey(null);
      }
      const [siteRows, roleRows, manufacturerRows, deviceTypeRows] = await Promise.all([
        refreshSites({ force }),
        refreshRoles({ force }),
        refreshManufacturers({ force }),
        refreshDeviceTypes({ force }),
      ]);
      const locationRows = await refreshLocations(siteKey, { force });

      return {
        sites: siteRows,
        roles: roleRows,
        manufacturers: manufacturerRows,
        deviceTypes: deviceTypeRows,
        locations: locationRows,
      };
    },
    [
      locationsLoadedForSiteSlug,
      refreshDeviceTypes,
      refreshLocations,
      refreshManufacturers,
      refreshRoles,
      refreshSites,
      setNetboxLocationsLoadedForSiteSlug,
      setNetboxRacksLoadedForKey,
    ],
  );

  const loadInitialForProject = useCallback(
    async (projectId: string | null, opts?: { force?: boolean }) => {
      // Suppress eager loading until the user explicitly activates NetBox.
      if (!opts?.force && !isNetboxActivated()) {
        return;
      }

      const targetProject = projectId || cacheProjectId || getSessionProjectId();
      if (!targetProject) {
        registryInitializedFor = null;
        initializedRef.current = false;
        return;
      }

      if (!opts?.force && projectInitializedRef.current === targetProject && registryInitializedFor === targetProject) {
        return;
      }

      if (opts?.force || projectInitializedRef.current !== targetProject) {
        resetRegistryCache();
        setNetboxLocationsLoadedForSiteSlug(null);
        setNetboxRacksLoadedForKey(null);
      }

      projectInitializedRef.current = targetProject;
      registryInitializedFor = targetProject;

      if (registryInitializer) {
        await registryInitializer.catch(() => {});
      }

      registryInitializer = (async () => {
        await Promise.all([
          refreshSites({ force: opts?.force }),
          refreshRoles({ force: opts?.force }),
          refreshManufacturers({ force: opts?.force }),
          refreshDeviceTypes({ force: opts?.force }),
        ]);
        if (locationsLoadedForSiteSlug) {
          await refreshLocations(locationsLoadedForSiteSlug, { force: opts?.force });
        }
        if (racksLoadedForKey) {
          const [sitePart, locationPart] = racksLoadedForKey.split(":");
          if (sitePart) {
            await refreshRacks(sitePart, locationPart ? Number(locationPart) : undefined, {
              force: opts?.force,
            });
          }
        }
      })();

      return registryInitializer;
    },
    [
      locationsLoadedForSiteSlug,
      racksLoadedForKey,
      refreshDeviceTypes,
      refreshLocations,
      refreshManufacturers,
      refreshRacks,
      refreshRoles,
      refreshSites,
      setNetboxLocationsLoadedForSiteSlug,
      setNetboxRacksLoadedForKey,
      projectInitializedRef,
    ],
  );

  const syncNetbox = useCallback(
    async (
      options?: Parameters<typeof netboxSync>[0],
    ): Promise<NetboxSyncResult & { totals: NetboxSyncTotals }> => {
      setIsSyncingNetbox(true);
      try {
        const result = await netboxSync(options);
        const totals: NetboxSyncTotals = {
          sites: (result as any)?.sites ?? (result as any)?.totals?.sites ?? 0,
          locations: (result as any)?.locations ?? (result as any)?.totals?.locations ?? 0,
          racks: (result as any)?.racks ?? (result as any)?.totals?.racks ?? 0,
          devices: (result as any)?.devices ?? (result as any)?.totals?.devices ?? 0,
          cables: (result as any)?.cables ?? (result as any)?.totals?.cables ?? 0,
        };
        return { ...result, totals };
      } finally {
        setIsSyncingNetbox(false);
      }
    },
    [],
  );


  const waitForRegistryCountsAfterSync = useCallback(
    async (
      expected: RegistryExpectedCounts,
      opts?: { timeoutMs?: number; pollIntervalMs?: number },
    ) => {
      const timeoutMs = opts?.timeoutMs ?? 45_000;
      const pollIntervalMs = opts?.pollIntervalMs ?? 1_000;
      const start = Date.now();

      setIsSyncingNetbox(true);
      try {
        while (Date.now() - start < timeoutMs) {
          const headers = buildAuthedHeaders();
          const [sitesRes, locationsRes, racksRes] = await Promise.all([
            fetch(`${API_ROOT}/netbox/sites?limit=500`, { headers }),
            fetch(`${API_ROOT}/netbox/locations?limit=500&site=__all__`, { headers }),
            fetch(`${API_ROOT}/netbox/racks?limit=500&site=__all__`, { headers }),
          ]);

          const [sitesData, locationsData, racksData] = await Promise.all([
            sitesRes.json().catch(() => ({})),
            locationsRes.json().catch(() => ({})),
            racksRes.json().catch(() => ({})),
          ]);

          const sitesCount =
            (sitesData as any)?.count ??
            ((sitesData as any)?.results?.length ?? (Array.isArray(sitesData) ? sitesData.length : 0));
          const locationsCount =
            (locationsData as any)?.count ??
            ((locationsData as any)?.results?.length ?? (Array.isArray(locationsData) ? locationsData.length : 0));
          const racksCount =
            (racksData as any)?.count ??
            ((racksData as any)?.results?.length ?? (Array.isArray(racksData) ? racksData.length : 0));

          const sitesOk = expected.sites == null || sitesCount >= expected.sites;
          const locationsOk =
            expected.locations == null || locationsCount >= expected.locations;
          const racksOk = expected.racks == null || racksCount >= expected.racks;

          if (sitesOk && locationsOk && racksOk) {
            await Promise.all([
              refreshSites({ force: true } as any),
              refreshLocations("__all__", { force: true } as any),
              refreshRacks("__all__", undefined as any, { force: true } as any),
            ]);
            return;
          }

          await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
        }

        console.warn("[NetBox] waitForRegistryCountsAfterSync timed out", expected);
      } finally {
        setIsSyncingNetbox(false);
      }
    },
    [buildAuthedHeaders, refreshLocations, refreshRacks, refreshSites],
  );

  const waitForRegistryTotals = useCallback(
    async ({
      projectId,
      expectedSiteCount,
      expectedLocationCount,
      expectedRackCount,
      siteSlug,
      timeoutMs = NETBOX_REGISTRY_WAIT_TIMEOUT_MS,
      intervalMs = NETBOX_REGISTRY_WAIT_INTERVAL_MS,
    }: WaitForRegistryTotalsArgs): Promise<{ totals: RegistryTotals; timedOut: boolean }> => {
      const start = Date.now();

      const refreshAndComputeTotals = async (): Promise<RegistryTotals> => {
        const [sitesResult, locationsResult, racksResult] = await Promise.all([
          refreshSites({ force: true }),
          refreshLocations(siteSlug ?? ALL_LOCATIONS_KEY, { force: true }),
          siteSlug ? refreshRacks(siteSlug, undefined, { force: true }) : Promise.resolve([]),
        ]);

        const siteCount =
          (sitesResult as any)?.data?.results?.length ??
          (sitesResult as any)?.data?.count ??
          (Array.isArray(sitesResult) ? sitesResult.length : 0);

        const locationCount =
          (locationsResult as any)?.data?.results?.length ??
          (locationsResult as any)?.data?.count ??
          (Array.isArray(locationsResult) ? locationsResult.length : 0);

        const rackCount =
          (racksResult as any)?.data?.results?.length ??
          (racksResult as any)?.data?.count ??
          (Array.isArray(racksResult) ? racksResult.length : 0);

        console.debug("[NetBox] waitForRegistryTotals poll", {
          projectId,
          siteSlug,
          siteCount,
          locationCount,
          rackCount,
          expectedSiteCount,
          expectedLocationCount,
          expectedRackCount,
        });

        return { siteCount, locationCount, rackCount };
      };

      let lastTotals: RegistryTotals = { siteCount: 0, locationCount: 0, rackCount: 0 };

      for (;;) {
        lastTotals = await refreshAndComputeTotals();

        const siteOk = lastTotals.siteCount >= expectedSiteCount;
        const locationsOk = lastTotals.locationCount >= expectedLocationCount;
        const racksOk = lastTotals.rackCount >= expectedRackCount;

        if (siteOk && locationsOk && racksOk) {
          console.info("[NetBox] waitForRegistryTotals hydrated", {
            projectId,
            siteSlug,
            totals: lastTotals,
          });
          return { totals: lastTotals, timedOut: false };
        }

        const elapsed = Date.now() - start;
        if (elapsed >= timeoutMs) {
          console.warn("[NetBox] waitForRegistryTotals timed out", {
            projectId,
            siteSlug,
            expectedSiteCount,
            expectedLocationCount,
            expectedRackCount,
            siteCount: lastTotals.siteCount,
            locationCount: lastTotals.locationCount,
            rackCount: lastTotals.rackCount,
            timeoutMs,
          });
          return { totals: lastTotals, timedOut: true };
        }

        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    },
    [refreshLocations, refreshRacks, refreshSites],
  );

  const refreshAllAfterSync = useCallback(
    async ({
      projectId,
      siteSlug,
      expectedSiteCount,
      expectedLocationCount,
      expectedRackCount,
    }: {
      projectId: string;
      siteSlug?: string;
      expectedSiteCount: number;
      expectedLocationCount: number;
      expectedRackCount: number;
    }): Promise<{ timedOut: boolean }> => {
      setIsSyncingNetbox(true);
      try {
        const { timedOut } = await waitForRegistryTotals({
          projectId,
          siteSlug,
          expectedSiteCount,
          expectedLocationCount,
          expectedRackCount,
        });
        return { timedOut };
      } finally {
        setIsSyncingNetbox(false);
      }
    },
    [waitForRegistryTotals],
  );

  const api = useMemo(
    () => ({
      sites,
      locations,
      racks,
      roles,
      manufacturers,
      deviceTypes,
      bayOccupancyByDeviceId,
      bayChildrenByDeviceId,
      bayInstallationsByChildId,
      refreshSites,
      refreshLocations,
      refreshRacks,
      refreshRoles,
      refreshManufacturers,
      refreshDeviceTypes,
      refreshBayOccupancy,
      refreshAll,
      resetNetboxRegistry,
      loadInitialForProject,
      setNetboxLocations,
      setNetboxRacks,
      locationsLoadedForSiteSlug,
      racksLoadedForKey,
      isSyncingNetbox,
      waitForRegistryCountsAfterSync,
      refreshAllAfterSync,
      waitForRegistryTotals,
      syncNetbox,
      reloadSites: refreshSites,
      reloadLocations: (site: string, opts?: { force?: boolean }) => refreshLocations(site, opts),
      reloadRacks: (params: { site: string; location_id?: number; force?: boolean }) =>
        refreshRacks(params.site, params.location_id, { force: params.force }),
      reloadRoles: refreshRoles,
      reloadManufacturers: refreshManufacturers,
      reloadDeviceTypes: refreshDeviceTypes,
    }),
    [
      bayOccupancyByDeviceId,
      bayChildrenByDeviceId,
      bayInstallationsByChildId,
      deviceTypes,
      loadInitialForProject,
      locations,
      locationsLoadedForSiteSlug,
      manufacturers,
      racks,
      racksLoadedForKey,
      refreshDeviceTypes,
      refreshLocations,
      refreshManufacturers,
      refreshBayOccupancy,
      refreshRacks,
      refreshRoles,
      refreshSites,
      refreshAll,
      resetNetboxRegistry,
      roles,
      refreshAllAfterSync,
      isSyncingNetbox,
      waitForRegistryCountsAfterSync,
      waitForRegistryTotals,
      syncNetbox,
      setNetboxLocations,
      setNetboxRacks,
      sites,
    ],
  );

  return api;
}

export function NetboxRegistryProvider({
  children,
  projectId,
  forceReload,
}: {
  children: ReactNode;
  projectId: string | null;
  forceReload?: boolean;
}) {
  const api = buildRegistryApi();
  const netboxActivated = useStore((s) => s.ui.netboxActivated);
  const prevProjectIdRef = useRef<string | null>(projectId ?? null);
  const initProjectRef = useRef<string | null>(null);
  const didInitRef = useRef(false);
  const didActivateLoadRef = useRef(false);

  useEffect(() => {
    if (!projectId) {
      prevProjectIdRef.current = null;
      return;
    }
    if (prevProjectIdRef.current === projectId) return;
    api.resetNetboxRegistry();
    prevProjectIdRef.current = projectId;
    didActivateLoadRef.current = false;
  }, [api, projectId]);

  // Only load NetBox registry data after the user explicitly activates NetBox.
  // First click unlocks, second click triggers sync — until then Leonardo
  // operates independently with no NetBox API calls.
  useEffect(() => {
    if (!projectId || !netboxActivated) {
      if (!netboxActivated) {
        didInitRef.current = false;
        initProjectRef.current = null;
        didActivateLoadRef.current = false;
      }
      return;
    }
    const shouldReload = forceReload || initProjectRef.current !== projectId || !didActivateLoadRef.current;
    if (!shouldReload && didInitRef.current) return;
    didInitRef.current = true;
    initProjectRef.current = projectId;
    didActivateLoadRef.current = true;
    void api.loadInitialForProject(projectId, { force: forceReload || !didActivateLoadRef.current });
  }, [api, forceReload, projectId, netboxActivated]);

  return React.createElement(
    NetboxRegistryContext.Provider,
    { value: api },
    children,
  );
}

export function useNetboxRegistry() {
  const ctx = useContext(NetboxRegistryContext);
  if (!ctx) {
    throw new Error("useNetboxRegistry must be used within a NetboxRegistryProvider");
  }
  return ctx;
}
