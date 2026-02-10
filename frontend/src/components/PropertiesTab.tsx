import React from "react";
import { BsCircleFill } from "react-icons/bs";
import type { GraphState } from "../lib/editor";
import { getDeviceUiName } from "../lib/deviceDisplay";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useStore } from "../store/useStore";

interface PropertiesTabProps {
  graph: GraphState;
  selectedDeviceId: string | null;
  mcpOnline: boolean;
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

/** Find child devices installed in a frame/holder */
function getInstalledChildren(graph: GraphState, selectedDevice: any): any[] {
  const seen = new Set<string>();
  const children: any[] = [];
  const addChild = (d: any) => {
    if (!seen.has(d.id)) {
      seen.add(d.id);
      children.push(d);
    }
  };

  // Method 1: sotDb parentDeviceId match
  const sotDbId = selectedDevice?.sotDbDeviceId;
  if (sotDbId) {
    for (const d of graph.devices) {
      if ((d as any)?.sotDbMeta?.parentDeviceId === sotDbId) addChild(d);
    }
  }

  // Method 2: graph-level parentDeviceId
  for (const d of graph.devices) {
    if (d.parentDeviceId === selectedDevice.id) addChild(d);
  }

  // Method 3: installedIn relationship
  for (const d of graph.devices) {
    if (d.installedIn?.parentDeviceId === selectedDevice.id) addChild(d);
  }

  // Method 4: deviceBays occupants
  const bays = selectedDevice.deviceBays ?? [];
  for (const bay of bays) {
    if (bay.occupantDeviceId) {
      const occ = graph.devices.find((d: any) => d.id === bay.occupantDeviceId);
      if (occ) addChild(occ);
    }
  }

  return children;
}

function InstalledCardsInfo({
  graph,
  selectedDevice,
  displayNameForDeviceId,
}: {
  graph: GraphState;
  selectedDevice: any;
  displayNameForDeviceId: (id?: string | null) => string;
}) {
  const [expandedCards, setExpandedCards] = React.useState<Set<string>>(new Set());

  const children = React.useMemo(
    () => getInstalledChildren(graph, selectedDevice),
    [graph, selectedDevice]
  );

  if (children.length === 0) return null;

  const frameRack = (selectedDevice as any)?.sotDbMeta?.rack?.name || null;

  const toggleCard = (cardId: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  };

  return (
    <div className="px-3 pb-2">
      <div className="text-xs uppercase tracking-wide text-emerald-400 mb-1">
        Cards / Modules ({children.length})
      </div>
      <div className="rounded border border-emerald-800/60 bg-slate-900/60 divide-y divide-slate-800">
        {children.map((child, idx) => {
          const slot = (child as any)?.sotDbMeta?.slotNumber ?? (idx + 1);
          const roleName = (child as any)?.role || (child as any)?.sotDbMeta?.role?.name || "";
          const model = (child as any)?.model || (child as any)?.sotDbMeta?.deviceType?.model || "";
          const manufacturer = (child as any)?.manufacturer || (child as any)?.sotDbMeta?.deviceType?.manufacturer?.name || "";
          const isExpanded = expandedCards.has(child.id);
          const childPorts = child.ports ?? [];
          const childConnections = (graph.connections ?? []).filter(
            (c: any) => c.from.deviceId === child.id || c.to.deviceId === child.id
          );

          return (
            <div key={child.id} className="text-[11px]">
              {/* Card header row */}
              <div
                className="px-3 py-1.5 flex items-center gap-2 cursor-pointer hover:bg-slate-800/40"
                onClick={() => toggleCard(child.id)}
              >
                <span
                  className={`text-slate-400 text-[10px] transition-transform ${isExpanded ? "rotate-90" : ""}`}
                  style={{ display: "inline-block", width: "10px" }}
                >
                  ▶
                </span>
                <span className="text-slate-500 font-mono w-4">{slot}</span>
                <span className="font-medium text-slate-100 truncate">
                  {child.customName || child.name || "Device"}
                </span>
                {roleName && (
                  <span className="text-emerald-400/70 text-[9px] uppercase flex-shrink-0">{roleName}</span>
                )}
                {(childPorts.length > 0 || childConnections.length > 0) && (
                  <span className="text-slate-500 text-[9px] ml-auto flex-shrink-0">
                    {childPorts.length}P / {childConnections.length}C
                  </span>
                )}
              </div>
              {/* Card meta */}
              <div className="ml-9 px-3 pb-1 text-[10px] text-slate-400">
                {[manufacturer, model].filter(Boolean).join(" • ")}
                {frameRack && <span className="ml-2 text-slate-500">Rack: {frameRack}</span>}
              </div>

              {/* Expanded: ports & connections */}
              {isExpanded && (
                <div className="mx-3 mb-2 rounded border border-slate-700/50 bg-slate-800/30">
                  {/* Card Ports */}
                  <div className="px-2 py-1">
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Ports</div>
                    {childPorts.length === 0 ? (
                      <div className="text-[10px] text-slate-500">No ports.</div>
                    ) : (
                      <ul className="divide-y divide-slate-700/40 text-[10px]">
                        {childPorts.map((p: any) => (
                          <li key={p.id} className="py-0.5 flex justify-between gap-1">
                            <span className="font-medium text-slate-100">{p.name}</span>
                            <span className="text-slate-400">
                              {p.direction} · {p.type || p.family || "—"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {/* Card Connections */}
                  <div className="px-2 py-1 border-t border-slate-700/40">
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Cables</div>
                    {childConnections.length === 0 ? (
                      <div className="text-[10px] text-slate-500">No cables.</div>
                    ) : (
                      <ul className="divide-y divide-slate-700/40 text-[10px]">
                        {childConnections.map((c: any) => (
                          <li key={c.id} className="py-0.5">
                            <div className="text-slate-100">
                              {displayNameForDeviceId(c.from.deviceId)}:{c.from.portName} →{" "}
                              {displayNameForDeviceId(c.to.deviceId)}:{c.to.portName}
                            </div>
                            {c.label && <div className="text-slate-500">{c.label}</div>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function PropertiesTab({
  graph,
  selectedDeviceId,
  mcpOnline,
  onUpdateDevice,
}: PropertiesTabProps) {
  const { bayInstallationsByChildId } = useNetboxRegistry();
  const netboxActivated = useStore((s) => s.ui.netboxActivated);
  const selectedDevice = graph.devices.find((d) => d.id === selectedDeviceId) || null;
  const devicePorts = selectedDevice?.ports ?? [];
  const deviceConnections = (graph.connections ?? []).filter(
    (c) => c.from.deviceId === selectedDeviceId || c.to.deviceId === selectedDeviceId
  );
  const netboxMeta = selectedDevice?.netbox;
  const netboxDeviceId = (selectedDevice as any)?.netboxDeviceId ?? netboxMeta?.id ?? null;
  const bayInstall =
    netboxDeviceId != null ? bayInstallationsByChildId[Number(netboxDeviceId)] : null;
  const unitHeight = getDisplayUnitHeight(selectedDevice);

  const [customManufacturer, setCustomManufacturer] = React.useState("");
  const [customDeviceType, setCustomDeviceType] = React.useState("");
  const [customRole, setCustomRole] = React.useState("");

  const displayNameForDeviceId = React.useCallback(
    (id?: string | null) => {
      const device = graph.devices.find((d) => d.id === id);
      return getDeviceUiName(device);
    },
    [graph.devices]
  );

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
          {getDeviceUiName(selectedDevice)}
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

      {netboxActivated && netboxMeta ? (
        <div className="px-3">
          <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Details</div>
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

      {netboxActivated && bayInstall ? (
        <div className="px-3">
          <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Bay installation</div>
          <div className="rounded border border-slate-800 bg-slate-900/60 divide-y divide-slate-800 text-[11px]">
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Parent device</span>
              <span className="text-slate-100">{bayInstall.parentName || "—"}</span>
            </div>
            <div className="px-3 py-2 flex justify-between">
              <span className="text-slate-400">Bay</span>
              <span className="text-slate-100">
                {bayInstall.bayName || "—"}
                {bayInstall.bayPosition != null ? ` (pos ${bayInstall.bayPosition})` : ""}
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

      {/* Cards/Modules - shown for frame/holder devices */}
      <InstalledCardsInfo
        graph={graph}
        selectedDevice={selectedDevice}
        displayNameForDeviceId={displayNameForDeviceId}
      />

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
