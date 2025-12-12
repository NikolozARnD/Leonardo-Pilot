import React, { useEffect, useMemo, useState } from "react";
import {
  ensureNetboxDeviceType,
  ensureNetboxManufacturer,
  fetchNetboxDeviceTypes,
  fetchNetboxManufacturers,
  type NetboxDeviceType,
  type NetboxManufacturer,
} from "../../lib/api";
import {
  DeviceTypeExtras,
  deviceTypeKey,
  loadDeviceTypeExtrasMap,
  mergeExtras,
  upsertDeviceTypeExtras,
} from "../../lib/deviceTypeRegistry";
import DeviceTypeBaysModal from "./DeviceTypeBaysModal";

type Props = {
  open: boolean;
  onClose: () => void;
  onRefreshTypes?: (list: Array<NetboxDeviceType & DeviceTypeExtras>) => void;
};

export default function DeviceTypeManagerModal({ open, onClose, onRefreshTypes }: Props) {
  const [mfgs, setMfgs] = useState<NetboxManufacturer[]>([]);
  const [types, setTypes] = useState<Array<NetboxDeviceType & DeviceTypeExtras>>([]);
  const [search, setSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>("");

  const [form, setForm] = useState<Partial<NetboxDeviceType & DeviceTypeExtras>>({});
  const [baysOpen, setBaysOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const [mf, tp] = await Promise.all([
          fetchNetboxManufacturers(500),
          fetchNetboxDeviceTypes({}),
        ]);
        const extras = loadDeviceTypeExtrasMap();
        const merged = mergeExtras(tp || [], extras);
        setMfgs(mf || []);
        setTypes(merged);
        if (merged.length) setSelectedKey(deviceTypeKey(merged[0]) || "");
        onRefreshTypes?.(merged);
      } catch (e) {
        console.error(e);
        setMfgs([]);
        setTypes([]);
      }
    })();
  }, [open, onRefreshTypes]);

  useEffect(() => {
    if (!selectedKey) return;
    const hit = types.find((t) => deviceTypeKey(t) === selectedKey);
    if (hit) setForm({ ...hit });
  }, [selectedKey, types]);

  const filteredTypes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return types;
    return types.filter((t) =>
      `${t.model || ""} ${t.slug || ""} ${t.manufacturer?.name || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [search, types]);

  const selected = types.find((t) => deviceTypeKey(t) === selectedKey) || null;

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 grid place-items-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-[960px] max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div>
            <h3 className="m-0">Device Type Manager</h3>
            <div className="text-xs text-slate-400">Create / edit device types and bay templates.</div>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        <div className="grid grid-cols-3 gap-0 h-[72vh]">
          <div className="col-span-1 border-r border-slate-800 flex flex-col">
            <div className="p-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search device types"
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
              />
              <button
                className="mt-2 w-full bg-slate-700 hover:bg-slate-600 text-sm py-1 rounded"
                onClick={() => {
                  setForm({ model: "", slug: "", manufacturer: undefined, deviceTypeRole: "neither", uHeight: 1 });
                  setSelectedKey("__new");
                }}
              >
                + New Device Type
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {filteredTypes.map((t) => {
                const key = deviceTypeKey(t);
                const active = key === selectedKey;
                return (
                  <button
                    key={key || t.model}
                    onClick={() => setSelectedKey(key || "")}
                    className={`w-full text-left px-3 py-2 border-b border-slate-800 ${active ? "bg-slate-800" : "hover:bg-slate-850"}`}
                  >
                    <div className="text-sm text-slate-100">{t.model}</div>
                    <div className="text-[11px] text-slate-400">{t.manufacturer?.name || "—"}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="col-span-2 p-4 overflow-y-auto">
            {!selected && selectedKey !== "__new" ? (
              <div className="text-slate-400 text-sm">Select a device type to view details.</div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Manufacturer</span>
                    <select
                      value={(form as any).manufacturer?.name || (form as any).manufacturer || ""}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, manufacturer: { name: e.target.value, slug: e.target.value } }))
                      }
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="">— select —</option>
                      {mfgs.map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Model</span>
                    <input
                      value={form.model || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Slug</span>
                    <input
                      value={form.slug || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                      placeholder="auto if blank"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Height (U)</span>
                    <input
                      type="number"
                      min={0}
                      value={form.uHeight ?? form.u_height ?? 1}
                      onChange={(e) => setForm((prev) => ({ ...prev, uHeight: Number(e.target.value || 0) }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Device Type Role</span>
                    <select
                      value={(form.deviceTypeRole as any) || form.subdevice_role || "neither"}
                      onChange={(e) => setForm((prev) => ({ ...prev, deviceTypeRole: e.target.value as any }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="parent">Parent (has bays)</option>
                      <option value="child">Child (fits in bay)</option>
                      <option value="neither">Neither</option>
                    </select>
                  </label>
                  <label className="flex flex-col col-span-2">
                    <span className="text-xs text-slate-400">Comments</span>
                    <textarea
                      value={(form as any).comments || form.description || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, comments: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                      rows={2}
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <button
                    className="px-3 py-2 rounded bg-slate-700"
                    onClick={() => setBaysOpen(true)}
                    disabled={((form.deviceTypeRole || "neither") as string) !== "parent"}
                  >
                    Device Bays…
                  </button>
                  <div className="text-xs text-slate-400 self-center">
                    Bays are templates copied to devices when created.
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button className="px-3 py-2 rounded bg-slate-700" onClick={onClose}>
                    Close
                  </button>
                  <button
                    className="px-3 py-2 rounded bg-green-600 hover:bg-green-700"
                    onClick={async () => {
                      if (!(form.model || "").trim()) {
                        alert("Model is required.");
                        return;
                      }
                      const manufacturerName = (form as any).manufacturer?.name || (form as any).manufacturer?.slug || (form as any).manufacturer;
                      if (!manufacturerName) {
                        alert("Select a manufacturer.");
                        return;
                      }

                      let ensuredMfg = manufacturerName as string;
                      try {
                        const createdMfg = await ensureNetboxManufacturer(manufacturerName as string, undefined);
                        ensuredMfg = createdMfg.name;
                      } catch (e) {
                        console.warn("Failed ensuring manufacturer", e);
                      }

                      const role = (form.deviceTypeRole as any) || "neither";
                      const height = Number(form.uHeight ?? form.u_height ?? 1) || 0;

                      try {
                        const ensured = await ensureNetboxDeviceType(ensuredMfg, form.model || "", form.slug || undefined, {
                          u_height: height,
                          subdevice_role: role === "neither" ? "" : (role as any),
                          description: (form as any).comments || form.description || undefined,
                        });

                        const extras: DeviceTypeExtras = {
                          deviceTypeId: ensured.id,
                          slug: ensured.slug,
                          model: ensured.model,
                          manufacturer: ensuredMfg,
                          uHeight: height,
                          deviceTypeRole: role as any,
                          comments: (form as any).comments || form.description || null,
                          bays: form.bays || (form as any).bays,
                          localOnly: false,
                        };
                        upsertDeviceTypeExtras(extras);
                        const extrasMap = loadDeviceTypeExtrasMap();
                        const merged = mergeExtras(await fetchNetboxDeviceTypes({}), extrasMap);
                        setTypes(merged);
                        setSelectedKey(deviceTypeKey(extras) || "");
                        onRefreshTypes?.(merged);
                        alert("Device type saved/ensured.");
                      } catch (e) {
                        console.error(e);
                        alert("Failed to save device type.");
                      }
                    }}
                  >
                    Save / Ensure
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <DeviceTypeBaysModal
        open={baysOpen}
        deviceType={{
          ...form,
          deviceTypeId: (form as any).id || (form as any).deviceTypeId,
          bays: (form as any).bays || [],
          deviceTypeRole: (form as any).deviceTypeRole || (form as any).subdevice_role,
          uHeight: (form as any).uHeight ?? (form as any).u_height,
          localOnly: !selected,
        }}
        onClose={() => setBaysOpen(false)}
        onSave={(bays) => {
          setForm((prev) => ({ ...prev, bays }));
        }}
      />
    </div>
  );
}

