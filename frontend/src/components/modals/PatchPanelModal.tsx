import React, { useEffect, useMemo, useState } from "react";
import type { GraphState, PatchPanelInsert } from "../../lib/editor";
import { getPortTypeColorFromType, PORT_TYPE_PRESETS } from "../../lib/portTypeStyles";

type PatchPanelModalProps = {
  open: boolean;
  graph: GraphState;
  selectedConnectionIds: Set<string>;
  onClose: () => void;
  onApply: (payload: { patchPanelsByConnection: Record<string, PatchPanelInsert> }) => void;
};

type DraftPort = {
  row: string;
  port: number;
};

type CableDraft = {
  in?: DraftPort;
  out?: DraftPort;
  breakT?: number;
};

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const PORT_COUNT = 12;

function buildPortList() {
  return Array.from({ length: PORT_COUNT }, (_, idx) => idx + 1);
}

export default function PatchPanelModal({
  open,
  graph,
  selectedConnectionIds,
  onClose,
  onApply,
}: PatchPanelModalProps) {
  const selectedConnections = useMemo(
    () => (graph.connections ?? []).filter((c) => selectedConnectionIds.has(c.id)),
    [graph.connections, selectedConnectionIds]
  );

  const [activeCableId, setActiveCableId] = useState<string | null>(null);
  const [editingSide, setEditingSide] = useState<"in" | "out">("in");
  const [patchPanelType, setPatchPanelType] = useState("");
  const [drafts, setDrafts] = useState<Record<string, CableDraft>>({});

  useEffect(() => {
    if (!open) return;
    const first = selectedConnections[0]?.id ?? null;
    setActiveCableId((prev) =>
      prev && selectedConnections.some((c) => c.id === prev) ? prev : first
    );
  }, [open, selectedConnections]);

  useEffect(() => {
    if (!open) return;
    const existingType =
      selectedConnections.find((c) => c.patchPanel?.in?.ppType)?.patchPanel?.in?.ppType ||
      selectedConnections.find((c) => c.patchPanel?.out?.ppType)?.patchPanel?.out?.ppType ||
      "";
    setPatchPanelType(existingType);

    const nextDrafts: Record<string, CableDraft> = {};
    selectedConnections.forEach((conn) => {
      const patch = conn.patchPanel;
      nextDrafts[conn.id] = {
        in: patch?.in ? { row: patch.in.row, port: patch.in.port } : undefined,
        out: patch?.out ? { row: patch.out.row, port: patch.out.port } : undefined,
        breakT: patch?.breakT,
      };
    });
    setDrafts(nextDrafts);
  }, [open, selectedConnections]);

  const activeDraft = activeCableId ? drafts[activeCableId] : undefined;
  const panelColor = getPortTypeColorFromType(patchPanelType) ?? "#1f2937";
  const portList = useMemo(() => buildPortList(), []);

  const isReady = useMemo(() => {
    if (!patchPanelType) return false;
    return selectedConnections.every((conn) => {
      const draft = drafts[conn.id];
      return Boolean(draft?.in && draft?.out);
    });
  }, [drafts, patchPanelType, selectedConnections]);

  const handlePortClick = (row: string, port: number) => {
    if (!activeCableId) return;
    let nextEditing: "in" | "out" | null = null;
    setDrafts((prev) => {
      const existing = prev[activeCableId] ?? {};
      let side: "in" | "out" = editingSide;
      if (!existing.in) side = "in";
      else if (!existing.out) side = "out";
      const updated: CableDraft = {
        ...existing,
        [side]: { row, port },
      };
      if (side === "in" && !existing.out) {
        nextEditing = "out";
      }
      return {
        ...prev,
        [activeCableId]: updated,
      };
    });
    if (nextEditing) {
      setEditingSide(nextEditing);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-[1100px] max-w-[98vw] max-h-[90vh] rounded-xl border border-slate-700 bg-slate-900 shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="text-sm font-semibold text-slate-100">Patch Panel</div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div className="flex-1 px-4 py-4 text-sm text-slate-100 flex flex-col gap-4 overflow-hidden">
          <div className="grid grid-cols-[240px_1fr] gap-4 overflow-hidden">
            <div className="flex flex-col gap-4 overflow-hidden">
              <div>
                <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
                  Selected cables
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {selectedConnections.map((conn) => {
                    const typeLabel = conn.type || conn.connectionType || "";
                    const label = conn.label || "";
                    const draft = drafts[conn.id];
                    const complete = Boolean(draft?.in && draft?.out);
                    const isActive = conn.id === activeCableId;
                    return (
                      <button
                        key={conn.id}
                        type="button"
                        onClick={() => setActiveCableId(conn.id)}
                        className={`w-full rounded px-2 py-1 text-left text-xs ${
                          isActive
                            ? "bg-slate-800 text-white"
                            : "bg-slate-900/40 text-slate-300 hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {typeLabel} {label}
                          </span>
                          {complete ? <span className="text-emerald-400">✓</span> : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block text-xs text-slate-400">
                Patch panel type
                <div className="mt-1 flex items-center gap-2">
                  <select
                    className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm text-slate-100"
                    value={patchPanelType}
                    onChange={(e) => setPatchPanelType(e.target.value)}
                  >
                    <option value="">Select type...</option>
                    {PORT_TYPE_PRESETS.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                  <span
                    className="h-5 w-5 rounded border border-slate-700"
                    style={{ backgroundColor: panelColor }}
                  />
                </div>
              </label>

              <div className="rounded border border-slate-700 bg-slate-900/50 p-3 text-xs text-slate-300">
                <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
                  Editing termination
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingSide("in")}
                    className={`flex-1 rounded px-2 py-1 ${
                      editingSide === "in"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    IN
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingSide("out")}
                    className={`flex-1 rounded px-2 py-1 ${
                      editingSide === "out"
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    OUT
                  </button>
                </div>
                <div className="mt-3 space-y-1 text-[11px] text-slate-400">
                  <div>
                    IN:{" "}
                    {activeDraft?.in
                      ? `${activeDraft.in.row}-${activeDraft.in.port}`
                      : "—"}
                  </div>
                  <div>
                    OUT:{" "}
                    {activeDraft?.out
                      ? `${activeDraft.out.row}-${activeDraft.out.port}`
                      : "—"}
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-auto rounded border border-slate-700 bg-slate-900/40 p-4">
              <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-3">
                Patch Panel Layout
              </div>
              <div className="space-y-3">
                {ROWS.map((row) => (
                  <div key={row} className="flex items-center gap-3">
                    <div className="w-6 text-center text-sm font-semibold text-slate-200">
                      {row}
                    </div>
                    <div className="grid grid-cols-12 gap-2">
                      {portList.map((port) => {
                        const isIn =
                          activeDraft?.in?.row === row && activeDraft?.in?.port === port;
                        const isOut =
                          activeDraft?.out?.row === row && activeDraft?.out?.port === port;
                        return (
                          <button
                            key={`${row}-${port}`}
                            type="button"
                            onClick={() => handlePortClick(row, port)}
                            className={`h-8 w-10 rounded border text-[10px] font-semibold transition ${
                              isIn || isOut
                                ? "border-emerald-400 text-white"
                                : "border-slate-700 text-slate-200 hover:border-slate-500"
                            }`}
                            style={{
                              backgroundColor: isIn || isOut ? panelColor : "rgba(15,23,42,0.8)",
                            }}
                          >
                            {port}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isReady}
              onClick={() => {
                const patchPanelsByConnection: Record<string, PatchPanelInsert> = {};
                selectedConnections.forEach((conn) => {
                  const draft = drafts[conn.id];
                  if (!draft?.in || !draft?.out) return;
                  patchPanelsByConnection[conn.id] = {
                    enabled: true,
                    in: {
                      ppType: patchPanelType,
                      row: draft.in.row,
                      port: draft.in.port,
                    },
                    out: {
                      ppType: patchPanelType,
                      row: draft.out.row,
                      port: draft.out.port,
                    },
                    breakT: conn.patchPanel?.breakT ?? draft.breakT ?? 0.5,
                  };
                });
                onApply({ patchPanelsByConnection });
              }}
              className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
