import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxBayParents,
  fetchNetboxBays,
  fetchNetboxModuleTypes,
  importSingleNetboxDeviceToProject,
  installNetboxBayDevice,
  type NetboxBayParentDevice,
  type NetboxBaySummary,
  type NetboxModuleType,
} from "../../lib/api";
import { getSessionProjectId } from "../../lib/projectSession";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

export type BayManagerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onProjectRefresh?: () => void;
};

const formatParentLabel = (device: NetboxBayParentDevice) => {
  const typeName = device.device_type?.model || device.device_type?.slug || "";
  const manufacturer = device.device_type?.manufacturer?.name || device.manufacturer?.name || "";
  const suffix = [typeName, manufacturer && `(${manufacturer})`].filter(Boolean).join(" ");
  return suffix ? `${device.name} – ${suffix}` : device.name;
};

const bayNameSuggestion = (parentName: string, bayName: string) =>
  [parentName, bayName].filter(Boolean).join("-").replace(/\s+/g, "");

export default function BayManagerModal({ isOpen, onClose, onProjectRefresh }: BayManagerModalProps) {
  const isAlive = useSafeAsync();
  const {
    deviceTypes,
    roles: deviceRoles,
    manufacturers,
    refreshDeviceTypes,
    refreshBayOccupancy,
  } = useNetboxRegistry();
  const [parents, setParents] = useState<NetboxBayParentDevice[]>([]);
  const [parentId, setParentId] = useState<number | "">("");
  const [bays, setBays] = useState<NetboxBaySummary[]>([]);
  const [moduleTypes, setModuleTypes] = useState<NetboxModuleType[]>([]);
  const [loadingParents, setLoadingParents] = useState(false);
  const [loadingBays, setLoadingBays] = useState(false);
  const [loadingModules, setLoadingModules] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeDeviceBayId, setActiveDeviceBayId] = useState<number | null>(null);
  const [activeModuleBayId, setActiveModuleBayId] = useState<number | null>(null);
  const [deviceName, setDeviceName] = useState("");
  const [deviceTypeId, setDeviceTypeId] = useState<number | "">("");
  const [manufacturerFilterId, setManufacturerFilterId] = useState<number | "">("");
  const [deviceRoleId, setDeviceRoleId] = useState<number | null>(null);
  const [moduleName, setModuleName] = useState("");
  const [moduleTypeId, setModuleTypeId] = useState<number | "">("");
  const [savingBayId, setSavingBayId] = useState<number | null>(null);

  const selectedParent = parents.find((p) => p.id === parentId) || null;

  const childDeviceTypes = useMemo(() => {
    let childTypes = (deviceTypes || []).filter((dt) => (dt.subdevice_role || "") === "child");
    if (manufacturerFilterId !== "") {
      childTypes = childTypes.filter(
        (dt) => dt.manufacturer && dt.manufacturer.id === Number(manufacturerFilterId),
      );
    }
    return [...childTypes].sort((a, b) => (a.u_height || 0) - (b.u_height || 0));
  }, [deviceTypes, manufacturerFilterId]);

  const deviceBays = useMemo(() => bays.filter((bay) => bay.type === "device"), [bays]);
  const moduleBays = useMemo(() => bays.filter((bay) => bay.type === "module"), [bays]);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    setError(null);
    setLoadingParents(true);
    void refreshDeviceTypes();
    fetchNetboxBayParents()
      .then((res) => {
        if (!isAlive()) return;
        const rows = res.devices || [];
        setParents(rows);
        if (!parentId && rows.length) {
          setParentId(rows[0].id);
        }
      })
      .catch((err) => {
        if (!isAlive()) return;
        setError(err?.message || "Failed to load parent devices.");
      })
      .finally(() => {
        if (isAlive()) setLoadingParents(false);
      });
  }, [isOpen, isAlive, parentId, refreshDeviceTypes]);

  useEffect(() => {
    if (!isOpen || !parentId) return;
    setLoadingBays(true);
    setError(null);
    fetchNetboxBays(Number(parentId))
      .then((res) => {
        if (isAlive()) setBays(res.bays || []);
      })
      .catch((err) => {
        if (isAlive()) setError(err?.message || "Failed to load bays.");
      })
      .finally(() => {
        if (isAlive()) setLoadingBays(false);
      });
  }, [isOpen, parentId, isAlive]);

  useEffect(() => {
    if (!isOpen) return;
    setLoadingModules(true);
    fetchNetboxModuleTypes({ limit: 500 })
      .then((rows) => {
        if (isAlive()) setModuleTypes(rows);
      })
      .catch((err) => {
        if (isAlive()) setError(err?.message || "Failed to load module types.");
      })
      .finally(() => {
        if (isAlive()) setLoadingModules(false);
      });
  }, [isOpen, isAlive]);

  const handleStartDeviceInstall = (bay: NetboxBaySummary) => {
    if (!selectedParent) return;
    setActiveModuleBayId(null);
    setActiveDeviceBayId(bay.id);
    setNotice(null);
    setError(null);
    setDeviceName(bayNameSuggestion(selectedParent.name || "device", bay.name));

    const parentMfgId =
      selectedParent.device_type?.manufacturer?.id ?? selectedParent.manufacturer?.id ?? "";
    setManufacturerFilterId(parentMfgId);

    const childTypes = (deviceTypes || []).filter((dt) => (dt.subdevice_role || "") === "child");
    const defaultType =
      childTypes.find((dt) => !parentMfgId || dt.manufacturer?.id === Number(parentMfgId)) ||
      childTypes[0];
    setDeviceTypeId(defaultType?.id ?? "");

    const parentRoleId = selectedParent.role?.id;
    const defaultRole =
      (deviceRoles || []).find((role) => role.id === parentRoleId) || (deviceRoles || [])[0];
    setDeviceRoleId(defaultRole ? defaultRole.id : null);
  };

  const handleStartModuleInstall = (bay: NetboxBaySummary) => {
    if (!selectedParent) return;
    setActiveDeviceBayId(null);
    setActiveModuleBayId(bay.id);
    setModuleName(bayNameSuggestion(selectedParent.name || "module", bay.name));
    setModuleTypeId(moduleTypes[0]?.id ?? "");
    setNotice(null);
    setError(null);
  };

  const handleInstallDevice = async (bay: NetboxBaySummary) => {
    const projectId = getSessionProjectId();
    if (!projectId) {
      setError("Missing project id.");
      return;
    }
    if (!parentId || !deviceTypeId || !deviceName.trim()) {
      setError("Provide a device name and type.");
      return;
    }
    if (deviceRoleId == null) {
      setError("Select a device role.");
      return;
    }
    setSavingBayId(bay.id);
    setError(null);
    try {
      const res = await installNetboxBayDevice({
        project_id: projectId,
        parent_device_id: Number(parentId),
        bay_id: bay.id,
        bay_type: "device",
        device_type_id: Number(deviceTypeId),
        device_role_id: deviceRoleId ?? undefined,
        name: deviceName.trim(),
      });
      if (res.child_device_id != null) {
        await importSingleNetboxDeviceToProject({
          project_id: projectId,
          device_id: res.child_device_id,
        });
      }
      if (isAlive()) {
        setBays(res.bays || []);
        setActiveDeviceBayId(null);
        setNotice("Child device installed.");
        void refreshBayOccupancy();
        onProjectRefresh?.();
      }
    } catch (err: any) {
      if (isAlive()) setError(err?.message || "Failed to install device.");
    } finally {
      if (isAlive()) setSavingBayId(null);
    }
  };

  const handleInstallModule = async (bay: NetboxBaySummary) => {
    const projectId = getSessionProjectId();
    if (!projectId) {
      setError("Missing project id.");
      return;
    }
    if (!parentId || !moduleTypeId) {
      setError("Provide a module type.");
      return;
    }
    setSavingBayId(bay.id);
    setError(null);
    try {
      const res = await installNetboxBayDevice({
        project_id: projectId,
        parent_device_id: Number(parentId),
        bay_id: bay.id,
        bay_type: "module",
        module_type_id: Number(moduleTypeId),
        name: moduleName.trim() || bayNameSuggestion(selectedParent?.name || "module", bay.name),
      });
      if (res.child_device_id != null) {
        await importSingleNetboxDeviceToProject({
          project_id: projectId,
          device_id: res.child_device_id,
        });
      }
      if (isAlive()) {
        setBays(res.bays || []);
        setActiveModuleBayId(null);
        setNotice("Module installed.");
        void refreshBayOccupancy();
        onProjectRefresh?.();
      }
    } catch (err: any) {
      if (isAlive()) setError(err?.message || "Failed to install module.");
    } finally {
      if (isAlive()) setSavingBayId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 grid place-items-center z-[80]">
      <div className="w-full max-w-5xl bg-slate-950 border border-slate-800 rounded-xl shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <h3 className="text-lg font-semibold text-slate-100">Bay Manager</h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>
        <div className="px-4 py-4 space-y-6 max-h-[80vh] overflow-y-auto">
          <div className="rounded border border-slate-800 bg-slate-900/40 p-3">
            <div className="text-xs font-semibold text-slate-300 mb-2">Parent Device</div>
            <select
              value={parentId === "" ? "" : String(parentId)}
              onChange={(e) => setParentId(e.target.value ? Number(e.target.value) : "")}
              className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 text-sm"
              disabled={loadingParents}
            >
              {!parents.length && <option value="">No parent devices</option>}
              {parents.map((parent) => (
                <option key={parent.id} value={String(parent.id)}>
                  {formatParentLabel(parent)}
                </option>
              ))}
            </select>
            {loadingParents && <div className="text-xs text-slate-400 mt-2">Loading parents…</div>}
          </div>

          {notice && <div className="rounded bg-emerald-900/40 text-emerald-200 px-3 py-2 text-sm">{notice}</div>}
          {error && <div className="rounded bg-red-900/40 text-red-200 px-3 py-2 text-sm">{error}</div>}

          <div className="space-y-6">
            <div className="space-y-2">
              <div className="text-sm font-semibold text-slate-200">Device Bays</div>
              <div className="grid grid-cols-[1.4fr,0.8fr,1.6fr,0.8fr] gap-2 text-[11px] uppercase tracking-wide text-slate-400">
                <div>Bay</div>
                <div>Position</div>
                <div>Occupant</div>
                <div>Action</div>
              </div>
              {loadingBays && <div className="text-xs text-slate-400">Loading bays…</div>}
              {!loadingBays && !deviceBays.length && (
                <div className="text-xs text-slate-500">No device bays on this parent.</div>
              )}
              {deviceBays.map((bay) => (
                <div key={`device-${bay.id}`} className="space-y-2">
                  <div className="grid grid-cols-[1.4fr,0.8fr,1.6fr,0.8fr] gap-2 items-center text-sm">
                    <div className="text-slate-100">{bay.name}</div>
                    <div className="text-slate-300">{bay.position ?? "—"}</div>
                    <div className="text-slate-200">
                      {bay.occupant_name ? bay.occupant_name : <span className="text-slate-500">Empty</span>}
                    </div>
                    <div>
                      {bay.occupant_name ? (
                        <span className="text-xs text-slate-500">Installed</span>
                      ) : (
                        <button
                          type="button"
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-xs font-semibold"
                          onClick={() => handleStartDeviceInstall(bay)}
                        >
                          Install child device…
                        </button>
                      )}
                    </div>
                  </div>
                  {activeDeviceBayId === bay.id && (
                    <div className="rounded border border-slate-700 bg-slate-900/50 p-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <div className="text-xs text-slate-400">Manufacturer (filter)</div>
                          <select
                            value={manufacturerFilterId === "" ? "" : String(manufacturerFilterId)}
                            onChange={(e) =>
                              setManufacturerFilterId(e.target.value ? Number(e.target.value) : "")
                            }
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                          >
                            <option value="">All manufacturers</option>
                            {(manufacturers || []).map((mfg) => (
                              <option key={mfg.id} value={String(mfg.id)}>
                                {mfg.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <div className="text-xs text-slate-400">Device role</div>
                          <select
                            value={deviceRoleId == null ? "" : String(deviceRoleId)}
                            onChange={(e) =>
                              setDeviceRoleId(e.target.value ? Number(e.target.value) : null)
                            }
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                          >
                            {!deviceRoles?.length && <option value="">No roles available</option>}
                            {deviceRoles?.map((role) => (
                              <option key={role.id} value={String(role.id)}>
                                {role.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <div className="text-xs text-slate-400">Device name</div>
                          <input
                            value={deviceName}
                            onChange={(e) => setDeviceName(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                          />
                        </label>
                        <label className="block">
                          <div className="text-xs text-slate-400">Device type</div>
                          <select
                            value={deviceTypeId === "" ? "" : String(deviceTypeId)}
                            onChange={(e) => setDeviceTypeId(e.target.value ? Number(e.target.value) : "")}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                          >
                            {!childDeviceTypes.length && <option value="">No child device types</option>}
                            {childDeviceTypes.map((dt) => (
                              <option key={dt.id} value={String(dt.id)}>
                                {dt.model} {dt.manufacturer?.name ? `(${dt.manufacturer?.name})` : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-sm font-semibold"
                          onClick={() => handleInstallDevice(bay)}
                          disabled={savingBayId === bay.id}
                        >
                          {savingBayId === bay.id ? "Creating…" : "Create & Install"}
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-sm"
                          onClick={() => setActiveDeviceBayId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="text-sm font-semibold text-slate-200">Module Bays</div>
              <div className="grid grid-cols-[1.4fr,0.8fr,1.6fr,0.8fr] gap-2 text-[11px] uppercase tracking-wide text-slate-400">
                <div>Bay</div>
                <div>Position</div>
                <div>Occupant</div>
                <div>Action</div>
              </div>
              {loadingBays && <div className="text-xs text-slate-400">Loading bays…</div>}
              {!loadingBays && !moduleBays.length && (
                <div className="text-xs text-slate-500">No module bays on this parent.</div>
              )}
              {moduleBays.map((bay) => (
                <div key={`module-${bay.id}`} className="space-y-2">
                  <div className="grid grid-cols-[1.4fr,0.8fr,1.6fr,0.8fr] gap-2 items-center text-sm">
                    <div className="text-slate-100">{bay.name}</div>
                    <div className="text-slate-300">{bay.position ?? "—"}</div>
                    <div className="text-slate-200">
                      {bay.occupant_name ? bay.occupant_name : <span className="text-slate-500">Empty</span>}
                    </div>
                    <div>
                      {bay.occupant_name ? (
                        <span className="text-xs text-slate-500">Installed</span>
                      ) : (
                        <button
                          type="button"
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-xs font-semibold"
                          onClick={() => handleStartModuleInstall(bay)}
                        >
                          Install module…
                        </button>
                      )}
                    </div>
                  </div>
                  {activeModuleBayId === bay.id && (
                    <div className="rounded border border-slate-700 bg-slate-900/50 p-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <div className="text-xs text-slate-400">Module name</div>
                          <input
                            value={moduleName}
                            onChange={(e) => setModuleName(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                          />
                        </label>
                        <label className="block">
                          <div className="text-xs text-slate-400">Module type</div>
                          <select
                            value={moduleTypeId === "" ? "" : String(moduleTypeId)}
                            onChange={(e) => setModuleTypeId(e.target.value ? Number(e.target.value) : "")}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                            disabled={loadingModules}
                          >
                            {!moduleTypes.length && <option value="">No module types</option>}
                            {moduleTypes.map((mt) => (
                              <option key={mt.id} value={String(mt.id)}>
                                {mt.model} {mt.manufacturer?.name ? `(${mt.manufacturer?.name})` : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-sm font-semibold"
                          onClick={() => handleInstallModule(bay)}
                          disabled={savingBayId === bay.id}
                        >
                          {savingBayId === bay.id ? "Creating…" : "Create & Install"}
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-sm"
                          onClick={() => setActiveModuleBayId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="flex justify-end border-t border-slate-800 px-4 py-3">
          <button
            type="button"
            className="px-4 py-2 rounded bg-slate-700 hover:bg-slate-600 text-sm font-semibold"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
