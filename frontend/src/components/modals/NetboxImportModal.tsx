import React, { useEffect, useState } from "react";
import { fetchNetboxDevicesBySite, type NetboxSite, type NetboxDevice } from "../../lib/api";
import type { GraphState, Device } from "../../lib/editor";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

type Props = {
  open: boolean;
  onClose: () => void;
  graph: GraphState;
  setGraph: (g: GraphState) => void;
};

export default function NetboxImportModal({ open, onClose, graph, setGraph }: Props) {
  const isAlive = useSafeAsync();
  const { sites, refreshSites } = useNetboxRegistry();
  const [site, setSite] = useState<string>("");
  const [devices, setDevices] = useState<NetboxDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [q, setQ] = useState("");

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
    // existing device names to avoid duplicates
    const existing = new Set(graph.devices.map((d) => String(d.id)));
    let i = 0,
      x0 = 60,
      y0 = 60,
      dx = 260,
      dy = 160,
      perRow = 4;

    const toAdd: Device[] = [];

    for (const d of devices) {
      if (!checked[d.id]) continue;
      if (!d.name) continue;

      // auto-unique the name if needed
      let base = String(d.name);
      let name = base;
      let k = 2;
      while (existing.has(name)) name = `${base}-${k++}`;
      existing.add(name);

      const col = i % perRow;
      const row = Math.floor(i / perRow);
      i++;

      const type =
        d.device_role?.slug || (d as any).role?.slug || d.device_type?.model || "device";

      // Build the device shell first
      const dev: Device = {
        id: name,
        type,
        x: x0 + col * dx,
        y: y0 + row * dy,
        w: 200,
        h: 100,
        ports: d.ports || [],
        deviceBays: (d.device_bays || []).map((bay) => ({
          id: String(bay.id ?? bay.name ?? ""),
          name: bay.name || String(bay.id ?? "Bay"),
          position: bay.position ?? undefined,
          occupantDeviceId: bay.installed_device?.name,
          netboxId: bay.id ?? undefined,
        })),
        moduleBays: (d.module_bays || []).map((bay) => ({
          id: String(bay.id ?? bay.name ?? ""),
          name: bay.name || String(bay.id ?? "Module Bay"),
          position: bay.position ?? undefined,
          occupantModuleId: bay.installed_module?.name,
          netboxId: bay.id ?? undefined,
        })),
        parentDeviceId: d.parent_device?.name,
        parentBayId: d.device_bay?.id ? String(d.device_bay.id) : d.device_bay?.name,
      };

      toAdd.push(dev);
    }

    if (toAdd.length) {
      setGraph({ ...graph, devices: [...graph.devices, ...toAdd] });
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

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button
              onClick={onClose}
              className="px-3 py-2 rounded"
              style={{ background: "#1f2937", border: "1px solid #334155" }}
            >
              Cancel
            </button>
            <button
              onClick={importSelected}
              className="px-3 py-2 rounded"
              style={{ background: "#16a34a", border: "1px solid #046a28" }}
            >
              Import
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
