// frontend/src/components/modals/NetboxExportCanvasModal.tsx
import React, { useEffect, useRef, useState } from "react";
import type { GraphState } from "../../lib/editor";
import {
  ensureNetboxSite,
  ensureNetboxLocation,
  fetchNetboxDeviceWithPorts,
  ensureNetboxRole,
  ensureNetboxManufacturer,
  ensureNetboxDeviceType,
  ensureNetboxDevice,
  syncDevicePorts,
  syncDeviceTypeComponents,
  netboxApplyExport,
  createNetboxCable,
  deleteNetboxCable,
  patchNetboxCable,
  normalizeHexColor,
  type NetboxSite,
  type RearPortInput,
  type FrontPortInput,
  type InterfaceInput,
} from "../../lib/api";
import { getSessionProjectId } from "../../lib/projectSession";
import { useSafeAsync } from "../../hooks/useSafeAsync";
import { useNetboxRegistry } from "../../hooks/useNetboxRegistry";

/* ===== local helpers (copied from App.tsx) ===== */
function extractId(obj: any): number | undefined {
  if (!obj) return undefined;
  const cands: any[] = [obj?.id, obj?.device?.id, obj?.data?.id, obj?.result?.id, obj?.pk];
  for (const c of cands) {
    const n = typeof c === "string" ? parseInt(c, 10) : c;
    if (Number.isFinite(n) && n > 0) return n as number;
  }
  return undefined;
}

function initialsForLocation(name: string) {
  const words = String(name || "")
    .split(/[\s_-]+/)
    .filter(Boolean);
  return words.map((w) => w[0]).join("").toUpperCase();
}

function directionFromText(name?: string, desc?: string): "IN" | "OUT" {
  const s = `${name || ""} ${desc || ""}`.toLowerCase();
  const m = s.match(/\bdir\s*[:=]\s*(in|out)\b/);
  if (m) return m[1].toUpperCase() as "IN" | "OUT";
  const hasIn = /\b(in|input)\b/.test(s);
  const hasOut = /\b(out|output)\b/.test(s);
  if (hasIn && !hasOut) return "IN";
  if (hasOut && !hasIn) return "OUT";
  return "IN";
}

function portCommentFor(graph: GraphState, deviceId: string, portName: string, dir?: "IN" | "OUT") {
  const dev = graph.devices.find((p) => p.id === deviceId);
  if (!dev?.ports) return null;
  const matchDir = dir ? dev.ports.find((p) => p.direction === dir && p.name === portName) : undefined;
  const match = matchDir ?? dev.ports.find((p) => p.name === portName);
  if (!match) return null;
  const raw = dir === "OUT" ? match.commentOut ?? match.commentIn : match.commentIn ?? match.commentOut;
  const trimmed = (raw ?? "").trim();
  return trimmed || null;
}

function mergeDescription(comment: string | null, existing?: string, dirTag?: string) {
  const parts: string[] = [];
  const existingTrim = (existing ?? "").trim();
  if (comment && comment.trim()) parts.push(comment.trim());
  if (dirTag && !parts.some((p) => p.toLowerCase().includes("dir="))) parts.push(dirTag);
  if (existingTrim && !parts.includes(existingTrim)) parts.push(existingTrim);
  const joined = parts.join(" | ").trim();
  return joined || undefined;
}

function canonicalDeviceBaseName(raw: string) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const withoutPrefix = trimmed.replace(/^[sSrR]\s+/, "");
  return withoutPrefix.replace(/-\d+$/, "").trim().toLowerCase();
}

function canonicalDeviceDisplayName(raw: string) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const prefixMatch = trimmed.match(/^([sSrR])\s+(.+)$/);
  const prefix = prefixMatch ? `${prefixMatch[1]} ` : "";
  const name = prefixMatch ? prefixMatch[2] : trimmed;
  return `${prefix}${name.replace(/-\d+$/, "").trim()}`.trim();
}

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

  const [autoPrefix, setAutoPrefix] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const push = (s: string) => {
    if (isAlive()) setLog((L) => [...L, s]);
  };
  const hasGraph = !!graph;

  const { sites: registrySites, locations: registryLocations, refreshSites, refreshLocations } = useNetboxRegistry();
  const deviceLookupCacheRef = useRef(new Map<string, any | null>());
  const devicePortsCacheRef = useRef(new Map<number, any>());

  useEffect(() => setSites(registrySites), [registrySites]);
  useEffect(() => setLocations(registryLocations), [registryLocations]);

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

  async function fetchDeviceWithPortsCached(siteSlug: string, rawName: string) {
    const canonicalBase = canonicalDeviceBaseName(rawName);
    const cacheName = canonicalBase || String(rawName || "").trim().toLowerCase();
    if (!cacheName) return { canonicalBase, payload: null as any };
    const cacheKey = `${siteSlug.toLowerCase()}::${cacheName}`;
    if (deviceLookupCacheRef.current.has(cacheKey)) {
      return { canonicalBase, payload: deviceLookupCacheRef.current.get(cacheKey) };
    }

    const candidates = Array.from(
      new Set(
        [canonicalBase, canonicalDeviceDisplayName(rawName), rawName]
          .map((cand) => String(cand || "").trim())
          .filter(Boolean)
      )
    );

    for (const candidate of candidates) {
      try {
        const payload = await fetchNetboxDeviceWithPorts(candidate.toLowerCase(), siteSlug.toLowerCase());
        deviceLookupCacheRef.current.set(cacheKey, payload || null);
        return { canonicalBase, payload };
      } catch {
        // continue
      }
    }
    deviceLookupCacheRef.current.set(cacheKey, null);
    return { canonicalBase, payload: null as any };
  }

  async function deviceExistsInSite(siteSlug: string, name: string) {
    const resolved = await fetchDeviceWithPortsCached(siteSlug, name);
    const id = extractId((resolved.payload as any)?.device) || extractId(resolved.payload as any);
    return !!id;
  }

  async function uniqueDeviceName(
    siteSlug: string,
    desired: string,
    locName: string | null
  ): Promise<string> {
    const resolved = await fetchDeviceWithPortsCached(siteSlug, desired);
    const existingName = resolved.payload?.device?.name;
    if (existingName) return existingName;
    const canonical = canonicalDeviceDisplayName(desired) || desired;
    if (!(await deviceExistsInSite(siteSlug, canonical))) return canonical;

    const prefix = initialsForLocation(locName || "");
    if (prefix && autoPrefix) {
      const withPrefix = `${prefix} ${canonical}`.trim();
      if (!(await deviceExistsInSite(siteSlug, withPrefix))) return withPrefix;
    }
    return `${canonical}-${Date.now()}`;
  }

  async function getDevicePorts(nbDeviceId: number) {
    if (devicePortsCacheRef.current.has(nbDeviceId)) return devicePortsCacheRef.current.get(nbDeviceId);
    const full = await fetchNetboxDeviceWithPorts(String(nbDeviceId));
    devicePortsCacheRef.current.set(nbDeviceId, full || {});
    return full || {};
  }

  // Best-effort match by name: interface > front_port > rear_port
  async function resolveTerminationByName(nbDeviceId: number, portName: string) {
    const full = await getDevicePorts(nbDeviceId);
    const want = String(portName || "").toLowerCase();

    const byName = (arr: any[] | undefined) =>
      (arr || []).find((x: any) => String(x.name || "").toLowerCase() === want);

    const iface = byName(full.interfaces);
    if (iface) {
      const cableId = (iface as any)?.cable?.id ?? (iface as any)?.cable ?? undefined;
      const peerDeviceId = (iface as any)?.cable_peer?.device?.id;
      return { kind: "interface", id: iface.id as number, cableId, peerDeviceId } as const;
    }

    const front = byName(full.front_ports);
    if (front) {
      const cableId = (front as any)?.cable?.id ?? (front as any)?.cable ?? undefined;
      const peerDeviceId = (front as any)?.cable_peer?.device?.id;
      return { kind: "front_port", id: front.id as number, cableId, peerDeviceId } as const;
    }

    const rear = byName(full.rear_ports);
    if (rear) {
      const cableId = (rear as any)?.cable?.id ?? (rear as any)?.cable ?? undefined;
      const peerDeviceId = (rear as any)?.cable_peer?.device?.id;
      return { kind: "rear_port", id: rear.id as number, position: 1, cableId, peerDeviceId } as const;
    }

    return null;
  }

  // Return undefined when we don't know -> field will be omitted.
  function mapCableTypeSlug(name?: string): string | undefined {
    const n = (name || "").toLowerCase().trim();
    if (!n) return undefined;
    if (n.includes("sdi") || n.includes("bnc") || n.includes("coax")) return "coaxial";
    if (n.includes("cat6a")) return "cat6a";
    if (n.includes("cat6")) return "cat6";
    if (n.includes("cat5e")) return "cat5e";
    if (n.includes("smf") || n.includes("single-mode")) return "smf";
    if (n.includes("mmf") || n.includes("multi-mode") || n.includes("om3") || n.includes("om4")) return "mmf";
    return undefined;
  }

  function buildApplyExportConfig(options: {
    siteMode: "new" | "existing";
    siteSel: any | null;
    newSiteName: string;
    locMode: "none" | "existing" | "new";
    locSel: any | null;
    newLocationName: string;
    autoPrefix: boolean;
  }) {
    const {
      siteMode,
      siteSel: siteSelection,
      newSiteName: siteName,
      locMode: locationMode,
      locSel: locationSelection,
      newLocationName: locationName,
      autoPrefix: autoPrefixDeviceNames,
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
      location,
      autoPrefixDeviceNames: autoPrefixDeviceNames,
      source: "canvas-export",
    };

    Object.keys(config).forEach((key) => {
      if (config[key as keyof typeof config] === undefined) {
        delete config[key as keyof typeof config];
      }
    });

    return config;
  }

  const run = async () => {
    if (!isAlive()) return;
    setSubmitting(true);
    setLog([]);
    deviceLookupCacheRef.current.clear();
    devicePortsCacheRef.current.clear();
    if (!graph) {
      if (isAlive()) {
        setLog(["No graph loaded"]);
        setSubmitting(false);
      }
      return;
    }

    try {
      // 1) Resolve target site + (optional) location
      let siteSlugFinal = "";
      let locNameFinal: string | null = null;
      let locIdFinal: number | undefined = undefined;

      if (mode === "new-site") {
        if (!newSiteName.trim()) {
          if (isAlive()) {
            alert("Enter a new Site name.");
            setSubmitting(false);
          }
          return;
        }
        push(`Ensuring new site "${newSiteName}"...`);
        const site = await ensureNetboxSite(newSiteName.trim(), newSiteSlug.trim() || undefined);
        siteSlugFinal = site.slug || site.name;
        push(`Site ready: ${site.name} (${siteSlugFinal})`);
      } else {
        if (!siteSel) {
          if (isAlive()) {
            alert("Pick an existing site.");
            setSubmitting(false);
          }
          return;
        }
        siteSlugFinal = siteSel;
        push(`Target site: ${siteSlugFinal}`);

        if (locMode === "existing") {
          if (!locSel) {
            if (isAlive()) {
              alert("Pick a location or change mode.");
              setSubmitting(false);
            }
            return;
          }
          const hit = (locations || []).find((l: any) => (l.slug || l.name) === locSel);
          if (hit) {
            locIdFinal = hit.id;
            locNameFinal = hit.name;
            push(`Location: ${hit.name}`);
          }
        } else if (locMode === "new") {
          if (!locNewName.trim()) {
            if (isAlive()) {
              alert("Enter a location name.");
              setSubmitting(false);
            }
            return;
          }
          push(`Ensuring location "${locNewName}"...`);
          const loc = await ensureNetboxLocation(
            siteSlugFinal,
            locNewName.trim(),
            locNewSlug.trim() || undefined
          );
          locIdFinal = loc.id;
          locNameFinal = loc.name;
          push(`Location ready: ${loc.name}`);
        }
      }

      // 2) Create devices, keep a map canvasId -> NetBox deviceId
      const nbIdByCanvasId = new Map<string, number>();
      const logicalDeviceMap = new Map<string, { deviceId: number; name: string }>();
      const aliasToCanonical = new Map<string, string>();

      for (const d of graph.devices) {
        const desiredName = d.name || d.id;
        const canonicalBase = canonicalDeviceBaseName(desiredName);
        aliasToCanonical.set(desiredName, canonicalBase);
        const cacheKey = `${siteSlugFinal.toLowerCase()}::${canonicalBase || desiredName.toLowerCase()}`;
        const existingLogical = logicalDeviceMap.get(cacheKey);
        if (existingLogical) {
          nbIdByCanvasId.set(d.id, existingLogical.deviceId);
          push(`↺ Reusing logical device "${existingLogical.name}" for "${desiredName}".`);
          continue;
        }

        const existingLookup = await fetchDeviceWithPortsCached(siteSlugFinal, desiredName);
        const existingDevice = existingLookup.payload?.device;
        const existingDeviceId = extractId(existingDevice);
        const finalName =
          existingDevice?.name || (await uniqueDeviceName(siteSlugFinal, desiredName, locNameFinal));
        const siteSlugForDevice = siteSlugFinal;

        const netboxMeta = (d as any).netbox || {};
        const rackRaw =
          netboxMeta.rackId ||
          netboxMeta.rackName ||
          netboxMeta.rack?.id ||
          netboxMeta.rack?.name ||
          netboxMeta.placement?.rackId ||
          netboxMeta.placement?.rackName ||
          (d as any).__nb_rack ||
          (d as any).__nb_rack_name ||
          "";
        const rackSlug = rackRaw ? String(rackRaw).trim().toLowerCase() : undefined;
        const rawPosition =
          (typeof netboxMeta.position === "object" && netboxMeta.position
            ? netboxMeta.position.uStart
            : netboxMeta.position) ?? (d as any).__nb_position;
        const positionValue =
          rawPosition === "" || rawPosition === undefined || rawPosition === null
            ? undefined
            : Number(rawPosition);
        const faceValue =
          typeof (netboxMeta.face || (d as any).__nb_face) === "string" && (netboxMeta.face || (d as any).__nb_face)
            ? String(netboxMeta.face || (d as any).__nb_face).toLowerCase() as "front" | "rear"
            : undefined;

        if (existingDeviceId) {
          push(`Reusing device "${finalName}"...`);
        } else {
          push(`Creating device "${finalName}"...`);
        }
        const desiredManufacturer =
          (d as any).__custom_manufacturer ||
          (d as any).__nb_manufacturer ||
          (d as any).manufacturer ||
          "Leonardo";
        const ensuredMfg = await ensureNetboxManufacturer({
          name: desiredManufacturer,
          slug: (d as any).customManufacturerSlug || undefined,
        });
        push(`- manufacturer ready: ${ensuredMfg.name}`);

        const desiredRole =
          (d as any).__custom_role ||
          (d as any).__nb_role ||
          (d as any).role ||
          "unknown";
        const desiredRoleSlug = (d as any).customRoleSlug || (d as any).__nb_role || undefined;
        const roleColorHex = normalizeHexColor((d as any).netboxRoleColor || (d as any).color);

        const ensuredRole = await ensureNetboxRole(desiredRole, desiredRoleSlug, roleColorHex);
        push(`- role ready: ${ensuredRole?.name || desiredRole}`);

        const nbDeviceTypeObj = (typeof (d as any).__nb_device_type === "object"
          ? (d as any).__nb_device_type
          : undefined) as any;
        const desiredModelRaw =
          nbDeviceTypeObj?.model ||
          (d as any).__nb_device_type ||
          (d as any).__custom_device_type ||
          (d as any).__custom_model ||
          (d as any).model ||
          (d as any).type ||
          "Device";
        const desiredModelNormalized =
          desiredModelRaw &&
          typeof desiredModelRaw === "string" &&
          desiredModelRaw.trim().toLowerCase() === "device" &&
          ((d as any).model || (d as any).type)
            ? (d as any).model || (d as any).type
            : desiredModelRaw;
        const deviceTypeSlug =
          (d as any).customDeviceTypeSlug ||
          nbDeviceTypeObj?.slug ||
          (typeof (d as any).__nb_device_type === "string" ? (d as any).__nb_device_type : undefined);

        const ensuredType = await ensureNetboxDeviceType({
          manufacturer: ensuredMfg.name,
          manufacturerId: ensuredMfg.id,
          model: desiredModelNormalized,
          slug: deviceTypeSlug || undefined,
        });
        push(`- device type ready: ${ensuredType.model}`);

        const ensuredDeviceTypeId = extractId(ensuredType as any) || extractId(nbDeviceTypeObj as any);

        // Ports/groups from canvas metadata
        const rears: RearPortInput[] = ((d as any).__nb_rear_ports || []) as RearPortInput[];
        const frontsRaw = (((d as any).__nb_front_ports || []) as (FrontPortInput & {
          rear_port_name?: string;
        })[]);
        const ifaces: InterfaceInput[] = ((d as any).__nb_interfaces || []) as InterfaceInput[];

        // sanitize interface type slugs like "1000base-t (1ge)" -> "1000base-t"
        const toNbSlug = (raw: string) => {
          const s = String(raw || "gen").trim();
          const paren = s.match(/\(([^)]+)\)/)?.[1]?.trim();
          if (paren && /^[A-Za-z0-9-]+$/.test(paren)) return paren.toLowerCase();
          const left = s.includes("(") ? s.slice(0, s.indexOf("(")).trim() : s;
          return left.toLowerCase().replace(/\s+/g, "-");
        };

        const rearsWithComments = rears.map((rear: any) => {
          const rawDir = (rear?.__direction as string | undefined)?.toLowerCase();
          const dir: "IN" | "OUT" = rawDir
            ? rawDir.startsWith("out")
              ? "OUT"
              : "IN"
            : directionFromText(rear?.name, rear?.description);
          const comment = portCommentFor(graph, d.id, rear?.name, dir);
          const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
          return { ...rear, description: mergeDescription(comment, rear?.description, dirTag) } as RearPortInput;
        });

        const frontsWithComments = frontsRaw.map((fp: any) => {
          const rawDir = (fp?.__direction as string | undefined)?.toLowerCase();
          const dir: "IN" | "OUT" = rawDir
            ? rawDir.startsWith("out")
              ? "OUT"
              : "IN"
            : directionFromText(fp?.name, fp?.description);
          const comment = portCommentFor(graph, d.id, fp?.name, dir);
          const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
          return { ...fp, description: mergeDescription(comment, fp?.description, dirTag) } as FrontPortInput;
        });

        const ifacesWithComments = ifaces.map((it: any) => {
          const rawDir = (it?.__direction as string | undefined)?.toLowerCase();
          const dir: "IN" | "OUT" = rawDir
            ? rawDir.startsWith("out")
              ? "OUT"
              : "IN"
            : directionFromText(it?.name, it?.description);
          const comment = portCommentFor(graph, d.id, it?.name, dir);
          const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
          return { ...it, description: mergeDescription(comment, it?.description as string | undefined, dirTag) } as InterfaceInput;
        });

        const ifacesSan = ifacesWithComments.map((it) => ({ ...it, type: toNbSlug(it.type) }));

        if (ensuredDeviceTypeId) {
          await syncDeviceTypeComponents(ensuredDeviceTypeId, {
            interfaces: ifacesSan,
            rear_ports: rearsWithComments,
            front_ports: frontsWithComments.map((fp) => ({
              ...fp,
              rear_port_name: (fp as any).rear_port_name,
            })),
          });
        }

        let deviceId = existingDeviceId;
        if (!deviceId) {
          const created = await ensureNetboxDevice({
            name: finalName,
            site: siteSlugForDevice,
            role: ensuredRole?.slug || ensuredRole?.name || desiredRole,
            deviceType: ensuredType.slug || ensuredType.model,
            manufacturer: ensuredMfg.name,
            status: "active",
            serial: d.__nb_serial || undefined,
            rack: rackSlug,
            position: positionValue,
            face: faceValue,
          });

          const ensuredDevice = (created as any)?.device ?? created;
          deviceId = extractId(ensuredDevice);
          if (!deviceId) {
            const maybe = await fetchNetboxDeviceWithPorts(finalName, siteSlugForDevice);
            deviceId = extractId((maybe as any)?.device) || extractId(maybe as any);
          }
          if (!deviceId) throw new Error("Device created but ID could not be resolved.");
        }
        nbIdByCanvasId.set(d.id, deviceId);
        logicalDeviceMap.set(cacheKey, { deviceId, name: finalName });

        if (!ensuredDeviceTypeId) {
          await syncDevicePorts(deviceId, {
            device_local_id: d.id,
            interfaces: ifacesSan,
            rear_ports: rearsWithComments,
            front_ports: frontsWithComments.map((fp) => ({
              ...fp,
              rear_port_name: (fp as any).rear_port_name,
            })),
          });
        }
        push(`✓ Device "${finalName}" ready with ports.`);
      }

      // 3) Export cables via backend apply-export
      push("Building export payload for backend apply-export...");

      const projectId = getSessionProjectId();

      const configPayload = buildApplyExportConfig({
        siteMode: mode === "new-site" ? "new" : "existing",
        siteSel: siteSel || null,
        newSiteName,
        locMode,
        locSel: locSel || null,
        newLocationName: locNewName,
        autoPrefix: autoPrefix,
      });

      const graphPayload = graph;

      push(
        `Calling /api/netbox/apply-export for site "${configPayload.site || "?"}"` +
          (configPayload.location ? `, location "${configPayload.location}"` : "") +
          (projectId ? ` (projectId=${projectId})` : "")
      );

      try {
        const res = await netboxApplyExport({
          graph: graphPayload,
          config: configPayload,
          projectId,
        });

        const summary = res?.plan_summary || res?.summary || res?.result || {};

        const createdDevices = summary.created_devices_count ?? summary.devices_created ?? 0;
        const createdPorts = summary.created_ports_count ?? summary.ports_created ?? 0;
        const createdCables = summary.created_cables_count ?? summary.cables_created ?? 0;

        push(
          `Backend apply-export completed: devices=${createdDevices}, ports=${createdPorts}, cables=${createdCables}`
        );

        if (summary.conflicts && summary.conflicts.length) {
          push("Conflicts detected:");
          for (const c of summary.conflicts) {
            push(`- ${typeof c === "string" ? c : JSON.stringify(c)}`);
          }
        }

        if (res.ok === false) {
          push("apply-export returned ok=false");
          if (res.errors && Array.isArray(res.errors)) {
            for (const e of res.errors) {
              push(`Error: ${typeof e === "string" ? e : JSON.stringify(e)}`);
            }
          }
        } else {
          alert("Canvas export to NetBox completed via backend apply-export.");
          onClose();
        }
      } catch (err: any) {
        push(`Backend apply-export failed: ${err?.message || String(err)}`);
      }
    } catch (e: any) {
      console.error(e);
      push(`ERROR: ${e?.message || String(e)}`);
      if (isAlive()) alert("Export failed. Check console/log for details.");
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
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 60,
      }}
    >
      <div
        style={{
          width: 760,
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 16,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Export Canvas → NetBox</h3>
          <button onClick={onClose} style={{ background: "transparent", color: "#ccc" }}>
            ✕
          </button>
        </div>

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

        <div className="mt-3 flex items-center gap-2">
          <input
            type="checkbox"
            checked={autoPrefix}
            onChange={(e) => setAutoPrefix(e.target.checked)}
          />
          <div className="text-xs text-slate-300">
            Auto-prefix device names with location initials on conflict (e.g., "AUDIO RACK" → "AR
            CAM.01")
          </div>
        </div>

        <div className="mt-3 rounded border border-slate-700 p-2 h-40 overflow-auto text-xs whitespace-pre-wrap">
          {hasGraph ? (log.length ? log.join("\n") : "Ready.") : "No graph loaded"}
        </div>

        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onClose} className="px-3 py-2 rounded bg-slate-700">
            Cancel
          </button>
          <button
            onClick={run}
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
