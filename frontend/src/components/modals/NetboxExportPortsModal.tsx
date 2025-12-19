// frontend/src/components/NetboxExportModal.tsx
import React, { useEffect, useState } from "react";
import {
  prepareNetboxDevice,
  createNetboxDeviceFromPayload,
} from "../../lib/api"; // ← was "./lib/api"; corrected relative path from /components
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

type Props = {
  open: boolean;
  onClose: () => void;
  defaultName: string;
};

export default function NetboxExportModal({ open, onClose, defaultName }: Props) {
  const isAlive = useSafeAsync();
  const { sites, refreshSites } = useNetboxRegistry();

  const [site, setSite] = useState("");
  const [role, setRole] = useState("core-switch");
  const [dtype, setDtype] = useState("c9300-24t");
  const [status, setStatus] = useState("active");
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState(defaultName);

  // Guarded initial sites fetch (prevents state update after unmount)
  useEffect(() => {
    if (!open) return;
    void refreshSites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshSites]);

  useEffect(() => {
    if (!open) return;
    if (!site && sites.length) {
      setSite(sites[0].slug || sites[0].name);
    }
  }, [open, site, sites]);

  // Guarded submit (don’t update state after onClose() unmounts us)
  const submit = async () => {
    try {
      setSubmitting(true);
      const prep = await prepareNetboxDevice({
        name,
        site,
        role,
        device_type: dtype,
        status,
      });
      await createNetboxDeviceFromPayload(prep.payload);
      if (isAlive()) alert("Device created in NetBox.");
      onClose(); // likely unmounts this component
    } catch (e: any) {
      if (isAlive()) alert("Failed: " + (e?.message || String(e)));
    } finally {
      if (isAlive()) setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,55)",
        display: "grid",
        placeItems: "center",
        zIndex: 50,
      }}
    >
      <div
        style={{
          width: 560,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
        }}
      >
        <h3 style={{ marginTop: 0, marginBottom: 12 }}>Export Device to NetBox</h3>

        <div style={{ display: "grid", gap: 12 }}>
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Name</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            />
          </label>

          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Site</div>
            <select
              value={site}
              onChange={(e) => setSite(e.target.value)}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            >
              {sites.map((s) => (
                <option key={s.slug || s.name} value={s.slug || s.name}>
                  {s.name} {s.slug ? `(${s.slug})` : ""}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "1fr 1fr" }}>
            <label>
              <div style={{ fontSize: 12, color: "#cbd5e1" }}>Role</div>
              <input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                style={{
                  width: "100%",
                  marginTop: 6,
                  background: "#0f172a",
                  color: "white",
                  border: "1px solid #334155",
                  borderRadius: 8,
                  padding: "8px 10px",
                }}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#cbd5e1" }}>Device Type</div>
              <input
                value={dtype}
                onChange={(e) => setDtype(e.target.value)}
                style={{
                  width: "100%",
                  marginTop: 6,
                  background: "#0f172a",
                  color: "white",
                  border: "1px solid #334155",
                  borderRadius: 8,
                  padding: "8px 10px",
                }}
              />
            </label>
          </div>

          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Status</div>
            <input
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            />
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button
            onClick={onClose}
            className="px-3 py-2 rounded"
            style={{ background: "#1f2937", border: "1px solid #334155" }}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={submitting}
            className="px-3 py-2 rounded"
            style={{
              background: submitting ? "#14532d" : "#16a34a",
              border: "1px solid #046a28",
              opacity: submitting ? 0.8 : 1,
            }}
          >
            {submitting ? "Creating…" : "Create on NetBox"}
          </button>
        </div>
      </div>
    </div>
  );
}
