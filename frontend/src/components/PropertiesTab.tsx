import React from "react";
import { BsCircleFill } from "react-icons/bs";
import type { GraphState } from "../lib/editor";
import { getDeviceUiName } from "../lib/deviceDisplay";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useStore } from "../store/useStore";
import { fetchSotDevice, fetchSotDevices, fetchSotDeviceLicenses, type SotDevice, type SotDeviceLicense } from "../lib/sotdb";

interface PropertiesTabProps {
  graph: GraphState;
  selectedDeviceId: string | null;
  mcpOnline: boolean;
  onUpdateDevice: (deviceId: string, updates: Record<string, unknown>) => void;
}

/* ── tiny reusable pieces ─────────────────────────────────── */

/** Section heading with optional count badge */
function SectionHead({ label, count, color = "sky" }: { label: string; count?: number; color?: "sky" | "emerald" | "amber" | "violet" | "slate" }) {
  const colorMap: Record<string, string> = {
    sky:     "text-sky-400     border-sky-500/30",
    emerald: "text-emerald-400 border-emerald-500/30",
    amber:   "text-amber-400   border-amber-500/30",
    violet:  "text-violet-400  border-violet-500/30",
    slate:   "text-slate-400   border-slate-600/40",
  };
  const cls = colorMap[color] ?? colorMap.slate;
  return (
    <div className={`flex items-center gap-2 mb-1.5 pb-1 border-b ${cls}`}>
      <span className="text-[11px] uppercase tracking-wider font-semibold">{label}</span>
      {count != null && (
        <span className="ml-auto text-[10px] rounded-full bg-slate-800 px-1.5 py-0.5 tabular-nums text-slate-300 border border-slate-700">
          {count}
        </span>
      )}
    </div>
  );
}

/** Key / Value row for detail panels */
function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-3 py-1.5 flex justify-between items-center gap-2">
      <span className="text-[11px] text-slate-500">{label}</span>
      <span className="text-[11px] text-slate-100 text-right truncate max-w-[60%]">{children}</span>
    </div>
  );
}

/** Styled panel card with left accent */
function PanelCard({ children, accent = "slate" }: { children: React.ReactNode; accent?: "sky" | "emerald" | "amber" | "violet" | "slate" }) {
  const borderColors: Record<string, string> = {
    sky:     "border-l-sky-500/60",
    emerald: "border-l-emerald-500/60",
    amber:   "border-l-amber-500/60",
    violet:  "border-l-violet-500/60",
    slate:   "border-l-slate-600/60",
  };
  return (
    <div className={`rounded-lg border border-slate-700/60 bg-gradient-to-br from-slate-800/80 to-slate-900/80 border-l-2 ${borderColors[accent] ?? borderColors.slate} overflow-hidden`}>
      {children}
    </div>
  );
}

/* ── unit-height helper ────────────────────────────────────── */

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

/* ── Installed Cards / Modules component ──────────────────── */

interface CardChild {
  key: string;
  sotDevice: SotDevice | null;
  canvasDevice: any | null;
  slotNumber: number;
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
  const [sotChildren, setSotChildren] = React.useState<SotDevice[]>([]);
  const [loading, setLoading] = React.useState(false);

  const sotDbId = (selectedDevice as any)?.sotDbDeviceId;

  React.useEffect(() => {
    if (!sotDbId) { setSotChildren([]); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const sotDev = await fetchSotDevice(sotDbId);
        if (cancelled) return;
        if (sotDev.bay_role === "frame" || sotDev.bay_role === "holder" || sotDev.bay_role === "bay") {
          const allDevices = await fetchSotDevices(sotDev.site_id ? { site_id: sotDev.site_id } : undefined);
          if (cancelled) return;
          setSotChildren(allDevices.filter((d) => d.parent_device_id === sotDev.id));
        } else { setSotChildren([]); }
      } catch { if (!cancelled) setSotChildren([]); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [sotDbId]);

  const canvasOnlyChildren = React.useMemo(() => {
    const sotChildIds = new Set(sotChildren.map((c) => c.id));
    const seen = new Set<string>();
    const result: any[] = [];
    const add = (d: any) => {
      if (!seen.has(d.id)) {
        const dSotId = (d as any).sotDbDeviceId;
        if (dSotId && sotChildIds.has(dSotId)) return;
        seen.add(d.id);
        result.push(d);
      }
    };
    for (const d of graph.devices) { if (d.parentDeviceId === selectedDevice.id) add(d); }
    for (const d of graph.devices) { if (d.installedIn?.parentDeviceId === selectedDevice.id) add(d); }
    for (const bay of (selectedDevice.deviceBays ?? [])) {
      if (bay.occupantDeviceId) {
        const occ = graph.devices.find((dd: any) => dd.id === bay.occupantDeviceId);
        if (occ) add(occ);
      }
    }
    return result;
  }, [graph.devices, selectedDevice, sotChildren]);

  const mergedChildren: CardChild[] = React.useMemo(() => {
    const result: CardChild[] = [];
    for (let i = 0; i < sotChildren.length; i++) {
      const sot = sotChildren[i];
      const canvasMatch = graph.devices.find((d) => (d as any).sotDbDeviceId === sot.id) || null;
      result.push({ key: `sot-${sot.id}`, sotDevice: sot, canvasDevice: canvasMatch, slotNumber: i + 1 });
    }
    for (let i = 0; i < canvasOnlyChildren.length; i++) {
      const d = canvasOnlyChildren[i];
      result.push({ key: `canvas-${d.id}`, sotDevice: null, canvasDevice: d, slotNumber: sotChildren.length + i + 1 });
    }
    return result;
  }, [sotChildren, canvasOnlyChildren, graph.devices]);

  if (mergedChildren.length === 0 && !loading) return null;

  const frameRack = (selectedDevice as any)?.sotDbMeta?.rack?.name || null;

  const toggleCard = (key: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <div className="px-3 pb-2">
      <SectionHead label="Cards / Modules" count={loading ? undefined : mergedChildren.length} color="emerald" />
      {loading ? (
        <div className="text-[11px] text-slate-500 py-2 animate-pulse">Loading installed cards...</div>
      ) : (
        <PanelCard accent="emerald">
          <div className="divide-y divide-slate-700/40">
            {mergedChildren.map((child) => {
              const sot = child.sotDevice;
              const canvas = child.canvasDevice;
              const name = canvas?.customName || canvas?.name || sot?.name || "Device";
              const roleName = sot?.bay_role || (canvas as any)?.role || (canvas as any)?.sotDbMeta?.role?.name || "";
              const model = sot?.device_type?.model || (canvas as any)?.model || (canvas as any)?.sotDbMeta?.deviceType?.model || "";
              const manufacturer = sot?.device_type?.manufacturer?.name || (canvas as any)?.manufacturer || (canvas as any)?.sotDbMeta?.deviceType?.manufacturer?.name || "";
              const isExpanded = expandedCards.has(child.key);
              const childPorts = canvas?.ports ?? [];
              const canvasId = canvas?.id;
              const childConnections = canvasId
                ? (graph.connections ?? []).filter((c: any) => c.from.deviceId === canvasId || c.to.deviceId === canvasId)
                : [];
              const sotInterfaces = sot?.interfaces ?? [];
              const sotRearPorts = sot?.rear_ports ?? [];
              const sotFrontPorts = sot?.front_ports ?? [];
              const hasSotPorts = sotInterfaces.length > 0 || sotRearPorts.length > 0 || sotFrontPorts.length > 0;

              return (
                <div key={child.key} className="text-[11px]">
                  <div
                    className="px-3 py-2 flex items-center gap-2 cursor-pointer hover:bg-white/[0.03] transition-colors"
                    onClick={() => toggleCard(child.key)}
                  >
                    <span className={`text-emerald-400/80 text-[10px] transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`} style={{ display: "inline-block", width: "10px" }}>▶</span>
                    <span className="bg-emerald-500/15 text-emerald-300 font-mono text-[10px] rounded px-1.5 py-0.5 border border-emerald-500/20">{child.slotNumber}</span>
                    <span className="font-medium text-slate-100 truncate">{name}</span>
                    {roleName && <span className="bg-emerald-500/10 text-emerald-400/80 text-[9px] uppercase px-1.5 py-0.5 rounded border border-emerald-500/15 flex-shrink-0">{roleName}</span>}
                    <span className="text-slate-500 text-[9px] ml-auto flex-shrink-0 tabular-nums">
                      {canvas ? `${childPorts.length}P / ${childConnections.length}C` : hasSotPorts ? `${sotInterfaces.length + sotRearPorts.length + sotFrontPorts.length}P` : ""}
                    </span>
                    {!canvas && <span className="bg-amber-500/10 text-amber-400/70 text-[9px] px-1.5 py-0.5 rounded border border-amber-500/15 flex-shrink-0">db</span>}
                  </div>
                  {(manufacturer || model) && (
                    <div className="ml-10 px-3 pb-1.5 text-[10px] text-slate-500">
                      {[manufacturer, model].filter(Boolean).join(" · ")}
                      {frameRack && <span className="ml-2 text-slate-600">Rack: {frameRack}</span>}
                    </div>
                  )}

                  {isExpanded && (
                    <div className="mx-3 mb-2 rounded-lg border border-slate-700/40 bg-slate-800/40 overflow-hidden">
                      <div className="px-2.5 py-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-sky-400/80 font-semibold mb-1">Ports</div>
                        {canvas && childPorts.length > 0 ? (
                          <ul className="space-y-0.5 text-[10px]">
                            {childPorts.map((p: any) => (
                              <li key={p.id} className="flex justify-between gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.02]">
                                <span className="font-medium text-slate-200">{p.name}</span>
                                <span className="text-slate-500">{p.direction} · {p.type || p.family || "—"}</span>
                              </li>
                            ))}
                          </ul>
                        ) : hasSotPorts ? (
                          <ul className="space-y-0.5 text-[10px]">
                            {sotInterfaces.map((iface) => (
                              <li key={`if-${iface.id}`} className="flex justify-between gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.02]">
                                <span className="font-medium text-slate-200">{iface.name}</span>
                                <span className="text-slate-500">interface · {iface.type || "—"}</span>
                              </li>
                            ))}
                            {sotRearPorts.map((rp) => (
                              <li key={`rp-${rp.id}`} className="flex justify-between gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.02]">
                                <span className="font-medium text-slate-200">{rp.name}</span>
                                <span className="text-slate-500">rear · {rp.type || "—"}</span>
                              </li>
                            ))}
                            {sotFrontPorts.map((fp) => (
                              <li key={`fp-${fp.id}`} className="flex justify-between gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.02]">
                                <span className="font-medium text-slate-200">{fp.name}</span>
                                <span className="text-slate-500">front · {fp.type || "—"}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="text-[10px] text-slate-600 italic">No ports.</div>
                        )}
                      </div>
                      <div className="px-2.5 py-1.5 border-t border-slate-700/30">
                        <div className="text-[10px] uppercase tracking-wider text-amber-400/80 font-semibold mb-1">Cables</div>
                        {childConnections.length === 0 ? (
                          <div className="text-[10px] text-slate-600 italic">No cables.</div>
                        ) : (
                          <ul className="space-y-0.5 text-[10px]">
                            {childConnections.map((c: any) => (
                              <li key={c.id} className="px-1.5 py-0.5 rounded hover:bg-white/[0.02]">
                                <div className="text-slate-200">
                                  <span className="text-sky-300">{displayNameForDeviceId(c.from.deviceId)}</span>
                                  <span className="text-slate-600">:</span>{c.from.portName}
                                  <span className="text-slate-500 mx-1">→</span>
                                  <span className="text-sky-300">{displayNameForDeviceId(c.to.deviceId)}</span>
                                  <span className="text-slate-600">:</span>{c.to.portName}
                                </div>
                                {c.label && <div className="text-slate-600 text-[9px]">{c.label}</div>}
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
        </PanelCard>
      )}
    </div>
  );
}

/* ── Main PropertiesTab ───────────────────────────────────── */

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
  const bayInstall = netboxDeviceId != null ? bayInstallationsByChildId[Number(netboxDeviceId)] : null;
  const unitHeight = getDisplayUnitHeight(selectedDevice);

  const [customManufacturer, setCustomManufacturer] = React.useState("");
  const [customDeviceType, setCustomDeviceType] = React.useState("");
  const [customRole, setCustomRole] = React.useState("");

  const [deviceLicenses, setDeviceLicenses] = React.useState<SotDeviceLicense[]>([]);
  const sotDbId = (selectedDevice as any)?.sotDbDeviceId;

  React.useEffect(() => {
    if (!sotDbId) { setDeviceLicenses([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const lics = await fetchSotDeviceLicenses({ device_id: sotDbId });
        if (!cancelled) setDeviceLicenses(lics);
      } catch { if (!cancelled) setDeviceLicenses([]); }
    })();
    return () => { cancelled = true; };
  }, [sotDbId]);

  const displayNameForDeviceId = React.useCallback(
    (id?: string | null) => {
      const device = graph.devices.find((d) => d.id === id);
      return getDeviceUiName(device);
    },
    [graph.devices]
  );

  React.useEffect(() => {
    if (!selectedDevice) { setCustomManufacturer(""); setCustomDeviceType(""); setCustomRole(""); return; }
    const asAny = selectedDevice as any;
    setCustomManufacturer(asAny.__custom_manufacturer || asAny.customManufacturerName || asAny.manufacturer || "");
    setCustomDeviceType(asAny.__custom_device_type || asAny.__custom_model || asAny.customDeviceModel || asAny.model || "");
    setCustomRole(asAny.__custom_role || asAny.role || "");
  }, [selectedDeviceId, selectedDevice]);

  const commitCustomManufacturer = () => {
    if (!selectedDevice) return;
    onUpdateDevice(selectedDevice.id, { __custom_manufacturer: customManufacturer || undefined, customManufacturerName: customManufacturer || undefined, manufacturer: customManufacturer || undefined });
  };
  const commitCustomDeviceType = () => {
    if (!selectedDevice) return;
    onUpdateDevice(selectedDevice.id, { __custom_device_type: customDeviceType || undefined, __custom_model: customDeviceType || undefined, customDeviceModel: customDeviceType || undefined, model: customDeviceType || undefined });
  };
  const commitCustomRole = () => {
    if (!selectedDevice) return;
    onUpdateDevice(selectedDevice.id, { __custom_role: customRole || undefined, role: customRole || undefined });
  };

  if (!selectedDevice) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex-1 flex items-center justify-center text-xs text-slate-500 px-3 text-center">
          Select a device on the canvas to see its ports and connections.
        </div>
        <div className="mt-auto flex items-center justify-center pb-3">
          <BsCircleFill className={mcpOnline ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]" : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"} size={12} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 pb-2">
      {/* ── Device header ── */}
      <div className="px-3 pt-3">
        <div className="rounded-xl border border-slate-700/60 bg-gradient-to-r from-sky-500/5 via-transparent to-transparent p-3">
          <div className="text-[10px] uppercase tracking-widest text-sky-400/70 font-semibold mb-1">Device</div>
          <div className="text-sm font-bold text-slate-50 truncate">{getDeviceUiName(selectedDevice)}</div>
          {unitHeight != null && (
            <div className="mt-1 inline-block bg-sky-500/10 text-sky-300 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-sky-500/20">
              {unitHeight}U
            </div>
          )}
        </div>
      </div>

      {/* ── Custom Fields ── */}
      <div className="px-3">
        <SectionHead label="Custom Fields" color="violet" />
        <PanelCard accent="violet">
          <div className="p-3 space-y-2.5">
            <label className="flex flex-col gap-1">
              <div className="text-[10px] text-violet-300/60 uppercase tracking-wider font-medium">Manufacturer</div>
              <input
                value={customManufacturer}
                onChange={(e) => setCustomManufacturer(e.target.value)}
                onBlur={commitCustomManufacturer}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                placeholder="e.g. SONY"
                className="w-full bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-violet-500/40 focus:ring-1 focus:ring-violet-500/20 transition-colors outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-[10px] text-violet-300/60 uppercase tracking-wider font-medium">Device Type</div>
              <input
                value={customDeviceType}
                onChange={(e) => setCustomDeviceType(e.target.value)}
                onBlur={commitCustomDeviceType}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                placeholder="e.g. HDC3500"
                className="w-full bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-violet-500/40 focus:ring-1 focus:ring-violet-500/20 transition-colors outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-[10px] text-violet-300/60 uppercase tracking-wider font-medium">Role</div>
              <input
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                onBlur={commitCustomRole}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                placeholder="e.g. Studio Camera"
                className="w-full bg-slate-900/60 border border-slate-700/60 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-violet-500/40 focus:ring-1 focus:ring-violet-500/20 transition-colors outline-none"
              />
            </label>
          </div>
        </PanelCard>
      </div>

      {/* ── NetBox Details ── */}
      {netboxActivated && netboxMeta ? (
        <div className="px-3">
          <SectionHead label="NetBox Details" color="sky" />
          <PanelCard accent="sky">
            <div className="divide-y divide-slate-700/30">
              <KV label="Site">{netboxMeta.site?.name || netboxMeta.site?.slug || netboxMeta.siteSlug || "—"}</KV>
              <KV label="Role">{netboxMeta.role?.name || netboxMeta.role?.slug || "—"}</KV>
              <KV label="Manufacturer">{netboxMeta.manufacturer?.name || "—"}</KV>
              <KV label="Device type">{netboxMeta.deviceType?.model || netboxMeta.deviceType?.name || netboxMeta.deviceType?.slug || "—"}</KV>
              <KV label="Rack">{netboxMeta.rackName || netboxMeta.rack?.name || netboxMeta.placement?.rackName || netboxMeta.placement?.rackId || netboxMeta.rackId || "—"}</KV>
              <KV label="Position">
                {(() => {
                  const posValue = typeof netboxMeta.position === "number" ? netboxMeta.position : netboxMeta.position?.uStart ?? netboxMeta.placement?.uStart;
                  const endValue = (typeof netboxMeta.position === "object" && netboxMeta.position ? netboxMeta.position.uEnd : undefined) ?? netboxMeta.placement?.uEnd;
                  const faceValue = netboxMeta.face ?? (typeof netboxMeta.position === "object" && netboxMeta.position ? netboxMeta.position.face : undefined) ?? netboxMeta.placement?.face;
                  if (posValue == null && !faceValue) return "—";
                  const rangeText = endValue ? `${posValue ?? "?"}-${endValue}` : posValue ?? "?";
                  return `${faceValue ?? ""} U${rangeText}`.trim();
                })()}
              </KV>
            </div>
          </PanelCard>
        </div>
      ) : null}

      {/* ── Bay Installation ── */}
      {netboxActivated && bayInstall ? (
        <div className="px-3">
          <SectionHead label="Bay Installation" color="amber" />
          <PanelCard accent="amber">
            <div className="divide-y divide-slate-700/30">
              <KV label="Parent device">{bayInstall.parentName || "—"}</KV>
              <KV label="Bay">
                {bayInstall.bayName || "—"}
                {bayInstall.bayPosition != null ? ` (pos ${bayInstall.bayPosition})` : ""}
              </KV>
            </div>
          </PanelCard>
        </div>
      ) : null}

      {/* ── Ports ── */}
      <div className="px-3">
        <SectionHead label="Ports" count={devicePorts.length} color="sky" />
        <PanelCard accent="sky">
          <div className="max-h-52 overflow-y-auto">
            {devicePorts.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-slate-600 italic">No ports on this device.</div>
            ) : (
              <div className="divide-y divide-slate-700/30">
                {devicePorts.map((p) => (
                  <div key={p.id} className="px-3 py-1.5 flex justify-between gap-2 hover:bg-white/[0.02] transition-colors">
                    <div className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${p.direction === "IN" ? "bg-emerald-400" : "bg-amber-400"}`} />
                      <span className="font-medium text-slate-200 text-[11px]">{p.name}</span>
                    </div>
                    <span className="text-[10px] text-slate-500">{p.direction} · {p.type || p.family || "—"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </PanelCard>
      </div>

      {/* ── Licenses ── */}
      {deviceLicenses.length > 0 && (
        <div className="px-3">
          <SectionHead label="Licenses" count={deviceLicenses.length} color="violet" />
          <PanelCard accent="violet">
            <div className="max-h-52 overflow-y-auto">
              <div className="divide-y divide-slate-700/30">
                {deviceLicenses.map((lic) => (
                  <div key={lic.id} className="px-3 py-1.5 hover:bg-white/[0.02] transition-colors">
                    <div className="text-[11px] font-medium text-slate-200">{lic.license_name}</div>
                    <div className="text-[10px] text-slate-500">
                      {[lic.product_code, lic.model].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </PanelCard>
        </div>
      )}

      {/* ── Connections ── */}
      <div className="px-3">
        <SectionHead label="Connections" count={deviceConnections.length} color="amber" />
        <PanelCard accent="amber">
          <div className="max-h-52 overflow-y-auto">
            {deviceConnections.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-slate-600 italic">No connections on this device.</div>
            ) : (
              <div className="divide-y divide-slate-700/30">
                {deviceConnections.map((c) => (
                  <div key={c.id} className="px-3 py-1.5 hover:bg-white/[0.02] transition-colors">
                    <div className="text-[11px] text-slate-200">
                      <span className="text-sky-300">{displayNameForDeviceId(c.from.deviceId)}</span>
                      <span className="text-slate-600">:</span>{c.from.portName}
                      <span className="text-slate-500 mx-1">→</span>
                      <span className="text-sky-300">{displayNameForDeviceId(c.to.deviceId)}</span>
                      <span className="text-slate-600">:</span>{c.to.portName}
                    </div>
                    <div className="text-[10px] text-slate-500">{c.family || c.type || "Unknown"}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </PanelCard>
      </div>

      {/* ── Cards / Modules ── */}
      <InstalledCardsInfo graph={graph} selectedDevice={selectedDevice} displayNameForDeviceId={displayNameForDeviceId} />

      {/* ── Status dot ── */}
      <div className="mt-auto flex items-center justify-center pb-3">
        <BsCircleFill className={mcpOnline ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]" : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"} size={12} />
      </div>
    </div>
  );
}
