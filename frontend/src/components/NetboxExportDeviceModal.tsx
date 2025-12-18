import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxSites,
  fetchNetboxRoles,
  fetchNetboxManufacturers,
  fetchNetboxDeviceTypes,
  fetchNetboxRacks,
  ensureNetboxDeviceType,
  ensureNetboxManufacturer,
  ensureNetboxRole,
  ensureNetboxDevice,
  updateNetboxDeviceRack,
  syncDevicePorts,
  type NetboxSite,
  type NetboxRole,
  type NetboxManufacturer,
  type NetboxDeviceType,
  type NetboxRack,
  type InterfaceInput,
  type RearPortInput,
  type FrontPortInput,
} from "../lib/api";
import { type Device } from "../lib/editor";

/* small helper copied 1:1 from App.tsx usage */
function extractId(v: any): number | null {
  if (!v) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return Number(v) || null;
  if (typeof v === "object" && v.id != null) return Number(v.id) || null;
  return null;
}

function toFiniteNumber(value: any): number | null {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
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

function portCommentFor(dev: Device | null, portName: string, dir?: "IN" | "OUT") {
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

/* =========================================================
   Netbox Export Device Modal
========================================================= */
export default function NetboxExportDeviceModal({
  open,
  onClose,
  sourceDevice,
}: {
  open: boolean;
  onClose: () => void;
  sourceDevice: Device | null;
}) {
  // Prefill from the canvas device
  const [name, setName] = useState(sourceDevice?.id?.toString() || "");
  const [site, setSite] = useState<string>("");
  const [role, setRole] = useState<string>("");
  const [deviceType, setDeviceType] = useState<string>("");
  const [manufacturer, setManufacturer] = useState<string>(sourceDevice?.manufacturer || "");
  const [serial, setSerial] = useState("");
  const [rack, setRack] = useState("");
  const [position, setPosition] = useState<number | "">("");
  const [face, setFace] = useState<"" | "front" | "rear">("");
  const [submitting, setSubmitting] = useState(false);
  const [rackOptions, setRackOptions] = useState<NetboxRack[]>([]);

  // Options pulled from NetBox
  const [sites, setSites] = useState<NetboxSite[]>([]);
  const [roles, setRoles] = useState<NetboxRole[]>([]);
  const [mfgs, setMfgs] = useState<NetboxManufacturer[]>([]);
  const [types, setTypes] = useState<NetboxDeviceType[]>([]);
  const [selectedMfgId, setSelectedMfgId] = useState<number | undefined>(undefined);
  const [preferredRoleId, setPreferredRoleId] = useState<number | null>(null);
  const [preferredDeviceTypeId, setPreferredDeviceTypeId] = useState<number | null>(null);

  // When the modal opens (or device changes), prefill fields from the device
  useEffect(() => {
    if (!open) return;
    setName(sourceDevice?.id?.toString() || "");
    const netboxMeta = (sourceDevice as any)?.netbox || {};
    const siteValue =
      netboxMeta.siteSlug ||
      netboxMeta.site?.slug ||
      netboxMeta.site?.name ||
      (sourceDevice as any)?.siteSlug ||
      (sourceDevice as any)?.site ||
      "";
    setSite(siteValue ? siteValue.toString() : "");
    const roleId = toFiniteNumber(netboxMeta.deviceRoleId ?? netboxMeta.role?.id);
    setPreferredRoleId(roleId);
    const roleText =
      netboxMeta.role?.slug ||
      netboxMeta.role?.name ||
      (sourceDevice as any)?.role ||
      (sourceDevice as any)?.__custom_role ||
      "";
    setRole(roleText || "");

    const manufacturerId = toFiniteNumber(netboxMeta.manufacturerId ?? netboxMeta.manufacturer?.id);
    setSelectedMfgId(manufacturerId != null ? manufacturerId : undefined);
    setManufacturer(
      (sourceDevice as any)?.manufacturer ||
        netboxMeta.manufacturer?.name ||
        (sourceDevice as any)?.customManufacturerName ||
        (sourceDevice as any)?.__custom_manufacturer ||
        "",
    );
    const deviceTypeId = toFiniteNumber(netboxMeta.deviceTypeId ?? netboxMeta.deviceType?.id);
    setPreferredDeviceTypeId(deviceTypeId);
    setDeviceType(
      netboxMeta.deviceType?.model ||
        netboxMeta.deviceType?.name ||
        (sourceDevice as any)?.__nb_device_type?.model ||
        (sourceDevice as any)?.deviceTypeSlug ||
        (sourceDevice as any)?.model ||
        (sourceDevice as any)?.__custom_device_type ||
        (sourceDevice as any)?.__custom_model ||
        "",
    ); // ← only model; do NOT fall back to device "type"

    const positionMeta =
      (typeof netboxMeta.position === "object" && netboxMeta.position
        ? netboxMeta.position
        : undefined) ?? netboxMeta.placement;
    const rackId =
      netboxMeta.rackId ??
      positionMeta?.rackId ??
      netboxMeta.rack?.id ??
      (sourceDevice as any)?.__nb_rack;
    const rackName =
      positionMeta?.rackName ||
      netboxMeta.rackName ||
      netboxMeta.rack?.name ||
      (sourceDevice as any)?.__nb_rack_name ||
      "";
    const posRaw =
      positionMeta?.uStart ??
      (typeof netboxMeta.position === "number" ? netboxMeta.position : undefined) ??
      (sourceDevice as any)?.__nb_position;
    const faceRaw = netboxMeta.face ?? positionMeta?.face ?? (sourceDevice as any)?.__nb_face;

    setRack(rackId != null ? String(rackId) : rackName || "");
    const numericPos =
      posRaw === undefined || posRaw === null || posRaw === ""
        ? ""
        : Number(posRaw);
    setPosition(numericPos);
    setFace(faceRaw === "front" || faceRaw === "rear" ? faceRaw : "");
  }, [open, sourceDevice]);

  // Load option lists
  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const [s, r, ms] = await Promise.all([
          fetchNetboxSites(500),
          fetchNetboxRoles(500),
          fetchNetboxManufacturers(500),
        ]);
        setSites(s || []);
        setRoles(r || []);
        setMfgs(ms || []);

        // Default site/role to a matching option if we have one
        const asSlug = (v: string) => v?.toLowerCase().replace(/\s+/g, "-");
        if (!site && s?.length) setSite(s[0].slug || s[0].name);
        if (site) {
          const match = s.find((x) => asSlug(x.slug || x.name) === asSlug(site));
          if (match) setSite(match.slug || match.name);
        }

        if (r?.length) {
          const matchById = preferredRoleId != null
            ? r.find((x) => Number(x.id) === Number(preferredRoleId))
            : null;
          const matchBySlug = role
            ? r.find((x) => asSlug(x.slug || x.name) === asSlug(role))
            : null;
          const fallbackRole = matchById || matchBySlug || r[0];
          setRole((fallbackRole?.slug || fallbackRole?.name || ""));
        }
      } catch {
        setSites([]); setRoles([]); setMfgs([]);
      }
    })();
  }, [open, preferredRoleId]);

  useEffect(() => {
    if (!open) return;
    if (!site.trim()) {
      setRackOptions([]);
      return;
    }
    fetchNetboxRacks({ site: site.trim(), limit: 500 })
      .then((rows: NetboxRack[]) => setRackOptions(rows || []))
      .catch(() => setRackOptions([]));
  }, [open, site]);

  // Load device types (optionally by manufacturer)
  useEffect(() => {
    const params: any = {};
    if (selectedMfgId) params.manufacturer_id = selectedMfgId;
    fetchNetboxDeviceTypes(params)
      .then((rows: any[]) => setTypes(rows || []))
      .catch(() => setTypes([]));
  }, [selectedMfgId]);

  // Align device type selection once types are loaded
  useEffect(() => {
    if (!open) return;
    const toSlug = (v?: string) => v?.toLowerCase().replace(/\s+/g, "-");
    if (preferredDeviceTypeId != null && types.length) {
      const match = types.find((t) => Number(t.id) === Number(preferredDeviceTypeId));
      if (match) {
        setDeviceType(match.model || match.slug || "");
        return;
      }
    }

    if (types.length && deviceType) {
      const matchBySlug = types.find((t) => toSlug(t.model || t.slug || "") === toSlug(deviceType));
      if (matchBySlug) {
        setDeviceType(matchBySlug.model || matchBySlug.slug || deviceType);
        return;
      }
    }

    if (!deviceType && types.length) {
      setDeviceType(types[0].model || types[0].slug || "");
    }
  }, [deviceType, open, preferredDeviceTypeId, types]);

  // Derived "selected manufacturer name" from the id list
  const selectedMfgName = useMemo(() => {
    if (!selectedMfgId) return undefined;
    const row = mfgs.find((m) => m.id === selectedMfgId);
    return row?.name;
  }, [selectedMfgId, mfgs]);

  // Submit: prepare -> create device -> optionally create ports (from local device’s port plan)
  const submit = async () => {
    if (!name.trim()) return alert("Enter device name.");
    if (!site.trim()) return alert("Select a site.");
    if (!role.trim()) return alert("Select a role.");
    if (!deviceType.trim()) return alert("Select a device type.");

    setSubmitting(true);
    try {
      const desiredRole = (sourceDevice as any)?.__custom_role || role;
      const desiredManufacturer =
        (sourceDevice as any)?.__custom_manufacturer ||
        manufacturer ||
        selectedMfgName ||
        (sourceDevice as any)?.__nb_manufacturer ||
        "Leonardo";
      const desiredDeviceType =
        (sourceDevice as any)?.__custom_device_type ||
        (sourceDevice as any)?.__custom_model ||
        deviceType ||
        (sourceDevice as any)?.__nb_device_type?.model;
      const roleColorForEnsure = (() => {
        const raw =
          (sourceDevice as any)?.netboxRoleColor ||
          (sourceDevice as any)?.deviceRoleColor ||
          (sourceDevice as any)?.color ||
          "";
        const clean = raw.replace(/^#/, "");
        return /^[0-9a-fA-F]{6}$/.test(clean) ? clean : undefined;
      })();

      const roleNameForEnsure = desiredRole || role || "device";
      const ensuredRole = await ensureNetboxRole(roleNameForEnsure, undefined, roleColorForEnsure);
      const ensuredMfg = await ensureNetboxManufacturer(desiredManufacturer);
      const ensuredType = await ensureNetboxDeviceType({
        manufacturer: ensuredMfg.name,
        model: desiredDeviceType || deviceType || "Device",
      });

      // 1) Ensure device exists
      const created = await ensureNetboxDevice({
        name: name.trim(),
        site: site.trim(),
        role: ensuredRole?.slug || ensuredRole?.name || desiredRole || role.trim(),
        deviceType: ensuredType.slug || ensuredType.model,
        manufacturer: ensuredMfg.name,
        status: "active",
        serial: serial.trim() || undefined,
      });
      const ensuredDevice = (created as any)?.device ?? created;
      const deviceId = extractId((ensuredDevice as any)?.id);
      if (!deviceId) {
        alert("Created device id missing; cannot add ports.");
        onClose();
        return;
      }

      // 2) Optional rack placement
      const rackValue = rack.trim();
      const positionValue = typeof position === "number" ? position : undefined;
      let rackPlacementOk = true;
      if (rackValue) {
        const match =
          rackOptions.find(
            (r) => String(r.id) === rackValue || (r.name || "").toLowerCase() === rackValue.toLowerCase(),
          ) ||
          (await fetchNetboxRacks({ site: site.trim(), limit: 500 })).find(
            (r) => String(r.id) === rackValue || (r.name || "").toLowerCase() === rackValue.toLowerCase(),
          );
        if (!match) {
          alert(`Rack not found in NetBox for site ${site.trim()}`);
          rackPlacementOk = false;
        } else if (positionValue != null) {
          try {
            await updateNetboxDeviceRack(deviceId, {
              rackId: match.id,
              position: positionValue,
              face: face || undefined,
            });
          } catch (err) {
            console.error(err);
            alert("Failed to place device in rack. Check console for details.");
            rackPlacementOk = false;
          }
        }
      }

        const canCreatePorts = !rackValue || positionValue == null || rackPlacementOk;

      // 3) If the canvas device has local port plans, push them now
      if (!canCreatePorts) {
        return;
      }
      const d = sourceDevice as any;

      const rearsAll: RearPortInput[] = (d.__nb_rear_ports || []) as RearPortInput[];
      const rearsWithComments = rearsAll.map((rear: any) => {
        const rawDir = (rear?.__direction as string | undefined)?.toLowerCase();
        const dir: "IN" | "OUT" = rawDir
          ? rawDir.startsWith("out")
            ? "OUT"
            : "IN"
          : directionFromText(rear?.name, rear?.description);
        const comment = portCommentFor(sourceDevice, rear?.name, dir);
        const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
        return { ...rear, description: mergeDescription(comment, rear?.description, dirTag) } as RearPortInput;
      });

      const frontsAll = ((d.__nb_front_ports || []) as (FrontPortInput & { rear_port_name?: string })[]);
      const frontsWithComments = frontsAll.map((fp: any) => {
        const rawDir = (fp?.__direction as string | undefined)?.toLowerCase();
        const dir: "IN" | "OUT" = rawDir
          ? rawDir.startsWith("out")
            ? "OUT"
            : "IN"
          : directionFromText(fp?.name, fp?.description);
        const comment = portCommentFor(sourceDevice, fp?.name, dir);
        const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
        return { ...fp, description: mergeDescription(comment, fp?.description, dirTag) } as FrontPortInput;
      });

      const ifacesAll: InterfaceInput[] = ((d.__nb_interfaces || []) as any[]).map((port: any) => {
        const toNbSlug = (raw: string) => {
          const s = String(raw || "gen").trim();
          const paren = s.match(/\(([^)]+)\)/)?.[1]?.trim();
          if (paren && /^[A-Za-z0-9-]+$/.test(paren)) return paren.toLowerCase();
          const left = s.includes("(") ? s.slice(0, s.indexOf("(")).trim() : s;
          return left.toLowerCase().replace(/\s+/g, "-");
        };
        const dirRaw = port.__direction as "in" | "out" | undefined;
        const dir: "IN" | "OUT" = dirRaw
          ? dirRaw.toLowerCase().startsWith("out")
            ? "OUT"
            : "IN"
          : directionFromText(port.name, port.description);
        const comment = portCommentFor(sourceDevice, port.name, dir);
        const dirTag = dir ? `dir=${dir.toLowerCase()}` : undefined;
        const description = mergeDescription(comment, port.description as string | undefined, dirTag);
        return { name: port.name, type: toNbSlug(port.type), description } as InterfaceInput;
      });

      await syncDevicePorts(deviceId, {
        device_local_id: d.id ? String(d.id) : undefined,
        rear_ports: rearsWithComments,
        front_ports: frontsWithComments.map((fp) => ({ ...fp, rear_port_name: (fp as any).rear_port_name })),
        interfaces: ifacesAll,
      });

      onClose();
    } catch (e: any) {
      console.error(e);
      alert("Export failed. Check console for details.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", zIndex: 60 }}>
      <div style={{ width: 700, background: "#0b1220", border: "1px solid #26324b", borderRadius: 12, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Export Device to NetBox</h3>
          <button onClick={onClose} style={{ background: "transparent", color: "#ccc" }}>✕</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
          {/* Name */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Name</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            />
          </label>

          {/* Site */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Site</div>
            <select
              value={site}
              onChange={(e) => setSite(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              {sites.map((s) => (
                <option key={s.slug || s.name} value={s.slug || s.name}>
                  {s.name} {s.slug ? `(${s.slug})` : ""}
                </option>
              ))}
            </select>
          </label>

          {/* Role */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Role</div>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              {roles.map((r) => (
                <option key={r.slug || r.name} value={r.slug || r.name}>
                  {r.name} {r.slug ? `(${r.slug})` : ""}
                </option>
              ))}
            </select>
          </label>

          {/* Manufacturer (select by catalog OR leave as the prefilled free text) */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Manufacturer (optional)</div>
            <select
              value={String(selectedMfgId ?? "")}
              onChange={(e) => setSelectedMfgId(e.target.value ? Number(e.target.value) : undefined)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              <option value="">—</option>
              {mfgs.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>

          {/* Device Type (NetBox) */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Device Type (NetBox)</div>
            <select
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              {types.map((t: any) => (
                <option key={t.id ?? `${t.model}-${t.slug ?? ""}`} value={t.model || t.slug || ""}>
                  {(t.manufacturer?.name ? `${t.manufacturer.name} ` : "")}{t.model || t.slug}
                </option>
              ))}
            </select>
          </label>

          {/* Serial */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Serial (optional)</div>
            <input
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            />
          </label>

          {/* Rack / Position / Face */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Rack (optional)</div>
            <select
              value={rack}
              onChange={(e) => setRack(e.target.value)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              <option value="">—</option>
              {rackOptions.map((r) => (
                <option key={r.id} value={String(r.id)}>
                  {r.name || r.display_name || r.id}
                </option>
              ))}
              {rack && !rackOptions.some((r) => String(r.id) === rack) ? (
                <option value={rack}>{rack}</option>
              ) : null}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Position (optional)</div>
            <input
              type="number"
              value={position}
              onChange={(e) => setPosition(e.target.value === "" ? "" : Number(e.target.value))}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Face (optional)</div>
            <select
              value={face}
              onChange={(e) => setFace(e.target.value as any)}
              style={{ width: "100%", marginTop: 6, background: "#0f172a", color: "white", border: "1px solid #334155", borderRadius: 8, padding: "8px 10px" }}
            >
              <option value="">—</option>
              <option value="front">front</option>
              <option value="rear">rear</option>
            </select>
          </label>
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
            disabled={submitting}
            className="px-3 py-2 rounded"
            style={{ background: submitting ? "#14532d" : "#16a34a", border: "1px solid #046a28", opacity: submitting ? 0.8 : 1 }}
          >
            {submitting ? "Creating…" : "Create on NetBox"}
          </button>
        </div>
      </div>
    </div>
  );
}
