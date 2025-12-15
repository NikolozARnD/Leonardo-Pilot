import React, { useEffect, useState } from "react";
import { ensureNetboxSite, ensureNetboxLocation } from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (loc: { id?: number; name: string; slug?: string }) => void;
};

export default function RegistryLocationModal({ open, onClose, onCreated }: Props) {
  const isAlive = useSafeAsync();
  const { sites, refreshSites, refreshLocations } = useNetboxRegistry();

  const [mode, setMode] = useState<"select" | "custom">("select");
  const [siteSlug, setSiteSlug] = useState<string>("");
  const [customSiteName, setCustomSiteName] = useState<string>("");

  const [locName, setLocName] = useState("");
  const [locSlug, setLocSlug] = useState("");
  const siteMissing = typeof siteSlug !== "string" || !siteSlug.trim();

  useEffect(() => {
    if (!open) return;
    refreshSites().then((s) => {
      if (!isAlive()) return;
      if (!siteSlug && (s?.length ?? 0) > 0) {
        setSiteSlug(s[0].slug || s[0].name);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!siteSlug && sites.length) {
      setSiteSlug(sites[0].slug || sites[0].name || "");
    }
  }, [open, siteSlug, sites]);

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
          <h3 className="m-0">Register Location</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        <div className="rounded border border-slate-700 p-2">
          <div className="text-xs font-semibold text-slate-300 mb-2">Site</div>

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
                <div className="text-xs text-slate-400">Site</div>
              <select
                value={siteSlug}
                onChange={(e) => setSiteSlug(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                onFocus={() => refreshSites()}
                onMouseDown={() => refreshSites()}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.slug || s.name}>
                    {s.name} {s.slug ? `(${s.slug})` : ""}
                  </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block">
                <div className="text-xs text-slate-400">Custom site name</div>
                <input
                  value={customSiteName}
                  onChange={(e) => setCustomSiteName(e.target.value)}
                  placeholder="e.g. Studio A"
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              </label>
            )}
          </div>
          {mode === "select" && siteMissing && (
            <div className="text-xs text-amber-400 mt-2">Select site first.</div>
          )}
        </div>

        <div className="rounded border border-slate-700 p-2 mt-3">
          <div className="text-xs font-semibold text-slate-300 mb-2">Location</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Location name</div>
              <input
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                placeholder="e.g. Rack Row A"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-400">Slug (optional)</div>
              <input
                value={locSlug}
                onChange={(e) => setLocSlug(e.target.value)}
                placeholder="auto-generated if empty"
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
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
              if (!locName.trim()) return alert("Enter a location name.");
              try {
                const siteSel =
                  mode === "select" ? siteSlug || "" : customSiteName || "";
                const siteKey = typeof siteSel === "string" ? siteSel.trim() : "";
                if (!siteKey) return alert("Pick or enter a site.");

                // Ensure site (custom mode) then ensure location
                const siteEnsured =
                  mode === "select"
                    ? { slug: siteKey, name: siteKey }
                    : await ensureNetboxSite(siteSel.trim(), undefined);

                const resolvedSiteKey = siteEnsured.slug || siteEnsured.name;
                const loc = await ensureNetboxLocation(
                  resolvedSiteKey,
                  locName.trim(),
                  locSlug.trim() || undefined
                );
                await refreshSites({ force: true });
                const updatedLocations = await refreshLocations(resolvedSiteKey, { force: true });
                if (loc?.id && Array.isArray(updatedLocations)) {
                  setSiteSlug(resolvedSiteKey);
                }
                onCreated?.(loc);
                onClose();
                if (isAlive()) {
                  alert(
                    `Location ready: ${loc.name}${
                      loc.slug ? ` (${loc.slug})` : ""
                    } @ ${resolvedSiteKey}`
                  );
                }
              } catch (e) {
                console.error(e);
                if (isAlive()) alert("Failed to register location. See console.");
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
