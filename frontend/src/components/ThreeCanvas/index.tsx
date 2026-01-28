// frontend/src/components/ThreeCanvas/index.tsx
// Main 3D Canvas component for cable length calculation

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, useFrame, ThreeEvent } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  Html,
  Line,
  TransformControls,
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
import type { RackLayoutState, Rack, RackSlotDevice } from '../../lib/racks';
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

  // Create edge geometries for sketch-style rendering
  const floorGeom = useMemo(() => new THREE.BoxGeometry(w, wt, d), [w, wt, d]);
  const wallNSGeom = useMemo(() => new THREE.BoxGeometry(w, h, wt), [w, h, wt]);
  const wallEWGeom = useMemo(() => new THREE.BoxGeometry(wt, h, d), [wt, h, d]);

  const edgeColor = selected ? '#00ff00' : (color || '#888888');
  const lineWidth = selected ? 2 : 1;

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Floor - sketch style with edges */}
      {mesh.hasFloor && (
        <group position={[w / 2, wt / 2, d / 2]}>
          <mesh>
            <boxGeometry args={[w, wt, d]} />
            <meshBasicMaterial
              color={color || '#404040'}
              transparent
              opacity={selected ? 0.15 : 0.08}
              side={THREE.DoubleSide}
            />
          </mesh>
          <lineSegments>
            <edgesGeometry args={[floorGeom]} />
            <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
          </lineSegments>
        </group>
      )}

      {/* North wall - sketch style */}
      <group position={[w / 2, h / 2, 0]}>
        <mesh>
          <boxGeometry args={[w, h, wt]} />
          <meshBasicMaterial
            color={color || '#404040'}
            transparent
            opacity={selected ? 0.12 : 0.05}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallNSGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* South wall */}
      <group position={[w / 2, h / 2, d]}>
        <mesh>
          <boxGeometry args={[w, h, wt]} />
          <meshBasicMaterial
            color={color || '#404040'}
            transparent
            opacity={selected ? 0.12 : 0.05}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallNSGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* West wall */}
      <group position={[0, h / 2, d / 2]}>
        <mesh>
          <boxGeometry args={[wt, h, d]} />
          <meshBasicMaterial
            color={color || '#404040'}
            transparent
            opacity={selected ? 0.12 : 0.05}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallEWGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* East wall */}
      <group position={[w, h / 2, d / 2]}>
        <mesh>
          <boxGeometry args={[wt, h, d]} />
          <meshBasicMaterial
            color={color || '#404040'}
            transparent
            opacity={selected ? 0.12 : 0.05}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallEWGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* Label */}
      <Html position={[w / 2, h + 0.2, d / 2]} center>
        <div className={`bg-black/70 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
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
  projectDevices: Device[];
}

function RackMeshComponent({ mesh, selected, onClick, linkedRack, projectDevices }: RackMeshComponentProps) {
  const { dimensions, position, uHeight, color } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  // Frame thickness
  const ft = 0.03;  // 30mm frame
  const edgeColor = selected ? '#00ff00' : (color || '#666666');
  const lineWidth = selected ? 2 : 1;

  // Create geometry for edge rendering
  const boxGeom = useMemo(() => new THREE.BoxGeometry(w, h, d), [w, h, d]);

  // Get devices from linked rack
  const rackDevices = useMemo(() => {
    if (!linkedRack?.devices) return [];
    return linkedRack.devices.map(slot => {
      const device = projectDevices.find(dev => dev.id === slot.deviceId);
      return { ...slot, device };
    }).filter(d => d.device);
  }, [linkedRack, projectDevices]);

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Main outline box - sketch style */}
      <group position={[w / 2, h / 2, d / 2]}>
        <mesh>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial
            color={color || '#2a2a2a'}
            transparent
            opacity={selected ? 0.15 : 0.08}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[boxGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* Rack frame - 4 vertical posts as lines for sketch effect */}
      {[[0, 0], [w, 0], [0, d], [w, d]].map(([x, z], i) => (
        <Line
          key={`post-${i}`}
          points={[[x, 0, z], [x, h, z]]}
          color={edgeColor}
          lineWidth={selected ? 3 : 2}
        />
      ))}

      {/* U markers on the side - horizontal lines */}
      {Array.from({ length: Math.min(uHeight + 1, 43) }, (_, i) => {
        const uPos = (i * RACK_CONSTANTS.U_HEIGHT) / 1000;
        return (
          <Line
            key={`u-${i}`}
            points={[[-0.02, uPos, d / 2 - 0.02], [-0.02, uPos, d / 2 + 0.02]]}
            color={i % 5 === 0 ? '#aaa' : '#555'}
            lineWidth={1}
          />
        );
      })}

      {/* Render devices inside rack when linked */}
      {rackDevices.map(({ uStart, uHeight: deviceU, device, face }) => {
        if (!device) return null;
        const deviceH = ((deviceU || 1) * RACK_CONSTANTS.U_HEIGHT) / 1000;
        const deviceY = ((uStart - 1) * RACK_CONSTANTS.U_HEIGHT) / 1000 + deviceH / 2;
        const deviceW = w * 0.85;
        const deviceD = d * 0.4;
        const deviceZ = face === 'rear' ? d * 0.7 : d * 0.3;
        const deviceGeom = new THREE.BoxGeometry(deviceW, deviceH - 0.002, deviceD);

        return (
          <group key={device.id} position={[w / 2, deviceY, deviceZ]}>
            <mesh>
              <boxGeometry args={[deviceW, deviceH - 0.002, deviceD]} />
              <meshBasicMaterial
                color={device.color || '#3366aa'}
                transparent
                opacity={0.4}
              />
            </mesh>
            <lineSegments>
              <edgesGeometry args={[deviceGeom]} />
              <lineBasicMaterial color={device.color || '#5588cc'} />
            </lineSegments>
            {/* Device label */}
            <Html position={[0, 0, deviceD / 2 + 0.01]} center>
              <div className="text-[8px] text-white bg-black/60 px-1 rounded whitespace-nowrap">
                {device.customName || device.type}
              </div>
            </Html>
          </group>
        );
      })}

      {/* Label */}
      <Html position={[w / 2, h + 0.15, d / 2]} center>
        <div className={`bg-black/80 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
          <div className="font-bold">{mesh.name}</div>
          <div className="text-[10px] text-slate-300">{uHeight}U</div>
          {linkedRack && (
            <div className="text-[10px] text-green-400">
              ✓ {linkedRack.name} ({rackDevices.length} devices)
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

  const edgeColor = selected ? '#00ff00' : (color || '#4488aa');
  const lineWidth = selected ? 2 : 1;

  // Geometries for sketch style
  const bodyGeom = useMemo(() => new THREE.BoxGeometry(w, h, bodyL), [w, h, bodyL]);
  const cabinGeom = useMemo(() => new THREE.BoxGeometry(w, h * 0.7, cabinL), [w, h, cabinL]);

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* Truck body - main box outline sketch style */}
      <group position={[w / 2, wheelH + h / 2, bodyL / 2]}>
        <mesh>
          <boxGeometry args={[w, h, bodyL]} />
          <meshBasicMaterial
            color={color || '#1e3a5f'}
            transparent
            opacity={selected ? 0.15 : 0.08}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[bodyGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* Cabin area - sketch style */}
      <group position={[w / 2, wheelH * 0.8 + (h * 0.7) / 2, bodyL + cabinL / 2]}>
        <mesh>
          <boxGeometry args={[w, h * 0.7, cabinL]} />
          <meshBasicMaterial
            color="#2a4a6f"
            transparent
            opacity={selected ? 0.12 : 0.06}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[cabinGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* Wheels as circles/rings for sketch style */}
      {[[w * 0.15, 0.3], [w * 0.85, 0.3], [w * 0.15, bodyL - 0.3], [w * 0.85, bodyL - 0.3]].map(([x, z], i) => (
        <group key={i} position={[x, 0.15, z]} rotation={[0, 0, Math.PI / 2]}>
          <mesh>
            <torusGeometry args={[0.12, 0.03, 8, 16]} />
            <meshBasicMaterial color="#333" />
          </mesh>
        </group>
      ))}

      {/* Wheel base line */}
      <Line
        points={[[w * 0.15, 0.03, 0.3], [w * 0.15, 0.03, bodyL - 0.3]]}
        color="#555"
        lineWidth={1}
      />
      <Line
        points={[[w * 0.85, 0.03, 0.3], [w * 0.85, 0.03, bodyL - 0.3]]}
        color="#555"
        lineWidth={1}
      />

      {/* Label */}
      <Html position={[w / 2, wheelH + h + 0.2, bodyL / 2]} center>
        <div className={`bg-black/70 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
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

  const edgeColor = selected ? '#00ff00' : (color || '#888888');
  const lineWidth = selected ? 2 : 1;

  if (type === 'conduit') {
    // Render as tube - sketch style with rings
    const radius = w / 2;
    const numRings = Math.ceil(d / 0.2);
    return (
      <group
        position={[position.x / 1000, position.y / 1000, position.z / 1000]}
        onClick={(e) => { e.stopPropagation(); onClick(); }}
      >
        {/* Main tube as wireframe */}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, d / 2]}>
          <cylinderGeometry args={[radius, radius, d, 12, 1, true]} />
          <meshBasicMaterial
            color={color || '#888'}
            transparent
            opacity={selected ? 0.15 : 0.08}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Ring outlines for sketch effect */}
        {Array.from({ length: numRings + 1 }, (_, i) => (
          <group key={i} position={[0, 0, (i / numRings) * d]} rotation={[Math.PI / 2, 0, 0]}>
            <mesh>
              <torusGeometry args={[radius, 0.003, 4, 24]} />
              <meshBasicMaterial color={edgeColor} />
            </mesh>
          </group>
        ))}
        {/* Length lines */}
        <Line points={[[0, radius, 0], [0, radius, d]]} color={edgeColor} lineWidth={lineWidth} />
        <Line points={[[0, -radius, 0], [0, -radius, d]]} color={edgeColor} lineWidth={lineWidth} />
        <Line points={[[radius, 0, 0], [radius, 0, d]]} color={edgeColor} lineWidth={lineWidth} />
        <Line points={[[-radius, 0, 0], [-radius, 0, d]]} color={edgeColor} lineWidth={lineWidth} />

        {/* Connection points */}
        {mesh.connectionPoints?.map((cp, i) => (
          <mesh
            key={i}
            position={[
              cp.localPosition.x / 1000,
              cp.localPosition.y / 1000,
              cp.localPosition.z / 1000,
            ]}
          >
            <sphereGeometry args={[0.015, 8, 8]} />
            <meshBasicMaterial color={cp.connectedToId ? '#00ff00' : '#ffaa00'} />
          </mesh>
        ))}

        <Html position={[0, radius + 0.05, d / 2]} center>
          <div className={`bg-black/70 text-white px-1 py-0.5 rounded text-[10px] whitespace-nowrap ${selected ? 'ring-1 ring-green-400' : ''}`}>
            {mesh.name}
          </div>
        </Html>
      </group>
    );
  }

  // Cable tray / ladder - U-shaped channel sketch style
  const thickness = 0.005;  // 5mm material thickness

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
    >
      {/* U-shape outline using lines */}
      {/* Bottom edges */}
      <Line points={[[0, 0, 0], [w, 0, 0]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[0, 0, d], [w, 0, d]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[0, 0, 0], [0, 0, d]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[w, 0, 0], [w, 0, d]]} color={edgeColor} lineWidth={lineWidth} />

      {/* Left side edges */}
      <Line points={[[0, 0, 0], [0, h, 0]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[0, 0, d], [0, h, d]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[0, h, 0], [0, h, d]]} color={edgeColor} lineWidth={lineWidth} />

      {/* Right side edges */}
      <Line points={[[w, 0, 0], [w, h, 0]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[w, 0, d], [w, h, d]]} color={edgeColor} lineWidth={lineWidth} />
      <Line points={[[w, h, 0], [w, h, d]]} color={edgeColor} lineWidth={lineWidth} />

      {/* Bottom fill */}
      <mesh position={[w / 2, thickness / 2, d / 2]}>
        <boxGeometry args={[w, thickness, d]} />
        <meshBasicMaterial color={color || '#666'} transparent opacity={selected ? 0.2 : 0.1} />
      </mesh>

      {/* Cross rungs for ladder type */}
      {type === 'cable-ladder' && Array.from({ length: Math.floor(d / 0.3) }, (_, i) => (
        <Line
          key={i}
          points={[[0, thickness, i * 0.3 + 0.15], [w, thickness, i * 0.3 + 0.15]]}
          color={edgeColor}
          lineWidth={1}
        />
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
          <sphereGeometry args={[0.015, 8, 8]} />
          <meshBasicMaterial color={cp.connectedToId ? '#00ff00' : '#ffaa00'} />
        </mesh>
      ))}

      <Html position={[w / 2, h + 0.1, d / 2]} center>
        <div className={`bg-black/70 text-white px-1 py-0.5 rounded text-[10px] whitespace-nowrap ${selected ? 'ring-1 ring-green-400' : ''}`}>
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

// ============ Checkerboard Floor Grid Component ============

interface CheckerboardFloorProps {
  size: number;
  divisions: number;
}

function CheckerboardFloor({ size, divisions }: CheckerboardFloorProps) {
  const gridSize = size / 1000; // Convert mm to meters
  const cellSize = gridSize / divisions;

  // Create checkerboard pattern with smaller cells
  const cells = useMemo(() => {
    const items: { x: number; z: number; isWhite: boolean }[] = [];
    for (let i = 0; i < divisions; i++) {
      for (let j = 0; j < divisions; j++) {
        const x = (i - divisions / 2 + 0.5) * cellSize;
        const z = (j - divisions / 2 + 0.5) * cellSize;
        const isWhite = (i + j) % 2 === 0;
        items.push({ x, z, isWhite });
      }
    }
    return items;
  }, [divisions, cellSize]);

  return (
    <group position={[0, -0.001, 0]}>
      {cells.map((cell, i) => (
        <mesh key={i} position={[cell.x, 0, cell.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[cellSize, cellSize]} />
          <meshBasicMaterial
            color={cell.isWhite ? '#3a3a3a' : '#2a2a2a'}
            transparent
            opacity={0.8}
          />
        </mesh>
      ))}
      {/* Grid lines */}
      {Array.from({ length: divisions + 1 }, (_, i) => {
        const pos = (i - divisions / 2) * cellSize;
        const isMajor = i % 5 === 0;
        return (
          <group key={`grid-${i}`}>
            <Line
              points={[[-gridSize / 2, 0.001, pos], [gridSize / 2, 0.001, pos]]}
              color={isMajor ? '#555' : '#444'}
              lineWidth={isMajor ? 1 : 0.5}
            />
            <Line
              points={[[pos, 0.001, -gridSize / 2], [pos, 0.001, gridSize / 2]]}
              color={isMajor ? '#555' : '#444'}
              lineWidth={isMajor ? 1 : 0.5}
            />
          </group>
        );
      })}
    </group>
  );
}

// ============ Measurement Tool Component ============

interface MeasurementLineProps {
  start: Vector3D | null;
  end: Vector3D | null;
  currentPoint: Vector3D | null;
  unit: Canvas3DState['measurements']['unit'];
  isComplete: boolean;
}

function MeasurementLine({ start, end, currentPoint, unit, isComplete }: MeasurementLineProps) {
  if (!start) return null;

  const startV = new THREE.Vector3(start.x / 1000, start.y / 1000, start.z / 1000);
  const endPoint = isComplete && end ? end : currentPoint;

  if (!endPoint) {
    // Just show start point
    return (
      <group>
        <mesh position={startV}>
          <sphereGeometry args={[0.025, 12, 12]} />
          <meshBasicMaterial color="#ffff00" />
        </mesh>
        <Html position={startV} center>
          <div className="bg-yellow-500 text-black px-2 py-1 rounded text-[10px] font-bold whitespace-nowrap -translate-y-6">
            Start
          </div>
        </Html>
      </group>
    );
  }

  const endV = new THREE.Vector3(endPoint.x / 1000, endPoint.y / 1000, endPoint.z / 1000);
  const length = distance3D(start, endPoint);
  const midPoint = startV.clone().add(endV).multiplyScalar(0.5);

  // Calculate X, Y, Z distances
  const dx = Math.abs(endPoint.x - start.x);
  const dy = Math.abs(endPoint.y - start.y);
  const dz = Math.abs(endPoint.z - start.z);

  return (
    <group>
      {/* Main measurement line */}
      <Line
        points={[startV, endV]}
        color="#ffff00"
        lineWidth={2}
        dashed
        dashSize={0.05}
        gapSize={0.02}
      />

      {/* Helper lines for X, Y, Z components */}
      <Line
        points={[startV, new THREE.Vector3(endV.x, startV.y, startV.z)]}
        color="#ff4444"
        lineWidth={1}
        dashed
        dashSize={0.03}
        gapSize={0.02}
      />
      <Line
        points={[new THREE.Vector3(endV.x, startV.y, startV.z), new THREE.Vector3(endV.x, startV.y, endV.z)]}
        color="#4444ff"
        lineWidth={1}
        dashed
        dashSize={0.03}
        gapSize={0.02}
      />
      <Line
        points={[new THREE.Vector3(endV.x, startV.y, endV.z), endV]}
        color="#44ff44"
        lineWidth={1}
        dashed
        dashSize={0.03}
        gapSize={0.02}
      />

      {/* Start point */}
      <mesh position={startV}>
        <sphereGeometry args={[0.025, 12, 12]} />
        <meshBasicMaterial color="#ffff00" />
      </mesh>

      {/* End point */}
      <mesh position={endV}>
        <sphereGeometry args={[0.025, 12, 12]} />
        <meshBasicMaterial color={isComplete ? '#ffff00' : '#ffaa00'} />
      </mesh>

      {/* Distance label */}
      <Html position={midPoint} center>
        <div className="bg-yellow-500 text-black px-3 py-2 rounded text-sm font-bold whitespace-nowrap shadow-lg">
          <div className="text-lg">{formatMeasurement(length, unit)}</div>
          <div className="text-[10px] opacity-75 flex gap-2 mt-1">
            <span className="text-red-700">X: {formatMeasurement(dx, unit)}</span>
            <span className="text-green-700">Y: {formatMeasurement(dy, unit)}</span>
            <span className="text-blue-700">Z: {formatMeasurement(dz, unit)}</span>
          </div>
        </div>
      </Html>
    </group>
  );
}

// ============ Object Dimensions Display ============

interface ObjectDimensionsProps {
  object: Object3D;
  unit: Canvas3DState['measurements']['unit'];
}

function ObjectDimensions({ object, unit }: ObjectDimensionsProps) {
  const { dimensions, position } = object;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;
  const px = position.x / 1000;
  const py = position.y / 1000;
  const pz = position.z / 1000;

  return (
    <group position={[px, py, pz]}>
      {/* Width dimension (X) */}
      <group position={[w / 2, -0.1, 0]}>
        <Line points={[[0, 0, 0], [0, 0, -0.1]]} color="#ff4444" lineWidth={1} />
        <Line points={[[-w / 2, 0, -0.1], [w / 2, 0, -0.1]]} color="#ff4444" lineWidth={1} />
        <Line points={[[-w / 2, 0, -0.05], [-w / 2, 0, -0.15]]} color="#ff4444" lineWidth={1} />
        <Line points={[[w / 2, 0, -0.05], [w / 2, 0, -0.15]]} color="#ff4444" lineWidth={1} />
        <Html position={[0, 0, -0.15]} center>
          <div className="text-[9px] text-red-400 bg-black/60 px-1 rounded">
            W: {formatMeasurement(dimensions.width, unit)}
          </div>
        </Html>
      </group>

      {/* Height dimension (Y) */}
      <group position={[-0.1, h / 2, 0]}>
        <Line points={[[0, -h / 2, 0], [0, h / 2, 0]]} color="#44ff44" lineWidth={1} />
        <Line points={[[-0.05, -h / 2, 0], [0.05, -h / 2, 0]]} color="#44ff44" lineWidth={1} />
        <Line points={[[-0.05, h / 2, 0], [0.05, h / 2, 0]]} color="#44ff44" lineWidth={1} />
        <Html position={[-0.05, 0, 0]} center>
          <div className="text-[9px] text-green-400 bg-black/60 px-1 rounded">
            H: {formatMeasurement(dimensions.height, unit)}
          </div>
        </Html>
      </group>

      {/* Depth dimension (Z) */}
      <group position={[0, -0.1, d / 2]}>
        <Line points={[[0, 0, -d / 2], [0, 0, d / 2]]} color="#4444ff" lineWidth={1} />
        <Line points={[[-0.05, 0, -d / 2], [0.05, 0, -d / 2]]} color="#4444ff" lineWidth={1} />
        <Line points={[[-0.05, 0, d / 2], [0.05, 0, d / 2]]} color="#4444ff" lineWidth={1} />
        <Html position={[0, 0, d / 2 + 0.05]} center>
          <div className="text-[9px] text-blue-400 bg-black/60 px-1 rounded">
            D: {formatMeasurement(dimensions.depth, unit)}
          </div>
        </Html>
      </group>
    </group>
  );
}

// ============ Main Scene Component ============

interface Scene3DProps {
  state: Canvas3DState;
  rackLayout: RackLayoutState;
  projectDevices: Device[];
  onStateChange: (state: Canvas3DState) => void;
  onObjectSelect: (id: string | null) => void;
  onRouteSelect: (id: string | null) => void;
  onObjectMove: (id: string, position: Vector3D) => void;
  measureStart: Vector3D | null;
  measureEnd: Vector3D | null;
  measureCurrentPoint: Vector3D | null;
  measureComplete: boolean;
  onMeasureClick: (point: Vector3D, objectId?: string) => void;
  onMouseMove: (point: Vector3D) => void;
  showDimensions: boolean;
}

function Scene3D({
  state,
  rackLayout,
  projectDevices,
  onStateChange,
  onObjectSelect,
  onRouteSelect,
  onObjectMove,
  measureStart,
  measureEnd,
  measureCurrentPoint,
  measureComplete,
  onMeasureClick,
  onMouseMove,
  showDimensions,
}: Scene3DProps) {
  const { camera, raycaster, gl, scene } = useThree();
  const controlsRef = useRef<any>(null);
  const transformRef = useRef<any>(null);

  // Get selected object for transform controls
  const selectedObject = useMemo(() => {
    if (state.selectedObjectIds.length !== 1) return null;
    return state.objects.find(o => o.id === state.selectedObjectIds[0]) || null;
  }, [state.objects, state.selectedObjectIds]);

  // Handle pointer move for measurement preview
  const handlePointerMove = useCallback((e: ThreeEvent<PointerEvent>) => {
    if (state.activeTool !== 'measure') return;
    const point = e.point;
    let measuredPoint = {
      x: point.x * 1000,
      y: point.y * 1000,
      z: point.z * 1000,
    };
    if (state.grid.snapEnabled) {
      measuredPoint = snapVector3D(measuredPoint, state.grid.snapSize);
    }
    onMouseMove(measuredPoint);
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMouseMove]);

  // Handle click on ground plane for measurements
  const handleGroundClick = useCallback((e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const point = e.point;
    let clickPoint = {
      x: point.x * 1000,
      y: point.y * 1000,
      z: point.z * 1000,
    };
    if (state.grid.snapEnabled) {
      clickPoint = snapVector3D(clickPoint, state.grid.snapSize);
    }

    if (state.activeTool === 'measure') {
      onMeasureClick(clickPoint);
    } else if (state.activeTool === 'select') {
      onObjectSelect(null); // Deselect on ground click
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMeasureClick, onObjectSelect]);

  // Handle object click for measurement or selection
  const handleObjectClick = useCallback((e: ThreeEvent<MouseEvent>, objectId: string) => {
    e.stopPropagation();
    const point = e.point;

    if (state.activeTool === 'measure') {
      // Snap to object vertex
      const obj = state.objects.find(o => o.id === objectId);
      if (obj) {
        // Get nearest vertex/corner of the object
        const corners = getObjectCorners(obj);
        const clickPos = { x: point.x * 1000, y: point.y * 1000, z: point.z * 1000 };
        let nearestCorner = corners[0];
        let minDist = distance3D(clickPos, nearestCorner);
        for (const corner of corners) {
          const dist = distance3D(clickPos, corner);
          if (dist < minDist) {
            minDist = dist;
            nearestCorner = corner;
          }
        }
        onMeasureClick(nearestCorner, objectId);
      }
    } else if (state.activeTool === 'select' || state.activeTool === 'move' || state.activeTool === 'assign-rack') {
      onObjectSelect(objectId);
    }
  }, [state.activeTool, state.objects, onMeasureClick, onObjectSelect]);

  // Handle transform controls change
  const handleTransformChange = useCallback(() => {
    if (!transformRef.current || !selectedObject) return;
    const obj = transformRef.current.object;
    if (obj) {
      const newPos: Vector3D = {
        x: obj.position.x * 1000,
        y: obj.position.y * 1000,
        z: obj.position.z * 1000,
      };
      // Snap if enabled
      if (state.grid.snapEnabled) {
        const snapped = snapVector3D(newPos, state.grid.snapSize);
        onObjectMove(selectedObject.id, snapped);
      } else {
        onObjectMove(selectedObject.id, newPos);
      }
    }
  }, [selectedObject, state.grid.snapEnabled, state.grid.snapSize, onObjectMove]);

  // Find linked rack for each rack mesh
  const getLinkedRack = useCallback((mesh: RackMesh): Rack | undefined => {
    if (!mesh.linkedRackId) return undefined;
    return rackLayout.racks.find(r => r.id === mesh.linkedRackId);
  }, [rackLayout.racks]);

  // Disable orbit controls when using transform controls
  useEffect(() => {
    if (controlsRef.current && transformRef.current) {
      const controls = controlsRef.current;
      const transform = transformRef.current;
      const onDragStart = () => { controls.enabled = false; };
      const onDragEnd = () => { controls.enabled = true; };
      transform.addEventListener('dragging-changed', (e: any) => {
        controls.enabled = !e.value;
      });
      return () => {
        transform.removeEventListener('dragging-changed', onDragStart);
      };
    }
  }, []);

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

      {/* Controls - improved with mouse button configuration */}
      <OrbitControls
        ref={controlsRef}
        target={[
          state.camera.target.x / 1000,
          state.camera.target.y / 1000,
          state.camera.target.z / 1000,
        ]}
        enablePan={true}
        enableRotate={state.activeTool !== 'pan'}
        enableZoom={true}
        mouseButtons={{
          LEFT: state.activeTool === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.PAN,
        }}
        maxPolarAngle={Math.PI * 0.95}
        minPolarAngle={0.05}
        panSpeed={1.5}
        rotateSpeed={0.8}
        zoomSpeed={1.2}
      />

      {/* Lighting */}
      <ambientLight intensity={0.6} />
      <directionalLight position={[10, 15, 5]} intensity={0.7} />
      <directionalLight position={[-5, 10, -5]} intensity={0.3} />
      <hemisphereLight args={['#666', '#222', 0.3]} />

      {/* Checkerboard Floor Grid */}
      {state.grid.visible && (
        <CheckerboardFloor size={state.grid.size} divisions={50} />
      )}

      {/* Ground plane for raycasting */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        onClick={handleGroundClick}
        onPointerMove={handlePointerMove}
      >
        <planeGeometry args={[100, 100]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Transform Controls for Move Tool */}
      {selectedObject && (state.activeTool === 'move' || state.activeTool === 'select') && (
        <TransformControls
          ref={transformRef}
          mode="translate"
          position={[
            selectedObject.position.x / 1000,
            selectedObject.position.y / 1000,
            selectedObject.position.z / 1000,
          ]}
          size={0.8}
          onObjectChange={handleTransformChange}
          translationSnap={state.grid.snapEnabled ? state.grid.snapSize / 1000 : undefined}
        />
      )}

      {/* Render objects */}
      {state.objects.map(obj => {
        if (obj.visible === false) return null;

        const isSelected = state.selectedObjectIds.includes(obj.id);
        const handleClick = (e: ThreeEvent<MouseEvent>) => handleObjectClick(e, obj.id);

        switch (obj.type) {
          case 'room':
            return (
              <group key={obj.id} onClick={handleClick}>
                <RoomMeshComponent
                  mesh={obj as RoomMesh}
                  selected={isSelected}
                  onClick={() => {}}
                />
              </group>
            );
          case 'rack':
            return (
              <group key={obj.id} onClick={handleClick}>
                <RackMeshComponent
                  mesh={obj as RackMesh}
                  selected={isSelected}
                  onClick={() => {}}
                  linkedRack={getLinkedRack(obj as RackMesh)}
                  projectDevices={projectDevices}
                />
              </group>
            );
          case 'ob-truck':
            return (
              <group key={obj.id} onClick={handleClick}>
                <OBTruckMeshComponent
                  mesh={obj as OBTruckMesh}
                  selected={isSelected}
                  onClick={() => {}}
                />
              </group>
            );
          case 'cable-tray':
          case 'cable-ladder':
          case 'conduit':
            return (
              <group key={obj.id} onClick={handleClick}>
                <CableTrayMeshComponent
                  mesh={obj as CablePathwayMesh}
                  selected={isSelected}
                  onClick={() => {}}
                />
              </group>
            );
          default:
            return null;
        }
      })}

      {/* Show dimensions for selected object when ruler is active */}
      {showDimensions && selectedObject && (
        <ObjectDimensions
          object={selectedObject}
          unit={state.measurements.unit}
        />
      )}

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

      {/* Measurement line with live preview */}
      <MeasurementLine
        start={measureStart}
        end={measureEnd}
        currentPoint={measureCurrentPoint}
        unit={state.measurements.unit}
        isComplete={measureComplete}
      />

      {/* Gizmo helper */}
      <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
        <GizmoViewport axisColors={['#ff0000', '#00ff00', '#0000ff']} labelColor="white" />
      </GizmoHelper>
    </>
  );
}

// Helper function to get object corner vertices for snapping
function getObjectCorners(obj: Object3D): Vector3D[] {
  const { position, dimensions } = obj;
  const corners: Vector3D[] = [];
  const offsets = [
    [0, 0, 0], [dimensions.width, 0, 0],
    [0, dimensions.height, 0], [dimensions.width, dimensions.height, 0],
    [0, 0, dimensions.depth], [dimensions.width, 0, dimensions.depth],
    [0, dimensions.height, dimensions.depth], [dimensions.width, dimensions.height, dimensions.depth],
  ];
  for (const [dx, dy, dz] of offsets) {
    corners.push({
      x: position.x + dx,
      y: position.y + dy,
      z: position.z + dz,
    });
  }
  return corners;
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
  const [measureCurrentPoint, setMeasureCurrentPoint] = useState<Vector3D | null>(null);
  const [measureComplete, setMeasureComplete] = useState(false);

  // Handle object selection - now works for all applicable tools
  const handleObjectSelect = useCallback((id: string | null) => {
    const selectableTools = ['select', 'move', 'assign-rack', 'measure'];
    if (!selectableTools.includes(state.activeTool)) return;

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

  // Handle object move via transform controls
  const handleObjectMove = useCallback((id: string, newPosition: Vector3D) => {
    const updatedObjects = state.objects.map(obj => {
      if (obj.id === id) {
        return { ...obj, position: newPosition };
      }
      return obj;
    });
    onStateChange({
      ...state,
      objects: updatedObjects,
    });
  }, [state, onStateChange]);

  // Handle measurement click with continuous measurement support
  const handleMeasureClick = useCallback((point: Vector3D, objectId?: string) => {
    if (state.activeTool !== 'measure') return;

    // If we have a completed measurement, start a new one
    if (measureComplete) {
      setMeasureStart(point);
      setMeasureEnd(null);
      setMeasureComplete(false);
      return;
    }

    if (!measureStart) {
      setMeasureStart(point);
      setMeasureEnd(null);
      setMeasureComplete(false);
    } else {
      setMeasureEnd(point);
      setMeasureComplete(true);
    }
  }, [state.activeTool, measureStart, measureComplete]);

  // Handle mouse move for live measurement preview
  const handleMouseMove = useCallback((point: Vector3D) => {
    if (state.activeTool === 'measure' && measureStart && !measureComplete) {
      setMeasureCurrentPoint(point);
    }
  }, [state.activeTool, measureStart, measureComplete]);

  // Clear measurement when tool changes
  useEffect(() => {
    if (state.activeTool !== 'measure') {
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasureCurrentPoint(null);
      setMeasureComplete(false);
    }
  }, [state.activeTool]);

  // Handle canvas click to deselect
  const handleCanvasClick = useCallback(() => {
    if (state.activeTool === 'measure') return; // Don't deselect during measurement
    if (state.selectedObjectIds.length || state.selectedRouteIds.length) {
      onStateChange({
        ...state,
        selectedObjectIds: [],
        selectedRouteIds: [],
      });
    }
  }, [state, onStateChange]);

  // Show dimensions when ruler is selected and an object is selected
  const showDimensions = state.activeTool === 'measure' && state.selectedObjectIds.length === 1;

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
          projectDevices={projectDevices}
          onStateChange={onStateChange}
          onObjectSelect={handleObjectSelect}
          onRouteSelect={handleRouteSelect}
          onObjectMove={handleObjectMove}
          measureStart={measureStart}
          measureEnd={measureEnd}
          measureCurrentPoint={measureCurrentPoint}
          measureComplete={measureComplete}
          onMeasureClick={handleMeasureClick}
          onMouseMove={handleMouseMove}
          showDimensions={showDimensions}
        />
      </Canvas>
    </div>
  );
}

export default ThreeCanvas;
