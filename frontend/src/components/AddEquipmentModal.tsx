import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxSites,
  fetchNetboxDevicesBySite,
  fetchNetboxManufacturers,
  fetchNetboxDeviceTypes,
  fetchNetboxChoices,
  fetchNetboxRoles,
  type NetboxRole,
} from "../lib/api";

// Payload your App.tsx will receive
export type AddEquipmentPayload = {
  quantity: number;
  // Naming
  customNameBase?: string;         // e.g. "CAM.01" (suffixes auto-applied if quantity>1)
  deviceIdOverride?: string;       // force the first device id (optional)

  deviceTypeId?: number;           // NetBox device type id
  manufacturerId?: number;         // NetBox manufacturer id
  deviceRoleId?: number;           // NetBox device role id
  deviceRoleName?: string;         // optional display name
  deviceRoleColor?: string;        // raw RRGGBB from NetBox, if present

  // Device identity (local only; we tag the device with selected site slug)
  site?: string;                   // site slug or name
  type: string;
  manufacturer?: string;
  model?: string;
  color?: string;
  ifaceNameBase?: string;
  rearNameBase?: string;
  portPlans?: Array<{
    kind: "interface" | "rear";
    baseName: string;
    type: string;
    quantity: number;
    direction?: "BIDI" | "IN" | "OUT";
  }>;

  // Body size
  w?: number;
  h?: number;

  // Port plans (LOCAL, no NetBox write)
  interfaces?: { type: string; quantity: number };                 // bidirectional IO (e.g. 1000BASE-T)
  rearPorts?: { type: string; quantity: number; direction: "IN" | "OUT" }; // single-ended IO (e.g. BNC IN)
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSubmit: (p: AddEquipmentPayload) => void;
};

type NBManufacturer = { id: number; name: string };
type NBDeviceType = { id: number; model: string; manufacturer?: number | { id: number } };

export default function AddEquipmentModal({ open, onClose, onSubmit }: Props) {
  const [tab, setTab] = useState<"manual" | "library">("manual");

  // Common (both tabs)
  const [quantity, setQuantity] = useState(1);
  const [customNameBase, setCustomNameBase] = useState("");
  const [deviceIdOverride, setDeviceIdOverride] = useState("");

  const [color, setColor] = useState("#334155");

  const [w, setW] = useState(160);
  const [h, setH] = useState(80);

  // Manual fields
  const [manualSite, setManualSite] = useState("SITE-LOCAL");
  const [manualType, setManualType] = useState("Device");
  const [manualMfg, setManualMfg] = useState("");
  const [manualModel, setManualModel] = useState("");

  // Ports (shared UI, values submitted in both tabs)
  const [ifaceType, setIfaceType] = useState("1000base-t");
  const [ifaceQty, setIfaceQty] = useState(0);
  const [ifaceDir, setIfaceDir] = useState<"BIDI" | "IN" | "OUT">("BIDI");

  const [rearType, setRearType] = useState("bnc");
  const [rearQty, setRearQty] = useState(0);
  // NEW: custom name bases
  const [ifaceNameBase, setIfaceNameBase] = useState("ETH");
  const [rearNameBase, setRearNameBase]   = useState("BNC");

  // NEW: multi-group plan
  type Plan = { id: string; kind: "interface" | "rear"; baseName: string; type: string; qty: number; dir?: "BIDI"|"IN"|"OUT" };
  const [plans, setPlans] = useState<Plan[]>([]);
  const addPlan = () => setPlans(p => [...p, { id: Math.random().toString(36).slice(2), kind: "interface", baseName: "ETH", type: "1000BASE-T", qty: 1, dir: "BIDI" }]);
  const removePlan = (id: string) => setPlans(p => p.filter(x => x.id !== id));
  const updatePlan = (id: string, patch: Partial<Plan>) => setPlans(p => p.map(x => x.id === id ? { ...x, ...patch } : x));

  const [rearDir, setRearDir] = useState<"IN" | "OUT">("IN");

  // NetBox catalog
  const [sites, setSites] = useState<{ name: string; slug: string }[]>([]);
  const [selectedSite, setSelectedSite] = useState<string>("");

  const [mfgs, setMfgs] = useState<NBManufacturer[]>([]);
  const [selectedMfgId, setSelectedMfgId] = useState<number | "">("");

  const [types, setTypes] = useState<NBDeviceType[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<number | "">("");

  const [roles, setRoles] = useState<NetboxRole[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number | "">("");

  const [choices, setChoices] = useState<any>(null);
  
  type Choice = { value: string; label: string };

  const ifaceChoices: Choice[] =
    choices?.interface_types?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    choices?.interfaces?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    [];

  const rearChoices: Choice[] =
    choices?.rear_port_types?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    choices?.rear_ports?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    [
      { value: "bnc", label: "BNC" },
      { value: "lc", label: "LC" },
      { value: "fc", label: "FC" },
      { value: "hdmi", label: "HDMI" },
    ];

  // “Available at site” filter
  const [filterToSiteTypes, setFilterToSiteTypes] = useState(true);
  const [siteTypeIds, setSiteTypeIds] = useState<Set<number>>(new Set());

  // Load base catalogs when modal opens
  useEffect(() => {
    if (!open) return;
    setTab("manual");
    setSelectedRoleId("");
    // Sites
    fetchNetboxSites(200).then((s) => {
      const list = (s || []).map((r: any) => ({ name: r.name || r.slug, slug: r.slug || r.name }));
      setSites(list);
      if (!selectedSite && list.length) setSelectedSite(list[0].slug);
    }).catch(() => {});
    // Manufacturers
    fetchNetboxManufacturers().then(setMfgs).catch(() => setMfgs([]));
    // Choices (interfaces/rear ports etc.)
    fetchNetboxChoices().then(setChoices).catch(() => setChoices(null));
    // Roles
    fetchNetboxRoles(500).then(setRoles).catch(() => setRoles([]));
  }, [open]);

  // When site changes, discover which device types are already present at that site
  useEffect(() => {
    if (!selectedSite) {
      setSiteTypeIds(new Set());
      return;
    }
    fetchNetboxDevicesBySite(selectedSite, 500)
      .then((rows: any[]) => {
        const setIds = new Set<number>();
        for (const row of rows || []) {
          // Try to pick device_type id from NetBox response shape
          const dt = row.device_type || row.device_type_id || row.device_type?.id;
          if (typeof dt === "number") setIds.add(dt);
          if (typeof row.device_type?.id === "number") setIds.add(row.device_type.id);
        }
        setSiteTypeIds(setIds);
      })
      .catch(() => setSiteTypeIds(new Set()));
  }, [selectedSite]);

  // Load device types (optionally by manufacturer)
  useEffect(() => {
    const params: any = {};
    if (selectedMfgId) params.manufacturer_id = selectedMfgId;
    fetchNetboxDeviceTypes(params)
      .then((rows: any[]) => setTypes(rows || []))
      .catch(() => setTypes([]));
  }, [selectedMfgId]);

  // Derived “library” submission values
  const libManufacturer = useMemo(() => {
    if (!selectedMfgId) return undefined;
    const row = mfgs.find((m) => m.id === selectedMfgId);
    return row?.name;
  }, [selectedMfgId, mfgs]);

  const libModel = useMemo(() => {
    if (!selectedTypeId) return undefined;
    const row = types.find((t) => t.id === selectedTypeId);
    return row?.model;
  }, [selectedTypeId, types]);

  const libType = useMemo(() => {
    // keep "Device" type as a generic body if coming from library
    return "Device";
  }, []);

  // Can submit?
  const canSubmit = useMemo(() => {
    if (quantity < 1) return false;
    const t = tab === "manual" ? manualType : libType;
    if (!t?.trim()) return false;
    if (ifaceQty < 0 || rearQty < 0) return false;
    // In library tab, enforce a chosen site + device type
    if (tab === "library" && (!selectedSite || !selectedTypeId)) return false;
    return true;
  }, [quantity, manualType, libType, ifaceQty, rearQty, tab, selectedSite, selectedTypeId]);

  function submit() {
    if (!canSubmit) return;

    const isLibrary = tab === "library";
    const site = isLibrary ? selectedSite : manualSite;
    const type = isLibrary ? libType : manualType;
    const manufacturer = isLibrary ? libManufacturer : manualMfg;
    const model = isLibrary ? libModel : manualModel;

    const roleColorRaw = selectedRole?.color?.replace(/^#/, "");
    const roleColor = roleColorRaw && /^[0-9a-fA-F]{6}$/.test(roleColorRaw) ? roleColorRaw : undefined;

    onSubmit({
      quantity,
      customNameBase: customNameBase || undefined,
      deviceIdOverride: deviceIdOverride || undefined,
      deviceTypeId: isLibrary && selectedTypeId ? Number(selectedTypeId) : undefined,
      manufacturerId: isLibrary && selectedMfgId ? Number(selectedMfgId) : undefined,
      deviceRoleId: selectedRoleId ? Number(selectedRoleId) : undefined,
      deviceRoleName: selectedRole?.name || undefined,
      deviceRoleColor: roleColor,

      site: site || undefined,
      type: type || "Device",
      manufacturer: manufacturer || undefined,
      model: model || undefined,
      color,

      w,
      h,

      // single-group (back-compat)
      interfaces: ifaceQty > 0 ? { type: ifaceType, quantity: ifaceQty, direction: ifaceDir } : undefined,
      ifaceNameBase: ifaceQty > 0 ? ifaceNameBase : undefined,

      rearPorts: rearQty > 0 ? { type: rearType, quantity: rearQty, direction: rearDir } : undefined,
      rearNameBase: rearQty > 0 ? rearNameBase : undefined,

      // multi-group (optional)
      portPlans: plans.length
        ? plans.map(p => ({
            kind: p.kind,
            baseName: p.baseName,
            type: p.type,
            quantity: p.qty,
            direction: p.kind === "interface" ? (p.dir || "BIDI") : undefined,
          }))
        : undefined,
    });
    onClose();
  }

  // Filtered device-type list for library tab
  const filteredTypes = useMemo(() => {
    if (!filterToSiteTypes || siteTypeIds.size === 0) return types;
    return types.filter((t) => siteTypeIds.has(t.id));
  }, [types, filterToSiteTypes, siteTypeIds]);

  const normalizeRoleColor = (raw?: string | null) => {
    const trimmed = (raw || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
    return undefined;
  };

  const selectedRole = useMemo(
    () => (selectedRoleId ? roles.find((r) => r.id === selectedRoleId) : undefined),
    [roles, selectedRoleId]
  );

  const handleRoleChange = (val: string) => {
    const parsed = val ? Number(val) : NaN;
    const nextId = Number.isFinite(parsed) ? parsed : "";
    setSelectedRoleId(nextId);
    const nextRole = roles.find((r) => r.id === parsed);
    const roleHex = normalizeRoleColor(nextRole?.color);
    if (roleHex) {
      setColor(roleHex);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-start justify-center z-50">
      <div className="mt-16 w-[720px] rounded-xl border border-slate-700 bg-slate-800 p-4 shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-slate-200 font-semibold">Add Equipment (Local)</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-3 text-sm">
          <button
            onClick={() => setTab("manual")}
            className={`px-2 py-1 rounded ${tab === "manual" ? "bg-slate-700 text-white" : "bg-slate-700/40 text-slate-300"}`}
          >
            Manual
          </button>
          <button
            onClick={() => setTab("library")}
            className={`px-2 py-1 rounded ${tab === "library" ? "bg-slate-700 text-white" : "bg-slate-700/40 text-slate-300"}`}
          >
            From NetBox library (read-only)
          </button>
        </div>

        {/* Site + Role + Color (top row, both tabs) */}
        <div className="grid grid-cols-3 gap-3 mb-3">
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Site</span>
            {tab === "manual" ? (
              <input
                value={manualSite}
                onChange={(e) => setManualSite(e.target.value)}
                placeholder="SITE-LOCAL"
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            ) : (
              <select
                value={selectedSite}
                onChange={(e) => setSelectedSite(e.target.value)}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                {sites.length === 0 && <option value="">(no sites)</option>}
                {sites.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name} ({s.slug})
                  </option>
                ))}
              </select>
            )}
          </label>

          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Role (NetBox)</span>
            <select
              value={selectedRoleId === "" ? "" : String(selectedRoleId)}
              onChange={(e) => handleRoleChange(e.target.value)}
              className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              disabled={roles.length === 0}
            >
              <option value="">— none —</option>
              {roles.map((r) => {
                const hex = normalizeRoleColor(r.color);
                return (
                  <option key={r.id} value={r.id} style={hex ? { color: hex } : undefined}>
                    {hex ? "⬤ " : ""}
                    {r.name}
                    {hex ? ` (${hex})` : ""}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Color</span>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="mt-1 h-9 bg-slate-800 border border-slate-700 rounded"
            />
          </label>
        </div>

        {/* Identity rows */}
        {tab === "manual" ? (
          <div className="grid grid-cols-2 gap-3 mb-3">
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Type</span>
              <input value={manualType} onChange={(e) => setManualType(e.target.value)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Manufacturer</span>
              <input value={manualMfg} onChange={(e) => setManualMfg(e.target.value)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Model</span>
              <input value={manualModel} onChange={(e) => setManualModel(e.target.value)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mb-3">
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Manufacturer</span>
              <select
                value={selectedMfgId}
                onChange={(e) => setSelectedMfgId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="">— any —</option>
                {mfgs.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Device Type (model)</span>
              <select
                value={selectedTypeId}
                onChange={(e) => setSelectedTypeId(e.target.value ? Number(e.target.value) : "")}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                disabled={!selectedSite}
              >
                <option value="">— choose —</option>
                {(filterToSiteTypes ? filteredTypes : types).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.model}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 mt-1 text-[12px] text-slate-400">
                <input
                  type="checkbox"
                  checked={filterToSiteTypes}
                  onChange={(e) => setFilterToSiteTypes(e.target.checked)}
                />
                Only show device types present at selected site
              </label>
            </label>
          </div>
        )}

        {/* Sizing + quantity */}
        <div className="grid grid-cols-3 gap-3 mb-3">
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Width</span>
            <input type="number" min={80} value={w} onChange={(e) => setW(Number(e.target.value || 160))} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
          </label>
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Height</span>
            <input type="number" min={60} value={h} onChange={(e) => setH(Number(e.target.value || 80))} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
          </label>
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Quantity</span>
            <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value || 1)))} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
          </label>
        </div>

        {/* Names */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Device ID (first) – optional</span>
            <input value={deviceIdOverride} onChange={(e) => setDeviceIdOverride(e.target.value)} placeholder="DEV.001 (optional)" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
          </label>
          <label className="flex flex-col">
            <span className="text-xs text-slate-400">Name base</span>
            <input value={customNameBase} onChange={(e) => setCustomNameBase(e.target.value)} placeholder="e.g. CAM.01" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
          </label>
        </div>

        {/* Ports */}
        <div className="rounded-xl border border-slate-700 p-3 bg-slate-900/40">
          <div className="text-xs text-slate-300 font-semibold mb-2">Port plan (local only)</div>
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-4 gap-2">
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Interface type</span>
                {ifaceChoices.length > 0 ? (
                  <select value={ifaceType} onChange={(e) => setIfaceType(e.target.value)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1">
                    {ifaceChoices.map((opt: any) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                ) : (
                  // Fallback text input still allowed when choices aren’t available
                  <input value={ifaceType} onChange={(e) => setIfaceType(e.target.value)} placeholder="1000base-t / sfp+" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
                )}
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Interface name base</span>
                <input value={ifaceNameBase} onChange={(e) => setIfaceNameBase(e.target.value)} placeholder="ETH" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Interfaces qty</span>
                <input type="number" min={0} value={ifaceQty} onChange={(e) => setIfaceQty(Math.max(0, Number(e.target.value || 0)))} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Interface direction</span>
                <select
                  value={ifaceDir}
                  onChange={(e) => setIfaceDir(e.target.value as any)}
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                >
                  <option value="BIDI">BIDI (IN+OUT)</option>
                  <option value="IN">IN only</option>
                  <option value="OUT">OUT only</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Rear port type</span>
                {rearChoices.length > 0 ? (
                  <select value={rearType} onChange={(e) => setRearType(e.target.value)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1">
                    {rearChoices.map((opt: any) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                ) : (
                  <input value={rearType} onChange={(e) => setRearType(e.target.value)} placeholder="bnc / lc / fc / hdmi" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
                )}
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Rear port name base</span>
                <input value={rearNameBase} onChange={(e) => setRearNameBase(e.target.value)} placeholder="BNC" className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Rear ports qty</span>
                <input type="number" min={0} value={rearQty} onChange={(e) => setRearQty(Math.max(0, Number(e.target.value || 0)))} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1" />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Rear direction</span>
                <select value={rearDir} onChange={(e) => setRearDir(e.target.value as any)} className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1">
                  <option value="IN">IN</option>
                  <option value="OUT">OUT</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700 p-3 bg-slate-900/40 mt-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs text-slate-300 font-semibold">Additional NB port groups (optional)</div>
            <button type="button" onClick={addPlan} className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs">+ Add group</button>
          </div>

          {plans.length === 0 ? (
            <div className="text-slate-400 text-xs">No extra groups. Use “+ Add group” to add more interface/rear-port sets.</div>
          ) : (
            <div className="space-y-2">
              {plans.map((p) => (
                <div key={p.id} className="grid grid-cols-6 gap-2 items-center">
                  <select value={p.kind} onChange={(e) => updatePlan(p.id, { kind: e.target.value as any })} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs">
                    <option value="interface">Interface</option>
                    <option value="rear">Rear</option>
                  </select>

                  <input value={p.baseName} onChange={(e) => updatePlan(p.id, { baseName: e.target.value })} placeholder={p.kind === "rear" ? "BNC" : "ETH"} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs" />

                  {/* NB type from choices when available */}
                  {choices ? (
                    <select
                      value={p.type}
                      onChange={(e) => updatePlan(p.id, { type: e.target.value })}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    >
                      {(p.kind === "rear" ? (choices.rear_port_types || []) : (choices.interface_types || []))
                        .map((t: { value: string; label: string }) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                    </select>
                  ) : (
                    <input value={p.type} onChange={(e) => updatePlan(p.id, { type: e.target.value })} placeholder={p.kind === "rear" ? "BNC" : "1000BASE-T"} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs" />
                  )}

                  <input type="number" min={1} value={p.qty} onChange={(e) => updatePlan(p.id, { qty: Math.max(1, Number(e.target.value || 1)) })} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs" />

                  {p.kind === "interface" ? (
                    <select value={p.dir || "BIDI"} onChange={(e) => updatePlan(p.id, { dir: e.target.value as any })} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs">
                      <option value="BIDI">BIDI</option>
                      <option value="IN">IN</option>
                      <option value="OUT">OUT</option>
                    </select>
                  ) : (
                    <select value={p.dir || "IN"} onChange={(e) => updatePlan(p.id, { dir: e.target.value as any })} className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs">
                      <option value="IN">IN</option>
                      <option value="OUT">OUT</option>
                    </select>
                  )}

                  <button type="button" onClick={() => removePlan(p.id)} className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs">Remove</button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-2 rounded" style={{ background: "#1f2937", border: "1px solid #334155" }}>Cancel</button>
          <button onClick={submit} disabled={!canSubmit} className="px-3 py-2 rounded disabled:opacity-50" style={{ background: "#16a34a", border: "1px solid #046a28" }}>Add</button>
        </div>
      </div>
    </div>
  );
}
