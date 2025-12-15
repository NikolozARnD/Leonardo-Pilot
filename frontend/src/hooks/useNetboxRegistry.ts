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

async function safeFetch<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try {
    const rows = await fn();
    return rows || [];
  } catch (e) {
    if ((e as any)?.name === "AbortError") return [] as T[];
    console.warn("[NetBox] registry reload failed", e);
    return [] as T[];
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
    const rows = await safeFetch(() => fetchNetboxSites(500));
    setNetboxSites(rows);
    return rows;
  }, [setNetboxSites]);

  const reloadLocations = useCallback(
    async (siteSlugOrName: string): Promise<NetboxLocation[]> => {
      if (!siteSlugOrName) {
        setNetboxLocations([]);
        return [];
      }
      const nextToken = (locationRequest.current?.token ?? 0) + 1;
      locationRequest.current?.controller?.abort();
      const controller = new AbortController();
      locationRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(() =>
        fetchNetboxLocations(siteSlugOrName, 500, controller.signal)
      );

      if (controller.signal.aborted || locationRequest.current?.token !== nextToken) return [];

      setNetboxLocations(rows);
      return rows;
    },
    [setNetboxLocations]
  );

  const reloadRacks = useCallback(
    async (
      params: { site: string; location_id?: number | undefined; limit?: number }
    ): Promise<NetboxRack[]> => {
      if (!params?.site) {
        setNetboxRacks([]);
        return [];
      }
      const nextToken = (rackRequest.current?.token ?? 0) + 1;
      rackRequest.current?.controller?.abort();
      const controller = new AbortController();
      rackRequest.current = { controller, token: nextToken };

      const rows = await safeFetch(() => fetchNetboxRacks(params, { signal: controller.signal }));

      if (controller.signal.aborted || rackRequest.current?.token !== nextToken) return [];

      setNetboxRacks(rows);
      return rows;
    },
    [setNetboxRacks]
  );

  const reloadRoles = useCallback(async (): Promise<NetboxRole[]> => {
    const rows = await safeFetch(() => fetchNetboxRoles(500));
    setNetboxRoles(rows);
    return rows;
  }, [setNetboxRoles]);

  const reloadManufacturers = useCallback(async (): Promise<NetboxManufacturer[]> => {
    const rows = await safeFetch(() => fetchNetboxManufacturers(500));
    setNetboxManufacturers(rows);
    return rows;
  }, [setNetboxManufacturers]);

  const reloadDeviceTypes = useCallback(async (): Promise<NetboxDeviceType[]> => {
    const rows = await safeFetch(() => fetchNetboxDeviceTypes({}));
    setNetboxDeviceTypes(rows as NetboxDeviceType[]);
    return rows as NetboxDeviceType[];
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
