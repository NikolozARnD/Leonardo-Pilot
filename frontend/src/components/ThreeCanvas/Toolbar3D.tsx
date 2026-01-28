// frontend/src/components/ThreeCanvas/Toolbar3D.tsx
// Toolbar component for 3D Canvas tools

import React, { useState, useCallback, useMemo } from 'react';
import {
  LuMousePointer,
  LuMove3D,
  LuMove,
  LuHand,
  LuZoomIn,
  LuRuler,
  LuBox,
  LuTruck,
  LuServer,
  LuCable,
  LuLink2,
  LuLayoutGrid,
  LuFileText,
  LuSettings,
  LuTrash2,
  LuCopy,
  LuDownload,
  LuUpload,
  LuMaximize,
  LuRotate3D,
  LuEye,
  LuLayoutGrid,
} from 'react-icons/lu';
import { TbAxisX, TbAxisY, TbPerspective } from 'react-icons/tb';
import { MdOutlineZoomOutMap } from 'react-icons/md';
import { TbCube, TbWall, TbArrowAutofitWidth } from 'react-icons/tb';
import { GiPipes, GiStairs } from 'react-icons/gi';
import {
  Canvas3DState,
  Tool3DType,
  ViewMode,
  CAMERA_PRESETS,
  Object3D,
  RoomMesh,
  RackMesh,
  OBTruckMesh,
  CablePathwayMesh,
  Cable3DRoute,
  createRoomMesh,
  createOBTruckMesh,
  createRackMesh,
  createCableTrayMesh,
  generate3DId,
  parseDimension,
  formatMeasurement,
  generateCableLengthReport,
  RACK_CONSTANTS,
} from '../../lib/canvas3d';
import type { RackLayoutState, Rack } from '../../lib/racks';

interface ToolButtonProps {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}

function ToolButton({ icon, label, active, onClick, title, disabled }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`w-8 h-8 grid place-items-center rounded-md border transition-colors ${
        active
          ? 'bg-sky-600 border-sky-400 text-white'
          : disabled
          ? 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
          : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
      }`}
      onClick={onClick}
      title={title || label}
      disabled={disabled}
    >
      {icon}
    </button>
  );
}

interface Toolbar3DProps {
  state: Canvas3DState;
  onStateChange: (state: Canvas3DState) => void;
  rackLayout: RackLayoutState;
  onBack: () => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export function Toolbar3D({
  state,
  onStateChange,
  rackLayout,
  onBack,
  viewMode,
  onViewModeChange,
}: Toolbar3DProps) {
  // Modal states
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [showAddTruck, setShowAddTruck] = useState(false);
  const [showAddRack, setShowAddRack] = useState(false);
  const [showAddTray, setShowAddTray] = useState(false);
  const [showAssignRack, setShowAssignRack] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Form states for adding objects
  const [roomForm, setRoomForm] = useState({
    name: 'Room 1',
    width: '3000',
    height: '2500',
    depth: '4000',
  });
  const [truckForm, setTruckForm] = useState({
    name: 'OB Truck 1',
    width: '2400',
    height: '2200',
    bodyLength: '8000',
  });
  const [rackForm, setRackForm] = useState({
    name: 'Rack 1',
    uHeight: '42',
    depth: '1000',
    linkedRackId: '',  // Optional link to Leonardo rack
  });

  // Get available Leonardo racks that aren't already linked
  const availableLeonardoRacks = useMemo(() => {
    const linkedRackIds = state.objects
      .filter(o => o.type === 'rack' && (o as RackMesh).linkedRackId)
      .map(o => (o as RackMesh).linkedRackId);
    return rackLayout.racks.filter(r => !linkedRackIds.includes(r.id));
  }, [state.objects, rackLayout.racks]);
  const [trayForm, setTrayForm] = useState({
    name: 'Cable Tray 1',
    type: 'cable-tray' as 'cable-tray' | 'cable-ladder' | 'conduit',
    length: '2000',
    width: '300',
    height: '100',
  });

  // Tool change handler
  const setTool = useCallback((tool: Tool3DType) => {
    onStateChange({ ...state, activeTool: tool });
  }, [state, onStateChange]);

  // Add room
  const handleAddRoom = useCallback(() => {
    const w = parseDimension(roomForm.width);
    const h = parseDimension(roomForm.height);
    const d = parseDimension(roomForm.depth);
    if (!w || !h || !d) return;

    const room = createRoomMesh(roomForm.name, { width: w, height: h, depth: d });
    onStateChange({
      ...state,
      objects: [...state.objects, room],
      selectedObjectIds: [room.id],
    });
    setShowAddRoom(false);
  }, [state, onStateChange, roomForm]);

  // Add OB truck
  const handleAddTruck = useCallback(() => {
    const w = parseDimension(truckForm.width);
    const h = parseDimension(truckForm.height);
    const bl = parseDimension(truckForm.bodyLength);
    if (!w || !h || !bl) return;

    const truck = createOBTruckMesh(truckForm.name, bl, w, h);
    onStateChange({
      ...state,
      objects: [...state.objects, truck],
      selectedObjectIds: [truck.id],
    });
    setShowAddTruck(false);
  }, [state, onStateChange, truckForm]);

  // Add rack
  const handleAddRack = useCallback(() => {
    let uHeight = parseInt(rackForm.uHeight, 10);
    let depth = parseDimension(rackForm.depth);
    let name = rackForm.name;
    let linkedRackId: string | undefined;
    let linkedRackName: string | undefined;

    // If linking to Leonardo rack, use its properties
    if (rackForm.linkedRackId) {
      const leonardoRack = rackLayout.racks.find(r => r.id === rackForm.linkedRackId);
      if (leonardoRack) {
        uHeight = leonardoRack.uHeight;
        name = leonardoRack.name;
        linkedRackId = leonardoRack.id;
        linkedRackName = leonardoRack.name;
      }
    }

    if (!uHeight || !depth) return;

    const rack = createRackMesh(name, uHeight, depth);
    if (linkedRackId) {
      (rack as RackMesh).linkedRackId = linkedRackId;
      (rack as RackMesh).linkedRackName = linkedRackName;
    }

    onStateChange({
      ...state,
      objects: [...state.objects, rack],
      selectedObjectIds: [rack.id],
    });
    setShowAddRack(false);
    // Reset form
    setRackForm({ name: 'Rack 1', uHeight: '42', depth: '1000', linkedRackId: '' });
  }, [state, onStateChange, rackForm, rackLayout.racks]);

  // Add cable tray
  const handleAddTray = useCallback(() => {
    const length = parseDimension(trayForm.length);
    const width = parseDimension(trayForm.width);
    const height = parseDimension(trayForm.height);
    if (!length || !width || !height) return;

    const tray = createCableTrayMesh(trayForm.name, length, width, height);
    tray.type = trayForm.type;
    onStateChange({
      ...state,
      objects: [...state.objects, tray],
      selectedObjectIds: [tray.id],
    });
    setShowAddTray(false);
  }, [state, onStateChange, trayForm]);

  // Delete selected objects
  const handleDelete = useCallback(() => {
    if (state.selectedObjectIds.length === 0 && state.selectedRouteIds.length === 0) return;

    onStateChange({
      ...state,
      objects: state.objects.filter(o => !state.selectedObjectIds.includes(o.id)),
      cableRoutes: state.cableRoutes.filter(r => !state.selectedRouteIds.includes(r.id)),
      selectedObjectIds: [],
      selectedRouteIds: [],
    });
  }, [state, onStateChange]);

  // Duplicate selected objects
  const handleDuplicate = useCallback(() => {
    const newObjects = state.objects
      .filter(o => state.selectedObjectIds.includes(o.id))
      .map(o => ({
        ...o,
        id: generate3DId(o.type),
        name: `${o.name} (copy)`,
        position: {
          x: o.position.x + 500,
          y: o.position.y,
          z: o.position.z + 500,
        },
      }));

    if (newObjects.length === 0) return;

    onStateChange({
      ...state,
      objects: [...state.objects, ...newObjects],
      selectedObjectIds: newObjects.map(o => o.id),
    });
  }, [state, onStateChange]);

  // Assign Leonardo rack to 3D rack
  const handleAssignRack = useCallback((leonardoRackId: string) => {
    const selectedRack = state.objects.find(
      o => state.selectedObjectIds.includes(o.id) && o.type === 'rack'
    ) as RackMesh | undefined;

    if (!selectedRack) return;

    const leonardoRack = rackLayout.racks.find(r => r.id === leonardoRackId);
    if (!leonardoRack) return;

    const updatedObjects = state.objects.map(o => {
      if (o.id === selectedRack.id) {
        return {
          ...o,
          linkedRackId: leonardoRackId,
          linkedRackName: leonardoRack.name,
          // Update U height to match
          uHeight: leonardoRack.uHeight,
          dimensions: {
            ...(o as RackMesh).dimensions,
            height: leonardoRack.uHeight * RACK_CONSTANTS.U_HEIGHT,
          },
        } as RackMesh;
      }
      return o;
    });

    onStateChange({
      ...state,
      objects: updatedObjects,
    });
    setShowAssignRack(false);
  }, [state, onStateChange, rackLayout.racks]);

  // Get selected rack (if any)
  const selectedRack = state.objects.find(
    o => state.selectedObjectIds.includes(o.id) && o.type === 'rack'
  ) as RackMesh | undefined;

  // Generate cable length report
  const report = generateCableLengthReport(state, state.measurements.unit);

  return (
    <div className="flex flex-col gap-4 p-2">
      {/* Back button */}
      <button
        type="button"
        onClick={onBack}
        className="w-full bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded-lg text-sm flex items-center gap-2"
      >
        <span>← Back to 2D</span>
      </button>

      {/* Navigation Tools */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Navigation</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<LuMousePointer size={16} />}
            label="Select"
            active={state.activeTool === 'select'}
            onClick={() => setTool('select')}
            title="Select (V) - Click to select, drag gizmo to move"
          />
          <ToolButton
            icon={<LuMove size={16} />}
            label="Move"
            active={state.activeTool === 'move'}
            onClick={() => setTool('move')}
            title="Move Tool (G) - Drag XYZ arrows to move objects"
          />
          <ToolButton
            icon={<LuRotate3D size={16} />}
            label="Rotate"
            active={state.activeTool === 'rotate'}
            onClick={() => setTool('rotate')}
            title="Rotate Tool (R) - Drag rings to rotate objects"
          />
          <ToolButton
            icon={<LuMove3D size={16} />}
            label="Orbit"
            active={state.activeTool === 'orbit'}
            onClick={() => setTool('orbit')}
            title="Orbit Camera (O) - Left mouse to orbit"
          />
          <ToolButton
            icon={<LuHand size={16} />}
            label="Pan"
            active={state.activeTool === 'pan'}
            onClick={() => setTool('pan')}
            title="Pan (H) - Left mouse to pan, or use Middle/Right mouse anywhere"
          />
          <ToolButton
            icon={<LuZoomIn size={16} />}
            label="Zoom"
            active={state.activeTool === 'zoom'}
            onClick={() => setTool('zoom')}
            title="Zoom (Z) - Use scroll wheel"
          />
          <ToolButton
            icon={<LuRuler size={16} />}
            label="Measure"
            active={state.activeTool === 'measure'}
            onClick={() => setTool('measure')}
            title="Measure (M) - Click to start, move to preview, click to finish. Snaps to object vertices."
          />
        </div>
      </div>

      {/* View Modes */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Camera Views</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<TbPerspective size={16} />}
            label="3D"
            active={viewMode === 'perspective'}
            onClick={() => onViewModeChange('perspective')}
            title="Perspective View (3D)"
          />
          <ToolButton
            icon={<TbAxisY size={16} />}
            label="Top"
            active={viewMode === 'top'}
            onClick={() => onViewModeChange('top')}
            title="Top View (Y-axis) - Look from above"
          />
          <ToolButton
            icon={<MdOutlineZoomOutMap size={16} />}
            label="Front"
            active={viewMode === 'front'}
            onClick={() => onViewModeChange('front')}
            title="Front View (Z-axis) - Look from front"
          />
          <ToolButton
            icon={<TbAxisX size={16} />}
            label="Right"
            active={viewMode === 'right'}
            onClick={() => onViewModeChange('right')}
            title="Right View (X-axis) - Look from right"
          />
          <ToolButton
            icon={<LuLayoutGrid size={16} />}
            label="Quad"
            active={viewMode === 'quad'}
            onClick={() => onViewModeChange('quad')}
            title="Quad View - Show all views at once"
          />
        </div>
      </div>

      {/* Create Tools */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Create Objects</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<TbWall size={16} />}
            label="Room"
            active={state.activeTool === 'draw-room'}
            onClick={() => {
              setTool('draw-room');
              setShowAddRoom(true);
            }}
            title="Draw Room/Enclosure"
          />
          <ToolButton
            icon={<LuTruck size={16} />}
            label="OB Truck"
            active={state.activeTool === 'draw-truck'}
            onClick={() => {
              setTool('draw-truck');
              setShowAddTruck(true);
            }}
            title="Draw OB Truck"
          />
          <ToolButton
            icon={<LuServer size={16} />}
            label="Rack"
            active={state.activeTool === 'place-rack'}
            onClick={() => {
              setTool('place-rack');
              setShowAddRack(true);
            }}
            title="Place Equipment Rack"
          />
        </div>
      </div>

      {/* Cable Pathway Tools */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Cable Pathways (Draw)</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<GiStairs size={16} />}
            label="Cable Tray"
            active={state.activeTool === 'draw-tray'}
            onClick={() => setTool('draw-tray')}
            title="Draw Cable Tray - Click to set start, click again to set end"
          />
          <ToolButton
            icon={<LuLayoutGrid size={16} />}
            label="Cable Ladder"
            active={state.activeTool === 'draw-ladder'}
            onClick={() => setTool('draw-ladder')}
            title="Draw Cable Ladder - Click to set start, click again to set end"
          />
          <ToolButton
            icon={<GiPipes size={16} />}
            label="Conduit"
            active={state.activeTool === 'draw-conduit'}
            onClick={() => setTool('draw-conduit')}
            title="Draw Conduit - Click to set start, click again to set end"
          />
        </div>
        {/* Quick add via modal option */}
        <button
          type="button"
          onClick={() => {
            setTrayForm(f => ({ ...f, type: 'cable-tray' }));
            setShowAddTray(true);
          }}
          className="text-[10px] text-slate-400 hover:text-slate-200 underline"
        >
          + Add with specific dimensions...
        </button>
      </div>

      {/* Cable Routing Tools */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Cable Routing</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<LuCable size={16} />}
            label="Route Cable"
            active={state.activeTool === 'route-cable'}
            onClick={() => setTool('route-cable')}
            title="Route Cable Through Pathways"
          />
          <ToolButton
            icon={<LuLink2 size={16} />}
            label="Assign Rack"
            active={state.activeTool === 'assign-rack'}
            onClick={() => {
              setTool('assign-rack');
              if (selectedRack) {
                setShowAssignRack(true);
              }
            }}
            title="Assign Leonardo Rack to 3D Rack"
            disabled={!selectedRack}
          />
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Actions</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<LuCopy size={16} />}
            label="Duplicate"
            active={false}
            onClick={handleDuplicate}
            title="Duplicate Selected"
            disabled={state.selectedObjectIds.length === 0}
          />
          <ToolButton
            icon={<LuTrash2 size={16} />}
            label="Delete"
            active={false}
            onClick={handleDelete}
            title="Delete Selected"
            disabled={state.selectedObjectIds.length === 0 && state.selectedRouteIds.length === 0}
          />
        </div>
      </div>

      {/* Reports */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Reports</div>
        <button
          type="button"
          onClick={() => setShowReport(true)}
          className="w-full bg-orange-600 hover:bg-orange-700 px-3 py-2 rounded-lg text-sm flex items-center gap-2"
        >
          <LuFileText size={16} />
          <span>Cable Length Report</span>
        </button>
      </div>

      {/* Settings */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Settings</div>
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="w-full bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded-lg text-sm flex items-center gap-2"
        >
          <LuSettings size={16} />
          <span>Grid & Units</span>
        </button>
      </div>

      {/* ========== MODALS ========== */}

      {/* Add Room Modal */}
      {showAddRoom && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-80 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-4">Add Room</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Name</label>
                <input
                  type="text"
                  value={roomForm.name}
                  onChange={e => setRoomForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Width (X)</label>
                  <input
                    type="text"
                    value={roomForm.width}
                    onChange={e => setRoomForm(f => ({ ...f, width: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="3000mm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Height (Y)</label>
                  <input
                    type="text"
                    value={roomForm.height}
                    onChange={e => setRoomForm(f => ({ ...f, height: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="2500mm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Depth (Z)</label>
                  <input
                    type="text"
                    value={roomForm.depth}
                    onChange={e => setRoomForm(f => ({ ...f, depth: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="4000mm"
                  />
                </div>
              </div>
              <div className="text-[10px] text-slate-500">
                Supports: mm, cm, m, in, ft (e.g., "2m80cm" = 2800mm)
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowAddRoom(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleAddRoom}
                className="flex-1 bg-blue-600 hover:bg-blue-700 px-3 py-2 rounded"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add OB Truck Modal */}
      {showAddTruck && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-80 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-4">Add OB Truck</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Name</label>
                <input
                  type="text"
                  value={truckForm.name}
                  onChange={e => setTruckForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Width</label>
                  <input
                    type="text"
                    value={truckForm.width}
                    onChange={e => setTruckForm(f => ({ ...f, width: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="2400mm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Height</label>
                  <input
                    type="text"
                    value={truckForm.height}
                    onChange={e => setTruckForm(f => ({ ...f, height: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="2200mm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Body Length</label>
                  <input
                    type="text"
                    value={truckForm.bodyLength}
                    onChange={e => setTruckForm(f => ({ ...f, bodyLength: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="8000mm"
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowAddTruck(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleAddTruck}
                className="flex-1 bg-blue-600 hover:bg-blue-700 px-3 py-2 rounded"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Rack Modal */}
      {showAddRack && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-96 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-4">Add Equipment Rack</h3>
            <div className="space-y-3">
              {/* Option to link to existing Leonardo rack */}
              {availableLeonardoRacks.length > 0 && (
                <div className="bg-slate-700/50 rounded p-3 mb-3">
                  <label className="block text-xs text-slate-400 mb-2">
                    Link to Leonardo Rack (Recommended)
                  </label>
                  <select
                    value={rackForm.linkedRackId}
                    onChange={e => {
                      const rackId = e.target.value;
                      if (rackId) {
                        const rack = rackLayout.racks.find(r => r.id === rackId);
                        if (rack) {
                          setRackForm(f => ({
                            ...f,
                            linkedRackId: rackId,
                            name: rack.name,
                            uHeight: rack.uHeight.toString(),
                          }));
                        }
                      } else {
                        setRackForm(f => ({ ...f, linkedRackId: '' }));
                      }
                    }}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                  >
                    <option value="">-- Create New (No Link) --</option>
                    {availableLeonardoRacks.map(rack => (
                      <option key={rack.id} value={rack.id}>
                        {rack.name} ({rack.uHeight}U, {rack.devices?.length || 0} devices)
                      </option>
                    ))}
                  </select>
                  {rackForm.linkedRackId && (
                    <p className="text-[10px] text-green-400 mt-1">
                      ✓ Will show devices from linked rack in 3D view
                    </p>
                  )}
                </div>
              )}

              {availableLeonardoRacks.length === 0 && rackLayout.racks.length > 0 && (
                <div className="bg-slate-700/50 rounded p-3 mb-3 text-xs text-slate-400">
                  All Leonardo racks are already linked to 3D racks.
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">Name</label>
                <input
                  type="text"
                  value={rackForm.name}
                  onChange={e => setRackForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                  disabled={!!rackForm.linkedRackId}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">U Height</label>
                  <select
                    value={rackForm.uHeight}
                    onChange={e => setRackForm(f => ({ ...f, uHeight: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    disabled={!!rackForm.linkedRackId}
                  >
                    {[12, 16, 20, 22, 24, 28, 32, 36, 42, 45, 47, 48].map(u => (
                      <option key={u} value={u}>{u}U</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Depth</label>
                  <select
                    value={rackForm.depth}
                    onChange={e => setRackForm(f => ({ ...f, depth: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                  >
                    {RACK_CONSTANTS.STANDARD_DEPTHS.map(d => (
                      <option key={d} value={d}>{d}mm</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => {
                  setShowAddRack(false);
                  setRackForm({ name: 'Rack 1', uHeight: '42', depth: '1000', linkedRackId: '' });
                }}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleAddRack}
                className="flex-1 bg-blue-600 hover:bg-blue-700 px-3 py-2 rounded"
              >
                {rackForm.linkedRackId ? 'Add Linked Rack' : 'Add Rack'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Cable Tray Modal */}
      {showAddTray && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-80 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-4">
              Add {trayForm.type === 'conduit' ? 'Conduit' : trayForm.type === 'cable-ladder' ? 'Cable Ladder' : 'Cable Tray'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Name</label>
                <input
                  type="text"
                  value={trayForm.name}
                  onChange={e => setTrayForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Length</label>
                  <input
                    type="text"
                    value={trayForm.length}
                    onChange={e => setTrayForm(f => ({ ...f, length: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="2000mm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {trayForm.type === 'conduit' ? 'Diameter' : 'Width'}
                  </label>
                  <input
                    type="text"
                    value={trayForm.width}
                    onChange={e => setTrayForm(f => ({ ...f, width: e.target.value }))}
                    className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                    placeholder="300mm"
                  />
                </div>
                {trayForm.type !== 'conduit' && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Height</label>
                    <input
                      type="text"
                      value={trayForm.height}
                      onChange={e => setTrayForm(f => ({ ...f, height: e.target.value }))}
                      className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                      placeholder="100mm"
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowAddTray(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleAddTray}
                className="flex-1 bg-blue-600 hover:bg-blue-700 px-3 py-2 rounded"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Rack Modal */}
      {showAssignRack && selectedRack && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-80 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-2">Assign Leonardo Rack</h3>
            <p className="text-sm text-slate-400 mb-4">
              Link <span className="text-white font-medium">{selectedRack.name}</span> to a Leonardo rack
            </p>
            <div className="max-h-60 overflow-y-auto space-y-1">
              {rackLayout.racks.length === 0 ? (
                <p className="text-slate-500 text-sm py-4 text-center">
                  No racks in project. Add racks in Master Canvas first.
                </p>
              ) : (
                rackLayout.racks.map(rack => (
                  <button
                    key={rack.id}
                    onClick={() => handleAssignRack(rack.id)}
                    className={`w-full text-left px-3 py-2 rounded hover:bg-slate-700 ${
                      selectedRack.linkedRackId === rack.id ? 'bg-green-600/30 border border-green-500' : 'bg-slate-700/50'
                    }`}
                  >
                    <div className="font-medium">{rack.name}</div>
                    <div className="text-xs text-slate-400">
                      {rack.uHeight}U • {rack.devices?.length || 0} devices
                    </div>
                  </button>
                ))
              )}
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowAssignRack(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Cancel
              </button>
              {selectedRack.linkedRackId && (
                <button
                  onClick={() => {
                    const updatedObjects = state.objects.map(o => {
                      if (o.id === selectedRack.id) {
                        const rack = o as RackMesh;
                        return { ...rack, linkedRackId: undefined, linkedRackName: undefined };
                      }
                      return o;
                    });
                    onStateChange({ ...state, objects: updatedObjects });
                    setShowAssignRack(false);
                  }}
                  className="flex-1 bg-red-600 hover:bg-red-700 px-3 py-2 rounded"
                >
                  Unlink
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cable Length Report Modal */}
      {showReport && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-[500px] max-w-[90vw] max-h-[80vh] flex flex-col">
            <h3 className="text-lg font-semibold mb-4">Cable Length Report</h3>
            <div className="flex-1 overflow-y-auto">
              {report.routes.length === 0 ? (
                <p className="text-slate-500 text-center py-8">
                  No cable routes defined. Use the Cable Route tool to create routes.
                </p>
              ) : (
                <>
                  <table className="w-full text-sm">
                    <thead className="bg-slate-700">
                      <tr>
                        <th className="text-left px-2 py-1">Cable</th>
                        <th className="text-left px-2 py-1">From</th>
                        <th className="text-left px-2 py-1">To</th>
                        <th className="text-right px-2 py-1">Length</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.routes.map(r => (
                        <tr key={r.id} className="border-b border-slate-700">
                          <td className="px-2 py-1">{r.name}</td>
                          <td className="px-2 py-1 text-slate-400">
                            {r.sourceRack || '-'}
                          </td>
                          <td className="px-2 py-1 text-slate-400">
                            {r.targetRack || '-'}
                          </td>
                          <td className="px-2 py-1 text-right font-mono">
                            {r.lengthFormatted}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-700 font-semibold">
                      <tr>
                        <td colSpan={3} className="px-2 py-1">Total</td>
                        <td className="px-2 py-1 text-right font-mono">
                          {report.totalLengthFormatted}
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {report.byRackPair.length > 0 && (
                    <div className="mt-4">
                      <h4 className="font-semibold mb-2">Summary by Rack Pair</h4>
                      <table className="w-full text-sm">
                        <thead className="bg-slate-700">
                          <tr>
                            <th className="text-left px-2 py-1">From → To</th>
                            <th className="text-right px-2 py-1">Count</th>
                            <th className="text-right px-2 py-1">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.byRackPair.map((p, i) => (
                            <tr key={i} className="border-b border-slate-700">
                              <td className="px-2 py-1">
                                {p.sourceRack} → {p.targetRack}
                              </td>
                              <td className="px-2 py-1 text-right">{p.count}</td>
                              <td className="px-2 py-1 text-right font-mono">
                                {formatMeasurement(p.totalLengthMm, state.measurements.unit)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowReport(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-600 px-3 py-2 rounded"
              >
                Close
              </button>
              <button
                onClick={() => {
                  // Export as CSV
                  const csv = [
                    ['Cable', 'From', 'To', 'Length (mm)'].join(','),
                    ...report.routes.map(r => [r.name, r.sourceRack || '', r.targetRack || '', r.lengthMm].join(',')),
                    ['Total', '', '', report.totalLengthMm].join(','),
                  ].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'cable-length-report.csv';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="flex-1 bg-green-600 hover:bg-green-700 px-3 py-2 rounded"
              >
                Export CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-lg p-4 w-80 max-w-[90vw]">
            <h3 className="text-lg font-semibold mb-4">Grid & Units Settings</h3>
            <div className="space-y-4">
              <div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={state.grid.visible}
                    onChange={e => onStateChange({
                      ...state,
                      grid: { ...state.grid, visible: e.target.checked },
                    })}
                    className="rounded"
                  />
                  <span>Show Grid</span>
                </label>
              </div>
              <div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={state.grid.snapEnabled}
                    onChange={e => onStateChange({
                      ...state,
                      grid: { ...state.grid, snapEnabled: e.target.checked },
                    })}
                    className="rounded"
                  />
                  <span>Snap to Grid</span>
                </label>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Snap Size</label>
                <select
                  value={state.grid.snapSize}
                  onChange={e => onStateChange({
                    ...state,
                    grid: { ...state.grid, snapSize: parseInt(e.target.value, 10) },
                  })}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                >
                  <option value={10}>10mm</option>
                  <option value={25}>25mm</option>
                  <option value={50}>50mm</option>
                  <option value={100}>100mm</option>
                  <option value={250}>250mm</option>
                  <option value={500}>500mm</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Measurement Unit</label>
                <select
                  value={state.measurements.unit}
                  onChange={e => onStateChange({
                    ...state,
                    measurements: { ...state.measurements, unit: e.target.value as any },
                  })}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-sm"
                >
                  <option value="mm">Millimeters (mm)</option>
                  <option value="cm">Centimeters (cm)</option>
                  <option value="m">Meters (m)</option>
                  <option value="in">Inches (in)</option>
                  <option value="ft">Feet & Inches (ft)</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowSettings(false)}
                className="flex-1 bg-blue-600 hover:bg-blue-700 px-3 py-2 rounded"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Toolbar3D;
