import React from "react";
import { BsCircleFill } from "react-icons/bs";
import type { GraphState } from "../lib/editor";
import { getDeviceUiName } from "../lib/deviceDisplay";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useStore } from "../store/useStore";
import {
  fetchSotDevice,
  fetchSotDevices,
  fetchSotSites,
  fetchSotLocations,
  fetchSotManufacturers,
  fetchSotRoles,
  fetchSotDeviceTypes,
  createSotSite,
  createSotLocation,
  createSotManufacturer,
  createSotRole,
  createSotDeviceType,
  type SotDevice,
  type SotDeviceLicense,
  type SotSite,
  type SotLocation,
  type SotManufacturer,
  type SotDeviceRole,
  type SotDeviceType,
} from "../lib/sotdb";
import { SearchableCreatableSelect } from "./modals/DummyDeviceModal";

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
  const [deviceLicenses, setDeviceLicenses] = React.useState<SotDeviceLicense[]>([]);
  const [loading, setLoading] = React.useState(false);

  const sotDbId = (selectedDevice as any)?.sotDbDeviceId;

  React.useEffect(() => {
    if (!sotDbId) { setSotChildren([]); setDeviceLicenses([]); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const sotDev = await fetchSotDevice(sotDbId);
        if (cancelled) return;
        // Extract licenses from device data (already included by backend)
        setDeviceLicenses((sotDev as any).licenses || []);
        if (sotDev.bay_role === "frame" || sotDev.bay_role === "holder" || sotDev.bay_role === "bay") {
          const allDevices = await fetchSotDevices(sotDev.site_id ? { site_id: sotDev.site_id } : undefined);
          if (cancelled) return;
          setSotChildren(allDevices.filter((d) => d.parent_device_id === sotDev.id));
        } else { setSotChildren([]); }
      } catch { if (!cancelled) { setSotChildren([]); setDeviceLicenses([]); } }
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

  if (mergedChildren.length === 0 && deviceLicenses.length === 0 && !loading) return null;

  const frameRack = (selectedDevice as any)?.sotDbMeta?.rack?.name || null;

  const toggleCard = (key: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <>
    {mergedChildren.length > 0 && (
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
    )}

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
    </>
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

  // Leonardo SoT DB fields state
  const [sotSites, setSotSites] = React.useState<SotSite[]>([]);
  const [sotLocations, setSotLocations] = React.useState<SotLocation[]>([]);
  const [sotManufacturers, setSotManufacturers] = React.useState<SotManufacturer[]>([]);
  const [sotRoles, setSotRoles] = React.useState<SotDeviceRole[]>([]);
  const [sotDeviceTypes, setSotDeviceTypes] = React.useState<SotDeviceType[]>([]);
  const [sotFieldsLoaded, setSotFieldsLoaded] = React.useState(false);

  const [selSite, setSelSite] = React.useState("");
  const [selLocation, setSelLocation] = React.useState("");
  const [selManufacturer, setSelManufacturer] = React.useState("");
  const [selRole, setSelRole] = React.useState("");
  const [selDeviceType, setSelDeviceType] = React.useState("");

  // Load SoT-DB reference data once
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, l, m, r, dt] = await Promise.all([
          fetchSotSites(), fetchSotLocations(), fetchSotManufacturers(), fetchSotRoles(), fetchSotDeviceTypes(),
        ]);
        if (cancelled) return;
        setSotSites(s); setSotLocations(l); setSotManufacturers(m); setSotRoles(r); setSotDeviceTypes(dt);
        setSotFieldsLoaded(true);
      } catch { /* ignore load failure */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Sync selected SoT-DB values from device metadata when device selection changes
  React.useEffect(() => {
    if (!selectedDevice) {
      setSelSite(""); setSelLocation(""); setSelManufacturer(""); setSelRole(""); setSelDeviceType("");
      return;
    }
    const meta = (selectedDevice as any).sotDbMeta;
    if (meta) {
      setSelSite(meta.site?.id ? String(meta.site.id) : meta.site?.name ? `__new__:${meta.site.name}` : "");
      setSelLocation(meta.location?.id ? String(meta.location.id) : meta.location?.name ? `__new__:${meta.location.name}` : "");
      setSelManufacturer(meta.manufacturer?.id ? String(meta.manufacturer.id) : meta.manufacturer?.name ? `__new__:${meta.manufacturer.name}` : "");
      setSelRole(meta.role?.id ? String(meta.role.id) : meta.role?.name ? `__new__:${meta.role.name}` : "");
      setSelDeviceType(meta.deviceType?.id ? String(meta.deviceType.id) : meta.deviceType?.model ? `__new__:${meta.deviceType.model}` : "");
    } else {
      const asAny = selectedDevice as any;
      setSelManufacturer(asAny.manufacturer ? `__new__:${asAny.manufacturer}` : "");
      setSelDeviceType(asAny.model ? `__new__:${asAny.model}` : "");
      setSelRole(asAny.role ? `__new__:${asAny.role}` : "");
      setSelSite(""); setSelLocation("");
    }
  }, [selectedDeviceId, selectedDevice]);

  // Helper to parse __new__ values
  const parseVal = (val: string): { id: number | null; name: string; isNew: boolean } => {
    if (val.startsWith("__new__:")) return { id: null, name: val.slice(8), isNew: true };
    const numId = parseInt(val, 10);
    return { id: isNaN(numId) ? null : numId, name: "", isNew: false };
  };

  // Filtered lists
  const filteredSotLocations = React.useMemo(() => {
    const { id: siteId } = parseVal(selSite);
    if (!siteId) return sotLocations;
    return sotLocations.filter((l) => l.site_id === siteId);
  }, [sotLocations, selSite]);

  const filteredSotDeviceTypes = React.useMemo(() => {
    const { id: mfgId } = parseVal(selManufacturer);
    if (!mfgId) return sotDeviceTypes;
    return sotDeviceTypes.filter((dt) => dt.manufacturer_id === mfgId);
  }, [sotDeviceTypes, selManufacturer]);

  // Commit SoT-DB field changes to device
  const commitSotField = React.useCallback(async (field: string, val: string, isNew: boolean) => {
    if (!selectedDevice) return;

    // Update local state
    switch (field) {
      case "site": setSelSite(val); setSelLocation(""); break;
      case "location": setSelLocation(val); break;
      case "manufacturer": setSelManufacturer(val); setSelDeviceType(""); break;
      case "role": setSelRole(val); break;
      case "deviceType": setSelDeviceType(val); break;
    }

    // Build updated sotDbMeta
    const currentMeta = (selectedDevice as any).sotDbMeta || {};
    const updates: Record<string, unknown> = {};

    // Resolve the value
    const parsed = parseVal(val);
    if (isNew) {
      const customName = val.startsWith("__new__:") ? val.slice(8) : val;
      // Create in SoT-DB immediately
      try {
        if (field === "site") {
          const created = await createSotSite({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setSotSites((prev) => [...prev, created]);
          setSelSite(String(created.id));
          updates.sotDbMeta = { ...currentMeta, site: { id: created.id, name: created.name, slug: created.slug } };
        } else if (field === "location") {
          const siteId = parseVal(selSite).id;
          if (siteId) {
            const created = await createSotLocation({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-"), site_id: siteId });
            setSotLocations((prev) => [...prev, created]);
            setSelLocation(String(created.id));
            updates.sotDbMeta = { ...currentMeta, location: { id: created.id, name: created.name, slug: created.slug } };
          }
        } else if (field === "manufacturer") {
          const created = await createSotManufacturer({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setSotManufacturers((prev) => [...prev, created]);
          setSelManufacturer(String(created.id));
          updates.manufacturer = customName;
          updates.sotDbMeta = { ...currentMeta, manufacturer: { id: created.id, name: created.name } };
        } else if (field === "role") {
          const created = await createSotRole({ name: customName, slug: customName.toLowerCase().replace(/\s+/g, "-") });
          setSotRoles((prev) => [...prev, created]);
          setSelRole(String(created.id));
          updates.role = customName;
          updates.sotDbMeta = { ...currentMeta, role: { id: created.id, name: created.name, slug: created.slug } };
        } else if (field === "deviceType") {
          const mfgId = parseVal(selManufacturer).id;
          if (mfgId) {
            const created = await createSotDeviceType({ model: customName, slug: customName.toLowerCase().replace(/\s+/g, "-"), manufacturer_id: mfgId });
            setSotDeviceTypes((prev) => [...prev, created]);
            setSelDeviceType(String(created.id));
            updates.model = customName;
            updates.sotDbMeta = { ...currentMeta, deviceType: { id: created.id, model: created.model, slug: created.slug, manufacturer: created.manufacturer } };
          }
        }
      } catch { /* creation failed - keep custom value as-is */ }
    } else {
      // Existing SoT-DB entry selected
      if (field === "site") {
        const site = parsed.id ? sotSites.find((s) => s.id === parsed.id) : null;
        updates.sotDbMeta = { ...currentMeta, site: site ? { id: site.id, name: site.name, slug: site.slug } : undefined };
      } else if (field === "location") {
        const loc = parsed.id ? sotLocations.find((l) => l.id === parsed.id) : null;
        updates.sotDbMeta = { ...currentMeta, location: loc ? { id: loc.id, name: loc.name, slug: loc.slug } : undefined };
      } else if (field === "manufacturer") {
        const mfg = parsed.id ? sotManufacturers.find((m) => m.id === parsed.id) : null;
        updates.manufacturer = mfg?.name || undefined;
        updates.sotDbMeta = { ...currentMeta, manufacturer: mfg ? { id: mfg.id, name: mfg.name } : undefined };
      } else if (field === "role") {
        const role = parsed.id ? sotRoles.find((r) => r.id === parsed.id) : null;
        updates.role = role?.name || undefined;
        updates.sotDbMeta = { ...currentMeta, role: role ? { id: role.id, name: role.name, slug: role.slug, color: role.color } : undefined };
      } else if (field === "deviceType") {
        const dt = parsed.id ? sotDeviceTypes.find((d) => d.id === parsed.id) : null;
        updates.model = dt?.model || undefined;
        updates.sotDbMeta = { ...currentMeta, deviceType: dt ? { id: dt.id, model: dt.model, slug: dt.slug, u_height: dt.u_height, manufacturer: dt.manufacturer } : undefined };
      }
    }

    if (Object.keys(updates).length > 0) {
      onUpdateDevice(selectedDevice.id, updates);
    }
  }, [selectedDevice, selSite, selManufacturer, sotSites, sotLocations, sotManufacturers, sotRoles, sotDeviceTypes, onUpdateDevice]);

  const displayNameForDeviceId = React.useCallback(
    (id?: string | null) => {
      const device = graph.devices.find((d) => d.id === id);
      return getDeviceUiName(device);
    },
    [graph.devices]
  );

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

      {/* ── Leonardo SoT DB ── */}
      <div className="px-3">
        <SectionHead label="Leonardo SoT DB" color="emerald" />
        <PanelCard accent="emerald">
          <div className="p-3 space-y-2.5">
            <div>
              <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Site</div>
              <SearchableCreatableSelect
                options={sotSites.map((s) => ({ value: String(s.id), label: s.name }))}
                value={selSite}
                onChange={(v, isNew) => commitSotField("site", v, isNew)}
                placeholder="Select or create site..."
              />
            </div>
            <div>
              <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Location</div>
              <SearchableCreatableSelect
                options={filteredSotLocations.map((l) => ({ value: String(l.id), label: `${l.name}${l.site?.name ? ` (${l.site.name})` : ""}` }))}
                value={selLocation}
                onChange={(v, isNew) => commitSotField("location", v, isNew)}
                placeholder="Select or create location..."
              />
            </div>
            <div>
              <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Manufacturer</div>
              <SearchableCreatableSelect
                options={sotManufacturers.map((m) => ({ value: String(m.id), label: m.name }))}
                value={selManufacturer}
                onChange={(v, isNew) => commitSotField("manufacturer", v, isNew)}
                placeholder="Select or create manufacturer..."
              />
            </div>
            <div>
              <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Device Role</div>
              <SearchableCreatableSelect
                options={sotRoles.map((r) => ({ value: String(r.id), label: r.name }))}
                value={selRole}
                onChange={(v, isNew) => commitSotField("role", v, isNew)}
                placeholder="Select or create role..."
              />
            </div>
            <div>
              <div className="text-[10px] text-emerald-300/60 uppercase tracking-wider font-medium mb-1">Device Type</div>
              <SearchableCreatableSelect
                options={filteredSotDeviceTypes.map((dt) => ({ value: String(dt.id), label: `${dt.manufacturer?.name ? dt.manufacturer.name + " " : ""}${dt.model}` }))}
                value={selDeviceType}
                onChange={(v, isNew) => commitSotField("deviceType", v, isNew)}
                placeholder="Select or create device type..."
              />
            </div>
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
