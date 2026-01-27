import React, { useState, useMemo, useCallback } from "react";
import { LuX, LuGrid, LuTrash2 } from "react-icons/lu";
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
  const [editingPortName, setEditingPortName] = useState<string | null>(null);
  const [portNameValue, setPortNameValue] = useState("");
  const [hoveredCell, setHoveredCell] = useState<{ inIdx: number; outIdx: number } | null>(null);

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

  // Update port X-Y name (commentIn for inputs, commentOut for outputs)
  const updatePortXYName = useCallback(
    (portId: string, direction: "IN" | "OUT", name: string) => {
      if (!selectedDevice) return;
      const newPorts = selectedDevice.ports.map((p) => {
        if (p.id !== portId) return p;
        if (direction === "IN") {
          return { ...p, commentIn: name || null };
        } else {
          return { ...p, commentOut: name || null };
        }
      });
      onUpdateDevice(selectedDevice.id, { ports: newPorts });
    },
    [selectedDevice, onUpdateDevice]
  );

  // Get display labels for ports
  const getInputLabel = (port: Port) => port.commentIn?.trim() || "";
  const getOutputLabel = (port: Port) => port.commentOut?.trim() || "";

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[85vh] w-[95vw] max-w-[1400px] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <div className="flex items-center gap-3">
            <LuGrid className="h-6 w-6 text-indigo-400" />
            <h2 className="text-xl font-semibold">Cross Points Configuration</h2>
            {selectedDevice && (
              <span className="ml-2 rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-400">
                {getDeviceUiName(selectedDevice)}
              </span>
            )}
            {selectedDevice && crossPoints.length > 0 && (
              <span className="rounded-full bg-emerald-900/50 px-3 py-1 text-xs text-emerald-400">
                {crossPoints.length} active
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
        <div className="flex-1 overflow-auto p-6">
          {!selectedDevice ? (
            <div className="rounded-lg border border-indigo-800/50 bg-indigo-900/20 p-8 text-center">
              <LuGrid className="h-12 w-12 text-indigo-400/50 mx-auto mb-3" />
              <p className="text-sm text-indigo-300">
                Select a device on the canvas to configure its cross-points.
              </p>
              <p className="text-xs text-indigo-400/70 mt-1">
                Cross-points define internal routing between input and output ports.
              </p>
            </div>
          ) : inputPorts.length === 0 || outputPorts.length === 0 ? (
            <div className="rounded-lg border border-amber-800/50 bg-amber-900/20 p-8 text-center">
              <p className="text-sm text-amber-300">
                This device needs both input and output ports to configure cross-points.
              </p>
              <p className="text-xs text-amber-400/70 mt-1">
                Inputs: {inputPorts.length} • Outputs: {outputPorts.length}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Color picker */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-sm text-slate-300">
                  <span className="font-medium">New cross-point color:</span>
                  <div className="flex gap-1">
                    {CROSS_POINT_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setSelectedColor(c.value)}
                        className={`w-6 h-6 rounded border-2 transition-all ${
                          selectedColor === c.value
                            ? "border-white scale-110"
                            : "border-transparent hover:border-slate-500"
                        }`}
                        style={{ backgroundColor: c.value }}
                        title={c.name}
                      />
                    ))}
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  {inputPorts.length} Inputs × {outputPorts.length} Outputs
                </div>
              </div>

              {/* Cross-point matrix */}
              <div className="overflow-auto rounded-lg border border-slate-700">
                <div className="min-w-max bg-slate-800/30">
                  {/* Header row with output ports (destinations) - X axis */}
                  <div className="flex">
                    {/* Corner cell with axis labels */}
                    <div className="w-32 h-28 flex-shrink-0 border-b border-r border-slate-700 bg-slate-800/50 flex flex-col items-center justify-end pb-2">
                      <div className="flex items-center gap-1 text-[10px]">
                        <span className="text-emerald-400">Y (IN)</span>
                        <span className="text-slate-500">\</span>
                        <span className="text-sky-400">X (OUT)</span>
                      </div>
                    </div>

                    {/* Output port headers (vertical text) - X axis - with editable names */}
                    {outputPorts.map((outPort, outIdx) => {
                      const xyName = getOutputLabel(outPort);
                      const isEditing = editingPortName === `out-${outPort.id}`;
                      const isHighlighted = hoveredCell?.outIdx === outIdx;
                      return (
                        <div
                          key={outPort.id}
                          className={`w-12 h-28 flex-shrink-0 border-b border-r border-slate-700 relative cursor-pointer transition-colors ${
                            isHighlighted ? "bg-sky-900/30" : "bg-slate-800/50 hover:bg-slate-700/50"
                          }`}
                          onClick={() => {
                            if (!isEditing) {
                              setEditingPortName(`out-${outPort.id}`);
                              setPortNameValue(xyName);
                            }
                          }}
                          title={`${outPort.name}${xyName ? ` (${xyName})` : ""} - Click to edit X name`}
                        >
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div
                              className="whitespace-nowrap"
                              style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                            >
                              <div className="text-[9px] text-slate-400">{outPort.name}</div>
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={portNameValue}
                                  onChange={(e) => setPortNameValue(e.target.value)}
                                  onBlur={() => {
                                    updatePortXYName(outPort.id, "OUT", portNameValue);
                                    setEditingPortName(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      updatePortXYName(outPort.id, "OUT", portNameValue);
                                      setEditingPortName(null);
                                    }
                                    if (e.key === "Escape") {
                                      setEditingPortName(null);
                                    }
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-16 bg-slate-700 border border-slate-500 rounded px-1 text-[10px] text-sky-300"
                                  style={{ writingMode: "horizontal-tb", transform: "none" }}
                                  autoFocus
                                />
                              ) : (
                                <div className="text-[10px] text-sky-300 max-w-[80px] truncate">
                                  {xyName || <span className="text-slate-600 italic">X</span>}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Matrix rows - Y axis */}
                  {inputPorts.map((inPort, inIdx) => {
                    const xyName = getInputLabel(inPort);
                    const isEditing = editingPortName === `in-${inPort.id}`;
                    const isRowHighlighted = hoveredCell?.inIdx === inIdx;
                    return (
                      <div key={inPort.id} className="flex">
                        {/* Input port label (row header) - Y axis - with editable name */}
                        <div
                          className={`w-32 h-10 flex-shrink-0 border-b border-r border-slate-700 flex items-center px-2 cursor-pointer transition-colors ${
                            isRowHighlighted ? "bg-emerald-900/30" : "bg-slate-800/50 hover:bg-slate-700/50"
                          }`}
                          onClick={() => {
                            if (!isEditing) {
                              setEditingPortName(`in-${inPort.id}`);
                              setPortNameValue(xyName);
                            }
                          }}
                          title={`${inPort.name}${xyName ? ` (${xyName})` : ""} - Click to edit Y name`}
                        >
                          <div className="flex flex-col">
                            <span className="text-[9px] text-slate-400">{inPort.name}</span>
                            {isEditing ? (
                              <input
                                type="text"
                                value={portNameValue}
                                onChange={(e) => setPortNameValue(e.target.value)}
                                onBlur={() => {
                                  updatePortXYName(inPort.id, "IN", portNameValue);
                                  setEditingPortName(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    updatePortXYName(inPort.id, "IN", portNameValue);
                                    setEditingPortName(null);
                                  }
                                  if (e.key === "Escape") {
                                    setEditingPortName(null);
                                  }
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-24 bg-slate-700 border border-slate-500 rounded px-1 text-[10px] text-emerald-300"
                                autoFocus
                              />
                            ) : (
                              <span className="text-[10px] text-emerald-300 truncate max-w-[100px]">
                                {xyName || <span className="text-slate-600 italic">Y</span>}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Cross-point cells */}
                        {outputPorts.map((outPort, outIdx) => {
                          const key = `${inPort.id}-${outPort.id}`;
                          const xp = crossPointMap.get(key);
                          const isActive = !!xp;
                          const isHovered = hoveredCell?.inIdx === inIdx && hoveredCell?.outIdx === outIdx;
                          const isInHighlightLine = hoveredCell?.inIdx === inIdx || hoveredCell?.outIdx === outIdx;

                          return (
                            <div
                              key={outPort.id}
                              className={`w-12 h-10 flex-shrink-0 border-b border-r border-slate-700 flex items-center justify-center cursor-pointer transition-colors ${
                                isHovered
                                  ? "bg-indigo-600/40 ring-2 ring-indigo-400 ring-inset"
                                  : isActive
                                    ? "bg-slate-700/60"
                                    : isInHighlightLine
                                      ? "bg-slate-800/80"
                                      : "bg-slate-900 hover:bg-slate-800"
                              }`}
                              onClick={() => toggleCrossPoint(inPort, outPort)}
                              onMouseEnter={() => setHoveredCell({ inIdx, outIdx })}
                              onMouseLeave={() => setHoveredCell(null)}
                              title={`${inPort.name}${getInputLabel(inPort) ? ` (${getInputLabel(inPort)})` : ""} → ${outPort.name}${getOutputLabel(outPort) ? ` (${getOutputLabel(outPort)})` : ""}`}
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
                    );
                  })}
                </div>
              </div>

              {/* Cross-points list */}
              {crossPoints.length > 0 && (
                <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-semibold text-slate-300">
                      Active Cross-Points ({crossPoints.length})
                    </h4>
                    <button
                      type="button"
                      onClick={clearAllCrossPoints}
                      className="flex items-center gap-1 rounded border border-rose-800/50 bg-rose-900/20 px-2 py-1 text-xs text-rose-400 hover:bg-rose-900/40 transition-colors"
                    >
                      <LuTrash2 size={12} />
                      Clear All
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                    {crossPoints.map((xp) => {
                      const inPort = inputPorts.find((p) => p.id === xp.fromPortId);
                      const outPort = outputPorts.find((p) => p.id === xp.toPortId);
                      const inXYName = inPort ? getInputLabel(inPort) : "";
                      const outXYName = outPort ? getOutputLabel(outPort) : "";
                      return (
                        <div
                          key={xp.id}
                          className="flex items-center gap-2 bg-slate-800 rounded px-2 py-1 text-xs"
                        >
                          <div
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: xp.color || "#94a3b8" }}
                          />
                          <span className="text-emerald-300">
                            {xp.fromPortName}
                            {inXYName && <span className="text-emerald-400/70 ml-1">({inXYName})</span>}
                          </span>
                          <span className="text-slate-500">→</span>
                          <span className="text-sky-300">
                            {xp.toPortName}
                            {outXYName && <span className="text-sky-400/70 ml-1">({outXYName})</span>}
                          </span>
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
                            onClick={() => {
                              if (inPort && outPort) {
                                toggleCrossPoint(inPort, outPort);
                              }
                            }}
                            className="text-rose-400 hover:text-rose-300 ml-1"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-700 px-6 py-4">
          <div className="text-sm text-slate-400">
            {selectedDevice ? (
              crossPoints.length > 0 ? (
                <span className="text-emerald-400">
                  {crossPoints.length} cross-point{crossPoints.length !== 1 ? "s" : ""} configured
                </span>
              ) : (
                <span>Click cells in the matrix to add cross-points</span>
              )
            ) : (
              <span>Select a device to configure cross-points</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
