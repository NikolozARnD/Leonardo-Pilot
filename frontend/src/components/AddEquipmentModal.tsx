import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxDevicesBySite,
  fetchNetboxChoices,
  fetchNetboxDeviceTypeComponents,
  fetchNetboxRoleColors,
  type NetboxRole,
  type NetboxDeviceType,
  type NetboxManufacturer,
} from "../lib/api";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useStore } from "../store/useStore";

// Payload your App.tsx will receive
export type AddEquipmentPayload = {
  quantity: number;
  // Naming
  deviceIdOverride?: string;       // force the first device id (optional)

  deviceTypeId?: number;           // NetBox device type id
  manufacturerId?: number;         // NetBox manufacturer id
  deviceRoleId?: number;           // NetBox device role id
  deviceRoleName?: string;         // optional display name
  deviceRoleColor?: string;        // raw RRGGBB from NetBox, if present
  deviceRoleSlug?: string;
  locationId?: number;             // NetBox location id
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

type NBManufacturer = Pick<NetboxManufacturer, "id" | "name">;
type NBDeviceType = Pick<NetboxDeviceType, "id" | "model" | "manufacturer">;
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

type Choice = { value: string; label: string };

const kindLabel: Record<PortKind, string> = {
  interface: "Interfaces",
  rear_port: "Rear Ports",
  front_port: "Front Ports",
  power_port: "Power Ports",
};

const ColumnHeader = ({ title }: { title: string }) => (
  <div className="text-sm font-semibold text-slate-200">{title}</div>
);

type PortRowEditorProps = {
  row: PortRow;
  onChange: (patch: Partial<PortRow>) => void;
  onRemove: () => void;
  typeOptions: Choice[];
};

const PortRowEditor: React.FC<PortRowEditorProps> = ({ row, onChange, onRemove, typeOptions }) => {
  const typeControl = typeOptions.length ? (
    <select
      value={row.type || ""}
      onChange={(e) => onChange({ type: e.target.value })}
      className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs min-w-[160px]"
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
      className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs min-w-[160px]"
    />
  );

  return (
    <div className="grid grid-cols-[1.5fr,1.2fr,1fr,0.8fr,auto] items-center gap-3 text-xs bg-slate-800/50 border border-slate-700 rounded p-2">
      <input
        value={row.name}
        onChange={(e) => onChange({ name: e.target.value })}
        placeholder="Name"
        className="bg-slate-900 border border-slate-700 rounded px-2 py-1 flex-1 min-w-[220px]"
      />
      {typeControl}
      <select
        value={row.direction || ""}
        onChange={(e) => onChange({ direction: (e.target.value || null) as any })}
        className="bg-slate-800 border border-slate-700 rounded px-2 py-1 min-w-[110px]"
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

type PortSectionProps = {
  kind: PortKind;
  direction: "IN" | "OUT";
  rows: PortRow[];
  onAdd: () => void;
  seed: { base: string; qty: number; type?: string };
  onSeedChange: (patch: Partial<{ base: string; qty: number; type?: string }>) => void;
  typeOptions: Choice[];
  renderRow: (row: PortRow) => React.ReactNode;
};

const PortSection: React.FC<PortSectionProps> = ({
  kind,
  direction,
  rows,
  onAdd,
  seed,
  onSeedChange,
  typeOptions,
  renderRow,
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

export default function AddEquipmentModal({ open, onClose, onSubmit }: Props) {
  const netboxActivated = useStore((s) => s.ui.netboxActivated);
  const [tab, setTab] = useState<"manual" | "library">("manual");

  // Common (both tabs)
  const [quantity, setQuantity] = useState(1);
  const [deviceIdOverride, setDeviceIdOverride] = useState("");

  const [color, setColor] = useState("#334155");

  const [w, setW] = useState(160);
  const [h, setH] = useState(80);

  // Manual fields
  const [manualSite, setManualSite] = useState("SITE-LOCAL");
  const [manualType, setManualType] = useState("Device");
  const [customManufacturer, setCustomManufacturer] = useState("");
  const [modelText, setModelText] = useState("");
  const [customRole, setCustomRole] = useState("");

  const [portRows, setPortRows] = useState<PortRow[]>([]);
  const [portSeeds, setPortSeeds] = useState<Record<string, { base: string; qty: number; type?: string }>>({});
  const [loadingPorts, setLoadingPorts] = useState(false);

  const {
    sites,
    manufacturers,
    deviceTypes,
    roles,
    locations,
    locationsLoadedForSiteSlug,
    refreshSites,
    refreshLocations,
    refreshManufacturers,
    refreshDeviceTypes,
    refreshRoles,
  } = useNetboxRegistry();

  const [selectedSite, setSelectedSite] = useState<string>("");
  const [selectedLocationId, setSelectedLocationId] = useState<number | "">("");
  const [selectedMfgId, setSelectedMfgId] = useState<number | "">("");
  const [selectedTypeId, setSelectedTypeId] = useState<number | "">("");
  const [selectedRoleId, setSelectedRoleId] = useState<number | "">("");
  const [roleColors, setRoleColors] = useState<string[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);

  const [choices, setChoices] = useState<any>(null);

  const filteredLocations = useMemo(() => {
    const normalizedSite = (selectedSite || "").trim().toLowerCase();
    if (!normalizedSite) return locations;
    const scoped = locations.filter((loc) => {
      const slug = (loc.site?.slug || "").toString().toLowerCase();
      const id = loc.site_id != null ? String(loc.site_id) : (loc.site as any)?.id;
      const name = (loc.site?.name || "").toString().toLowerCase();
      return slug === normalizedSite || String(id || "").toLowerCase() === normalizedSite || name === normalizedSite;
    });
    return scoped.length ? scoped : locations;
  }, [locations, selectedSite]);

  const ifaceChoices: Choice[] =
    choices?.interface_types?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    choices?.interfaces?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    [];

  const rearChoices: Choice[] =
    choices?.rear_port_types?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    choices?.rear_ports?.map((x: any) => ({ value: x.value || String(x).toLowerCase(), label: x.label || x.value || String(x) })) ||
    [
      // Fallback to common NetBox rear port types
      { value: "8p8c", label: "8P8C (RJ45)" },
      { value: "bnc", label: "BNC" },
      { value: "lc", label: "LC" },
      { value: "fc", label: "FC" },
      { value: "sc", label: "SC" },
      { value: "st", label: "ST" },
      { value: "mpo", label: "MPO" },
      { value: "110-punch", label: "110 Punch" },
      { value: "other", label: "Other" },
    ];

  // “Available at site” filter
  const [filterToSiteTypes, setFilterToSiteTypes] = useState(true);
  const [siteTypeIds, setSiteTypeIds] = useState<Set<number>>(new Set());

  const dedupedDeviceTypes = useMemo(() => {
    const seen = new Set<string>();
    return (deviceTypes || []).filter((dt) => {
      const key = dt.id != null ? String(dt.id) : `${dt.model || ""}:${dt.slug || ""}`;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [deviceTypes]);

  // Load base catalogs when modal opens
  useEffect(() => {
    if (!open) return;
    setTab("manual");
    setSelectedRoleId("");
    setSelectedLocationId("");
    setPortRows([]);
    setCustomManufacturer("");
    setModelText("");
    setCustomRole("");
    // Only fetch NetBox registry data if NetBox is activated
    if (netboxActivated) {
      if (!sites.length) void refreshSites();
      if (!manufacturers.length) void refreshManufacturers();
      if (!dedupedDeviceTypes.length) void refreshDeviceTypes();
      if (!roles.length) void refreshRoles();
      // Choices (interfaces/rear ports etc.)
      fetchNetboxChoices().then(setChoices).catch(() => setChoices(null));
      fetchNetboxRoleColors().then(setRoleColors).catch(() => setRoleColors([]));
    }
  }, [
    dedupedDeviceTypes.length,
    manufacturers.length,
    open,
    refreshDeviceTypes,
    refreshManufacturers,
    refreshRoles,
    refreshSites,
    roles.length,
    sites.length,
  ]);

  useEffect(() => {
    if (!open) return;
    if (!selectedSite && sites.length) {
      const first = sites[0];
      setSelectedSite(first.slug || first.name || "");
    }
  }, [open, selectedSite, sites]);

  useEffect(() => {
    if (!open) return;
    if (!selectedSite) {
      setSelectedLocationId("");
      setLoadingLocations(false);
      return;
    }

    setLoadingLocations(true);
    const siteKey = selectedSite;
    const currentLocationId = selectedLocationId;
    const normalizedLoadedKey = (locationsLoadedForSiteSlug || "").toLowerCase();
    const normalizedSiteKey = siteKey.toLowerCase();
    const shouldUseCache =
      normalizedLoadedKey === normalizedSiteKey ||
      (locationsLoadedForSiteSlug && normalizedLoadedKey === normalizedSiteKey.split(":")[0]);

    (shouldUseCache ? Promise.resolve(locations) : refreshLocations(siteKey))
      .then((rows) => {
        if (siteKey !== selectedSite) return;
        const safeRows = rows || [];
        const matching = safeRows.find((l) => l.id === currentLocationId)?.id;
        const nextId = matching || safeRows?.[0]?.id || "";
        setSelectedLocationId(nextId as number | "");
      })
      .catch(() => {
        if (siteKey !== selectedSite) return;
        setSelectedLocationId("");
      })
      .finally(() => {
        if (siteKey === selectedSite) setLoadingLocations(false);
      });
  }, [
    locations,
    locationsLoadedForSiteSlug,
    open,
    refreshLocations,
    selectedSite,
  ]);

  useEffect(() => {
    if (!open) return;
    if (!filteredLocations.length) {
      setSelectedLocationId("");
      return;
    }
    if (selectedLocationId && filteredLocations.some((l) => l.id === selectedLocationId)) return;
    setSelectedLocationId(filteredLocations[0].id as number);
  }, [filteredLocations, open, selectedLocationId]);

  // When site changes, discover which device types are already present at that site (NetBox only)
  useEffect(() => {
    if (!open || !selectedSite || !netboxActivated) {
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
  }, [open, selectedSite, netboxActivated]);

  const filteredDeviceTypes = useMemo(() => {
    const mfgId = selectedMfgId ? Number(selectedMfgId) : null;
    return dedupedDeviceTypes.filter((dt) => {
      if (!mfgId) return true;
      const manufacturerId = typeof dt.manufacturer === "number"
        ? dt.manufacturer
        : (dt.manufacturer as any)?.id;
      return manufacturerId == null || manufacturerId === mfgId;
    });
  }, [dedupedDeviceTypes, selectedMfgId]);

  useEffect(() => {
    if (!open) return;
    if (filteredDeviceTypes.length === 0) {
      setSelectedTypeId("");
      return;
    }
    const exists = selectedTypeId && filteredDeviceTypes.some((dt) => dt.id === selectedTypeId);
    if (!selectedTypeId || !exists) {
      setSelectedTypeId(filteredDeviceTypes[0].id);
    }
  }, [filteredDeviceTypes, open, selectedTypeId]);

  useEffect(() => {
    if (!open) return;
    if (!selectedRoleId && roles.length) {
      setSelectedRoleId(roles[0].id || "");
    }
  }, [open, roles, selectedRoleId]);

  useEffect(() => {
    if (!open) return;
    if (!selectedTypeId) {
      setPortRows([]);
      setLoadingPorts(false);
      return;
    }

    if (!netboxActivated) {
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
              rearPortPosition: item.rear_port_position ?? item.rear_port?.position ?? undefined,
              positions: item.positions ?? (kind === "rear_port" ? 1 : undefined),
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

  // Derived “library” submission values
  const libManufacturer = useMemo(() => {
    if (!selectedMfgId) return undefined;
    const row = manufacturers.find((m) => m.id === selectedMfgId);
    return row?.name;
  }, [manufacturers, selectedMfgId]);

  const libModel = useMemo(() => {
    if (!selectedTypeId) return undefined;
    const row = filteredDeviceTypes.find((t) => t.id === selectedTypeId);
    return row?.model;
  }, [filteredDeviceTypes, selectedTypeId]);

  useEffect(() => {
    if (!open) return;
    if (tab === "library" && libModel && !modelText) {
      setModelText(libModel);
    }
  }, [tab, libModel, modelText, open]);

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
    if (tab === "library" && (!selectedSite || !selectedTypeId)) return false;
    return true;
  }, [quantity, manualType, libType, tab, selectedSite, selectedTypeId]);

  function submit() {
    if (!canSubmit) return;

    const isLibrary = tab === "library";
    const site = isLibrary ? selectedSite : manualSite;
    const type = isLibrary ? libType : manualType;
    const manufacturer = isLibrary ? libManufacturer : customManufacturer;
    const model = modelText || (isLibrary ? libModel : undefined);
    const deviceTypeIdValue = isLibrary && selectedTypeId ? Number(selectedTypeId) : undefined;
    const manufacturerIdValue = isLibrary && selectedMfgId ? Number(selectedMfgId) : undefined;
    const locationIdValue = isLibrary && selectedLocationId ? Number(selectedLocationId) : undefined;
    const customRoleValue = customRole.trim();
    const roleSource: "netbox" | "custom" = isLibrary ? "netbox" : "custom";
    const manufacturerSource: "netbox" | "custom" = isLibrary ? "netbox" : "custom";
    const deviceTypeSource: "netbox" | "custom" = isLibrary ? "netbox" : "custom";
    const deviceRoleSlug = selectedRole?.slug || selectedRole?.name;
    const netboxManufacturerName = libManufacturer;
    const netboxDeviceTypeModel = libModel;

    const normalizedPorts = (portRows || [])
      .filter((p) => (p.name || "").trim())
      .map((p) => ({
        ...p,
        name: p.name.trim(),
        direction: (p.direction || "IN") as "IN" | "OUT", // default to IN when unassigned
        positions: p.kind === "rear_port" ? p.positions ?? 1 : p.positions,
      }));

    const roleColorRaw = roleSource === "netbox"
      ? selectedRole?.color?.replace(/^#/, "")
      : color.replace(/^#/, "");
    const roleColor = roleColorRaw && /^[0-9a-fA-F]{6}$/.test(roleColorRaw) ? roleColorRaw : undefined;

    onSubmit({
      quantity,
      deviceIdOverride: deviceIdOverride || undefined,
      deviceTypeId: deviceTypeIdValue,
      manufacturerId: manufacturerIdValue,
      deviceRoleId: roleSource === "netbox" && selectedRoleId ? Number(selectedRoleId) : undefined,
      deviceRoleName: roleSource === "netbox" ? selectedRole?.name || undefined : customRoleValue || undefined,
      deviceRoleSlug: roleSource === "netbox" ? deviceRoleSlug : undefined,
      deviceRoleColor: roleColor,
      locationId: locationIdValue,
      roleSource,
      customRole: roleSource === "custom" ? customRoleValue || undefined : undefined,
      manufacturerSource,
      customManufacturer: manufacturerSource === "custom" ? customManufacturer || undefined : undefined,
      deviceTypeSource,
      customDeviceType: deviceTypeSource === "custom" ? modelText || undefined : undefined,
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
    const base = filteredDeviceTypes;
    if (!filterToSiteTypes || siteTypeIds.size === 0) return base;
    return base.filter((t) => siteTypeIds.has(t.id));
  }, [filteredDeviceTypes, filterToSiteTypes, siteTypeIds]);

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
  const existingNameSet = useMemo(() => {
    const set = new Set<string>();
    (portRows || []).forEach((p) => set.add((p.name || "").trim().toLowerCase()));
    return set;
  }, [portRows]);

  const generateNames = (base: string, qty: number) => {
    const trimmed = base.trim();
    const match = trimmed.match(/^(.*?)(\d+)\s*$/);
    const prefix = (match ? (match[1] || "").trim() : trimmed) || trimmed || "PORT";
    const start = match ? parseInt(match[2], 10) : 1;
    const names: string[] = [];
    const count = Math.max(1, qty || 1);
    let nextNumber = Math.max(1, start);
    const normalizedExisting = new Set(existingNameSet);
    let triedPlain = false;

    while (names.length < count) {
      let candidate: string;
      if (count === 1 && !match && !triedPlain) {
        candidate = prefix;
        triedPlain = true;
        // do not bump number for the plain attempt
      } else {
        candidate = `${prefix} ${nextNumber}`.trim();
        nextNumber += 1;
      }
      const key = candidate.trim().toLowerCase();
      if (normalizedExisting.has(key)) continue;
      names.push(candidate);
      normalizedExisting.add(key);
    }

    if (names.length === 0) {
      let fallback = `${prefix} 1`.trim();
      let k = 2;
      while (normalizedExisting.has(fallback.toLowerCase())) {
        fallback = `${prefix} ${k++}`.trim();
      }
      names.push(fallback);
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
        source: "leonardo" as const,
        positions: kind === "rear_port" ? 1 : undefined,
      })),
    ]);
  };

  const typeOptionsForKind = (kind: PortKind) => {
    if (kind === "interface") return ifaceChoices;
    if (kind === "rear_port") return rearChoices;
    if (kind === "front_port") return choices?.front_port_types || [];
    return choices?.power_port_types || [];
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-start justify-center z-50">
      <div className="mt-10 w-[1500px] max-w-[95vw] max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-800 p-4 shadow-lg">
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

        {/* Identity rows */}
        <div className="space-y-3 mb-3">
          <div className={`grid gap-3 ${tab === "library" ? "grid-cols-4" : "grid-cols-3"}`}>
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Device ID (first) – optional</span>
              <input
                value={deviceIdOverride}
                onChange={(e) => setDeviceIdOverride(e.target.value)}
                placeholder="DEV.001 (optional)"
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>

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

            {tab === "library" ? (
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Location</span>
                <select
                  value={selectedLocationId === "" ? "" : String(selectedLocationId)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedLocationId(val ? Number(val) : "");
                  }}
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  disabled={!selectedSite}
                >
                  {!selectedSite ? (
                    <option value="">Select a site first</option>
                  ) : loadingLocations ? (
                    <option value="">Loading locations…</option>
                  ) : filteredLocations.length === 0 ? (
                    <option value="">(no locations)</option>
                  ) : (
                    <option value="">— none —</option>
                  )}
                  {filteredLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} {loc.slug ? `(${loc.slug})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Role</span>
              {tab === "manual" ? (
                <>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      value={customRole}
                      onChange={(e) => setCustomRole(e.target.value)}
                      placeholder="e.g. camera"
                      className="flex-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="h-9 w-14 bg-slate-800 border border-slate-700 rounded"
                    />
                  </div>
                  {roleColors.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {roleColors.map((c) => {
                        const hex = `#${(c || "").replace(/^#/, "")}`;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setColor(hex)}
                            className="h-5 w-5 rounded border border-slate-600"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          >
                            <span className="sr-only">{hex}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <select
                    value={selectedRoleId === "" ? "" : String(selectedRoleId)}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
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
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                    <span>Color</span>
                    <span
                      className="inline-block h-5 w-5 rounded border border-slate-500"
                      style={{ backgroundColor: normalizeRoleColor(selectedRole?.color) || color }}
                    />
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="h-8 w-14 bg-slate-800 border border-slate-700 rounded"
                    />
                  </div>
                </>
              )}
            </label>
          </div>

          {tab === "manual" ? (
            <div className="grid grid-cols-3 gap-3">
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
                  }}
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Manufacturer</span>
                <select
                  value={selectedMfgId}
                  onChange={(e) => setSelectedMfgId(e.target.value ? Number(e.target.value) : "")}
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                >
                  <option value="">— any —</option>
                  {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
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
                  <option value="">— select type —</option>
                  {filteredTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.manufacturer && typeof t.manufacturer !== "number" ? `${t.manufacturer?.name} — ` : ""}
                      {t.model} (id {t.id})
                      {siteTypeIds.has(t.id) ? " — at site" : ""}
                    </option>
                  ))}
                </select>

                <label className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={filterToSiteTypes}
                    onChange={(e) => setFilterToSiteTypes(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800"
                  />
                  <span>
                    Only show device types already present at this site ({selectedSite || ""})
                  </span>
                </label>
              </label>

              <label className="flex flex-col">
                <span className="text-xs text-slate-400">Model</span>
                <input
                  value={libModel || ""}
                  readOnly
                  className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-400"
                />
              </label>
            </div>
          )}
        </div>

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
                      typeOptions={typeOptionsForKind(p.kind)}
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
                          typeOptions={typeOptionsForKind(kind)}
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
                          typeOptions={typeOptionsForKind(kind)}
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
