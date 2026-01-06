import React, { useEffect, useState } from "react";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

/* =========================================================
   Bulk Assign — Site / Location Modal
   (verbatim move from App.tsx; no logic changes)
========================================================= */

type Payload = {
  mode: "site-select" | "site-custom";
  siteSlug?: string;
  customSiteName?: string;
  locationMode?: "location-none" | "location-select" | "location-custom";
  locationSlug?: string;
  customLocationName?: string;
};

export default function BulkAssignSiteLocationModal({
  open,
  onClose,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  onApply: (payload: Payload) => void;
}) {
  const isAlive = useSafeAsync();

  const {
    sites,
    locations,
    refreshSites,
    refreshLocations,
    locationsLoadedForSiteSlug,
  } = useNetboxRegistry();
  const [siteMode, setSiteMode] = useState<"select" | "custom">("select");
  const [siteSlug, setSiteSlug] = useState<string>("");
  const [customSiteName, setCustomSiteName] = useState("");

  const [locMode, setLocMode] = useState<"none" | "select" | "custom">("none");
  const [locationSlug, setLocationSlug] = useState<string>("");
  const [customLocationName, setCustomLocationName] = useState("");

  // Load sites on open
  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const s = sites.length ? sites : await refreshSites();
        if (!isAlive()) return;
        if (s?.length) setSiteSlug((prev) => prev || s[0].slug || s[0].name);
      } catch {
        /* handled by registry */
      }
    })();
  }, [isAlive, open, refreshSites, sites]);

  useEffect(() => {
    if (!open) return;
    if (!siteSlug && sites.length) {
      setSiteSlug(sites[0].slug || sites[0].name);
    }
  }, [open, siteSlug, sites]);

  // Load locations when site changes AND locMode is "select"
  useEffect(() => {
    if (!open) return;
    if (siteMode !== "select") return;
    if (!siteSlug) return;

    (async () => {
      try {
        const alreadyLoaded =
          locationsLoadedForSiteSlug &&
          (locationsLoadedForSiteSlug === siteSlug || locationsLoadedForSiteSlug === siteSlug.split(":")[0]);
        const rows = alreadyLoaded ? locations : await refreshLocations(siteSlug);
        if (!isAlive()) return;
        if (rows?.length) setLocationSlug(rows[0].slug || rows[0].name);
      } catch {
        /* handled by registry */
      }
    })();
  }, [
    isAlive,
    locations,
    locationsLoadedForSiteSlug,
    open,
    refreshLocations,
    siteMode,
    siteSlug,
  ]);

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 70,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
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
          <h3 className="m-0">Bulk Assign — Site / Location</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-white">
            ✕
          </button>
        </div>

        {/* Site */}
        <div className="rounded border border-slate-700 p-2">
          <div className="text-xs font-semibold text-slate-300 mb-2">Site</div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Mode</div>
              <select
                value={siteMode}
                onChange={(e) => setSiteMode(e.target.value as any)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="select">Select existing</option>
                <option value="custom">Custom …</option>
              </select>
            </label>

            {siteMode === "select" ? (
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
        </div>

        {/* Location */}
        <div className="rounded border border-slate-700 p-2 mt-3">
          <div className="text-xs font-semibold text-slate-300 mb-2">Location</div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <div className="text-xs text-slate-400">Mode</div>
              <select
                value={locMode}
                onChange={(e) => setLocMode(e.target.value as any)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              >
                <option value="none">— none —</option>
                <option value="select">Select</option>
                <option value="custom">Custom </option>
              </select>
            </label>

            {locMode === "select" && (
              <>
                <label className="block">
                  <div className="text-xs text-slate-400">Location</div>
                  <select
                    value={locationSlug}
                    onChange={(e) => setLocationSlug(e.target.value)}
                    className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  >
                    <option value="">— pick —</option>
                    {locations.map((l: any) => (
                      <option key={l.id} value={l.slug || l.name}>
                        {l.name} {l.slug ? `(${l.slug})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div />
              </>
            )}

            {locMode === "custom" && (
              <>
                <label className="block">
                  <div className="text-xs text-slate-400">Custom location name</div>
                  <input
                    value={customLocationName}
                    onChange={(e) => setCustomLocationName(e.target.value)}
                    className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  />
                </label>
                <div className="col-span-2" />
              </>
            )}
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
            onClick={() => {
              const payload: Payload = {
                mode: siteMode === "custom" ? "site-custom" : "site-select",
              };
              if (siteMode === "custom") {
                payload.customSiteName = customSiteName || "";
              } else {
                payload.siteSlug = siteSlug || "";
              }

              if (locMode === "none") {
                payload.locationMode = "location-none";
              } else if (locMode === "select") {
                payload.locationMode = "location-select";
                payload.locationSlug = locationSlug || "";
              } else {
                payload.locationMode = "location-custom";
                payload.customLocationName = customLocationName || "";
              }

              onApply(payload);
              onClose();
            }}
            className="px-3 py-2 rounded bg-green-600 hover:bg-green-700"
          >
            Apply to Selected
          </button>
        </div>
      </div>
    </div>
  );
}
