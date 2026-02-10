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
import type { LayerId } from "../state/editorSlice";
import NetboxSyncModal from "./modals/NetboxSyncModal";
import SotDbPanel from "./SotDbPanel";

type Props = {
  onProjectLoaded?: (p: ProjectDTO) => void; // hydrate your editor with proj.state
  onProjectCleared?: () => void; // clear editor state
  isDirty?: boolean; // optional: warn before New
  getCurrentState?: () => any; // provide your current editor state
  setProjectName?: (name: string) => void; // reflect rename in header
  onOpenMasterCanvas?: () => void; // optional: open master canvas view
  onOpenLayerCanvas?: (layer: LayerId) => void; // optional: open a layer canvas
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

  const tbBtnStyle: React.CSSProperties = {
    borderRadius: 0,
    background: "transparent",
    border: "1px solid rgba(148,163,184,0.08)",
    padding: "6px 14px",
    fontSize: 11,
    fontWeight: 500,
    color: "#94a3b8",
    cursor: "pointer",
    transition: "all 120ms ease",
  };
  const tbBtnHover = "hover:border-sky-500/25 hover:shadow-[0_0_6px_rgba(56,189,248,0.08)] hover:text-slate-200";

  return (
    <div className="flex items-center gap-2 relative">
      <button
        onClick={handleNew}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={tbBtnStyle}
        type="button"
      >
        New
      </button>

      <button
        onClick={handleOpen}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={tbBtnStyle}
        type="button"
      >
        Open…
      </button>

      <button
        onClick={handleSave}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={tbBtnStyle}
        type="button"
        disabled={!projectId}
      >
        Save
      </button>

      <button
        onClick={handleSaveAs}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={tbBtnStyle}
        type="button"
      >
        Save As…
      </button>

      <button
        onClick={handleRename}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={tbBtnStyle}
        type="button"
        disabled={!projectId}
      >
        Rename
      </button>

      <button
        onClick={() => setSotDbPanelOpen(true)}
        className={`disabled:opacity-50 ${tbBtnHover}`}
        style={{ ...tbBtnStyle, borderLeft: "3px solid #10b981", marginLeft: 12 }}
        type="button"
      >
        SoT-DB
      </button>

      <button
        onClick={() => {
          if (!netboxActivated) {
            setNetboxActivated(true);
            return;
          }
          setSyncModalOpen(true);
        }}
        className="disabled:opacity-50"
        style={{
          ...tbBtnStyle,
          borderLeft: "3px solid #ef4444",
          color: netboxActivated ? "#fca5a5" : "#94a3b8",
        }}
        type="button"
        disabled={syncingNetbox}
        title={netboxActivated ? "Sync from NetBox" : "Click to activate NetBox features"}
      >
        {syncingNetbox ? "Syncing…" : netboxActivated ? "Sync NetBox" : "Sync NetBox"}
      </button>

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
