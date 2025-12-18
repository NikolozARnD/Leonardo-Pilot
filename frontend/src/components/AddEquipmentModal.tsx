import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxSites,
  fetchNetboxDevicesBySite,
  fetchNetboxManufacturers,
  fetchNetboxDeviceTypes,
  fetchNetboxChoices,
  fetchNetboxRoles,
  fetchNetboxDeviceTypeComponents,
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
  deviceRoleSlug?: string;
  roleSource?: "netbox" | "custom";
  customRole?: string;
  manufacturerSource?: "netbox" | "custom";
  customManufacturer?: string;
  deviceTypeSource?: "netbox" | "custom";
  customDeviceType?: string;
  customModel?: string;
  netboxManufacturerName?: string;
  netboxDeviceTypeModel?: string;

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

  ports?: Array<{
    id?: string;
    name: string;
    type?: string;
    direction?: "IN" | "OUT" | null;
    kind: "interface" | "rear_port" | "front_port" | "power_port";
    source: "netbox" | "leonardo";
    netboxTemplateId?: number;
    description?: string;
    label?: string;
    rearPortName?: string;
    rearPortPosition?: number;
    positions?: number;
  }>;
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
  const [customManufacturer, setCustomManufacturer] = useState("");
  const [customDeviceType, setCustomDeviceType] = useState("");
  const [modelText, setModelText] = useState("");
  const [roleMode, setRoleMode] = useState<"netbox" | "custom">("netbox");
  const [manufacturerMode, setManufacturerMode] = useState<"netbox" | "custom">("netbox");
  const [deviceTypeMode, setDeviceTypeMode] = useState<"netbox" | "custom">("netbox");
  const [customRole, setCustomRole] = useState("");

  type PortKind = "interface" | "rear_port" | "front_port" | "power_port";
  type PortRow = {
    id: string;
    name: string;
    type?: string;
    direction: "IN" | "OUT" | null;
    kind: PortKind;
    source: "netbox" | "leonardo";
    netboxTemplateId?: number;
    description?: string;
    label?: string;
    rearPortName?: string;
    rearPortPosition?: number;
    positions?: number;
  };

  const [portRows, setPortRows] = useState<PortRow[]>([]);
  const [portSeeds, setPortSeeds] = useState<Record<string, { base: string; qty: number; type?: string }>>({});
  const [loadingPorts, setLoadingPorts] = useState(false);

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
    setPortRows([]);
    setRoleMode("netbox");
    setManufacturerMode("netbox");
    setDeviceTypeMode("netbox");
    setCustomRole("");
    setCustomManufacturer("");
    setCustomDeviceType("");
    setModelText("");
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

  useEffect(() => {
    if (!open) return;
    if (!selectedTypeId) {
      setPortRows([]);
      setLoadingPorts(false);
      return;
    }

    setLoadingPorts(true);
    fetchNetboxDeviceTypeComponents(Number(selectedTypeId))
      .then((res) => {
        const rows: PortRow[] = [];
        const normalize = (items: any[], kind: PortKind) => {
          for (const item of items || []) {
            if (!item) continue;
            rows.push({
              id: `nb-${kind}-${item.id ?? Math.random().toString(36).slice(2)}`,
              name: item.name || "",
              type: item.type || "",
              direction: item.direction ?? null,
              kind,
              source: "netbox",
              netboxTemplateId: typeof item.id === "number" ? item.id : undefined,
              description: item.description || "",
              label: item.label || "",
              rearPortName: item.rear_port?.name || item.rear_port_template?.name,
            });
          }
        };
        normalize(res?.interfaces || [], "interface");
        normalize(res?.rear_ports || [], "rear_port");
        normalize(res?.front_ports || [], "front_port");
        normalize(res?.power_ports || [], "power_port");
        setPortRows(rows);
      })
      .catch(() => setPortRows([]))
      .finally(() => setLoadingPorts(false));
  }, [selectedTypeId, open]);

  useEffect(() => {
    if (!open) return;
    if (tab === "manual") {
      setManufacturerMode("custom");
      setDeviceTypeMode("custom");
    } else {
      setManufacturerMode("netbox");
      setDeviceTypeMode("netbox");
    }
  }, [tab, open]);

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

  useEffect(() => {
    if (!open) return;
    if (deviceTypeMode === "netbox" && libModel && !modelText) {
      setModelText(libModel);
    }
  }, [deviceTypeMode, libModel, modelText, open]);

  const libType = useMemo(() => {
    // keep "Device" type as a generic body if coming from library
    return "Device";
  }, []);

  // Can submit?
  const canSubmit = useMemo(() => {
    if (quantity < 1) return false;
    const t = tab === "manual" ? manualType : libType;
    if (!t?.trim()) return false;
    // In library tab, enforce a chosen site + device type
    if (tab === "library" && (!selectedSite || (deviceTypeMode === "netbox" && !selectedTypeId))) return false;
    return true;
  }, [quantity, manualType, libType, tab, selectedSite, selectedTypeId, deviceTypeMode]);

  function submit() {
    if (!canSubmit) return;

    const isLibrary = tab === "library";
    const site = isLibrary ? selectedSite : manualSite;
    const type = isLibrary ? libType : manualType;
    const manufacturer =
      manufacturerMode === "netbox" ? libManufacturer : customManufacturer;
    const model = modelText || (deviceTypeMode === "netbox" ? libModel : undefined);
    const deviceTypeIdValue =
      deviceTypeMode === "netbox" && selectedTypeId ? Number(selectedTypeId) : undefined;
    const manufacturerIdValue =
      manufacturerMode === "netbox" && selectedMfgId ? Number(selectedMfgId) : undefined;
    const roleSource: "netbox" | "custom" = roleMode === "custom" ? "custom" : "netbox";
    const manufacturerSource: "netbox" | "custom" =
      manufacturerMode === "custom" ? "custom" : "netbox";
    const deviceTypeSource: "netbox" | "custom" =
      deviceTypeMode === "custom" ? "custom" : "netbox";
    const deviceRoleSlug = selectedRole?.slug || selectedRole?.name;
    const netboxManufacturerName = libManufacturer;
    const netboxDeviceTypeModel = libModel;

    const normalizedPorts = (portRows || [])
      .filter((p) => (p.name || "").trim())
      .map((p) => ({
        ...p,
        name: p.name.trim(),
        direction: (p.direction || "IN") as "IN" | "OUT", // default to IN when unassigned
      }));

    const roleColorRaw = selectedRole?.color?.replace(/^#/, "");
    const roleColor = roleColorRaw && /^[0-9a-fA-F]{6}$/.test(roleColorRaw) ? roleColorRaw : undefined;

    onSubmit({
      quantity,
      customNameBase: customNameBase || undefined,
      deviceIdOverride: deviceIdOverride || undefined,
      deviceTypeId: deviceTypeIdValue,
      manufacturerId: manufacturerIdValue,
      deviceRoleId: roleSource === "netbox" && selectedRoleId ? Number(selectedRoleId) : undefined,
      deviceRoleName: selectedRole?.name || undefined,
      deviceRoleSlug,
      deviceRoleColor: roleColor,
      roleSource,
      customRole: roleSource === "custom" ? customRole || undefined : undefined,
      manufacturerSource,
      customManufacturer: manufacturerSource === "custom" ? customManufacturer || undefined : undefined,
      deviceTypeSource,
      customDeviceType: deviceTypeSource === "custom" ? customDeviceType || undefined : undefined,
      customModel: modelText || undefined,
      netboxManufacturerName,
      netboxDeviceTypeModel,

      site: site || undefined,
      type: type || "Device",
      manufacturer: manufacturer || undefined,
      model: model || undefined,
      color,

      w,
      h,
      ports: normalizedPorts,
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

  const mkRowId = () =>
    typeof crypto !== "undefined" && (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : Math.random().toString(36).slice(2);

  const seedKey = (kind: PortKind, direction: "IN" | "OUT") => `${kind}-${direction}`;
  const defaultBaseFor = (kind: PortKind) => {
    if (kind === "interface") return "IFACE";
    if (kind === "rear_port") return "REAR";
    if (kind === "front_port") return "FRONT";
    return "PWR";
  };
  const getSeed = (kind: PortKind, direction: "IN" | "OUT") =>
    portSeeds[seedKey(kind, direction)] || { base: defaultBaseFor(kind), qty: 1, type: "" };
  const updateSeed = (kind: PortKind, direction: "IN" | "OUT", patch: Partial<{ base: string; qty: number; type?: string }>) => {
    const key = seedKey(kind, direction);
    const existing = getSeed(kind, direction);
    setPortSeeds((prev) => ({ ...prev, [key]: { ...existing, ...patch } }));
  };
  const generateNames = (base: string, qty: number) => {
    const trimmed = base.trim();
    const match = trimmed.match(/^(.*?)(\d+)\s*$/);
    const prefix = match ? (match[1] || "").trim() : trimmed;
    const start = match ? parseInt(match[2], 10) : 1;
    const safePrefix = prefix || trimmed || "PORT";
    const names: string[] = [];
    const count = Math.max(1, qty || 1);
    for (let i = 0; i < count; i++) {
      const num = match ? start + i : i + 1;
      const label = `${safePrefix} ${num}`.trim();
      names.push(label);
    }
    return names;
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

  const updatePortRow = (id: string, patch: Partial<PortRow>) => {
    setPortRows((prev) => {
      const idx = prev.findIndex((row) => row.id === id);
      if (idx < 0) return prev;
      const next = prev.slice();
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const removePortRow = (id: string) => setPortRows((prev) => prev.filter((row) => row.id !== id));

  const addPortRow = (kind: PortKind, direction: "IN" | "OUT") => {
    const seed = getSeed(kind, direction);
    const names = generateNames(seed.base, seed.qty);
    setPortRows((prev) => [
      ...prev,
      ...names.map((name) => ({
        id: mkRowId(),
        name,
        type: seed.type || "",
        direction,
        kind,
        source: "leonardo",
        positions: kind === "rear_port" ? 1 : undefined,
      })),
    ]);
  };

  const kindLabel: Record<PortKind, string> = {
    interface: "Interfaces",
    rear_port: "Rear Ports",
    front_port: "Front Ports",
    power_port: "Power Ports",
  };

  const ColumnHeader = ({ title }: { title: string }) => (
    <div className="text-sm font-semibold text-slate-200">{title}</div>
  );

  const SourceToggle = ({
    value,
    onChange,
  }: {
    value: "netbox" | "custom";
    onChange: (val: "netbox" | "custom") => void;
  }) => (
    <div className="flex rounded bg-slate-800 overflow-hidden text-[11px] border border-slate-700">
      <button
        type="button"
        onClick={() => onChange("netbox")}
        className={`px-2 py-1 ${value === "netbox" ? "bg-slate-700 text-white" : "text-slate-300"}`}
      >
        NetBox
      </button>
      <button
        type="button"
        onClick={() => onChange("custom")}
        className={`px-2 py-1 ${value === "custom" ? "bg-slate-700 text-white" : "text-slate-300"}`}
      >
        Custom
      </button>
    </div>
  );

  const PortSection = ({
    kind,
    direction,
    rows,
    onAdd,
    renderRow,
    seed,
    onSeedChange,
    typeOptions,
  }: {
    kind: PortKind;
    direction: "IN" | "OUT";
    rows: PortRow[];
    onAdd: () => void;
    renderRow: (row: PortRow) => React.ReactNode;
    seed: { base: string; qty: number; type?: string };
    onSeedChange: (patch: Partial<{ base: string; qty: number; type?: string }>) => void;
    typeOptions: Choice[];
  }) => (
    <div className="rounded border border-slate-700 p-2 bg-slate-900/30">
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <div className="text-[12px] text-slate-300">{kindLabel[kind]}</div>
        <div className="flex items-center gap-2 text-[11px] flex-wrap">
          <input
            value={seed.base}
            onChange={(e) => onSeedChange({ base: e.target.value })}
            placeholder="Base"
            className="bg-slate-800 border border-slate-700 rounded px-2 py-1 w-32"
          />
          <input
            type="number"
            min={1}
            value={seed.qty}
            onChange={(e) => onSeedChange({ qty: Math.max(1, Number(e.target.value) || 1) })}
            className="bg-slate-800 border border-slate-700 rounded px-2 py-1 w-16"
            title="Quantity"
          />
          {typeOptions.length ? (
            <select
              value={seed.type || ""}
              onChange={(e) => onSeedChange({ type: e.target.value })}
              className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
            >
              <option value="">— type —</option>
              {typeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label || opt.value}</option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            onClick={onAdd}
            className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-[11px]"
          >
            + Add
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="text-[12px] text-slate-500">No {direction.toLowerCase()} {kindLabel[kind].toLowerCase()}.</div>
      ) : (
        <div className="space-y-2">{rows.map(renderRow)}</div>
      )}
    </div>
  );

  const typeOptionsForKind = (kind: PortKind) => {
    if (kind === "interface") return ifaceChoices;
    if (kind === "rear_port") return rearChoices;
    if (kind === "front_port") return choices?.front_port_types || [];
    return choices?.power_port_types || [];
  };

  const PortRowEditor = ({
    row,
    onChange,
    onRemove,
    ifaceChoices,
    rearChoices,
    choices,
  }: {
    row: PortRow;
    onChange: (patch: Partial<PortRow>) => void;
    onRemove: () => void;
    ifaceChoices: Choice[];
    rearChoices: Choice[];
    choices: any;
  }) => {
    const typeOptions = typeOptionsForKind(row.kind);

    const typeControl = typeOptions.length ? (
      <select
        value={row.type || ""}
        onChange={(e) => onChange({ type: e.target.value })}
        className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
      >
        <option value="">— type —</option>
        {typeOptions.map((opt: any) => (
          <option key={opt.value} value={opt.value}>{opt.label || opt.value}</option>
        ))}
      </select>
    ) : (
      <input
        value={row.type || ""}
        onChange={(e) => onChange({ type: e.target.value })}
        placeholder="type"
        className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
      />
    );

    return (
      <div className="grid grid-cols-[1.3fr,1.1fr,0.9fr,auto,auto] items-center gap-2 text-xs bg-slate-800/50 border border-slate-700 rounded p-2">
        <input
          value={row.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Name"
          className="bg-slate-900 border border-slate-700 rounded px-2 py-1 flex-1"
        />
        {typeControl}
        <select
          value={row.direction || ""}
          onChange={(e) => onChange({ direction: (e.target.value || null) as any })}
          className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
        >
          <option value="">Unassigned</option>
          <option value="IN">IN</option>
          <option value="OUT">OUT</option>
        </select>
        <span className="text-[10px] text-slate-400 uppercase">{row.source === "netbox" ? "NB" : "LOCAL"}</span>
        <button
          type="button"
          onClick={onRemove}
          className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600"
          title="Remove"
        >
          ✕
        </button>
      </div>
    );
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-start justify-center z-50">
      <div className="mt-10 w-[1280px] max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-800 p-4 shadow-lg">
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
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Role</span>
              <SourceToggle
                value={roleMode}
                onChange={(mode) => {
                  setRoleMode(mode);
                  if (mode === "custom") {
                    setSelectedRoleId("");
                  }
                }}
              />
            </div>
            {roleMode === "netbox" ? (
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
            ) : (
              <input
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                placeholder="Custom role"
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            )}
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
              <input
                value={customManufacturer}
                onChange={(e) => {
                  setCustomManufacturer(e.target.value);
                  setManufacturerMode("custom");
                }}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Model</span>
              <input
                value={modelText}
                onChange={(e) => {
                  setModelText(e.target.value);
                  setDeviceTypeMode("custom");
                }}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mb-3">
            <label className="flex flex-col">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Manufacturer</span>
                <SourceToggle
                  value={manufacturerMode}
                  onChange={(mode) => {
                    setManufacturerMode(mode);
                    if (mode === "custom") {
                      setSelectedMfgId("");
                    }
                  }}
                />
              </div>
              {manufacturerMode === "netbox" ? (
                <select
                  value={selectedMfgId}
                  onChange={(e) => setSelectedMfgId(e.target.value ? Number(e.target.value) : "")}
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                >
                  <option value="">— any —</option>
                  {mfgs.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              ) : (
                <input
                  value={customManufacturer}
                  onChange={(e) => setCustomManufacturer(e.target.value)}
                  placeholder="Custom manufacturer"
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              )}
            </label>

            <label className="flex flex-col">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Device Type (model)</span>
                <SourceToggle
                  value={deviceTypeMode}
                  onChange={(mode) => {
                    setDeviceTypeMode(mode);
                    if (mode === "custom") {
                      setSelectedTypeId("");
                    }
                  }}
                />
              </div>
              {deviceTypeMode === "netbox" ? (
                <>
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
                </>
              ) : (
                <input
                  value={customDeviceType}
                  onChange={(e) => setCustomDeviceType(e.target.value)}
                  placeholder="Custom device type"
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              )}
              <label className="flex flex-col mt-2">
                <span className="text-xs text-slate-400">Model</span>
                <input
                  value={modelText}
                  onChange={(e) => setModelText(e.target.value)}
                  placeholder="Model (optional)"
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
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

        {/* Ports (NetBox) */}
        <div className="rounded-xl border border-slate-700 p-3 bg-slate-900/40 mt-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs text-slate-300 font-semibold">Port plan (NetBox)</div>
            <div className="text-[11px] text-slate-400">
              {selectedTypeId ? "Loaded from NetBox device type; editable and extendable." : "Select a NetBox device type to load templates."}
            </div>
          </div>

          {loadingPorts ? (
            <div className="text-slate-400 text-xs">Loading port templates…</div>
          ) : (
            <div className="space-y-3">
              {portRows.filter((p) => !p.direction).length > 0 && (
                <div className="rounded border border-slate-700 p-2 bg-slate-900/40">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-xs font-semibold text-slate-300">Unassigned</div>
                    <div className="text-[11px] text-slate-400">Set direction to place port into Inputs or Outputs.</div>
                  </div>
                  {portRows.filter((p) => !p.direction).map((p) => (
                    <PortRowEditor
                      key={p.id}
                      row={p}
                      ifaceChoices={ifaceChoices}
                      rearChoices={rearChoices}
                      choices={choices}
                      onChange={(patch) => updatePortRow(p.id, patch)}
                      onRemove={() => removePortRow(p.id)}
                    />
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-3">
                  <ColumnHeader title="Inputs" />
                  {(["interface", "rear_port", "front_port", "power_port"] as PortKind[]).map((kind) => (
                    <PortSection
                      key={`in-${kind}`}
                      kind={kind}
                      direction="IN"
                      rows={portRows.filter((r) => r.direction === "IN" && r.kind === kind)}
                      onAdd={() => addPortRow(kind, "IN")}
                      seed={getSeed(kind, "IN")}
                      onSeedChange={(patch) => updateSeed(kind, "IN", patch)}
                      typeOptions={typeOptionsForKind(kind)}
                      renderRow={(row) => (
                        <PortRowEditor
                          key={row.id}
                          row={row}
                          ifaceChoices={ifaceChoices}
                          rearChoices={rearChoices}
                          choices={choices}
                          onChange={(patch) => updatePortRow(row.id, patch)}
                          onRemove={() => removePortRow(row.id)}
                        />
                      )}
                    />
                  ))}
                </div>

                <div className="space-y-3">
                  <ColumnHeader title="Outputs" />
                  {(["interface", "rear_port", "front_port", "power_port"] as PortKind[]).map((kind) => (
                    <PortSection
                      key={`out-${kind}`}
                      kind={kind}
                      direction="OUT"
                      rows={portRows.filter((r) => r.direction === "OUT" && r.kind === kind)}
                      onAdd={() => addPortRow(kind, "OUT")}
                      seed={getSeed(kind, "OUT")}
                      onSeedChange={(patch) => updateSeed(kind, "OUT", patch)}
                      typeOptions={typeOptionsForKind(kind)}
                      renderRow={(row) => (
                        <PortRowEditor
                          key={row.id}
                          row={row}
                          ifaceChoices={ifaceChoices}
                          rearChoices={rearChoices}
                          choices={choices}
                          onChange={(patch) => updatePortRow(row.id, patch)}
                          onRemove={() => removePortRow(row.id)}
                        />
                      )}
                    />
                  ))}
                </div>
              </div>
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
