// frontend/src/components/ConnectionInspector.tsx
import React, { useMemo, useState } from "react";
import { allocateCable, renameCable, type PortEndpoint, type CableRecord } from "../lib/cables";
import { getSessionProjectId } from "../lib/projectSession";

const TYPES = ["SDI","SYNC","RF","IP","AA","PW","KVM","HDMI","USB","SM","MM","HB"] as const;
type ConnType = typeof TYPES[number];

type Endpoint = { deviceId: string; portName?: string | null; portId?: string | null };

type Props = {
  // your connection shape: adapt field names if needed
  conn: {
    id?: string;
    from: Endpoint;    // adapt to your actual graph connection structure
    to: Endpoint;      // same here
    label?: string | null;
    connectionType?: string | null;
  } | null;

  onLabeled: (updated: { label: string; connectionType: string }) => void;
};

export default function ConnectionInspector({ conn, onLabeled }: Props) {
  const [ctype, setCtype] = useState<ConnType>("SDI");
  const [newName, setNewName] = useState("");
  const projectId = getSessionProjectId();

  const disabled = !conn || !projectId;

  const a = useMemo<PortEndpoint | null>(() => {
    if (!conn) return null;
    const p = conn.from || ({} as any);
    return { deviceId: p.deviceId, portName: p.portName ?? undefined, portId: p.portId ?? undefined };
  }, [conn]);

  const b = useMemo<PortEndpoint | null>(() => {
    if (!conn) return null;
    const p = conn.to || ({} as any);
    return { deviceId: p.deviceId, portName: p.portName ?? undefined, portId: p.portId ?? undefined };
  }, [conn]);

  async function doAllocate() {
    if (!projectId || !a || !b) return;
    const rec: CableRecord = await allocateCable(projectId, ctype, a, b);
    onLabeled({ label: rec.label, connectionType: rec.connectionType });
  }

  async function doRename() {
    if (!projectId || !conn?.label) return;
    const clean = (newName || "").toUpperCase().trim();
    if (!clean) return;
    const rec = await renameCable(projectId, conn.label, clean);
    onLabeled({ label: rec.label, connectionType: rec.connectionType });
    setNewName("");
  }

  return (
    <div className="p-3 border-t border-slate-700">
      <div className="text-xs font-semibold text-slate-300 mb-2">Connection</div>

      <div className="space-y-2 text-xs">
        <div>
          <div className="text-slate-400">Type</div>
          <select
            className="w-full bg-slate-800 border border-slate-700 rounded p-1"
            disabled={disabled}
            value={ctype}
            onChange={(e) => setCtype(e.target.value as ConnType)}
          >
            {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={doAllocate}
            className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-50"
          >
            Allocate label
          </button>
          <div className="text-slate-400">
            Current: <span className="text-slate-50">{conn?.label || "—"}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            className="w-32 bg-slate-800 border border-slate-700 rounded p-1"
            placeholder="DV0100"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            disabled={!conn?.label || !projectId}
          />
          <button
            type="button"
            onClick={doRename}
            disabled={!conn?.label || !projectId || !newName}
            className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-50"
          >
            Rename
          </button>
        </div>

        <div className="text-[11px] text-slate-500">
          Tip: SDI uses <code>DV0001</code>, IP uses <code>IP0001</code>, etc. Manual labels must be PREFIX + 4 digits.
        </div>
      </div>
    </div>
  );
}
