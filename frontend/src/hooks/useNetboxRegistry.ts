import { useCallback, useEffect, useRef } from "react";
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

let registryCache: {
  sites: NetboxSite[];
  roles: NetboxRole[];
  manufacturers: NetboxManufacturer[];
  deviceTypes: NetboxDeviceType[];
} | null = null;
let registryPromise: Promise<typeof registryCache> | null = null;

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

  // Track in-flight NetBox queries so stale responses can't clobber state or spin reload loops.
  const locationRequest = useRef<{ controller: AbortController; token: number } | null>(null);
  const rackRequest = useRef<{ controller: AbortController; token: number } | null>(null);
  const invalidSiteLoggedRef = useRef(false);

  const ensureRegistryLoaded = useCallback(
    async (force = false) => {
      if (!force && registryCache) return registryCache;
      if (!force && registryPromise) return registryPromise;

      registryPromise = (async () => {
        const current = useStore.getState().netbox;
        const [sites, roles, manufacturers, deviceTypes] = await Promise.all([
          safeFetch(() => fetchNetboxSites(500), current.sites),
          safeFetch(() => fetchNetboxRoles(500), current.roles),
          safeFetch(() => fetchNetboxManufacturers(500), current.manufacturers),
          safeFetch(() => fetchNetboxDeviceTypes({}), current.deviceTypes as NetboxDeviceType[]),
        ]);

        const registry = { sites, roles, manufacturers, deviceTypes };
        registryCache = registry;
        setNetboxSites(sites);
        setNetboxRoles(roles);
        setNetboxManufacturers(manufacturers);
        setNetboxDeviceTypes(deviceTypes as NetboxDeviceType[]);
        return registry;
      })().finally(() => {
        registryPromise = null;
      });

      return registryPromise;
    },
    [setNetboxDeviceTypes, setNetboxManufacturers, setNetboxRoles, setNetboxSites],
  );

  const reloadSites = useCallback(async (force = false): Promise<NetboxSite[]> => {
    if (registryCache?.sites && !force) {
      if (!useStore.getState().netbox.sites.length) {
        setNetboxSites(registryCache.sites);
      }
      return registryCache.sites;
    }
    const result = await ensureRegistryLoaded(force);
    return result?.sites ?? [];
  }, [ensureRegistryLoaded, setNetboxSites]);

  const reloadLocations = useCallback(
    async (siteSlugOrName: string): Promise<NetboxLocation[]> => {
      const currentState = useStore.getState().netbox;

      if (typeof siteSlugOrName !== "string" || !siteSlugOrName.trim()) {
        if (!invalidSiteLoggedRef.current) {
          console.warn("[NetBox] reloadLocations requires a site slug string", siteSlugOrName);
          invalidSiteLoggedRef.current = true;
        }
        return currentState.locations;
      }

      const siteKey = siteSlugOrName.trim();
      if (!siteKey || siteKey.length < 2) return currentState.locations;
      if (currentState.locationsLoadedForSiteSlug === siteKey) {
        return currentState.locations;
      }
      const nextToken = (locationRequest.current?.token ?? 0) + 1;
      locationRequest.current?.controller?.abort();
      const controller = new AbortController();
      locationRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(
        () => fetchNetboxLocations(siteKey, 500, controller.signal),
        currentState.locations,
      );

      if (controller.signal.aborted || locationRequest.current?.token !== nextToken) return [];

      setNetboxLocations(rows);
      setNetboxLocationsLoadedForSiteSlug(siteKey);
      setNetboxRacks([]);
      setNetboxRacksLoadedForKey(null);
      return rows;
    },
    [setNetboxLocations, setNetboxLocationsLoadedForSiteSlug, setNetboxRacks, setNetboxRacksLoadedForKey]
  );

  const reloadRacks = useCallback(
    async (
      params: { site: string; location_id?: number | undefined; limit?: number }
    ): Promise<NetboxRack[]> => {
      const siteKey = params?.site?.trim();
      const currentState = useStore.getState().netbox;
      if (!siteKey || siteKey.length < 2 || /\s|\./.test(siteKey)) {
        return currentState.racks;
      }
      const nextToken = (rackRequest.current?.token ?? 0) + 1;
      rackRequest.current?.controller?.abort();
      const controller = new AbortController();
      rackRequest.current = { controller, token: nextToken };

      const key = `${siteKey}:${params.location_id ?? ""}`;
      if (currentState.racksLoadedForKey === key) {
        return currentState.racks;
      }

      const rows = await safeFetch(
        () => fetchNetboxRacks({ ...params, site: siteKey }, { signal: controller.signal }),
        currentState.racks,
      );

      if (controller.signal.aborted || rackRequest.current?.token !== nextToken) return [];

      setNetboxRacks(rows);
      setNetboxRacksLoadedForKey(key);
      return rows;
    },
    [setNetboxRacks, setNetboxRacksLoadedForKey]
  );

  const reloadRoles = useCallback(async (force = false): Promise<NetboxRole[]> => {
    if (registryCache?.roles && !force) {
      if (!useStore.getState().netbox.roles.length) {
        setNetboxRoles(registryCache.roles);
      }
      return registryCache.roles;
    }
    const result = await ensureRegistryLoaded(force);
    return result?.roles ?? [];
  }, [ensureRegistryLoaded, setNetboxRoles]);

  const reloadManufacturers = useCallback(
    async (force = false): Promise<NetboxManufacturer[]> => {
      if (registryCache?.manufacturers && !force) {
        if (!useStore.getState().netbox.manufacturers.length) {
          setNetboxManufacturers(registryCache.manufacturers);
        }
        return registryCache.manufacturers;
      }
      const result = await ensureRegistryLoaded(force);
      return result?.manufacturers ?? [];
    },
    [ensureRegistryLoaded, setNetboxManufacturers]
  );

  const reloadDeviceTypes = useCallback(async (force = false): Promise<NetboxDeviceType[]> => {
    if (registryCache?.deviceTypes && !force) {
      if (!useStore.getState().netbox.deviceTypes.length) {
        setNetboxDeviceTypes(registryCache.deviceTypes);
      }
      return registryCache.deviceTypes;
    }
    const result = await ensureRegistryLoaded(force);
    return (result?.deviceTypes as NetboxDeviceType[]) ?? [];
  }, [ensureRegistryLoaded, setNetboxDeviceTypes]);

  useEffect(() => {
    void ensureRegistryLoaded();
  }, [ensureRegistryLoaded]);

  return {
    sites,
    locations,
    racks,
    roles,
    manufacturers,
    deviceTypes,
    reloadSites,
    reloadLocations,
    reloadRacks,
    reloadRoles,
    reloadManufacturers,
    reloadDeviceTypes,
    ensureRegistryLoaded,
    setNetboxLocations,
    setNetboxRacks,
  };
}
