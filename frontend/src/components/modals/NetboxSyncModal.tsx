import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type NetboxPreviewSiteSummary,
  type NetboxPreviewSyncSummary,
  type NetboxSyncResult,
} from "../../lib/api";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

type NetboxSyncModalProps = {
  open: boolean;
  onClose: () => void;
  onSynced: (result: NetboxSyncResult) => void | Promise<void>;
};

export default function NetboxSyncModal({ open, onClose, onSynced }: NetboxSyncModalProps) {
  const isAlive = useSafeAsync();
  const [preview, setPreview] = useState<NetboxPreviewSyncSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const selectionInitializedRef = useRef(false);
  const { waitForRegistryCountsAfterSync, isSyncingNetbox } = useNetboxRegistry();

  useEffect(() => {
    if (!open) {
      selectionInitializedRef.current = false;
      setPreview(null);
      setSelected({});
      return;
    }
    selectionInitializedRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    api
      .netboxPreviewSync()
      .then((res) => {
        if (!isAlive()) return;
        setPreview(res);
        if (!selectionInitializedRef.current) {
          const defaults: Record<string, boolean> = {};
          for (const s of res.sites || []) {
            const key = siteKey(s);
            if (key) defaults[key] = true;
          }
          setSelected(defaults);
          selectionInitializedRef.current = true;
        }
      })
      .catch((e: any) => {
        if (!isAlive()) return;
        setError(e?.message || "Unable to load NetBox preview");
      })
      .finally(() => {
        if (isAlive()) setLoading(false);
      });
  }, [open, isAlive]);

  if (!open) return null;

  const toggle = (site: NetboxPreviewSiteSummary) => {
    const key = siteKey(site);
    if (!key) return;
    setSelected((curr) => ({ ...curr, [key]: !curr[key] }));
  };

  const toggleAll = (value: boolean) => {
    if (!preview?.sites) return;
    const next: Record<string, boolean> = {};
    for (const s of preview.sites) {
      const key = siteKey(s);
      if (key) next[key] = value;
    }
    setSelected(next);
  };

  const selectedRows = useMemo(
    () => preview?.sites.filter((s) => selected[siteKey(s) || ""]) ?? [],
    [preview?.sites, selected],
  );

  const computeExpectedRegistryCounts = () => {
    return selectedRows.reduce(
      (acc, row) => {
        acc.sites += 1;
        acc.locations += row.counts.locations ?? 0;
        acc.racks += row.counts.racks ?? 0;
        return acc;
      },
      { sites: 0, locations: 0, racks: 0 },
    );
  };

  const handleImport = async () => {
    if (!preview) return;
    const siteSlugs = selectedRows
      .map((s) => s.site.slug || s.site.name)
      .filter(Boolean) as string[];
    if (!siteSlugs.length) return;
    setIsImporting(true);
    setError(null);
    try {
      const expected = computeExpectedRegistryCounts();
      const result = await api.netboxSync({ siteSlugs });
      await waitForRegistryCountsAfterSync({
        sites: expected.sites,
        locations: expected.locations,
        racks: expected.racks,
      });
      await onSynced(result);
      onClose();
    } catch (e: any) {
      console.warn("NetBox sync failed", e);
      setError(e?.message || "NetBox sync failed");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="w-[720px] max-h-[80vh] overflow-auto rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-lg">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Sync NetBox</h3>
          <button
            className="text-slate-300 hover:text-white"
            onClick={onClose}
            disabled={isImporting}
            type="button"
          >
            ✕
          </button>
        </div>

        {loading ? <div className="text-slate-200">Loading preview…</div> : null}
        {error ? <div className="mb-3 rounded bg-red-800/60 px-3 py-2 text-sm text-red-100">{error}</div> : null}

        {!loading && preview ? (
          <>
            <div className="mb-3 flex items-center justify-between text-sm text-slate-200">
              <div className="flex gap-3">
                <button
                  className="rounded border border-slate-600 px-2 py-1 hover:bg-slate-800"
                  onClick={() => toggleAll(true)}
                  type="button"
                >
                  Select all
                </button>
                <button
                  className="rounded border border-slate-600 px-2 py-1 hover:bg-slate-800"
                  onClick={() => toggleAll(false)}
                  type="button"
                >
                  Deselect all
                </button>
              </div>
              <div className="text-xs text-slate-400">
                Totals: sites {preview.totals.sites}, locations {preview.totals.locations}, racks{" "}
                {preview.totals.racks}, devices {preview.totals.devices}, cables {preview.totals.cables}
              </div>
            </div>

            <div className="overflow-hidden rounded border border-slate-700">
              <table className="min-w-full text-sm text-slate-100">
                <thead className="bg-slate-800 text-xs uppercase text-slate-300">
                  <tr>
                    <th className="p-2 text-left">Site</th>
                    <th className="p-2 text-right">Locations</th>
                    <th className="p-2 text-right">Racks</th>
                    <th className="p-2 text-right">Devices</th>
                    <th className="p-2 text-right">Cables</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sites.map((site) => {
                    const key = siteKey(site);
                    const checked = key ? selected[key] : false;
                    return (
                      <tr key={key || site.site.slug || site.site.name} className="border-t border-slate-800">
                        <td className="p-2">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              className="accent-emerald-500"
                              checked={checked}
                              onChange={() => toggle(site)}
                              disabled={isImporting}
                            />
                            <span>
                              {site.site.name || site.site.slug || site.site.id}
                              {site.site.slug ? <span className="text-xs text-slate-400"> ({site.site.slug})</span> : null}
                            </span>
                          </label>
                        </td>
                        <td className="p-2 text-right">{site.counts.locations}</td>
                        <td className="p-2 text-right">{site.counts.racks}</td>
                        <td className="p-2 text-right">{site.counts.devices}</td>
                        <td className="p-2 text-right">{site.counts.cables}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {(isImporting || isSyncingNetbox) && (
          <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
            <span className="inline-block h-3 w-3 animate-spin rounded-full border border-slate-600 border-t-transparent" />
            <span>
              Syncing NetBox and waiting for registry counts to match (sites / locations / racks)…
            </span>
          </div>
        )}

        <div className="mt-4 flex justify-end gap-3">
          <button
            className="rounded border border-slate-600 px-3 py-1 text-slate-200 hover:bg-slate-800"
            onClick={onClose}
            type="button"
            disabled={isImporting || isSyncingNetbox}
          >
            Cancel
          </button>
          <button
            className="rounded bg-emerald-600 px-4 py-1 text-white hover:bg-emerald-500 disabled:opacity-50"
            onClick={handleImport}
            type="button"
            disabled={
              isImporting ||
              isSyncingNetbox ||
              !preview ||
              preview.sites.every((s) => !selected[siteKey(s) || ""])
            }
          >
            {isImporting || isSyncingNetbox ? "Importing…" : "Import"}
          </button>
        </div>
      </div>
    </div>
  );
}

function siteKey(site: NetboxPreviewSiteSummary): string | null {
  return (site.site.slug || site.site.name || String(site.site.id || "")).trim() || null;
}
