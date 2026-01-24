// frontend/src/components/modals/CreateProjectModal.tsx
/**
 * CreateProjectModal - Modal for creating new projects with source selection.
 *
 * Allows users to:
 * - Name their project
 * - Choose between NetBox or SoT-DB as the source of truth
 */

import React, { useState } from "react";

export type SourceOfTruth = "netbox" | "sotdb";

type Props = {
  open: boolean;
  onClose: () => void;
  onConfirm: (name: string, source: SourceOfTruth) => void;
  defaultName?: string;
};

export default function CreateProjectModal({
  open,
  onClose,
  onConfirm,
  defaultName = "Untitled Project",
}: Props) {
  const [name, setName] = useState(defaultName);
  const [source, setSource] = useState<SourceOfTruth>("netbox");

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onConfirm(name.trim(), source);
    setName(defaultName);
    setSource("netbox");
  };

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
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          width: 480,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 20,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h3 style={{ margin: 0, color: "#e2e8f0" }}>Create New Project</h3>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#94a3b8",
              cursor: "pointer",
              fontSize: 18,
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
              Project Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter project name"
              autoFocus
              style={{
                width: "100%",
                padding: "10px 12px",
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 6,
                color: "#e2e8f0",
                fontSize: 14,
              }}
            />
          </div>

          <div style={{ marginBottom: 20 }}>
            <label style={{ display: "block", marginBottom: 10, color: "#94a3b8", fontSize: 13 }}>
              Source of Truth
            </label>
            <div style={{ display: "flex", gap: 12 }}>
              <label
                style={{
                  flex: 1,
                  padding: 14,
                  background: source === "netbox" ? "#1e3a5f" : "#1e293b",
                  border: source === "netbox" ? "2px solid #3b82f6" : "1px solid #334155",
                  borderRadius: 8,
                  cursor: "pointer",
                  transition: "all 0.15s",
                }}
              >
                <input
                  type="radio"
                  name="source"
                  value="netbox"
                  checked={source === "netbox"}
                  onChange={() => setSource("netbox")}
                  style={{ display: "none" }}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 4,
                      background: "#3b82f6",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#fff",
                    }}
                  >
                    NB
                  </div>
                  <span style={{ color: "#e2e8f0", fontWeight: 500 }}>NetBox</span>
                </div>
                <p style={{ margin: 0, color: "#64748b", fontSize: 12, lineHeight: 1.4 }}>
                  Use external NetBox instance for infrastructure data. Requires NetBox connection.
                </p>
              </label>

              <label
                style={{
                  flex: 1,
                  padding: 14,
                  background: source === "sotdb" ? "#134e4a" : "#1e293b",
                  border: source === "sotdb" ? "2px solid #14b8a6" : "1px solid #334155",
                  borderRadius: 8,
                  cursor: "pointer",
                  transition: "all 0.15s",
                }}
              >
                <input
                  type="radio"
                  name="source"
                  value="sotdb"
                  checked={source === "sotdb"}
                  onChange={() => setSource("sotdb")}
                  style={{ display: "none" }}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 4,
                      background: "#14b8a6",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 11,
                      fontWeight: 600,
                      color: "#fff",
                    }}
                  >
                    SoT
                  </div>
                  <span style={{ color: "#e2e8f0", fontWeight: 500 }}>SoT-DB</span>
                </div>
                <p style={{ margin: 0, color: "#64748b", fontSize: 12, lineHeight: 1.4 }}>
                  Use Leonardo's built-in database. No external dependencies required.
                </p>
              </label>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "1px solid #475569",
                background: "transparent",
                color: "#94a3b8",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "none",
                background: name.trim() ? "#3b82f6" : "#475569",
                color: "#fff",
                cursor: name.trim() ? "pointer" : "not-allowed",
                fontSize: 13,
              }}
            >
              Create Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
