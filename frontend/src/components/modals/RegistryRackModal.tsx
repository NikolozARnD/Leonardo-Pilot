import React, { useEffect, useState } from "react";
import { ensureNetboxRack } from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (
    rack: { id?: number; name: string; slug?: string },
    selection?: { siteSlug?: string; locationId?: number | null },
  ) => void;
  defaultSiteSlug?: string | null;
  defaultLocationId?: string | null;
  defaultRackName?: string | null;
  defaultRackSlug?: string | null;
};

const normalizeSiteKey = (site?: string | null) => {
  const raw = (site || "").trim();
  if (!raw) return "";
  const [slug] = raw.split(":");
  return (slug || raw).trim();
};

const locationMatchesSite = (loc: any, siteSlug?: string) => {
  if (!siteSlug) return true;
  const normalizedSite = normalizeSiteKey(siteSlug).toLowerCase();
  const locSite = loc?.site;
  const locSlug =
    (typeof locSite === "object" ? locSite?.slug : locSite) ||
    (loc as any)?.site_slug ||
    (loc as any)?.siteSlug ||
    null;
  const locName = typeof locSite === "object" ? locSite?.name : null;
  const locSiteId = loc?.site_id ?? (typeof locSite === "object" ? locSite?.id : null);
  return (
    (locSlug && normalizeSiteKey(locSlug).toLowerCase() === normalizedSite) ||
    (locName && locName.trim().toLowerCase() === normalizedSite) ||
    (locSiteId != null && String(locSiteId) === normalizedSite)
  );
};

export default function RegistryRackModal({
  open,
  onClose,
  onCreated,
  defaultSiteSlug,
  defaultLocationId,
  defaultRackName,
  defaultRackSlug,
}: Props) {
  const isAlive = useSafeAsync();
  const {
    sites,
    locations,
    refreshSites,
    refreshLocations,
    refreshRacks,
    locationsLoadedForSiteSlug,
  } = useNetboxRegistry();

  const [siteSlug, setSiteSlug] = useState<string>("");
  const [locationId, setLocationId] = useState<string>("");

  const [rackName, setRackName] = useState<string>(defaultRackName || "");
  const [rackSlug, setRackSlug] = useState<string>(defaultRackSlug || "");
  const [status, setStatus] = useState<string>("active");

  // Update rack name and slug when defaults change
  useEffect(() => {
    if (open && defaultRackName) {
      setRackName(defaultRackName);
    }
  }, [open, defaultRackName]);

  useEffect(() => {
    if (open && defaultRackSlug) {
      setRackSlug(defaultRackSlug);
    }
  }, [open, defaultRackSlug]);

  useEffect(() => {
    if (!open) return;
    refreshSites().then((s) => {
      if (!isAlive()) return;
      const preferredSite =
        defaultSiteSlug ||
        siteSlug ||
        (s && s.length ? s[0].slug || s[0].name || "" : "");
      if (preferredSite) setSiteSlug(preferredSite);
    });
  }, [defaultSiteSlug, open, refreshSites, siteSlug, isAlive]);

  useEffect(() => {
    if (!open) return;
    if (siteSlug && locationsLoadedForSiteSlug !== normalizeSiteKey(siteSlug)) {
      void refreshLocations(siteSlug);
    }
  }, [open, refreshLocations, siteSlug, locationsLoadedForSiteSlug]);

  useEffect(() => {
    if (!open) return;
    if (defaultLocationId != null) {
      setLocationId(String(defaultLocationId));
    }
  }, [defaultLocationId, open]);

  useEffect(() => {
    if (!open || !siteSlug) return;

    if (locationId) {
      if (!locations.length) return;
      const exists = locations.some(
        (loc) => String(loc.id) === locationId && locationMatchesSite(loc, siteSlug),
      );
      if (!exists) setLocationId("");
      return;
    }

    const firstForSite = locations.find((loc) => locationMatchesSite(loc, siteSlug));
    if (firstForSite) setLocationId(String(firstForSite.id));
  }, [locationId, locations, open, siteSlug]);

  const handleSiteChange = (nextSiteSlug: string) => {
    setSiteSlug(nextSiteSlug);
    if (nextSiteSlug && locationsLoadedForSiteSlug !== normalizeSiteKey(nextSiteSlug)) {
      void refreshLocations(nextSiteSlug);
    }
    if (locationId) {
      const stillValid = locations.some(
        (loc) => String(loc.id) === locationId && locationMatchesSite(loc, nextSiteSlug),
      );
      if (!stillValid) setLocationId("");
    }
  };

  const locationOptions = locations.filter((loc) => locationMatchesSite(loc, siteSlug));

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
                onChange={(e) => handleSiteChange(e.target.value)}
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

            <label className="block">
              <div className="text-xs text-slate-400">Location (optional)</div>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                onFocus={() => siteSlug && refreshLocations(siteSlug)}
                onMouseDown={() => siteSlug && refreshLocations(siteSlug)}
              >
                <option value="">—</option>
                {locationOptions.map((l) => (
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
                await refreshRacks(siteSlug, locationId ? Number(locationId) : undefined, {
                  force: true,
                });
                onCreated?.(rack, {
                  siteSlug,
                  locationId: locationId ? Number(locationId) : null,
                });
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
