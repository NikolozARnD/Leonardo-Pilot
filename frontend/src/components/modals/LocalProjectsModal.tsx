import React, { useEffect, useState, useMemo } from "react";
import { deleteProject, getProject, listProjects, type ProjectDTO, type ProjectSummary } from "../../lib/projects";
import { API_ROOT, authHeaders, loadAuthUser } from "../lib/auth";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpen: (project: ProjectDTO) => void;
};

type UserInfo = { id: string; name?: string | null };

export default function LocalProjectsModal({ open, onClose, onOpen }: Props) {
  const [rows, setRows] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>("all");

  // Multi-select state for deletion
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  const currentUser = useMemo(() => loadAuthUser(), []);

  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    setCheckedIds(new Set());
    refresh();
    fetchUsers();
  }, [open]);

  async function fetchUsers() {
    try {
      const res = await fetch(`${API_ROOT}/users/directory`, { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.map((u: any) => ({ id: u.id, name: u.name })));
      }
    } catch {
      // Non-critical - folders still work from project ownerId data
    }
  }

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

  // Toggle a single checkbox
  function toggleChecked(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  // Select all / deselect all (only for visible filtered rows)
  function toggleSelectAll() {
    const visibleIds = filteredRows.map((r) => r.id);
    const allChecked = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.has(id));
    if (allChecked) {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.add(id));
        return next;
      });
    }
  }

  // Delete all checked projects
  async function handleDeleteSelected() {
    if (checkedIds.size === 0) return;
    const count = checkedIds.size;
    if (!confirm(`Delete ${count} project${count > 1 ? "s" : ""}? This cannot be undone.`)) return;

    setDeleting(true);
    setError(null);
    const errors: string[] = [];
    for (const id of checkedIds) {
      try {
        await deleteProject(id);
      } catch (e: any) {
        errors.push(e?.message || `Failed to delete ${id}`);
      }
    }
    if (errors.length) {
      setError(errors.join("; "));
    }
    setCheckedIds(new Set());
    setDeleting(false);
    await refresh();
  }

  // Build folder structure from user list and project owners
  const folders = useMemo(() => {
    const folderList: { id: string; label: string; count: number }[] = [];

    // "All" pseudo-folder
    folderList.push({ id: "all", label: "All Projects", count: rows.length });

    // "Global" folder for projects with no owner
    const globalCount = rows.filter((r) => !r.ownerId).length;
    folderList.push({ id: "__global__", label: "Global", count: globalCount });

    // Build unique user set from both users list and project owners
    const userMap = new Map<string, string>();
    users.forEach((u) => userMap.set(u.id, u.name || u.id));
    rows.forEach((r) => {
      if (r.ownerId && !userMap.has(r.ownerId)) {
        userMap.set(r.ownerId, r.ownerId);
      }
    });

    // Add user folders
    Array.from(userMap.entries())
      .sort((a, b) => a[1].localeCompare(b[1]))
      .forEach(([userId, displayName]) => {
        const count = rows.filter((r) => r.ownerId === userId).length;
        if (count > 0 || users.some((u) => u.id === userId)) {
          folderList.push({ id: userId, label: displayName, count });
        }
      });

    return folderList;
  }, [rows, users]);

  // Filter rows based on active folder
  const filteredRows = useMemo(() => {
    if (activeFolder === "all") return rows;
    if (activeFolder === "__global__") return rows.filter((r) => !r.ownerId);
    return rows.filter((r) => r.ownerId === activeFolder);
  }, [rows, activeFolder]);

  // Compute select-all state for visible rows
  const visibleIds = filteredRows.map((r) => r.id);
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.has(id));
  const someChecked = visibleIds.some((id) => checkedIds.has(id));

  if (!open) return null;

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", zIndex: 70 }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-lg shadow-xl w-[800px] max-w-[95vw]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="text-sm font-semibold text-white">Open Project</div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">&#10005;</button>
        </div>
        <div className="flex" style={{ minHeight: "400px" }}>
          {/* Folder sidebar */}
          <div className="w-48 border-r border-slate-800 p-2 overflow-y-auto">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2 px-2">Folders</div>
            {folders.map((folder) => {
              const isActive = activeFolder === folder.id;
              const isCurrent = folder.id === currentUser?.id;
              return (
                <button
                  key={folder.id}
                  className={`w-full text-left px-2 py-1.5 rounded text-sm mb-0.5 transition-colors ${
                    isActive
                      ? "bg-slate-700 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                  onClick={() => {
                    setActiveFolder(folder.id);
                    setSelectedId(null);
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="truncate">
                      {folder.id === "__global__" ? "Global" : folder.label}
                      {isCurrent ? " (You)" : ""}
                    </span>
                    <span className="text-[10px] text-slate-500 ml-1">{folder.count}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Projects table */}
          <div className="flex-1 p-4 flex flex-col gap-3">
            {error ? <div className="text-sm text-red-400">{error}</div> : null}
            <div className="flex-1 overflow-auto border border-slate-800 rounded">
              <table className="w-full text-sm">
                <thead className="bg-slate-900 text-slate-300 sticky top-0">
                  <tr>
                    <th className="text-left p-2 w-8">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        ref={(el) => {
                          if (el) el.indeterminate = someChecked && !allChecked;
                        }}
                        onChange={toggleSelectAll}
                        className="accent-sky-500 cursor-pointer"
                        title="Select all"
                      />
                    </th>
                    <th className="text-left p-2">Name</th>
                    <th className="text-left p-2">Source</th>
                    <th className="text-left p-2">Owner</th>
                    <th className="text-left p-2">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr
                      key={row.id}
                      className={`border-t border-slate-800 hover:bg-slate-900 cursor-pointer ${selectedId === row.id ? "bg-slate-900" : ""}`}
                      onClick={() => setSelectedId(row.id)}
                      onDoubleClick={() => {
                        setSelectedId(row.id);
                        handleOpen();
                      }}
                    >
                      <td className="p-2 w-8" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checkedIds.has(row.id)}
                          onChange={() => toggleChecked(row.id)}
                          className="accent-sky-500 cursor-pointer"
                        />
                      </td>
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
                      <td className="p-2 text-slate-300">{row.ownerId || "Global"}</td>
                      <td className="p-2 text-slate-300">{new Date(row.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                  {!filteredRows.length && !loading ? (
                    <tr>
                      <td className="p-3 text-center text-slate-400" colSpan={5}>
                        {activeFolder === "all" ? "No projects yet." : "No projects in this folder."}
                      </td>
                    </tr>
                  ) : null}
                  {loading ? (
                    <tr>
                      <td className="p-3 text-center text-slate-400" colSpan={5}>
                        Loading...
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {checkedIds.size > 0 && (
                  <button
                    className="px-3 py-1 rounded bg-red-700 hover:bg-red-600 text-white text-sm disabled:opacity-50"
                    onClick={handleDeleteSelected}
                    disabled={deleting}
                  >
                    {deleting ? "Deleting..." : `Delete (${checkedIds.size})`}
                  </button>
                )}
                <div className="text-sm text-slate-300">
                  {checkedIds.size > 0
                    ? `${checkedIds.size} selected`
                    : selectedId
                      ? filteredRows.find((r) => r.id === selectedId)?.name
                      : "Select a project"}
                </div>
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
    </div>
  );
}
