import React, { useEffect, useState } from "react";
import { ensureNetboxRole, fetchNetboxRoleColors } from "../../lib/api";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useRef } from "react";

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
  const [colorOpen, setColorOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    fetchNetboxRoleColors()
      .then((colors) => {
        setColorChoices(colors || []);
        if (!color && colors?.length) setColor(colors[0]);
      })
      .catch((err) => console.warn("Failed to load role colors", err));
  }, [open, color]);

  useEffect(() => {
    if (!open || !colorOpen) return;
    const handler = (e: MouseEvent) => {
      if (!dropdownRef.current) return;
      if (!dropdownRef.current.contains(e.target as Node)) setColorOpen(false);
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [open, colorOpen]);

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
          <div className="relative mt-1" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setColorOpen((v) => !v)}
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 flex items-center justify-between gap-2 hover:border-slate-500 transition"
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block h-4 w-4 rounded-sm border border-slate-600"
                  style={{ backgroundColor: color ? `#${color.replace(/^#/, "")}` : "transparent" }}
                />
                <span className="text-slate-100 text-sm">{color || "Pick a color"}</span>
              </span>
              <span className="text-slate-400 text-xs">▼</span>
            </button>
            {colorOpen && (
              <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded border border-slate-700 bg-slate-900 shadow-lg">
                {colorChoices.map((c) => {
                  const hex = `#${c.replace(/^#/, "")}`;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setColor(c);
                        setColorOpen(false);
                      }}
                      className="w-full px-2 py-1.5 flex items-center gap-2 text-left text-sm hover:bg-slate-800"
                    >
                      <span
                        aria-hidden
                        className="inline-block h-4 w-4 rounded-sm border border-slate-600"
                        style={{ backgroundColor: hex }}
                      />
                      <span className="text-slate-100">{c}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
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
