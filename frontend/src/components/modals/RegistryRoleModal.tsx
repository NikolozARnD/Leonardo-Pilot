import React, { useEffect, useState } from "react";
import { ensureNetboxRole, fetchNetboxRoleColors } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { useSafeAsync } from "../../hooks/useSafeAsync";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (role: { id?: number; name: string; slug?: string }) => void;
};

export default function RegistryRoleModal({ open, onClose, onCreated }: Props) {
  const isAlive = useSafeAsync();
  const { refreshRoles } = useNetboxRegistry();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [color, setColor] = useState("");
  const [colorChoices, setColorChoices] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    fetchNetboxRoleColors()
      .then((colors) => {
        setColorChoices(colors || []);
        if (!color && colors?.length) setColor(colors[0]);
      })
      .catch((err) => console.warn("Failed to load role colors", err));
  }, [open]);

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
          <h3 className="m-0">Register Device Role</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <label className="block mb-2">
          <div className="text-xs text-slate-400">Role name</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. camera, switch, recorder"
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

        <label className="block mt-2">
          <div className="text-xs text-slate-400">Color</div>
          <select
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
          >
            {colorChoices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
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
              if (!name.trim()) return alert("Enter a device role name.");
              try {
                const role = await ensureNetboxRole(
                  name.trim(),
                  slug.trim() || undefined,
                  color || undefined,
                );
                await refreshRoles({ force: true });
                onCreated?.(role);
                onClose();
                if (isAlive()) {
                  alert(
                    `Device Role ready: ${role.name}${
                      role.slug ? ` (${role.slug})` : ""
                    }`
                  );
                }
              } catch (e) {
                console.error(e);
                if (isAlive())
                  alert("Failed to register device role. See console.");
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
