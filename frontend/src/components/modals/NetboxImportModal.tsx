import React, { useEffect, useState } from "react";
import {
  fetchNetboxDevicesBySite,
  importSingleNetboxDeviceToProject,
  type NetboxDevice,
  type NetboxSite,
} from "../../lib/api";
import type { GraphState, MultiCanvasState } from "../../lib/editor";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";
import { getSessionProjectId } from "../../lib/projectSession";

type Props = {
  open: boolean;
  onClose: () => void;
  graph: GraphState;
  setGraph: (g: GraphState) => void;
  onProjectRefresh?: () => void;
  activeCanvasKey: string;
};

const ensureCanvasGraph = (base: GraphState | undefined | null): GraphState => ({
  devices: Array.isArray(base?.devices) ? base?.devices ?? [] : [],
  connections: Array.isArray(base?.connections) ? base?.connections ?? [] : [],
  deviceVertices: Array.isArray(base?.deviceVertices) ? base?.deviceVertices ?? [] : [],
  routes: Array.isArray(base?.routes) ? base?.routes ?? [] : [],
  routeStyle: base?.routeStyle,
  policy: base?.policy,
});

const hydrateGraphsFromProject = (
  projectState: Record<string, any> | null | undefined,
  activeCanvasKey: string,
): { graphs?: MultiCanvasState; activeGraph?: GraphState } | null => {
  const state = projectState || {};
  const graphs = state.graphsByCanvas as MultiCanvasState | undefined;
  if (!graphs || typeof graphs !== "object") return null;
  const masterGraph = ensureCanvasGraph(graphs.master);
  const layers = graphs.layers && typeof graphs.layers === "object" ? graphs.layers : {};
  const activeGraph =
    activeCanvasKey === "master"
      ? masterGraph
      : ensureCanvasGraph((layers as Record<string, GraphState | undefined>)[activeCanvasKey]);
  return {
    graphs: {
      master: masterGraph,
      layers: layers as Record<string, GraphState>,
    },
    activeGraph,
  };
};

export default function NetboxImportModal({
  open,
  onClose,
  graph,
  setGraph,
  onProjectRefresh,
  activeCanvasKey,
}: Props) {
  const isAlive = useSafeAsync();
  const { sites, refreshSites } = useNetboxRegistry();
  const [site, setSite] = useState<string>("");
  const [devices, setDevices] = useState<NetboxDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Load sites when modal opens
  useEffect(() => {
    if (!open) return;
    void refreshSites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshSites]);

  useEffect(() => {
    if (!open) return;
    if (!site && sites.length) {
      setSite(sites[0].slug || sites[0].name);
    }
  }, [open, site, sites]);

  // Load devices when site changes
  useEffect(() => {
    if (!open || !site) return;
    setLoading(true);
    fetchNetboxDevicesBySite(site, 500, { includePorts: true })
      .then((rows) => {
        if (isAlive()) setDevices(rows);
      })
      .finally(() => {
        if (isAlive()) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, site]);

  const toggle = (id: number) => setChecked((c) => ({ ...c, [id]: !c[id] }));

  const filtered = devices.filter((d) => {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    const hay = `${d.name || ""} ${d.device_type?.model || ""} ${d.device_role?.name || ""}`.toLowerCase();
    return hay.includes(needle);
  });

  const importSelected = async () => {
    setError(null);
    const projectId = getSessionProjectId();
    if (!projectId) {
      setError("No active project found for import.");
      return;
    }

    const deviceIds = new Set<number>();
    const addId = (id?: number | null) => {
      if (typeof id === "number") deviceIds.add(id);
    };

    for (const d of devices) {
      if (!checked[d.id]) continue;
      addId(d.id);
      addId(d.parent_device?.id);
      (d.device_bays || []).forEach((bay) => addId(bay.installed_device?.id));
      (d.module_bays || []).forEach((bay) => addId(bay.installed_module?.id));
    }

    if (!deviceIds.size) {
      onClose();
      return;
    }

    setImporting(true);
    const failures: number[] = [];
    let updatedProjectState: Record<string, any> | null = null;

    for (const deviceId of deviceIds) {
      try {
        // Use backend import to ensure full NetBox metadata matches sync behavior.
        const response = await importSingleNetboxDeviceToProject({
          project_id: projectId,
          device_id: deviceId,
          canvas_key: activeCanvasKey,
        });
        if (response?.project?.state) {
          updatedProjectState = response.project.state as Record<string, any>;
        }
      } catch (err) {
        console.error("NetBox import failed for device:", deviceId, err);
        failures.push(deviceId);
      }
    }

    setImporting(false);
    if (updatedProjectState) {
      const hydrated = hydrateGraphsFromProject(updatedProjectState, activeCanvasKey);
      if (hydrated?.graphs) {
        setGraph(hydrated.activeGraph ?? graph);
      }
      onProjectRefresh?.();
    } else {
      onProjectRefresh?.();
    }

    if (failures.length) {
      setError(`Failed to import ${failures.length} device${failures.length > 1 ? "s" : ""}.`);
      return;
    }

    onClose();
  };

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,55)",
        display: "grid",
        placeItems: "center",
        zIndex: 50,
      }}
    >
      <div
        style={{
          width: 720,
          maxHeight: "80vh",
          overflow: "auto",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>NetBox Import</h3>
          <button onClick={onClose} style={{ background: "transparent", color: "#ccc" }}>
            ✕
          </button>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, color: "#cbd5e1" }}>Site</label>
          <select
            value={site}
            onChange={(e) => setSite(e.target.value)}
            style={{
              display: "block",
              marginTop: 6,
              width: "100%",
              background: "#0f172a",
              color: "white",
              border: "1px solid #334155",
              borderRadius: 8,
              padding: "8px 10px",
            }}
          >
            {sites.map((s) => (
              <option key={s.id} value={s.slug || s.name}>
                {s.name} {s.slug ? `(${s.slug})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div style={{ borderTop: "1px solid #1f2a44", paddingTop: 10 }}>
          <div>
            <label style={{ fontSize: 12, color: "#cbd5e1" }}>Search</label>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by name, model, role…"
              style={{
                display: "block",
                marginTop: 6,
                width: "100%",
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            />
          </div>

          <div style={{ borderTop: "1px solid #1f2a44", paddingTop: 10 }}>
            {loading ? (
              <div>Loading devices…</div>
            ) : filtered.length === 0 ? (
              <div>No devices match your filter.</div>
            ) : (
              <div className="space-y-1">
                {filtered.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!checked[d.id]}
                      onChange={() => toggle(d.id)}
                    />
                    <span className="text-slate-200">{d.name}</span>
                    <span className="text-slate-400">• {d.device_type?.model || ""}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {error ? (
            <div style={{ marginTop: 10, color: "#f87171", fontSize: 12 }}>{error}</div>
          ) : null}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button
              onClick={onClose}
              className="px-3 py-2 rounded"
              style={{ background: "#1f2937", border: "1px solid #334155" }}
              disabled={importing}
            >
              Cancel
            </button>
            <button
              onClick={importSelected}
              className="px-3 py-2 rounded"
              style={{ background: "#16a34a", border: "1px solid #046a28" }}
              disabled={importing}
            >
              {importing ? "Importing..." : "Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
