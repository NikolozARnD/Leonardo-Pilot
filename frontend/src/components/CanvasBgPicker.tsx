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
          borderRadius: 6,
          border: "1px solid rgba(148,163,184,0.12)",
          background: open ? "rgba(30,41,59,0.9)" : "rgba(15,23,42,0.7)",
          color: "#94a3b8",
          padding: "3px 7px",
          fontSize: 11,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: 5,
          transition: "all 150ms ease",
        }}
      >
        <LuPaintBucket size={12} />
        <span
          style={{
            width: 10, height: 10, borderRadius: 3,
            background: color,
            border: "1px solid rgba(148,163,184,0.25)",
            boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
          }}
        />
      </button>
      {open && (
        <div
          style={{
            position: "absolute",
            bottom: "calc(100% + 8px)",
            left: 0,
            background: "rgba(15,23,42,0.95)",
            backdropFilter: "blur(16px)",
            border: "1px solid rgba(148,163,184,0.12)",
            borderRadius: 10,
            padding: 10,
            zIndex: 50,
            width: 210,
            boxShadow: "0 8px 32px rgba(0,0,0,0.4), 0 2px 8px rgba(0,0,0,0.2)",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
            {PRESETS.map((p) => (
              <button
                key={p.color}
                type="button"
                title={p.label}
                onClick={() => { onChange(p.color); setOpen(false); }}
                style={{
                  width: 26, height: 26, borderRadius: 6, cursor: "pointer",
                  background: p.color,
                  border: color === p.color
                    ? "2px solid #38bdf8"
                    : "1px solid rgba(148,163,184,0.15)",
                  boxShadow: color === p.color
                    ? "0 0 8px rgba(56,189,248,0.3)"
                    : "0 1px 3px rgba(0,0,0,0.2)",
                  transition: "all 150ms ease",
                }}
              />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, paddingTop: 4, borderTop: "1px solid rgba(148,163,184,0.08)" }}>
            <input
              type="color"
              value={color}
              onChange={(e) => onChange(e.target.value)}
              style={{ width: 28, height: 22, padding: 0, border: "none", cursor: "pointer", background: "transparent", borderRadius: 4 }}
            />
            <span style={{ fontSize: 9, color: "#64748b", fontFamily: "monospace" }}>{color}</span>
            <button
              type="button"
              onClick={() => { onChange("#080810"); setOpen(false); }}
              style={{
                marginLeft: "auto", fontSize: 9, color: "#94a3b8",
                background: "rgba(30,41,59,0.6)", border: "1px solid rgba(148,163,184,0.12)",
                borderRadius: 4, padding: "2px 8px", cursor: "pointer",
                transition: "all 150ms ease",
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
