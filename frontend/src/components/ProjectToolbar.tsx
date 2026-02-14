// frontend/src/components/ProjectToolbar.tsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { createProject, updateProject, type ProjectDTO, type SourceOfTruth } from "../lib/projects";
import { getSessionProjectId, setSessionProjectId } from "../lib/projectSession";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { useStore } from "../store/useStore";
import LocalProjectsModal from "./modals/LocalProjectsModal";
import ProjectNameModal from "./modals/ProjectNameModal";
import CreateProjectModal from "./modals/CreateProjectModal";
import type { CanvasLayerId } from "../state/editorSlice";
import NetboxSyncModal from "./modals/NetboxSyncModal";
import SotDbPanel from "./SotDbPanel";

type Props = {
  onProjectLoaded?: (p: ProjectDTO) => void; // hydrate your editor with proj.state
  onProjectCleared?: () => void; // clear editor state
  isDirty?: boolean; // optional: warn before New
  getCurrentState?: () => any; // provide your current editor state
  setProjectName?: (name: string) => void; // reflect rename in header
  onOpenMasterCanvas?: () => void; // optional: open master canvas view
  onOpenLayerCanvas?: (layer: CanvasLayerId) => void; // optional: open a layer canvas
  currentProjectName?: string | null;
  currentProjectId?: string | null;
};

type Toast = { message: string; kind: "success" | "error" };

export default function ProjectToolbar({
  onProjectLoaded,
  onProjectCleared,
  isDirty,
  getCurrentState,
  setProjectName,
  onOpenMasterCanvas: _onOpenMasterCanvas,
  onOpenLayerCanvas: _onOpenLayerCanvas,
  currentProjectName,
  currentProjectId,
}: Props) {
  const { refreshAll, locationsLoadedForSiteSlug } = useNetboxRegistry();
  const netboxActivated = useStore((s) => s.ui.netboxActivated);
  const setNetboxActivated = useStore((s) => s.setNetboxActivated);
  const [projectId, setProjectId] = useState<string | null>(getSessionProjectId());
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [nameModal, setNameModal] = useState<null | { mode: "saveAs" | "rename" }>(null);
  const [createProjectModalOpen, setCreateProjectModalOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [syncingNetbox, setSyncingNetbox] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [sotDbPanelOpen, setSotDbPanelOpen] = useState(false);
  const [sotDbNavigateDeviceId, setSotDbNavigateDeviceId] = useState<number | null>(null);
  const toastTimeout = useRef<number | null>(null);
  const currentProjectRef = useRef<ProjectDTO | null>(null);

  // Listen for open-sotdb-device events from App.tsx
  useEffect(() => {
    const handler = (e: Event) => {
      const deviceId = (e as CustomEvent).detail?.deviceId;
      if (typeof deviceId === "number") {
        setSotDbNavigateDeviceId(deviceId);
        setSotDbPanelOpen(true);
      }
    };
    window.addEventListener("open-sotdb-device", handler);
    return () => window.removeEventListener("open-sotdb-device", handler);
  }, []);

  const handleSotDbNavigateHandled = useCallback(() => {
    setSotDbNavigateDeviceId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeout.current) window.clearTimeout(toastTimeout.current);
    };
  }, []);

  useEffect(() => {
    if (currentProjectId && currentProjectId !== projectId) {
      setProjectId(currentProjectId);
      setSessionProjectId(currentProjectId);
    }
  }, [currentProjectId]);

  function showToast(message: string, kind: Toast["kind"] = "success") {
    if (toastTimeout.current) window.clearTimeout(toastTimeout.current);
    setToast({ message, kind });
    toastTimeout.current = window.setTimeout(() => setToast(null), 2500);
  }

  function applyLoadedProject(proj: ProjectDTO, fallbackName: string) {
    setSessionProjectId(proj.id);
    setProjectId(proj.id);
    onProjectLoaded?.(proj);
    setProjectName?.(proj.name || fallbackName);
    currentProjectRef.current = proj;
  }

  async function handleNewConfirmed(name: string, source: SourceOfTruth, opts?: { sotdbSiteId?: number; sotdbLocationIds?: number[] }) {
    if (isDirty && !confirm("Start a new project? Unsaved changes in this tab will be lost.")) {
      return;
    }
    onProjectCleared?.();
    const proj = await createProject(name || "Untitled Project", undefined, source, opts);
    applyLoadedProject(proj, name || "Untitled Project");
    setLibraryOpen(false);
    setCreateProjectModalOpen(false);
    showToast("New project created", "success");
  }

  function handleNew() {
    setCreateProjectModalOpen(true);
  }

  function handleOpen() {
    setLibraryOpen(true);
  }

  async function pushLatestState(id: string) {
    if (!getCurrentState) return;
    try {
      const state = getCurrentState();
      const updated = await updateProject(id, { state });
      currentProjectRef.current = updated;
      showToast("Project saved", "success");
    } catch (e: any) {
      console.warn("updateProject(state) failed:", e);
      showToast(e?.message || "Save failed", "error");
    }
  }

  async function handleSave() {
    const id = projectId || getSessionProjectId();
    if (!id) {
      setNameModal({ mode: "saveAs" });
      return;
    }
    await pushLatestState(id);
  }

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
    <div className="flex items-center gap-2 relative">
      <button
        onClick={handleNew}
        className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs transition-all duration-150 hover:shadow-sm"
        type="button"
      >
        New
      </button>

      <button
        onClick={handleOpen}
        className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs transition-all duration-150 hover:shadow-sm"
        type="button"
      >
        Open…
      </button>

      <button
        onClick={handleSave}
        className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs disabled:opacity-40 transition-all duration-150 hover:shadow-sm"
        type="button"
        disabled={!projectId}
      >
        Save
      </button>

      <button
        onClick={handleSaveAs}
        className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs disabled:opacity-40 transition-all duration-150 hover:shadow-sm"
        type="button"
      >
        Save As…
      </button>

      <button
        onClick={handleRename}
        className="px-2.5 py-1 rounded-lg bg-slate-700/80 hover:bg-slate-600/80 text-xs disabled:opacity-40 transition-all duration-150 hover:shadow-sm"
        type="button"
        disabled={!projectId}
      >
        Rename
      </button>

      <button
        onClick={() => setSotDbPanelOpen(true)}
        className="ml-4 px-2.5 py-1 rounded-lg bg-emerald-700/80 hover:bg-emerald-600/80 text-xs transition-all duration-150 hover:shadow-[0_0_8px_rgba(52,211,153,0.15)]"
        type="button"
      >
        SoT-DB
      </button>

      <div className="inline-flex items-center gap-0.5">
        <button
          onClick={() => {
            if (!netboxActivated) {
              setNetboxActivated(true);
              return;
            }
            setSyncModalOpen(true);
          }}
          className={`px-2.5 py-1 rounded-l-lg text-xs disabled:opacity-40 transition-all duration-150 ${
            netboxActivated
              ? "bg-red-400/90 hover:bg-red-300/90 text-slate-900 hover:shadow-[0_0_8px_rgba(239,68,68,0.2)]"
              : "bg-red-400/40 hover:bg-red-400/60 text-slate-200"
          }`}
          type="button"
          disabled={syncingNetbox}
          title={netboxActivated ? "Sync from NetBox" : "Click to activate NetBox features"}
        >
          {syncingNetbox ? "Syncing…" : netboxActivated ? "Sync NetBox" : "🔒 Sync NetBox"}
        </button>
        {netboxActivated && (
          <button
            onClick={() => setNetboxActivated(false)}
            className="px-1.5 py-1 rounded-r-lg text-xs bg-red-400/90 hover:bg-red-300/90 text-slate-900 transition-all duration-150 border-l border-red-500/30"
            type="button"
            title="Lock NetBox features"
          >
            🔒
          </button>
        )}
      </div>

      <LocalProjectsModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onOpen={(proj) => {
          applyLoadedProject(proj, proj.name || "Imported Project");
          setLibraryOpen(false);
        }}
      />
      <CreateProjectModal
        open={createProjectModalOpen}
        onClose={() => setCreateProjectModalOpen(false)}
        onConfirm={async (name, source, opts) => {
          try {
            await handleNewConfirmed(name, source, opts);
          } catch (e: any) {
            console.warn("Create project failed", e);
            showToast(e?.message || "Create project failed", "error");
          }
        }}
      />
      <ProjectNameModal
        open={!!nameModal}
        title={nameModal?.mode === "rename" ? "Rename project" : "Save project as"}
        defaultName={currentProjectName || "Untitled Project"}
        confirmLabel={nameModal?.mode === "rename" ? "Rename" : "Save"}
        onClose={() => setNameModal(null)}
        onConfirm={async (name) => {
          const id = projectId || getSessionProjectId();
          try {
            if (nameModal?.mode === "saveAs") {
              const state = getCurrentState ? getCurrentState() : undefined;
              const created = await createProject(name, state);
              applyLoadedProject(created, name);
              showToast("Project saved", "success");
              setNameModal(null);
              return;
            }
            if (nameModal?.mode === "rename" && id) {
              const proj = await updateProject(id, { name });
              applyLoadedProject(proj, name);
              showToast("Project renamed", "success");
              setNameModal(null);
            }
          } catch (e: any) {
            console.warn("Project action failed", e);
            showToast(e?.message || "Project action failed", "error");
          }
        }}
      />

      {toast
        ? createPortal(
            <div
              className={`fixed right-4 top-4 z-50 px-3 py-2 rounded text-xs shadow-lg ${toast.kind === "error" ? "bg-red-700 text-white" : "bg-emerald-700 text-white"}`}
            >
              {toast.message}
            </div>,
            document.body,
          )
        : null}
      <NetboxSyncModal
        open={syncModalOpen}
        onClose={() => {
          if (!syncingNetbox) setSyncModalOpen(false);
        }}
        onSynced={async (result) => {
          setSyncingNetbox(true);
          try {
            await refreshAll({ force: true, siteSlug: locationsLoadedForSiteSlug ?? undefined });

            const parts = [
              `sites ${result.sites ?? 0}`,
              `locations ${result.locations ?? 0}`,
              `racks ${result.racks ?? 0}`,
              `manufacturers ${result.manufacturers ?? 0}`,
              `roles ${result.device_roles ?? result.roles ?? 0}`,
              `device types ${result.device_types ?? 0}`,
              result.devices != null ? `devices ${result.devices}` : null,
              result.cables != null ? `cables ${result.cables}` : null,
            ].filter(Boolean);

            showToast(`Synced: ${parts.join(", ")}`, "success");
          } catch (e: any) {
            console.warn("NetBox sync refresh failed", e);
            showToast(e?.message || "NetBox sync failed", "error");
          } finally {
            setSyncingNetbox(false);
            setSyncModalOpen(false);
          }
        }}
      />
      <SotDbPanel
        open={sotDbPanelOpen}
        onClose={() => setSotDbPanelOpen(false)}
        navigateToDeviceId={sotDbNavigateDeviceId}
        onNavigateHandled={handleSotDbNavigateHandled}
        projectSotdbSiteId={currentProjectRef.current?.sotdbSiteId}
        projectSotdbLocationIds={currentProjectRef.current?.sotdbLocationIds}
      />
    </div>
  );
}
