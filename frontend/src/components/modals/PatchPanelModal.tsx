import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  LuX,
  LuCheck,
  LuCable,
  LuGrid,
  LuTag,
  LuSettings,
  LuServer,
  LuPlus,
  LuSearch,
} from "react-icons/lu";
import type {
  GraphState,
  PatchPanelInsert,
  PatchPanelPortPick,
  PatchPanelPortRef,
  Port,
} from "../../lib/editor";
import { getDeviceUiName } from "../../lib/deviceDisplay";
import { getPortTypeColorFromType, PORT_TYPE_PRESETS } from "../../lib/portTypeStyles";
import { fetchDevicePorts } from "../../lib/api";
import {
  fetchSotDevices,
  fetchSotDevicesByRoleSlug,
  fetchSotRoles,
  updateSotDevice,
  type SotDevice,
  type SotDeviceRole,
} from "../../lib/sotdb";

type PatchPanelModalProps = {
  open: boolean;
  graph: GraphState;
  projectDevices?: GraphState["devices"];
  selectedConnectionIds: Set<string>;
  /** Designated patch panel device ID (set via Cross Points tab) */
  designatedPatchPanelDeviceId?: number | null;
  onClose: () => void;
  onApply: (payload: { patchPanelsByConnection: Record<string, PatchPanelInsert> }) => void;
};

type DraftPort = PatchPanelPortPick;

type CableDraft = {
  in?: DraftPort;
  out?: DraftPort;
  breakT?: number;
  splitLabel?: string | null;
};

const ROWS: Array<"A" | "B"> = ["A", "B"];

type MappingState = {
  mapping: { A: PatchPanelPortPick[]; B: PatchPanelPortPick[] };
  hasMarkers: boolean;
  deviceName?: string;
};

const LEONARDO_DIR_RE = /\[leonardo\][\s\S]*?\bdir\s*=\s*(in|out)\b/i;

// Natural sort function for port names (e.g., SDI 1, SDI 2, SDI 10 instead of SDI 1, SDI 10, SDI 2)
function naturalSortPorts(a: PatchPanelPortPick, b: PatchPanelPortPick): number {
  const nameA = a.netboxPortName ?? String(a.index);
  const nameB = b.netboxPortName ?? String(b.index);
  return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: "base" });
}

function resolvePatchPanelPick(
  ref: PatchPanelPortRef | undefined,
  mapping: MappingState["mapping"]
): PatchPanelPortPick | undefined {
  if (!ref) return undefined;
  if (typeof ref.netboxPortId === "number") {
    const found =
      mapping.A.find((entry) => entry.netboxPortId === ref.netboxPortId) ||
      mapping.B.find((entry) => entry.netboxPortId === ref.netboxPortId);
    if (found) return found;
  }
  const row = ref.row === "A" || ref.row === "B" ? ref.row : null;
  const index = ref.index ?? ref.port;
  if (!row || !index) return undefined;
  const list = row === "A" ? mapping.A : mapping.B;
  return list[index - 1];
}

export default function PatchPanelModal({
  open,
  graph,
  projectDevices,
  selectedConnectionIds,
  designatedPatchPanelDeviceId,
  onClose,
  onApply,
}: PatchPanelModalProps) {
  const selectedConnections = useMemo(
    () => (graph.connections ?? []).filter((c) => selectedConnectionIds.has(c.id)),
    [graph.connections, selectedConnectionIds]
  );

  const [activeCableId, setActiveCableId] = useState<string | null>(null);
  const [editingSide, setEditingSide] = useState<"in" | "out">("in");
  const [patchPanelType, setPatchPanelType] = useState("");
  // Use the designated patch panel device from props (set via Cross Points tab)
  const [patchPanelDeviceId, setPatchPanelDeviceId] = useState<number | null>(designatedPatchPanelDeviceId ?? null);
  const [fetchedPorts, setFetchedPorts] = useState<Port[]>([]);

  // Sync patchPanelDeviceId with designatedPatchPanelDeviceId prop when it changes
  useEffect(() => {
    if (designatedPatchPanelDeviceId !== undefined) {
      setPatchPanelDeviceId(designatedPatchPanelDeviceId);
    }
  }, [designatedPatchPanelDeviceId]);
  const [fetchingPorts, setFetchingPorts] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CableDraft>>({});
  const [labelPrefix, setLabelPrefix] = useState("DV");
  const [startNumber, setStartNumber] = useState(1);

  // SoT DB Patch Panel device selection
  const [ppDevices, setPpDevices] = useState<SotDevice[]>([]);
  const [ppDevicesLoading, setPpDevicesLoading] = useState(false);
  const [ppDeviceSearch, setPpDeviceSearch] = useState("");
  // Add Device as Patch Panel sub-modal
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [allDevices, setAllDevices] = useState<SotDevice[]>([]);
  const [allDevicesLoading, setAllDevicesLoading] = useState(false);
  const [addDeviceSearch, setAddDeviceSearch] = useState("");
  const [patchPanelRoleId, setPatchPanelRoleId] = useState<number | null>(null);

  // Load Patch Panel role devices from SoT DB
  const loadPpDevices = useCallback(async () => {
    setPpDevicesLoading(true);
    try {
      const roles = await fetchSotRoles();
      const ppRole = roles.find((r) => r.slug === "patch-panel");
      if (ppRole) {
        setPatchPanelRoleId(ppRole.id);
        const devices = await fetchSotDevices({ role_id: ppRole.id });
        setPpDevices(devices);
      } else {
        setPpDevices([]);
      }
    } catch (err) {
      console.error("Failed to load patch panel devices:", err);
      setPpDevices([]);
    } finally {
      setPpDevicesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadPpDevices();
    }
  }, [open, loadPpDevices]);

  // Load all devices for the "Add Device" sub-modal
  const loadAllDevices = useCallback(async () => {
    setAllDevicesLoading(true);
    try {
      const devices = await fetchSotDevices();
      setAllDevices(devices);
    } catch (err) {
      console.error("Failed to load all devices:", err);
      setAllDevices([]);
    } finally {
      setAllDevicesLoading(false);
    }
  }, []);

  const handleSetAsPatchPanel = useCallback(async (device: SotDevice) => {
    if (!patchPanelRoleId) return;
    try {
      await updateSotDevice(device.id, { role_id: patchPanelRoleId });
      await loadPpDevices();
      setShowAddDeviceModal(false);
    } catch (err) {
      console.error("Failed to set device as patch panel:", err);
    }
  }, [patchPanelRoleId, loadPpDevices]);

  const handleSelectPpDevice = useCallback((device: SotDevice) => {
    setPatchPanelDeviceId(device.id);
  }, []);

  // Filtered PP devices for search
  const filteredPpDevices = useMemo(() => {
    const q = ppDeviceSearch.toLowerCase().trim();
    if (!q) return ppDevices;
    return ppDevices.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.device_type?.model ?? "").toLowerCase().includes(q) ||
        (d.site?.name ?? "").toLowerCase().includes(q)
    );
  }, [ppDevices, ppDeviceSearch]);

  // Filtered all devices for search (excluding already patch panel role devices)
  const filteredAllDevices = useMemo(() => {
    const q = addDeviceSearch.toLowerCase().trim();
    let filtered = allDevices.filter((d) => {
      const roleSlug = d.role?.slug ?? d.device_role?.slug ?? "";
      return roleSlug !== "patch-panel";
    });
    if (q) {
      filtered = filtered.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.device_type?.model ?? "").toLowerCase().includes(q) ||
          (d.role?.name ?? d.device_role?.name ?? "").toLowerCase().includes(q) ||
          (d.site?.name ?? "").toLowerCase().includes(q)
      );
    }
    return filtered;
  }, [allDevices, addDeviceSearch]);

  // Find the designated patch panel device info from the graph
  const designatedDevice = useMemo(() => {
    if (!patchPanelDeviceId) return null;

    // Search in both projectDevices and graph.devices
    const sourceDevices = [...(projectDevices ?? []), ...(graph.devices ?? [])];
    for (const device of sourceDevices) {
      const nbIdRaw = (device as any)?.netboxDeviceId ?? (device as any)?.netbox?.id;
      const nbId = typeof nbIdRaw === "number" ? nbIdRaw : Number(nbIdRaw);
      if (Number.isFinite(nbId) && nbId === patchPanelDeviceId) {
        const netboxName =
          (device as any)?.netbox?.name || (device as any)?.name || getDeviceUiName(device);
        return {
          netboxId: nbId,
          name: netboxName,
          device,
        };
      }
    }
    return null;
  }, [graph.devices, projectDevices, patchPanelDeviceId]);

  const selectedDevice = designatedDevice;

  // Fetch ports from NetBox when a device is selected
  useEffect(() => {
    if (!open) return;
    if (!patchPanelDeviceId) {
      setFetchedPorts([]);
      setFetchError(null);
      return;
    }
    let cancelled = false;
    setFetchingPorts(true);
    setFetchError(null);
    fetchDevicePorts(patchPanelDeviceId)
      .then((netboxPorts) => {
        if (cancelled) return;
        const ports: Port[] = netboxPorts.map((np) => {
          const idStr = String(np.id);
          const numericMatch = idStr.match(/(\d+)$/);
          const numericId = numericMatch ? parseInt(numericMatch[1], 10) : null;
          let kind: Port["kind"] = "rear_port";
          if (idStr.startsWith("fp-")) kind = "front_port";
          else if (idStr.startsWith("if-")) kind = "interface";
          const nbDirection = np.direction?.toUpperCase() ?? "";
          const descMarker = nbDirection === "IN" ? "[LEONARDO] dir=IN" :
                            nbDirection === "OUT" ? "[LEONARDO] dir=OUT" : "";
          const portDirection = nbDirection === "OUT" ? "OUT" as const : "IN" as const;
          return {
            id: idStr,
            name: np.name,
            type: np.type ?? "other",
            direction: portDirection,
            kind,
            source: "netbox" as const,
            netboxObjectId: numericId ?? undefined,
            netboxObjectType: kind,
            description: descMarker || null,
            label: (np as any).label ?? null,
            positions: (np as any).positions ?? null,
          };
        });
        setFetchedPorts(ports);
        setFetchError(null);
      })
      .catch((err) => {
        console.error("Failed to fetch ports for patch panel device:", err);
        if (!cancelled) {
          setFetchedPorts([]);
          const errMsg = String(err?.message || err || "");
          if (errMsg.includes("404") || errMsg.includes("not found")) {
            setFetchError("Device not found. It may have been deleted.");
          } else {
            setFetchError("Failed to fetch device ports.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) setFetchingPorts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, patchPanelDeviceId]);

  const mappingState = useMemo<MappingState>(() => {
    const localPorts = selectedDevice?.device?.ports ?? [];
    const ports = fetchedPorts.length > 0 ? fetchedPorts : localPorts;
    const validPorts = ports.filter((port) => typeof port.netboxObjectId === "number");
    const markedPorts = validPorts.filter((port) => {
      const desc = port.description ?? "";
      return LEONARDO_DIR_RE.test(desc);
    });
    const hasMarkers = markedPorts.length > 0;
    const mapping: MappingState["mapping"] = { A: [], B: [] };

    if (hasMarkers) {
      let aIndex = 0;
      let bIndex = 0;
      validPorts.forEach((port) => {
        const desc = port.description ?? "";
        const match = desc.match(LEONARDO_DIR_RE);
        const dir = match?.[1]?.toLowerCase();
        if (dir === "in") {
          aIndex += 1;
          mapping.A.push({
            row: "A",
            index: aIndex,
            netboxPortId: port.netboxObjectId as number,
            netboxPortName: port.name,
          });
        }
        if (dir === "out") {
          bIndex += 1;
          mapping.B.push({
            row: "B",
            index: bIndex,
            netboxPortId: port.netboxObjectId as number,
            netboxPortName: port.name,
          });
        }
      });
    } else {
      const half = Math.floor(validPorts.length / 2);
      validPorts.forEach((port, idx) => {
        if (idx < half) {
          mapping.A.push({
            row: "A",
            index: idx + 1,
            netboxPortId: port.netboxObjectId as number,
            netboxPortName: port.name,
          });
        } else {
          mapping.B.push({
            row: "B",
            index: idx - half + 1,
            netboxPortId: port.netboxObjectId as number,
            netboxPortName: port.name,
          });
        }
      });
    }

    return { mapping, hasMarkers, deviceName: selectedDevice?.name };
  }, [selectedDevice, fetchedPorts]);

  const orderedConnections = useMemo(() => {
    return selectedConnections.slice();
  }, [selectedConnections]);

  const makeAutoLabel = useCallback(
    (index: number) => {
      const prefix = labelPrefix.trim();
      if (!prefix) return "";
      return `${prefix}${String(startNumber + index).padStart(2, "0")}`;
    },
    [labelPrefix, startNumber]
  );

  const parseLabelSeed = useCallback((label?: string | null) => {
    const trimmed = (label ?? "").trim();
    const match = trimmed.match(/^([A-Za-z]+)(\d+)$/);
    if (!match) return null;
    return {
      prefix: match[1].toUpperCase(),
      start: parseInt(match[2], 10) || 1,
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const first = selectedConnections[0]?.id ?? null;
    setActiveCableId((prev) =>
      prev && selectedConnections.some((c) => c.id === prev) ? prev : first
    );
  }, [open, selectedConnections]);

  useEffect(() => {
    if (!open) return;
    const existingType =
      selectedConnections.find((c) => c.patchPanel?.ppType)?.patchPanel?.ppType ||
      selectedConnections.find((c) => c.patchPanel?.in?.ppType)?.patchPanel?.in?.ppType ||
      selectedConnections.find((c) => c.patchPanel?.out?.ppType)?.patchPanel?.out?.ppType ||
      "";
    setPatchPanelType(existingType);

    // Prioritize the designated patch panel device from props
    // Only fall back to existing connection device ID if no designated device is set
    if (designatedPatchPanelDeviceId) {
      setPatchPanelDeviceId(designatedPatchPanelDeviceId);
    } else {
      const existingDeviceId =
        selectedConnections.find((c) => c.patchPanel?.ppNetboxDeviceId)?.patchPanel?.ppNetboxDeviceId ||
        selectedConnections.find((c) => c.patchPanel?.netboxDeviceId)?.patchPanel?.netboxDeviceId ||
        null;
      setPatchPanelDeviceId(
        typeof existingDeviceId === "number" ? existingDeviceId : Number(existingDeviceId) || null
      );
    }

    const nextDrafts: Record<string, CableDraft> = {};
    selectedConnections.forEach((conn) => {
      const patch = conn.patchPanel;
      nextDrafts[conn.id] = {
        in:
          patch?.in && typeof patch.in.row === "string"
            ? {
                row: patch.in.row === "A" || patch.in.row === "B" ? patch.in.row : "A",
                index: patch.in.index ?? patch.in.port ?? 1,
                netboxPortId: patch.in.netboxPortId ?? -1,
                netboxPortName: patch.in.netboxPortName,
              }
            : undefined,
        out:
          patch?.out && typeof patch.out.row === "string"
            ? {
                row: patch.out.row === "A" || patch.out.row === "B" ? patch.out.row : "B",
                index: patch.out.index ?? patch.out.port ?? 1,
                netboxPortId: patch.out.netboxPortId ?? -1,
                netboxPortName: patch.out.netboxPortName,
              }
            : undefined,
        breakT: patch?.breakT,
        splitLabel: patch?.splitLabel ?? null,
      };
    });
    setDrafts(nextDrafts);
  }, [open, selectedConnections, designatedPatchPanelDeviceId]);

  useEffect(() => {
    if (!open) return;
    const existingLabel =
      selectedConnections.find((conn) => conn.patchPanel?.splitLabel)?.patchPanel?.splitLabel ??
      selectedConnections.find((conn) => conn.label)?.label ??
      null;
    const parsed = parseLabelSeed(existingLabel);
    if (parsed) {
      setLabelPrefix(parsed.prefix);
      setStartNumber(parsed.start);
    }
  }, [open, parseLabelSeed, selectedConnections]);

  useEffect(() => {
    if (!open) return;
    const mapping = mappingState.mapping;
    setDrafts((prev) => {
      const next: Record<string, CableDraft> = {};
      Object.entries(prev).forEach(([id, draft]) => {
        next[id] = {
          ...draft,
          in: resolvePatchPanelPick(draft.in as PatchPanelPortRef | undefined, mapping),
          out: resolvePatchPanelPick(draft.out as PatchPanelPortRef | undefined, mapping),
        };
      });
      return next;
    });
  }, [mappingState.mapping, open]);

  const activeDraft = activeCableId ? drafts[activeCableId] : undefined;
  const panelColor = getPortTypeColorFromType(patchPanelType) ?? "#6366f1";
  const mapping = mappingState.mapping;

  const completedCount = useMemo(() => {
    return orderedConnections.filter((conn) => {
      const draft = drafts[conn.id];
      return Boolean(draft?.in && draft?.out);
    }).length;
  }, [orderedConnections, drafts]);

  const isReady = useMemo(() => {
    if (!patchPanelType || !patchPanelDeviceId) return false;
    if (!labelPrefix.trim()) return false;
    return orderedConnections.every((conn, idx) => {
      const draft = drafts[conn.id];
      const label = (draft?.splitLabel ?? "").trim() || makeAutoLabel(idx);
      return (
        Boolean(draft?.in && draft?.out) &&
        typeof draft.in?.netboxPortId === "number" &&
        typeof draft.out?.netboxPortId === "number" &&
        draft.in.netboxPortId > 0 &&
        draft.out.netboxPortId > 0 &&
        Boolean(label)
      );
    });
  }, [
    drafts,
    labelPrefix,
    makeAutoLabel,
    orderedConnections,
    patchPanelDeviceId,
    patchPanelType,
  ]);

  // Track which ports are used by other cables in the current selection (to show as busy)
  const usedPortsByOtherCables = useMemo(() => {
    const usedIn = new Map<number, string>(); // netboxPortId -> cableLabel
    const usedOut = new Map<number, string>();
    Object.entries(drafts).forEach(([cableId, draft]) => {
      if (cableId === activeCableId) return;
      const conn = orderedConnections.find((c) => c.id === cableId);
      const cableLabel = conn?.label || cableId.slice(0, 8);
      if (draft.in?.netboxPortId) {
        usedIn.set(draft.in.netboxPortId, cableLabel);
      }
      if (draft.out?.netboxPortId) {
        usedOut.set(draft.out.netboxPortId, cableLabel);
      }
    });
    return { usedIn, usedOut };
  }, [drafts, activeCableId, orderedConnections]);

  // Track ALL existing routed ports on this patch panel device (from ALL connections, not just selected)
  // This shows ports that are already used by other cables even if they're not in the current selection
  const existingRoutedPorts = useMemo(() => {
    if (!patchPanelDeviceId) return { routedIn: new Map<number, { outPortId: number; outPortName?: string; cableLabel: string }>(), routedOut: new Map<number, { inPortId: number; inPortName?: string; cableLabel: string }>() };

    const routedIn = new Map<number, { outPortId: number; outPortName?: string; cableLabel: string }>();
    const routedOut = new Map<number, { inPortId: number; inPortName?: string; cableLabel: string }>();

    // Look through ALL connections in the graph for ones using this patch panel device
    (graph.connections ?? []).forEach((conn) => {
      const pp = conn.patchPanel;
      if (!pp?.enabled) return;

      // Check if this connection uses the same patch panel device
      const connDeviceId = pp.ppNetboxDeviceId ?? pp.netboxDeviceId;
      if (connDeviceId !== patchPanelDeviceId) return;

      // Skip connections that are in the current selection (they're handled by drafts)
      if (selectedConnectionIds.has(conn.id)) return;

      const cableLabel = pp.splitLabel || conn.label || conn.id.slice(0, 8);

      // Track IN port -> OUT port routing
      if (pp.in?.netboxPortId && pp.out?.netboxPortId) {
        routedIn.set(pp.in.netboxPortId, {
          outPortId: pp.out.netboxPortId,
          outPortName: pp.out.netboxPortName,
          cableLabel,
        });
        routedOut.set(pp.out.netboxPortId, {
          inPortId: pp.in.netboxPortId,
          inPortName: pp.in.netboxPortName,
          cableLabel,
        });
      }
    });

    return { routedIn, routedOut };
  }, [graph.connections, patchPanelDeviceId, selectedConnectionIds]);

  const handlePortClick = (entry: PatchPanelPortPick) => {
    if (!activeCableId) return;
    // Determine side based on the port's row: A = IN, B = OUT
    const side: "in" | "out" = entry.row === "A" ? "in" : "out";
    setDrafts((prev) => {
      const existing = prev[activeCableId] ?? {};
      const updated: CableDraft = {
        ...existing,
        [side]: entry,
      };
      return {
        ...prev,
        [activeCableId]: updated,
      };
    });
    // Auto-switch editing side to help guide user
    setEditingSide(side === "in" ? "out" : "in");
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div
        className="flex h-[85vh] w-[95vw] max-w-[1600px] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <div className="flex items-center gap-3">
            <LuGrid className="h-6 w-6 text-indigo-400" />
            <h2 className="text-xl font-semibold">Patch Panel Configuration</h2>
            {orderedConnections.length > 0 && (
              <span className="ml-2 rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-400">
                {completedCount}/{orderedConnections.length} configured
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <LuX size={20} />
          </button>
        </div>

        {/* Main Content */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Sidebar */}
          <div className="w-[300px] flex-shrink-0 border-r border-slate-700 overflow-y-auto">
            {/* Cables Section */}
            <div className="border-b border-slate-700 p-4">
              <div className="flex items-center gap-2 mb-3">
                <LuCable className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-300">Selected Cables</span>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {orderedConnections.map((conn) => {
                  const typeLabel = conn.type || conn.connectionType || "";
                  const label = conn.label || "";
                  const draft = drafts[conn.id];
                  const complete = Boolean(draft?.in && draft?.out);
                  const isActive = conn.id === activeCableId;
                  return (
                    <button
                      key={conn.id}
                      type="button"
                      onClick={() => setActiveCableId(conn.id)}
                      className={`w-full rounded border px-3 py-2 text-left text-sm transition-colors ${
                        isActive
                          ? "border-indigo-500 bg-indigo-900/30 text-white"
                          : "border-slate-700 bg-slate-800/50 text-slate-300 hover:border-slate-600 hover:bg-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">
                          {typeLabel} {label || conn.id.slice(0, 8)}
                        </span>
                        {complete && <LuCheck className="h-4 w-4 text-emerald-400 flex-shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Device & Type Settings */}
            <div className="border-b border-slate-700 p-4 space-y-4">
              <div className="flex items-center gap-2 mb-1">
                <LuServer className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-300">Patch Panel Settings</span>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-400">Panel Type</label>
                <div className="flex items-center gap-2">
                  <select
                    className="flex-1 rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                    value={patchPanelType}
                    onChange={(e) => setPatchPanelType(e.target.value)}
                  >
                    <option value="">Select type...</option>
                    {PORT_TYPE_PRESETS.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                  <span
                    className="h-8 w-8 rounded border border-slate-600 flex-shrink-0"
                    style={{ backgroundColor: panelColor }}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-400">Patch Panel Device</label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddDeviceModal(true);
                      setAddDeviceSearch("");
                      loadAllDevices();
                    }}
                    className="flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-indigo-500 transition-colors"
                    title="Add a device as Patch Panel"
                  >
                    <LuPlus className="h-3 w-3" />
                    Add
                  </button>
                </div>
                {/* Search for patch panel devices */}
                {ppDevices.length > 3 && (
                  <div className="relative">
                    <LuSearch className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
                    <input
                      className="w-full rounded border border-slate-700 bg-slate-800 pl-7 pr-2 py-1.5 text-xs text-slate-100 placeholder-slate-500"
                      placeholder="Search devices..."
                      value={ppDeviceSearch}
                      onChange={(e) => setPpDeviceSearch(e.target.value)}
                    />
                  </div>
                )}
                {ppDevicesLoading ? (
                  <div className="text-xs text-slate-500 py-2 text-center">Loading...</div>
                ) : ppDevices.length === 0 ? (
                  <div className="rounded border border-amber-700/50 bg-amber-900/20 px-3 py-2 text-xs text-amber-300">
                    No Patch Panel devices found. Click <span className="font-semibold">Add</span> to designate a device as Patch Panel.
                  </div>
                ) : (
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {filteredPpDevices.map((dev) => {
                      const isSelected = patchPanelDeviceId === dev.id;
                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => handleSelectPpDevice(dev)}
                          className={`w-full rounded border px-2 py-1.5 text-left text-xs transition-colors ${
                            isSelected
                              ? "border-emerald-500 bg-emerald-900/30 text-emerald-300"
                              : "border-slate-700 bg-slate-800/50 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <LuServer className="h-3 w-3 flex-shrink-0" />
                            <span className="truncate font-medium">{dev.name}</span>
                            {isSelected && <LuCheck className="h-3 w-3 text-emerald-400 flex-shrink-0 ml-auto" />}
                          </div>
                          {dev.site?.name && (
                            <div className="text-[10px] text-slate-500 ml-5 truncate">{dev.site.name}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {/* Show the designated device from Cross Points tab if present */}
                {designatedPatchPanelDeviceId && designatedDevice && !ppDevices.some(d => d.id === designatedPatchPanelDeviceId) && (
                  <div className="flex items-center gap-2 rounded border border-emerald-700/50 bg-emerald-900/20 px-3 py-2 text-sm text-emerald-300">
                    <LuServer className="h-4 w-4 flex-shrink-0" />
                    <span className="font-medium text-xs">{designatedDevice.name}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Labels Section */}
            <div className="border-b border-slate-700 p-4 space-y-3">
              <div className="flex items-center gap-2 mb-1">
                <LuTag className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-300">Cable Labels</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-400">Prefix</label>
                  <input
                    className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                    value={labelPrefix}
                    onChange={(e) => setLabelPrefix(e.target.value.toUpperCase())}
                    placeholder="DV"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-400">Start #</label>
                  <input
                    type="number"
                    className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                    value={startNumber}
                    onChange={(e) => setStartNumber(parseInt(e.target.value || "1", 10) || 1)}
                    min={1}
                  />
                </div>
              </div>

              <div className="max-h-32 overflow-y-auto space-y-1">
                {orderedConnections.map((conn, idx) => {
                  const draft = drafts[conn.id];
                  const autoLabel = makeAutoLabel(idx);
                  const value = (draft?.splitLabel ?? "").trim() || autoLabel;
                  const displayName = conn.label || conn.id.slice(0, 12);
                  return (
                    <div key={conn.id} className="flex items-center gap-2">
                      <span className="flex-1 truncate text-xs text-slate-400">{displayName}</span>
                      <input
                        className="w-20 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
                        value={value}
                        onChange={(e) => {
                          const nextVal = e.target.value.toUpperCase();
                          setDrafts((prev) => ({
                            ...prev,
                            [conn.id]: {
                              ...(prev[conn.id] ?? {}),
                              splitLabel: nextVal.trim() || null,
                            },
                          }));
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Termination Mode */}
            <div className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <LuSettings className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-300">Active Termination</span>
              </div>

              <div className="flex gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setEditingSide("in")}
                  className={`flex-1 rounded border px-3 py-2 text-sm font-medium transition-colors ${
                    editingSide === "in"
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  IN (Row A)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingSide("out")}
                  className={`flex-1 rounded border px-3 py-2 text-sm font-medium transition-colors ${
                    editingSide === "out"
                      ? "border-indigo-500 bg-indigo-600 text-white"
                      : "border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  OUT (Row B)
                </button>
              </div>

              <div className="rounded border border-slate-700 bg-slate-800/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">IN Port:</span>
                  <span className="font-mono text-slate-200">
                    {activeDraft?.in
                      ? activeDraft.in.netboxPortName || `${activeDraft.in.row}-${activeDraft.in.index}`
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">OUT Port:</span>
                  <span className="font-mono text-slate-200">
                    {activeDraft?.out
                      ? activeDraft.out.netboxPortName || `${activeDraft.out.row}-${activeDraft.out.index}`
                      : "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Main Panel - Port Grid */}
          <div className="flex-1 overflow-auto p-6">
            <div className="mb-4">
              <h3 className="text-lg font-medium text-slate-200 mb-1">Patch Panel Layout</h3>
              {selectedDevice && (
                <p className="text-sm text-slate-400">
                  Device: <span className="text-slate-300">{selectedDevice.name}</span>
                  {mappingState.hasMarkers && (
                    <span className="ml-2 text-emerald-400">(direction markers detected)</span>
                  )}
                </p>
              )}
            </div>

            {fetchingPorts ? (
              <div className="flex items-center justify-center h-48 rounded-lg border border-slate-700 bg-slate-800/30">
                <div className="text-center">
                  <div className="animate-spin h-8 w-8 border-2 border-indigo-500 border-t-transparent rounded-full mx-auto mb-2" />
                  <p className="text-sm text-slate-400">Loading ports...</p>
                </div>
              </div>
            ) : fetchError ? (
              <div className="rounded-lg border border-amber-800/50 bg-amber-900/20 p-4">
                <p className="text-sm text-amber-300">{fetchError}</p>
              </div>
            ) : patchPanelDeviceId && (mapping.A.length || mapping.B.length) ? (
              <div className="space-y-6">
                {ROWS.map((row) => {
                  const unsortedPorts = row === "A" ? mapping.A : mapping.B;
                  const ports = [...unsortedPorts].sort(naturalSortPorts);
                  const rowLabel = row === "A" ? "Row A (IN)" : "Row B (OUT)";
                  const rowColor = row === "A" ? "#22c55e" : "#3b82f6"; // Green for IN, Blue for OUT
                  const rowBorderColor = row === "A" ? "border-emerald-700" : "border-blue-700";
                  return (
                    <div key={row} className={`rounded-lg border ${rowBorderColor} bg-slate-800/30 p-4`}>
                      <div className="flex items-center gap-2 mb-3">
                        <span
                          className="text-sm font-semibold"
                          style={{ color: rowColor }}
                        >
                          {rowLabel}
                        </span>
                        <span className="text-xs text-slate-500">({ports.length} ports)</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ports.map((entry) => {
                          const isIn = activeDraft?.in?.netboxPortId === entry.netboxPortId;
                          const isOut = activeDraft?.out?.netboxPortId === entry.netboxPortId;
                          const isSelected = isIn || isOut;
                          // Check if port is used by another cable in current selection
                          const usedByMap = row === "A" ? usedPortsByOtherCables.usedIn : usedPortsByOtherCables.usedOut;
                          const usedByCable = usedByMap.get(entry.netboxPortId);
                          const isBusyInSelection = !!usedByCable;

                          // Check if port is already routed in existing connections (not in current selection)
                          const existingRouteMap = row === "A" ? existingRoutedPorts.routedIn : existingRoutedPorts.routedOut;
                          const existingRoute = existingRouteMap.get(entry.netboxPortId);
                          const isExistingRouted = !!existingRoute;

                          const isBusy = isBusyInSelection || isExistingRouted;

                          const displayLabel = mappingState.hasMarkers
                            ? entry.netboxPortName ?? String(entry.index)
                            : String(entry.index);

                          // Determine what to show for routed port info
                          let routedToInfo: string | null = null;
                          if (existingRoute) {
                            const r = existingRoute as any;
                            routedToInfo = r.outPortName ?? r.inPortName ??
                              (row === "A" ? `B-${r.outPortId}` : `A-${r.inPortId}`);
                          }

                          const baseColor = row === "A" ? "rgba(34, 197, 94, 0.2)" : "rgba(59, 130, 246, 0.2)";
                          const selectedBgColor = row === "A" ? "#22c55e" : "#3b82f6";
                          const busyBgColor = "rgba(251, 146, 60, 0.4)";
                          const existingRoutedBgColor = "rgba(139, 92, 246, 0.4)"; // Purple for already routed
                          const hoverColor = row === "A" ? "hover:bg-emerald-900/40" : "hover:bg-blue-900/40";

                          // Determine background color
                          let bgColor = baseColor;
                          if (isSelected) {
                            bgColor = selectedBgColor;
                          } else if (isBusyInSelection) {
                            bgColor = busyBgColor;
                          } else if (isExistingRouted) {
                            bgColor = existingRoutedBgColor;
                          }

                          return (
                            <button
                              key={`${row}-${entry.netboxPortId}`}
                              type="button"
                              onClick={() => handlePortClick(entry)}
                              title={
                                isExistingRouted
                                  ? `${entry.netboxPortName || `Port ${entry.index}`} - Routed to ${routedToInfo} (${existingRoute.cableLabel})`
                                  : isBusyInSelection
                                    ? `${entry.netboxPortName || `Port ${entry.index}`} - Used by ${usedByCable}`
                                    : entry.netboxPortName || `Port ${entry.index}`
                              }
                              className={`min-w-[80px] px-2 py-2 rounded border text-xs font-medium transition-all relative ${
                                isSelected
                                  ? "border-white/50 text-white shadow-lg scale-105"
                                  : isBusyInSelection
                                    ? "border-orange-500/50 text-orange-200"
                                    : isExistingRouted
                                      ? "border-violet-500/50 text-violet-200"
                                      : `border-slate-600 text-slate-300 hover:border-slate-500 ${hoverColor}`
                              }`}
                              style={{ backgroundColor: bgColor }}
                            >
                              <span className="block truncate max-w-[100px] font-semibold">{displayLabel}</span>
                              {isSelected && (
                                <span className="block text-[10px] opacity-75 mt-0.5">
                                  {isIn ? "IN" : "OUT"}
                                </span>
                              )}
                              {isExistingRouted && !isSelected && (
                                <span className="block text-[9px] text-violet-300 truncate mt-0.5">
                                  → {routedToInfo}
                                </span>
                              )}
                              {isBusyInSelection && !isSelected && !isExistingRouted && (
                                <span className="block text-[9px] text-orange-300 truncate mt-0.5">
                                  ({usedByCable})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : patchPanelDeviceId ? (
              <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-8 text-center">
                <LuGrid className="h-12 w-12 text-slate-600 mx-auto mb-3" />
                <p className="text-sm text-slate-400">
                  No ports found for this device.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Make sure the device has rear ports or front ports configured.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-indigo-800/50 bg-indigo-900/20 p-6 text-center">
                <LuServer className="h-12 w-12 text-indigo-400/50 mx-auto mb-3" />
                <p className="text-sm text-indigo-300">
                  Select a device to load the patch panel port layout.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-700 px-6 py-4">
          <div className="text-sm text-slate-400">
            {isReady ? (
              <span className="text-emerald-400 flex items-center gap-2">
                <LuCheck className="h-4 w-4" />
                All cables configured
              </span>
            ) : (
              <span>
                Configure IN and OUT ports for each cable, then apply.
              </span>
            )}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isReady}
              onClick={() => {
                const patchPanelsByConnection: Record<string, PatchPanelInsert> = {};
                orderedConnections.forEach((conn, idx) => {
                  const draft = drafts[conn.id];
                  if (!draft?.in || !draft?.out) return;
                  const splitLabel = (draft.splitLabel ?? "").trim() || makeAutoLabel(idx);
                  patchPanelsByConnection[conn.id] = {
                    enabled: true,
                    ppNetboxDeviceId: patchPanelDeviceId ?? undefined,
                    ppNetboxDeviceName: mappingState.deviceName ?? undefined,
                    ppType: patchPanelType,
                    mapping: mappingState.mapping,
                    netboxDeviceId: patchPanelDeviceId ?? undefined,
                    netboxDeviceName: mappingState.deviceName ?? undefined,
                    in: draft.in,
                    out: draft.out,
                    breakT: conn.patchPanel?.breakT ?? draft.breakT ?? 0.5,
                    splitLabel,
                  };
                });
                onApply({ patchPanelsByConnection });
              }}
              className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Apply Configuration
            </button>
          </div>
        </div>
      </div>

      {/* Add Device as Patch Panel Sub-Modal */}
      {showAddDeviceModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm"
          onClick={() => setShowAddDeviceModal(false)}
        >
          <div
            className="flex max-h-[70vh] w-[500px] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-700 px-5 py-3">
              <h3 className="text-sm font-semibold">Set Device as Patch Panel</h3>
              <button
                onClick={() => setShowAddDeviceModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <LuX size={16} />
              </button>
            </div>
            <div className="px-5 py-3">
              <div className="relative">
                <LuSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  className="w-full rounded border border-slate-700 bg-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500"
                  placeholder="Search devices by name, type, role..."
                  value={addDeviceSearch}
                  onChange={(e) => setAddDeviceSearch(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-1">
              {allDevicesLoading ? (
                <div className="text-sm text-slate-500 py-8 text-center">Loading devices...</div>
              ) : filteredAllDevices.length === 0 ? (
                <div className="text-sm text-slate-500 py-8 text-center">No devices found.</div>
              ) : (
                filteredAllDevices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex items-center justify-between rounded border border-slate-700 bg-slate-800/50 px-3 py-2 hover:border-slate-600 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-200 truncate">{dev.name}</span>
                        {(dev.role?.color || dev.device_role?.color) && (
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-sm flex-shrink-0"
                            style={{ backgroundColor: `#${dev.role?.color || dev.device_role?.color}` }}
                          />
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {dev.role?.name || dev.device_role?.name || "No role"} &middot; {dev.device_type?.model || "Unknown type"}
                        {dev.site?.name ? ` \u00b7 ${dev.site.name}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSetAsPatchPanel(dev)}
                      className="ml-2 flex-shrink-0 rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
                    >
                      Set as Patch Panel
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
