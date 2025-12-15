import { useCallback, useRef } from "react";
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

const inflight: Record<string, Promise<any> | null> = {};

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
  const roles = useStore((s) => s.netbox.roles);
  const manufacturers = useStore((s) => s.netbox.manufacturers);
  const deviceTypes = useStore((s) => s.netbox.deviceTypes);

  const setNetboxSites = useStore((s) => s.setNetboxSites);
  const setNetboxLocations = useStore((s) => s.setNetboxLocations);
  const setNetboxRacks = useStore((s) => s.setNetboxRacks);
  const setNetboxRoles = useStore((s) => s.setNetboxRoles);
  const setNetboxManufacturers = useStore((s) => s.setNetboxManufacturers);
  const setNetboxDeviceTypes = useStore((s) => s.setNetboxDeviceTypes);

  const loadedKeyRef = useRef<Record<string, string | null>>({});

  // Track in-flight NetBox queries so stale responses can't clobber state or spin reload loops.
  const locationRequest = useRef<{ controller: AbortController; token: number } | null>(null);
  const rackRequest = useRef<{ controller: AbortController; token: number } | null>(null);

  const reloadSites = useCallback(async (force = false): Promise<NetboxSite[]> => {
    const cacheKey = "registry:sites";
    const current = useStore.getState().netbox.sites;
    if (!force && loadedKeyRef.current[cacheKey] && current.length) return current;
    if (inflight[cacheKey]) return inflight[cacheKey] as Promise<NetboxSite[]>;

    inflight[cacheKey] = (async () => {
      const rows = await safeFetch(() => fetchNetboxSites(500), current);
      setNetboxSites(rows);
      loadedKeyRef.current[cacheKey] = cacheKey;
      return rows;
    })().finally(() => {
      inflight[cacheKey] = null;
    });

    return inflight[cacheKey] as Promise<NetboxSite[]>;
  }, [setNetboxSites]);

  const reloadLocations = useCallback(
    async (siteSlugOrName: string): Promise<NetboxLocation[]> => {
      const siteKey = siteSlugOrName?.trim();
      if (!siteKey || siteKey.length < 2) {
        return locations;
      }
      const nextToken = (locationRequest.current?.token ?? 0) + 1;
      locationRequest.current?.controller?.abort();
      const controller = new AbortController();
      locationRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(
        () => fetchNetboxLocations(siteKey, 500, controller.signal),
        locations,
      );

      if (controller.signal.aborted || locationRequest.current?.token !== nextToken) return [];

      setNetboxLocations(rows);
      return rows;
    },
    [locations, setNetboxLocations]
  );

  const reloadRacks = useCallback(
    async (
      params: { site: string; location_id?: number | undefined; limit?: number }
    ): Promise<NetboxRack[]> => {
      const siteKey = params?.site?.trim();
      if (!siteKey || siteKey.length < 2 || /\s|\./.test(siteKey)) {
        return racks;
      }
      const nextToken = (rackRequest.current?.token ?? 0) + 1;
      rackRequest.current?.controller?.abort();
      const controller = new AbortController();
      rackRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(
        () => fetchNetboxRacks({ ...params, site: siteKey }, { signal: controller.signal }),
        racks,
      );

      if (controller.signal.aborted || rackRequest.current?.token !== nextToken) return [];

      setNetboxRacks(rows);
      return rows;
    },
    [racks, setNetboxRacks]
  );

  const reloadRoles = useCallback(async (force = false): Promise<NetboxRole[]> => {
    const cacheKey = "registry:roles";
    const current = useStore.getState().netbox.roles;
    if (!force && loadedKeyRef.current[cacheKey] && current.length) return current;
    if (inflight[cacheKey]) return inflight[cacheKey] as Promise<NetboxRole[]>;

    inflight[cacheKey] = (async () => {
      const rows = await safeFetch(() => fetchNetboxRoles(500), current);
      setNetboxRoles(rows);
      loadedKeyRef.current[cacheKey] = cacheKey;
      return rows;
    })().finally(() => {
      inflight[cacheKey] = null;
    });

    return inflight[cacheKey] as Promise<NetboxRole[]>;
  }, [setNetboxRoles]);

  const reloadManufacturers = useCallback(
    async (force = false): Promise<NetboxManufacturer[]> => {
      const cacheKey = "registry:manufacturers";
      const current = useStore.getState().netbox.manufacturers;
      if (!force && loadedKeyRef.current[cacheKey] && current.length) return current;
      if (inflight[cacheKey]) return inflight[cacheKey] as Promise<NetboxManufacturer[]>;

      inflight[cacheKey] = (async () => {
        const rows = await safeFetch(() => fetchNetboxManufacturers(500), current);
        setNetboxManufacturers(rows);
        loadedKeyRef.current[cacheKey] = cacheKey;
        return rows;
      })().finally(() => {
        inflight[cacheKey] = null;
      });

      return inflight[cacheKey] as Promise<NetboxManufacturer[]>;
    },
    [setNetboxManufacturers]
  );

  const reloadDeviceTypes = useCallback(async (force = false): Promise<NetboxDeviceType[]> => {
    const cacheKey = "registry:device-types";
    const current = useStore.getState().netbox.deviceTypes;
    if (!force && loadedKeyRef.current[cacheKey] && current.length) return current as NetboxDeviceType[];
    if (inflight[cacheKey]) return inflight[cacheKey] as Promise<NetboxDeviceType[]>;

    inflight[cacheKey] = (async () => {
      const rows = await safeFetch(() => fetchNetboxDeviceTypes({}), current as NetboxDeviceType[]);
      setNetboxDeviceTypes(rows as NetboxDeviceType[]);
      loadedKeyRef.current[cacheKey] = cacheKey;
      return rows as NetboxDeviceType[];
    })().finally(() => {
      inflight[cacheKey] = null;
    });

    return inflight[cacheKey] as Promise<NetboxDeviceType[]>;
  }, [setNetboxDeviceTypes]);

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
    setNetboxLocations,
    setNetboxRacks,
  };
}
