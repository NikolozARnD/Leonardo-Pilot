import React, { useEffect, useState } from "react";
import type { Device } from "../lib/editor";
import type { CanvasLayerId } from "../state/editorSlice";
import { LAYER_META } from "../state/editorSlice";

type Props = {
  device: Device;
  onOpenInLayer?: (deviceId: string, layer: CanvasLayerId) => void;
  children: React.ReactNode;
};

export function DeviceNode({ device, onOpenInLayer, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = () => setMenuOpen(false);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [menuOpen]);

  return (
    <div
      className="relative"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
        setMenuPos({ x: e.clientX, y: e.clientY });
      }}
    >
      {children}

      {menuOpen && menuPos && (
        <div
          className="fixed z-50 w-48 rounded-lg border border-slate-700 bg-slate-900/95 text-slate-100 shadow-lg backdrop-blur"
          style={{ left: menuPos.x, top: menuPos.y }}
        >
          <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Open in…
          </div>
          <div className="flex flex-col">
            {LAYER_META.map((layer) => (
              <button
                key={layer.id}
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-800"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenInLayer?.(device.id, layer.id);
                  setMenuOpen(false);
                }}
              >
                <span className="font-medium">{layer.label}</span>
                <span className="text-[10px] text-slate-400">{layer.key}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
