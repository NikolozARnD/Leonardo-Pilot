// frontend/src/components/SotDbPanel.tsx
/**
 * SoT-DB Panel - Main UI for Leonardo's internal Source of Truth Database.
 *
 * This component provides a NetBox-like interface for managing infrastructure data:
 * - Sites, Locations, Racks
 * - Manufacturers, Device Roles, Device Types
 * - Devices
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchSotSites,
  fetchSotLocations,
  fetchSotRacks,
  fetchSotManufacturers,
  fetchSotRoles,
  fetchSotDeviceTypes,
  fetchSotDevices,
  fetchSotDbStats,
  fetchSotInterfaces,
  fetchSotRearPorts,
  fetchSotFrontPorts,
  fetchSotCables,
  fetchSotChoices,
  createSotSite,
  createSotLocation,
  createSotRack,
  createSotManufacturer,
  createSotRole,
  createSotDeviceType,
  createSotDevice,
  createSotInterface,
  createSotRearPort,
  createSotFrontPort,
  createSotCable,
  updateSotSite,
  updateSotLocation,
  updateSotRack,
  updateSotManufacturer,
  updateSotDeviceType,
  updateSotDevice,
  updateSotInterface,
  updateSotRearPort,
  updateSotFrontPort,
  updateSotCable,
  deleteSotSite,
  deleteSotLocation,
  deleteSotRack,
  deleteSotManufacturer,
  deleteSotRole,
  deleteSotDeviceType,
  deleteSotDevice,
  deleteSotInterface,
  deleteSotRearPort,
  deleteSotFrontPort,
  deleteSotCable,
  updateSotRole,
  createSotInterfaceTemplate,
  deleteSotInterfaceTemplate,
  createSotRearPortTemplate,
  deleteSotRearPortTemplate,
  createSotFrontPortTemplate,
  deleteSotFrontPortTemplate,
  clearSotDeviceTypeTemplates,
  cleanupGhostPorts,
  createSotDeviceLicense,
  fetchSotLicenses,
  createSotLicense,
  deleteSotLicense,
  uploadDeviceTypeImage,
  deleteDeviceTypeImage,
  deviceTypeImageUrl,
  uploadDeviceConfig,
  deleteDeviceConfig,
  deviceConfigUrl,
  type SotSite,
  type SotLicense,
  type SotLocation,
  type SotRack,
  type SotManufacturer,
  type SotDeviceRole,
  type SotDeviceType,
  type SotDevice,
  type SotStats,
  type SotInterface as SotInterfaceType,
  type SotRearPort as SotRearPortType,
  type SotFrontPort as SotFrontPortType,
  type SotCable,
  type SotChoices,
  fetchSotDevice,
} from "../lib/sotdb";
import { fetchNetboxRoleColors } from "../lib/api";
import { getSessionProjectId } from "../lib/projectSession";
import ExcelImportModal from "./modals/ExcelImportModal";
import ManualExcelRegistrationModal from "./modals/ManualExcelRegistrationModal";
import SotDbEditModal, { type EditField } from "./modals/SotDbEditModal";
import DeviceImageCropModal from "./modals/DeviceImageCropModal";

type PortKind = "interface" | "rear_port" | "front_port" | "video" | "audio" | "sync" | "communication" | "ip" | "fiber" | "control" | "power";

const SIGNAL_PORT_KINDS: PortKind[] = ["video", "audio", "sync", "communication", "ip", "fiber", "control", "power"];
const ALL_PORT_KINDS: PortKind[] = ["interface", "rear_port", "front_port", ...SIGNAL_PORT_KINDS];

const PORT_KIND_LABELS: Record<PortKind, string> = {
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

const PORT_KIND_COLORS: Record<PortKind, string> = {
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

type PortPlanRow = {
  id: string;
  name: string;
  type: string;
  direction: "IN" | "OUT" | null;
  kind: PortKind;
  positions?: number;
};

// Fallback types - these match actual NetBox port types
const FALLBACK_INTERFACE_TYPES = [
  { value: "virtual", label: "Virtual" },
  { value: "1000base-t", label: "1000BASE-T (1GE)" },
  { value: "10gbase-t", label: "10GBASE-T (10GE)" },
  { value: "10gbase-x-sfpp", label: "SFP+ (10GE)" },
  { value: "25gbase-x-sfp28", label: "SFP28 (25GE)" },
  { value: "100gbase-x-qsfp28", label: "QSFP28 (100GE)" },
  { value: "other", label: "Other" },
];

const FALLBACK_REAR_PORT_TYPES = [
  { value: "8p8c", label: "8P8C (RJ45)" },
  { value: "8p6c", label: "8P6C" },
  { value: "8p4c", label: "8P4C" },
  { value: "8p2c", label: "8P2C" },
  { value: "6p6c", label: "6P6C" },
  { value: "6p4c", label: "6P4C" },
  { value: "6p2c", label: "6P2C" },
  { value: "4p4c", label: "4P4C" },
  { value: "4p2c", label: "4P2C" },
  { value: "gg45", label: "GG45" },
  { value: "tera-4p", label: "TERA 4P" },
  { value: "tera-2p", label: "TERA 2P" },
  { value: "tera-1p", label: "TERA 1P" },
  { value: "110-punch", label: "110 Punch" },
  { value: "bnc", label: "BNC" },
  { value: "f", label: "F Connector" },
  { value: "n", label: "N Connector" },
  { value: "mrj21", label: "MRJ21" },
  { value: "fc", label: "FC" },
  { value: "lc", label: "LC" },
  { value: "lc-pc", label: "LC/PC" },
  { value: "lc-upc", label: "LC/UPC" },
  { value: "lc-apc", label: "LC/APC" },
  { value: "lsh", label: "LSH" },
  { value: "lsh-pc", label: "LSH/PC" },
  { value: "lsh-upc", label: "LSH/UPC" },
  { value: "lsh-apc", label: "LSH/APC" },
  { value: "mpo", label: "MPO" },
  { value: "mtrj", label: "MTRJ" },
  { value: "sc", label: "SC" },
  { value: "sc-pc", label: "SC/PC" },
  { value: "sc-upc", label: "SC/UPC" },
  { value: "sc-apc", label: "SC/APC" },
  { value: "st", label: "ST" },
  { value: "cs", label: "CS" },
  { value: "sn", label: "SN" },
  { value: "sma-905", label: "SMA 905" },
  { value: "sma-906", label: "SMA 906" },
  { value: "urm-p2", label: "URM-P2" },
  { value: "urm-p4", label: "URM-P4" },
  { value: "urm-p8", label: "URM-P8" },
  { value: "splice", label: "Splice" },
  { value: "other", label: "Other" },
];

// Front port types are the same as rear port types in NetBox
const FALLBACK_FRONT_PORT_TYPES = FALLBACK_REAR_PORT_TYPES;

// ---------- Inline port template editor for Device Type edit modal ----------

type TemplateItem = { id: number; name: string; type: string; label?: string | null; positions?: number };

function DeviceTypeTemplateSection({
  deviceTypeId,
  interfaceTemplates: initIfaces,
  rearPortTemplates: initRear,
  frontPortTemplates: initFront,
  onTemplatesChanged,
  onAlert,
}: {
  deviceTypeId: number;
  interfaceTemplates: TemplateItem[];
  rearPortTemplates: TemplateItem[];
  frontPortTemplates: TemplateItem[];
  onTemplatesChanged: () => void;
  onAlert?: (title: string, message: string) => void;
}) {
  const [ifaces, setIfaces] = React.useState(initIfaces);
  const [rears, setRears] = React.useState(initRear);
  const [fronts, setFronts] = React.useState(initFront);
  const [newName, setNewName] = React.useState("");
  const [newType, setNewType] = React.useState("other");
  const [newKind, setNewKind] = React.useState<PortKind>("interface");

  const typeOptions = (kind: PortKind) => {
    if (kind === "interface") return FALLBACK_INTERFACE_TYPES;
    if (kind === "rear_port") return FALLBACK_REAR_PORT_TYPES;
    if (kind === "front_port") return FALLBACK_FRONT_PORT_TYPES;
    // Signal kinds - return a simple "other" fallback; real choices come from SoT-DB
    return [{ value: "other", label: "Other" }];
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      if (newKind === "interface" || SIGNAL_PORT_KINDS.includes(newKind as any)) {
        // Signal kinds are stored as interface templates with a `kind` column
        const signalKind = SIGNAL_PORT_KINDS.includes(newKind as any) ? newKind : undefined;
        const created = await createSotInterfaceTemplate({ device_type_id: deviceTypeId, name: newName, type: newType, kind: signalKind });
        setIfaces((prev) => [...prev, created]);
      } else if (newKind === "rear_port") {
        const created = await createSotRearPortTemplate({ device_type_id: deviceTypeId, name: newName, type: newType, positions: 1 });
        setRears((prev) => [...prev, created]);
      } else {
        const created = await createSotFrontPortTemplate({ device_type_id: deviceTypeId, name: newName, type: newType });
        setFronts((prev) => [...prev, created]);
      }
      setNewName("");
      onTemplatesChanged();
    } catch (e: any) {
      onAlert ? onAlert("Error", e.message || "Failed to add template") : void 0;
    }
  };

  const handleDelete = async (kind: PortKind, id: number) => {
    try {
      if (kind === "interface" || SIGNAL_PORT_KINDS.includes(kind as any)) {
        // Signal kinds are stored as interface templates
        await deleteSotInterfaceTemplate(id);
        setIfaces((prev) => prev.filter((t) => t.id !== id));
      } else if (kind === "rear_port") {
        await deleteSotRearPortTemplate(id);
        setRears((prev) => prev.filter((t) => t.id !== id));
      } else {
        await deleteSotFrontPortTemplate(id);
        setFronts((prev) => prev.filter((t) => t.id !== id));
      }
      onTemplatesChanged();
    } catch (e: any) {
      onAlert ? onAlert("Error", e.message || "Failed to delete template") : void 0;
    }
  };

  const allTemplates = [
    ...ifaces.map((t) => ({ ...t, kind: "interface" as PortKind })),
    ...rears.map((t) => ({ ...t, kind: "rear_port" as PortKind })),
    ...fronts.map((t) => ({ ...t, kind: "front_port" as PortKind })),
  ];

  const sectionStyle: React.CSSProperties = { padding: "12px 20px", borderTop: "1px solid #1e293b" };
  const smallBtnDel: React.CSSProperties = { padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 };
  const inputS: React.CSSProperties = { padding: "6px 8px", background: "#0f172a", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 12 };

  return (
    <div style={sectionStyle}>
      <h4 style={{ color: "#94a3b8", margin: "0 0 10px 0", fontSize: 13 }}>
        Port Templates ({allTemplates.length})
      </h4>

      {allTemplates.length > 0 && (
        <div style={{ maxHeight: 200, overflowY: "auto", marginBottom: 12, background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #334155" }}>
                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Name</th>
                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Kind</th>
                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Type</th>
                <th style={{ padding: 6 }}></th>
              </tr>
            </thead>
            <tbody>
              {allTemplates.map((t) => (
                <tr key={`${t.kind}-${t.id}`} style={{ borderBottom: "1px solid #1e293b" }}>
                  <td style={{ padding: 6, color: "#e2e8f0" }}>{t.name}</td>
                  <td style={{ padding: 6, color: PORT_KIND_COLORS[t.kind] || "#94a3b8" }}>{PORT_KIND_LABELS[t.kind] || t.kind}</td>
                  <td style={{ padding: 6, color: "#60a5fa" }}>{t.type}</td>
                  <td style={{ padding: 6, textAlign: "right" }}>
                    <button onClick={() => handleDelete(t.kind, t.id)} style={smallBtnDel}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {allTemplates.length === 0 && (
        <div style={{ color: "#64748b", fontSize: 12, marginBottom: 12 }}>No port templates defined.</div>
      )}

      {/* Add new template */}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <select value={newKind} onChange={(e) => { setNewKind(e.target.value as PortKind); setNewType("other"); }} style={{ ...inputS, width: 130 }}>
          {ALL_PORT_KINDS.map((k) => (
            <option key={k} value={k}>{PORT_KIND_LABELS[k]}</option>
          ))}
        </select>
        <input placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ ...inputS, flex: 1 }} />
        <select value={newType} onChange={(e) => setNewType(e.target.value)} style={{ ...inputS, width: 150 }}>
          {typeOptions(newKind).map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
        <button
          onClick={handleAdd}
          disabled={!newName.trim()}
          style={{ padding: "6px 10px", background: newName.trim() ? "#22c55e" : "#475569", border: "none", borderRadius: 4, color: "#fff", cursor: newName.trim() ? "pointer" : "not-allowed", fontSize: 12, whiteSpace: "nowrap" }}
        >
          + Add
        </button>
      </div>
    </div>
  );
}

// ---------- Device type image upload section for edit modal ----------

function DeviceTypeImageSection({
  deviceType,
  onOpenCropModal,
  onDeleteImage,
  uploadingFace,
}: {
  deviceType: SotDeviceType;
  onOpenCropModal: (face: "front" | "rear") => void;
  onDeleteImage: (face: "front" | "rear") => Promise<void>;
  uploadingFace: string | null;
}) {
  const uHeight = deviceType.u_height || 1;
  const pxPerU = 24; // matches MasterCanvas unitHeightPx
  const previewHeight = uHeight * pxPerU;
  const units = Array.from({ length: uHeight }, (_, i) => uHeight - i);

  const imgBtnStyle: React.CSSProperties = {
    padding: "5px 10px",
    borderRadius: 5,
    border: "none",
    cursor: "pointer",
    fontSize: 12,
    color: "#fff",
  };

  return (
    <div style={{ marginTop: 16, borderTop: "1px solid #334155", paddingTop: 14 }}>
      <h4 style={{ color: "#94a3b8", margin: "0 0 12px 0", fontSize: 13 }}>
        Device Images
        <span style={{ fontWeight: 400, marginLeft: 8, fontSize: 11, color: "#64748b" }}>
          ({uHeight}U &mdash; preview scaled to rack size)
        </span>
      </h4>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {(["front", "rear"] as const).map((face) => {
          const hasImage = !!deviceType[`${face}_image` as keyof SotDeviceType];
          const imgUrl = hasImage
            ? deviceTypeImageUrl(deviceType.id, face) + `?t=${Date.now()}`
            : null;
          const isUploading = uploadingFace === face;
          return (
            <div key={face} style={{ background: "#0f172a", borderRadius: 8, padding: 10, border: "1px solid #334155" }}>
              <div style={{ color: "#e2e8f0", fontSize: 12, fontWeight: 500, marginBottom: 8, textTransform: "capitalize" }}>
                {face} Image
              </div>

              {/* U-size scaled preview */}
              <div
                style={{
                  display: "flex",
                  marginBottom: 8,
                  borderRadius: 6,
                  overflow: "hidden",
                  border: "1px solid #334155",
                  background: "#1e293b",
                }}
              >
                {/* U labels sidebar */}
                <div
                  style={{
                    width: 28,
                    flexShrink: 0,
                    background: "#0f172a",
                    borderRight: "1px solid #334155",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  {units.map((u, idx) => (
                    <div
                      key={u}
                      style={{
                        height: pxPerU,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 9,
                        color: "#64748b",
                        borderTop: idx > 0 ? "1px solid #334155" : undefined,
                      }}
                    >
                      U{u}
                    </div>
                  ))}
                </div>

                {/* Image area */}
                <div
                  style={{
                    flex: 1,
                    height: previewHeight,
                    position: "relative",
                  }}
                >
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={`${face} view`}
                      style={{
                        width: "100%",
                        height: previewHeight,
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        height: previewHeight,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#475569",
                        fontSize: 11,
                      }}
                    >
                      No image
                    </div>
                  )}
                  {/* U grid overlay */}
                  {units.map((u, idx) =>
                    idx > 0 ? (
                      <div
                        key={`grid-${u}`}
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: idx * pxPerU,
                          height: 0,
                          borderTop: "1px dashed rgba(52,211,153,0.25)",
                          pointerEvents: "none",
                        }}
                      />
                    ) : null,
                  )}
                </div>
              </div>

              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={() => onOpenCropModal(face)}
                  disabled={isUploading}
                  style={{ ...imgBtnStyle, background: isUploading ? "#475569" : "#3b82f6" }}
                >
                  {isUploading ? "Uploading..." : hasImage ? "Replace" : "Choose File"}
                </button>
                {hasImage && (
                  <button
                    onClick={() => onDeleteImage(face)}
                    style={{ ...imgBtnStyle, background: "#991b1b" }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Searchable select dropdown ----------

type SearchableSelectOption = { label: string; value: number | string };

function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Search & select...",
  style,
}: {
  options: SearchableSelectOption[];
  value: number | string;
  onChange: (value: number | string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((o) => String(o.value) === String(value));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, search]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isOpen]);

  return (
    <div ref={containerRef} style={{ position: "relative", ...style }}>
      <div
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) setTimeout(() => inputRef.current?.focus(), 0);
        }}
        style={{
          padding: "8px 12px",
          background: "#0f172a",
          border: "1px solid #334155",
          borderRadius: 6,
          color: selectedOption ? "#e2e8f0" : "#64748b",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 38,
          fontSize: 14,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span style={{ marginLeft: 8, color: "#64748b", fontSize: 10 }}>{isOpen ? "\u25B2" : "\u25BC"}</span>
      </div>
      {isOpen && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 100,
            background: "#0f172a",
            border: "1px solid #334155",
            borderRadius: 6,
            marginTop: 2,
            maxHeight: 240,
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
          }}
        >
          <div style={{ padding: 6, borderBottom: "1px solid #1e293b" }}>
            <input
              ref={inputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Type to search..."
              style={{
                width: "100%",
                padding: "6px 8px",
                background: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 4,
                color: "#e2e8f0",
                fontSize: 13,
                outline: "none",
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsOpen(false);
                  setSearch("");
                } else if (e.key === "Enter" && filtered.length === 1) {
                  onChange(filtered[0].value);
                  setIsOpen(false);
                  setSearch("");
                }
              }}
            />
          </div>
          <div style={{ overflowY: "auto", flex: 1 }}>
            <div
              onClick={() => {
                onChange("");
                setIsOpen(false);
                setSearch("");
              }}
              style={{
                padding: "6px 10px",
                cursor: "pointer",
                color: "#64748b",
                fontSize: 13,
                background: !value ? "#1e293b" : "transparent",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#1e293b")}
              onMouseLeave={(e) => (e.currentTarget.style.background = !value ? "#1e293b" : "transparent")}
            >
              {placeholder}
            </div>
            {filtered.length === 0 ? (
              <div style={{ padding: "8px 10px", color: "#475569", fontSize: 12, textAlign: "center" }}>
                No matches
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <div
                    key={opt.value}
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                      setSearch("");
                    }}
                    style={{
                      padding: "6px 10px",
                      cursor: "pointer",
                      color: isSelected ? "#60a5fa" : "#e2e8f0",
                      fontSize: 13,
                      background: isSelected ? "#1e293b" : "transparent",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "#1e293b")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? "#1e293b" : "transparent")}
                  >
                    {opt.label}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type Tab = "overview" | "sites" | "locations" | "racks" | "manufacturers" | "roles" | "device-types" | "devices" | "licenses" | "interfaces-ports" | "cables" | "network-switches";

// Network switch designation type
interface NetworkSwitch {
  id: number;
  device_id: string;
  device_name?: string;
  device_role?: string;
  project_id?: string;
  management_ip?: string;
  gateway?: string;
  subnet?: string;
  hostname?: string;
  status?: string;
  vlan_count?: number;
  ports_configured?: number;
  total_ports?: number;
}

type Props = {
  open: boolean;
  onClose: () => void;
  navigateToDeviceId?: number | null;
  onNavigateHandled?: () => void;
  /** When set, filter SoT-DB views to only show this site */
  projectSotdbSiteId?: number | null;
  /** When set, filter SoT-DB views to only show these locations */
  projectSotdbLocationIds?: number[] | null;
};

/**
 * Inline component for config file upload inside the Edit Device modal.
 * Manages its own state to avoid TDZ issues with the parent component.
 */
function DeviceConfigUpload({ deviceId, initialConfigFile, onUploaded }: {
  deviceId: number;
  initialConfigFile: string | null;
  onUploaded: () => void;
}) {
  const [configFile, setConfigFile] = useState<string | null>(initialConfigFile);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const configFilename = configFile ? configFile.split("/").pop() || null : null;

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const result = await uploadDeviceConfig(deviceId, file);
      setConfigFile(result.path);
      onUploaded();
    } catch (err: any) {
      setUploadError(err?.message || "Upload failed");
    } finally {
      setUploading(false);
      // Reset file input so the same file can be re-selected
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDelete = async () => {
    setUploading(true);
    setUploadError(null);
    try {
      await deleteDeviceConfig(deviceId);
      setConfigFile(null);
      onUploaded();
    } catch (err: any) {
      setUploadError(err?.message || "Delete failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{ marginTop: 14 }}>
      <label
        style={{
          display: "block",
          marginBottom: 4,
          color: "#94a3b8",
          fontSize: 12,
          fontWeight: 500,
        }}
      >
        Config File
      </label>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          style={{
            padding: "8px 14px",
            borderRadius: 6,
            border: "1px solid #334155",
            background: "#1e293b",
            color: "#e2e8f0",
            cursor: uploading ? "not-allowed" : "pointer",
            fontSize: 13,
            flexShrink: 0,
          }}
        >
          {uploading ? "Uploading..." : "Choose File"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileSelect}
          style={{ display: "none" }}
          accept=".json,.xml,.yaml,.yml,.toml,.ini,.cfg,.conf,.txt,.preset,.config"
        />
        {configFilename ? (
          <span style={{ color: "#e2e8f0", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
            {configFilename}
          </span>
        ) : (
          <span style={{ color: "#64748b", fontSize: 13 }}>No file uploaded</span>
        )}
        {configFilename && (
          <>
            <a
              href={deviceConfigUrl(deviceId)}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: "4px 10px",
                borderRadius: 4,
                border: "1px solid #334155",
                background: "transparent",
                color: "#3b82f6",
                fontSize: 12,
                textDecoration: "none",
                flexShrink: 0,
              }}
            >
              Download
            </a>
            <button
              type="button"
              onClick={handleDelete}
              disabled={uploading}
              style={{
                padding: "4px 10px",
                borderRadius: 4,
                border: "1px solid #991b1b",
                background: "transparent",
                color: "#ef4444",
                cursor: uploading ? "not-allowed" : "pointer",
                fontSize: 12,
                flexShrink: 0,
              }}
            >
              Remove
            </button>
          </>
        )}
      </div>
      {uploadError && (
        <div style={{ marginTop: 6, color: "#fca5a5", fontSize: 12 }}>{uploadError}</div>
      )}
    </div>
  );
}

export default function SotDbPanel({ open, onClose, navigateToDeviceId, onNavigateHandled, projectSotdbSiteId, projectSotdbLocationIds }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [highlightedDeviceId, setHighlightedDeviceId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data state
  const [stats, setStats] = useState<SotStats | null>(null);
  const [sites, setSites] = useState<SotSite[]>([]);
  const [locations, setLocations] = useState<SotLocation[]>([]);
  const [racks, setRacks] = useState<SotRack[]>([]);
  const [manufacturers, setManufacturers] = useState<SotManufacturer[]>([]);
  const [roles, setRoles] = useState<SotDeviceRole[]>([]);
  const [deviceTypes, setDeviceTypes] = useState<SotDeviceType[]>([]);
  const [devices, setDevices] = useState<SotDevice[]>([]);
  const [licenseCatalog, setLicenseCatalog] = useState<SotLicense[]>([]);
  const [networkSwitches, setNetworkSwitches] = useState<NetworkSwitch[]>([]);
  const [selectedNetworkDeviceId, setSelectedNetworkDeviceId] = useState<string | null>(null);
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);

  // Edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editModalTitle, setEditModalTitle] = useState("");
  const [editModalFields, setEditModalFields] = useState<EditField[]>([]);
  const [editModalValues, setEditModalValues] = useState<Record<string, any>>({});
  const [editModalSubmit, setEditModalSubmit] = useState<((vals: Record<string, any>) => Promise<void>) | null>(null);
  const [editModalExtraContent, setEditModalExtraContent] = useState<React.ReactNode>(null);

  // Device type image crop modal state
  const [imageCropOpen, setImageCropOpen] = useState(false);
  const [imageCropFace, setImageCropFace] = useState<"front" | "rear">("front");
  const [imageCropDeviceType, setImageCropDeviceType] = useState<SotDeviceType | null>(null);
  const [imageUploadingFace, setImageUploadingFace] = useState<string | null>(null);

  // Multi-select state for bulk operations
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const lastSelectedRef = useRef<{ id: number; list: number[] } | null>(null);

  // Role color editing state
  const [editingRoleColor, setEditingRoleColor] = useState<number | null>(null);
  const editRoleColorRef = useRef<HTMLDivElement | null>(null);

  // Device Bay state - dropdown menu and install flow
  const [bayDropdownDeviceId, setBayDropdownDeviceId] = useState<number | null>(null);
  const [installBayDeviceId, setInstallBayDeviceId] = useState<number | null>(null);

  // Cross-site device import state
  const [showImportFromSite, setShowImportFromSite] = useState(false);
  const [importSiteId, setImportSiteId] = useState<number | null>(null);
  const [importSiteDevices, setImportSiteDevices] = useState<SotDevice[]>([]);
  const [importSelectedIds, setImportSelectedIds] = useState<Set<number>>(new Set());
  const [importingDevices, setImportingDevices] = useState(false);
  const [importFilterText, setImportFilterText] = useState("");

  // Interfaces and Ports state
  const [interfaces, setInterfaces] = useState<SotInterfaceType[]>([]);
  const [rearPorts, setRearPorts] = useState<SotRearPortType[]>([]);
  const [frontPorts, setFrontPorts] = useState<SotFrontPortType[]>([]);
  const [cables, setCables] = useState<SotCable[]>([]);
  // All ports (unfiltered) for cable termination resolution
  const [allInterfaces, setAllInterfaces] = useState<SotInterfaceType[]>([]);
  const [allRearPorts, setAllRearPorts] = useState<SotRearPortType[]>([]);
  const [allFrontPorts, setAllFrontPorts] = useState<SotFrontPortType[]>([]);
  const [bulkCableLength, setBulkCableLength] = useState<string>("");
  const [bulkCableLengthUnit, setBulkCableLengthUnit] = useState<string>("m");
  const [selectedDeviceFilter, setSelectedDeviceFilter] = useState<number | null>(null);

  // Rack deletion warning modal state
  const [rackDeleteWarning, setRackDeleteWarning] = useState<{
    rackIds: Set<number>;
    deviceNames: string[];
    deviceCount: number;
    reloadFn: () => Promise<void>;
  } | null>(null);

  // Generic in-app modal state (replaces browser alert/confirm)
  const [appModal, setAppModal] = useState<{
    title: string;
    message: string;
    type: "alert" | "confirm";
    onConfirm?: () => void;
  } | null>(null);

  const showAlert = (title: string, message: string) => {
    setAppModal({ title, message, type: "alert" });
  };

  const showConfirm = (title: string, message: string): Promise<boolean> => {
    return new Promise((resolve) => {
      setAppModal({
        title,
        message,
        type: "confirm",
        onConfirm: () => resolve(true),
      });
      // Store reject for cancel — we do this via a ref so the cancel handler can call it
      appModalRejectRef.current = () => resolve(false);
    });
  };

  const appModalRejectRef = useRef<(() => void) | null>(null);

  const closeAppModal = (confirmed: boolean) => {
    if (confirmed && appModal?.onConfirm) {
      appModal.onConfirm();
    } else if (!confirmed && appModalRejectRef.current) {
      appModalRejectRef.current();
    }
    appModalRejectRef.current = null;
    setAppModal(null);
  };

  // SoT-DB choices (port/cable types) - independent from NetBox
  const [sotChoices, setSotChoices] = useState<SotChoices | null>(null);

  // Filter state
  const [selectedSite, setSelectedSite] = useState<number | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<number | null>(null);
  const [tabFilterText, setTabFilterText] = useState("");

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createFormData, setCreateFormData] = useState<Record<string, any>>({});

  // Role color dropdown state (NetBox color palette)
  const [roleColorChoices, setRoleColorChoices] = useState<string[]>([]);
  const [roleColorDropdownOpen, setRoleColorDropdownOpen] = useState(false);
  const roleColorDropdownRef = useRef<HTMLDivElement | null>(null);

  // Locations filtered by site for rack creation form
  const [formLocations, setFormLocations] = useState<SotLocation[]>([]);

  // Port planning state for device creation
  const [portRows, setPortRows] = useState<PortPlanRow[]>([]);
  const [portSeeds, setPortSeeds] = useState<Record<string, { base: string; qty: number; type: string }>>({});

  // License planning state for device creation (selected catalog license IDs)
  const [selectedLicenseIds, setSelectedLicenseIds] = useState<number[]>([]);

  // NetBox port type choices
  const [portTypeChoices, setPortTypeChoices] = useState<{
    interface_types: { value: string; label: string }[];
    rear_port_types: { value: string; label: string }[];
    front_port_types: { value: string; label: string }[];
    video_port_types?: { value: string; label: string }[];
    audio_port_types?: { value: string; label: string }[];
    sync_port_types?: { value: string; label: string }[];
    communication_port_types?: { value: string; label: string }[];
    ip_port_types?: { value: string; label: string }[];
    fiber_port_types?: { value: string; label: string }[];
    control_port_types?: { value: string; label: string }[];
    power_port_types?: { value: string; label: string }[];
  } | null>(null);

  // Get port type options for a given kind, falling back to defaults if not loaded
  const getPortTypeOptions = (kind: PortKind) => {
    if (kind === "interface") {
      return portTypeChoices?.interface_types?.length ? portTypeChoices.interface_types : FALLBACK_INTERFACE_TYPES;
    }
    if (kind === "rear_port") {
      return portTypeChoices?.rear_port_types?.length ? portTypeChoices.rear_port_types : FALLBACK_REAR_PORT_TYPES;
    }
    if (kind === "front_port") {
      return portTypeChoices?.front_port_types?.length ? portTypeChoices.front_port_types : FALLBACK_FRONT_PORT_TYPES;
    }
    // Signal-kind port types from SoT-DB choices
    const signalKey = `${kind}_port_types` as keyof typeof portTypeChoices;
    if (portTypeChoices && signalKey in portTypeChoices) {
      const arr = (portTypeChoices as any)[signalKey];
      if (arr?.length) return arr as { value: string; label: string }[];
    }
    // Default fallback for signal kinds
    return [{ value: "other", label: "Other" }];
  };

  // Resolve a port/interface type value (e.g., "12gsdi") to its label ("12G-SDI")
  const resolvePortTypeLabel = (val: string | null | undefined): string => {
    if (!val) return "—";
    const allLists = [
      ...(portTypeChoices?.video_port_types || []),
      ...(portTypeChoices?.audio_port_types || []),
      ...(portTypeChoices?.sync_port_types || []),
      ...(portTypeChoices?.communication_port_types || []),
      ...(portTypeChoices?.ip_port_types || []),
      ...(portTypeChoices?.fiber_port_types || []),
      ...(portTypeChoices?.control_port_types || []),
      ...(portTypeChoices?.power_port_types || []),
      ...(portTypeChoices?.interface_types || []),
      ...(portTypeChoices?.rear_port_types || []),
      ...(portTypeChoices?.front_port_types || []),
    ];
    const match = allLists.find((t) => t.value === val);
    return match ? match.label : val;
  };

  const filterInputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px 12px",
    background: "#0f172a",
    border: "1px solid #334155",
    borderRadius: 6,
    color: "#e2e8f0",
    fontSize: 13,
    marginBottom: 12,
  };

  const fl = tabFilterText.toLowerCase();

  // --- Project-scope pre-filtering ---
  // When a project has a scoped site/locations, only show matching data
  const scopedSites = projectSotdbSiteId ? sites.filter((s) => s.id === projectSotdbSiteId) : sites;
  const scopedLocations = projectSotdbSiteId
    ? locations.filter((l) => l.site_id === projectSotdbSiteId && (!projectSotdbLocationIds?.length || projectSotdbLocationIds.includes(l.id)))
    : locations;
  const scopedLocationIds = new Set(scopedLocations.map((l) => l.id));
  const scopedRacks = projectSotdbSiteId
    ? racks.filter((r) => r.site_id === projectSotdbSiteId && (!projectSotdbLocationIds?.length || !r.location_id || scopedLocationIds.has(r.location_id)))
    : racks;
  const scopedDevices = projectSotdbSiteId
    ? devices.filter((d) => d.site_id === projectSotdbSiteId && (!projectSotdbLocationIds?.length || !d.location_id || scopedLocationIds.has(d.location_id!)))
    : devices;
  // Device types are universal — show all regardless of site/location scope
  const scopedDeviceTypes = deviceTypes;

  const filteredSites = fl ? scopedSites.filter((s) => (s.name + " " + s.slug + " " + (s.status || "")).toLowerCase().includes(fl)) : scopedSites;
  const filteredManufacturers = fl ? manufacturers.filter((m) => (m.name + " " + m.slug).toLowerCase().includes(fl)) : manufacturers;
  const filteredRoles = fl ? roles.filter((r) => (r.name + " " + r.slug).toLowerCase().includes(fl)) : roles;
  const defaultRoles = filteredRoles.filter((r) => r.is_default);
  const customRoles = filteredRoles.filter((r) => !r.is_default);
  const filteredDeviceTypes = fl ? scopedDeviceTypes.filter((dt) => (dt.model + " " + (dt.manufacturer?.name || "") + " " + dt.slug).toLowerCase().includes(fl)) : scopedDeviceTypes;
  const filteredDevices = fl ? scopedDevices.filter((d) => (d.name + " " + (d.device_type?.model || "") + " " + (d.device_type?.manufacturer?.name || "") + " " + (d.role?.name || "") + " " + (d.site?.name || "") + " " + (d.location?.name || "") + " " + (d.rack?.name || "")).toLowerCase().includes(fl)) : scopedDevices;
  const filteredCables = fl ? cables.filter((c) => ((c.label || "") + " " + (c.type || "") + " " + c.status + " " + c.termination_a_type + " " + c.termination_b_type).toLowerCase().includes(fl)) : cables;
  const filteredNetworkSwitches = fl ? networkSwitches.filter((sw) => ((sw.device_name || "") + " " + (sw.management_ip || "") + " " + (sw.status || "") + " " + (sw.hostname || "")).toLowerCase().includes(fl)) : networkSwitches;
  const filteredLocations = fl ? scopedLocations.filter((l) => (l.name + " " + l.slug + " " + (l.site?.name || "")).toLowerCase().includes(fl)) : scopedLocations;
  const filteredRacks = fl ? scopedRacks.filter((r) => (r.name + " " + r.slug + " " + (r.site?.name || "") + " " + (r.location?.name || "")).toLowerCase().includes(fl)) : scopedRacks;

  const mkRowId = () =>
    typeof crypto !== "undefined" && (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : Math.random().toString(36).slice(2);

  const seedKey = (kind: PortKind, direction: "IN" | "OUT") => `${kind}-${direction}`;
  const defaultBaseFor = (kind: PortKind) => {
    if (kind === "interface") return "ETH";
    if (kind === "rear_port") return "REAR";
    if (kind === "front_port") return "FRONT";
    if (kind === "video") return "SDI";
    if (kind === "audio") return "AES";
    if (kind === "sync") return "REF";
    if (kind === "communication") return "COM";
    if (kind === "ip") return "ETH";
    if (kind === "fiber") return "FIB";
    if (kind === "control") return "GPI";
    if (kind === "power") return "PWR";
    return (kind as string).toUpperCase().slice(0, 4);
  };
  const getSeed = (kind: PortKind, direction: "IN" | "OUT") =>
    portSeeds[seedKey(kind, direction)] || { base: defaultBaseFor(kind), qty: 1, type: "" };
  const updateSeed = (kind: PortKind, direction: "IN" | "OUT", patch: Partial<{ base: string; qty: number; type: string }>) => {
    const key = seedKey(kind, direction);
    const existing = getSeed(kind, direction);
    setPortSeeds((prev) => ({ ...prev, [key]: { ...existing, ...patch } }));
  };

  // Build a map of existing port names per kind+direction combination
  const existingNamesByKindDir = useMemo(() => {
    const map = new Map<string, Set<string>>();
    (portRows || []).forEach((p) => {
      const key = `${p.kind}-${p.direction}`;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add((p.name || "").trim().toLowerCase());
    });
    return map;
  }, [portRows]);

  const generateNames = (base: string, qty: number, kind: PortKind, direction: "IN" | "OUT") => {
    const trimmed = base.trim();
    const match = trimmed.match(/^(.*?)(\d+)\s*$/);
    const prefix = (match ? (match[1] || "").trim() : trimmed) || trimmed || "PORT";
    const start = match ? parseInt(match[2], 10) : 1;
    const names: string[] = [];
    const count = Math.max(1, qty || 1);
    let nextNumber = Math.max(1, start);
    // Only check for duplicates within the same kind+direction
    const kindDirKey = `${kind}-${direction}`;
    const normalizedExisting = new Set(existingNamesByKindDir.get(kindDirKey) || []);

    while (names.length < count) {
      const candidate = `${prefix} ${nextNumber}`.trim();
      nextNumber += 1;
      const key = candidate.trim().toLowerCase();
      if (normalizedExisting.has(key)) continue;
      names.push(candidate);
      normalizedExisting.add(key);
    }
    return names;
  };

  const addPortRow = (kind: PortKind, direction: "IN" | "OUT") => {
    const seed = getSeed(kind, direction);
    if (!seed.base.trim()) return;
    const names = generateNames(seed.base, seed.qty, kind, direction);
    setPortRows((prev) => [
      ...prev,
      ...names.map((name) => ({
        id: mkRowId(),
        name,
        type: seed.type || "other",
        direction,
        kind,
        positions: kind === "rear_port" ? 1 : undefined,
      })),
    ]);
  };

  const updatePortRow = (id: string, patch: Partial<PortPlanRow>) => {
    setPortRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removePortRow = (id: string) => setPortRows((prev) => prev.filter((row) => row.id !== id));

  // Multi-select helpers (supports Ctrl-click and Shift-click range)
  const toggleSelect = (id: number, ctrlKey: boolean, shiftKey: boolean = false, visibleIds: number[] = []) => {
    // Prevent browser text selection on shift-click
    if (shiftKey) {
      window.getSelection()?.removeAllRanges();
    }
    if (shiftKey && lastSelectedRef.current && visibleIds.length > 0) {
      // Shift-click: select range between last selected and current
      const list = visibleIds;
      const lastIdx = list.indexOf(lastSelectedRef.current.id);
      const curIdx = list.indexOf(id);
      if (lastIdx !== -1 && curIdx !== -1) {
        const start = Math.min(lastIdx, curIdx);
        const end = Math.max(lastIdx, curIdx);
        const rangeIds = list.slice(start, end + 1);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const rid of rangeIds) {
            next.add(rid);
          }
          return next;
        });
        lastSelectedRef.current = { id, list };
        return;
      }
    }

    setSelectedIds((prev) => {
      const next = new Set(ctrlKey ? prev : []);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    lastSelectedRef.current = { id, list: visibleIds };
  };

  const selectAll = (ids: number[]) => setSelectedIds(new Set(ids));
  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async (type: string, ids: Set<number>, reloadFn: () => Promise<void>) => {
    if (ids.size === 0) return;

    // ---- Dependency guard checks ----
    try {
      if (type === "site") {
        // Block if any location, rack, or device references these sites
        const allLocations = await fetchSotLocations();
        const allRacks = await fetchSotRacks();
        const allDevices = await fetchSotDevices();
        const depLocations = allLocations.filter((l) => ids.has(l.site_id));
        const depRacks = allRacks.filter((r) => ids.has(r.site_id));
        const depDevices = allDevices.filter((d) => ids.has(d.site_id));
        if (depLocations.length > 0 || depRacks.length > 0 || depDevices.length > 0) {
          const parts: string[] = [];
          if (depLocations.length) parts.push(`${depLocations.length} location(s)`);
          if (depRacks.length) parts.push(`${depRacks.length} rack(s)`);
          if (depDevices.length) parts.push(`${depDevices.length} device(s)`);
          showAlert("Cannot Delete", `Cannot delete site(s): there are still ${parts.join(", ")} assigned. Delete them first.`);
          return;
        }
      }

      if (type === "location") {
        // Block if any rack or device references these locations
        const allRacks = await fetchSotRacks();
        const allDevices = await fetchSotDevices();
        const depRacks = allRacks.filter((r) => r.location_id != null && ids.has(r.location_id));
        const depDevices = allDevices.filter((d) => d.location_id != null && ids.has(d.location_id));
        if (depRacks.length > 0 || depDevices.length > 0) {
          const parts: string[] = [];
          if (depRacks.length) parts.push(`${depRacks.length} rack(s)`);
          if (depDevices.length) parts.push(`${depDevices.length} device(s)`);
          showAlert("Cannot Delete", `Cannot delete location(s): there are still ${parts.join(", ")} assigned. Delete them first.`);
          return;
        }
      }

      if (type === "rack") {
        // Warning modal if devices are in the selected racks
        const allDevices = await fetchSotDevices();
        const depDevices = allDevices.filter((d) => d.rack_id != null && ids.has(d.rack_id));
        if (depDevices.length > 0) {
          setRackDeleteWarning({
            rackIds: ids,
            deviceNames: depDevices.map((d) => d.name),
            deviceCount: depDevices.length,
            reloadFn,
          });
          return; // The modal will handle the actual deletion
        }
      }

      if (type === "manufacturer") {
        // Block if any device type belongs to these manufacturers
        const allDeviceTypes = await fetchSotDeviceTypes();
        const depTypes = allDeviceTypes.filter((dt) => ids.has(dt.manufacturer_id));
        if (depTypes.length > 0) {
          showAlert("Cannot Delete", `Cannot delete manufacturer(s): there are still ${depTypes.length} device type(s) assigned. Delete them first.`);
          return;
        }
      }

      if (type === "role") {
        // Block if any device uses these roles
        const allDevices = await fetchSotDevices();
        const depDevices = allDevices.filter((d) => ids.has(d.role_id));
        if (depDevices.length > 0) {
          showAlert("Cannot Delete", `Cannot delete role(s): there are still ${depDevices.length} device(s) using this role. Delete them first.`);
          return;
        }
      }

      if (type === "device-type") {
        // Block if any device uses these device types
        const allDevices = await fetchSotDevices();
        const depDevices = allDevices.filter((d) => ids.has(d.device_type_id));
        if (depDevices.length > 0) {
          showAlert("Cannot Delete", `Cannot delete device type(s): there are still ${depDevices.length} device(s) using this type. Delete them first.`);
          return;
        }
      }

      if (type === "device") {
        // Block if any selected device has ports — user must delete ports first
        const allDevices = await fetchSotDevices();
        const selected = allDevices.filter((d) => ids.has(d.id));
        const withPorts = selected.filter((d) => {
          const iCount = d.interfaces?.length ?? 0;
          const rpCount = d.rear_ports?.length ?? 0;
          const fpCount = d.front_ports?.length ?? 0;
          return iCount + rpCount + fpCount > 0;
        });
        if (withPorts.length > 0) {
          const names = withPorts.map((d) => d.name).join(", ");
          showAlert("Cannot Delete", `Cannot delete device(s): ${names} still have ports. Delete the ports first (cables will be removed automatically).`);
          return;
        }
      }
    } catch (e: any) {
      setError(`Dependency check failed: ${e.message}`);
      return;
    }

    // ---- Confirmed delete (non-rack entities pass guards above) ----
    if (!(await showConfirm("Delete Selected", `Delete ${ids.size} selected ${type}(s)? This action cannot be undone.`))) return;
    setLoading(true);
    try {
      // For device deletions, collect the SoT DB IDs so canvas can find and remove matching devices
      const deletedSotDbIds: number[] = type === "device" ? [...ids] : [];

      for (const id of ids) {
        switch (type) {
          case "site": await deleteSotSite(id); break;
          case "location": await deleteSotLocation(id); break;
          case "rack": await deleteSotRack(id); break;
          case "manufacturer": await deleteSotManufacturer(id); break;
          case "role": await deleteSotRole(id); break;
          case "device-type": await deleteSotDeviceType(id); break;
          case "device": await deleteSotDevice(id); break;
          case "interface": await deleteSotInterface(id); break;
          case "rear-port": await deleteSotRearPort(id); break;
          case "front-port": await deleteSotFrontPort(id); break;
          case "cable": await deleteSotCable(id); break;
          case "license": await deleteSotLicense(id); break;
        }
      }

      // Notify canvas to remove deleted devices visually
      if (type === "device" && deletedSotDbIds.length > 0) {
        window.dispatchEvent(
          new CustomEvent("sotdb-devices-deleted", {
            detail: { sotDbDeviceIds: deletedSotDbIds },
          })
        );
      }

      // Notify canvas to remove deleted cables visually
      if (type === "cable") {
        const deletedCables = cables.filter((c) => ids.has(c.id));
        if (deletedCables.length > 0) {
          window.dispatchEvent(
            new CustomEvent("sotdb-cables-deleted", {
              detail: { cables: deletedCables },
            })
          );
        }
      }

      // Notify canvas to remove deleted ports visually
      if (type === "interface" || type === "rear-port" || type === "front-port") {
        const deletedPortInfos: { id: number; name: string; device_id: number; portType: string }[] = [];
        if (type === "interface") {
          for (const iface of interfaces) {
            if (ids.has(iface.id)) deletedPortInfos.push({ id: iface.id, name: iface.name, device_id: iface.device_id, portType: "interface" });
          }
        } else if (type === "rear-port") {
          for (const rp of rearPorts) {
            if (ids.has(rp.id)) deletedPortInfos.push({ id: rp.id, name: rp.name, device_id: rp.device_id, portType: "rear_port" });
          }
        } else {
          for (const fp of frontPorts) {
            if (ids.has(fp.id)) deletedPortInfos.push({ id: fp.id, name: fp.name, device_id: fp.device_id, portType: "front_port" });
          }
        }
        if (deletedPortInfos.length > 0) {
          window.dispatchEvent(
            new CustomEvent("sotdb-ports-deleted", {
              detail: { ports: deletedPortInfos },
            })
          );
        }
      }

      clearSelection();
      await reloadFn();
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  /** Bulk-delete selected interfaces & ports (mixed types share one selectedIds set) */
  const handleBulkDeleteInterfacesAndPorts = async () => {
    if (selectedIds.size === 0) return;
    const ifaceIds = new Set(interfaces.filter((i) => selectedIds.has(i.id)).map((i) => i.id));
    const rpIds = new Set(rearPorts.filter((r) => selectedIds.has(r.id)).map((r) => r.id));
    const fpIds = new Set(frontPorts.filter((f) => selectedIds.has(f.id)).map((f) => f.id));
    const total = ifaceIds.size + rpIds.size + fpIds.size;
    if (total === 0) return;
    const ok = await showConfirm("Delete Selected", `Delete ${total} selected interface(s) / port(s)? This action cannot be undone.`);
    if (!ok) return;
    setLoading(true);
    try {
      // Collect port info before deletion for canvas sync
      const deletedPortInfos: { id: number; name: string; device_id: number; portType: string }[] = [];
      for (const iface of interfaces) {
        if (ifaceIds.has(iface.id)) deletedPortInfos.push({ id: iface.id, name: iface.name, device_id: iface.device_id, portType: "interface" });
      }
      for (const rp of rearPorts) {
        if (rpIds.has(rp.id)) deletedPortInfos.push({ id: rp.id, name: rp.name, device_id: rp.device_id, portType: "rear_port" });
      }
      for (const fp of frontPorts) {
        if (fpIds.has(fp.id)) deletedPortInfos.push({ id: fp.id, name: fp.name, device_id: fp.device_id, portType: "front_port" });
      }

      for (const id of ifaceIds) await deleteSotInterface(id);
      for (const id of rpIds) await deleteSotRearPort(id);
      for (const id of fpIds) await deleteSotFrontPort(id);

      // Notify canvas to remove deleted ports
      if (deletedPortInfos.length > 0) {
        window.dispatchEvent(
          new CustomEvent("sotdb-ports-deleted", {
            detail: { ports: deletedPortInfos },
          })
        );
      }

      clearSelection();
      await loadInterfaces();
      await loadRearPorts();
      await loadFrontPorts();
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  /** Bulk-clear all port/interface templates from selected device types */
  const handleClearTemplates = async () => {
    if (selectedIds.size === 0) return;
    const selectedDts = deviceTypes.filter((dt) => selectedIds.has(dt.id));
    const withTemplates = selectedDts.filter((dt) => {
      const count = (dt.interface_templates?.length || 0) + (dt.rear_port_templates?.length || 0) + (dt.front_port_templates?.length || 0);
      return count > 0;
    });
    if (withTemplates.length === 0) {
      showAlert("No Templates", "Selected device type(s) have no port/interface templates to remove.");
      return;
    }
    const ok = await showConfirm("Clear Templates", `Remove all port/interface templates from ${withTemplates.length} device type(s)? This action cannot be undone.`);
    if (!ok) return;
    setLoading(true);
    try {
      for (const dt of withTemplates) {
        await clearSotDeviceTypeTemplates(dt.id);
      }
      clearSelection();
      await loadDeviceTypes();
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  /** Handle confirmed rack deletion after user acknowledged the device warning */
  const handleConfirmRackDelete = async () => {
    if (!rackDeleteWarning) return;
    const { rackIds, reloadFn } = rackDeleteWarning;
    setRackDeleteWarning(null);
    setLoading(true);
    try {
      // Unassign all devices from these racks first (set rack to none)
      const allDevices = await fetchSotDevices();
      const devicesInRacks = allDevices.filter(
        (d) => d.rack_id != null && rackIds.has(d.rack_id)
      );
      for (const dev of devicesInRacks) {
        await updateSotDevice(dev.id, { rack_id: null, position: null, face: null });
      }
      // Now delete the racks
      for (const id of rackIds) {
        await deleteSotRack(id);
      }
      clearSelection();
      await reloadFn();
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // ---- Edit modal helpers ----
  const STATUS_OPTIONS = [
    { label: "Active", value: "active" },
    { label: "Planned", value: "planned" },
    { label: "Staging", value: "staging" },
    { label: "Staged", value: "staged" },
    { label: "Retired", value: "retired" },
    { label: "Decommissioning", value: "decommissioning" },
    { label: "Offline", value: "offline" },
  ];

  const openEditModal = (
    title: string,
    fields: EditField[],
    values: Record<string, any>,
    submitFn: (vals: Record<string, any>) => Promise<void>,
    extraContent?: React.ReactNode,
  ) => {
    setEditModalTitle(title);
    setEditModalFields(fields);
    setEditModalValues(values);
    // Wrap in a closure that React setState can store
    setEditModalSubmit(() => submitFn);
    setEditModalExtraContent(extraContent || null);
    setEditModalOpen(true);
  };

  const closeEditModal = () => {
    setEditModalOpen(false);
    setEditModalSubmit(null);
    setEditModalExtraContent(null);
  };

  const handleEditSite = (site: SotSite) => {
    openEditModal("Edit Site", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "physical_address", label: "Physical Address", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
    ], site, async (vals) => {
      await updateSotSite(site.id, vals);
      await loadSites();
    });
  };

  const handleEditLocation = (loc: SotLocation) => {
    openEditModal("Edit Location", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "description", label: "Description", type: "textarea" },
    ], loc, async (vals) => {
      await updateSotLocation(loc.id, vals);
      await loadLocations();
    });
  };

  const handleEditRack = (rack: SotRack) => {
    openEditModal("Edit Rack", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "u_height", label: "Height (U)", type: "number" },
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "description", label: "Description", type: "textarea" },
    ], rack, async (vals) => {
      await updateSotRack(rack.id, vals);
      await loadRacks();
    });
  };

  const handleEditManufacturer = (mfr: SotManufacturer) => {
    openEditModal("Edit Manufacturer", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
    ], mfr, async (vals) => {
      await updateSotManufacturer(mfr.id, vals);
      await loadManufacturers();
    });
  };

  const handleEditRole = (role: SotDeviceRole) => {
    openEditModal("Edit Device Role", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "color", label: "Color", type: "color" },
      { key: "description", label: "Description", type: "textarea" },
    ], role, async (vals) => {
      await updateSotRole(role.id, vals);
      await loadRoles();
    });
  };

  const handleEditDeviceType = (dt: SotDeviceType) => {
    const mfrOpts = manufacturers.map((m) => ({ label: m.name, value: m.id }));
    openEditModal("Edit Device Type", [
      { key: "manufacturer_id", label: "Manufacturer", type: "select", options: mfrOpts, required: true },
      { key: "model", label: "Model", type: "text", required: true },
      { key: "slug", label: "Slug", type: "text" },
      { key: "part_number", label: "Part Number", type: "text" },
      { key: "u_height", label: "Height (U)", type: "number" },
      { key: "is_full_depth", label: "Full Depth", type: "boolean" },
      { key: "subdevice_role", label: "Subdevice Role", type: "select", options: [
        { label: "None", value: "" },
        { label: "Parent", value: "parent" },
        { label: "Child", value: "child" },
      ]},
      { key: "physical_width", label: "Physical Width (mm)", type: "number" },
      { key: "physical_height", label: "Physical Height (mm)", type: "number" },
      { key: "weight", label: "Weight (kg)", type: "number" },
      { key: "canvas_width", label: "Canvas Width (default)", type: "number" },
      { key: "canvas_height", label: "Canvas Height (default)", type: "number" },
      { key: "description", label: "Description", type: "textarea" },
    ], dt, async (vals) => {
      await updateSotDeviceType(dt.id, vals);
      await loadDeviceTypes();
    },
    <>
      {/* Device Type Images Section */}
      <DeviceTypeImageSection
        deviceType={dt}
        onOpenCropModal={(face) => {
          setImageCropDeviceType(dt);
          setImageCropFace(face);
          setImageCropOpen(true);
        }}
        onDeleteImage={async (face) => {
          await deleteDeviceTypeImage(dt.id, face);
          await loadDeviceTypes();
        }}
        uploadingFace={imageUploadingFace}
      />
      <DeviceTypeTemplateSection
        deviceTypeId={dt.id}
        interfaceTemplates={(dt.interface_templates || []) as TemplateItem[]}
        rearPortTemplates={(dt.rear_port_templates || []) as TemplateItem[]}
        frontPortTemplates={(dt.front_port_templates || []) as TemplateItem[]}
        onTemplatesChanged={() => loadDeviceTypes()}
        onAlert={showAlert}
      />
    </>);
  };

  const handleEditDevice = (dev: SotDevice) => {
    const siteOpts = scopedSites.map((s) => ({ label: s.name, value: s.id }));
    // Show default roles first, then custom roles - user can switch from custom to default
    const defaultRoleOpts = roles.filter((r) => r.is_default).map((r) => ({ label: `${r.name}`, value: r.id }));
    const customRoleOpts = roles.filter((r) => !r.is_default).map((r) => ({ label: `${r.name} (custom)`, value: r.id }));
    const roleOpts = [...defaultRoleOpts, ...customRoleOpts];
    const rackOpts = scopedRacks.map((r) => ({ label: r.name, value: r.id }));
    const dtOpts = deviceTypes.map((dt) => ({
      label: `${dt.manufacturer?.name || ""} ${dt.model}`.trim(),
      value: dt.id,
    }));
    const locationOpts = scopedLocations
      .filter((l) => l.site_id === dev.site_id)
      .map((l) => ({ label: l.name, value: l.id }));
    openEditModal("Edit Device", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS },
      { key: "device_type_id", label: "Device Type", type: "select", options: dtOpts },
      { key: "site_id", label: "Site", type: "select", options: siteOpts },
      { key: "location_id", label: "Location", type: "select", options: [{ label: "(none)", value: "" }, ...locationOpts] },
      { key: "role_id", label: "Role", type: "select", options: roleOpts },
      { key: "rack_id", label: "Rack", type: "select", options: [{ label: "(none)", value: "" }, ...rackOpts] },
      { key: "position", label: "Position (U)", type: "number" },
      { key: "face", label: "Face", type: "select", options: [
        { label: "(none)", value: "" },
        { label: "Front", value: "front" },
        { label: "Rear", value: "rear" },
      ]},
      { key: "serial", label: "Serial", type: "text" },
      { key: "asset_tag", label: "Asset Tag", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
    ], dev, async (vals) => {
      const updated = await updateSotDevice(dev.id, vals);
      await loadDevices();
      // Notify canvases that a SoT-DB device was updated so they can refresh
      window.dispatchEvent(new CustomEvent("sotdb-device-updated", { detail: { deviceId: dev.id, device: updated } }));
    },
    <DeviceConfigUpload
      deviceId={dev.id}
      initialConfigFile={dev.config_file || null}
      onUploaded={() => loadDevices()}
    />);
  };

  const handleEditInterface = (iface: SotInterfaceType) => {
    const ifaceTypeOptions = getPortTypeOptions("interface").map((t) => ({ label: t.label, value: t.value }));
    openEditModal("Edit Interface", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "direction", label: "Direction", type: "select", options: [{ label: "IN", value: "IN" }, { label: "OUT", value: "OUT" }, { label: "BIDI", value: "BIDI" }] },
      { key: "type", label: "Type", type: "select", options: ifaceTypeOptions },
      { key: "enabled", label: "Enabled", type: "boolean" },
      { key: "description", label: "Description", type: "textarea" },
    ], iface, async (vals) => {
      await updateSotInterface(iface.id, vals);
      await loadInterfaces();
    });
  };

  const handleEditRearPort = (rp: SotRearPortType) => {
    const rpTypeOptions = getPortTypeOptions("rear_port").map((t) => ({ label: t.label, value: t.value }));
    openEditModal("Edit Rear Port", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "direction", label: "Direction", type: "select", options: [{ label: "IN", value: "IN" }, { label: "OUT", value: "OUT" }, { label: "BIDI", value: "BIDI" }] },
      { key: "type", label: "Type", type: "select", options: rpTypeOptions },
      { key: "positions", label: "Positions", type: "number" },
      { key: "description", label: "Description", type: "textarea" },
    ], rp, async (vals) => {
      await updateSotRearPort(rp.id, vals);
      await loadRearPorts();
    });
  };

  const handleEditFrontPort = (fp: SotFrontPortType) => {
    const fpTypeOptions = getPortTypeOptions("front_port").map((t) => ({ label: t.label, value: t.value }));
    openEditModal("Edit Front Port", [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "direction", label: "Direction", type: "select", options: [{ label: "IN", value: "IN" }, { label: "OUT", value: "OUT" }, { label: "BIDI", value: "BIDI" }] },
      { key: "type", label: "Type", type: "select", options: fpTypeOptions },
      { key: "description", label: "Description", type: "textarea" },
    ], fp, async (vals) => {
      await updateSotFrontPort(fp.id, vals);
      await loadFrontPorts();
    });
  };

  const handleEditCable = (cable: SotCable) => {
    openEditModal("Edit Cable", [
      { key: "label", label: "Label", type: "text" },
      { key: "type", label: "Type", type: "select", options: [
        ...(sotChoices?.cable_types || []).map((t) => ({ label: t.label, value: t.value })),
        // Include port types not already in cable_types
        ...(() => {
          const cableVals = new Set((sotChoices?.cable_types || []).map((t) => t.value));
          return [
            ...(portTypeChoices?.video_port_types || []),
            ...(portTypeChoices?.audio_port_types || []),
            ...(portTypeChoices?.sync_port_types || []),
            ...(portTypeChoices?.communication_port_types || []),
            ...(portTypeChoices?.ip_port_types || []),
            ...(portTypeChoices?.fiber_port_types || []),
            ...(portTypeChoices?.control_port_types || []),
            ...(portTypeChoices?.power_port_types || []),
          ].filter((t) => !cableVals.has(t.value)).map((t) => ({ label: t.label, value: t.value }));
        })(),
      ]},
      { key: "status", label: "Status", type: "select", options: [
        { label: "Connected", value: "connected" },
        { label: "Planned", value: "planned" },
        { label: "Decommissioning", value: "decommissioning" },
      ]},
      { key: "color", label: "Color", type: "text" },
      { key: "length", label: "Length", type: "number" },
      { key: "length_unit", label: "Length Unit", type: "select", options: [
        { label: "Meters", value: "m" },
        { label: "Centimeters", value: "cm" },
        { label: "Feet", value: "ft" },
        { label: "Inches", value: "in" },
      ]},
      { key: "description", label: "Description", type: "textarea" },
    ], cable, async (vals) => {
      await updateSotCable(cable.id, vals);
      await loadCables();
    });
  };

  // Handle role color update
  const handleRoleColorChange = async (roleId: number, newColor: string) => {
    try {
      await updateSotRole(roleId, { color: newColor });
      setRoles((prev) =>
        prev.map((r) => (r.id === roleId ? { ...r, color: newColor } : r)),
      );
      setEditingRoleColor(null);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const loadStats = useCallback(async () => {
    try {
      const data = await fetchSotDbStats();
      setStats(data);
    } catch (e: any) {
      console.error("Failed to load SoT-DB stats:", e);
    }
  }, []);

  const loadSites = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotSites();
      setSites(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLocations = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotLocations(selectedSite ? { site_id: selectedSite } : undefined);
      setLocations(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSite]);

  const loadRacks = useCallback(async () => {
    setLoading(true);
    try {
      const params: { site_id?: number; location_id?: number } = {};
      if (selectedSite) params.site_id = selectedSite;
      if (selectedLocation) params.location_id = selectedLocation;
      const data = await fetchSotRacks(Object.keys(params).length ? params : undefined);
      setRacks(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSite, selectedLocation]);

  const loadManufacturers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotManufacturers();
      setManufacturers(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotRoles();
      setRoles(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeviceTypes = useCallback(async (opts?: { force?: boolean }) => {
    setLoading(true);
    try {
      const data = await fetchSotDeviceTypes(opts?.force ? { force: true } : undefined);
      setDeviceTypes(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    try {
      const params: { site_id?: number; rack_id?: number; location_id?: number } = {};
      if (selectedSite) params.site_id = selectedSite;
      if (selectedLocation) params.location_id = selectedLocation;
      const data = await fetchSotDevices(Object.keys(params).length ? params : undefined);
      setDevices(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSite, selectedLocation]);

  const loadLicenseCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotLicenses();
      setLicenseCatalog(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNetworkSwitches = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/sotdb/network-switches");
      if (response.ok) {
        const data = await response.json();
        setNetworkSwitches(data.switches || []);
        setError(null);
      } else {
        // API not yet available, use empty list
        setNetworkSwitches([]);
      }
    } catch (e: any) {
      // API not yet available, use empty list
      setNetworkSwitches([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadInterfaces = useCallback(async () => {
    setLoading(true);
    try {
      const params = selectedDeviceFilter ? { device_id: selectedDeviceFilter } : undefined;
      const data = await fetchSotInterfaces(params);
      setInterfaces(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedDeviceFilter]);

  const loadRearPorts = useCallback(async () => {
    setLoading(true);
    try {
      const params = selectedDeviceFilter ? { device_id: selectedDeviceFilter } : undefined;
      const data = await fetchSotRearPorts(params);
      setRearPorts(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedDeviceFilter]);

  const loadFrontPorts = useCallback(async () => {
    setLoading(true);
    try {
      const params = selectedDeviceFilter ? { device_id: selectedDeviceFilter } : undefined;
      const data = await fetchSotFrontPorts(params);
      setFrontPorts(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedDeviceFilter]);

  const loadCables = useCallback(async () => {
    setLoading(true);
    try {
      const pid = getSessionProjectId() || undefined;
      // Use allSettled so one failing endpoint doesn't block the rest
      const [cablesRes, ifacesRes, rearRes, frontRes] = await Promise.allSettled([
        fetchSotCables(pid ? { project_id: pid } : undefined),
        fetchSotInterfaces(),
        fetchSotRearPorts(),
        fetchSotFrontPorts(),
      ]);
      if (cablesRes.status === "fulfilled") setCables(cablesRes.value);
      if (ifacesRes.status === "fulfilled") setAllInterfaces(ifacesRes.value);
      if (rearRes.status === "fulfilled") setAllRearPorts(rearRes.value);
      if (frontRes.status === "fulfilled") setAllFrontPorts(frontRes.value);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleDesignateSwitch = useCallback(async () => {
    if (!selectedNetworkDeviceId) return;

    setLoading(true);
    try {
      const response = await fetch("/api/sotdb/network-switches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedNetworkDeviceId,
          projectId: "default", // TODO: Get from context
        }),
      });

      if (response.ok) {
        setShowCreateForm(false);
        setSelectedNetworkDeviceId(null);
        await loadNetworkSwitches();
      } else {
        const errData = await response.json();
        setError(errData.detail || "Failed to designate switch");
      }
    } catch (e: any) {
      setError(e.message || "Failed to designate switch");
    } finally {
      setLoading(false);
    }
  }, [selectedNetworkDeviceId, loadNetworkSwitches]);

  const removeNetworkSwitch = useCallback(async (deviceId: string) => {
    if (!(await showConfirm("Remove Switch", "Remove network switch designation?"))) return;

    try {
      const response = await fetch(`/api/sotdb/network-switches/${deviceId}`, {
        method: "DELETE",
      });

      if (response.ok) {
        await loadNetworkSwitches();
      } else {
        const errData = await response.json();
        setError(errData.detail || "Failed to remove switch designation");
      }
    } catch (e: any) {
      setError(e.message || "Failed to remove switch designation");
    }
  }, [loadNetworkSwitches]);

  const openNetworkConfigurator = useCallback((deviceId: string) => {
    // Dispatch event to open Network Configurator Tool with this device selected
    window.dispatchEvent(
      new CustomEvent("open-network-configurator", {
        detail: { deviceId },
      })
    );
  }, []);

  // Listen for external SoT-DB device updates (e.g., rack position synced from Master Canvas)
  useEffect(() => {
    const handler = () => {
      if (open && activeTab === "devices") {
        loadDevices();
      }
    };
    window.addEventListener("sotdb-device-updated", handler);
    return () => window.removeEventListener("sotdb-device-updated", handler);
  }, [open, activeTab, loadDevices]);

  // Load data when tab changes
  useEffect(() => {
    if (!open) return;

    switch (activeTab) {
      case "overview":
        loadStats();
        break;
      case "sites":
        loadSites();
        break;
      case "locations":
        loadSites().then(loadLocations);
        break;
      case "racks":
        loadSites().then(loadRacks);
        break;
      case "manufacturers":
        loadManufacturers();
        break;
      case "roles":
        loadRoles();
        break;
      case "device-types":
        loadManufacturers().then(() => loadDeviceTypes());
        // Also load devices so scoped device type filtering works correctly
        if (projectSotdbSiteId) loadDevices();
        break;
      case "devices":
        loadSites();
        loadRoles();
        loadDeviceTypes({ force: true });
        loadRacks();
        loadDevices();
        loadLicenseCatalog();
        break;
      case "licenses":
        loadLicenseCatalog();
        break;
      case "interfaces-ports":
        loadDevices();
        loadInterfaces();
        loadRearPorts();
        loadFrontPorts();
        break;
      case "cables":
        loadDevices();
        loadInterfaces();
        loadRearPorts();
        loadFrontPorts();
        loadCables();
        break;
      case "network-switches":
        loadNetworkSwitches();
        loadDevices(); // Load devices for designation form
        break;
    }
  }, [activeTab, open]);

  // Navigate to a specific device when navigateToDeviceId is set
  useEffect(() => {
    if (!open || navigateToDeviceId == null) return;
    setActiveTab("devices");
    setTabFilterText("");
    setHighlightedDeviceId(navigateToDeviceId);
    onNavigateHandled?.();
  }, [open, navigateToDeviceId]);

  // Scroll to highlighted device once devices are loaded
  useEffect(() => {
    if (highlightedDeviceId == null || activeTab !== "devices" || devices.length === 0) return;
    // Use a short delay to allow the DOM to render
    const timer = setTimeout(() => {
      const row = document.querySelector(`[data-sotdb-device-id="${highlightedDeviceId}"]`);
      if (row) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [highlightedDeviceId, devices, activeTab]);

  // Reload when filters change
  useEffect(() => {
    if (activeTab === "locations") loadLocations();
    if (activeTab === "racks") loadRacks();
    if (activeTab === "devices") { loadRacks(); loadDevices(); }
  }, [selectedSite, selectedLocation]);

  // Reload interfaces/ports when device filter changes
  useEffect(() => {
    if (activeTab === "interfaces-ports") {
      loadInterfaces();
      loadRearPorts();
      loadFrontPorts();
    }
  }, [selectedDeviceFilter]);

  // Auto-fill site_id when project has a scoped site and create form opens
  useEffect(() => {
    if (showCreateForm && projectSotdbSiteId && !createFormData.site_id) {
      setCreateFormData((prev: any) => ({ ...prev, site_id: projectSotdbSiteId }));
    }
  }, [showCreateForm, projectSotdbSiteId, createFormData.site_id]);

  // Auto-select the project site in the filter dropdown
  useEffect(() => {
    if (projectSotdbSiteId && selectedSite === null) {
      setSelectedSite(projectSotdbSiteId);
    }
  }, [projectSotdbSiteId]);

  // Load locations for rack creation form when site_id changes
  useEffect(() => {
    if (activeTab === "racks" && showCreateForm && createFormData.site_id) {
      fetchSotLocations({ site_id: createFormData.site_id })
        .then(setFormLocations)
        .catch(() => setFormLocations([]));
    } else {
      setFormLocations([]);
    }
  }, [activeTab, showCreateForm, createFormData.site_id]);

  // Fetch color choices for role creation (from SoT-DB, independent of NetBox)
  useEffect(() => {
    if (activeTab === "roles" && showCreateForm && roleColorChoices.length === 0) {
      fetchSotChoices()
        .then((choices: any) => {
          const colors = choices.role_colors || [];
          setRoleColorChoices(colors);
          if (!createFormData.color && colors.length) {
            setCreateFormData((prev: any) => ({ ...prev, color: colors[0] }));
          }
        })
        .catch((err: any) => {
          console.warn("Failed to load role colors from SoT-DB, trying NetBox fallback", err);
          // Fallback to NetBox if SoT-DB doesn't have colors
          fetchNetboxRoleColors()
            .then((colors) => {
              setRoleColorChoices(colors || []);
              if (!createFormData.color && colors?.length) {
                setCreateFormData((prev: any) => ({ ...prev, color: colors[0] }));
              }
            })
            .catch(() => {
              // Use hardcoded defaults
              const defaults = ["9e9e9e", "607d8b", "795548", "f44336", "e91e63", "9c27b0", "673ab7", "3f51b5", "2196f3", "03a9f4"];
              setRoleColorChoices(defaults);
            });
        });
    }
  }, [activeTab, showCreateForm, roleColorChoices.length, createFormData.color]);

  // Fetch port type choices from SoT-DB (independent of NetBox)
  useEffect(() => {
    if ((activeTab === "devices" || activeTab === "interfaces-ports" || activeTab === "cables") && !sotChoices) {
      fetchSotChoices()
        .then((choices) => {
          setSotChoices(choices);
          // Also populate portTypeChoices for backward compatibility
          setPortTypeChoices({
            interface_types: choices.interface_types,
            rear_port_types: choices.rear_port_types,
            front_port_types: choices.front_port_types,
            video_port_types: choices.video_port_types,
            audio_port_types: choices.audio_port_types,
            sync_port_types: choices.sync_port_types,
            communication_port_types: choices.communication_port_types,
            ip_port_types: choices.ip_port_types,
            fiber_port_types: choices.fiber_port_types,
            control_port_types: choices.control_port_types,
            power_port_types: choices.power_port_types,
          });
        })
        .catch((err) => {
          console.warn("Failed to load SoT choices, using fallbacks", err);
          setPortTypeChoices({
            interface_types: FALLBACK_INTERFACE_TYPES,
            rear_port_types: FALLBACK_REAR_PORT_TYPES,
            front_port_types: FALLBACK_FRONT_PORT_TYPES,
          });
        });
    }
  }, [activeTab, sotChoices]);

  // Close role color dropdown when clicking outside
  useEffect(() => {
    if (!roleColorDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (!roleColorDropdownRef.current) return;
      if (!roleColorDropdownRef.current.contains(e.target as Node)) {
        setRoleColorDropdownOpen(false);
      }
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [roleColorDropdownOpen]);

  // Close role color edit dropdown when clicking outside
  useEffect(() => {
    if (editingRoleColor === null) return;
    const handler = (e: MouseEvent) => {
      if (!editRoleColorRef.current) return;
      if (!editRoleColorRef.current.contains(e.target as Node)) {
        setEditingRoleColor(null);
      }
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [editingRoleColor]);

  // Load color choices when opening role color editor
  useEffect(() => {
    if (editingRoleColor !== null && roleColorChoices.length === 0) {
      fetchSotChoices()
        .then((choices: any) => {
          const colors = choices.role_colors || [];
          setRoleColorChoices(colors.length ? colors : ["9e9e9e", "607d8b", "795548", "f44336", "e91e63", "9c27b0", "673ab7", "3f51b5", "2196f3", "03a9f4", "00bcd4", "009688", "4caf50", "8bc34a", "cddc39", "ffeb3b", "ffc107", "ff9800", "ff5722"]);
        })
        .catch(() => {
          setRoleColorChoices(["9e9e9e", "607d8b", "795548", "f44336", "e91e63", "9c27b0", "673ab7", "3f51b5", "2196f3", "03a9f4", "00bcd4", "009688", "4caf50", "8bc34a", "cddc39", "ffeb3b", "ffc107", "ff9800", "ff5722"]);
        });
    }
  }, [editingRoleColor]);

  const handleCreate = async () => {
    setLoading(true);
    try {
      switch (activeTab) {
        case "sites":
          await createSotSite(createFormData as { name: string });
          await loadSites();
          break;
        case "locations":
          await createSotLocation(createFormData as { name: string; site_id: number });
          await loadLocations();
          break;
        case "racks":
          await createSotRack(createFormData as { name: string; site_id: number; location_id?: number });
          await loadRacks();
          break;
        case "manufacturers":
          await createSotManufacturer(createFormData as { name: string });
          await loadManufacturers();
          break;
        case "roles":
          await createSotRole(createFormData as { name: string });
          await loadRoles();
          break;
        case "licenses":
          await createSotLicense(createFormData as { license_name: string; product_code?: string; model?: string });
          await loadLicenseCatalog();
          break;
        case "device-types": {
          const dt = await createSotDeviceType(createFormData as { model: string; manufacturer_id: number });
          // Create port templates from portRows using Leonardo signal kinds
          for (const port of portRows) {
            if (!port.name.trim()) continue;
            const dirSuffix = port.direction === "OUT" ? " Out" : " In";
            const templateName = `${port.name}${dirSuffix}`;
            const dirDesc = port.direction ? `dir=${port.direction}` : "dir=IN";
            const signalKind = SIGNAL_PORT_KINDS.includes(port.kind as any) ? port.kind : "video";
            await createSotInterfaceTemplate({
              device_type_id: dt.id,
              name: templateName,
              type: port.type || "other",
              description: dirDesc,
              kind: signalKind,
            });
          }
          setPortRows([]);
          setPortSeeds({});
          await loadDeviceTypes({ force: true });
          break;
        }
        case "devices": {
          const device = await createSotDevice(createFormData as { name: string; device_type_id: number; role_id: number; site_id: number; location_id?: number });
          // Create ports for the device using Leonardo signal kinds
          // Append direction suffix to port name (e.g., "SDI 1 In", "SDI 1 Out") to satisfy
          // the database unique constraint (device_id, name) while allowing same base names
          // for IN and OUT ports. The portDirectionFromText() function will infer direction from the name.
          for (const port of portRows) {
            if (!port.name.trim()) continue;
            const dirSuffix = port.direction === "OUT" ? " Out" : " In";
            const portName = `${port.name}${dirSuffix}`;
            const dirDesc = port.direction ? `dir=${port.direction}` : "dir=IN";
            const signalKind = SIGNAL_PORT_KINDS.includes(port.kind as any) ? port.kind : "video";
            await createSotInterface({
              device_id: device.id,
              name: portName,
              type: port.type || "other",
              description: dirDesc,
              kind: signalKind,
            });
          }
          // Create licenses for the device from catalog selections
          for (const licId of selectedLicenseIds) {
            const catLic = licenseCatalog.find((l) => l.id === licId);
            if (!catLic) continue;
            await createSotDeviceLicense({
              device_id: device.id,
              license_name: catLic.license_name,
              product_code: catLic.product_code || undefined,
              model: catLic.model || undefined,
            });
          }
          setPortRows([]);
          setPortSeeds({});
          setSelectedLicenseIds([]);
          await loadDevices();
          break;
        }
        case "interfaces-ports": {
          const kind = createFormData._portKind || "video";
          if (SIGNAL_PORT_KINDS.includes(kind as any)) {
            // Signal kinds are stored as interfaces with a `kind` column
            const signalKind = kind;
            await createSotInterface({
              device_id: createFormData.device_id,
              name: createFormData.name,
              type: createFormData.type || "other",
              direction: createFormData.direction,
              description: createFormData.description,
              kind: signalKind,
            });
            await loadInterfaces();
          } else if (kind === "rear_port") {
            await createSotRearPort({
              device_id: createFormData.device_id,
              name: createFormData.name,
              type: createFormData.type || "other",
              positions: createFormData.positions || 1,
              direction: createFormData.direction,
              description: createFormData.description,
            });
            await loadRearPorts();
          } else if (kind === "front_port") {
            await createSotFrontPort({
              device_id: createFormData.device_id,
              name: createFormData.name,
              type: createFormData.type || "other",
              direction: createFormData.direction,
              description: createFormData.description,
            });
            await loadFrontPorts();
          }
          break;
        }
        case "cables":
          await createSotCable({
            termination_a_type: createFormData.termination_a_type,
            termination_a_id: createFormData.termination_a_id,
            termination_b_type: createFormData.termination_b_type,
            termination_b_id: createFormData.termination_b_id,
            label: createFormData.label,
            type: createFormData.type,
            status: createFormData.status || "connected",
            color: createFormData.color,
            length: createFormData.length ? parseFloat(createFormData.length) : undefined,
            length_unit: createFormData.length_unit,
            description: createFormData.description,
          });
          await loadCables();
          break;
      }
      setShowCreateForm(false);
      setCreateFormData({});
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // --- Cross-site import helpers ---
  const loadImportSiteDevices = useCallback(async (siteId: number) => {
    try {
      const data = await fetchSotDevices({ site_id: siteId });
      setImportSiteDevices(data);
    } catch (e: any) {
      setImportSiteDevices([]);
      showAlert("Error", e.message || "Failed to load devices from selected site");
    }
  }, []);

  const handleImportDevices = async () => {
    if (importSelectedIds.size === 0 || !selectedSite) return;
    setImportingDevices(true);
    try {
      const targetSiteId = selectedSite;
      const targetLocationId = selectedLocation || undefined;
      let imported = 0;
      for (const srcDeviceId of importSelectedIds) {
        // Fetch full device details (includes interfaces, ports, licenses)
        const srcDevice = await fetchSotDevice(srcDeviceId);
        // Create new device in current site with same specs
        const newDevice = await createSotDevice({
          name: srcDevice.name,
          device_type_id: srcDevice.device_type_id,
          role_id: srcDevice.role_id,
          site_id: targetSiteId,
          location_id: targetLocationId,
          status: srcDevice.status || undefined,
          serial: undefined, // Don't copy serial - it should be unique
          asset_tag: undefined, // Don't copy asset_tag - it should be unique
          description: srcDevice.description || undefined,
        });
        // Copy interfaces/ports from the source device
        if (srcDevice.interfaces?.length) {
          for (const iface of srcDevice.interfaces) {
            await createSotInterface({
              device_id: newDevice.id,
              name: iface.name,
              type: iface.type || "other",
              direction: iface.direction || undefined,
              description: iface.description || undefined,
              kind: iface.kind || undefined,
            });
          }
        }
        if (srcDevice.rear_ports?.length) {
          for (const rp of srcDevice.rear_ports) {
            await createSotRearPort({
              device_id: newDevice.id,
              name: rp.name,
              type: rp.type || "other",
              positions: rp.positions || 1,
              direction: rp.direction || undefined,
              description: rp.description || undefined,
            });
          }
        }
        if (srcDevice.front_ports?.length) {
          for (const fp of srcDevice.front_ports) {
            await createSotFrontPort({
              device_id: newDevice.id,
              name: fp.name,
              type: fp.type || "other",
              direction: fp.direction || undefined,
              description: fp.description || undefined,
            });
          }
        }
        // Copy licenses
        if (srcDevice.licenses?.length) {
          for (const lic of srcDevice.licenses) {
            await createSotDeviceLicense({
              device_id: newDevice.id,
              license_name: lic.license_name,
              product_code: lic.product_code || undefined,
              model: lic.model || undefined,
              description: lic.description || undefined,
            });
          }
        }
        imported++;
      }
      setShowImportFromSite(false);
      setImportSelectedIds(new Set());
      setImportSiteDevices([]);
      setImportSiteId(null);
      setImportFilterText("");
      await loadDevices();
      showAlert("Import Complete", `Successfully imported ${imported} device${imported !== 1 ? "s" : ""} into the current site.`);
    } catch (e: any) {
      showAlert("Import Error", e.message || "Failed to import devices");
    } finally {
      setImportingDevices(false);
    }
  };

  const handleDelete = async (type: string, id: number) => {
    // ---- Dependency guard checks (mirror handleBulkDelete guards) ----
    try {
      if (type === "device-type") {
        const allDevices = await fetchSotDevices();
        const depDevices = allDevices.filter((d) => d.device_type_id === id);
        if (depDevices.length > 0) {
          showAlert("Cannot Delete", `Cannot delete device type: ${depDevices.length} device(s) still use this type. Delete the devices first.`);
          return;
        }
      }
      if (type === "role") {
        const allDevices = await fetchSotDevices();
        const depDevices = allDevices.filter((d) => d.role_id === id);
        if (depDevices.length > 0) {
          showAlert("Cannot Delete", `Cannot delete role: ${depDevices.length} device(s) still use this role. Delete the devices first.`);
          return;
        }
      }
      if (type === "site") {
        const allDevices = await fetchSotDevices();
        const allLocations = await fetchSotLocations();
        const allRacks = await fetchSotRacks();
        const depDevices = allDevices.filter((d) => d.site_id === id);
        const depLocations = allLocations.filter((l) => l.site_id === id);
        const depRacks = allRacks.filter((r) => r.site_id === id);
        if (depDevices.length > 0 || depLocations.length > 0 || depRacks.length > 0) {
          const parts: string[] = [];
          if (depLocations.length) parts.push(`${depLocations.length} location(s)`);
          if (depRacks.length) parts.push(`${depRacks.length} rack(s)`);
          if (depDevices.length) parts.push(`${depDevices.length} device(s)`);
          showAlert("Cannot Delete", `Cannot delete site: there are still ${parts.join(", ")} assigned. Delete them first.`);
          return;
        }
      }
      if (type === "manufacturer") {
        const allDeviceTypes = await fetchSotDeviceTypes();
        const depTypes = allDeviceTypes.filter((dt) => dt.manufacturer_id === id);
        if (depTypes.length > 0) {
          showAlert("Cannot Delete", `Cannot delete manufacturer: ${depTypes.length} device type(s) still assigned. Delete them first.`);
          return;
        }
      }
    } catch (e: any) {
      setError(`Dependency check failed: ${e.message}`);
      return;
    }

    if (!(await showConfirm("Confirm Delete", `Delete this ${type}? This action cannot be undone.`))) return;
    setLoading(true);
    try {
      switch (type) {
        case "site":
          await deleteSotSite(id);
          await loadSites();
          break;
        case "location":
          await deleteSotLocation(id);
          await loadLocations();
          break;
        case "rack":
          await deleteSotRack(id);
          await loadRacks();
          break;
        case "manufacturer":
          await deleteSotManufacturer(id);
          await loadManufacturers();
          break;
        case "role":
          await deleteSotRole(id);
          await loadRoles();
          break;
        case "device-type":
          await deleteSotDeviceType(id);
          await loadDeviceTypes();
          break;
        case "license":
          await deleteSotLicense(id);
          await loadLicenseCatalog();
          break;
        case "device":
          await deleteSotDevice(id);
          // Notify canvas to remove the deleted device visually
          window.dispatchEvent(
            new CustomEvent("sotdb-devices-deleted", {
              detail: { sotDbDeviceIds: [id] },
            })
          );
          await loadDevices();
          break;
        case "interface": {
          const iface = interfaces.find((i) => i.id === id);
          await deleteSotInterface(id);
          if (iface) {
            window.dispatchEvent(
              new CustomEvent("sotdb-ports-deleted", {
                detail: { ports: [{ id: iface.id, name: iface.name, device_id: iface.device_id, portType: "interface" }] },
              })
            );
          }
          await loadInterfaces();
          break;
        }
        case "rear-port": {
          const rp = rearPorts.find((r) => r.id === id);
          await deleteSotRearPort(id);
          if (rp) {
            window.dispatchEvent(
              new CustomEvent("sotdb-ports-deleted", {
                detail: { ports: [{ id: rp.id, name: rp.name, device_id: rp.device_id, portType: "rear_port" }] },
              })
            );
          }
          await loadRearPorts();
          break;
        }
        case "front-port": {
          const fp = frontPorts.find((f) => f.id === id);
          await deleteSotFrontPort(id);
          if (fp) {
            window.dispatchEvent(
              new CustomEvent("sotdb-ports-deleted", {
                detail: { ports: [{ id: fp.id, name: fp.name, device_id: fp.device_id, portType: "front_port" }] },
              })
            );
          }
          await loadFrontPorts();
          break;
        }
        case "cable": {
          const cable = cables.find((c) => c.id === id);
          await deleteSotCable(id);
          if (cable) {
            window.dispatchEvent(
              new CustomEvent("sotdb-cables-deleted", {
                detail: { cables: [cable] },
              })
            );
          }
          await loadCables();
          break;
        }
      }
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "sites", label: "Sites" },
    { key: "locations", label: "Locations" },
    { key: "racks", label: "Racks" },
    { key: "manufacturers", label: "Manufacturers" },
    { key: "roles", label: "Device Roles" },
    { key: "device-types", label: "Device Types" },
    { key: "devices", label: "Devices" },
    { key: "licenses", label: "Licenses" },
    { key: "interfaces-ports", label: "Interfaces & Ports" },
    { key: "cables", label: "Cables" },
    { key: "network-switches", label: "Network Switches" },
  ];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 90,
      }}
    >
      <div
        style={{
          width: "90%",
          maxWidth: 1800,
          height: "85%",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 16px",
            borderBottom: "1px solid #26324b",
            background: "#0f172a",
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, color: "#e2e8f0" }}>
            SoT-DB - Source of Truth Database
          </h2>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#94a3b8",
              cursor: "pointer",
              fontSize: 20,
            }}
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div
          style={{
            display: "flex",
            gap: 4,
            padding: "8px 16px",
            borderBottom: "1px solid #26324b",
            background: "#0f172a",
            flexWrap: "wrap",
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                setShowCreateForm(false);
                setCreateFormData({});
                clearSelection();
                setTabFilterText("");
              }}
              style={{
                padding: "6px 12px",
                borderRadius: 6,
                border: "none",
                background: activeTab === tab.key ? "#3b82f6" : "#1e293b",
                color: activeTab === tab.key ? "#fff" : "#94a3b8",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
          {error && (
            <div
              style={{
                padding: "8px 12px",
                marginBottom: 12,
                background: "#7f1d1d",
                border: "1px solid #991b1b",
                borderRadius: 6,
                color: "#fecaca",
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}

          {loading && (
            <div style={{ color: "#94a3b8", textAlign: "center", padding: 20 }}>
              Loading...
            </div>
          )}

          {/* Overview Tab */}
          {activeTab === "overview" && stats && (
            <div>
              <h3 style={{ color: "#e2e8f0", marginBottom: 16 }}>Database Statistics</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
                {[
                  { label: "Sites", value: stats.sites, color: "#3b82f6" },
                  { label: "Locations", value: stats.locations, color: "#8b5cf6" },
                  { label: "Racks", value: stats.racks, color: "#06b6d4" },
                  { label: "Manufacturers", value: stats.manufacturers, color: "#f59e0b" },
                  { label: "Device Roles", value: stats.device_roles, color: "#10b981" },
                  { label: "Device Types", value: stats.device_types, color: "#ec4899" },
                  { label: "Devices", value: stats.devices, color: "#ef4444" },
                  { label: "Interfaces", value: stats.interfaces ?? 0, color: "#14b8a6" },
                  { label: "Rear Ports", value: stats.rear_ports ?? 0, color: "#a855f7" },
                  { label: "Front Ports", value: stats.front_ports ?? 0, color: "#f97316" },
                  { label: "Cables", value: stats.cables ?? 0, color: "#64748b" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      padding: 16,
                      background: "#1e293b",
                      borderRadius: 8,
                      borderLeft: `4px solid ${stat.color}`,
                    }}
                  >
                    <div style={{ color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>{stat.label}</div>
                    <div style={{ color: "#e2e8f0", fontSize: 24, fontWeight: 600 }}>{stat.value}</div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 24, padding: 16, background: "#1e293b", borderRadius: 8 }}>
                <h4 style={{ color: "#e2e8f0", margin: "0 0 8px" }}>About SoT-DB</h4>
                <p style={{ color: "#94a3b8", margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                  SoT-DB is Leonardo's internal Source of Truth Database, providing NetBox-like functionality
                  for managing infrastructure data. Use the tabs above to manage your sites, locations, racks,
                  manufacturers, device roles, device types, and devices. All data is stored locally and can
                  be used independently of external NetBox instances.
                </p>
              </div>

              <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
                <button
                  onClick={() => setShowExcelImport(true)}
                  style={{
                    padding: "10px 20px",
                    background: "#2563eb",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    cursor: "pointer",
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  Import Equipment from Excel
                </button>
                <button
                  onClick={() => setShowManualImport(true)}
                  style={{
                    padding: "10px 20px",
                    background: "#14b8a6",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    cursor: "pointer",
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  Manual Equipment Registration
                </button>
              </div>
            </div>
          )}

          {/* Sites Tab */}
          {activeTab === "sites" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Sites ({filteredSites.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("site", selectedIds, loadSites)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && sites.length > 0 && (
                    <button onClick={() => selectAll(sites.map((s) => s.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Site
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Site name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <input
                      placeholder="Slug (optional)"
                      value={createFormData.slug || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, slug: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.name ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.name ? "pointer" : "not-allowed",
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, slug..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Slug</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Status</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSites.map((site) => (
                    <tr
                      key={site.id}
                      onClick={(e) => toggleSelect(site.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredSites.map((s) => s.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(site.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{site.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{site.slug}</td>
                      <td style={{ padding: 8 }}>
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: 4,
                            background: site.status === "active" ? "#166534" : "#78350f",
                            color: "#fff",
                            fontSize: 11,
                          }}
                        >
                          {site.status}
                        </span>
                      </td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditSite(site); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#1e40af",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                            marginRight: 4,
                          }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("site", site.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredSites.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No sites match the filter." : "No sites found. Click \"Add Site\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Manufacturers Tab */}
          {activeTab === "manufacturers" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Manufacturers ({filteredManufacturers.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("manufacturer", selectedIds, loadManufacturers)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && manufacturers.length > 0 && (
                    <button onClick={() => selectAll(manufacturers.map((m) => m.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Manufacturer
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Manufacturer name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <input
                      placeholder="Slug (optional)"
                      value={createFormData.slug || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, slug: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.name ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.name ? "pointer" : "not-allowed",
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, slug..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Slug</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredManufacturers.map((mfr) => (
                    <tr
                      key={mfr.id}
                      onClick={(e) => toggleSelect(mfr.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredManufacturers.map((m) => m.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(mfr.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{mfr.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{mfr.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditManufacturer(mfr); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("manufacturer", mfr.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredManufacturers.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No manufacturers match the filter." : "No manufacturers found. Click \"Add Manufacturer\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Device Roles Tab */}
          {activeTab === "roles" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Device Roles ({filteredRoles.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("role", selectedIds, loadRoles)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && roles.length > 0 && (
                    <button onClick={() => selectAll(roles.map((r) => r.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Role
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Role name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <input
                      placeholder="Slug (optional)"
                      value={createFormData.slug || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, slug: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <div ref={roleColorDropdownRef} style={{ position: "relative" }}>
                      <button
                        type="button"
                        onClick={() => setRoleColorDropdownOpen((v) => !v)}
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "#0f172a",
                          border: "1px solid #334155",
                          borderRadius: 6,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span
                            style={{
                              display: "inline-block",
                              width: 16,
                              height: 16,
                              borderRadius: 2,
                              border: "1px solid #475569",
                              backgroundColor: createFormData.color ? `#${createFormData.color}` : "#9e9e9e",
                            }}
                          />
                          <span style={{ color: "#e2e8f0", fontSize: 13 }}>
                            {createFormData.color || "9e9e9e"}
                          </span>
                        </span>
                        <span style={{ color: "#64748b", fontSize: 10 }}>▼</span>
                      </button>
                      {roleColorDropdownOpen && (
                        <div
                          style={{
                            position: "absolute",
                            zIndex: 50,
                            marginTop: 4,
                            maxHeight: 200,
                            width: "100%",
                            overflowY: "auto",
                            borderRadius: 6,
                            border: "1px solid #334155",
                            background: "#0f172a",
                            boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
                          }}
                        >
                          {roleColorChoices.map((c) => {
                            const hex = `#${c.replace(/^#/, "")}`;
                            return (
                              <button
                                key={c}
                                type="button"
                                onClick={() => {
                                  setCreateFormData({ ...createFormData, color: c });
                                  setRoleColorDropdownOpen(false);
                                }}
                                style={{
                                  width: "100%",
                                  padding: "8px 12px",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                  textAlign: "left",
                                  fontSize: 13,
                                  background: "transparent",
                                  border: "none",
                                  cursor: "pointer",
                                  color: "#e2e8f0",
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#1e293b")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                              >
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: 16,
                                    height: 16,
                                    borderRadius: 2,
                                    border: "1px solid #475569",
                                    backgroundColor: hex,
                                  }}
                                />
                                <span>{c}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.name ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.name ? "pointer" : "not-allowed",
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                        setRoleColorDropdownOpen(false);
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, slug..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Color</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Slug</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Default Roles Section */}
                  {defaultRoles.length > 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: "10px 8px 4px", color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", borderBottom: "1px solid #1e293b" }}>
                        Default Roles ({defaultRoles.length})
                      </td>
                    </tr>
                  )}
                  {defaultRoles.map((role) => (
                    <tr
                      key={role.id}
                      onClick={(e) => toggleSelect(role.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredRoles.map((r) => r.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(role.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, position: "relative" }}>
                        <div
                          ref={editingRoleColor === role.id ? editRoleColorRef : undefined}
                          style={{ position: "relative", display: "inline-block" }}
                        >
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingRoleColor(editingRoleColor === role.id ? null : role.id);
                            }}
                            title="Click to change color"
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 4,
                              background: `#${role.color}`,
                              cursor: "pointer",
                              border: editingRoleColor === role.id ? "2px solid #60a5fa" : "2px solid transparent",
                              transition: "border-color 0.15s",
                            }}
                          />
                          {editingRoleColor === role.id && (
                            <div
                              style={{
                                position: "absolute",
                                top: 30,
                                left: 0,
                                zIndex: 60,
                                padding: 8,
                                background: "#0f172a",
                                border: "1px solid #334155",
                                borderRadius: 8,
                                boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 4,
                                width: 200,
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {roleColorChoices.map((c) => (
                                <div
                                  key={c}
                                  onClick={() => handleRoleColorChange(role.id, c)}
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: 4,
                                    background: `#${c.replace(/^#/, "")}`,
                                    cursor: "pointer",
                                    border: role.color === c ? "2px solid #fff" : "2px solid transparent",
                                  }}
                                  title={`#${c}`}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>
                        {role.name}
                        <span style={{ marginLeft: 6, fontSize: 9, color: "#4ade80", background: "#064e3b", padding: "1px 5px", borderRadius: 3, verticalAlign: "middle" }}>Default</span>
                      </td>
                      <td style={{ padding: 8, color: "#64748b" }}>{role.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditRole(role); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {/* Custom Roles Section */}
                  {customRoles.length > 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: "10px 8px 4px", color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", borderBottom: "1px solid #1e293b" }}>
                        Custom Roles ({customRoles.length})
                      </td>
                    </tr>
                  )}
                  {customRoles.map((role) => (
                    <tr
                      key={role.id}
                      onClick={(e) => toggleSelect(role.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredRoles.map((r) => r.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(role.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, position: "relative" }}>
                        <div
                          ref={editingRoleColor === role.id ? editRoleColorRef : undefined}
                          style={{ position: "relative", display: "inline-block" }}
                        >
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingRoleColor(editingRoleColor === role.id ? null : role.id);
                            }}
                            title="Click to change color"
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 4,
                              background: `#${role.color}`,
                              cursor: "pointer",
                              border: editingRoleColor === role.id ? "2px solid #60a5fa" : "2px solid transparent",
                              transition: "border-color 0.15s",
                            }}
                          />
                          {editingRoleColor === role.id && (
                            <div
                              style={{
                                position: "absolute",
                                top: 30,
                                left: 0,
                                zIndex: 60,
                                padding: 8,
                                background: "#0f172a",
                                border: "1px solid #334155",
                                borderRadius: 8,
                                boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 4,
                                width: 200,
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {roleColorChoices.map((c) => (
                                <div
                                  key={c}
                                  onClick={() => handleRoleColorChange(role.id, c)}
                                  style={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: 4,
                                    background: `#${c.replace(/^#/, "")}`,
                                    cursor: "pointer",
                                    border: role.color === c ? "2px solid #fff" : "2px solid transparent",
                                  }}
                                  title={`#${c}`}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>
                        {role.name}
                        <span style={{ marginLeft: 6, fontSize: 9, color: "#fbbf24", background: "#78350f", padding: "1px 5px", borderRadius: 3, verticalAlign: "middle" }}>Custom</span>
                      </td>
                      <td style={{ padding: 8, color: "#64748b" }}>{role.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditRole(role); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("role", role.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {roles.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No device roles found. Click "Add Role" to create one.
                </div>
              )}
            </div>
          )}

          {/* Device Types Tab */}
          {activeTab === "device-types" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Device Types ({filteredDeviceTypes.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("device-type", selectedIds, loadDeviceTypes)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button
                        onClick={handleClearTemplates}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#92400e", color: "#fbbf24", cursor: "pointer", fontSize: 13 }}
                      >
                        Clear Templates
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && deviceTypes.length > 0 && (
                    <button onClick={() => selectAll(deviceTypes.map((dt) => dt.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Device Type
                  </button>
                  <button
                    disabled={selectedIds.size === 0}
                    onClick={async () => {
                      const selectedDts = deviceTypes.filter((dt) => selectedIds.has(dt.id));
                      if (selectedDts.length === 0) return;
                      let created = 0;
                      for (const dt of selectedDts) {
                        const licenseName = `${dt.manufacturer?.name || "Unknown"} ${dt.model}`.trim();
                        try {
                          await createSotLicense({
                            license_name: licenseName,
                            product_code: dt.part_number || undefined,
                            model: dt.model,
                            description: `License for device type: ${dt.model}`,
                          });
                          created++;
                        } catch (e: any) {
                          if (e?.message?.includes("already exists") || e?.message?.includes("UNIQUE")) {
                            // Skip duplicates silently
                          } else {
                            console.warn("Failed to create license for", dt.model, e);
                          }
                        }
                      }
                      await loadLicenseCatalog();
                      clearSelection();
                      if (created > 0) {
                        showAlert("Licenses Created", `Created ${created} license(s) from selected device types.`);
                      } else {
                        showAlert("No New Licenses", "No new licenses created (they may already exist).");
                      }
                      setActiveTab("licenses");
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: selectedIds.size > 0 ? "#7c3aed" : "#475569",
                      color: "#fff",
                      cursor: selectedIds.size > 0 ? "pointer" : "not-allowed",
                      fontSize: 13,
                      opacity: selectedIds.size > 0 ? 1 : 0.5,
                    }}
                  >
                    License{selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 100px", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Model name"
                      value={createFormData.model || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, model: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <select
                      value={createFormData.manufacturer_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, manufacturer_id: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Manufacturer</option>
                      {manufacturers.map((mfr) => (
                        <option key={mfr.id} value={mfr.id}>
                          {mfr.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="U Height"
                      value={createFormData.u_height || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, u_height: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Part Number / Model Code (optional)"
                      value={createFormData.part_number || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, part_number: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <textarea
                      placeholder="Description (optional)"
                      value={createFormData.description || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, description: e.target.value })}
                      rows={1}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                        resize: "vertical",
                        fontFamily: "inherit",
                      }}
                    />
                  </div>

                  {/* Port Template Planning Section */}
                  <div style={{ marginTop: 8, borderTop: "1px solid #334155", paddingTop: 12 }}>
                    <h4 style={{ color: "#94a3b8", margin: "0 0 12px 0", fontSize: 13 }}>Port Templates (Optional)</h4>
                    {/* Leonardo Signal-Kind Port Seeds */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
                      {SIGNAL_PORT_KINDS.map((sk) => (
                        <div key={sk} style={{ padding: 8, background: "#0f172a", borderRadius: 6, border: `1px solid ${PORT_KIND_COLORS[sk]}33` }}>
                          <div style={{ color: PORT_KIND_COLORS[sk], fontSize: 11, marginBottom: 8, fontWeight: 500 }}>{PORT_KIND_LABELS[sk]}</div>
                          {(["IN", "OUT"] as const).map((dir) => {
                            const seed = getSeed(sk, dir);
                            return (
                              <div key={dir} style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                                <input
                                  placeholder="Base"
                                  value={seed.base}
                                  onChange={(e) => updateSeed(sk, dir, { base: e.target.value })}
                                  style={{ width: 50, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                                />
                                <input
                                  type="number"
                                  min={1}
                                  placeholder="#"
                                  value={seed.qty}
                                  onChange={(e) => updateSeed(sk, dir, { qty: parseInt(e.target.value, 10) || 1 })}
                                  style={{ width: 32, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                                />
                                <select
                                  value={seed.type}
                                  onChange={(e) => updateSeed(sk, dir, { type: e.target.value })}
                                  style={{ flex: 1, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 10 }}
                                >
                                  <option value="">Type</option>
                                  {getPortTypeOptions(sk).map((t) => (
                                    <option key={t.value} value={t.value}>{t.label}</option>
                                  ))}
                                </select>
                                <button
                                  onClick={() => addPortRow(sk, dir)}
                                  style={{ padding: "4px 6px", background: dir === "IN" ? "#3b82f6" : "#22c55e", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                                >
                                  +{dir}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    {/* Port Template List */}
                    {portRows.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                          <span style={{ color: "#94a3b8", fontSize: 11 }}>Planned Templates ({portRows.length})</span>
                          <button
                            onClick={() => setPortRows([])}
                            style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 }}
                          >
                            Clear All
                          </button>
                        </div>
                        <div style={{ maxHeight: 200, overflowY: "auto", background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #334155" }}>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Name</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Kind</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Type</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Dir</th>
                                <th style={{ padding: 6, textAlign: "right", color: "#64748b" }}></th>
                              </tr>
                            </thead>
                            <tbody>
                              {portRows.map((row) => (
                                <tr key={row.id} style={{ borderBottom: "1px solid #1e293b" }}>
                                  <td style={{ padding: 6 }}>
                                    <input
                                      value={row.name}
                                      onChange={(e) => updatePortRow(row.id, { name: e.target.value })}
                                      style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 11 }}
                                    />
                                  </td>
                                  <td style={{ padding: 6, color: "#94a3b8" }}>
                                    {PORT_KIND_LABELS[row.kind] || row.kind}
                                  </td>
                                  <td style={{ padding: 6 }}>
                                    <select
                                      value={row.type}
                                      onChange={(e) => updatePortRow(row.id, { type: e.target.value })}
                                      style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 10 }}
                                    >
                                      {getPortTypeOptions(row.kind).map((t) => (
                                        <option key={t.value} value={t.value}>{t.label}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td style={{ padding: 6 }}>
                                    <span
                                      style={{
                                        padding: "2px 6px",
                                        borderRadius: 3,
                                        fontSize: 10,
                                        background: row.direction === "IN" ? "#3b82f6" : row.direction === "OUT" ? "#22c55e" : "#64748b",
                                        color: "#fff",
                                      }}
                                    >
                                      {row.direction || "—"}
                                    </span>
                                  </td>
                                  <td style={{ padding: 6, textAlign: "right" }}>
                                    <button
                                      onClick={() => removePortRow(row.id)}
                                      style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 }}
                                    >
                                      ×
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.model || !createFormData.manufacturer_id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.model && createFormData.manufacturer_id ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.model && createFormData.manufacturer_id ? "pointer" : "not-allowed",
                      }}
                    >
                      Create {portRows.length > 0 ? `with ${portRows.length} Port Templates` : ""}
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                        setPortRows([]);
                        setPortSeeds({});
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by model, manufacturer..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Model</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Manufacturer</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>U Height</th>
                    {SIGNAL_PORT_KINDS.map((k) => (
                      <th key={k} style={{ textAlign: "center", padding: 8, color: PORT_KIND_COLORS[k], fontSize: 11 }}>{PORT_KIND_LABELS[k]}</th>
                    ))}
                    <th style={{ textAlign: "center", padding: 8, color: "#94a3b8", fontSize: 12 }}>Devices</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Sub Role</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDeviceTypes.map((dt) => {
                    // Count all templates (interface + rear_port + front_port) by signal kind
                    const allTemplates = [
                      ...(dt.interface_templates || []),
                      ...(dt.rear_port_templates || []),
                      ...(dt.front_port_templates || []),
                    ];
                    const kindCounts: Record<string, number> = {};
                    for (const t of allTemplates) {
                      const k = t.kind || "video";
                      kindCounts[k] = (kindCounts[k] || 0) + 1;
                    }
                    return (
                    <tr
                      key={dt.id}
                      onClick={(e) => toggleSelect(dt.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredDeviceTypes.map((d) => d.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(dt.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{dt.model}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{dt.manufacturer?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{dt.u_height}U</td>
                      {SIGNAL_PORT_KINDS.map((k) => {
                        const cnt = kindCounts[k] || 0;
                        return (
                          <td key={k} style={{ padding: 8, textAlign: "center", color: cnt ? PORT_KIND_COLORS[k] : "#475569", fontSize: 12 }}>
                            {cnt || "-"}
                          </td>
                        );
                      })}
                      <td style={{ padding: 8, textAlign: "center", color: dt.device_count ? "#22c55e" : "#475569" }}>{dt.device_count || "-"}</td>
                      <td style={{ padding: 8 }}>
                        {dt.subdevice_role === "parent" && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#1e40af", color: "#93c5fd" }}>
                            Parent {dt.device_bays?.length ? `(${dt.device_bays.length} bays)` : ""}
                          </span>
                        )}
                        {dt.subdevice_role === "child" && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#713f12", color: "#fbbf24" }}>
                            Child
                          </span>
                        )}
                        {!dt.subdevice_role && (
                          <span style={{ color: "#475569", fontSize: 11 }}>-</span>
                        )}
                      </td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditDeviceType(dt); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("device-type", dt.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredDeviceTypes.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No device types match the filter." : "No device types found. Click \"Add Device Type\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Locations Tab */}
          {activeTab === "locations" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Locations ({filteredLocations.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                  <select
                    value={selectedSite || ""}
                    onChange={(e) => setSelectedSite(e.target.value ? Number(e.target.value) : null)}
                    style={{
                      padding: "6px 10px",
                      background: "#1e293b",
                      border: "1px solid #334155",
                      borderRadius: 6,
                      color: "#e2e8f0",
                      fontSize: 13,
                    }}
                  >
                    {!projectSotdbSiteId && <option value="">All Sites</option>}
                    {scopedSites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("location", selectedIds, loadLocations)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && locations.length > 0 && (
                    <button onClick={() => selectAll(locations.map((l) => l.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Location
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Location name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <select
                      value={createFormData.site_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, site_id: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Site</option>
                      {scopedSites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Slug (optional)"
                      value={createFormData.slug || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, slug: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name || !createFormData.site_id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.name && createFormData.site_id ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.name && createFormData.site_id ? "pointer" : "not-allowed",
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, site, slug..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Site</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Slug</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLocations.map((loc) => (
                    <tr
                      key={loc.id}
                      onClick={(e) => toggleSelect(loc.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredLocations.map((l) => l.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(loc.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{loc.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{loc.site?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{loc.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditLocation(loc); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("location", loc.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredLocations.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No locations match the filter." : "No locations found. Click \"Add Location\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Racks Tab */}
          {activeTab === "racks" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Racks ({filteredRacks.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                  <select
                    value={selectedSite || ""}
                    onChange={(e) => {
                      setSelectedSite(e.target.value ? Number(e.target.value) : null);
                      setSelectedLocation(null);
                    }}
                    style={{
                      padding: "6px 10px",
                      background: "#1e293b",
                      border: "1px solid #334155",
                      borderRadius: 6,
                      color: "#e2e8f0",
                      fontSize: 13,
                    }}
                  >
                    {!projectSotdbSiteId && <option value="">All Sites</option>}
                    {scopedSites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("rack", selectedIds, loadRacks)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && racks.length > 0 && (
                    <button onClick={() => selectAll(racks.map((r) => r.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Rack
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 100px", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Rack name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <select
                      value={createFormData.site_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, site_id: Number(e.target.value), location_id: undefined })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Site</option>
                      {scopedSites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={createFormData.location_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, location_id: e.target.value ? Number(e.target.value) : undefined })}
                      disabled={!createFormData.site_id}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: createFormData.site_id ? "#e2e8f0" : "#64748b",
                        cursor: createFormData.site_id ? "pointer" : "not-allowed",
                      }}
                    >
                      <option value="">{createFormData.site_id ? "Select Location (optional)" : "Select Site first"}</option>
                      {formLocations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="U Height"
                      value={createFormData.u_height || 42}
                      onChange={(e) => setCreateFormData({ ...createFormData, u_height: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name || !createFormData.site_id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: createFormData.name && createFormData.site_id ? "#3b82f6" : "#475569",
                        color: "#fff",
                        cursor: createFormData.name && createFormData.site_id ? "pointer" : "not-allowed",
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, site, location..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Site</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Location</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>U Height</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRacks.map((rack) => (
                    <tr
                      key={rack.id}
                      onClick={(e) => toggleSelect(rack.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredRacks.map((r) => r.id))}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: selectedIds.has(rack.id) ? "#1e3a5f" : "transparent",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{rack.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.site?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.location?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.u_height}U</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditRack(rack); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("rack", rack.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredRacks.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No racks match the filter." : "No racks found. Click \"Add Rack\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Devices Tab */}
          {activeTab === "devices" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Devices ({filteredDevices.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                  <select
                    value={selectedSite || ""}
                    onChange={(e) => {
                      setSelectedSite(e.target.value ? Number(e.target.value) : null);
                      setSelectedLocation(null);
                    }}
                    style={{
                      padding: "6px 10px",
                      background: "#1e293b",
                      border: "1px solid #334155",
                      borderRadius: 6,
                      color: "#e2e8f0",
                      fontSize: 13,
                    }}
                  >
                    {!projectSotdbSiteId && <option value="">All Sites</option>}
                    {scopedSites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                  {selectedSite && (
                    <select
                      value={selectedLocation || ""}
                      onChange={(e) => setSelectedLocation(e.target.value ? Number(e.target.value) : null)}
                      style={{
                        padding: "6px 10px",
                        background: "#1e293b",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                        fontSize: 13,
                      }}
                    >
                      <option value="">All Locations</option>
                      {scopedLocations.filter((l) => l.site_id === selectedSite).map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("device", selectedIds, loadDevices)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && devices.length > 0 && (
                    <button onClick={() => selectAll(devices.map((d) => d.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const willOpen = !showCreateForm;
                      setShowCreateForm(willOpen);
                      if (willOpen) {
                        // Force-refresh device types to pick up any recently created types
                        loadDeviceTypes({ force: true });
                      }
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Device
                  </button>
                  {projectSotdbSiteId && sites.length > 1 && (
                    <button
                      onClick={() => {
                        setShowImportFromSite(true);
                        setImportSelectedIds(new Set());
                        setImportSiteDevices([]);
                        setImportSiteId(null);
                        setImportFilterText("");
                        // Ensure all sites are loaded for the import modal
                        loadSites();
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: "#6366f1",
                        color: "#fff",
                        cursor: "pointer",
                        fontSize: 13,
                      }}
                    >
                      Import from Site
                    </button>
                  )}
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Device name"
                      value={createFormData.name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    />
                    <SearchableSelect
                      options={deviceTypes.map((dt) => ({
                        label: `${dt.manufacturer?.name || ""} ${dt.model}`.trim(),
                        value: dt.id,
                      }))}
                      value={createFormData.device_type_id || ""}
                      onChange={(val) => {
                        const dtId = val ? Number(val) : "";
                        setCreateFormData({ ...createFormData, device_type_id: dtId });
                        // Clear any manual port rows when device type changes
                        setPortRows([]);
                      }}
                      placeholder="Select Device Type"
                    />
                    <select
                      value={createFormData.role_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, role_id: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Role</option>
                      {roles.filter((r) => r.is_default).length > 0 && (
                        <optgroup label="Default Roles">
                          {roles.filter((r) => r.is_default).map((role) => (
                            <option key={role.id} value={role.id}>{role.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {roles.filter((r) => !r.is_default).length > 0 && (
                        <optgroup label="Custom Roles">
                          {roles.filter((r) => !r.is_default).map((role) => (
                            <option key={role.id} value={role.id}>{role.name}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <select
                      value={createFormData.site_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, site_id: Number(e.target.value), location_id: undefined })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Site</option>
                      {scopedSites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={createFormData.location_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, location_id: e.target.value ? Number(e.target.value) : undefined })}
                      disabled={!createFormData.site_id}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: createFormData.site_id ? "#e2e8f0" : "#64748b",
                        cursor: createFormData.site_id ? "pointer" : "not-allowed",
                      }}
                    >
                      <option value="">{createFormData.site_id ? "Select Location (optional)" : "Select Site first"}</option>
                      {scopedLocations.filter((l) => l.site_id === createFormData.site_id).map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Port Planning Section */}
                  <div style={{ marginTop: 16, borderTop: "1px solid #334155", paddingTop: 12 }}>
                    <h4 style={{ color: "#94a3b8", margin: "0 0 12px 0", fontSize: 13 }}>Port Planning (Optional)</h4>

                    {/* Inherited templates preview */}
                    {(() => {
                      const selectedDt = createFormData.device_type_id ? deviceTypes.find((d) => d.id === createFormData.device_type_id) : null;
                      const inherited = [
                        ...(selectedDt?.interface_templates || []),
                        ...(selectedDt?.rear_port_templates || []),
                        ...(selectedDt?.front_port_templates || []),
                      ].map((t) => ({ ...t, kindLabel: PORT_KIND_LABELS[(t.kind || "video") as PortKind] || t.kind || "Video" }));
                      if (inherited.length === 0) return null;
                      return (
                        <div style={{ marginBottom: 16, padding: 10, background: "#0f2a1a", border: "1px solid #166534", borderRadius: 6 }}>
                          <div style={{ color: "#4ade80", fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                            {inherited.length} port{inherited.length !== 1 ? "s" : ""} inherited from device type
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {inherited.map((t, i) => (
                              <span key={i} style={{ padding: "2px 8px", borderRadius: 4, background: "#1e293b", color: PORT_KIND_COLORS[(t.kind || "video") as PortKind] || "#94a3b8", fontSize: 11 }}>
                                {t.name} <span style={{ color: "#64748b" }}>({t.kindLabel})</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Port Generation Controls - Leonardo Signal Kinds */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
                      {SIGNAL_PORT_KINDS.map((kind) => (
                        <div key={kind} style={{ padding: 8, background: "#0f172a", borderRadius: 6, border: `1px solid ${PORT_KIND_COLORS[kind]}40` }}>
                          <div style={{ color: PORT_KIND_COLORS[kind], fontSize: 11, marginBottom: 8, fontWeight: 500 }}>{PORT_KIND_LABELS[kind]}</div>
                          {(["IN", "OUT"] as const).map((dir) => {
                            const seed = getSeed(kind, dir);
                            return (
                              <div key={dir} style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                                <input
                                  placeholder="Base"
                                  value={seed.base}
                                  onChange={(e) => updateSeed(kind, dir, { base: e.target.value })}
                                  style={{ width: 50, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                                />
                                <input
                                  type="number"
                                  min={1}
                                  placeholder="Qty"
                                  value={seed.qty}
                                  onChange={(e) => updateSeed(kind, dir, { qty: parseInt(e.target.value, 10) || 1 })}
                                  style={{ width: 36, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                                />
                                <select
                                  value={seed.type}
                                  onChange={(e) => updateSeed(kind, dir, { type: e.target.value })}
                                  style={{ flex: 1, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 10 }}
                                >
                                  <option value="">Type</option>
                                  {getPortTypeOptions(kind).map((t) => (
                                    <option key={t.value} value={t.value}>{t.label}</option>
                                  ))}
                                </select>
                                <button
                                  onClick={() => addPortRow(kind, dir)}
                                  style={{ padding: "4px 6px", background: dir === "IN" ? "#3b82f6" : "#22c55e", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                                >
                                  +{dir}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    {/* Port List */}
                    {portRows.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                          <span style={{ color: "#94a3b8", fontSize: 11 }}>Planned Ports ({portRows.length})</span>
                          <button
                            onClick={() => setPortRows([])}
                            style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 }}
                          >
                            Clear All
                          </button>
                        </div>
                        <div style={{ maxHeight: 200, overflowY: "auto", background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #334155" }}>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Name</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Kind</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Type</th>
                                <th style={{ padding: 6, textAlign: "left", color: "#64748b" }}>Dir</th>
                                <th style={{ padding: 6, textAlign: "right", color: "#64748b" }}></th>
                              </tr>
                            </thead>
                            <tbody>
                              {portRows.map((row) => (
                                <tr key={row.id} style={{ borderBottom: "1px solid #1e293b" }}>
                                  <td style={{ padding: 6 }}>
                                    <input
                                      value={row.name}
                                      onChange={(e) => updatePortRow(row.id, { name: e.target.value })}
                                      style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 11 }}
                                    />
                                  </td>
                                  <td style={{ padding: 6, color: "#94a3b8" }}>
                                    {PORT_KIND_LABELS[row.kind] || row.kind}
                                  </td>
                                  <td style={{ padding: 6 }}>
                                    <select
                                      value={row.type}
                                      onChange={(e) => updatePortRow(row.id, { type: e.target.value })}
                                      style={{ width: "100%", padding: 3, background: "#1e293b", border: "1px solid #334155", borderRadius: 3, color: "#e2e8f0", fontSize: 10 }}
                                    >
                                      {getPortTypeOptions(row.kind).map((t) => (
                                        <option key={t.value} value={t.value}>{t.label}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td style={{ padding: 6 }}>
                                    <span
                                      style={{
                                        padding: "2px 6px",
                                        borderRadius: 3,
                                        fontSize: 10,
                                        background: row.direction === "IN" ? "#3b82f6" : row.direction === "OUT" ? "#22c55e" : "#64748b",
                                        color: "#fff",
                                      }}
                                    >
                                      {row.direction || "—"}
                                    </span>
                                  </td>
                                  <td style={{ padding: 6, textAlign: "right" }}>
                                    <button
                                      onClick={() => removePortRow(row.id)}
                                      style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 3, color: "#fff", cursor: "pointer", fontSize: 10 }}
                                    >
                                      ×
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* License Selection Section */}
                  <div style={{ marginTop: 16, borderTop: "1px solid #334155", paddingTop: 12 }}>
                    <h4 style={{ color: "#94a3b8", margin: "0 0 12px 0", fontSize: 13 }}>Licenses (Optional)</h4>
                    {licenseCatalog.length === 0 ? (
                      <div style={{ color: "#64748b", fontSize: 12 }}>No licenses in catalog. Create licenses in the Licenses tab first.</div>
                    ) : (
                      <>
                        <SearchableSelect
                          options={licenseCatalog
                            .filter((l) => !selectedLicenseIds.includes(l.id))
                            .map((l) => ({
                              label: `${l.license_name}${l.product_code ? ` (${l.product_code})` : ""}`,
                              value: l.id,
                            }))}
                          value=""
                          onChange={(val) => {
                            if (val && typeof val === "number") {
                              setSelectedLicenseIds((prev) => [...prev, val]);
                            }
                          }}
                          placeholder="Search and add license..."
                          style={{ marginBottom: 8 }}
                        />
                        {selectedLicenseIds.length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {selectedLicenseIds.map((licId) => {
                              const catLic = licenseCatalog.find((l) => l.id === licId);
                              if (!catLic) return null;
                              return (
                                <div key={licId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 10px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6 }}>
                                  <div>
                                    <span style={{ color: "#e2e8f0", fontSize: 12 }}>{catLic.license_name}</span>
                                    <span style={{ color: "#64748b", fontSize: 11, marginLeft: 8 }}>
                                      {[catLic.product_code, catLic.model].filter(Boolean).join(" · ")}
                                    </span>
                                  </div>
                                  <button
                                    onClick={() => setSelectedLicenseIds((prev) => prev.filter((id) => id !== licId))}
                                    style={{ padding: "2px 6px", background: "#991b1b", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 11 }}
                                  >
                                    x
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.name || !createFormData.device_type_id || !createFormData.role_id || !createFormData.site_id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background:
                          createFormData.name && createFormData.device_type_id && createFormData.role_id && createFormData.site_id
                            ? "#3b82f6"
                            : "#475569",
                        color: "#fff",
                        cursor:
                          createFormData.name && createFormData.device_type_id && createFormData.role_id && createFormData.site_id
                            ? "pointer"
                            : "not-allowed",
                      }}
                    >
                      Create Device {portRows.length > 0 ? `with ${portRows.length} extra port${portRows.length !== 1 ? "s" : ""}` : ""}
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setCreateFormData({});
                        setPortRows([]);
                        setPortSeeds({});
                        setSelectedLicenseIds([]);
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by ID, type, role..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Role</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Site</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Location</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Rack</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Bay Role</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDevices.map((device) => {
                    const dt = deviceTypes.find((t) => t.id === device.device_type_id);
                    const bayRole = device.bay_role || null;
                    const isFrame = bayRole === "frame";
                    const isHolder = bayRole === "holder";
                    const isBay = bayRole === "bay";
                    const isCard = bayRole === "card";
                    const isModule = bayRole === "module";
                    const isParent = isFrame || isHolder || isBay;
                    const isChild = isCard || isModule;
                    const parentDevice = isChild && device.parent_device_id
                      ? devices.find((d) => d.id === device.parent_device_id) : null;
                    const childDevices = isParent
                      ? devices.filter((d) => d.parent_device_id === device.id)
                      : [];
                    return (
                    <tr
                      key={device.id}
                      data-sotdb-device-id={device.id}
                      onClick={(e) => {
                        toggleSelect(device.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredDevices.map((d) => d.id));
                        if (highlightedDeviceId != null) setHighlightedDeviceId(null);
                        if (bayDropdownDeviceId != null) setBayDropdownDeviceId(null);
                      }}
                      style={{
                        borderBottom: "1px solid #1e293b",
                        cursor: "pointer",
                        background: highlightedDeviceId === device.id ? "#1e40af" : selectedIds.has(device.id) ? "#1e3a5f" : "transparent",
                        outline: highlightedDeviceId === device.id ? "2px solid #3b82f6" : "none",
                      }}
                    >
                      <td style={{ padding: 8, color: "#e2e8f0" }}>
                        {device.name}
                        {isParent && (device.bay_capacity || childDevices.length > 0) && (
                          <span style={{ color: "#64748b", fontSize: 11, marginLeft: 6 }}>
                            ({childDevices.length}/{device.bay_capacity || dt?.device_bays?.length || dt?.module_bays?.length || "?"})
                          </span>
                        )}
                        {parentDevice && (
                          <span style={{ color: "#64748b", fontSize: 11, marginLeft: 6 }}>
                            (in {parentDevice.bay_role === "frame" ? "Frame" : parentDevice.bay_role === "holder" ? "Holder" : parentDevice.bay_role === "bay" ? "Bay" : ""}: {parentDevice.name})
                          </span>
                        )}
                      </td>
                      <td
                        style={{ padding: 8, color: "#60a5fa", cursor: "pointer", textDecoration: "underline", textDecorationStyle: "dotted" }}
                        title="Click to edit device type"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (dt) handleEditDeviceType(dt);
                        }}
                      >
                        {device.device_type?.manufacturer?.name} {device.device_type?.model}
                      </td>
                      <td style={{ padding: 8 }}>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          {device.role?.color && (
                            <div
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: 2,
                                background: `#${device.role.color}`,
                              }}
                            />
                          )}
                          <span style={{ color: "#94a3b8" }}>{device.role?.name || "-"}</span>
                        </span>
                      </td>
                      <td style={{ padding: 8, color: "#64748b" }}>{device.site?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{device.location?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{device.rack?.name || "-"}</td>
                      {/* Bay Role column */}
                      <td style={{ padding: 8 }}>
                        {isFrame && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#14532d", color: "#86efac" }}>
                            Frame
                          </span>
                        )}
                        {isHolder && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#14532d", color: "#86efac" }}>
                            Holder
                          </span>
                        )}
                        {isBay && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#14532d", color: "#86efac" }}>
                            Bay
                          </span>
                        )}
                        {isCard && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#713f12", color: "#fbbf24" }}>
                            Card
                          </span>
                        )}
                        {isModule && (
                          <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 3, background: "#713f12", color: "#fbbf24" }}>
                            Module
                          </span>
                        )}
                        {!bayRole && (
                          <span style={{ color: "#475569", fontSize: 11 }}>-</span>
                        )}
                      </td>
                      <td style={{ padding: 8, textAlign: "right", whiteSpace: "nowrap" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditDevice(device); }}
                          style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete("device", device.id); }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                            marginRight: 4,
                          }}
                        >
                          Delete
                        </button>
                        {/* Frame/Holder button */}
                        <div style={{ display: "inline-block", position: "relative" }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setBayDropdownDeviceId(bayDropdownDeviceId === device.id ? null : device.id);
                            }}
                            style={{
                              padding: "4px 8px",
                              borderRadius: 4,
                              border: "none",
                              background: isParent ? "#14532d" : "#1a3a2a",
                              color: isParent ? "#86efac" : "#6ee7b7",
                              cursor: "pointer",
                              fontSize: 11,
                              fontWeight: isParent ? 600 : 400,
                            }}
                            title="Set as Frame, Holder, or Bay (parent device)"
                          >
                            {isFrame ? "Frame" : isHolder ? "Holder" : isBay ? "Bay" : "F/H/B"}
                          </button>
                          {bayDropdownDeviceId === device.id && (
                            <div
                              style={{
                                position: "absolute",
                                right: 0,
                                top: "100%",
                                marginTop: 4,
                                background: "#1e293b",
                                border: "1px solid #334155",
                                borderRadius: 6,
                                padding: 4,
                                zIndex: 100,
                                minWidth: 160,
                                boxShadow: "0 4px 12px rgba(0,0,0,.3)",
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div style={{ padding: "4px 10px", color: "#64748b", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 }}>Set as Parent</div>
                              <button
                                onClick={async () => {
                                  setBayDropdownDeviceId(null);
                                  try {
                                    await updateSotDevice(device.id, { bay_role: "frame" });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: isFrame ? "#14532d" : "transparent", border: "none", color: "#86efac", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isFrame ? "#14532d" : "transparent")}
                              >
                                Frame {isFrame && "✓"}
                              </button>
                              <button
                                onClick={async () => {
                                  setBayDropdownDeviceId(null);
                                  try {
                                    await updateSotDevice(device.id, { bay_role: "holder" });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: isHolder ? "#14532d" : "transparent", border: "none", color: "#86efac", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isHolder ? "#14532d" : "transparent")}
                              >
                                Holder {isHolder && "✓"}
                              </button>
                              <button
                                onClick={async () => {
                                  setBayDropdownDeviceId(null);
                                  try {
                                    await updateSotDevice(device.id, { bay_role: "bay" });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: isBay ? "#14532d" : "transparent", border: "none", color: "#86efac", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isBay ? "#14532d" : "transparent")}
                              >
                                Bay {isBay && "✓"}
                              </button>
                              {/* Capacity selector - shown when device is Frame, Holder, or Bay */}
                              {isParent && (
                                <>
                                  <div style={{ borderTop: "1px solid #334155", margin: "4px 0" }} />
                                  <div style={{ padding: "4px 10px", color: "#64748b", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 }}>Slots</div>
                                  <div style={{ padding: "4px 10px", display: "flex", flexWrap: "wrap", gap: 2 }}>
                                    {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                                      <button
                                        key={n}
                                        onClick={async () => {
                                          try {
                                            await updateSotDevice(device.id, { bay_capacity: n });
                                            await loadDevices();
                                          } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                        }}
                                        style={{
                                          width: 24, height: 24, padding: 0, borderRadius: 3, border: "none",
                                          background: device.bay_capacity === n ? "#1e40af" : "#0f172a",
                                          color: device.bay_capacity === n ? "#fff" : "#94a3b8",
                                          cursor: "pointer", fontSize: 10, fontWeight: device.bay_capacity === n ? 700 : 400,
                                        }}
                                      >
                                        {n}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              )}
                              {/* Show installed children if parent */}
                              {isParent && childDevices.length > 0 && (
                                <>
                                  <div style={{ borderTop: "1px solid #334155", margin: "4px 0" }} />
                                  <div style={{ padding: "4px 10px", color: "#64748b", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 }}>Installed ({childDevices.length})</div>
                                  {childDevices.map((child) => (
                                    <div key={child.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 10px" }}>
                                      <span style={{ color: "#e2e8f0", fontSize: 12 }}>{child.name}</span>
                                      <button
                                        onClick={async () => {
                                          try {
                                            await updateSotDevice(child.id, { parent_device_id: null });
                                            await loadDevices();
                                          } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                        }}
                                        style={{ background: "transparent", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 10, padding: "2px 4px" }}
                                      >✕</button>
                                    </div>
                                  ))}
                                </>
                              )}
                              {/* Clear role option */}
                              {isParent && (
                                <>
                                  <div style={{ borderTop: "1px solid #334155", margin: "4px 0" }} />
                                  <button
                                    onClick={async () => {
                                      setBayDropdownDeviceId(null);
                                      try {
                                        // Unlink all children first
                                        for (const child of childDevices) {
                                          await updateSotDevice(child.id, { parent_device_id: null });
                                        }
                                        await updateSotDevice(device.id, { bay_role: null });
                                        await loadDevices();
                                      } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                    }}
                                    style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: "transparent", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                    onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                  >
                                    Clear Role
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                        {/* Card/Module button */}
                        <div style={{ display: "inline-block", position: "relative", marginLeft: 4 }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setBayDropdownDeviceId(bayDropdownDeviceId === -device.id ? null : -device.id);
                            }}
                            style={{
                              padding: "4px 8px",
                              borderRadius: 4,
                              border: "none",
                              background: isChild ? "#713f12" : "#3b2f1a",
                              color: isChild ? "#fbbf24" : "#d4a44a",
                              cursor: "pointer",
                              fontSize: 11,
                              fontWeight: isChild ? 600 : 400,
                            }}
                            title="Set as Card or Module (child device)"
                          >
                            {isCard ? "Card" : isModule ? "Module" : "Card/Module"}
                          </button>
                          {bayDropdownDeviceId === -device.id && (
                            <div
                              style={{
                                position: "absolute",
                                right: 0,
                                top: "100%",
                                marginTop: 4,
                                background: "#1e293b",
                                border: "1px solid #334155",
                                borderRadius: 6,
                                padding: 4,
                                zIndex: 100,
                                minWidth: 160,
                                boxShadow: "0 4px 12px rgba(0,0,0,.3)",
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div style={{ padding: "4px 10px", color: "#64748b", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 }}>Set as Child</div>
                              <button
                                onClick={async () => {
                                  setBayDropdownDeviceId(null);
                                  try {
                                    await updateSotDevice(device.id, { bay_role: "card" });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: isCard ? "#713f12" : "transparent", border: "none", color: "#fbbf24", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isCard ? "#713f12" : "transparent")}
                              >
                                Card {isCard && "✓"}
                              </button>
                              <button
                                onClick={async () => {
                                  setBayDropdownDeviceId(null);
                                  try {
                                    await updateSotDevice(device.id, { bay_role: "module" });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: isModule ? "#713f12" : "transparent", border: "none", color: "#fbbf24", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isModule ? "#713f12" : "transparent")}
                              >
                                Module {isModule && "✓"}
                              </button>
                              {/* Show parent info if child is installed */}
                              {isChild && parentDevice && (
                                <>
                                  <div style={{ borderTop: "1px solid #334155", margin: "4px 0" }} />
                                  <div style={{ padding: "4px 10px", color: "#86efac", fontSize: 12 }}>
                                    Installed in: {parentDevice.name}
                                  </div>
                                  <button
                                    onClick={async () => {
                                      setBayDropdownDeviceId(null);
                                      try {
                                        await updateSotDevice(device.id, { parent_device_id: null });
                                        await loadDevices();
                                      } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                    }}
                                    style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: "transparent", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                    onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                  >
                                    Uninstall
                                  </button>
                                </>
                              )}
                              {/* Clear role option */}
                              {isChild && (
                                <>
                                  <div style={{ borderTop: "1px solid #334155", margin: "4px 0" }} />
                                  <button
                                    onClick={async () => {
                                      setBayDropdownDeviceId(null);
                                      try {
                                        if (device.parent_device_id) {
                                          await updateSotDevice(device.id, { parent_device_id: null });
                                        }
                                        await updateSotDevice(device.id, { bay_role: null });
                                        await loadDevices();
                                      } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                    }}
                                    style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: "transparent", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 12, borderRadius: 4 }}
                                    onMouseEnter={(e) => (e.currentTarget.style.background = "#334155")}
                                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                  >
                                    Clear Role
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                        {/* Install button - only for Frame/Holder devices */}
                        {isParent && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setInstallBayDeviceId(device.id);
                            }}
                            style={{
                              padding: "4px 8px",
                              borderRadius: 4,
                              border: "none",
                              background: "#1e40af",
                              color: "#93c5fd",
                              cursor: "pointer",
                              fontSize: 11,
                              marginLeft: 4,
                            }}
                            title={isFrame ? "Install cards into this frame" : isBay ? "Install cards and modules into this bay" : "Install modules into this holder"}
                          >
                            Install
                          </button>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Install Device Modal - links existing card/module devices to parent */}
              {installBayDeviceId && (() => {
                const parentDev = devices.find((d) => d.id === installBayDeviceId);
                const parentBayRole = parentDev?.bay_role;
                const isFrameParent = parentBayRole === "frame";
                const isBayParent = parentBayRole === "bay";
                // Frame accepts cards, Holder accepts modules, Bay accepts both
                const acceptedRole = isBayParent ? "card_or_module" : isFrameParent ? "card" : "module";
                const acceptedLabel = isBayParent ? "Cards & Modules" : isFrameParent ? "Cards" : "Modules";
                // Available devices: matching bay_role, not already installed in another parent
                const installedDevices = devices.filter((d) => d.parent_device_id === installBayDeviceId);
                const capacity = parentDev?.bay_capacity || 0;
                const isFull = capacity > 0 && installedDevices.length >= capacity;
                const availableDevices = devices.filter(
                  (d) => (isBayParent ? (d.bay_role === "card" || d.bay_role === "module") : d.bay_role === acceptedRole) && !d.parent_device_id && d.id !== installBayDeviceId
                );
                return (
                  <div
                    style={{
                      position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "grid",
                      placeItems: "center", zIndex: 10001,
                    }}
                    onClick={() => setInstallBayDeviceId(null)}
                  >
                    <div
                      style={{
                        background: "#0b1220", border: "1px solid #26324b", borderRadius: 12,
                        padding: 20, width: 520, maxHeight: "70vh", overflowY: "auto",
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
                        <h3 style={{ margin: 0, color: "#e2e8f0" }}>
                          Install {acceptedLabel} into {parentDev?.name}
                          {capacity > 0 && (
                            <span style={{ fontSize: 13, color: isFull ? "#ef4444" : "#64748b", marginLeft: 8 }}>
                              ({installedDevices.length}/{capacity})
                            </span>
                          )}
                        </h3>
                        <button
                          onClick={() => setInstallBayDeviceId(null)}
                          style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 18 }}
                        >
                          ✕
                        </button>
                      </div>

                      {/* Currently installed */}
                      {installedDevices.length > 0 && (
                        <div style={{ marginBottom: 16 }}>
                          <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>
                            Currently Installed ({installedDevices.length})
                          </div>
                          {installedDevices.map((child) => (
                            <div
                              key={child.id}
                              style={{
                                padding: "8px 14px", marginBottom: 4, background: "#1e293b",
                                borderRadius: 6, display: "flex", justifyContent: "space-between",
                                alignItems: "center",
                              }}
                            >
                              <div>
                                <span style={{ color: "#e2e8f0", fontSize: 13 }}>{child.name}</span>
                                <span style={{ color: "#64748b", fontSize: 11, marginLeft: 8 }}>
                                  {child.device_type?.manufacturer?.name} {child.device_type?.model}
                                </span>
                              </div>
                              <button
                                onClick={async () => {
                                  try {
                                    await updateSotDevice(child.id, { parent_device_id: null });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed"); }
                                }}
                                style={{
                                  padding: "4px 8px", borderRadius: 4, border: "none",
                                  background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11,
                                }}
                              >
                                Uninstall
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Available devices to install */}
                      <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>
                        Available {acceptedLabel} ({availableDevices.length})
                      </div>
                      {availableDevices.length === 0 ? (
                        <div style={{ color: "#64748b", textAlign: "center", padding: 20 }}>
                          No {acceptedLabel.toLowerCase()} available. Mark devices as {acceptedRole === "card_or_module" ? "Card or Module" : acceptedRole === "card" ? "Card" : "Module"} first.
                        </div>
                      ) : (
                        <div>
                          {availableDevices.map((avail) => (
                            <div
                              key={avail.id}
                              style={{
                                padding: "8px 14px", marginBottom: 4, background: "#1e293b",
                                borderRadius: 6, display: "flex", justifyContent: "space-between",
                                alignItems: "center",
                              }}
                            >
                              <div>
                                <span style={{ color: "#e2e8f0", fontSize: 13 }}>{avail.name}</span>
                                <span style={{ color: "#64748b", fontSize: 11, marginLeft: 8 }}>
                                  {avail.device_type?.manufacturer?.name} {avail.device_type?.model}
                                </span>
                              </div>
                              <button
                                disabled={isFull}
                                onClick={async () => {
                                  try {
                                    await updateSotDevice(avail.id, { parent_device_id: parentDev!.id });
                                    await loadDevices();
                                  } catch (err: any) { showAlert("Error", err?.message || "Failed to install"); }
                                }}
                                style={{
                                  padding: "4px 8px", borderRadius: 4, border: "none",
                                  background: isFull ? "#334155" : "#14532d",
                                  color: isFull ? "#64748b" : "#86efac",
                                  cursor: isFull ? "not-allowed" : "pointer", fontSize: 11,
                                }}
                              >
                                Install
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
              {/* Cross-site Import Modal */}
              {showImportFromSite && (() => {
                const otherSites = sites.filter((s) => s.id !== projectSotdbSiteId);
                const currentSiteName = sites.find((s) => s.id === selectedSite)?.name || "current site";
                const importFl = importFilterText.toLowerCase();
                const filteredImportDevices = importFl
                  ? importSiteDevices.filter((d) =>
                      (d.name + " " + (d.device_type?.model || "") + " " + (d.device_type?.manufacturer?.name || "") + " " + (d.role?.name || "")).toLowerCase().includes(importFl)
                    )
                  : importSiteDevices;
                return (
                  <div
                    style={{
                      position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "grid",
                      placeItems: "center", zIndex: 10001,
                    }}
                    onClick={() => { setShowImportFromSite(false); setImportSiteId(null); setImportSiteDevices([]); setImportSelectedIds(new Set()); setImportFilterText(""); }}
                  >
                    <div
                      style={{
                        background: "#0b1220", border: "1px solid #26324b", borderRadius: 12,
                        padding: 20, width: 700, maxHeight: "80vh", display: "flex", flexDirection: "column",
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                        <h3 style={{ margin: 0, color: "#e2e8f0" }}>
                          Import Devices into {currentSiteName}
                        </h3>
                        <button
                          onClick={() => { setShowImportFromSite(false); setImportSiteId(null); setImportSiteDevices([]); setImportSelectedIds(new Set()); setImportFilterText(""); }}
                          style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 18 }}
                        >
                          ✕
                        </button>
                      </div>

                      {/* Source site selector */}
                      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
                        <label style={{ color: "#94a3b8", fontSize: 13, whiteSpace: "nowrap" }}>Source site:</label>
                        <select
                          value={importSiteId || ""}
                          onChange={(e) => {
                            const siteId = e.target.value ? Number(e.target.value) : null;
                            setImportSiteId(siteId);
                            setImportSelectedIds(new Set());
                            setImportFilterText("");
                            if (siteId) loadImportSiteDevices(siteId);
                            else setImportSiteDevices([]);
                          }}
                          style={{
                            flex: 1,
                            padding: "6px 10px",
                            background: "#1e293b",
                            border: "1px solid #334155",
                            borderRadius: 6,
                            color: "#e2e8f0",
                            fontSize: 13,
                          }}
                        >
                          <option value="">-- Select a site --</option>
                          {otherSites.map((site) => (
                            <option key={site.id} value={site.id}>
                              {site.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {importSiteId && (
                        <>
                          {/* Filter input */}
                          <input
                            placeholder="Filter devices..."
                            value={importFilterText}
                            onChange={(e) => setImportFilterText(e.target.value)}
                            style={{
                              width: "100%",
                              padding: "8px 12px",
                              background: "#0f172a",
                              border: "1px solid #334155",
                              borderRadius: 6,
                              color: "#e2e8f0",
                              fontSize: 13,
                              marginBottom: 12,
                              boxSizing: "border-box",
                            }}
                          />

                          {/* Select all / clear controls */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                            <span style={{ color: "#94a3b8", fontSize: 12 }}>
                              {importSiteDevices.length} device{importSiteDevices.length !== 1 ? "s" : ""} available
                              {importSelectedIds.size > 0 && (
                                <span style={{ color: "#60a5fa", marginLeft: 8 }}>
                                  ({importSelectedIds.size} selected)
                                </span>
                              )}
                            </span>
                            <div style={{ display: "flex", gap: 8 }}>
                              <button
                                onClick={() => setImportSelectedIds(new Set(filteredImportDevices.map((d) => d.id)))}
                                style={{ padding: "4px 10px", borderRadius: 4, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 11 }}
                              >
                                Select All
                              </button>
                              {importSelectedIds.size > 0 && (
                                <button
                                  onClick={() => setImportSelectedIds(new Set())}
                                  style={{ padding: "4px 10px", borderRadius: 4, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 11 }}
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Device list with checkboxes */}
                          <div style={{ flex: 1, overflowY: "auto", maxHeight: "45vh", border: "1px solid #334155", borderRadius: 6, background: "#0f172a" }}>
                            {filteredImportDevices.length === 0 ? (
                              <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                                {importSiteDevices.length === 0 ? "No devices found in this site." : "No devices match the filter."}
                              </div>
                            ) : (
                              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                <thead>
                                  <tr style={{ borderBottom: "1px solid #334155" }}>
                                    <th style={{ width: 40, padding: 8, textAlign: "center" }}>
                                      <input
                                        type="checkbox"
                                        checked={filteredImportDevices.length > 0 && filteredImportDevices.every((d) => importSelectedIds.has(d.id))}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setImportSelectedIds(new Set(filteredImportDevices.map((d) => d.id)));
                                          } else {
                                            setImportSelectedIds(new Set());
                                          }
                                        }}
                                        style={{ cursor: "pointer" }}
                                      />
                                    </th>
                                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Role</th>
                                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Location</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {filteredImportDevices.map((device) => (
                                    <tr
                                      key={device.id}
                                      onClick={() => {
                                        setImportSelectedIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(device.id)) next.delete(device.id);
                                          else next.add(device.id);
                                          return next;
                                        });
                                      }}
                                      style={{
                                        borderBottom: "1px solid #1e293b",
                                        cursor: "pointer",
                                        background: importSelectedIds.has(device.id) ? "#1e3a5f" : "transparent",
                                      }}
                                    >
                                      <td style={{ padding: 8, textAlign: "center" }}>
                                        <input
                                          type="checkbox"
                                          checked={importSelectedIds.has(device.id)}
                                          onChange={() => {}}
                                          style={{ cursor: "pointer", pointerEvents: "none" }}
                                        />
                                      </td>
                                      <td style={{ padding: 8, color: "#e2e8f0" }}>{device.name}</td>
                                      <td style={{ padding: 8, color: "#60a5fa" }}>
                                        {device.device_type?.manufacturer?.name} {device.device_type?.model}
                                      </td>
                                      <td style={{ padding: 8 }}>
                                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                          {device.role?.color && (
                                            <div style={{ width: 10, height: 10, borderRadius: 2, background: `#${device.role.color}` }} />
                                          )}
                                          <span style={{ color: "#94a3b8" }}>{device.role?.name || "-"}</span>
                                        </span>
                                      </td>
                                      <td style={{ padding: 8, color: "#64748b" }}>{device.location?.name || "-"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </>
                      )}

                      {/* Action buttons */}
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                        <button
                          onClick={() => { setShowImportFromSite(false); setImportSiteId(null); setImportSiteDevices([]); setImportSelectedIds(new Set()); setImportFilterText(""); }}
                          style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleImportDevices}
                          disabled={importSelectedIds.size === 0 || importingDevices}
                          style={{
                            padding: "8px 16px",
                            borderRadius: 6,
                            border: "none",
                            background: importSelectedIds.size > 0 && !importingDevices ? "#6366f1" : "#475569",
                            color: "#fff",
                            cursor: importSelectedIds.size > 0 && !importingDevices ? "pointer" : "not-allowed",
                            fontSize: 13,
                          }}
                        >
                          {importingDevices
                            ? "Importing..."
                            : `Import ${importSelectedIds.size > 0 ? importSelectedIds.size : ""} Device${importSelectedIds.size !== 1 ? "s" : ""}`}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {filteredDevices.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No devices match the filter." : "No devices found. Click \"Add Device\" to create one."}
                </div>
              )}
            </div>
          )}

          {/* Licenses Catalog Tab */}
          {activeTab === "licenses" && (
            <div onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>
                    Licenses{" "}
                    <span style={{ color: "#64748b", fontWeight: 400 }}>({licenseCatalog.length})</span>
                  </h3>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("license", selectedIds, loadLicenseCatalog)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#ef4444", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete Selected ({selectedIds.size})
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && licenseCatalog.length > 0 && (
                    <button onClick={() => selectAll(licenseCatalog.map((l) => l.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => setShowCreateForm(!showCreateForm)}
                    style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#22c55e", color: "#fff", cursor: "pointer", fontSize: 13 }}
                  >
                    + Add License
                  </button>
                </div>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.5fr", gap: 12, marginBottom: 12 }}>
                    <input
                      placeholder="Product code"
                      value={createFormData.product_code || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, product_code: e.target.value })}
                      style={{ padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                    />
                    <input
                      placeholder="Model"
                      value={createFormData.model || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, model: e.target.value })}
                      style={{ padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                    />
                    <input
                      placeholder="License name *"
                      value={createFormData.license_name || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, license_name: e.target.value })}
                      style={{ padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.license_name}
                      style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: createFormData.license_name ? "#3b82f6" : "#475569", color: "#fff", cursor: createFormData.license_name ? "pointer" : "not-allowed" }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => { setShowCreateForm(false); setCreateFormData({}); }}
                      style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer" }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by name, product code, model..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>License Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Product Code</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Model</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const fl = tabFilterText.toLowerCase();
                    const filtered = licenseCatalog.filter((l) =>
                      !fl ||
                      l.license_name.toLowerCase().includes(fl) ||
                      (l.product_code || "").toLowerCase().includes(fl) ||
                      (l.model || "").toLowerCase().includes(fl)
                    );
                    return filtered.length > 0 ? (
                      filtered.map((lic) => (
                        <tr
                          key={lic.id}
                          style={{ borderBottom: "1px solid #1e293b", cursor: "pointer", background: selectedIds.has(lic.id) ? "rgba(59,130,246,0.15)" : "transparent" }}
                          onClick={(e) => { if (e.shiftKey) { e.preventDefault(); toggleSelect(lic.id, e.ctrlKey || e.metaKey); } }}
                        >
                          <td style={{ padding: 8, color: "#e2e8f0", fontSize: 13 }}>{lic.license_name}</td>
                          <td style={{ padding: 8, color: "#94a3b8", fontSize: 13 }}>{lic.product_code || "—"}</td>
                          <td style={{ padding: 8, color: "#94a3b8", fontSize: 13 }}>{lic.model || "—"}</td>
                          <td style={{ padding: 8, textAlign: "right" }}>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDelete("license", lic.id); }}
                              style={{ padding: "4px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                          {fl ? "No licenses match the filter." : "No licenses found. Click \"Add License\" to create one."}
                        </td>
                      </tr>
                    );
                  })()}
                </tbody>
              </table>
            </div>
          )}

          {/* Network Switches Tab */}
          {/* Interfaces & Ports Tab */}
          {activeTab === "interfaces-ports" && (
            <div onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>
                    Interfaces & Ports ({interfaces.length + rearPorts.length + frontPorts.length})
                  </h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={handleBulkDeleteInterfacesAndPorts}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && (interfaces.length + rearPorts.length + frontPorts.length) > 0 && (
                    <button onClick={() => selectAll([...interfaces.map((i) => i.id), ...rearPorts.map((r) => r.id), ...frontPorts.map((f) => f.id)])} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      const ok = await showConfirm("Purge Ghost Ports", "Remove all interfaces and ports whose parent device no longer exists in the database?");
                      if (!ok) return;
                      setLoading(true);
                      try {
                        const result = await cleanupGhostPorts();
                        if (result.total_deleted > 0) {
                          await loadInterfaces();
                          await loadRearPorts();
                          await loadFrontPorts();
                          showAlert("Ghost Ports Purged", `Removed ${result.deleted_interfaces} interface(s), ${result.deleted_rear_ports} rear port(s), ${result.deleted_front_ports} front port(s).`);
                        } else {
                          showAlert("No Ghost Ports", "No orphaned ports found.");
                        }
                        setError(null);
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setLoading(false);
                      }
                    }}
                    style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #dc2626", background: "transparent", color: "#f87171", cursor: "pointer", fontSize: 13 }}
                  >
                    Purge Ghosts
                  </button>
                  <button
                    onClick={() => {
                      setShowCreateForm(!showCreateForm);
                      setCreateFormData({ _portKind: "video" });
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Interface / Port
                  </button>
                </div>
              </div>

              {/* Device Filter */}
              <div style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "center" }}>
                <label style={{ color: "#94a3b8", fontSize: 12 }}>Filter by Device:</label>
                <select
                  value={selectedDeviceFilter ?? ""}
                  onChange={(e) => setSelectedDeviceFilter(e.target.value ? parseInt(e.target.value) : null)}
                  style={{
                    padding: "6px 12px",
                    background: "#0f172a",
                    border: "1px solid #334155",
                    borderRadius: 6,
                    color: "#e2e8f0",
                    fontSize: 13,
                  }}
                >
                  <option value="">All Devices</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <input
                placeholder="Filter by port name, type..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              {/* Create Form */}
              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ color: "#94a3b8", fontSize: 12 }}>Port Kind</label>
                    <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                      {/* Leonardo signal-kind port kinds */}
                      {SIGNAL_PORT_KINDS.map((k) => (
                        <button
                          key={k}
                          onClick={() => setCreateFormData({ ...createFormData, _portKind: k, type: "" })}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 4,
                            border: createFormData._portKind === k ? `1px solid ${PORT_KIND_COLORS[k]}` : "1px solid transparent",
                            background: createFormData._portKind === k ? PORT_KIND_COLORS[k] + "30" : "#1e293b",
                            color: createFormData._portKind === k ? "#fff" : "#94a3b8",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                        >
                          {PORT_KIND_LABELS[k]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Device</label>
                      <select
                        value={createFormData.device_id || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, device_id: parseInt(e.target.value) })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select device</option>
                        {devices.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Name</label>
                      <input
                        placeholder="Port name"
                        value={createFormData.name || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, name: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Type</label>
                      <select
                        value={createFormData.type || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, type: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select type</option>
                        {getPortTypeOptions(createFormData._portKind || "interface").map((t: { value: string; label: string }) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Direction</label>
                      <select
                        value={createFormData.direction || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, direction: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select direction</option>
                        <option value="IN">IN</option>
                        <option value="OUT">OUT</option>
                        <option value="BIDI">BIDI</option>
                      </select>
                    </div>
                    {createFormData._portKind === "rear_port" && (
                      <div>
                        <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Positions</label>
                        <input
                          type="number"
                          min={1}
                          value={createFormData.positions || 1}
                          onChange={(e) => setCreateFormData({ ...createFormData, positions: parseInt(e.target.value) || 1 })}
                          style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                        />
                      </div>
                    )}
                    <div style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Description (optional)</label>
                      <input
                        placeholder="Description"
                        value={createFormData.description || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, description: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.device_id || !createFormData.name || !createFormData.type}
                      style={{
                        padding: "6px 12px", borderRadius: 6, border: "none",
                        background: createFormData.device_id && createFormData.name && createFormData.type ? "#22c55e" : "#475569",
                        color: "#fff", cursor: createFormData.device_id && createFormData.name && createFormData.type ? "pointer" : "not-allowed", fontSize: 13,
                      }}
                    >
                      Create
                    </button>
                    <button
                      onClick={() => { setShowCreateForm(false); setCreateFormData({}); }}
                      style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Interfaces Section (only non-signal-kind interfaces) */}
              {(() => {
                const plainInterfaces = interfaces.filter((i) => !i.kind || i.kind === "interface");
                const filtered = fl ? plainInterfaces.filter((i) => (i.name + " " + i.type + " " + (i.label || "") + " " + (i.device?.name || "") + " " + (i.direction || "")).toLowerCase().includes(fl)) : plainInterfaces;
                // Sort: device name asc → IN before OUT → port name natural order
                const sorted = [...filtered].sort((a, b) => {
                  const devA = (a.device?.name || "").toLowerCase();
                  const devB = (b.device?.name || "").toLowerCase();
                  if (devA !== devB) return devA.localeCompare(devB);
                  const dirOrder = (d: string | null | undefined) => d === "IN" ? 0 : d === "OUT" ? 1 : 2;
                  const dirDiff = dirOrder(a.direction) - dirOrder(b.direction);
                  if (dirDiff !== 0) return dirDiff;
                  return a.name.localeCompare(b.name, undefined, { numeric: true });
                });
                return sorted.length > 0 ? (
                  <div style={{ marginBottom: 24 }}>
                    <h4 style={{ color: PORT_KIND_COLORS.interface, margin: "0 0 8px", fontSize: 14 }}>Interfaces ({plainInterfaces.length})</h4>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #334155" }}>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Direction</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Enabled</th>
                          <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sorted.map((iface) => (
                          <tr
                            key={iface.id}
                            onClick={(e) => toggleSelect(iface.id, e.ctrlKey || e.metaKey, e.shiftKey, sorted.map((i) => i.id))}
                            style={{
                              borderBottom: "1px solid #1e293b",
                              cursor: "pointer",
                              background: selectedIds.has(iface.id) ? "#1e3a5f" : "transparent",
                            }}
                          >
                            <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{iface.name}</td>
                            <td style={{ padding: 8, color: iface.device ? "#64748b" : "#f87171" }}>{iface.device?.name || `#${iface.device_id} (orphaned)`}</td>
                            <td style={{ padding: 8, color: iface.direction === "IN" ? "#22d3ee" : iface.direction === "OUT" ? "#f97316" : "#64748b", fontWeight: 500, fontSize: 12 }}>{iface.direction || "—"}</td>
                            <td style={{ padding: 8, color: "#64748b" }}>{resolvePortTypeLabel(iface.type)}</td>
                            <td style={{ padding: 8, color: iface.enabled ? "#22c55e" : "#ef4444" }}>{iface.enabled ? "Yes" : "No"}</td>
                            <td style={{ padding: 8, textAlign: "right" }}>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleEditInterface(iface); }}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                              >
                                Edit
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDelete("interface", iface.id); }}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null;
              })()}

              {/* Rear Ports Section */}
              {rearPorts.length > 0 && (() => {
                const filteredRear = fl ? rearPorts.filter((r) => (r.name + " " + r.type + " " + (r.label || "") + " " + (r.device?.name || "") + " " + (r.direction || "")).toLowerCase().includes(fl)) : rearPorts;
                const sortedRear = [...filteredRear].sort((a, b) => {
                  const devA = (a.device?.name || "").toLowerCase();
                  const devB = (b.device?.name || "").toLowerCase();
                  if (devA !== devB) return devA.localeCompare(devB);
                  const dirOrder = (d: string | null | undefined) => d === "IN" ? 0 : d === "OUT" ? 1 : 2;
                  const dirDiff = dirOrder(a.direction) - dirOrder(b.direction);
                  if (dirDiff !== 0) return dirDiff;
                  return a.name.localeCompare(b.name, undefined, { numeric: true });
                });
                return sortedRear.length > 0 ? (
                <div style={{ marginBottom: 24 }}>
                  <h4 style={{ color: "#a855f7", margin: "0 0 8px", fontSize: 14 }}>Rear Ports ({rearPorts.length})</h4>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #334155" }}>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Direction</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Positions</th>
                        <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedRear.map((rp) => (
                        <tr
                          key={rp.id}
                          onClick={(e) => toggleSelect(rp.id, e.ctrlKey || e.metaKey, e.shiftKey, sortedRear.map((r) => r.id))}
                          style={{
                            borderBottom: "1px solid #1e293b",
                            cursor: "pointer",
                            background: selectedIds.has(rp.id) ? "#1e3a5f" : "transparent",
                          }}
                        >
                          <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{rp.name}</td>
                          <td style={{ padding: 8, color: rp.device ? "#64748b" : "#f87171" }}>{rp.device?.name || `#${rp.device_id} (orphaned)`}</td>
                          <td style={{ padding: 8, color: rp.direction === "IN" ? "#22d3ee" : rp.direction === "OUT" ? "#f97316" : "#64748b", fontWeight: 500, fontSize: 12 }}>{rp.direction || "—"}</td>
                          <td style={{ padding: 8, color: "#64748b" }}>{resolvePortTypeLabel(rp.type)}</td>
                          <td style={{ padding: 8, color: "#64748b" }}>{rp.positions}</td>
                          <td style={{ padding: 8, textAlign: "right" }}>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleEditRearPort(rp); }}
                              style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                            >
                              Edit
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDelete("rear-port", rp.id); }}
                              style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                ) : null;
              })()}

              {/* Front Ports Section */}
              {frontPorts.length > 0 && (() => {
                const filteredFront = fl ? frontPorts.filter((f) => (f.name + " " + f.type + " " + (f.label || "") + " " + (f.device?.name || "") + " " + (f.direction || "")).toLowerCase().includes(fl)) : frontPorts;
                const sortedFront = [...filteredFront].sort((a, b) => {
                  const devA = (a.device?.name || "").toLowerCase();
                  const devB = (b.device?.name || "").toLowerCase();
                  if (devA !== devB) return devA.localeCompare(devB);
                  const dirOrder = (d: string | null | undefined) => d === "IN" ? 0 : d === "OUT" ? 1 : 2;
                  const dirDiff = dirOrder(a.direction) - dirOrder(b.direction);
                  if (dirDiff !== 0) return dirDiff;
                  return a.name.localeCompare(b.name, undefined, { numeric: true });
                });
                return sortedFront.length > 0 ? (
                <div style={{ marginBottom: 24 }}>
                  <h4 style={{ color: "#f97316", margin: "0 0 8px", fontSize: 14 }}>Front Ports ({frontPorts.length})</h4>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #334155" }}>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Direction</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Rear Port</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Label</th>
                        <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Description</th>
                        <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedFront.map((fp) => (
                        <tr
                          key={fp.id}
                          onClick={(e) => toggleSelect(fp.id, e.ctrlKey || e.metaKey, e.shiftKey, sortedFront.map((f) => f.id))}
                          style={{
                            borderBottom: "1px solid #1e293b",
                            cursor: "pointer",
                            background: selectedIds.has(fp.id) ? "#1e3a5f" : "transparent",
                          }}
                        >
                          <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{fp.name}</td>
                          <td style={{ padding: 8, color: fp.device ? "#64748b" : "#f87171" }}>{fp.device?.name || `#${fp.device_id} (orphaned)`}</td>
                          <td style={{ padding: 8, color: fp.direction === "IN" ? "#22d3ee" : fp.direction === "OUT" ? "#f97316" : "#64748b", fontWeight: 500, fontSize: 12 }}>{fp.direction || "—"}</td>
                          <td style={{ padding: 8, color: "#64748b" }}>{resolvePortTypeLabel(fp.type)}</td>
                          <td style={{ padding: 8, color: "#64748b" }}>{fp.rear_port_id ? `#${fp.rear_port_id}` : "—"}</td>
                          <td style={{ padding: 8, textAlign: "right" }}>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleEditFrontPort(fp); }}
                              style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                            >
                              Edit
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDelete("front-port", fp.id); }}
                              style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                ) : null;
              })()}

              {/* Signal-Kind Port Sections */}
              {SIGNAL_PORT_KINDS.map((sk) => {
                const kindPorts = interfaces.filter((i) => i.kind === sk);
                const filtered = fl ? kindPorts.filter((i) => (i.name + " " + i.type + " " + (i.label || "") + " " + (i.device?.name || "") + " " + (i.direction || "")).toLowerCase().includes(fl)) : kindPorts;
                if (filtered.length === 0) return null;
                // Sort: device name asc → IN before OUT → port name natural order
                const sorted = [...filtered].sort((a, b) => {
                  const devA = (a.device?.name || "").toLowerCase();
                  const devB = (b.device?.name || "").toLowerCase();
                  if (devA !== devB) return devA.localeCompare(devB);
                  const dirOrder = (d: string | null | undefined) => d === "IN" ? 0 : d === "OUT" ? 1 : 2;
                  const dirDiff = dirOrder(a.direction) - dirOrder(b.direction);
                  if (dirDiff !== 0) return dirDiff;
                  return a.name.localeCompare(b.name, undefined, { numeric: true });
                });
                return (
                  <div key={sk} style={{ marginBottom: 24 }}>
                    <h4 style={{ color: PORT_KIND_COLORS[sk], margin: "0 0 8px", fontSize: 14 }}>
                      {PORT_KIND_LABELS[sk]} Ports ({kindPorts.length})
                    </h4>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #334155" }}>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Direction</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Enabled</th>
                          <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sorted.map((iface) => (
                          <tr
                            key={iface.id}
                            onClick={(e) => toggleSelect(iface.id, e.ctrlKey || e.metaKey, e.shiftKey, sorted.map((i) => i.id))}
                            style={{
                              borderBottom: "1px solid #1e293b",
                              cursor: "pointer",
                              background: selectedIds.has(iface.id) ? "#1e3a5f" : "transparent",
                            }}
                          >
                            <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{iface.name}</td>
                            <td style={{ padding: 8, color: iface.device ? "#64748b" : "#f87171" }}>{iface.device?.name || `#${iface.device_id} (orphaned)`}</td>
                            <td style={{ padding: 8, color: iface.direction === "IN" ? "#22d3ee" : iface.direction === "OUT" ? "#f97316" : "#64748b", fontWeight: 500, fontSize: 12 }}>{iface.direction || "—"}</td>
                            <td style={{ padding: 8, color: "#64748b" }}>{resolvePortTypeLabel(iface.type)}</td>
                            <td style={{ padding: 8, color: iface.enabled ? "#22c55e" : "#ef4444" }}>{iface.enabled ? "Yes" : "No"}</td>
                            <td style={{ padding: 8, textAlign: "right" }}>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleEditInterface(iface); }}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                              >
                                Edit
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDelete("interface", iface.id); }}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}

              {/* Catch-all section for interfaces with unrecognized kind values */}
              {(() => {
                const knownKinds = new Set<string | null | undefined>(["interface", null, undefined, "", ...SIGNAL_PORT_KINDS]);
                const unknownKindPorts = interfaces.filter((i) => i.kind != null && i.kind !== "" && !knownKinds.has(i.kind));
                const filtered = fl ? unknownKindPorts.filter((i) => (i.name + " " + i.type + " " + (i.label || "") + " " + (i.device?.name || "")).toLowerCase().includes(fl)) : unknownKindPorts;
                return filtered.length > 0 ? (
                  <div style={{ marginBottom: 24 }}>
                    <h4 style={{ color: "#f87171", margin: "0 0 8px", fontSize: 14 }}>Unrecognized Ports ({unknownKindPorts.length})</h4>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #334155" }}>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Kind</th>
                          <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Label</th>
                          <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((iface) => (
                          <tr
                            key={iface.id}
                            onClick={(e) => toggleSelect(iface.id, e.ctrlKey || e.metaKey, e.shiftKey, unknownKindPorts.map((i) => i.id))}
                            style={{
                              borderBottom: "1px solid #1e293b",
                              cursor: "pointer",
                              background: selectedIds.has(iface.id) ? "#1e3a5f" : "transparent",
                            }}
                          >
                            <td style={{ padding: 8, color: "#e2e8f0", fontWeight: 500 }}>{iface.name}</td>
                            <td style={{ padding: 8, color: iface.device ? "#64748b" : "#f87171" }}>{iface.device?.name || `#${iface.device_id} (orphaned)`}</td>
                            <td style={{ padding: 8, color: "#64748b" }}>{resolvePortTypeLabel(iface.type)}</td>
                            <td style={{ padding: 8, color: "#f87171" }}>{iface.kind}</td>
                            <td style={{ padding: 8, color: "#64748b" }}>{iface.label || "—"}</td>
                            <td style={{ padding: 8, textAlign: "right" }}>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDelete("interface", iface.id); }}
                                style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null;
              })()}

              {interfaces.length === 0 && rearPorts.length === 0 && frontPorts.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No interfaces or ports found. Create some using the button above.
                </div>
              )}
            </div>
          )}

          {/* Cables Tab */}
          {activeTab === "cables" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Cables ({filteredCables.length})</h3>
                  {selectedIds.size > 0 && (
                    <span style={{ color: "#60a5fa", fontSize: 13 }}>{selectedIds.size} selected</span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => handleBulkDelete("cable", selectedIds, loadCables)}
                        style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 13 }}
                      >
                        Delete {selectedIds.size} Selected
                      </button>
                      {/* Bulk length editing */}
                      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                        <input
                          type="number"
                          placeholder="Length"
                          value={bulkCableLength}
                          onChange={(e) => setBulkCableLength(e.target.value)}
                          style={{ width: 70, padding: "5px 8px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0", fontSize: 12 }}
                        />
                        <select
                          value={bulkCableLengthUnit}
                          onChange={(e) => setBulkCableLengthUnit(e.target.value)}
                          style={{ padding: "5px 6px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0", fontSize: 12 }}
                        >
                          <option value="m">m</option>
                          <option value="cm">cm</option>
                          <option value="ft">ft</option>
                          <option value="in">in</option>
                        </select>
                        <button
                          onClick={async () => {
                            if (!bulkCableLength) {
                              setError("Enter a length value first");
                              return;
                            }
                            const len = parseFloat(bulkCableLength);
                            if (isNaN(len) || selectedIds.size === 0) return;
                            setLoading(true);
                            try {
                              for (const cableId of selectedIds) {
                                await updateSotCable(cableId, { length: len, length_unit: bulkCableLengthUnit });
                              }
                              setBulkCableLength("");
                              await loadCables();
                            } catch (e: any) {
                              setError(e.message);
                            } finally {
                              setLoading(false);
                            }
                          }}
                          style={{
                            padding: "5px 10px", borderRadius: 6, border: "none",
                            background: "#1e40af",
                            color: "#fff", cursor: "pointer", fontSize: 12,
                          }}
                        >
                          Set Length ({selectedIds.size})
                        </button>
                      </div>
                      <button onClick={clearSelection} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                        Clear
                      </button>
                    </>
                  )}
                  {selectedIds.size === 0 && cables.length > 0 && (
                    <button onClick={() => selectAll(cables.map((c) => c.id))} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}>
                      Select All
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setShowCreateForm(!showCreateForm);
                      setCreateFormData({ status: "connected", termination_a_type: "interface", termination_b_type: "interface" });
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "#22c55e",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    + Add Cable
                  </button>
                </div>
              </div>

              {/* Create Cable Form */}
              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <h4 style={{ color: "#e2e8f0", margin: "0 0 12px" }}>New Cable</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    {/* Side A */}
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Side A Type</label>
                      <select
                        value={createFormData.termination_a_type || "interface"}
                        onChange={(e) => setCreateFormData({ ...createFormData, termination_a_type: e.target.value, termination_a_id: "" })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="interface">Signal Port</option>
                        <option value="rear_port">Rear Port</option>
                        <option value="front_port">Front Port</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Side A Endpoint</label>
                      <select
                        value={createFormData.termination_a_id || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, termination_a_id: parseInt(e.target.value) })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select endpoint</option>
                        {(createFormData.termination_a_type === "rear_port" ? allRearPorts : createFormData.termination_a_type === "front_port" ? allFrontPorts : allInterfaces).map((ep: any) => (
                          <option key={ep.id} value={ep.id}>{ep.device?.name ? `${ep.device.name} / ` : ""}{ep.name}{ep.kind ? ` (${PORT_KIND_LABELS[ep.kind as PortKind] || ep.kind})` : ""}</option>
                        ))}
                      </select>
                    </div>
                    {/* Side B */}
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Side B Type</label>
                      <select
                        value={createFormData.termination_b_type || "interface"}
                        onChange={(e) => setCreateFormData({ ...createFormData, termination_b_type: e.target.value, termination_b_id: "" })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="interface">Signal Port</option>
                        <option value="rear_port">Rear Port</option>
                        <option value="front_port">Front Port</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Side B Endpoint</label>
                      <select
                        value={createFormData.termination_b_id || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, termination_b_id: parseInt(e.target.value) })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select endpoint</option>
                        {(createFormData.termination_b_type === "rear_port" ? allRearPorts : createFormData.termination_b_type === "front_port" ? allFrontPorts : allInterfaces).map((ep: any) => (
                          <option key={ep.id} value={ep.id}>{ep.device?.name ? `${ep.device.name} / ` : ""}{ep.name}{ep.kind ? ` (${PORT_KIND_LABELS[ep.kind as PortKind] || ep.kind})` : ""}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Cable Type</label>
                      <select
                        value={createFormData.type || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, type: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">Select type</option>
                        {(sotChoices?.cable_types || []).map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                        {/* Port types not already in cable_types */}
                        {(() => {
                          const cableVals = new Set((sotChoices?.cable_types || []).map((t) => t.value));
                          return [
                            ...(portTypeChoices?.video_port_types || []),
                            ...(portTypeChoices?.audio_port_types || []),
                            ...(portTypeChoices?.sync_port_types || []),
                            ...(portTypeChoices?.communication_port_types || []),
                            ...(portTypeChoices?.ip_port_types || []),
                            ...(portTypeChoices?.fiber_port_types || []),
                            ...(portTypeChoices?.control_port_types || []),
                            ...(portTypeChoices?.power_port_types || []),
                          ].filter((t) => !cableVals.has(t.value)).map((t) => (
                            <option key={t.value} value={t.value}>{t.label}</option>
                          ));
                        })()}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Label (optional)</label>
                      <input
                        placeholder="Cable label"
                        value={createFormData.label || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, label: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Status</label>
                      <select
                        value={createFormData.status || "connected"}
                        onChange={(e) => setCreateFormData({ ...createFormData, status: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="connected">Connected</option>
                        <option value="planned">Planned</option>
                        <option value="decommissioning">Decommissioning</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Color (hex, optional)</label>
                      <input
                        placeholder="e.g., ff0000"
                        value={createFormData.color || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, color: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Length</label>
                      <input
                        type="number"
                        placeholder="Length"
                        value={createFormData.length || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, length: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                    <div>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Length Unit</label>
                      <select
                        value={createFormData.length_unit || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, length_unit: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      >
                        <option value="">—</option>
                        <option value="m">Meters</option>
                        <option value="cm">Centimeters</option>
                        <option value="ft">Feet</option>
                        <option value="in">Inches</option>
                      </select>
                    </div>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Description (optional)</label>
                      <input
                        placeholder="Description"
                        value={createFormData.description || ""}
                        onChange={(e) => setCreateFormData({ ...createFormData, description: e.target.value })}
                        style={{ width: "100%", padding: "8px 12px", background: "#0f172a", border: "1px solid #334155", borderRadius: 6, color: "#e2e8f0" }}
                      />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={handleCreate}
                      disabled={!createFormData.termination_a_id || !createFormData.termination_b_id}
                      style={{
                        padding: "6px 12px", borderRadius: 6, border: "none",
                        background: createFormData.termination_a_id && createFormData.termination_b_id ? "#22c55e" : "#475569",
                        color: "#fff", cursor: createFormData.termination_a_id && createFormData.termination_b_id ? "pointer" : "not-allowed", fontSize: 13,
                      }}
                    >
                      Create Cable
                    </button>
                    <button
                      onClick={() => { setShowCreateForm(false); setCreateFormData({}); }}
                      style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 13 }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <input
                placeholder="Filter by label, type, status..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              {/* Cables Table */}
              {filteredCables.length > 0 && (() => {
                // Build lookup maps for resolving cable terminations to device/port names
                // Use ALL ports (unfiltered) so cables across devices resolve correctly
                const portLookup = new Map<string, { deviceName: string; portName: string; portKind: string; portType: string }>();
                for (const iface of allInterfaces) {
                  portLookup.set(`interface:${iface.id}`, {
                    deviceName: iface.device?.name || "?",
                    portName: iface.name,
                    portKind: PORT_KIND_LABELS[(iface.kind || "video") as PortKind] || iface.kind || "Port",
                    portType: iface.type || "",
                  });
                }
                for (const rp of allRearPorts) {
                  portLookup.set(`rear_port:${rp.id}`, {
                    deviceName: rp.device?.name || "?",
                    portName: rp.name,
                    portKind: PORT_KIND_LABELS[(rp.kind || "video") as PortKind] || rp.kind || "Port",
                    portType: rp.type || "",
                  });
                }
                for (const fp of allFrontPorts) {
                  portLookup.set(`front_port:${fp.id}`, {
                    deviceName: fp.device?.name || "?",
                    portName: fp.name,
                    portKind: PORT_KIND_LABELS[(fp.kind || "video") as PortKind] || fp.kind || "Port",
                    portType: fp.type || "",
                  });
                }
                // Resolve a port type value to its human-readable label
                const allTypeChoices = [
                  ...(sotChoices?.cable_types || []),
                  ...(portTypeChoices?.video_port_types || []),
                  ...(portTypeChoices?.audio_port_types || []),
                  ...(portTypeChoices?.sync_port_types || []),
                  ...(portTypeChoices?.communication_port_types || []),
                  ...(portTypeChoices?.ip_port_types || []),
                  ...(portTypeChoices?.fiber_port_types || []),
                  ...(portTypeChoices?.control_port_types || []),
                  ...(portTypeChoices?.power_port_types || []),
                  ...(portTypeChoices?.interface_types || []),
                  ...(portTypeChoices?.rear_port_types || []),
                  ...(portTypeChoices?.front_port_types || []),
                ];
                const resolveTypeLabel = (val: string | null | undefined): string => {
                  if (!val) return "—";
                  const match = allTypeChoices.find((t) => t.value === val);
                  return match ? match.label : val;
                };
                // Resolve port type for a cable from its connected endpoints
                const resolveCablePortType = (cable: SotCable): string => {
                  const entryA = portLookup.get(`${cable.termination_a_type}:${cable.termination_a_id}`);
                  if (entryA?.portType) return resolveTypeLabel(entryA.portType);
                  const entryB = portLookup.get(`${cable.termination_b_type}:${cable.termination_b_id}`);
                  if (entryB?.portType) return resolveTypeLabel(entryB.portType);
                  // Fall back to cable's own type if set
                  return resolveTypeLabel(cable.type);
                };
                // Detect UUID-like strings (hex-dash patterns used as port names from canvas)
                const looksLikeUuid = (s: string) => /^[0-9a-f]{6,}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{6,}$/i.test(s);
                // Build a name→portType lookup so we can resolve UUID port names from descriptions
                const portNameToType = new Map<string, string>();
                for (const iface of allInterfaces) {
                  if (iface.name && iface.type) portNameToType.set(iface.name, iface.type);
                }
                for (const rp of allRearPorts) {
                  if (rp.name && rp.type) portNameToType.set(rp.name, rp.type);
                }
                for (const fp of allFrontPorts) {
                  if (fp.name && fp.type) portNameToType.set(fp.name, fp.type);
                }
                const resolveTermination = (type: string, id: number, cable: SotCable, side: "a" | "b") => {
                  const entry = portLookup.get(`${type}:${id}`);
                  if (entry) {
                    // Show port type label instead of UUID port name
                    const displayName = (!entry.portName || looksLikeUuid(entry.portName))
                      ? (entry.portType ? resolveTypeLabel(entry.portType) : entry.portKind)
                      : entry.portName;
                    return `${entry.deviceName} / ${displayName}`;
                  }
                  // Fallback: parse cable.description which has "DeviceName > PortName — DeviceName > PortName"
                  if (cable.description) {
                    const parts = cable.description.split(" — ");
                    const part = side === "a" ? parts[0] : parts[1] || parts[0];
                    if (part && part.includes(">")) {
                      const trimmed = part.trim();
                      const [devName, portName] = trimmed.split(">").map((s) => s.trim());
                      if (devName && portName) {
                        // If portName is a UUID, resolve to port type label
                        if (looksLikeUuid(portName)) {
                          const pType = portNameToType.get(portName);
                          if (pType) return `${devName} / ${resolveTypeLabel(pType)}`;
                          // Fall back to cable's own type
                          if (cable.type) return `${devName} / ${resolveTypeLabel(cable.type)}`;
                          return `${devName} / Port`;
                        }
                        return `${devName} / ${portName}`;
                      }
                    }
                  }
                  if (id === 0) return "unresolved";
                  return `${type} #${id}`;
                };
                return (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #334155" }}>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>ID</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Label</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device A / Port</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device B / Port</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Status</th>
                      <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Length</th>
                      <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCables.map((cable) => (
                      <tr
                        key={cable.id}
                        onClick={(e) => toggleSelect(cable.id, e.ctrlKey || e.metaKey, e.shiftKey, filteredCables.map((c) => c.id))}
                        style={{
                          borderBottom: "1px solid #1e293b",
                          cursor: "pointer",
                          background: selectedIds.has(cable.id) ? "#1e3a5f" : "transparent",
                        }}
                      >
                        <td style={{ padding: 8, color: "#e2e8f0" }}>#{cable.id}</td>
                        <td style={{ padding: 8, color: "#e2e8f0" }}>{cable.label || "—"}</td>
                        <td style={{ padding: 8, color: "#64748b" }}>{resolveCablePortType(cable)}</td>
                        <td style={{ padding: 8, color: "#93c5fd", fontSize: 12 }}>
                          {resolveTermination(cable.termination_a_type, cable.termination_a_id, cable, "a")}
                        </td>
                        <td style={{ padding: 8, color: "#93c5fd", fontSize: 12 }}>
                          {resolveTermination(cable.termination_b_type, cable.termination_b_id, cable, "b")}
                        </td>
                        <td style={{ padding: 8 }}>
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: 4,
                              fontSize: 11,
                              background: cable.status === "connected" ? "#064e3b" : "#1e293b",
                              color: cable.status === "connected" ? "#34d399" : "#94a3b8",
                            }}
                          >
                            {cable.status}
                          </span>
                        </td>
                        <td style={{ padding: 8, color: "#64748b" }}>
                          {cable.length ? `${cable.length} ${cable.length_unit || ""}` : "—"}
                        </td>
                        <td style={{ padding: 8, textAlign: "right" }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleEditCable(cable); }}
                            style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#1e40af", color: "#fff", cursor: "pointer", fontSize: 11, marginRight: 4 }}
                          >
                            Edit
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDelete("cable", cable.id); }}
                            style={{ padding: "3px 8px", borderRadius: 4, border: "none", background: "#991b1b", color: "#fff", cursor: "pointer", fontSize: 11 }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                );
              })()}

              {filteredCables.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No cables match the filter." : "No cables found. Create a cable connection using the button above."}
                </div>
              )}
            </div>
          )}

          {activeTab === "network-switches" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Network Switch Designations</h3>
                </div>
                <button
                  onClick={() => setShowCreateForm(true)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 6,
                    border: "none",
                    background: "#4f46e5",
                    color: "#fff",
                    cursor: "pointer",
                    fontSize: 13,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  + Designate Device as Switch
                </button>
              </div>

              <div
                style={{
                  padding: 12,
                  marginBottom: 16,
                  background: "#1e3a5f",
                  borderRadius: 8,
                  border: "1px solid #2563eb30",
                  color: "#93c5fd",
                  fontSize: 13,
                }}
              >
                💡 Designate any device in your project as a network switch to enable IP/VLAN
                configuration in the Network Configurator Tool.
              </div>

              <input
                placeholder="Filter by device name, IP, status..."
                value={tabFilterText}
                onChange={(e) => setTabFilterText(e.target.value)}
                style={filterInputStyle}
              />

              {/* Network Switches Table */}
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Device Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Management IP</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>VLANs</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Ports Configured</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Status</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredNetworkSwitches.map((sw) => (
                    <tr key={sw.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{sw.device_name || sw.device_id}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{sw.management_ip || "—"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{sw.vlan_count || 0}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>
                        {sw.ports_configured || 0} / {sw.total_ports || 0}
                      </td>
                      <td style={{ padding: 8 }}>
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: 4,
                            fontSize: 11,
                            background: sw.status === "configured" ? "#064e3b" : "#1e293b",
                            color: sw.status === "configured" ? "#34d399" : "#94a3b8",
                          }}
                        >
                          {sw.status || "Pending"}
                        </span>
                      </td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => openNetworkConfigurator(sw.device_id)}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#4f46e5",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                            marginRight: 4,
                          }}
                          title="Configure in Network Tool"
                        >
                          Configure
                        </button>
                        <button
                          onClick={() => removeNetworkSwitch(sw.device_id)}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 4,
                            border: "none",
                            background: "#991b1b",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 11,
                          }}
                          title="Remove designation"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {filteredNetworkSwitches.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  {fl ? "No network switches match the filter." : "No network switches designated. Click \"Designate Device as Switch\" to begin."}
                </div>
              )}

              {/* Designation Form Modal */}
              {showCreateForm && (
                <div style={{ marginTop: 16, padding: 16, background: "#1e293b", borderRadius: 8 }}>
                  <h4 style={{ color: "#e2e8f0", margin: "0 0 12px" }}>Designate Device as Network Switch</h4>

                  <div style={{ marginBottom: 12 }}>
                    <label style={{ display: "block", color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>
                      Select Device
                    </label>
                    <select
                      value={selectedNetworkDeviceId || ""}
                      onChange={(e) => setSelectedNetworkDeviceId(e.target.value || null)}
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">— Select device —</option>
                      {devices.map((device) => (
                        <option key={device.id} value={device.id.toString()}>
                          {device.name || `Device ${device.id}`} ({device.role?.name || "Unknown role"})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div
                    style={{
                      padding: 8,
                      marginBottom: 12,
                      background: "#0f172a",
                      borderRadius: 4,
                      color: "#94a3b8",
                      fontSize: 12,
                    }}
                  >
                    ℹ️ Any device can be designated as a network switch. This enables IP/VLAN
                    configuration and NetBox export.
                  </div>

                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button
                      onClick={() => {
                        setShowCreateForm(false);
                        setSelectedNetworkDeviceId(null);
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #475569",
                        background: "transparent",
                        color: "#94a3b8",
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDesignateSwitch}
                      disabled={!selectedNetworkDeviceId}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: selectedNetworkDeviceId ? "#4f46e5" : "#475569",
                        color: "#fff",
                        cursor: selectedNetworkDeviceId ? "pointer" : "not-allowed",
                      }}
                    >
                      Designate as Switch
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {showExcelImport && (
        <ExcelImportModal
          isOpen={showExcelImport}
          onClose={() => setShowExcelImport(false)}
          onImportComplete={() => {
            setShowExcelImport(false);
            loadStats();
          }}
        />
      )}
      {showManualImport && (
        <ManualExcelRegistrationModal
          isOpen={showManualImport}
          onClose={() => setShowManualImport(false)}
          onComplete={() => {
            setShowManualImport(false);
            loadStats();
          }}
        />
      )}

      {/* Edit modal - persistent, only closes with X button */}
      <SotDbEditModal
        open={editModalOpen}
        onClose={closeEditModal}
        title={editModalTitle}
        fields={editModalFields}
        initialValues={editModalValues}
        onSubmit={editModalSubmit || (async () => {})}
        extraContent={editModalExtraContent}
      />

      {/* Device image crop modal */}
      <DeviceImageCropModal
        open={imageCropOpen}
        onClose={() => setImageCropOpen(false)}
        face={imageCropFace}
        uHeight={imageCropDeviceType?.u_height || 1}
        existingImageUrl={
          imageCropDeviceType?.[`${imageCropFace}_image` as keyof SotDeviceType]
            ? deviceTypeImageUrl(imageCropDeviceType!.id, imageCropFace)
            : null
        }
        onApply={async (blob) => {
          if (!imageCropDeviceType) return;
          setImageCropOpen(false);
          setImageUploadingFace(imageCropFace);
          try {
            await uploadDeviceTypeImage(imageCropDeviceType.id, imageCropFace, blob);
            await loadDeviceTypes();
          } catch (e: any) {
            showAlert(e.message || "Image upload failed");
          } finally {
            setImageUploadingFace(null);
          }
        }}
      />

      {/* Generic in-app alert/confirm modal */}
      {appModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10001,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(0,0,0,0.6)",
          }}
          onClick={() => closeAppModal(false)}
        >
          <div
            style={{
              background: "#1e293b",
              borderRadius: 12,
              padding: "24px 28px",
              maxWidth: 440,
              width: "90%",
              boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
              border: "1px solid #334155",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <span style={{ fontSize: 22 }}>{appModal.type === "confirm" ? "\u26A0" : "\u2139"}</span>
              <h3 style={{ margin: 0, color: appModal.type === "confirm" ? "#fbbf24" : "#60a5fa", fontSize: 16 }}>
                {appModal.title}
              </h3>
            </div>
            <p style={{ color: "#cbd5e1", fontSize: 14, margin: "0 0 20px", lineHeight: 1.5 }}>
              {appModal.message}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              {appModal.type === "confirm" ? (
                <>
                  <button
                    onClick={() => closeAppModal(false)}
                    style={{
                      padding: "8px 18px",
                      borderRadius: 6,
                      border: "1px solid #475569",
                      background: "transparent",
                      color: "#cbd5e1",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => closeAppModal(true)}
                    style={{
                      padding: "8px 18px",
                      borderRadius: 6,
                      border: "none",
                      background: "#dc2626",
                      color: "#fff",
                      cursor: "pointer",
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    Confirm
                  </button>
                </>
              ) : (
                <button
                  onClick={() => closeAppModal(false)}
                  style={{
                    padding: "8px 18px",
                    borderRadius: 6,
                    border: "none",
                    background: "#3b82f6",
                    color: "#fff",
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  OK
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rack deletion warning modal */}
      {rackDeleteWarning && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(0,0,0,0.6)",
          }}
          onClick={() => setRackDeleteWarning(null)}
        >
          <div
            style={{
              background: "#1e293b",
              borderRadius: 12,
              padding: "24px 28px",
              maxWidth: 480,
              width: "90%",
              boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
              border: "1px solid #334155",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <span style={{ fontSize: 22 }}>&#9888;</span>
              <h3 style={{ margin: 0, color: "#fbbf24", fontSize: 16 }}>Rack Has Devices</h3>
            </div>
            <p style={{ color: "#cbd5e1", fontSize: 14, margin: "0 0 12px", lineHeight: 1.5 }}>
              {rackDeleteWarning.rackIds.size === 1
                ? "This rack"
                : `These ${rackDeleteWarning.rackIds.size} racks`}{" "}
              still {rackDeleteWarning.rackIds.size === 1 ? "has" : "have"}{" "}
              <strong style={{ color: "#f1f5f9" }}>{rackDeleteWarning.deviceCount} device(s)</strong> assigned:
            </p>
            <div
              style={{
                maxHeight: 120,
                overflowY: "auto",
                background: "#0f172a",
                borderRadius: 6,
                padding: "8px 12px",
                marginBottom: 16,
                fontSize: 13,
                color: "#94a3b8",
              }}
            >
              {rackDeleteWarning.deviceNames.map((name, i) => (
                <div key={i}>{name}</div>
              ))}
            </div>
            <p style={{ color: "#94a3b8", fontSize: 13, margin: "0 0 20px", lineHeight: 1.5 }}>
              If you proceed, all devices will be unassigned from {rackDeleteWarning.rackIds.size === 1 ? "this rack" : "these racks"} (rack set to &ldquo;&#8212;&rdquo;) and{" "}
              {rackDeleteWarning.rackIds.size === 1 ? "the rack" : "the racks"} will be permanently deleted.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                onClick={() => setRackDeleteWarning(null)}
                style={{
                  padding: "8px 18px",
                  borderRadius: 6,
                  border: "1px solid #475569",
                  background: "transparent",
                  color: "#cbd5e1",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmRackDelete}
                disabled={loading}
                style={{
                  padding: "8px 18px",
                  borderRadius: 6,
                  border: "none",
                  background: "#dc2626",
                  color: "#fff",
                  cursor: loading ? "not-allowed" : "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {loading ? "Deleting..." : "Delete Rack(s)"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
