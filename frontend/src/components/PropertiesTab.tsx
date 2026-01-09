import React from "react";
import { BsCircleFill } from "react-icons/bs";
import type { GraphState } from "../lib/editor";

interface PropertiesTabProps {
  graph: GraphState;
  selectedDeviceId: string | null;
  mcpOnline: boolean;
  availableChildren?: { id: string; label: string }[];
  onInstallChild?: (parentId: string, bayId: string, childId: string) => void;
  onRemoveChild?: (parentId: string, bayId: string) => void;
  onUpdateDevice: (deviceId: string, updates: Record<string, unknown>) => void;
}

function getDisplayUnitHeight(device: any): number | null {
  if (!device) return null;
  const explicit = device.uHeight ?? device.unitHeight ?? device.unit_height ?? device.u_height;
  const nbDeviceTypeHeight = device.__nb_device_type?.u_height ?? device.__nb_device_type?.unit_height;
  const deviceTypeHeight = device.device_type?.u_height ?? device.device_type?.unit_height ?? device.u_height;
  const height = explicit ?? nbDeviceTypeHeight ?? deviceTypeHeight;
  if (typeof height === "number") return height;
  if (height != null && !Number.isNaN(Number(height))) return Number(height);
  return null;
}

export default function PropertiesTab({
  graph,
  selectedDeviceId,
  mcpOnline,
  availableChildren = [],
  onInstallChild,
  onRemoveChild,
  onUpdateDevice,
}: PropertiesTabProps) {
  const selectedDevice = graph.devices.find((d) => d.id === selectedDeviceId) || null;
  const devicePorts = selectedDevice?.ports ?? [];
  const deviceConnections = (graph.connections ?? []).filter(
    (c) => c.from.deviceId === selectedDeviceId || c.to.deviceId === selectedDeviceId
  );
  const netboxMeta = selectedDevice?.netbox;
  const unitHeight = getDisplayUnitHeight(selectedDevice);

  const [baySelections, setBaySelections] = React.useState<Record<string, string>>({});
  const [customManufacturer, setCustomManufacturer] = React.useState("");
  const [customDeviceType, setCustomDeviceType] = React.useState("");
  const [customRole, setCustomRole] = React.useState("");

  const displayNameForDeviceId = React.useCallback(
    (id?: string | null) => {
      const device = graph.devices.find((d) => d.id === id);
      const customName = device?.customName?.trim();
      if (customName) return customName;
      const netboxName = typeof device?.netbox?.name === "string" ? device.netbox.name.trim() : "";
      if (netboxName) return netboxName;
      const name = typeof device?.name === "string" ? device.name.trim() : "";
      if (name) return name;
      return "Unnamed device";
    },
    [graph.devices]
  );

  React.useEffect(() => {
    setBaySelections({});
  }, [selectedDeviceId]);

  React.useEffect(() => {
    if (!selectedDevice) {
      setCustomManufacturer("");
      setCustomDeviceType("");
      setCustomRole("");
      return;
    }

    const asAny = selectedDevice as any;
    setCustomManufacturer(
      asAny.__custom_manufacturer || asAny.customManufacturerName || asAny.manufacturer || ""
    );
    setCustomDeviceType(
      asAny.__custom_device_type || asAny.__custom_model || asAny.customDeviceModel || asAny.model || ""
    );
    setCustomRole(asAny.__custom_role || asAny.role || "");
  }, [selectedDeviceId, selectedDevice]);

  const commitCustomManufacturer = () => {
    if (!selectedDevice) return;
    const val = customManufacturer;
    onUpdateDevice(selectedDevice.id, {
      __custom_manufacturer: val || undefined,
      customManufacturerName: val || undefined,
      manufacturer: val || undefined,
    });
  };

  const commitCustomDeviceType = () => {
    if (!selectedDevice) return;
    const val = customDeviceType;
    onUpdateDevice(selectedDevice.id, {
      __custom_device_type: val || undefined,
      __custom_model: val || undefined,
      customDeviceModel: val || undefined,
      model: val || undefined,
    });
  };

  const commitCustomRole = () => {
    if (!selectedDevice) return;
    const val = customRole;
    onUpdateDevice(selectedDevice.id, {
      __custom_role: val || undefined,
      role: val || undefined,
    });
  };

  if (!selectedDevice) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex-1 flex items-center justify-center text-xs text-slate-500 px-3 text-center">
          Select a device on the canvas to see its ports and connections.
        </div>
        <div className="mt-auto flex items-center justify-center pb-3">
          <BsCircleFill
            className={mcpOnline
              ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]"
              : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"}
            size={12}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="px-3 pt-2">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Device</div>
        <div className="text-sm font-semibold text-slate-100 truncate">
          {displayNameForDeviceId(selectedDevice.id)}
        </div>
      </div>

      <div className="px-3">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Unit size</div>
        <div className="text-sm font-semibold text-slate-100">{unitHeight ? `${unitHeight}U` : "—"}</div>
      </div>

      <div className="px-3">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Custom fields</div>
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <div className="text-xs text-slate-400">Custom Manufacturer</div>
            <input
              value={customManufacturer}
              onChange={(e) => {
                const val = e.target.value;
                setCustomManufacturer(val);
              }}
              onBlur={commitCustomManufacturer}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              placeholder="e.g. SONY"
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="text-xs text-slate-400">Custom Device Type</div>
            <input
              value={customDeviceType}
              onChange={(e) => {
                const val = e.target.value;
                setCustomDeviceType(val);
              }}
              onBlur={commitCustomDeviceType}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              placeholder="e.g. HDC3500"
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="text-xs text-slate-400">Custom Role</div>
            <input
              value={customRole}
              onChange={(e) => {
                const val = e.target.value;
                setCustomRole(val);
              }}
              onBlur={commitCustomRole}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              placeholder="e.g. Studio Camera"
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1"
            />
          </label>
        </div>
      </div>

      {netboxMeta ? (
        <div className="px-3">
          <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">NetBox</div>
          <div className="rounded border border-slate-800 bg-slate-900/60 divide-y divide-slate-800 text-[11px]">
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Site</span>
              <span className="text-slate-100">
                {netboxMeta.site?.name || netboxMeta.site?.slug || netboxMeta.siteSlug || "—"}
              </span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Role</span>
              <span className="text-slate-100">
                {netboxMeta.role?.name || netboxMeta.role?.slug || "—"}
              </span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Manufacturer</span>
              <span className="text-slate-100">
                {netboxMeta.manufacturer?.name || "—"}
              </span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Device type</span>
              <span className="text-slate-100">
                {netboxMeta.deviceType?.model || netboxMeta.deviceType?.name || netboxMeta.deviceType?.slug || "—"}
              </span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Rack</span>
              <span className="text-slate-100">
                {netboxMeta.rackName || netboxMeta.rack?.name || netboxMeta.placement?.rackName || netboxMeta.placement?.rackId || netboxMeta.rackId || "—"}
              </span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Position</span>
              <span className="text-slate-100">
                {(() => {
                  const posValue =
                    typeof netboxMeta.position === "number"
                      ? netboxMeta.position
                      : netboxMeta.position?.uStart ?? netboxMeta.placement?.uStart;
                  const endValue =
                    (typeof netboxMeta.position === "object" && netboxMeta.position
                      ? netboxMeta.position.uEnd
                      : undefined) ?? netboxMeta.placement?.uEnd;
                  const faceValue =
                    netboxMeta.face ??
                    (typeof netboxMeta.position === "object" && netboxMeta.position
                      ? netboxMeta.position.face
                      : undefined) ??
                    netboxMeta.placement?.face;
                  if (posValue == null && !faceValue) return "—";
                  const rangeText = endValue ? `${posValue ?? "?"}-${endValue}` : posValue ?? "?";
                  return `${faceValue ?? ""} U${rangeText}`.trim();
                })()}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="px-3">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Ports</div>
        <div className="max-h-48 overflow-y-auto rounded border border-slate-800 bg-slate-900/60">
          {devicePorts.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-500">No ports on this device.</div>
          ) : (
            <ul className="divide-y divide-slate-800 text-xs">
              {devicePorts.map((p) => (
                <li key={p.id} className="px-3 py-1.5 flex justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="font-medium text-slate-100">{p.name}</span>
                    <span className="text-[10px] text-slate-400">
                      {p.direction} · {p.type || p.family || "—"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="px-3 pb-2">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Connections</div>
        <div className="max-h-48 overflow-y-auto rounded border border-slate-800 bg-slate-900/60">
          {deviceConnections.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-500">No connections on this device.</div>
          ) : (
            <ul className="divide-y divide-slate-800 text-[11px]">
              {deviceConnections.map((c) => (
                <li key={c.id} className="px-3 py-1.5">
                  <div className="font-medium text-slate-100">
                    {displayNameForDeviceId(c.from.deviceId)}:{c.from.portName} →{" "}
                    {displayNameForDeviceId(c.to.deviceId)}:{c.to.portName}
                  </div>
                  <div className="text-[10px] text-slate-400">{c.family || c.type || "Unknown"}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {selectedDevice?.installedIn ? (
        <div className="px-3">
          <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Installed In</div>
          <div className="text-xs text-slate-100 bg-slate-800/60 border border-slate-700 rounded px-3 py-2">
            {displayNameForDeviceId(selectedDevice.installedIn.parentDeviceId)} · bay{" "}
            {selectedDevice.installedIn.bayId}
          </div>
        </div>
      ) : null}

      {selectedDevice?.deviceBays?.length ? (
        <div className="px-3 pb-2">
          <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Device Bays</div>
          <div className="rounded border border-slate-800 bg-slate-900/60 max-h-60 overflow-y-auto divide-y divide-slate-800">
            {selectedDevice.deviceBays
              .slice()
              .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
              .map((bay) => {
                const installed = bay.installedDeviceId
                  ? graph.devices.find((d) => d.id === bay.installedDeviceId)
                  : null;
                const choice = baySelections[bay.id] || "";
                return (
                  <div key={bay.id} className="px-3 py-2 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold text-slate-100">{bay.name}</div>
                      <div className="text-slate-400">Pos {bay.position}</div>
                    </div>
                    {installed ? (
                      <div className="flex items-center justify-between">
                        <div className="text-slate-200">{displayNameForDeviceId(installed.id)}</div>
                        <button
                          className="text-red-300 hover:text-red-200"
                          onClick={() => onRemoveChild?.(selectedDevice.id, bay.id)}
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <select
                          value={choice}
                          onChange={(e) =>
                            setBaySelections((prev) => ({ ...prev, [bay.id]: e.target.value }))
                          }
                          className="bg-slate-800 border border-slate-700 rounded px-2 py-1 flex-1"
                        >
                          <option value="">— choose device —</option>
                          {availableChildren.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <button
                          className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600"
                          onClick={() => {
                            if (choice) onInstallChild?.(selectedDevice.id, bay.id, choice);
                          }}
                        >
                          Install
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      ) : null}

      <div className="mt-auto flex items-center justify-center pb-3">
        <BsCircleFill
          className={mcpOnline
            ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]"
            : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"}
          size={12}
        />
      </div>
    </div>
  );
}
