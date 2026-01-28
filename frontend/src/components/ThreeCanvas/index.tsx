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
  OBTruckSideColors,
  CablePathwayMesh,
  Cable3DRoute,
  Vector3D,
  Tool3DType,
  ViewMode,
  CAMERA_PRESETS,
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

interface CableTrayMeshComponentProps {
  mesh: CablePathwayMesh;
  selected: boolean;
  onClick: () => void;
}

function CableTrayMeshComponent({ mesh, selected, onClick }: CableTrayMeshComponentProps) {
  const { dimensions, position, rotation, color, opacity, type } = mesh;
  const w = dimensions.width / 1000;
  const h = dimensions.height / 1000;
  const d = dimensions.depth / 1000;

  const edgeColor = selected ? '#00ff00' : (color || '#888888');
  const lineWidth = selected ? 2 : 1;

  // Invisible clickable bounding box for all types
  const invisibleClickBox = (
    <mesh position={[w / 2, h / 2, d / 2]}>
      <boxGeometry args={[Math.max(w, 0.1), Math.max(h, 0.1), d]} />
      <meshBasicMaterial visible={false} transparent opacity={0} />
    </mesh>
  );

  if (type === 'conduit') {
    // Render as tube - sketch style with rings
    const radius = w / 2;
    const numRings = Math.ceil(d / 0.2);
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
        {invisibleClickBox}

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
      rotation={[
        THREE.MathUtils.degToRad(rotation.x),
        THREE.MathUtils.degToRad(rotation.y),
        THREE.MathUtils.degToRad(rotation.z),
      ]}
    >
      {/* Invisible clickable bounding box */}
      {invisibleClickBox}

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

  // Create checkerboard pattern using shader material
  const checkerShader = useMemo(() => ({
    uniforms: {
      uColor1: { value: new THREE.Color('#e8e8e8') },
      uColor2: { value: new THREE.Color('#f5f5f5') },
      uScale: { value: effectiveCellSize },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vPosition;
      void main() {
        vUv = uv;
        vPosition = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform float uScale;
      varying vec3 vPosition;
      void main() {
        float checker = mod(floor(vPosition.x / uScale) + floor(vPosition.z / uScale), 2.0);
        vec3 color = mix(uColor1, uColor2, checker);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  }), [effectiveCellSize]);

  return (
    <group position={[0, -0.001, 0]}>
      {/* Checker pattern floor - covers entire visible area */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[gridSize, gridSize]} />
        <shaderMaterial
          vertexShader={checkerShader.vertexShader}
          fragmentShader={checkerShader.fragmentShader}
          uniforms={checkerShader.uniforms}
          side={THREE.DoubleSide}
        />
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

// ============ Drawing Preview Component ============

interface DrawingPreviewProps {
  start: Vector3D | null;
  currentPoint: Vector3D | null;
  type: 'cable-tray' | 'cable-ladder' | 'conduit';
  unit: Canvas3DState['measurements']['unit'];
  defaultHeight?: number; // Default height in mm
  defaultWidth?: number;  // Default width in mm
}

function DrawingPreview({ start, currentPoint, type, unit, defaultHeight = 100, defaultWidth = 300 }: DrawingPreviewProps) {
  if (!start || !currentPoint) return null;

  const startV = new THREE.Vector3(start.x / 1000, start.y / 1000, start.z / 1000);
  const endV = new THREE.Vector3(currentPoint.x / 1000, currentPoint.y / 1000, currentPoint.z / 1000);

  // Calculate direction and length
  const direction = endV.clone().sub(startV);
  const length = direction.length();
  if (length < 0.01) return null; // Minimum length

  const midPoint = startV.clone().add(endV).multiplyScalar(0.5);
  const angle = Math.atan2(direction.x, direction.z);

  const w = defaultWidth / 1000;
  const h = defaultHeight / 1000;
  const lengthMm = length * 1000;

  // Determine color based on type
  const color = type === 'cable-ladder' ? '#ff8800' : type === 'conduit' ? '#8888ff' : '#88ff88';

  return (
    <group>
      {/* Preview outline */}
      <group position={midPoint} rotation={[0, angle, 0]}>
        {type === 'conduit' ? (
          // Conduit preview as cylinder outline
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[w / 2, w / 2, length, 12, 1, true]} />
            <meshBasicMaterial color={color} transparent opacity={0.3} side={THREE.DoubleSide} />
          </mesh>
        ) : (
          // Cable tray/ladder preview as box outline
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[w, h, length]} />
            <meshBasicMaterial color={color} transparent opacity={0.3} />
          </mesh>
        )}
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

      {/* Length label */}
      <Html position={[midPoint.x, midPoint.y + 0.2, midPoint.z]} center>
        <div className="bg-blue-600 text-white px-2 py-1 rounded text-xs whitespace-nowrap shadow-lg">
          <div>{formatMeasurement(lengthMm, unit)}</div>
          <div className="text-[10px] text-blue-200">
            {type === 'cable-ladder' ? 'Cable Ladder' : type === 'conduit' ? 'Conduit' : 'Cable Tray'}
          </div>
        </div>
      </Html>

      {/* Direction line */}
      <Line points={[startV, endV]} color={color} lineWidth={2} dashed dashSize={0.05} gapSize={0.02} />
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
  onObjectRotate: (id: string, rotation: { x: number; y: number; z: number }) => void;
  measureStart: Vector3D | null;
  measureEnd: Vector3D | null;
  measureCurrentPoint: Vector3D | null;
  measureComplete: boolean;
  onMeasureClick: (point: Vector3D, objectId?: string) => void;
  onMouseMove: (point: Vector3D) => void;
  showDimensions: boolean;
  // Drawing state for cable pathways
  drawingStart: Vector3D | null;
  drawingCurrentPoint: Vector3D | null;
  onDrawingClick: (point: Vector3D) => void;
  // Camera override for view modes
  cameraOverride?: { position: Vector3D; target: Vector3D };
  // Disable controls for quad view sub-panels
  disableControls?: boolean;
}

function Scene3D({
  state,
  rackLayout,
  projectDevices,
  onStateChange,
  onObjectSelect,
  onRouteSelect,
  onObjectMove,
  onObjectRotate,
  measureStart,
  measureEnd,
  measureCurrentPoint,
  measureComplete,
  onMeasureClick,
  onMouseMove,
  showDimensions,
  drawingStart,
  drawingCurrentPoint,
  onDrawingClick,
  cameraOverride,
  disableControls = false,
}: Scene3DProps) {
  const { camera, raycaster, gl, scene } = useThree();
  const controlsRef = useRef<any>(null);
  const transformRef = useRef<any>(null);

  // Use camera override if provided
  const cameraPos = cameraOverride?.position || state.camera.position;
  const cameraTarget = cameraOverride?.target || state.camera.target;

  // Get selected object for transform controls
  const selectedObject = useMemo(() => {
    if (state.selectedObjectIds.length !== 1) return null;
    return state.objects.find(o => o.id === state.selectedObjectIds[0]) || null;
  }, [state.objects, state.selectedObjectIds]);

  // Check if current tool is a drawing tool
  const isDrawingTool = ['draw-tray', 'draw-ladder', 'draw-conduit'].includes(state.activeTool);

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
    } else if (isDrawingTool && drawingStart) {
      onMouseMove(worldPoint);
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMouseMove, isDrawingTool, drawingStart]);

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
    } else if (isDrawingTool) {
      onDrawingClick(clickPoint);
    } else if (state.activeTool === 'select') {
      onObjectSelect(null); // Deselect on ground click
    }
  }, [state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onMeasureClick, onObjectSelect, isDrawingTool, onDrawingClick]);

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
      // Allow selection with most tools (except pure navigation tools and drawing tools)
      const nonSelectableTools = ['orbit', 'pan', 'zoom', 'draw-room', 'draw-truck', 'draw-tray', 'draw-ladder', 'draw-conduit'];
      if (!nonSelectableTools.includes(state.activeTool)) {
        onObjectSelect(objectId);
      }
    }
  }, [state.activeTool, state.objects, onMeasureClick, onObjectSelect]);

  // Determine transform mode based on active tool
  const transformMode = state.activeTool === 'rotate' ? 'rotate' : 'translate';

  // Handle transform controls change (position or rotation)
  const handleTransformChange = useCallback(() => {
    if (!transformRef.current || !selectedObject) return;
    const obj = transformRef.current.object;
    if (obj) {
      if (state.activeTool === 'rotate') {
        // Handle rotation change
        const euler = obj.rotation;
        const newRotation = {
          x: THREE.MathUtils.radToDeg(euler.x),
          y: THREE.MathUtils.radToDeg(euler.y),
          z: THREE.MathUtils.radToDeg(euler.z),
        };
        onObjectRotate(selectedObject.id, newRotation);
      } else {
        // Handle position change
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
    }
  }, [selectedObject, state.activeTool, state.grid.snapEnabled, state.grid.snapSize, onObjectMove, onObjectRotate]);

  // Find linked rack for each rack mesh
  const getLinkedRack = useCallback((mesh: RackMesh): Rack | undefined => {
    if (!mesh.linkedRackId) return undefined;
    return rackLayout.racks.find(r => r.id === mesh.linkedRackId);
  }, [rackLayout.racks]);

  // State to track if transform control is being dragged
  const [isDragging, setIsDragging] = useState(false);

  // Disable orbit controls when using transform controls
  useEffect(() => {
    if (!controlsRef.current || !transformRef.current) return;

    const controls = controlsRef.current;
    const transform = transformRef.current;

    const handleDraggingChanged = (event: { value: boolean }) => {
      setIsDragging(event.value);
      controls.enabled = !event.value;
    };

    transform.addEventListener('dragging-changed', handleDraggingChanged);

    return () => {
      transform.removeEventListener('dragging-changed', handleDraggingChanged);
    };
  }, [selectedObject]); // Re-attach when selected object changes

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

      {/* Transform Controls for Move/Rotate Tool */}
      {selectedObject && (state.activeTool === 'move' || state.activeTool === 'select' || state.activeTool === 'rotate') && (
        <TransformControls
          ref={transformRef}
          mode={transformMode}
          size={0.8}
          onObjectChange={handleTransformChange}
          translationSnap={state.grid.snapEnabled ? state.grid.snapSize / 1000 : undefined}
          rotationSnap={THREE.MathUtils.degToRad(15)} // Snap to 15 degree increments
        >
          <mesh
            position={[
              selectedObject.position.x / 1000,
              selectedObject.position.y / 1000,
              selectedObject.position.z / 1000,
            ]}
            rotation={[
              THREE.MathUtils.degToRad(selectedObject.rotation.x),
              THREE.MathUtils.degToRad(selectedObject.rotation.y),
              THREE.MathUtils.degToRad(selectedObject.rotation.z),
            ]}
          >
            {/* Invisible pivot point for transforms */}
            <boxGeometry args={[0.01, 0.01, 0.01]} />
            <meshBasicMaterial visible={false} transparent opacity={0} />
          </mesh>
        </TransformControls>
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

      {/* Drawing preview for cable pathways */}
      {isDrawingTool && (
        <DrawingPreview
          start={drawingStart}
          currentPoint={drawingCurrentPoint}
          type={state.activeTool === 'draw-ladder' ? 'cable-ladder' : state.activeTool === 'draw-conduit' ? 'conduit' : 'cable-tray'}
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
}: ThreeCanvasProps) {
  // Measurement state
  const [measureStart, setMeasureStart] = useState<Vector3D | null>(null);
  const [measureEnd, setMeasureEnd] = useState<Vector3D | null>(null);
  const [measureCurrentPoint, setMeasureCurrentPoint] = useState<Vector3D | null>(null);
  const [measureComplete, setMeasureComplete] = useState(false);

  // Drawing state for cable pathways
  const [drawingStart, setDrawingStart] = useState<Vector3D | null>(null);
  const [drawingCurrentPoint, setDrawingCurrentPoint] = useState<Vector3D | null>(null);

  // Shift key state for axis-locking during drawing
  const [shiftPressed, setShiftPressed] = useState(false);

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

  // Check if current tool is a drawing tool
  const isDrawingTool = ['draw-tray', 'draw-ladder', 'draw-conduit'].includes(state.activeTool);

  // Handle Escape key - cancel drawing or deselect
  const handleEscape = useCallback(() => {
    // If drawing, cancel drawing
    if (isDrawingTool && drawingStart) {
      setDrawingStart(null);
      setDrawingCurrentPoint(null);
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
  }, [isDrawingTool, drawingStart, state, measureStart, onStateChange]);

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
      // Track shift key state for axis-locking
      if (e.key === 'Shift') {
        setShiftPressed(true);
      }

      // Don't handle other keys if typing in an input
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

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setShiftPressed(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleEscape, handleDelete, handleUndo, handleRedo]);

  // Helper function to lock point to axis when shift is pressed
  const lockToAxis = useCallback((start: Vector3D, end: Vector3D): Vector3D => {
    if (!shiftPressed) return end;

    const dx = Math.abs(end.x - start.x);
    const dz = Math.abs(end.z - start.z);

    // Lock to dominant axis (X or Z - Y is typically height)
    if (dx > dz) {
      // Lock to X axis (horizontal)
      return { x: end.x, y: start.y, z: start.z };
    } else {
      // Lock to Z axis (depth)
      return { x: start.x, y: start.y, z: end.z };
    }
  }, [shiftPressed]);

  // Handle object selection - now works for all applicable tools
  const handleObjectSelect = useCallback((id: string | null) => {
    const selectableTools = ['select', 'move', 'rotate', 'assign-rack', 'measure'];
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

  // Handle mouse move for live measurement or drawing preview
  const handleMouseMove = useCallback((point: Vector3D) => {
    if (state.activeTool === 'measure' && measureStart && !measureComplete) {
      // Apply axis lock for measurement when shift is pressed
      const lockedPoint = lockToAxis(measureStart, point);
      setMeasureCurrentPoint(lockedPoint);
    } else if (isDrawingTool && drawingStart) {
      // Apply axis lock for drawing when shift is pressed
      const lockedPoint = lockToAxis(drawingStart, point);
      setDrawingCurrentPoint(lockedPoint);
    }
  }, [state.activeTool, measureStart, measureComplete, isDrawingTool, drawingStart, lockToAxis]);

  // Handle drawing click for cable pathways
  const handleDrawingClick = useCallback((point: Vector3D) => {
    if (!isDrawingTool) return;

    if (!drawingStart) {
      // First click - start drawing
      setDrawingStart(point);
      setDrawingCurrentPoint(null);
    } else {
      // Apply axis lock if shift is pressed for the final point
      const finalPoint = lockToAxis(drawingStart, point);
      // Second click - complete drawing and create the object
      const length = distance3D(drawingStart, finalPoint);
      if (length < 100) return; // Minimum 100mm length

      // Calculate position at the start point
      const position = { ...drawingStart };

      // Create cable pathway mesh
      const pathwayType = state.activeTool === 'draw-ladder' ? 'cable-ladder' :
                          state.activeTool === 'draw-conduit' ? 'conduit' : 'cable-tray';

      const tray = createCableTrayMesh(
        `${pathwayType === 'cable-ladder' ? 'Ladder' : pathwayType === 'conduit' ? 'Conduit' : 'Tray'} ${state.objects.filter(o => o.type === pathwayType).length + 1}`,
        length,
        300,  // default width
        100   // default height
      );
      tray.type = pathwayType;
      tray.position = position;

      // Calculate rotation to align with drawing direction
      const dx = finalPoint.x - drawingStart.x;
      const dz = finalPoint.z - drawingStart.z;
      const angle = Math.atan2(dx, dz) * (180 / Math.PI);
      tray.rotation = { x: 0, y: angle, z: 0 };

      onStateChange({
        ...state,
        objects: [...state.objects, tray],
        selectedObjectIds: [tray.id],
      });

      // Reset drawing state
      setDrawingStart(null);
      setDrawingCurrentPoint(null);
    }
  }, [isDrawingTool, drawingStart, state, onStateChange, lockToAxis]);

  // Clear measurement when tool changes
  useEffect(() => {
    if (state.activeTool !== 'measure') {
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasureCurrentPoint(null);
      setMeasureComplete(false);
    }
  }, [state.activeTool]);

  // Clear drawing when tool changes
  useEffect(() => {
    if (!isDrawingTool) {
      setDrawingStart(null);
      setDrawingCurrentPoint(null);
    }
  }, [isDrawingTool]);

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
          onObjectRotate={handleObjectRotate}
          measureStart={measureStart}
          measureEnd={measureEnd}
          measureCurrentPoint={measureCurrentPoint}
          measureComplete={measureComplete}
          onMeasureClick={handleMeasureClick}
          onMouseMove={handleMouseMove}
          showDimensions={showDimensions}
          drawingStart={drawingStart}
          drawingCurrentPoint={drawingCurrentPoint}
          onDrawingClick={handleDrawingClick}
          cameraOverride={cameraOverride}
          disableControls={disableControls}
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
