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
  const { dimensions, position, rotation, bodyLength, cabinLength, wheelwellHeight, wallThickness, color, opacity, sideColors, selectedSide } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const totalLength = (bodyLength + cabinLength) / 1000;
  const bodyL = bodyLength / 1000;
  const cabinL = cabinLength / 1000;
  const wheelH = wheelwellHeight / 1000;
  const wt = wallThickness / 1000;

  // Get colors for each side, using defaults if not set
  const floorColor = sideColors?.floor?.color || '#2a2a2a';
  const floorOpacity = sideColors?.floor?.opacity ?? 0.6;
  const wallsColor = sideColors?.walls?.color || color || '#1e3a5f';
  const wallsOpacity = sideColors?.walls?.opacity ?? 0.4;
  const roofColor = sideColors?.roof?.color || '#1a1a2e';
  const roofOpacity = sideColors?.roof?.opacity ?? 0.3;

  const edgeColor = selected ? '#00ff00' : (color || '#4488aa');
  const lineWidth = selected ? 2 : 1;

  // Geometries for sketch style
  const floorGeom = useMemo(() => new THREE.BoxGeometry(w - wt * 2, wt, bodyL), [w, wt, bodyL]);
  const wallNSGeom = useMemo(() => new THREE.BoxGeometry(w, h, wt), [w, h, wt]);
  const wallEWGeom = useMemo(() => new THREE.BoxGeometry(wt, h, bodyL), [wt, h, bodyL]);
  const roofGeom = useMemo(() => new THREE.BoxGeometry(w, wt, bodyL), [w, wt, bodyL]);
  const cabinGeom = useMemo(() => new THREE.BoxGeometry(w, h * 0.7, cabinL), [w, h, cabinL]);

  // Helper to highlight selected side
  const getHighlight = (side: 'floor' | 'walls' | 'roof') => selectedSide === side ? 0.2 : 0;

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
      <mesh position={[w / 2, wheelH + h / 2, totalLength / 2]}>
        <boxGeometry args={[w, h + wheelH, totalLength]} />
        <meshBasicMaterial visible={false} transparent opacity={0} />
      </mesh>

      {/* Floor - separate selectable mesh */}
      <group position={[w / 2, wheelH + wt / 2, bodyL / 2]}>
        <mesh>
          <boxGeometry args={[w - wt * 2, wt, bodyL]} />
          <meshBasicMaterial
            color={floorColor}
            transparent
            opacity={(selected ? floorOpacity + 0.1 : floorOpacity) + getHighlight('floor')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[floorGeom]} />
          <lineBasicMaterial color={selectedSide === 'floor' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'floor' ? 3 : lineWidth} />
        </lineSegments>
      </group>

      {/* Left wall */}
      <group position={[wt / 2, wheelH + h / 2, bodyL / 2]}>
        <mesh>
          <boxGeometry args={[wt, h, bodyL]} />
          <meshBasicMaterial
            color={wallsColor}
            transparent
            opacity={(selected ? wallsOpacity + 0.1 : wallsOpacity) + getHighlight('walls')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallEWGeom]} />
          <lineBasicMaterial color={selectedSide === 'walls' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'walls' ? 3 : lineWidth} />
        </lineSegments>
      </group>

      {/* Right wall */}
      <group position={[w - wt / 2, wheelH + h / 2, bodyL / 2]}>
        <mesh>
          <boxGeometry args={[wt, h, bodyL]} />
          <meshBasicMaterial
            color={wallsColor}
            transparent
            opacity={(selected ? wallsOpacity + 0.1 : wallsOpacity) + getHighlight('walls')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallEWGeom]} />
          <lineBasicMaterial color={selectedSide === 'walls' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'walls' ? 3 : lineWidth} />
        </lineSegments>
      </group>

      {/* Front wall */}
      <group position={[w / 2, wheelH + h / 2, wt / 2]}>
        <mesh>
          <boxGeometry args={[w, h, wt]} />
          <meshBasicMaterial
            color={wallsColor}
            transparent
            opacity={(selected ? wallsOpacity + 0.1 : wallsOpacity) + getHighlight('walls')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallNSGeom]} />
          <lineBasicMaterial color={selectedSide === 'walls' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'walls' ? 3 : lineWidth} />
        </lineSegments>
      </group>

      {/* Rear wall (partial - connects to cabin) */}
      <group position={[w / 2, wheelH + h / 2, bodyL - wt / 2]}>
        <mesh>
          <boxGeometry args={[w, h, wt]} />
          <meshBasicMaterial
            color={wallsColor}
            transparent
            opacity={(selected ? wallsOpacity + 0.1 : wallsOpacity) + getHighlight('walls')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[wallNSGeom]} />
          <lineBasicMaterial color={selectedSide === 'walls' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'walls' ? 3 : lineWidth} />
        </lineSegments>
      </group>

      {/* Roof - separate selectable mesh */}
      <group position={[w / 2, wheelH + h - wt / 2, bodyL / 2]}>
        <mesh>
          <boxGeometry args={[w, wt, bodyL]} />
          <meshBasicMaterial
            color={roofColor}
            transparent
            opacity={(selected ? roofOpacity + 0.1 : roofOpacity) + getHighlight('roof')}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[roofGeom]} />
          <lineBasicMaterial color={selectedSide === 'roof' ? '#ffff00' : edgeColor} linewidth={selectedSide === 'roof' ? 3 : lineWidth} />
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

// ============ Mine (Cable Rectangle) Component ============

interface MineMeshComponentProps {
  mesh: MineMesh;
  selected: boolean;
  onClick: () => void;
}

function MineMeshComponent({ mesh, selected, onClick }: MineMeshComponentProps) {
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

// ============ Simple Grid Floor Component ============

interface SimpleGridFloorProps {
  size: number;
  divisions: number;
}

function SimpleGridFloor({ size, divisions }: SimpleGridFloorProps) {
  // Use a much larger grid size to cover the visible area
  const baseGridSize = size / 1000; // Convert mm to meters
  const gridSize = baseGridSize * 4; // Extend grid 4x in all directions
  const majorDivision = 5; // Every 5th line is major

  // Use fewer divisions for grid lines for performance
  const effectiveDivisions = Math.min(divisions * 4, 80); // Scale with grid size
  const effectiveCellSize = gridSize / effectiveDivisions;

  return (
    <group position={[0, -0.001, 0]}>
      {/* Solid white floor - covers entire visible area */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[gridSize, gridSize]} />
        <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} />
      </mesh>

      {/* Grid lines - simple black lines */}
      {Array.from({ length: effectiveDivisions + 1 }, (_, i) => {
        const pos = (i - effectiveDivisions / 2) * effectiveCellSize;
        const isMajor = i % majorDivision === 0;
        const lineColor = isMajor ? '#333333' : '#aaaaaa';
        const lineWidth = isMajor ? 1.5 : 0.5;
        return (
          <group key={`grid-${i}`}>
            <Line
              points={[[-gridSize / 2, 0.002, pos], [gridSize / 2, 0.002, pos]]}
              color={lineColor}
              lineWidth={lineWidth}
            />
            <Line
              points={[[pos, 0.002, -gridSize / 2], [pos, 0.002, gridSize / 2]]}
              color={lineColor}
              lineWidth={lineWidth}
            />
          </group>
        );
      })}

      {/* Origin axes - extend across entire grid */}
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

// ============ Mine Drawing Preview Component ============

interface MineDrawingPreviewProps {
  start: Vector3D | null;
  currentPoint: Vector3D | null;
  surface: MineSurface;
  placement: MinePlacement;
  unit: Canvas3DState['measurements']['unit'];
}

function MineDrawingPreview({ start, currentPoint, surface, placement, unit }: MineDrawingPreviewProps) {
  if (!start || !currentPoint) return null;

  const startV = new THREE.Vector3(start.x / 1000, start.y / 1000, start.z / 1000);
  const endV = new THREE.Vector3(currentPoint.x / 1000, currentPoint.y / 1000, currentPoint.z / 1000);

  // Calculate dimensions based on surface
  let width = Math.abs(currentPoint.x - start.x);
  let height = 50; // Default height 50mm
  let depth = Math.abs(currentPoint.z - start.z);

  if (surface === 'wall') {
    // For walls, height is the vertical dimension
    height = Math.abs(currentPoint.y - start.y);
    depth = 50; // Wall depth is thin
  }

  const w = width / 1000;
  const h = height / 1000;
  const d = depth / 1000;

  // Calculate position (bottom-left corner)
  const minX = Math.min(start.x, currentPoint.x);
  const minY = surface === 'wall' ? Math.min(start.y, currentPoint.y) : start.y;
  const minZ = Math.min(start.z, currentPoint.z);

  const color = surface === 'floor' ? '#ffaa00' : surface === 'roof' ? '#00aaff' : '#ff6600';

  return (
    <group>
      {/* Preview rectangle */}
      <group position={[minX / 1000 + w / 2, minY / 1000 + h / 2, minZ / 1000 + d / 2]}>
        <mesh>
          <boxGeometry args={[Math.max(w, 0.01), Math.max(h, 0.01), Math.max(d, 0.01)]} />
          <meshBasicMaterial color={color} transparent opacity={0.3} />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[new THREE.BoxGeometry(Math.max(w, 0.01), Math.max(h, 0.01), Math.max(d, 0.01))]} />
          <lineBasicMaterial color={color} linewidth={2} />
        </lineSegments>
      </group>

      {/* Start point marker */}
      <mesh position={startV}>
        <sphereGeometry args={[0.03, 12, 12]} />
        <meshBasicMaterial color="#00ff00" />
      </mesh>

      {/* End point marker */}
      <mesh position={endV}>
        <sphereGeometry args={[0.03, 12, 12]} />
        <meshBasicMaterial color="#ff0000" />
      </mesh>

      {/* Dimension label */}
      <Html position={[(minX + width / 2) / 1000, (minY + height / 2 + 200) / 1000, (minZ + depth / 2) / 1000]} center>
        <div className="bg-orange-600 text-white px-2 py-1 rounded text-xs whitespace-nowrap shadow-lg">
          <div>{formatMeasurement(width, unit)} x {formatMeasurement(surface === 'wall' ? height : depth, unit)}</div>
          <div className="text-[10px] opacity-80">{surface} • {placement}</div>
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
  // Drawing state for mines
  mineDrawingStart: Vector3D | null;
  mineDrawingCurrentPoint: Vector3D | null;
  mineSurface: MineSurface;
  minePlacement: MinePlacement;
  onMineDrawingClick: (point: Vector3D) => void;
  // Movement axis constraint
  movementAxis: MovementAxis;
  // Camera override for view modes
  cameraOverride?: { position: Vector3D; target: Vector3D };
  // Disable controls for quad view sub-panels
  disableControls?: boolean;
  // Cursor style
  cursorStyle: string;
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
  mineDrawingStart,
  mineDrawingCurrentPoint,
  mineSurface,
  minePlacement,
  onMineDrawingClick,
  movementAxis,
  cameraOverride,
  disableControls = false,
  cursorStyle,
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

  // Check if current tool is mine drawing tool
  const isDrawingMine = state.activeTool === 'draw-mine';

  // Reset transform target ready state when selection changes
  useEffect(() => {
    setTransformTargetReady(false);
  }, [selectedObject?.id]);

  // Sync transform target mesh position/rotation with selected object state
  // Only update when not dragging and when selection or object position changes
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
      selectedObject?.rotation.x, selectedObject?.rotation.y, selectedObject?.rotation.z, transformTargetReady]);

  // Handle pointer move for measurement or drawing preview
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
    } else if (isDrawingMine && mineDrawingStart) {
      onMouseMove(worldPoint);
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMouseMove, isDrawingMine, mineDrawingStart]);

  // Handle click on ground plane for measurements or drawing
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
    } else if (isDrawingMine) {
      onMineDrawingClick(clickPoint);
    }
    // Note: We don't deselect on ground click anymore - user must press ESC
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMeasureClick, isDrawingMine, onMineDrawingClick]);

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
    } else if (state.selectedObjectIds.length === 0) {
      // Only allow selection if nothing is currently selected
      // User must press ESC to deselect first
      const selectableTools = ['select', 'move', 'rotate', 'assign-rack'];
      if (selectableTools.includes(state.activeTool)) {
        onObjectSelect(objectId);
      }
    }
    // If something is already selected, ignore clicks on other objects
  }, [state.activeTool, state.objects, state.selectedObjectIds, onMeasureClick, onObjectSelect]);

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
        panSpeed={1.5}
        rotateSpeed={0.8}
        zoomSpeed={1.2}
      />

      {/* Lighting */}
      <ambientLight intensity={0.6} />
      <directionalLight position={[10, 15, 5]} intensity={0.7} />
      <directionalLight position={[-5, 10, -5]} intensity={0.3} />
      <hemisphereLight args={['#666', '#222', 0.3]} />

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

      {/* Floor raycast planes inside containers when drawing mines on floor */}
      {isDrawingMine && mineSurface === 'floor' && state.objects
        .filter(obj => obj.type === 'ob-truck' || obj.type === 'room')
        .map(container => {
          const pos = container.position;
          const dim = container.dimensions;
          const wheelH = container.type === 'ob-truck' ? (container as OBTruckMesh).wheelwellHeight : 0;
          const bodyL = container.type === 'ob-truck' ? (container as OBTruckMesh).bodyLength : dim.depth;

          // Calculate floor position in meters
          const px = pos.x / 1000;
          const py = (pos.y + wheelH) / 1000 + 0.01; // Slightly above the actual floor
          const pz = pos.z / 1000;
          const w = dim.width / 1000;
          const d = bodyL / 1000;

          return (
            <mesh
              key={`floor-plane-${container.id}`}
              position={[px + w / 2, py, pz + d / 2]}
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={handleGroundClick}
              onPointerMove={handlePointerMove}
            >
              <planeGeometry args={[w - 0.02, d - 0.02]} />
              <meshBasicMaterial
                visible={true}
                color="#ffaa00"
                transparent
                opacity={mineDrawingStart ? 0.35 : 0.2}
                side={THREE.DoubleSide}
              />
            </mesh>
          );
        })
      }

      {/* Wall raycast planes for containers when drawing mines on walls */}
      {isDrawingMine && mineSurface === 'wall' && state.objects
        .filter(obj => obj.type === 'ob-truck' || obj.type === 'room')
        .map(container => {
          const pos = container.position;
          const dim = container.dimensions;
          const wheelH = container.type === 'ob-truck' ? (container as OBTruckMesh).wheelwellHeight : 0;
          const bodyL = container.type === 'ob-truck' ? (container as OBTruckMesh).bodyLength : dim.depth;

          // Calculate wall positions in meters
          const px = pos.x / 1000;
          const py = (pos.y + wheelH) / 1000;
          const pz = pos.z / 1000;
          const w = dim.width / 1000;
          const h = dim.height / 1000;
          const d = bodyL / 1000;

          const wallHeight = h;
          const wallWidth = w;
          const wallDepth = d;

          return (
            <group key={`wall-planes-${container.id}`}>
              {/* Left wall (X = 0) */}
              <mesh
                position={[px + 0.01, py + wallHeight / 2, pz + wallDepth / 2]}
                rotation={[0, Math.PI / 2, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[wallDepth, wallHeight]} />
                <meshBasicMaterial
                  visible={true}
                  color="#ff6600"
                  transparent
                  opacity={mineDrawingStart ? 0.3 : 0.15}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Right wall (X = width) */}
              <mesh
                position={[px + wallWidth - 0.01, py + wallHeight / 2, pz + wallDepth / 2]}
                rotation={[0, -Math.PI / 2, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[wallDepth, wallHeight]} />
                <meshBasicMaterial
                  visible={true}
                  color="#ff6600"
                  transparent
                  opacity={mineDrawingStart ? 0.3 : 0.15}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Front wall (Z = 0) */}
              <mesh
                position={[px + wallWidth / 2, py + wallHeight / 2, pz + 0.01]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[wallWidth, wallHeight]} />
                <meshBasicMaterial
                  visible={true}
                  color="#ff6600"
                  transparent
                  opacity={mineDrawingStart ? 0.3 : 0.15}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Back wall (Z = depth) */}
              <mesh
                position={[px + wallWidth / 2, py + wallHeight / 2, pz + wallDepth - 0.01]}
                rotation={[0, Math.PI, 0]}
                onClick={handleGroundClick}
                onPointerMove={handlePointerMove}
              >
                <planeGeometry args={[wallWidth, wallHeight]} />
                <meshBasicMaterial
                  visible={true}
                  color="#ff6600"
                  transparent
                  opacity={mineDrawingStart ? 0.3 : 0.15}
                  side={THREE.DoubleSide}
                />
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

      {/* Mine drawing preview */}
      {isDrawingMine && (
        <MineDrawingPreview
          start={mineDrawingStart}
          currentPoint={mineDrawingCurrentPoint}
          surface={mineSurface}
          placement={minePlacement}
          unit={state.measurements.unit}
        />
      )}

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

  // Mine drawing state
  const [mineDrawingStart, setMineDrawingStart] = useState<Vector3D | null>(null);
  const [mineDrawingCurrentPoint, setMineDrawingCurrentPoint] = useState<Vector3D | null>(null);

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
    } else {
      setCursorStyle('default');
    }
  }, [state.activeTool, state.selectedObjectIds, isDrawingMine]);

  // Handle Escape key - cancel drawing or deselect
  const handleEscape = useCallback(() => {
    // If drawing mine, cancel drawing
    if (isDrawingMine && mineDrawingStart) {
      setMineDrawingStart(null);
      setMineDrawingCurrentPoint(null);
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
      activeTool: 'select',
    });
  }, [isDrawingMine, mineDrawingStart, state, measureStart, onStateChange]);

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
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleEscape, handleDelete, handleUndo, handleRedo]);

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

  // Handle mouse move for live measurement or mine drawing preview
  const handleMouseMove = useCallback((point: Vector3D) => {
    if (state.activeTool === 'measure' && measureStart && !measureComplete) {
      setMeasureCurrentPoint(point);
    } else if (isDrawingMine && mineDrawingStart) {
      setMineDrawingCurrentPoint(point);
    }
  }, [state.activeTool, measureStart, measureComplete, isDrawingMine, mineDrawingStart]);

  // Handle mine drawing click
  const handleMineDrawingClick = useCallback((point: Vector3D) => {
    if (!isDrawingMine) return;

    if (!mineDrawingStart) {
      // First click - start drawing
      setMineDrawingStart(point);
      setMineDrawingCurrentPoint(null);
    } else {
      // Second click - complete drawing and create the mine
      const endPoint = mineDrawingCurrentPoint || point;

      // Calculate dimensions
      const width = Math.abs(endPoint.x - mineDrawingStart.x);
      const height = mineSurface === 'wall' ? Math.abs(endPoint.y - mineDrawingStart.y) : 50;
      const depth = mineSurface === 'wall' ? 50 : Math.abs(endPoint.z - mineDrawingStart.z);

      if (width < 50 && depth < 50) {
        // Too small, cancel
        setMineDrawingStart(null);
        setMineDrawingCurrentPoint(null);
        return;
      }

      // Calculate position (bottom-left corner)
      const position: Vector3D = {
        x: Math.min(mineDrawingStart.x, endPoint.x),
        y: mineSurface === 'wall' ? Math.min(mineDrawingStart.y, endPoint.y) : mineDrawingStart.y,
        z: Math.min(mineDrawingStart.z, endPoint.z),
      };

      // Find container (truck or room) at this position
      const containers = state.objects.filter(o => o.type === 'ob-truck' || o.type === 'room');
      let containerId: string | undefined;
      for (const container of containers) {
        if (isPointInsideContainer(position, container)) {
          containerId = container.id;
          break;
        }
      }

      // Generate mine name
      const mineCount = state.objects.filter(o => o.type === 'mine').length;
      const mineName = `CAB.${String(mineCount + 1).padStart(2, '0')}`;

      // Create mine
      const mine = createMineMesh(
        mineName,
        { width: Math.max(width, 100), height: Math.max(height, 50), depth: Math.max(depth, 100) },
        mineSurface,
        minePlacement,
        position,
        containerId
      );

      onStateChange({
        ...state,
        objects: [...state.objects, mine],
        selectedObjectIds: [mine.id],
      });

      // Reset drawing state
      setMineDrawingStart(null);
      setMineDrawingCurrentPoint(null);
    }
  }, [isDrawingMine, mineDrawingStart, mineDrawingCurrentPoint, mineSurface, minePlacement, state, onStateChange]);

  // Clear measurement when tool changes
  useEffect(() => {
    if (state.activeTool !== 'measure') {
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasureCurrentPoint(null);
      setMeasureComplete(false);
    }
  }, [state.activeTool]);

  // Clear mine drawing when tool changes
  useEffect(() => {
    if (!isDrawingMine) {
      setMineDrawingStart(null);
      setMineDrawingCurrentPoint(null);
    }
  }, [isDrawingMine]);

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
          mineDrawingStart={mineDrawingStart}
          mineDrawingCurrentPoint={mineDrawingCurrentPoint}
          mineSurface={mineSurface}
          minePlacement={minePlacement}
          onMineDrawingClick={handleMineDrawingClick}
          movementAxis={movementAxis}
          cameraOverride={cameraOverride}
          disableControls={disableControls}
          cursorStyle={cursorStyle}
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
