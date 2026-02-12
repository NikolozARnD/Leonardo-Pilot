import React, { useEffect, useMemo, useState } from "react";
import { fetchNetboxChoices, type NetboxDeviceType, type NetboxRole, type NetboxSite, createNetboxDevice } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import SearchableSelect from "../SearchableSelect";

type PortKind = "interface" | "rear_port" | "front_port" | "power_port";

const kindLabel: Record<PortKind, string> = {
  interface: "Interfaces",
  rear_port: "Rear Ports",
  front_port: "Front Ports",
  power_port: "Power Ports",
};

type PortPlanRow = {
  id: string;
  name: string;
  type?: string;
  direction: "IN" | "OUT" | null;
  kind: PortKind;
};

type LicenseRow = {
  id: string;
  product_code: string;
  model: string;
  license_name: string;
};

type Choice = { value: string; label: string };

type Props = {
  open: boolean;
  onClose: () => void;
  projectId: string | null;
  onProjectRefresh: () => void;
};

type PortPlanRowEditorProps = {
  row: PortPlanRow;
  onChange: (patch: Partial<PortPlanRow>) => void;
  onRemove: () => void;
  typeOptions: Choice[];
};

const PortPlanRowEditor: React.FC<PortPlanRowEditorProps> = ({ row, onChange, onRemove, typeOptions }) => {
  const typeControl = typeOptions.length ? (
    <select
      value={row.type || ""}
      onChange={(e) => onChange({ type: e.target.value })}
      className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs min-w-[140px]"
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
      className="bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs min-w-[140px]"
    />
  );

  return (
    <div className="grid grid-cols-[1.5fr,1.2fr,1fr,auto] items-center gap-3 text-xs bg-slate-800/50 border border-slate-700 rounded p-2">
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
  rows: PortPlanRow[];
  onAdd: () => void;
  seed: { base: string; qty: number; type?: string };
  onSeedChange: (patch: Partial<{ base: string; qty: number; type?: string }>) => void;
  typeOptions: Choice[];
  renderRow: (row: PortPlanRow) => React.ReactNode;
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

const ColumnHeader = ({ title }: { title: string }) => (
  <div className="text-sm font-semibold text-slate-200">{title}</div>
);

export default function CreateDeviceModal({ open, onClose, projectId, onProjectRefresh }: Props) {
  const { sites, roles, deviceTypes } = useNetboxRegistry();
  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState("");
  const [deviceTypeId, setDeviceTypeId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [choices, setChoices] = useState<any | null>(null);

  const [portRows, setPortRows] = useState<PortPlanRow[]>([]);
  const [portSeeds, setPortSeeds] = useState<Record<string, { base: string; qty: number; type?: string }>>({});
  const [licenseRows, setLicenseRows] = useState<LicenseRow[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName("");
    setSiteId("");
    setDeviceTypeId("");
    setRoleId("");
    setPortRows([]);
    setPortSeeds({});
    setLicenseRows([]);
    fetchNetboxChoices().then(setChoices).catch(() => setChoices(null));
  }, [open]);

  const selectedDeviceType = useMemo(
    () => (deviceTypeId ? deviceTypes.find((t) => t.id === Number(deviceTypeId)) : undefined),
    [deviceTypeId, deviceTypes]
  );

  const selectedRole = useMemo(
    () => (roleId ? roles.find((r) => r.id === Number(roleId)) : undefined),
    [roleId, roles]
  );

  const manufacturerName = selectedDeviceType?.manufacturer?.name || "";
  const roleColor = (selectedRole?.color || "").trim();
  const roleHex = roleColor ? `#${roleColor.replace(/^#/, "")}` : "";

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

  const updatePortRow = (id: string, patch: Partial<PortPlanRow>) => {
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
    if (!seed.base.trim()) return;
    const names = generateNames(seed.base, seed.qty);
    setPortRows((prev) => [
      ...prev,
      ...names.map((name) => ({
        id: mkRowId(),
        name,
        type: seed.type || "",
        direction,
        kind,
      })),
    ]);
  };

  const typeOptionsForKind = (kind: PortKind) => {
    if (kind === "interface") return choices?.interface_types || [];
    if (kind === "rear_port") return choices?.rear_port_types || [];
    if (kind === "front_port") return choices?.front_port_types || [];
    return choices?.power_port_types || [];
  };

  const submitDisabled =
    saving ||
    !projectId ||
    !name.trim() ||
    !siteId ||
    !deviceTypeId ||
    !roleId;

  const handleSubmit = async () => {
    if (!projectId) {
      setError("No project selected.");
      return;
    }
    if (!name.trim()) {
      setError("Device name is required.");
      return;
    }
    if (!siteId || !deviceTypeId || !roleId) {
      setError("Site, Device Type, and Role are required.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const planForKind = (kind: PortKind) =>
        portRows
          .filter((row) => row.kind === kind && row.name.trim())
          .map((row) => ({
            name: row.name.trim(),
            type: row.type,
            direction: row.direction || undefined,
          }));
      await createNetboxDevice({
        project_id: projectId,
        name: name.trim(),
        site_id: Number(siteId),
        device_type_id: Number(deviceTypeId),
        device_role_id: Number(roleId),
        ports_plan: {
          interfaces: planForKind("interface"),
          rear_ports: planForKind("rear_port"),
          front_ports: planForKind("front_port"),
          power_ports: planForKind("power_port"),
        },
        licenses_plan: licenseRows
          .filter((r) => r.license_name.trim())
          .map((r) => ({
            product_code: r.product_code.trim() || undefined,
            model: r.model.trim() || undefined,
            license_name: r.license_name.trim(),
          })),
      });
      onProjectRefresh();
      onClose();
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to create device.");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-start justify-center z-50">
      <div className="mt-10 w-[1500px] max-w-[95vw] max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-800 p-4 shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-slate-200 font-semibold">Create NetBox Device</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        <div className="space-y-3 mb-4">
          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Device name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="CTRL.SW.01"
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                required
              />
            </label>

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Site</span>
              <select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="">Select site...</option>
                {(sites as NetboxSite[]).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Device Type</span>
              <SearchableSelect
                className="mt-1"
                options={(deviceTypes as NetboxDeviceType[]).map((t) => ({
                  label: t.manufacturer?.name ? `${t.manufacturer.name} ${t.model}` : t.model,
                  value: t.id,
                }))}
                value={deviceTypeId}
                onChange={(val) => setDeviceTypeId(String(val))}
                placeholder="Select device type..."
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Manufacturer</span>
              <input
                value={manufacturerName}
                readOnly
                className="mt-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300"
              />
            </label>

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Role</span>
              <select
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="">Select role...</option>
                {(roles as NetboxRole[]).map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col">
              <span className="text-xs text-slate-400">Role color</span>
              <div className="mt-1 flex items-center gap-2 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300">
                <span
                  aria-hidden
                  className="inline-block h-4 w-4 rounded-sm border border-slate-600"
                  style={{ backgroundColor: roleHex || "transparent" }}
                />
                <span className="text-xs">{roleColor || "—"}</span>
              </div>
            </label>
          </div>
        </div>

        <div className="border-t border-slate-700 pt-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs text-slate-300 font-semibold">Port plan (NetBox)</div>
          </div>
          <div className="space-y-3">
            {portRows.filter((p) => !p.direction).length > 0 && (
              <div className="rounded border border-slate-700 p-2 bg-slate-900/40">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs font-semibold text-slate-300">Unassigned</div>
                  <div className="text-[11px] text-slate-400">Set direction to place port into Inputs or Outputs.</div>
                </div>
                {portRows.filter((p) => !p.direction).map((p) => (
                  <PortPlanRowEditor
                    key={p.id}
                    row={p}
                    onChange={(patch) => updatePortRow(p.id, patch)}
                    onRemove={() => removePortRow(p.id)}
                    typeOptions={typeOptionsForKind(p.kind)}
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
                      <PortPlanRowEditor
                        key={row.id}
                        row={row}
                        onChange={(patch) => updatePortRow(row.id, patch)}
                        onRemove={() => removePortRow(row.id)}
                        typeOptions={typeOptionsForKind(kind)}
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
                      <PortPlanRowEditor
                        key={row.id}
                        row={row}
                        onChange={(patch) => updatePortRow(row.id, patch)}
                        onRemove={() => removePortRow(row.id)}
                        typeOptions={typeOptionsForKind(kind)}
                      />
                    )}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── Licenses ── */}
        <div className="border-t border-slate-700 pt-3 mt-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs text-slate-300 font-semibold">Licenses</div>
            <button
              type="button"
              onClick={() =>
                setLicenseRows((prev) => [
                  ...prev,
                  { id: mkRowId(), product_code: "", model: "", license_name: "" },
                ])
              }
              className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-[11px]"
            >
              + Add License
            </button>
          </div>
          {licenseRows.length === 0 ? (
            <div className="text-[12px] text-slate-500">No licenses added.</div>
          ) : (
            <div className="space-y-2">
              {licenseRows.map((lic) => (
                <div
                  key={lic.id}
                  className="grid grid-cols-[1fr,1fr,1.5fr,auto] items-center gap-3 text-xs bg-slate-800/50 border border-slate-700 rounded p-2"
                >
                  <input
                    value={lic.product_code}
                    onChange={(e) =>
                      setLicenseRows((prev) =>
                        prev.map((r) => (r.id === lic.id ? { ...r, product_code: e.target.value } : r))
                      )
                    }
                    placeholder="Product code"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1"
                  />
                  <input
                    value={lic.model}
                    onChange={(e) =>
                      setLicenseRows((prev) =>
                        prev.map((r) => (r.id === lic.id ? { ...r, model: e.target.value } : r))
                      )
                    }
                    placeholder="Model"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1"
                  />
                  <input
                    value={lic.license_name}
                    onChange={(e) =>
                      setLicenseRows((prev) =>
                        prev.map((r) => (r.id === lic.id ? { ...r, license_name: e.target.value } : r))
                      )
                    }
                    placeholder="License name"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1"
                  />
                  <button
                    type="button"
                    onClick={() => setLicenseRows((prev) => prev.filter((r) => r.id !== lic.id))}
                    className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600"
                    title="Remove"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {error ? (
          <div className="mt-3 text-xs text-red-400">{error}</div>
        ) : null}

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600"
            disabled={saving}
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            className="px-3 py-2 rounded bg-green-600 hover:bg-green-700 disabled:opacity-50"
            disabled={submitDisabled}
          >
            {saving ? "Creating..." : "Create Device"}
          </button>
        </div>
      </div>
    </div>
  );
}
