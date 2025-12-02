import React from "react";
import { BsCircleFill } from "react-icons/bs";
import type { GraphState } from "../lib/editor";

interface PropertiesTabProps {
  graph: GraphState;
  selectedDeviceId: string | null;
  mcpOnline: boolean;
}

export default function PropertiesTab({ graph, selectedDeviceId, mcpOnline }: PropertiesTabProps) {
  const selectedDevice = graph.devices.find((d) => d.id === selectedDeviceId) || null;
  const devicePorts = selectedDevice?.ports ?? [];
  const deviceConnections = (graph.connections ?? []).filter(
    (c) => c.from.deviceId === selectedDeviceId || c.to.deviceId === selectedDeviceId
  );

  if (!selectedDevice) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex-1 flex items-center justify-center text-xs text-slate-500 px-3 text-center">
          Select a device on the canvas to see its ports and connections.
        </div>
        <div className="mt-auto flex items-center justify-center pb-3">
          <BsCircleFill
            className={mcpOnline
              ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]"
              : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"}
            size={12}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="px-3 pt-2">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Device</div>
        <div className="text-sm font-semibold text-slate-100 truncate">{selectedDevice.id}</div>
        {selectedDevice.customName && (
          <div className="text-[11px] text-slate-400">{selectedDevice.customName}</div>
        )}
      </div>

      <div className="px-3">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Ports</div>
        <div className="max-h-48 overflow-y-auto rounded border border-slate-800 bg-slate-900/60">
          {devicePorts.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-500">No ports on this device.</div>
          ) : (
            <ul className="divide-y divide-slate-800 text-xs">
              {devicePorts.map((p) => (
                <li key={p.id} className="px-3 py-1.5 flex justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="font-medium text-slate-100">{p.name}</span>
                    <span className="text-[10px] text-slate-400">
                      {p.direction} · {p.type || p.family || "—"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="px-3 pb-2">
        <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Connections</div>
        <div className="max-h-48 overflow-y-auto rounded border border-slate-800 bg-slate-900/60">
          {deviceConnections.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-500">No connections on this device.</div>
          ) : (
            <ul className="divide-y divide-slate-800 text-[11px]">
              {deviceConnections.map((c) => (
                <li key={c.id} className="px-3 py-1.5">
                  <div className="font-medium text-slate-100">
                    {c.from.deviceId}:{c.from.portName} → {c.to.deviceId}:{c.to.portName}
                  </div>
                  <div className="text-[10px] text-slate-400">{c.family || c.type || "Unknown"}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-center pb-3">
        <BsCircleFill
          className={mcpOnline
            ? "text-green-400 drop-shadow-[0_0_6px_rgba(34,197,94,0.9)]"
            : "text-red-500 drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]"}
          size={12}
        />
      </div>
    </div>
  );
}
