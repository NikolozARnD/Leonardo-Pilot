import React, { useEffect, useRef, useState } from "react";
import type { InterfaceInput, RearPortInput, FrontPortInput } from "../../lib/api";

/* ===== Types (same as in App.tsx) ===== */
export type PortKind = "interface" | "rear" | "front" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power";
export type NBChoices = {
  interface_types: { value: string; label: string }[];
  rear_port_types: { value: string; label: string }[];
  front_port_types: { value: string; label: string }[];
  // Signal-kind type choices
  video_port_types?: { value: string; label: string }[];
  audio_port_types?: { value: string; label: string }[];
  sync_port_types?: { value: string; label: string }[];
  communication_port_types?: { value: string; label: string }[];
  ip_port_types?: { value: string; label: string }[];
  fiber_port_types?: { value: string; label: string }[];
  control_port_types?: { value: string; label: string }[];
  power_port_types?: { value: string; label: string }[];
};

const SIGNAL_KINDS = new Set(["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"]);

const KIND_LABELS: Record<string, string> = {
  interface: "Interface",
  rear: "Rear Port",
  front: "Front Port",
  video: "Video Port",
  audio: "Audio Port",
  sync: "Sync Port",
  communication: "Communication Port",
  ip: "IP/Network Port",
  fiber: "Fiber Port",
  control: "Control Port",
  power: "Power Port",
};

function getTypeChoicesForKind(kind: PortKind, choices: NBChoices): { value: string; label: string }[] {
  switch (kind) {
    case "interface": return choices.interface_types || [];
    case "rear": return choices.rear_port_types || [];
    case "front": return choices.front_port_types || [];
    case "video": return choices.video_port_types || [];
    case "audio": return choices.audio_port_types || [];
    case "sync": return choices.sync_port_types || [];
    case "communication": return choices.communication_port_types || [];
    case "ip": return choices.ip_port_types || [];
    case "fiber": return choices.fiber_port_types || [];
    case "control": return choices.control_port_types || [];
    case "power": return choices.power_port_types || [];
    default: return choices.interface_types || [];
  }
}

/* =========================================================
   NB Port Modal  (moved verbatim out of App.tsx, with UX tweaks)
========================================================= */
export default function NBPortModal({
  open,
  onClose,
  kind,
  onCreate,
  choices,
  rearOptions,
}: {
  open: boolean;
  onClose: () => void;
  kind: PortKind;
  onCreate: (
    payload:
      | InterfaceInput
      | RearPortInput
      | (FrontPortInput & { rear_port_name?: string })
      | any
  ) => void;
  choices: NBChoices;
  rearOptions: { id: number; name: string; positions: number }[];
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [positions, setPositions] = useState<number>(1);
  const [rearPseudoId, setRearPseudoId] = useState<number>(rearOptions[0]?.id || 0);
  const [rearPos, setRearPos] = useState<number>(1);
  const [direction, setDirection] = useState<"in" | "out" | "io">("in");
  const [desc, setDesc] = useState("");
  const wasOpen = useRef(false);
  const lastKind = useRef<PortKind | null>(null);

  const isSignalKind = SIGNAL_KINDS.has(kind);

  // helper to get max positions for the selected rear port
  const maxRearPositions =
    rearOptions.find((r) => r.id === rearPseudoId)?.positions ?? 1;

  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }

    const shouldReset = !wasOpen.current || lastKind.current !== kind;
    if (shouldReset) {
      setName("");
      setType("");
      setPositions(1);
      setRearPseudoId(rearOptions[0]?.id || 0);
      setRearPos(1);
      setDirection("in");
      setDesc("");
    }

    wasOpen.current = true;
    lastKind.current = kind;
  }, [open, kind]);

  const submit = () => {
    const dir = direction === "io" ? "in" : direction;
    const description =
      desc && !/dir=/.test(desc) ? `${desc} | dir=${dir}` : desc || `dir=${dir}`;
    const __direction = dir;

    // GUARD: For signal kinds (video/audio/sync/…), use the signal kind itself as nb_family
    // so Leonardo displays the correct kind. The NetBox SoT-DB table mapping (interface/rear_port/
    // front_port) is resolved ONLY at Sync Netbox time, NOT here.
    // For explicit NetBox types (interface/rear/front), keep the NetBox classification.
    const nb_family = isSignalKind
      ? kind  // Leonardo signal kind — NOT "interface"!
      : kind === "interface"
        ? "interface"
        : kind === "rear"
          ? "rear_port"
          : "front_port";

    // Signal kind is passed through so it gets stored on the port
    const signal_kind = isSignalKind ? kind : undefined;

    if (kind === "rear") {
      if (!name || !type || !positions) return alert("Name, type, positions are required.");
      onCreate({ name: name.trim(), type: type.trim(), positions, description, __direction, nb_family });
    } else if (kind === "front") {
      if (!name || !type || !rearPseudoId || !rearPos)
        return alert("Name, type, rear port and position are required.");
      const rear = rearOptions.find((r) => r.id === rearPseudoId);
      onCreate({
        name: name.trim(),
        type: type.trim(),
        rear_port_id: rearPseudoId as any,
        rear_port_name: rear?.name || "",
        rear_port_position: rearPos,
        description,
        __direction,
        nb_family,
      } as any);
    } else {
      // interface or signal kind
      if (!name || !type) return alert("Name and type are required.");
      onCreate({ name: name.trim(), type: type.trim(), description, __direction, nb_family, signal_kind });
    }
    onClose();
  };

  if (!open) return null;

  const typeChoices = getTypeChoicesForKind(kind, choices);

  const isValid =
    (kind === "rear" && !!name && !!type && positions >= 1) ||
    (kind === "front" && !!name && !!type && !!rearPseudoId && rearPos >= 1) ||
    (kind !== "rear" && kind !== "front" && !!name && !!type);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 60,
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
        <div
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <h3 style={{ margin: 0 }}>
            Add {KIND_LABELS[kind] || "Port"}
          </h3>
          <button onClick={onClose} style={{ background: "transparent", color: "#ccc" }}>
            ✕
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 12,
            marginTop: 12,
          }}
        >
          <label>
            <div className="text-xs text-slate-400">Name</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
            />
          </label>

          <label>
            <div className="text-xs text-slate-400">Type</div>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
            >
              <option value="">— select —</option>
              {typeChoices.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            <div className="text-xs text-slate-400">Direction (visual)</div>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as any)}
              className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
            >
              <option value="in">in (left)</option>
              <option value="out">out (right)</option>
              <option value="io">in/out</option>
            </select>
          </label>

          <label style={{ gridColumn: "1 / -1" }}>
            <div className="text-xs text-slate-400">Description (optional)</div>
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              placeholder="Optional"
            />
          </label>

          {kind === "rear" && (
            <label>
              <div className="text-xs text-slate-400">Positions</div>
              <input
                type="number"
                min={1}
                value={positions}
                onChange={(e) =>
                  setPositions(Math.max(1, Number(e.target.value || 1)))
                }
                className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
              />
            </label>
          )}

          {kind === "front" && (
            <>
              <label>
                <div className="text-xs text-slate-400">Rear Port</div>
                <select
                  value={rearPseudoId}
                  onChange={(e) => setRearPseudoId(Number(e.target.value))}
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                >
                  {rearOptions.map((rp) => (
                    <option key={rp.id} value={rp.id}>
                      {rp.name} (x{rp.positions})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <div className="text-xs text-slate-400">Rear Port Position</div>
                <input
                  type="number"
                  min={1}
                  max={maxRearPositions}
                  value={rearPos}
                  onChange={(e) => {
                    const v = Math.max(1, Number(e.target.value || 1));
                    setRearPos(Math.min(v, maxRearPositions));
                  }}
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                />
              </label>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded"
            style={{ background: "#1f2937", border: "1px solid #334155" }}
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!isValid}
            className="px-3 py-2 rounded"
            style={{
              background: isValid ? "#16a34a" : "#14532d",
              border: "1px solid #046a28",
              opacity: isValid ? 1 : 0.8,
            }}
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
