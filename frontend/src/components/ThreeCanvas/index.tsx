// frontend/src/components/ThreeCanvas/index.tsx
// Main 3D Canvas component for cable length calculation

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import {
  OrbitControls,
  Grid,
  PerspectiveCamera,
  Html,
  Line,
  Text,
  GizmoHelper,
  GizmoViewport,
} from '@react-three/drei';
import * as THREE from 'three';
import {
  Canvas3DState,
  Object3D,
  RoomMesh,
  RackMesh,
  OBTruckMesh,
  CablePathwayMesh,
  Cable3DRoute,
  Vector3D,
  Tool3DType,
  createEmpty3DCanvas,
  generate3DId,
  createRoomMesh,
  createOBTruckMesh,
  createRackMesh,
  createCableTrayMesh,
  calculateCableLength,
  formatMeasurement,
  parseDimension,
  snapVector3D,
  distance3D,
  RACK_CONSTANTS,
  generateCableLengthReport,
} from '../../lib/canvas3d';
import type { RackLayoutState, Rack } from '../../lib/racks';
import type { Device } from '../../lib/editor';

// ============ Sub-components for 3D objects ============

interface RoomMeshComponentProps {
  mesh: RoomMesh;
  selected: boolean;
  onClick: () => void;
}

function RoomMeshComponent({ mesh, selected, onClick }: RoomMeshComponentProps) {
  const { dimensions, position, wallThickness, color, opacity } = mesh;
  const w = dimensions.width / 1000;  // Convert mm to meters for Three.js
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;
  const wt = wallThickness / 1000;

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Floor */}
      {mesh.hasFloor && (
        <mesh position={[w / 2, wt / 2, d / 2]}>
          <boxGeometry args={[w, wt, d]} />
          <meshStandardMaterial
            color={color || '#404040'}
            transparent
            opacity={opacity || 0.5}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Walls */}
      {/* North wall */}
      <mesh position={[w / 2, h / 2, 0]}>
        <boxGeometry args={[w, h, wt]} />
        <meshStandardMaterial
          color={color || '#404040'}
          transparent
          opacity={opacity || 0.3}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* South wall */}
      <mesh position={[w / 2, h / 2, d]}>
        <boxGeometry args={[w, h, wt]} />
        <meshStandardMaterial
          color={color || '#404040'}
          transparent
          opacity={opacity || 0.3}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* West wall */}
      <mesh position={[0, h / 2, d / 2]}>
        <boxGeometry args={[wt, h, d]} />
        <meshStandardMaterial
          color={color || '#404040'}
          transparent
          opacity={opacity || 0.3}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* East wall */}
      <mesh position={[w, h / 2, d / 2]}>
        <boxGeometry args={[wt, h, d]} />
        <meshStandardMaterial
          color={color || '#404040'}
          transparent
          opacity={opacity || 0.3}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Selection outline */}
      {selected && (
        <lineSegments>
          <edgesGeometry args={[new THREE.BoxGeometry(w + 0.05, h + 0.05, d + 0.05)]} />
          <lineBasicMaterial color="#00ff00" linewidth={2} />
        </lineSegments>
      )}

      {/* Label */}
      <Html position={[w / 2, h + 0.2, d / 2]} center>
        <div className="bg-black/70 text-white px-2 py-1 rounded text-xs whitespace-nowrap">
          {mesh.name}
        </div>
      </Html>
    </group>
  );
}

interface RackMeshComponentProps {
  mesh: RackMesh;
  selected: boolean;
  onClick: () => void;
  linkedRack?: Rack;
}

function RackMeshComponent({ mesh, selected, onClick, linkedRack }: RackMeshComponentProps) {
  const { dimensions, position, uHeight, color } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  // Frame thickness
  const ft = 0.03;  // 30mm frame

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Rack frame - 4 vertical posts */}
      {[[0, 0], [w, 0], [0, d], [w, d]].map(([x, z], i) => (
        <mesh key={i} position={[x, h / 2, z]}>
          <boxGeometry args={[ft, h, ft]} />
          <meshStandardMaterial color={color || '#1a1a1a'} />
        </mesh>
      ))}

      {/* Top and bottom frames */}
      {[0, h].map((y, i) => (
        <group key={i} position={[0, y, 0]}>
          <mesh position={[w / 2, 0, 0]}>
            <boxGeometry args={[w, ft, ft]} />
            <meshStandardMaterial color={color || '#1a1a1a'} />
          </mesh>
          <mesh position={[w / 2, 0, d]}>
            <boxGeometry args={[w, ft, ft]} />
            <meshStandardMaterial color={color || '#1a1a1a'} />
          </mesh>
          <mesh position={[0, 0, d / 2]}>
            <boxGeometry args={[ft, ft, d]} />
            <meshStandardMaterial color={color || '#1a1a1a'} />
          </mesh>
          <mesh position={[w, 0, d / 2]}>
            <boxGeometry args={[ft, ft, d]} />
            <meshStandardMaterial color={color || '#1a1a1a'} />
          </mesh>
        </group>
      ))}

      {/* U markers on the side */}
      {Array.from({ length: Math.min(uHeight, 42) }, (_, i) => {
        const uPos = (i * RACK_CONSTANTS.U_HEIGHT) / 1000;
        return (
          <mesh key={i} position={[-0.01, uPos + 0.022, d / 2]}>
            <boxGeometry args={[0.005, 0.002, 0.02]} />
            <meshStandardMaterial color="#666" />
          </mesh>
        );
      })}

      {/* Selection outline */}
      {selected && (
        <mesh position={[w / 2, h / 2, d / 2]}>
          <boxGeometry args={[w + 0.02, h + 0.02, d + 0.02]} />
          <meshBasicMaterial color="#00ff00" wireframe />
        </mesh>
      )}

      {/* Label */}
      <Html position={[w / 2, h + 0.15, d / 2]} center>
        <div className="bg-black/80 text-white px-2 py-1 rounded text-xs whitespace-nowrap">
          <div className="font-bold">{mesh.name}</div>
          <div className="text-[10px] text-slate-300">{uHeight}U</div>
          {linkedRack && (
            <div className="text-[10px] text-green-400">
              Linked: {linkedRack.name}
            </div>
          )}
        </div>
      </Html>
    </group>
  );
}

interface OBTruckMeshComponentProps {
  mesh: OBTruckMesh;
  selected: boolean;
  onClick: () => void;
}

function OBTruckMeshComponent({ mesh, selected, onClick }: OBTruckMeshComponentProps) {
  const { dimensions, position, bodyLength, cabinLength, wheelwellHeight, wallThickness, color, opacity } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const totalLength = (bodyLength + cabinLength) / 1000;
  const bodyL = bodyLength / 1000;
  const cabinL = cabinLength / 1000;
  const wheelH = wheelwellHeight / 1000;
  const wt = wallThickness / 1000;

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Truck body - main equipment area */}
      <group position={[0, wheelH, 0]}>
        {/* Floor */}
        <mesh position={[w / 2, wt / 2, bodyL / 2]}>
          <boxGeometry args={[w, wt, bodyL]} />
          <meshStandardMaterial color={color || '#1e3a5f'} transparent opacity={opacity || 0.8} />
        </mesh>

        {/* Walls */}
        <mesh position={[0, h / 2, bodyL / 2]}>
          <boxGeometry args={[wt, h, bodyL]} />
          <meshStandardMaterial color={color || '#1e3a5f'} transparent opacity={opacity || 0.4} />
        </mesh>
        <mesh position={[w, h / 2, bodyL / 2]}>
          <boxGeometry args={[wt, h, bodyL]} />
          <meshStandardMaterial color={color || '#1e3a5f'} transparent opacity={opacity || 0.4} />
        </mesh>
        <mesh position={[w / 2, h / 2, 0]}>
          <boxGeometry args={[w, h, wt]} />
          <meshStandardMaterial color={color || '#1e3a5f'} transparent opacity={opacity || 0.4} />
        </mesh>

        {/* Ceiling */}
        <mesh position={[w / 2, h - wt / 2, bodyL / 2]}>
          <boxGeometry args={[w, wt, bodyL]} />
          <meshStandardMaterial color={color || '#1e3a5f'} transparent opacity={opacity || 0.6} />
        </mesh>
      </group>

      {/* Cabin area (simplified) */}
      <group position={[0, wheelH * 0.8, bodyL]}>
        <mesh position={[w / 2, (h * 0.7) / 2, cabinL / 2]}>
          <boxGeometry args={[w, h * 0.7, cabinL]} />
          <meshStandardMaterial color="#2a4a6f" transparent opacity={0.5} />
        </mesh>
      </group>

      {/* Wheels (simplified as cylinders) */}
      {[[w * 0.15, 0.15], [w * 0.85, 0.15], [w * 0.15, bodyL - 0.3], [w * 0.85, bodyL - 0.3]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.15, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.15, 0.15, 0.1, 16]} />
          <meshStandardMaterial color="#111" />
        </mesh>
      ))}

      {/* Selection outline */}
      {selected && (
        <mesh position={[w / 2, (wheelH + h) / 2, totalLength / 2]}>
          <boxGeometry args={[w + 0.05, wheelH + h + 0.05, totalLength + 0.05]} />
          <meshBasicMaterial color="#00ff00" wireframe />
        </mesh>
      )}

      {/* Label */}
      <Html position={[w / 2, wheelH + h + 0.2, bodyL / 2]} center>
        <div className="bg-black/70 text-white px-2 py-1 rounded text-xs whitespace-nowrap">
          {mesh.name}
        </div>
      </Html>
    </group>
  );
}

interface CableTrayMeshComponentProps {
  mesh: CablePathwayMesh;
  selected: boolean;
  onClick: () => void;
}

function CableTrayMeshComponent({ mesh, selected, onClick }: CableTrayMeshComponentProps) {
  const { dimensions, position, color, opacity, type } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  if (type === 'conduit') {
    // Render as tube
    const radius = w / 2;
    return (
      <group
        position={[position.x / 1000, position.y / 1000, position.z / 1000]}
        onClick={(e) => { e.stopPropagation(); onClick(); }}
      >
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, d / 2]}>
          <cylinderGeometry args={[radius, radius, d, 16, 1, true]} />
          <meshStandardMaterial
            color={color || '#888'}
            transparent
            opacity={opacity || 0.7}
            side={THREE.DoubleSide}
          />
        </mesh>
        {selected && (
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, d / 2]}>
            <cylinderGeometry args={[radius + 0.01, radius + 0.01, d + 0.02, 16]} />
            <meshBasicMaterial color="#00ff00" wireframe />
          </mesh>
        )}
      </group>
    );
  }

  // Cable tray / ladder - U-shaped channel
  const thickness = 0.005;  // 5mm material thickness

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Bottom */}
      <mesh position={[w / 2, thickness / 2, d / 2]}>
        <boxGeometry args={[w, thickness, d]} />
        <meshStandardMaterial color={color || '#666'} />
      </mesh>
      {/* Left side */}
      <mesh position={[thickness / 2, h / 2, d / 2]}>
        <boxGeometry args={[thickness, h, d]} />
        <meshStandardMaterial color={color || '#666'} />
      </mesh>
      {/* Right side */}
      <mesh position={[w - thickness / 2, h / 2, d / 2]}>
        <boxGeometry args={[thickness, h, d]} />
        <meshStandardMaterial color={color || '#666'} />
      </mesh>

      {/* Cross rungs for ladder type */}
      {type === 'cable-ladder' && Array.from({ length: Math.floor(d / 0.3) }, (_, i) => (
        <mesh key={i} position={[w / 2, thickness / 2, i * 0.3 + 0.15]}>
          <boxGeometry args={[w - thickness * 2, thickness, 0.02]} />
          <meshStandardMaterial color={color || '#666'} />
        </mesh>
      ))}

      {/* Connection points visualization */}
      {mesh.connectionPoints?.map((cp, i) => (
        <mesh
          key={i}
          position={[
            cp.localPosition.x / 1000,
            cp.localPosition.y / 1000,
            cp.localPosition.z / 1000,
          ]}
        >
          <sphereGeometry args={[0.02, 8, 8]} />
          <meshStandardMaterial color={cp.connectedToId ? '#00ff00' : '#ffff00'} />
        </mesh>
      ))}

      {selected && (
        <mesh position={[w / 2, h / 2, d / 2]}>
          <boxGeometry args={[w + 0.02, h + 0.02, d + 0.02]} />
          <meshBasicMaterial color="#00ff00" wireframe />
        </mesh>
      )}

      <Html position={[w / 2, h + 0.1, d / 2]} center>
        <div className="bg-black/70 text-white px-1 py-0.5 rounded text-[10px] whitespace-nowrap">
          {mesh.name}
        </div>
      </Html>
    </group>
  );
}

interface CableRouteComponentProps {
  route: Cable3DRoute;
  selected: boolean;
  onClick: () => void;
  unit: Canvas3DState['measurements']['unit'];
}

function CableRouteComponent({ route, selected, onClick, unit }: CableRouteComponentProps) {
  // Build path points
  const points: THREE.Vector3[] = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    pts.push(new THREE.Vector3(
      route.sourcePosition.x / 1000,
      route.sourcePosition.y / 1000,
      route.sourcePosition.z / 1000
    ));

    for (const wp of route.waypoints) {
      pts.push(new THREE.Vector3(
        wp.localPosition.x / 1000,
        wp.localPosition.y / 1000,
        wp.localPosition.z / 1000
      ));
    }

    pts.push(new THREE.Vector3(
      route.targetPosition.x / 1000,
      route.targetPosition.y / 1000,
      route.targetPosition.z / 1000
    ));

    return pts;
  }, [route]);

  const length = route.calculatedLength || calculateCableLength(route);
  const midPoint = points[Math.floor(points.length / 2)];

  return (
    <group onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <Line
        points={points}
        color={selected ? '#00ff00' : (route.color || '#ff6600')}
        lineWidth={selected ? 3 : 2}
      />

      {/* Start and end markers */}
      <mesh position={points[0]}>
        <sphereGeometry args={[0.015, 8, 8]} />
        <meshStandardMaterial color="#00ff00" />
      </mesh>
      <mesh position={points[points.length - 1]}>
        <sphereGeometry args={[0.015, 8, 8]} />
        <meshStandardMaterial color="#ff0000" />
      </mesh>

      {/* Waypoint markers */}
      {route.waypoints.map((wp, i) => (
        <mesh
          key={wp.id}
          position={[
            wp.localPosition.x / 1000,
            wp.localPosition.y / 1000,
            wp.localPosition.z / 1000,
          ]}
        >
          <sphereGeometry args={[0.01, 8, 8]} />
          <meshStandardMaterial color="#ffff00" />
        </mesh>
      ))}

      {/* Length label */}
      {selected && (
        <Html position={midPoint} center>
          <div className="bg-orange-600 text-white px-2 py-1 rounded text-xs whitespace-nowrap">
            {formatMeasurement(length, unit)}
          </div>
        </Html>
      )}
    </group>
  );
}

// ============ Measurement Tool Component ============

interface MeasurementLineProps {
  start: Vector3D | null;
  end: Vector3D | null;
  unit: Canvas3DState['measurements']['unit'];
}

function MeasurementLine({ start, end, unit }: MeasurementLineProps) {
  if (!start || !end) return null;

  const startV = new THREE.Vector3(start.x / 1000, start.y / 1000, start.z / 1000);
  const endV = new THREE.Vector3(end.x / 1000, end.y / 1000, end.z / 1000);
  const length = distance3D(start, end);
  const midPoint = startV.clone().add(endV).multiplyScalar(0.5);

  return (
    <group>
      <Line
        points={[startV, endV]}
        color="#ffff00"
        lineWidth={2}
        dashed
        dashSize={0.05}
        gapSize={0.02}
      />
      <mesh position={startV}>
        <sphereGeometry args={[0.02, 8, 8]} />
        <meshStandardMaterial color="#ffff00" />
      </mesh>
      <mesh position={endV}>
        <sphereGeometry args={[0.02, 8, 8]} />
        <meshStandardMaterial color="#ffff00" />
      </mesh>
      <Html position={midPoint} center>
        <div className="bg-yellow-500 text-black px-2 py-1 rounded text-xs font-bold whitespace-nowrap">
          {formatMeasurement(length, unit)}
        </div>
      </Html>
    </group>
  );
}

// ============ Main Scene Component ============

interface Scene3DProps {
  state: Canvas3DState;
  rackLayout: RackLayoutState;
  onStateChange: (state: Canvas3DState) => void;
  onObjectSelect: (id: string | null) => void;
  onRouteSelect: (id: string | null) => void;
  measureStart: Vector3D | null;
  measureEnd: Vector3D | null;
  onMeasureClick: (point: Vector3D) => void;
}

function Scene3D({
  state,
  rackLayout,
  onStateChange,
  onObjectSelect,
  onRouteSelect,
  measureStart,
  measureEnd,
  onMeasureClick,
}: Scene3DProps) {
  const { camera, raycaster, gl } = useThree();
  const controlsRef = useRef<any>(null);

  // Handle click on ground plane for measurements
  const handleGroundClick = useCallback((e: THREE.Event) => {
    if (state.activeTool !== 'measure') return;
    e.stopPropagation();
    const point = (e as any).point;
    onMeasureClick({
      x: point.x * 1000,
      y: point.y * 1000,
      z: point.z * 1000,
    });
  }, [state.activeTool, onMeasureClick]);

  // Find linked rack for each rack mesh
  const getLinkedRack = useCallback((mesh: RackMesh): Rack | undefined => {
    if (!mesh.linkedRackId) return undefined;
    return rackLayout.racks.find(r => r.id === mesh.linkedRackId);
  }, [rackLayout.racks]);

  return (
    <>
      {/* Camera */}
      <PerspectiveCamera
        makeDefault
        position={[
          state.camera.position.x / 1000,
          state.camera.position.y / 1000,
          state.camera.position.z / 1000,
        ]}
        fov={state.camera.fov}
        near={state.camera.near / 1000}
        far={state.camera.far / 1000}
      />

      {/* Controls */}
      <OrbitControls
        ref={controlsRef}
        target={[
          state.camera.target.x / 1000,
          state.camera.target.y / 1000,
          state.camera.target.z / 1000,
        ]}
        enablePan={state.activeTool === 'pan' || state.activeTool === 'orbit' || state.activeTool === 'select'}
        enableRotate={state.activeTool !== 'pan'}
        enableZoom
        maxPolarAngle={Math.PI * 0.9}
      />

      {/* Lighting */}
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 10, 5]} intensity={0.8} castShadow />
      <directionalLight position={[-5, 5, -5]} intensity={0.3} />

      {/* Grid */}
      {state.grid.visible && (
        <Grid
          args={[state.grid.size / 1000, state.grid.divisions]}
          cellColor="#333"
          sectionColor="#555"
          fadeDistance={50}
          fadeStrength={1}
          infiniteGrid
        />
      )}

      {/* Ground plane for raycasting */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        visible={false}
        onClick={handleGroundClick}
      >
        <planeGeometry args={[100, 100]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Render objects */}
      {state.objects.map(obj => {
        if (!obj.visible) return null;

        const isSelected = state.selectedObjectIds.includes(obj.id);
        const handleClick = () => onObjectSelect(obj.id);

        switch (obj.type) {
          case 'room':
            return (
              <RoomMeshComponent
                key={obj.id}
                mesh={obj as RoomMesh}
                selected={isSelected}
                onClick={handleClick}
              />
            );
          case 'rack':
            return (
              <RackMeshComponent
                key={obj.id}
                mesh={obj as RackMesh}
                selected={isSelected}
                onClick={handleClick}
                linkedRack={getLinkedRack(obj as RackMesh)}
              />
            );
          case 'ob-truck':
            return (
              <OBTruckMeshComponent
                key={obj.id}
                mesh={obj as OBTruckMesh}
                selected={isSelected}
                onClick={handleClick}
              />
            );
          case 'cable-tray':
          case 'cable-ladder':
          case 'conduit':
            return (
              <CableTrayMeshComponent
                key={obj.id}
                mesh={obj as CablePathwayMesh}
                selected={isSelected}
                onClick={handleClick}
              />
            );
          default:
            return null;
        }
      })}

      {/* Render cable routes */}
      {state.cableRoutes.map(route => (
        <CableRouteComponent
          key={route.id}
          route={route}
          selected={state.selectedRouteIds.includes(route.id)}
          onClick={() => onRouteSelect(route.id)}
          unit={state.measurements.unit}
        />
      ))}

      {/* Measurement line */}
      <MeasurementLine
        start={measureStart}
        end={measureEnd}
        unit={state.measurements.unit}
      />

      {/* Gizmo helper */}
      <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
        <GizmoViewport axisColors={['#ff0000', '#00ff00', '#0000ff']} labelColor="white" />
      </GizmoHelper>
    </>
  );
}

// ============ Main ThreeCanvas Component ============

export interface ThreeCanvasProps {
  state: Canvas3DState;
  onStateChange: (state: Canvas3DState) => void;
  rackLayout: RackLayoutState;
  projectDevices: Device[];
}

export function ThreeCanvas({
  state,
  onStateChange,
  rackLayout,
  projectDevices,
}: ThreeCanvasProps) {
  // Measurement state
  const [measureStart, setMeasureStart] = useState<Vector3D | null>(null);
  const [measureEnd, setMeasureEnd] = useState<Vector3D | null>(null);

  // Handle object selection
  const handleObjectSelect = useCallback((id: string | null) => {
    if (state.activeTool !== 'select' && state.activeTool !== 'assign-rack') return;

    onStateChange({
      ...state,
      selectedObjectIds: id ? [id] : [],
      selectedRouteIds: [],
    });
  }, [state, onStateChange]);

  // Handle route selection
  const handleRouteSelect = useCallback((id: string | null) => {
    if (state.activeTool !== 'select' && state.activeTool !== 'route-cable') return;

    onStateChange({
      ...state,
      selectedObjectIds: [],
      selectedRouteIds: id ? [id] : [],
    });
  }, [state, onStateChange]);

  // Handle measurement click
  const handleMeasureClick = useCallback((point: Vector3D) => {
    if (state.activeTool !== 'measure') return;

    if (state.grid.snapEnabled) {
      point = snapVector3D(point, state.grid.snapSize);
    }

    if (!measureStart) {
      setMeasureStart(point);
      setMeasureEnd(null);
    } else {
      setMeasureEnd(point);
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, measureStart]);

  // Clear measurement when tool changes
  useEffect(() => {
    if (state.activeTool !== 'measure') {
      setMeasureStart(null);
      setMeasureEnd(null);
    }
  }, [state.activeTool]);

  // Handle canvas click to deselect
  const handleCanvasClick = useCallback(() => {
    if (state.selectedObjectIds.length || state.selectedRouteIds.length) {
      onStateChange({
        ...state,
        selectedObjectIds: [],
        selectedRouteIds: [],
      });
    }
  }, [state, onStateChange]);

  return (
    <div className="w-full h-full bg-slate-900">
      <Canvas
        shadows
        gl={{ antialias: true, alpha: false }}
        onPointerMissed={handleCanvasClick}
      >
        <Scene3D
          state={state}
          rackLayout={rackLayout}
          onStateChange={onStateChange}
          onObjectSelect={handleObjectSelect}
          onRouteSelect={handleRouteSelect}
          measureStart={measureStart}
          measureEnd={measureEnd}
          onMeasureClick={handleMeasureClick}
        />
      </Canvas>
    </div>
  );
}

export default ThreeCanvas;
