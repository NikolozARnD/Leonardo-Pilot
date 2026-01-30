// frontend/src/components/DrawingsLayer.tsx
// SVG overlay layer for rendering drawing objects (rectangles, textboxes, arrows)

import React, { useCallback, useRef, useState, useEffect } from "react";
import type {
  DrawingObject,
  RectangleObject,
  TextBoxObject,
  ArrowObject,
  DrawingsState,
} from "../lib/drawing";
import {
  moveDrawingObject,
  resizeDrawingObject,
  updateDrawingText,
} from "../lib/drawing";
import type { LayerId } from "../state/editorSlice";

interface Props {
  drawings: DrawingsState;
  activeLayer: LayerId;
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
}: Props) {
  const layerDrawings = drawings.objects.filter((o) => o.layerId === activeLayer);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    objStartX: number;
    objStartY: number;
    objEndX?: number;
    objEndY?: number;
    type: "move" | "resize" | "arrow-end";
  } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  // Focus text input when editing
  useEffect(() => {
    if (editingTextId && textInputRef.current) {
      textInputRef.current.focus();
      textInputRef.current.select();
    }
  }, [editingTextId]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, obj: DrawingObject, type: "move" | "resize" | "arrow-end" = "move") => {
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
        objEndX: obj.type === "arrow" ? obj.endX : undefined,
        objEndY: obj.type === "arrow" ? obj.endY : undefined,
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
      } else if (dragState.type === "resize" && (obj.type === "rectangle" || obj.type === "textbox")) {
        const newWidth = (obj as RectangleObject | TextBoxObject).width + dx;
        const newHeight = (obj as RectangleObject | TextBoxObject).height + dy;
        onUpdateDrawing(dragState.id, () => resizeDrawingObject(obj, newWidth, newHeight));
        setDragState((prev) => prev ? { ...prev, startX: e.clientX, startY: e.clientY } : null);
      } else if (dragState.type === "arrow-end" && obj.type === "arrow") {
        onUpdateDrawing(dragState.id, (o) => ({
          ...o,
          endX: (o as ArrowObject).endX + dx,
          endY: (o as ArrowObject).endY + dy,
        } as ArrowObject));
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
    return (
      <g key={obj.id}>
        <rect
          x={obj.x}
          y={obj.y}
          width={obj.width}
          height={obj.height}
          stroke={obj.color}
          strokeWidth={obj.strokeWidth}
          fill={obj.fillColor || "transparent"}
          fillOpacity={obj.fillOpacity ?? 0}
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

    return (
      <g key={obj.id}>
        <rect
          x={obj.x}
          y={obj.y}
          width={obj.width}
          height={obj.height}
          fill={obj.backgroundColor || "rgba(0,0,0,0.8)"}
          stroke={obj.borderColor || obj.color}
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
            fill={obj.color}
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

    // Calculate arrow head points
    const angle = Math.atan2(obj.endY - obj.y, obj.endX - obj.x);
    const headX1 = obj.endX - headSize * Math.cos(angle - Math.PI / 6);
    const headY1 = obj.endY - headSize * Math.sin(angle - Math.PI / 6);
    const headX2 = obj.endX - headSize * Math.cos(angle + Math.PI / 6);
    const headY2 = obj.endY - headSize * Math.sin(angle + Math.PI / 6);

    return (
      <g key={obj.id}>
        {/* Arrow line */}
        <line
          x1={obj.x}
          y1={obj.y}
          x2={obj.endX}
          y2={obj.endY}
          stroke={obj.color}
          strokeWidth={obj.strokeWidth}
          style={{ cursor: disabled ? "default" : "move" }}
          onMouseDown={(e) => handleMouseDown(e, obj, "move")}
        />
        {/* Arrow head */}
        <polygon
          points={`${obj.endX},${obj.endY} ${headX1},${headY1} ${headX2},${headY2}`}
          fill={obj.color}
          style={{ cursor: disabled ? "default" : "move" }}
          onMouseDown={(e) => handleMouseDown(e, obj, "move")}
        />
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

  const renderObject = (obj: DrawingObject) => {
    switch (obj.type) {
      case "rectangle":
        return renderRectangle(obj);
      case "textbox":
        return renderTextBox(obj);
      case "arrow":
        return renderArrow(obj);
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
      <g className="drawings-layer">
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
              background: editingObj.backgroundColor || "rgba(0,0,0,0.8)",
              color: editingObj.color,
              border: `2px solid ${editingObj.borderColor || editingObj.color}`,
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
