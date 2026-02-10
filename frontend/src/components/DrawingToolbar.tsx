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
  LuCircle,
  LuStar,
  LuMonitor,
  LuMinus,
  LuArrowLeftRight,
  LuSend,
  LuLayers,
  LuChevronUp,
  LuChevronDown,
} from "react-icons/lu";
import {
  DRAWING_COLORS,
  SHAPE_PRESETS,
  LINE_VARIANTS,
  getShapePreviewPath,
  type ShapePresetType,
  type LineVariantType,
  type ShapePresetDefinition,
} from "../lib/drawing";

export type DrawingTool = "select" | "rectangle" | "textbox" | "arrow" | "shape" | "line";

interface Props {
  activeTool: DrawingTool;
  onToolChange: (tool: DrawingTool) => void;
  activeColor: string;
  onColorChange: (color: string) => void;
  selectedCount: number;
  onDeleteSelected: () => void;
  onClose: () => void;
  // Shape picker
  activeShape?: ShapePresetType;
  onShapeChange?: (shape: ShapePresetType) => void;
  // Line variant picker
  activeLineVariant?: LineVariantType;
  onLineVariantChange?: (variant: LineVariantType) => void;
  // Arrange functions
  onSendToBack?: () => void;
  onBringToFront?: () => void;
  onSendBackward?: () => void;
  onBringForward?: () => void;
}

// Shape category icons for display
const categoryIcons: Record<string, React.ReactNode> = {
  basic: <LuCircle size={14} />,
  it: <LuMonitor size={14} />,
  broadcast: <LuStar size={14} />,
  symbol: <LuStar size={14} />,
};


// Line variant preview component
function LineVariantPreview({ variant, color }: { variant: LineVariantType; color: string }) {
  const def = LINE_VARIANTS.find((v) => v.type === variant);
  const dashed = def?.dashed;
  const hasStartHead = def?.hasStartHead;
  const hasEndHead = def?.hasEndHead;
  const curved = def?.curved;

  if (variant === "elbow" || variant === "elbow-arrow") {
    return (
      <svg width={18} height={18} viewBox="0 0 18 18">
        <path
          d={`M 3 3 L 3 10 L 15 10`}
          stroke={color}
          strokeWidth={2}
          fill="none"
          strokeDasharray={dashed ? "3 2" : undefined}
        />
        {hasEndHead && (
          <polygon points="15,10 11,7 11,13" fill={color} />
        )}
      </svg>
    );
  }

  if (curved) {
    return (
      <svg width={18} height={18} viewBox="0 0 18 18">
        <path
          d={`M 3 12 Q 9 2 15 12`}
          stroke={color}
          strokeWidth={2}
          fill="none"
        />
        {hasEndHead && (
          <polygon points="15,12 12,8 11,13" fill={color} />
        )}
      </svg>
    );
  }

  return (
    <svg width={18} height={18} viewBox="0 0 18 18">
      <line
        x1={3}
        y1={9}
        x2={hasEndHead ? 12 : 15}
        y2={9}
        stroke={color}
        strokeWidth={2}
        strokeDasharray={dashed ? "3 2" : undefined}
      />
      {hasStartHead && (
        <polygon points="3,9 7,6 7,12" fill={color} />
      )}
      {hasEndHead && (
        <polygon points="15,9 11,6 11,12" fill={color} />
      )}
    </svg>
  );
}

export function DrawingToolbar({
  activeTool,
  onToolChange,
  activeColor,
  onColorChange,
  selectedCount,
  onDeleteSelected,
  onClose,
  activeShape = "circle",
  onShapeChange,
  activeLineVariant = "arrow",
  onLineVariantChange,
  onSendToBack,
  onBringToFront,
  onSendBackward,
  onBringForward,
}: Props) {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showShapePicker, setShowShapePicker] = useState(false);
  const [showLinePicker, setShowLinePicker] = useState(false);
  const [shapeCategory, setShapeCategory] = useState<"basic" | "it" | "broadcast" | "symbol">("basic");

  const tools: { id: DrawingTool; icon: React.ReactNode; label: string; shortcut: string }[] = [
    { id: "select", icon: <LuMousePointer size={18} />, label: "Select", shortcut: "V" },
    { id: "rectangle", icon: <LuSquare size={18} />, label: "Rectangle", shortcut: "R" },
    { id: "shape", icon: <LuCircle size={18} />, label: "Shapes", shortcut: "S" },
    { id: "textbox", icon: <LuType size={18} />, label: "Text Box", shortcut: "T" },
    { id: "arrow", icon: <LuArrowRight size={18} />, label: "Arrow", shortcut: "A" },
    { id: "line", icon: <LuMinus size={18} />, label: "Lines", shortcut: "L" },
  ];

  const handleToolClick = useCallback((tool: DrawingTool) => {
    onToolChange(tool);
    // Show picker when clicking shape or line tools
    if (tool === "shape") {
      setShowShapePicker(true);
      setShowLinePicker(false);
      setShowColorPicker(false);
    } else if (tool === "line") {
      setShowLinePicker(true);
      setShowShapePicker(false);
      setShowColorPicker(false);
    } else {
      setShowShapePicker(false);
      setShowLinePicker(false);
    }
  }, [onToolChange]);

  const filteredShapes = SHAPE_PRESETS.filter((s) => s.category === shapeCategory);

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
          onClick={() => {
            setShowColorPicker(!showColorPicker);
            setShowShapePicker(false);
            setShowLinePicker(false);
          }}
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

      {/* Arrange Buttons (only when items selected) */}
      {selectedCount > 0 && (
        <>
          <button
            type="button"
            className="w-8 h-8 grid place-items-center rounded-md border bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            onClick={onSendToBack}
            title="Send to Back"
          >
            <LuSend size={16} className="rotate-180" />
          </button>
          <button
            type="button"
            className="w-8 h-8 grid place-items-center rounded-md border bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            onClick={onSendBackward}
            title="Send Backward"
          >
            <LuChevronDown size={18} />
          </button>
          <button
            type="button"
            className="w-8 h-8 grid place-items-center rounded-md border bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            onClick={onBringForward}
            title="Bring Forward"
          >
            <LuChevronUp size={18} />
          </button>
          <button
            type="button"
            className="w-8 h-8 grid place-items-center rounded-md border bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            onClick={onBringToFront}
            title="Bring to Front"
          >
            <LuSend size={16} />
          </button>
          <div className="w-px h-6 bg-slate-600 mx-1" />
        </>
      )}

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

      {/* Shape Picker Dropdown */}
      {showShapePicker && (
        <div className="absolute top-full left-0 mt-1 p-2 rounded-lg border border-slate-700 bg-slate-900 shadow-lg min-w-[280px]">
          {/* Category Tabs */}
          <div className="flex gap-1 mb-2 border-b border-slate-700 pb-2">
            {(["basic", "it", "broadcast", "symbol"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`px-2 py-1 text-xs rounded ${
                  shapeCategory === cat
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
                onClick={() => setShapeCategory(cat)}
              >
                {cat === "basic" ? "Basic" : cat === "it" ? "IT" : cat === "broadcast" ? "Broadcast" : "Symbols"}
              </button>
            ))}
          </div>
          {/* Shape Grid */}
          <div className="grid grid-cols-6 gap-1">
            {filteredShapes.map((shape) => (
              <button
                key={shape.type}
                type="button"
                className={`w-10 h-10 grid place-items-center rounded border transition-colors ${
                  activeShape === shape.type
                    ? "bg-blue-600 border-blue-400"
                    : "bg-slate-800 border-slate-700 hover:bg-slate-700"
                }`}
                onClick={() => {
                  onShapeChange?.(shape.type);
                  setShowShapePicker(false);
                }}
                title={shape.label}
              >
                <svg width={16} height={16} viewBox="0 0 16 16">
                  <path
                    d={getShapePreviewPath(shape.type)}
                    stroke={activeColor}
                    strokeWidth={1.5}
                    fill="none"
                  />
                </svg>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Line/Arrow Variant Picker Dropdown */}
      {showLinePicker && (
        <div className="absolute top-full left-0 mt-1 p-2 rounded-lg border border-slate-700 bg-slate-900 shadow-lg min-w-[200px]">
          <div className="text-xs text-slate-400 mb-2">Line & Arrow Styles</div>
          <div className="grid grid-cols-3 gap-1">
            {LINE_VARIANTS.map((variant) => (
              <button
                key={variant.type}
                type="button"
                className={`w-14 h-10 grid place-items-center rounded border transition-colors ${
                  activeLineVariant === variant.type
                    ? "bg-blue-600 border-blue-400"
                    : "bg-slate-800 border-slate-700 hover:bg-slate-700"
                }`}
                onClick={() => {
                  onLineVariantChange?.(variant.type);
                  setShowLinePicker(false);
                }}
                title={variant.label}
              >
                <LineVariantPreview variant={variant.type} color={activeColor} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default DrawingToolbar;
