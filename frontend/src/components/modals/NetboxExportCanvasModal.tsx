// frontend/src/components/modals/NetboxExportCanvasModal.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GraphState } from "../../lib/editor";
import { getDeviceUiName } from "../../lib/deviceDisplay";
import {
  netboxApplyExport,
  netboxDeleteCables,
  netboxListCables,
  type NetboxCable,
  type NetboxSite,
  type NetboxExportPlan,
  type NetboxPlannedCable,
  type NetboxPlannedDevice,
  type NetboxPlannedPort,
} from "../../lib/api";
import { getSessionProjectId } from "../../lib/projectSession";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

export default function NetboxExportCanvasModal({
  open,
  onClose,
  graph,
}: {
  open: boolean;
  onClose: () => void;
  graph: GraphState;
}) {
  const isAlive = useSafeAsync();

  // mode: "new-site" or "existing-site"
  const [mode, setMode] = useState<"new-site" | "existing-site">("new-site");

  // new site
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteSlug, setNewSiteSlug] = useState("");

  // existing site + location
  const [sites, setSites] = useState<NetboxSite[]>([]);
  const [siteSel, setSiteSel] = useState<string>("");
  const [locations, setLocations] = useState<any[]>([]);
  const [locMode, setLocMode] = useState<"none" | "existing" | "new">("none");
  const [locSel, setLocSel] = useState<string>("");
  const [locNewName, setLocNewName] = useState<string>("");
  const [locNewSlug, setLocNewSlug] = useState<string>("");

  const [submitting, setSubmitting] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [conflictPlan, setConflictPlan] = useState<NetboxExportPlan | null>(null);
  const [forceDevices, setForceDevices] = useState<Record<string, boolean>>({});
  const [forceCables, setForceCables] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [nbCables, setNbCables] = useState<NetboxCable[]>([]);
  const [nbCablesLoading, setNbCablesLoading] = useState(false);
  const [nbCablesError, setNbCablesError] = useState<string | null>(null);
  const [deleteSel, setDeleteSel] = useState<Record<number, boolean>>({});
  const [deletingCables, setDeletingCables] = useState(false);
  const [nbCablesFilter, setNbCablesFilter] = useState<"unused" | "all" | "in-plan">("unused");
  const deviceSelectAllRef = useRef<HTMLInputElement>(null);
  const cableSelectAllRef = useRef<HTMLInputElement>(null);
  const nbSelectAllRef = useRef<HTMLInputElement>(null);
  const push = (s: string) => {
    if (isAlive()) setLog((L) => [...L, s]);
  };
  const hasGraph = !!graph;
  const deviceNameLookup = useMemo(() => {
    const map: Record<string, string> = {};
    if (graph?.devices) {
      graph.devices.forEach((dev: any) => {
        if (dev?.id) {
          map[dev.id] = getDeviceUiName(dev);
        }
      });
    }
    return map;
  }, [graph]);
  const stripUuidSuffix = (name: string) => {
    return name.replace(/[:\s][0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/u, "").trim();
  };
  const displayDeviceName = (value: string) => stripUuidSuffix(deviceNameLookup[value] ?? value);
  const normalizeDeviceName = (device: any) => stripUuidSuffix(getDeviceUiName(device));
  const looksLikeUuid = (value: string) =>
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
  const toggleExpanded = (k: string) => setExpanded((prev) => ({ ...prev, [k]: !prev[k] }));

  const { sites: registrySites, locations: registryLocations, refreshSites, refreshLocations } = useNetboxRegistry();

  useEffect(() => setSites(registrySites), [registrySites]);
  useEffect(() => setLocations(registryLocations), [registryLocations]);

  const resetState = useCallback(() => {
    setLog([]);
    setConflictPlan(null);
    setForceDevices({});
    setForceCables({});
    setExpanded({});
    setNbCables([]);
    setNbCablesError(null);
    setNbCablesLoading(false);
    setDeleteSel({});
    setDeletingCables(false);
    setNbCablesFilter("unused");
    setSubmitting(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    // Ensure a fresh export session whenever the modal opens.
    resetState();
  }, [open, resetState]);

  // Load sites when modal opens
  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const s = await refreshSites({ force: true });
        if (!isAlive()) return;
        if (!siteSel && s.length) setSiteSel(s[0].slug || s[0].name);
      } catch {
        if (isAlive()) setSites([]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshSites, siteSel]);

  // Load locations when in existing-site mode
  useEffect(() => {
    if (!open || mode !== "existing-site" || !siteSel) return;
    (async () => {
      try {
        const rows = await refreshLocations(siteSel, { force: true });
        if (!isAlive()) return;
        setLocations(rows || []);
      } catch {
        if (isAlive()) setLocations([]);
      }
    })();
  }, [open, mode, refreshLocations, siteSel, isAlive]);

  const cableScope = useMemo(() => {
    if (mode !== "existing-site" || !siteSel) return null;
    if (locMode === "existing" && !locSel) return null;
    if (locMode === "new") return null;
    return { site: siteSel, location: locMode === "existing" ? locSel : null };
  }, [locMode, locSel, mode, siteSel]);

  useEffect(() => {
    if (!cableScope?.site) {
      setNbCables([]);
      setNbCablesError(null);
      setDeleteSel({});
      return;
    }
    setNbCablesLoading(true);
    setNbCablesError(null);
    netboxListCables({ site: cableScope.site, location: cableScope.location ?? null })
      .then((rows) => {
        if (!isAlive()) return;
        setNbCables(rows);
      })
      .catch((e) => {
        if (!isAlive()) return;
        setNbCablesError(String(e?.message || e));
      })
      .finally(() => {
        if (isAlive()) setNbCablesLoading(false);
      });
  }, [cableScope?.location, cableScope?.site, isAlive]);

  function buildApplyExportConfig(options: {
    siteMode: "new" | "existing";
    siteSel: any | null;
    newSiteName: string;
    locMode: "none" | "existing" | "new";
    locSel: any | null;
    newLocationName: string;
  }) {
    const {
      siteMode,
      siteSel: siteSelection,
      newSiteName: siteName,
      locMode: locationMode,
      locSel: locationSelection,
      newLocationName: locationName,
    } = options;

    let site: string | undefined;
    if (siteMode === "new") {
      site = siteName.trim() || undefined;
    } else if (siteSelection) {
      site =
        typeof siteSelection === "string"
          ? siteSelection
          : siteSelection.slug || siteSelection.name || undefined;
    }

    let location: string | undefined;
    if (locationMode === "existing" && locationSelection) {
      location =
        typeof locationSelection === "string"
          ? locationSelection
          : locationSelection.slug || locationSelection.name || undefined;
    } else if (locationMode === "new") {
      location = locationName.trim() || undefined;
    }

    const config: any = {
      site,
    };
    if (location) config.location = location;

    Object.keys(config).forEach((key) => {
      if (config[key as keyof typeof config] === undefined) {
        delete config[key as keyof typeof config];
      }
    });

    return config;
  }

  function normalizePortFamily(raw: any): "SDI" | "IP" | "AUDIO" | "CONTROL" {
    if (typeof raw !== "string") {
      return "IP";
    }
    const normalized = raw.trim().toUpperCase();
    if (["SDI", "IP", "AUDIO", "CONTROL"].includes(normalized)) {
      return normalized as "SDI" | "IP" | "AUDIO" | "CONTROL";
    }
    if (normalized === "VIDEO") {
      return "SDI";
    }
    if (normalized === "NETWORK") {
      return "IP";
    }
    if (normalized === "KVMIP" || normalized === "KVM/IP") {
      return "IP";
    }
    return "IP";
  }

  function normalizePortDirection(raw: any): "Input" | "Output" {
    if (typeof raw !== "string") {
      return "Input";
    }
    const normalized = raw.trim().toUpperCase();
    if (normalized === "INPUT") {
      return "Input";
    }
    if (normalized === "OUTPUT") {
      return "Output";
    }
    if (["OUT", "TX", "SOURCE"].includes(normalized)) {
      return "Output";
    }
    if (["IN", "RX", "DEST", "DESTINATION"].includes(normalized)) {
      return "Input";
    }
    return "Input";
  }

  function buildGraphPayload(current: GraphState) {
    const portNameLookup: Record<string, Record<string, string>> = {};
    const devices = current.devices.map((dev) => {
      const rawDeviceType =
        (dev as any).deviceType ||
        (dev as any).device_type ||
        (dev as any).model ||
        (dev as any).type ||
        null;

      const rawManufacturer =
        (dev as any).manufacturer ||
        (dev as any).netbox?.manufacturer?.name ||
        null;

      const nbRole = (dev as any).netbox?.role?.slug || (dev as any).netbox?.role?.name;
      const rawRole = (dev as any).role ?? dev.role;
      const hasNumericRole =
        typeof rawRole === "number" || (typeof rawRole === "string" && /^\d+$/.test(rawRole.trim()));
      const role = hasNumericRole
        ? nbRole || "unknown"
        : rawRole || nbRole || "unknown";

      const ports = (dev.ports || []).map((p, portIndex) => {
        const rawName = typeof p.name === "string" ? p.name.trim() : "";
        const rawLabel = typeof (p as any).label === "string" ? (p as any).label.trim() : "";
        const portFamily = normalizePortFamily(p.family ?? (p as any).nbFamily ?? (p as any).type ?? null);
        const portName = rawName && !looksLikeUuid(rawName)
          ? rawName
          : rawLabel && !looksLikeUuid(rawLabel)
            ? rawLabel
            : `${portFamily}-${String(portIndex + 1).padStart(2, "0")}`;
        if (!portNameLookup[dev.id]) {
          portNameLookup[dev.id] = {};
        }
        if (p.id) {
          portNameLookup[dev.id][String(p.id)] = portName;
        }
        return {
          id: portName,
          name: portName,
          // ✅ important: let NetBox know the interface/fiber/BNC type
          type: (p as any).type ?? (p as any).nbType ?? null,
          family: portFamily,
          direction: normalizePortDirection((p as any).direction),
          kind: (p as any).portKind || p.kind || null,
          nbFamily: (p as any).nbFamily || null,
          nb_family: (p as any).nb_family || (p as any).nbFamily || null,
          source: p.source ?? null,

          netboxObjectType: (p as any).netboxObjectType ?? null,
          netboxObjectId: (p as any).netboxObjectId ?? null,
          netboxTemplateId: (p as any).netboxTemplateId ?? null,

          description: p.description ?? null,
          label: p.label ?? null,

          rearPortName: p.rearPortName ?? null,
          rearPortPosition: p.rearPortPosition ?? null,
          positions: p.positions ?? null,
        };
      });

      return {
        id: dev.id,
        name: normalizeDeviceName(dev),
        role,
        site: (dev as any).site ?? null,
        manufacturer: rawManufacturer,
        deviceType: rawDeviceType,
        netbox: (dev as any).netbox ?? null,
        ports,
      };
    });

    const resolvePortName = (deviceId: string, portId?: string | null, portName?: string | null) => {
      if (portName && typeof portName === "string" && portName.trim()) {
        return portName.trim();
      }
      if (portId && portNameLookup[deviceId]?.[portId]) {
        return portNameLookup[deviceId][portId];
      }
      return "unknown-port";
    };

    const connections = current.connections.map((conn) => {
      const fromPortName = resolvePortName(conn.from.deviceId, conn.from.portId, conn.from.portName);
      const toPortName = resolvePortName(conn.to.deviceId, conn.to.portId, conn.to.portName);
      return {
        id: conn.id,
        label: conn.label ?? null,
        family: conn.family ?? null,
        type: conn.type ?? null,
        connectionType: conn.connectionType ?? null,
        patchPanel: conn.patchPanel ?? null,

        fromDevice: conn.from.deviceId,
        fromPort: fromPortName,
        toDevice: conn.to.deviceId,
        toPort: toPortName,

        from: {
          ...conn.from,
          portId: null,
          portName: fromPortName,
          nbFamily: (conn.from as any).nbFamily ?? null,
          portKind: (conn.from as any).portKind ?? null,
        },
        to: {
          ...conn.to,
          portId: null,
          portName: toPortName,
          nbFamily: (conn.to as any).nbFamily ?? null,
          portKind: (conn.to as any).portKind ?? null,
        },
      };
    });

    return {
      devices,
      connections,
      policy: (current as any).policy ?? "mixed-allowed",
    };
  }

  const run = async (
    overrideConfig?: {
      devices?: Record<string, boolean>;
      cables?: Record<string, boolean>;
    },
    options?: { forceModify?: boolean; skipReview?: boolean }
  ) => {
    if (!isAlive()) return;
    const forceModify = Boolean(options?.forceModify);
    const skipReview = Boolean(options?.skipReview);
    if (!overrideConfig) {
      setConflictPlan(null);
      setForceDevices({});
      setForceCables({});
    }
    setSubmitting(true);
    setLog([]);
    if (!graph) {
      if (isAlive()) {
        setLog(["No graph loaded"]);
        setSubmitting(false);
      }
      return;
    }

    try {
      let siteSlugFinal = "";

      if (mode === "new-site") {
        if (!newSiteName.trim()) {
          if (isAlive()) {
            alert("Enter a new Site name.");
            setSubmitting(false);
          }
          return;
        }
        siteSlugFinal = newSiteName.trim();
      } else {
        if (!siteSel) {
          if (isAlive()) {
            alert("Pick an existing site.");
            setSubmitting(false);
          }
          return;
        }
        siteSlugFinal = siteSel;
      }

      if (mode === "existing-site") {
        if (locMode === "existing" && !locSel) {
          if (isAlive()) {
            alert("Pick a location or change mode.");
            setSubmitting(false);
          }
          return;
        }
        if (locMode === "new" && !locNewName.trim()) {
          if (isAlive()) {
            alert("Enter a location name.");
            setSubmitting(false);
          }
          return;
        }
      }

      push("Building export payload for backend apply-export...");

      const projectId = getSessionProjectId();
      const configPayload = buildApplyExportConfig({
        siteMode: mode === "new-site" ? "new" : "existing",
        siteSel: siteSel || null,
        newSiteName,
        locMode,
        locSel: locSel || null,
        newLocationName: locNewName,
      });
      if (overrideConfig) {
        const deviceEntries = Object.entries(overrideConfig.devices ?? {}).filter(([, force]) => force);
        const cableEntries = Object.entries(overrideConfig.cables ?? {}).filter(([, force]) => force);
        if (deviceEntries.length || cableEntries.length) {
          configPayload.overrides = {};
          if (deviceEntries.length) {
            configPayload.overrides.devices = Object.fromEntries(
              deviceEntries.map(([name]) => [name, { force: true }])
            );
          }
          if (cableEntries.length) {
            configPayload.overrides.cables = Object.fromEntries(
              cableEntries.map(([key]) => [key, { force: true }])
            );
          }
        }
      }
      if (forceModify || skipReview) {
        configPayload.force_modify = true;
        configPayload.skip_review = true;
      }
      const graphPayload = buildGraphPayload(graph);

      push(
        `Calling /netbox/apply-export for site "${configPayload.site || siteSlugFinal}"` +
          (configPayload.location ? `, location "${configPayload.location}"` : "") +
          (projectId ? ` (projectId=${projectId})` : "")
      );

      try {
        console.debug("Export sample port", graphPayload.devices?.[0]?.ports?.[0]);
        const res = await netboxApplyExport({
          graph: graphPayload,
          config: configPayload,
          projectId,
        });

        const createdDevices = res?.createdDevices ?? res?.devicesCreated ?? 0;
        const createdPorts = res?.createdPorts ?? res?.portsCreated ?? 0;
        const createdCables = res?.createdCables ?? res?.cablesCreated ?? 0;

        push(
          `Backend apply-export completed: devices=${createdDevices}, ports=${createdPorts}, cables=${createdCables}.`
        );

        if (res?.errors && Array.isArray(res.errors) && res.errors.length) {
          res.errors.forEach((e: any) => push(`ERROR: ${typeof e === "string" ? e : JSON.stringify(e)}`));
        }

        if (res && res.ok === false) {
          alert("Export finished with errors. See log for details.");
          setSubmitting(false);
          return;
        }

        alert("Canvas export to NetBox completed successfully.");
        setConflictPlan(null);
        setForceDevices({});
        setForceCables({});
        await refreshSites({ force: true });
        if (mode === "existing-site" && siteSel) {
          await refreshLocations(siteSel, { force: true });
        }
        onClose();
      } catch (err: any) {
        const message = err?.message || String(err);
        if (typeof message === "string" && message.includes("HTTP 409")) {
          let payload: any = null;
          const jsonStart = message.indexOf("{");
          if (jsonStart >= 0) {
            try {
              payload = JSON.parse(message.slice(jsonStart));
            } catch {
              payload = null;
            }
          }
          const detail = payload?.detail || payload;
          const plan = detail?.plan || detail?.detail?.plan;
          if (plan && skipReview) {
            push("ERROR: Conflicts detected during force modify; export was not applied.");
            setSubmitting(false);
            return;
          }
          if (plan) {
            setConflictPlan(plan);
            const nextForce: Record<string, boolean> = {};
            const nextCableForce: Record<string, boolean> = {};
            (plan.devices || []).forEach((d: NetboxPlannedDevice) => {
              if (d?.exists && Array.isArray(d?.conflicts) && d.conflicts.length) {
                nextForce[d.name] = false;
              }
            });
            (plan.cables || []).forEach((c: NetboxPlannedCable) => {
              if (Array.isArray(c?.conflicts) && c.conflicts.length && c.key) {
                nextCableForce[c.key] = false;
              }
            });
            setForceDevices(nextForce);
            setForceCables(nextCableForce);
            push("Conflicts detected. Review and retry.");
            setSubmitting(false);
            return;
          }
        }
        push(`Backend apply-export failed: ${message}`);
        alert("Export failed. See log for details.");
        setSubmitting(false);
      }
    } catch (e: any) {
      console.error(e);
      push(`ERROR: ${e?.message || String(e)}`);
      if (isAlive()) alert("Export failed. Check console/log for details.");
    } finally {
      if (isAlive()) setSubmitting(false);
    }
  };

  const plannedConnections = useMemo(() => {
    if (!graph) return [];
    const graphPayload = buildGraphPayload(graph);
    return (graphPayload.connections || []).map((conn: any) => ({
      label: conn.label ?? null,
      a_device: stripUuidSuffix(deviceNameLookup[conn.fromDevice] ?? conn.fromDevice),
      a_port: conn.fromPort,
      b_device: stripUuidSuffix(deviceNameLookup[conn.toDevice] ?? conn.toDevice),
      b_port: conn.toPort,
    }));
  }, [graph, deviceNameLookup]);

  const normEnd = (dev: string, port: string) => `${dev}::${port}`;
  const normPair = (aDev: string, aPort: string, bDev: string, bPort: string) => {
    const x = normEnd(aDev, aPort);
    const y = normEnd(bDev, bPort);
    return x < y ? `${x}--${y}` : `${y}--${x}`;
  };

  const plannedPairs = useMemo(
    () => new Set(plannedConnections.map((c) => normPair(c.a_device, c.a_port, c.b_device, c.b_port))),
    [plannedConnections]
  );
  const plannedLabels = useMemo(
    () =>
      new Set(
        plannedConnections
          .map((c) => (typeof c.label === "string" ? c.label.trim().toLowerCase() : ""))
          .filter(Boolean)
      ),
    [plannedConnections]
  );

  const nbRows = useMemo(
    () =>
      nbCables.map((c) => {
        const pair = normPair(c.a_device, c.a_port, c.b_device, c.b_port);
        const labelKey = typeof c.label === "string" ? c.label.trim().toLowerCase() : "";
        const inPlan = plannedPairs.has(pair) || (labelKey && plannedLabels.has(labelKey));
        return {
          ...c,
          pair,
          inPlan,
        };
      }),
    [nbCables, plannedLabels, plannedPairs]
  );

  const filteredNbRows = useMemo(() => {
    if (nbCablesFilter === "in-plan") {
      return nbRows.filter((row) => row.inPlan);
    }
    if (nbCablesFilter === "all") {
      return nbRows;
    }
    return nbRows.filter((row) => !row.inPlan);
  }, [nbCablesFilter, nbRows]);

  const unusedRows = useMemo(() => nbRows.filter((row) => !row.inPlan), [nbRows]);
  const allUnusedSelected = unusedRows.length > 0 && unusedRows.every((row) => deleteSel[row.id]);
  const someUnusedSelected = unusedRows.some((row) => deleteSel[row.id]);

  useEffect(() => {
    if (nbSelectAllRef.current) {
      nbSelectAllRef.current.indeterminate = someUnusedSelected && !allUnusedSelected;
    }
  }, [allUnusedSelected, someUnusedSelected]);

  useEffect(() => {
    setDeleteSel((prev) => {
      const next: Record<number, boolean> = {};
      for (const row of unusedRows) {
        if (prev[row.id]) {
          next[row.id] = true;
        }
      }
      return next;
    });
  }, [unusedRows]);

  const conflictDevices = (conflictPlan?.devices || []).filter(
    (device: NetboxPlannedDevice) =>
      device?.exists && Array.isArray(device?.conflicts) && device.conflicts.length
  );
  const conflictPorts = (conflictPlan?.ports || []).filter(
    (port: NetboxPlannedPort) => Array.isArray(port?.conflicts) && port.conflicts.length
  );
  const conflictCables = (conflictPlan?.cables || []).filter(
    (cable: NetboxPlannedCable) => Array.isArray(cable?.conflicts) && cable.conflicts.length
  );
  const portGroups = useMemo(() => {
    const grouped: Record<string, NetboxPlannedPort[]> = {};
    for (const port of conflictPorts) {
      const key = port.device_name || "Unknown device";
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(port);
    }
    return grouped;
  }, [conflictPorts]);
  const cableGroups = useMemo(() => {
    const grouped: Record<string, NetboxPlannedCable[]> = {};
    for (const cable of conflictCables) {
      const key = cable.a_device || "Unknown device";
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(cable);
    }
    return grouped;
  }, [conflictCables]);
  const hasForcedSelection =
    Object.values(forceDevices).some(Boolean) || Object.values(forceCables).some(Boolean);
  const hasAnyConflicts =
    conflictDevices.length > 0 || conflictPorts.length > 0 || conflictCables.length > 0;

  const deviceAllSelected =
    conflictDevices.length > 0 && conflictDevices.every((device) => forceDevices[device.name]);
  const deviceSomeSelected = conflictDevices.some((device) => forceDevices[device.name]);
  const cableAllSelected =
    conflictCables.length > 0 && conflictCables.every((cable) => forceCables[cable.key]);
  const cableSomeSelected = conflictCables.some((cable) => forceCables[cable.key]);

  useEffect(() => {
    if (deviceSelectAllRef.current) {
      deviceSelectAllRef.current.indeterminate = deviceSomeSelected && !deviceAllSelected;
    }
  }, [deviceAllSelected, deviceSomeSelected]);

  useEffect(() => {
    if (cableSelectAllRef.current) {
      cableSelectAllRef.current.indeterminate = cableSomeSelected && !cableAllSelected;
    }
  }, [cableAllSelected, cableSomeSelected]);

  if (!open) return null;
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
          width: 1040,
          maxHeight: "85vh",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Export Canvas → NetBox</h3>
          <button onClick={onClose} style={{ background: "transparent", color: "#ccc" }}>
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflow: "auto" }}>
          {/* Mode */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                checked={mode === "new-site"}
                onChange={() => setMode("new-site")}
              />
              <span>New Site</span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                checked={mode === "existing-site"}
                onChange={() => setMode("existing-site")}
              />
              <span>Existing Site (optionally with Location)</span>
            </label>
          </div>

          {/* New Site */}
          {mode === "new-site" && (
            <div className="grid grid-cols-2 gap-3 mt-3">
              <label>
                <div className="text-xs text-slate-400">Site name</div>
                <input
                  value={newSiteName}
                  onChange={(e) => setNewSiteName(e.target.value)}
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  placeholder="e.g. Canvas Export 2025-03-10"
                />
              </label>
              <label>
                <div className="text-xs text-slate-400">Site slug (optional)</div>
                <input
                  value={newSiteSlug}
                  onChange={(e) => setNewSiteSlug(e.target.value)}
                  className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  placeholder="auto-from-name if empty"
                />
              </label>
            </div>
          )}

          {/* Existing Site + optional Location */}
          {mode === "existing-site" && (
            <div className="rounded border border-slate-700 p-2 mt-3">
              <div className="grid grid-cols-2 gap-3">
                <label>
                  <div className="text-xs text-slate-400">Site</div>
                  <select
                    value={siteSel}
                    onChange={(e) => setSiteSel(e.target.value)}
                    className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.slug || s.name}>
                        {s.name} {s.slug ? `(${s.slug})` : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <div className="text-xs text-slate-400">Location mode</div>
                  <select
                    value={locMode}
                    onChange={(e) => setLocMode(e.target.value as any)}
                    className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                  >
                    <option value="none">— none —</option>
                    <option value="existing">Select existing</option>
                    <option value="new">Create new</option>
                  </select>
                </label>
              </div>

              {locMode === "existing" && (
                <div className="grid grid-cols-2 gap-3 mt-2">
                  <label>
                    <div className="text-xs text-slate-400">Location</div>
                    <select
                      value={locSel}
                      onChange={(e) => setLocSel(e.target.value)}
                      className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    >
                      <option value="">— pick —</option>
                      {locations.map((l: any) => (
                        <option key={l.id} value={l.slug || l.name}>
                          {l.name} {l.slug ? `(${l.slug})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {locMode === "new" && (
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <div className="text-xs text-slate-400">Location name</div>
                    <input
                      value={locNewName}
                      onChange={(e) => setLocNewName(e.target.value)}
                      className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                  <label>
                    <div className="text-xs text-slate-400">Location slug (optional)</div>
                    <input
                      value={locNewSlug}
                      onChange={(e) => setLocNewSlug(e.target.value)}
                      className="w-full mt-1 bg-slate-800 border border-slate-700 rounded px-2 py-1"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="mt-3 rounded border border-slate-700 p-2 h-40 overflow-auto text-xs whitespace-pre-wrap">
            {hasGraph ? (log.length ? log.join("\n") : "Ready.") : "No graph loaded"}
          </div>

          {conflictPlan && (
            <div className="mt-3 rounded border border-slate-700 p-2 text-sm">
              <div className="font-semibold text-slate-200">Conflicts detected</div>
              {hasAnyConflicts ? (
                <>
                  <div className="mt-2 space-y-4" style={{ maxHeight: "38vh", overflow: "auto" }}>
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                        <span>Devices</span>
                        {conflictDevices.length > 0 && (
                          <label className="flex items-center gap-2 text-[11px] text-slate-300">
                            <input
                              ref={deviceSelectAllRef}
                              type="checkbox"
                              checked={deviceAllSelected}
                              onChange={(e) =>
                                setForceDevices((prev) => {
                                  const next = { ...prev };
                                  conflictDevices.forEach((device) => {
                                    next[device.name] = e.target.checked;
                                  });
                                  return next;
                                })
                              }
                            />
                            <span>Select all</span>
                          </label>
                        )}
                      </div>
                      {conflictDevices.length ? (
                        <div className="mt-2 space-y-2">
                          {conflictDevices.map((device: NetboxPlannedDevice) => {
                            const isSelected = !!forceDevices[device.name];
                            const key = `device:${device.name}`;
                            const issueCount = device.conflicts?.length ?? 0;
                            return (
                              <div
                                key={device.name}
                                className={`rounded border p-2 ${
                                  isSelected
                                    ? "border-emerald-500/70 bg-emerald-500/10"
                                    : "border-slate-800"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(key)}
                                  className="flex w-full items-center justify-between text-left text-xs text-slate-100"
                                >
                                  <span className="font-medium">
                                    {displayDeviceName(device.name)} ({issueCount} issues)
                                  </span>
                                  <span className="text-slate-400">
                                    {expanded[key] ? "▾" : "▸"}
                                  </span>
                                </button>
                                {expanded[key] && (
                                  <ul className="mt-1 list-disc pl-5 text-xs text-slate-300">
                                    {(device.conflicts || []).map((c: string, idx: number) => (
                                      <li key={`${device.name}-conflict-${idx}`}>{c}</li>
                                    ))}
                                  </ul>
                                )}
                                <label className="mt-2 flex items-center gap-2 text-xs text-slate-200">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) =>
                                      setForceDevices((prev) => ({
                                        ...prev,
                                        [device.name]: e.target.checked,
                                      }))
                                    }
                                  />
                                  <span>Force update this device</span>
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-2 text-xs text-slate-400">No device conflicts.</div>
                      )}
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-slate-300">Ports</div>
                      {conflictPorts.length ? (
                        <div className="mt-2 space-y-2">
                          {Object.entries(portGroups).map(([deviceName, ports]) => {
                            const groupKey = `ports:${deviceName}`;
                            const groupIssues = ports.reduce(
                              (sum, port) => sum + (port.conflicts?.length ?? 0),
                              0
                            );
                            return (
                              <div key={deviceName} className="rounded border border-slate-800 p-2">
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(groupKey)}
                                  className="flex w-full items-center justify-between text-left text-xs text-slate-100"
                                >
                                  <span className="font-medium">
                                    {displayDeviceName(deviceName)} ({groupIssues} issues)
                                  </span>
                                  <span className="text-slate-400">
                                    {expanded[groupKey] ? "▾" : "▸"}
                                  </span>
                                </button>
                                {expanded[groupKey] && (
                                  <div className="mt-2 space-y-2">
                                    {ports.map((port: NetboxPlannedPort, idx: number) => {
                                      const key = `port:${port.device_name}:${port.name}:${idx}`;
                                      const issueCount = port.conflicts?.length ?? 0;
                                      return (
                                        <div
                                          key={`${port.device_name}-${port.name}-${idx}`}
                                          className="rounded border border-slate-800 p-2"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => toggleExpanded(key)}
                                            className="flex w-full items-center justify-between text-left text-xs text-slate-100"
                                          >
                                            <span className="font-medium">
                                              {displayDeviceName(port.device_name)} / {port.name} (
                                              {issueCount} issues)
                                            </span>
                                            <span className="text-slate-400">
                                              {expanded[key] ? "▾" : "▸"}
                                            </span>
                                          </button>
                                          {expanded[key] && (
                                            <ul className="mt-1 list-disc pl-5 text-xs text-slate-300">
                                              {(port.conflicts || []).map((c: string, cidx: number) => (
                                                <li key={`${port.device_name}-${port.name}-conflict-${cidx}`}>
                                                  {c}
                                                </li>
                                              ))}
                                            </ul>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-2 text-xs text-slate-400">No port conflicts.</div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                        <span>Cables</span>
                        {conflictCables.length > 0 && (
                          <label className="flex items-center gap-2 text-[11px] text-slate-300">
                            <input
                              ref={cableSelectAllRef}
                              type="checkbox"
                              checked={cableAllSelected}
                              onChange={(e) =>
                                setForceCables((prev) => {
                                  const next = { ...prev };
                                  conflictCables.forEach((cable) => {
                                    next[cable.key] = e.target.checked;
                                  });
                                  return next;
                                })
                              }
                            />
                            <span>Select all</span>
                          </label>
                        )}
                      </div>
                      {conflictCables.length ? (
                        <div className="mt-2 space-y-2">
                          {Object.entries(cableGroups).map(([deviceName, cables]) => {
                            const groupKey = `cables:${deviceName}`;
                            const groupIssues = cables.reduce(
                              (sum, cable) => sum + (cable.conflicts?.length ?? 0),
                              0
                            );
                            return (
                              <div key={deviceName} className="rounded border border-slate-800 p-2">
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(groupKey)}
                                  className="flex w-full items-center justify-between text-left text-xs text-slate-100"
                                >
                                  <span className="font-medium">
                                    {displayDeviceName(deviceName)} ({groupIssues} issues)
                                  </span>
                                  <span className="text-slate-400">
                                    {expanded[groupKey] ? "▾" : "▸"}
                                  </span>
                                </button>
                                {expanded[groupKey] && (
                                  <div className="mt-2 space-y-2">
                                    {cables.map((cable: NetboxPlannedCable) => {
                                      const key = `cable:${cable.key}`;
                                      const issueCount = cable.conflicts?.length ?? 0;
                                      const isSelected = !!forceCables[cable.key];
                                      return (
                                        <div
                                          key={cable.key}
                                          className={`rounded border p-2 ${
                                            isSelected
                                              ? "border-emerald-500/70 bg-emerald-500/10"
                                              : "border-slate-800"
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => toggleExpanded(key)}
                                            className="flex w-full items-center justify-between text-left text-xs text-slate-100"
                                          >
                                            <span className="font-medium">
                                              {cable.label ? `${cable.label} — ` : ""}
                                              {displayDeviceName(cable.a_device)}:{cable.a_port} →{" "}
                                              {displayDeviceName(cable.b_device)}:{cable.b_port} (
                                              {issueCount} issues)
                                            </span>
                                            <span className="text-slate-400">
                                              {expanded[key] ? "▾" : "▸"}
                                            </span>
                                          </button>
                                          {expanded[key] && (
                                            <ul className="mt-1 list-disc pl-5 text-xs text-slate-300">
                                              {(cable.conflicts || []).map((c: string, idx: number) => (
                                                <li key={`${cable.key}-conflict-${idx}`}>{c}</li>
                                              ))}
                                            </ul>
                                          )}
                                          <label className="mt-2 flex items-center gap-2 text-xs text-slate-200">
                                            <input
                                              type="checkbox"
                                              checked={isSelected}
                                              onChange={(e) =>
                                                setForceCables((prev) => ({
                                                  ...prev,
                                                  [cable.key]: e.target.checked,
                                                }))
                                              }
                                            />
                                            <span>
                                              Force rewire (delete conflicting existing cable(s) and apply this
                                              connection)
                                            </span>
                                          </label>
                                          {forceCables[cable.key] && (
                                            <div className="mt-1 text-[11px] text-amber-300">
                                              This will remove existing cable(s) occupying these ports in NetBox.
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-2 text-xs text-slate-400">No cable conflicts.</div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="mt-2 text-xs text-slate-300">No conflicts available.</div>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => run({ devices: forceDevices, cables: forceCables })}
                  disabled={submitting || !hasForcedSelection}
                  className="px-3 py-2 rounded bg-purple-600 hover:bg-purple-700 text-xs"
                >
                  Retry export (force selected)
                </button>
                <button
                  onClick={() => {
                    setConflictPlan(null);
                    setForceDevices({});
                    setForceCables({});
                  }}
                  className="px-3 py-2 rounded bg-slate-700 text-xs"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 rounded border border-slate-700 p-2 text-sm">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-200">Existing NetBox cables</div>
              {cableScope?.site && (
                <div className="text-[11px] text-slate-400">
                  Scope: {cableScope.site}
                  {cableScope.location ? ` / ${cableScope.location}` : ""}
                </div>
              )}
            </div>
            {!cableScope?.site && (
              <div className="mt-2 text-xs text-slate-400">
                Select an existing site (and optional location) to view cables available for cleanup.
              </div>
            )}
            {cableScope?.site && (
              <>
                <div className="mt-2 text-xs text-slate-300">
                  Total: {nbRows.length} · In plan: {nbRows.filter((row) => row.inPlan).length} · Unused:{" "}
                  {unusedRows.length}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setNbCablesFilter("unused")}
                    className={`rounded px-2 py-1 ${
                      nbCablesFilter === "unused" ? "bg-slate-700 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Unused
                  </button>
                  <button
                    type="button"
                    onClick={() => setNbCablesFilter("all")}
                    className={`rounded px-2 py-1 ${
                      nbCablesFilter === "all" ? "bg-slate-700 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setNbCablesFilter("in-plan")}
                    className={`rounded px-2 py-1 ${
                      nbCablesFilter === "in-plan" ? "bg-slate-700 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    In plan
                  </button>
                  <label className="ml-auto flex items-center gap-2 text-[11px] text-slate-300">
                    <input
                      ref={nbSelectAllRef}
                      type="checkbox"
                      checked={allUnusedSelected}
                      disabled={!unusedRows.length}
                      onChange={(e) =>
                        setDeleteSel((prev) => {
                          const next = { ...prev };
                          unusedRows.forEach((row) => {
                            if (e.target.checked) {
                              next[row.id] = true;
                            } else {
                              delete next[row.id];
                            }
                          });
                          return next;
                        })
                      }
                    />
                    <span>Select all unused</span>
                  </label>
                </div>
                {nbCablesLoading && <div className="mt-2 text-xs text-slate-400">Loading cables…</div>}
                {nbCablesError && (
                  <div className="mt-2 text-xs text-rose-400">Failed to load cables: {nbCablesError}</div>
                )}
                {!nbCablesLoading && !filteredNbRows.length && (
                  <div className="mt-2 text-xs text-slate-400">No cables found for this filter.</div>
                )}
                <div className="mt-2 space-y-2">
                  {filteredNbRows.map((cable) => {
                    const isUnused = !cable.inPlan;
                    const isSelected = !!deleteSel[cable.id];
                    return (
                      <div
                        key={cable.id}
                        className={`rounded border p-2 text-xs ${
                          isSelected ? "border-emerald-500/70 bg-emerald-500/10" : "border-slate-800"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {isUnused ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) =>
                                setDeleteSel((prev) => ({ ...prev, [cable.id]: e.target.checked }))
                              }
                            />
                          ) : (
                            <span className="rounded bg-emerald-900/40 px-2 py-0.5 text-[10px] text-emerald-200">
                              In plan
                            </span>
                          )}
                          <div className="flex-1 text-slate-100">
                            {cable.label ? `${cable.label} — ` : ""}
                            {cable.a_device}/{cable.a_port} → {cable.b_device}/{cable.b_port}
                          </div>
                          {isUnused && (
                            <span className="rounded bg-amber-900/40 px-2 py-0.5 text-[10px] text-amber-200">
                              Unused
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    className="px-3 py-2 rounded bg-rose-600 hover:bg-rose-700 text-xs disabled:opacity-50"
                    disabled={deletingCables || !Object.values(deleteSel).some(Boolean)}
                    onClick={async () => {
                      const ids = Object.entries(deleteSel)
                        .filter(([, v]) => v)
                        .map(([id]) => Number(id));
                      if (!ids.length) return;
                      if (!cableScope?.site) return;
                      if (!window.confirm(`Delete ${ids.length} unused cable(s) from NetBox?`)) {
                        return;
                      }
                      setDeletingCables(true);
                      setNbCablesError(null);
                      try {
                        await netboxDeleteCables({ cable_ids: ids });
                        const rows = await netboxListCables({
                          site: cableScope.site,
                          location: cableScope.location ?? null,
                        });
                        if (isAlive()) {
                          setNbCables(rows);
                          setDeleteSel({});
                        }
                      } catch (e: any) {
                        if (isAlive()) setNbCablesError(String(e?.message || e));
                      } finally {
                        if (isAlive()) setDeletingCables(false);
                      }
                    }}
                  >
                    {deletingCables ? "Deleting…" : "Delete selected unused cables"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onClose} className="px-3 py-2 rounded bg-slate-700">
            Cancel
          </button>
          <button
            onClick={() => run(undefined, { forceModify: true, skipReview: true })}
            disabled={
              submitting || !hasGraph || (mode === "new-site" ? !newSiteName.trim() : !siteSel)
            }
            className="px-3 py-2 rounded bg-slate-700 hover:bg-slate-600"
          >
            Force Modify
          </button>
          <button
            onClick={() => run()}
            disabled={
              submitting || !hasGraph || (mode === "new-site" ? !newSiteName.trim() : !siteSel)
            }
            className="px-3 py-2 rounded bg-purple-600 hover:bg-purple-700"
          >
            {submitting ? "Exporting…" : "Export Canvas"}
          </button>
        </div>
      </div>
    </div>
  );
}
