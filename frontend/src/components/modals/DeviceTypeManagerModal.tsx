import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ensureNetboxDeviceType,
  ensureNetboxManufacturer,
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
import DeviceTypeModuleBaysModal from "./DeviceTypeModuleBaysModal";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { getSessionProjectId } from "../../lib/projectSession";
import { syncNetboxDeviceTypeBays } from "../../lib/api";

type Props = {
  open: boolean;
  onClose: () => void;
  onRefreshTypes?: (list: Array<NetboxDeviceType & DeviceTypeExtras>) => void;
};

export default function DeviceTypeManagerModal({ open, onClose, onRefreshTypes }: Props) {
  const [mfgs, setMfgs] = useState<NetboxManufacturer[]>([]);
  const [types, setTypes] = useState<Array<NetboxDeviceType & DeviceTypeExtras>>([]);
  const [search, setSearch] = useState("");
  const [selectedDeviceTypeId, setSelectedDeviceTypeId] = useState<string | null>(null);

  const [draft, setDraft] = useState<Partial<NetboxDeviceType & DeviceTypeExtras> | null>(null);
  const [baysOpen, setBaysOpen] = useState(false);
  const [moduleBaysOpen, setModuleBaysOpen] = useState(false);
  const { refreshManufacturers, refreshDeviceTypes } = useNetboxRegistry();
  const prevOpenRef = useRef(false);
  const onRefreshTypesRef = useRef(onRefreshTypes);
  const projectId = getSessionProjectId();

  useEffect(() => {
    onRefreshTypesRef.current = onRefreshTypes;
  }, [onRefreshTypes]);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      (async () => {
        try {
          const [mf, tp] = await Promise.all([
            refreshManufacturers({ force: false }),
            refreshDeviceTypes({ force: false }),
          ]);
          const extras = loadDeviceTypeExtrasMap(projectId);
          const merged = mergeExtras(tp || [], extras);
          setMfgs(mf || []);
          setTypes(merged);
          onRefreshTypesRef.current?.(merged);
        } catch (e) {
          console.error(e);
          setMfgs([]);
          setTypes([]);
        }
      })();
    }
    prevOpenRef.current = open;
  }, [open, projectId, refreshDeviceTypes, refreshManufacturers]);

  const dedupedTypes = useMemo(() => {
    const seen = new Set<string>();
    return types.filter((t) => {
      const key = t.id != null ? String(t.id) : deviceTypeKey(t);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [types]);

  useEffect(() => {
    if (!selectedDeviceTypeId && dedupedTypes.length > 0) {
      const firstId = dedupedTypes[0].id ?? (deviceTypeKey(dedupedTypes[0]) || null);
      if (firstId !== null) setSelectedDeviceTypeId(String(firstId));
    }
  }, [dedupedTypes, selectedDeviceTypeId]);

  const selectedDeviceType = useMemo(
    () => dedupedTypes.find((t) => String(t.id ?? deviceTypeKey(t)) === selectedDeviceTypeId) ?? null,
    [dedupedTypes, selectedDeviceTypeId]
  );

  useEffect(() => {
    if (selectedDeviceTypeId === "__new") {
      setDraft({
        manufacturer: undefined,
        model: "",
        slug: "",
        uHeight: 1,
        deviceTypeRole: "neither",
        comments: "",
        deviceBays: [],
        moduleBays: [],
      });
      return;
    }
    if (!selectedDeviceType) return;
    setDraft({
      manufacturer: selectedDeviceType.manufacturer,
      model: selectedDeviceType.model ?? "",
      slug: selectedDeviceType.slug ?? "",
      uHeight: (selectedDeviceType as any).uHeight ?? (selectedDeviceType as any).u_height ?? 1,
      deviceTypeRole:
        (selectedDeviceType as any).deviceTypeRole ?? (selectedDeviceType as any).subdevice_role ?? "neither",
      comments: (selectedDeviceType as any).comments ?? (selectedDeviceType as any).description ?? "",
      deviceBays: (selectedDeviceType as any).deviceBays || (selectedDeviceType as any).bays || [],
      moduleBays: (selectedDeviceType as any).moduleBays || [],
      id: (selectedDeviceType as any).id ?? (selectedDeviceType as any).deviceTypeId,
      deviceTypeId: (selectedDeviceType as any).id ?? (selectedDeviceType as any).deviceTypeId,
      physical_width: (selectedDeviceType as any).physical_width ?? null,
      physical_height: (selectedDeviceType as any).physical_height ?? null,
      canvas_width: (selectedDeviceType as any).canvas_width ?? null,
      canvas_height: (selectedDeviceType as any).canvas_height ?? null,
      weight: (selectedDeviceType as any).weight ?? null,
    });
  }, [selectedDeviceTypeId]);

  useEffect(() => {
    if (selectedDeviceTypeId && selectedDeviceTypeId !== "__new" && !selectedDeviceType && dedupedTypes.length > 0) {
      const fallbackId = dedupedTypes[0].id ?? (deviceTypeKey(dedupedTypes[0]) || null);
      if (fallbackId !== null) setSelectedDeviceTypeId(String(fallbackId));
    }
  }, [dedupedTypes, selectedDeviceType, selectedDeviceTypeId]);

  const filteredTypes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dedupedTypes;
    return dedupedTypes.filter((t) =>
      `${t.model || ""} ${t.slug || ""} ${t.manufacturer?.name || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [dedupedTypes, search]);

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
                  setDraft({
                    manufacturer: undefined,
                    model: "",
                    slug: "",
                    deviceTypeRole: "neither",
                    uHeight: 1,
                    deviceBays: [],
                    moduleBays: [],
                  });
                  setSelectedDeviceTypeId("__new");
                }}
              >
                + New Device Type
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {filteredTypes.map((t) => {
                const key = t.id ?? deviceTypeKey(t);
                const active = String(key) === selectedDeviceTypeId;
                return (
                  <button
                    key={key || t.model}
                    onClick={() => setSelectedDeviceTypeId(key ? String(key) : null)}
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
            {!selectedDeviceType && selectedDeviceTypeId !== "__new" ? (
              <div className="text-slate-400 text-sm">Select a device type to view details.</div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Manufacturer</span>
                    <select
                      value={(draft as any)?.manufacturer?.id ?? (draft as any)?.manufacturer?.name ?? ""}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...(prev || {}),
                          manufacturer:
                            (mfgs.find((m) => String(m.id) === e.target.value) as any) ||
                            (e.target.value
                              ? {
                                  id: Number(e.target.value),
                                  name: e.target.value,
                                  slug: e.target.value,
                                }
                              : undefined),
                        }))
                      }
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="">— select —</option>
                      {mfgs.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Model</span>
                    <input
                      value={(draft as any)?.model || ""}
                      onChange={(e) => setDraft((prev) => ({ ...(prev || {}), model: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Slug</span>
                    <input
                      value={(draft as any)?.slug || ""}
                      onChange={(e) => setDraft((prev) => ({ ...(prev || {}), slug: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                      placeholder="auto if blank"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Height (U)</span>
                    <input
                      type="number"
                      min={0}
                      value={(draft as any)?.uHeight ?? (draft as any)?.u_height ?? 1}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...(prev || {}), uHeight: Number(e.target.value || 0) }))
                      }
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-400">Device Type Role</span>
                    <select
                      value={(draft as any)?.deviceTypeRole || (draft as any)?.subdevice_role || "neither"}
                      onChange={(e) => setDraft((prev) => ({ ...(prev || {}), deviceTypeRole: e.target.value as any }))}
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
                      value={(draft as any)?.comments || (draft as any)?.description || ""}
                      onChange={(e) => setDraft((prev) => ({ ...(prev || {}), comments: e.target.value }))}
                      className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                      rows={2}
                    />
                  </label>
                </div>

                {/* Physical Size & Weight Parameters */}
                <div className="mt-2">
                  <div className="text-xs text-slate-500 mb-1">Physical Dimensions</div>
                  <div className="grid grid-cols-3 gap-3">
                    <label className="flex flex-col">
                      <span className="text-xs text-slate-400">Width (mm)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={(draft as any)?.physical_width ?? ""}
                        onChange={(e) => setDraft((prev) => ({ ...(prev || {}), physical_width: e.target.value ? Number(e.target.value) : null }))}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-xs text-slate-400">Height (mm)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={(draft as any)?.physical_height ?? ""}
                        onChange={(e) => setDraft((prev) => ({ ...(prev || {}), physical_height: e.target.value ? Number(e.target.value) : null }))}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-xs text-slate-400">Weight (kg)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={(draft as any)?.weight ?? ""}
                        onChange={(e) => setDraft((prev) => ({ ...(prev || {}), weight: e.target.value ? Number(e.target.value) : null }))}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </label>
                  </div>
                </div>

                {/* Canvas Size Parameters */}
                <div className="mt-2">
                  <div className="text-xs text-slate-500 mb-1">Leonardo Canvas Default Size</div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col">
                      <span className="text-xs text-slate-400">Canvas Width</span>
                      <input
                        type="number"
                        min={0}
                        value={(draft as any)?.canvas_width ?? ""}
                        onChange={(e) => setDraft((prev) => ({ ...(prev || {}), canvas_width: e.target.value ? Number(e.target.value) : null }))}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-xs text-slate-400">Canvas Height</span>
                      <input
                        type="number"
                        min={0}
                        value={(draft as any)?.canvas_height ?? ""}
                        onChange={(e) => setDraft((prev) => ({ ...(prev || {}), canvas_height: e.target.value ? Number(e.target.value) : null }))}
                        className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                        placeholder="—"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    className="px-3 py-2 rounded bg-slate-700"
                    onClick={() => setBaysOpen(true)}
                    disabled={(((draft as any)?.deviceTypeRole || "neither") as string) !== "parent"}
                  >
                    Device Bays…
                  </button>
                  <button
                    className="px-3 py-2 rounded bg-slate-700"
                    onClick={() => setModuleBaysOpen(true)}
                    disabled={(((draft as any)?.deviceTypeRole || "neither") as string) !== "parent"}
                  >
                    Module Bays…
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
                      if (!(draft?.model || "").trim()) {
                        alert("Model is required.");
                        return;
                      }
                      const manufacturerName = (draft as any)?.manufacturer?.name || (draft as any)?.manufacturer?.slug;
                      if (!manufacturerName) {
                        alert("Select a manufacturer.");
                        return;
                      }

                      let ensuredMfg = manufacturerName as string;
                      try {
                        const createdMfg = await ensureNetboxManufacturer(manufacturerName as string, undefined);
                        ensuredMfg = createdMfg.name;
                        const mfgList = await refreshManufacturers({ force: true });
                        setMfgs(mfgList || []);
                      } catch (e) {
                        console.warn("Failed ensuring manufacturer", e);
                      }

                      const role = ((draft as any)?.deviceTypeRole as any) || "neither";
                      const height = Number((draft as any)?.uHeight ?? (draft as any)?.u_height ?? 1) || 0;

                      try {
                        const ensured = await ensureNetboxDeviceType(ensuredMfg, draft?.model || "", draft?.slug || undefined, {
                          u_height: height,
                          subdevice_role: role === "neither" ? "" : (role as any),
                          description: (draft as any)?.comments || (draft as any)?.description || undefined,
                        });

                        const extras: DeviceTypeExtras = {
                          deviceTypeId: ensured.id,
                          slug: ensured.slug,
                          model: ensured.model,
                          manufacturer: ensuredMfg,
                          uHeight: height,
                          deviceTypeRole: role as any,
                          comments: (draft as any)?.comments || (draft as any)?.description || null,
                          deviceBays: (draft as any)?.deviceBays || (draft as any)?.bays,
                          moduleBays: (draft as any)?.moduleBays,
                          localOnly: false,
                        };
                        upsertDeviceTypeExtras(extras, projectId);
                        if (ensured?.id) {
                          try {
                            await syncNetboxDeviceTypeBays(
                              ensured.id,
                              (draft as any)?.deviceBays || (draft as any)?.bays || [],
                              (draft as any)?.moduleBays || [],
                            );
                          } catch (syncErr) {
                            console.warn("Failed syncing device bay templates", syncErr);
                          }
                        }
                        const extrasMap = loadDeviceTypeExtrasMap(projectId);
                        const merged = mergeExtras(
                          await refreshDeviceTypes({ force: true }),
                          extrasMap,
                        );
                        setTypes(merged);
                        setSelectedDeviceTypeId(String(ensured.id ?? deviceTypeKey(extras)));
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
          ...(draft || {}),
          deviceTypeId: (draft as any)?.id || (draft as any)?.deviceTypeId,
          deviceBays: (draft as any)?.deviceBays || (draft as any)?.bays || [],
          deviceTypeRole: (draft as any)?.deviceTypeRole || (draft as any)?.subdevice_role,
          uHeight: (draft as any)?.uHeight ?? (draft as any)?.u_height,
          localOnly: !selectedDeviceType,
        }}
        onClose={() => setBaysOpen(false)}
        onSave={(bays) => {
          setDraft((prev) => ({ ...(prev || {}), deviceBays: bays }));
        }}
      />

      <DeviceTypeModuleBaysModal
        open={moduleBaysOpen}
        deviceType={{
          ...(draft || {}),
          deviceTypeId: (draft as any)?.id || (draft as any)?.deviceTypeId,
          moduleBays: (draft as any)?.moduleBays || [],
          deviceTypeRole: (draft as any)?.deviceTypeRole || (draft as any)?.subdevice_role,
          uHeight: (draft as any)?.uHeight ?? (draft as any)?.u_height,
          localOnly: !selectedDeviceType,
        }}
        onClose={() => setModuleBaysOpen(false)}
        onSave={(moduleBays) => {
          setDraft((prev) => ({ ...(prev || {}), moduleBays }));
        }}
      />
    </div>
  );
}
