import React, { useEffect, useMemo, useState } from "react";
import {
  ensureNetboxManufacturer,
  ensureNetboxDeviceType,
  type NetboxDeviceType,
} from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

const ManufacturerSelect = React.memo(function ManufacturerSelect({
  mfgSel,
  setMfgSel,
  options,
}: {
  mfgSel: string;
  setMfgSel: (value: string) => void;
  options: React.ReactNode;
}) {
  return (
    <select
      value={mfgSel}
      onChange={(e) => setMfgSel(e.target.value)}
      className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
    >
      {options}
    </select>
  );
});

export default function RegistryDeviceTypeModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (dt: NetboxDeviceType) => void;
}) {
  const isAlive = useSafeAsync();
  const { manufacturers: mfgs, refreshManufacturers, refreshDeviceTypes } = useNetboxRegistry();

  const [mode, setMode] = useState<"select" | "custom">("select");
  const [mfgName, setMfgName] = useState<string>(""); // for custom
  const [mfgSel, setMfgSel] = useState<string>("");   // slug or name for select

  const [model, setModel] = useState<string>("");
  const [slug, setSlug] = useState<string>("");

  const manufacturerOptions = useMemo(
    () =>
      mfgs.map((m) => (
        <option key={m.id} value={m.slug || m.name}>
          {m.name} {m.slug ? `(${m.slug})` : ""}
        </option>
      )),
    [mfgs]
  );

  useEffect(() => {
    if (!open) return;
    refreshManufacturers().then((rows) => {
      if (!isAlive()) return;
      if (rows?.length && !mfgSel) setMfgSel(rows[0].name || "");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!mfgSel && mfgs.length) {
      setMfgSel(mfgs[0].name || mfgs[0].slug || "");
    }
  }, [mfgSel, mfgs, open]);

  if (!open) return null;
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 80,
      }}
    >
      <div
        style={{
          width: 560,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div className="flex items-center justify-between mb-2">
          <h3 className="m-0">Register Device Type</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        <div className="rounded border border-slate-700 p-2">
          <div className="text-xs font-semibold text-slate-300 mb-2">Manufacturer</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Mode</div>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="select">Select existing</option>
                <option value="custom">Custom …</option>
              </select>
            </label>

            {mode === "select" ? (
              <label className="block">
                <div className="text-xs text-slate-400">Manufacturer</div>
                <ManufacturerSelect
                  mfgSel={mfgSel}
                  setMfgSel={setMfgSel}
                  options={manufacturerOptions}
                />
              </label>
            ) : (
              <label className="block">
                <div className="text-xs text-slate-400">Custom manufacturer name</div>
                <input
                  value={mfgName}
                  onChange={(e) => setMfgName(e.target.value)}
                  placeholder="e.g. SONY"
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              </label>
            )}
          </div>
        </div>

        <div className="rounded border border-slate-700 p-2 mt-3">
          <div className="text-xs font-semibold text-slate-300 mb-2">Device Type</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Model</div>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. PXW-Z280"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Slug (optional)</div>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="auto-generated if empty"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600">
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!model.trim()) return alert("Enter a device model.");
              try {
                let manufacturerKey = mfgSel || "";
                if (mode === "custom") {
                  if (!mfgName.trim()) return alert("Enter a manufacturer name.");
                  const ensured = await ensureNetboxManufacturer(mfgName.trim(), undefined);
                  await refreshManufacturers({ force: true });
                  manufacturerKey = ensured.slug || ensured.name;
                }
                const type = await ensureNetboxDeviceType(
                  manufacturerKey,
                  model.trim(),
                  slug.trim() || undefined
                );
                await refreshDeviceTypes({ force: true });
                onCreated?.(type as NetboxDeviceType);
                onClose();
                if (isAlive()) {
                  alert(`Device type ready: ${model}${slug ? ` (${slug})` : ""}`);
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register device type. See console.");
              }
            }}
            className="px-3 py-2 rounded bg-green-600 hover:bg-green-700"
          >
            Create / Ensure
          </button>
        </div>
      </div>
    </div>
  );
}
