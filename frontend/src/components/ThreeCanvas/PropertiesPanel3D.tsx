// frontend/src/components/ThreeCanvas/PropertiesPanel3D.tsx
// Properties panel for selected 3D objects

import React, { useCallback, useMemo } from 'react';
import {
  Canvas3DState,
  Object3D,
  RoomMesh,
  RackMesh,
  OBTruckMesh,
  CablePathwayMesh,
  Cable3DRoute,
  formatMeasurement,
  parseDimension,
  calculateCableLength,
  RACK_CONSTANTS,
} from '../../lib/canvas3d';
import type { RackLayoutState, Rack } from '../../lib/racks';
import type { Device } from '../../lib/editor';

interface PropertiesPanel3DProps {
  state: Canvas3DState;
  onStateChange: (state: Canvas3DState) => void;
  rackLayout: RackLayoutState;
  projectDevices: Device[];
}

export function PropertiesPanel3D({
  state,
  onStateChange,
  rackLayout,
  projectDevices,
}: PropertiesPanel3DProps) {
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

  // Update route property
  const updateRoute = useCallback((updates: Partial<Cable3DRoute>) => {
    if (!selectedRoute) return;
    const updatedRoutes = state.cableRoutes.map(r => {
      if (r.id === selectedRoute.id) {
        return { ...r, ...updates };
      }
      return r;
    });
    onStateChange({ ...state, cableRoutes: updatedRoutes });
  }, [state, onStateChange, selectedRoute]);

  // Render nothing selected state
  if (!selectedObject && !selectedRoute) {
    return (
      <div className="p-4 text-slate-500 text-sm">
        <p>Select an object or cable route to view its properties.</p>
        <div className="mt-4 space-y-2 text-xs">
          <p><strong>Scene Summary:</strong></p>
          <p>Objects: {state.objects.length}</p>
          <p>Cable Routes: {state.cableRoutes.length}</p>
          <p>
            Racks: {state.objects.filter(o => o.type === 'rack').length}
            {' '}
            ({state.objects.filter(o => o.type === 'rack' && (o as RackMesh).linkedRackId).length} linked)
          </p>
        </div>
      </div>
    );
  }

  // Render cable route properties
  if (selectedRoute) {
    const length = selectedRoute.calculatedLength || calculateCableLength(selectedRoute);

    return (
      <div className="p-4 space-y-4">
        <h3 className="font-semibold text-lg">Cable Route</h3>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Name</label>
          <input
            type="text"
            value={selectedRoute.name || ''}
            onChange={e => updateRoute({ name: e.target.value })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
            placeholder="Cable name"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Color</label>
          <input
            type="color"
            value={selectedRoute.color || '#ff6600'}
            onChange={e => updateRoute({ color: e.target.value })}
            className="w-full h-8 rounded cursor-pointer"
          />
        </div>

        <div className="bg-slate-700/50 rounded p-3">
          <div className="text-xs text-slate-400 mb-1">Calculated Length</div>
          <div className="text-2xl font-mono font-bold text-orange-400">
            {formatMeasurement(length, state.measurements.unit)}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400">Source</div>
          <div className="text-sm">
            {selectedRoute.sourceRackId ? (
              <span>Rack: {selectedRoute.sourceRackId}</span>
            ) : (
              <span className="text-slate-500">Not linked to rack</span>
            )}
          </div>
          {selectedRoute.sourceDeviceId && (
            <div className="text-xs text-slate-500">
              Device: {selectedRoute.sourceDeviceId}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400">Target</div>
          <div className="text-sm">
            {selectedRoute.targetRackId ? (
              <span>Rack: {selectedRoute.targetRackId}</span>
            ) : (
              <span className="text-slate-500">Not linked to rack</span>
            )}
          </div>
          {selectedRoute.targetDeviceId && (
            <div className="text-xs text-slate-500">
              Device: {selectedRoute.targetDeviceId}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400">
            Waypoints ({selectedRoute.waypoints.length})
          </div>
          {selectedRoute.waypoints.length > 0 ? (
            <div className="text-xs space-y-1">
              {selectedRoute.waypoints.map((wp, i) => (
                <div key={wp.id} className="bg-slate-700/50 rounded px-2 py-1">
                  {i + 1}. {wp.label || wp.meshId || 'Waypoint'}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              Direct route (no waypoints)
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render object properties
  return (
    <div className="p-4 space-y-4">
      <h3 className="font-semibold text-lg capitalize">
        {selectedObject!.type.replace('-', ' ')}
      </h3>

      {/* Common properties */}
      <div>
        <label className="block text-xs text-slate-400 mb-1">Name</label>
        <input
          type="text"
          value={selectedObject!.name}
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
                value={Math.round(selectedObject!.position[axis])}
                onChange={e => {
                  const value = parseFloat(e.target.value) || 0;
                  updateObject({
                    position: { ...selectedObject!.position, [axis]: value },
                  });
                }}
                className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
              />
            </div>
          ))}
        </div>
        <div className="text-[10px] text-slate-500 mt-1">Values in mm</div>
      </div>

      {/* Dimensions */}
      <div>
        <label className="block text-xs text-slate-400 mb-1">Dimensions</label>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] text-slate-500">Width</label>
            <input
              type="number"
              value={Math.round(selectedObject!.dimensions.width)}
              onChange={e => {
                const value = parseFloat(e.target.value) || 0;
                updateObject({
                  dimensions: { ...selectedObject!.dimensions, width: value },
                });
              }}
              className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-500">Height</label>
            <input
              type="number"
              value={Math.round(selectedObject!.dimensions.height)}
              onChange={e => {
                const value = parseFloat(e.target.value) || 0;
                updateObject({
                  dimensions: { ...selectedObject!.dimensions, height: value },
                });
              }}
              className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-500">Depth</label>
            <input
              type="number"
              value={Math.round(selectedObject!.dimensions.depth)}
              onChange={e => {
                const value = parseFloat(e.target.value) || 0;
                updateObject({
                  dimensions: { ...selectedObject!.dimensions, depth: value },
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
          value={selectedObject!.color || '#666666'}
          onChange={e => updateObject({ color: e.target.value })}
          className="w-full h-8 rounded cursor-pointer"
        />
      </div>

      {/* Opacity */}
      <div>
        <label className="block text-xs text-slate-400 mb-1">
          Opacity: {Math.round((selectedObject!.opacity || 1) * 100)}%
        </label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={selectedObject!.opacity || 1}
          onChange={e => updateObject({ opacity: parseFloat(e.target.value) })}
          className="w-full"
        />
      </div>

      {/* Visibility */}
      <div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selectedObject!.visible !== false}
            onChange={e => updateObject({ visible: e.target.checked })}
            className="rounded"
          />
          <span className="text-sm">Visible</span>
        </label>
      </div>

      {/* Type-specific properties */}
      {selectedObject!.type === 'rack' && (
        <RackProperties
          mesh={selectedObject as RackMesh}
          linkedRack={linkedRack}
          onUpdate={updateObject}
          rackLayout={rackLayout}
          projectDevices={projectDevices}
        />
      )}

      {selectedObject!.type === 'room' && (
        <RoomProperties
          mesh={selectedObject as RoomMesh}
          onUpdate={updateObject}
        />
      )}

      {selectedObject!.type === 'ob-truck' && (
        <OBTruckProperties
          mesh={selectedObject as OBTruckMesh}
          onUpdate={updateObject}
        />
      )}

      {(selectedObject!.type === 'cable-tray' ||
        selectedObject!.type === 'cable-ladder' ||
        selectedObject!.type === 'conduit') && (
        <CablePathwayProperties
          mesh={selectedObject as CablePathwayMesh}
          onUpdate={updateObject}
        />
      )}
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
    </div>
  );
}

interface CablePathwayPropertiesProps {
  mesh: CablePathwayMesh;
  onUpdate: (updates: Partial<CablePathwayMesh>) => void;
}

function CablePathwayProperties({ mesh, onUpdate }: CablePathwayPropertiesProps) {
  return (
    <div className="space-y-4 border-t border-slate-700 pt-4 mt-4">
      <h4 className="text-sm font-semibold text-slate-300">Cable Pathway Properties</h4>

      <div>
        <label className="block text-xs text-slate-400 mb-1">Type</label>
        <select
          value={mesh.type}
          onChange={e => onUpdate({ type: e.target.value as any })}
          className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
        >
          <option value="cable-tray">Cable Tray</option>
          <option value="cable-ladder">Cable Ladder</option>
          <option value="conduit">Conduit</option>
        </select>
      </div>

      {mesh.capacity !== undefined && (
        <div>
          <label className="block text-xs text-slate-400 mb-1">Capacity (%)</label>
          <input
            type="number"
            min={0}
            max={100}
            value={mesh.capacity || 0}
            onChange={e => onUpdate({ capacity: parseInt(e.target.value, 10) })}
            className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
          />
        </div>
      )}

      {/* Connection points */}
      <div>
        <div className="text-xs text-slate-400 mb-2">
          Connection Points ({mesh.connectionPoints?.length || 0})
        </div>
        {mesh.connectionPoints && mesh.connectionPoints.length > 0 ? (
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {mesh.connectionPoints.map((cp, i) => (
              <div key={cp.id} className="text-xs bg-slate-700/50 rounded px-2 py-1 flex justify-between">
                <span>Point {i + 1}</span>
                {cp.connectedToId ? (
                  <span className="text-green-400">Connected</span>
                ) : (
                  <span className="text-yellow-400">Open</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500">No connection points defined</div>
        )}
      </div>
    </div>
  );
}

export default PropertiesPanel3D;
