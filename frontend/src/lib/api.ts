// frontend/src/lib/api.ts
import { API_ROOT, authHeaders } from "../components/lib/auth";
import { getSessionProjectId } from "./projectSession";
import { perfMonitor } from "./performanceMonitor";
import { cacheManager } from "./cacheManager";

type Json = Record<string, any>;

export type GenerationError = { code: string; message: string; path?: string | null };
export type NetboxContextInput = {
  useNetbox?: boolean;
  role?: string;
  manufacturer?: string;
  deviceType?: string;
  deviceName?: string;
  ports?: string[];
};
export type GenerationContext = {
  projectId?: string | null;
  currentGraph?: Json | null;
  mode?: string | null;
  netboxContext?: NetboxContextInput | null;
};

export type GenerateResponse = {
  ok: boolean;
  graph?: Json | null;
  partialGraph?: Json | null;
  errors: GenerationError[];
  uiMessage?: string | null;
  rawModelOutput?: string | null;
};

/* =========================
   Low-level fetch helper
========================= */

/** Extract the detail string from a JSON error body, falling back to the raw text. */
function parseErrorDetail(text: string, fallback?: string): string {
  try {
    const json = JSON.parse(text);
    if (json && typeof json.detail === "string") return json.detail;
  } catch { /* not JSON */ }
  return text || fallback || "Unknown error";
}

/** Extract a human-readable error message from an HTTP response. */
async function extractErrorMessage(res: Response, fallbackContext?: string): Promise<string> {
  const text = await res.text().catch(() => "");
  return parseErrorDetail(text, `${fallbackContext || "Request"} failed (${res.status})`);
}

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
  const projectId = getSessionProjectId();
  if (projectId && !baseHeaders.has("X-Project-Id")) {
    baseHeaders.set("X-Project-Id", projectId);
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
        if (json && typeof json.detail === "string") {
          detail = json.detail;
        }
      } catch { /* not JSON, keep raw text */ }
      throw new Error(detail || `HTTP ${res.status} ${res.statusText}`);
    }
    // Some endpoints (e.g., plain "OK") might be empty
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

/* =========================
   Generic app endpoints
========================= */
export async function getCatalog() {
  // Check cache first (7-day TTL for device catalog)
  const cached = await cacheManager.get<Json>("deviceCatalog");
  if (cached) {
    perfMonitor.recordCacheHit("deviceCatalog");
    return cached;
  }

  perfMonitor.recordCacheMiss("deviceCatalog");

  const result = await perfMonitor.trackFetch("catalog", async () => {
    return http("/catalog");
  });

  // Cache the result
  await cacheManager.set("deviceCatalog", result);

  return result;
}

export async function generate(
  instruction: string,
  context?: GenerationContext
): Promise<GenerateResponse> {
  const payload: Record<string, any> = { prompt: instruction, instruction };
  if (context) {
    payload.context = {
      projectId: context.projectId ?? undefined,
      currentGraph: context.currentGraph ?? undefined,
      mode: context.mode ?? undefined,
      netboxContext: context.netboxContext ?? undefined,
    };
  }
  return http("/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type LayoutResponse = {
  ok: boolean;
  layout?: { nodes?: { id: string; x: number; y: number }[] };
};

export async function layoutGraph(graph: Json, options?: Json): Promise<LayoutResponse> {
  return http("/layout", {
    method: "POST",
    body: JSON.stringify({ graph, options }),
  });
}

/* =========================
   NetBox Types
========================= */
export type NetboxSite = { id: number; name: string; slug: string };
export type NetboxManufacturer = { id: number; name: string; slug: string };
export type NetboxDeviceType = {
  id: number;
  model: string;
  slug: string;
  manufacturer?: { id: number; name: string; slug: string };
  u_height?: number | null;
  subdevice_role?: "parent" | "child" | "" | null;
  description?: string | null;
  device_bays?: Array<{ id?: number; name?: string; position?: number | null }>;
  module_bays?: Array<{ id?: number; name?: string; position?: number | null }>;
};
export type NetboxModuleType = {
  id: number;
  model: string;
  slug?: string;
  manufacturer?: { id?: number; name?: string; slug?: string };
};
export type NetboxDeviceBay = {
  id: number;
  name: string;
  position?: number | null;
  device?: { id?: number; name?: string };
  installed_device?: { id?: number; name?: string } | null;
};
export type NetboxModuleBay = {
  id: number;
  name: string;
  position?: number | null;
  device?: { id?: number; name?: string };
  installed_module?: { id?: number; name?: string } | null;
};
export type NetboxRack = {
  id: number;
  name: string;
  slug?: string;
  display?: string;
  site?: { id?: number; name?: string; slug?: string };
  site_slug?: string;
  location?: { id?: number; name?: string; slug?: string } | null;
  status?: string;
  site_id?: number;
  location_id?: number | null;
  u_height?: number | null;
};
export type NetboxPort = { id: string; name: string; type: string; direction: "IN" | "OUT" };
export type NetboxDevice = {
  id: number;
  name: string;
  device_role?: { name?: string; slug?: string };
  role?: { name?: string; slug?: string }; // sometimes returned as `role`
  device_type?: { model?: string; slug?: string };
  site?: { name?: string; slug?: string };
  ports?: NetboxPort[];
  parent_device?: { id?: number; name?: string };
  device_bay?: { id?: number; name?: string };
  device_bays?: NetboxDeviceBay[];
  module_bays?: NetboxModuleBay[];
};
export type NetboxRole = { id: number; name: string; slug?: string; color?: string };
export type NetboxBaySummary = {
  id: number;
  name: string;
  position?: number | null;
  type: "device" | "module";
  occupant_name?: string | null;
  occupant_id?: number | null;
  occupant_netbox_id?: number | null;
  occupant_device_id?: string | null;
  occupant_project_device_id?: string | null;
};
export type NetboxBayOccupancy = {
  device_bays_total: number;
  device_bays_used: number;
  module_bays_total: number;
  module_bays_used: number;
};
export type NetboxBayParentDevice = {
  id: number;
  name: string;
  device_type?: NetboxDeviceType;
  role?: NetboxRole;
  rack?: NetboxRack;
  site?: NetboxSite;
  manufacturer?: NetboxManufacturer;
  bay_occupancy?: NetboxBayOccupancy;
};
export type NetboxBayParentsResponse = {
  devices: NetboxBayParentDevice[];
  installed_by_device_id?: Record<
    string,
    {
      parent_device_id: number;
      parent_name?: string | null;
      bay_name?: string | null;
      bay_position?: number | null;
    }
  >;
};
export type NetboxBaysResponse = {
  device_id: number;
  bays: NetboxBaySummary[];
  created_device?: Record<string, any> | null;
  child_device_id?: number | null;
};
export type NetboxInstallBayRequest = {
  project_id: string;
  parent_device_id: number;
  bay_id: number;
  bay_type: "device" | "module";
  device_type_id?: number | null;
  device_role_id?: number;
  module_type_id?: number | null;
  name: string;
};

export type NetboxImportDeviceRequest = {
  project_id: string;
  device_id?: number;
  device_ids?: number[];
  canvas_key?: string;
};

export type NetboxPlannedDevice = {
  name: string;
  exists?: boolean;
  conflicts?: string[];
};

export type NetboxPlannedPort = {
  device_name: string;
  name: string;
  conflicts?: string[];
};

export type NetboxPlannedCable = {
  key: string;
  label?: string | null;
  a_device: string;
  a_port: string;
  a_family?: string | null;
  b_device: string;
  b_port: string;
  b_family?: string | null;
  exists?: boolean;
  conflicts?: string[];
};

export type NetboxCable = {
  id: number;
  label?: string | null;
  a_device: string;
  a_port: string;
  b_device: string;
  b_port: string;
};

export type NetboxExportPlan = {
  site?: string;
  location?: string | null;
  conflicts?: string[];
  devices?: NetboxPlannedDevice[];
  ports?: NetboxPlannedPort[];
  cables?: NetboxPlannedCable[];
};

export type NetboxApplyExportPayload = {
  graph: any;
  config: any;
  projectId?: string | null;
};

export async function netboxApplyExport(
  payload: NetboxApplyExportPayload
): Promise<any> {
  return http("/netbox/apply-export", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function netboxListCables(params: {
  site?: string;
  location?: string | null;
}): Promise<NetboxCable[]> {
  return http(`/netbox/cables${qs(params)}`);
}

export async function netboxDeleteCables(payload: {
  cable_ids: number[];
}): Promise<{ ok: boolean; deleted: number[]; errors?: any[] }> {
  return http("/netbox/cables/delete", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* For exporting ports */
export type InterfaceInput = {
  name: string;
  type: string;          // e.g., "1000base-t", "virtual"
  description?: string;
};

export type RearPortInput = {
  name: string;
  type: string;          // e.g., "8p8c", "lc", "bnc"
  positions: number;     // >= 1
  description?: string;
};

export type FrontPortInput = {
  name: string;
  type: string;          // "8p8c", "lc", ...
  rear_port_id: number;  // must be a REAL NetBox rear port id when creating
  rear_port_position: number; // 1..positions
  description?: string;
};

/* =========================
   NetBox Readers
========================= */
export async function fetchNetboxSites(limit = 200, name_ic?: string): Promise<NetboxSite[]> {
  const cacheKey = !name_ic ? "netbox:sites" : null;
  if (cacheKey) {
    const cached = await cacheManager.get<NetboxSite[]>(cacheKey);
    if (cached) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const q = new URLSearchParams({ limit: String(limit) });
  if (name_ic) q.set("name_ic", name_ic);

  const data = await perfMonitor.trackFetch("netbox/sites", async () => {
    return http<{ count: number; results: NetboxSite[] }>(`/netbox/sites?${q.toString()}`);
  });

  const result = data?.results ?? [];
  if (cacheKey) {
    await cacheManager.set(cacheKey, result, undefined, 60000);
  }
  return result;
}

export async function fetchNetboxRoles(limit = 200, name_ic?: string): Promise<NetboxRole[]> {
  const cacheKey = !name_ic ? "netbox:roles" : null;
  if (cacheKey) {
    const cached = await cacheManager.get<NetboxRole[]>(cacheKey);
    if (cached) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const q = new URLSearchParams({ limit: String(limit) });
  if (name_ic) q.set("name_ic", name_ic);

  const data = await perfMonitor.trackFetch("netbox/roles", async () => {
    return http<{ count: number; results: NetboxRole[] }>(`/netbox/roles?${q.toString()}`);
  });

  const result = data?.results ?? [];
  if (cacheKey) {
    await cacheManager.set(cacheKey, result, undefined, 60000);
  }
  return result;
}

export async function fetchNetboxManufacturers(limit = 200, name_ic?: string): Promise<NetboxManufacturer[]> {
  const cacheKey = !name_ic ? "netbox:manufacturers" : null;
  if (cacheKey) {
    const cached = await cacheManager.get<NetboxManufacturer[]>(cacheKey);
    if (cached) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const q = new URLSearchParams({ limit: String(limit) });
  if (name_ic) q.set("name_ic", name_ic);

  const data = await perfMonitor.trackFetch("netbox/manufacturers", async () => {
    return http<{ count: number; results: NetboxManufacturer[] }>(`/netbox/manufacturers?${q.toString()}`);
  });

  const result = data?.results ?? [];
  if (cacheKey) {
    await cacheManager.set(cacheKey, result, undefined, 60000);
  }
  return result;
}

export async function fetchNetboxRacks(
  params: {
    site: string;
    location_id?: number;
    limit?: number;
  },
  opts?: { signal?: AbortSignal }
): Promise<NetboxRack[]> {
  const limit = params.limit ?? 200;
  const siteKey = (params.site || "").split(":")[0].trim();
  const cacheKey = !opts?.signal ? `netbox:racks:${siteKey}:${params.location_id ?? "all"}` : null;
  if (cacheKey) {
    const cached = await cacheManager.get<NetboxRack[]>(cacheKey);
    if (cached) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const q = new URLSearchParams({ limit: String(limit), site: siteKey });
  if (params.location_id != null) q.set("location_id", String(params.location_id));
  const data = await http<{ count: number; results: NetboxRack[] } | NetboxRack[]>(
    `/netbox/racks?${q.toString()}`,
    { signal: opts?.signal }
  );
  const result = Array.isArray(data) ? data : (data?.results ?? []);
  if (cacheKey) {
    await cacheManager.set(cacheKey, result, undefined, 60000);
  }
  return result;
}

export async function fetchNetboxDeviceTypes(params?: {
  manufacturer_id?: number;
  manufacturer?: number | string;
  limit?: number;
  offset?: number;
  model?: string;
  slug?: string;
  include_bays?: boolean;
}): Promise<any[]> {
  // Check cache for device types (7-day TTL)
  const cacheKey = params?.include_bays ? "deviceTypes:withBays" : "deviceTypes";
  const cached = await cacheManager.get<any[]>(cacheKey);
  if (cached && !params?.manufacturer_id && !params?.manufacturer && !params?.model && !params?.slug) {
    perfMonitor.recordCacheHit(cacheKey);
    return cached;
  }

  perfMonitor.recordCacheMiss(cacheKey);

  const url = `${API_ROOT}/netbox/device-types${qs({ limit: params?.limit ?? 200, ...(params || {}) })}`;

  const data = await perfMonitor.trackFetch("netbox/device-types", async () => {
    const res = await fetch(url, { headers: authHeaders() });
    if (!res.ok) throw new Error(await extractErrorMessage(res, "Fetching device types"));
    return res.json();
  });

  // Normalize response
  const result = Array.isArray(data) ? data : (data.results ?? []);

  // Cache if this was a full fetch (no filters)
  if (!params?.manufacturer_id && !params?.manufacturer && !params?.model && !params?.slug) {
    await cacheManager.set(cacheKey, result);
  }

  return result;
}

export async function fetchNetboxModuleTypes(params?: {
  manufacturer?: number | string;
  limit?: number;
  offset?: number;
  model?: string;
  slug?: string;
}): Promise<NetboxModuleType[]> {
  const url = `${API_ROOT}/netbox/module-types${qs({ limit: params?.limit ?? 200, ...(params || {}) })}`;
  const res = await fetch(url, { headers: authHeaders() });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Fetching module types"));
  const data = await res.json();
  return Array.isArray(data) ? data : (data.results ?? []);
}

export async function fetchNetboxDeviceTypeComponents(deviceTypeId: number): Promise<{
  interfaces: any[];
  rear_ports: any[];
  front_ports: any[];
  power_ports: any[];
}> {
  return http(`/netbox/device-type-components/${deviceTypeId}`);
}

export async function fetchNetboxBayParents(): Promise<NetboxBayParentsResponse> {
  return http("/netbox/bays/parents");
}

export async function fetchNetboxBays(deviceId: number): Promise<NetboxBaysResponse> {
  return http(`/netbox/bays/${deviceId}`);
}

export async function installNetboxBayDevice(payload: NetboxInstallBayRequest): Promise<NetboxBaysResponse> {
  return http("/netbox/bays/install", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function importNetboxDeviceToProject(
  payload: NetboxImportDeviceRequest,
): Promise<{ device?: Record<string, any> | null; devices?: Record<string, any>[] | null; project?: Record<string, any> | null }> {
  return http("/netbox/devices/import", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function importSingleNetboxDeviceToProject(
  payload: NetboxImportDeviceRequest,
): Promise<{ device?: Record<string, any> | null; devices?: Record<string, any>[] | null; project?: Record<string, any> | null }> {
  return importNetboxDeviceToProject(payload);
}

export async function fetchNetboxDevicesBySite(
  site: string,
  limit = 200,
  opts?: { includePorts?: boolean; lazyPorts?: boolean }
): Promise<NetboxDevice[]> {
  const q = new URLSearchParams({ site, limit: String(limit) });
  if (opts?.includePorts) q.set("include_ports", "true");
  // Enable lazy loading by default to avoid 413 errors with large sites
  const lazyPorts = opts?.lazyPorts ?? true;
  q.set("lazy_ports", String(lazyPorts));
  const data = await http<{ count: number; results: NetboxDevice[] }>(`/netbox/devices-by-site?${q.toString()}`);
  return data?.results ?? [];
}

/**
 * Fetch ports for a single device on-demand (lazy loading).
 * Called when user adds device to canvas from master view.
 */
export async function fetchDevicePorts(deviceId: number): Promise<NetboxPort[]> {
  try {
    const data = await http<{ device_id: number; ports: NetboxPort[] }>(
      `/netbox/device/${deviceId}/ports`
    );
    return data?.ports ?? [];
  } catch (error) {
    console.error(`Error fetching ports for device ${deviceId}:`, error);
    return [];
  }
}

export async function fetchNetboxChoices(): Promise<{
  interface_types: { value: string; label: string }[];
  rear_port_types: { value: string; label: string }[];
  front_port_types: { value: string; label: string }[];
}> {
  // pick the path your backend exposes; if unsure, try "/netbox/choices"
  return http("/netbox/choices");
}

/* =========================
   NetBox Writers
========================= */
export async function prepareNetboxDevice(body: {
  name: string;
  site: string;         // slug or name
  role: string;         // slug or name
  device_type: string;  // model or slug
  manufacturer?: string;
  status?: string;
  serial?: string;
  rack?: string;
  position?: number;
  face?: "front" | "rear";
}) {
  return http<{ ready_to_post: boolean; payload: Json; resolved: Json }>("/netbox/prepare-device", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// ---- Device Roles ----
export async function fetchNetboxRoleColors(): Promise<string[]> {
  return http("/netbox/device-role-colors");
}

export async function createNetboxRole(input: { name: string; slug?: string; color?: string }) {
  const res = await fetch(`${API_ROOT}/netbox/roles`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating role"));
  return res.json();
}

export async function patchNetboxRole(roleId: number, payload: Partial<{ name: string; slug: string; color?: string }>) {
  const res = await fetch(`${API_ROOT}/netbox/roles/${roleId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Updating role"));
  return res.json();
}

export async function ensureNetboxRole(name: string, slug?: string, color?: string): Promise<NetboxRole> {
  const roles = await fetchNetboxRoles(500);
  const wantSlug = _norm(slug);
  const wantName = _norm(name);

  const hit =
    roles.find((r: any) => wantSlug && _norm(r.slug || r.name) === wantSlug) ||
    roles.find((r: any) => _norm(r.name) === wantName);

  // Normalize the color (ensures 6-char hex without #)
  const normalizedColor = color ? normalizeHexColor(color) : undefined;

  if (hit) {
    const updates: any = {};
    if (slug && _norm(hit.slug || hit.name) !== wantSlug) updates.slug = slug;
    if (name && hit.name !== name) updates.name = name;
    const existingColor = normalizeHexColor(hit.color);
    if (normalizedColor && normalizedColor !== existingColor) updates.color = `#${normalizedColor}`;
    if (Object.keys(updates).length) {
      try {
        return await patchNetboxRole(hit.id, updates);
      } catch {
        // fall through to returning the existing role
      }
    }
    return hit as NetboxRole;
  }

  // When creating a new role, ensure color has # prefix for NetBox API
  const colorWithHash = normalizedColor ? `#${normalizedColor}` : undefined;
  return await createNetboxRole({ name, slug, color: colorWithHash });
}

export async function ensureNetboxDevice(input: {
  name: string;
  site: string | number;
  role: string | number;
  deviceType?: string;
  device_type?: string;
  manufacturer?: string;
  status?: string;
  rack?: number;
  position?: number;
  face?: string;
  serial?: string;
}) {
  const payload = {
    name: input.name,
    site: input.site,
    role: input.role,
    deviceType: input.deviceType ?? input.device_type,
    manufacturer: input.manufacturer,
    status: input.status,
    rack: input.rack,
    position: input.position,
    face: input.face,
    serial: input.serial,
  };

  return http("/netbox/devices/ensure", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createNetboxDevice(body: Json) {
  return http("/netbox/devices/create", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function createNetboxDeviceFromPayload(payload: Record<string, any>) {
  // backend accepts { payload } or full body (it calls prepare if payload missing)
  return http("/netbox/create-device", {
    method: "POST",
    body: JSON.stringify({ payload }),
  });
}

export async function fetchNetboxDeviceWithPorts(
  device: string,
  site?: string
): Promise<{ device: any; interfaces: any[]; front_ports: any[]; rear_ports: any[] }> {
  const q = new URLSearchParams({ device });
  if (site) q.set("site", site);
  return http(`/netbox/device-with-ports?${q.toString()}`);
}

export async function createNetboxInterfaces(args: {
  device_id: number;
  interfaces: { name: string; type: string; description?: string }[];
}) {
  return http("/netbox/create-interfaces", { method: "POST", body: JSON.stringify(args) });
}

export async function createNetboxRearPorts(args: {
  device_id: number;
  rear_ports: { name: string; type: string; positions?: number; description?: string }[];
}) {
  return http("/netbox/create-rear-ports", { method: "POST", body: JSON.stringify(args) });
}

export async function createNetboxFrontPorts(args: {
  device_id: number;
  front_ports: {
    name: string;
    type: string;
    rear_port_id?: number;     // preferred
    rear_port?: string;        // or by name
    rear_port_position?: number;
    description?: string;
  }[];
}) {
  return http("/netbox/create-front-ports", { method: "POST", body: JSON.stringify(args) });
}

/** Bulk create interfaces for a device. */
export async function createInterfaces(device_id: number, interfaces: InterfaceInput[]) {
  return http("/netbox/create-interfaces", {
    method: "POST",
    body: JSON.stringify({ device_id, interfaces }),
  });
}

/** Bulk create rear ports for a device. */
export async function createRearPorts(device_id: number, rear_ports: RearPortInput[]) {
  return http("/netbox/create-rear-ports", {
    method: "POST",
    body: JSON.stringify({ device_id, rear_ports }),
  });
}

/** Bulk create front ports for a device. */
export async function createFrontPorts(device_id: number, front_ports: FrontPortInput[]) {
  return http("/netbox/create-front-ports", {
    method: "POST",
    body: JSON.stringify({ device_id, front_ports }),
  });
}

export async function syncDevicePorts(
  device_id: number,
  plan: {
    device_local_id?: string | null;
    interfaces?: InterfaceInput[];
    rear_ports?: RearPortInput[];
    front_ports?: (FrontPortInput & { rear_port_name?: string })[];
  },
) {
  const front_ports = (plan.front_ports || []).map((fp) => ({
    ...fp,
    rear_port: (fp as any).rear_port ?? (fp as any).rear_port_name,
  }));

  return http(`/netbox/devices/${device_id}/sync-ports`, {
    method: "POST",
    body: JSON.stringify({
      device_local_id: plan.device_local_id ?? undefined,
      interfaces: plan.interfaces || [],
      rear_ports: plan.rear_ports || [],
      front_ports,
    }),
  });
}

/* =========================
   Dev helper (window)
========================= */
export const api = {
  getCatalog,
  generate,

  fetchNetboxSites,
  fetchNetboxRoles,
  fetchNetboxManufacturers,
  fetchNetboxRacks,
  fetchNetboxDeviceTypes,
  fetchNetboxDevicesBySite,
  fetchNetboxDeviceWithPorts,
  fetchDevicePorts,
  fetchNetboxChoices,
  netboxSync,
  netboxPreviewSync,

  prepareNetboxDevice,
  createNetboxDevice,
  ensureNetboxDevice,
  rackNetboxDevice,
  updateNetboxDeviceRack,
  unrackNetboxDevice,
  createNetboxDeviceFromPayload,
  createInterfaces,
  createRearPorts,
  createFrontPorts,

  // Cache management
  clearAllCaches,
  invalidateDeviceCaches,
  getCacheStats,
  logPerformanceSummary,
};

declare global { interface Window { leonardoApi?: typeof api } }
// @ts-ignore
if (typeof window !== "undefined") window.leonardoApi = api;

export async function createNetboxSite(input: { name: string; slug?: string }) {
  const res = await fetch(`${API_ROOT}/netbox/sites`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating site"));
  return res.json();
}

export async function ensureNetboxSite(name: string, slug?: string) {
  const sites = await fetchNetboxSites(500);
  const hit =
    sites.find((s) => slug && (s.slug || s.name) === slug) ||
    sites.find((s) => s.name === name);
  if (hit) return hit;
  return await createNetboxSite({ name, slug });
}

// ---- Locations ----
export type NetboxLocation = {
  id: number;
  name: string;
  slug?: string;
  site_id?: number;
  site?: { id: number; name: string; slug?: string };
  parent?: number | null;
};

const _norm = (v: string | undefined | null) =>
  (v ?? "").toString().trim().toLowerCase();

export async function fetchNetboxLocations(
  siteSlugOrName?: string,
  limit = 500,
  signal?: AbortSignal
): Promise<NetboxLocation[]> {
  const siteKey = (siteSlugOrName || "").split(":")[0].trim();
  const cacheKey = !signal ? `netbox:locations:${siteKey || "all"}` : null;
  if (cacheKey) {
    const cached = await cacheManager.get<NetboxLocation[]>(cacheKey);
    if (cached) {
      perfMonitor.recordCacheHit(cacheKey);
      return cached;
    }
    perfMonitor.recordCacheMiss(cacheKey);
  }

  const params = new URLSearchParams({ limit: String(limit) });
  if (siteKey) params.set("site", siteKey);
  const res = await fetch(
    `${API_ROOT}/netbox/locations?${params.toString()}`,
    { headers: authHeaders(), signal }
  );
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Fetching locations"));
  const data = await res.json();
  const result = (data?.results ?? data ?? []) as NetboxLocation[];
  if (cacheKey) {
    await cacheManager.set(cacheKey, result, undefined, 60000);
  }
  return result;
}

export async function createNetboxLocation(input: {
  site: string; // site slug or name (server can resolve)
  name: string;
  slug?: string;
  parent_id?: number | null;
}): Promise<NetboxLocation> {
  const res = await fetch(`${API_ROOT}/netbox/locations`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating location"));
  return res.json();
}

export async function ensureNetboxLocation(
  siteSlugOrName: string,
  name: string,
  slug?: string
): Promise<NetboxLocation> {
  const rows = await fetchNetboxLocations(siteSlugOrName, 500);

  const wantedSlug = _norm(slug);
  const wantedName = _norm(name);

  const hit =
    rows.find((l) => wantedSlug && _norm(l.slug || l.name) === wantedSlug) ||
    rows.find((l) => _norm(l.name) === wantedName);

  if (hit) return hit;

  return await createNetboxLocation({ site: siteSlugOrName, name, slug });
}

// ---- Racks ----
export async function createNetboxRack(input: {
  site: string;
  name: string;
  location_id?: number;
  status?: string;
  slug?: string;
}): Promise<NetboxRack> {
  const res = await fetch(`${API_ROOT}/netbox/racks`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating rack"));
  return res.json();
}

export async function ensureNetboxRack(input: {
  site: string;
  name: string;
  location_id?: number;
  status?: string;
  slug?: string;
  u_height?: number;
}): Promise<NetboxRack> {
  const racks = await fetchNetboxRacks({
    site: input.site,
    location_id: input.location_id,
    limit: 500,
  });

  const slugNormalized = input.slug
    ? input.slug.toLowerCase().replace(/\s+/g, "-")
    : undefined;
  const desiredSlug = _norm(slugNormalized) || _norm(input.name);
  const hit = racks.find((r) => _norm(r.slug || r.name) === desiredSlug);
  if (hit) return hit;

  const safeStatus = (input.status || "active").toLowerCase();
  const slug = slugNormalized;

  return await createNetboxRack({
    ...input,
    status: safeStatus,
    slug,
  });
}

export type NetboxRackDeviceCore = {
  id: number;
  name: string;
  role?: any;
  site?: any;
  location?: any;
  device_type?: any;
  manufacturer?: any;
  rack?: any;
  position?: number | null;
  face?: string | null;
  u_height?: number | null;
  tenant?: any;
  status?: any;
  tags?: any;
  custom_fields?: Record<string, any> | null;
};

export type NetboxRackDevice = {
  device: NetboxRackDeviceCore;
  interfaces: any[];
  front_ports: any[];
  rear_ports: any[];
  power_ports: any[];
  cables?: any[];
};

export type NetboxRackDevicesResponse = {
  rack_id?: number | string | null;
  rack: any;
  devices: NetboxRackDevice[];
  version?: string;
};

export async function fetchNetboxRackDevices(rackId: number): Promise<NetboxRackDevicesResponse> {
  const res = await fetch(`${API_ROOT}/netbox/racks/${rackId}/devices`, {
    headers: authHeaders({ "Content-Type": "application/json" }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(parseErrorDetail(text, `Fetching rack devices failed (${res.status})`));
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function fetchNetboxDeviceType(deviceTypeId: number): Promise<any> {
  const res = await fetch(`${API_ROOT}/netbox/device-types/${deviceTypeId}`, {
    headers: authHeaders({ "Content-Type": "application/json" }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(parseErrorDetail(text, `Fetching device type failed (${res.status})`));
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export type SyncRackDevicePayload = {
  name: string;
  role?: string | null;
  roleColor?: string | null;
  manufacturer?: string | null;
  device_type?: string | null;
  status?: string | null;
  serial?: string | null;
  position?: number | null;
  face?: string | null;
  u_height?: number | null;
  interfaces?: { name: string; type?: string | null; description?: string | null }[];
  rear_ports?: {
    name: string;
    type?: string | null;
    positions?: number | null;
    description?: string | null;
  }[];
  front_ports?: {
    name: string;
    type?: string | null;
    rear_port?: string | null;
    rear_port_position?: number | null;
    description?: string | null;
  }[];
};

export async function syncNetboxRack(input: {
  site: string;
  location_id?: number | null;
  rack: { id?: number | null; name?: string | null; u_height?: number | null };
  devices: SyncRackDevicePayload[];
}) {
  const res = await fetch(`${API_ROOT}/netbox/sync-rack`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(parseErrorDetail(text, `Syncing rack failed (${res.status})`));
  }
  return res.json();
}

export async function patchNetboxRack(
  rackId: number,
  payload: Partial<{ name: string; site: string | number; location: number | null; u_height: number; status: string }>,
) {
  const res = await fetch(`${API_ROOT}/netbox/racks/${rackId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(parseErrorDetail(text, `Updating rack failed (${res.status})`));
  }
  return res.json();
}

export type RackDeviceAssignment = {
  device_id?: number;
  device_name?: string;
  position?: number | null;
  face?: string | null;
  u_height?: number | null;
  role?: string | number | null;
};

export async function syncRackDevices(rackId: number, assignments: RackDeviceAssignment[]) {
  const res = await fetch(`${API_ROOT}/netbox/racks/${rackId}/sync-devices`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(assignments),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(parseErrorDetail(text, `Syncing rack devices failed (${res.status})`));
  }
  return res.json();
}

export async function patchNetboxDevice(deviceId: number, payload: Partial<{ rack: null; position: null; face: null }>) {
  const res = await fetch(`${API_ROOT}/netbox/devices/${deviceId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(parseErrorDetail(text, `Updating device failed (${res.status})`));
  }
  return res.json();
}

export async function rackNetboxDevice(deviceId: number, rackId: number, position: number, face?: string) {
  return updateNetboxDeviceRack(deviceId, { rackId, position, face: face as any });
}

export type RackApplyDevicePayload = {
  localId?: string;
  name: string;
  netboxDeviceId?: number | null;
  role?: string | number | null;
  roleColor?: string | null;
  manufacturer?: string | number | null;
  deviceType?: string | number | null;
  tenant?: string | number | null;
  status?: string | null;
  tags?: any;
  customFields?: Record<string, any> | null;
  position?: number | null;
  face?: string | null;
  uHeight?: number | null;
  ports?: any[];
  interfaces?: any[];
  rear_ports?: any[];
  front_ports?: any[];
  power_ports?: any[];
};

export type RackApplyResponse = {
  rack?: any;
  rackVersion?: string;
  created?: number[];
  updated?: number[];
  resolvedDevices?: { localId?: string; name?: string; netboxId?: number | null; created?: boolean }[];
  warnings?: string[];
};

export async function applyNetboxRack(
  rackId: number,
  payload: { devices: RackApplyDevicePayload[]; lastSeenVersion?: string | null; force?: boolean },
): Promise<RackApplyResponse> {
  const res = await fetch(`${API_ROOT}/netbox/racks/${rackId}/apply`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(parseErrorDetail(text, `Applying rack changes failed (${res.status})`));
    err.status = res.status;
    try {
      err.body = JSON.parse(text);
    } catch {
      err.body = text;
    }
    throw err;
  }
  return res.json();
}

export async function updateNetboxDeviceRack(
  deviceId: number,
  payload: { rackId?: number; rack_id?: number; position: number; face?: "front" | "rear" }
) {
  const body = {
    rack_id: payload.rack_id ?? payload.rackId,
    position: payload.position,
    face: payload.face,
  };

  return http(`/netbox/devices/${deviceId}/rack`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function unrackNetboxDevice(deviceId: number) {
  const res = await fetch(`${API_ROOT}/netbox/devices/${deviceId}/unrack`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err: any = new Error(parseErrorDetail(text, `Unracking device failed (${res.status})`));
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---------- Manufacturer / Device Type ensure/create ----------
// MCP health + tools (proxied by backend)
export async function fetchMcpHealth(): Promise<any> {
  return http("/netbox/mcp/health");
}

export async function fetchMcpTools(): Promise<any> {
  return http("/netbox/mcp/tools");
}

export type NetboxSyncResult = {
  sites?: number;
  locations?: number;
  racks?: number;
  manufacturers?: number;
  roles?: number;
  device_roles?: number;
  device_types?: number;
  devices?: number;
  cables?: number;
  synced_at?: string;
};

export async function netboxSync(options?: {
  siteSlugs?: string[];
  includeDevices?: boolean;
  includeCables?: boolean;
}): Promise<NetboxSyncResult> {
  const payload = options
    ? {
        siteSlugs: options.siteSlugs ?? undefined,
        includeDevices: options.includeDevices ?? true,
        includeCables: options.includeCables ?? true,
      }
    : undefined;

  const result = await perfMonitor.trackFetch("netbox/sync", async () => {
    return http("/netbox/sync", {
      method: "POST",
      body: payload ? JSON.stringify(payload) : undefined,
    });
  });

  // Invalidate caches after sync since data may have changed
  await cacheManager.invalidateByPattern("deviceTypes");
  await cacheManager.delete("deviceCatalog");
  await cacheManager.invalidateByPattern("netbox:");

  return result;
}

export type NetboxPreviewSiteSummary = {
  site: { id?: number; slug?: string; name?: string };
  counts: { locations: number; racks: number; devices: number; cables: number };
  locations: NetboxLocation[];
};

export type NetboxPreviewSyncSummary = {
  project_id?: string | null;
  sites: NetboxPreviewSiteSummary[];
  totals: {
    sites: number;
    locations: number;
    racks: number;
    manufacturers: number;
    roles: number;
    device_types: number;
    devices: number;
    cables: number;
  };
  sot_db_totals?: {
    sites: number;
    locations: number;
    racks: number;
    manufacturers: number;
    roles: number;
    device_types: number;
    devices: number;
    cables: number;
  };
};

export async function netboxPreviewSync(): Promise<NetboxPreviewSyncSummary> {
  return http("/netbox/preview-sync");
}

export async function createNetboxManufacturer(input: { name: string; slug?: string }) {
  const res = await fetch(`${API_ROOT}/netbox/manufacturers`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating manufacturer"));
  return res.json();
}

export async function patchNetboxManufacturer(
  manufacturerId: number,
  payload: Partial<{ name: string; slug: string }>,
) {
  const res = await fetch(`${API_ROOT}/netbox/manufacturers/${manufacturerId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Updating manufacturer"));
  return res.json();
}

export async function ensureNetboxManufacturer(name: string | { name: string; slug?: string }, slug?: string) {
  const input = typeof name === "string" ? { name, slug } : name;
  const desiredName = (input.name || "").trim();
  const desiredSlug = (input.slug || slug || "").trim();
  const rows = await fetchNetboxManufacturers(500);
  const hit =
    rows.find((m) => desiredSlug && _norm(m.slug || m.name) === _norm(desiredSlug)) ||
    rows.find((m) => _norm(m.name) === _norm(desiredName));
  if (hit) {
    const updates: any = {};
    if (desiredName && hit.name !== desiredName) updates.name = desiredName;
    if (desiredSlug && _norm(hit.slug || hit.name) !== _norm(desiredSlug)) updates.slug = desiredSlug;
    if (Object.keys(updates).length) {
      try {
        return await patchNetboxManufacturer(hit.id, updates);
      } catch {
        // fall through
      }
    }
    return hit;
  }
  return await createNetboxManufacturer({ name: desiredName, slug: desiredSlug || undefined });
}

// Device Type: minimal payload (model + manufacturer). Add more fields if you need them.
export async function createNetboxDeviceType(input: {
  manufacturer: string; // allow the server to resolve name -> id
  model: string;
  slug?: string;
  u_height?: number;
  subdevice_role?: "parent" | "child" | "" | null;
  description?: string | null;
}) {
  const res = await fetch(`${API_ROOT}/netbox/device-types`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Creating device type"));
  return res.json();
}

export async function patchNetboxDeviceType(
  deviceTypeId: number,
  payload: Partial<{
    manufacturer: number | string;
    model: string;
    slug: string;
    description?: string | null;
    u_height?: number;
    subdevice_role?: "parent" | "child" | "" | null;
  }>,
) {
  const res = await fetch(`${API_ROOT}/netbox/device-types/${deviceTypeId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, "Updating device type"));
  return res.json();
}

export async function ensureNetboxDeviceType(
  manufacturerName: string | {
    manufacturer: string;
    manufacturerId?: number;
    model: string;
    slug?: string;
    u_height?: number;
    subdevice_role?: "parent" | "child" | "" | null;
    description?: string | null;
  },
  model?: string,
  slug?: string,
  opts?: { u_height?: number; subdevice_role?: "parent" | "child" | "" | null; description?: string | null }
) {
  const inputObj = typeof manufacturerName === "object" ? manufacturerName : null;
  const manufacturerValue = inputObj ? inputObj.manufacturer : manufacturerName;
  const manufacturerId = inputObj?.manufacturerId;
  const modelValue = inputObj ? inputObj.model : model;
  const slugValue = inputObj ? inputObj.slug : slug;
  const options = inputObj
    ? {
        u_height: inputObj.u_height,
        subdevice_role: inputObj.subdevice_role,
        description: inputObj.description,
      }
    : opts;

  if (!manufacturerValue) throw new Error("manufacturer is required to ensure device type");
  if (!modelValue) throw new Error("model is required to ensure device type");

  const desiredModelNorm = _norm(String(modelValue));
  const desiredSlugNorm = slugValue ? _norm(slugValue.replace(/\s+/g, "-")) : undefined;

  const mfgs = await fetchNetboxManufacturers(500);
  const mfg =
    mfgs.find((m) => manufacturerId != null && Number(m.id) === Number(manufacturerId)) ||
    mfgs.find((m) => _norm(m.name) === _norm(String(manufacturerValue))) ||
    (desiredSlugNorm ? mfgs.find((m) => _norm(m.slug || m.name) === desiredSlugNorm) : undefined) ||
    null;

  const ensuredMfg = mfg || (await ensureNetboxManufacturer({ name: String(manufacturerValue) }));

  const typesParams: any = { limit: 500 };
  if (ensuredMfg.id != null) typesParams.manufacturer_id = ensuredMfg.id;
  if (slugValue) typesParams.slug = slugValue;
  if (modelValue) typesParams.model = modelValue;

  let types = await fetchNetboxDeviceTypes(typesParams).catch(() => [] as any[]);
  if (!types.length && !typesParams.manufacturer_id) {
    types = await fetchNetboxDeviceTypes({ limit: 500 }).catch(() => [] as any[]);
  }

  const hit =
    types.find((t) => {
      const typeMfgId = typeof t.manufacturer === "object" ? (t.manufacturer as any)?.id : (t.manufacturer as any);
      const sameMfg =
        ensuredMfg?.id != null
          ? Number(typeMfgId) === Number(ensuredMfg.id)
          : _norm((t.manufacturer as any)?.name) === _norm(ensuredMfg?.name || String(manufacturerValue));
      const byModel = _norm(t.model) === desiredModelNorm;
      const bySlug = desiredSlugNorm
        ? _norm((t.slug || t.model || "").replace(/\s+/g, "-")) === desiredSlugNorm
        : false;
      return sameMfg && (byModel || bySlug);
    }) || null;
  if (hit) {
    const updates: any = {};
    if (slugValue && _norm(hit.slug || hit.model) !== desiredSlugNorm) updates.slug = slugValue;
    if (modelValue && hit.model !== modelValue) updates.model = modelValue;
    const hitMfgId = typeof hit.manufacturer === "object" ? (hit.manufacturer as any)?.id : (hit as any)?.manufacturer;
    if (ensuredMfg?.id != null && hitMfgId != null && Number(hitMfgId) !== Number(ensuredMfg.id)) {
      updates.manufacturer = ensuredMfg.id;
    }
    const desiredHeight = options?.u_height;
    if (
      desiredHeight != null &&
      desiredHeight > 0 &&
      (hit.u_height == null || Number(hit.u_height) !== Number(desiredHeight))
    ) {
      updates.u_height = desiredHeight;
    }
    const desiredRole = options?.subdevice_role;
    if (desiredRole != null && (hit.subdevice_role ?? "") !== desiredRole) {
      updates.subdevice_role = desiredRole;
    }
    if (options?.description && hit.description !== options.description) updates.description = options.description;
    if (Object.keys(updates).length) {
      try {
        return await patchNetboxDeviceType(hit.id, updates);
      } catch {
        // fall back to existing
      }
    }
    return hit;
  }

  const created = await createNetboxDeviceType({
    manufacturer: ensuredMfg.name,
    model: modelValue,
    slug: slugValue,
    u_height: options?.u_height,
    subdevice_role: options?.subdevice_role,
    description: options?.description,
  });
  return created;
}

export async function syncNetboxDeviceTypeBays(
  deviceTypeId: number,
  deviceBays: Array<{ id: string; name: string; position?: number }>,
  moduleBays: Array<{ id: string; name: string; position?: number }>,
) {
  return http(`/netbox/device-types/${deviceTypeId}/bays`, {
    method: "POST",
    body: JSON.stringify({ device_bays: deviceBays, module_bays: moduleBays }),
  });
}

// Device type components (templates)
function log404(path: string, payload: any, err: any) {
  const message = typeof err?.message === "string" ? err.message : String(err ?? "unknown error");
  if (message.includes("HTTP 404")) {
    console.error(`[NetBox] 404 calling ${API_ROOT}${path}`, { payload, error: message });
  }
}

async function postDeviceTypeComponent(path: string, payload: any) {
  try {
    return await http(path, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    log404(path, payload, err);
    throw err;
  }
}

export async function createDeviceTypeInterfaces(device_type_id: number, interfaces: InterfaceInput[]) {
  return postDeviceTypeComponent("/netbox/interface-templates", { device_type_id, interfaces });
}

export async function createDeviceTypeRearPorts(device_type_id: number, rear_ports: RearPortInput[]) {
  return postDeviceTypeComponent("/netbox/rear-port-templates", { device_type_id, rear_ports });
}

export async function createDeviceTypeFrontPorts(
  device_type_id: number,
  front_ports: (FrontPortInput & { rear_port_name?: string })[],
) {
  return postDeviceTypeComponent("/netbox/front-port-templates", { device_type_id, front_ports });
}

export async function createDeviceTypePowerPorts(device_type_id: number, power_ports: RearPortInput[]) {
  return postDeviceTypeComponent("/netbox/power-port-templates", { device_type_id, power_ports });
}

export async function deleteDeviceTypeComponent(componentId: number) {
  return http(`/netbox/device-type-components/${componentId}`, { method: "DELETE" });
}

export async function syncDeviceTypeComponents(
  device_type_id: number,
  plan: { interfaces?: InterfaceInput[]; rear_ports?: RearPortInput[]; front_ports?: (FrontPortInput & { rear_port_name?: string })[]; power_ports?: RearPortInput[] },
) {
  const existing = await fetchNetboxDeviceTypeComponents(device_type_id);
  const ifaceByName = new Map((existing.interfaces || []).map((i: any) => [String(i.name), i]));
  const rearByName = new Map((existing.rear_ports || []).map((r: any) => [String(r.name), r]));
  const frontByName = new Map((existing.front_ports || []).map((f: any) => [String(f.name), f]));
  const powerByName = new Map((existing.power_ports || []).map((p: any) => [String(p.name), p]));
  const toDelete: number[] = [];

  const interfaces = (plan.interfaces || []).filter((it) => {
    const hit = ifaceByName.get(it.name);
    const changed = !hit || _norm(hit.type) !== _norm(it.type) || _norm(hit.description) !== _norm(it.description);
    if (changed && hit?.id != null) toDelete.push(Number(hit.id));
    return changed;
  });

  const rear_ports = (plan.rear_ports || []).filter((rp) => {
    const hit = rearByName.get(rp.name);
    const changed = !hit || hit.positions !== rp.positions || _norm(hit.type) !== _norm(rp.type) || _norm(hit.description) !== _norm(rp.description);
    if (changed && hit?.id != null) toDelete.push(Number(hit.id));
    return changed;
  });

  const front_ports = (plan.front_ports || []).filter((fp) => {
    const hit = frontByName.get(fp.name);
    const rearName = (fp as any).rear_port_name || (fp as any).rear_port;
    const hitRearName = (hit as any)?.rear_port_template?.name || (hit as any)?.rear_port?.name || (hit as any)?.rear_port;
    const changed =
      !hit ||
      _norm(hit.type) !== _norm(fp.type) ||
      _norm(hit.description) !== _norm(fp.description) ||
      (_norm(rearName) && _norm(hitRearName) !== _norm(rearName));
    if (changed && hit?.id != null) toDelete.push(Number(hit.id));
    return changed;
  });

  const power_ports = (plan.power_ports || []).filter((pp) => {
    const hit = powerByName.get(pp.name);
    const changed = !hit || _norm(hit.type) !== _norm(pp.type) || _norm(hit.description) !== _norm(pp.description);
    if (changed && hit?.id != null) toDelete.push(Number(hit.id));
    return changed;
  });

  for (const componentId of toDelete) {
    try {
      await deleteDeviceTypeComponent(componentId);
    } catch (err) {
      console.warn(`[NetBox] failed to delete device type component ${componentId}:`, err);
    }
  }

  if (interfaces.length) await createDeviceTypeInterfaces(device_type_id, interfaces);
  if (rear_ports.length) await createDeviceTypeRearPorts(device_type_id, rear_ports);
  if (front_ports.length) await createDeviceTypeFrontPorts(device_type_id, front_ports);
  if (power_ports.length) await createDeviceTypePowerPorts(device_type_id, power_ports);
}

export async function ensureNetboxDeviceRole(input: { name: string; slug?: string; color?: string }) {
  return ensureNetboxRole(input.name, input.slug, input.color);
}

export function normalizeHexColor(raw?: string | null) {
  const clean = (raw ?? "").toString().trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
  return undefined;
}

export async function upsertNetboxDevice(input: Parameters<typeof ensureNetboxDevice>[0]) {
  // Wrapper kept explicit to make export flows more readable.
  return ensureNetboxDevice(input);
}

// ---- Cables ----
export type CableEndKind = "interface" | "front_port" | "rear_port";

export type CreateCableInput = {
  a: { kind: CableEndKind; id: number; position?: number };
  b: { kind: CableEndKind; id: number; position?: number };
  status?: "connected" | "planned";
  label?: string;
  color?: string; // optional NetBox cable color (hex or named)
  type?: string;
};

function _nbTermType(kind: CableEndKind) {
  // NetBox content types:
  // interface -> dcim.interface
  // front_port -> dcim.frontport
  // rear_port  -> dcim.rearport
  switch (kind) {
    case "interface":
      return "dcim.interface";
    case "front_port":
      return "dcim.frontport";
    case "rear_port":
      return "dcim.rearport";
    default:
      throw new Error(`Unsupported cable end kind: ${kind as string}`);
  }
}

// NetBox content types for cable terminations (REST API expects these strings)
type TerminationKind = "interface" | "front_port" | "rear_port";
const NB_CT: Record<TerminationKind, string> = {
  interface:  "dcim.interface",
  front_port: "dcim.frontport",
  rear_port:  "dcim.rearport",
};

/**
 * Create a cable between two terminations.
 * For front/rear ports with positions, pass `position`.
 */
export async function createNetboxCable(input: CreateCableInput) {
  const payload: any = {
    label: input.label,
    status: input.status || "connected",
    termination_a_type: NB_CT[input.a.kind],
    termination_a_id: input.a.id,
    termination_b_type: NB_CT[input.b.kind],
    termination_b_id: input.b.id,
  };
  if (input.type) payload.type = input.type;
  if (input.a.kind === "rear_port" && input.a.position) payload.termination_a_position = input.a.position;
  if (input.b.kind === "rear_port" && input.b.position) payload.termination_b_position = input.b.position;

  console.debug(`[NetBox] POST ${API_ROOT}/netbox/cables payload:`, payload);

  // Guard: don’t even call server if A/B are missing
  if (!payload.termination_a_type || !payload.termination_a_id ||
      !payload.termination_b_type || !payload.termination_b_id) {
    throw new Error("[cable] missing A/B terminations");
  }

  const res = await fetch(`${API_ROOT}/netbox/cables`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  
  if (!payload.termination_a_type || !payload.termination_a_id ||
      !payload.termination_b_type || !payload.termination_b_id) {
    throw new Error("[cable] missing terminations (A or B)");
  }

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(parseErrorDetail(txt, `Creating cable failed (${res.status})`));
  }
  return res.json();
}

export async function deleteNetboxCable(cableId: number | string) {
  const res = await fetch(`${API_ROOT}/netbox/cables/${cableId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(parseErrorDetail(txt, `Deleting cable failed (${res.status})`));
  }
  return res.json();
}

export async function patchNetboxCable(cableId: number, payload: Partial<{ label?: string; type?: string }>) {
  const res = await fetch(`${API_ROOT}/netbox/cables/${cableId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(parseErrorDetail(txt, `Updating cable failed (${res.status})`));
  }
  return res.json();
}

/* =========================
   Cache Management
========================= */

/**
 * Clear all API caches. Useful for debugging or forcing fresh data.
 */
export async function clearAllCaches(): Promise<void> {
  await cacheManager.clear();
  console.info("[API] All caches cleared");
}

/**
 * Invalidate device-related caches (device types, catalog).
 * Call after syncing with NetBox.
 */
export async function invalidateDeviceCaches(): Promise<void> {
  await cacheManager.delete("deviceCatalog");
  await cacheManager.delete("deviceTypes");
  await cacheManager.delete("deviceTypes:withBays");
  console.info("[API] Device caches invalidated");
}

/**
 * Get cache statistics for debugging
 */
export async function getCacheStats() {
  return cacheManager.getStats();
}

/**
 * Log performance summary to console
 */
export function logPerformanceSummary(): void {
  perfMonitor.logSummary();
  perfMonitor.logStorageUsage();
}
