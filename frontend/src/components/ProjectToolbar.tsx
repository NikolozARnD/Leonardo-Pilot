// frontend/src/components/ProjectToolbar.tsx
import React, { useRef, useState } from "react";
import {
  deleteProject,
  updateProject,
  type ProjectDTO,
} from "../lib/projects";
import { getSessionProjectId, setSessionProjectId } from "../lib/projectSession";
import {
  createLocalProject,
  renameLocalProject,
  saveLocalProject,
} from "../lib/localProjects";
import LocalProjectsModal from "./modals/LocalProjectsModal";
import ProjectNameModal from "./modals/ProjectNameModal";
import type { LayerId } from "../state/editorSlice";

type Props = {
  onProjectLoaded?: (p: ProjectDTO) => void; // hydrate your editor with proj.state
  onProjectCleared?: () => void;             // clear editor state
  isDirty?: boolean;                          // optional: warn before New
  getCurrentState?: () => any;                // provide your current editor state
  setProjectName?: (name: string) => void;    // reflect rename in header
  onOpenMasterCanvas?: () => void;            // optional: open master canvas view
  onOpenLayerCanvas?: (layer: LayerId) => void; // optional: open a layer canvas
  projectStorage?: "remote" | "local";
  currentProjectName?: string | null;
};

export default function ProjectToolbar({
  onProjectLoaded,
  onProjectCleared,
  isDirty,
  getCurrentState,
  setProjectName,
  onOpenMasterCanvas: _onOpenMasterCanvas,
  onOpenLayerCanvas: _onOpenLayerCanvas,
  projectStorage,
  currentProjectName,
}: Props) {
  const [projectId, setProjectId] = useState<string | null>(getSessionProjectId());
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [nameModal, setNameModal] = useState<null | { mode: "new" | "saveAs" | "rename" }>(null);
  const currentProjectRef = useRef<ProjectDTO | null>(null);

  function applyLoadedProject(proj: ProjectDTO, fallbackName: string) {
    setSessionProjectId(proj.id);
    setProjectId(proj.id);
    onProjectLoaded?.(proj);
    setProjectName?.(proj.name || fallbackName);
    currentProjectRef.current = proj;
  }

  async function handleNewConfirmed(name: string) {
    if (isDirty && !confirm("Start a new project? Unsaved changes in this tab will be lost.")) {
      return;
    }
    const current = getSessionProjectId();
    if (current && projectStorage === "remote") {
      try { await deleteProject(current); } catch {}
    }
    const proj = await createLocalProject(name || "Untitled Project");
    setSessionProjectId(proj.id);
    setProjectId(proj.id);
    currentProjectRef.current = proj;
    onProjectCleared?.();
    onProjectLoaded?.(proj);
    setProjectName?.(proj.name || name || "Untitled Project");
    setLibraryOpen(false);
  }

  function handleNew() {
    setNameModal({ mode: "new" });
  }

  function handleOpen() {
    setLibraryOpen(true);
  }

  // Push latest state to server (optional but recommended so export contains newest)
  async function pushLatestState(id: string) {
    if (!getCurrentState) return;
    try {
      const state = getCurrentState();
      if (projectStorage === "local") {
        const base = currentProjectRef.current || ({ id, name: currentProjectName || "Untitled Project", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), state } as any);
        const saved = await saveLocalProject(id, { ...base, state } as any);
        currentProjectRef.current = saved;
      } else {
        await updateProject(id, { state });
      }
    } catch (e) {
      console.warn("updateProject(state) failed:", e);
    }
  }

  // Save (uses current name). Downloads JSON; name derived from server or local fallback.
  async function handleSave() {
    const id = projectId || getSessionProjectId();
    if (!id || projectStorage !== "local") {
      setNameModal({ mode: "saveAs" });
      return;
    }
    await pushLatestState(id);
  }

  // Save As… (lets user provide a name, stores it, then downloads)
  function handleSaveAs() {
    setNameModal({ mode: "saveAs" });
  }

  async function handleRename() {
    const id = projectId || getSessionProjectId();
    if (!id) {
      alert("No project in this tab. Create or open a project first.");
      return;
    }
    setNameModal({ mode: "rename" });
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

      <LocalProjectsModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onOpen={(proj) => {
          applyLoadedProject({ ...proj, storage: "local" }, proj.name || "Imported Project");
          setLibraryOpen(false);
        }}
      />
      <ProjectNameModal
        open={!!nameModal}
        title={
          nameModal?.mode === "new"
            ? "Create new project"
            : nameModal?.mode === "rename"
              ? "Rename project"
              : "Save project as"
        }
        defaultName={currentProjectName || "Untitled Project"}
        confirmLabel={nameModal?.mode === "rename" ? "Rename" : "Save"}
        onClose={() => setNameModal(null)}
        onConfirm={async (name) => {
          const id = projectId || getSessionProjectId();
          if (nameModal?.mode === "new") {
            await handleNewConfirmed(name);
            setNameModal(null);
            return;
          }
          if (nameModal?.mode === "saveAs") {
            const base = await createLocalProject(name);
            const state = getCurrentState ? getCurrentState() : base.state;
            const saved = await saveLocalProject(base.id, { ...base, name, state } as any);
            applyLoadedProject(saved, name);
            setNameModal(null);
            return;
          }
          if (nameModal?.mode === "rename" && id) {
            if (projectStorage === "local") {
              const renamed = await renameLocalProject(id, name);
              applyLoadedProject(renamed, name);
            } else {
              const proj = await updateProject(id, { name });
              applyLoadedProject(proj, name);
            }
            setNameModal(null);
          }
        }}
      />
    </div>
  );
}
