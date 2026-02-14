// frontend/src/components/DrawingsLayer.tsx
// SVG overlay layer for rendering drawing objects (rectangles, textboxes, arrows, shapes, lines)

import React, { useCallback, useRef, useState, useEffect } from "react";
import type {
  DrawingObject,
  RectangleObject,
  TextBoxObject,
  ArrowObject,
  ShapeObject,
  LineObject,
  DrawingsState,
  ShapePresetType,
  LineVariantType,
} from "../lib/drawing";
import {
  moveDrawingObject,
  resizeDrawingObject,
  updateDrawingText,
  LINE_VARIANTS,
} from "../lib/drawing";
import type { CanvasLayerId } from "../state/editorSlice";

interface Props {
  drawings: DrawingsState;
  activeLayer: CanvasLayerId;
  zoom: number;
  pan: { x: number; y: number };
  selectedDrawingIds: Set<string>;
  onSelectDrawing: (id: string, additive: boolean) => void;
  onClearDrawingSelection: () => void;
  onUpdateDrawing: (id: string, updater: (obj: DrawingObject) => DrawingObject) => void;
  onDeleteDrawings: (ids: Set<string>) => void;
  onHistoryCheckpoint?: () => void;
  onHistoryComplete?: () => void;
  disabled?: boolean;
  // Auto-edit callback for newly created textboxes
  onRequestTextEdit?: (id: string) => void;
  // Filter for which drawings to render (for overlay layer)
  filterAboveDevices?: boolean; // undefined = all, true = only aboveDevices, false = only below
  /** Black & white filter mode */
  bwMode?: boolean;
}

// Generate SVG path for various shape types
function getShapePath(
  shapeType: ShapePresetType,
  width: number,
  height: number
): string {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - 2;
  const ry = height / 2 - 2;

  switch (shapeType) {
    case "circle":
      return `M ${cx} ${cy - ry} A ${rx} ${ry} 0 1 1 ${cx} ${cy + ry} A ${rx} ${ry} 0 1 1 ${cx} ${cy - ry}`;
    case "ellipse":
      return `M ${cx} ${cy - ry * 0.7} A ${rx} ${ry * 0.7} 0 1 1 ${cx} ${cy + ry * 0.7} A ${rx} ${ry * 0.7} 0 1 1 ${cx} ${cy - ry * 0.7}`;
    case "triangle":
      return `M ${cx} 2 L ${width - 2} ${height - 2} L 2 ${height - 2} Z`;
    case "pentagon":
      return createPolygonPath(cx, cy, Math.min(rx, ry), 5);
    case "hexagon":
      return createPolygonPath(cx, cy, Math.min(rx, ry), 6);
    case "octagon":
      return createPolygonPath(cx, cy, Math.min(rx, ry), 8);
    case "star":
      return createStarPath(cx, cy, Math.min(rx, ry), Math.min(rx, ry) * 0.4, 5);
    case "star6":
      return createStarPath(cx, cy, Math.min(rx, ry), Math.min(rx, ry) * 0.5, 6);
    case "diamond":
      return `M ${cx} 2 L ${width - 2} ${cy} L ${cx} ${height - 2} L 2 ${cy} Z`;
    case "cross": {
      const t = Math.min(width, height) * 0.3;
      const l = (width - t) / 2;
      const r = (width + t) / 2;
      const tt = (height - t) / 2;
      const b = (height + t) / 2;
      return `M ${l} 0 L ${r} 0 L ${r} ${tt} L ${width} ${tt} L ${width} ${b} L ${r} ${b} L ${r} ${height} L ${l} ${height} L ${l} ${b} L 0 ${b} L 0 ${tt} L ${l} ${tt} Z`;
    }
    case "plus": {
      const t = Math.min(width, height) * 0.35;
      const l = (width - t) / 2;
      const r = (width + t) / 2;
      const tt = (height - t) / 2;
      const b = (height + t) / 2;
      return `M ${l} 0 L ${r} 0 L ${r} ${tt} L ${width} ${tt} L ${width} ${b} L ${r} ${b} L ${r} ${height} L ${l} ${height} L ${l} ${b} L 0 ${b} L 0 ${tt} L ${l} ${tt} Z`;
    }
    case "heart":
      return `M ${cx} ${height * 0.9} C ${width * 0.15} ${height * 0.6} ${width * 0.05} ${height * 0.3} ${width * 0.25} ${height * 0.2} C ${width * 0.4} ${height * 0.1} ${cx} ${height * 0.25} ${cx} ${height * 0.35} C ${cx} ${height * 0.25} ${width * 0.6} ${height * 0.1} ${width * 0.75} ${height * 0.2} C ${width * 0.95} ${height * 0.3} ${width * 0.85} ${height * 0.6} ${cx} ${height * 0.9}`;
    // IT Equipment - scaled versions
    case "monitor":
      return `M 2 ${height * 0.15} L ${width - 2} ${height * 0.15} L ${width - 2} ${height * 0.7} L 2 ${height * 0.7} Z M ${width * 0.35} ${height * 0.7} L ${width * 0.65} ${height * 0.7} L ${width * 0.65} ${height * 0.95} L ${width * 0.35} ${height * 0.95} Z`;
    case "laptop":
      return `M ${width * 0.15} ${height * 0.2} L ${width * 0.85} ${height * 0.2} L ${width * 0.85} ${height * 0.65} L ${width * 0.15} ${height * 0.65} Z M 0 ${height * 0.7} L ${width} ${height * 0.7} L ${width} ${height * 0.85} L 0 ${height * 0.85} Z`;
    case "desktop":
      return `M ${width * 0.2} 2 L ${width * 0.8} 2 L ${width * 0.8} ${height * 0.65} L ${width * 0.2} ${height * 0.65} Z M 2 ${height * 0.7} L ${width - 2} ${height * 0.7} L ${width - 2} ${height - 2} L 2 ${height - 2} Z`;
    case "server":
      return `M 2 2 L ${width - 2} 2 L ${width - 2} ${height * 0.35} L 2 ${height * 0.35} Z M 2 ${height * 0.4} L ${width - 2} ${height * 0.4} L ${width - 2} ${height * 0.65} L 2 ${height * 0.65} Z M 2 ${height * 0.7} L ${width - 2} ${height * 0.7} L ${width - 2} ${height - 2} L 2 ${height - 2} Z`;
    case "rack":
      return `M ${width * 0.15} 2 L ${width * 0.85} 2 L ${width * 0.85} ${height - 2} L ${width * 0.15} ${height - 2} Z`;
    case "router":
      return `M 2 ${height * 0.25} L ${width - 2} ${height * 0.25} L ${width - 2} ${height * 0.75} L 2 ${height * 0.75} Z`;
    case "switch":
      return `M 2 ${height * 0.25} L ${width - 2} ${height * 0.25} L ${width - 2} ${height * 0.75} L 2 ${height * 0.75} Z`;
    case "keyboard":
      return `M 2 ${height * 0.3} L ${width - 2} ${height * 0.3} L ${width - 2} ${height * 0.7} L 2 ${height * 0.7} Z`;
    case "mouse":
      return `M ${cx} ${height * 0.1} C ${width * 0.25} ${height * 0.1} ${width * 0.15} ${height * 0.25} ${width * 0.15} ${height * 0.45} L ${width * 0.15} ${height * 0.7} C ${width * 0.15} ${height * 0.9} ${width * 0.3} ${height * 0.95} ${cx} ${height * 0.95} C ${width * 0.7} ${height * 0.95} ${width * 0.85} ${height * 0.9} ${width * 0.85} ${height * 0.7} L ${width * 0.85} ${height * 0.45} C ${width * 0.85} ${height * 0.25} ${width * 0.75} ${height * 0.1} ${cx} ${height * 0.1}`;
    case "usb":
      return `M ${width * 0.25} 2 L ${width * 0.75} 2 L ${width * 0.75} ${height * 0.2} L ${width * 0.25} ${height * 0.2} Z M ${width * 0.35} ${height * 0.2} L ${width * 0.35} ${height - 2} L ${width * 0.65} ${height - 2} L ${width * 0.65} ${height * 0.2}`;
    case "hdmi":
      return `M ${width * 0.15} ${height * 0.2} L ${width * 0.85} ${height * 0.2} L ${width * 0.9} ${height * 0.35} L ${width * 0.9} ${height * 0.65} L ${width * 0.85} ${height * 0.8} L ${width * 0.15} ${height * 0.8} L ${width * 0.1} ${height * 0.65} L ${width * 0.1} ${height * 0.35} Z`;
    case "hdd":
      return `M 2 ${height * 0.2} L ${width - 2} ${height * 0.2} L ${width - 2} ${height * 0.8} L 2 ${height * 0.8} Z`;
    case "ssd":
      return `M 2 ${height * 0.25} L ${width - 2} ${height * 0.25} L ${width - 2} ${height * 0.75} L 2 ${height * 0.75} Z`;
    case "cloud":
      return `M ${width * 0.25} ${height * 0.7} C ${width * 0.1} ${height * 0.7} ${width * 0.05} ${height * 0.55} ${width * 0.05} ${height * 0.45} C ${width * 0.05} ${height * 0.3} ${width * 0.2} ${height * 0.2} ${width * 0.35} ${height * 0.2} C ${width * 0.35} ${height * 0.15} ${width * 0.45} ${height * 0.1} ${width * 0.55} ${height * 0.1} C ${width * 0.75} ${height * 0.1} ${width * 0.9} ${height * 0.25} ${width * 0.9} ${height * 0.45} C ${width * 0.95} ${height * 0.45} ${width * 0.95} ${height * 0.6} ${width * 0.9} ${height * 0.7} Z`;
    case "printer":
      return `M ${width * 0.2} 2 L ${width * 0.8} 2 L ${width * 0.8} ${height * 0.3} L ${width * 0.2} ${height * 0.3} Z M 2 ${height * 0.3} L ${width - 2} ${height * 0.3} L ${width - 2} ${height * 0.7} L 2 ${height * 0.7} Z M ${width * 0.2} ${height * 0.7} L ${width * 0.8} ${height * 0.7} L ${width * 0.8} ${height - 2} L ${width * 0.2} ${height - 2} Z`;
    case "phone":
      return `M ${width * 0.25} 2 L ${width * 0.75} 2 L ${width * 0.75} ${height - 2} L ${width * 0.25} ${height - 2} Z`;
    case "tablet":
      return `M ${width * 0.15} 2 L ${width * 0.85} 2 L ${width * 0.85} ${height - 2} L ${width * 0.15} ${height - 2} Z`;
    case "broadcast-camera":
      return `M 2 ${height * 0.2} L ${width * 0.65} ${height * 0.2} L ${width * 0.65} ${height * 0.8} L 2 ${height * 0.8} Z M ${width * 0.65} ${height * 0.35} L ${width - 2} ${height * 0.2} L ${width - 2} ${height * 0.8} L ${width * 0.65} ${height * 0.65}`;
    case "broadcast-monitor":
      return `M 2 ${height * 0.15} L ${width - 2} ${height * 0.15} L ${width - 2} ${height * 0.75} L 2 ${height * 0.75} Z`;
    case "speaker":
      return `M ${width * 0.35} ${height * 0.15} L ${width * 0.2} ${height * 0.15} L ${width * 0.2} ${height * 0.85} L ${width * 0.35} ${height * 0.85} L ${width * 0.65} ${height} L ${width * 0.65} 0 Z`;
    case "microphone":
      return `M ${width * 0.3} 2 L ${width * 0.7} 2 L ${width * 0.7} ${height * 0.55} C ${width * 0.7} ${height * 0.7} ${width * 0.6} ${height * 0.75} ${cx} ${height * 0.75} C ${width * 0.4} ${height * 0.75} ${width * 0.3} ${height * 0.7} ${width * 0.3} ${height * 0.55} Z M ${cx} ${height * 0.75} L ${cx} ${height * 0.95} M ${width * 0.3} ${height * 0.95} L ${width * 0.7} ${height * 0.95}`;
    case "camera":
      return `M ${cx} ${height * 0.25} A ${Math.min(rx, ry) * 0.6} ${Math.min(rx, ry) * 0.6} 0 1 1 ${cx} ${height * 0.75} A ${Math.min(rx, ry) * 0.6} ${Math.min(rx, ry) * 0.6} 0 1 1 ${cx} ${height * 0.25}`;
    case "headphones":
      return `M ${width * 0.15} ${height * 0.5} C ${width * 0.15} ${height * 0.2} ${width * 0.35} ${height * 0.1} ${cx} ${height * 0.1} C ${width * 0.65} ${height * 0.1} ${width * 0.85} ${height * 0.2} ${width * 0.85} ${height * 0.5} M ${width * 0.1} ${height * 0.5} L ${width * 0.1} ${height * 0.8} L ${width * 0.25} ${height * 0.8} L ${width * 0.25} ${height * 0.5} Z M ${width * 0.75} ${height * 0.5} L ${width * 0.75} ${height * 0.8} L ${width * 0.9} ${height * 0.8} L ${width * 0.9} ${height * 0.5} Z`;
    case "mixer":
      return `M 2 ${height * 0.15} L ${width - 2} ${height * 0.15} L ${width - 2} ${height * 0.85} L 2 ${height * 0.85} Z`;
    case "antenna":
      return `M ${cx} ${height * 0.35} L ${cx} ${height - 2} M ${width * 0.2} 2 L ${cx} ${height * 0.35} L ${width * 0.8} 2`;
    case "satellite":
      return `M ${width * 0.35} ${height * 0.35} A ${width * 0.4} ${height * 0.4} 0 0 1 ${width * 0.8} ${height * 0.8}`;
    case "checkmark":
      return `M ${width * 0.1} ${height * 0.5} L ${width * 0.4} ${height * 0.8} L ${width * 0.9} ${height * 0.2}`;
    case "xmark":
      return `M ${width * 0.2} ${height * 0.2} L ${width * 0.8} ${height * 0.8} M ${width * 0.8} ${height * 0.2} L ${width * 0.2} ${height * 0.8}`;
    case "warning":
      return `M ${cx} 2 L ${width - 2} ${height - 2} L 2 ${height - 2} Z`;
    case "info":
      return `M ${cx} 2 A ${Math.min(rx, ry)} ${Math.min(rx, ry)} 0 1 1 ${cx} ${height - 2} A ${Math.min(rx, ry)} ${Math.min(rx, ry)} 0 1 1 ${cx} 2`;
    case "question":
      return `M ${cx} 2 A ${Math.min(rx, ry)} ${Math.min(rx, ry)} 0 1 1 ${cx} ${height - 2} A ${Math.min(rx, ry)} ${Math.min(rx, ry)} 0 1 1 ${cx} 2`;
    case "power":
      return `M ${cx} ${height * 0.1} L ${cx} ${height * 0.45} M ${width * 0.25} ${height * 0.25} A ${Math.min(rx, ry) * 0.8} ${Math.min(rx, ry) * 0.8} 0 1 0 ${width * 0.75} ${height * 0.25}`;
    default:
      return `M 2 2 L ${width - 2} 2 L ${width - 2} ${height - 2} L 2 ${height - 2} Z`;
  }
}

function createPolygonPath(cx: number, cy: number, r: number, sides: number): string {
  const points: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (i * 2 * Math.PI) / sides - Math.PI / 2;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    points.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
  }
  return points.join(" ") + " Z";
}

function createStarPath(cx: number, cy: number, outerR: number, innerR: number, points: number): string {
  const path: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    path.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
  }
  return path.join(" ") + " Z";
}

export function DrawingsLayer({
  drawings,
  activeLayer,
  zoom,
  pan,
  selectedDrawingIds,
  onSelectDrawing,
  onClearDrawingSelection,
  onUpdateDrawing,
  onDeleteDrawings,
  onHistoryCheckpoint,
  onHistoryComplete,
  disabled = false,
  onRequestTextEdit,
  filterAboveDevices,
  bwMode,
}: Props) {
  // Sort by zIndex for proper rendering order
  // Filter by layer and optionally by aboveDevices flag
  const layerDrawings = drawings.objects
    .filter((o) => {
      if (o.layerId !== activeLayer) return false;
      if (filterAboveDevices === undefined) return true; // No filter, show all
      if (filterAboveDevices === true) return o.aboveDevices === true;
      return o.aboveDevices !== true; // false or undefined = below devices
    })
    .sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    objStartX: number;
    objStartY: number;
    objEndX?: number;
    objEndY?: number;
    type: "move" | "resize" | "arrow-end" | "line-end";
  } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  // Focus text input when editing
  useEffect(() => {
    if (editingTextId && textInputRef.current) {
      textInputRef.current.focus();
      textInputRef.current.select();
    }
  }, [editingTextId]);

  // Handle external request to edit text (for auto-edit on creation)
  useEffect(() => {
    if (onRequestTextEdit) {
      // Listen for requests from parent
    }
  }, [onRequestTextEdit]);

  // Expose a method to trigger text editing
  const startTextEdit = useCallback((id: string) => {
    setEditingTextId(id);
  }, []);

  // Make startTextEdit accessible via ref callback in parent
  useEffect(() => {
    (window as any).__drawingsLayerStartTextEdit = startTextEdit;
    return () => {
      delete (window as any).__drawingsLayerStartTextEdit;
    };
  }, [startTextEdit]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, obj: DrawingObject, type: "move" | "resize" | "arrow-end" | "line-end" = "move") => {
      if (disabled) return;
      e.stopPropagation();

      onHistoryCheckpoint?.();

      const isSelected = selectedDrawingIds.has(obj.id);
      if (!isSelected) {
        onSelectDrawing(obj.id, e.shiftKey);
      }

      setDragState({
        id: obj.id,
        startX: e.clientX,
        startY: e.clientY,
        objStartX: obj.x,
        objStartY: obj.y,
        objEndX: obj.type === "arrow" ? obj.endX : obj.type === "line" ? obj.endX : undefined,
        objEndY: obj.type === "arrow" ? obj.endY : obj.type === "line" ? obj.endY : undefined,
        type,
      });
    },
    [disabled, onHistoryCheckpoint, onSelectDrawing, selectedDrawingIds]
  );

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragState) return;

      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;

      const obj = drawings.objects.find((o) => o.id === dragState.id);
      if (!obj) return;

      if (dragState.type === "move") {
        onUpdateDrawing(dragState.id, () => moveDrawingObject(obj, dx, dy));
        setDragState((prev) => prev ? { ...prev, startX: e.clientX, startY: e.clientY } : null);
      } else if (dragState.type === "resize" && (obj.type === "rectangle" || obj.type === "textbox" || obj.type === "shape")) {
        const typedObj = obj as RectangleObject | TextBoxObject | ShapeObject;
        const newWidth = typedObj.width + dx;
        const newHeight = typedObj.height + dy;
        onUpdateDrawing(dragState.id, () => resizeDrawingObject(obj, newWidth, newHeight));
        setDragState((prev) => prev ? { ...prev, startX: e.clientX, startY: e.clientY } : null);
      } else if (dragState.type === "arrow-end" && obj.type === "arrow") {
        onUpdateDrawing(dragState.id, (o) => ({
          ...o,
          endX: (o as ArrowObject).endX + dx,
          endY: (o as ArrowObject).endY + dy,
        } as ArrowObject));
        setDragState((prev) => prev ? { ...prev, startX: e.clientX, startY: e.clientY } : null);
      } else if (dragState.type === "line-end" && obj.type === "line") {
        onUpdateDrawing(dragState.id, (o) => ({
          ...o,
          endX: (o as LineObject).endX + dx,
          endY: (o as LineObject).endY + dy,
        } as LineObject));
        setDragState((prev) => prev ? { ...prev, startX: e.clientX, startY: e.clientY } : null);
      }
    },
    [dragState, drawings.objects, onUpdateDrawing, zoom]
  );

  const handleMouseUp = useCallback(() => {
    if (dragState) {
      onHistoryComplete?.();
      setDragState(null);
    }
  }, [dragState, onHistoryComplete]);

  useEffect(() => {
    if (dragState) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [dragState, handleMouseMove, handleMouseUp]);

  const handleDoubleClick = useCallback((e: React.MouseEvent, obj: TextBoxObject) => {
    if (disabled) return;
    e.stopPropagation();
    setEditingTextId(obj.id);
  }, [disabled]);

  const handleTextChange = useCallback((id: string, text: string) => {
    onUpdateDrawing(id, (o) => updateDrawingText(o as TextBoxObject, text));
  }, [onUpdateDrawing]);

  const handleTextBlur = useCallback(() => {
    setEditingTextId(null);
  }, []);

  const handleTextKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      setEditingTextId(null);
    }
  }, []);

  const renderRectangle = (obj: RectangleObject) => {
    const isSelected = selectedDrawingIds.has(obj.id);
    // In B&W mode: use black stroke, light fill
    const strokeColor = bwMode ? "#000000" : obj.color;
    const fillColor = bwMode ? "rgba(255,255,255,0.8)" : (obj.fillColor || "transparent");
    return (
      <g key={obj.id}>
        <rect
          x={obj.x}
          y={obj.y}
          width={obj.width}
          height={obj.height}
          stroke={strokeColor}
          strokeWidth={obj.strokeWidth}
          fill={fillColor}
          fillOpacity={bwMode ? 0.8 : (obj.fillOpacity ?? 0)}
          style={{ cursor: disabled ? "default" : "move" }}
          onMouseDown={(e) => handleMouseDown(e, obj, "move")}
        />
        {isSelected && !disabled && (
          <>
            {/* Selection outline */}
            <rect
              x={obj.x - 2}
              y={obj.y - 2}
              width={obj.width + 4}
              height={obj.height + 4}
              stroke="#3b82f6"
              strokeWidth={1}
              strokeDasharray="4 2"
              fill="none"
              pointerEvents="none"
            />
            {/* Resize handle */}
            <rect
              x={obj.x + obj.width - 6}
              y={obj.y + obj.height - 6}
              width={12}
              height={12}
              fill="#3b82f6"
              style={{ cursor: "nwse-resize" }}
              onMouseDown={(e) => handleMouseDown(e, obj, "resize")}
            />
          </>
        )}
      </g>
    );
  };

  const renderTextBox = (obj: TextBoxObject) => {
    const isSelected = selectedDrawingIds.has(obj.id);
    const isEditing = editingTextId === obj.id;
    // In B&W mode: black text, light background for visibility on white canvas
    const textColor = bwMode ? "#000000" : obj.color;
    const bgColor = bwMode ? "rgba(255,255,255,0.9)" : (obj.backgroundColor || "rgba(0,0,0,0.8)");
    const borderColor = bwMode ? "#000000" : (obj.borderColor || obj.color);

    return (
      <g key={obj.id}>
        <rect
          x={obj.x}
          y={obj.y}
          width={obj.width}
          height={obj.height}
          fill={bgColor}
          stroke={borderColor}
          strokeWidth={2}
          rx={4}
          ry={4}
          style={{ cursor: disabled ? "default" : "move" }}
          onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          onDoubleClick={(e) => handleDoubleClick(e, obj)}
        />
        {!isEditing && (
          <text
            x={obj.x + 8}
            y={obj.y + obj.height / 2}
            fill={textColor}
            fontSize={obj.fontSize}
            dominantBaseline="middle"
            style={{
              cursor: disabled ? "default" : "move",
              userSelect: "none",
              pointerEvents: "none",
            }}
          >
            {obj.text}
          </text>
        )}
        {isSelected && !disabled && (
          <>
            {/* Selection outline */}
            <rect
              x={obj.x - 2}
              y={obj.y - 2}
              width={obj.width + 4}
              height={obj.height + 4}
              stroke="#3b82f6"
              strokeWidth={1}
              strokeDasharray="4 2"
              fill="none"
              pointerEvents="none"
            />
            {/* Resize handle */}
            <rect
              x={obj.x + obj.width - 6}
              y={obj.y + obj.height - 6}
              width={12}
              height={12}
              fill="#3b82f6"
              style={{ cursor: "nwse-resize" }}
              onMouseDown={(e) => handleMouseDown(e, obj, "resize")}
            />
          </>
        )}
      </g>
    );
  };

  const renderArrow = (obj: ArrowObject) => {
    const isSelected = selectedDrawingIds.has(obj.id);
    const headSize = obj.headSize || 10;
    const variant = obj.variant || "arrow";
    const variantDef = LINE_VARIANTS.find((v) => v.type === variant);
    const dashed = variantDef?.dashed || false;
    const hasStartHead = variantDef?.hasStartHead || false;
    const hasEndHead = variantDef?.hasEndHead ?? true;
    const curved = variantDef?.curved || false;
    // In B&W mode: use black color
    const strokeColor = bwMode ? "#000000" : obj.color;

    // Calculate arrow head points for end
    const angle = Math.atan2(obj.endY - obj.y, obj.endX - obj.x);
    const headX1 = obj.endX - headSize * Math.cos(angle - Math.PI / 6);
    const headY1 = obj.endY - headSize * Math.sin(angle - Math.PI / 6);
    const headX2 = obj.endX - headSize * Math.cos(angle + Math.PI / 6);
    const headY2 = obj.endY - headSize * Math.sin(angle + Math.PI / 6);

    // Calculate arrow head points for start
    const startAngle = angle + Math.PI;
    const startHeadX1 = obj.x - headSize * Math.cos(startAngle - Math.PI / 6);
    const startHeadY1 = obj.y - headSize * Math.sin(startAngle - Math.PI / 6);
    const startHeadX2 = obj.x - headSize * Math.cos(startAngle + Math.PI / 6);
    const startHeadY2 = obj.y - headSize * Math.sin(startAngle + Math.PI / 6);

    // Curved path
    const midX = (obj.x + obj.endX) / 2;
    const midY = (obj.y + obj.endY) / 2;
    const perpAngle = angle + Math.PI / 2;
    const curveOffset = Math.hypot(obj.endX - obj.x, obj.endY - obj.y) * 0.3;
    const ctrlX = midX + curveOffset * Math.cos(perpAngle);
    const ctrlY = midY + curveOffset * Math.sin(perpAngle);

    return (
      <g key={obj.id}>
        {/* Arrow line or curve */}
        {curved ? (
          <path
            d={`M ${obj.x} ${obj.y} Q ${ctrlX} ${ctrlY} ${obj.endX} ${obj.endY}`}
            stroke={strokeColor}
            strokeWidth={obj.strokeWidth}
            fill="none"
            strokeDasharray={dashed ? "6 4" : undefined}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        ) : (
          <line
            x1={obj.x}
            y1={obj.y}
            x2={obj.endX}
            y2={obj.endY}
            stroke={strokeColor}
            strokeWidth={obj.strokeWidth}
            strokeDasharray={dashed ? "6 4" : undefined}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {/* Start head */}
        {hasStartHead && (
          <polygon
            points={`${obj.x},${obj.y} ${startHeadX1},${startHeadY1} ${startHeadX2},${startHeadY2}`}
            fill={strokeColor}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {/* End head */}
        {hasEndHead && (
          <polygon
            points={`${obj.endX},${obj.endY} ${headX1},${headY1} ${headX2},${headY2}`}
            fill={strokeColor}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {isSelected && !disabled && (
          <>
            {/* Start handle */}
            <circle
              cx={obj.x}
              cy={obj.y}
              r={6}
              fill="#3b82f6"
              style={{ cursor: "crosshair" }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onHistoryCheckpoint?.();
                // Swap start and end for dragging start point
                onUpdateDrawing(obj.id, (o) => ({
                  ...o,
                  x: (o as ArrowObject).endX,
                  y: (o as ArrowObject).endY,
                  endX: (o as ArrowObject).x,
                  endY: (o as ArrowObject).y,
                } as ArrowObject));
                setDragState({
                  id: obj.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  objStartX: obj.endX,
                  objStartY: obj.endY,
                  objEndX: obj.x,
                  objEndY: obj.y,
                  type: "arrow-end",
                });
              }}
            />
            {/* End handle */}
            <circle
              cx={obj.endX}
              cy={obj.endY}
              r={6}
              fill="#3b82f6"
              style={{ cursor: "crosshair" }}
              onMouseDown={(e) => handleMouseDown(e, obj, "arrow-end")}
            />
          </>
        )}
      </g>
    );
  };

  const renderShape = (obj: ShapeObject) => {
    const isSelected = selectedDrawingIds.has(obj.id);
    const shapePath = getShapePath(obj.shapeType, obj.width, obj.height);
    // In B&W mode: use black stroke, light fill
    const strokeColor = bwMode ? "#000000" : obj.color;
    const fillColor = bwMode ? "rgba(255,255,255,0.8)" : (obj.fillColor || "transparent");

    return (
      <g key={obj.id} transform={`translate(${obj.x}, ${obj.y})${obj.rotation ? ` rotate(${obj.rotation} ${obj.width / 2} ${obj.height / 2})` : ""}`}>
        <path
          d={shapePath}
          stroke={strokeColor}
          strokeWidth={obj.strokeWidth}
          fill={fillColor}
          fillOpacity={bwMode ? 0.8 : (obj.fillOpacity ?? 0)}
          style={{ cursor: disabled ? "default" : "move" }}
          onMouseDown={(e) => handleMouseDown(e, obj, "move")}
        />
        {isSelected && !disabled && (
          <>
            {/* Selection outline */}
            <rect
              x={-2}
              y={-2}
              width={obj.width + 4}
              height={obj.height + 4}
              stroke="#3b82f6"
              strokeWidth={1}
              strokeDasharray="4 2"
              fill="none"
              pointerEvents="none"
            />
            {/* Resize handle */}
            <rect
              x={obj.width - 6}
              y={obj.height - 6}
              width={12}
              height={12}
              fill="#3b82f6"
              style={{ cursor: "nwse-resize" }}
              onMouseDown={(e) => handleMouseDown(e, obj, "resize")}
            />
          </>
        )}
      </g>
    );
  };

  const renderLine = (obj: LineObject) => {
    const isSelected = selectedDrawingIds.has(obj.id);
    const variant = obj.variant || "line";
    const variantDef = LINE_VARIANTS.find((v) => v.type === variant);
    const dashed = obj.dashed || variantDef?.dashed || false;
    const hasStartHead = variantDef?.hasStartHead || false;
    const hasEndHead = variantDef?.hasEndHead || false;
    const isElbow = variant === "elbow" || variant === "elbow-arrow";
    // In B&W mode: use black color
    const strokeColor = bwMode ? "#000000" : obj.color;

    const headSize = 10;
    const angle = Math.atan2(obj.endY - obj.y, obj.endX - obj.x);

    // Calculate arrow head points for end
    const headX1 = obj.endX - headSize * Math.cos(angle - Math.PI / 6);
    const headY1 = obj.endY - headSize * Math.sin(angle - Math.PI / 6);
    const headX2 = obj.endX - headSize * Math.cos(angle + Math.PI / 6);
    const headY2 = obj.endY - headSize * Math.sin(angle + Math.PI / 6);

    // Calculate arrow head points for start
    const startAngle = angle + Math.PI;
    const startHeadX1 = obj.x - headSize * Math.cos(startAngle - Math.PI / 6);
    const startHeadY1 = obj.y - headSize * Math.sin(startAngle - Math.PI / 6);
    const startHeadX2 = obj.x - headSize * Math.cos(startAngle + Math.PI / 6);
    const startHeadY2 = obj.y - headSize * Math.sin(startAngle + Math.PI / 6);

    // Elbow path
    const elbowMidY = obj.endY;
    const elbowPath = `M ${obj.x} ${obj.y} L ${obj.x} ${elbowMidY} L ${obj.endX} ${elbowMidY}`;

    return (
      <g key={obj.id}>
        {/* Line */}
        {isElbow ? (
          <path
            d={elbowPath}
            stroke={strokeColor}
            strokeWidth={obj.strokeWidth}
            fill="none"
            strokeDasharray={dashed ? "6 4" : undefined}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        ) : (
          <line
            x1={obj.x}
            y1={obj.y}
            x2={obj.endX}
            y2={obj.endY}
            stroke={strokeColor}
            strokeWidth={obj.strokeWidth}
            strokeDasharray={dashed ? "6 4" : undefined}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {/* Start head */}
        {hasStartHead && !isElbow && (
          <polygon
            points={`${obj.x},${obj.y} ${startHeadX1},${startHeadY1} ${startHeadX2},${startHeadY2}`}
            fill={strokeColor}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {/* End head */}
        {hasEndHead && (
          <polygon
            points={isElbow
              ? `${obj.endX},${obj.endY} ${obj.endX - headSize},${obj.endY - headSize / 2} ${obj.endX - headSize},${obj.endY + headSize / 2}`
              : `${obj.endX},${obj.endY} ${headX1},${headY1} ${headX2},${headY2}`
            }
            fill={strokeColor}
            style={{ cursor: disabled ? "default" : "move" }}
            onMouseDown={(e) => handleMouseDown(e, obj, "move")}
          />
        )}
        {isSelected && !disabled && (
          <>
            {/* Start handle */}
            <circle
              cx={obj.x}
              cy={obj.y}
              r={6}
              fill="#3b82f6"
              style={{ cursor: "crosshair" }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onHistoryCheckpoint?.();
                // Swap start and end for dragging start point
                onUpdateDrawing(obj.id, (o) => ({
                  ...o,
                  x: (o as LineObject).endX,
                  y: (o as LineObject).endY,
                  endX: (o as LineObject).x,
                  endY: (o as LineObject).y,
                } as LineObject));
                setDragState({
                  id: obj.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  objStartX: obj.endX,
                  objStartY: obj.endY,
                  objEndX: obj.x,
                  objEndY: obj.y,
                  type: "line-end",
                });
              }}
            />
            {/* End handle */}
            <circle
              cx={obj.endX}
              cy={obj.endY}
              r={6}
              fill="#3b82f6"
              style={{ cursor: "crosshair" }}
              onMouseDown={(e) => handleMouseDown(e, obj, "line-end")}
            />
          </>
        )}
      </g>
    );
  };

  const renderObject = (obj: DrawingObject) => {
    switch (obj.type) {
      case "rectangle":
        return renderRectangle(obj);
      case "textbox":
        return renderTextBox(obj);
      case "arrow":
        return renderArrow(obj);
      case "shape":
        return renderShape(obj);
      case "line":
        return renderLine(obj);
      default:
        return null;
    }
  };

  // Render text input overlay for editing
  const editingObj = editingTextId
    ? (drawings.objects.find((o) => o.id === editingTextId) as TextBoxObject | undefined)
    : null;

  return (
    <>
      <g
        className="drawings-layer"
        style={{
          filter: bwMode ? "grayscale(100%)" : undefined,
          transition: "filter 200ms ease",
        }}
      >
        {layerDrawings.map(renderObject)}
      </g>
      {editingObj && (
        <foreignObject
          x={editingObj.x}
          y={editingObj.y}
          width={editingObj.width}
          height={editingObj.height}
        >
          <textarea
            ref={textInputRef}
            value={editingObj.text}
            onChange={(e) => handleTextChange(editingObj.id, e.target.value)}
            onBlur={handleTextBlur}
            onKeyDown={handleTextKeyDown}
            style={{
              width: "100%",
              height: "100%",
              background: bwMode ? "rgba(255,255,255,0.95)" : (editingObj.backgroundColor || "rgba(0,0,0,0.8)"),
              color: bwMode ? "#000000" : editingObj.color,
              border: `2px solid ${bwMode ? "#000000" : (editingObj.borderColor || editingObj.color)}`,
              borderRadius: "4px",
              fontSize: `${editingObj.fontSize}px`,
              padding: "6px 8px",
              resize: "none",
              outline: "none",
              fontFamily: "inherit",
            }}
          />
        </foreignObject>
      )}
    </>
  );
}

export default DrawingsLayer;
