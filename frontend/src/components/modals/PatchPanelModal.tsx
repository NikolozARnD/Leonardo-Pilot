import React, { useEffect, useMemo, useState } from "react";
import type {
  GraphState,
  MultiCanvasState,
  PatchPanelInsertion,
  PatchPanelTermination,
} from "../../lib/editor";
import { SearchableSelect } from "../common/SearchableSelect";
import { getDeviceUiName } from "../../lib/deviceDisplay";
import { getPortTypeColorFromType } from "../../lib/portTypeStyles";
import { nextAvailableLetter } from "../../lib/patchPanel";

type PatchPanelModalProps = {
  open: boolean;
  anchor: { x: number; y: number } | null;
  graph: GraphState;
  allGraphs: MultiCanvasState;
  selectedConnectionIds: Set<string>;
  onClose: () => void;
  onApply: (payload: {
    patchPanel: PatchPanelInsertion;
    terminationsByConnection: Record<
      string,
      { terminationIn: PatchPanelTermination; terminationOut: PatchPanelTermination }
    >;
  }) => void;
};

type TerminationDraft = {
  rowLetter: string;
  portNumber: string;
  side: "left" | "right" | "";
};

type RowDraft = {
  direction: "IN" | "OUT";
  rowLetter: string;
  portNumber: string;
};

const LETTER_RE = /^[A-Z]$/;

function normalizeLetter(value: string) {
  return value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 1);
}

function normalizePortNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return "";
  return String(Math.max(1, Math.floor(parsed)));
}

function buildGraphCollections(graphs: MultiCanvasState) {
  const allGraphs = [graphs.master, ...Object.values(graphs.layers ?? {})];
  const connections = allGraphs.flatMap((g) => g?.connections ?? []);
  const devices = allGraphs.flatMap((g) => g?.devices ?? []);
  return { connections, devices };
}

function collectUsedLetters(
  graphs: MultiCanvasState,
  deviceId: string | null,
  netboxId?: number | null,
) {
  if (!deviceId && netboxId == null) return new Set<string>();
  const { connections } = buildGraphCollections(graphs);
  const used = new Set<string>();
  connections.forEach((conn) => {
    const patch = conn.patchPanel;
    if (!patch?.enabled) return;
    [patch.terminationIn, patch.terminationOut].forEach((term) => {
      if (!term?.rowLetter) return;
      const matchesNetbox = netboxId != null && term.ppNetboxId === netboxId;
      const matchesDevice = deviceId && term.ppDeviceId === deviceId;
      if (matchesNetbox || matchesDevice) {
        used.add(term.rowLetter.toUpperCase());
      }
    });
  });
  return used;
}

function isTerminationComplete(
  draft: TerminationDraft | undefined,
  portCount?: number | null,
) {
  if (!draft) return false;
  if (!LETTER_RE.test(draft.rowLetter)) return false;
  const parsed = Number(draft.portNumber);
  if (!Number.isFinite(parsed) || parsed < 1) return false;
  if (portCount && parsed > portCount) return false;
  if (draft.side !== "left" && draft.side !== "right") return false;
  return true;
}

export default function PatchPanelModal({
  open,
  anchor,
  graph,
  allGraphs,
  selectedConnectionIds,
  onClose,
  onApply,
}: PatchPanelModalProps) {
  const selectedConnections = useMemo(
    () => (graph.connections ?? []).filter((c) => selectedConnectionIds.has(c.id)),
    [graph.connections, selectedConnectionIds],
  );

  const existingPatchPanel = useMemo(
    () => selectedConnections.find((c) => c.patchPanel?.enabled)?.patchPanel ?? null,
    [selectedConnections],
  );

  const { connections: allConnections, devices: allDevices } = useMemo(
    () => buildGraphCollections(allGraphs),
    [allGraphs],
  );

  const netboxDeviceOptions = useMemo(() => {
    const seen = new Set<string>();
    return allDevices
      .filter((device) => (device.netboxDeviceId ?? device.netbox?.id) != null)
      .filter((device) => {
        if (seen.has(device.id)) return false;
        seen.add(device.id);
        return true;
      })
      .map((device) => {
        const netboxId = device.netboxDeviceId ?? device.netbox?.id;
        const suffix = netboxId ? ` (NB ${netboxId})` : "";
        return {
          value: device.id,
          label: `${getDeviceUiName(device) || device.id}${suffix}`,
        };
      });
  }, [allDevices]);

  const typeOptions = useMemo(() => {
    const types = new Set<string>();
    allConnections.forEach((conn) => {
      if (conn.type) types.add(conn.type);
      if (conn.connectionType) types.add(conn.connectionType);
    });
    return Array.from(types).sort();
  }, [allConnections]);

  const [patchPanelDeviceId, setPatchPanelDeviceId] = useState<string | null>(null);
  const [patchPanelType, setPatchPanelType] = useState("");
  const [rows, setRows] = useState<RowDraft[]>([
    { direction: "IN", rowLetter: "", portNumber: "1" },
    { direction: "OUT", rowLetter: "", portNumber: "1" },
  ]);
  const [terminations, setTerminations] = useState<
    Record<string, { terminationIn?: TerminationDraft; terminationOut?: TerminationDraft }>
  >({});

  const selectedDevice = useMemo(
    () => allDevices.find((device) => device.id === patchPanelDeviceId) || null,
    [allDevices, patchPanelDeviceId],
  );

  const selectedNetboxId = useMemo(
    () => (selectedDevice?.netboxDeviceId ?? selectedDevice?.netbox?.id ?? null),
    [selectedDevice],
  );

  const portCount = selectedDevice?.ports?.length ?? null;

  const usedLetters = useMemo(
    () =>
      collectUsedLetters(allGraphs, patchPanelDeviceId, selectedNetboxId),
    [allGraphs, patchPanelDeviceId, selectedNetboxId],
  );

  useEffect(() => {
    if (!open) return;
    setPatchPanelDeviceId(existingPatchPanel?.terminationIn?.ppDeviceId ?? null);
    setPatchPanelType(existingPatchPanel?.terminationIn?.ppType ?? "");
  }, [open, existingPatchPanel]);

  useEffect(() => {
    if (!open) return;
    if (!patchPanelDeviceId) return;

    const nextUsed = new Set(usedLetters);
    const nextRows: RowDraft[] = ["IN", "OUT"].map((direction) => {
      const existingTermination =
        direction === "IN"
          ? existingPatchPanel?.terminationIn
          : existingPatchPanel?.terminationOut;
      const letter = normalizeLetter(existingTermination?.rowLetter || "") || nextAvailableLetter(nextUsed);
      nextUsed.add(letter);
      return {
        direction: direction as "IN" | "OUT",
        rowLetter: letter,
        portNumber: normalizePortNumber(String(existingTermination?.portNumber ?? "")) || "1",
      };
    });
    setRows(nextRows);
  }, [open, patchPanelDeviceId, usedLetters, existingPatchPanel]);

  useEffect(() => {
    if (!open) return;
    const next: Record<
      string,
      { terminationIn?: TerminationDraft; terminationOut?: TerminationDraft }
    > = {};
    selectedConnections.forEach((conn, idx) => {
      const existing = conn.patchPanel;
      const inTerm = existing?.terminationIn;
      const outTerm = existing?.terminationOut;
      next[conn.id] = {
        terminationIn: {
          rowLetter: normalizeLetter(inTerm?.rowLetter || rows[0]?.rowLetter || ""),
          portNumber: normalizePortNumber(String(inTerm?.portNumber ?? idx + 1)),
          side: (inTerm?.side as "left" | "right") || "left",
        },
        terminationOut: {
          rowLetter: normalizeLetter(outTerm?.rowLetter || rows[1]?.rowLetter || ""),
          portNumber: normalizePortNumber(String(outTerm?.portNumber ?? idx + 1)),
          side: (outTerm?.side as "left" | "right") || "right",
        },
      };
    });
    setTerminations(next);
  }, [open, selectedConnections, rows]);

  const patchPanelName = selectedDevice ? getDeviceUiName(selectedDevice) || selectedDevice.id : "";

  const patchPanelColor = getPortTypeColorFromType(patchPanelType);

  const handleRowChange = (direction: "IN" | "OUT", patch: Partial<RowDraft>) => {
    setRows((prev) =>
      prev.map((row) =>
        row.direction === direction
          ? {
              ...row,
              ...patch,
              rowLetter: patch.rowLetter !== undefined ? normalizeLetter(patch.rowLetter) : row.rowLetter,
              portNumber:
                patch.portNumber !== undefined
                  ? normalizePortNumber(patch.portNumber)
                  : row.portNumber,
            }
          : row,
      ),
    );
  };

  const updateTermination = (
    connectionId: string,
    key: "terminationIn" | "terminationOut",
    patch: Partial<TerminationDraft>,
  ) => {
    setTerminations((prev) => {
      const current = prev[connectionId] ?? {};
      const existing = current[key];
      return {
        ...prev,
        [connectionId]: {
          ...current,
          [key]: {
            ...existing,
            ...patch,
            rowLetter:
              patch.rowLetter !== undefined
                ? normalizeLetter(patch.rowLetter)
                : existing?.rowLetter || "",
            portNumber:
              patch.portNumber !== undefined
                ? normalizePortNumber(patch.portNumber)
                : existing?.portNumber || "",
            side:
              patch.side !== undefined
                ? patch.side
                : existing?.side || "",
          },
        },
      };
    });
  };

  const isReady = useMemo(() => {
    if (!patchPanelDeviceId || !patchPanelType) return false;
    if (!rows.every((row) => LETTER_RE.test(row.rowLetter))) return false;
    return selectedConnections.every((conn) => {
      const entry = terminations[conn.id];
      if (!entry?.terminationIn) return false;
      const inOk = isTerminationComplete(entry.terminationIn, portCount);
      if (!inOk) return false;
      const outOk = isTerminationComplete(entry.terminationOut, portCount);
      return outOk;
    });
  }, [patchPanelDeviceId, patchPanelType, rows, selectedConnections, terminations, portCount]);

  if (!open || !anchor) return null;

  return (
    <div
      className="absolute z-40"
      style={{
        left: anchor.x,
        top: anchor.y + 12,
        transform: "translate(-50%, 0)",
        width: 420,
      }}
    >
      <div className="rounded-lg border border-slate-700 bg-slate-900/95 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-700 px-3 py-2">
          <div className="text-sm font-semibold text-slate-100">Patch panel</div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3 px-3 py-3 text-xs text-slate-200">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">
              Selected cables
            </div>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {selectedConnections.map((conn) => {
                const typeLabel = conn.type || conn.connectionType || "";
                const label = conn.label || "";
                return (
                  <div key={conn.id} className="text-slate-300">
                    {"--------------"} {typeLabel} {label}
                  </div>
                );
              })}
            </div>
          </div>

          <SearchableSelect
            label="Patch panel device"
            value={patchPanelDeviceId}
            onChange={setPatchPanelDeviceId}
            options={netboxDeviceOptions}
            placeholder="Search NetBox devices…"
          />

          <label className="block">
            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">
              Patch panel type
            </div>
            <div className="flex items-center gap-2">
              <input
                list="patch-panel-type-options"
                value={patchPanelType}
                onChange={(e) => setPatchPanelType(e.target.value)}
                className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                placeholder="Type (e.g. SDI)"
              />
              <span
                className="h-5 w-5 rounded border border-slate-700"
                style={{ backgroundColor: patchPanelColor ?? "#1f2937" }}
                title={patchPanelColor ?? "No color"}
              />
            </div>
            <datalist id="patch-panel-type-options">
              {typeOptions.map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>
          </label>

          <div className="rounded border border-slate-700 bg-slate-900/60 p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
              Patch panel rows
            </div>
            <div className="grid grid-cols-[auto,1fr,1fr] items-center gap-2">
              {rows.map((row) => (
                <React.Fragment key={row.direction}>
                  <div className="text-slate-300 font-semibold">{row.direction}</div>
                  <input
                    value={row.rowLetter}
                    onChange={(e) =>
                      handleRowChange(row.direction, { rowLetter: e.target.value })
                    }
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    placeholder="Row"
                  />
                  <input
                    type="number"
                    min={1}
                    max={portCount ?? undefined}
                    value={row.portNumber}
                    onChange={(e) =>
                      handleRowChange(row.direction, { portNumber: e.target.value })
                    }
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    placeholder={portCount ? `1..${portCount}` : "Port #"}
                  />
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="rounded border border-slate-700 bg-slate-900/60 p-2">
            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">
              Terminations {patchPanelName ? `(${patchPanelName})` : ""}
            </div>
            <div className="space-y-2">
              {selectedConnections.map((conn) => {
                const draft = terminations[conn.id];
                const inReady = isTerminationComplete(draft?.terminationIn, portCount);
                return (
                  <div key={conn.id} className="rounded border border-slate-800 p-2">
                    <div className="text-slate-300 mb-2">
                      {conn.label || conn.type || conn.connectionType || conn.id}
                    </div>
                    <div className="grid grid-cols-[auto,1fr,1fr,1fr] gap-2 items-center">
                      <div className="text-slate-400">IN</div>
                      <input
                        value={draft?.terminationIn?.rowLetter || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationIn", {
                            rowLetter: e.target.value,
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                        placeholder="Row"
                      />
                      <input
                        type="number"
                        min={1}
                        max={portCount ?? undefined}
                        value={draft?.terminationIn?.portNumber || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationIn", {
                            portNumber: e.target.value,
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                        placeholder={portCount ? `1..${portCount}` : "Port #"}
                      />
                      <select
                        value={draft?.terminationIn?.side || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationIn", {
                            side: e.target.value as "left" | "right",
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      >
                        <option value="">Side…</option>
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-[auto,1fr,1fr,1fr] gap-2 items-center mt-2">
                      <div className="text-slate-400">OUT</div>
                      <input
                        value={draft?.terminationOut?.rowLetter || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationOut", {
                            rowLetter: e.target.value,
                          })
                        }
                        disabled={!inReady}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 disabled:opacity-50"
                        placeholder="Row"
                      />
                      <input
                        type="number"
                        min={1}
                        max={portCount ?? undefined}
                        value={draft?.terminationOut?.portNumber || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationOut", {
                            portNumber: e.target.value,
                          })
                        }
                        disabled={!inReady}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 disabled:opacity-50"
                        placeholder={portCount ? `1..${portCount}` : "Port #"}
                      />
                      <select
                        value={draft?.terminationOut?.side || ""}
                        onChange={(e) =>
                          updateTermination(conn.id, "terminationOut", {
                            side: e.target.value as "left" | "right",
                          })
                        }
                        disabled={!inReady}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 disabled:opacity-50"
                      >
                        <option value="">Side…</option>
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                  </div>
                );
              })}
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
                if (!patchPanelDeviceId || !patchPanelType) return;
                const terminationsByConnection: Record<
                  string,
                  { terminationIn: PatchPanelTermination; terminationOut: PatchPanelTermination }
                > = {};

                selectedConnections.forEach((conn) => {
                  const draft = terminations[conn.id];
                  if (!draft?.terminationIn || !draft?.terminationOut) return;
                  const terminationIn: PatchPanelTermination = {
                    ppDeviceId: patchPanelDeviceId,
                    ppNetboxId: selectedNetboxId ?? undefined,
                    ppType: patchPanelType,
                    rowLetter: draft.terminationIn.rowLetter,
                    portNumber: Number(draft.terminationIn.portNumber),
                    side: draft.terminationIn.side as "left" | "right",
                  };
                  const terminationOut: PatchPanelTermination = {
                    ppDeviceId: patchPanelDeviceId,
                    ppNetboxId: selectedNetboxId ?? undefined,
                    ppType: patchPanelType,
                    rowLetter: draft.terminationOut.rowLetter,
                    portNumber: Number(draft.terminationOut.portNumber),
                    side: draft.terminationOut.side as "left" | "right",
                  };
                  terminationsByConnection[conn.id] = { terminationIn, terminationOut };
                });

                const patchPanel: PatchPanelInsertion = {
                  enabled: true,
                  ppDeviceName: patchPanelName || patchPanelDeviceId,
                  ppNetboxDeviceId: selectedNetboxId ?? undefined,
                };

                onApply({ patchPanel, terminationsByConnection });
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
