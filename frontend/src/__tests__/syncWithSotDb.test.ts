/**
 * Unit tests for the "Sync with database" feature.
 *
 * Tests the logic that syncs device changes (name, height, rack position, ports)
 * from the canvas to the Leonardo SoT-DB.
 *
 * Run with:
 *   npx vitest run src/__tests__/syncWithSotDb.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the sotdb module
vi.mock("../lib/sotdb", () => ({
  updateSotDevice: vi.fn().mockResolvedValue({}),
  updateSotDeviceType: vi.fn().mockResolvedValue({}),
  fetchSotDevice: vi.fn().mockResolvedValue({
    id: 42,
    name: "UPDATED-DEVICE",
    site: { id: 1, name: "Studio A", slug: "studio-a" },
    location: null,
    role: { id: 2, name: "converter", slug: "converter", color: "0ea5e9" },
    device_type: { id: 10, model: "CAPTUREDVB-T", slug: "capturedvb-t", u_height: 2, manufacturer: { id: 5, name: "Actus", slug: "actus" } },
    rack: { id: 3, name: "RACK.01" },
    rack_id: 3,
    position: 11,
    face: "front",
  }),
  fetchSotInterfaces: vi.fn().mockResolvedValue([]),
  fetchSotRearPorts: vi.fn().mockResolvedValue([]),
  fetchSotFrontPorts: vi.fn().mockResolvedValue([]),
  createSotInterface: vi.fn().mockResolvedValue({ id: 100, name: "DVB-T In", type: "other", enabled: true }),
  createSotRearPort: vi.fn().mockResolvedValue({ id: 101, name: "RearPort1", type: "other", positions: 1 }),
  createSotFrontPort: vi.fn().mockResolvedValue({ id: 102, name: "FrontPort1", type: "other" }),
  deleteSotInterface: vi.fn().mockResolvedValue({ ok: true }),
  deleteSotRearPort: vi.fn().mockResolvedValue({ ok: true }),
  deleteSotFrontPort: vi.fn().mockResolvedValue({ ok: true }),
}));

import {
  updateSotDevice,
  updateSotDeviceType,
  fetchSotDevice,
  fetchSotInterfaces,
  fetchSotRearPorts,
  fetchSotFrontPorts,
  createSotInterface,
  createSotRearPort,
  createSotFrontPort,
  deleteSotInterface,
  deleteSotRearPort,
  deleteSotFrontPort,
} from "../lib/sotdb";

/**
 * Extracted sync logic matching handleSyncWithSotDb in App.tsx.
 * This mirrors the sync handler so we can test the business logic
 * independently of React state management.
 */
async function syncDeviceWithSotDb(
  device: any,
  placement?: { rackId?: string | number; uStart?: number; face?: string } | null,
): Promise<{ ok: boolean; message: string; refreshed?: any; deviceName?: string }> {
  const sotDbDeviceId: number | undefined = device.sotDbDeviceId;
  if (!sotDbDeviceId) {
    return { ok: false, message: "Device has no SoT-DB link." };
  }

  try {
  // 1. Sync device name
  const deviceName = (device.customName || device.name || "").trim();
  if (deviceName) {
    await updateSotDevice(sotDbDeviceId, { name: deviceName });
  }

  // 2. Sync unit height on the device type if available
  const uHeight = device.uHeight ?? device.unitHeight ?? device.u_height ?? null;
  const deviceTypeId = device.sotDbMeta?.deviceType?.id;
  if (deviceTypeId && typeof uHeight === "number" && uHeight > 0) {
    await updateSotDeviceType(deviceTypeId, { u_height: uHeight });
  }

  // 3. Sync location and rack position - prefer live placement from rack layout
  const locationId = device.sotDbMeta?.location?.id ?? device.netbox?.locationId ?? device.netbox?.location?.id ?? null;
  const placementRackId = placement?.rackId ?? device.netbox?.rackId ?? device.sotDbMeta?.rack?.id ?? null;
  const placementPosition = placement?.uStart ?? (typeof device.netbox?.position === "number" ? device.netbox.position : null) ?? device.sotDbMeta?.position ?? null;
  const placementFace = placement?.face ?? device.netbox?.face ?? device.sotDbMeta?.face ?? null;
  const positionPatch: Record<string, any> = {};
  if (locationId != null) positionPatch.location_id = Number(locationId);
  if (placementRackId != null) positionPatch.rack_id = Number(placementRackId);
  if (typeof placementPosition === "number") positionPatch.position = placementPosition;
  if (placementFace) positionPatch.face = placementFace;
  if (Object.keys(positionPatch).length > 0) {
    await updateSotDevice(sotDbDeviceId, positionPatch);
  }

  // 4. Sync ports
  const canvasPorts = device.ports || [];
  const [dbInterfaces, dbRearPorts, dbFrontPorts] = await Promise.all([
    fetchSotInterfaces({ device_id: sotDbDeviceId }),
    fetchSotRearPorts({ device_id: sotDbDeviceId }),
    fetchSotFrontPorts({ device_id: sotDbDeviceId }),
  ]);

  const dbIfaceNames = new Set(dbInterfaces.map((i: any) => i.name));
  const dbRearNames = new Set(dbRearPorts.map((r: any) => r.name));
  const dbFrontNames = new Set(dbFrontPorts.map((f: any) => f.name));
  const canvasPortNames = new Set(canvasPorts.map((p: any) => p.name));

  for (const port of canvasPorts) {
    const kind = port.kind || "interface";
    if (kind === "rear_port" || kind === "rearport") {
      if (!dbRearNames.has(port.name)) {
        await createSotRearPort({ device_id: sotDbDeviceId, name: port.name, type: (port.type || "other").toLowerCase() });
      }
    } else if (kind === "front_port" || kind === "frontport") {
      if (!dbFrontNames.has(port.name)) {
        await createSotFrontPort({ device_id: sotDbDeviceId, name: port.name, type: (port.type || "other").toLowerCase() });
      }
    } else {
      if (!dbIfaceNames.has(port.name)) {
        await createSotInterface({ device_id: sotDbDeviceId, name: port.name, type: (port.type || "other").toLowerCase() });
      }
    }
  }

  for (const iface of dbInterfaces) {
    if (!canvasPortNames.has(iface.name)) await deleteSotInterface(iface.id);
  }
  for (const rp of dbRearPorts) {
    if (!canvasPortNames.has(rp.name)) await deleteSotRearPort(rp.id);
  }
  for (const fp of dbFrontPorts) {
    if (!canvasPortNames.has(fp.name)) await deleteSotFrontPort(fp.id);
  }

  // 5. Refresh
  const refreshed = await fetchSotDevice(sotDbDeviceId);
  return { ok: true, message: "Synced successfully.", refreshed, deviceName };
  } catch (err: any) {
    return { ok: false, message: err?.message || "Sync failed." };
  }
}

/**
 * Mirrors the patchGraph helper from handleSyncWithSotDb in App.tsx.
 * Given sync results, patches a graph's devices with the refreshed metadata
 * and the synced device name so that ALL canvases stay consistent.
 */
function patchGraphAfterSync(
  graph: { devices: any[] },
  deviceId: string,
  deviceName: string,
  refreshed: any,
): { devices: any[] } {
  return {
    ...graph,
    devices: graph.devices.map((d: any) => {
      if (d.id !== deviceId) return d;
      const prevNetbox = d.netbox ?? {};
      return {
        ...d,
        customName: deviceName || d.customName,
        netbox: {
          ...prevNetbox,
          locationId: refreshed.location_id ?? refreshed.location?.id ?? prevNetbox.locationId,
          location: refreshed.location ?? prevNetbox.location,
          rackId: refreshed.rack_id ?? refreshed.rack?.id ?? prevNetbox.rackId,
          rackName: refreshed.rack?.name ?? prevNetbox.rackName,
          position: refreshed.position ?? prevNetbox.position,
          face: refreshed.face ?? prevNetbox.face,
        },
        sotDbMeta: {
          site: refreshed.site ? { id: refreshed.site.id, name: refreshed.site.name, slug: refreshed.site.slug } : d.sotDbMeta?.site,
          location: refreshed.location ? { id: refreshed.location.id, name: refreshed.location.name, slug: refreshed.location.slug } : d.sotDbMeta?.location,
          role: refreshed.role ?? refreshed.device_role ?? d.sotDbMeta?.role,
          deviceType: refreshed.device_type ? {
            id: refreshed.device_type.id,
            model: refreshed.device_type.model,
            slug: refreshed.device_type.slug,
            u_height: refreshed.device_type.u_height,
            manufacturer: refreshed.device_type.manufacturer ?? null,
          } : d.sotDbMeta?.deviceType,
          rack: refreshed.rack ?? d.sotDbMeta?.rack,
          position: refreshed.position ?? d.sotDbMeta?.position,
          face: refreshed.face ?? d.sotDbMeta?.face,
        },
      };
    }),
  };
}

// ────────────────────────────────────────────────────────
// Tests
// ────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
});

describe("syncDeviceWithSotDb", () => {
  const baseDevice = {
    id: "sotdb-device-42-1234",
    sotDbDeviceId: 42,
    source: "sotdb",
    name: "CAPTUREDVB-T",
    customName: "MY-DEVICE",
    uHeight: 2,
    ports: [
      { id: "p1", name: "DVB-T In", type: "OTHER", kind: "interface" },
      { id: "p2", name: "Ethernet", type: "ETHERNET", kind: "interface" },
    ],
    sotDbMeta: {
      site: { id: 1, name: "Studio A", slug: "studio-a" },
      role: { id: 2, name: "converter", slug: "converter", color: "0ea5e9" },
      deviceType: { id: 10, model: "CAPTUREDVB-T", slug: "capturedvb-t", u_height: 1 },
      rack: { id: 3, name: "RACK.01" },
      position: 11,
      face: "front",
    },
    netbox: {},
  };

  it("returns error when device has no SoT-DB link", async () => {
    const result = await syncDeviceWithSotDb({ id: "local-device", ports: [] });
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Device has no SoT-DB link.");
    expect(updateSotDevice).not.toHaveBeenCalled();
  });

  it("syncs device name using customName", async () => {
    await syncDeviceWithSotDb(baseDevice);
    expect(updateSotDevice).toHaveBeenCalledWith(42, { name: "MY-DEVICE" });
  });

  it("falls back to device.name when customName is empty", async () => {
    const dev = { ...baseDevice, customName: "" };
    await syncDeviceWithSotDb(dev);
    expect(updateSotDevice).toHaveBeenCalledWith(42, { name: "CAPTUREDVB-T" });
  });

  it("syncs unit height to device type", async () => {
    await syncDeviceWithSotDb(baseDevice);
    expect(updateSotDeviceType).toHaveBeenCalledWith(10, { u_height: 2 });
  });

  it("skips unit height sync when no device type ID", async () => {
    const dev = { ...baseDevice, sotDbMeta: { ...baseDevice.sotDbMeta, deviceType: null } };
    await syncDeviceWithSotDb(dev);
    expect(updateSotDeviceType).not.toHaveBeenCalled();
  });

  it("skips unit height sync when height is not positive", async () => {
    const dev = { ...baseDevice, uHeight: 0 };
    await syncDeviceWithSotDb(dev);
    expect(updateSotDeviceType).not.toHaveBeenCalled();
  });

  it("syncs location_id from sotDbMeta", async () => {
    const dev = {
      ...baseDevice,
      sotDbMeta: { ...baseDevice.sotDbMeta, location: { id: 5, name: "Room A", slug: "room-a" } },
    };
    await syncDeviceWithSotDb(dev, null);
    expect(updateSotDevice).toHaveBeenCalledWith(42, expect.objectContaining({ location_id: 5 }));
  });

  it("syncs location_id from netbox.locationId when sotDbMeta has no location", async () => {
    const dev = {
      ...baseDevice,
      netbox: { locationId: 8 },
    };
    await syncDeviceWithSotDb(dev, null);
    expect(updateSotDevice).toHaveBeenCalledWith(42, expect.objectContaining({ location_id: 8 }));
  });

  it("syncs location_id from netbox.location.id as fallback", async () => {
    const dev = {
      ...baseDevice,
      netbox: { location: { id: 12, name: "Floor 2", slug: "floor-2" } },
    };
    await syncDeviceWithSotDb(dev, null);
    expect(updateSotDevice).toHaveBeenCalledWith(42, expect.objectContaining({ location_id: 12 }));
  });

  it("syncs rack position from placement parameter", async () => {
    const placement = { rackId: 7, uStart: 15, face: "rear" };
    await syncDeviceWithSotDb(baseDevice, placement);
    // Second call should be position patch (first is name)
    expect(updateSotDevice).toHaveBeenCalledWith(42, { rack_id: 7, position: 15, face: "rear" });
  });

  it("syncs rack position from sotDbMeta when no placement provided", async () => {
    await syncDeviceWithSotDb(baseDevice, null);
    expect(updateSotDevice).toHaveBeenCalledWith(42, { rack_id: 3, position: 11, face: "front" });
  });

  it("prefers placement rackId over sotDbMeta rack", async () => {
    const placement = { rackId: 99 };
    await syncDeviceWithSotDb(baseDevice, placement);
    expect(updateSotDevice).toHaveBeenCalledWith(42, expect.objectContaining({ rack_id: 99 }));
  });

  it("skips rack sync when no rack info available", async () => {
    const dev = {
      ...baseDevice,
      sotDbMeta: { ...baseDevice.sotDbMeta, rack: null, position: null, face: null },
      netbox: {},
    };
    await syncDeviceWithSotDb(dev, null);
    // Only the name call should happen, not a position call
    const calls = (updateSotDevice as any).mock.calls;
    expect(calls.length).toBe(1);
    expect(calls[0]).toEqual([42, { name: "MY-DEVICE" }]);
  });

  it("creates new ports that don't exist in DB", async () => {
    // DB has no ports, canvas has 2 interfaces
    await syncDeviceWithSotDb(baseDevice);
    expect(createSotInterface).toHaveBeenCalledTimes(2);
    expect(createSotInterface).toHaveBeenCalledWith({ device_id: 42, name: "DVB-T In", type: "other" });
    expect(createSotInterface).toHaveBeenCalledWith({ device_id: 42, name: "Ethernet", type: "ethernet" });
  });

  it("does not create ports that already exist in DB", async () => {
    vi.mocked(fetchSotInterfaces).mockResolvedValueOnce([
      { id: 200, device_id: 42, name: "DVB-T In", type: "other", enabled: true },
      { id: 201, device_id: 42, name: "Ethernet", type: "ethernet", enabled: true },
    ]);
    await syncDeviceWithSotDb(baseDevice);
    expect(createSotInterface).not.toHaveBeenCalled();
  });

  it("deletes DB ports that are no longer on canvas", async () => {
    vi.mocked(fetchSotInterfaces).mockResolvedValueOnce([
      { id: 200, device_id: 42, name: "DVB-T In", type: "other", enabled: true },
      { id: 201, device_id: 42, name: "Ethernet", type: "ethernet", enabled: true },
      { id: 202, device_id: 42, name: "OLD-PORT", type: "other", enabled: true },
    ]);
    await syncDeviceWithSotDb(baseDevice);
    expect(deleteSotInterface).toHaveBeenCalledWith(202);
    expect(deleteSotInterface).toHaveBeenCalledTimes(1);
  });

  it("handles rear port creation correctly", async () => {
    const dev = {
      ...baseDevice,
      ports: [{ id: "rp1", name: "RearPort1", type: "BNC", kind: "rear_port" }],
    };
    await syncDeviceWithSotDb(dev);
    expect(createSotRearPort).toHaveBeenCalledWith({ device_id: 42, name: "RearPort1", type: "bnc" });
    expect(createSotInterface).not.toHaveBeenCalled();
  });

  it("handles front port creation correctly", async () => {
    const dev = {
      ...baseDevice,
      ports: [{ id: "fp1", name: "FrontPort1", type: "LC", kind: "front_port" }],
    };
    await syncDeviceWithSotDb(dev);
    expect(createSotFrontPort).toHaveBeenCalledWith({ device_id: 42, name: "FrontPort1", type: "lc" });
    expect(createSotInterface).not.toHaveBeenCalled();
  });

  it("deletes rear and front ports no longer on canvas", async () => {
    vi.mocked(fetchSotRearPorts).mockResolvedValueOnce([
      { id: 300, device_id: 42, name: "OldRear", type: "bnc", positions: 1 },
    ]);
    vi.mocked(fetchSotFrontPorts).mockResolvedValueOnce([
      { id: 400, device_id: 42, name: "OldFront", type: "lc" },
    ]);
    const dev = { ...baseDevice, ports: [] };
    await syncDeviceWithSotDb(dev);
    expect(deleteSotRearPort).toHaveBeenCalledWith(300);
    expect(deleteSotFrontPort).toHaveBeenCalledWith(400);
  });

  it("refreshes device data from DB after sync", async () => {
    const result = await syncDeviceWithSotDb(baseDevice);
    expect(fetchSotDevice).toHaveBeenCalledWith(42);
    expect(result.ok).toBe(true);
    expect(result.refreshed).toBeDefined();
    expect(result.refreshed.name).toBe("UPDATED-DEVICE");
    expect(result.refreshed.rack?.name).toBe("RACK.01");
    expect(result.refreshed.position).toBe(11);
  });

  it("returns error message when API call fails", async () => {
    vi.mocked(updateSotDevice).mockRejectedValueOnce(new Error("HTTP 500 Internal Server Error"));
    const result = await syncDeviceWithSotDb(baseDevice);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("HTTP 500 Internal Server Error");
  });

  it("handles device with empty ports list", async () => {
    const dev = { ...baseDevice, ports: [] };
    await syncDeviceWithSotDb(dev);
    expect(createSotInterface).not.toHaveBeenCalled();
    expect(createSotRearPort).not.toHaveBeenCalled();
    expect(createSotFrontPort).not.toHaveBeenCalled();
  });

  it("defaults port kind to interface when kind is missing", async () => {
    const dev = {
      ...baseDevice,
      ports: [{ id: "x1", name: "UnknownPort", type: "OTHER" }], // no kind field
    };
    await syncDeviceWithSotDb(dev);
    expect(createSotInterface).toHaveBeenCalledWith({ device_id: 42, name: "UnknownPort", type: "other" });
  });

  it("performs full sync workflow in correct order", async () => {
    const callOrder: string[] = [];
    vi.mocked(updateSotDevice).mockImplementation(async () => { callOrder.push("updateDevice"); return {} as any; });
    vi.mocked(updateSotDeviceType).mockImplementation(async () => { callOrder.push("updateDeviceType"); return {} as any; });
    vi.mocked(fetchSotInterfaces).mockImplementation(async () => { callOrder.push("fetchInterfaces"); return []; });
    vi.mocked(fetchSotRearPorts).mockImplementation(async () => { callOrder.push("fetchRearPorts"); return []; });
    vi.mocked(fetchSotFrontPorts).mockImplementation(async () => { callOrder.push("fetchFrontPorts"); return []; });
    vi.mocked(createSotInterface).mockImplementation(async () => { callOrder.push("createInterface"); return {} as any; });
    vi.mocked(fetchSotDevice).mockImplementation(async () => { callOrder.push("fetchDevice"); return {} as any; });

    await syncDeviceWithSotDb(baseDevice);

    // Verify order: name sync → height sync → position sync → fetch ports → create ports → refresh
    expect(callOrder[0]).toBe("updateDevice");       // name
    expect(callOrder[1]).toBe("updateDeviceType");   // height
    expect(callOrder[2]).toBe("updateDevice");       // position
    expect(callOrder).toContain("fetchInterfaces");
    expect(callOrder).toContain("createInterface");
    expect(callOrder[callOrder.length - 1]).toBe("fetchDevice"); // refresh is last
  });

  it("returns the synced deviceName for cross-canvas propagation", async () => {
    const result = await syncDeviceWithSotDb(baseDevice);
    expect(result.ok).toBe(true);
    expect(result.deviceName).toBe("MY-DEVICE");
  });

  it("returns fallback name when customName is empty", async () => {
    const dev = { ...baseDevice, customName: "" };
    const result = await syncDeviceWithSotDb(dev);
    expect(result.deviceName).toBe("CAPTUREDVB-T");
  });
});

// ────────────────────────────────────────────────────────
// Tests for patchGraphAfterSync (cross-canvas name propagation)
// ────────────────────────────────────────────────────────

describe("patchGraphAfterSync", () => {
  const refreshedDevice = {
    id: 42,
    name: "REC.01",
    site: { id: 1, name: "Studio A", slug: "studio-a" },
    location: null,
    role: { id: 2, name: "recorder", slug: "recorder", color: "0ea5e9" },
    device_type: { id: 10, model: "DR-600", slug: "dr-600", u_height: 3, manufacturer: { id: 5, name: "360 Systems", slug: "360-systems" } },
    rack: { id: 3, name: "RACK.01" },
    rack_id: 3,
    position: 35,
    face: "front",
  };

  const masterDevice = {
    id: "dev-rec-01",
    customName: "OLD-NAME",
    netbox: { rackId: 3, rackName: "RACK.01", position: 37, face: "front" },
    sotDbMeta: {
      site: { id: 1, name: "Studio A", slug: "studio-a" },
      role: { id: 2, name: "recorder", slug: "recorder", color: "0ea5e9" },
      deviceType: { id: 10, model: "DR-600", slug: "dr-600", u_height: 1 },
      rack: { id: 3, name: "RACK.01" },
      position: 37,
      face: "front",
    },
  };

  it("updates customName on the matched device", () => {
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", refreshedDevice);
    expect(patched.devices[0].customName).toBe("REC.01");
  });

  it("does not modify devices with different IDs", () => {
    const otherDevice = { id: "other-device", customName: "OTHER" };
    const graph = { devices: [masterDevice, otherDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", refreshedDevice);
    expect(patched.devices[1].customName).toBe("OTHER");
  });

  it("updates netbox metadata from refreshed data", () => {
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", refreshedDevice);
    expect(patched.devices[0].netbox.position).toBe(35);
    expect(patched.devices[0].netbox.rackId).toBe(3);
    expect(patched.devices[0].netbox.face).toBe("front");
  });

  it("updates sotDbMeta from refreshed data", () => {
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", refreshedDevice);
    expect(patched.devices[0].sotDbMeta.position).toBe(35);
    expect(patched.devices[0].sotDbMeta.deviceType.u_height).toBe(3);
    expect(patched.devices[0].sotDbMeta.rack.name).toBe("RACK.01");
  });

  it("propagates name update across master and layer canvases", () => {
    const masterGraph = { devices: [{ ...masterDevice }] };
    const videoGraph = { devices: [{ ...masterDevice, customName: "REC.01" }] };
    const audioGraph = { devices: [{ ...masterDevice }] };

    // Simulate multi-canvas update: patch ALL canvases
    const patchedMaster = patchGraphAfterSync(masterGraph, "dev-rec-01", "REC.01", refreshedDevice);
    const patchedVideo = patchGraphAfterSync(videoGraph, "dev-rec-01", "REC.01", refreshedDevice);
    const patchedAudio = patchGraphAfterSync(audioGraph, "dev-rec-01", "REC.01", refreshedDevice);

    // All canvases should have the updated name
    expect(patchedMaster.devices[0].customName).toBe("REC.01");
    expect(patchedVideo.devices[0].customName).toBe("REC.01");
    expect(patchedAudio.devices[0].customName).toBe("REC.01");
  });

  it("preserves existing customName when deviceName is empty", () => {
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "", refreshedDevice);
    expect(patched.devices[0].customName).toBe("OLD-NAME");
  });

  it("updates netbox location metadata from refreshed data", () => {
    const refreshedWithLocation = {
      ...refreshedDevice,
      location_id: 5,
      location: { id: 5, name: "Room A", slug: "room-a" },
    };
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", refreshedWithLocation);
    expect(patched.devices[0].netbox.locationId).toBe(5);
    expect(patched.devices[0].netbox.location).toEqual({ id: 5, name: "Room A", slug: "room-a" });
    expect(patched.devices[0].sotDbMeta.location).toEqual({ id: 5, name: "Room A", slug: "room-a" });
  });

  it("preserves existing sotDbMeta fields when refreshed data is missing", () => {
    const partialRefreshed = { rack_id: 3, position: 35, face: "front" };
    const graph = { devices: [masterDevice] };
    const patched = patchGraphAfterSync(graph, "dev-rec-01", "REC.01", partialRefreshed);
    // site should be preserved from existing sotDbMeta
    expect(patched.devices[0].sotDbMeta.site).toEqual({ id: 1, name: "Studio A", slug: "studio-a" });
    // deviceType should be preserved from existing
    expect(patched.devices[0].sotDbMeta.deviceType).toEqual(masterDevice.sotDbMeta.deviceType);
  });
});
