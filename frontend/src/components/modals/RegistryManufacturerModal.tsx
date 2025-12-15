import React, { useState } from "react";
import { ensureNetboxManufacturer } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { useSafeAsync } from "../../hooks/useSafeAsync";

/* =========================================================
    Netbox Register Manufacturer Modal (guarded)
========================================================= */

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (m: { id?: number; name: string; slug?: string }) => void;
};

export default function RegistryManufacturerModal({ open, onClose, onCreated }: Props) {
  const isAlive = useSafeAsync();
  const { refreshManufacturers } = useNetboxRegistry();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");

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
          width: 520,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div className="flex items-center justify-between mb-2">
          <h3 className="m-0">Register Manufacturer</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <label className="block mb-2">
          <div className="text-xs text-slate-400">Manufacturer name</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. SONY"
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

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!name.trim()) return alert("Enter a manufacturer name.");
              try {
                const m = await ensureNetboxManufacturer(
                  name.trim(),
                  slug.trim() || undefined
                );
                await refreshManufacturers({ force: true });
                onCreated?.(m);
                onClose();
                if (isAlive()) {
                  alert(
                    `Manufacturer ready: ${m.name}${
                      m.slug ? ` (${m.slug})` : ""
                    }`
                  );
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register manufacturer. See console.");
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
