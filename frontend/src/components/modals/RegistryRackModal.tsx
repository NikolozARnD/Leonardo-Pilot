import React, { useEffect, useState, useMemo } from "react";
import { ensureNetboxRack } from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

// Types for rack devices
export type RackSlotDeviceInfo = {
  deviceId: string;
  uStart: number;
  height: number;
  face: "front" | "rear";
  netboxDeviceId?: number | string | null;
};

export type ProjectDeviceInfo = {
  id: string;
  name?: string;
  manufacturer?: string;
  model?: string;
  role?: string;
  uHeight?: number;
  color?: string;
  source?: string;
  sotDbMeta?: {
    site?: { id: number; name: string; slug: string } | null;
    location?: { id: number; name: string; slug: string } | null;
    role?: { id: number; name: string; slug: string; color: string } | null;
    deviceType?: {
      id: number;
      model: string;
      slug: string;
      u_height?: number;
      manufacturer?: { id: number; name: string; slug: string } | null;
    } | null;
    rack?: { id: number; name: string } | null;
    position?: number | null;
    face?: string | null;
  };
  netbox?: {
    role?: { id?: number; name?: string; slug?: string } | null;
    manufacturer?: { id?: number; name?: string } | null;
    deviceType?: { id?: number; model?: string } | null;
    deviceRoleId?: number;
    manufacturerId?: number;
    deviceTypeId?: number;
  };
};

type DeviceRegistrationInfo = {
  deviceId: string;
  name: string;
  include: boolean;
  roleName: string;
  roleColor: string;
  hasRole: boolean;
  hasManufacturer: boolean;
  hasDeviceType: boolean;
  manufacturer: string;
  deviceType: string;
  uHeight: number;
  position: number;
  face: "front" | "rear";
};

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (
    rack: { id?: number; name: string; slug?: string },
    selection?: { siteSlug?: string; locationId?: number | null },
    devicesToRegister?: DeviceRegistrationInfo[],
  ) => void;
  defaultSiteSlug?: string | null;
  defaultLocationId?: string | null;
  defaultRackName?: string | null;
  defaultRackSlug?: string | null;
  rackDevices?: RackSlotDeviceInfo[];
  projectDevices?: ProjectDeviceInfo[];
};

// NetBox role colors (common colors used in NetBox)
const ROLE_COLORS = [
  { name: "Gray", value: "9e9e9e" },
  { name: "Red", value: "f44336" },
  { name: "Pink", value: "e91e63" },
  { name: "Purple", value: "9c27b0" },
  { name: "Deep Purple", value: "673ab7" },
  { name: "Indigo", value: "3f51b5" },
  { name: "Blue", value: "2196f3" },
  { name: "Light Blue", value: "03a9f4" },
  { name: "Cyan", value: "00bcd4" },
  { name: "Teal", value: "009688" },
  { name: "Green", value: "4caf50" },
  { name: "Light Green", value: "8bc34a" },
  { name: "Lime", value: "cddc39" },
  { name: "Yellow", value: "ffeb3b" },
  { name: "Amber", value: "ffc107" },
  { name: "Orange", value: "ff9800" },
  { name: "Deep Orange", value: "ff5722" },
  { name: "Brown", value: "795548" },
  { name: "Blue Gray", value: "607d8b" },
];

const normalizeSiteKey = (site?: string | null) => {
  const raw = (site || "").trim();
  if (!raw) return "";
  const [slug] = raw.split(":");
  return (slug || raw).trim();
};

const locationMatchesSite = (loc: any, siteSlug?: string) => {
  if (!siteSlug) return true;
  const normalizedSite = normalizeSiteKey(siteSlug).toLowerCase();
  const locSite = loc?.site;
  const locSlug =
    (typeof locSite === "object" ? locSite?.slug : locSite) ||
    (loc as any)?.site_slug ||
    (loc as any)?.siteSlug ||
    null;
  const locName = typeof locSite === "object" ? locSite?.name : null;
  const locSiteId = loc?.site_id ?? (typeof locSite === "object" ? locSite?.id : null);
  return (
    (locSlug && normalizeSiteKey(locSlug).toLowerCase() === normalizedSite) ||
    (locName && locName.trim().toLowerCase() === normalizedSite) ||
    (locSiteId != null && String(locSiteId) === normalizedSite)
  );
};

export default function RegistryRackModal({
  open,
  onClose,
  onCreated,
  defaultSiteSlug,
  defaultLocationId,
  defaultRackName,
  defaultRackSlug,
  rackDevices,
  projectDevices,
}: Props) {
  const isAlive = useSafeAsync();
  const {
    sites,
    locations,
    refreshSites,
    refreshLocations,
    refreshRacks,
    locationsLoadedForSiteSlug,
  } = useNetboxRegistry();

  const [siteSlug, setSiteSlug] = useState<string>("");
  const [locationId, setLocationId] = useState<string>("");

  const [rackName, setRackName] = useState<string>(defaultRackName || "");
  const [rackSlug, setRackSlug] = useState<string>(defaultRackSlug || "");
  const [status, setStatus] = useState<string>("active");

  // Device registration state
  const [deviceRegistrations, setDeviceRegistrations] = useState<Map<string, DeviceRegistrationInfo>>(new Map());

  // Build initial device registration info from rack devices
  const initialDeviceInfo = useMemo(() => {
    if (!rackDevices || !projectDevices) return [];

    return rackDevices.map((rackDev) => {
      const projDev = projectDevices.find((d) => d.id === rackDev.deviceId);
      const netbox = projDev?.netbox || {};
      const sotDbMeta = projDev?.sotDbMeta;

      // Determine if device has role/manufacturer/deviceType from various sources
      const hasRole = !!(
        netbox.deviceRoleId ||
        netbox.role?.id ||
        sotDbMeta?.role?.id
      );
      const hasManufacturer = !!(
        netbox.manufacturerId ||
        netbox.manufacturer?.id ||
        sotDbMeta?.deviceType?.manufacturer?.id ||
        projDev?.manufacturer
      );
      const hasDeviceType = !!(
        netbox.deviceTypeId ||
        netbox.deviceType?.id ||
        sotDbMeta?.deviceType?.id ||
        projDev?.model
      );

      // Get existing values
      const roleName =
        netbox.role?.name ||
        sotDbMeta?.role?.name ||
        projDev?.role ||
        "";
      const roleColor =
        sotDbMeta?.role?.color ||
        "9e9e9e";
      const manufacturer =
        netbox.manufacturer?.name ||
        sotDbMeta?.deviceType?.manufacturer?.name ||
        projDev?.manufacturer ||
        "";
      const deviceType =
        netbox.deviceType?.model ||
        sotDbMeta?.deviceType?.model ||
        projDev?.model ||
        "";
      const uHeight =
        sotDbMeta?.deviceType?.u_height ||
        projDev?.uHeight ||
        rackDev.height ||
        1;

      return {
        deviceId: rackDev.deviceId,
        name: projDev?.name || rackDev.deviceId,
        include: true,
        roleName,
        roleColor,
        hasRole,
        hasManufacturer,
        hasDeviceType,
        manufacturer,
        deviceType,
        uHeight,
        position: rackDev.uStart,
        face: rackDev.face,
      };
    });
  }, [rackDevices, projectDevices]);

  // Initialize device registrations when modal opens
  useEffect(() => {
    if (open && initialDeviceInfo.length > 0) {
      const map = new Map<string, DeviceRegistrationInfo>();
      initialDeviceInfo.forEach((info) => {
        map.set(info.deviceId, info);
      });
      setDeviceRegistrations(map);
    }
  }, [open, initialDeviceInfo]);

  // Update rack name and slug when defaults change
  useEffect(() => {
    if (open && defaultRackName) {
      setRackName(defaultRackName);
    }
  }, [open, defaultRackName]);

  useEffect(() => {
    if (open && defaultRackSlug) {
      setRackSlug(defaultRackSlug);
    }
  }, [open, defaultRackSlug]);

  useEffect(() => {
    if (!open) return;
    refreshSites().then((s) => {
      if (!isAlive()) return;
      const preferredSite =
        defaultSiteSlug ||
        siteSlug ||
        (s && s.length ? s[0].slug || s[0].name || "" : "");
      if (preferredSite) setSiteSlug(preferredSite);
    });
  }, [defaultSiteSlug, open, refreshSites, siteSlug, isAlive]);

  useEffect(() => {
    if (!open) return;
    if (siteSlug && locationsLoadedForSiteSlug !== normalizeSiteKey(siteSlug)) {
      void refreshLocations(siteSlug);
    }
  }, [open, refreshLocations, siteSlug, locationsLoadedForSiteSlug]);

  useEffect(() => {
    if (!open) return;
    if (defaultLocationId != null) {
      setLocationId(String(defaultLocationId));
    }
  }, [defaultLocationId, open]);

  useEffect(() => {
    if (!open || !siteSlug) return;

    if (locationId) {
      if (!locations.length) return;
      const exists = locations.some(
        (loc) => String(loc.id) === locationId && locationMatchesSite(loc, siteSlug),
      );
      if (!exists) setLocationId("");
      return;
    }

    const firstForSite = locations.find((loc) => locationMatchesSite(loc, siteSlug));
    if (firstForSite) setLocationId(String(firstForSite.id));
  }, [locationId, locations, open, siteSlug]);

  const handleSiteChange = (nextSiteSlug: string) => {
    setSiteSlug(nextSiteSlug);
    if (nextSiteSlug && locationsLoadedForSiteSlug !== normalizeSiteKey(nextSiteSlug)) {
      void refreshLocations(nextSiteSlug);
    }
    if (locationId) {
      const stillValid = locations.some(
        (loc) => String(loc.id) === locationId && locationMatchesSite(loc, nextSiteSlug),
      );
      if (!stillValid) setLocationId("");
    }
  };

  const updateDeviceRegistration = (deviceId: string, updates: Partial<DeviceRegistrationInfo>) => {
    setDeviceRegistrations((prev) => {
      const next = new Map(prev);
      const current = next.get(deviceId);
      if (current) {
        next.set(deviceId, { ...current, ...updates });
      }
      return next;
    });
  };

  const locationOptions = locations.filter((loc) => locationMatchesSite(loc, siteSlug));
  const devicesArray = Array.from(deviceRegistrations.values());
  const hasDevices = devicesArray.length > 0;
  const devicesNeedingRole = devicesArray.filter((d) => d.include && !d.hasRole);

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 80,
      }}
    >
      <div
        style={{
          width: hasDevices ? 720 : 560,
          maxHeight: "90vh",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
          overflow: "auto",
        }}
      >
        <div className="flex items-center justify-between mb-2">
          <h3 className="m-0">Register Rack</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <div className="rounded border border-slate-700 p-2">
          <div className="text-xs font-semibold text-slate-300 mb-2">Placement</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Site</div>
              <select
                value={siteSlug}
                onChange={(e) => handleSiteChange(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                onFocus={() => refreshSites()}
                onMouseDown={() => refreshSites()}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.slug || s.name}>
                    {s.name} {s.slug ? `(${s.slug})` : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <div className="text-xs text-slate-400">Location (optional)</div>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                onFocus={() => siteSlug && refreshLocations(siteSlug)}
                onMouseDown={() => siteSlug && refreshLocations(siteSlug)}
              >
                <option value="">—</option>
                {locationOptions.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.name} {l.slug ? `(${l.slug})` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="rounded border border-slate-700 p-2 mt-3">
          <div className="text-xs font-semibold text-slate-300 mb-2">Rack</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Rack name</div>
              <input
                value={rackName}
                onChange={(e) => setRackName(e.target.value)}
                placeholder="e.g. Rack 1"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Rack slug (optional)</div>
              <input
                value={rackSlug}
                onChange={(e) => setRackSlug(e.target.value)}
                placeholder="auto-generated if empty"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Status</div>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value.toLowerCase())}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="active">active</option>
                <option value="planned">planned</option>
                <option value="reserved">reserved</option>
                <option value="deprecated">deprecated</option>
                <option value="offline">offline</option>
              </select>
            </label>
          </div>
        </div>

        {/* Devices section */}
        {hasDevices && (
          <div className="rounded border border-slate-700 p-2 mt-3">
            <div className="text-xs font-semibold text-slate-300 mb-2">
              Devices in Rack ({devicesArray.filter((d) => d.include).length} selected)
            </div>
            <div className="text-[10px] text-slate-400 mb-2">
              Devices without NetBox Role need a role defined to be registered. Manufacturer and Device Type will be created if they don't exist.
            </div>

            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-400">
                  <tr className="border-b border-slate-700">
                    <th className="text-left py-1 px-1 w-8">
                      <input
                        type="checkbox"
                        checked={devicesArray.every((d) => d.include)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setDeviceRegistrations((prev) => {
                            const next = new Map(prev);
                            next.forEach((v, k) => {
                              next.set(k, { ...v, include: checked });
                            });
                            return next;
                          });
                        }}
                        className="rounded"
                      />
                    </th>
                    <th className="text-left py-1 px-1">Device</th>
                    <th className="text-left py-1 px-1">Position</th>
                    <th className="text-left py-1 px-1">Role</th>
                    <th className="text-left py-1 px-1 w-12">Color</th>
                  </tr>
                </thead>
                <tbody>
                  {devicesArray.map((dev) => (
                    <tr key={dev.deviceId} className="border-b border-slate-800 hover:bg-slate-800/50">
                      <td className="py-1 px-1">
                        <input
                          type="checkbox"
                          checked={dev.include}
                          onChange={(e) => updateDeviceRegistration(dev.deviceId, { include: e.target.checked })}
                          className="rounded"
                        />
                      </td>
                      <td className="py-1 px-1">
                        <div className="font-medium text-slate-100">{dev.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {dev.manufacturer && <span>{dev.manufacturer}</span>}
                          {dev.manufacturer && dev.deviceType && <span> · </span>}
                          {dev.deviceType && <span>{dev.deviceType}</span>}
                          {!dev.hasManufacturer && !dev.hasDeviceType && (
                            <span className="text-amber-400">No manufacturer/type</span>
                          )}
                        </div>
                      </td>
                      <td className="py-1 px-1 text-slate-300">
                        U{dev.position} ({dev.face})
                        <div className="text-[10px] text-slate-500">{dev.uHeight}U</div>
                      </td>
                      <td className="py-1 px-1">
                        {dev.hasRole ? (
                          <span className="text-green-400">{dev.roleName}</span>
                        ) : (
                          <input
                            type="text"
                            value={dev.roleName}
                            onChange={(e) => updateDeviceRegistration(dev.deviceId, { roleName: e.target.value })}
                            placeholder="Enter role name"
                            className="w-full bg-slate-900 border border-slate-600 rounded px-1.5 py-0.5 text-xs"
                            disabled={!dev.include}
                          />
                        )}
                      </td>
                      <td className="py-1 px-1">
                        {!dev.hasRole && dev.include && (
                          <div className="flex items-center gap-1">
                            <input
                              type="color"
                              value={`#${dev.roleColor}`}
                              onChange={(e) => updateDeviceRegistration(dev.deviceId, { roleColor: e.target.value.replace("#", "") })}
                              className="w-6 h-6 rounded cursor-pointer border-0"
                              title="Role color"
                            />
                            <select
                              value={dev.roleColor}
                              onChange={(e) => updateDeviceRegistration(dev.deviceId, { roleColor: e.target.value })}
                              className="w-16 bg-slate-900 border border-slate-600 rounded px-1 py-0.5 text-[10px]"
                            >
                              {ROLE_COLORS.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {dev.hasRole && (
                          <div
                            className="w-6 h-6 rounded"
                            style={{ backgroundColor: `#${dev.roleColor}` }}
                            title={dev.roleName}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {devicesNeedingRole.length > 0 && devicesNeedingRole.some((d) => !d.roleName.trim()) && (
              <div className="mt-2 text-[11px] text-amber-400">
                Some selected devices need a role name defined before registration.
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!rackName.trim()) return alert("Enter a rack name.");
              if (!siteSlug.trim()) return alert("Pick a site.");

              // Validate devices
              const selectedDevices = devicesArray.filter((d) => d.include);
              const devicesWithMissingRole = selectedDevices.filter((d) => !d.hasRole && !d.roleName.trim());
              if (devicesWithMissingRole.length > 0) {
                return alert(`Please enter a role name for: ${devicesWithMissingRole.map((d) => d.name).join(", ")}`);
              }

              try {
                const slugRaw = (rackSlug || rackName).trim();
                const normalizedSlug = slugRaw
                  ? slugRaw.toLowerCase().replace(/\s+/g, "-")
                  : undefined;
                const rack = await ensureNetboxRack({
                  site: siteSlug,
                  name: rackName.trim(),
                  slug: normalizedSlug,
                  location_id: locationId ? Number(locationId) : undefined,
                  status: (status || "active").toLowerCase(),
                });
                await refreshRacks(siteSlug, locationId ? Number(locationId) : undefined, {
                  force: true,
                });
                onCreated?.(
                  rack,
                  {
                    siteSlug,
                    locationId: locationId ? Number(locationId) : null,
                  },
                  selectedDevices,
                );
                onClose();
                if (isAlive()) {
                  const deviceCount = selectedDevices.length;
                  const message = deviceCount > 0
                    ? `Rack ready: ${rack.name}${rack.slug ? ` (${rack.slug})` : ""} with ${deviceCount} device(s)`
                    : `Rack ready: ${rack.name}${rack.slug ? ` (${rack.slug})` : ""}`;
                  alert(message);
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register rack. See console.");
              }
            }}
            className="px-3 py-2 rounded bg-green-600 hover:bg-green-700"
          >
            Create / Ensure
          </button>
        </div>
      </div>
    </div>
  );
}
