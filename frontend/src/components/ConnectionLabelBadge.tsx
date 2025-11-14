// frontend/src/components/ConnectionLabelBadge.tsx
import React from "react";

type Props = {
  x: number;
  y: number;
  label?: string | null;
};

export default function ConnectionLabelBadge({ x, y, label }: Props) {
  if (!label) return null;
  // Absolute overlay; tweak styles to match your canvas theme
  return (
    <div
      style={{
        position: "absolute",
        left: x - 18,
        top: y - 10,
        pointerEvents: "none",
        zIndex: 20,
        fontSize: 10,
        fontWeight: 600,
        padding: "2px 6px",
        borderRadius: 6,
        background: "rgba(15,23,42,0.85)", // slate-900/85
        color: "#e2e8f0", // slate-200
        boxShadow: "0 1px 2px rgba(0,0,0,0.4)",
      }}
    >
      {label}
    </div>
  );
}
