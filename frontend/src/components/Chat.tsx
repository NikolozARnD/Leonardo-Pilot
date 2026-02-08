import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchNetboxDeviceTypes,
  fetchNetboxManufacturers,
  fetchNetboxRoles,
  generate,
  layoutGraph,
  type GenerationContext,
  type NetboxContextInput,
  type NetboxManufacturer,
  type NetboxRole,
} from "../lib/api";
import type { AuthUser } from "./lib/auth";
import { useStore, type ChatMessage } from "../store/useStore";
import type { GraphState } from "../lib/editor";
import { SearchableSelect } from "./common/SearchableSelect";

function friendlyErrorMessage(msg: string): string {
  if (msg.includes("504") || msg.toLowerCase().includes("gateway time-out")) {
    return "Backend timed out while talking to the AI model. It might still be loading or is too slow. Please try again in a bit.";
  }

  const withoutHtml = msg.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!withoutHtml) return "AI request failed. See console for details.";

  const firstLine = withoutHtml.split(/\r?\n/)[0]?.trim() || withoutHtml;
  if (!firstLine) return "AI request failed. See console for details.";

  return firstLine.length > 200 ? `${firstLine.slice(0, 200).trim()}…` : firstLine;
}

type ChatProps = {
  currentUser?: AuthUser | null;
  currentProjectId?: string | null;
  graph: GraphState;
  setGraph: (g: GraphState) => void;
};

function toModelGraph(graph?: GraphState | null) {
  if (!graph) return null;
  const devices = (graph.devices || []).map((d) => ({
    id: d.id || d.type || "device",
    role: (d as any).role || d.type || d.customName || "device",
    ports: (d.ports || []).map((p, idx) => ({
      id: p.id || p.name || `Port ${idx + 1}`,
      family: typeof p.type === "string" ? p.type.toUpperCase() : "SDI",
      direction: p.direction === "OUT" || p.direction === "Output" ? "Output" : "Input",
      index: (p as any).index ?? idx + 1,
    })),
  }));

  const connections = (graph.connections || [])
    .map((c) => {
      const from = (c as any).from || (c as any).a || {};
      const to = (c as any).to || (c as any).b || {};
      const fromDevice = (c as any).fromDevice || from.deviceId || from.device;
      const toDevice = (c as any).toDevice || to.deviceId || to.device;
      const fromPort = (c as any).fromPort || from.portName || from.port;
      const toPort = (c as any).toPort || to.portName || to.port;
      if (!fromDevice || !toDevice || !fromPort || !toPort) return null;
      return {
        fromDevice,
        fromPort,
        toDevice,
        toPort,
        family: (c as any).family,
      };
    })
    .filter(Boolean) as any[];

  return {
    devices,
    connections,
    policy: graph.policy || "mixed-allowed",
    deviceVertices: graph.deviceVertices ?? [],
  };
}

function fromModelGraph(model: any): GraphState {
  const devices = (model?.devices || []).map((d: any) => {
    const ports = (d.ports || []).map((p: any, idx: number) => {
      const dir = (p.direction || "").toLowerCase();
      const direction = dir === "output" ? "OUT" : "IN";

      return {
        id: p.id || `port-${idx + 1}`,
        name: p.id || `Port ${idx + 1}`,
        type: (p.family || "SDI") as any,
        direction,
        index: p.index ?? idx + 1,
      };
    });

    return {
      id: d.id,
      type: d.role || "device",
      x: d.x ?? 0,
      y: d.y ?? 0,
      w: d.w ?? 220,
      h: d.h ?? 120,
      color: (d as any).color,
      customName: (d as any).display_name || (d as any).name || undefined,
      manufacturer: (d as any).manufacturer,
      model: (d as any).device_type || (d as any).model,
      ports,
    } as any;
  });

  const connections = (model?.connections || []).map((c: any, idx: number) => {
    const fromDevice = c.fromDevice || c.from?.deviceId || c.from?.device;
    const toDevice = c.toDevice || c.to?.deviceId || c.to?.device;
    const fromPort = c.fromPort || c.from?.portName || c.from?.port;
    const toPort = c.toPort || c.to?.portName || c.to?.port;

    return {
      id: (c as any).id || `${fromDevice}:${fromPort}->${toDevice}:${toPort}:${idx}`,
      from: { deviceId: fromDevice, portName: fromPort },
      to: { deviceId: toDevice, portName: toPort },
      family: c.family || "SDI",
    } as any;
  });

  return {
    devices,
    connections,
    policy: model?.policy || "mixed-allowed",
    deviceVertices: model?.deviceVertices || [],
  };
}

function mergeGraphs(oldGraph: GraphState, generated: GraphState): GraphState {
  const baseDevices = oldGraph.devices || [];
  const baseConnections = oldGraph.connections || [];
  const merged: GraphState = {
    ...oldGraph,
    devices: [...baseDevices],
    connections: [...baseConnections],
    policy: generated.policy || oldGraph.policy,
    deviceVertices: [...(oldGraph.deviceVertices || [])],
  };

  const existingVertexIds = new Set(merged.deviceVertices?.map((v) => v.id));
  for (const v of generated.deviceVertices || []) {
    if (!existingVertexIds.has(v.id)) {
      merged.deviceVertices?.push(v as any);
      existingVertexIds.add(v.id);
    }
  }

  const existingIds = new Set(baseDevices.map((d) => d.id));
  for (const dev of generated.devices || []) {
    if (!existingIds.has(dev.id)) {
      merged.devices.push(dev as any);
      existingIds.add(dev.id);
    }
  }

  const mergedDeviceIds = new Set((merged.devices || []).map((d) => d.id));

  const existingConnKeys = new Set(
    baseConnections.map(
      (c) => `${(c as any).fromDevice || (c as any).from?.deviceId}::${(c as any).fromPort || (c as any).from?.portName}::${(c as any).toDevice || (c as any).to?.deviceId}::${(c as any).toPort || (c as any).to?.portName}`
    )
  );

  for (const conn of generated.connections || []) {
    const key = `${(conn as any).fromDevice || (conn as any).from?.deviceId}::${(conn as any).fromPort || (conn as any).from?.portName}::${(conn as any).toDevice || (conn as any).to?.deviceId}::${(conn as any).toPort || (conn as any).to?.portName}`;
    const fromId = (conn as any).fromDevice || (conn as any).from?.deviceId;
    const toId = (conn as any).toDevice || (conn as any).to?.deviceId;
    if (fromId && toId && mergedDeviceIds.has(fromId) && mergedDeviceIds.has(toId) && !existingConnKeys.has(key)) {
      merged.connections.push(conn as any);
    }
  }

  return merged;
}

export default function Chat({ currentUser, currentProjectId, graph, setGraph }: ChatProps) {
  const [input, setInput] = useState("");
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [rawOutput, setRawOutput] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [useNetbox, setUseNetbox] = useState(false);
  const [netboxRoles, setNetboxRoles] = useState<NetboxRole[]>([]);
  const [netboxManufacturers, setNetboxManufacturers] = useState<NetboxManufacturer[]>([]);
  const [netboxDeviceTypes, setNetboxDeviceTypes] = useState<any[]>([]);
  const [nbRoleChoice, setNbRoleChoice] = useState<string>("");
  const [nbRoleCustom, setNbRoleCustom] = useState<string>("");
  const [nbMfgChoice, setNbMfgChoice] = useState<string>("");
  const [nbMfgCustom, setNbMfgCustom] = useState<string>("");
  const [nbDeviceTypeChoice, setNbDeviceTypeChoice] = useState<string>("");
  const [nbDeviceTypeCustom, setNbDeviceTypeCustom] = useState<string>("");
  const [nbDeviceName, setNbDeviceName] = useState<string>("");
  const messageEndRef = useRef<HTMLDivElement | null>(null);

  const messages = useStore((s) => s.messages);
  const addMessage = useStore((s) => s.addMessage);
  const clearMessages = useStore((s) => s.clearMessages);
  const showModelOutput = useStore((s) => s.ui.showModelOutput);
  const setShowModelOutput = useStore((s) => s.setShowModelOutput);

  function pushMessage(role: ChatMessage["role"], text: string) {
    const hasCrypto = typeof crypto !== "undefined";
    const id = hasCrypto && (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : `${Date.now()}-${Math.random()}`;
    addMessage({
      id,
      role,
      text,
      timestamp: Date.now(),
    });
  }

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    if (!useNetbox) return;
    fetchNetboxRoles(200)
      .then(setNetboxRoles)
      .catch((err) => console.warn("Failed to load NetBox roles", err));
    fetchNetboxManufacturers(200)
      .then(setNetboxManufacturers)
      .catch((err) => console.warn("Failed to load NetBox manufacturers", err));
  }, [useNetbox]);

  const manufacturerId = useMemo(() => {
    if (!useNetbox) return undefined;
    if (!nbMfgChoice || nbMfgChoice === "__custom") return undefined;
    const parsed = Number(nbMfgChoice);
    return Number.isFinite(parsed) ? parsed : undefined;
  }, [useNetbox, nbMfgChoice]);

  useEffect(() => {
    if (!useNetbox) {
      setNetboxDeviceTypes([]);
      return;
    }
    fetchNetboxDeviceTypes(
      manufacturerId ? { manufacturer_id: manufacturerId } : { limit: 200 }
    )
      .then(setNetboxDeviceTypes)
      .catch((err) => console.warn("Failed to load NetBox device types", err));
  }, [useNetbox, manufacturerId]);

  const nbRoleOptions = useMemo(
    () => [
      { value: "", label: "— choose —" },
      ...netboxRoles.map((r) => ({ value: r.name || r.slug || "", label: r.name || r.slug || "" })),
      { value: "__custom", label: "Custom…" },
    ],
    [netboxRoles]
  );

  const nbManufacturerOptions = useMemo(
    () => [
      { value: "", label: "— choose —" },
      ...netboxManufacturers.map((m) => ({ value: String(m.id), label: m.name })),
      { value: "__custom", label: "Custom…" },
    ],
    [netboxManufacturers]
  );

  const nbDeviceTypeOptions = useMemo(
    () => [
      { value: "", label: "— choose —" },
      ...netboxDeviceTypes.map((dt: any) => ({
        value: String(dt.id),
        label: dt.model || dt.slug || dt.name || String(dt.id),
      })),
      { value: "__custom", label: "Custom…" },
    ],
    [netboxDeviceTypes]
  );

  function netboxContextPayload(): NetboxContextInput | undefined {
    if (!useNetbox) return undefined;

    const role =
      nbRoleChoice === "__custom" ? nbRoleCustom.trim() : nbRoleChoice.trim() || undefined;
    const manufacturer =
      nbMfgChoice === "__custom"
        ? nbMfgCustom.trim() || undefined
        : netboxManufacturers.find((m) => String(m.id) === nbMfgChoice)?.name;
    const deviceType =
      nbDeviceTypeChoice === "__custom"
        ? nbDeviceTypeCustom.trim() || undefined
        : (netboxDeviceTypes.find((dt: any) => String(dt.id) === nbDeviceTypeChoice)?.model ||
            netboxDeviceTypes.find((dt: any) => String(dt.id) === nbDeviceTypeChoice)?.slug);
    const deviceName = nbDeviceName.trim() || undefined;

    const payload: NetboxContextInput = { useNetbox: true };
    if (role) payload.role = role;
    if (manufacturer) payload.manufacturer = manufacturer;
    if (deviceType) payload.deviceType = deviceType;
    if (deviceName) payload.deviceName = deviceName;
    return payload;
  }

  function contextPayload(): GenerationContext | undefined {
    const currentGraph = toModelGraph(graph);
    if (!currentGraph && !currentProjectId) return undefined;
    return {
      projectId: currentProjectId,
      currentGraph: currentGraph || undefined,
      mode: currentGraph ? "incremental" : undefined,
      netboxContext: netboxContextPayload(),
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isWorking) return;

    // Detect import-related commands and redirect to SoT-DB panel
    const lowerInput = trimmed.toLowerCase();
    if (lowerInput.includes("import") && (lowerInput.includes("excel") || lowerInput.includes("spreadsheet") || lowerInput.includes("proposal"))) {
      pushMessage("assistant", "To import equipment from an Excel proposal, please use the **Import from Excel** button in the SoT-DB panel (accessible from the left sidebar). The import wizard will guide you through uploading, AI enrichment, and committing devices to the database.");
      setInput("");
      return;
    }

    setError(null);
    setLastPrompt(trimmed);
    setStatus("Working…");
    setIsWorking(true);
    setShowModelOutput(false);
    pushMessage("user", trimmed);

    try {
      const data = await generate(trimmed, contextPayload());
      console.log("AI response", data);
      setRawOutput(data.rawModelOutput ?? null);
      let finalStatus = "Done";

      const rawGraph = (data.graph ?? data.partialGraph) as any;
      let newGraph: GraphState | null = null;

      if (!rawGraph) {
        finalStatus = "Done (no graph returned)";
      } else {
        // Heuristic: if devices have `role` + ports with `family`, it is a model graph,
        // otherwise we assume it is already a GraphState.
        const firstDev = rawGraph.devices?.[0];
        const looksLikeModelGraph =
          firstDev && "role" in firstDev && firstDev.ports && firstDev.ports[0] && "family" in firstDev.ports[0];

        newGraph = looksLikeModelGraph ? fromModelGraph(rawGraph) : (rawGraph as GraphState);

        // Apply NetBox context to newly created devices (only those that
        // weren't present in the current graph).
        const currentIds = new Set((graph.devices || []).map((d) => d.id));
        const nbRole = nbRoleCustom || nbRoleChoice || "";
        const nbMfg = nbMfgCustom || nbMfgChoice || "";
        const nbType = nbDeviceTypeCustom || nbDeviceTypeChoice || "";
        const nbName = nbDeviceName.trim();

        if (useNetbox && nbName && newGraph.devices?.length) {
          newGraph = {
            ...newGraph,
            devices: newGraph.devices.map((d) => {
              if (currentIds.has(d.id)) return d;

              // Treat this as the NetBox-backed device.
              const patchedId = nbName;
              return {
                ...d,
                id: patchedId,
                customName: patchedId,
                manufacturer: nbMfg || d.manufacturer,
                model: nbType || d.model,
                type: nbRole || d.type,
              };
            }),
          };
        }

        const merged = mergeGraphs(graph, newGraph);
        const currentIdsAfterMerge = new Set((graph.devices || []).map((d) => d.id));
        const newDeviceIds = new Set(
          (newGraph.devices || [])
            .map((d) => d.id)
            .filter((id) => id && !currentIdsAfterMerge.has(id))
        );

        let nextGraph = merged;
        if (newDeviceIds.size > 0) {
          try {
            const layoutResult = await layoutGraph(merged as any);
            const nodes = layoutResult?.layout?.nodes || [];
            if (layoutResult?.ok && nodes.length > 0) {
              const coords = new Map(nodes.map((n) => [n.id, n]));
              nextGraph = {
                ...merged,
                devices: merged.devices.map((d) =>
                  newDeviceIds.has(d.id) && coords.has(d.id)
                    ? { ...d, x: coords.get(d.id)?.x ?? d.x, y: coords.get(d.id)?.y ?? d.y }
                    : d
                ),
              };
            }
          } catch (layoutErr) {
            console.warn("Layout service failed", layoutErr);
          }
        }

        setGraph(nextGraph);
        if (!data.ok) {
          finalStatus = "Done (with validation warnings)";
        }
      }

      setStatus(finalStatus);
      const reply =
        data.uiMessage ||
        (data.ok
          ? "Generation completed successfully."
          : data.errors?.[0]?.message || "Generation request failed.");
      pushMessage("assistant", reply);
    } catch (err) {
      console.error("AI generate failed", err);
      const msg = err instanceof Error ? err.message : String(err);
      setError(friendlyErrorMessage(msg));
      setStatus("Error");
      setRawOutput(null);
      setShowModelOutput(false);
      pushMessage("assistant", friendlyErrorMessage(msg));
    } finally {
      setIsWorking(false);
      messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }

  const buttonDisabled = isWorking || !input.trim();
  const canToggleRawOutput = Boolean(rawOutput);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-950 px-4 py-3 text-slate-100">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-100">AI Assistant</div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="rounded-md border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-100 transition hover:border-slate-500 hover:text-white"
          >
            {isExpanded ? "Collapse" : "Expand"}
          </button>
          <button
            type="button"
            onClick={() => setShowModelOutput(!showModelOutput)}
            disabled={!canToggleRawOutput}
            className="rounded-md border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-100 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {showModelOutput ? "Hide model output" : "Show model output"}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => clearMessages()}
              className="rounded-md border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-100 transition hover:border-slate-500 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div
        className={`flex flex-col gap-2 rounded-md border border-slate-800 bg-slate-900/70 p-3 text-sm ${
          isExpanded ? "max-h-[60vh]" : "max-h-60"
        } overflow-y-auto`}
      >
        {messages.length === 0 && (
          <div className="text-xs text-slate-500">No messages yet. Try asking to add a camera.</div>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex w-full ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[75%] rounded-md px-3 py-2 shadow-sm ${
                msg.role === "user"
                  ? "bg-sky-700/80 text-white"
                  : "bg-slate-800 text-slate-100"
              }`}
            >
              <div className="text-[11px] uppercase tracking-wide text-slate-300">
                {msg.role === "user" ? "You" : "Assistant"}
              </div>
              <div className="whitespace-pre-wrap text-sm leading-snug">{msg.text}</div>
            </div>
          </div>
        ))}
        <div ref={messageEndRef} />
      </div>

      {showModelOutput && rawOutput && (
        <div className="mt-2 max-h-[60vh] overflow-auto rounded border border-slate-700 bg-slate-950 p-3 text-xs font-mono whitespace-pre-wrap">
          {rawOutput}
        </div>
      )}

      <div className="mt-3 rounded-md border border-slate-800 bg-slate-900/80 p-3 text-xs text-slate-200">
        <label className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <input
            type="checkbox"
            checked={useNetbox}
            onChange={(e) => setUseNetbox(e.target.checked)}
            className="h-4 w-4 rounded border-slate-700 bg-slate-800"
          />
          Use NetBox context
        </label>
        {useNetbox && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <SearchableSelect
                label="Role"
                value={nbRoleChoice || ""}
                onChange={(v) => setNbRoleChoice(v ?? "")}
                options={nbRoleOptions}
                placeholder="Search roles…"
              />
              {nbRoleChoice === "__custom" && (
                <input
                  value={nbRoleCustom}
                  onChange={(e) => setNbRoleCustom(e.target.value)}
                  placeholder="router"
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
                />
              )}
            </div>

            <div className="flex flex-col gap-1">
              <SearchableSelect
                label="Manufacturer"
                value={nbMfgChoice || ""}
                onChange={(v) => setNbMfgChoice(v ?? "")}
                options={nbManufacturerOptions}
                placeholder="Search manufacturers…"
              />
              {nbMfgChoice === "__custom" && (
                <input
                  value={nbMfgCustom}
                  onChange={(e) => setNbMfgCustom(e.target.value)}
                  placeholder="Ross"
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
                />
              )}
            </div>

            <div className="flex flex-col gap-1">
              <SearchableSelect
                label="Device Type"
                value={nbDeviceTypeChoice || ""}
                onChange={(v) => setNbDeviceTypeChoice(v ?? "")}
                options={nbDeviceTypeOptions}
                placeholder="Search device types…"
              />
              {nbDeviceTypeChoice === "__custom" && (
                <input
                  value={nbDeviceTypeCustom}
                  onChange={(e) => setNbDeviceTypeCustom(e.target.value)}
                  placeholder="Ultrix"
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
                />
              )}
            </div>

            <div className="flex flex-col gap-1">
              <div className="text-[11px] uppercase tracking-wide text-slate-400">Device Name</div>
              <input
                value={nbDeviceName}
                onChange={(e) => setNbDeviceName(e.target.value)}
                placeholder="NetBox device name (optional)"
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
              />
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Ask AI to modify the canvas, e.g. "add 3 cameras"'
          className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-600"
        />
        <button
          type="submit"
          disabled={buttonDisabled}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-slate-50 transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isWorking ? "Working…" : "Ask AI"}
        </button>
      </form>

      {lastPrompt && status && (
        <div className="mt-2 text-xs text-slate-400">
          AI: '{lastPrompt}' — {status}
        </div>
      )}

      {error && (
        <div className="mt-1 text-xs text-red-400">
          {error}
        </div>
      )}

    </div>
  );
}
