import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ================================================================
   Bulk Port Modal — add many Leonardo signal-kind ports in one shot,
   with optional separator lines between groups.
   ================================================================ */

// ─── Leonardo signal port kinds ──────────────────────────────────

export type SignalKind =
  | "video"
  | "audio"
  | "sync"
  | "communication"
  | "ip"
  | "fiber"
  | "control"
  | "power";

const SIGNAL_KINDS: SignalKind[] = [
  "video", "audio", "sync", "communication", "ip", "fiber", "control", "power",
];

const KIND_LABELS: Record<SignalKind, string> = {
  video:         "Video",
  audio:         "Audio",
  sync:          "Sync",
  communication: "Comm",
  ip:            "IP/Net",
  fiber:         "Fiber",
  control:       "Control",
  power:         "Power",
};

const KIND_COLORS: Record<SignalKind, string> = {
  video:         "#f43f5e",
  audio:         "#f59e0b",
  sync:          "#14b8a6",
  communication: "#eab308",
  ip:            "#0ea5e9",
  fiber:         "#8b5cf6",
  control:       "#06b6d4",
  power:         "#64748b",
};

/** Type choices coming from SoT-DB, keyed by signal kind. */
export type SignalTypeChoices = {
  [K in `${SignalKind}_port_types`]?: { value: string; label: string }[];
};

function getTypeChoicesForKind(
  kind: SignalKind,
  choices: SignalTypeChoices,
): { value: string; label: string }[] {
  return (choices as any)[`${kind}_port_types`] || [];
}

// ─── row model ───────────────────────────────────────────────────

interface PortRow {
  _kind: "port";
  id: string;
  kind: SignalKind;
  name: string;
  type: string;
  direction: "in" | "out" | "io";
  description: string;
}

interface SeparatorRow {
  _kind: "separator";
  id: string;
}

type Row = PortRow | SeparatorRow;

let _bulkRowId = 0;
function mkRowId() {
  return `bpr_${++_bulkRowId}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateNames(base: string, qty: number): string[] {
  if (qty <= 1) return [base];
  return Array.from({ length: qty }, (_, i) => `${base} ${i + 1}`);
}

// ─── props ───────────────────────────────────────────────────────

interface Props {
  open: boolean;
  onClose: () => void;
  onSubmit: (
    ports: Array<{
      kind: SignalKind;
      name: string;
      type: string;
      direction: "in" | "out";
      description: string;
    }>,
    separatorAfterIndices: number[],
  ) => void;
  choices: SignalTypeChoices;
}

// ─── component ───────────────────────────────────────────────────

export default function BulkPortModal({
  open,
  onClose,
  onSubmit,
  choices,
}: Props) {
  const [rows, setRows] = useState<Row[]>([]);

  const [seedKind, setSeedKind] = useState<SignalKind>("video");
  const [seedBase, setSeedBase] = useState("");
  const [seedQty, setSeedQty] = useState(1);
  const [seedType, setSeedType] = useState("");
  const [seedDir, setSeedDir] = useState<"in" | "out" | "io">("in");

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const listRef = useRef<HTMLDivElement>(null);

  // reset on open
  useEffect(() => {
    if (open) {
      setRows([]);
      setSeedBase("");
      setSeedQty(1);
      setSeedType("");
      setSeedDir("in");
      setSeedKind("video");
    }
  }, [open]);

  const typeOptions = useMemo(
    () => getTypeChoicesForKind(seedKind, choices),
    [seedKind, choices],
  );

  // auto-pick first type when kind changes
  useEffect(() => {
    if (typeOptions.length && !typeOptions.find((t) => t.value === seedType)) {
      setSeedType(typeOptions[0].value);
    }
  }, [typeOptions]);

  // ── handlers ──

  const addPorts = useCallback(() => {
    const base = seedBase.trim();
    if (!base) return;
    const names = generateNames(base, seedQty);
    const newRows: PortRow[] = names.map((n) => ({
      _kind: "port" as const,
      id: mkRowId(),
      kind: seedKind,
      name: n,
      type: seedType,
      direction: seedDir,
      description: "",
    }));
    setRows((prev) => [...prev, ...newRows]);
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    });
  }, [seedBase, seedQty, seedType, seedDir, seedKind]);

  const addSeparator = useCallback(() => {
    setRows((prev) => [...prev, { _kind: "separator", id: mkRowId() }]);
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const updatePortRow = useCallback(
    (id: string, patch: Partial<Omit<PortRow, "_kind" | "id">>) => {
      setRows((prev) =>
        prev.map((r) =>
          r.id === id && r._kind === "port" ? { ...r, ...patch } : r,
        ),
      );
    },
    [],
  );

  // drag & drop
  const handleDragStart = useCallback((idx: number) => setDragIdx(idx), []);

  const handleDragOver = useCallback(
    (e: React.DragEvent, idx: number) => {
      e.preventDefault();
      if (dragIdx !== null && idx !== dragIdx) setDragOverIdx(idx);
    },
    [dragIdx],
  );

  const handleDrop = useCallback(
    (idx: number) => {
      if (dragIdx === null || dragIdx === idx) {
        setDragIdx(null);
        setDragOverIdx(null);
        return;
      }
      setRows((prev) => {
        const copy = [...prev];
        const [moved] = copy.splice(dragIdx, 1);
        copy.splice(idx, 0, moved);
        return copy;
      });
      setDragIdx(null);
      setDragOverIdx(null);
    },
    [dragIdx],
  );

  const handleDragEnd = useCallback(() => {
    setDragIdx(null);
    setDragOverIdx(null);
  }, []);

  // submit
  const portRows = rows.filter((r): r is PortRow => r._kind === "port");
  const portCount = portRows.length;

  const handleSubmit = useCallback(() => {
    if (!portCount) return;

    const payloads: Array<{
      kind: SignalKind;
      name: string;
      type: string;
      direction: "in" | "out";
      description: string;
    }> = [];
    const separatorAfter: number[] = [];
    let portIdx = -1;

    for (const row of rows) {
      if (row._kind === "port") {
        portIdx++;
        payloads.push({
          kind: row.kind,
          name: row.name,
          type: row.type,
          direction: row.direction === "io" ? "in" : row.direction,
          description: row.description,
        });
      } else if (row._kind === "separator" && portIdx >= 0) {
        if (!separatorAfter.includes(portIdx)) {
          separatorAfter.push(portIdx);
        }
      }
    }

    onSubmit(payloads, separatorAfter);
    onClose();
  }, [rows, portCount, onSubmit, onClose]);

  // duplicate row
  const duplicateRow = useCallback((id: string) => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === id);
      if (idx < 0 || prev[idx]._kind !== "port") return prev;
      const orig = prev[idx] as PortRow;
      const m = orig.name.match(/^(.*?)(\d+)\s*$/);
      const newName = m
        ? `${m[1]}${parseInt(m[2], 10) + 1}`
        : `${orig.name} 2`;
      const dup: PortRow = { ...orig, id: mkRowId(), name: newName };
      const copy = [...prev];
      copy.splice(idx + 1, 0, dup);
      return copy;
    });
  }, []);

  const clearAll = useCallback(() => setRows([]), []);

  if (!open) return null;

  // count summary
  const kindCounts: Partial<Record<SignalKind, number>> = {};
  for (const r of portRows) {
    kindCounts[r.kind] = (kindCounts[r.kind] || 0) + 1;
  }
  const separatorCount = rows.filter((r) => r._kind === "separator").length;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.6)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 820,
          maxWidth: "95vw",
          maxHeight: "90vh",
          background: "#0f172a",
          border: "1px solid #1e293b",
          borderRadius: 14,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ─── Header ─── */}
        <div
          style={{
            padding: "14px 20px",
            borderBottom: "1px solid #1e293b",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, color: "#e2e8f0", fontWeight: 600 }}>
            Add Ports
            {portCount > 0 && (
              <span style={{ marginLeft: 8, fontSize: 12, color: "#94a3b8", fontWeight: 400 }}>
                ({portCount} port{portCount !== 1 ? "s" : ""}
                {separatorCount > 0 ? `, ${separatorCount} separator${separatorCount !== 1 ? "s" : ""}` : ""})
              </span>
            )}
          </h3>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#94a3b8",
              fontSize: 18,
              cursor: "pointer",
              padding: "2px 6px",
              borderRadius: 4,
            }}
          >
            ✕
          </button>
        </div>

        {/* ─── Quick-add controls ─── */}
        <div
          style={{
            padding: "12px 20px",
            borderBottom: "1px solid #1e293b",
            background: "#0b1220",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            {/* Kind */}
            <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 1 }}>Kind</span>
              <select
                value={seedKind}
                onChange={(e) => setSeedKind(e.target.value as SignalKind)}
                style={{
                  background: "#1e293b",
                  border: `1px solid ${KIND_COLORS[seedKind]}55`,
                  borderRadius: 6,
                  color: KIND_COLORS[seedKind],
                  padding: "5px 8px",
                  fontSize: 12,
                  fontWeight: 500,
                  minWidth: 90,
                }}
              >
                {SIGNAL_KINDS.map((k) => (
                  <option key={k} value={k}>{KIND_LABELS[k]}</option>
                ))}
              </select>
            </label>

            {/* Base name */}
            <label style={{ display: "flex", flexDirection: "column", gap: 3, flex: "1 1 120px" }}>
              <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 1 }}>Base Name</span>
              <input
                value={seedBase}
                onChange={(e) => setSeedBase(e.target.value)}
                placeholder="e.g. SDI IN"
                onKeyDown={(e) => { if (e.key === "Enter") addPorts(); }}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 6,
                  color: "#e2e8f0",
                  padding: "5px 8px",
                  fontSize: 12,
                }}
              />
            </label>

            {/* Qty */}
            <label style={{ display: "flex", flexDirection: "column", gap: 3, width: 56 }}>
              <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 1 }}>Qty</span>
              <input
                type="number"
                min={1}
                max={200}
                value={seedQty}
                onChange={(e) => setSeedQty(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 6,
                  color: "#e2e8f0",
                  padding: "5px 8px",
                  fontSize: 12,
                  width: "100%",
                }}
              />
            </label>

            {/* Type */}
            <label style={{ display: "flex", flexDirection: "column", gap: 3, flex: "1 1 100px" }}>
              <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 1 }}>Type</span>
              <select
                value={seedType}
                onChange={(e) => setSeedType(e.target.value)}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 6,
                  color: "#e2e8f0",
                  padding: "5px 8px",
                  fontSize: 12,
                }}
              >
                <option value="">-- type --</option>
                {typeOptions.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </label>

            {/* Direction */}
            <label style={{ display: "flex", flexDirection: "column", gap: 3, width: 80 }}>
              <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 1 }}>Dir</span>
              <select
                value={seedDir}
                onChange={(e) => setSeedDir(e.target.value as "in" | "out" | "io")}
                style={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                  borderRadius: 6,
                  color: "#e2e8f0",
                  padding: "5px 8px",
                  fontSize: 12,
                }}
              >
                <option value="in">IN</option>
                <option value="out">OUT</option>
                <option value="io">IN/OUT</option>
              </select>
            </label>

            {/* Add */}
            <button
              onClick={addPorts}
              disabled={!seedBase.trim()}
              style={{
                padding: "5px 14px",
                borderRadius: 6,
                border: "none",
                background: seedBase.trim() ? "#16a34a" : "#14532d",
                color: "#fff",
                fontWeight: 600,
                fontSize: 12,
                cursor: seedBase.trim() ? "pointer" : "not-allowed",
                opacity: seedBase.trim() ? 1 : 0.5,
                whiteSpace: "nowrap",
              }}
              title="Add ports to the list"
            >
              + Add
            </button>

            {/* Separator */}
            <button
              onClick={addSeparator}
              style={{
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px dashed #475569",
                background: "transparent",
                color: "#94a3b8",
                fontSize: 12,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
              title="Insert a separator line between port groups"
            >
              ― Sep
            </button>
          </div>

          {/* Kind summary chips */}
          {portCount > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              {(Object.entries(kindCounts) as [SignalKind, number][]).map(
                ([k, count]) => (
                  <span
                    key={k}
                    style={{
                      fontSize: 10,
                      padding: "2px 8px",
                      borderRadius: 10,
                      background: `${KIND_COLORS[k]}22`,
                      color: KIND_COLORS[k],
                      border: `1px solid ${KIND_COLORS[k]}44`,
                      fontWeight: 500,
                    }}
                  >
                    {KIND_LABELS[k]} ×{count}
                  </span>
                ),
              )}
              {separatorCount > 0 && (
                <span
                  style={{
                    fontSize: 10,
                    padding: "2px 8px",
                    borderRadius: 10,
                    background: "#47556922",
                    color: "#94a3b8",
                    border: "1px dashed #47556966",
                    fontWeight: 500,
                  }}
                >
                  {separatorCount} sep{separatorCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          )}
        </div>

        {/* ─── Port list ─── */}
        <div
          ref={listRef}
          style={{ flex: 1, overflowY: "auto", padding: "8px 20px", minHeight: 120 }}
        >
          {rows.length === 0 ? (
            <div style={{ textAlign: "center", padding: "40px 20px", color: "#475569", fontSize: 13 }}>
              No ports added yet. Use the controls above to add ports.
            </div>
          ) : (
            rows.map((row, idx) => {
              if (row._kind === "separator") {
                return (
                  <SeparatorRowItem
                    key={row.id}
                    onRemove={() => removeRow(row.id)}
                    isDragOver={dragOverIdx === idx}
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={handleDragEnd}
                  />
                );
              }
              return (
                <PortRowItem
                  key={row.id}
                  row={row}
                  choices={choices}
                  onUpdate={(patch) => updatePortRow(row.id, patch)}
                  onRemove={() => removeRow(row.id)}
                  onDuplicate={() => duplicateRow(row.id)}
                  isDragOver={dragOverIdx === idx}
                  onDragStart={() => handleDragStart(idx)}
                  onDragOver={(e) => handleDragOver(e, idx)}
                  onDrop={() => handleDrop(idx)}
                  onDragEnd={handleDragEnd}
                />
              );
            })
          )}
        </div>

        {/* ─── Footer ─── */}
        <div
          style={{
            padding: "12px 20px",
            borderTop: "1px solid #1e293b",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexShrink: 0,
            background: "#0b1220",
          }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            {rows.length > 0 && (
              <button
                onClick={clearAll}
                style={{
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid #7f1d1d",
                  background: "transparent",
                  color: "#ef4444",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Clear All
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={onClose}
              style={{
                padding: "6px 16px",
                borderRadius: 6,
                border: "1px solid #334155",
                background: "#1e293b",
                color: "#cbd5e1",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={portCount === 0}
              style={{
                padding: "6px 20px",
                borderRadius: 6,
                border: "none",
                background: portCount > 0 ? "#16a34a" : "#14532d",
                color: "#fff",
                fontWeight: 600,
                fontSize: 12,
                cursor: portCount > 0 ? "pointer" : "not-allowed",
                opacity: portCount > 0 ? 1 : 0.5,
              }}
            >
              Add {portCount} Port{portCount !== 1 ? "s" : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── PortRowItem ─────────────────────────────────────────────────

function PortRowItem({
  row,
  choices,
  onUpdate,
  onRemove,
  onDuplicate,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  row: PortRow;
  choices: SignalTypeChoices;
  onUpdate: (patch: Partial<Omit<PortRow, "_kind" | "id">>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  isDragOver: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const typeOpts = useMemo(
    () => getTypeChoicesForKind(row.kind, choices),
    [row.kind, choices],
  );
  const color = KIND_COLORS[row.kind] || "#64748b";

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      style={{
        display: "grid",
        gridTemplateColumns: "20px 64px 1.2fr 1fr 64px auto auto",
        gap: 6,
        alignItems: "center",
        padding: "4px 6px",
        marginBottom: 2,
        borderRadius: 6,
        background: isDragOver ? "#1e293b" : "#0f172a",
        border: isDragOver ? "1px dashed #3b82f6" : "1px solid transparent",
        cursor: "grab",
        transition: "background 0.1s",
      }}
    >
      {/* drag handle */}
      <span style={{ color: "#475569", fontSize: 10, cursor: "grab", userSelect: "none" }}>⠿</span>

      {/* kind badge */}
      <span
        style={{
          fontSize: 9,
          fontWeight: 600,
          color,
          background: `${color}18`,
          border: `1px solid ${color}33`,
          borderRadius: 4,
          padding: "2px 5px",
          textAlign: "center",
          textTransform: "uppercase",
          letterSpacing: 0.5,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {KIND_LABELS[row.kind]}
      </span>

      {/* name */}
      <input
        value={row.name}
        onChange={(e) => onUpdate({ name: e.target.value })}
        placeholder="Name"
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 4,
          color: "#e2e8f0",
          padding: "3px 6px",
          fontSize: 11,
          minWidth: 0,
        }}
      />

      {/* type */}
      <select
        value={row.type}
        onChange={(e) => onUpdate({ type: e.target.value })}
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 4,
          color: "#e2e8f0",
          padding: "3px 6px",
          fontSize: 11,
          minWidth: 0,
        }}
      >
        <option value="">--</option>
        {typeOpts.map((t) => (
          <option key={t.value} value={t.value}>{t.label}</option>
        ))}
      </select>

      {/* direction */}
      <select
        value={row.direction}
        onChange={(e) => onUpdate({ direction: e.target.value as "in" | "out" | "io" })}
        style={{
          background: "#1e293b",
          border: "1px solid #334155",
          borderRadius: 4,
          color: row.direction === "in" ? "#34d399" : row.direction === "out" ? "#fbbf24" : "#93c5fd",
          padding: "3px 4px",
          fontSize: 11,
          fontWeight: 500,
          minWidth: 0,
        }}
      >
        <option value="in">IN</option>
        <option value="out">OUT</option>
        <option value="io">IO</option>
      </select>

      {/* duplicate */}
      <button
        onClick={onDuplicate}
        title="Duplicate port"
        style={{
          background: "transparent",
          border: "none",
          color: "#64748b",
          fontSize: 13,
          cursor: "pointer",
          padding: "2px 4px",
          borderRadius: 3,
        }}
      >
        ⧉
      </button>

      {/* remove */}
      <button
        onClick={onRemove}
        title="Remove port"
        style={{
          background: "transparent",
          border: "none",
          color: "#64748b",
          fontSize: 12,
          cursor: "pointer",
          padding: "2px 4px",
          borderRadius: 3,
        }}
      >
        ✕
      </button>
    </div>
  );
}

// ─── SeparatorRowItem ────────────────────────────────────────────

function SeparatorRowItem({
  onRemove,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  onRemove: () => void;
  isDragOver: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "2px 6px",
        marginBottom: 2,
        cursor: "grab",
        borderRadius: 6,
        border: isDragOver ? "1px dashed #3b82f6" : "1px solid transparent",
        background: isDragOver ? "#1e293b" : "transparent",
      }}
    >
      <span style={{ color: "#475569", fontSize: 10, cursor: "grab", userSelect: "none" }}>⠿</span>
      <div style={{ flex: 1, height: 1, background: "#475569", borderTop: "1px dashed #64748b" }} />
      <span style={{ fontSize: 9, color: "#64748b", whiteSpace: "nowrap" }}>SEPARATOR</span>
      <div style={{ flex: 1, height: 1, background: "#475569", borderTop: "1px dashed #64748b" }} />
      <button
        onClick={onRemove}
        title="Remove separator"
        style={{
          background: "transparent",
          border: "none",
          color: "#64748b",
          fontSize: 12,
          cursor: "pointer",
          padding: "2px 4px",
        }}
      >
        ✕
      </button>
    </div>
  );
}
