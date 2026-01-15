import React, { useMemo, useState } from "react";
import { ModuleBayTemplate, DeviceTypeExtras } from "../../lib/deviceTypeRegistry";

type Props = {
  open: boolean;
  deviceType?: DeviceTypeExtras | null;
  onSave: (bays: ModuleBayTemplate[]) => void;
  onClose: () => void;
};

function makeId() {
  return Math.random().toString(36).slice(2, 10);
}

export default function DeviceTypeModuleBaysModal({ open, deviceType, onSave, onClose }: Props) {
  const [count, setCount] = useState(1);
  const [pattern, setPattern] = useState("Module Bay {n}");
  const [bays, setBays] = useState<ModuleBayTemplate[]>(deviceType?.moduleBays || []);

  React.useEffect(() => {
    setBays(deviceType?.moduleBays || []);
  }, [deviceType]);

  const sortedBays = useMemo(() => {
    return [...(bays || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [bays]);

  if (!open || !deviceType) return null;

  return (
    <div className="fixed inset-0 bg-black/60 grid place-items-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-[640px] p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="m-0">Module Bays</h3>
            <div className="text-xs text-slate-400">
              {deviceType.model || "Device Type"} · {deviceType.slug || deviceType.deviceTypeId || "local"}
              {deviceType.localOnly ? " (local)" : ""}
            </div>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        <div className="rounded-lg border border-slate-700 p-3 mb-3 bg-slate-800/40">
          <div className="text-xs text-slate-300 font-semibold mb-2">Add bays in bulk</div>
          <div className="grid grid-cols-3 gap-2 items-end">
            <label className="flex flex-col">
              <span className="text-[11px] text-slate-400">Count</span>
              <input
                type="number"
                min={1}
                value={count}
                onChange={(e) => setCount(Math.max(1, Number(e.target.value || 1)))}
                className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-[11px] text-slate-400">Pattern</span>
              <input
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded px-2 py-1"
                placeholder="Module Bay {n}"
              />
            </label>
            <button
              className="bg-slate-700 hover:bg-slate-600 rounded px-3 py-2 text-sm"
              onClick={() => {
                const start = sortedBays.length ? Math.max(...sortedBays.map((b) => b.position || 0)) + 1 : 1;
                const next: ModuleBayTemplate[] = [];
                for (let i = 0; i < count; i++) {
                  const n = start + i;
                  const name = (pattern || "Module Bay {n}").replace("{n}", String(n));
                  next.push({ id: makeId(), name, position: n });
                }
                setBays([...sortedBays, ...next]);
              }}
            >
              Add
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/30">
          <div className="px-3 py-2 flex items-center justify-between border-b border-slate-700">
            <div className="text-xs font-semibold text-slate-300">Module bays</div>
            <button
              className="text-xs text-red-300 hover:text-red-200"
              onClick={() => setBays([])}
            >
              Clear all
            </button>
          </div>
          {sortedBays.length === 0 ? (
            <div className="px-3 py-3 text-xs text-slate-400">No module bays defined.</div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-800">
              {sortedBays.map((bay, idx) => (
                <div key={bay.id} className="px-3 py-2 flex items-center gap-2 text-sm">
                  <span className="text-[11px] text-slate-500 w-10">#{idx + 1}</span>
                  <input
                    value={bay.name}
                    onChange={(e) =>
                      setBays((prev) =>
                        prev.map((b) => (b.id === bay.id ? { ...b, name: e.target.value } : b))
                      )
                    }
                    className="flex-1 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                  />
                  <input
                    type="number"
                    value={bay.position ?? 0}
                    onChange={(e) =>
                      setBays((prev) =>
                        prev.map((b) => (b.id === bay.id ? { ...b, position: Number(e.target.value || 0) } : b))
                      )
                    }
                    className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                  />
                  <button
                    className="text-xs text-red-300 hover:text-red-200"
                    onClick={() => setBays((prev) => prev.filter((b) => b.id !== bay.id))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button className="px-3 py-2 rounded bg-slate-700" onClick={onClose}>
            Cancel
          </button>
          <button
            className="px-3 py-2 rounded bg-green-600 hover:bg-green-700"
            onClick={() => {
              onSave(sortedBays);
              onClose();
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
