// frontend/src/components/modals/CreateProjectModal.tsx
/**
 * CreateProjectModal - Simple dialog for creating new projects.
 * Just asks for a project name and creates it.
 */

import React, { useEffect, useState } from "react";

export type SourceOfTruth = "netbox" | "sotdb";

export type CreateProjectResult = {
  name: string;
  source: SourceOfTruth;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onConfirm: (name: string, source: SourceOfTruth) => void;
  defaultName?: string;
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  background: "#1e293b",
  border: "2px solid #334155",
  borderRadius: 6,
  color: "#e2e8f0",
  fontSize: 14,
  boxSizing: "border-box",
  outline: "none",
};

const btnPrimary: React.CSSProperties = {
  padding: "8px 16px",
  borderRadius: 6,
  border: "none",
  background: "#3b82f6",
  color: "#fff",
  cursor: "pointer",
  fontSize: 13,
};

const btnSecondary: React.CSSProperties = {
  padding: "8px 16px",
  borderRadius: 6,
  border: "1px solid #475569",
  background: "transparent",
  color: "#94a3b8",
  cursor: "pointer",
  fontSize: 13,
};

export default function CreateProjectModal({
  open,
  onClose,
  onConfirm,
  defaultName = "Untitled Project",
}: Props) {
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (open) {
      setName(defaultName);
    }
  }, [open, defaultName]);

  const handleCreate = () => {
    if (!name.trim()) return;
    onConfirm(name.trim(), "sotdb");
  };

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 80,
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        style={{
          width: 420,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 20,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h3 style={{ margin: 0, color: "#e2e8f0" }}>Create New Project</h3>
          <button
            onClick={onClose}
            style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 18 }}
          >
            &#10005;
          </button>
        </div>

        {/* Body */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ display: "block", marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
            Project Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter project name"
            autoFocus
            style={inputStyle}
            onFocus={(e) => { e.currentTarget.style.borderColor = "#3b82f6"; }}
            onBlur={(e) => { e.currentTarget.style.borderColor = "#334155"; }}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
            }}
          />
        </div>

        {/* Footer */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button onClick={onClose} style={btnSecondary}>
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={!name.trim()}
            style={{
              ...btnPrimary,
              opacity: name.trim() ? 1 : 0.5,
              cursor: name.trim() ? "pointer" : "not-allowed",
            }}
          >
            Create Project
          </button>
        </div>
      </div>
    </div>
  );
}
