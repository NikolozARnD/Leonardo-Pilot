import React, { useCallback, useEffect, useMemo, useState } from "react";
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

type PatchPanelModalProps = {
  open: boolean;
  graph: GraphState;
  projectDevices?: GraphState["devices"];
  selectedConnectionIds: Set<string>;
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
  const [patchPanelDeviceId, setPatchPanelDeviceId] = useState<number | null>(null);
  const [fetchedPorts, setFetchedPorts] = useState<Port[]>([]);
  const [fetchingPorts, setFetchingPorts] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CableDraft>>({});
  const [labelPrefix, setLabelPrefix] = useState("DV");
  const [startNumber, setStartNumber] = useState(1);

  const netboxDevices = useMemo(() => {
    const sourceDevices = projectDevices ?? graph.devices ?? [];
    return sourceDevices
      .map((device) => {
        const nbIdRaw = (device as any)?.netboxDeviceId ?? (device as any)?.netbox?.id;
        const nbId = typeof nbIdRaw === "number" ? nbIdRaw : Number(nbIdRaw);
        if (!Number.isFinite(nbId)) return null;
        const netboxName =
          (device as any)?.netbox?.name || (device as any)?.name || getDeviceUiName(device);
        return {
          netboxId: nbId,
          name: netboxName,
          device,
        };
      })
      .filter(Boolean) as Array<{ netboxId: number; name: string; device: GraphState["devices"][number] }>;
  }, [graph.devices, projectDevices]);

  const selectedDevice = useMemo(() => {
    if (!patchPanelDeviceId) return null;
    return netboxDevices.find((entry) => entry.netboxId === patchPanelDeviceId) ?? null;
  }, [netboxDevices, patchPanelDeviceId]);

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
        // Convert NetBox ports to Port format
        // Backend returns IDs as prefixed strings like "rp-123", "fp-456", "if-789"
        // We need to extract the numeric ID for netboxObjectId
        const ports: Port[] = netboxPorts.map((np) => {
          const idStr = String(np.id);
          const numericMatch = idStr.match(/(\d+)$/);
          const numericId = numericMatch ? parseInt(numericMatch[1], 10) : null;
          // Determine kind from ID prefix
          let kind: Port["kind"] = "rear_port";
          if (idStr.startsWith("fp-")) kind = "front_port";
          else if (idStr.startsWith("if-")) kind = "interface";
          // Backend parses description and returns direction as "IN" or "OUT"
          // We'll store this in description for the marker detection logic
          const nbDirection = np.direction?.toUpperCase() ?? "";
          const descMarker = nbDirection === "IN" ? "[LEONARDO] dir=IN" :
                            nbDirection === "OUT" ? "[LEONARDO] dir=OUT" : "";
          // Map backend direction to Port direction type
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
          // Check if it's a 404 error (device might be deleted)
          const errMsg = String(err?.message || err || "");
          if (errMsg.includes("404") || errMsg.includes("not found")) {
            setFetchError("Device not found in NetBox. It may have been deleted.");
          } else {
            setFetchError("Failed to fetch ports from NetBox.");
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
    // Prefer fetched ports from NetBox, fallback to local device ports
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

    const existingDeviceId =
      selectedConnections.find((c) => c.patchPanel?.ppNetboxDeviceId)?.patchPanel?.ppNetboxDeviceId ||
      selectedConnections.find((c) => c.patchPanel?.netboxDeviceId)?.patchPanel?.netboxDeviceId ||
      null;
    setPatchPanelDeviceId(
      typeof existingDeviceId === "number" ? existingDeviceId : Number(existingDeviceId) || null
    );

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
  }, [open, selectedConnections]);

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
  const panelColor = getPortTypeColorFromType(patchPanelType) ?? "#1f2937";
  const mapping = mappingState.mapping;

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

  const handlePortClick = (entry: PatchPanelPortPick) => {
    if (!activeCableId) return;
    let nextEditing: "in" | "out" | null = null;
    setDrafts((prev) => {
      const existing = prev[activeCableId] ?? {};
      let side: "in" | "out" = editingSide;
      if (!existing.in) side = "in";
      else if (!existing.out) side = "out";
      const updated: CableDraft = {
        ...existing,
        [side]: entry,
      };
      if (side === "in" && !existing.out) {
        nextEditing = "out";
      }
      return {
        ...prev,
        [activeCableId]: updated,
      };
    });
    if (nextEditing) {
      setEditingSide(nextEditing);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-[1100px] max-w-[98vw] max-h-[90vh] rounded-xl border border-slate-700 bg-slate-900 shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="text-sm font-semibold text-slate-100">Patch Panel</div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div className="flex-1 px-4 py-4 text-sm text-slate-100 flex flex-col gap-4 overflow-hidden">
          <div className="grid grid-cols-[240px_1fr] gap-4 overflow-hidden">
            <div className="flex flex-col gap-4 overflow-hidden">
              <div>
                <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
                  Selected cables
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {orderedConnections.map((conn, idx) => {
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
                        className={`w-full rounded px-2 py-1 text-left text-xs ${
                          isActive
                            ? "bg-slate-800 text-white"
                            : "bg-slate-900/40 text-slate-300 hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {typeLabel} {label}
                          </span>
                          {complete ? <span className="text-emerald-400">✓</span> : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded border border-slate-700 bg-slate-900/50 p-3 text-xs text-slate-300">
                <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
                  Segment B labels (PP → Target)
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-300">
                  <label className="flex items-center gap-2">
                    Prefix
                    <input
                      className="w-20 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]"
                      value={labelPrefix}
                      onChange={(e) => setLabelPrefix(e.target.value.toUpperCase())}
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    Start
                    <input
                      type="number"
                      className="w-16 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]"
                      value={startNumber}
                      onChange={(e) => setStartNumber(parseInt(e.target.value || "1", 10) || 1)}
                    />
                  </label>
                </div>
                <div className="mt-2 max-h-32 overflow-y-auto space-y-1 pr-1">
                  {orderedConnections.map((conn, idx) => {
                    const draft = drafts[conn.id];
                    const autoLabel = makeAutoLabel(idx);
                    const value = (draft?.splitLabel ?? "").trim() || autoLabel;
                    const displayName = conn.label || conn.id;
                    return (
                      <div key={conn.id} className="flex items-center gap-2 text-[11px]">
                        <div className="flex-1 truncate text-slate-200">{displayName}</div>
                        <input
                          className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px]"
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

              <label className="block text-xs text-slate-400">
                Patch panel type
                <div className="mt-1 flex items-center gap-2">
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm text-slate-100"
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
                    className="h-5 w-5 rounded border border-slate-700"
                    style={{ backgroundColor: panelColor }}
                  />
                </div>
              </label>

              <label className="block text-xs text-slate-400">
                Patch panel device (A row)
                <div className="mt-1">
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm text-slate-100"
                    value={patchPanelDeviceId ?? ""}
                    onChange={(e) =>
                      setPatchPanelDeviceId(e.target.value ? Number(e.target.value) : null)
                    }
                  >
                    <option value="">Select device...</option>
                    {netboxDevices.map((device) => (
                      <option key={device.netboxId} value={device.netboxId}>
                        {device.name}
                      </option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="block text-xs text-slate-400">
                Patch panel device (B row)
                <div className="mt-1">
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm text-slate-100"
                    value={patchPanelDeviceId ?? ""}
                    onChange={(e) =>
                      setPatchPanelDeviceId(e.target.value ? Number(e.target.value) : null)
                    }
                  >
                    <option value="">Select device...</option>
                    {netboxDevices.map((device) => (
                      <option key={`${device.netboxId}-b`} value={device.netboxId}>
                        {device.name}
                      </option>
                    ))}
                  </select>
                </div>
              </label>

              <div className="rounded border border-slate-700 bg-slate-900/50 p-3 text-xs text-slate-300">
                <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
                  Editing termination
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingSide("in")}
                    className={`flex-1 rounded px-2 py-1 ${
                      editingSide === "in"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    IN
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingSide("out")}
                    className={`flex-1 rounded px-2 py-1 ${
                      editingSide === "out"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    OUT
                  </button>
                </div>
                <div className="mt-3 space-y-1 text-[11px] text-slate-400">
                  <div>
                    IN:{" "}
                    {activeDraft?.in
                      ? `${activeDraft.in.row}-${activeDraft.in.index}`
                      : "—"}
                  </div>
                  <div>
                    OUT:{" "}
                    {activeDraft?.out
                      ? `${activeDraft.out.row}-${activeDraft.out.index}`
                      : "—"}
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-auto rounded border border-slate-700 bg-slate-900/40 p-4">
              <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-3">
                Patch Panel Layout
              </div>
              {fetchingPorts ? (
                <div className="text-xs text-slate-400">Loading ports from NetBox...</div>
              ) : fetchError ? (
                <div className="text-xs text-amber-400">{fetchError}</div>
              ) : patchPanelDeviceId && (mapping.A.length || mapping.B.length) ? (
                <div className="space-y-3">
                  {ROWS.map((row) => {
                    const ports = row === "A" ? mapping.A : mapping.B;
                    return (
                      <div key={row} className="flex items-center gap-3">
                        <div className="w-6 text-center text-sm font-semibold text-slate-200">
                          {row}
                        </div>
                        <div className="grid grid-cols-12 gap-2">
                          {ports.map((entry) => {
                            const isIn = activeDraft?.in?.netboxPortId === entry.netboxPortId;
                            const isOut = activeDraft?.out?.netboxPortId === entry.netboxPortId;
                            const displayLabel = mappingState.hasMarkers
                              ? entry.netboxPortName ?? entry.index
                              : entry.index;
                            return (
                              <button
                                key={`${row}-${entry.netboxPortId}`}
                                type="button"
                                onClick={() => handlePortClick(entry)}
                                className={`h-8 w-10 rounded border text-[10px] font-semibold transition ${
                                  isIn || isOut
                                    ? "border-emerald-400 text-white"
                                    : "border-slate-700 text-slate-200 hover:border-slate-500"
                                }`}
                                style={{
                                  backgroundColor:
                                    isIn || isOut ? panelColor : "rgba(15,23,42,0.8)",
                                }}
                              >
                                {displayLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : patchPanelDeviceId ? (
                <div className="text-xs text-slate-400">
                  No ports found for this device. Make sure the device has rear ports configured in NetBox.
                </div>
              ) : (
                <div className="text-xs text-slate-400">
                  Select a NetBox patch panel device with ports to populate the grid.
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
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
              className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
