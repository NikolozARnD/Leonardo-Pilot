import React, { useEffect, useMemo, useState } from "react";
import type {
  CreateConnectionsFromVertexMappingPayload,
  Device,
  GraphState,
  Port,
} from "../../lib/editor";

interface Props {
  open: boolean;
  graph: GraphState;
  onClose: () => void;
  onCreate: (payload: CreateConnectionsFromVertexMappingPayload) => void;
}

interface MappingRow {
  sourcePortId: string;
  targetVertexId?: string | null;
  targetPortId?: string | null;
  targetLabel?: string | null;
}

function getDeviceLabel(devices: Device[], id: string) {
  const dev = devices.find((d) => d.id === id);
  return dev?.customName || dev?.id || id;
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

  const [sourceVertexId, setSourceVertexId] = useState<string | null>(
    vertexEndpoints[0]?.id ?? null
  );
  const [targetVertexId, setTargetVertexId] = useState<string | null>(
    vertexEndpoints[1]?.id ?? null
  );
  const [labelPrefix, setLabelPrefix] = useState("DV06");
  const [startNumber, setStartNumber] = useState(1);
  const [selectedSourcePortId, setSelectedSourcePortId] =
    useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSourceVertexId((prev) => prev ?? vertexEndpoints[0]?.id ?? null);
    setTargetVertexId((prev) => prev ?? vertexEndpoints[1]?.id ?? null);
  }, [open, vertexEndpoints]);

  const getPorts = (vertexId: string | null): Port[] => {
    if (!vertexId) return [];
    const v = vertices.find((vv) => vv.id === vertexId);
    if (!v) return [];
    const dev = devices.find((d) => d.id === v.deviceId);
    if (!dev) return [];
    return dev.ports ?? [];
  };

  const sourcePorts = useMemo(() => getPorts(sourceVertexId), [sourceVertexId, vertices, devices]);
  const targetPorts = useMemo(() => getPorts(targetVertexId), [targetVertexId, vertices, devices]);

  const [mapping, setMapping] = useState<MappingRow[]>(() =>
    sourcePorts.map((sp) => ({
      sourcePortId: sp.id,
      targetVertexId: null,
      targetPortId: null,
      targetLabel: null,
    }))
  );

  useEffect(() => {
    const initial: MappingRow[] = sourcePorts.map((sp) => ({
      sourcePortId: sp.id,
      targetVertexId: null,
      targetPortId: null,
      targetLabel: null,
    }));
    setMapping(initial);
    setSelectedSourcePortId(null);
  }, [sourcePorts]);

  if (!open) return null;

  const handleSubmit = () => {
    const sourceVertex = vertices.find((v) => v.id === sourceVertexId);
    if (!sourceVertex) return;

    onCreate({
      sourceDeviceId: sourceVertex.deviceId,
      sourceVertexId: sourceVertex.id,
      targetVertexId,
      mapping: mapping.map((row) => ({
        sourcePortId: row.sourcePortId,
        targetVertexId: row.targetVertexId ?? targetVertexId,
        targetPortId: row.targetPortId ?? null,
        targetLabel: row.targetLabel ?? null,
      })),
      labelPrefix,
      startNumber,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-[720px] max-w-[95vw] rounded-xl border border-slate-700 bg-slate-900 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="text-sm font-semibold text-slate-100">Vertex Connect</div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 text-sm text-slate-100">
          <div className="grid grid-cols-2 gap-4">
            <label className="block text-xs text-slate-400">
              Source vertex
              <select
                className="mt-1 w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
                value={sourceVertexId ?? ""}
                onChange={(e) => setSourceVertexId(e.target.value || null)}
              >
                <option value="">— none —</option>
                {vertexEndpoints.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.deviceLabel} ({v.side})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs text-slate-400">
              Target vertex
              <select
                className="mt-1 w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
                value={targetVertexId ?? ""}
                onChange={(e) => setTargetVertexId(e.target.value || null)}
              >
                <option value="">— none —</option>
                {vertexEndpoints.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.deviceLabel} ({v.side})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-300">
            <label className="flex items-center gap-2">
              Prefix
              <input
                className="w-24 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
                value={labelPrefix}
                onChange={(e) => setLabelPrefix(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2">
              Start from
              <input
                type="number"
                className="w-20 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
                value={startNumber}
                onChange={(e) => setStartNumber(parseInt(e.target.value || "1", 10) || 1)}
              />
            </label>
          </div>

          <div className="flex gap-6">
            {/* Left: Source ports */}
            <div className="flex-1">
              <div className="text-xs font-semibold mb-1">Source ports</div>
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-left">Port</th>
                    <th className="text-left w-20">Mapped to</th>
                    <th className="w-16"></th>
                  </tr>
                </thead>
                <tbody>
                  {mapping.map((row) => {
                    const sp = sourcePorts.find((p) => p.id === row.sourcePortId);
                    const isActive = selectedSourcePortId === row.sourcePortId;
                    return (
                      <tr key={row.sourcePortId}>
                        <td className="py-0.5">{sp?.name}</td>
                        <td className="py-0.5 text-slate-300">
                          {row.targetPortId ? (
                            row.targetLabel ?? <span className="text-slate-500">— mapped —</span>
                          ) : (
                            <span className="text-slate-500">— none —</span>
                          )}
                        </td>
                        <td className="py-0.5">
                          <button
                            type="button"
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              isActive
                                ? "bg-emerald-500 text-slate-900"
                                : "bg-emerald-700 text-white hover:bg-emerald-500"
                            }`}
                            onClick={() =>
                              setSelectedSourcePortId(
                                isActive ? null : row.sourcePortId
                              )
                            }
                          >
                            {isActive ? "Armed" : "Source"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Right: Target ports */}
            <div className="flex-1">
              <div className="text-xs font-semibold mb-1">Target ports</div>
              <div className="border border-slate-700 rounded max-h-64 overflow-y-auto">
                {targetPorts.map((tp) => {
                  const mappedRow = mapping.find(
                    (row) => row.targetPortId === tp.id && row.targetVertexId === targetVertexId
                  );
                  const isMapped = Boolean(mappedRow);
                  return (
                    <div
                      key={tp.id}
                      className="flex items-center justify-between px-2 py-1 border-b border-slate-800 last:border-b-0 text-xs"
                    >
                      <span className="truncate">{tp.name}</span>
                      <div className="flex items-center gap-2">
                        {isMapped && (
                          <span className="text-[10px] text-slate-400">
                            ← {sourcePorts.find((sp) => sp.id === mappedRow?.sourcePortId)?.name}
                          </span>
                        )}
                        <button
                          type="button"
                          className="px-2 py-0.5 rounded text-[11px] bg-emerald-700 text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-default"
                          disabled={!selectedSourcePortId}
                          onClick={() => {
                            if (!selectedSourcePortId) return;
                            if (!targetVertexId) return;

                            const targetVertex = vertices.find((v) => v.id === targetVertexId);
                            const targetDevice = devices.find(
                              (d) => d.id === targetVertex?.deviceId
                            );
                            const labelParts: string[] = [];
                            if (targetDevice) labelParts.push(getDeviceLabel(devices, targetDevice.id));
                            if (tp?.name) labelParts.push(tp.name);
                            const targetLabel = labelParts.join(" / ");

                            setMapping((prev) => {
                              const next = prev.map((row) => {
                                if (
                                  row.targetPortId === tp.id &&
                                  row.targetVertexId === targetVertexId
                                ) {
                                  return {
                                    ...row,
                                    targetPortId: null,
                                    targetVertexId: null,
                                    targetLabel: null,
                                  };
                                }
                                if (row.sourcePortId === selectedSourcePortId) {
                                  return {
                                    ...row,
                                    targetVertexId,
                                    targetPortId: tp.id,
                                    targetLabel,
                                  };
                                }
                                return row;
                              });
                              return next;
                            });
                            setSelectedSourcePortId(null);
                          }}
                        >
                          Dest
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
              onClick={handleSubmit}
              disabled={!sourceVertexId}
            >
              Create connections
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
