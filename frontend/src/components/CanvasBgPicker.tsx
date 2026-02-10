import React, { useState, useRef, useEffect } from "react";
import { LuPaintBucket } from "react-icons/lu";

const PRESETS = [
  { color: "#080810", label: "Default" },
  { color: "#0f172a", label: "Slate dark" },
  { color: "#1e293b", label: "Slate" },
  { color: "#ffffff", label: "White" },
  { color: "#f8fafc", label: "Off-white" },
  { color: "#f1f5f9", label: "Light gray" },
];

export function isLightColor(hex: string): boolean {
  const c = hex.replace("#", "");
  const r = parseInt(c.substring(0, 2), 16) / 255;
  const g = parseInt(c.substring(2, 4), 16) / 255;
  const b = parseInt(c.substring(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.5;
}

interface Props {
  color: string;
  onChange: (color: string) => void;
}

export default function CanvasBgPicker({ color, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        title="Canvas background color"
        style={{
          borderRadius: 0,
          border: "1px solid rgba(148,163,184,0.1)",
          background: "rgba(6,6,14,0.8)",
          color: "#64748b",
          padding: "3px 6px",
          fontSize: 11,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        <LuPaintBucket size={12} />
        <span
          style={{
            width: 10, height: 10, borderRadius: 0,
            background: color,
            border: "1px solid rgba(148,163,184,0.2)",
          }}
        />
      </button>
      {open && (
        <div
          style={{
            position: "absolute",
            bottom: "calc(100% + 6px)",
            left: 0,
            background: "#0d0d1a",
            border: "1px solid rgba(148,163,184,0.1)",
            borderRadius: 0,
            padding: 8,
            zIndex: 50,
            width: 200,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
            {PRESETS.map((p) => (
              <button
                key={p.color}
                type="button"
                title={p.label}
                onClick={() => { onChange(p.color); setOpen(false); }}
                style={{
                  width: 24, height: 24, borderRadius: 0, cursor: "pointer",
                  background: p.color,
                  border: color === p.color
                    ? "2px solid #38bdf8"
                    : "1px solid rgba(148,163,184,0.15)",
                }}
              />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="color"
              value={color}
              onChange={(e) => onChange(e.target.value)}
              style={{ width: 28, height: 22, padding: 0, border: "none", cursor: "pointer", background: "transparent" }}
            />
            <span style={{ fontSize: 9, color: "#64748b" }}>{color}</span>
            <button
              type="button"
              onClick={() => { onChange("#080810"); setOpen(false); }}
              style={{
                marginLeft: "auto", fontSize: 9, color: "#64748b",
                background: "transparent", border: "1px solid rgba(148,163,184,0.1)",
                borderRadius: 0, padding: "2px 6px", cursor: "pointer",
              }}
            >
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
