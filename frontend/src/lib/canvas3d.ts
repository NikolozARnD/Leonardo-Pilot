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
  | 'mine'           // Cable mine/rectangle on walls/floor/roof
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
 * Mine placement surface
 */
export type MineSurface = 'floor' | 'wall' | 'roof';

/**
 * Mine placement side (inside or outside truck/room)
 */
export type MinePlacement = 'inside' | 'outside';

/**
 * Surface grid configuration for grid-based mine placement
 */
export interface SurfaceGridConfig {
  cellSize: number;        // Size of each square cell in mm (e.g., 200mm)
  visible: boolean;        // Whether grid overlay is visible
}

/**
 * Grid cell identifier - uniquely identifies a cell on a surface
 * Format: containerId:surface:wallSide:row:col
 */
export interface GridCellId {
  containerId: string;     // ID of the container (truck or room)
  surface: MineSurface;    // floor, wall, or roof
  wallSide?: 'north' | 'south' | 'east' | 'west';  // For walls only
  row: number;             // Row index (0-based)
  col: number;             // Column index (0-based)
}

/**
 * Parse a grid cell string ID to GridCellId object
 */
export function parseGridCellId(id: string): GridCellId | null {
  const parts = id.split(':');
  if (parts.length < 4) return null;

  const containerId = parts[0];
  const surface = parts[1] as MineSurface;

  if (parts.length === 5) {
    // Wall with wallSide
    return {
      containerId,
      surface,
      wallSide: parts[2] as 'north' | 'south' | 'east' | 'west',
      row: parseInt(parts[3], 10),
      col: parseInt(parts[4], 10),
    };
  } else {
    // Floor or roof (no wallSide)
    return {
      containerId,
      surface,
      row: parseInt(parts[2], 10),
      col: parseInt(parts[3], 10),
    };
  }
}

/**
 * Convert GridCellId to string format for use as key
 */
export function gridCellIdToString(cell: GridCellId): string {
  if (cell.wallSide) {
    return `${cell.containerId}:${cell.surface}:${cell.wallSide}:${cell.row}:${cell.col}`;
  }
  return `${cell.containerId}:${cell.surface}:${cell.row}:${cell.col}`;
}

/**
 * Device assigned to a mine for cable calculation
 */
export interface MineDevice {
  deviceId: string;        // Reference to device ID
  rackId: string;          // Reference to rack where device is located
  addedAt: number;         // Timestamp when added
}

/**
 * Mine (Cable Rectangle) - where cables run
 */
export interface MineMesh extends Object3D {
  type: 'mine';
  // Mine name (e.g., "CAB.01")
  mineName: string;
  // Surface where mine is placed
  surface: MineSurface;
  // Inside or outside the container
  placement: MinePlacement;
  // Parent container ID (truck or room)
  containerId?: string;
  // Devices assigned to this mine
  assignedDevices: MineDevice[];
  // Which wall (for wall placement): 'north' | 'south' | 'east' | 'west'
  wallSide?: 'north' | 'south' | 'east' | 'west';
  // Grid cell IDs that make up this mine (for non-rectangular shapes)
  gridCells?: string[];
  // Cell size in mm (needed for rendering grid cells)
  cellSize?: number;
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
  // Selected grid cells (for surface-grid tool)
  selectedGridCells: string[];  // Array of cell IDs in string format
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
  // Surface grid settings (for mine placement)
  surfaceGrid: SurfaceGridConfig;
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
  | 'measure'       // Measure distances
  | 'draw-room'     // Draw room/enclosure
  | 'draw-truck'    // Draw OB truck
  | 'place-rack'    // Place rack
  | 'draw-mine'     // Draw mine rectangle on walls/floor/roof (legacy)
  | 'surface-grid'  // Grid-based surface selection for mine placement
  | 'assign-rack';  // Assign Leonardo rack to 3D rack

/**
 * Movement axis constraint
 */
export type MovementAxis = 'x' | 'y' | 'z' | 'free';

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
    selectedGridCells: [],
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
    surfaceGrid: {
      cellSize: 200,  // 200mm squares by default
      visible: true,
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
 * Create a mine (cable rectangle) mesh
 */
export function createMineMesh(
  mineName: string,
  dimensions: Dimensions3D,
  surface: MineSurface,
  placement: MinePlacement,
  position: Vector3D = { x: 0, y: 0, z: 0 },
  containerId?: string,
  wallSide?: 'north' | 'south' | 'east' | 'west'
): MineMesh {
  return {
    id: generate3DId('mine'),
    name: mineName,
    type: 'mine',
    mineName,
    position,
    rotation: { x: 0, y: 0, z: 0 },
    dimensions,
    surface,
    placement,
    containerId,
    wallSide,
    assignedDevices: [],
    color: '#ff8800',
    opacity: 0.6,
    visible: true,
    locked: false,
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

/**
 * Calculate cable distance between two mines
 */
export function calculateMineToCableDistance(
  mine1: MineMesh,
  mine2: MineMesh
): number {
  // Calculate center of each mine
  const center1: Vector3D = {
    x: mine1.position.x + mine1.dimensions.width / 2,
    y: mine1.position.y + mine1.dimensions.height / 2,
    z: mine1.position.z + mine1.dimensions.depth / 2,
  };
  const center2: Vector3D = {
    x: mine2.position.x + mine2.dimensions.width / 2,
    y: mine2.position.y + mine2.dimensions.height / 2,
    z: mine2.position.z + mine2.dimensions.depth / 2,
  };

  return distance3D(center1, center2);
}

/**
 * Mine cable length report
 */
export interface MineCableLengthReport {
  connections: {
    sourceMine: string;
    targetMine: string;
    sourceDevices: string[];
    targetDevices: string[];
    distanceMm: number;
    distanceFormatted: string;
  }[];
  totalLengthMm: number;
  totalLengthFormatted: string;
}

/**
 * Generate cable length report based on mine connections
 */
export function generateMineCableLengthReport(
  state: Canvas3DState,
  unit: Canvas3DState['measurements']['unit'] = 'mm'
): MineCableLengthReport {
  const mines = state.objects.filter(o => o.type === 'mine') as MineMesh[];
  const connections: MineCableLengthReport['connections'] = [];

  // Calculate distance between all mine pairs that have devices
  for (let i = 0; i < mines.length; i++) {
    for (let j = i + 1; j < mines.length; j++) {
      const mine1 = mines[i];
      const mine2 = mines[j];

      // Only include if both mines have devices
      if (mine1.assignedDevices.length > 0 && mine2.assignedDevices.length > 0) {
        const distance = calculateMineToCableDistance(mine1, mine2);
        connections.push({
          sourceMine: mine1.mineName,
          targetMine: mine2.mineName,
          sourceDevices: mine1.assignedDevices.map(d => d.deviceId),
          targetDevices: mine2.assignedDevices.map(d => d.deviceId),
          distanceMm: distance,
          distanceFormatted: formatMeasurement(distance, unit),
        });
      }
    }
  }

  const totalLengthMm = connections.reduce((sum, c) => sum + c.distanceMm, 0);

  return {
    connections,
    totalLengthMm,
    totalLengthFormatted: formatMeasurement(totalLengthMm, unit),
  };
}

/**
 * Check if a point is inside a container (truck or room)
 */
export function isPointInsideContainer(
  point: Vector3D,
  container: Object3D
): boolean {
  const { position, dimensions } = container;
  const wallThickness = (container as OBTruckMesh).wallThickness ||
                        (container as RoomMesh).wallThickness || 100;

  return (
    point.x >= position.x + wallThickness &&
    point.x <= position.x + dimensions.width - wallThickness &&
    point.y >= position.y &&
    point.y <= position.y + dimensions.height - wallThickness &&
    point.z >= position.z + wallThickness &&
    point.z <= position.z + dimensions.depth - wallThickness
  );
}

/**
 * Snap position to container surface (wall, floor, or roof)
 */
export function snapToContainerSurface(
  position: Vector3D,
  container: Object3D,
  surface: MineSurface,
  placement: MinePlacement,
  wallSide?: 'north' | 'south' | 'east' | 'west'
): Vector3D {
  const { position: containerPos, dimensions } = container;
  const wallThickness = (container as OBTruckMesh).wallThickness ||
                        (container as RoomMesh).wallThickness || 100;
  const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;

  const result = { ...position };

  if (surface === 'floor') {
    result.y = placement === 'inside'
      ? containerPos.y + wheelwellHeight + wallThickness
      : containerPos.y;
  } else if (surface === 'roof') {
    result.y = placement === 'inside'
      ? containerPos.y + wheelwellHeight + dimensions.height - wallThickness
      : containerPos.y + wheelwellHeight + dimensions.height;
  } else if (surface === 'wall') {
    if (wallSide === 'north') {
      result.z = placement === 'inside'
        ? containerPos.z + wallThickness
        : containerPos.z;
    } else if (wallSide === 'south') {
      result.z = placement === 'inside'
        ? containerPos.z + dimensions.depth - wallThickness
        : containerPos.z + dimensions.depth;
    } else if (wallSide === 'east') {
      result.x = placement === 'inside'
        ? containerPos.x + dimensions.width - wallThickness
        : containerPos.x + dimensions.width;
    } else if (wallSide === 'west') {
      result.x = placement === 'inside'
        ? containerPos.x + wallThickness
        : containerPos.x;
    }
  }

  return result;
}

/**
 * Constrain position to stay within container bounds
 */
export function constrainToContainer(
  position: Vector3D,
  objectDimensions: Dimensions3D,
  container: Object3D,
  placement: MinePlacement
): Vector3D {
  const { position: containerPos, dimensions: containerDims } = container;
  const wallThickness = (container as OBTruckMesh).wallThickness ||
                        (container as RoomMesh).wallThickness || 100;
  const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;

  const result = { ...position };

  if (placement === 'inside') {
    // Constrain to inside bounds
    result.x = Math.max(containerPos.x + wallThickness,
                        Math.min(result.x, containerPos.x + containerDims.width - wallThickness - objectDimensions.width));
    result.y = Math.max(containerPos.y + wheelwellHeight + wallThickness,
                        Math.min(result.y, containerPos.y + wheelwellHeight + containerDims.height - wallThickness - objectDimensions.height));
    result.z = Math.max(containerPos.z + wallThickness,
                        Math.min(result.z, containerPos.z + containerDims.depth - wallThickness - objectDimensions.depth));
  } else {
    // Constrain to outside bounds (on the surface)
    result.x = Math.max(containerPos.x,
                        Math.min(result.x, containerPos.x + containerDims.width - objectDimensions.width));
    result.y = Math.max(containerPos.y + wheelwellHeight,
                        Math.min(result.y, containerPos.y + wheelwellHeight + containerDims.height - objectDimensions.height));
    result.z = Math.max(containerPos.z,
                        Math.min(result.z, containerPos.z + containerDims.depth - objectDimensions.depth));
  }

  return result;
}

/**
 * Surface snap result with detected surface and placement
 */
export interface SurfaceSnapResult {
  position: Vector3D;
  surface: MineSurface;
  placement: MinePlacement;
  wallSide?: 'north' | 'south' | 'east' | 'west';
  containerId?: string;
  distance: number;
}

/**
 * Calculate grid cell bounds on a surface
 * Returns the world position and dimensions of a cell
 */
export function calculateGridCellBounds(
  cell: GridCellId,
  container: Object3D,
  cellSize: number
): { position: Vector3D; width: number; height: number; depth: number } | null {
  const { position: containerPos, dimensions: containerDims } = container;
  const wallThickness = (container as OBTruckMesh).wallThickness ||
                        (container as RoomMesh).wallThickness || 100;
  const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;
  const bodyLength = (container as OBTruckMesh).bodyLength || containerDims.depth;

  // Interior bounds
  const interiorMinX = containerPos.x + wallThickness;
  const interiorMinY = containerPos.y + wheelwellHeight + wallThickness;
  const interiorMinZ = containerPos.z + wallThickness;

  if (cell.surface === 'floor') {
    return {
      position: {
        x: interiorMinX + cell.col * cellSize,
        y: interiorMinY,
        z: interiorMinZ + cell.row * cellSize,
      },
      width: cellSize,
      height: 50,  // Thin for floor
      depth: cellSize,
    };
  } else if (cell.surface === 'roof') {
    const roofY = containerPos.y + wheelwellHeight + containerDims.height - wallThickness - 50;
    return {
      position: {
        x: interiorMinX + cell.col * cellSize,
        y: roofY,
        z: interiorMinZ + cell.row * cellSize,
      },
      width: cellSize,
      height: 50,  // Thin for roof
      depth: cellSize,
    };
  } else if (cell.surface === 'wall') {
    // For walls, row is Y, col depends on wall orientation
    const wallY = interiorMinY + cell.row * cellSize;

    switch (cell.wallSide) {
      case 'north': // Front wall (Z = min)
        return {
          position: {
            x: interiorMinX + cell.col * cellSize,
            y: wallY,
            z: containerPos.z + wallThickness,
          },
          width: cellSize,
          height: cellSize,
          depth: 50,  // Thin for wall
        };
      case 'south': // Back wall (Z = max)
        return {
          position: {
            x: interiorMinX + cell.col * cellSize,
            y: wallY,
            z: containerPos.z + bodyLength - wallThickness - 50,
          },
          width: cellSize,
          height: cellSize,
          depth: 50,
        };
      case 'west': // Left wall (X = min)
        return {
          position: {
            x: containerPos.x + wallThickness,
            y: wallY,
            z: interiorMinZ + cell.col * cellSize,
          },
          width: 50,
          height: cellSize,
          depth: cellSize,
        };
      case 'east': // Right wall (X = max)
        return {
          position: {
            x: containerPos.x + containerDims.width - wallThickness - 50,
            y: wallY,
            z: interiorMinZ + cell.col * cellSize,
          },
          width: 50,
          height: cellSize,
          depth: cellSize,
        };
    }
  }

  return null;
}

/**
 * Create a mine from selected grid cells
 * Calculates bounding box and creates appropriate mine
 */
export function createMineFromGridCells(
  cellIds: string[],
  containers: Object3D[],
  cellSize: number,
  mineName: string,
  mineColor?: string
): MineMesh | null {
  if (cellIds.length === 0) return null;

  // Parse all cell IDs
  const cells = cellIds.map(parseGridCellId).filter((c): c is GridCellId => c !== null);
  if (cells.length === 0) return null;

  // All cells must be from the same container and surface
  const firstCell = cells[0];
  const sameSurface = cells.every(
    c => c.containerId === firstCell.containerId &&
         c.surface === firstCell.surface &&
         c.wallSide === firstCell.wallSide
  );

  if (!sameSurface) {
    // Can't create mine from cells on different surfaces
    return null;
  }

  // Find the container
  const container = containers.find(c => c.id === firstCell.containerId);
  if (!container) return null;

  // Calculate bounding box of all cells
  let minRow = Infinity, maxRow = -Infinity;
  let minCol = Infinity, maxCol = -Infinity;

  for (const cell of cells) {
    minRow = Math.min(minRow, cell.row);
    maxRow = Math.max(maxRow, cell.row);
    minCol = Math.min(minCol, cell.col);
    maxCol = Math.max(maxCol, cell.col);
  }

  // Calculate mine dimensions based on cell bounds
  const topLeftCell: GridCellId = {
    containerId: firstCell.containerId,
    surface: firstCell.surface,
    wallSide: firstCell.wallSide,
    row: minRow,
    col: minCol,
  };

  const bounds = calculateGridCellBounds(topLeftCell, container, cellSize);
  if (!bounds) return null;

  // Calculate total dimensions
  const colSpan = maxCol - minCol + 1;
  const rowSpan = maxRow - minRow + 1;

  let width: number, height: number, depth: number;

  if (firstCell.surface === 'floor' || firstCell.surface === 'roof') {
    width = colSpan * cellSize;
    height = 50;
    depth = rowSpan * cellSize;
  } else {
    // Wall
    if (firstCell.wallSide === 'west' || firstCell.wallSide === 'east') {
      width = 50;
      height = rowSpan * cellSize;
      depth = colSpan * cellSize;
    } else {
      width = colSpan * cellSize;
      height = rowSpan * cellSize;
      depth = 50;
    }
  }

  // Create the mine
  const mine = createMineMesh(
    mineName,
    { width, height, depth },
    firstCell.surface,
    'inside',  // Grid cells are always inside
    bounds.position,
    firstCell.containerId,
    firstCell.wallSide
  );

  // Store the actual selected cells and cell size for proper rendering
  mine.gridCells = [...cellIds];
  mine.cellSize = cellSize;

  // Apply custom color if provided
  if (mineColor) {
    mine.color = mineColor;
  }

  return mine;
}

/**
 * Find the nearest surface to snap to from all containers
 * Returns the snapped position and detected surface info
 */
export function findNearestSurface(
  point: Vector3D,
  containers: Object3D[],
  meshDimensions: Dimensions3D
): SurfaceSnapResult | null {
  let bestResult: SurfaceSnapResult | null = null;
  let bestDistance = Infinity;

  for (const container of containers) {
    if (container.type !== 'ob-truck' && container.type !== 'room') continue;

    const { position: containerPos, dimensions: containerDims } = container;
    const wallThickness = (container as OBTruckMesh).wallThickness ||
                          (container as RoomMesh).wallThickness || 100;
    const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;
    const bodyLength = (container as OBTruckMesh).bodyLength || containerDims.depth;

    // Calculate container bounds
    const minX = containerPos.x;
    const maxX = containerPos.x + containerDims.width;
    const minY = containerPos.y + wheelwellHeight;
    const maxY = containerPos.y + wheelwellHeight + containerDims.height;
    const minZ = containerPos.z;
    const maxZ = containerPos.z + bodyLength;

    // Check if point is roughly within container area (with some margin)
    const margin = 500; // 500mm margin for outside placement
    const isNearContainer =
      point.x >= minX - margin && point.x <= maxX + margin &&
      point.y >= minY - margin && point.y <= maxY + margin &&
      point.z >= minZ - margin && point.z <= maxZ + margin;

    if (!isNearContainer) continue;

    // Determine if inside or outside
    const isInside =
      point.x > minX + wallThickness && point.x < maxX - wallThickness &&
      point.y > minY && point.y < maxY - wallThickness &&
      point.z > minZ + wallThickness && point.z < maxZ - wallThickness;

    const placement: MinePlacement = isInside ? 'inside' : 'outside';

    // Calculate distances to each surface
    const surfaces: { surface: MineSurface; wallSide?: 'north' | 'south' | 'east' | 'west'; dist: number; snapPos: Vector3D }[] = [];

    // Floor distance
    const floorY = isInside ? minY + wallThickness : minY;
    const floorDist = Math.abs(point.y - floorY);
    surfaces.push({
      surface: 'floor',
      dist: floorDist,
      snapPos: {
        x: Math.max(minX + (isInside ? wallThickness : 0), Math.min(point.x - meshDimensions.width / 2, maxX - (isInside ? wallThickness : 0) - meshDimensions.width)),
        y: floorY,
        z: Math.max(minZ + (isInside ? wallThickness : 0), Math.min(point.z - meshDimensions.depth / 2, maxZ - (isInside ? wallThickness : 0) - meshDimensions.depth)),
      },
    });

    // Roof distance
    const roofY = isInside ? maxY - wallThickness - meshDimensions.height : maxY;
    const roofDist = Math.abs(point.y - roofY);
    surfaces.push({
      surface: 'roof',
      dist: roofDist,
      snapPos: {
        x: Math.max(minX + (isInside ? wallThickness : 0), Math.min(point.x - meshDimensions.width / 2, maxX - (isInside ? wallThickness : 0) - meshDimensions.width)),
        y: roofY,
        z: Math.max(minZ + (isInside ? wallThickness : 0), Math.min(point.z - meshDimensions.depth / 2, maxZ - (isInside ? wallThickness : 0) - meshDimensions.depth)),
      },
    });

    // West wall (X = minX)
    const westX = isInside ? minX + wallThickness : minX - meshDimensions.width;
    const westDist = Math.abs(point.x - minX);
    surfaces.push({
      surface: 'wall',
      wallSide: 'west',
      dist: westDist,
      snapPos: {
        x: westX,
        y: Math.max(minY + (isInside ? 0 : 0), Math.min(point.y - meshDimensions.height / 2, maxY - meshDimensions.height)),
        z: Math.max(minZ + (isInside ? wallThickness : 0), Math.min(point.z - meshDimensions.depth / 2, maxZ - (isInside ? wallThickness : 0) - meshDimensions.depth)),
      },
    });

    // East wall (X = maxX)
    const eastX = isInside ? maxX - wallThickness - meshDimensions.width : maxX;
    const eastDist = Math.abs(point.x - maxX);
    surfaces.push({
      surface: 'wall',
      wallSide: 'east',
      dist: eastDist,
      snapPos: {
        x: eastX,
        y: Math.max(minY + (isInside ? 0 : 0), Math.min(point.y - meshDimensions.height / 2, maxY - meshDimensions.height)),
        z: Math.max(minZ + (isInside ? wallThickness : 0), Math.min(point.z - meshDimensions.depth / 2, maxZ - (isInside ? wallThickness : 0) - meshDimensions.depth)),
      },
    });

    // North wall (Z = minZ)
    const northZ = isInside ? minZ + wallThickness : minZ - meshDimensions.depth;
    const northDist = Math.abs(point.z - minZ);
    surfaces.push({
      surface: 'wall',
      wallSide: 'north',
      dist: northDist,
      snapPos: {
        x: Math.max(minX + (isInside ? wallThickness : 0), Math.min(point.x - meshDimensions.width / 2, maxX - (isInside ? wallThickness : 0) - meshDimensions.width)),
        y: Math.max(minY + (isInside ? 0 : 0), Math.min(point.y - meshDimensions.height / 2, maxY - meshDimensions.height)),
        z: northZ,
      },
    });

    // South wall (Z = maxZ)
    const southZ = isInside ? maxZ - wallThickness - meshDimensions.depth : maxZ;
    const southDist = Math.abs(point.z - maxZ);
    surfaces.push({
      surface: 'wall',
      wallSide: 'south',
      dist: southDist,
      snapPos: {
        x: Math.max(minX + (isInside ? wallThickness : 0), Math.min(point.x - meshDimensions.width / 2, maxX - (isInside ? wallThickness : 0) - meshDimensions.width)),
        y: Math.max(minY + (isInside ? 0 : 0), Math.min(point.y - meshDimensions.height / 2, maxY - meshDimensions.height)),
        z: southZ,
      },
    });

    // Find closest surface for this container
    for (const s of surfaces) {
      if (s.dist < bestDistance) {
        bestDistance = s.dist;
        bestResult = {
          position: s.snapPos,
          surface: s.surface,
          placement,
          wallSide: s.wallSide,
          containerId: container.id,
          distance: s.dist,
        };
      }
    }
  }

  return bestResult;
}
