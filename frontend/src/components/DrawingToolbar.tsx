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

// Get SVG path for shape preview
function getShapePreviewPath(shapeType: ShapePresetType): string {
  const size = 16;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 2;

  switch (shapeType) {
    case "circle":
      return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r}`;
    case "ellipse":
      return `M ${cx} ${cy - r * 0.7} A ${r} ${r * 0.7} 0 1 1 ${cx} ${cy + r * 0.7} A ${r} ${r * 0.7} 0 1 1 ${cx} ${cy - r * 0.7}`;
    case "triangle":
      return `M ${cx} 2 L ${size - 2} ${size - 2} L 2 ${size - 2} Z`;
    case "pentagon":
      return createPolygonPath(cx, cy, r, 5);
    case "hexagon":
      return createPolygonPath(cx, cy, r, 6);
    case "octagon":
      return createPolygonPath(cx, cy, r, 8);
    case "star":
      return createStarPath(cx, cy, r, r * 0.4, 5);
    case "star6":
      return createStarPath(cx, cy, r, r * 0.5, 6);
    case "diamond":
      return `M ${cx} 2 L ${size - 2} ${cy} L ${cx} ${size - 2} L 2 ${cy} Z`;
    case "cross":
      return `M 5 2 L 11 2 L 11 5 L 14 5 L 14 11 L 11 11 L 11 14 L 5 14 L 5 11 L 2 11 L 2 5 L 5 5 Z`;
    case "plus":
      return `M 6 2 L 10 2 L 10 6 L 14 6 L 14 10 L 10 10 L 10 14 L 6 14 L 6 10 L 2 10 L 2 6 L 6 6 Z`;
    case "heart":
      return `M 8 14 C 3 10 2 6 4 4 C 6 2 8 4 8 5 C 8 4 10 2 12 4 C 14 6 13 10 8 14`;
    // IT/Broadcast equipment - simplified icons
    case "monitor":
      return `M 2 3 L 14 3 L 14 11 L 2 11 Z M 6 11 L 10 11 L 10 14 L 6 14 Z`;
    case "laptop":
      return `M 3 4 L 13 4 L 13 10 L 3 10 Z M 1 11 L 15 11 L 15 13 L 1 13 Z`;
    case "desktop":
      return `M 4 2 L 12 2 L 12 10 L 4 10 Z M 2 11 L 14 11 L 14 14 L 2 14 Z`;
    case "server":
      return `M 2 2 L 14 2 L 14 6 L 2 6 Z M 2 7 L 14 7 L 14 11 L 2 11 Z M 2 12 L 14 12 L 14 14 L 2 14 Z`;
    case "rack":
      return `M 3 1 L 13 1 L 13 15 L 3 15 Z M 4 3 L 12 3 M 4 6 L 12 6 M 4 9 L 12 9 M 4 12 L 12 12`;
    case "router":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 L 6 7 L 6 9 L 4 9 Z`;
    case "switch":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 A 1 1 0 1 1 4 9 A 1 1 0 1 1 4 7`;
    case "keyboard":
      return `M 1 6 L 15 6 L 15 12 L 1 12 Z M 3 8 L 5 8 M 6 8 L 8 8 M 9 8 L 11 8`;
    case "mouse":
      return `M 8 2 C 5 2 3 4 3 7 L 3 10 C 3 13 5 14 8 14 C 11 14 13 13 13 10 L 13 7 C 13 4 11 2 8 2 M 8 2 L 8 6`;
    case "usb":
      return `M 5 2 L 11 2 L 11 4 L 5 4 Z M 6 4 L 6 14 L 10 14 L 10 4`;
    case "hdmi":
      return `M 3 4 L 13 4 L 14 6 L 14 10 L 13 12 L 3 12 L 2 10 L 2 6 Z`;
    case "hdd":
      return `M 2 4 L 14 4 L 14 12 L 2 12 Z M 10 7 A 2 2 0 1 1 10 9 A 2 2 0 1 1 10 7`;
    case "ssd":
      return `M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 7 L 8 7 L 8 9 L 4 9 Z`;
    case "cloud":
      return `M 4 10 C 2 10 1 9 1 7 C 1 5 3 4 5 4 C 5 3 7 2 9 2 C 12 2 14 4 14 7 C 15 7 15 9 14 10 Z`;
    case "printer":
      return `M 4 2 L 12 2 L 12 5 L 4 5 Z M 2 5 L 14 5 L 14 11 L 2 11 Z M 4 11 L 12 11 L 12 14 L 4 14 Z`;
    case "phone":
      return `M 5 1 L 11 1 L 11 15 L 5 15 Z M 7 13 L 9 13`;
    case "tablet":
      return `M 3 2 L 13 2 L 13 14 L 3 14 Z M 7 12 L 9 12`;
    case "broadcast-camera":
      return `M 2 4 L 10 4 L 10 12 L 2 12 Z M 10 6 L 14 4 L 14 12 L 10 10`;
    case "broadcast-monitor":
      return `M 1 3 L 15 3 L 15 11 L 1 11 Z M 3 5 A 1 1 0 1 1 5 5 L 3 7`;
    case "speaker":
      return `M 6 3 L 4 3 L 4 13 L 6 13 L 10 15 L 10 1 Z M 12 5 Q 14 8 12 11`;
    case "microphone":
      return `M 5 2 L 11 2 L 11 8 C 11 10 9 11 8 11 C 7 11 5 10 5 8 Z M 8 11 L 8 14 M 5 14 L 11 14`;
    case "camera":
      return `M 8 4 A 4 4 0 1 1 8 12 A 4 4 0 1 1 8 4 M 2 4 L 4 2 L 6 4`;
    case "headphones":
      return `M 3 8 C 3 4 5 2 8 2 C 11 2 13 4 13 8 M 2 8 L 2 12 L 4 12 L 4 8 Z M 12 8 L 12 12 L 14 12 L 14 8 Z`;
    case "mixer":
      return `M 2 3 L 14 3 L 14 13 L 2 13 Z M 4 5 L 4 11 M 8 5 L 8 11 M 12 5 L 12 11`;
    case "antenna":
      return `M 8 6 L 8 14 M 4 2 L 8 6 L 12 2 M 6 4 L 8 6 L 10 4`;
    case "satellite":
      return `M 6 6 A 6 6 0 0 1 12 12 M 4 8 A 8 8 0 0 1 10 14 M 2 10 A 10 10 0 0 1 8 14`;
    case "checkmark":
      return `M 2 8 L 6 12 L 14 3`;
    case "xmark":
      return `M 3 3 L 13 13 M 13 3 L 3 13`;
    case "warning":
      return `M 8 2 L 14 14 L 2 14 Z M 8 6 L 8 10 M 8 12 L 8 12.5`;
    case "info":
      return `M 8 3 A 5 5 0 1 1 8 13 A 5 5 0 1 1 8 3 M 8 6 L 8 6.5 M 8 8 L 8 11`;
    case "question":
      return `M 8 3 A 5 5 0 1 1 8 13 A 5 5 0 1 1 8 3 M 6 6 Q 6 4 8 4 Q 10 4 10 6 Q 10 7 8 8 L 8 9 M 8 11 L 8 11.5`;
    case "power":
      return `M 8 2 L 8 8 M 4 4 A 6 6 0 1 0 12 4`;
    default:
      return `M 2 2 L 14 2 L 14 14 L 2 14 Z`;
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
