import React, { useMemo } from "react";
import type { Device, DeviceVertex, GraphState, Port, VertexSide } from "../lib/editor";
import { getDeviceUiName } from "../lib/deviceDisplay";

interface Props {
  graph: GraphState;
  selectedDeviceId: string | null;
  onOpenVertexConnections: (vertexId: string, side: VertexSide) => void;
}

function getPortsForSide(device: Device | undefined, side: VertexSide): Port[] {
  if (!device) return [];
  const direction = side === "left" ? "IN" : "OUT";
  const filtered = device.ports.filter((p) => p.direction === direction);
  return filtered.length > 0 ? filtered : device.ports;
}

function computePortConnections(
  graph: GraphState,
  vertexId: string | null,
  ports: Port[],
): Record<string, number> {
  if (!vertexId) return {};
  const connections = graph.connections ?? [];
  const totals: Record<string, number> = {};

  const track = (port: Port) => {
    totals[port.id] = (totals[port.id] ?? 0) + 1;
  };

  for (const conn of connections) {
    if (conn.sourceVertexId === vertexId) {
      const match = ports.find((p) =>
        conn.from.portId ? p.id === conn.from.portId : p.name === conn.from.portName,
      );
      if (match) track(match);
    }
    if (conn.targetVertexId === vertexId) {
      const match = ports.find((p) =>
        conn.to.portId ? p.id === conn.to.portId : p.name === conn.to.portName,
      );
      if (match) track(match);
    }
  }

  return totals;
}

function renderPortDot(isConnected: boolean) {
  return (
    <div
      className={`h-2 w-2 rounded-full ${isConnected ? "bg-emerald-400" : "bg-slate-600"}`}
    />
  );
}

function VertexColumn({
  title,
  vertex,
  ports,
  graph,
  side,
  onOpen,
}: {
  title: string;
  vertex?: DeviceVertex;
  ports: Port[];
  graph: GraphState;
  side: VertexSide;
  onOpen: (vertexId: string, side: VertexSide) => void;
}) {
  const connections = useMemo(
    () => computePortConnections(graph, vertex?.id ?? null, ports),
    [graph, ports, vertex?.id],
  );
  const connectedCount = Object.keys(connections).length;
  const totalPorts = ports.length;
  const isDisabled = !vertex || totalPorts === 0;

  return (
    <div className="rounded border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
        <span className="font-semibold uppercase tracking-wide text-slate-300">{title}</span>
        {vertex ? (
          <span>
            {connectedCount} / {totalPorts} ports connected
          </span>
        ) : (
          <span className="text-slate-600">No vertex</span>
        )}
      </div>

      <button
        type="button"
        disabled={isDisabled}
        onClick={() => vertex && onOpen(vertex.id, side)}
        className={`w-full rounded px-2 py-1 text-left text-xs transition ${
          isDisabled
            ? "cursor-not-allowed bg-slate-800/40 text-slate-500"
            : "bg-slate-800/70 text-slate-200 hover:bg-slate-700/70"
        }`}
        title={isDisabled ? "No vertex to inspect" : "View connected devices"}
      >
        {ports.length === 0 ? (
          <div className="text-center text-slate-500">No ports</div>
        ) : (
          <div className="flex flex-col gap-1">
            {ports.map((port) => {
              const isConnected = (connections[port.id] ?? 0) > 0;
              return (
                <div key={port.id} className="flex items-center gap-2 truncate">
                  {renderPortDot(isConnected)}
                  <span className="truncate">{port.name}</span>
                </div>
              );
            })}
          </div>
        )}
      </button>
    </div>
  );
}

export function RiverPortOverview({ graph, selectedDeviceId, onOpenVertexConnections }: Props) {
  const device = graph.devices.find((d) => d.id === selectedDeviceId);
  const vertices = graph.deviceVertices ?? [];
  const leftVertex = vertices.find((v) => v.deviceId === selectedDeviceId && v.side === "left");
  const rightVertex = vertices.find((v) => v.deviceId === selectedDeviceId && v.side === "right");

  const leftPorts = getPortsForSide(device, "left");
  const rightPorts = getPortsForSide(device, "right");

  if (!selectedDeviceId) {
    return <div className="text-sm text-slate-400">Select a device to view its river ports.</div>;
  }

  if (!device) {
    return <div className="text-sm text-rose-400">Selected device not found.</div>;
  }

  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold text-slate-200">{getDeviceUiName(device)}</div>
      <div className="grid grid-cols-2 gap-2">
        <VertexColumn
          title="Left vertex"
          vertex={leftVertex}
          ports={leftPorts}
          graph={graph}
          side="left"
          onOpen={onOpenVertexConnections}
        />
        <VertexColumn
          title="Right vertex"
          vertex={rightVertex}
          ports={rightPorts}
          graph={graph}
          side="right"
          onOpen={onOpenVertexConnections}
        />
      </div>
    </div>
  );
}

export default RiverPortOverview;
