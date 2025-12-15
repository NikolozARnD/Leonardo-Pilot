import { useCallback } from "react";
import {
  fetchNetboxDeviceTypes,
  fetchNetboxLocations,
  fetchNetboxManufacturers,
  fetchNetboxRacks,
  fetchNetboxRoles,
  fetchNetboxSites,
  type NetboxDeviceType,
  type NetboxLocation,
  type NetboxManufacturer,
  type NetboxRack,
  type NetboxRole,
  type NetboxSite,
} from "../lib/api";
import { useStore } from "../store/useStore";

type DatasetCache<T> = { data: T[]; lastFetchedAt: number };

const TTL_MS = 30_000;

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

const inflight = new Map<string, Promise<any>>();

function isStale(lastFetchedAt?: number, ttlMs: number = TTL_MS) {
  if (!lastFetchedAt) return true;
  return Date.now() - lastFetchedAt > ttlMs;
}

async function safeFetch<T>(fn: () => Promise<T[]>, fallback: T[] = []): Promise<T[]> {
  try {
    const rows = await fn();
    return rows || fallback;
  } catch (e) {
    if ((e as any)?.name === "AbortError") return fallback;
    console.warn("[NetBox] registry reload failed", e);
    return fallback;
  }
}

function withInflight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const task = fn().finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task as Promise<T>;
}

const normalizeSiteKey = (site: string) => (site || "").trim();

export function useNetboxRegistry() {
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

  const refreshSites = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxSite[]> => {
      const current = useStore.getState().netbox.sites;
      if (!force && registryCache.sites.data.length && !isStale(registryCache.sites.lastFetchedAt)) {
        if (!current.length) setNetboxSites(registryCache.sites.data);
        return registryCache.sites.data;
      }

      return withInflight("sites", async () => {
        const rows = await safeFetch(() => fetchNetboxSites(500), registryCache.sites.data);
        const data = rows || [];
        registryCache.sites = { data, lastFetchedAt: Date.now() };
        setNetboxSites(data);
        return data;
      });
    },
    [setNetboxSites],
  );

  const refreshRoles = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxRole[]> => {
      const current = useStore.getState().netbox.roles;
      if (!force && registryCache.roles.data.length && !isStale(registryCache.roles.lastFetchedAt)) {
        if (!current.length) setNetboxRoles(registryCache.roles.data);
        return registryCache.roles.data;
      }

      return withInflight("roles", async () => {
        const rows = await safeFetch(() => fetchNetboxRoles(500), registryCache.roles.data);
        const data = rows || [];
        registryCache.roles = { data, lastFetchedAt: Date.now() };
        setNetboxRoles(data);
        return data;
      });
    },
    [setNetboxRoles],
  );

  const refreshManufacturers = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxManufacturer[]> => {
      const current = useStore.getState().netbox.manufacturers;
      if (
        !force &&
        registryCache.manufacturers.data.length &&
        !isStale(registryCache.manufacturers.lastFetchedAt)
      ) {
        if (!current.length) setNetboxManufacturers(registryCache.manufacturers.data);
        return registryCache.manufacturers.data;
      }

      return withInflight("manufacturers", async () => {
        const rows = await safeFetch(
          () => fetchNetboxManufacturers(500),
          registryCache.manufacturers.data,
        );
        const data = rows || [];
        registryCache.manufacturers = { data, lastFetchedAt: Date.now() };
        setNetboxManufacturers(data);
        return data;
      });
    },
    [setNetboxManufacturers],
  );

  const refreshDeviceTypes = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<NetboxDeviceType[]> => {
      const current = useStore.getState().netbox.deviceTypes;
      if (
        !force &&
        registryCache.deviceTypes.data.length &&
        !isStale(registryCache.deviceTypes.lastFetchedAt)
      ) {
        if (!current.length) setNetboxDeviceTypes(registryCache.deviceTypes.data);
        return registryCache.deviceTypes.data;
      }

      return withInflight("deviceTypes", async () => {
        const rows = await safeFetch(
          () => fetchNetboxDeviceTypes({}),
          registryCache.deviceTypes.data as NetboxDeviceType[],
        );
        const data = (rows as NetboxDeviceType[]) || [];
        registryCache.deviceTypes = { data, lastFetchedAt: Date.now() };
        setNetboxDeviceTypes(data);
        return data;
      });
    },
    [setNetboxDeviceTypes],
  );

  const refreshLocations = useCallback(
    async (
      siteSlug: string,
      { force = false }: { force?: boolean } = {},
    ): Promise<NetboxLocation[]> => {
      const siteKey = normalizeSiteKey(siteSlug);
      if (!siteKey) return useStore.getState().netbox.locations;

      const cacheEntry = registryCache.locationsBySiteSlug.get(siteKey);
      const shouldUseCache = cacheEntry && !force && !isStale(cacheEntry.lastFetchedAt);
      if (shouldUseCache) {
        if (locationsLoadedForSiteSlug !== siteKey) {
          setNetboxLocations(cacheEntry.data);
          setNetboxLocationsLoadedForSiteSlug(siteKey);
        }
        return cacheEntry.data;
      }

      return withInflight(`locations:${siteKey}`, async () => {
        const rows = await safeFetch(
          () => fetchNetboxLocations(siteKey, 500),
          cacheEntry?.data ?? [],
        );
        const data = rows || [];
        registryCache.locationsBySiteSlug.set(siteKey, { data, lastFetchedAt: Date.now() });
        setNetboxLocations(data);
        setNetboxLocationsLoadedForSiteSlug(siteKey);
        setNetboxRacks([]);
        setNetboxRacksLoadedForKey(null);
        return data;
      });
    },
    [locationsLoadedForSiteSlug, setNetboxLocations, setNetboxLocationsLoadedForSiteSlug, setNetboxRacks, setNetboxRacksLoadedForKey],
  );

  const refreshRacks = useCallback(
    async (
      siteSlug: string,
      locationId?: number,
      { force = false }: { force?: boolean } = {},
    ): Promise<NetboxRack[]> => {
      const siteKey = normalizeSiteKey(siteSlug);
      if (!siteKey) return useStore.getState().netbox.racks;
      const key = `${siteKey}:${locationId ?? ""}`;

      const cacheEntry = registryCache.racksBySiteLocation.get(key);
      const shouldUseCache = cacheEntry && !force && !isStale(cacheEntry.lastFetchedAt);
      if (shouldUseCache) {
        if (racksLoadedForKey !== key) {
          setNetboxRacks(cacheEntry.data);
          setNetboxRacksLoadedForKey(key);
        }
        return cacheEntry.data;
      }

      return withInflight(`racks:${key}`, async () => {
        const rows = await safeFetch(
          () => fetchNetboxRacks({ site: siteKey, location_id: locationId, limit: 500 }),
          cacheEntry?.data ?? [],
        );
        const data = rows || [];
        registryCache.racksBySiteLocation.set(key, { data, lastFetchedAt: Date.now() });
        setNetboxRacks(data);
        setNetboxRacksLoadedForKey(key);
        return data;
      });
    },
    [racksLoadedForKey, setNetboxRacks, setNetboxRacksLoadedForKey],
  );

  return {
    sites,
    locations,
    racks,
    roles,
    manufacturers,
    deviceTypes,
    refreshSites,
    refreshLocations,
    refreshRacks,
    refreshRoles,
    refreshManufacturers,
    refreshDeviceTypes,
    setNetboxLocations,
    setNetboxRacks,
    // Backwards compatibility for existing callers
    reloadSites: refreshSites,
    reloadLocations: (site: string) => refreshLocations(site),
    reloadRacks: (params: { site: string; location_id?: number }) =>
      refreshRacks(params.site, params.location_id),
    reloadRoles: refreshRoles,
    reloadManufacturers: refreshManufacturers,
    reloadDeviceTypes: refreshDeviceTypes,
  };
}
