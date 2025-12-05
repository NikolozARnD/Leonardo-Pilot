import React, { useEffect, useMemo, useState } from "react";
import type { Device, MultiCanvasState } from "../lib/editor";
import { removeDeviceEverywhere } from "../lib/editor";
import type { Rack, RackId, RackLayoutState, RackFace, RackSlotDevice } from "../lib/racks";
import {
  fetchNetboxLocations,
  fetchNetboxRacks,
  fetchNetboxSites,
  type NetboxLocation,
  type NetboxRack,
  type NetboxSite,
} from "../lib/api";
import { useStore } from "../store/useStore";
import { LAYER_META, type LayerId } from "../state/editorSlice";

type Props = {
  graphs: MultiCanvasState;
  setGraphs: (updater: (mc: MultiCanvasState) => MultiCanvasState) => void;
  rackLayout: RackLayoutState;
  setRackLayout: React.Dispatch<React.SetStateAction<RackLayoutState>>;
  onAssignDeviceToLayer?: (deviceId: string, layer: LayerId) => void;
};

type MasterViewMode = "layout" | "elevations";

function getDeviceLabel(devices: Device[], id: string) {
  const dev = devices.find((d) => d.id === id);
  return dev?.customName || dev?.id || id;
}

function getDeviceUnitHeight(device: Device): number | undefined {
  const explicitHeight =
    (device as any).uHeight ?? (device as any).unitHeight ?? (device as any).unit_height ?? (device as any).u_height;
  const nbDeviceTypeHeight =
    (device as any).__nb_device_type?.u_height ?? (device as any).__nb_device_type?.unit_height;
  const deviceTypeHeight =
    (device as any).device_type?.u_height ?? (device as any).device_type?.unit_height ?? (device as any).u_height;
  return explicitHeight ?? nbDeviceTypeHeight ?? deviceTypeHeight ?? undefined;
}

const MasterCanvas: React.FC<Props> = ({
  graphs,
  setGraphs: _setGraphs,
  rackLayout,
  setRackLayout,
  onAssignDeviceToLayer,
}) => {
  const devices = graphs.master.devices || [];
  const netboxSites = useStore((s) => s.netbox.sites);
  const netboxLocations = useStore((s) => s.netbox.locations);
  const netboxRacks = useStore((s) => s.netbox.racks);
  const setNetboxSites = useStore((s) => s.setNetboxSites);
  const setNetboxLocations = useStore((s) => s.setNetboxLocations);
  const setNetboxRacks = useStore((s) => s.setNetboxRacks);

  const [viewMode, setViewMode] = useState<MasterViewMode>("layout");
  const [selectedRackDeviceId, setSelectedRackDeviceId] = useState<string | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedRackId, setSelectedRackId] = useState<string | null>(null);
  const [rackForm, setRackForm] = useState({
    name: "",
    site: "",
    location: "",
    uHeight: 42,
  });

  useEffect(() => {
    (async () => {
      try {
        if (!netboxSites.length) {
          const sites = await fetchNetboxSites(500);
          setNetboxSites(sites || []);
        }
      } catch (e) {
        console.error("Failed to load NetBox sites", e);
        setNetboxSites([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!netboxSites.length || selectedSiteId) return;
    const firstSite = netboxSites[0];
    if (firstSite?.id != null) setSelectedSiteId(String(firstSite.id));
  }, [netboxSites, selectedSiteId]);

  useEffect(() => {
    if (!selectedSiteId) {
      setSelectedLocationId(null);
      setNetboxLocations([]);
      return;
    }
    const site = netboxSites.find((s) => String(s.id) === selectedSiteId);
    if (!site) return;
    (async () => {
      try {
        const locs = await fetchNetboxLocations(site.slug || site.name, 500);
        setNetboxLocations(locs || []);
        if (!selectedLocationId && locs?.length) {
          setSelectedLocationId(String(locs[0].id));
        }
      } catch (e) {
        console.error("Failed to load NetBox locations", e);
        setNetboxLocations([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiteId]);

  useEffect(() => {
    if (!selectedSiteId) {
      setNetboxRacks([]);
      return;
    }
    const site = netboxSites.find((s) => String(s.id) === selectedSiteId);
    if (!site) return;
    const locationIdNum = selectedLocationId ? Number(selectedLocationId) : undefined;
    (async () => {
      try {
        const racks = await fetchNetboxRacks({
          site: site.slug || site.name,
          location_id: locationIdNum,
          limit: 500,
        });
        setNetboxRacks(racks || []);
        if (locationIdNum && racks?.length && !selectedRackId) {
          setSelectedRackId(String(racks[0].id));
        }
      } catch (e) {
        console.error("Failed to load NetBox racks", e);
        setNetboxRacks([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiteId, selectedLocationId]);

  const siteOptions: NetboxSite[] = netboxSites ?? [];
  const locationOptions: NetboxLocation[] = selectedSiteId
    ? (netboxLocations ?? []).filter((loc) => {
        const locSiteId = loc.site?.id;
        return locSiteId == null || String(locSiteId) === selectedSiteId;
      })
    : [];
  const rackOptions: NetboxRack[] = selectedLocationId
    ? (netboxRacks ?? []).filter((rack) => String(rack.location?.id ?? rack.location_id ?? "") === selectedLocationId)
    : [];

  const [assignmentForms, setAssignmentForms] = useState<Record<string, {
    deviceId: string;
    face: RackFace;
    uStart: string;
    height: string;
  }>>({});

  const selectedNetboxRack = selectedRackId
    ? netboxRacks.find((r) => String(r.id) === selectedRackId)
    : undefined;

  const deviceAssignments = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const rack of rackLayout.racks || []) {
      for (const slot of rack.devices || []) {
        const range = `${slot.uStart}-${slot.uStart + slot.height - 1}`;
        const label = `${rack.id} ${slot.face[0].toUpperCase()}:${range}`;
        map[slot.deviceId] = [...(map[slot.deviceId] || []), label];
      }
    }
    return map;
  }, [rackLayout.racks]);

  useEffect(() => {
    if (!selectedRackDeviceId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement)?.tagName === "INPUT" ||
        (e.target as HTMLElement)?.tagName === "TEXTAREA" ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      const meta = LAYER_META.find((m) => m.key === e.key);
      if (!meta) return;
      e.preventDefault();
      onAssignDeviceToLayer?.(selectedRackDeviceId, meta.id);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRackDeviceId, onAssignDeviceToLayer]);

  const addRack = () => {
    const nextId = `RACK-${(rackLayout.racks?.length || 0) + 1}`;
    const chosenNetboxRack = selectedRackId
      ? netboxRacks.find((r) => String(r.id) === selectedRackId)
      : undefined;

    const siteFromRack = chosenNetboxRack?.site?.id ?? chosenNetboxRack?.site_id;
    const locationFromRack = chosenNetboxRack?.location?.id ?? chosenNetboxRack?.location_id;
    const siteName = chosenNetboxRack
      ? netboxSites.find((s) => s.id === siteFromRack)?.name || chosenNetboxRack.site?.name || rackForm.site.trim() || null
      : rackForm.site.trim() || null;
    const locationName = chosenNetboxRack
      ? netboxLocations.find((l) => l.id === locationFromRack)?.name || chosenNetboxRack.location?.name || rackForm.location.trim() || null
      : rackForm.location.trim() || null;

    const nextRack: Rack = chosenNetboxRack
      ? {
          id: nextId,
          name: chosenNetboxRack.name || nextId,
          site: siteName,
          location: locationName,
          uHeight: chosenNetboxRack.u_height || rackForm.uHeight || 42,
          devices: [],
          netboxSiteId: siteFromRack,
          netboxLocationId: locationFromRack,
          netboxRackId: chosenNetboxRack.id,
        }
      : {
          id: nextId,
          name: rackForm.name.trim() || nextId,
          site: rackForm.site.trim() || null,
          location: rackForm.location.trim() || null,
          uHeight: rackForm.uHeight || 42,
          devices: [],
        };

    setRackLayout({
      ...rackLayout,
      racks: [...(rackLayout.racks || []), nextRack],
    });

    setRackForm({ name: "", site: "", location: "", uHeight: 42 });
    setSelectedRackId(null);
  };

  const assignDeviceToRack = (
    rackId: string,
    deviceId: string,
    face: RackFace,
    uStart: number,
    height: number,
  ) => {
    if (!deviceId || !rackId || !uStart || !height) return;
    setRackLayout({
      ...rackLayout,
      racks: rackLayout.racks.map((rack) =>
        rack.id === rackId
          ? {
              ...rack,
              devices: [...rack.devices, { deviceId, face, uStart, height }],
            }
          : rack
      ),
    });
  };

  const removeDeviceFromRack = (rackId: string, deviceId: string) => {
    setRackLayout({
      ...rackLayout,
      racks: rackLayout.racks.map((rack) =>
        rack.id === rackId
          ? { ...rack, devices: rack.devices.filter((d) => d.deviceId !== deviceId) }
          : rack
      ),
    });
  };

  function handleDropDeviceOnRack(rackId: RackId, face: RackFace, dropU: number, deviceId: string) {
    const device = devices.find((d) => d.id === deviceId);
    const unitHeight = (device && getDeviceUnitHeight(device)) || 1;

    setRackLayout((prev) => {
      const racks = prev.racks.map((r) => {
        if (r.id !== rackId) return r;
        const uStart = dropU - unitHeight + 1;
        if (uStart < 1) return r;

        const overlaps = r.devices.some((d) => {
          if (d.face !== face) return false;
          const aStart = d.uStart;
          const aEnd = d.uStart + d.height - 1;
          const bStart = uStart;
          const bEnd = uStart + unitHeight - 1;
          return aStart <= bEnd && bStart <= aEnd;
        });
        if (overlaps) return r;

        const assignment: RackSlotDevice = {
          deviceId,
          uStart,
          height: unitHeight,
          face,
        };
        return {
          ...r,
          devices: [...r.devices, assignment],
        };
      });
      return { ...prev, racks };
    });
  }

  const handleDeleteDeviceEverywhere = (deviceId: string) => {
    setGraphs((mc) => removeDeviceEverywhere(mc, deviceId));
    setRackLayout((prev) => ({
      ...prev,
      racks: prev.racks.map((rack) => ({
        ...rack,
        devices: rack.devices.filter((d) => d.deviceId !== deviceId),
      })),
    }));
  };

  const renderFace = (rack: Rack, face: RackFace) => {
    const assignments = rack.devices.filter((d) => d.face === face);
    const isOccupied = (u: number) => assignments.some((a) => u >= a.uStart && u < a.uStart + a.height);
    const getStartAssignment = (u: number) => assignments.find((a) => a.uStart === u);

    return (
      <div className="border border-slate-800 rounded-lg overflow-hidden">
        {Array.from({ length: rack.uHeight }).map((_, i) => {
          const u = rack.uHeight - i;
          const start = getStartAssignment(u);
          const occupied = isOccupied(u);
          const baseClasses = "flex items-center justify-between px-2 py-1 text-[11px]";

          if (start) {
            const devLabel = getDeviceLabel(devices, start.deviceId);
            const isSelected = selectedRackDeviceId === start.deviceId;
            return (
              <div
                key={`${face}-${u}`}
                className={`${baseClasses} bg-slate-700 text-slate-50 ${
                  isSelected ? "ring-2 ring-emerald-400" : ""
                }`}
                onClick={() => setSelectedRackDeviceId(start.deviceId)}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes("application/x-device-id")) {
                    e.preventDefault();
                  }
                }}
                onDrop={(e) => {
                  const deviceId = e.dataTransfer.getData("application/x-device-id");
                  if (!deviceId) return;
                  handleDropDeviceOnRack(rack.id, face, u, deviceId);
                }}
              >
                <span className="font-semibold">U{u}</span>
                <span className="font-semibold truncate">{devLabel}</span>
              </div>
            );
          }

          return (
            <div
              key={`${face}-${u}`}
              className={`${baseClasses} ${occupied ? "bg-slate-800/80" : "bg-slate-900/60"} text-slate-400`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("application/x-device-id")) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                const deviceId = e.dataTransfer.getData("application/x-device-id");
                if (!deviceId) return;
                handleDropDeviceOnRack(rack.id, face, u, deviceId);
              }}
            >
              <span>U{u}</span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col gap-4 bg-slate-900 p-6 text-slate-100 overflow-auto">
      <div className="mb-3 flex gap-2 text-xs">
        <button
          className={`px-3 py-1 rounded ${
            viewMode === "layout"
              ? "bg-slate-700 text-white"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setViewMode("layout")}
        >
          Layout
        </button>
        <button
          className={`px-3 py-1 rounded ${
            viewMode === "elevations"
              ? "bg-slate-700 text-white"
              : "bg-slate-800 text-slate-300"
          }`}
          onClick={() => setViewMode("elevations")}
        >
          Rack elevations
        </button>
      </div>

      {selectedRackDeviceId && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-300">
            Selected device:{" "}
            <span className="font-semibold">{selectedRackDeviceId}</span>
          </span>
          <span className="text-slate-500">Send to:</span>
          {LAYER_META.map(({ id, label, key }) => (
            <button
              key={id}
              className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600"
              onClick={() => onAssignDeviceToLayer?.(selectedRackDeviceId, id)}
            >
              {label} <span className="opacity-70">({key})</span>
            </button>
          ))}
        </div>
      )}

      {viewMode === "layout" && (
        <div className="flex flex-1 gap-6">
          <div className="w-1/3 min-w-[300px] space-y-4">
            <div className="rounded-lg bg-slate-800 p-4 shadow">
              <h2 className="text-lg font-semibold mb-2">Devices</h2>
              <table className="w-full text-sm">
                <thead className="text-left text-slate-400">
                  <tr>
                    <th className="py-1">ID</th>
                    <th className="py-1">Type</th>
                    <th className="px-2 py-1 text-xs text-right text-slate-400">U</th>
                    <th className="py-1">Assignments</th>
                    <th className="py-1 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((device) => (
                    <tr
                      key={device.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-device-id", device.id);
                      }}
                      className="border-t border-slate-700 cursor-move hover:bg-slate-800/60"
                    >
                      <td className="py-1 pr-2">{device.id}</td>
                      <td className="py-1 pr-2">{device.model || device.type || "Device"}</td>
                      <td className="px-2 py-1 text-xs text-right">
                        {getDeviceUnitHeight(device) ?? "—"}
                      </td>
                      <td className="py-1 text-slate-300">
                        {deviceAssignments[device.id]?.join(", ") || "—"}
                      </td>
                      <td className="py-1 text-right">
                        <button
                          type="button"
                          className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                          onClick={() => handleDeleteDeviceEverywhere(device.id)}
                        >
                          Delete from project
                        </button>
                      </td>
                    </tr>
                  ))}
                  {devices.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-400">
                        No devices available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg bg-slate-800 p-4 shadow space-y-3">
              <h2 className="text-lg font-semibold">Add Rack</h2>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Site (NetBox)</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedSiteId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      setSelectedSiteId(val);
                      setSelectedLocationId(null);
                      setSelectedRackId(null);
                    }}
                  >
                    <option value="">Select site…</option>
                    {siteOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Location (NetBox)</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedLocationId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      setSelectedLocationId(val);
                      setSelectedRackId(null);
                    }}
                    disabled={!locationOptions.length}
                  >
                    <option value="">Select location…</option>
                    {locationOptions.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Rack</div>
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
                    value={selectedRackId ?? ""}
                    onChange={(e) => setSelectedRackId(e.target.value || null)}
                    disabled={!rackOptions.length}
                  >
                    <option value="">Select rack…</option>
                    {rackOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="col-span-2 text-xs text-slate-400 mt-1">
                  Leave the rack empty to add a custom rack manually.
                </div>
                <label className="col-span-2">
                  <div className="text-slate-400 text-xs mb-1">Custom name (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.name}
                    onChange={(e) => setRackForm({ ...rackForm, name: e.target.value })}
                    placeholder="Rack name"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Custom site (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.site}
                    onChange={(e) => setRackForm({ ...rackForm, site: e.target.value })}
                    placeholder="Site"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Custom location (manual)</div>
                  <input
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={rackForm.location}
                    onChange={(e) => setRackForm({ ...rackForm, location: e.target.value })}
                    placeholder="Location"
                    disabled={!!selectedRackId}
                  />
                </label>
                <label>
                  <div className="text-slate-400 text-xs mb-1">Height (U)
                  </div>
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded bg-slate-900 px-2 py-1 text-slate-100"
                    value={selectedNetboxRack?.u_height ?? rackForm.uHeight}
                    onChange={(e) => setRackForm({ ...rackForm, uHeight: parseInt(e.target.value, 10) || 42 })}
                    disabled={!!selectedRackId}
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={addRack}
                className="w-full rounded bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-sm font-semibold"
              >
                Add Rack
              </button>
            </div>
          </div>

          <div className="w-2/3 space-y-4">
            <h2 className="text-xl font-semibold">Racks</h2>
            {rackLayout.racks.length === 0 && (
              <div className="rounded-lg bg-slate-800 p-4 text-slate-300">No racks yet. Add one to begin.</div>
            )}
            <div className="space-y-4">
              {rackLayout.racks.map((rack) => {
                const form = assignmentForms[rack.id] || { deviceId: "", face: "front" as RackFace, uStart: "", height: "" };
                const siteLabel = rack.netboxSiteId
                  ? netboxSites.find((s) => String(s.id) === String(rack.netboxSiteId))?.name || rack.site
                  : rack.site;
                const locationLabel = rack.netboxLocationId
                  ? netboxLocations.find((l) => String(l.id) === String(rack.netboxLocationId))?.name || rack.location
                  : rack.location;
                return (
                  <div key={rack.id} className="rounded-lg bg-slate-800 p-4 shadow space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-lg font-semibold">{rack.name}</div>
                        <div className="text-xs text-slate-400">
                          <span className="mr-3">ID: {rack.id}</span>
                          <span className="mr-3">U: {rack.uHeight}</span>
                          {siteLabel && <span className="mr-3">Site: {siteLabel}</span>}
                          {locationLabel && <span>Location: {locationLabel}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="rounded border border-slate-700 p-3 space-y-2 text-sm">
                      <div className="font-semibold">Assign device</div>
                      <div className="grid grid-cols-5 gap-2">
                        <select
                          className="col-span-2 rounded bg-slate-900 px-2 py-1"
                          value={form.deviceId}
                          onChange={(e) =>
                            setAssignmentForms({
                              ...assignmentForms,
                              [rack.id]: { ...form, deviceId: e.target.value },
                            })
                          }
                        >
                          <option value="">Select device</option>
                          {devices.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.customName || d.model || d.type || d.id}
                            </option>
                          ))}
                        </select>
                        <select
                          className="rounded bg-slate-900 px-2 py-1"
                          value={form.face}
                          onChange={(e) =>
                            setAssignmentForms({
                              ...assignmentForms,
                              [rack.id]: { ...form, face: e.target.value as RackFace },
                            })
                          }
                        >
                          <option value="front">Front</option>
                          <option value="rear">Rear</option>
                        </select>
                        <input
                          type="number"
                          className="rounded bg-slate-900 px-2 py-1"
                          placeholder="U start"
                          value={form.uStart}
                          onChange={(e) =>
                            setAssignmentForms({
                              ...assignmentForms,
                              [rack.id]: { ...form, uStart: e.target.value },
                            })
                          }
                        />
                        <input
                          type="number"
                          className="rounded bg-slate-900 px-2 py-1"
                          placeholder="Height"
                          value={form.height}
                          onChange={(e) =>
                            setAssignmentForms({
                              ...assignmentForms,
                              [rack.id]: { ...form, height: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          className="rounded bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-sm font-semibold"
                          onClick={() =>
                            assignDeviceToRack(
                              rack.id,
                              form.deviceId,
                              form.face,
                              parseInt(form.uStart, 10),
                              parseInt(form.height, 10),
                            )
                          }
                        >
                          Add
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <div className="font-semibold mb-2">Front</div>
                        {renderFace(rack, "front")}
                      </div>
                      <div>
                        <div className="font-semibold mb-2">Rear</div>
                        {renderFace(rack, "rear")}
                      </div>
                    </div>

                    {rack.devices.length > 0 && (
                      <div className="text-sm">
                        <div className="font-semibold mb-2">Assignments</div>
                        <div className="space-y-1">
                          {rack.devices.map((d, idx) => (
                            <div key={`${d.deviceId}-${idx}`} className="flex items-center justify-between rounded bg-slate-900 px-2 py-1">
                              <div>
                                <span className="font-semibold mr-2">{getDeviceLabel(devices, d.deviceId)}</span>
                                <span className="text-slate-400">
                                  {d.face} • U{d.uStart} – U{d.uStart + d.height - 1}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="text-xs rounded bg-slate-700 hover:bg-slate-600 px-2 py-1"
                                onClick={() => removeDeviceFromRack(rack.id, d.deviceId)}
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {viewMode === "elevations" && (
        <div className="flex-1 rounded border border-slate-700 bg-slate-900/80 p-4 overflow-x-auto">
          <div className="flex gap-6">
            {rackLayout.racks.map((rack) => (
              <div key={rack.id} className="min-w-[220px]">
                <div className="text-xs font-semibold mb-2">
                  {rack.name}
                </div>
                <div className="border border-slate-600 bg-slate-950 flex flex-col">
                  {Array.from({ length: rack.uHeight }).map((_, i) => {
                    const u = rack.uHeight - i;
                    const assignment = rack.devices.find(
                      (d) =>
                        d.face === "front" &&
                        u >= d.uStart &&
                        u < d.uStart + d.height,
                    );
                    const dev =
                      assignment &&
                      devices.find((d) => d.id === assignment.deviceId);
                    const isSelected = assignment && selectedRackDeviceId === assignment.deviceId;
                    return (
                      <div
                        key={u}
                        className={`flex items-center justify-between px-2 text-[11px] border-t border-slate-700 ${
                          assignment ? "bg-slate-700 text-slate-50" : "bg-slate-900 text-slate-400"
                        } ${isSelected ? "ring-2 ring-emerald-400" : ""}`}
                        style={{ minHeight: "16px" }}
                        onClick={() => assignment && setSelectedRackDeviceId(assignment.deviceId)}
                      >
                        <span>{u}</span>
                        <span className="truncate">
                          {assignment && dev
                            ? getDeviceLabel(devices, dev.id)
                            : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default MasterCanvas;
