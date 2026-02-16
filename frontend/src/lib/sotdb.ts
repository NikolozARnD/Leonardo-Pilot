// frontend/src/lib/sotdb.ts
/**
 * SoT-DB (Source of Truth Database) API client.
 *
 * This module provides API functions for Leonardo's internal NetBox-like registry,
 * allowing the application to manage infrastructure data without an external NetBox instance.
 */

import { API_ROOT, authHeaders } from "../components/lib/auth";
import { cacheManager } from "./cacheManager";
import { perfMonitor } from "./performanceMonitor";

type Json = Record<string, any>;

// ==================
// Types
// ==================

export type SotSite = {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  physical_address?: string | null;
  status?: string;
};

export type SotLocation = {
  id: number;
  name: string;
  slug: string;
  site_id: number;
  site?: { id: number; name: string; slug: string } | null;
  parent_id?: number | null;
  description?: string | null;
  status?: string;
  display_order?: number;
};

export type SotRack = {
  id: number;
  name: string;
  slug: string;
  site_id: number;
  site?: { id: number; name: string; slug: string } | null;
  location_id?: number | null;
  location?: { id: number; name: string; slug: string } | null;
  u_height: number;
  status?: string;
  description?: string | null;
  display_order?: number;
};

export type SotManufacturer = {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
};

export type SotDeviceRole = {
  id: number;
  name: string;
  slug: string;
  color: string;
  description?: string | null;
  is_default?: boolean;
};

export type SotDeviceType = {
  id: number;
  model: string;
  slug: string;
  manufacturer_id: number;
  manufacturer?: { id: number; name: string; slug: string } | null;
  part_number?: string | null;
  u_height: number;
  is_full_depth?: boolean;
  subdevice_role?: string | null;
  description?: string | null;
  physical_width?: number | null;
  physical_height?: number | null;
  canvas_width?: number | null;
  canvas_height?: number | null;
  weight?: number | null;
  front_image?: string | null;
  rear_image?: string | null;
  interface_templates?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null }>;
  rear_port_templates?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; positions: number }>;
  front_port_templates?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null }>;
  device_count?: number;
  device_bays?: Array<{ id: number; name: string; position?: number | null }>;
  module_bays?: Array<{ id: number; name: string; position?: number | null }>;
};

export type SotDeviceLicense = {
  id: number;
  device_id: number;
  device?: { id: number; name: string } | null;
  product_code?: string | null;
  model?: string | null;
  license_name: string;
  description?: string | null;
};

export type SotLicense = {
  id: number;
  product_code?: string | null;
  model?: string | null;
  license_name: string;
  description?: string | null;
};

export type SotDevice = {
  id: number;
  name: string;
  device_type_id: number;
  device_type?: {
    id: number;
    model: string;
    slug: string;
    u_height?: number;
    is_full_depth?: boolean;
    manufacturer?: { id: number; name: string; slug: string } | null;
    device_bays?: Array<{ id: number; name: string; position?: number | null }>;
    module_bays?: Array<{ id: number; name: string; position?: number | null }>;
  } | null;
  role_id: number;
  device_role?: { id: number; name: string; slug: string; color: string; is_default?: boolean } | null;
  role?: { id: number; name: string; slug: string; color: string; is_default?: boolean } | null;
  site_id: number;
  site?: { id: number; name: string; slug: string } | null;
  location_id?: number | null;
  location?: { id: number; name: string; slug: string } | null;
  rack_id?: number | null;
  rack?: { id: number; name: string } | null;
  position?: number | null;
  face?: string | null;
  status?: string;
  serial?: string | null;
  asset_tag?: string | null;
  description?: string | null;
  parent_device_id?: number | null;
  bay_role?: string | null;  // "frame", "holder", "bay", "card", "module"
  bay_capacity?: number | null;  // number of slots for frame/holder (1-20)
  slot_number?: number | null;  // slot position when installed in frame/holder (1-based)
  config_file?: string | null;
  interfaces?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; enabled: boolean; description?: string | null }>;
  rear_ports?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; positions: number; description?: string | null }>;
  front_ports?: Array<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; rear_port_id?: number | null; description?: string | null }>;
  licenses?: Array<{ id: number; product_code?: string | null; model?: string | null; license_name: string; description?: string | null }>;
};

export type SotStats = {
  sites: number;
  locations: number;
  racks: number;
  manufacturers: number;
  device_roles: number;
  device_types: number;
  devices: number;
  interfaces: number;
  rear_ports: number;
  front_ports: number;
  cables: number;
};

export type SotInterface = {
  id: number;
  device_id: number;
  device?: { id: number; name: string } | null;
  name: string;
  label?: string | null;
  type: string;
  kind?: string | null;
  direction?: string | null;
  enabled: boolean;
  description?: string | null;
};

export type SotRearPort = {
  id: number;
  device_id: number;
  device?: { id: number; name: string } | null;
  name: string;
  label?: string | null;
  type: string;
  kind?: string | null;
  direction?: string | null;
  positions: number;
  description?: string | null;
};

export type SotFrontPort = {
  id: number;
  device_id: number;
  device?: { id: number; name: string } | null;
  name: string;
  label?: string | null;
  type: string;
  kind?: string | null;
  direction?: string | null;
  rear_port_id?: number | null;
  rear_port_position?: number;
  description?: string | null;
};

export type SotChoices = {
  interface_types: Array<{ value: string; label: string }>;
  rear_port_types: Array<{ value: string; label: string }>;
  front_port_types: Array<{ value: string; label: string }>;
  cable_types: Array<{ value: string; label: string }>;
  // Signal-kind port type choices
  port_kinds?: Array<{ value: string; label: string }>;
  video_port_types?: Array<{ value: string; label: string }>;
  audio_port_types?: Array<{ value: string; label: string }>;
  sync_port_types?: Array<{ value: string; label: string }>;
  communication_port_types?: Array<{ value: string; label: string }>;
  ip_port_types?: Array<{ value: string; label: string }>;
  fiber_port_types?: Array<{ value: string; label: string }>;
  control_port_types?: Array<{ value: string; label: string }>;
  power_port_types?: Array<{ value: string; label: string }>;
};

export type PortSignalKind = "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power";

export type SotCable = {
  id: number;
  project_id?: string | null;
  label?: string | null;
  type?: string | null;
  status: string;
  color?: string | null;
  length?: number | null;
  length_unit?: string | null;
  termination_a_type: string;
  termination_a_id: number;
  termination_b_type: string;
  termination_b_id: number;
  description?: string | null;
};

// ==================
// HTTP Helper
// ==================

const inflightRequests = new Map<string, Promise<any>>();

function getInflightKey(path: string, init?: RequestInit): string | null {
  const method = (init?.method || "GET").toUpperCase();
  if (method !== "GET") return null;
  return `${method}:${path}`;
}

async function http<T = Json>(path: string, init?: RequestInit): Promise<T> {
  const baseHeaders = new Headers(init?.headers || undefined);
  if (typeof init?.body === "string" && !baseHeaders.has("Content-Type")) {
    baseHeaders.set("Content-Type", "application/json");
  }

  const inflightKey = getInflightKey(path, init);

  if (inflightKey) {
    const existing = inflightRequests.get(inflightKey);
    if (existing) {
      perfMonitor.recordCacheHit(`inflight:${path}`);
      return existing as Promise<T>;
    }
  }

  const request = (async () => {
    const res = await fetch(`${API_ROOT}${path}`, {
      ...init,
      headers: authHeaders(baseHeaders),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      let detail = text;
      try {
        const json = JSON.parse(text);
        if (json && typeof json.detail === "string") detail = json.detail;
      } catch { /* not JSON */ }
      throw new Error(detail || `Request failed (${res.status})`);
    }

    if (res.status === 204) return {} as T;
    return (await res.json()) as T;
  })();

  if (inflightKey) {
    inflightRequests.set(inflightKey, request);
    request.finally(() => inflightRequests.delete(inflightKey));
  }

  return request;
}

function qs(params?: Record<string, any>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.append(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

// ==================
// Health & Stats
// ==================

export async function fetchSotDbHealth(): Promise<{ ok: boolean; service: string }> {
  return http("/sotdb/health");
}

export async function fetchNetboxStatus(): Promise<{ netbox_enabled: boolean }> {
  return http("/sotdb/netbox-status");
}

export async function fetchSotDbStats(): Promise<SotStats> {
  return http("/sotdb/stats");
}

// ==================
// Sites
// ==================

export async function fetchSotSites(): Promise<SotSite[]> {
  const cacheKey = "sotdb:sites";
  const cached = await cacheManager.get<SotSite[]>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);

  const result = await http<SotSite[]>("/sotdb/sites");
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

export async function fetchSotSite(siteId: number): Promise<SotSite> {
  return http(`/sotdb/sites/${siteId}`);
}

export async function createSotSite(data: {
  name: string;
  slug?: string;
  description?: string;
  physical_address?: string;
  status?: string;
}): Promise<SotSite> {
  const result = await http<SotSite>("/sotdb/sites", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:sites");
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

export async function updateSotSite(
  siteId: number,
  data: Partial<{
    name: string;
    slug: string;
    description: string;
    physical_address: string;
    status: string;
  }>
): Promise<SotSite> {
  const result = await http<SotSite>(`/sotdb/sites/${siteId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:sites");
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

export async function deleteSotSite(siteId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/sites/${siteId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:sites");
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

// ==================
// Locations
// ==================

export async function fetchSotLocations(params?: {
  site_id?: number;
  site?: string;
}): Promise<SotLocation[]> {
  const cacheKey = `sotdb:locations:${params?.site_id || "all"}`;
  const cached = await cacheManager.get<SotLocation[]>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);

  const result = await http<SotLocation[]>(`/sotdb/locations${qs(params)}`);
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

export async function fetchSotLocation(locationId: number): Promise<SotLocation> {
  return http(`/sotdb/locations/${locationId}`);
}

export async function createSotLocation(data: {
  name: string;
  site_id: number;
  slug?: string;
  parent_id?: number;
  description?: string;
  status?: string;
  display_order?: number;
}): Promise<SotLocation> {
  const result = await http<SotLocation>("/sotdb/locations", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

export async function updateSotLocation(
  locationId: number,
  data: Partial<{
    name: string;
    slug: string;
    parent_id: number;
    description: string;
    status: string;
    display_order: number;
  }>
): Promise<SotLocation> {
  const result = await http<SotLocation>(`/sotdb/locations/${locationId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

export async function deleteSotLocation(locationId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/locations/${locationId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:locations");
  return result;
}

// ==================
// Racks
// ==================

export async function fetchSotRacks(params?: {
  site_id?: number;
  site?: string;
  location_id?: number;
}): Promise<SotRack[]> {
  const cacheKey = `sotdb:racks:${params?.site_id || "all"}:${params?.location_id || "all"}`;
  const cached = await cacheManager.get<SotRack[]>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);

  const result = await http<SotRack[]>(`/sotdb/racks${qs(params)}`);
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

export async function fetchSotRack(rackId: number): Promise<SotRack> {
  return http(`/sotdb/racks/${rackId}`);
}

export async function createSotRack(data: {
  name: string;
  site_id: number;
  slug?: string;
  location_id?: number;
  u_height?: number;
  status?: string;
  description?: string;
  display_order?: number;
}): Promise<SotRack> {
  const result = await http<SotRack>("/sotdb/racks", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:racks");
  return result;
}

export async function updateSotRack(
  rackId: number,
  data: Partial<{
    name: string;
    slug: string;
    location_id: number;
    u_height: number;
    status: string;
    description: string;
    display_order: number;
  }>
): Promise<SotRack> {
  const result = await http<SotRack>(`/sotdb/racks/${rackId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:racks");
  return result;
}

export async function deleteSotRack(rackId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/racks/${rackId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:racks");
  return result;
}

/**
 * Fetch all devices assigned to a specific rack.
 * Returns devices with their position, face, and full metadata.
 * Used to populate rack elevation views from SoT-DB state.
 */
export async function fetchSotRackDevices(rackId: number): Promise<SotDevice[]> {
  return http<SotDevice[]>(`/sotdb/devices${qs({ rack_id: rackId })}`);
}

// ==================
// Manufacturers
// ==================

export async function fetchSotManufacturers(): Promise<SotManufacturer[]> {
  return http("/sotdb/manufacturers");
}

export async function fetchSotManufacturer(manufacturerId: number): Promise<SotManufacturer> {
  return http(`/sotdb/manufacturers/${manufacturerId}`);
}

export async function createSotManufacturer(data: {
  name: string;
  slug?: string;
  description?: string;
}): Promise<SotManufacturer> {
  const result = await http<SotManufacturer>("/sotdb/manufacturers", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function updateSotManufacturer(
  manufacturerId: number,
  data: Partial<{
    name: string;
    slug: string;
    description: string;
  }>
): Promise<SotManufacturer> {
  const result = await http<SotManufacturer>(`/sotdb/manufacturers/${manufacturerId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotManufacturer(manufacturerId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/manufacturers/${manufacturerId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Device Roles
// ==================

export async function fetchSotRoles(): Promise<SotDeviceRole[]> {
  const cacheKey = "sotdb:roles";
  const cached = await cacheManager.get<SotDeviceRole[]>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);

  const result = await http<SotDeviceRole[]>("/sotdb/roles");
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

export async function fetchSotRole(roleId: number): Promise<SotDeviceRole> {
  return http(`/sotdb/roles/${roleId}`);
}

export async function createSotRole(data: {
  name: string;
  slug?: string;
  color?: string;
  description?: string;
}): Promise<SotDeviceRole> {
  const result = await http<SotDeviceRole>("/sotdb/roles", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:roles");
  return result;
}

export async function updateSotRole(
  roleId: number,
  data: Partial<{
    name: string;
    slug: string;
    color: string;
    description: string;
  }>
): Promise<SotDeviceRole> {
  const result = await http<SotDeviceRole>(`/sotdb/roles/${roleId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:roles");
  return result;
}

export async function deleteSotRole(roleId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/roles/${roleId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:roles");
  return result;
}

// ==================
// Device Types
// ==================

export async function fetchSotDeviceTypes(params?: {
  manufacturer_id?: number;
  manufacturer?: string;
  force?: boolean;
}): Promise<SotDeviceType[]> {
  const cacheKey = "sotdb:deviceTypes";
  const force = params?.force;
  if (!force) {
    const cached = await cacheManager.get<SotDeviceType[]>(cacheKey);
    if (cached && !params?.manufacturer_id && !params?.manufacturer) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
  }
  if (!params?.manufacturer_id && !params?.manufacturer) {
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const { force: _omit, ...queryParams } = params || {};
  const result = await http<SotDeviceType[]>(`/sotdb/device-types${qs(Object.keys(queryParams).length ? queryParams : undefined)}`);
  if (!params?.manufacturer_id && !params?.manufacturer) {
    await cacheManager.set(cacheKey, result, undefined, 30000);
  }
  return result;
}

export async function fetchSotDeviceType(deviceTypeId: number): Promise<SotDeviceType> {
  return http(`/sotdb/device-types/${deviceTypeId}`);
}

export async function createSotDeviceType(data: {
  model: string;
  manufacturer_id: number;
  slug?: string;
  part_number?: string;
  u_height?: number;
  is_full_depth?: boolean;
  subdevice_role?: string;
  description?: string;
}): Promise<SotDeviceType> {
  const result = await http<SotDeviceType>("/sotdb/device-types", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function updateSotDeviceType(
  deviceTypeId: number,
  data: Partial<{
    model: string;
    slug: string;
    manufacturer_id: number;
    part_number: string;
    u_height: number;
    is_full_depth: boolean;
    subdevice_role: string | null;
    description: string;
    physical_width: number | null;
    physical_height: number | null;
    canvas_width: number | null;
    canvas_height: number | null;
    weight: number | null;
  }>
): Promise<SotDeviceType> {
  const result = await http<SotDeviceType>(`/sotdb/device-types/${deviceTypeId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotDeviceType(deviceTypeId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/device-types/${deviceTypeId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Device Type Images
// ==================

/**
 * Upload a cropped device type image (front or rear).
 * Sends as multipart/form-data so we bypass the JSON http() helper.
 */
export async function uploadDeviceTypeImage(
  deviceTypeId: number,
  face: "front" | "rear",
  file: Blob,
  filename?: string,
): Promise<{ ok: boolean; path: string }> {
  const formData = new FormData();
  formData.append("file", file, filename || `${face}.png`);
  const res = await fetch(`${API_ROOT}/sotdb/device-types/${deviceTypeId}/images/${face}`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "Upload failed");
  }
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return res.json();
}

/**
 * Get the URL for a device type image.
 */
export function deviceTypeImageUrl(deviceTypeId: number, face: "front" | "rear"): string {
  return `${API_ROOT}/sotdb/device-types/${deviceTypeId}/images/${face}`;
}

/**
 * Delete a device type image.
 */
export async function deleteDeviceTypeImage(
  deviceTypeId: number,
  face: "front" | "rear",
): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/device-types/${deviceTypeId}/images/${face}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Devices
// ==================

export async function fetchSotDevices(params?: {
  site_id?: number;
  site?: string;
  rack_id?: number;
  role_id?: number;
  location_id?: number;
}): Promise<SotDevice[]> {
  const cacheKey = `sotdb:devices:${params?.site_id || "all"}`;
  const cached = await cacheManager.get<SotDevice[]>(cacheKey);
  if (cached && !params?.rack_id && !params?.role_id && !params?.location_id) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  if (!params?.rack_id && !params?.role_id && !params?.location_id) {
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const result = await http<SotDevice[]>(`/sotdb/devices${qs(params)}`);
  if (!params?.rack_id && !params?.role_id && !params?.location_id) {
    await cacheManager.set(cacheKey, result, undefined, 30000);
  }
  return result;
}

export async function fetchSotDevice(deviceId: number): Promise<SotDevice> {
  const cacheKey = `sotdb:device:${deviceId}`;
  const cached = await cacheManager.get<SotDevice>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);
  const result = await http<SotDevice>(`/sotdb/devices/${deviceId}`);
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

/** Fetch devices filtered by role slug (e.g. "patch-panel"). */
export async function fetchSotDevicesByRoleSlug(roleSlug: string): Promise<SotDevice[]> {
  const roles = await fetchSotRoles();
  const role = roles.find((r) => r.slug === roleSlug);
  if (!role) return [];
  return fetchSotDevices({ role_id: role.id });
}

export async function createSotDevice(data: {
  name: string;
  device_type_id: number;
  role_id: number;
  site_id: number;
  location_id?: number;
  rack_id?: number;
  position?: number;
  face?: string;
  status?: string;
  serial?: string;
  asset_tag?: string;
  description?: string;
  parent_device_id?: number;
}): Promise<SotDevice> {
  const result = await http<SotDevice>("/sotdb/devices", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function updateSotDevice(
  deviceId: number,
  data: Partial<{
    name: string;
    role_id: number;
    site_id: number;
    location_id: number;
    rack_id: number | null;
    position: number | null;
    face: string | null;
    status: string;
    serial: string;
    asset_tag: string;
    description: string;
    parent_device_id: number | null;
    bay_role: string | null;
    bay_capacity: number | null;
    slot_number: number | null;
  }>
): Promise<SotDevice> {
  const result = await http<SotDevice>(`/sotdb/devices/${deviceId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotDevice(deviceId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/devices/${deviceId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ====================
// Device Config Files
// ====================

/**
 * Upload a configuration file for a device.
 * Sends as multipart/form-data so we bypass the JSON http() helper.
 */
export async function uploadDeviceConfig(
  deviceId: number,
  file: File,
): Promise<{ ok: boolean; path: string; filename: string }> {
  const formData = new FormData();
  formData.append("file", file, file.name);
  const res = await fetch(`${API_ROOT}/sotdb/devices/${deviceId}/config`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "Upload failed");
  }
  await cacheManager.invalidateByPattern("sotdb:devices");
  return res.json();
}

/**
 * Get the URL for downloading a device's config file.
 */
export function deviceConfigUrl(deviceId: number): string {
  return `${API_ROOT}/sotdb/devices/${deviceId}/config`;
}

/**
 * Delete the configuration file for a device.
 */
export async function deleteDeviceConfig(
  deviceId: number,
): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/devices/${deviceId}/config`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Interface Templates
// ==================

export async function createSotInterfaceTemplate(data: {
  device_type_id: number;
  name: string;
  type: string;
  kind?: string;
  label?: string;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string }>("/sotdb/interface-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotInterfaceTemplate(templateId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/interface-templates/${templateId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Rear Port Templates
// ==================

export async function createSotRearPortTemplate(data: {
  device_type_id: number;
  name: string;
  type: string;
  kind?: string;
  positions?: number;
  label?: string;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; positions: number }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string; positions: number }>("/sotdb/rear-port-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotRearPortTemplate(templateId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/rear-port-templates/${templateId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Front Port Templates
// ==================

export async function createSotFrontPortTemplate(data: {
  device_type_id: number;
  name: string;
  type: string;
  kind?: string;
  rear_port_template_id?: number;
  rear_port_position?: number;
  label?: string;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string }>("/sotdb/front-port-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotFrontPortTemplate(templateId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/front-port-templates/${templateId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function clearSotDeviceTypeTemplates(deviceTypeId: number): Promise<{ deleted: boolean; interface_templates: number; rear_port_templates: number; front_port_templates: number }> {
  const result = await http<{ deleted: boolean; interface_templates: number; rear_port_templates: number; front_port_templates: number }>(`/sotdb/device-types/${deviceTypeId}/templates`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Device Interfaces
// ==================

export async function createSotInterface(data: {
  device_id: number;
  name: string;
  type: string;
  kind?: string;
  direction?: string;
  label?: string;
  enabled?: boolean;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; enabled: boolean; description?: string | null }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string; enabled: boolean }>("/sotdb/interfaces", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotInterface(interfaceId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/interfaces/${interfaceId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Device Rear Ports
// ==================

export async function createSotRearPort(data: {
  device_id: number;
  name: string;
  type: string;
  kind?: string;
  direction?: string;
  positions?: number;
  label?: string;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; positions: number; description?: string | null }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string; positions: number }>("/sotdb/rear-ports", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotRearPort(rearPortId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/rear-ports/${rearPortId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Device Front Ports
// ==================

export async function createSotFrontPort(data: {
  device_id: number;
  name: string;
  type: string;
  kind?: string;
  direction?: string;
  rear_port_id?: number;
  rear_port_position?: number;
  label?: string;
  description?: string;
}): Promise<{ id: number; name: string; label?: string | null; type: string; kind?: string | null; direction?: string | null; rear_port_id?: number | null; description?: string | null }> {
  const result = await http<{ id: number; name: string; label?: string | null; type: string; rear_port_id?: number | null }>("/sotdb/front-ports", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotFrontPort(frontPortId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/front-ports/${frontPortId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Device Licenses
// ==================

export async function fetchSotDeviceLicenses(params?: { device_id?: number }): Promise<SotDeviceLicense[]> {
  return http(`/sotdb/device-licenses${qs(params)}`);
}

export async function fetchSotDeviceLicense(licenseId: number): Promise<SotDeviceLicense> {
  return http(`/sotdb/device-licenses/${licenseId}`);
}

export async function createSotDeviceLicense(data: {
  device_id: number;
  license_name: string;
  product_code?: string;
  model?: string;
  description?: string;
}): Promise<SotDeviceLicense> {
  const result = await http<SotDeviceLicense>("/sotdb/device-licenses", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function updateSotDeviceLicense(
  licenseId: number,
  data: Partial<{
    license_name: string;
    product_code: string;
    model: string;
    description: string;
  }>
): Promise<SotDeviceLicense> {
  const result = await http<SotDeviceLicense>(`/sotdb/device-licenses/${licenseId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotDeviceLicense(licenseId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/device-licenses/${licenseId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// License Catalog
// ==================

export async function fetchSotLicenses(): Promise<SotLicense[]> {
  return http("/sotdb/licenses");
}

export async function fetchSotLicense(licenseId: number): Promise<SotLicense> {
  return http(`/sotdb/licenses/${licenseId}`);
}

export async function createSotLicense(data: {
  license_name: string;
  product_code?: string;
  model?: string;
  description?: string;
}): Promise<SotLicense> {
  return http<SotLicense>("/sotdb/licenses", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateSotLicense(
  licenseId: number,
  data: Partial<{
    license_name: string;
    product_code: string;
    model: string;
    description: string;
  }>
): Promise<SotLicense> {
  return http<SotLicense>(`/sotdb/licenses/${licenseId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteSotLicense(licenseId: number): Promise<{ ok: boolean }> {
  return http<{ ok: boolean }>(`/sotdb/licenses/${licenseId}`, { method: "DELETE" });
}

// ==================
// Cables
// ==================

export async function fetchSotCables(params?: { project_id?: string }): Promise<SotCable[]> {
  return http(`/sotdb/cables${qs(params)}`);
}

export async function fetchSotCable(cableId: number): Promise<SotCable> {
  return http(`/sotdb/cables/${cableId}`);
}

export async function createSotCable(data: {
  termination_a_type: string;
  termination_a_id: number;
  termination_b_type: string;
  termination_b_id: number;
  project_id?: string;
  label?: string;
  type?: string;
  status?: string;
  color?: string;
  length?: number;
  length_unit?: string;
  description?: string;
}): Promise<SotCable> {
  const result = await http<SotCable>("/sotdb/cables", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function updateSotCable(
  cableId: number,
  data: Partial<{
    label: string;
    type: string;
    status: string;
    color: string;
    length: number;
    length_unit: string;
    description: string;
  }>
): Promise<SotCable> {
  const result = await http<SotCable>(`/sotdb/cables/${cableId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function deleteSotCable(cableId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/cables/${cableId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

export async function reresolveSotCables(projectId: string): Promise<{ ok: boolean }> {
  return http<{ ok: boolean }>(`/sotdb/cables/reresolve?project_id=${encodeURIComponent(projectId)}`, { method: "POST" });
}

// ==================
// Interfaces (list / get / update)
// ==================

export async function fetchSotInterfaces(params?: {
  device_id?: number;
}): Promise<SotInterface[]> {
  return http(`/sotdb/interfaces${qs(params)}`);
}

export async function fetchSotInterface(interfaceId: number): Promise<SotInterface> {
  return http(`/sotdb/interfaces/${interfaceId}`);
}

export async function updateSotInterface(
  interfaceId: number,
  data: Partial<{
    name: string;
    label: string;
    type: string;
    kind: string;
    enabled: boolean;
    description: string;
  }>
): Promise<SotInterface> {
  const result = await http<SotInterface>(`/sotdb/interfaces/${interfaceId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Rear Ports (list / get / update)
// ==================

export async function fetchSotRearPorts(params?: {
  device_id?: number;
}): Promise<SotRearPort[]> {
  return http(`/sotdb/rear-ports${qs(params)}`);
}

export async function fetchSotRearPort(rearPortId: number): Promise<SotRearPort> {
  return http(`/sotdb/rear-ports/${rearPortId}`);
}

export async function updateSotRearPort(
  rearPortId: number,
  data: Partial<{
    name: string;
    label: string;
    type: string;
    kind: string;
    positions: number;
    description: string;
  }>
): Promise<SotRearPort> {
  const result = await http<SotRearPort>(`/sotdb/rear-ports/${rearPortId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Front Ports (list / get / update)
// ==================

export async function fetchSotFrontPorts(params?: {
  device_id?: number;
}): Promise<SotFrontPort[]> {
  return http(`/sotdb/front-ports${qs(params)}`);
}

export async function fetchSotFrontPort(frontPortId: number): Promise<SotFrontPort> {
  return http(`/sotdb/front-ports/${frontPortId}`);
}

export async function updateSotFrontPort(
  frontPortId: number,
  data: Partial<{
    name: string;
    label: string;
    type: string;
    kind: string;
    rear_port_id: number;
    rear_port_position: number;
    description: string;
  }>
): Promise<SotFrontPort> {
  const result = await http<SotFrontPort>(`/sotdb/front-ports/${frontPortId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:devices");
  return result;
}

// ==================
// Device Bay Templates
// ==================

export type SotDeviceBayTemplate = {
  id: number;
  name: string;
  device_type_id: number;
  label?: string | null;
  position?: number | null;
  description?: string | null;
};

export async function fetchSotDeviceBayTemplates(params?: {
  device_type_id?: number;
}): Promise<SotDeviceBayTemplate[]> {
  return http(`/sotdb/device-bay-templates${qs(params)}`);
}

export async function createSotDeviceBayTemplate(data: {
  device_type_id: number;
  name: string;
  label?: string;
  position?: number;
  description?: string;
}): Promise<SotDeviceBayTemplate> {
  const result = await http<SotDeviceBayTemplate>("/sotdb/device-bay-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotDeviceBayTemplate(templateId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/device-bay-templates/${templateId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Module Bay Templates
// ==================

export type SotModuleBayTemplate = {
  id: number;
  name: string;
  device_type_id: number;
  label?: string | null;
  position?: number | null;
  description?: string | null;
};

export async function fetchSotModuleBayTemplates(params?: {
  device_type_id?: number;
}): Promise<SotModuleBayTemplate[]> {
  return http(`/sotdb/module-bay-templates${qs(params)}`);
}

export async function createSotModuleBayTemplate(data: {
  device_type_id: number;
  name: string;
  label?: string;
  position?: number;
  description?: string;
}): Promise<SotModuleBayTemplate> {
  const result = await http<SotModuleBayTemplate>("/sotdb/module-bay-templates", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

export async function deleteSotModuleBayTemplate(templateId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/module-bay-templates/${templateId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:deviceTypes");
  return result;
}

// ==================
// Choices (port types - NetBox independent)
// ==================

export async function fetchSotChoices(): Promise<SotChoices> {
  return http("/sotdb/choices");
}

// ==================
// Excel Import API
// ==================

export type ExcelProductRow = {
  row_number: number;
  supplier?: string | null;
  manufacturer?: string | null;
  model_code?: string | null;
  model?: string | null;
  description?: string | null;
  description_en?: string | null;
  quantity?: number;
  weight?: string | null;
  height?: string | null;
  power?: string | null;
  material_id?: string | null;
};

export type ExcelParseResult = {
  ok: boolean;
  sheet_name?: string | null;
  total_rows: number;
  unique_products: number;
  duplicates_merged: number;
  products: ExcelProductRow[];
  errors: string[];
  unique_manufacturers: string[];
  unique_suppliers: string[];
};

export type EnrichedProduct = ExcelProductRow & {
  ai_confidence?: "high" | "medium" | "low";
  ai_role?: string;
  ai_u_height?: number;
  ai_ports?: Array<{ name: string; type: string; kind?: string; direction: string }>;
  ai_manufacturer?: string;
  ai_name_prefix?: string;
  ai_is_full_depth?: boolean;
  ai_description?: string;
  is_device?: boolean;
  skip_reason?: string | null;
  // User can override before commit
  _selected?: boolean;
};

export type ImportCommitResult = {
  created: {
    manufacturers: number;
    roles: number;
    device_types: number;
    devices: number;
  };
  errors: string[];
  skipped_existing: string[];
};

export async function parseEquipmentExcel(
  file: File,
): Promise<ExcelParseResult> {
  const form = new FormData();
  form.append("file", file);
  // Do NOT set Content-Type — browser sets multipart boundary automatically
  const res = await fetch(`${API_ROOT}/sotdb/import/parse-excel`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try { const j = JSON.parse(text); if (j?.detail) detail = j.detail; } catch {}
    throw new Error(detail || `Parsing failed (${res.status})`);
  }
  return res.json();
}

export async function aiEnrichProducts(
  products: ExcelProductRow[],
  onProgress?: (batch: number, totalBatches: number, phase?: string) => void,
): Promise<{ enriched: EnrichedProduct[]; total: number; batch_errors: string[] }> {
  const res = await fetch(`${API_ROOT}/sotdb/import/ai-enrich`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({ products }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try { const j = JSON.parse(text); if (j?.detail) detail = j.detail; } catch {}
    throw new Error(detail || `AI enrichment failed (${res.status})`);
  }

  // Parse SSE stream — results arrive batch-by-batch
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const allEnriched: EnrichedProduct[] = [];
  let batchErrors: string[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    // SSE events are separated by double newlines
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith("data: ")) continue;
      try {
        const data = JSON.parse(line.slice(6));
        if (data.type === "search_done") {
          onProgress?.(0, 0, `Web search complete: ${data.with_results}/${data.searched} products found`);
        } else if (data.type === "batch") {
          allEnriched.push(...data.products);
          onProgress?.(data.batch, data.total_batches, "enriching");
        } else if (data.type === "done") {
          batchErrors = data.batch_errors || [];
        }
      } catch {
        // Skip malformed SSE events
      }
    }
  }

  return { enriched: allEnriched, total: allEnriched.length, batch_errors: batchErrors };
}

export async function commitImport(
  products: EnrichedProduct[],
  siteId: number | null,
  createDevices: boolean,
  roleColors?: Record<string, string>,
  netboxSynced?: boolean,
): Promise<ImportCommitResult> {
  const res = await fetch(`${API_ROOT}/sotdb/import/commit`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({
      products,
      site_id: siteId,
      create_devices: createDevices,
      role_colors: roleColors,
      netbox_synced: netboxSynced ?? false,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try { const j = JSON.parse(text); if (j?.detail) detail = j.detail; } catch {}
    throw new Error(detail || `Import commit failed (${res.status})`);
  }
  return res.json();
}

// ==================
// Manual Excel Import (AX format)
// ==================

export type ManualExcelItem = {
  item_code: string;
  model: string;
  model_code: string;
  description: string;
  manufacturer: string;
  quantity: number;
  serial_numbers: string[];
  task_name: string | null;
  unit_price: number | null;
  currency: string | null;
};

export type ManualExcelParseResult = {
  ok: boolean;
  sheet_name: string | null;
  total_rows: number;
  unique_items: ManualExcelItem[];
  errors: string[];
  unique_manufacturers: string[];
};

export async function parseEquipmentExcelManual(
  file: File,
  sheetName?: string,
): Promise<ManualExcelParseResult> {
  const form = new FormData();
  form.append("file", file);
  const params = sheetName ? `?sheet_name=${encodeURIComponent(sheetName)}` : "";
  const res = await fetch(`${API_ROOT}/sotdb/import/parse-excel-manual${params}`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try { const j = JSON.parse(text); if (j?.detail) detail = j.detail; } catch {}
    throw new Error(detail || `Parsing failed (${res.status})`);
  }
  return res.json();
}

// ==================
// Device Snapshots
// ==================

export type SotDeviceSnapshot = {
  id: number;
  name: string;
  device_type_id: number;
  device_type?: {
    id: number;
    model: string;
    slug: string;
    manufacturer?: { id: number; name: string; slug: string } | null;
  } | null;
  data: {
    w: number;
    h: number;
    ports: Array<{
      id: string;
      name: string;
      type: string;
      direction: string;
      family?: string | null;
      kind?: string | null;
      tags?: Array<{ tag: string }>;
      commentIn?: string | null;
      commentOut?: string | null;
      description?: string | null;
      label?: string | null;
    }>;
    portSeparators?: number[];
    comments?: Array<{
      id: string;
      text: string;
      x: number;
      y: number;
      color: string;
      fontSize: number;
    }>;
  };
  description?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export async function fetchSotSnapshots(params?: {
  device_type_id?: number;
}): Promise<SotDeviceSnapshot[]> {
  const cacheKey = `sotdb:snapshots:${params?.device_type_id || "all"}`;
  const cached = await cacheManager.get<SotDeviceSnapshot[]>(cacheKey);
  if (cached) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }
  perfMonitor.recordCacheMiss(cacheKey);

  const result = await http<SotDeviceSnapshot[]>(`/sotdb/snapshots${qs(params)}`);
  await cacheManager.set(cacheKey, result, undefined, 30000);
  return result;
}

export async function fetchSotSnapshot(snapshotId: number): Promise<SotDeviceSnapshot> {
  return http(`/sotdb/snapshots/${snapshotId}`);
}

export async function createSotSnapshot(data: {
  name: string;
  device_type_id: number;
  data: Record<string, any>;
  description?: string;
}): Promise<SotDeviceSnapshot> {
  const result = await http<SotDeviceSnapshot>("/sotdb/snapshots", {
    method: "POST",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:snapshots");
  return result;
}

export async function updateSotSnapshot(
  snapshotId: number,
  data: Partial<{
    name: string;
    data: Record<string, any>;
    description: string;
  }>
): Promise<SotDeviceSnapshot> {
  const result = await http<SotDeviceSnapshot>(`/sotdb/snapshots/${snapshotId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  await cacheManager.invalidateByPattern("sotdb:snapshots");
  return result;
}

export async function deleteSotSnapshot(snapshotId: number): Promise<{ ok: boolean }> {
  const result = await http<{ ok: boolean }>(`/sotdb/snapshots/${snapshotId}`, { method: "DELETE" });
  await cacheManager.invalidateByPattern("sotdb:snapshots");
  return result;
}

// ==================
// Ghost Port Cleanup
// ==================

export async function cleanupGhostPorts(): Promise<{
  deleted_interfaces: number;
  deleted_rear_ports: number;
  deleted_front_ports: number;
  total_deleted: number;
}> {
  return http("/sotdb/cleanup-ghost-ports", { method: "POST" });
}
