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
  MineMesh,
  MineSurface,
  MinePlacement,
  MovementAxis,
  Vector3D,
  Tool3DType,
  ViewMode,
  CAMERA_PRESETS,
  createEmpty3DCanvas,
  generate3DId,
  createRoomMesh,
  createOBTruckMesh,
  createRackMesh,
  createMineMesh,
  calculateCableLength,
  formatMeasurement,
  parseDimension,
  snapVector3D,
  distance3D,
  RACK_CONSTANTS,
  generateCableLengthReport,
  constrainToContainer,
  isPointInsideContainer,
  snapToContainerSurface,
  findNearestSurface,
  SurfaceSnapResult,
  GridCellId,
  gridCellIdToString,
  parseGridCellId,
  createMineFromGridCells,
  SurfaceGridConfig,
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
  const { dimensions, position, rotation, wallThickness, color, opacity } = mesh;
  const w = dimensions.width / 1000;  // Convert mm to meters for Three.js
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  const edgeColor = selected ? '#00ff00' : (color || '#666666');

  // Simple wireframe box - just 12 edges like a 3D sketch
  const corners = useMemo(() => ({
    // Bottom corners
    b1: [0, 0, 0] as [number, number, number],
    b2: [w, 0, 0] as [number, number, number],
    b3: [w, 0, d] as [number, number, number],
    b4: [0, 0, d] as [number, number, number],
    // Top corners
    t1: [0, h, 0] as [number, number, number],
    t2: [w, h, 0] as [number, number, number],
    t3: [w, h, d] as [number, number, number],
    t4: [0, h, d] as [number, number, number],
  }), [w, h, d]);

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      rotation={[
        THREE.MathUtils.degToRad(rotation.x),
        THREE.MathUtils.degToRad(rotation.y),
        THREE.MathUtils.degToRad(rotation.z),
      ]}
    >
      {/* Invisible clickable bounding box for easier selection */}
      <mesh position={[w / 2, h / 2, d / 2]}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Simple wireframe - 12 edges of a box */}
      {/* Bottom edges */}
      <Line points={[corners.b1, corners.b2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b2, corners.b3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b3, corners.b4]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b4, corners.b1]} color={edgeColor} lineWidth={selected ? 3 : 2} />

      {/* Top edges */}
      <Line points={[corners.t1, corners.t2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.t2, corners.t3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.t3, corners.t4]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.t4, corners.t1]} color={edgeColor} lineWidth={selected ? 3 : 2} />

      {/* Vertical edges */}
      <Line points={[corners.b1, corners.t1]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b2, corners.t2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b3, corners.t3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[corners.b4, corners.t4]} color={edgeColor} lineWidth={selected ? 3 : 2} />

      {/* Label */}
      <Html position={[w / 2, h + 0.15, d / 2]} center>
        <div className={`bg-black/80 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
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
  const { dimensions, position, rotation, uHeight, color } = mesh;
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
      // Use slot.height for device U size (RackSlotDevice uses 'height' not 'uHeight')
      return { ...slot, deviceUHeight: slot.height || 1, device };
    }).filter(d => d.device);
  }, [linkedRack, projectDevices]);

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      rotation={[
        THREE.MathUtils.degToRad(rotation.x),
        THREE.MathUtils.degToRad(rotation.y),
        THREE.MathUtils.degToRad(rotation.z),
      ]}
    >
      {/* Invisible clickable bounding box for easier selection */}
      <mesh position={[w / 2, h / 2, d / 2]}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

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
      {rackDevices.map(({ uStart, deviceUHeight, device, face }) => {
        if (!device) return null;
        const deviceH = (deviceUHeight * RACK_CONSTANTS.U_HEIGHT) / 1000;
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
  const { dimensions, position, rotation, bodyLength, cabinLength, wheelwellHeight, color } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const bodyL = bodyLength / 1000;
  const cabinL = cabinLength / 1000;
  const wheelH = wheelwellHeight / 1000;

  const edgeColor = selected ? '#00ff00' : (color || '#4488aa');

  // Simple wireframe - main body box at wheel height
  const bodyCorners = useMemo(() => ({
    // Bottom corners (at wheel height)
    b1: [0, wheelH, 0] as [number, number, number],
    b2: [w, wheelH, 0] as [number, number, number],
    b3: [w, wheelH, bodyL] as [number, number, number],
    b4: [0, wheelH, bodyL] as [number, number, number],
    // Top corners
    t1: [0, wheelH + h, 0] as [number, number, number],
    t2: [w, wheelH + h, 0] as [number, number, number],
    t3: [w, wheelH + h, bodyL] as [number, number, number],
    t4: [0, wheelH + h, bodyL] as [number, number, number],
  }), [w, h, bodyL, wheelH]);

  // Cabin corners (smaller box attached to rear)
  const cabinH = h * 0.7;
  const cabinY = wheelH * 0.8;
  const cabinCorners = useMemo(() => ({
    b1: [0, cabinY, bodyL] as [number, number, number],
    b2: [w, cabinY, bodyL] as [number, number, number],
    b3: [w, cabinY, bodyL + cabinL] as [number, number, number],
    b4: [0, cabinY, bodyL + cabinL] as [number, number, number],
    t1: [0, cabinY + cabinH, bodyL] as [number, number, number],
    t2: [w, cabinY + cabinH, bodyL] as [number, number, number],
    t3: [w, cabinY + cabinH, bodyL + cabinL] as [number, number, number],
    t4: [0, cabinY + cabinH, bodyL + cabinL] as [number, number, number],
  }), [w, cabinH, cabinY, bodyL, cabinL]);

  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      rotation={[
        THREE.MathUtils.degToRad(rotation.x),
        THREE.MathUtils.degToRad(rotation.y),
        THREE.MathUtils.degToRad(rotation.z),
      ]}
    >
      {/* Invisible clickable bounding box for easier selection */}
      <mesh position={[w / 2, wheelH + h / 2, (bodyL + cabinL) / 2]}>
        <boxGeometry args={[w, h + wheelH, bodyL + cabinL]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Main body wireframe - 12 edges */}
      {/* Bottom edges */}
      <Line points={[bodyCorners.b1, bodyCorners.b2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b2, bodyCorners.b3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b3, bodyCorners.b4]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b4, bodyCorners.b1]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      {/* Top edges */}
      <Line points={[bodyCorners.t1, bodyCorners.t2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.t2, bodyCorners.t3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.t3, bodyCorners.t4]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.t4, bodyCorners.t1]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      {/* Vertical edges */}
      <Line points={[bodyCorners.b1, bodyCorners.t1]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b2, bodyCorners.t2]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b3, bodyCorners.t3]} color={edgeColor} lineWidth={selected ? 3 : 2} />
      <Line points={[bodyCorners.b4, bodyCorners.t4]} color={edgeColor} lineWidth={selected ? 3 : 2} />

      {/* Cabin wireframe - 12 edges */}
      {/* Bottom edges */}
      <Line points={[cabinCorners.b1, cabinCorners.b2]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b2, cabinCorners.b3]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b3, cabinCorners.b4]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b4, cabinCorners.b1]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      {/* Top edges */}
      <Line points={[cabinCorners.t1, cabinCorners.t2]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.t2, cabinCorners.t3]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.t3, cabinCorners.t4]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.t4, cabinCorners.t1]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      {/* Vertical edges */}
      <Line points={[cabinCorners.b1, cabinCorners.t1]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b2, cabinCorners.t2]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b3, cabinCorners.t3]} color={edgeColor} lineWidth={selected ? 2 : 1} />
      <Line points={[cabinCorners.b4, cabinCorners.t4]} color={edgeColor} lineWidth={selected ? 2 : 1} />

      {/* Simple wheel circles */}
      {[[w * 0.15, 0.3], [w * 0.85, 0.3], [w * 0.15, bodyL - 0.3], [w * 0.85, bodyL - 0.3]].map(([x, z], i) => (
        <Line
          key={i}
          points={Array.from({ length: 17 }, (_, j) => {
            const angle = (j / 16) * Math.PI * 2;
            return [x + Math.cos(angle) * 0.12, 0.15 + Math.sin(angle) * 0.12, z] as [number, number, number];
          })}
          color="#666"
          lineWidth={1}
        />
      ))}

      {/* Label */}
      <Html position={[w / 2, wheelH + h + 0.15, bodyL / 2]} center>
        <div className={`bg-black/80 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
          {mesh.name}
        </div>
      </Html>
    </group>
  );
}

// ============ Mine (Cable Rectangle) Component ============

interface MineMeshComponentProps {
  mesh: MineMesh;
  selected: boolean;
  onClick: () => void;
  containers?: Object3D[];
}

function MineMeshComponent({ mesh, selected, onClick, containers }: MineMeshComponentProps) {
  const { dimensions, position, rotation, color, opacity, mineName, surface, placement } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  const edgeColor = selected ? '#00ff00' : (color || '#ff8800');
  const lineWidth = selected ? 3 : 2;

  // Create geometry for edge rendering
  const boxGeom = useMemo(() => new THREE.BoxGeometry(w, h, d), [w, h, d]);

  // Surface-specific colors
  const surfaceColor = surface === 'floor' ? '#ffaa00' : surface === 'roof' ? '#00aaff' : '#ff6600';

  // Check if we should render individual grid cells (for non-rectangular selections)
  const container = containers?.find(c => c.id === mesh.containerId);
  const hasGridCells = mesh.gridCells && mesh.gridCells.length > 0 && container && mesh.cellSize;

  // Calculate cell meshes for grid-based rendering
  const cellMeshes = useMemo(() => {
    if (!hasGridCells || !container || !mesh.cellSize || !mesh.gridCells) return null;

    const cellSizeM = mesh.cellSize / 1000;
    const containerPos = container.position;
    const containerDims = container.dimensions;
    const wallThickness = (container as OBTruckMesh).wallThickness ||
                          (container as RoomMesh).wallThickness || 100;
    const wallThicknessM = wallThickness / 1000;
    const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;
    const bodyLength = (container as OBTruckMesh).bodyLength || containerDims.depth;
    const interiorHeight = containerDims.height - wallThickness;

    // Base positions (interior corner)
    const baseX = containerPos.x / 1000 + wallThicknessM;
    const baseY = containerPos.y / 1000 + wheelwellHeight / 1000;
    const baseZ = containerPos.z / 1000 + wallThicknessM;

    const meshes: JSX.Element[] = [];

    for (const cellId of mesh.gridCells) {
      const parts = cellId.split(':');
      const cellSurface = parts[1];
      const wallSide = cellSurface === 'wall' ? parts[2] : null;
      const row = parseInt(parts[parts.length - 2]);
      const col = parseInt(parts[parts.length - 1]);

      let cellPosition: [number, number, number];
      let cellRotation: [number, number, number];

      switch (cellSurface) {
        case 'floor':
          cellPosition = [baseX + col * cellSizeM + cellSizeM / 2, baseY + 0.004, baseZ + row * cellSizeM + cellSizeM / 2];
          cellRotation = [-Math.PI / 2, 0, 0];
          break;
        case 'roof':
          cellPosition = [baseX + col * cellSizeM + cellSizeM / 2, baseY + interiorHeight / 1000 - 0.004, baseZ + row * cellSizeM + cellSizeM / 2];
          cellRotation = [-Math.PI / 2, 0, 0];
          break;
        case 'wall':
          switch (wallSide) {
            case 'north':
              cellPosition = [baseX + col * cellSizeM + cellSizeM / 2, baseY + row * cellSizeM + cellSizeM / 2, containerPos.z / 1000 + wallThicknessM + 0.004];
              cellRotation = [0, 0, 0];
              break;
            case 'south':
              cellPosition = [baseX + col * cellSizeM + cellSizeM / 2, baseY + row * cellSizeM + cellSizeM / 2, containerPos.z / 1000 + bodyLength / 1000 - wallThicknessM - 0.004];
              cellRotation = [0, 0, 0];
              break;
            case 'west':
              cellPosition = [containerPos.x / 1000 + wallThicknessM + 0.004, baseY + row * cellSizeM + cellSizeM / 2, baseZ + col * cellSizeM + cellSizeM / 2];
              cellRotation = [0, Math.PI / 2, 0];
              break;
            case 'east':
              cellPosition = [containerPos.x / 1000 + containerDims.width / 1000 - wallThicknessM - 0.004, baseY + row * cellSizeM + cellSizeM / 2, baseZ + col * cellSizeM + cellSizeM / 2];
              cellRotation = [0, Math.PI / 2, 0];
              break;
            default:
              continue;
          }
          break;
        default:
          continue;
      }

      meshes.push(
        <mesh key={`cell-${cellId}`} position={cellPosition} rotation={cellRotation}>
          <planeGeometry args={[cellSizeM * 0.95, cellSizeM * 0.95]} />
          <meshBasicMaterial
            color={color || surfaceColor}
            transparent
            opacity={selected ? 0.5 : 0.3}
            side={THREE.DoubleSide}
          />
        </mesh>
      );
    }

    return meshes;
  }, [hasGridCells, container, mesh.cellSize, mesh.gridCells, color, surfaceColor, selected]);

  // Calculate label position for grid cell rendering
  const labelPosition = useMemo((): [number, number, number] => {
    if (!hasGridCells || !container || !mesh.cellSize || !mesh.gridCells) {
      return [w / 2, h + 0.1, d / 2];
    }

    // Find the center of all cells for label positioning
    const cellSizeM = mesh.cellSize / 1000;
    const containerPos = container.position;
    const containerDims = container.dimensions;
    const wallThickness = (container as OBTruckMesh).wallThickness ||
                          (container as RoomMesh).wallThickness || 100;
    const wallThicknessM = wallThickness / 1000;
    const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;
    const bodyLength = (container as OBTruckMesh).bodyLength || containerDims.depth;
    const interiorHeight = containerDims.height - wallThickness;

    const baseX = containerPos.x / 1000 + wallThicknessM;
    const baseY = containerPos.y / 1000 + wheelwellHeight / 1000;
    const baseZ = containerPos.z / 1000 + wallThicknessM;

    // Calculate bounding box center of all cells
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (const cellId of mesh.gridCells) {
      const parts = cellId.split(':');
      const cellSurface = parts[1];
      const wallSide = cellSurface === 'wall' ? parts[2] : null;
      const row = parseInt(parts[parts.length - 2]);
      const col = parseInt(parts[parts.length - 1]);

      let x: number, y: number, z: number;

      switch (cellSurface) {
        case 'floor':
          x = baseX + col * cellSizeM + cellSizeM / 2;
          y = baseY;
          z = baseZ + row * cellSizeM + cellSizeM / 2;
          break;
        case 'roof':
          x = baseX + col * cellSizeM + cellSizeM / 2;
          y = baseY + interiorHeight / 1000;
          z = baseZ + row * cellSizeM + cellSizeM / 2;
          break;
        case 'wall':
          switch (wallSide) {
            case 'north':
              x = baseX + col * cellSizeM + cellSizeM / 2;
              y = baseY + row * cellSizeM + cellSizeM / 2;
              z = containerPos.z / 1000 + wallThicknessM;
              break;
            case 'south':
              x = baseX + col * cellSizeM + cellSizeM / 2;
              y = baseY + row * cellSizeM + cellSizeM / 2;
              z = containerPos.z / 1000 + bodyLength / 1000 - wallThicknessM;
              break;
            case 'west':
              x = containerPos.x / 1000 + wallThicknessM;
              y = baseY + row * cellSizeM + cellSizeM / 2;
              z = baseZ + col * cellSizeM + cellSizeM / 2;
              break;
            case 'east':
              x = containerPos.x / 1000 + containerDims.width / 1000 - wallThicknessM;
              y = baseY + row * cellSizeM + cellSizeM / 2;
              z = baseZ + col * cellSizeM + cellSizeM / 2;
              break;
            default:
              continue;
          }
          break;
        default:
          continue;
      }

      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }

    return [(minX + maxX) / 2, maxY + 0.15, (minZ + maxZ) / 2];
  }, [hasGridCells, container, mesh.cellSize, mesh.gridCells, w, h, d]);

  // Render grid cells if available, otherwise render bounding box
  if (cellMeshes && cellMeshes.length > 0) {
    return (
      <group>
        {/* Individual cell meshes */}
        {cellMeshes}

        {/* Label */}
        <Html position={labelPosition} center>
          <div className={`bg-orange-600/90 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
            <div className="font-bold">{mineName}</div>
            <div className="text-[9px] opacity-80">
              {surface} • {placement}
              {mesh.assignedDevices.length > 0 && ` • ${mesh.assignedDevices.length} devices`}
            </div>
          </div>
        </Html>
      </group>
    );
  }

  // Fallback: render as bounding box (for mines not created from grid cells)
  return (
    <group
      position={[position.x / 1000, position.y / 1000, position.z / 1000]}
      rotation={[
        THREE.MathUtils.degToRad(rotation.x),
        THREE.MathUtils.degToRad(rotation.y),
        THREE.MathUtils.degToRad(rotation.z),
      ]}
    >
      {/* Invisible clickable bounding box */}
      <mesh position={[w / 2, h / 2, d / 2]}>
        <boxGeometry args={[Math.max(w, 0.05), Math.max(h, 0.05), Math.max(d, 0.05)]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Main rectangle */}
      <group position={[w / 2, h / 2, d / 2]}>
        <mesh>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial
            color={color || surfaceColor}
            transparent
            opacity={selected ? 0.5 : 0.3}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[boxGeom]} />
          <lineBasicMaterial color={edgeColor} linewidth={lineWidth} />
        </lineSegments>
      </group>

      {/* Label */}
      <Html position={[w / 2, h + 0.1, d / 2]} center>
        <div className={`bg-orange-600/90 text-white px-2 py-1 rounded text-xs whitespace-nowrap ${selected ? 'ring-2 ring-green-400' : ''}`}>
          <div className="font-bold">{mineName}</div>
          <div className="text-[9px] opacity-80">
            {surface} • {placement}
            {mesh.assignedDevices.length > 0 && ` • ${mesh.assignedDevices.length} devices`}
          </div>
        </div>
      </Html>
    </group>
  );
}

// ============ Surface Grid Overlay Component ============
// Optimized version: Uses consolidated geometry instead of individual meshes

interface SurfaceGridOverlayProps {
  container: Object3D;
  cellSize: number;
  selectedCells: Set<string>;
  hoveredCell: string | null;
  onCellClick: (cellId: string, shiftKey: boolean) => void;
  onCellHover: (cellId: string | null) => void;
  onCellDragSelect: (cellId: string) => void;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}

function SurfaceGridOverlay({
  container,
  cellSize,
  selectedCells,
  hoveredCell,
  onCellClick,
  onCellHover,
  onCellDragSelect,
  isDragging,
  onDragStart,
  onDragEnd,
}: SurfaceGridOverlayProps) {
  const { position: containerPos, dimensions: containerDims } = container;
  const wallThickness = (container as OBTruckMesh).wallThickness ||
                        (container as RoomMesh).wallThickness || 100;
  const wheelwellHeight = (container as OBTruckMesh).wheelwellHeight || 0;
  const bodyLength = (container as OBTruckMesh).bodyLength || containerDims.depth;

  // Convert to meters for Three.js
  const cellSizeM = cellSize / 1000;
  const wallThicknessM = wallThickness / 1000;
  const wheelwellHeightM = wheelwellHeight / 1000;

  // Interior dimensions in mm
  const interiorWidth = containerDims.width - 2 * wallThickness;
  const interiorHeight = containerDims.height - 2 * wallThickness;
  const interiorDepth = bodyLength - 2 * wallThickness;

  // Number of cells per dimension
  const floorColCount = Math.floor(interiorWidth / cellSize);
  const floorRowCount = Math.floor(interiorDepth / cellSize);
  const wallColCount = floorColCount;
  const wallRowCount = Math.floor(interiorHeight / cellSize);
  const wallDepthColCount = floorRowCount;

  // Base position in meters
  const baseX = containerPos.x / 1000 + wallThicknessM;
  const baseY = containerPos.y / 1000 + wheelwellHeightM + wallThicknessM;
  const baseZ = containerPos.z / 1000 + wallThicknessM;

  // Create consolidated grid geometry for all surfaces (memoized for performance)
  const gridGeometry = useMemo(() => {
    const positions: number[] = [];

    // Helper to add a grid for a surface
    const addGrid = (
      originX: number, originY: number, originZ: number,
      uDir: [number, number, number], vDir: [number, number, number],
      uCount: number, vCount: number, uSize: number, vSize: number
    ) => {
      // Vertical lines (along v direction)
      for (let u = 0; u <= uCount; u++) {
        const x1 = originX + u * uSize * uDir[0];
        const y1 = originY + u * uSize * uDir[1];
        const z1 = originZ + u * uSize * uDir[2];
        const x2 = x1 + vCount * vSize * vDir[0];
        const y2 = y1 + vCount * vSize * vDir[1];
        const z2 = z1 + vCount * vSize * vDir[2];
        positions.push(x1, y1, z1, x2, y2, z2);
      }
      // Horizontal lines (along u direction)
      for (let v = 0; v <= vCount; v++) {
        const x1 = originX + v * vSize * vDir[0];
        const y1 = originY + v * vSize * vDir[1];
        const z1 = originZ + v * vSize * vDir[2];
        const x2 = x1 + uCount * uSize * uDir[0];
        const y2 = y1 + uCount * uSize * uDir[1];
        const z2 = z1 + uCount * uSize * uDir[2];
        positions.push(x1, y1, z1, x2, y2, z2);
      }
    };

    // Floor grid (XZ plane, Y up)
    addGrid(baseX, baseY + 0.003, baseZ, [1, 0, 0], [0, 0, 1], floorColCount, floorRowCount, cellSizeM, cellSizeM);

    // Roof grid
    const roofY = baseY + interiorHeight / 1000 - 0.003;
    addGrid(baseX, roofY, baseZ, [1, 0, 0], [0, 0, 1], floorColCount, floorRowCount, cellSizeM, cellSizeM);

    // North wall (XY plane at Z min)
    const northZ = containerPos.z / 1000 + wallThicknessM + 0.003;
    addGrid(baseX, baseY, northZ, [1, 0, 0], [0, 1, 0], wallColCount, wallRowCount, cellSizeM, cellSizeM);

    // South wall (XY plane at Z max)
    const southZ = containerPos.z / 1000 + bodyLength / 1000 - wallThicknessM - 0.003;
    addGrid(baseX, baseY, southZ, [1, 0, 0], [0, 1, 0], wallColCount, wallRowCount, cellSizeM, cellSizeM);

    // West wall (YZ plane at X min)
    const westX = containerPos.x / 1000 + wallThicknessM + 0.003;
    addGrid(westX, baseY, baseZ, [0, 1, 0], [0, 0, 1], wallRowCount, wallDepthColCount, cellSizeM, cellSizeM);

    // East wall (YZ plane at X max)
    const eastX = containerPos.x / 1000 + containerDims.width / 1000 - wallThicknessM - 0.003;
    addGrid(eastX, baseY, baseZ, [0, 1, 0], [0, 0, 1], wallRowCount, wallDepthColCount, cellSizeM, cellSizeM);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geometry;
  }, [baseX, baseY, baseZ, cellSizeM, floorColCount, floorRowCount, wallColCount, wallRowCount, wallDepthColCount, interiorHeight, containerPos, containerDims, bodyLength, wallThicknessM]);

  // Helper to compute cell ID from intersection point
  const getCellIdFromPoint = useCallback((point: THREE.Vector3, surface: string): string | null => {
    const localX = point.x - baseX;
    const localY = point.y - baseY;
    const localZ = point.z - baseZ;

    let row: number, col: number;

    switch (surface) {
      case 'floor':
      case 'roof':
        col = Math.floor(localX / cellSizeM);
        row = Math.floor(localZ / cellSizeM);
        if (col >= 0 && col < floorColCount && row >= 0 && row < floorRowCount) {
          return `${container.id}:${surface}:${row}:${col}`;
        }
        break;
      case 'north':
      case 'south':
        col = Math.floor(localX / cellSizeM);
        row = Math.floor(localY / cellSizeM);
        if (col >= 0 && col < wallColCount && row >= 0 && row < wallRowCount) {
          return `${container.id}:wall:${surface}:${row}:${col}`;
        }
        break;
      case 'west':
      case 'east':
        row = Math.floor(localY / cellSizeM);
        col = Math.floor(localZ / cellSizeM);
        if (row >= 0 && row < wallRowCount && col >= 0 && col < wallDepthColCount) {
          return `${container.id}:wall:${surface}:${row}:${col}`;
        }
        break;
    }
    return null;
  }, [baseX, baseY, baseZ, cellSizeM, floorColCount, floorRowCount, wallColCount, wallRowCount, wallDepthColCount, container.id]);

  // Surface dimensions for invisible click planes
  const floorW = floorColCount * cellSizeM;
  const floorD = floorRowCount * cellSizeM;
  const wallW = wallColCount * cellSizeM;
  const wallH = wallRowCount * cellSizeM;
  const wallD = wallDepthColCount * cellSizeM;

  // Render only selected and hovered cells as highlight meshes
  const highlightMeshes: JSX.Element[] = [];

  // Helper to add highlight mesh
  const addHighlight = (cellId: string) => {
    const parts = cellId.split(':');
    const surface = parts[2];
    const row = parseInt(parts[parts.length - 2]);
    const col = parseInt(parts[parts.length - 1]);

    const isSelected = selectedCells.has(cellId);
    const isHovered = hoveredCell === cellId;
    if (!isSelected && !isHovered) return;

    const color = isSelected ? '#ff8800' : '#88ff88';
    const opacity = isSelected ? 0.5 : 0.3;

    let position: [number, number, number];
    let rotation: [number, number, number];

    switch (surface) {
      case 'floor':
        position = [baseX + col * cellSizeM + cellSizeM / 2, baseY + 0.004, baseZ + row * cellSizeM + cellSizeM / 2];
        rotation = [-Math.PI / 2, 0, 0];
        break;
      case 'roof':
        position = [baseX + col * cellSizeM + cellSizeM / 2, baseY + interiorHeight / 1000 - 0.004, baseZ + row * cellSizeM + cellSizeM / 2];
        rotation = [-Math.PI / 2, 0, 0];
        break;
      case 'north':
        position = [baseX + col * cellSizeM + cellSizeM / 2, baseY + row * cellSizeM + cellSizeM / 2, containerPos.z / 1000 + wallThicknessM + 0.004];
        rotation = [0, 0, 0];
        break;
      case 'south':
        position = [baseX + col * cellSizeM + cellSizeM / 2, baseY + row * cellSizeM + cellSizeM / 2, containerPos.z / 1000 + bodyLength / 1000 - wallThicknessM - 0.004];
        rotation = [0, 0, 0];
        break;
      case 'west':
        position = [containerPos.x / 1000 + wallThicknessM + 0.004, baseY + row * cellSizeM + cellSizeM / 2, baseZ + col * cellSizeM + cellSizeM / 2];
        rotation = [0, Math.PI / 2, 0];
        break;
      case 'east':
        position = [containerPos.x / 1000 + containerDims.width / 1000 - wallThicknessM - 0.004, baseY + row * cellSizeM + cellSizeM / 2, baseZ + col * cellSizeM + cellSizeM / 2];
        rotation = [0, Math.PI / 2, 0];
        break;
      default:
        return;
    }

    highlightMeshes.push(
      <mesh key={`highlight-${cellId}`} position={position} rotation={rotation}>
        <planeGeometry args={[cellSizeM * 0.95, cellSizeM * 0.95]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} />
      </mesh>
    );
  };

  // Add highlights for selected and hovered cells
  selectedCells.forEach(cellId => {
    if (cellId.startsWith(container.id)) addHighlight(cellId);
  });
  if (hoveredCell && hoveredCell.startsWith(container.id)) addHighlight(hoveredCell);

  // Handle pointer down - start drag selection if shift is held
  const handlePointerDown = useCallback((e: ThreeEvent<PointerEvent>, surface: string) => {
    if (e.shiftKey && e.button === 0) {
      e.stopPropagation();
      onDragStart();
      const cellId = getCellIdFromPoint(e.point, surface);
      if (cellId) {
        onCellDragSelect(cellId);
      }
    }
  }, [getCellIdFromPoint, onCellDragSelect, onDragStart]);

  // Handle pointer up - end drag selection
  const handlePointerUp = useCallback(() => {
    if (isDragging) {
      onDragEnd();
    }
  }, [isDragging, onDragEnd]);

  // Surface interaction handler - responds to any visible surface
  const handleSurfaceInteraction = useCallback((e: ThreeEvent<PointerEvent | MouseEvent>, surface: string, isClick: boolean) => {
    e.stopPropagation();

    const cellId = getCellIdFromPoint(e.point, surface);
    if (cellId) {
      if (isClick && !isDragging) {
        onCellClick(cellId, e.shiftKey);
      } else if (isDragging) {
        // During drag, add cells to selection
        onCellDragSelect(cellId);
      } else {
        onCellHover(cellId);
      }
    }
  }, [getCellIdFromPoint, onCellClick, onCellHover, onCellDragSelect, isDragging]);

  return (
    <group>
      {/* Consolidated grid lines - single geometry for all surfaces */}
      <lineSegments geometry={gridGeometry}>
        <lineBasicMaterial color="#666666" />
      </lineSegments>

      {/* Invisible click surfaces - only 6 planes instead of thousands of meshes */}
      {/* Floor */}
      <mesh
        position={[baseX + floorW / 2, baseY + 0.002, baseZ + floorD / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(e) => handleSurfaceInteraction(e, 'floor', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'floor', false)}
        onPointerDown={(e) => handlePointerDown(e, 'floor')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[floorW, floorD]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Roof */}
      <mesh
        position={[baseX + floorW / 2, baseY + interiorHeight / 1000 - 0.002, baseZ + floorD / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(e) => handleSurfaceInteraction(e, 'roof', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'roof', false)}
        onPointerDown={(e) => handlePointerDown(e, 'roof')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[floorW, floorD]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* North wall */}
      <mesh
        position={[baseX + wallW / 2, baseY + wallH / 2, containerPos.z / 1000 + wallThicknessM + 0.002]}
        onClick={(e) => handleSurfaceInteraction(e, 'north', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'north', false)}
        onPointerDown={(e) => handlePointerDown(e, 'north')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[wallW, wallH]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* South wall */}
      <mesh
        position={[baseX + wallW / 2, baseY + wallH / 2, containerPos.z / 1000 + bodyLength / 1000 - wallThicknessM - 0.002]}
        onClick={(e) => handleSurfaceInteraction(e, 'south', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'south', false)}
        onPointerDown={(e) => handlePointerDown(e, 'south')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[wallW, wallH]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* West wall */}
      <mesh
        position={[containerPos.x / 1000 + wallThicknessM + 0.002, baseY + wallH / 2, baseZ + wallD / 2]}
        rotation={[0, Math.PI / 2, 0]}
        onClick={(e) => handleSurfaceInteraction(e, 'west', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'west', false)}
        onPointerDown={(e) => handlePointerDown(e, 'west')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[wallD, wallH]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* East wall */}
      <mesh
        position={[containerPos.x / 1000 + containerDims.width / 1000 - wallThicknessM - 0.002, baseY + wallH / 2, baseZ + wallD / 2]}
        rotation={[0, Math.PI / 2, 0]}
        onClick={(e) => handleSurfaceInteraction(e, 'east', true)}
        onPointerMove={(e) => handleSurfaceInteraction(e, 'east', false)}
        onPointerDown={(e) => handlePointerDown(e, 'east')}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => { onCellHover(null); if (isDragging) onDragEnd(); }}
      >
        <planeGeometry args={[wallD, wallH]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Highlight meshes for selected/hovered cells only */}
      {highlightMeshes}
    </group>
  );
}

// ============ Simple Grid Floor Component ============

interface SimpleGridFloorProps {
  size: number;
  divisions: number;
}

function SimpleGridFloor({ size, divisions }: SimpleGridFloorProps) {
  // Use a larger grid size to cover the visible area
  const baseGridSize = size / 1000; // Convert mm to meters
  const gridSize = baseGridSize * 4; // Extend grid 4x in all directions

  // Use efficient THREE.GridHelper - single geometry instead of many Line components
  const gridHelper = useMemo(() => {
    // Fewer divisions for performance (max 40 divisions)
    const effectiveDivisions = Math.min(Math.ceil(divisions * 2), 40);
    const grid = new THREE.GridHelper(gridSize, effectiveDivisions, 0x333333, 0xaaaaaa);
    grid.position.y = 0.001;
    return grid;
  }, [gridSize, divisions]);

  return (
    <group position={[0, -0.001, 0]}>
      {/* Solid white floor - covers entire visible area */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[gridSize, gridSize]} />
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} />
      </mesh>

      {/* Efficient GridHelper - single geometry for all grid lines */}
      <primitive object={gridHelper} />

      {/* Origin axes - just 2 lines for reference */}
      <Line points={[[0, 0.003, -gridSize / 2], [0, 0.003, gridSize / 2]]} color="#cc0000" lineWidth={2} />
      <Line points={[[-gridSize / 2, 0.003, 0], [gridSize / 2, 0.003, 0]]} color="#0000cc" lineWidth={2} />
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

// ============ Mine Placement Preview Component (Single-click to place) ============

// Default mine dimensions (mm)
const DEFAULT_MINE_WIDTH = 400;
const DEFAULT_MINE_HEIGHT = 50;
const DEFAULT_MINE_DEPTH = 400;

interface MinePlacementPreviewProps {
  snapResult: SurfaceSnapResult | null;
  rotationY: number; // Rotation in degrees (0, 90, 180, 270)
  unit: Canvas3DState['measurements']['unit'];
}

function MinePlacementPreview({ snapResult, rotationY, unit }: MinePlacementPreviewProps) {
  if (!snapResult) return null;

  const { position, surface, placement, wallSide } = snapResult;

  // Calculate dimensions based on rotation
  const isRotated = rotationY === 90 || rotationY === 270;
  let width = isRotated ? DEFAULT_MINE_DEPTH : DEFAULT_MINE_WIDTH;
  let height = DEFAULT_MINE_HEIGHT;
  let depth = isRotated ? DEFAULT_MINE_WIDTH : DEFAULT_MINE_DEPTH;

  // For walls, height is vertical, depth is thin
  if (surface === 'wall') {
    width = isRotated ? DEFAULT_MINE_HEIGHT : DEFAULT_MINE_WIDTH;
    height = isRotated ? DEFAULT_MINE_WIDTH : DEFAULT_MINE_HEIGHT;
    depth = 50;
  }

  const w = width / 1000;
  const h = height / 1000;
  const d = depth / 1000;

  // Surface-specific colors
  const color = surface === 'floor' ? '#ffaa00' : surface === 'roof' ? '#00aaff' : '#ff6600';

  // Box geometry for edges
  const boxGeom = useMemo(() => new THREE.BoxGeometry(w, h, d), [w, h, d]);

  return (
    <group>
      {/* Preview rectangle at snapped position */}
      <group
        position={[position.x / 1000 + w / 2, position.y / 1000 + h / 2, position.z / 1000 + d / 2]}
        rotation={[0, THREE.MathUtils.degToRad(rotationY), 0]}
      >
        <mesh>
          <boxGeometry args={[w, h, d]} />
          <meshBasicMaterial color={color} transparent opacity={0.4} />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[boxGeom]} />
          <lineBasicMaterial color={color} linewidth={3} />
        </lineSegments>
      </group>

      {/* Info label */}
      <Html position={[position.x / 1000 + w / 2, position.y / 1000 + h + 0.15, position.z / 1000 + d / 2]} center>
        <div className="bg-orange-600 text-white px-3 py-2 rounded text-xs whitespace-nowrap shadow-lg pointer-events-none">
          <div className="font-bold">{formatMeasurement(width, unit)} x {formatMeasurement(surface === 'wall' ? height : depth, unit)}</div>
          <div className="text-[10px] opacity-80 mt-1">
            {surface}{wallSide ? ` (${wallSide})` : ''} • {placement}
          </div>
          <div className="text-[10px] text-yellow-300 mt-1">
            Click to place • R to rotate
          </div>
        </div>
      </Html>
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
  onObjectMove: (id: string, position: Vector3D) => void;
  onObjectRotate: (id: string, rotation: { x: number; y: number; z: number }) => void;
  measureStart: Vector3D | null;
  measureEnd: Vector3D | null;
  measureCurrentPoint: Vector3D | null;
  measureComplete: boolean;
  onMeasureClick: (point: Vector3D, objectId?: string) => void;
  onMouseMove: (point: Vector3D) => void;
  showDimensions: boolean;
  // Mine placement state (snap-based, single click)
  mineSnapResult: SurfaceSnapResult | null;
  mineRotationY: number;
  onMinePlaceClick: () => void;
  // Movement axis constraint
  movementAxis: MovementAxis;
  // Camera override for view modes
  cameraOverride?: { position: Vector3D; target: Vector3D };
  // Disable controls for quad view sub-panels
  disableControls?: boolean;
  // Cursor style
  cursorStyle: string;
  // Grid cell selection (for surface-grid tool)
  selectedGridCells: Set<string>;
  hoveredGridCell: string | null;
  onGridCellClick: (cellId: string, shiftKey: boolean) => void;
  onGridCellHover: (cellId: string | null) => void;
  onGridCellDragSelect: (cellId: string) => void;
  isGridDragging: boolean;
  onGridDragStart: () => void;
  onGridDragEnd: () => void;
}

function Scene3D({
  state,
  rackLayout,
  projectDevices,
  onStateChange,
  onObjectSelect,
  onObjectMove,
  onObjectRotate,
  measureStart,
  measureEnd,
  measureCurrentPoint,
  measureComplete,
  onMeasureClick,
  onMouseMove,
  showDimensions,
  mineSnapResult,
  mineRotationY,
  onMinePlaceClick,
  movementAxis,
  cameraOverride,
  disableControls = false,
  cursorStyle,
  selectedGridCells,
  hoveredGridCell,
  onGridCellClick,
  onGridCellHover,
  onGridCellDragSelect,
  isGridDragging,
  onGridDragStart,
  onGridDragEnd,
}: Scene3DProps) {
  const { camera, raycaster, gl, scene } = useThree();
  const controlsRef = useRef<any>(null);
  const transformRef = useRef<any>(null);
  const transformTargetRef = useRef<THREE.Mesh>(null);
  const isDraggingRef = useRef(false);
  const lastSelectedIdRef = useRef<string | null>(null);
  const [transformTargetReady, setTransformTargetReady] = useState(false);

  // Use camera override if provided
  const cameraPos = cameraOverride?.position || state.camera.position;
  const cameraTarget = cameraOverride?.target || state.camera.target;

  // Get selected object for transform controls
  const selectedObject = useMemo(() => {
    if (state.selectedObjectIds.length !== 1) return null;
    return state.objects.find(o => o.id === state.selectedObjectIds[0]) || null;
  }, [state.objects, state.selectedObjectIds]);

  // Get containers for mine grid cell rendering
  const containers = useMemo(() =>
    state.objects.filter(o => o.type === 'ob-truck' || o.type === 'room'),
    [state.objects]
  );

  // Check if current tool is mine drawing tool
  const isDrawingMine = state.activeTool === 'draw-mine';

  // Reset transform target ready state when selection changes
  useEffect(() => {
    setTransformTargetReady(false);
  }, [selectedObject?.id]);

  // Sync transform target mesh position/rotation with selected object state
  // Only update when not dragging and when selection or object position changes
  // Also triggers when activeTool changes (to 'move' or 'rotate') so mesh ref becomes available
  useEffect(() => {
    if (!transformTargetRef.current || !selectedObject || isDraggingRef.current) return;

    // Update mesh position from state
    transformTargetRef.current.position.set(
      selectedObject.position.x / 1000,
      selectedObject.position.y / 1000,
      selectedObject.position.z / 1000
    );
    transformTargetRef.current.rotation.set(
      THREE.MathUtils.degToRad(selectedObject.rotation.x),
      THREE.MathUtils.degToRad(selectedObject.rotation.y),
      THREE.MathUtils.degToRad(selectedObject.rotation.z)
    );
    lastSelectedIdRef.current = selectedObject.id;

    // Mark transform target as ready after position is set
    if (!transformTargetReady) {
      setTransformTargetReady(true);
    }
  }, [selectedObject?.id, selectedObject?.position.x, selectedObject?.position.y, selectedObject?.position.z,
      selectedObject?.rotation.x, selectedObject?.rotation.y, selectedObject?.rotation.z, transformTargetReady,
      state.activeTool]); // Added state.activeTool to trigger when switching to move/rotate

  // Handle pointer move for measurement or mine placement preview
  const handlePointerMove = useCallback((e: ThreeEvent<PointerEvent>) => {
    const point = e.point;
    let worldPoint = {
      x: point.x * 1000,
      y: point.y * 1000,
      z: point.z * 1000,
    };
    if (state.grid.snapEnabled) {
      worldPoint = snapVector3D(worldPoint, state.grid.snapSize);
    }

    if (state.activeTool === 'measure') {
      onMouseMove(worldPoint);
    } else if (isDrawingMine) {
      // Always track mouse for mine snap preview
      onMouseMove(worldPoint);
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMouseMove, isDrawingMine]);

  // Handle click on ground plane for measurements or mine placement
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
    } else if (isDrawingMine && mineSnapResult) {
      // Single click to place mine at snapped position
      onMinePlaceClick();
    }
    // Note: We don't deselect on ground click anymore - user must press ESC
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMeasureClick, isDrawingMine, mineSnapResult, onMinePlaceClick]);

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
    } else {
      // Allow selecting any object by clicking on it
      const selectableTools = ['select', 'move', 'rotate', 'assign-rack'];
      if (selectableTools.includes(state.activeTool)) {
        onObjectSelect(objectId);
      }
    }
  }, [state.activeTool, state.objects, onMeasureClick, onObjectSelect]);

  // Determine transform mode based on active tool
  const transformMode = state.activeTool === 'rotate' ? 'rotate' : 'translate';

  // Get axis constraint for transform controls
  const getAxisConstraint = (): [boolean, boolean, boolean] | undefined => {
    if (movementAxis === 'free') return undefined;
    return [
      movementAxis === 'x',
      movementAxis === 'y',
      movementAxis === 'z',
    ];
  };

  // Store selected object ID in a ref to avoid stale closures
  const selectedObjectIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedObjectIdRef.current = selectedObject?.id || null;
  }, [selectedObject?.id]);

  // Handle transform controls change (position or rotation) - called during drag
  const handleTransformChange = useCallback(() => {
    if (!transformTargetRef.current || !selectedObjectIdRef.current) return;
    const obj = transformTargetRef.current;

    if (state.activeTool === 'rotate') {
      // Handle rotation change
      const euler = obj.rotation;
      const newRotation = {
        x: THREE.MathUtils.radToDeg(euler.x),
        y: THREE.MathUtils.radToDeg(euler.y),
        z: THREE.MathUtils.radToDeg(euler.z),
      };
      onObjectRotate(selectedObjectIdRef.current, newRotation);
    } else {
      // Handle position change
      let newPos: Vector3D = {
        x: obj.position.x * 1000,
        y: obj.position.y * 1000,
        z: obj.position.z * 1000,
      };

      // Snap if enabled
      if (state.grid.snapEnabled) {
        newPos = snapVector3D(newPos, state.grid.snapSize);
        // Also update the mesh position to show snapped position visually
        obj.position.set(newPos.x / 1000, newPos.y / 1000, newPos.z / 1000);
      }

      // Check if this object is a mine and should be constrained to a container
      const currentObject = state.objects.find(o => o.id === selectedObjectIdRef.current);
      if (currentObject?.type === 'mine') {
        const mine = currentObject as MineMesh;
        if (mine.containerId) {
          const container = state.objects.find(o => o.id === mine.containerId);
          if (container) {
            newPos = constrainToContainer(newPos, mine.dimensions, container, mine.placement);
            obj.position.set(newPos.x / 1000, newPos.y / 1000, newPos.z / 1000);
          }
        }
      }

      onObjectMove(selectedObjectIdRef.current, newPos);
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, state.objects, onObjectMove, onObjectRotate]);

  // Find linked rack for each rack mesh
  const getLinkedRack = useCallback((mesh: RackMesh): Rack | undefined => {
    if (!mesh.linkedRackId) return undefined;
    return rackLayout.racks.find(r => r.id === mesh.linkedRackId);
  }, [rackLayout.racks]);

  // State to track if transform control is being dragged (for UI purposes)
  const [isDragging, setIsDragging] = useState(false);

  // Disable orbit controls when using transform controls
  useEffect(() => {
    if (!controlsRef.current || !transformRef.current) return;

    const controls = controlsRef.current;
    const transform = transformRef.current;

    const handleDraggingChanged = (event: { value: boolean }) => {
      isDraggingRef.current = event.value;
      setIsDragging(event.value);
      controls.enabled = !event.value;
    };

    transform.addEventListener('dragging-changed', handleDraggingChanged);

    return () => {
      transform.removeEventListener('dragging-changed', handleDraggingChanged);
    };
  }, [selectedObject?.id]); // Re-attach when selected object changes

  // Update cursor style on canvas
  useEffect(() => {
    gl.domElement.style.cursor = cursorStyle;
  }, [gl, cursorStyle]);

  return (
    <>
      {/* Camera */}
      <PerspectiveCamera
        makeDefault
        position={[
          cameraPos.x / 1000,
          cameraPos.y / 1000,
          cameraPos.z / 1000,
        ]}
        fov={state.camera.fov}
        near={state.camera.near / 1000}
        far={state.camera.far / 1000}
      />

      {/* Controls - always active for navigation:
          - Right mouse button: Rotate camera
          - Scroll wheel: Zoom in/out
          - Middle mouse button: Pan camera
          These work globally regardless of the active tool */}
      <OrbitControls
        ref={controlsRef}
        target={[
          cameraTarget.x / 1000,
          cameraTarget.y / 1000,
          cameraTarget.z / 1000,
        ]}
        enablePan={!disableControls}
        enableRotate={!disableControls}
        enableZoom={!disableControls}
        mouseButtons={{
          LEFT: disableControls ? undefined :
                state.activeTool === 'pan' ? THREE.MOUSE.PAN :
                state.activeTool === 'orbit' ? THREE.MOUSE.ROTATE : undefined,
          MIDDLE: disableControls ? undefined : THREE.MOUSE.PAN,
          RIGHT: disableControls ? undefined : THREE.MOUSE.ROTATE,
        }}
        maxPolarAngle={Math.PI * 0.95}
        minPolarAngle={0.05}
        panSpeed={2.0}
        rotateSpeed={1.0}
        zoomSpeed={1.5}
        enableDamping={false}
      />

      {/* Simple lighting - just ambient for flat wireframe look */}
      <ambientLight intensity={1.0} />

      {/* Simple Grid Floor - white background with black lines */}
      {state.grid.visible && (
        <SimpleGridFloor size={state.grid.size} divisions={20} />
      )}

      {/* Ground plane for raycasting (floor/roof drawing) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        onClick={handleGroundClick}
        onPointerMove={handlePointerMove}
      >
        <planeGeometry args={[100, 100]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Invisible raycast planes for mine placement */}
      {isDrawingMine && state.objects
        .filter(obj => obj.type === 'ob-truck' || obj.type === 'room')
        .map(container => {
          const pos = container.position;
          const dim = container.dimensions;
          const wheelH = container.type === 'ob-truck' ? (container as OBTruckMesh).wheelwellHeight : 0;
          const bodyL = container.type === 'ob-truck' ? (container as OBTruckMesh).bodyLength : dim.depth;

          // Calculate positions in meters
          const px = pos.x / 1000;
          const py = (pos.y + wheelH) / 1000;
          const pz = pos.z / 1000;
          const w = dim.width / 1000;
          const h = dim.height / 1000;
          const d = bodyL / 1000;

          return (
            <group key={`surface-planes-${container.id}`}>
              {/* Floor plane - invisible */}
              <mesh
                position={[px + w / 2, py + 0.01, pz + d / 2]}
                rotation={[-Math.PI / 2, 0, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[w, d]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {/* Left wall - invisible */}
              <mesh
                position={[px + 0.01, py + h / 2, pz + d / 2]}
                rotation={[0, Math.PI / 2, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[d, h]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {/* Right wall - invisible */}
              <mesh
                position={[px + w - 0.01, py + h / 2, pz + d / 2]}
                rotation={[0, -Math.PI / 2, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[d, h]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {/* Front wall - invisible */}
              <mesh
                position={[px + w / 2, py + h / 2, pz + 0.01]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[w, h]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {/* Back wall - invisible */}
              <mesh
                position={[px + w / 2, py + h / 2, pz + d - 0.01]}
                rotation={[0, Math.PI, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[w, h]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {/* Roof plane - invisible */}
              <mesh
                position={[px + w / 2, py + h - 0.01, pz + d / 2]}
                rotation={[-Math.PI / 2, 0, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[w, d]} />
                <meshBasicMaterial visible={false} />
              </mesh>
            </group>
          );
        })
      }

      {/* Transform Controls for Move/Rotate Tool */}
      {selectedObject && (state.activeTool === 'move' || state.activeTool === 'rotate') && (
        <>
          {/* Transform target mesh - position controlled via ref, not props */}
          <mesh ref={transformTargetRef}>
            <boxGeometry args={[0.01, 0.01, 0.01]} />
            <meshBasicMaterial visible={false} transparent opacity={0} />
          </mesh>
          {/* Only render TransformControls after the mesh ref is ready */}
          {transformTargetReady && transformTargetRef.current && (
            <TransformControls
              ref={transformRef}
              object={transformTargetRef.current}
              mode={transformMode}
              size={0.8}
              onObjectChange={handleTransformChange}
              translationSnap={state.grid.snapEnabled ? state.grid.snapSize / 1000 : undefined}
              rotationSnap={THREE.MathUtils.degToRad(15)} // Snap to 15 degree increments
              showX={movementAxis === 'free' || movementAxis === 'x'}
              showY={movementAxis === 'free' || movementAxis === 'y'}
              showZ={movementAxis === 'free' || movementAxis === 'z'}
            />
          )}
        </>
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
          case 'mine':
            return (
              <group key={obj.id} onClick={handleClick}>
                <MineMeshComponent
                  mesh={obj as MineMesh}
                  selected={isSelected}
                  onClick={() => {}}
                  containers={containers}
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

      {/* Measurement line with live preview */}
      <MeasurementLine
        start={measureStart}
        end={measureEnd}
        currentPoint={measureCurrentPoint}
        unit={state.measurements.unit}
        isComplete={measureComplete}
      />

      {/* Mine placement preview (snap-based) */}
      {isDrawingMine && (
        <MinePlacementPreview
          snapResult={mineSnapResult}
          rotationY={mineRotationY}
          unit={state.measurements.unit}
        />
      )}

      {/* Surface grid overlay for grid-based mine placement */}
      {state.activeTool === 'surface-grid' && state.surfaceGrid.visible && state.objects
        .filter(obj => obj.type === 'ob-truck' || obj.type === 'room')
        .map(container => (
          <SurfaceGridOverlay
            key={`grid-${container.id}`}
            container={container}
            cellSize={state.surfaceGrid.cellSize}
            selectedCells={selectedGridCells}
            hoveredCell={hoveredGridCell}
            onCellClick={onGridCellClick}
            onCellHover={onGridCellHover}
            onCellDragSelect={onGridCellDragSelect}
            isDragging={isGridDragging}
            onDragStart={onGridDragStart}
            onDragEnd={onGridDragEnd}
          />
        ))
      }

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
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
  onDeleteObjects?: () => void;
  movementAxis?: MovementAxis;
  onMovementAxisChange?: (axis: MovementAxis) => void;
  mineSurface?: MineSurface;
  minePlacement?: MinePlacement;
}

// Maximum number of undo history states
const MAX_UNDO_HISTORY = 50;

export function ThreeCanvas({
  state,
  onStateChange,
  rackLayout,
  projectDevices,
  viewMode = 'perspective',
  onViewModeChange,
  onDeleteObjects,
  movementAxis = 'free',
  onMovementAxisChange,
  mineSurface = 'floor',
  minePlacement = 'inside',
}: ThreeCanvasProps) {
  // Measurement state
  const [measureStart, setMeasureStart] = useState<Vector3D | null>(null);
  const [measureEnd, setMeasureEnd] = useState<Vector3D | null>(null);
  const [measureCurrentPoint, setMeasureCurrentPoint] = useState<Vector3D | null>(null);
  const [measureComplete, setMeasureComplete] = useState(false);

  // Mine placement state (snap-based, single click)
  const [mineSnapResult, setMineSnapResult] = useState<SurfaceSnapResult | null>(null);
  const [mineRotationY, setMineRotationY] = useState(0); // 0, 90, 180, 270

  // Grid cell selection state (for surface-grid tool)
  const [hoveredGridCell, setHoveredGridCell] = useState<string | null>(null);
  const [isGridDragging, setIsGridDragging] = useState(false);

  // Cursor style state
  const [cursorStyle, setCursorStyle] = useState('default');

  // Undo/Redo history
  const [undoHistory, setUndoHistory] = useState<Canvas3DState[]>([]);
  const [redoHistory, setRedoHistory] = useState<Canvas3DState[]>([]);
  const lastStateRef = useRef<string>('');

  // Create a state snapshot for comparison (exclude transient state like selectedSide)
  const createStateSnapshot = useCallback((s: Canvas3DState): string => {
    // Only track meaningful changes (objects, routes, etc.)
    return JSON.stringify({
      objects: s.objects,
      cableRoutes: s.cableRoutes,
    });
  }, []);

  // Push current state to undo history when it changes significantly
  useEffect(() => {
    const currentSnapshot = createStateSnapshot(state);
    if (currentSnapshot !== lastStateRef.current && lastStateRef.current !== '') {
      // State changed - push previous state to undo history
      setUndoHistory(prev => {
        const prevState = JSON.parse(lastStateRef.current);
        const newHistory = [...prev, { ...state, objects: prevState.objects, cableRoutes: prevState.cableRoutes }];
        // Limit history size
        if (newHistory.length > MAX_UNDO_HISTORY) {
          return newHistory.slice(-MAX_UNDO_HISTORY);
        }
        return newHistory;
      });
      // Clear redo history on new action
      setRedoHistory([]);
    }
    lastStateRef.current = currentSnapshot;
  }, [state, createStateSnapshot]);

  // Undo function
  const handleUndo = useCallback(() => {
    if (undoHistory.length === 0) return;

    const previousState = undoHistory[undoHistory.length - 1];
    const newUndoHistory = undoHistory.slice(0, -1);

    // Push current state to redo history
    setRedoHistory(prev => [...prev, state]);
    setUndoHistory(newUndoHistory);

    // Restore previous state while keeping UI state
    onStateChange({
      ...state,
      objects: previousState.objects,
      cableRoutes: previousState.cableRoutes,
      selectedObjectIds: [],
      selectedRouteIds: [],
    });
    lastStateRef.current = createStateSnapshot(previousState);
  }, [undoHistory, state, onStateChange, createStateSnapshot]);

  // Redo function
  const handleRedo = useCallback(() => {
    if (redoHistory.length === 0) return;

    const nextState = redoHistory[redoHistory.length - 1];
    const newRedoHistory = redoHistory.slice(0, -1);

    // Push current state to undo history
    setUndoHistory(prev => [...prev, state]);
    setRedoHistory(newRedoHistory);

    // Restore next state while keeping UI state
    onStateChange({
      ...state,
      objects: nextState.objects,
      cableRoutes: nextState.cableRoutes,
      selectedObjectIds: [],
      selectedRouteIds: [],
    });
    lastStateRef.current = createStateSnapshot(nextState);
  }, [redoHistory, state, onStateChange, createStateSnapshot]);

  // Check if current tool is mine drawing tool
  const isDrawingMine = state.activeTool === 'draw-mine';

  // Update cursor based on tool and state
  useEffect(() => {
    if (state.activeTool === 'move' && state.selectedObjectIds.length > 0) {
      setCursorStyle('move');
    } else if (state.activeTool === 'rotate' && state.selectedObjectIds.length > 0) {
      setCursorStyle('crosshair');
    } else if (state.activeTool === 'pan') {
      setCursorStyle('grab');
    } else if (state.activeTool === 'orbit') {
      setCursorStyle('move');
    } else if (state.activeTool === 'measure') {
      setCursorStyle('crosshair');
    } else if (isDrawingMine) {
      setCursorStyle('crosshair');
    } else if (state.activeTool === 'surface-grid') {
      setCursorStyle('cell');
    } else {
      setCursorStyle('default');
    }
  }, [state.activeTool, state.selectedObjectIds, isDrawingMine]);

  // Handle Escape key - cancel placement or deselect
  const handleEscape = useCallback(() => {
    // If placing mine, cancel and return to select tool
    if (isDrawingMine) {
      setMineSnapResult(null);
      setMineRotationY(0);
      onStateChange({
        ...state,
        activeTool: 'select',
      });
      return;
    }
    // If in surface-grid mode, clear selection or exit
    if (state.activeTool === 'surface-grid') {
      if (state.selectedGridCells && state.selectedGridCells.length > 0) {
        // First press: clear selection
        onStateChange({
          ...state,
          selectedGridCells: [],
        });
      } else {
        // Second press: exit tool
        setHoveredGridCell(null);
        onStateChange({
          ...state,
          activeTool: 'select',
        });
      }
      return;
    }
    // If measuring, cancel measurement
    if (state.activeTool === 'measure' && measureStart) {
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasureCurrentPoint(null);
      setMeasureComplete(false);
      return;
    }
    // Otherwise, deselect all and return to select tool
    onStateChange({
      ...state,
      selectedObjectIds: [],
      selectedRouteIds: [],
      selectedGridCells: [],
      activeTool: 'select',
    });
  }, [isDrawingMine, state, measureStart, onStateChange]);

  // Handle Delete key - delete selected objects
  const handleDelete = useCallback(() => {
    if (state.selectedObjectIds.length === 0 && state.selectedRouteIds.length === 0) return;

    if (onDeleteObjects) {
      onDeleteObjects();
    } else {
      onStateChange({
        ...state,
        objects: state.objects.filter(o => !state.selectedObjectIds.includes(o.id)),
        cableRoutes: state.cableRoutes.filter(r => !state.selectedRouteIds.includes(r.id)),
        selectedObjectIds: [],
        selectedRouteIds: [],
      });
    }
  }, [state, onStateChange, onDeleteObjects]);

  // Handle R key for mine rotation
  const handleMineRotate = useCallback(() => {
    if (isDrawingMine) {
      // Rotate by 90 degrees (0 -> 90 -> 180 -> 270 -> 0)
      setMineRotationY((prev) => (prev + 90) % 360);
    }
  }, [isDrawingMine]);

  // Keyboard event handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't handle keys if typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Ctrl+Z for undo, Ctrl+Shift+Z or Ctrl+Y for redo
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z' || e.key === 'Z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (e.key === 'y' || e.key === 'Y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          handleEscape();
          break;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          handleDelete();
          break;
        case 'r':
        case 'R':
          // Handle R for mine rotation when in draw-mine mode
          if (isDrawingMine) {
            e.preventDefault();
            handleMineRotate();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleEscape, handleDelete, handleUndo, handleRedo, isDrawingMine, handleMineRotate]);

  // Handle object selection
  const handleObjectSelect = useCallback((id: string | null) => {
    onStateChange({
      ...state,
      selectedObjectIds: id ? [id] : [],
      selectedRouteIds: [],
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

  // Handle object rotate via transform controls
  const handleObjectRotate = useCallback((id: string, newRotation: { x: number; y: number; z: number }) => {
    const updatedObjects = state.objects.map(obj => {
      if (obj.id === id) {
        return { ...obj, rotation: newRotation };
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

  // Handle mouse move for live measurement or mine placement preview
  const handleMouseMove = useCallback((point: Vector3D) => {
    if (state.activeTool === 'measure' && measureStart && !measureComplete) {
      setMeasureCurrentPoint(point);
    } else if (isDrawingMine) {
      // Calculate mine dimensions based on rotation
      const isRotated = mineRotationY === 90 || mineRotationY === 270;
      const meshDims = {
        width: isRotated ? DEFAULT_MINE_DEPTH : DEFAULT_MINE_WIDTH,
        height: DEFAULT_MINE_HEIGHT,
        depth: isRotated ? DEFAULT_MINE_WIDTH : DEFAULT_MINE_DEPTH,
      };

      // Find nearest surface to snap to
      const containers = state.objects.filter(o => o.type === 'ob-truck' || o.type === 'room');
      const snapResult = findNearestSurface(point, containers, meshDims);
      setMineSnapResult(snapResult);
    }
  }, [state.activeTool, state.objects, measureStart, measureComplete, isDrawingMine, mineRotationY]);

  // Handle mine placement click (single click to place at snapped position)
  const handleMinePlaceClick = useCallback(() => {
    if (!isDrawingMine || !mineSnapResult) return;

    const { position, surface, placement, wallSide, containerId } = mineSnapResult;

    // Calculate dimensions based on rotation
    const isRotated = mineRotationY === 90 || mineRotationY === 270;
    let width = isRotated ? DEFAULT_MINE_DEPTH : DEFAULT_MINE_WIDTH;
    let height = DEFAULT_MINE_HEIGHT;
    let depth = isRotated ? DEFAULT_MINE_WIDTH : DEFAULT_MINE_DEPTH;

    // For walls, height is vertical, depth is thin
    if (surface === 'wall') {
      width = isRotated ? DEFAULT_MINE_HEIGHT : DEFAULT_MINE_WIDTH;
      height = isRotated ? DEFAULT_MINE_WIDTH : DEFAULT_MINE_HEIGHT;
      depth = 50;
    }

    // Generate mine name
    const mineCount = state.objects.filter(o => o.type === 'mine').length;
    const mineName = `CAB.${String(mineCount + 1).padStart(2, '0')}`;

    // Create mine
    const mine = createMineMesh(
      mineName,
      { width, height, depth },
      surface,
      placement,
      position,
      containerId,
      wallSide
    );

    onStateChange({
      ...state,
      objects: [...state.objects, mine],
      selectedObjectIds: [mine.id],
    });

    // Reset rotation for next placement (keep in draw-mine mode for multiple placements)
    setMineRotationY(0);
    setMineSnapResult(null);
  }, [isDrawingMine, mineSnapResult, mineRotationY, state, onStateChange]);

  // Handle grid cell click (for surface-grid tool)
  const handleGridCellClick = useCallback((cellId: string, shiftKey: boolean) => {
    if (state.activeTool !== 'surface-grid') return;

    const currentSelection = new Set(state.selectedGridCells || []);

    if (shiftKey) {
      // Toggle cell in selection
      if (currentSelection.has(cellId)) {
        currentSelection.delete(cellId);
      } else {
        currentSelection.add(cellId);
      }
    } else {
      // If cell is already selected and is the only one, deselect it
      if (currentSelection.has(cellId) && currentSelection.size === 1) {
        currentSelection.clear();
      } else {
        // Clear selection and select only this cell
        currentSelection.clear();
        currentSelection.add(cellId);
      }
    }

    onStateChange({
      ...state,
      selectedGridCells: Array.from(currentSelection),
    });
  }, [state, onStateChange]);

  // Handle grid cell hover
  const handleGridCellHover = useCallback((cellId: string | null) => {
    setHoveredGridCell(cellId);
  }, []);

  // Handle grid cell drag selection (add cell to selection during shift+drag)
  const handleGridCellDragSelect = useCallback((cellId: string) => {
    if (state.activeTool !== 'surface-grid') return;

    const currentSelection = new Set(state.selectedGridCells || []);
    if (!currentSelection.has(cellId)) {
      currentSelection.add(cellId);
      onStateChange({
        ...state,
        selectedGridCells: Array.from(currentSelection),
      });
    }
  }, [state, onStateChange]);

  // Start grid drag
  const handleGridDragStart = useCallback(() => {
    setIsGridDragging(true);
  }, []);

  // End grid drag
  const handleGridDragEnd = useCallback(() => {
    setIsGridDragging(false);
  }, []);

  // Create selected grid cells Set for efficient lookup
  const selectedGridCellsSet = useMemo(() => {
    return new Set(state.selectedGridCells || []);
  }, [state.selectedGridCells]);

  // Clear measurement when tool changes
  useEffect(() => {
    if (state.activeTool !== 'measure') {
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasureCurrentPoint(null);
      setMeasureComplete(false);
    }
  }, [state.activeTool]);

  // Clear mine placement state when tool changes
  useEffect(() => {
    if (!isDrawingMine) {
      setMineSnapResult(null);
      setMineRotationY(0);
    }
  }, [isDrawingMine]);

  // Clear grid cell selection when tool changes away from surface-grid
  useEffect(() => {
    if (state.activeTool !== 'surface-grid') {
      setHoveredGridCell(null);
    }
  }, [state.activeTool]);

  // Show dimensions when ruler is selected and an object is selected
  const showDimensions = state.activeTool === 'measure' && state.selectedObjectIds.length === 1;

  // Get camera override based on view mode
  const getCameraOverride = (mode: ViewMode) => {
    if (mode === 'perspective' || mode === 'quad') return undefined;
    return CAMERA_PRESETS[mode];
  };

  // Render a single canvas view
  const renderCanvasView = (
    cameraOverride?: { position: Vector3D; target: Vector3D },
    disableControls?: boolean,
    label?: string
  ) => (
    <div className="relative w-full h-full">
      <Canvas
        shadows
        gl={{ antialias: true, alpha: false }}
      >
        <Scene3D
          state={state}
          rackLayout={rackLayout}
          projectDevices={projectDevices}
          onStateChange={onStateChange}
          onObjectSelect={handleObjectSelect}
          onObjectMove={handleObjectMove}
          onObjectRotate={handleObjectRotate}
          measureStart={measureStart}
          measureEnd={measureEnd}
          measureCurrentPoint={measureCurrentPoint}
          measureComplete={measureComplete}
          onMeasureClick={handleMeasureClick}
          onMouseMove={handleMouseMove}
          showDimensions={showDimensions}
          mineSnapResult={mineSnapResult}
          mineRotationY={mineRotationY}
          onMinePlaceClick={handleMinePlaceClick}
          movementAxis={movementAxis}
          cameraOverride={cameraOverride}
          disableControls={disableControls}
          cursorStyle={cursorStyle}
          selectedGridCells={selectedGridCellsSet}
          hoveredGridCell={hoveredGridCell}
          onGridCellClick={handleGridCellClick}
          onGridCellHover={handleGridCellHover}
          onGridCellDragSelect={handleGridCellDragSelect}
          isGridDragging={isGridDragging}
          onGridDragStart={handleGridDragStart}
          onGridDragEnd={handleGridDragEnd}
        />
      </Canvas>
      {label && (
        <div className="absolute top-2 left-2 bg-black/70 text-white px-2 py-1 rounded text-xs font-semibold">
          {label}
        </div>
      )}
    </div>
  );

  // Quad view - 4 panels showing different angles
  if (viewMode === 'quad') {
    return (
      <div className="w-full h-full bg-slate-900 grid grid-cols-2 grid-rows-2 gap-1">
        <div className="bg-slate-800 border border-slate-700">
          {renderCanvasView(undefined, false, '3D Perspective')}
        </div>
        <div className="bg-slate-800 border border-slate-700">
          {renderCanvasView(CAMERA_PRESETS.top, true, 'Top (Y)')}
        </div>
        <div className="bg-slate-800 border border-slate-700">
          {renderCanvasView(CAMERA_PRESETS.front, true, 'Front (Z)')}
        </div>
        <div className="bg-slate-800 border border-slate-700">
          {renderCanvasView(CAMERA_PRESETS.right, true, 'Right (X)')}
        </div>
      </div>
    );
  }

  // Single view mode
  return (
    <div className="w-full h-full bg-slate-900">
      {renderCanvasView(getCameraOverride(viewMode))}
    </div>
  );
}

export default ThreeCanvas;
