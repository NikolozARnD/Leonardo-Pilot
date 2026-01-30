// frontend/src/components/ThreeCanvas/PropertiesPanel3D.tsx
// Properties panel for selected 3D objects

import React, { useCallback, useMemo, useState, useEffect } from 'react';
import { LuBox, LuServer, LuTruck, LuSquare, LuTrash2, LuEye, LuEyeOff, LuChevronDown, LuChevronRight, LuList, LuPencil, LuRotate3D, LuPlus, LuCable } from 'react-icons/lu';

// Tab type for Properties Panel
type PropertiesPanelTab = 'objects' | 'edit' | 'mines';

// Local storage key for persisting active tab
const TAB_STORAGE_KEY = 'leonardo-3d-properties-tab';
import {
  Canvas3DState,
  Object3D,
  RoomMesh,
  RackMesh,
  OBTruckMesh,
  OBTruckSideColors,
  MineMesh,
  MineDevice,
  formatMeasurement,
  parseDimension,
  calculateCableLength,
  calculateMineToCableDistance,
  RACK_CONSTANTS,
} from '../../lib/canvas3d';
import type { RackLayoutState, Rack } from '../../lib/racks';
import type { Device } from '../../lib/editor';

interface PropertiesPanel3DProps {
  state: Canvas3DState;
  onStateChange: (state: Canvas3DState) => void;
  rackLayout: RackLayoutState;
  projectDevices: Device[];
  onSelectObject?: (id: string) => void;
  onDeleteObject?: (id: string) => void;
}

export function PropertiesPanel3D({
  state,
  onStateChange,
  rackLayout,
  projectDevices,
  onSelectObject,
  onDeleteObject,
}: PropertiesPanel3DProps) {
  // Active tab state with persistence
  const [activeTab, setActiveTab] = useState<PropertiesPanelTab>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(TAB_STORAGE_KEY);
      if (saved === 'objects' || saved === 'edit' || saved === 'mines') return saved;
    }
    return 'objects';
  });

  // Persist active tab to localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(TAB_STORAGE_KEY, activeTab);
    }
  }, [activeTab]);

  const selectedObject = useMemo(() => {
    if (state.selectedObjectIds.length !== 1) return null;
    return state.objects.find(o => o.id === state.selectedObjectIds[0]) || null;
  }, [state.objects, state.selectedObjectIds]);

  const selectedRoute = useMemo(() => {
    if (state.selectedRouteIds.length !== 1) return null;
    return state.cableRoutes.find(r => r.id === state.selectedRouteIds[0]) || null;
  }, [state.cableRoutes, state.selectedRouteIds]);

  const linkedRack = useMemo(() => {
    if (!selectedObject || selectedObject.type !== 'rack') return null;
    const rackMesh = selectedObject as RackMesh;
    if (!rackMesh.linkedRackId) return null;
    return rackLayout.racks.find(r => r.id === rackMesh.linkedRackId) || null;
  }, [selectedObject, rackLayout.racks]);

  // Get all mines
  const mines = useMemo(() => {
    return state.objects.filter(o => o.type === 'mine') as MineMesh[];
  }, [state.objects]);

  // Get all racks with linked Leonardo racks
  const linkedRacks = useMemo(() => {
    return state.objects
      .filter(o => o.type === 'rack' && (o as RackMesh).linkedRackId)
      .map(o => {
        const rack = o as RackMesh;
        const leonardoRack = rackLayout.racks.find(r => r.id === rack.linkedRackId);
        return { mesh: rack, leonardoRack };
      })
      .filter(r => r.leonardoRack);
  }, [state.objects, rackLayout.racks]);

  // Update object property
  const updateObject = useCallback((updates: Partial<Object3D>) => {
    if (!selectedObject) return;
    const updatedObjects = state.objects.map(o => {
      if (o.id === selectedObject.id) {
        return { ...o, ...updates };
      }
      return o;
    });
    onStateChange({ ...state, objects: updatedObjects });
  }, [state, onStateChange, selectedObject]);

  // Handle object selection from list
  const handleSelectFromList = useCallback((id: string) => {
    if (onSelectObject) {
      onSelectObject(id);
    } else {
      onStateChange({
        ...state,
        selectedObjectIds: [id],
        selectedRouteIds: [],
      });
    }
  }, [state, onStateChange, onSelectObject]);

  // Handle delete from list
  const handleDeleteFromList = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDeleteObject) {
      onDeleteObject(id);
    } else {
      onStateChange({
        ...state,
        objects: state.objects.filter(o => o.id !== id),
        selectedObjectIds: state.selectedObjectIds.filter(i => i !== id),
      });
    }
  }, [state, onStateChange, onDeleteObject]);

  // Handle visibility toggle
  const handleToggleVisibility = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updatedObjects = state.objects.map(o => {
      if (o.id === id) {
        return { ...o, visible: o.visible === false ? true : false };
      }
      return o;
    });
    onStateChange({ ...state, objects: updatedObjects });
  }, [state, onStateChange]);

  // Add device to mine
  const handleAddDeviceToMine = useCallback((mineId: string, deviceId: string, rackId: string) => {
    const updatedObjects = state.objects.map(o => {
      if (o.id === mineId && o.type === 'mine') {
        const mine = o as MineMesh;
        // Check if device is already added
        if (mine.assignedDevices.some(d => d.deviceId === deviceId)) {
          return mine;
        }
        return {
          ...mine,
          assignedDevices: [
            ...mine.assignedDevices,
            { deviceId, rackId, addedAt: Date.now() },
          ],
        };
      }
      return o;
    });
    onStateChange({ ...state, objects: updatedObjects });
  }, [state, onStateChange]);

  // Remove device from mine
  const handleRemoveDeviceFromMine = useCallback((mineId: string, deviceId: string) => {
    const updatedObjects = state.objects.map(o => {
      if (o.id === mineId && o.type === 'mine') {
        const mine = o as MineMesh;
        return {
          ...mine,
          assignedDevices: mine.assignedDevices.filter(d => d.deviceId !== deviceId),
        };
      }
      return o;
    });
    onStateChange({ ...state, objects: updatedObjects });
  }, [state, onStateChange]);

  // Update mine name
  const handleUpdateMineName = useCallback((mineId: string, newName: string) => {
    const updatedObjects = state.objects.map(o => {
      if (o.id === mineId && o.type === 'mine') {
        return { ...o, name: newName, mineName: newName } as MineMesh;
      }
      return o;
    });
    onStateChange({ ...state, objects: updatedObjects });
  }, [state, onStateChange]);

  // Get icon for object type
  const getObjectIcon = (type: string) => {
    switch (type) {
      case 'room': return <LuBox size={14} className="text-blue-400" />;
      case 'rack': return <LuServer size={14} className="text-green-400" />;
      case 'ob-truck': return <LuTruck size={14} className="text-purple-400" />;
      case 'mine': return <LuSquare size={14} className="text-orange-400" />;
      default: return <LuBox size={14} className="text-slate-400" />;
    }
  };

  // Group objects by type
  const objectsByType = useMemo(() => {
    const groups: Record<string, Object3D[]> = {};
    for (const obj of state.objects) {
      if (!groups[obj.type]) groups[obj.type] = [];
      groups[obj.type].push(obj);
    }
    return groups;
  }, [state.objects]);

  // Collapsed state for groups
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  const toggleGroup = (type: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  // Tab buttons component
  const TabButton = ({ tab, label, icon }: { tab: PropertiesPanelTab; label: string; icon: React.ReactNode }) => (
    <button
      onClick={() => setActiveTab(tab)}
      className={`flex-1 flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium transition-colors ${
        activeTab === tab
          ? 'bg-sky-600 text-white'
          : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  // Render Objects Tab content
  const renderObjectsTab = () => (
    <div className="flex-1 overflow-y-auto">
      {/* Scene Summary */}
      <div className="bg-slate-700/50 rounded p-3 mb-4">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="text-slate-400">Objects:</span>
            <span className="ml-2 text-white font-medium">{state.objects.length}</span>
          </div>
          <div>
            <span className="text-slate-400">Mines:</span>
            <span className="ml-2 text-orange-400 font-medium">{mines.length}</span>
          </div>
          <div>
            <span className="text-slate-400">Racks:</span>
            <span className="ml-2 text-white font-medium">
              {state.objects.filter(o => o.type === 'rack').length}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Linked:</span>
            <span className="ml-2 text-green-400 font-medium">
              {linkedRacks.length}
            </span>
          </div>
        </div>
      </div>

      {/* Object List */}
      {state.objects.length === 0 ? (
        <div className="text-slate-500 text-center py-8">
          <p>No objects in scene.</p>
          <p className="text-xs mt-2">Use the toolbar to add rooms, racks, or mines.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {Object.entries(objectsByType).map(([type, objects]) => (
            <div key={type} className="bg-slate-800/50 rounded overflow-hidden">
              {/* Group header */}
              <button
                onClick={() => toggleGroup(type)}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-slate-700/50 transition-colors"
              >
                {collapsedGroups.has(type) ? (
                  <LuChevronRight size={14} />
                ) : (
                  <LuChevronDown size={14} />
                )}
                {getObjectIcon(type)}
                <span className="capitalize flex-1 text-left">
                  {type.replace('-', ' ')}s
                </span>
                <span className="text-xs text-slate-400 bg-slate-700 px-2 py-0.5 rounded">
                  {objects.length}
                </span>
              </button>

              {/* Object items */}
              {!collapsedGroups.has(type) && (
                <div className="border-t border-slate-700">
                  {objects.map(obj => {
                    const isSelected = state.selectedObjectIds.includes(obj.id);
                    return (
                      <div
                        key={obj.id}
                        onClick={() => handleSelectFromList(obj.id)}
                        className={`flex items-center gap-2 px-3 py-1.5 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-sky-600/30 border-l-2 border-sky-500'
                            : 'hover:bg-slate-700/50 border-l-2 border-transparent'
                        }`}
                      >
                        <span className="flex-1 truncate text-xs">{obj.name}</span>

                        {/* Visibility toggle */}
                        <button
                          onClick={(e) => handleToggleVisibility(obj.id, e)}
                          className={`p-1 rounded hover:bg-slate-600 ${
                            obj.visible === false ? 'text-slate-500' : 'text-slate-300'
                          }`}
                          title={obj.visible === false ? 'Show' : 'Hide'}
                        >
                          {obj.visible === false ? <LuEyeOff size={12} /> : <LuEye size={12} />}
                        </button>

                        {/* Delete button */}
                        <button
                          onClick={(e) => handleDeleteFromList(obj.id, e)}
                          className="p-1 rounded hover:bg-red-600/50 text-slate-400 hover:text-red-300"
                          title="Delete"
                        >
                          <LuTrash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // Render Edit Tab content (properties of selected object)
  const renderEditTab = () => {
    if (!selectedObject && !selectedRoute) {
      return (
        <div className="text-slate-500 text-center py-8">
          <p>No object selected.</p>
          <p className="text-xs mt-2">Select an object from the Objects tab or click on the canvas.</p>
        </div>
      );
    }

    // Object properties
    if (selectedObject) {
      return (
        <div className="space-y-4">
          <h3 className="font-semibold text-lg capitalize">
            {selectedObject.type === 'mine' ? 'Mine' : selectedObject.type.replace('-', ' ')}
          </h3>

          {/* Common properties */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Name</label>
            <input
              type="text"
              value={selectedObject.name}
              onChange={e => updateObject({ name: e.target.value })}
              className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
            />
          </div>

          {/* Position */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Position</label>
            <div className="grid grid-cols-3 gap-2">
              {(['x', 'y', 'z'] as const).map(axis => (
                <div key={axis}>
                  <label className="block text-[10px] text-slate-500 uppercase">{axis}</label>
                  <input
                    type="number"
                    value={Math.round(selectedObject.position[axis])}
                    onChange={e => {
                      const value = parseFloat(e.target.value) || 0;
                      updateObject({
                        position: { ...selectedObject.position, [axis]: value },
                      });
                    }}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                  />
                </div>
              ))}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">Values in mm</div>
          </div>

          {/* Rotation */}
          <div>
            <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
              <LuRotate3D size={12} />
              Rotation
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['x', 'y', 'z'] as const).map(axis => (
                <div key={axis}>
                  <label className="block text-[10px] text-slate-500 uppercase">{axis}</label>
                  <input
                    type="number"
                    value={Math.round(selectedObject.rotation[axis])}
                    onChange={e => {
                      const value = parseFloat(e.target.value) || 0;
                      updateObject({
                        rotation: { ...selectedObject.rotation, [axis]: value },
                      });
                    }}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                  />
                </div>
              ))}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">Values in degrees</div>
          </div>

          {/* Dimensions */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Dimensions</label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500">Width</label>
                <input
                  type="number"
                  value={Math.round(selectedObject.dimensions.width)}
                  onChange={e => {
                    const value = parseFloat(e.target.value) || 0;
                    updateObject({
                      dimensions: { ...selectedObject.dimensions, width: value },
                    });
                  }}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500">Height</label>
                <input
                  type="number"
                  value={Math.round(selectedObject.dimensions.height)}
                  onChange={e => {
                    const value = parseFloat(e.target.value) || 0;
                    updateObject({
                      dimensions: { ...selectedObject.dimensions, height: value },
                    });
                  }}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500">Depth</label>
                <input
                  type="number"
                  value={Math.round(selectedObject.dimensions.depth)}
                  onChange={e => {
                    const value = parseFloat(e.target.value) || 0;
                    updateObject({
                      dimensions: { ...selectedObject.dimensions, depth: value },
                    });
                  }}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
            </div>
            <div className="text-[10px] text-slate-500 mt-1">Values in mm</div>
          </div>

          {/* Color */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Color</label>
            <input
              type="color"
              value={selectedObject.color || '#666666'}
              onChange={e => updateObject({ color: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>

          {/* Opacity */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Opacity: {Math.round((selectedObject.opacity || 1) * 100)}%
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={selectedObject.opacity || 1}
              onChange={e => updateObject({ opacity: parseFloat(e.target.value) })}
              className="w-full"
            />
          </div>

          {/* Visibility */}
          <div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={selectedObject.visible !== false}
                onChange={e => updateObject({ visible: e.target.checked })}
                className="rounded"
              />
              <span className="text-sm">Visible</span>
            </label>
          </div>

          {/* Type-specific properties */}
          {selectedObject.type === 'rack' && (
            <RackProperties
              mesh={selectedObject as RackMesh}
              linkedRack={linkedRack}
              onUpdate={updateObject}
              rackLayout={rackLayout}
              projectDevices={projectDevices}
            />
          )}

          {selectedObject.type === 'room' && (
            <RoomProperties
              mesh={selectedObject as RoomMesh}
              onUpdate={updateObject}
            />
          )}

          {selectedObject.type === 'ob-truck' && (
            <OBTruckProperties
              mesh={selectedObject as OBTruckMesh}
              onUpdate={updateObject}
            />
          )}

          {selectedObject.type === 'mine' && (
            <MineProperties
              mesh={selectedObject as MineMesh}
              onUpdate={updateObject}
              linkedRacks={linkedRacks}
              projectDevices={projectDevices}
              onAddDevice={(deviceId, rackId) => handleAddDeviceToMine(selectedObject.id, deviceId, rackId)}
              onRemoveDevice={(deviceId) => handleRemoveDeviceFromMine(selectedObject.id, deviceId)}
            />
          )}
        </div>
      );
    }

    return null;
  };

  // Render Mines Tab content
  const renderMinesTab = () => (
    <div className="flex-1 overflow-y-auto space-y-4">
      {/* Grid selection info when surface-grid tool is active */}
      {state.activeTool === 'surface-grid' && (
        <div className="bg-orange-600/20 border border-orange-600/50 rounded p-3">
          <h4 className="text-sm font-semibold text-orange-400 mb-2">Surface Grid Mode</h4>
          {state.selectedGridCells && state.selectedGridCells.length > 0 ? (
            <div>
              <p className="text-xs text-slate-300">
                {state.selectedGridCells.length} cell{state.selectedGridCells.length !== 1 ? 's' : ''} selected
              </p>
              <p className="text-[10px] text-slate-400 mt-1">
                Use the toolbar to create a mine from selection
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Click cells on surfaces to select them
            </p>
          )}
        </div>
      )}

      {mines.length === 0 && state.activeTool !== 'surface-grid' ? (
        <div className="text-slate-500 text-center py-8">
          <p>No mines in scene.</p>
          <p className="text-xs mt-2">Use the Surface Grid tool to draw cable pathways.</p>
        </div>
      ) : mines.length === 0 ? null : (
        <>
          {/* Mines list */}
          {mines.map(mine => {
            const isSelected = state.selectedObjectIds.includes(mine.id);
            return (
              <div
                key={mine.id}
                className={`bg-slate-800/50 rounded p-3 ${isSelected ? 'ring-2 ring-orange-500' : ''}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <input
                    type="text"
                    value={mine.mineName}
                    onChange={(e) => handleUpdateMineName(mine.id, e.target.value)}
                    className="bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm font-semibold text-orange-400"
                  />
                  <button
                    onClick={() => handleSelectFromList(mine.id)}
                    className="text-xs bg-slate-700 hover:bg-slate-600 px-2 py-1 rounded"
                  >
                    Select
                  </button>
                </div>

                <div className="text-xs text-slate-400 mb-2">
                  {mine.surface} • {mine.placement}
                </div>

                {/* Assigned devices */}
                <div className="mt-2">
                  <div className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                    <LuCable size={12} />
                    Assigned Devices ({mine.assignedDevices.length})
                  </div>

                  {mine.assignedDevices.length > 0 ? (
                    <div className="space-y-1">
                      {mine.assignedDevices.map(assignedDevice => {
                        const device = projectDevices.find(d => d.id === assignedDevice.deviceId);
                        const rack = rackLayout.racks.find(r => r.id === assignedDevice.rackId);
                        return (
                          <div
                            key={assignedDevice.deviceId}
                            className="flex items-center justify-between bg-slate-700/50 rounded px-2 py-1 text-xs"
                          >
                            <span>
                              {device?.customName || device?.type || assignedDevice.deviceId}
                              {rack && <span className="text-slate-500 ml-1">({rack.name})</span>}
                            </span>
                            <button
                              onClick={() => handleRemoveDeviceFromMine(mine.id, assignedDevice.deviceId)}
                              className="text-red-400 hover:text-red-300"
                            >
                              <LuTrash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 italic">
                      No devices assigned
                    </div>
                  )}

                  {/* Add device dropdown */}
                  {linkedRacks.length > 0 && (
                    <MineDeviceAdder
                      mineId={mine.id}
                      linkedRacks={linkedRacks}
                      projectDevices={projectDevices}
                      assignedDeviceIds={mine.assignedDevices.map(d => d.deviceId)}
                      onAddDevice={handleAddDeviceToMine}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {/* Cable distances between mines */}
          {mines.length >= 2 && (
            <div className="bg-slate-700/30 rounded p-3 mt-4">
              <h4 className="text-sm font-semibold text-orange-400 mb-2">Cable Distances</h4>
              <div className="space-y-1 text-xs">
                {mines.map((mine1, i) =>
                  mines.slice(i + 1).map(mine2 => {
                    const distance = calculateMineToCableDistance(mine1, mine2);
                    return (
                      <div key={`${mine1.id}-${mine2.id}`} className="flex justify-between">
                        <span>{mine1.mineName} → {mine2.mineName}</span>
                        <span className="font-mono text-green-400">
                          {formatMeasurement(distance, state.measurements.unit)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  // Main panel render with tabs
  return (
    <div className="flex flex-col h-full text-sm">
      {/* Tab buttons */}
      <div className="flex border-b border-slate-700">
        <TabButton tab="objects" label="Objects" icon={<LuList size={14} />} />
        <TabButton tab="edit" label="Edit" icon={<LuPencil size={14} />} />
        <TabButton tab="mines" label="Mines" icon={<LuCable size={14} />} />
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'objects' && renderObjectsTab()}
        {activeTab === 'edit' && renderEditTab()}
        {activeTab === 'mines' && renderMinesTab()}
      </div>

      {/* Help text */}
      <div className="p-4 border-t border-slate-700 text-xs text-slate-500">
        <p>Press <kbd className="bg-slate-700 px-1 rounded">ESC</kbd> to deselect.</p>
        <p className="mt-1">Press <kbd className="bg-slate-700 px-1 rounded">Delete</kbd> to remove selected.</p>
      </div>
    </div>
  );
}

// Mine device adder component
interface MineDeviceAdderProps {
  mineId: string;
  linkedRacks: { mesh: RackMesh; leonardoRack: Rack | undefined }[];
  projectDevices: Device[];
  assignedDeviceIds: string[];
  onAddDevice: (mineId: string, deviceId: string, rackId: string) => void;
}

function MineDeviceAdder({ mineId, linkedRacks, projectDevices, assignedDeviceIds, onAddDevice }: MineDeviceAdderProps) {
  const [selectedRackId, setSelectedRackId] = useState<string>('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  // Get devices from selected rack
  const availableDevices = useMemo(() => {
    if (!selectedRackId) return [];
    const rackData = linkedRacks.find(r => r.leonardoRack?.id === selectedRackId);
    if (!rackData?.leonardoRack?.devices) return [];

    return rackData.leonardoRack.devices
      .filter(slot => !assignedDeviceIds.includes(slot.deviceId))
      .map(slot => {
        const device = projectDevices.find(d => d.id === slot.deviceId);
        return { ...slot, device };
      })
      .filter(d => d.device);
  }, [selectedRackId, linkedRacks, projectDevices, assignedDeviceIds]);

  const handleAdd = () => {
    if (selectedDeviceId && selectedRackId) {
      onAddDevice(mineId, selectedDeviceId, selectedRackId);
      setSelectedDeviceId('');
    }
  };

  return (
    <div className="mt-2 flex gap-1">
      <select
        value={selectedRackId}
        onChange={(e) => {
          setSelectedRackId(e.target.value);
          setSelectedDeviceId('');
        }}
        className="flex-1 bg-slate-700 border border-slate-600 rounded px-1 py-1 text-xs"
      >
        <option value="">Select Rack</option>
        {linkedRacks.map(r => (
          <option key={r.leonardoRack?.id} value={r.leonardoRack?.id}>
            {r.leonardoRack?.name}
          </option>
        ))}
      </select>

      <select
        value={selectedDeviceId}
        onChange={(e) => setSelectedDeviceId(e.target.value)}
        className="flex-1 bg-slate-700 border border-slate-600 rounded px-1 py-1 text-xs"
        disabled={!selectedRackId}
      >
        <option value="">Select Device</option>
        {availableDevices.map(d => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.device?.customName || d.device?.type}
          </option>
        ))}
      </select>

      <button
        onClick={handleAdd}
        disabled={!selectedDeviceId}
        className="bg-orange-600 hover:bg-orange-700 disabled:bg-slate-700 disabled:text-slate-500 px-2 py-1 rounded text-xs"
      >
        <LuPlus size={12} />
      </button>
    </div>
  );
}

// Type-specific property components
interface RackPropertiesProps {
  mesh: RackMesh;
  linkedRack: Rack | null;
  onUpdate: (updates: Partial<RackMesh>) => void;
  rackLayout: RackLayoutState;
  projectDevices: Device[];
}

function RackProperties({ mesh, linkedRack, onUpdate, rackLayout, projectDevices }: RackPropertiesProps) {
  return (
    <div className="space-y-4 border-t border-slate-700 pt-4 mt-4">
      <h4 className="text-sm font-semibold text-slate-300">Rack Properties</h4>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs text-slate-400 mb-1">U Height</label>
          <select
            value={mesh.uHeight}
            onChange={e => {
              const uHeight = parseInt(e.target.value, 10);
              onUpdate({
                uHeight,
                dimensions: {
                  ...mesh.dimensions,
                  height: uHeight * RACK_CONSTANTS.U_HEIGHT,
                },
              });
            }}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          >
            {[12, 16, 20, 22, 24, 28, 32, 36, 42, 45, 47, 48].map(u => (
              <option key={u} value={u}>{u}U</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Rail Depth</label>
          <div className="text-sm text-slate-300">
            {Math.round(mesh.railDepth)}mm
          </div>
        </div>
      </div>

      {/* Linked Leonardo rack info */}
      <div className="bg-slate-700/50 rounded p-3">
        <div className="text-xs text-slate-400 mb-2">Linked Leonardo Rack</div>
        {linkedRack ? (
          <div>
            <div className="font-semibold text-green-400">{linkedRack.name}</div>
            <div className="text-xs text-slate-400 mt-1">
              {linkedRack.uHeight}U • {linkedRack.devices?.length || 0} devices
            </div>
            {linkedRack.site && (
              <div className="text-xs text-slate-500">
                Site: {linkedRack.site}
              </div>
            )}
            {linkedRack.location && (
              <div className="text-xs text-slate-500">
                Location: {linkedRack.location}
              </div>
            )}

            {/* Show devices in rack */}
            {linkedRack.devices && linkedRack.devices.length > 0 && (
              <div className="mt-2 border-t border-slate-600 pt-2">
                <div className="text-xs text-slate-400 mb-1">Devices:</div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {linkedRack.devices.map(slot => {
                    const device = projectDevices.find(d => d.id === slot.deviceId);
                    return (
                      <div key={slot.deviceId} className="text-xs flex justify-between">
                        <span>{device?.customName || device?.type || slot.deviceId}</span>
                        <span className="text-slate-500">U{slot.uStart}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-slate-500 text-sm">
            Not linked to any Leonardo rack.
            <br />
            Use the "Assign Rack" tool to link.
          </div>
        )}
      </div>
    </div>
  );
}

interface RoomPropertiesProps {
  mesh: RoomMesh;
  onUpdate: (updates: Partial<RoomMesh>) => void;
}

function RoomProperties({ mesh, onUpdate }: RoomPropertiesProps) {
  return (
    <div className="space-y-4 border-t border-slate-700 pt-4 mt-4">
      <h4 className="text-sm font-semibold text-slate-300">Room Properties</h4>

      <div>
        <label className="block text-xs text-slate-400 mb-1">Wall Thickness</label>
        <input
          type="number"
          value={Math.round(mesh.wallThickness)}
          onChange={e => onUpdate({ wallThickness: parseFloat(e.target.value) || 100 })}
          className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
        />
        <div className="text-[10px] text-slate-500 mt-1">mm</div>
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={mesh.hasFloor}
            onChange={e => onUpdate({ hasFloor: e.target.checked })}
            className="rounded"
          />
          <span className="text-sm">Has Floor</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={mesh.hasCeiling}
            onChange={e => onUpdate({ hasCeiling: e.target.checked })}
            className="rounded"
          />
          <span className="text-sm">Has Ceiling</span>
        </label>
      </div>
    </div>
  );
}

interface OBTruckPropertiesProps {
  mesh: OBTruckMesh;
  onUpdate: (updates: Partial<OBTruckMesh>) => void;
}

function OBTruckProperties({ mesh, onUpdate }: OBTruckPropertiesProps) {
  // Get current side colors with defaults
  const sideColors = mesh.sideColors || {
    floor: { color: '#2a2a2a', opacity: 0.6 },
    walls: { color: '#1e3a5f', opacity: 0.4 },
    roof: { color: '#1a1a2e', opacity: 0.3 },
  };

  // Update a specific side's color or opacity
  const updateSideColor = (side: 'floor' | 'walls' | 'roof', key: 'color' | 'opacity', value: string | number) => {
    onUpdate({
      sideColors: {
        ...sideColors,
        [side]: {
          ...sideColors[side],
          [key]: value,
        },
      },
    });
  };

  // Update selected side for editing
  const selectSide = (side: 'floor' | 'walls' | 'roof' | null) => {
    onUpdate({ selectedSide: side });
  };

  return (
    <div className="space-y-4 border-t border-slate-700 pt-4 mt-4">
      <h4 className="text-sm font-semibold text-slate-300">OB Truck Properties</h4>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Body Length</label>
          <input
            type="number"
            value={Math.round(mesh.bodyLength)}
            onChange={e => onUpdate({ bodyLength: parseFloat(e.target.value) || 8000 })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Cabin Length</label>
          <input
            type="number"
            value={Math.round(mesh.cabinLength)}
            onChange={e => onUpdate({ cabinLength: parseFloat(e.target.value) || 2000 })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Wheelwell Height</label>
          <input
            type="number"
            value={Math.round(mesh.wheelwellHeight)}
            onChange={e => onUpdate({ wheelwellHeight: parseFloat(e.target.value) || 500 })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Wall Thickness</label>
          <input
            type="number"
            value={Math.round(mesh.wallThickness)}
            onChange={e => onUpdate({ wallThickness: parseFloat(e.target.value) || 80 })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          />
        </div>
      </div>
      <div className="text-[10px] text-slate-500">All values in mm</div>

      {/* Side Colors Section */}
      <div className="border-t border-slate-600 pt-4">
        <h5 className="text-xs font-semibold text-slate-300 mb-3">Side Colors & Opacity</h5>

        {/* Side selector buttons */}
        <div className="flex gap-2 mb-3">
          {(['floor', 'walls', 'roof'] as const).map(side => (
            <button
              key={side}
              onClick={() => selectSide(mesh.selectedSide === side ? null : side)}
              className={`flex-1 px-2 py-1 text-xs rounded transition-colors ${
                mesh.selectedSide === side
                  ? 'bg-yellow-600 text-white'
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {side.charAt(0).toUpperCase() + side.slice(1)}
            </button>
          ))}
        </div>

        {/* Floor */}
        <div className={`space-y-2 p-2 rounded ${mesh.selectedSide === 'floor' ? 'bg-yellow-600/20 border border-yellow-600/50' : 'bg-slate-800/50'}`}>
          <div className="text-xs text-slate-400 font-medium">Floor</div>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={sideColors.floor.color}
              onChange={e => updateSideColor('floor', 'color', e.target.value)}
              className="w-8 h-8 rounded cursor-pointer"
            />
            <div className="flex-1">
              <label className="block text-[10px] text-slate-500">
                Opacity: {Math.round(sideColors.floor.opacity * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sideColors.floor.opacity}
                onChange={e => updateSideColor('floor', 'opacity', parseFloat(e.target.value))}
                className="w-full"
              />
            </div>
          </div>
        </div>

        {/* Walls */}
        <div className={`space-y-2 p-2 rounded mt-2 ${mesh.selectedSide === 'walls' ? 'bg-yellow-600/20 border border-yellow-600/50' : 'bg-slate-800/50'}`}>
          <div className="text-xs text-slate-400 font-medium">Walls</div>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={sideColors.walls.color}
              onChange={e => updateSideColor('walls', 'color', e.target.value)}
              className="w-8 h-8 rounded cursor-pointer"
            />
            <div className="flex-1">
              <label className="block text-[10px] text-slate-500">
                Opacity: {Math.round(sideColors.walls.opacity * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sideColors.walls.opacity}
                onChange={e => updateSideColor('walls', 'opacity', parseFloat(e.target.value))}
                className="w-full"
              />
            </div>
          </div>
        </div>

        {/* Roof */}
        <div className={`space-y-2 p-2 rounded mt-2 ${mesh.selectedSide === 'roof' ? 'bg-yellow-600/20 border border-yellow-600/50' : 'bg-slate-800/50'}`}>
          <div className="text-xs text-slate-400 font-medium">Roof</div>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={sideColors.roof.color}
              onChange={e => updateSideColor('roof', 'color', e.target.value)}
              className="w-8 h-8 rounded cursor-pointer"
            />
            <div className="flex-1">
              <label className="block text-[10px] text-slate-500">
                Opacity: {Math.round(sideColors.roof.opacity * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sideColors.roof.opacity}
                onChange={e => updateSideColor('roof', 'opacity', parseFloat(e.target.value))}
                className="w-full"
              />
            </div>
          </div>
        </div>

        <div className="text-[10px] text-slate-500 mt-2">
          Click a side to highlight it in the 3D view
        </div>
      </div>
    </div>
  );
}

interface MinePropertiesProps {
  mesh: MineMesh;
  onUpdate: (updates: Partial<MineMesh>) => void;
  linkedRacks: { mesh: RackMesh; leonardoRack: Rack | undefined }[];
  projectDevices: Device[];
  onAddDevice: (deviceId: string, rackId: string) => void;
  onRemoveDevice: (deviceId: string) => void;
}

function MineProperties({ mesh, onUpdate, linkedRacks, projectDevices, onAddDevice, onRemoveDevice }: MinePropertiesProps) {
  return (
    <div className="space-y-4 border-t border-slate-700 pt-4 mt-4">
      <h4 className="text-sm font-semibold text-orange-400">Mine Properties</h4>

      <div>
        <label className="block text-xs text-slate-400 mb-1">Mine Name</label>
        <input
          type="text"
          value={mesh.mineName}
          onChange={e => onUpdate({ mineName: e.target.value, name: e.target.value })}
          className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm font-mono"
          placeholder="CAB.01"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Surface</label>
          <select
            value={mesh.surface}
            onChange={e => onUpdate({ surface: e.target.value as MineMesh['surface'] })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          >
            <option value="floor">Floor</option>
            <option value="wall">Wall</option>
            <option value="roof">Roof</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Placement</label>
          <select
            value={mesh.placement}
            onChange={e => onUpdate({ placement: e.target.value as MineMesh['placement'] })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          >
            <option value="inside">Inside</option>
            <option value="outside">Outside</option>
          </select>
        </div>
      </div>

      {/* Assigned Devices */}
      <div className="bg-slate-700/50 rounded p-3">
        <div className="text-xs text-slate-400 mb-2 flex items-center gap-1">
          <LuCable size={12} />
          Assigned Devices ({mesh.assignedDevices.length})
        </div>

        {mesh.assignedDevices.length > 0 ? (
          <div className="space-y-1 mb-2">
            {mesh.assignedDevices.map(assignedDevice => {
              const device = projectDevices.find(d => d.id === assignedDevice.deviceId);
              const rack = linkedRacks.find(r => r.leonardoRack?.id === assignedDevice.rackId)?.leonardoRack;
              return (
                <div
                  key={assignedDevice.deviceId}
                  className="flex items-center justify-between bg-slate-800/50 rounded px-2 py-1 text-xs"
                >
                  <span>
                    {device?.customName || device?.type || assignedDevice.deviceId}
                    {rack && <span className="text-slate-500 ml-1">({rack.name})</span>}
                  </span>
                  <button
                    onClick={() => onRemoveDevice(assignedDevice.deviceId)}
                    className="text-red-400 hover:text-red-300"
                  >
                    <LuTrash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500 italic mb-2">
            No devices assigned. Add devices to calculate cable lengths.
          </div>
        )}

        {/* Add device dropdown */}
        {linkedRacks.length > 0 && (
          <MineDeviceAdder
            mineId={mesh.id}
            linkedRacks={linkedRacks}
            projectDevices={projectDevices}
            assignedDeviceIds={mesh.assignedDevices.map(d => d.deviceId)}
            onAddDevice={(_, deviceId, rackId) => onAddDevice(deviceId, rackId)}
          />
        )}

        {linkedRacks.length === 0 && (
          <div className="text-xs text-slate-500">
            Link racks to Leonardo racks to add devices.
          </div>
        )}
      </div>
    </div>
  );
}

export default PropertiesPanel3D;
