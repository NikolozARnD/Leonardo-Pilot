// frontend/src/components/DrawingToolbar.tsx
// Floating toolbar for drawing tools - appears when drawing mode is active

import React, { useCallback, useState } from "react";
import {
  LuMousePointer,
  LuSquare,
  LuType,
  LuArrowRight,
  LuTrash2,
  LuX,
} from "react-icons/lu";
import { DRAWING_COLORS } from "../lib/drawing";

export type DrawingTool = "select" | "rectangle" | "textbox" | "arrow";

interface Props {
  activeTool: DrawingTool;
  onToolChange: (tool: DrawingTool) => void;
  activeColor: string;
  onColorChange: (color: string) => void;
  selectedCount: number;
  onDeleteSelected: () => void;
  onClose: () => void;
}

export function DrawingToolbar({
  activeTool,
  onToolChange,
  activeColor,
  onColorChange,
  selectedCount,
  onDeleteSelected,
  onClose,
}: Props) {
  const [showColorPicker, setShowColorPicker] = useState(false);

  const tools: { id: DrawingTool; icon: React.ReactNode; label: string; shortcut: string }[] = [
    { id: "select", icon: <LuMousePointer size={18} />, label: "Select", shortcut: "V" },
    { id: "rectangle", icon: <LuSquare size={18} />, label: "Rectangle", shortcut: "R" },
    { id: "textbox", icon: <LuType size={18} />, label: "Text Box", shortcut: "T" },
    { id: "arrow", icon: <LuArrowRight size={18} />, label: "Arrow", shortcut: "A" },
  ];

  const handleToolClick = useCallback((tool: DrawingTool) => {
    onToolChange(tool);
  }, [onToolChange]);

  return (
    <div className="absolute left-16 top-4 z-30 flex items-center gap-1 rounded-lg border border-slate-700/60 bg-slate-900/95 backdrop-blur px-2 py-1.5 shadow-lg">
      {/* Drawing Tools */}
      {tools.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`w-8 h-8 grid place-items-center rounded-md border transition-colors ${
            activeTool === tool.id
              ? "bg-blue-600 border-blue-400 text-white"
              : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
          }`}
          onClick={() => handleToolClick(tool.id)}
          title={`${tool.label} (${tool.shortcut})`}
        >
          {tool.icon}
        </button>
      ))}

      {/* Separator */}
      <div className="w-px h-6 bg-slate-600 mx-1" />

      {/* Color Picker */}
      <div className="relative">
        <button
          type="button"
          className="w-8 h-8 grid place-items-center rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700"
          onClick={() => setShowColorPicker(!showColorPicker)}
          title="Color"
        >
          <div
            className="w-5 h-5 rounded-sm border border-slate-500"
            style={{ backgroundColor: activeColor }}
          />
        </button>
        {showColorPicker && (
          <div className="absolute top-full left-0 mt-1 p-2 rounded-lg border border-slate-700 bg-slate-900 shadow-lg grid grid-cols-3 gap-1 min-w-[100px]">
            {DRAWING_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`w-6 h-6 rounded-sm border-2 transition-transform hover:scale-110 ${
                  activeColor === color ? "border-white" : "border-transparent"
                }`}
                style={{ backgroundColor: color }}
                onClick={() => {
                  onColorChange(color);
                  setShowColorPicker(false);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Separator */}
      <div className="w-px h-6 bg-slate-600 mx-1" />

      {/* Delete Selected */}
      <button
        type="button"
        className={`w-8 h-8 grid place-items-center rounded-md border transition-colors ${
          selectedCount > 0
            ? "bg-red-900/50 border-red-700 text-red-400 hover:bg-red-900"
            : "bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed"
        }`}
        onClick={selectedCount > 0 ? onDeleteSelected : undefined}
        disabled={selectedCount === 0}
        title={selectedCount > 0 ? `Delete ${selectedCount} selected (Del)` : "Delete selected"}
      >
        <LuTrash2 size={18} />
      </button>

      {/* Selection count */}
      {selectedCount > 0 && (
        <span className="text-xs text-slate-400 px-1">{selectedCount}</span>
      )}

      {/* Separator */}
      <div className="w-px h-6 bg-slate-600 mx-1" />

      {/* Close Drawing Mode */}
      <button
        type="button"
        className="w-8 h-8 grid place-items-center rounded-md border bg-slate-800 border-slate-700 text-slate-300 hover:bg-red-900/50 hover:border-red-700 hover:text-red-400"
        onClick={onClose}
        title="Exit Drawing Mode (Esc)"
      >
        <LuX size={18} />
      </button>
    </div>
  );
}

export default DrawingToolbar;
