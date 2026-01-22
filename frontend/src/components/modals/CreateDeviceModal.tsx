import React, { useEffect, useMemo, useState } from "react";
import { fetchNetboxChoices, type NetboxDeviceType, type NetboxRole, type NetboxSite, createNetboxDevice } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

const kindLabel = {
  interfaces: "Interfaces",
  rear_ports: "Rear Ports",
  front_ports: "Front Ports",
  power_ports: "Power Ports",
};

type PortKind = keyof typeof kindLabel;

type PortPlanRow = {
  id: string;
  namePrefix: string;
  count: number;
  type?: string;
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
    <div className="grid grid-cols-[1.4fr,0.6fr,0.8fr,auto] items-center gap-3 text-xs bg-slate-800/50 border border-slate-700 rounded p-2">
      <input
        value={row.namePrefix}
        onChange={(e) => onChange({ namePrefix: e.target.value })}
        placeholder="Prefix"
        className="bg-slate-900 border border-slate-700 rounded px-2 py-1 flex-1 min-w-[180px]"
      />
      <input
        type="number"
        min={1}
        value={row.count}
        onChange={(e) => onChange({ count: Math.max(1, Number(e.target.value) || 1) })}
        className="bg-slate-800 border border-slate-700 rounded px-2 py-1 w-20"
      />
      {typeControl}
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
  rows: PortPlanRow[];
  onAdd: () => void;
  seed: { base: string; qty: number; type?: string };
  onSeedChange: (patch: Partial<{ base: string; qty: number; type?: string }>) => void;
  typeOptions: Choice[];
  renderRow: (row: PortPlanRow) => React.ReactNode;
};

const PortSection: React.FC<PortSectionProps> = ({
  kind,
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
          placeholder="Prefix"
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
      <div className="text-[12px] text-slate-500">No {kindLabel[kind].toLowerCase()}.</div>
    ) : (
      <div className="space-y-2">{rows.map(renderRow)}</div>
    )}
  </div>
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

  const [portRows, setPortRows] = useState<Record<PortKind, PortPlanRow[]>>({
    interfaces: [],
    rear_ports: [],
    front_ports: [],
    power_ports: [],
  });
  const [portSeeds, setPortSeeds] = useState<Record<string, { base: string; qty: number; type?: string }>>({});

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName("");
    setSiteId("");
    setDeviceTypeId("");
    setRoleId("");
    setPortRows({ interfaces: [], rear_ports: [], front_ports: [], power_ports: [] });
    setPortSeeds({});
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

  const seedKey = (kind: PortKind) => `${kind}-seed`;
  const defaultBaseFor = (kind: PortKind) => {
    if (kind === "interfaces") return "IFACE";
    if (kind === "rear_ports") return "REAR";
    if (kind === "front_ports") return "FRONT";
    return "PWR";
  };
  const getSeed = (kind: PortKind) =>
    portSeeds[seedKey(kind)] || { base: defaultBaseFor(kind), qty: 1, type: "" };
  const updateSeed = (kind: PortKind, patch: Partial<{ base: string; qty: number; type?: string }>) => {
    const key = seedKey(kind);
    const existing = getSeed(kind);
    setPortSeeds((prev) => ({ ...prev, [key]: { ...existing, ...patch } }));
  };

  const updatePortRow = (kind: PortKind, id: string, patch: Partial<PortPlanRow>) => {
    setPortRows((prev) => ({
      ...prev,
      [kind]: prev[kind].map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
  };

  const removePortRow = (kind: PortKind, id: string) => {
    setPortRows((prev) => ({ ...prev, [kind]: prev[kind].filter((row) => row.id !== id) }));
  };

  const addPortRow = (kind: PortKind) => {
    const seed = getSeed(kind);
    if (!seed.base.trim()) return;
    setPortRows((prev) => ({
      ...prev,
      [kind]: [
        ...prev[kind],
        { id: mkRowId(), namePrefix: seed.base.trim(), count: seed.qty, type: seed.type },
      ],
    }));
  };

  const typeOptionsForKind = (kind: PortKind) => {
    if (kind === "interfaces") return choices?.interface_types || [];
    if (kind === "rear_ports") return choices?.rear_port_types || [];
    if (kind === "front_ports") return choices?.front_port_types || [];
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
      await createNetboxDevice({
        project_id: projectId,
        name: name.trim(),
        site_id: Number(siteId),
        device_type_id: Number(deviceTypeId),
        device_role_id: Number(roleId),
        ports_plan: {
          interfaces: portRows.interfaces.map(({ namePrefix, count, type }) => ({ namePrefix, count, type })),
          rear_ports: portRows.rear_ports.map(({ namePrefix, count, type }) => ({ namePrefix, count, type })),
          front_ports: portRows.front_ports.map(({ namePrefix, count, type }) => ({ namePrefix, count, type })),
          power_ports: portRows.power_ports.map(({ namePrefix, count, type }) => ({ namePrefix, count, type })),
        },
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
              <select
                value={deviceTypeId}
                onChange={(e) => setDeviceTypeId(e.target.value)}
                className="mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="">Select device type...</option>
                {(deviceTypes as NetboxDeviceType[]).map((t) => (
                  <option key={t.id} value={t.id}>{t.model}</option>
                ))}
              </select>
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
          <div className="grid grid-cols-1 gap-3">
            {(["interfaces", "rear_ports", "front_ports", "power_ports"] as PortKind[]).map((kind) => (
              <PortSection
                key={`section-${kind}`}
                kind={kind}
                rows={portRows[kind]}
                onAdd={() => addPortRow(kind)}
                seed={getSeed(kind)}
                onSeedChange={(patch) => updateSeed(kind, patch)}
                typeOptions={typeOptionsForKind(kind)}
                renderRow={(row) => (
                  <PortPlanRowEditor
                    key={row.id}
                    row={row}
                    onChange={(patch) => updatePortRow(kind, row.id, patch)}
                    onRemove={() => removePortRow(kind, row.id)}
                    typeOptions={typeOptionsForKind(kind)}
                  />
                )}
              />
            ))}
          </div>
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
