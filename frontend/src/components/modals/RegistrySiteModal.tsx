import React, { useState } from "react";
import { ensureNetboxSite } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { useSafeAsync } from "../../hooks/useSafeAsync";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (site: { id: number; name: string; slug?: string }) => void;
};

export default function RegistrySiteModal({ open, onClose, onCreated }: Props) {
  const isAlive = useSafeAsync();
  const { refreshSites } = useNetboxRegistry();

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
          <h3 className="m-0">Register Site</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <label className="block">
            <div className="text-xs text-slate-400">Site name</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Studio A"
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

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              if (!name.trim()) return alert("Enter a site name.");
              try {
                const s = await ensureNetboxSite(
                  name.trim(),
                  slug.trim() || undefined
                );
                if (!isAlive()) return;
                await refreshSites({ force: true });
                onCreated?.(s);
                onClose();
                if (isAlive()) {
                  alert(`Site ready: ${s.name}${s.slug ? ` (${s.slug})` : ""}`);
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register site. See console.");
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
