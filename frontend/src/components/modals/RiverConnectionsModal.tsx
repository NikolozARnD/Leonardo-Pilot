import React, { useMemo } from "react";
import type { GraphState } from "../../lib/editor";
import { getDeviceUiName } from "../../lib/deviceDisplay";

interface Props {
  graph: GraphState;
  vertexId: string;
  onClose: () => void;
}

interface ConnectionRow {
  portName: string;
  remoteDeviceId: string;
  remotePortName: string;
}

function resolvePortName(
  graph: GraphState,
  deviceId: string | null | undefined,
  portId: string | null | undefined,
  fallback: string | null | undefined,
) {
  if (!deviceId) return fallback ?? "—";
  const device = graph.devices.find((d) => d.id === deviceId);
  const port = device?.ports.find((p) => p.id === portId);
  if (port) return port.name;
  if (fallback) return fallback;
  return "—";
}

export function RiverConnectionsModal({ graph, vertexId, onClose }: Props) {
  const vertices = graph.deviceVertices ?? [];
  const vertex = vertices.find((v) => v.id === vertexId);
  const device = vertex ? graph.devices.find((d) => d.id === vertex.deviceId) : null;

  const rows = useMemo<ConnectionRow[]>(() => {
    const list: ConnectionRow[] = [];
    const connections = graph.connections ?? [];
    for (const conn of connections) {
      if (conn.sourceVertexId === vertexId) {
        const targetVertex = vertices.find((v) => v.id === conn.targetVertexId);
        const remoteDeviceId = targetVertex?.deviceId ?? conn.to.deviceId ?? "?";
        const portName = resolvePortName(graph, vertex?.deviceId, conn.from.portId, conn.from.portName);
        const remotePortName = resolvePortName(
          graph,
          remoteDeviceId,
          conn.to.portId,
          conn.to.portName,
        );
        list.push({
          portName,
          remoteDeviceId,
          remotePortName,
        });
      }
      if (conn.targetVertexId === vertexId) {
        const sourceVertex = vertices.find((v) => v.id === conn.sourceVertexId);
        const remoteDeviceId = sourceVertex?.deviceId ?? conn.from.deviceId ?? "?";
        const portName = resolvePortName(graph, vertex?.deviceId, conn.to.portId, conn.to.portName);
        const remotePortName = resolvePortName(
          graph,
          remoteDeviceId,
          conn.from.portId,
          conn.from.portName,
        );
        list.push({
          portName,
          remoteDeviceId,
          remotePortName,
        });
      }
    }
    return list;
  }, [graph, vertex?.deviceId, vertexId, vertices]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60">
      <div className="w-[420px] rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-lg">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400">River connections</div>
            <div className="text-sm font-semibold text-slate-100">
              {getDeviceUiName(device)}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto text-xs">
          {rows.length === 0 ? (
            <div className="rounded border border-dashed border-slate-700 px-3 py-2 text-center text-slate-500">
              No connections.
            </div>
          ) : (
            <div className="space-y-1">
              {rows.map((row, idx) => (
                <div key={`${row.portName}-${row.remoteDeviceId}-${idx}`} className="flex justify-between gap-2">
                  <span className="truncate text-slate-100">{row.portName}</span>
                  <span className="truncate text-slate-400">
                    → {getDeviceUiName(graph.devices.find((d) => d.id === row.remoteDeviceId))} /{" "}
                    {row.remotePortName}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default RiverConnectionsModal;
