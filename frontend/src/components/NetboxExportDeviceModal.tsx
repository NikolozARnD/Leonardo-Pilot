import React, { useEffect, useMemo, useState } from "react";
import {
  fetchNetboxRoleColors,
  ensureNetboxDeviceType,
  ensureNetboxManufacturer,
  ensureNetboxRole,
  ensureNetboxDevice,
  syncDeviceTypeComponents,
  updateNetboxDeviceRack,
  syncDevicePorts,
  normalizeHexColor,
  type NetboxSite,
  type NetboxRole,
  type NetboxManufacturer,
  type NetboxDeviceType,
  type NetboxRack,
  type InterfaceInput,
  type RearPortInput,
  type FrontPortInput,
} from "../lib/api";
import { useNetboxRegistry } from "../hooks/useNetboxRegistry";
import { type Device } from "../lib/editor";

/* small helper copied 1:1 from App.tsx usage */
function extractId(v: any): number | null {
  if (!v) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return Number(v) || null;
  if (typeof v === "object" && v.id != null) return Number(v.id) || null;
  return null;
}

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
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
  const [uHeight, setUHeight] = useState<number>(1);
  const [rack, setRack] = useState("");
  const [position, setPosition] = useState<number | "">("");
  const [face, setFace] = useState<"" | "front" | "rear">("");
  const [submitting, setSubmitting] = useState(false);
  const [rackOptions, setRackOptions] = useState<NetboxRack[]>([]);
  const [customManufacturerName, setCustomManufacturerName] = useState("");
  const [customManufacturerSlug, setCustomManufacturerSlug] = useState("");
  const [customDeviceTypeName, setCustomDeviceTypeName] = useState("");
  const [customDeviceTypeSlug, setCustomDeviceTypeSlug] = useState("");
  const [customRoleName, setCustomRoleName] = useState("");
  const [customRoleSlug, setCustomRoleSlug] = useState("");
  const [roleColor, setRoleColor] = useState("");
  const [roleColorPalette, setRoleColorPalette] = useState<string[]>([]);
  const [customModel, setCustomModel] = useState("");
  const [mode, setMode] = useState<"netbox" | "manual">("netbox");

  const normalizeColorInput = (raw?: string | null) => {
    const hex = normalizeHexColor(raw);
    return hex ? `#${hex}` : "";
  };

  // Options pulled from NetBox
  const [sites, setSites] = useState<NetboxSite[]>([]);
  const [roles, setRoles] = useState<NetboxRole[]>([]);
  const [mfgs, setMfgs] = useState<NetboxManufacturer[]>([]);
  const [types, setTypes] = useState<NetboxDeviceType[]>([]);
  const [selectedMfgId, setSelectedMfgId] = useState<number | undefined>(undefined);
  const [preferredRoleId, setPreferredRoleId] = useState<number | null>(null);
  const [preferredDeviceTypeId, setPreferredDeviceTypeId] = useState<number | null>(null);

  const {
    sites: registrySites,
    roles: registryRoles,
    manufacturers: registryManufacturers,
    deviceTypes: registryDeviceTypes,
    racks: registryRacks,
    refreshSites,
    refreshRoles,
    refreshManufacturers,
    refreshDeviceTypes,
    refreshRacks,
  } = useNetboxRegistry();

  useEffect(() => setSites(registrySites), [registrySites]);
  useEffect(() => setRoles(registryRoles), [registryRoles]);
  useEffect(() => setMfgs(registryManufacturers), [registryManufacturers]);
  useEffect(() => setTypes(registryDeviceTypes), [registryDeviceTypes]);
  useEffect(() => setRackOptions(registryRacks), [registryRacks]);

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
    setCustomManufacturerName((sourceDevice as any)?.__custom_manufacturer || (sourceDevice as any)?.customManufacturerName || "");
    setCustomManufacturerSlug((sourceDevice as any)?.customManufacturerSlug || "");
    setCustomDeviceTypeName((sourceDevice as any)?.__custom_device_type || "");
    setCustomDeviceTypeSlug((sourceDevice as any)?.customDeviceTypeSlug || "");
    setCustomRoleName((sourceDevice as any)?.__custom_role || "");
    setCustomRoleSlug((sourceDevice as any)?.customRoleSlug || "");
    const colorFromSource =
      (sourceDevice as any)?.netboxRoleColor ||
      (sourceDevice as any)?.deviceRoleColor ||
      (sourceDevice as any)?.color ||
      "";
    setRoleColor(normalizeColorInput(colorFromSource));
    setCustomModel((sourceDevice as any)?.customDeviceModel || (sourceDevice as any)?.__custom_model || "");

    const heightCandidates = [
      (sourceDevice as any)?.uHeight,
      (sourceDevice as any)?.u_height,
      (sourceDevice as any)?.unitHeight,
      (sourceDevice as any)?.unit_height,
      (sourceDevice as any)?.__nb_device_type?.u_height,
      (sourceDevice as any)?.netbox?.deviceType?.u_height,
      (sourceDevice as any)?.netbox?.u_height,
    ];
    const numericHeight = heightCandidates.find((h) => Number(h) > 0);
    setUHeight(Number(numericHeight) || 1);
  }, [open, sourceDevice]);

  // Load option lists
  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const [s, r] = await Promise.all([
          refreshSites({ force: true }),
          refreshRoles({ force: true }),
          refreshManufacturers({ force: true }),
        ]);
        fetchNetboxRoleColors().then((palette) => setRoleColorPalette(palette || [])).catch(() => setRoleColorPalette([]));

        // Default site/role to a matching option if we have one
        const asSlug = (v: string) => v?.toLowerCase().replace(/\s+/g, "-");
        if (!site && s?.length) setSite(s[0].slug || s[0].name);
        if (site) {
          const match = s.find((x) => asSlug(x.slug || x.name) === asSlug(site));
          if (match) setSite(match.slug || match.name);
        }

        const rolesFromFetch = r || roles;
        if (rolesFromFetch?.length) {
          const matchById = preferredRoleId != null
            ? rolesFromFetch.find((x) => Number(x.id) === Number(preferredRoleId))
            : null;
          const matchBySlug = role
            ? rolesFromFetch.find((x) => asSlug(x.slug || x.name) === asSlug(role))
            : null;
          const fallbackRole = matchById || matchBySlug || rolesFromFetch[0];
          setRole((fallbackRole?.slug || fallbackRole?.name || ""));
        }
      } catch {
        setSites([]); setRoles([]); setMfgs([]);
      }
    })();
  }, [open, preferredRoleId, refreshManufacturers, refreshRoles, refreshSites, role, roles, site]);

  useEffect(() => {
    if (!open) return;
    if (roleColor) return;
    const matchById = preferredRoleId != null ? roles.find((r) => Number(r.id) === Number(preferredRoleId)) : null;
    const matchBySlug = roles.find((r) => (r.slug || r.name) === role);
    const hex = normalizeColorInput(matchById?.color || matchBySlug?.color);
    if (hex) setRoleColor(hex);
  }, [open, preferredRoleId, role, roleColor, roles]);

  useEffect(() => {
    if (!open) return;
    if (!site.trim()) {
      setRackOptions([]);
      return;
    }
    refreshRacks(site.trim(), undefined, { force: true })
      .then((rows: NetboxRack[]) => setRackOptions(rows || []))
      .catch(() => setRackOptions([]));
  }, [open, refreshRacks, site]);

  // Load device types (optionally by manufacturer)
  useEffect(() => {
    void refreshDeviceTypes({ force: true });
  }, [refreshDeviceTypes]);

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

  const selectedRoleRow = useMemo(() => {
    const bySlug = roles.find((r) => (r.slug || r.name) === role);
    if (bySlug) return bySlug;
    if (preferredRoleId != null) return roles.find((r) => Number(r.id) === Number(preferredRoleId));
    return undefined;
  }, [preferredRoleId, role, roles]);

  const isManualMode = mode === "manual";
  const disabledStyle = (disabled: boolean) => (disabled ? { opacity: 0.6, cursor: "not-allowed" } : undefined);

  // Submit: prepare -> create device -> optionally create ports (from local device’s port plan)
  const submit = async () => {
    if (!name.trim()) return alert("Enter device name.");
    if (!site.trim()) return alert("Select a site.");
    const isManualMode = mode === "manual";
    if (isManualMode) {
      if (!customManufacturerName.trim()) return alert("Enter a custom manufacturer for Manual mode.");
      if (!customRoleName.trim()) return alert("Enter a custom role for Manual mode.");
      if (!customDeviceTypeName.trim() && !customModel.trim())
        return alert("Enter a custom device type or model for Manual mode.");
    } else {
      if (!role.trim()) return alert("Select a role.");
      if (!deviceType.trim()) return alert("Select a device type.");
    }

    setSubmitting(true);
    try {
      const isManualMode = mode === "manual";
      const sanitizedManufacturerSlug = isManualMode && customManufacturerSlug.trim() ? slugify(customManufacturerSlug) : undefined;
      const sanitizedRoleSlug = isManualMode && customRoleSlug.trim() ? slugify(customRoleSlug) : undefined;
      const sanitizedDeviceTypeSlug = isManualMode && customDeviceTypeSlug.trim() ? slugify(customDeviceTypeSlug) : undefined;
      const selectedTypeRow = types.find(
        (t: any) =>
          String(t.id) === deviceType ||
          (t.model || "").toLowerCase() === deviceType.toLowerCase() ||
          (t.slug || "").toLowerCase() === deviceType.toLowerCase()
      );
      const desiredManufacturer = isManualMode
        ? customManufacturerName.trim()
        : selectedTypeRow?.manufacturer?.name || selectedMfgName || manufacturer || "";
      const ensuredMfg = await ensureNetboxManufacturer({
        name: desiredManufacturer || "Leonardo",
        slug: sanitizedManufacturerSlug,
      });

      const fallbackColor =
        (sourceDevice as any)?.netboxRoleColor ||
        (sourceDevice as any)?.deviceRoleColor ||
        (sourceDevice as any)?.color ||
        "";
      const resolvedRoleColor = normalizeHexColor(
        isManualMode ? roleColor || fallbackColor : selectedRoleRow?.color || roleColor || fallbackColor,
      );

      const desiredRoleName =
        (isManualMode ? customRoleName.trim() : selectedRoleRow?.name || role) || (sourceDevice as any)?.__custom_role || "device";
      const desiredRoleSlug = isManualMode ? sanitizedRoleSlug : selectedRoleRow?.slug || role || undefined;
      const ensuredRole = await ensureNetboxRole(desiredRoleName, desiredRoleSlug, resolvedRoleColor);

      const desiredDeviceType =
        (isManualMode ? customDeviceTypeName.trim() || customModel.trim() : deviceType || selectedTypeRow?.model || selectedTypeRow?.slug) ||
        (sourceDevice as any)?.__custom_device_type ||
        (sourceDevice as any)?.__custom_model ||
        (sourceDevice as any)?.__nb_device_type?.model ||
        "Device";
      const deviceTypeSlug =
        (isManualMode ? sanitizedDeviceTypeSlug : selectedTypeRow?.slug) ||
        (typeof (sourceDevice as any)?.__nb_device_type === "object"
          ? (sourceDevice as any).__nb_device_type?.slug
          : undefined);
      const ensuredType = await ensureNetboxDeviceType({
        manufacturer: ensuredMfg.name,
        manufacturerId: ensuredMfg.id,
        model: desiredDeviceType,
        slug: deviceTypeSlug || undefined,
        u_height: uHeight || 1,
      });

      const ensuredDeviceTypeId = extractId((ensuredType as any)?.id) || extractId(selectedTypeRow as any);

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

      const devicePortPlan = {
        device_local_id: d.id ? String(d.id) : undefined,
        rear_ports: rearsWithComments,
        front_ports: frontsWithComments.map((fp) => ({ ...fp, rear_port_name: (fp as any).rear_port_name })),
        interfaces: ifacesAll,
      };

      if (ensuredDeviceTypeId) {
        await syncDeviceTypeComponents(ensuredDeviceTypeId, {
          rear_ports: devicePortPlan.rear_ports,
          front_ports: devicePortPlan.front_ports,
          interfaces: devicePortPlan.interfaces,
        } as any);
      } else {
        console.warn("[NetBox] No device type id resolved; falling back to device-level port sync.");
      }

      // 1) Ensure device exists
      const created = await ensureNetboxDevice({
        name: name.trim(),
        site: site.trim(),
        role: ensuredRole?.slug || ensuredRole?.name || desiredRoleSlug || desiredRoleName || role.trim(),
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
          (await refreshRacks(site.trim(), undefined, { force: true })).find(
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
      await syncDevicePorts(deviceId, devicePortPlan);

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

        <div className="mt-3 flex gap-4 text-sm text-slate-200">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={!isManualMode}
              onChange={() => setMode("netbox")}
              className="accent-green-500"
            />
            Use NetBox
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={isManualMode}
              onChange={() => setMode("manual")}
              className="accent-green-500"
            />
            Use Manual
          </label>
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
              onChange={(e) => {
                const val = e.target.value;
                setRole(val);
                const match = roles.find((r) => (r.slug || r.name) === val);
                const hex = normalizeColorInput(match?.color);
                if (hex) setRoleColor(hex);
              }}
              disabled={isManualMode}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
                ...disabledStyle(isManualMode),
              }}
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
              disabled={isManualMode}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
                ...disabledStyle(isManualMode),
              }}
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
              disabled={isManualMode}
              style={{
                width: "100%",
                marginTop: 6,
                background: "#0f172a",
                color: "white",
                border: "1px solid #334155",
                borderRadius: 8,
                padding: "8px 10px",
                ...disabledStyle(isManualMode),
              }}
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

          {/* Height (U) */}
          <label>
            <div style={{ fontSize: 12, color: "#cbd5e1" }}>Height (U)</div>
            <input
              type="number"
              min={1}
              value={uHeight}
              onChange={(e) => setUHeight(Math.max(1, Number(e.target.value) || 1))}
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

        <div className="mt-3 rounded border border-slate-700 bg-slate-900/50 p-3 space-y-3">
          <div className="text-xs text-slate-300 font-semibold">Custom overrides (optional)</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Custom Manufacturer</div>
              <input
                value={customManufacturerName}
                onChange={(e) => setCustomManufacturerName(e.target.value)}
                placeholder="e.g. SONY"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Manufacturer slug (optional)</div>
              <input
                value={customManufacturerSlug}
                onChange={(e) => setCustomManufacturerSlug(e.target.value)}
                placeholder="auto-from-name if empty"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Custom Device Type / Model</div>
              <input
                value={customDeviceTypeName}
                onChange={(e) => setCustomDeviceTypeName(e.target.value)}
                placeholder="e.g. HDC3500"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Device Type slug (optional)</div>
              <input
                value={customDeviceTypeSlug}
                onChange={(e) => setCustomDeviceTypeSlug(e.target.value)}
                placeholder="auto-from-name if empty"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <label className="flex flex-col gap-1 col-span-2">
              <div className="text-xs text-slate-400">Model label (optional)</div>
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="Display model (kept locally)"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Custom role</div>
              <input
                value={customRoleName}
                onChange={(e) => setCustomRoleName(e.target.value)}
                placeholder="e.g. camera"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Role slug (optional)</div>
              <input
                value={customRoleSlug}
                onChange={(e) => setCustomRoleSlug(e.target.value)}
                placeholder="auto-from-name if empty"
                disabled={!isManualMode}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm"
                style={disabledStyle(!isManualMode)}
              />
            </label>
            <div className="flex flex-col gap-1 col-span-2">
              <div className="text-xs text-slate-400">Role color</div>
              <div className="flex flex-wrap items-center gap-2">
                {roleColorPalette.map((c) => {
                  const hex = normalizeColorInput(c);
                  if (!hex) return null;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setRoleColor(hex)}
                      disabled={!isManualMode}
                      className={`w-6 h-6 rounded border ${roleColor === hex ? "border-white" : "border-slate-600"}`}
                      style={{ background: hex }}
                      title={hex}
                    />
                  );
                })}
                <input
                  type="color"
                  value={roleColor || "#334155"}
                  onChange={(e) => setRoleColor(e.target.value)}
                  disabled={!isManualMode}
                  className="h-8 w-12 bg-slate-800 border border-slate-700 rounded"
                  style={disabledStyle(!isManualMode)}
                  title="Role color"
                />
              </div>
            </div>
          </div>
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
