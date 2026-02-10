// frontend/src/components/modals/SotDbEditModal.tsx
/**
 * Generic edit modal for SoT-DB entities.
 * Persistent: only closes via the X button, NOT by clicking the backdrop.
 */
import React, { useCallback, useEffect, useState } from "react";

export interface EditField {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "textarea" | "boolean" | "color";
  options?: { label: string; value: string | number }[];
  required?: boolean;
  placeholder?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  fields: EditField[];
  initialValues: Record<string, any>;
  onSubmit: (values: Record<string, any>) => Promise<void>;
  extraContent?: React.ReactNode;
}

export default function SotDbEditModal({
  open,
  onClose,
  title,
  fields,
  initialValues,
  onSubmit,
  extraContent,
}: Props) {
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync initialValues when modal opens or entity changes
  useEffect(() => {
    if (open) {
      const v: Record<string, any> = {};
      for (const f of fields) {
        v[f.key] = initialValues[f.key] ?? (f.type === "boolean" ? false : f.type === "number" ? "" : "");
      }
      setValues(v);
      setError(null);
    }
  }, [open, initialValues, fields]);

  const handleChange = useCallback((key: string, val: any) => {
    setValues((prev) => ({ ...prev, [key]: val }));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      // Build update payload with only changed fields
      const payload: Record<string, any> = {};
      for (const f of fields) {
        const newVal = values[f.key];
        const oldVal = initialValues[f.key];
        // Normalise for comparison: select options that are numbers become
        // strings in the DOM, so compare as strings.
        const normNew = newVal === "" || newVal == null ? "" : String(newVal);
        const normOld = oldVal === "" || oldVal == null ? "" : String(oldVal);
        if (normNew === normOld) continue;

        if (f.type === "number") {
          payload[f.key] = newVal === "" || newVal == null ? null : Number(newVal);
        } else if (f.type === "select") {
          // For selects with numeric option values (e.g. FK ids), send number or null
          const hasNumericOptions = f.options?.some((o) => typeof o.value === "number");
          if (newVal === "" || newVal == null) {
            // Send empty string for string selects (e.g. subdevice_role) so the
            // backend can clear the value; send null for numeric FK selects.
            payload[f.key] = hasNumericOptions ? null : "";
          } else if (hasNumericOptions) {
            payload[f.key] = Number(newVal);
          } else {
            payload[f.key] = newVal;
          }
        } else {
          if (newVal !== "" && newVal !== undefined) {
            payload[f.key] = newVal;
          }
        }
      }
      if (Object.keys(payload).length === 0) {
        onClose();
        return;
      }
      await onSubmit(payload);
      onClose();
    } catch (e: any) {
      setError(e?.message || "Failed to save changes");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 12px",
    background: "#0f172a",
    border: "1px solid #334155",
    borderRadius: 6,
    color: "#e2e8f0",
    fontSize: 13,
    boxSizing: "border-box",
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.55)",
      }}
      /* Persistent: do NOT close on backdrop click */
    >
      <div
        style={{
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          width: extraContent ? 800 : 560,
          maxHeight: "80vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(0,0,0,.4)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 20px",
            borderBottom: "1px solid #1e293b",
          }}
        >
          <h3 style={{ margin: 0, color: "#e2e8f0", fontSize: 16 }}>{title}</h3>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#64748b",
              cursor: "pointer",
              fontSize: 20,
              lineHeight: 1,
              padding: "4px 8px",
            }}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px 20px", overflowY: "auto", flex: 1 }}>
          {error && (
            <div
              style={{
                padding: "8px 12px",
                marginBottom: 12,
                background: "#450a0a",
                border: "1px solid #991b1b",
                borderRadius: 6,
                color: "#fca5a5",
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {fields.map((field) => (
              <div key={field.key}>
                <label
                  style={{
                    display: "block",
                    marginBottom: 4,
                    color: "#94a3b8",
                    fontSize: 12,
                    fontWeight: 500,
                  }}
                >
                  {field.label}
                  {field.required && <span style={{ color: "#ef4444" }}> *</span>}
                </label>

                {field.type === "text" && (
                  <input
                    type="text"
                    value={values[field.key] ?? ""}
                    onChange={(e) => handleChange(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    style={inputStyle}
                  />
                )}

                {field.type === "number" && (
                  <input
                    type="number"
                    value={values[field.key] ?? ""}
                    onChange={(e) => handleChange(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    style={inputStyle}
                  />
                )}

                {field.type === "textarea" && (
                  <textarea
                    value={values[field.key] ?? ""}
                    onChange={(e) => handleChange(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    rows={3}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                )}

                {field.type === "select" && (() => {
                  const hasEmptyOption = (field.options || []).some((o) => o.value === "" || o.value == null);
                  return (
                    <select
                      value={values[field.key] ?? ""}
                      onChange={(e) => handleChange(field.key, e.target.value)}
                      style={inputStyle}
                    >
                      {!hasEmptyOption && <option value="">-- Select --</option>}
                      {(field.options || []).map((opt) => (
                        <option key={String(opt.value)} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  );
                })()}

                {field.type === "boolean" && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#e2e8f0", fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={!!values[field.key]}
                      onChange={(e) => handleChange(field.key, e.target.checked)}
                    />
                    {values[field.key] ? "Yes" : "No"}
                  </label>
                )}

                {field.type === "color" && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="text"
                      value={values[field.key] ?? ""}
                      onChange={(e) => handleChange(field.key, e.target.value.replace(/^#/, ""))}
                      placeholder="hex color (e.g. ff5733)"
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 6,
                        background: `#${(values[field.key] || "999").replace(/^#/, "")}`,
                        border: "1px solid #475569",
                        flexShrink: 0,
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>

          {extraContent}
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "12px 20px",
            borderTop: "1px solid #1e293b",
          }}
        >
          <button
            onClick={onClose}
            disabled={saving}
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
            onClick={handleSave}
            disabled={saving}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: saving ? "#475569" : "#3b82f6",
              color: "#fff",
              cursor: saving ? "not-allowed" : "pointer",
              fontSize: 13,
            }}
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
