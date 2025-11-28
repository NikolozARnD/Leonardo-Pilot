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
    const expandedHeight = toSize(height) || "22rem";
    if (isCollapsed) {
      return (
        <div
          className="flex-shrink-0 h-6 bg-slate-950/80 border-t border-slate-800 flex items-center justify-center text-[11px] text-slate-300"
          style={{ height: collapsedThickness }}
        >
          <button
            type="button"
            onClick={onToggle}
            aria-label={title ? `Expand ${title}` : "Expand panel"}
            aria-expanded={!isCollapsed}
            className="flex items-center gap-2 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200"
          >
            ▼
            {title && <span className="text-[11px] uppercase tracking-wide">{title}</span>}
          </button>
        </div>
      );
    }

    return (
      <div className="flex-shrink-0 relative" style={{ height: expandedHeight }}>
        <button
          type="button"
          onClick={onToggle}
          aria-label={title ? `Collapse ${title}` : "Collapse panel"}
          aria-expanded={!isCollapsed}
          className="absolute right-3 top-2 z-10 w-8 h-8 grid place-items-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
        >
          ▲
        </button>
        <div className="h-full overflow-hidden pr-3 pt-3">{children}</div>
      </div>
    );
  }

  const expandedWidth = toSize(width) || (side === "left" ? "18rem" : "22rem");
  const handleClasses =
    "flex-shrink-0 flex items-center justify-center bg-slate-950/70 text-slate-200" +
    (side === "left" ? " border-r border-slate-700/60" : " border-l border-slate-700/60");

  if (isCollapsed) {
    return (
      <div className={handleClasses} style={{ width: collapsedThickness }}>
        <button
          type="button"
          onClick={onToggle}
          aria-label={title ? `Expand ${title}` : "Expand panel"}
          aria-expanded={!isCollapsed}
          className="w-6 h-10 flex items-center justify-center rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800"
        >
          {side === "left" ? "▶" : "◀"}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`relative flex-shrink-0 h-full bg-slate-950/60 ${
        side === "left" ? "border-r" : "border-l"
      } border-slate-700/60`}
      style={{ width: expandedWidth }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-label={title ? `Collapse ${title}` : "Collapse panel"}
        aria-expanded={!isCollapsed}
        className={`absolute top-2 ${side === "left" ? "right-1" : "left-1"} z-10 w-7 h-7 grid place-items-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800`}
      >
        {side === "left" ? "◀" : "▶"}
      </button>
      <div className="h-full overflow-hidden">
        {children}
      </div>
    </div>
  );
}

export default CollapsiblePanel;
