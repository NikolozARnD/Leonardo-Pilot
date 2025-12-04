import React, { useEffect, useState } from "react";
import {
  fetchNetboxSites,
  fetchNetboxLocations,
  ensureNetboxRack,
  type NetboxSite,
  type NetboxLocation,
} from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (rack: { id?: number; name: string; slug?: string }) => void;
};

export default function RegistryRackModal({ open, onClose, onCreated }: Props) {
  const isAlive = useSafeAsync();

  const [sites, setSites] = useState<NetboxSite[]>([]);
  const [siteSlug, setSiteSlug] = useState<string>("");
  const [locations, setLocations] = useState<NetboxLocation[]>([]);
  const [locationId, setLocationId] = useState<string>("");

  const [rackName, setRackName] = useState<string>("");
  const [rackSlug, setRackSlug] = useState<string>("");
  const [status, setStatus] = useState<string>("active");

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const s = await fetchNetboxSites(500);
        if (!isAlive()) return;
        setSites(s || []);
        if (s?.length) setSiteSlug(s[0].slug || s[0].name);
      } catch {
        if (isAlive()) setSites([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!siteSlug) {
      setLocations([]);
      setLocationId("");
      return;
    }
    (async () => {
      try {
        const locs = await fetchNetboxLocations(siteSlug, 500);
        if (!isAlive()) return;
        setLocations(locs || []);
        if (locs?.length) setLocationId(String(locs[0].id));
      } catch {
        if (isAlive()) setLocations([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, siteSlug]);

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
          <h3 className="m-0">Register Rack</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <div className="rounded border border-slate-700 p-2">
          <div className="text-xs font-semibold text-slate-300 mb-2">Placement</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Site</div>
              <select
                value={siteSlug}
                onChange={(e) => setSiteSlug(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.slug || s.name}>
                    {s.name} {s.slug ? `(${s.slug})` : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <div className="text-xs text-slate-400">Location (optional)</div>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="">—</option>
                {locations.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.name} {l.slug ? `(${l.slug})` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="rounded border border-slate-700 p-2 mt-3">
          <div className="text-xs font-semibold text-slate-300 mb-2">Rack</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Rack name</div>
              <input
                value={rackName}
                onChange={(e) => setRackName(e.target.value)}
                placeholder="e.g. Rack 1"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Rack slug (optional)</div>
              <input
                value={rackSlug}
                onChange={(e) => setRackSlug(e.target.value)}
                placeholder="auto-generated if empty"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Status</div>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value.toLowerCase())}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="active">active</option>
                <option value="planned">planned</option>
                <option value="reserved">reserved</option>
                <option value="deprecated">deprecated</option>
                <option value="offline">offline</option>
              </select>
            </label>
          </div>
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
              if (!rackName.trim()) return alert("Enter a rack name.");
              if (!siteSlug.trim()) return alert("Pick a site.");
              try {
                const slugRaw = (rackSlug || rackName).trim();
                const normalizedSlug = slugRaw
                  ? slugRaw.toLowerCase().replace(/\s+/g, "-")
                  : undefined;
                const rack = await ensureNetboxRack({
                  site: siteSlug,
                  name: rackName.trim(),
                  slug: normalizedSlug,
                  location_id: locationId ? Number(locationId) : undefined,
                  status: (status || "active").toLowerCase(),
                });
                onCreated?.(rack);
                onClose();
                if (isAlive()) {
                  alert(`Rack ready: ${rack.name}${rack.slug ? ` (${rack.slug})` : ""}`);
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register rack. See console.");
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
