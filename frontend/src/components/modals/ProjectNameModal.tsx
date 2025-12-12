import React, { useEffect, useState } from "react";

type Props = {
  open: boolean;
  title: string;
  defaultName?: string;
  confirmLabel?: string;
  onConfirm: (name: string) => void;
  onClose: () => void;
};

export default function ProjectNameModal({
  open,
  title,
  defaultName,
  confirmLabel = "Save",
  onConfirm,
  onClose,
}: Props) {
  const [name, setName] = useState(defaultName || "");

  useEffect(() => {
    if (open) setName(defaultName || "");
  }, [open, defaultName]);

  if (!open) return null;

  return (
    <div
      style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "rgba(0,0,0,0.6)", zIndex: 90 }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-lg shadow-xl w-[400px] max-w-[90vw]">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="text-sm font-semibold text-white">{title}</div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>
        <div className="p-4 space-y-3">
          <label className="text-sm text-slate-200 block">
            Project name
            <input
              className="mt-2 w-full rounded bg-slate-900 border border-slate-800 px-3 py-2 text-slate-100"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <button className="px-3 py-1 rounded bg-slate-800 text-slate-200" onClick={onClose}>
              Cancel
            </button>
            <button
              className="px-3 py-1 rounded bg-sky-600 text-white disabled:opacity-50"
              onClick={() => name.trim() && onConfirm(name.trim())}
              disabled={!name.trim()}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

