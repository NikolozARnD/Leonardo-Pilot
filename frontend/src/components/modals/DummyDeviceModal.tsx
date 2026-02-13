// frontend/src/components/modals/DummyDeviceModal.tsx
/**
 * Dummy Device Modal - allows users to create a placeholder device on canvas
 * with configurable fields from SoT-DB or custom values.
 * After configuration, the user can register the device in SoT-DB.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchSotSites,
  fetchSotLocations,
  fetchSotManufacturers,
  fetchSotRoles,
  fetchSotDeviceTypes,
  createSotSite,
  createSotLocation,
  createSotManufacturer,
  createSotRole,
  createSotDeviceType,
  createSotDevice,
  createSotInterface,
  createSotRearPort,
  createSotFrontPort,
  createSotInterfaceTemplate,
  createSotRearPortTemplate,
  createSotFrontPortTemplate,
  type SotSite,
  type SotLocation,
  type SotManufacturer,
  type SotDeviceRole,
  type SotDeviceType,
} from "../../lib/sotdb";

// --- Inline searchable-creatable select ---

export type SCOption = { value: string; label: string; isNew?: boolean };

export function SearchableCreatableSelect({
  options,
  value,
  onChange,
  placeholder = "Search or type to create...",
  disabled,
}: {
  options: SCOption[];
  value: string;
  onChange: (value: string, isNew: boolean) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value);
  // When value is a custom entry (__new__:xxx), show the custom name
  const displayLabel = selected
    ? selected.label
    : value.startsWith("__new__:")
      ? value.slice(8)
      : null;

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const showCreateOption = query.trim().length > 0 && !filtered.some((o) => o.label.toLowerCase() === query.toLowerCase().trim());

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <div
        onClick={() => {
          if (disabled) return;
          setOpen(!open);
          if (!open) setTimeout(() => inputRef.current?.focus(), 0);
        }}
        style={{
          padding: "8px 12px",
          background: "#0f172a",
          border: "1px solid #334155",
          borderRadius: 6,
          color: displayLabel ? "#e2e8f0" : "#64748b",
          cursor: disabled ? "not-allowed" : "pointer",
          fontSize: 13,
          minHeight: 38,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {displayLabel ? displayLabel : placeholder}
        </span>
        <span style={{ color: "#64748b", fontSize: 10, marginLeft: 8 }}>&#x25BC;</span>
      </div>
      {open && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 999,
            background: "#0f172a",
            border: "1px solid #334155",
            borderRadius: 6,
            marginTop: 2,
            maxHeight: 240,
            overflowY: "auto",
            boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
          }}
        >
          <div style={{ padding: 6, borderBottom: "1px solid #1e293b" }}>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              style={{
                width: "100%",
                padding: "6px 8px",
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 4,
                color: "#e2e8f0",
                fontSize: 12,
                outline: "none",
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && showCreateOption) {
                  onChange(`__new__:${query.trim()}`, true);
                  setOpen(false);
                  setQuery("");
                } else if (e.key === "Enter" && filtered.length === 1) {
                  onChange(filtered[0].value, false);
                  setOpen(false);
                  setQuery("");
                }
              }}
            />
          </div>
          {/* Clear / None option */}
          <div
            onClick={() => { onChange("", false); setOpen(false); setQuery(""); }}
            style={{
              padding: "8px 12px",
              cursor: "pointer",
              color: "#64748b",
              fontSize: 12,
              fontStyle: "italic",
              borderBottom: "1px solid #1e293b",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#1e293b")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            -- None --
          </div>
          {filtered.map((opt) => (
            <div
              key={opt.value}
              onClick={() => { onChange(opt.value, false); setOpen(false); setQuery(""); }}
              style={{
                padding: "8px 12px",
                cursor: "pointer",
                color: "#e2e8f0",
                fontSize: 12,
                background: opt.value === value ? "#1e3a5f" : "transparent",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#1e293b")}
              onMouseLeave={(e) => (e.currentTarget.style.background = opt.value === value ? "#1e3a5f" : "transparent")}
            >
              {opt.label}
            </div>
          ))}
          {showCreateOption && (
            <div
              onClick={() => { onChange(`__new__:${query.trim()}`, true); setOpen(false); setQuery(""); }}
              style={{
                padding: "8px 12px",
                cursor: "pointer",
                color: "#22c55e",
                fontSize: 12,
                borderTop: "1px solid #1e293b",
                fontWeight: 500,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#0f2a1a")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              + Create "{query.trim()}"
            </div>
          )}
          {filtered.length === 0 && !showCreateOption && (
            <div style={{ padding: "12px", color: "#64748b", fontSize: 12, textAlign: "center" }}>
              No matches found
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// --- Port row type ---

type DummyPortRow = {
  id: string;
  name: string;
  type: string;
  direction: "IN" | "OUT";
  kind: "interface" | "rear_port" | "front_port" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power";
};

const PORT_KIND_LABELS: Record<string, string> = {
  interface: "Interface",
  rear_port: "Rear Port",
  front_port: "Front Port",
  video: "Video",
  audio: "Audio",
  sync: "Sync",
  communication: "Communication",
  ip: "IP/Network",
  fiber: "Fiber",
  control: "Control",
  power: "Power",
};

const PORT_KIND_COLORS: Record<string, string> = {
  interface: "#14b8a6",
  rear_port: "#a855f7",
  front_port: "#f97316",
  video: "#3b82f6",
  audio: "#22c55e",
  sync: "#eab308",
  communication: "#06b6d4",
  ip: "#8b5cf6",
  fiber: "#f43f5e",
  control: "#64748b",
  power: "#ef4444",
};

const SIGNAL_PORT_KINDS = ["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"] as const;

// --- Main Modal ---

interface DummyDeviceModalProps {
  open: boolean;
  onClose: () => void;
  onAddToCanvas: (device: {
    name: string;
    manufacturer?: string;
    model?: string;
    role?: string;
    uHeight?: number;
    color?: string;
    ports: Array<{
      name: string;
      type: string;
      direction: "IN" | "OUT";
      kind: string;
      family?: string;
    }>;
    sotDbMeta?: any;
    sotDbDeviceId?: number;
  }) => void;
}

export default function DummyDeviceModal({ open, onClose, onAddToCanvas }: DummyDeviceModalProps) {
  // SoT-DB data
  const [sites, setSites] = useState<SotSite[]>([]);
  const [locations, setLocations] = useState<SotLocation[]>([]);
  const [manufacturers, setManufacturers] = useState<SotManufacturer[]>([]);
  const [roles, setRoles] = useState<SotDeviceRole[]>([]);
  const [deviceTypes, setDeviceTypes] = useState<SotDeviceType[]>([]);

  // Form state
  const [deviceName, setDeviceName] = useState("");
  const [selectedSite, setSelectedSite] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("");
  const [selectedManufacturer, setSelectedManufacturer] = useState("");
  const [selectedRole, setSelectedRole] = useState("");
  const [selectedDeviceType, setSelectedDeviceType] = useState("");
  const [uHeight, setUHeight] = useState(1);
  const [portRows, setPortRows] = useState<DummyPortRow[]>([]);

  // New-entry tracking (for custom values)
  const [newEntries, setNewEntries] = useState<Record<string, string>>({});

  // Status
  const [loading, setLoading] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Load SoT-DB data
  useEffect(() => {
    if (!open) return;
    const loadData = async () => {
      setLoading(true);
      try {
        const [s, l, m, r, dt] = await Promise.all([
          fetchSotSites(),
          fetchSotLocations(),
          fetchSotManufacturers(),
          fetchSotRoles(),
          fetchSotDeviceTypes(),
        ]);
        setSites(s);
        setLocations(l);
        setManufacturers(m);
        setRoles(r);
        setDeviceTypes(dt);
      } catch (e: any) {
        setError(e.message || "Failed to load SoT-DB data");
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [open]);

  // Helper to parse value and detect custom entries
  const parseValue = (val: string): { id: number | null; name: string; isNew: boolean } => {
    if (val.startsWith("__new__:")) {
      return { id: null, name: val.slice(8), isNew: true };
    }
    const numId = parseInt(val, 10);
    return { id: isNaN(numId) ? null : numId, name: "", isNew: false };
  };

  // Filtered locations by selected site
  const filteredLocations = useMemo(() => {
    const { id: siteId } = parseValue(selectedSite);
    if (!siteId) return locations;
    return locations.filter((l) => l.site_id === siteId);
  }, [locations, selectedSite]);

  // Filtered device types by selected manufacturer
  const filteredDeviceTypes = useMemo(() => {
    const { id: mfgId } = parseValue(selectedManufacturer);
    if (!mfgId) return deviceTypes;
    return deviceTypes.filter((dt) => dt.manufacturer_id === mfgId);
  }, [deviceTypes, selectedManufacturer]);

  // Port row management
  const mkId = () => typeof crypto !== "undefined" && (crypto as any).randomUUID ? (crypto as any).randomUUID() : Math.random().toString(36).slice(2);

  const addPort = (kind: string, direction: "IN" | "OUT") => {
    const kindLabel = PORT_KIND_LABELS[kind]?.toUpperCase().slice(0, 3) || kind.slice(0, 3).toUpperCase();
    const existing = portRows.filter((p) => p.kind === kind && p.direction === direction);
    const num = existing.length + 1;
    const name = `${kindLabel}-${direction}-${num}`;
    setPortRows((prev) => [...prev, {
      id: mkId(),
      name,
      type: "other",
      direction,
      kind: kind as DummyPortRow["kind"],
    }]);
  };

  const removePort = (id: string) => {
    setPortRows((prev) => prev.filter((p) => p.id !== id));
  };

  const updatePort = (id: string, patch: Partial<DummyPortRow>) => {
    setPortRows((prev) => prev.map((p) => p.id === id ? { ...p, ...patch } : p));
  };

  // Handle change for searchable-creatable selects
  const handleFieldChange = (field: string, val: string, isNew: boolean) => {
    if (isNew) {
      setNewEntries((prev) => ({ ...prev, [field]: val.startsWith("__new__:") ? val.slice(8) : val }));
    } else {
      setNewEntries((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    switch (field) {
      case "site":
        setSelectedSite(val);
        setSelectedLocation(""); // Reset location when site changes
        break;
      case "location": setSelectedLocation(val); break;
      case "manufacturer":
        setSelectedManufacturer(val);
        setSelectedDeviceType(""); // Reset device type when manufacturer changes
        break;
      case "role": setSelectedRole(val); break;
      case "deviceType": setSelectedDeviceType(val); break;
    }
  };

  // Add to canvas only (no SoT-DB registration)
  const handleAddToCanvas = () => {
    if (!deviceName.trim()) {
      setError("Device name is required");
      return;
    }

    const { id: mfgId } = parseValue(selectedManufacturer);
    const { id: roleId } = parseValue(selectedRole);
    const { id: dtId } = parseValue(selectedDeviceType);

    const mfg = mfgId ? manufacturers.find((m) => m.id === mfgId) : null;
    const role = roleId ? roles.find((r) => r.id === roleId) : null;
    const dt = dtId ? deviceTypes.find((d) => d.id === dtId) : null;
    const { id: siteId } = parseValue(selectedSite);
    const { id: locId } = parseValue(selectedLocation);
    const site = siteId ? sites.find((s) => s.id === siteId) : null;
    const loc = locId ? locations.find((l) => l.id === locId) : null;

    const ports = portRows.map((p) => ({
      name: p.name,
      type: p.type,
      direction: p.direction,
      kind: p.kind,
      family: p.kind === "video" ? "SDI" : p.kind === "audio" ? "AES" : p.kind === "ip" ? "ETH" : p.kind === "fiber" ? "FIBER" : p.kind === "sync" ? "SYNC" : p.kind === "control" ? "CTRL" : p.kind === "power" ? "POWER" : p.kind === "communication" ? "COM" : undefined,
    }));

    onAddToCanvas({
      name: deviceName.trim(),
      manufacturer: mfg?.name || newEntries.manufacturer || undefined,
      model: dt?.model || newEntries.deviceType || undefined,
      role: role?.name || newEntries.role || undefined,
      uHeight,
      color: role?.color ? `#${role.color}` : "#475569",
      ports,
      sotDbMeta: {
        site: site ? { id: site.id, name: site.name, slug: site.slug } : newEntries.site ? { name: newEntries.site } : undefined,
        location: loc ? { id: loc.id, name: loc.name, slug: loc.slug } : newEntries.location ? { name: newEntries.location } : undefined,
        role: role ? { id: role.id, name: role.name, slug: role.slug, color: role.color } : newEntries.role ? { name: newEntries.role } : undefined,
        deviceType: dt ? { id: dt.id, model: dt.model, slug: dt.slug, u_height: dt.u_height, manufacturer: dt.manufacturer } : newEntries.deviceType ? { model: newEntries.deviceType } : undefined,
        manufacturer: mfg ? { id: mfg.id, name: mfg.name } : newEntries.manufacturer ? { name: newEntries.manufacturer } : undefined,
      },
    });
    handleClose();
  };

  // Register in SoT-DB and add to canvas
  const handleRegisterAndAdd = async () => {
    if (!deviceName.trim()) {
      setError("Device name is required");
      return;
    }

    setRegistering(true);
    setError(null);
    setSuccess(null);
    try {
      // 1. Ensure Site exists
      let siteId: number | null = null;
      const parsedSite = parseValue(selectedSite);
      if (parsedSite.isNew || newEntries.site) {
        const siteName = newEntries.site || parsedSite.name;
        if (siteName) {
          const created = await createSotSite({ name: siteName, slug: siteName.toLowerCase().replace(/\s+/g, "-") });
          siteId = created.id;
          setSites((prev) => [...prev, created]);
        }
      } else {
        siteId = parsedSite.id;
      }

      if (!siteId) {
        setError("Site is required for registration");
        setRegistering(false);
        return;
      }

      // 2. Ensure Location exists (optional)
      let locationId: number | null = null;
      const parsedLoc = parseValue(selectedLocation);
      if (parsedLoc.isNew || newEntries.location) {
        const locName = newEntries.location || parsedLoc.name;
        if (locName && siteId) {
          const created = await createSotLocation({ name: locName, slug: locName.toLowerCase().replace(/\s+/g, "-"), site_id: siteId });
          locationId = created.id;
          setLocations((prev) => [...prev, created]);
        }
      } else {
        locationId = parsedLoc.id;
      }

      // 3. Ensure Manufacturer exists
      let manufacturerId: number | null = null;
      const parsedMfg = parseValue(selectedManufacturer);
      if (parsedMfg.isNew || newEntries.manufacturer) {
        const mfgName = newEntries.manufacturer || parsedMfg.name;
        if (mfgName) {
          const created = await createSotManufacturer({ name: mfgName, slug: mfgName.toLowerCase().replace(/\s+/g, "-") });
          manufacturerId = created.id;
          setManufacturers((prev) => [...prev, created]);
        }
      } else {
        manufacturerId = parsedMfg.id;
      }

      // 4. Ensure Role exists
      let roleId: number | null = null;
      const parsedRole = parseValue(selectedRole);
      if (parsedRole.isNew || newEntries.role) {
        const roleName = newEntries.role || parsedRole.name;
        if (roleName) {
          const created = await createSotRole({ name: roleName, slug: roleName.toLowerCase().replace(/\s+/g, "-") });
          roleId = created.id;
          setRoles((prev) => [...prev, created]);
        }
      } else {
        roleId = parsedRole.id;
      }

      if (!roleId) {
        setError("Device Role is required for registration");
        setRegistering(false);
        return;
      }

      // 5. Ensure Device Type exists
      let deviceTypeId: number | null = null;
      const parsedDT = parseValue(selectedDeviceType);
      if (parsedDT.isNew || newEntries.deviceType) {
        const dtName = newEntries.deviceType || parsedDT.name;
        if (dtName && manufacturerId) {
          const created = await createSotDeviceType({
            model: dtName,
            slug: dtName.toLowerCase().replace(/\s+/g, "-"),
            manufacturer_id: manufacturerId,
            u_height: uHeight,
          });
          deviceTypeId = created.id;
          setDeviceTypes((prev) => [...prev, created]);

          // Create port templates on the device type
          for (const port of portRows) {
            const isSignal = SIGNAL_PORT_KINDS.includes(port.kind as any);
            if (port.kind === "rear_port") {
              await createSotRearPortTemplate({ device_type_id: created.id, name: port.name, type: port.type || "other", positions: 1 });
            } else if (port.kind === "front_port") {
              await createSotFrontPortTemplate({ device_type_id: created.id, name: port.name, type: port.type || "other" });
            } else {
              await createSotInterfaceTemplate({ device_type_id: created.id, name: port.name, type: port.type || "other", kind: isSignal ? port.kind : undefined });
            }
          }
        }
      } else {
        deviceTypeId = parsedDT.id;

        // Even for existing device types, register port templates for any new ports
        if (deviceTypeId && portRows.length > 0) {
          for (const port of portRows) {
            const isSignal = SIGNAL_PORT_KINDS.includes(port.kind as any);
            if (port.kind === "rear_port") {
              try { await createSotRearPortTemplate({ device_type_id: deviceTypeId, name: port.name, type: port.type || "other", positions: 1 }); } catch { /* template may already exist */ }
            } else if (port.kind === "front_port") {
              try { await createSotFrontPortTemplate({ device_type_id: deviceTypeId, name: port.name, type: port.type || "other" }); } catch { /* template may already exist */ }
            } else {
              try { await createSotInterfaceTemplate({ device_type_id: deviceTypeId, name: port.name, type: port.type || "other", kind: isSignal ? port.kind : undefined }); } catch { /* template may already exist */ }
            }
          }
        }
      }

      if (!deviceTypeId) {
        setError("Device Type is required for registration");
        setRegistering(false);
        return;
      }

      // 6. Create the device in SoT-DB
      const createdDevice = await createSotDevice({
        name: deviceName.trim(),
        device_type_id: deviceTypeId,
        role_id: roleId,
        site_id: siteId,
        ...(locationId ? { location_id: locationId } : {}),
      });

      // 7. Create ports that weren't auto-created from templates
      const existingPortNames = new Set<string>();
      if (createdDevice.interfaces) for (const p of createdDevice.interfaces) existingPortNames.add(p.name);
      if (createdDevice.rear_ports) for (const p of createdDevice.rear_ports) existingPortNames.add(p.name);
      if (createdDevice.front_ports) for (const p of createdDevice.front_ports) existingPortNames.add(p.name);

      for (const port of portRows) {
        if (existingPortNames.has(port.name)) continue;
        const isSignal = SIGNAL_PORT_KINDS.includes(port.kind as any);
        if (port.kind === "rear_port") {
          await createSotRearPort({ device_id: createdDevice.id, name: port.name, type: port.type || "other", kind: isSignal ? port.kind : undefined });
        } else if (port.kind === "front_port") {
          await createSotFrontPort({ device_id: createdDevice.id, name: port.name, type: port.type || "other", kind: isSignal ? port.kind : undefined });
        } else {
          await createSotInterface({ device_id: createdDevice.id, name: port.name, type: port.type || "other", kind: isSignal ? port.kind : undefined });
        }
      }

      // 8. Resolve metadata for canvas
      const mfg = manufacturerId ? manufacturers.find((m) => m.id === manufacturerId) : null;
      const role = roleId ? roles.find((r) => r.id === roleId) : null;
      const dt = deviceTypeId ? deviceTypes.find((d) => d.id === deviceTypeId) : null;
      const site = siteId ? sites.find((s) => s.id === siteId) : null;
      const loc = locationId ? locations.find((l) => l.id === locationId) : null;

      const ports = portRows.map((p) => ({
        name: p.name,
        type: p.type,
        direction: p.direction,
        kind: p.kind,
        family: p.kind === "video" ? "SDI" : p.kind === "audio" ? "AES" : p.kind === "ip" ? "ETH" : p.kind === "fiber" ? "FIBER" : p.kind === "sync" ? "SYNC" : p.kind === "control" ? "CTRL" : p.kind === "power" ? "POWER" : p.kind === "communication" ? "COM" : undefined,
      }));

      onAddToCanvas({
        name: deviceName.trim(),
        manufacturer: mfg?.name || newEntries.manufacturer || undefined,
        model: dt?.model || newEntries.deviceType || undefined,
        role: role?.name || newEntries.role || undefined,
        uHeight,
        color: role?.color ? `#${role.color}` : "#475569",
        ports,
        sotDbDeviceId: createdDevice.id,
        sotDbMeta: {
          site: site ? { id: site.id, name: site.name, slug: site.slug } : { name: newEntries.site },
          location: loc ? { id: loc.id, name: loc.name, slug: loc.slug } : newEntries.location ? { name: newEntries.location } : undefined,
          role: role ? { id: role.id, name: role.name, slug: role.slug, color: role.color } : { name: newEntries.role },
          deviceType: dt ? { id: dt.id, model: dt.model, slug: dt.slug, u_height: dt.u_height, manufacturer: dt.manufacturer } : { model: newEntries.deviceType },
          manufacturer: mfg ? { id: mfg.id, name: mfg.name } : { name: newEntries.manufacturer },
        },
      });

      setSuccess(`Device "${deviceName}" registered in SoT-DB and added to canvas`);
      setTimeout(() => handleClose(), 500);
    } catch (e: any) {
      setError(e.message || "Registration failed");
    } finally {
      setRegistering(false);
    }
  };

  const handleClose = () => {
    setDeviceName("");
    setSelectedSite("");
    setSelectedLocation("");
    setSelectedManufacturer("");
    setSelectedRole("");
    setSelectedDeviceType("");
    setUHeight(1);
    setPortRows([]);
    setNewEntries({});
    setError(null);
    setSuccess(null);
    onClose();
  };

  if (!open) return null;

  const fieldLabel: React.CSSProperties = { display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4, fontWeight: 500 };
  const inputStyle: React.CSSProperties = { width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0", fontSize: 13 };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.6)",
        backdropFilter: "blur(4px)",
      }}
      /* Modal only closes via X button – clicking the backdrop does nothing */
    >
      <div
        style={{
          background: "#1e293b",
          borderRadius: 12,
          border: "1px solid #334155",
          width: 700,
          maxHeight: "85vh",
          overflow: "auto",
          padding: 0,
        }}
      >
        {/* Header */}
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #334155", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, color: "#e2e8f0", fontSize: 18 }}>Dummy Device</h2>
          <button onClick={handleClose} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: 20 }}>&times;</button>
        </div>

        {/* Body */}
        <div style={{ padding: 20 }}>
          {error && <div style={{ marginBottom: 12, padding: "8px 12px", background: "#450a0a", border: "1px solid #991b1b", borderRadius: 6, color: "#fca5a5", fontSize: 12 }}>{error}</div>}
          {success && <div style={{ marginBottom: 12, padding: "8px 12px", background: "#052e16", border: "1px solid #166534", borderRadius: 6, color: "#86efac", fontSize: 12 }}>{success}</div>}

          {/* Device Name */}
          <div style={{ marginBottom: 16 }}>
            <label style={fieldLabel}>Device Name *</label>
            <input
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="Enter device name..."
              style={inputStyle}
              autoFocus
            />
          </div>

          {/* Main Fields Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <div>
              <label style={fieldLabel}>Site</label>
              <SearchableCreatableSelect
                options={sites.map((s) => ({ value: String(s.id), label: s.name }))}
                value={selectedSite}
                onChange={(v, isNew) => handleFieldChange("site", v, isNew)}
                placeholder="Select or create site..."
              />
            </div>
            <div>
              <label style={fieldLabel}>Location</label>
              <SearchableCreatableSelect
                options={filteredLocations.map((l) => ({ value: String(l.id), label: `${l.name}${l.site?.name ? ` (${l.site.name})` : ""}` }))}
                value={selectedLocation}
                onChange={(v, isNew) => handleFieldChange("location", v, isNew)}
                placeholder="Select or create location..."
              />
            </div>
            <div>
              <label style={fieldLabel}>Manufacturer</label>
              <SearchableCreatableSelect
                options={manufacturers.map((m) => ({ value: String(m.id), label: m.name }))}
                value={selectedManufacturer}
                onChange={(v, isNew) => handleFieldChange("manufacturer", v, isNew)}
                placeholder="Select or create manufacturer..."
              />
            </div>
            <div>
              <label style={fieldLabel}>Device Role</label>
              <SearchableCreatableSelect
                options={roles.map((r) => ({ value: String(r.id), label: r.name }))}
                value={selectedRole}
                onChange={(v, isNew) => handleFieldChange("role", v, isNew)}
                placeholder="Select or create role..."
              />
            </div>
            <div>
              <label style={fieldLabel}>Device Type</label>
              <SearchableCreatableSelect
                options={filteredDeviceTypes.map((dt) => ({ value: String(dt.id), label: `${dt.manufacturer?.name ? dt.manufacturer.name + " " : ""}${dt.model}` }))}
                value={selectedDeviceType}
                onChange={(v, isNew) => handleFieldChange("deviceType", v, isNew)}
                placeholder="Select or create device type..."
              />
            </div>
            <div>
              <label style={fieldLabel}>U Height</label>
              <input
                type="number"
                min={1}
                max={48}
                value={uHeight}
                onChange={(e) => setUHeight(parseInt(e.target.value, 10) || 1)}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Port Planning */}
          <div style={{ borderTop: "1px solid #334155", paddingTop: 16 }}>
            <h3 style={{ color: "#94a3b8", margin: "0 0 12px", fontSize: 14, fontWeight: 500 }}>Ports</h3>

            {/* Quick Add Buttons */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {SIGNAL_PORT_KINDS.map((kind) => (
                <React.Fragment key={kind}>
                  <button
                    onClick={() => addPort(kind, "IN")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: `1px solid ${PORT_KIND_COLORS[kind]}60`,
                      background: `${PORT_KIND_COLORS[kind]}20`,
                      color: PORT_KIND_COLORS[kind],
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 500,
                    }}
                  >
                    + {PORT_KIND_LABELS[kind]} IN
                  </button>
                  <button
                    onClick={() => addPort(kind, "OUT")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: `1px solid ${PORT_KIND_COLORS[kind]}60`,
                      background: `${PORT_KIND_COLORS[kind]}20`,
                      color: PORT_KIND_COLORS[kind],
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 500,
                    }}
                  >
                    + {PORT_KIND_LABELS[kind]} OUT
                  </button>
                </React.Fragment>
              ))}
            </div>

            {/* Interface / Rear / Front port buttons */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12, paddingTop: 8, borderTop: "1px solid #334155" }}>
              {(["interface", "rear_port", "front_port"] as const).map((kind) => (
                <React.Fragment key={kind}>
                  <button
                    onClick={() => addPort(kind, "IN")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: `1px solid ${PORT_KIND_COLORS[kind]}60`,
                      background: `${PORT_KIND_COLORS[kind]}20`,
                      color: PORT_KIND_COLORS[kind],
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 500,
                    }}
                  >
                    + {PORT_KIND_LABELS[kind]} IN
                  </button>
                  <button
                    onClick={() => addPort(kind, "OUT")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: `1px solid ${PORT_KIND_COLORS[kind]}60`,
                      background: `${PORT_KIND_COLORS[kind]}20`,
                      color: PORT_KIND_COLORS[kind],
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 500,
                    }}
                  >
                    + {PORT_KIND_LABELS[kind]} OUT
                  </button>
                </React.Fragment>
              ))}
            </div>

            {/* Port List */}
            {portRows.length > 0 && (
              <div style={{ maxHeight: 200, overflowY: "auto", background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #334155" }}>
                      <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Name</th>
                      <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Kind</th>
                      <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Dir</th>
                      <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Type</th>
                      <th style={{ padding: 6 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {portRows.map((row) => (
                      <tr key={row.id} style={{ borderBottom: "1px solid #1e293b" }}>
                        <td style={{ padding: 6 }}>
                          <input
                            value={row.name}
                            onChange={(e) => updatePort(row.id, { name: e.target.value })}
                            style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 11 }}
                          />
                        </td>
                        <td style={{ padding: 6, color: PORT_KIND_COLORS[row.kind] || "#94a3b8", fontSize: 10 }}>
                          {PORT_KIND_LABELS[row.kind] || row.kind}
                        </td>
                        <td style={{ padding: 6 }}>
                          <span style={{
                            padding: "2px 6px",
                            borderRadius: 3,
                            fontSize: 10,
                            background: row.direction === "IN" ? "#3b82f6" : "#22c55e",
                            color: "#fff",
                          }}>
                            {row.direction}
                          </span>
                        </td>
                        <td style={{ padding: 6 }}>
                          <input
                            value={row.type}
                            onChange={(e) => updatePort(row.id, { type: e.target.value })}
                            style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 11 }}
                          />
                        </td>
                        <td style={{ padding: 6, textAlign: "right" }}>
                          <button
                            onClick={() => removePort(row.id)}
                            style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 }}
                          >
                            &times;
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {portRows.length > 0 && (
              <div style={{ marginTop: 6, textAlign: "right" }}>
                <button
                  onClick={() => setPortRows([])}
                  style={{ padding: "3px 8px", background: "#991b1b", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                >
                  Clear All Ports
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div style={{ padding: "16px 20px", borderTop: "1px solid #334155", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button
            onClick={handleClose}
            style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}
          >
            Cancel
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={handleAddToCanvas}
              disabled={!deviceName.trim()}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "none",
                background: deviceName.trim() ? "#3b82f6" : "#475569",
                color: "#fff",
                cursor: deviceName.trim() ? "pointer" : "not-allowed",
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              Add to Canvas
            </button>
            <button
              onClick={handleRegisterAndAdd}
              disabled={!deviceName.trim() || registering}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "none",
                background: deviceName.trim() && !registering ? "#22c55e" : "#475569",
                color: "#fff",
                cursor: deviceName.trim() && !registering ? "pointer" : "not-allowed",
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              {registering ? "Registering..." : "Register in SoT-DB & Add"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
