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
  deleteSotSite,
  deleteSotLocation,
  deleteSotRack,
  deleteSotManufacturer,
  deleteSotRole,
  deleteSotDeviceType,
  deleteSotDevice,
  type SotSite,
  type SotLocation,
  type SotRack,
  type SotManufacturer,
  type SotDeviceRole,
  type SotDeviceType,
  type SotDevice,
  type SotStats,
} from "../lib/sotdb";
import { fetchNetboxRoleColors, fetchNetboxChoices } from "../lib/api";

type PortKind = "interface" | "rear_port" | "front_port";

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

type Tab = "overview" | "sites" | "locations" | "racks" | "manufacturers" | "roles" | "device-types" | "devices" | "network-switches";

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
};

export default function SotDbPanel({ open, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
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
  const [networkSwitches, setNetworkSwitches] = useState<NetworkSwitch[]>([]);
  const [selectedNetworkDeviceId, setSelectedNetworkDeviceId] = useState<string | null>(null);

  // Filter state
  const [selectedSite, setSelectedSite] = useState<number | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<number | null>(null);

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

  // NetBox port type choices
  const [portTypeChoices, setPortTypeChoices] = useState<{
    interface_types: { value: string; label: string }[];
    rear_port_types: { value: string; label: string }[];
    front_port_types: { value: string; label: string }[];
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
    return FALLBACK_INTERFACE_TYPES;
  };

  const mkRowId = () =>
    typeof crypto !== "undefined" && (crypto as any).randomUUID
      ? (crypto as any).randomUUID()
      : Math.random().toString(36).slice(2);

  const seedKey = (kind: PortKind, direction: "IN" | "OUT") => `${kind}-${direction}`;
  const defaultBaseFor = (kind: PortKind) => {
    if (kind === "interface") return "ETH";
    if (kind === "rear_port") return "REAR";
    return "FRONT";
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

  const loadDeviceTypes = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSotDeviceTypes();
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
      const params: { site_id?: number; rack_id?: number } = {};
      if (selectedSite) params.site_id = selectedSite;
      const data = await fetchSotDevices(Object.keys(params).length ? params : undefined);
      setDevices(data);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSite]);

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
    if (!confirm("Remove network switch designation?")) return;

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
        loadManufacturers().then(loadDeviceTypes);
        break;
      case "devices":
        loadSites();
        loadRoles();
        loadDeviceTypes();
        loadDevices();
        break;
      case "network-switches":
        loadNetworkSwitches();
        loadDevices(); // Load devices for designation form
        break;
    }
  }, [activeTab, open]);

  // Reload when filters change
  useEffect(() => {
    if (activeTab === "locations") loadLocations();
    if (activeTab === "racks") loadRacks();
    if (activeTab === "devices") loadDevices();
  }, [selectedSite, selectedLocation]);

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

  // Fetch NetBox color choices for role creation
  useEffect(() => {
    if (activeTab === "roles" && showCreateForm && roleColorChoices.length === 0) {
      fetchNetboxRoleColors()
        .then((colors) => {
          setRoleColorChoices(colors || []);
          if (!createFormData.color && colors?.length) {
            setCreateFormData((prev) => ({ ...prev, color: colors[0] }));
          }
        })
        .catch((err) => console.warn("Failed to load role colors", err));
    }
  }, [activeTab, showCreateForm, roleColorChoices.length, createFormData.color]);

  // Fetch NetBox port type choices for device creation
  useEffect(() => {
    if (activeTab === "devices" && showCreateForm && !portTypeChoices) {
      fetchNetboxChoices()
        .then((choices) => {
          setPortTypeChoices(choices);
        })
        .catch((err) => {
          console.warn("Failed to load port type choices, using fallbacks", err);
          // Use fallbacks if fetch fails
          setPortTypeChoices({
            interface_types: FALLBACK_INTERFACE_TYPES,
            rear_port_types: FALLBACK_REAR_PORT_TYPES,
            front_port_types: FALLBACK_FRONT_PORT_TYPES,
          });
        });
    }
  }, [activeTab, showCreateForm, portTypeChoices]);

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
        case "device-types":
          await createSotDeviceType(createFormData as { model: string; manufacturer_id: number });
          await loadDeviceTypes();
          break;
        case "devices": {
          const device = await createSotDevice(createFormData as { name: string; device_type_id: number; role_id: number; site_id: number });
          // Create ports for the device
          // Append direction suffix to port name (e.g., "SDI 1 In", "SDI 1 Out") to satisfy
          // the database unique constraint (device_id, name) while allowing same base names
          // for IN and OUT ports. The portDirectionFromText() function will infer direction from the name.
          for (const port of portRows) {
            if (!port.name.trim()) continue;
            const dirSuffix = port.direction === "OUT" ? " Out" : " In";
            const portName = `${port.name}${dirSuffix}`;
            const dirDesc = port.direction ? `dir=${port.direction}` : "dir=IN";
            if (port.kind === "interface") {
              await createSotInterface({
                device_id: device.id,
                name: portName,
                type: port.type || "other",
                description: dirDesc,
              });
            } else if (port.kind === "rear_port") {
              await createSotRearPort({
                device_id: device.id,
                name: portName,
                type: port.type || "other",
                positions: port.positions || 1,
                description: dirDesc,
              });
            } else if (port.kind === "front_port") {
              await createSotFrontPort({
                device_id: device.id,
                name: portName,
                type: port.type || "other",
                description: dirDesc,
              });
            }
          }
          setPortRows([]);
          setPortSeeds({});
          await loadDevices();
          break;
        }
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

  const handleDelete = async (type: string, id: number) => {
    if (!confirm(`Delete this ${type}? This action cannot be undone.`)) return;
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
        case "device":
          await deleteSotDevice(id);
          await loadDevices();
          break;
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
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          width: "90%",
          maxWidth: 1200,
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
            </div>
          )}

          {/* Sites Tab */}
          {activeTab === "sites" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <h3 style={{ color: "#e2e8f0", margin: 0 }}>Sites ({sites.length})</h3>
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
                  {sites.map((site) => (
                    <tr key={site.id} style={{ borderBottom: "1px solid #1e293b" }}>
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
                          onClick={() => handleDelete("site", site.id)}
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
              {sites.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No sites found. Click "Add Site" to create one.
                </div>
              )}
            </div>
          )}

          {/* Manufacturers Tab */}
          {activeTab === "manufacturers" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <h3 style={{ color: "#e2e8f0", margin: 0 }}>Manufacturers ({manufacturers.length})</h3>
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

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Slug</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {manufacturers.map((mfr) => (
                    <tr key={mfr.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{mfr.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{mfr.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("manufacturer", mfr.id)}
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
              {manufacturers.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No manufacturers found. Click "Add Manufacturer" to create one.
                </div>
              )}
            </div>
          )}

          {/* Device Roles Tab */}
          {activeTab === "roles" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <h3 style={{ color: "#e2e8f0", margin: 0 }}>Device Roles ({roles.length})</h3>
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
                  {roles.map((role) => (
                    <tr key={role.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8 }}>
                        <div
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 4,
                            background: `#${role.color}`,
                          }}
                        />
                      </td>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{role.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{role.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("role", role.id)}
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
                <h3 style={{ color: "#e2e8f0", margin: 0 }}>Device Types ({deviceTypes.length})</h3>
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
                  <div style={{ display: "flex", gap: 8 }}>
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

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Model</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Manufacturer</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>U Height</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {deviceTypes.map((dt) => (
                    <tr key={dt.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{dt.model}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{dt.manufacturer?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{dt.u_height}U</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("device-type", dt.id)}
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
              {deviceTypes.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No device types found. Click "Add Device Type" to create one.
                </div>
              )}
            </div>
          )}

          {/* Locations Tab */}
          {activeTab === "locations" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Locations ({locations.length})</h3>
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
                    <option value="">All Sites</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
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
                      {sites.map((site) => (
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
                  {locations.map((loc) => (
                    <tr key={loc.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{loc.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{loc.site?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{loc.slug}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("location", loc.id)}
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
              {locations.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No locations found. Click "Add Location" to create one.
                </div>
              )}
            </div>
          )}

          {/* Racks Tab */}
          {activeTab === "racks" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Racks ({racks.length})</h3>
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
                    <option value="">All Sites</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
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
                      {sites.map((site) => (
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
                  {racks.map((rack) => (
                    <tr key={rack.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{rack.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.site?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.location?.name || "-"}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>{rack.u_height}U</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("rack", rack.id)}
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
              {racks.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No racks found. Click "Add Rack" to create one.
                </div>
              )}
            </div>
          )}

          {/* Devices Tab */}
          {activeTab === "devices" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h3 style={{ color: "#e2e8f0", margin: 0 }}>Devices ({devices.length})</h3>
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
                    <option value="">All Sites</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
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
                  + Add Device
                </button>
              </div>

              {showCreateForm && (
                <div style={{ marginBottom: 16, padding: 12, background: "#1e293b", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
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
                    <select
                      value={createFormData.device_type_id || ""}
                      onChange={(e) => setCreateFormData({ ...createFormData, device_type_id: Number(e.target.value) })}
                      style={{
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                      }}
                    >
                      <option value="">Select Device Type</option>
                      {deviceTypes.map((dt) => (
                        <option key={dt.id} value={dt.id}>
                          {dt.manufacturer?.name} {dt.model}
                        </option>
                      ))}
                    </select>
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
                      {roles.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.name}
                        </option>
                      ))}
                    </select>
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
                      {sites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Port Planning Section */}
                  <div style={{ marginTop: 16, borderTop: "1px solid #334155", paddingTop: 12 }}>
                    <h4 style={{ color: "#94a3b8", margin: "0 0 12px 0", fontSize: 13 }}>Port Planning (Optional)</h4>

                    {/* Port Generation Controls */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginBottom: 16 }}>
                      {/* Interfaces */}
                      <div style={{ padding: 8, background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                        <div style={{ color: "#94a3b8", fontSize: 11, marginBottom: 8, fontWeight: 500 }}>Interfaces</div>
                        {(["IN", "OUT"] as const).map((dir) => {
                          const seed = getSeed("interface", dir);
                          return (
                            <div key={dir} style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                              <input
                                placeholder="Base"
                                value={seed.base}
                                onChange={(e) => updateSeed("interface", dir, { base: e.target.value })}
                                style={{ width: 60, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <input
                                type="number"
                                min={1}
                                placeholder="Qty"
                                value={seed.qty}
                                onChange={(e) => updateSeed("interface", dir, { qty: parseInt(e.target.value, 10) || 1 })}
                                style={{ width: 40, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <select
                                value={seed.type}
                                onChange={(e) => updateSeed("interface", dir, { type: e.target.value })}
                                style={{ flex: 1, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 10 }}
                              >
                                <option value="">Type</option>
                                {getPortTypeOptions("interface").map((t) => (
                                  <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => addPortRow("interface", dir)}
                                style={{ padding: "4px 6px", background: dir === "IN" ? "#3b82f6" : "#22c55e", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                              >
                                +{dir}
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* Rear Ports */}
                      <div style={{ padding: 8, background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                        <div style={{ color: "#94a3b8", fontSize: 11, marginBottom: 8, fontWeight: 500 }}>Rear Ports</div>
                        {(["IN", "OUT"] as const).map((dir) => {
                          const seed = getSeed("rear_port", dir);
                          return (
                            <div key={dir} style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                              <input
                                placeholder="Base"
                                value={seed.base}
                                onChange={(e) => updateSeed("rear_port", dir, { base: e.target.value })}
                                style={{ width: 60, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <input
                                type="number"
                                min={1}
                                placeholder="Qty"
                                value={seed.qty}
                                onChange={(e) => updateSeed("rear_port", dir, { qty: parseInt(e.target.value, 10) || 1 })}
                                style={{ width: 40, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <select
                                value={seed.type}
                                onChange={(e) => updateSeed("rear_port", dir, { type: e.target.value })}
                                style={{ flex: 1, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 10 }}
                              >
                                <option value="">Type</option>
                                {getPortTypeOptions("rear_port").map((t) => (
                                  <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => addPortRow("rear_port", dir)}
                                style={{ padding: "4px 6px", background: dir === "IN" ? "#3b82f6" : "#22c55e", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                              >
                                +{dir}
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* Front Ports */}
                      <div style={{ padding: 8, background: "#0f172a", borderRadius: 6, border: "1px solid #334155" }}>
                        <div style={{ color: "#94a3b8", fontSize: 11, marginBottom: 8, fontWeight: 500 }}>Front Ports</div>
                        {(["IN", "OUT"] as const).map((dir) => {
                          const seed = getSeed("front_port", dir);
                          return (
                            <div key={dir} style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                              <input
                                placeholder="Base"
                                value={seed.base}
                                onChange={(e) => updateSeed("front_port", dir, { base: e.target.value })}
                                style={{ width: 60, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <input
                                type="number"
                                min={1}
                                placeholder="Qty"
                                value={seed.qty}
                                onChange={(e) => updateSeed("front_port", dir, { qty: parseInt(e.target.value, 10) || 1 })}
                                style={{ width: 40, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 11 }}
                              />
                              <select
                                value={seed.type}
                                onChange={(e) => updateSeed("front_port", dir, { type: e.target.value })}
                                style={{ flex: 1, padding: 4, background: "#1e293b", border: "1px solid #334155", borderRadius: 4, color: "#e2e8f0", fontSize: 10 }}
                              >
                                <option value="">Type</option>
                                {getPortTypeOptions("front_port").map((t) => (
                                  <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => addPortRow("front_port", dir)}
                                style={{ padding: "4px 6px", background: dir === "IN" ? "#3b82f6" : "#22c55e", border: "none", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 10 }}
                              >
                                +{dir}
                              </button>
                            </div>
                          );
                        })}
                      </div>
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
                                    {row.kind === "interface" ? "Interface" : row.kind === "rear_port" ? "Rear" : "Front"}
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
                      Create Device {portRows.length > 0 ? `with ${portRows.length} Ports` : ""}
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

              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #334155" }}>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Name</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Type</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Role</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Site</th>
                    <th style={{ textAlign: "left", padding: 8, color: "#94a3b8", fontSize: 12 }}>Rack</th>
                    <th style={{ textAlign: "right", padding: 8, color: "#94a3b8", fontSize: 12 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((device) => (
                    <tr key={device.id} style={{ borderBottom: "1px solid #1e293b" }}>
                      <td style={{ padding: 8, color: "#e2e8f0" }}>{device.name}</td>
                      <td style={{ padding: 8, color: "#64748b" }}>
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
                      <td style={{ padding: 8, color: "#64748b" }}>{device.rack?.name || "-"}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>
                        <button
                          onClick={() => handleDelete("device", device.id)}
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
              {devices.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No devices found. Click "Add Device" to create one.
                </div>
              )}
            </div>
          )}

          {/* Network Switches Tab */}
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
                  {networkSwitches.map((sw) => (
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

              {networkSwitches.length === 0 && !loading && (
                <div style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  No network switches designated. Click "Designate Device as Switch" to begin.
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
    </div>
  );
}
