// frontend/src/lib/canvas3d.ts
// 3D Canvas data structures for cable length calculation

/**
 * 3D Vector type for positions in space
 * All measurements are in millimeters (mm) for precision
 */
export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Euler rotation in degrees
 */
export interface Rotation3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Dimensions of a 3D object
 */
export interface Dimensions3D {
  width: number;   // X axis (mm)
  height: number;  // Y axis (mm)
  depth: number;   // Z axis (mm)
}

/**
 * Types of procedural meshes available
 */
export type MeshType =
  | 'room'           // Enclosure/room with walls
  | 'rack'           // Equipment rack (19" standard)
  | 'ob-truck'       // OB truck shell
  | 'cabinet'        // Generic cabinet
  | 'cable-tray'     // Horizontal cable tray (mine)
  | 'cable-ladder'   // Vertical cable ladder
  | 'conduit'        // Cable conduit/pipe
  | 'floor-box'      // Floor junction box
  | 'wall-plate'     // Wall plate/patch point
  | 'custom';        // User-defined mesh

/**
 * Base interface for all 3D objects
 */
export interface Object3D {
  id: string;
  name: string;
  type: MeshType;
  position: Vector3D;
  rotation: Rotation3D;
  dimensions: Dimensions3D;
  color?: string;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  metadata?: Record<string, unknown>;
}

/**
 * Room/enclosure mesh
 */
export interface RoomMesh extends Object3D {
  type: 'room';
  wallThickness: number;  // mm
  hasFloor: boolean;
  hasCeiling: boolean;
  doorways?: {
    wall: 'north' | 'south' | 'east' | 'west';
    position: number;  // offset from wall start (mm)
    width: number;
    height: number;
  }[];
}

/**
 * OB Truck side colors and opacity
 */
export interface OBTruckSideColors {
  floor: { color: string; opacity: number };
  walls: { color: string; opacity: number };
  roof: { color: string; opacity: number };
}

/**
 * OB Truck mesh - specialized room
 */
export interface OBTruckMesh extends Object3D {
  type: 'ob-truck';
  wallThickness: number;
  wheelwellHeight: number;
  cabinLength: number;  // Front cabin area
  bodyLength: number;   // Equipment area
  // Individual side colors
  sideColors?: OBTruckSideColors;
  // Selected side for editing
  selectedSide?: 'floor' | 'walls' | 'roof' | null;
}

/**
 * Rack mesh - 19" standard equipment rack
 */
export interface RackMesh extends Object3D {
  type: 'rack';
  uHeight: number;  // Rack units (1U = 44.45mm)
  railDepth: number;  // Distance between front and rear rails
  // Link to Leonardo rack data
  linkedRackId?: string;  // References RackLayoutState.racks[].id
  linkedRackName?: string;
}

/**
 * Cable pathway types
 */
export type CablePathwayType = 'cable-tray' | 'cable-ladder' | 'conduit';

/**
 * Cable Tray/Mine - where cables run
 */
export interface CablePathwayMesh extends Object3D {
  type: CablePathwayType;
  // For cable trays: width x depth (height is tray depth)
  // For conduits: width = depth = diameter
  capacity?: number;  // Max cables or fill percentage
  // Connection points to other pathways
  connectionPoints?: {
    id: string;
    localPosition: Vector3D;  // Relative to mesh origin
    connectedToId?: string;   // Other pathway mesh id
    connectedPointId?: string;
  }[];
}

/**
 * Waypoint for cable routing through pathways
 */
export interface CableWaypoint {
  id: string;
  meshId: string;  // Which pathway mesh this is in
  localPosition: Vector3D;  // Position within the mesh
  label?: string;
}

/**
 * Cable route through the 3D space
 */
export interface Cable3DRoute {
  id: string;
  name?: string;
  // Source device/rack info
  sourceRackId?: string;
  sourceDeviceId?: string;
  sourcePortName?: string;
  sourcePosition: Vector3D;  // Exact 3D position in rack
  // Target device/rack info
  targetRackId?: string;
  targetDeviceId?: string;
  targetPortName?: string;
  targetPosition: Vector3D;
  // Route through pathways
  waypoints: CableWaypoint[];
  // Calculated values
  calculatedLength?: number;  // Total length in mm
  // Visual properties
  color?: string;
  visible?: boolean;
  // Link to 2D canvas connection
  connectionId?: string;
}

/**
 * Full 3D Canvas state
 */
export interface Canvas3DState {
  // Scene objects
  objects: Object3D[];
  // Cable routes
  cableRoutes: Cable3DRoute[];
  // Selected items
  selectedObjectIds: string[];
  selectedRouteIds: string[];
  // View settings
  camera: {
    position: Vector3D;
    target: Vector3D;
    fov: number;
    near: number;
    far: number;
  };
  // Grid settings
  grid: {
    visible: boolean;
    size: number;      // Grid total size (mm)
    divisions: number; // Number of grid lines
    snapEnabled: boolean;
    snapSize: number;  // Snap increment (mm)
  };
  // Measurement settings
  measurements: {
    visible: boolean;
    unit: 'mm' | 'cm' | 'm' | 'in' | 'ft';
  };
  // Active tool
  activeTool: Tool3DType;
}

/**
 * 3D Tool types
 */
export type Tool3DType =
  | 'select'        // Select objects
  | 'move'          // Move objects with transform gizmo
  | 'rotate'        // Rotate objects with transform gizmo
  | 'orbit'         // Orbit camera
  | 'pan'           // Pan camera
  | 'zoom'          // Zoom camera
  | 'measure'       // Measure distances
  | 'draw-room'     // Draw room/enclosure
  | 'draw-truck'    // Draw OB truck
  | 'place-rack'    // Place rack
  | 'draw-tray'     // Draw cable tray
  | 'draw-ladder'   // Draw cable ladder
  | 'draw-conduit'  // Draw conduit
  | 'route-cable'   // Route cables through pathways
  | 'assign-rack';  // Assign Leonardo rack to 3D rack

/**
 * Camera view presets
 */
export type ViewMode = 'perspective' | 'top' | 'front' | 'right' | 'quad';

/**
 * Camera preset positions for standard views
 */
export const CAMERA_PRESETS: Record<Exclude<ViewMode, 'quad'>, { position: Vector3D; target: Vector3D }> = {
  perspective: {
    position: { x: 5000, y: 3000, z: 5000 },
    target: { x: 0, y: 0, z: 0 },
  },
  top: { // Y view - looking down
    position: { x: 0, y: 8000, z: 0 },
    target: { x: 0, y: 0, z: 0 },
  },
  front: { // Z view - looking at front
    position: { x: 0, y: 1500, z: 8000 },
    target: { x: 0, y: 1500, z: 0 },
  },
  right: { // X view - looking from right
    position: { x: 8000, y: 1500, z: 0 },
    target: { x: 0, y: 1500, z: 0 },
  },
};

// ============ Utility Functions ============

/**
 * Standard rack dimensions (in mm)
 */
export const RACK_CONSTANTS = {
  U_HEIGHT: 44.45,          // 1 rack unit in mm
  STANDARD_WIDTH: 600,      // Standard 19" rack external width
  RAIL_WIDTH: 482.6,        // 19" (482.6mm) between mounting holes
  STANDARD_DEPTHS: [600, 800, 1000, 1100, 1200],  // Common rack depths
};

/**
 * Create an empty 3D canvas state
 */
export function createEmpty3DCanvas(): Canvas3DState {
  return {
    objects: [],
    cableRoutes: [],
    selectedObjectIds: [],
    selectedRouteIds: [],
    camera: {
      position: { x: 5000, y: 3000, z: 5000 },
      target: { x: 0, y: 0, z: 0 },
      fov: 60,
      near: 10,
      far: 100000,
    },
    grid: {
      visible: true,
      size: 10000,  // 10 meters
      divisions: 100,
      snapEnabled: true,
      snapSize: 50,  // 5cm snap
    },
    measurements: {
      visible: true,
      unit: 'mm',
    },
    activeTool: 'select',
  };
}

/**
 * Generate unique ID
 */
export function generate3DId(prefix: string = 'obj'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Create a room mesh
 */
export function createRoomMesh(
  name: string,
  dimensions: Dimensions3D,
  position: Vector3D = { x: 0, y: 0, z: 0 }
): RoomMesh {
  return {
    id: generate3DId('room'),
    name,
    type: 'room',
    position,
    rotation: { x: 0, y: 0, z: 0 },
    dimensions,
    wallThickness: 100,  // 10cm walls
    hasFloor: true,
    hasCeiling: true,
    color: '#404040',
    opacity: 0.3,
    visible: true,
    locked: false,
  };
}

/**
 * Create an OB truck mesh
 */
export function createOBTruckMesh(
  name: string,
  bodyLength: number,
  bodyWidth: number,
  bodyHeight: number,
  position: Vector3D = { x: 0, y: 0, z: 0 }
): OBTruckMesh {
  return {
    id: generate3DId('truck'),
    name,
    type: 'ob-truck',
    position,
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: {
      width: bodyWidth,
      height: bodyHeight,
      depth: bodyLength,
    },
    wallThickness: 80,
    wheelwellHeight: 500,
    cabinLength: 2000,
    bodyLength,
    color: '#1e3a5f',
    opacity: 0.4,
    visible: true,
    locked: false,
    // Default side colors
    sideColors: {
      floor: { color: '#2a2a2a', opacity: 0.6 },
      walls: { color: '#1e3a5f', opacity: 0.4 },
      roof: { color: '#1a1a2e', opacity: 0.3 },
    },
    selectedSide: null,
  };
}

/**
 * Create a rack mesh
 */
export function createRackMesh(
  name: string,
  uHeight: number = 42,
  depth: number = 1000,
  position: Vector3D = { x: 0, y: 0, z: 0 }
): RackMesh {
  return {
    id: generate3DId('rack'),
    name,
    type: 'rack',
    position,
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: {
      width: RACK_CONSTANTS.STANDARD_WIDTH,
      height: uHeight * RACK_CONSTANTS.U_HEIGHT,
      depth,
    },
    uHeight,
    railDepth: depth - 100,  // Rails typically 50mm from each end
    color: '#2a2a2a',
    opacity: 0.8,
    visible: true,
    locked: false,
  };
}

/**
 * Create a cable tray mesh
 */
export function createCableTrayMesh(
  name: string,
  length: number,
  width: number = 300,
  height: number = 100,
  position: Vector3D = { x: 0, y: 0, z: 0 }
): CablePathwayMesh {
  return {
    id: generate3DId('tray'),
    name,
    type: 'cable-tray',
    position,
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: {
      width,
      height,
      depth: length,
    },
    color: '#666666',
    opacity: 0.6,
    visible: true,
    locked: false,
    connectionPoints: [
      {
        id: generate3DId('cp'),
        localPosition: { x: 0, y: height / 2, z: 0 },
      },
      {
        id: generate3DId('cp'),
        localPosition: { x: 0, y: height / 2, z: length },
      },
    ],
  };
}

/**
 * Calculate distance between two 3D points
 */
export function distance3D(a: Vector3D, b: Vector3D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Calculate total cable route length
 */
export function calculateCableLength(route: Cable3DRoute): number {
  if (route.waypoints.length === 0) {
    return distance3D(route.sourcePosition, route.targetPosition);
  }

  let totalLength = 0;
  let currentPos = route.sourcePosition;

  for (const waypoint of route.waypoints) {
    // Convert waypoint local position to world position
    // This would need the actual mesh position in a real implementation
    const waypointWorldPos = waypoint.localPosition;
    totalLength += distance3D(currentPos, waypointWorldPos);
    currentPos = waypointWorldPos;
  }

  totalLength += distance3D(currentPos, route.targetPosition);
  return totalLength;
}

/**
 * Calculate device position within a rack
 * Given a rack mesh, device U position, and port location
 */
export function calculateDevicePortPosition(
  rackMesh: RackMesh,
  uStart: number,
  face: 'front' | 'rear',
  portOffsetX: number = 0,  // Horizontal offset from center
  portOffsetY: number = 0   // Vertical offset from device bottom
): Vector3D {
  const rackPos = rackMesh.position;
  const dims = rackMesh.dimensions;

  // Calculate Y position (U position from bottom)
  const y = rackPos.y + (uStart - 1) * RACK_CONSTANTS.U_HEIGHT + portOffsetY;

  // Calculate X position (center of rack + offset)
  const x = rackPos.x + dims.width / 2 + portOffsetX;

  // Calculate Z position based on face
  const z = face === 'front'
    ? rackPos.z
    : rackPos.z + dims.depth;

  return { x, y, z };
}

/**
 * Format measurement for display
 */
export function formatMeasurement(mm: number, unit: Canvas3DState['measurements']['unit']): string {
  switch (unit) {
    case 'mm':
      return `${Math.round(mm)} mm`;
    case 'cm':
      return `${(mm / 10).toFixed(1)} cm`;
    case 'm':
      return `${(mm / 1000).toFixed(3)} m`;
    case 'in':
      return `${(mm / 25.4).toFixed(2)}"`;
    case 'ft':
      const totalInches = mm / 25.4;
      const feet = Math.floor(totalInches / 12);
      const inches = totalInches % 12;
      return `${feet}' ${inches.toFixed(1)}"`;
    default:
      return `${mm} mm`;
  }
}

/**
 * Parse dimension input (supports various units)
 * Returns value in mm
 */
export function parseDimension(input: string): number | null {
  const trimmed = input.trim().toLowerCase();

  // Match number and optional unit
  const match = trimmed.match(/^([\d.]+)\s*(mm|cm|m|in|"|ft|')?$/);
  if (!match) return null;

  const value = parseFloat(match[1]);
  if (isNaN(value)) return null;

  const unit = match[2] || 'mm';

  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * 10;
    case 'm':
      return value * 1000;
    case 'in':
    case '"':
      return value * 25.4;
    case 'ft':
    case "'":
      return value * 304.8;
    default:
      return value;
  }
}

/**
 * Snap value to grid
 */
export function snapToGrid(value: number, gridSize: number): number {
  return Math.round(value / gridSize) * gridSize;
}

/**
 * Snap Vector3D to grid
 */
export function snapVector3D(v: Vector3D, gridSize: number): Vector3D {
  return {
    x: snapToGrid(v.x, gridSize),
    y: snapToGrid(v.y, gridSize),
    z: snapToGrid(v.z, gridSize),
  };
}

/**
 * Generate cable length report for all routes
 */
export interface CableLengthReport {
  routes: {
    id: string;
    name: string;
    sourceRack?: string;
    sourceDevice?: string;
    sourcePort?: string;
    targetRack?: string;
    targetDevice?: string;
    targetPort?: string;
    lengthMm: number;
    lengthFormatted: string;
  }[];
  totalLengthMm: number;
  totalLengthFormatted: string;
  byRackPair: {
    sourceRack: string;
    targetRack: string;
    count: number;
    totalLengthMm: number;
  }[];
}

export function generateCableLengthReport(
  state: Canvas3DState,
  unit: Canvas3DState['measurements']['unit'] = 'mm'
): CableLengthReport {
  const routes = state.cableRoutes.map(route => ({
    id: route.id,
    name: route.name || `Cable ${route.id}`,
    sourceRack: route.sourceRackId,
    sourceDevice: route.sourceDeviceId,
    sourcePort: route.sourcePortName,
    targetRack: route.targetRackId,
    targetDevice: route.targetDeviceId,
    targetPort: route.targetPortName,
    lengthMm: route.calculatedLength || calculateCableLength(route),
    lengthFormatted: formatMeasurement(
      route.calculatedLength || calculateCableLength(route),
      unit
    ),
  }));

  const totalLengthMm = routes.reduce((sum, r) => sum + r.lengthMm, 0);

  // Group by rack pairs
  const rackPairMap = new Map<string, { count: number; total: number }>();
  for (const route of routes) {
    const key = `${route.sourceRack || 'unknown'}->${route.targetRack || 'unknown'}`;
    const existing = rackPairMap.get(key) || { count: 0, total: 0 };
    existing.count++;
    existing.total += route.lengthMm;
    rackPairMap.set(key, existing);
  }

  const byRackPair = Array.from(rackPairMap.entries()).map(([key, val]) => {
    const [sourceRack, targetRack] = key.split('->');
    return {
      sourceRack,
      targetRack,
      count: val.count,
      totalLengthMm: val.total,
    };
  });

  return {
    routes,
    totalLengthMm,
    totalLengthFormatted: formatMeasurement(totalLengthMm, unit),
    byRackPair,
  };
}
