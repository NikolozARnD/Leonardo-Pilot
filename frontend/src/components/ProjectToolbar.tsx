// frontend/src/components/ProjectToolbar.tsx
import React, { useState } from "react";
import {
  createProject,
  exportProject,
  deleteProject,
  updateProject,
  type ProjectDTO,
} from "../lib/projects";
import { getSessionProjectId, setSessionProjectId } from "../lib/projectSession";
import ProjectLibraryModal from "./ProjectLibraryModal";
import type { LayerId } from "../state/editorSlice";

type Props = {
  onProjectLoaded?: (p: ProjectDTO) => void; // hydrate your editor with proj.state
  onProjectCleared?: () => void;             // clear editor state
  isDirty?: boolean;                          // optional: warn before New
  getCurrentState?: () => any;                // provide your current editor state
  setProjectName?: (name: string) => void;    // reflect rename in header
  onOpenMasterCanvas?: () => void;            // optional: open master canvas view
  onOpenLayerCanvas?: (layer: LayerId) => void; // optional: open a layer canvas
};

export default function ProjectToolbar({
  onProjectLoaded,
  onProjectCleared,
  isDirty,
  getCurrentState,
  setProjectName,
  onOpenMasterCanvas: _onOpenMasterCanvas,
  onOpenLayerCanvas: _onOpenLayerCanvas,
}: Props) {
  const [projectId, setProjectId] = useState<string | null>(getSessionProjectId());
  const [libraryOpen, setLibraryOpen] = useState(false);

  function applyLoadedProject(proj: ProjectDTO, fallbackName: string) {
    setSessionProjectId(proj.id);
    setProjectId(proj.id);
    onProjectLoaded?.(proj);
    setProjectName?.(proj.name || fallbackName);
  }

  async function handleNew() {
    if (isDirty && !confirm("Start a new project? Unsaved changes in this tab will be lost.")) {
      return;
    }
    const current = getSessionProjectId();
    if (current) {
      try { await deleteProject(current); } catch {}
    }
    const proj = await createProject("Untitled Project");
    setSessionProjectId(proj.id);
    setProjectId(proj.id);
    onProjectCleared?.();        // clear your canvas/editor
    onProjectLoaded?.(proj);     // seed with empty state if needed
    setProjectName?.(proj.name || "Untitled Project");
  }

  function handleOpen() {
    setLibraryOpen(true);
  }

  // Push latest state to server (optional but recommended so export contains newest)
  async function pushLatestState(id: string) {
    if (!getCurrentState) return;
    try {
      const state = getCurrentState();
      await updateProject(id, { state });
    } catch (e) {
      console.warn("updateProject(state) failed:", e);
    }
  }

  // Save (uses current name). Downloads JSON; name derived from server or local fallback.
  async function handleSave() {
    const id = projectId || getSessionProjectId();
    if (!id) {
      alert("No project in this tab. Create or open a project first.");
      return;
    }
    await pushLatestState(id);

    const proj = await exportProject(id); // includes the latest name/state
    const filename = `${(proj.name || "Leonardo Project").replace(/[\\/:*?"<>|]+/g, "_")}.json`;

    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Save As… (lets user provide a name, stores it, then downloads)
  async function handleSaveAs() {
    const id = projectId || getSessionProjectId();
    if (!id) {
      alert("No project in this tab. Create or open a project first.");
      return;
    }
    const name = prompt("Project name:");
    if (!name) return;

    // 1) push name + state to server (so export reflects the new name)
    try {
      const patch: Partial<ProjectDTO> = { name };
      if (getCurrentState) (patch as any).state = getCurrentState();
      const updated = await updateProject(id, patch as any);
      setProjectName?.(updated.name || name);
    } catch (e) {
      console.warn("updateProject(name/state) failed:", e);
      // continue anyway; we'll still download with the chosen name
    }

    // 2) export and download with that name (even if server update failed)
    const proj = await exportProject(id);
    const fname = `${(name || proj.name || "Leonardo Project").replace(/[\\/:*?"<>|]+/g, "_")}.json`;

    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fname;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRename() {
    const id = projectId || getSessionProjectId();
    if (!id) {
      alert("No project in this tab. Create or open a project first.");
      return;
    }
    const name = prompt("New project name:");
    if (!name) return;
    try {
      const proj = await updateProject(id, { name });
      setProjectName?.(proj.name || name);
    } catch {
      alert("Rename failed");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={handleNew}
        className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs"
        type="button"
      >
        New
      </button>

      <button
        onClick={handleOpen}
        className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs"
        type="button"
      >
        Open…
      </button>

      <button
        onClick={handleSave}
        className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs disabled:opacity-50"
        type="button"
        disabled={!projectId}
      >
        Save
      </button>

      <button
        onClick={handleSaveAs}
        className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs disabled:opacity-50"
        type="button"
        disabled={!projectId}
      >
        Save As…
      </button>

      <button
        onClick={handleRename}
        className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs disabled:opacity-50"
        type="button"
        disabled={!projectId}
      >
        Rename
      </button>

      <ProjectLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onOpen={(proj) => {
          applyLoadedProject(proj, proj.name || "Imported Project");
          setLibraryOpen(false);
        }}
      />
    </div>
  );
}
