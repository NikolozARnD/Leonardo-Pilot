import React from "react";

export type CollapsibleSide = "left" | "right" | "bottom";

export interface CollapsiblePanelProps {
  side: CollapsibleSide;
  title?: string;
  isCollapsed: boolean;
  onToggle: () => void;
  width?: number | string;
  height?: number | string;
  children: React.ReactNode;
}

const toSize = (value?: number | string) => {
  if (typeof value === "number") return `${value}px`;
  return value;
};

export function CollapsiblePanel({
  side,
  title,
  isCollapsed,
  onToggle,
  width,
  height,
  children,
}: CollapsiblePanelProps) {
  const collapsedThickness = 24;

  if (side === "bottom") {
    const expandedHeight = toSize(height) || "32rem";
    if (isCollapsed) {
      return (
        <div
          className="flex-shrink-0 border-t border-slate-800 bg-slate-900"
          style={{ height: collapsedThickness }}
        >
          <div className="flex h-full items-center justify-between px-2 text-[11px] text-slate-300">
            <span className="text-slate-400">{title}</span>
            <button
              type="button"
              onClick={onToggle}
              aria-label={title ? `Expand ${title}` : "Expand panel"}
              aria-expanded={!isCollapsed}
              className="rounded px-2 py-1 hover:bg-slate-800"
            >
              ▲
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        className="flex-shrink-0 flex flex-col border-t border-slate-800 bg-slate-900"
        style={{ height: expandedHeight }}
      >
        <div className="flex items-center justify-between px-2 py-1 text-xs border-b border-slate-800">
          <span className="text-slate-400">{title}</span>
          <button
            type="button"
            onClick={onToggle}
            aria-label={title ? `Collapse ${title}` : "Collapse panel"}
            aria-expanded={!isCollapsed}
            className="rounded px-1 py-0.5 hover:bg-slate-800"
          >
            ▼
          </button>
        </div>
        <div className="h-full overflow-hidden">{children}</div>
      </div>
    );
  }

  const expandedWidth = toSize(width) || (side === "left" ? "18rem" : "22rem");

  if (isCollapsed) {
    return (
      <div className="flex items-center" style={{ width: collapsedThickness }}>
        <button
          type="button"
          onClick={onToggle}
          aria-label={title ? `Expand ${title}` : "Expand panel"}
          aria-expanded={!isCollapsed}
          className={`h-24 w-4 flex items-center justify-center bg-slate-900 border border-slate-800 text-xs ${
            side === "left" ? "rounded-r" : "rounded-l"
          }`}
        >
          {side === "left" ? "▶" : "◀"}
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full border-slate-800 border-l border-r bg-slate-900"
      style={{ width: expandedWidth }}
    >
      <div className="flex items-center justify-between px-2 py-1 text-xs border-b border-slate-800">
        <span className="text-slate-400">{title}</span>
        <button
          type="button"
          className="rounded px-1 py-0.5 hover:bg-slate-800"
          onClick={onToggle}
          aria-label={title ? `Collapse ${title}` : "Collapse panel"}
          aria-expanded={!isCollapsed}
        >
          {side === "left" ? "◀" : "▶"}
        </button>
      </div>
      <div className="flex-1 overflow-hidden">{children}</div>
    </div>
  );
}

export default CollapsiblePanel;
