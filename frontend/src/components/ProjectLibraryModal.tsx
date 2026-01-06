import React, { useEffect, useRef, useState } from "react";
import {
  getProject,
  importProjectFromJSON,
  listProjects,
  deleteProject,
  updateProject,
  type ProjectDTO,
  type ProjectSummary,
} from "../lib/projects";

function formatTs(ts?: string | null) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this project? This cannot be undone.")) return;
    setError(null);
    try {
      await deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setSelectedId((prev) => (prev === id ? null : prev));
    } catch (err: any) {
      setError(err?.message || "Delete failed");
    }
  }
}

type Props = {
  open: boolean;
  onClose: () => void;
  onOpen: (project: ProjectDTO) => void;
};

export default function ProjectLibraryModal({ open, onClose, onOpen }: Props) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"library" | "import">("library");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab("library");
    setError(null);
    refresh();
  }, [open]);

  async function refresh() {
    setLoading(true);
    try {
      const rows = await listProjects(true);
      setProjects(rows || []);
      if (rows?.length) setSelectedId(rows[0].id);
    } catch (err: any) {
      setError(err?.message || "Failed to load projects");
    } finally {
      setLoading(false);
    }
  }

  async function handleOpenProject() {
    if (!selectedId) return;
    setError(null);
    try {
      const proj = await getProject(selectedId);
      onOpen(proj);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to open project");
    }
  }

  async function handleRename(id: string) {
    const name = prompt("New project name:");
    if (!name) return;
    setError(null);
    try {
      const updated = await updateProject(id, { name });
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, name: updated.name || name, updatedAt: updated.updatedAt } : p))
      );
    } catch (err: any) {
      setError(err?.message || "Rename failed");
    }
  }

  async function onFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const proj = await importProjectFromJSON(file);
      onOpen(proj);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Import failed");
    } finally {
      e.target.value = "";
    }
  }

  if (!open) return null;

  const selected = projects.find((p) => p.id === selectedId);
  const summaryText = selected?.stateSummary
    ? `${selected.stateSummary.deviceCount ?? 0} devices / ${selected.stateSummary.connectionCount ?? 0} connections`
    : "";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "grid",
        placeItems: "center",
        zIndex: 70,
      }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-lg shadow-xl w-[800px] max-w-[95vw] max-h-[90vh] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <button
              className={`px-3 py-1 rounded ${tab === "library" ? "bg-slate-800 text-white" : "bg-slate-900 text-slate-300"}`}
              onClick={() => setTab("library")}
            >
              Project Library
            </button>
            <button
              className={`px-3 py-1 rounded ${tab === "import" ? "bg-slate-800 text-white" : "bg-slate-900 text-slate-300"}`}
              onClick={() => setTab("import")}
            >
              Import from JSON
            </button>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">✕</button>
        </div>

        {tab === "library" ? (
          <div className="p-4 space-y-3">
            {error ? <div className="text-sm text-red-400">{error}</div> : null}
            <div className="overflow-auto max-h-[60vh] border border-slate-800 rounded">
              <table className="w-full text-sm">
                <thead className="bg-slate-900 text-slate-300">
                  <tr>
                    <th className="text-left p-2">Name</th>
                    <th className="text-left p-2">Owner</th>
                    <th className="text-left p-2">Updated</th>
                    <th className="text-left p-2">Summary</th>
                    <th className="p-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr
                      key={p.id}
                      className={`border-t border-slate-800 hover:bg-slate-900 cursor-pointer ${selectedId === p.id ? "bg-slate-900" : ""}`}
                      onClick={() => setSelectedId(p.id)}
                    >
                      <td className="p-2">{p.name || "Untitled Project"}</td>
                      <td className="p-2">{p.ownerId || "-"}</td>
                      <td className="p-2 text-slate-300">{formatTs(p.updatedAt)}</td>
                      <td className="p-2 text-slate-300">
                        {p.stateSummary
                          ? `${p.stateSummary.deviceCount ?? 0} devices / ${p.stateSummary.connectionCount ?? 0} connections`
                          : ""}
                      </td>
                      <td className="p-2 text-right">
                        <button
                          className="text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRename(p.id);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          className="ml-2 text-xs px-2 py-1 rounded bg-red-800 hover:bg-red-700"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(p.id);
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!projects.length && !loading ? (
                    <tr>
                      <td colSpan={5} className="p-3 text-center text-slate-400">
                        No projects available.
                      </td>
                    </tr>
                  ) : null}
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="p-3 text-center text-slate-400">
                        Loading…
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between">
              <div className="text-sm text-slate-300">
                {selected ? (
                  <>
                    <span className="font-semibold">{selected.name || "Untitled Project"}</span>
                    {summaryText ? <span className="ml-2 text-slate-400">{summaryText}</span> : null}
                  </>
                ) : (
                  "Select a project to open"
                )}
              </div>
              <button
                className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={handleOpenProject}
                disabled={!selectedId}
              >
                Open
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            {error ? <div className="text-sm text-red-400">{error}</div> : null}
            <p className="text-sm text-slate-300">Import a Leonardo project JSON file.</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={onFilePicked}
              className="block text-sm text-slate-200"
            />
          </div>
        )}
      </div>
    </div>
  );
}
