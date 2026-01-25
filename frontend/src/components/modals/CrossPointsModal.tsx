import React, { useState, useMemo, useCallback } from "react";
import type { Device, DeviceCrossPoint, GraphState, Port } from "../../lib/editor";
import { getDeviceUiName } from "../../lib/deviceDisplay";

interface Props {
  open: boolean;
  graph: GraphState;
  selectedDeviceId: string | null;
  onClose: () => void;
  onUpdateDevice: (deviceId: string, updates: Record<string, unknown>) => void;
}

const CROSS_POINT_COLORS = [
  { name: "Default", value: "#94a3b8" },
  { name: "Red", value: "#ef4444" },
  { name: "Orange", value: "#f97316" },
  { name: "Amber", value: "#f59e0b" },
  { name: "Yellow", value: "#eab308" },
  { name: "Lime", value: "#84cc16" },
  { name: "Green", value: "#22c55e" },
  { name: "Teal", value: "#14b8a6" },
  { name: "Cyan", value: "#06b6d4" },
  { name: "Sky", value: "#0ea5e9" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Violet", value: "#8b5cf6" },
  { name: "Purple", value: "#a855f7" },
  { name: "Fuchsia", value: "#d946ef" },
  { name: "Pink", value: "#ec4899" },
];

function generateId() {
  return `xp_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36).slice(-4)}`;
}

export default function CrossPointsModal({
  open,
  graph,
  selectedDeviceId,
  onClose,
  onUpdateDevice,
}: Props) {
  const selectedDevice = useMemo(
    () => graph.devices.find((d) => d.id === selectedDeviceId) ?? null,
    [graph.devices, selectedDeviceId]
  );

  const inputPorts = useMemo(
    () => (selectedDevice?.ports ?? []).filter((p) => p.direction === "IN"),
    [selectedDevice]
  );

  const outputPorts = useMemo(
    () => (selectedDevice?.ports ?? []).filter((p) => p.direction === "OUT"),
    [selectedDevice]
  );

  const crossPoints = useMemo(
    () => selectedDevice?.crossPoints ?? [],
    [selectedDevice]
  );

  const [selectedColor, setSelectedColor] = useState(CROSS_POINT_COLORS[0].value);
  const [editingLabel, setEditingLabel] = useState<string | null>(null);
  const [labelValue, setLabelValue] = useState("");

  // Create a map for quick cross-point lookup: "fromPortId-toPortId" -> CrossPoint
  const crossPointMap = useMemo(() => {
    const map = new Map<string, DeviceCrossPoint>();
    for (const xp of crossPoints) {
      map.set(`${xp.fromPortId}-${xp.toPortId}`, xp);
    }
    return map;
  }, [crossPoints]);

  const toggleCrossPoint = useCallback(
    (inputPort: Port, outputPort: Port) => {
      if (!selectedDevice) return;

      const key = `${inputPort.id}-${outputPort.id}`;
      const existing = crossPointMap.get(key);

      let newCrossPoints: DeviceCrossPoint[];

      if (existing) {
        // Remove the cross-point
        newCrossPoints = crossPoints.filter((xp) => xp.id !== existing.id);
      } else {
        // Add new cross-point
        const newXp: DeviceCrossPoint = {
          id: generateId(),
          fromPortId: inputPort.id,
          fromPortName: inputPort.name,
          toPortId: outputPort.id,
          toPortName: outputPort.name,
          color: selectedColor,
        };
        newCrossPoints = [...crossPoints, newXp];
      }

      onUpdateDevice(selectedDevice.id, { crossPoints: newCrossPoints });
    },
    [selectedDevice, crossPointMap, crossPoints, selectedColor, onUpdateDevice]
  );

  const updateCrossPointColor = useCallback(
    (xpId: string, color: string) => {
      if (!selectedDevice) return;
      const newCrossPoints = crossPoints.map((xp) =>
        xp.id === xpId ? { ...xp, color } : xp
      );
      onUpdateDevice(selectedDevice.id, { crossPoints: newCrossPoints });
    },
    [selectedDevice, crossPoints, onUpdateDevice]
  );

  const updateCrossPointLabel = useCallback(
    (xpId: string, label: string) => {
      if (!selectedDevice) return;
      const newCrossPoints = crossPoints.map((xp) =>
        xp.id === xpId ? { ...xp, label: label || undefined } : xp
      );
      onUpdateDevice(selectedDevice.id, { crossPoints: newCrossPoints });
    },
    [selectedDevice, crossPoints, onUpdateDevice]
  );

  const clearAllCrossPoints = useCallback(() => {
    if (!selectedDevice) return;
    onUpdateDevice(selectedDevice.id, { crossPoints: [] });
  }, [selectedDevice, onUpdateDevice]);

  // Port comment (name) management - using existing commentIn/commentOut fields
  const getInputLabel = (port: Port) => port.commentIn?.trim() || port.name;
  const getOutputLabel = (port: Port) => port.commentOut?.trim() || port.name;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        className="w-[95vw] max-w-[1400px] max-h-[90vh] rounded-xl border border-slate-700 bg-slate-900 shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-4">
            <div className="text-sm font-semibold text-slate-100">
              Cross Points - {selectedDevice ? getDeviceUiName(selectedDevice) : "No device selected"}
            </div>
            {selectedDevice && (
              <div className="text-xs text-slate-400">
                {inputPorts.length} Inputs x {outputPorts.length} Outputs
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {selectedDevice && crossPoints.length > 0 && (
              <button
                type="button"
                onClick={clearAllCrossPoints}
                className="rounded px-2 py-1 text-xs text-rose-400 hover:bg-slate-800"
              >
                Clear All
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded px-2 py-1 text-sm text-slate-300 hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-hidden flex flex-col p-4 gap-4">
          {!selectedDevice ? (
            <div className="flex-1 flex items-center justify-center text-slate-500">
              Select a device on the canvas to configure its cross-points.
            </div>
          ) : inputPorts.length === 0 || outputPorts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-slate-500">
              This device needs both input and output ports to configure cross-points.
            </div>
          ) : (
            <>
              {/* Color picker */}
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>New cross-point color:</span>
                <div className="flex gap-1">
                  {CROSS_POINT_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setSelectedColor(c.value)}
                      className={`w-5 h-5 rounded border-2 ${
                        selectedColor === c.value
                          ? "border-white"
                          : "border-transparent"
                      }`}
                      style={{ backgroundColor: c.value }}
                      title={c.name}
                    />
                  ))}
                </div>
              </div>

              {/* Cross-point matrix */}
              <div className="flex-1 overflow-auto">
                <div className="min-w-max">
                  {/* Header row with output ports (destinations) */}
                  <div className="flex">
                    {/* Empty corner cell */}
                    <div className="w-24 h-20 flex-shrink-0 border-b border-r border-slate-700 bg-slate-800/50 flex items-end justify-center pb-2">
                      <span className="text-[10px] text-slate-500 -rotate-45">
                        IN / OUT
                      </span>
                    </div>

                    {/* Output port headers (vertical text) */}
                    {outputPorts.map((outPort) => (
                      <div
                        key={outPort.id}
                        className="w-10 h-20 flex-shrink-0 border-b border-r border-slate-700 bg-slate-800/50 relative"
                      >
                        <div
                          className="absolute bottom-1 left-1/2 transform -translate-x-1/2 origin-bottom-left -rotate-45 text-[10px] text-sky-300 whitespace-nowrap max-w-[70px] truncate"
                          title={getOutputLabel(outPort)}
                        >
                          {getOutputLabel(outPort)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Matrix rows */}
                  {inputPorts.map((inPort) => (
                    <div key={inPort.id} className="flex">
                      {/* Input port label (row header) */}
                      <div className="w-24 h-10 flex-shrink-0 border-b border-r border-slate-700 bg-slate-800/50 flex items-center px-2">
                        <span
                          className="text-[10px] text-emerald-300 truncate"
                          title={getInputLabel(inPort)}
                        >
                          {getInputLabel(inPort)}
                        </span>
                      </div>

                      {/* Cross-point cells */}
                      {outputPorts.map((outPort) => {
                        const key = `${inPort.id}-${outPort.id}`;
                        const xp = crossPointMap.get(key);
                        const isActive = !!xp;

                        return (
                          <div
                            key={outPort.id}
                            className={`w-10 h-10 flex-shrink-0 border-b border-r border-slate-700 flex items-center justify-center cursor-pointer transition-colors ${
                              isActive
                                ? "bg-slate-700/60"
                                : "bg-slate-900 hover:bg-slate-800"
                            }`}
                            onClick={() => toggleCrossPoint(inPort, outPort)}
                            title={`${getInputLabel(inPort)} -> ${getOutputLabel(outPort)}`}
                          >
                            {isActive && (
                              <div
                                className="w-5 h-5 rounded-full flex items-center justify-center"
                                style={{ backgroundColor: xp?.color || selectedColor }}
                              >
                                <span className="text-[8px] font-bold text-white">
                                  X
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Cross-points list */}
              {crossPoints.length > 0 && (
                <div className="border-t border-slate-700 pt-3">
                  <div className="text-xs font-semibold text-slate-300 mb-2">
                    Active Cross-Points ({crossPoints.length})
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                    {crossPoints.map((xp) => (
                      <div
                        key={xp.id}
                        className="flex items-center gap-2 bg-slate-800 rounded px-2 py-1 text-xs"
                      >
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: xp.color || "#94a3b8" }}
                        />
                        <span className="text-emerald-300">{xp.fromPortName}</span>
                        <span className="text-slate-500">→</span>
                        <span className="text-sky-300">{xp.toPortName}</span>
                        {editingLabel === xp.id ? (
                          <input
                            type="text"
                            value={labelValue}
                            onChange={(e) => setLabelValue(e.target.value)}
                            onBlur={() => {
                              updateCrossPointLabel(xp.id, labelValue);
                              setEditingLabel(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                updateCrossPointLabel(xp.id, labelValue);
                                setEditingLabel(null);
                              }
                              if (e.key === "Escape") {
                                setEditingLabel(null);
                              }
                            }}
                            className="w-20 bg-slate-700 border border-slate-600 rounded px-1 py-0.5 text-xs"
                            autoFocus
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLabel(xp.id);
                              setLabelValue(xp.label || "");
                            }}
                            className="text-slate-400 hover:text-slate-200"
                          >
                            {xp.label || "(label)"}
                          </button>
                        )}
                        <select
                          value={xp.color || "#94a3b8"}
                          onChange={(e) => updateCrossPointColor(xp.id, e.target.value)}
                          className="bg-slate-700 border border-slate-600 rounded text-xs py-0.5"
                        >
                          {CROSS_POINT_COLORS.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => toggleCrossPoint(
                            inputPorts.find((p) => p.id === xp.fromPortId)!,
                            outputPorts.find((p) => p.id === xp.toPortId)!
                          )}
                          className="text-rose-400 hover:text-rose-300 ml-1"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
