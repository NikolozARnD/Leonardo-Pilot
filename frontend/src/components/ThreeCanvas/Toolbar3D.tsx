// frontend/src/components/ThreeCanvas/Toolbar3D.tsx
// Toolbar component for 3D Canvas tools

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  LuMousePointer,
  LuMove3D,
  LuMove,
  LuHand,
  LuRuler,
  LuBox,
  LuTruck,
  LuServer,
  LuLink2,
  LuFileText,
  LuSettings,
  LuTrash2,
  LuCopy,
  LuRotate3D,
  LuSquare,
  LuLayoutGrid,
} from 'react-icons/lu';
import { TbAxisX, TbAxisY, TbPerspective } from 'react-icons/tb';
import { MdOutlineZoomOutMap } from 'react-icons/md';
import { TbWall } from 'react-icons/tb';
import {
  Canvas3DState,
  Tool3DType,
  ViewMode,
  CAMERA_PRESETS,
  Object3D,
  RoomMesh,
  RackMesh,
  OBTruckMesh,
  MineMesh,
  MineSurface,
  MinePlacement,
  MovementAxis,
  createRoomMesh,
  createOBTruckMesh,
  createRackMesh,
  createMineMesh,
  createMineFromGridCells,
  generate3DId,
  parseDimension,
  formatMeasurement,
  generateCableLengthReport,
  generateMineCableLengthReport,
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
  shortcut?: string;
}

function ToolButton({ icon, label, active, onClick, title, disabled, shortcut }: ToolButtonProps) {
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
      title={title || `${label}${shortcut ? ` (${shortcut})` : ''}`}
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
  movementAxis: MovementAxis;
  onMovementAxisChange: (axis: MovementAxis) => void;
  mineSurface: MineSurface;
  onMineSurfaceChange: (surface: MineSurface) => void;
  minePlacement: MinePlacement;
  onMinePlacementChange: (placement: MinePlacement) => void;
}

export function Toolbar3D({
  state,
  onStateChange,
  rackLayout,
  onBack,
  viewMode,
  onViewModeChange,
  movementAxis,
  onMovementAxisChange,
  mineSurface,
  onMineSurfaceChange,
  minePlacement,
  onMinePlacementChange,
}: Toolbar3DProps) {
  // Modal states
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [showAddTruck, setShowAddTruck] = useState(false);
  const [showAddRack, setShowAddRack] = useState(false);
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

  // Tool change handler
  const setTool = useCallback((tool: Tool3DType) => {
    onStateChange({ ...state, activeTool: tool });
  }, [state, onStateChange]);

  // Keyboard shortcuts for tools
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Tool shortcuts
      switch (e.key.toLowerCase()) {
        case 'v':
          e.preventDefault();
          setTool('select');
          break;
        case 'g':
          e.preventDefault();
          setTool('move');
          break;
        case 'r':
          // R is used for mine rotation when draw-mine is active
          // Only activate rotate tool when NOT in draw-mine mode
          if (state.activeTool !== 'draw-mine') {
            e.preventDefault();
            setTool('rotate');
          }
          break;
        case 'o':
          e.preventDefault();
          setTool('orbit');
          break;
        case 'h':
          e.preventDefault();
          setTool('pan');
          break;
        case 'm':
          e.preventDefault();
          setTool('measure');
          break;
        // Axis selection for move/rotate tools
        case 'x':
          if (state.activeTool === 'move' || state.activeTool === 'rotate') {
            e.preventDefault();
            onMovementAxisChange('x');
          }
          break;
        case 'y':
          if (state.activeTool === 'move' || state.activeTool === 'rotate') {
            e.preventDefault();
            onMovementAxisChange('y');
          }
          break;
        case 'z':
          if (state.activeTool === 'move' || state.activeTool === 'rotate') {
            e.preventDefault();
            onMovementAxisChange('z');
          }
          break;
        case 'f':
          if (state.activeTool === 'move' || state.activeTool === 'rotate') {
            e.preventDefault();
            onMovementAxisChange('free');
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setTool, state.activeTool, onMovementAxisChange]);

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
  const mineReport = generateMineCableLengthReport(state, state.measurements.unit);

  // Get axis display name
  const getAxisLabel = (axis: MovementAxis) => {
    switch (axis) {
      case 'x': return 'X Axis';
      case 'y': return 'Y Axis';
      case 'z': return 'Z Axis';
      case 'free': return 'Free';
    }
  };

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
            shortcut="V"
            title="Select (V) - Click to select objects"
          />
          <ToolButton
            icon={<LuMove size={16} />}
            label="Move"
            active={state.activeTool === 'move'}
            onClick={() => setTool('move')}
            shortcut="G"
            title="Move Tool (G) - Click object and drag. X/Y/Z to constrain axis, F for free"
          />
          <ToolButton
            icon={<LuRotate3D size={16} />}
            label="Rotate"
            active={state.activeTool === 'rotate'}
            onClick={() => setTool('rotate')}
            shortcut="R"
            title="Rotate Tool (R) - Click object and drag. X/Y/Z to constrain axis, F for free"
          />
          <ToolButton
            icon={<LuMove3D size={16} />}
            label="Orbit"
            active={state.activeTool === 'orbit'}
            onClick={() => setTool('orbit')}
            shortcut="O"
            title="Orbit Camera (O) - Left mouse to orbit"
          />
          <ToolButton
            icon={<LuHand size={16} />}
            label="Pan"
            active={state.activeTool === 'pan'}
            onClick={() => setTool('pan')}
            shortcut="H"
            title="Pan (H) - Left mouse to pan, or use Middle/Right mouse anywhere"
          />
          <ToolButton
            icon={<LuRuler size={16} />}
            label="Measure"
            active={state.activeTool === 'measure'}
            onClick={() => setTool('measure')}
            shortcut="M"
            title="Measure (M) - Click to start, click again to finish"
          />
        </div>
      </div>

      {/* Axis Constraint (for Move/Rotate) */}
      {(state.activeTool === 'move' || state.activeTool === 'rotate') && (
        <div className="flex flex-col gap-2">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">
            Axis: {getAxisLabel(movementAxis)}
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => onMovementAxisChange('x')}
              className={`px-2 py-1 text-xs rounded ${movementAxis === 'x' ? 'bg-red-600 text-white' : 'bg-slate-700 text-slate-300'}`}
              title="X Axis (X key)"
            >
              X
            </button>
            <button
              type="button"
              onClick={() => onMovementAxisChange('y')}
              className={`px-2 py-1 text-xs rounded ${movementAxis === 'y' ? 'bg-green-600 text-white' : 'bg-slate-700 text-slate-300'}`}
              title="Y Axis (Y key)"
            >
              Y
            </button>
            <button
              type="button"
              onClick={() => onMovementAxisChange('z')}
              className={`px-2 py-1 text-xs rounded ${movementAxis === 'z' ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300'}`}
              title="Z Axis (Z key)"
            >
              Z
            </button>
            <button
              type="button"
              onClick={() => onMovementAxisChange('free')}
              className={`px-2 py-1 text-xs rounded ${movementAxis === 'free' ? 'bg-purple-600 text-white' : 'bg-slate-700 text-slate-300'}`}
              title="Free Movement (F key)"
            >
              Free
            </button>
          </div>
        </div>
      )}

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

      {/* Surface Grid Tool for Mine Placement */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Cable Pathways</div>
        <div className="flex flex-wrap gap-1">
          <ToolButton
            icon={<LuLayoutGrid size={16} />}
            label="Surface Grid"
            active={state.activeTool === 'surface-grid'}
            onClick={() => {
              setTool('surface-grid');
            }}
            title="Select grid cells on surfaces to create cable mines"
          />
        </div>
        {state.activeTool === 'surface-grid' && (
          <div className="bg-slate-800 p-2 rounded text-xs space-y-3">
            <p className="text-orange-400 font-medium">Select cells to define mine area</p>

            {/* Cell size selector */}
            <div>
              <label className="block text-slate-400 text-[10px] mb-1">Cell Size</label>
              <select
                value={state.surfaceGrid?.cellSize || 200}
                onChange={(e) => {
                  onStateChange({
                    ...state,
                    surfaceGrid: {
                      ...state.surfaceGrid,
                      cellSize: parseInt(e.target.value, 10),
                    },
                  });
                }}
                className="w-full bg-slate-700 border border-slate-600 rounded px-2 py-1 text-xs"
              >
                <option value={100}>100mm</option>
                <option value={150}>150mm</option>
                <option value={200}>200mm</option>
                <option value={250}>250mm</option>
                <option value={300}>300mm</option>
                <option value={400}>400mm</option>
                <option value={500}>500mm</option>
              </select>
            </div>

            {/* Selection info */}
            {state.selectedGridCells && state.selectedGridCells.length > 0 && (
              <div className="bg-orange-600/20 border border-orange-600/50 rounded p-2">
                <p className="text-orange-400 font-medium">
                  {state.selectedGridCells.length} cell{state.selectedGridCells.length !== 1 ? 's' : ''} selected
                </p>
                <button
                  onClick={() => {
                    // Create mine from selected cells
                    const containers = state.objects.filter(o => o.type === 'ob-truck' || o.type === 'room');
                    const mineCount = state.objects.filter(o => o.type === 'mine').length;
                    const mineName = `CAB.${String(mineCount + 1).padStart(2, '0')}`;

                    const mine = createMineFromGridCells(
                      state.selectedGridCells,
                      containers,
                      state.surfaceGrid?.cellSize || 200,
                      mineName
                    );

                    if (mine) {
                      onStateChange({
                        ...state,
                        objects: [...state.objects, mine],
                        selectedObjectIds: [mine.id],
                        selectedGridCells: [],
                      });
                    }
                  }}
                  className="mt-2 w-full bg-orange-600 hover:bg-orange-700 text-white px-3 py-2 rounded text-xs font-medium"
                >
                  Create Mine
                </button>
                <button
                  onClick={() => {
                    onStateChange({
                      ...state,
                      selectedGridCells: [],
                    });
                  }}
                  className="mt-1 w-full bg-slate-700 hover:bg-slate-600 text-slate-300 px-3 py-1 rounded text-xs"
                >
                  Clear Selection
                </button>
              </div>
            )}

            <div className="text-slate-500 text-[10px] space-y-1">
              <p><kbd className="bg-slate-700 px-1 rounded">Click</kbd> Select cell</p>
              <p><kbd className="bg-slate-700 px-1 rounded">Shift+Click</kbd> Add/remove cell</p>
              <p><kbd className="bg-slate-700 px-1 rounded">ESC</kbd> Clear / Exit</p>
            </div>
          </div>
        )}
      </div>

      {/* Rack Assignment */}
      <div className="flex flex-col gap-2">
        <div className="text-[10px] text-slate-400 uppercase tracking-wider">Assignment</div>
        <div className="flex flex-wrap gap-1">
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
            title="Duplicate Selected (Ctrl+D)"
            disabled={state.selectedObjectIds.length === 0}
          />
          <ToolButton
            icon={<LuTrash2 size={16} />}
            label="Delete"
            active={false}
            onClick={handleDelete}
            title="Delete Selected (Delete)"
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

      {/* Keyboard Shortcuts Help */}
      <div className="text-[10px] text-slate-500 mt-4 space-y-1">
        <p><kbd className="bg-slate-700 px-1 rounded">ESC</kbd> Deselect / Cancel</p>
        <p><kbd className="bg-slate-700 px-1 rounded">X/Y/Z</kbd> Axis constraint</p>
        <p><kbd className="bg-slate-700 px-1 rounded">F</kbd> Free movement</p>
        <p><kbd className="bg-slate-700 px-1 rounded">Scroll</kbd> Zoom in/out</p>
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
                Supports: mm, cm, m, in, ft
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
              {/* Mine-based cable report */}
              {mineReport.connections.length > 0 && (
                <div className="mb-6">
                  <h4 className="font-semibold text-orange-400 mb-2">Mine Connections</h4>
                  <table className="w-full text-sm">
                    <thead className="bg-slate-700">
                      <tr>
                        <th className="text-left px-2 py-1">From</th>
                        <th className="text-left px-2 py-1">To</th>
                        <th className="text-right px-2 py-1">Distance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mineReport.connections.map((c, i) => (
                        <tr key={i} className="border-b border-slate-700">
                          <td className="px-2 py-1">{c.sourceMine}</td>
                          <td className="px-2 py-1">{c.targetMine}</td>
                          <td className="px-2 py-1 text-right font-mono">{c.distanceFormatted}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-700 font-semibold">
                      <tr>
                        <td colSpan={2} className="px-2 py-1">Total</td>
                        <td className="px-2 py-1 text-right font-mono">{mineReport.totalLengthFormatted}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {/* Route-based cable report (legacy) */}
              {report.routes.length > 0 && (
                <>
                  <h4 className="font-semibold mb-2">Cable Routes</h4>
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
                          <td className="px-2 py-1 text-slate-400">{r.sourceRack || '-'}</td>
                          <td className="px-2 py-1 text-slate-400">{r.targetRack || '-'}</td>
                          <td className="px-2 py-1 text-right font-mono">{r.lengthFormatted}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-700 font-semibold">
                      <tr>
                        <td colSpan={3} className="px-2 py-1">Total</td>
                        <td className="px-2 py-1 text-right font-mono">{report.totalLengthFormatted}</td>
                      </tr>
                    </tfoot>
                  </table>
                </>
              )}

              {mineReport.connections.length === 0 && report.routes.length === 0 && (
                <p className="text-slate-500 text-center py-8">
                  No cable connections defined. Add mines and assign devices to calculate cable lengths.
                </p>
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
                  const lines = [['Source', 'Target', 'Distance (mm)'].join(',')];
                  for (const c of mineReport.connections) {
                    lines.push([c.sourceMine, c.targetMine, c.distanceMm.toString()].join(','));
                  }
                  lines.push(['Total', '', mineReport.totalLengthMm.toString()].join(','));
                  const csv = lines.join('\n');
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
