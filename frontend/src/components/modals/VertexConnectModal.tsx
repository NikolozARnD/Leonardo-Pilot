import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LuX, LuCable, LuArrowRight } from "react-icons/lu";
import type {
  CreateConnectionsFromVertexMappingPayload,
  Device,
  GraphState,
  Port,
  PortDirection,
  VertexSide,
} from "../../lib/editor";
import { getPortDirection } from "../../lib/portDirection";
import { getDeviceUiName } from "../../lib/deviceDisplay";
import { previewNextLabel } from "../../lib/cables";
import { getSessionProjectId } from "../../lib/projectSession";
import { checkPortCompatibility, getConnectorGroup } from "../../lib/portCompatibility";

interface Props {
  open: boolean;
  graph: GraphState;
  onClose: () => void;
  onCreate: (payload: CreateConnectionsFromVertexMappingPayload) => void | Promise<void>;
}

interface MappingRow {
  sourcePortId: string;
  targetVertexId?: string | null;
  targetPortId?: string | null;
  targetLabel?: string | null;
}

type VertexRole = "source" | "target";

const VERTEX_ROLE_CONFIG: Record<VertexRole, { side: VertexSide; direction: PortDirection }> = {
  source: { side: "right", direction: "OUT" },
  target: { side: "left", direction: "IN" },
};

function assertVertexRoleConfig() {
  const expectations: Array<[VertexRole, VertexSide, PortDirection]> = [
    ["source", "right", "OUT"],
    ["target", "left", "IN"],
  ];

  expectations.forEach(([role, side, direction]) => {
    const cfg = VERTEX_ROLE_CONFIG[role];
    console.assert(
      cfg.side === side && cfg.direction === direction,
      `Vertex role mapping mismatch for ${role}: expected ${side}/${direction} got ${cfg.side}/${cfg.direction}`
    );
  });
}

assertVertexRoleConfig();

function getDeviceLabel(devices: Device[], id: string) {
  const dev = devices.find((d) => d.id === id);
  return getDeviceUiName(dev);
}

function safeDeviceLabel(devices: Device[], id: string) {
  return getDeviceLabel(devices, id) || devices.find((d) => d.id === id)?.name || id;
}

export default function VertexConnectModal({ open, graph, onClose, onCreate }: Props) {
  const devices = graph.devices ?? [];
  const vertices = graph.deviceVertices ?? [];

  const vertexEndpoints = useMemo(
    () =>
      vertices.map((v) => ({
        id: v.id,
        deviceId: v.deviceId,
        deviceLabel: getDeviceLabel(devices, v.deviceId),
        side: v.side,
      })),
    [devices, vertices]
  );

  const sourceVertices = useMemo(
    () => vertexEndpoints.filter((v) => v.side === VERTEX_ROLE_CONFIG.source.side),
    [vertexEndpoints]
  );

  const targetVertices = useMemo(
    () => vertexEndpoints.filter((v) => v.side === VERTEX_ROLE_CONFIG.target.side),
    [vertexEndpoints]
  );

  const [sourceVertexId, setSourceVertexId] = useState<string | null>(
    sourceVertices[0]?.id ?? null
  );
  const [targetVertexId, setTargetVertexId] = useState<string | null>(
    targetVertices[0]?.id ?? null
  );
  const [labelPrefix, setLabelPrefix] = useState("DV");
  const [startNumber, setStartNumber] = useState(1);
  /** True when the user has manually edited the start-number input */
  const [userEditedStart, setUserEditedStart] = useState(false);
  const [renderMode, setRenderMode] = useState<"line" | "pointer">("line");
  const [selectedSourcePortId, setSelectedSourcePortId] =
    useState<string | null>(null);
  const [armedSourceIds, setArmedSourceIds] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [labelLoading, setLabelLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Fetch the next available label number when the prefix changes or modal opens.
  // Skips the fetch when the user has manually edited the start number.
  const fetchNextLabel = useCallback(async (prefix: string, force = false) => {
    const projectId = getSessionProjectId();
    if (!projectId || !prefix.trim()) return;
    if (!force && userEditedStart) return;
    setLabelLoading(true);
    try {
      const result = await previewNextLabel(projectId, prefix.trim());
      setStartNumber(result.number);
    } catch (e) {
      // Fallback: keep current number
      console.warn("Failed to fetch next label:", e);
    } finally {
      setLabelLoading(false);
    }
  }, [userEditedStart]);

  useEffect(() => {
    if (!open) return;
    setSourceVertexId((prev) => {
      if (prev && sourceVertices.some((v) => v.id === prev)) return prev;
      return sourceVertices[0]?.id ?? null;
    });
    setTargetVertexId((prev) => {
      if (prev && targetVertices.some((v) => v.id === prev)) return prev;
      return targetVertices[0]?.id ?? null;
    });
    // Auto-fetch the next available label when modal opens
    fetchNextLabel(labelPrefix);
  }, [open, sourceVertices, targetVertices]);

  // Re-fetch when prefix changes — also reset manual-edit flag since the
  // prefix is different now and the old start number may not make sense.
  useEffect(() => {
    if (!open) return;
    setUserEditedStart(false);
    const timer = setTimeout(() => fetchNextLabel(labelPrefix, true), 300);
    return () => clearTimeout(timer);
  }, [labelPrefix, open]);

  const getPorts = (vertexId: string | null): Port[] => {
    if (!vertexId) return [];
    const v = vertices.find((vv) => vv.id === vertexId);
    if (!v) return [];
    const dev = devices.find((d) => d.id === v.deviceId);
    if (!dev) return [];
    return dev.ports ?? [];
  };

  const isVertexAllowedForRole = (vertexId: string | null, role: VertexRole) => {
    if (!vertexId) return false;
    const vertex = vertices.find((vv) => vv.id === vertexId);
    return vertex?.side === VERTEX_ROLE_CONFIG[role].side;
  };

  const getEligiblePortsForRole = (vertexId: string | null, role: VertexRole) => {
    if (!isVertexAllowedForRole(vertexId, role)) return [];
    const direction = VERTEX_ROLE_CONFIG[role].direction;
    return getPorts(vertexId).filter((p) => getPortDirection(p) === direction);
  };

  const sourcePorts = useMemo(
    () => getEligiblePortsForRole(sourceVertexId, "source"),
    [sourceVertexId, vertices, devices]
  );
  const targetPorts = useMemo(
    () => getEligiblePortsForRole(targetVertexId, "target"),
    [targetVertexId, vertices, devices]
  );

  const existingMappings = useMemo(() => {
    if (!sourceVertexId || !targetVertexId) return [] as MappingRow[];
    return (graph.connections ?? [])
      .filter((conn) => {
        const s = conn.sourceVertexId ?? null;
        const t = conn.targetVertexId ?? null;
        return (
          (s === sourceVertexId && t === targetVertexId) ||
          (s === targetVertexId && t === sourceVertexId)
        );
      })
      .map((conn) => {
        const isForward = (conn.sourceVertexId ?? null) === sourceVertexId;
        const leftSide = isForward ? conn.from : conn.to;
        const rightSide = isForward ? conn.to : conn.from;

        return {
          sourcePortId: leftSide.portId ?? leftSide.portName,
          targetPortId: rightSide.portId ?? rightSide.portName,
          targetVertexId: isForward ? conn.targetVertexId ?? null : conn.sourceVertexId ?? null,
          targetLabel: conn.label ?? null,
        };
      })
      .filter((row) => !!row.sourcePortId && !!row.targetPortId);
  }, [graph.connections, sourceVertexId, targetVertexId]);

  const targetOccupancy = useMemo(() => {
    const map = new Map<
      string,
      { otherDeviceId: string; otherPortName: string; otherPortId?: string | null }
    >();
    if (!targetVertexId) return map;

    const conns = graph.connections ?? [];
    for (const conn of conns) {
      const s = conn.sourceVertexId ?? null;
      const t = conn.targetVertexId ?? null;

      if (s !== targetVertexId && t !== targetVertexId) continue;

      const onTarget = s === targetVertexId ? conn.from : conn.to;
      const otherEnd = s === targetVertexId ? conn.to : conn.from;

      const targetPortKey = (onTarget.portId ?? onTarget.portName) as string | null;
      if (!targetPortKey) continue;

      const otherDev = devices.find((d) => d.id === otherEnd.deviceId);
      const otherPort = otherDev?.ports?.find(
        (p) => (otherEnd.portId && p.id === otherEnd.portId) || p.name === otherEnd.portName
      );

      const otherPortName = otherPort?.name || otherEnd.portName || otherEnd.portId || "";
      map.set(targetPortKey, {
        otherDeviceId: otherEnd.deviceId,
        otherPortName,
        otherPortId: otherEnd.portId ?? null,
      });
    }

    return map;
  }, [graph.connections, targetVertexId, devices]);

  const [mapping, setMapping] = useState<MappingRow[]>([]);

  useEffect(() => {
    if (!open) return;

    const initial: MappingRow[] = sourcePorts.map((sp) => {
      const existing = existingMappings.find(
        (row) => row.sourcePortId === sp.id || row.sourcePortId === sp.name
      );
      const matchedTarget = existing
        ? targetPorts.find((tp) => tp.id === existing.targetPortId || tp.name === existing.targetPortId)
        : null;
      return {
        sourcePortId: sp.id,
        targetVertexId: matchedTarget ? targetVertexId ?? null : null,
        targetPortId: matchedTarget ? matchedTarget.id : null,
        targetLabel: existing?.targetLabel ?? null,
      };
    });
    setMapping(initial);
    setSelectedSourcePortId(null);
    setArmedSourceIds([]);
  }, [existingMappings, open, sourcePorts, targetPorts, targetVertexId]);

  useEffect(() => {
    setSubmitError(null);
  }, [sourceVertexId, targetVertexId, mapping]);

  const formatPortLabel = (port: Port) => `${port.name} (${getPortDirection(port)})`;

  const sourceVertex = vertices.find((v) => v.id === sourceVertexId);
  const targetVertex = vertices.find((v) => v.id === targetVertexId);
  const sourceDevice = sourceVertex
    ? devices.find((d) => d.id === sourceVertex.deviceId)
    : null;
  const targetDevice = targetVertex
    ? devices.find((d) => d.id === targetVertex.deviceId)
    : null;

  const handleSubmit = async () => {
    if (!sourceVertex) return;
    if (submitting) return;
    if (!isVertexAllowedForRole(sourceVertexId, "source")) {
      setSubmitError("Pick a right-side source vertex.");
      return;
    }
    if (!targetVertexId || !isVertexAllowedForRole(targetVertexId, "target")) {
      setSubmitError("Pick a left-side target vertex.");
      return;
    }
    setSubmitError(null);

    const invalidCombo = mapping.some((row) => {
      const sourcePort = sourcePorts.find(
        (p) => p.id === row.sourcePortId || p.name === row.sourcePortId
      );
      if (!sourcePort || getPortDirection(sourcePort) !== "OUT") return true;

      if (!row.targetPortId) return false;
      const activeTargetVertexId = row.targetVertexId ?? targetVertexId ?? null;
      if (!activeTargetVertexId) return true;
      if (!isVertexAllowedForRole(activeTargetVertexId, "target")) return true;
      const eligibleTargets = getEligiblePortsForRole(activeTargetVertexId, "target");
      const targetPort = eligibleTargets.find(
        (p) => p.id === row.targetPortId || p.name === row.targetPortId
      );
      if (!targetPort) return true;

      return getPortDirection(targetPort) !== "IN";
    });
    if (invalidCombo) {
      setSubmitError("Source ports must be OUT and target ports must be IN.");
      return;
    }

    // Re-fetch the latest available label number right before submitting
    // to avoid stale numbers — but only if the user did not manually set it.
    const projectId = getSessionProjectId();
    let currentStart = startNumber;
    const hasPrefix = !!labelPrefix.trim();
    if (projectId && hasPrefix && !userEditedStart) {
      try {
        const fresh = await previewNextLabel(projectId, labelPrefix.trim());
        currentStart = fresh.number;
        setStartNumber(fresh.number);
      } catch {
        // proceed with current number
      }
    }

    // Ensure each mapped row has a concrete label.
    // With prefix: "DV0001", without prefix: just the number "16012".
    let n = currentStart;
    const enriched = mapping.map((row) => {
      if (!row.targetPortId || !(row.targetVertexId ?? targetVertexId)) {
        return row;
      }
      const explicit = (row.targetLabel || "").trim();
      let label: string;
      if (explicit) {
        label = explicit;
      } else if (hasPrefix) {
        label = `${labelPrefix}${String(n).padStart(4, "0")}`;
      } else {
        label = String(n);
      }
      n += 1;
      return { ...row, targetLabel: label };
    });

    setSubmitting(true);
    try {
      await onCreate({
        sourceDeviceId: sourceVertex.deviceId,
        sourceVertexId: sourceVertex.id,
        targetVertexId,
        mapping: enriched.map((row) => ({
          sourcePortId: row.sourcePortId,
          targetVertexId: row.targetVertexId ?? targetVertexId,
          targetPortId: row.targetPortId ?? null,
          targetLabel: row.targetLabel ?? null,
        })),
        labelPrefix,
        startNumber: currentStart,
        renderMode,
      });
      onClose();
    } catch (err) {
      setSubmitError(`Failed to create connections: ${err}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const mappedCount = mapping.filter((row) => row.targetPortId).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div
        className="flex h-[85vh] w-[1200px] max-w-[98vw] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <div className="flex items-center gap-3">
            <LuCable className="h-6 w-6 text-indigo-400" />
            <h2 className="text-xl font-semibold">Vertex Connect</h2>
            {mappedCount > 0 && (
              <span className="ml-2 rounded-full bg-emerald-900/50 px-3 py-1 text-xs text-emerald-400">
                {mappedCount} route{mappedCount !== 1 ? "s" : ""} configured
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
        <div className="flex-1 overflow-auto p-6 flex flex-col gap-4">
          {/* Vertex Selection */}
          <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
            <div className="grid grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-300">
                  Source Vertex (OUT)
                </label>
                <select
                  className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                  value={sourceVertexId ?? ""}
                  onChange={(e) => setSourceVertexId(e.target.value || null)}
                >
                  <option value="">— Select source —</option>
                  {sourceVertices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.deviceLabel} ({v.side})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-300">
                  Target Vertex (IN)
                </label>
                <select
                  className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                  value={targetVertexId ?? ""}
                  onChange={(e) => setTargetVertexId(e.target.value || null)}
                >
                  <option value="">— Select target —</option>
                  {targetVertices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.deviceLabel} ({v.side})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-4 border-t border-slate-700 pt-4">
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <label className="font-medium">Label Prefix:</label>
                <input
                  className="w-24 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm"
                  value={labelPrefix}
                  placeholder="(none)"
                  onChange={(e) => setLabelPrefix(e.target.value.toUpperCase())}
                />
              </div>
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <label className="font-medium">Start #:</label>
                <input
                  type="number"
                  className="w-24 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm"
                  value={startNumber}
                  onChange={(e) => {
                    setStartNumber(parseInt(e.target.value || "1", 10) || 1);
                    setUserEditedStart(true);
                  }}
                  min={1}
                />
              </div>
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <label className="font-medium">Render:</label>
                <select
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm"
                  value={renderMode}
                  onChange={(e) => setRenderMode(e.target.value as "line" | "pointer")}
                >
                  <option value="line">Lines</option>
                  <option value="pointer">Pointers</option>
                </select>
              </div>
              {labelLoading && (
                <span className="text-xs text-slate-500">Loading...</span>
              )}
              <span className="text-xs text-slate-500">
                Next: {labelPrefix.trim()
                  ? `${labelPrefix}${String(startNumber).padStart(4, "0")}`
                  : String(startNumber)}
              </span>
            </div>
          </div>

          {/* Three-panel layout */}
          <div className="flex gap-4 flex-1 min-h-0">
            {/* Left: Source ports */}
            <div className="flex-1 flex flex-col min-w-[280px]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-200">
                  Source Ports (OUT)
                </h3>
                <span className="text-xs text-slate-400">
                  {sourcePorts.length} ports
                </span>
              </div>
              <div className="flex-1 rounded-lg border border-slate-700 bg-slate-800/30 p-3 overflow-y-auto grid grid-cols-2 gap-2">
                {sourcePorts.map((sp) => {
                  const row = mapping.find((r) => r.sourcePortId === sp.id);
                  const isActive = armedSourceIds.includes(sp.id);
                  const isMapped = !!row?.targetPortId;

                  // look up mapped target display text
                  let mappedText: string | null = null;
                  if (row?.targetPortId) {
                    const tvId = row.targetVertexId ?? targetVertexId ?? null;
                    const tv = vertices.find((v) => v.id === tvId);
                    const tDev = tv ? devices.find((d) => d.id === tv.deviceId) : null;
                    const tPort = tDev?.ports?.find((p) => p.id === row.targetPortId);
                    const devLabel = tDev ? getDeviceLabel(devices, tDev.id) : null;
                    if (tPort) {
                      const portLabel = formatPortLabel(tPort);
                      mappedText = devLabel ? `${devLabel} / ${portLabel}` : portLabel;
                    }
                  }

                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        setArmedSourceIds((prev) => {
                          const exists = prev.includes(sp.id);
                          if (exists) {
                            return prev.filter((id) => id !== sp.id);
                          }
                          return [...prev, sp.id];
                        });
                        setSelectedSourcePortId((prev) =>
                          prev === sp.id ? null : sp.id
                        );
                      }}
                      className={[
                        "text-left text-xs rounded-md border px-2 py-1 transition",
                        isActive
                          ? "border-emerald-400 bg-emerald-600/80 text-slate-950"
                          : "border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-700",
                      ].join(" ")}
                    >
                      <div className="font-semibold truncate">{formatPortLabel(sp)}</div>
                      {isMapped && mappedText && (
                        <div className="mt-0.5 text-[10px] text-slate-200 truncate">
                          {mappedText}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Center: Routes */}
            <div className="w-80 flex flex-col min-w-[280px]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-200">
                  Routes
                </h3>
                <span className="text-xs text-slate-400">
                  {mapping.filter((row) => row.targetPortId).length} mapped
                </span>
              </div>
              <div className="text-xs text-slate-400 mb-2 flex items-center gap-2">
                {sourceDevice && targetDevice ? (
                  <>
                    <span className="text-emerald-400">{getDeviceLabel(devices, sourceDevice.id)}</span>
                    <LuArrowRight className="text-slate-500" size={14} />
                    <span className="text-sky-400">{getDeviceLabel(devices, targetDevice.id)}</span>
                  </>
                ) : (
                  <span className="text-slate-500">Select source and target vertices</span>
                )}
              </div>

              <div className="flex-1 rounded-lg border border-slate-700 bg-slate-800/30 p-3 overflow-y-auto space-y-2">
                {mapping.filter((row) => row.targetPortId).length === 0 && (
                  <div className="rounded-lg border border-indigo-800/50 bg-indigo-900/20 p-3 text-center">
                    <p className="text-xs text-indigo-300">
                      No routes yet
                    </p>
                    <p className="text-[10px] text-indigo-400/70 mt-1">
                      Click source ports, then target ports to create routes
                    </p>
                  </div>
                )}

                {mapping
                  .filter((row) => row.targetPortId)
                  .map((row, idx) => {
                    const sp = sourcePorts.find((p) => p.id === row.sourcePortId);

                    const tvId = row.targetVertexId ?? targetVertexId ?? null;
                    const tv = vertices.find((v) => v.id === tvId);
                    const td = tv ? devices.find((d) => d.id === tv.deviceId) : null;
                    const tp = td?.ports?.find((p) => p.id === row.targetPortId);

                    const num = startNumber + idx;
                    const autoLabel = labelPrefix.trim()
                      ? `${labelPrefix}${String(num).padStart(4, "0")}`
                      : String(num);
                    const value = row.targetLabel ?? autoLabel;

                    return (
                      <div
                        key={row.sourcePortId}
                        className="flex items-center gap-2 text-[11px]"
                      >
                        <div className="flex-1 truncate">
                          <span className="font-semibold">
                            {sp ? formatPortLabel(sp) : row.sourcePortId}
                          </span>{" "}
                          <span className="text-slate-500">→</span>{" "}
                          <span className="font-semibold">
                            {tp ? formatPortLabel(tp) : row.targetPortId}
                          </span>
                        </div>
                        <input
                          className="w-28 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px]"
                          value={value}
                          onChange={(e) => {
                            const nextVal = e.target.value.toUpperCase();
                            setMapping((prev) =>
                              prev.map((r) =>
                                r.sourcePortId === row.sourcePortId
                                  ? {
                                      ...r,
                                      targetLabel: nextVal.trim() || null,
                                    }
                                  : r
                              )
                            );
                          }}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Right: Target ports */}
            <div className="flex-1 flex flex-col min-w-[280px]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-200">
                  Target Ports (IN)
                </h3>
                <span className="text-xs text-slate-400">
                  {targetPorts.length} ports
                </span>
              </div>
              <div className="flex-1 rounded-lg border border-slate-700 bg-slate-800/30 p-3 overflow-y-auto grid grid-cols-2 gap-2">
                {targetPorts.map((tp) => {
                  const targetVertex = vertices.find((v) => v.id === targetVertexId);
                  const targetDevice = targetVertex
                    ? devices.find((d) => d.id === targetVertex.deviceId)
                    : null;

                  const mappedRow = mapping.find(
                    (row) =>
                      row.targetPortId === tp.id &&
                      (row.targetVertexId ?? targetVertexId) === targetVertexId
                  );
                  const isMapped = !!mappedRow;
                  const sourcePort = isMapped
                    ? sourcePorts.find((sp) => sp.id === mappedRow?.sourcePortId)
                    : null;
                  const occ = targetOccupancy.get(tp.id) || targetOccupancy.get(tp.name);
                  const isOccupied = !!occ;
                  const isOccupiedByCurrentPair = isMapped;
                  const isOccupiedByOther = isOccupied && !isOccupiedByCurrentPair;
                  const disabledByOccupancy = isOccupiedByOther && !isMapped;

                  // Port compatibility check
                  const activeSourceId = armedSourceIds.length ? armedSourceIds[0] : selectedSourcePortId;
                  const activeSourcePort = activeSourceId ? sourcePorts.find((sp) => sp.id === activeSourceId) : null;
                  const compat = activeSourcePort ? checkPortCompatibility(activeSourcePort, tp) : { compatible: true };
                  const disabledByCompat = !compat.compatible;

                  const buttonDisabled = (!armedSourceIds.length && !isMapped) || disabledByOccupancy || disabledByCompat;

                  let occupiedText: string | null = null;
                  if (occ) {
                    const otherDevLabel = safeDeviceLabel(devices, occ.otherDeviceId);
                    occupiedText = `${otherDevLabel} / ${occ.otherPortName}`;
                  }

                  return (
                    <button
                      key={tp.id}
                      type="button"
                      disabled={buttonDisabled}
                      className={[
                        "text-left text-xs rounded-md border px-2 py-1 transition",
                        isMapped || isOccupiedByOther
                          ? "border-emerald-400 bg-emerald-700/80 text-slate-50"
                          : "border-slate-700 bg-slate-800/80 text-slate-100 hover:bg-slate-700",
                        buttonDisabled
                          ? "opacity-50 cursor-not-allowed"
                          : "",
                      ].join(" ")}
                      onClick={() => {
                        const nextSourceId = armedSourceIds.length
                          ? armedSourceIds[0]
                          : selectedSourcePortId;
                        if (!nextSourceId) return;
                        if (!targetVertexId) return;

                        const tv = vertices.find((v) => v.id === targetVertexId);
                        const td = tv ? devices.find((d) => d.id === tv.deviceId) : null;
                        if (!td) return;

                        setMapping((prev) => {
                          return prev.map((row) => {
                            // clear any previous mapping to this target port
                            if (
                              row.targetPortId === tp.id &&
                              (row.targetVertexId ?? targetVertexId) === targetVertexId
                            ) {
                              return {
                                ...row,
                                targetPortId: null,
                                targetVertexId: null,
                              };
                            }
                            // set mapping for armed source
                            if (row.sourcePortId === nextSourceId) {
                              return {
                                ...row,
                                targetVertexId: targetVertexId,
                                targetPortId: tp.id,
                              };
                            }
                            return row;
                          });
                        });
                        setArmedSourceIds((prev) => {
                          if (!prev.length) return prev;
                          const [, ...rest] = prev;
                          return rest;
                        });
                        setSelectedSourcePortId((prev) => {
                          if (!armedSourceIds.length) return prev;
                          const [, ...rest] = armedSourceIds;
                          return rest[0] ?? null;
                        });
                      }}
                    >
                      <div className="font-semibold truncate">{formatPortLabel(tp)}</div>
                      {isMapped && sourcePort && (
                        <div className="mt-0.5 text-[10px] text-slate-200 truncate">
                          ← {formatPortLabel(sourcePort)}
                        </div>
                      )}
                      {!isMapped && isOccupiedByOther && occupiedText && (
                        <div className="mt-0.5 text-[10px] text-slate-200 truncate">
                          ← {occupiedText}
                        </div>
                      )}
                      {disabledByCompat && compat.reason && (
                        <div className="mt-0.5 text-[10px] text-rose-400 truncate" title={compat.reason}>
                          ⚠ Incompatible
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {submitError && (
            <div className="rounded-lg border border-rose-800/50 bg-rose-900/20 px-4 py-2 text-sm text-rose-400">
              {submitError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-700 px-6 py-4">
          <div className="text-sm text-slate-400">
            {mappedCount > 0 ? (
              <span className="text-emerald-400">
                {mappedCount} connection{mappedCount !== 1 ? "s" : ""} ready to create
              </span>
            ) : (
              <span>Map source ports to target ports to create connections</span>
            )}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              className="rounded border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700 transition-colors"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              onClick={handleSubmit}
              disabled={!sourceVertexId || mappedCount === 0 || submitting}
            >
              {submitting ? "Creating..." : "Create Connections"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
