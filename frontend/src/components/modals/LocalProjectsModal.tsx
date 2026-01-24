import React, { useEffect, useState } from "react";
import { getProject, listProjects, type ProjectDTO, type ProjectSummary } from "../../lib/projects";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpen: (project: ProjectDTO) => void;
};

export default function LocalProjectsModal({ open, onClose, onOpen }: Props) {
  const [rows, setRows] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    refresh();
  }, [open]);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const list = await listProjects();
      setRows(list);
      if (list.length) setSelectedId(list[0].id);
    } catch (err: any) {
      setError(err?.message || "Failed to load projects");
    } finally {
      setLoading(false);
    }
  }

  async function handleOpen() {
    if (!selectedId) return;
    setError(null);
    try {
      const proj = await getProject(selectedId);
      onOpen({ ...proj, storage: "remote" });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to open project");
    }
  }

  if (!open) return null;

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", zIndex: 70 }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-lg shadow-xl w-[700px] max-w-[95vw]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="text-sm font-semibold text-white">Open Project</div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>
        <div className="p-4 space-y-3">
          {error ? <div className="text-sm text-red-400">{error}</div> : null}
          <div className="max-h-[60vh] overflow-auto border border-slate-800 rounded">
            <table className="w-full text-sm">
              <thead className="bg-slate-900 text-slate-300">
                <tr>
                  <th className="text-left p-2">Name</th>
                  <th className="text-left p-2">Source</th>
                  <th className="text-left p-2">Owner</th>
                  <th className="text-left p-2">Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className={`border-t border-slate-800 hover:bg-slate-900 cursor-pointer ${selectedId === row.id ? "bg-slate-900" : ""}`}
                    onClick={() => setSelectedId(row.id)}
                  >
                    <td className="p-2">{row.name || "Untitled Project"}</td>
                    <td className="p-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs ${
                          row.sourceOfTruth === "sotdb"
                            ? "bg-teal-900 text-teal-300"
                            : "bg-blue-900 text-blue-300"
                        }`}
                      >
                        {row.sourceOfTruth === "sotdb" ? "SoT-DB" : "NetBox"}
                      </span>
                    </td>
                    <td className="p-2 text-slate-300">{row.ownerId || "n/a"}</td>
                    <td className="p-2 text-slate-300">{new Date(row.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
                {!rows.length && !loading ? (
                  <tr>
                    <td className="p-3 text-center text-slate-400" colSpan={4}>
                      No projects yet.
                    </td>
                  </tr>
                ) : null}
                {loading ? (
                  <tr>
                    <td className="p-3 text-center text-slate-400" colSpan={4}>
                      Loading…
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between">
            <div className="text-sm text-slate-300">
              {selectedId ? rows.find((r) => r.id === selectedId)?.name : "Select a project"}
            </div>
            <div className="flex items-center gap-2">
              <button
                className="px-3 py-1 rounded bg-slate-800 text-slate-200"
                onClick={refresh}
                disabled={loading}
              >
                Refresh
              </button>
              <button
                className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50"
                onClick={handleOpen}
                disabled={!selectedId}
              >
                Open
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
