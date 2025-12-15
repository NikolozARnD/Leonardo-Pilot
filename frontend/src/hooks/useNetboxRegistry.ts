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

  // Track in-flight NetBox queries so stale responses can't clobber state or spin reload loops.
  const locationRequest = useRef<{ controller: AbortController; token: number } | null>(null);
  const rackRequest = useRef<{ controller: AbortController; token: number } | null>(null);

  const reloadSites = useCallback(async (): Promise<NetboxSite[]> => {
    const rows = await safeFetch(() => fetchNetboxSites(500), sites);
    setNetboxSites(rows);
    return rows;
  }, [setNetboxSites, sites]);

  const reloadLocations = useCallback(
    async (siteSlugOrName: string): Promise<NetboxLocation[]> => {
      const siteKey = siteSlugOrName?.trim();
      if (!siteKey || siteKey.length < 2) {
        return netboxLocations;
      }
      const nextToken = (locationRequest.current?.token ?? 0) + 1;
      locationRequest.current?.controller?.abort();
      const controller = new AbortController();
      locationRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(
        () => fetchNetboxLocations(siteKey, 500, controller.signal),
        netboxLocations,
      );

      if (controller.signal.aborted || locationRequest.current?.token !== nextToken) return [];

      setNetboxLocations(rows);
      return rows;
    },
    [netboxLocations, setNetboxLocations]
  );

  const reloadRacks = useCallback(
    async (
      params: { site: string; location_id?: number | undefined; limit?: number }
    ): Promise<NetboxRack[]> => {
      const siteKey = params?.site?.trim();
      if (!siteKey || siteKey.length < 2 || /\s|\./.test(siteKey)) {
        return netboxRacks;
      }
      const nextToken = (rackRequest.current?.token ?? 0) + 1;
      rackRequest.current?.controller?.abort();
      const controller = new AbortController();
      rackRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(
        () => fetchNetboxRacks({ ...params, site: siteKey }, { signal: controller.signal }),
        netboxRacks,
      );

      if (controller.signal.aborted || rackRequest.current?.token !== nextToken) return [];

      setNetboxRacks(rows);
      return rows;
    },
    [netboxRacks, setNetboxRacks]
  );

  const reloadRoles = useCallback(async (): Promise<NetboxRole[]> => {
    const rows = await safeFetch(() => fetchNetboxRoles(500), roles);
    setNetboxRoles(rows);
    return rows;
  }, [roles, setNetboxRoles]);

  const reloadManufacturers = useCallback(async (): Promise<NetboxManufacturer[]> => {
    const rows = await safeFetch(() => fetchNetboxManufacturers(500), manufacturers);
    setNetboxManufacturers(rows);
    return rows;
  }, [manufacturers, setNetboxManufacturers]);

  const reloadDeviceTypes = useCallback(async (): Promise<NetboxDeviceType[]> => {
    const rows = await safeFetch(() => fetchNetboxDeviceTypes({}), deviceTypes);
    setNetboxDeviceTypes(rows as NetboxDeviceType[]);
    return rows as NetboxDeviceType[];
  }, [deviceTypes, setNetboxDeviceTypes]);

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
