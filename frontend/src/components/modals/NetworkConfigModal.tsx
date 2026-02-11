/**
 * Network Switch Configuration Modal
 *
 * Provides UI for configuring network switches:
 * - VLAN database management
 * - Per-switch configuration (management IP, hostname, etc.)
 * - Per-port Layer 2/3 settings
 * - Ansible playbook generation
 */

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  LuX,
  LuPlus,
  LuTrash2,
  LuDownload,
  LuCheck,
  LuAlertCircle,
  LuNetwork,
  LuSettings,
  LuList,
  LuServer,
  LuGlobe,
  LuListTree,
  LuLayers,
  LuPackage,
  LuHash,
  LuShuffle,
  LuUpload,
  LuFileCode,
  LuCircle,
  LuCircleDot,
  LuSave,
  LuCloud,
  LuCloudOff,
  LuSearch,
} from "react-icons/lu";
import type { GraphState } from "../../lib/editor";
import type {
  VLAN,
  SwitchConfig,
  NetworkPortConfig,
  VlanMode,
  PortSpeed,
  DuplexMode,
} from "../../types/network";
import { getDeviceUiName } from "../../lib/deviceDisplay";
import { authHeaders } from "../lib/auth";
import {
  loadNetworkConfig,
  saveNetworkConfigDebounced,
  flushPendingNetworkConfigSave,
  getDefaultNetworkConfigState,
  type IPAddressConfig,
  type PrefixConfig,
  type AggregateConfig,
  type ASNConfig,
  type VRFConfig,
  type DeviceNetworkConfig,
} from "../../lib/networkSwitchPersistence";

// ============================================================================
// Types
// ============================================================================

interface NetworkConfigModalProps {
  open: boolean;
  onClose: () => void;
  devices: GraphState["devices"];
  projectId: string | null;
}

type TabId =
  | "devices"
  | "vlans"
  | "ip-addresses"
  | "ip-ranges"
  | "prefixes"
  | "aggregates"
  | "asns"
  | "vrfs"
  | "switches"
  | "generate";

// ============================================================================
// Default Values
// ============================================================================

const DEFAULT_VLANS: VLAN[] = [
  { id: 1, name: "Default", description: "Default VLAN" },
];

const createDefaultPortConfig = (portId: string): NetworkPortConfig => ({
  portId,
  vlanMode: "access",
  accessVLAN: 1,
  speed: "auto",
  duplex: "auto",
});

// ============================================================================
// Subcomponents
// ============================================================================

interface VLANRowProps {
  vlan: VLAN;
  onUpdate: (id: number, updates: Partial<VLAN>) => void;
  onRemove: (id: number) => void;
  canRemove: boolean;
}

function VLANRow({ vlan, onUpdate, onRemove, canRemove }: VLANRowProps) {
  return (
    <tr className="border-b border-slate-700/50">
      <td className="px-2 py-2">
        <input
          type="number"
          value={vlan.id}
          onChange={(e) =>
            onUpdate(vlan.id, { id: parseInt(e.target.value) || 1 })
          }
          className="w-20 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
          min={1}
          max={4094}
          disabled={vlan.id === 1}
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="text"
          value={vlan.name}
          onChange={(e) => onUpdate(vlan.id, { name: e.target.value })}
          className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
          placeholder="VLAN Name"
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="text"
          value={vlan.subnet || ""}
          onChange={(e) => onUpdate(vlan.id, { subnet: e.target.value })}
          placeholder="10.1.1.0/24"
          className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="text"
          value={vlan.gateway || ""}
          onChange={(e) => onUpdate(vlan.id, { gateway: e.target.value })}
          placeholder="10.1.1.1"
          className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
        />
      </td>
      <td className="px-2 py-2">
        <input
          type="text"
          value={vlan.description || ""}
          onChange={(e) => onUpdate(vlan.id, { description: e.target.value })}
          className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-sm"
          placeholder="Description"
        />
      </td>
      <td className="px-2 py-2 text-center">
        {canRemove && (
          <button
            onClick={() => onRemove(vlan.id)}
            className="rounded p-1 text-rose-400 hover:bg-slate-800"
            title="Remove VLAN"
          >
            <LuTrash2 size={16} />
          </button>
        )}
      </td>
    </tr>
  );
}

interface PortConfigRowProps {
  portId: string;
  config: NetworkPortConfig;
  vlans: VLAN[];
  onUpdate: (portId: string, updates: Partial<NetworkPortConfig>) => void;
}

function PortConfigRow({ portId, config, vlans, onUpdate }: PortConfigRowProps) {
  const handleVlanModeChange = (mode: VlanMode) => {
    onUpdate(portId, {
      vlanMode: mode,
      // Reset VLAN settings when mode changes
      accessVLAN: mode === "access" ? 1 : undefined,
      allowedVLANs: mode === "trunk" ? [1] : undefined,
      nativeVLAN: mode === "trunk" ? 1 : undefined,
    });
  };

  return (
    <tr className="border-b border-slate-700/50 text-sm">
      <td className="px-2 py-2 font-mono text-xs">{portId}</td>
      <td className="px-2 py-2">
        <input
          type="text"
          value={config.description || ""}
          onChange={(e) => onUpdate(portId, { description: e.target.value })}
          placeholder="Port description"
          className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
        />
      </td>
      <td className="px-2 py-2">
        <select
          value={config.vlanMode}
          onChange={(e) => handleVlanModeChange(e.target.value as VlanMode)}
          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
        >
          <option value="access">Access</option>
          <option value="trunk">Trunk</option>
          <option value="hybrid">Hybrid</option>
        </select>
      </td>
      <td className="px-2 py-2">
        {config.vlanMode === "access" ? (
          <select
            value={config.accessVLAN || 1}
            onChange={(e) =>
              onUpdate(portId, { accessVLAN: parseInt(e.target.value) })
            }
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
          >
            {vlans.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id} - {v.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={config.allowedVLANs?.join(",") || "1"}
            onChange={(e) =>
              onUpdate(portId, {
                allowedVLANs: e.target.value
                  .split(",")
                  .map((v) => parseInt(v.trim()))
                  .filter((v) => !isNaN(v)),
              })
            }
            placeholder="1,10,20"
            className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
          />
        )}
      </td>
      <td className="px-2 py-2">
        <select
          value={config.speed || "auto"}
          onChange={(e) => onUpdate(portId, { speed: e.target.value as PortSpeed })}
          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
        >
          <option value="auto">Auto</option>
          <option value="10M">10M</option>
          <option value="100M">100M</option>
          <option value="1G">1G</option>
          <option value="10G">10G</option>
          <option value="25G">25G</option>
          <option value="40G">40G</option>
          <option value="100G">100G</option>
        </select>
      </td>
      <td className="px-2 py-2">
        <select
          value={config.duplex || "auto"}
          onChange={(e) => onUpdate(portId, { duplex: e.target.value as DuplexMode })}
          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs"
        >
          <option value="auto">Auto</option>
          <option value="full">Full</option>
          <option value="half">Half</option>
        </select>
      </td>
    </tr>
  );
}

// ============================================================================
// Main Component
// ============================================================================

export default function NetworkConfigModal({
  open,
  onClose,
  devices,
  projectId,
}: NetworkConfigModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>("devices");
  const [vlans, setVlans] = useState<VLAN[]>(DEFAULT_VLANS);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [switchConfigs, setSwitchConfigs] = useState<Record<string, SwitchConfig>>({});
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validationWarnings, setValidationWarnings] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportResult, setExportResult] = useState<{
    success: boolean;
    details?: Record<string, { created: number; failed: number }>;
    errors?: string[];
  } | null>(null);

  // NEW: Device tab state
  const [networkSwitchIds, setNetworkSwitchIds] = useState<Set<string>>(new Set());
  const [deviceNetworkConfigs, setDeviceNetworkConfigs] = useState<
    Record<string, { managementIP?: string; subnet?: string; gateway?: string; hostname?: string }>
  >({});
  const [deviceSearch, setDeviceSearch] = useState("");

  // NEW: IP Address management state
  interface IPAddress {
    id: string;
    address: string;
    vlanId: number;
    deviceId?: string;
    deviceName?: string;
    interfaceId?: string;
    interface?: string;
    dnsName?: string;
    description?: string;
    status: "assigned" | "available";
  }
  const [ipAddresses, setIPAddresses] = useState<IPAddress[]>([]);
  const [showAddIPForm, setShowAddIPForm] = useState(false);
  const [newIP, setNewIP] = useState<Partial<IPAddress>>({});
  const [selectedVLANFilter, setSelectedVLANFilter] = useState<string>("all");
  const [ipValidationError, setIPValidationError] = useState<string | null>(null);

  // Device interface selection for IP assignment
  interface NetboxInterface {
    id: number;
    name: string;
    type?: string;
    type_label?: string;
    enabled?: boolean;
    description?: string;
  }
  const [deviceInterfaces, setDeviceInterfaces] = useState<NetboxInterface[]>([]);
  const [loadingInterfaces, setLoadingInterfaces] = useState(false);

  // NEW: Prefix management state
  interface Prefix {
    id: string;
    prefix: string;
    vlanId?: number;
    siteId?: number;
    description?: string;
    isPool: boolean;
    status: "active" | "reserved" | "deprecated";
  }
  const [prefixes, setPrefixes] = useState<Prefix[]>([]);
  const [showAddPrefixForm, setShowAddPrefixForm] = useState(false);
  const [newPrefix, setNewPrefix] = useState<Partial<Prefix>>({});

  // NEW: Aggregate management state
  interface Aggregate {
    id: string;
    prefix: string;
    rir?: string;
    description?: string;
    dateAdded?: string;
  }
  const [aggregates, setAggregates] = useState<Aggregate[]>([]);
  const [showAddAggregateForm, setShowAddAggregateForm] = useState(false);
  const [newAggregate, setNewAggregate] = useState<Partial<Aggregate>>({});

  // NEW: ASN management state
  interface ASN {
    id: string;
    asn: number;
    rir?: string;
    description?: string;
  }
  const [asns, setASNs] = useState<ASN[]>([]);
  const [showAddASNForm, setShowAddASNForm] = useState(false);
  const [newASN, setNewASN] = useState<Partial<ASN>>({});

  // NEW: VRF management state
  interface VRF {
    id: string;
    name: string;
    rd?: string; // Route Distinguisher
    description?: string;
    enforceUnique: boolean;
  }
  const [vrfs, setVRFs] = useState<VRF[]>([]);
  const [showAddVRFForm, setShowAddVRFForm] = useState(false);
  const [newVRF, setNewVRF] = useState<Partial<VRF>>({});

  // -------------------------------------------------------------------------
  // Persistence State
  // -------------------------------------------------------------------------
  const [lastSaved, setLastSaved] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const isInitialLoad = useRef(true);
  const loadedRef = useRef(false);

  // -------------------------------------------------------------------------
  // Load Persisted State on Mount
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!projectId || !open || loadedRef.current) return;

    const loadPersistedState = async () => {
      try {
        const persisted = await loadNetworkConfig(projectId);
        if (persisted) {
          console.info("[NetworkConfig] Restoring persisted state", {
            vlans: persisted.vlans?.length,
            switches: Object.keys(persisted.switches || {}).length,
            lastSaved: persisted.lastSaved,
          });

          // Restore all state
          if (persisted.vlans?.length) setVlans(persisted.vlans);
          if (persisted.switches) setSwitchConfigs(persisted.switches);
          if (persisted.networkSwitchIds?.length) {
            setNetworkSwitchIds(new Set(persisted.networkSwitchIds));
          }
          if (persisted.deviceNetworkConfigs) {
            setDeviceNetworkConfigs(persisted.deviceNetworkConfigs);
          }
          if (persisted.ipAddresses) setIPAddresses(persisted.ipAddresses as IPAddress[]);
          if (persisted.prefixes) setPrefixes(persisted.prefixes as Prefix[]);
          if (persisted.aggregates) setAggregates(persisted.aggregates as Aggregate[]);
          if (persisted.asns) setASNs(persisted.asns as ASN[]);
          if (persisted.vrfs) setVRFs(persisted.vrfs as VRF[]);

          setLastSaved(persisted.lastSaved);
          setSaveStatus("saved");
        }
      } catch (error) {
        console.error("[NetworkConfig] Failed to load persisted state:", error);
      } finally {
        loadedRef.current = true;
        // Give a tick for state to settle before enabling auto-save
        setTimeout(() => {
          isInitialLoad.current = false;
        }, 100);
      }
    };

    loadPersistedState();
  }, [projectId, open]);

  // Reset loaded state when modal closes
  useEffect(() => {
    if (!open) {
      // Flush any pending saves when closing
      flushPendingNetworkConfigSave();
    }
  }, [open]);

  // -------------------------------------------------------------------------
  // Auto-Save State Changes
  // -------------------------------------------------------------------------
  useEffect(() => {
    // Skip initial load and when modal is closed
    if (isInitialLoad.current || !open || !projectId || !loadedRef.current) return;

    setSaveStatus("saving");

    const stateToSave = {
      vlans,
      switches: switchConfigs,
      networkSwitchIds: Array.from(networkSwitchIds),
      deviceNetworkConfigs,
      ipAddresses: ipAddresses as IPAddressConfig[],
      prefixes: prefixes as PrefixConfig[],
      aggregates: aggregates as AggregateConfig[],
      asns: asns as ASNConfig[],
      vrfs: vrfs as VRFConfig[],
    };

    saveNetworkConfigDebounced(projectId, stateToSave);

    // Update save status after debounce
    const timer = setTimeout(() => {
      setLastSaved(Date.now());
      setSaveStatus("saved");
    }, 2100); // Slightly longer than debounce to account for backend save

    return () => clearTimeout(timer);
  }, [
    vlans,
    switchConfigs,
    networkSwitchIds,
    deviceNetworkConfigs,
    ipAddresses,
    prefixes,
    aggregates,
    asns,
    vrfs,
    projectId,
    open,
  ]);

  // Filter only network switches from devices (for Devices tab display)
  const networkSwitches = useMemo(() => {
    return (devices || []).filter(
      (d) =>
        d.role === "network-switch" ||
        d.role === "switch" ||
        d.deviceType?.toLowerCase().includes("switch") ||
        d.deviceType?.toLowerCase().includes("catalyst") ||
        d.deviceType?.toLowerCase().includes("arista") ||
        d.deviceType?.toLowerCase().includes("juniper")
    );
  }, [devices]);

  // Filter devices that have been designated as network switches (for Switch Config tab)
  const designatedSwitches = useMemo(() => {
    return (devices || []).filter((d) => networkSwitchIds.has(d.id));
  }, [devices, networkSwitchIds]);

  // Get selected device data (full device object from ID)
  const selectedDeviceData = useMemo(() => {
    if (!selectedDeviceId) return null;
    // Search in all devices since any device can be designated as a switch
    return (devices || []).find((d) => d.id === selectedDeviceId) || null;
  }, [devices, selectedDeviceId]);

  // Get or create switch config for selected device
  const selectedSwitchConfig = useMemo(() => {
    if (!selectedDeviceId) return null;
    return switchConfigs[selectedDeviceId] || null;
  }, [switchConfigs, selectedDeviceId]);

  // -------------------------------------------------------------------------
  // VLAN Management
  // -------------------------------------------------------------------------

  const handleAddVLAN = useCallback(() => {
    const maxId = Math.max(0, ...vlans.map((v) => v.id));
    const newId = maxId < 4094 ? maxId + 1 : 2;
    setVlans((prev) => [...prev, { id: newId, name: `VLAN ${newId}` }]);
  }, [vlans]);

  const handleRemoveVLAN = useCallback((id: number) => {
    if (id === 1) return; // Don't delete default VLAN
    setVlans((prev) => prev.filter((v) => v.id !== id));
  }, []);

  const handleUpdateVLAN = useCallback((id: number, updates: Partial<VLAN>) => {
    setVlans((prev) =>
      prev.map((v) => (v.id === id ? { ...v, ...updates } : v))
    );
  }, []);

  // -------------------------------------------------------------------------
  // Switch Config Management
  // -------------------------------------------------------------------------

  const handleUpdateSwitchConfig = useCallback(
    (updates: Partial<SwitchConfig>) => {
      if (!selectedDeviceId) return;

      setSwitchConfigs((prev) => {
        const existing = prev[selectedDeviceId] || {
          deviceId: selectedDeviceId,
          ports: {},
        };
        return {
          ...prev,
          [selectedDeviceId]: { ...existing, ...updates },
        };
      });
    },
    [selectedDeviceId]
  );

  const handleUpdatePortConfig = useCallback(
    (portId: string, updates: Partial<NetworkPortConfig>) => {
      if (!selectedDeviceId) return;

      setSwitchConfigs((prev) => {
        const existing = prev[selectedDeviceId] || {
          deviceId: selectedDeviceId,
          ports: {},
        };
        const existingPort = existing.ports[portId] || createDefaultPortConfig(portId);
        return {
          ...prev,
          [selectedDeviceId]: {
            ...existing,
            ports: {
              ...existing.ports,
              [portId]: { ...existingPort, ...updates },
            },
          },
        };
      });
    },
    [selectedDeviceId]
  );

  // -------------------------------------------------------------------------
  // Validation
  // -------------------------------------------------------------------------

  const validateConfig = useCallback(() => {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Check for IP conflicts
    const ips = new Map<string, string>();
    Object.entries(switchConfigs).forEach(([deviceId, config]) => {
      if (config.managementIP) {
        if (ips.has(config.managementIP)) {
          errors.push(
            `Duplicate management IP: ${config.managementIP} (${ips.get(config.managementIP)} and ${config.hostname || deviceId})`
          );
        } else {
          ips.set(config.managementIP, config.hostname || deviceId);
        }
      }
    });

    // Check VLAN ranges
    vlans.forEach((vlan) => {
      if (vlan.id < 1 || vlan.id > 4094) {
        errors.push(`Invalid VLAN ID: ${vlan.id} (must be 1-4094)`);
      }
    });

    // Check for duplicate VLAN IDs
    const vlanIds = new Set<number>();
    vlans.forEach((vlan) => {
      if (vlanIds.has(vlan.id)) {
        errors.push(`Duplicate VLAN ID: ${vlan.id}`);
      }
      vlanIds.add(vlan.id);
    });

    // Check trunk ports reference valid VLANs
    Object.values(switchConfigs).forEach((config) => {
      Object.values(config.ports).forEach((port) => {
        if (port.vlanMode === "trunk" && port.allowedVLANs) {
          port.allowedVLANs.forEach((vlanId) => {
            if (!vlanIds.has(vlanId)) {
              warnings.push(
                `Port ${port.portId} references VLAN ${vlanId} which is not defined`
              );
            }
          });
        }
        if (port.vlanMode === "access" && port.accessVLAN) {
          if (!vlanIds.has(port.accessVLAN)) {
            warnings.push(
              `Port ${port.portId} references VLAN ${port.accessVLAN} which is not defined`
            );
          }
        }
      });
    });

    // Warn if no switches configured
    if (Object.keys(switchConfigs).length === 0) {
      warnings.push("No network switches configured");
    }

    setValidationErrors(errors);
    setValidationWarnings(warnings);
    return errors.length === 0;
  }, [vlans, switchConfigs]);

  // -------------------------------------------------------------------------
  // Ansible Generation
  // -------------------------------------------------------------------------

  const handleGenerateAnsible = useCallback(async () => {
    if (!validateConfig()) {
      return;
    }

    setIsGenerating(true);
    try {
      const response = await fetch("/api/generate-ansible", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          vlans,
          switchConfigs,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to generate Ansible playbooks");
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ansible-playbooks-${projectId || "export"}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Ansible generation failed:", error);
      setValidationErrors([
        error instanceof Error ? error.message : "Failed to generate Ansible playbooks",
      ]);
    } finally {
      setIsGenerating(false);
    }
  }, [projectId, vlans, switchConfigs, validateConfig]);

  // -------------------------------------------------------------------------
  // Device Tab Helpers
  // -------------------------------------------------------------------------

  const updateDeviceConfig = useCallback(
    (deviceId: string, field: string, value: string) => {
      setDeviceNetworkConfigs((prev) => ({
        ...prev,
        [deviceId]: {
          ...prev[deviceId],
          [field]: value,
        },
      }));
    },
    []
  );

  const designateAsSwitch = useCallback(
    async (deviceId: string) => {
      try {
        const response = await fetch(`/api/sotdb/network-switches`, {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ deviceId, projectId }),
        });
        if (!response.ok) {
          console.error("Failed to designate device as switch:", response.status, response.statusText);
          return;
        }
        setNetworkSwitchIds((prev) => new Set(prev).add(deviceId));
      } catch (error) {
        console.error("Failed to designate device as switch:", error);
      }
    },
    [projectId]
  );

  const loadNetworkSwitchIds = useCallback(async () => {
    if (!projectId) return;
    try {
      const response = await fetch(
        `/api/sotdb/network-switches?project_id=${projectId}`,
        { headers: authHeaders() }
      );
      if (response.ok) {
        const data = await response.json();
        const ids = (data.switches || []).map((s: { device_id: string }) => s.device_id);
        setNetworkSwitchIds(new Set(ids));
      } else {
        console.error("Failed to load network switch IDs:", response.status, response.statusText);
      }
    } catch (error) {
      console.error("Failed to load network switch IDs:", error);
    }
  }, [projectId]);

  // Load network switch IDs on mount
  useEffect(() => {
    loadNetworkSwitchIds();
  }, [loadNetworkSwitchIds]);

  // -------------------------------------------------------------------------
  // IP Address Tab Helpers
  // -------------------------------------------------------------------------

  const filteredIPAddresses = useMemo(() => {
    if (selectedVLANFilter === "all") return ipAddresses;
    return ipAddresses.filter(
      (ip) => ip.vlanId === parseInt(selectedVLANFilter)
    );
  }, [ipAddresses, selectedVLANFilter]);

  // Fetch interfaces for a device from NetBox
  const fetchDeviceInterfaces = useCallback(
    async (deviceId: string) => {
      setDeviceInterfaces([]);
      setLoadingInterfaces(true);

      // Find the device to get its NetBox ID
      // Check multiple possible locations where NetBox device ID might be stored
      const device = devices?.find((d) => d.id === deviceId);
      const deviceAny = device as any;
      const netboxDeviceId =
        deviceAny?.netboxDeviceId ??
        deviceAny?.netbox?.id ??
        deviceAny?.__nb_device_id ??
        deviceAny?.netbox_device_id ??
        null;

      if (!netboxDeviceId) {
        // Device not synced with NetBox - no interfaces available
        setLoadingInterfaces(false);
        return;
      }

      try {
        const response = await fetch(
          `/api/netbox/device-interfaces/${netboxDeviceId}`,
          { headers: authHeaders() }
        );
        if (response.ok) {
          const data = await response.json();
          setDeviceInterfaces(data.interfaces || []);
        } else {
          console.error("Failed to fetch device interfaces:", response.status);
        }
      } catch (error) {
        console.error("Failed to fetch device interfaces:", error);
      } finally {
        setLoadingInterfaces(false);
      }
    },
    [devices]
  );

  // Handle device selection change in IP form
  const handleIPDeviceChange = useCallback(
    (deviceId: string) => {
      setNewIP((prev) => ({
        ...prev,
        deviceId,
        interfaceId: undefined,
        interface: undefined,
      }));
      if (deviceId) {
        fetchDeviceInterfaces(deviceId);
      } else {
        setDeviceInterfaces([]);
      }
    },
    [fetchDeviceInterfaces]
  );

  // Handle interface selection change in IP form
  const handleIPInterfaceChange = useCallback(
    (interfaceId: string) => {
      const iface = deviceInterfaces.find((i) => String(i.id) === interfaceId);
      setNewIP((prev) => ({
        ...prev,
        interfaceId: interfaceId || undefined,
        interface: iface?.name || undefined,
      }));
    },
    [deviceInterfaces]
  );

  // Validate IP address format
  const validateIPAddress = useCallback((address: string): string | null => {
    if (!address) {
      return "IP address is required";
    }

    // Check for invalid characters (only allow digits, dots, and forward slash for CIDR)
    if (/[^0-9./]/.test(address)) {
      return "IP address contains invalid characters. Only digits, dots, and / are allowed";
    }

    // Check for double dots
    if (/\.\./.test(address)) {
      return "IP address cannot contain consecutive dots (..)";
    }

    // Check for comma
    if (address.includes(",")) {
      return "IP address cannot contain commas";
    }

    // Check for leading or trailing dots
    if (address.startsWith(".") || address.endsWith(".")) {
      return "IP address cannot start or end with a dot";
    }

    // Extract IP part (without CIDR notation)
    const ipPart = address.split("/")[0];
    const octets = ipPart.split(".");

    // Must have exactly 4 octets
    if (octets.length !== 4) {
      return "IP address must have exactly 4 octets (e.g., 192.168.1.1)";
    }

    // Validate each octet
    for (const octet of octets) {
      if (octet === "") {
        return "IP address octets cannot be empty";
      }
      const num = parseInt(octet, 10);
      if (isNaN(num) || num < 0 || num > 255) {
        return "Each IP address octet must be between 0 and 255";
      }
    }

    // Validate CIDR if present
    if (address.includes("/")) {
      const cidrPart = address.split("/")[1];
      const cidr = parseInt(cidrPart, 10);
      if (isNaN(cidr) || cidr < 0 || cidr > 32) {
        return "CIDR notation must be between 0 and 32";
      }
    }

    return null;
  }, []);

  const handleAddIPAddress = useCallback(() => {
    // Validate IP address format
    const validationError = validateIPAddress(newIP.address || "");
    if (validationError) {
      setIPValidationError(validationError);
      return;
    }

    if (!newIP.vlanId) {
      setIPValidationError("VLAN is required");
      return;
    }

    // Check for duplicate IPs
    if (ipAddresses.some((ip) => ip.address === newIP.address)) {
      setIPValidationError("IP address already exists");
      return;
    }

    const ip: IPAddress = {
      id: crypto.randomUUID(),
      address: newIP.address!,
      vlanId: newIP.vlanId,
      deviceId: newIP.deviceId,
      deviceName: devices?.find((d) => d.id === newIP.deviceId)?.name,
      interfaceId: newIP.interfaceId,
      interface: newIP.interface,
      dnsName: newIP.dnsName,
      status: newIP.deviceId ? "assigned" : "available",
    };

    setIPAddresses((prev) => [...prev, ip]);
    setShowAddIPForm(false);
    setNewIP({});
    setDeviceInterfaces([]);
    setIPValidationError(null);
  }, [newIP, ipAddresses, devices, validateIPAddress]);

  const removeIPAddress = useCallback((id: string) => {
    setIPAddresses((prev) => prev.filter((ip) => ip.id !== id));
  }, []);

  // -------------------------------------------------------------------------
  // IP Range Calculator
  // -------------------------------------------------------------------------

  const calculateIPRange = useCallback((subnet: string) => {
    if (!subnet || !subnet.includes("/")) {
      return { total: 0, firstIP: "N/A", lastIP: "N/A" };
    }

    const [network, maskBits] = subnet.split("/");
    const mask = parseInt(maskBits);

    if (isNaN(mask) || mask < 0 || mask > 32) {
      return { total: 0, firstIP: "N/A", lastIP: "N/A" };
    }

    const total = Math.max(0, Math.pow(2, 32 - mask) - 2);
    const networkParts = network.split(".").map(Number);

    if (networkParts.length !== 4 || networkParts.some((p) => isNaN(p))) {
      return { total: 0, firstIP: "N/A", lastIP: "N/A" };
    }

    // Calculate first usable IP
    const firstIP = [...networkParts];
    firstIP[3] = (firstIP[3] || 0) + 1;

    // Calculate last usable IP
    const hostsInSubnet = Math.pow(2, 32 - mask);
    const broadcastOctets = networkParts.map((octet, i) => {
      const bitsInOctet = Math.min(8, Math.max(0, (32 - mask) - ((3 - i) * 8)));
      return octet | ((1 << bitsInOctet) - 1);
    });
    const lastIP = [...broadcastOctets];
    lastIP[3] = Math.max(0, lastIP[3] - 1);

    return {
      total,
      firstIP: firstIP.join("."),
      lastIP: lastIP.join("."),
    };
  }, []);

  // Calculate the next free IP address for a given VLAN
  const getNextFreeIP = useCallback(
    (vlanId: number): string | null => {
      const vlan = vlans.find((v) => v.id === vlanId);
      if (!vlan || !vlan.subnet || !vlan.subnet.includes("/")) {
        return null;
      }

      const range = calculateIPRange(vlan.subnet);
      if (range.firstIP === "N/A" || range.lastIP === "N/A") {
        return null;
      }

      // Get all IPs assigned to this VLAN (extract IP without CIDR)
      const assignedIPSet = new Set(
        ipAddresses
          .filter((ip) => ip.vlanId === vlanId)
          .map((ip) => ip.address.split("/")[0])
      );

      // Helper to convert IP string to number for comparison
      const ipToNumber = (ip: string): number => {
        const parts = ip.split(".").map(Number);
        return (parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3];
      };

      // Helper to convert number back to IP string
      const numberToIP = (num: number): string => {
        return [
          (num >>> 24) & 255,
          (num >>> 16) & 255,
          (num >>> 8) & 255,
          num & 255,
        ].join(".");
      };

      const firstIPNum = ipToNumber(range.firstIP);
      const lastIPNum = ipToNumber(range.lastIP);

      // Find the first free IP in the range
      for (let ipNum = firstIPNum; ipNum <= lastIPNum; ipNum++) {
        const ipStr = numberToIP(ipNum);
        if (!assignedIPSet.has(ipStr)) {
          return ipStr;
        }
      }

      return null; // No free IPs available
    },
    [vlans, ipAddresses, calculateIPRange]
  );

  // Handle VLAN selection change in IP form - auto-populate next free IP
  const handleIPVlanChange = useCallback(
    (vlanId: number | undefined) => {
      if (!vlanId) {
        setNewIP((prev) => ({ ...prev, vlanId: undefined }));
        return;
      }

      const nextFreeIP = getNextFreeIP(vlanId);
      setNewIP((prev) => ({
        ...prev,
        vlanId,
        address: nextFreeIP || prev.address || "",
      }));
      setIPValidationError(null);
    },
    [getNextFreeIP]
  );

  // -------------------------------------------------------------------------
  // Prefix Tab Helpers
  // -------------------------------------------------------------------------

  const handleAddPrefix = useCallback(() => {
    if (!newPrefix.prefix) return;

    const prefix: Prefix = {
      id: crypto.randomUUID(),
      prefix: newPrefix.prefix,
      vlanId: newPrefix.vlanId,
      description: newPrefix.description,
      isPool: newPrefix.isPool || false,
      status: "active",
    };

    setPrefixes((prev) => [...prev, prefix]);
    setShowAddPrefixForm(false);
    setNewPrefix({});
  }, [newPrefix]);

  const removePrefix = useCallback((id: string) => {
    setPrefixes((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // -------------------------------------------------------------------------
  // Aggregate Tab Helpers
  // -------------------------------------------------------------------------

  const handleAddAggregate = useCallback(() => {
    if (!newAggregate.prefix) return;

    const aggregate: Aggregate = {
      id: crypto.randomUUID(),
      prefix: newAggregate.prefix,
      rir: newAggregate.rir,
      description: newAggregate.description,
      dateAdded: new Date().toISOString().split("T")[0],
    };

    setAggregates((prev) => [...prev, aggregate]);
    setShowAddAggregateForm(false);
    setNewAggregate({});
  }, [newAggregate]);

  const removeAggregate = useCallback((id: string) => {
    setAggregates((prev) => prev.filter((a) => a.id !== id));
  }, []);

  // -------------------------------------------------------------------------
  // ASN Tab Helpers
  // -------------------------------------------------------------------------

  const handleAddASN = useCallback(() => {
    if (!newASN.asn) return;

    const asn: ASN = {
      id: crypto.randomUUID(),
      asn: newASN.asn,
      rir: newASN.rir,
      description: newASN.description,
    };

    setASNs((prev) => [...prev, asn]);
    setShowAddASNForm(false);
    setNewASN({});
  }, [newASN]);

  const removeASN = useCallback((id: string) => {
    setASNs((prev) => prev.filter((a) => a.id !== id));
  }, []);

  // -------------------------------------------------------------------------
  // VRF Tab Helpers
  // -------------------------------------------------------------------------

  const handleAddVRF = useCallback(() => {
    if (!newVRF.name) return;

    const vrf: VRF = {
      id: crypto.randomUUID(),
      name: newVRF.name,
      rd: newVRF.rd,
      description: newVRF.description,
      enforceUnique: newVRF.enforceUnique || false,
    };

    setVRFs((prev) => [...prev, vrf]);
    setShowAddVRFForm(false);
    setNewVRF({});
  }, [newVRF]);

  const removeVRF = useCallback((id: string) => {
    setVRFs((prev) => prev.filter((v) => v.id !== id));
  }, []);

  // -------------------------------------------------------------------------
  // NetBox Export Handler
  // -------------------------------------------------------------------------

  const handleExportToNetBox = useCallback(async () => {
    if (!validateConfig()) return;

    setIsExporting(true);
    setExportResult(null);

    try {
      // Prepare prefixes from VLANs
      const exportPrefixes = vlans
        .filter((v) => v.subnet)
        .map((v) => ({
          prefix: v.subnet,
          vlan_id: v.id,
          description: v.description || `${v.name} subnet`,
          is_pool: false,
        }));

      // Prepare IP addresses
      const exportIPs = ipAddresses.map((ip) => ({
        address: ip.address.includes("/") ? ip.address : `${ip.address}/32`,
        vlan_id: ip.vlanId,
        device_id: ip.deviceId,
        interface_id: ip.interfaceId,
        dns_name: ip.dnsName,
        description: ip.description,
      }));

      const response = await fetch("/api/netbox/export-network-config", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          vlans,
          ip_addresses: exportIPs,
          prefixes: exportPrefixes,
          aggregates,
          asns,
          vrfs,
        }),
      });

      if (!response.ok) {
        throw new Error("Export failed");
      }

      const result = await response.json();
      setExportResult({
        success: true,
        details: result,
      });
    } catch (error) {
      console.error("Export to NetBox failed:", error);
      setExportResult({
        success: false,
        errors: [error instanceof Error ? error.message : "Export failed"],
      });
    } finally {
      setIsExporting(false);
    }
  }, [validateConfig, vlans, ipAddresses, aggregates, asns, vrfs]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div
        className="flex h-[85vh] w-[90vw] max-w-[100rem] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <div className="flex items-center gap-3">
            <LuNetwork className="h-6 w-6 text-indigo-400" />
            <h2 className="text-xl font-semibold">Network Configurator Tool</h2>
            {/* Save Status Indicator */}
            <div className="flex items-center gap-2 ml-4">
              {saveStatus === "saving" && (
                <span className="flex items-center gap-1 text-xs text-amber-400">
                  <LuCloud className="h-4 w-4 animate-pulse" />
                  Saving...
                </span>
              )}
              {saveStatus === "saved" && lastSaved && (
                <span className="flex items-center gap-1 text-xs text-emerald-400">
                  <LuCheck className="h-4 w-4" />
                  Saved {new Date(lastSaved).toLocaleTimeString()}
                </span>
              )}
              {saveStatus === "error" && (
                <span className="flex items-center gap-1 text-xs text-rose-400">
                  <LuCloudOff className="h-4 w-4" />
                  Save failed
                </span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <LuX size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-700 overflow-x-auto">
          {[
            { id: "devices" as TabId, label: "Devices", icon: LuServer },
            { id: "vlans" as TabId, label: "VLANs", icon: LuNetwork },
            { id: "ip-addresses" as TabId, label: "IP Addresses", icon: LuGlobe },
            { id: "ip-ranges" as TabId, label: "IP Ranges", icon: LuListTree },
            { id: "prefixes" as TabId, label: "Prefixes", icon: LuLayers },
            { id: "aggregates" as TabId, label: "Aggregates", icon: LuPackage },
            { id: "asns" as TabId, label: "ASNs", icon: LuHash },
            { id: "vrfs" as TabId, label: "VRFs", icon: LuShuffle },
            { id: "switches" as TabId, label: "Switch Config", icon: LuSettings },
            { id: "generate" as TabId, label: "Export to NetBox", icon: LuUpload },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? "border-b-2 border-indigo-500 text-indigo-400"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <tab.icon size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          {/* ============================================================== */}
          {/* Devices Tab */}
          {/* ============================================================== */}
          {activeTab === "devices" && (
            <div className="space-y-6">
              <div className="rounded-lg border border-indigo-800/50 bg-indigo-900/20 p-4">
                <p className="text-sm text-indigo-300">
                  <span className="font-medium">Workflow:</span> Select a device below to configure its network settings.
                  Devices designated as network switches in SoT-DB will have full configuration options enabled.
                </p>
              </div>

              {/* Device Search */}
              <div className="relative">
                <LuSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  className="w-full rounded border border-slate-700 bg-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500"
                  placeholder="Search devices by name, role, type..."
                  value={deviceSearch}
                  onChange={(e) => setDeviceSearch(e.target.value)}
                />
              </div>

              {/* Device List */}
              <div className="grid gap-3">
                {(devices || []).filter((device) => {
                  const q = deviceSearch.toLowerCase().trim();
                  if (!q) return true;
                  const name = (device.name || device.id || "").toLowerCase();
                  const role = ((device as any).role || "").toLowerCase();
                  const dtype = ((device as any).deviceType || "").toLowerCase();
                  return name.includes(q) || role.includes(q) || dtype.includes(q);
                }).map((device) => {
                  const isNetworkSwitch = networkSwitchIds.has(device.id);
                  const hasNetworkConfig = deviceNetworkConfigs[device.id];

                  return (
                    <div
                      key={device.id}
                      onClick={() => setSelectedDeviceId(device.id)}
                      className={`cursor-pointer rounded border p-4 transition-colors ${
                        selectedDeviceId === device.id
                          ? "border-indigo-500 bg-indigo-900/20"
                          : "border-slate-700 bg-slate-800/50 hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-200">
                              {device.name || device.id}
                            </span>
                            {isNetworkSwitch && (
                              <span className="rounded bg-emerald-900/50 px-2 py-0.5 text-xs text-emerald-400 border border-emerald-700/50">
                                Network Switch
                              </span>
                            )}
                          </div>
                          <div className="text-sm text-slate-400">
                            Role: {device.role || "Unknown"} • Ports: {device.ports?.length || 0}
                          </div>
                          {hasNetworkConfig && (
                            <div className="flex items-center gap-1 text-xs text-slate-500">
                              <LuCheck size={12} className="text-emerald-400" />
                              Network configured: {hasNetworkConfig.managementIP || "No IP"}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {!isNetworkSwitch && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                designateAsSwitch(device.id);
                              }}
                              className="rounded bg-indigo-600 px-2 py-1 text-xs hover:bg-indigo-500"
                            >
                              Designate as Switch
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {(!devices || devices.length === 0) && (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-8 text-center">
                    <p className="text-slate-400">
                      No devices found in the project. Add devices from the catalog to configure networking.
                    </p>
                  </div>
                )}
              </div>

              {/* Selected Device Configuration Panel */}
              {selectedDeviceId && (
                <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-4 space-y-4">
                  <h4 className="text-lg font-medium">
                    Device Configuration: {devices?.find((d) => d.id === selectedDeviceId)?.name || selectedDeviceId}
                  </h4>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Management IP
                      </label>
                      <input
                        type="text"
                        placeholder="10.1.1.1"
                        value={deviceNetworkConfigs[selectedDeviceId]?.managementIP || ""}
                        onChange={(e) =>
                          updateDeviceConfig(selectedDeviceId, "managementIP", e.target.value)
                        }
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Subnet Mask
                      </label>
                      <input
                        type="text"
                        placeholder="/24"
                        value={deviceNetworkConfigs[selectedDeviceId]?.subnet || ""}
                        onChange={(e) =>
                          updateDeviceConfig(selectedDeviceId, "subnet", e.target.value)
                        }
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Gateway
                      </label>
                      <input
                        type="text"
                        placeholder="10.1.1.254"
                        value={deviceNetworkConfigs[selectedDeviceId]?.gateway || ""}
                        onChange={(e) =>
                          updateDeviceConfig(selectedDeviceId, "gateway", e.target.value)
                        }
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Hostname
                      </label>
                      <input
                        type="text"
                        placeholder="device-01"
                        value={deviceNetworkConfigs[selectedDeviceId]?.hostname || ""}
                        onChange={(e) =>
                          updateDeviceConfig(selectedDeviceId, "hostname", e.target.value)
                        }
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  {networkSwitchIds.has(selectedDeviceId) && (
                    <div className="mt-4 rounded border border-emerald-800/50 bg-emerald-900/20 p-3">
                      <h5 className="text-sm font-medium text-emerald-400">
                        Switch-Specific Configuration
                      </h5>
                      <p className="mt-1 text-xs text-emerald-300/70">
                        Go to VLANs tab to configure VLANs and port assignments, or use the Switch Config tab for detailed port settings.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* VLAN Tab */}
          {/* ============================================================== */}
          {activeTab === "vlans" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">VLAN Database</h3>
                <button
                  onClick={handleAddVLAN}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Add VLAN
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-2 py-3 font-medium">ID</th>
                      <th className="px-2 py-3 font-medium">Name</th>
                      <th className="px-2 py-3 font-medium">Subnet</th>
                      <th className="px-2 py-3 font-medium">Gateway</th>
                      <th className="px-2 py-3 font-medium">Description</th>
                      <th className="px-2 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {vlans.map((vlan) => (
                      <VLANRow
                        key={vlan.id}
                        vlan={vlan}
                        onUpdate={handleUpdateVLAN}
                        onRemove={handleRemoveVLAN}
                        canRemove={vlan.id !== 1}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-sm text-slate-500">
                Define VLANs for your network switches. VLAN 1 (Default) cannot be removed.
                Valid VLAN IDs are 1-4094.
              </p>
            </div>
          )}

          {/* ============================================================== */}
          {/* IP Addresses Tab */}
          {/* ============================================================== */}
          {activeTab === "ip-addresses" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">IP Address Management</h3>
                <button
                  onClick={() => setShowAddIPForm(true)}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Assign IP Address
                </button>
              </div>

              {/* Filter by VLAN */}
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-400">Filter by VLAN:</span>
                <select
                  value={selectedVLANFilter}
                  onChange={(e) => setSelectedVLANFilter(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm"
                >
                  <option value="all">All VLANs</option>
                  {vlans.map((vlan) => (
                    <option key={vlan.id} value={vlan.id.toString()}>
                      VLAN {vlan.id} - {vlan.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* IP Addresses Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-3 py-3 font-medium">IP Address</th>
                      <th className="px-3 py-3 font-medium">VLAN</th>
                      <th className="px-3 py-3 font-medium">Device</th>
                      <th className="px-3 py-3 font-medium">Interface</th>
                      <th className="px-3 py-3 font-medium">DNS Name</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIPAddresses.map((ip) => (
                      <tr key={ip.id} className="border-b border-slate-700/50">
                        <td className="px-3 py-2 font-mono text-sm">{ip.address}</td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-slate-700 px-2 py-0.5 text-xs">
                            VLAN {ip.vlanId}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-sm">{ip.deviceName || "—"}</td>
                        <td className="px-3 py-2 text-sm">{ip.interface || "—"}</td>
                        <td className="px-3 py-2 text-sm text-slate-400">{ip.dnsName || "—"}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`flex items-center gap-1 px-2 py-0.5 text-xs rounded ${
                              ip.status === "assigned"
                                ? "bg-emerald-900/30 text-emerald-400 border border-emerald-700/50"
                                : "bg-slate-700 text-slate-400"
                            }`}
                          >
                            {ip.status === "assigned" ? (
                              <LuCircleDot size={10} />
                            ) : (
                              <LuCircle size={10} />
                            )}
                            {ip.status === "assigned" ? "Assigned" : "Available"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => removeIPAddress(ip.id)}
                            className="rounded p-1 text-rose-400 hover:bg-slate-800"
                          >
                            <LuTrash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredIPAddresses.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                          No IP addresses assigned. Click "Assign IP Address" to add one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* IP Assignment Form Modal */}
              {showAddIPForm && (
                <div className="rounded-lg border border-slate-600 bg-slate-800 p-4 space-y-4">
                  <h4 className="text-md font-medium">Assign IP Address</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        IP Address
                      </label>
                      <input
                        type="text"
                        placeholder="10.1.1.10"
                        value={newIP.address || ""}
                        onChange={(e) => setNewIP({ ...newIP, address: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        VLAN
                      </label>
                      <select
                        value={newIP.vlanId || ""}
                        onChange={(e) =>
                          handleIPVlanChange(
                            e.target.value ? parseInt(e.target.value) : undefined
                          )
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="">— Select VLAN —</option>
                        {vlans.map((vlan) => (
                          <option key={vlan.id} value={vlan.id}>
                            VLAN {vlan.id} - {vlan.name} ({vlan.subnet || "No subnet"})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Assign to Device
                      </label>
                      <select
                        value={newIP.deviceId || ""}
                        onChange={(e) => handleIPDeviceChange(e.target.value)}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="">— Unassigned —</option>
                        {(devices || []).map((device) => (
                          <option key={device.id} value={device.id}>
                            {device.name || device.id}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Interface {newIP.deviceId ? "" : "(select device first)"}
                      </label>
                      <select
                        value={newIP.interfaceId || ""}
                        onChange={(e) => handleIPInterfaceChange(e.target.value)}
                        disabled={!newIP.deviceId || loadingInterfaces}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {loadingInterfaces
                            ? "Loading interfaces..."
                            : deviceInterfaces.length === 0 && newIP.deviceId
                            ? "— No interfaces found —"
                            : "— Select Interface —"}
                        </option>
                        {deviceInterfaces.map((iface) => (
                          <option key={iface.id} value={iface.id}>
                            {iface.name}
                            {iface.type_label ? ` (${iface.type_label})` : ""}
                          </option>
                        ))}
                      </select>
                      {newIP.deviceId && deviceInterfaces.length === 0 && !loadingInterfaces && (
                        <p className="text-xs text-amber-500 mt-1">
                          Device not synced with NetBox or has no interfaces
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        DNS Name (optional)
                      </label>
                      <input
                        type="text"
                        placeholder="device-01.local"
                        value={newIP.dnsName || ""}
                        onChange={(e) => setNewIP({ ...newIP, dnsName: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                  </div>

                  {ipValidationError && (
                    <div className="rounded bg-rose-900/30 border border-rose-700/50 px-3 py-2 text-sm text-rose-400">
                      {ipValidationError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setShowAddIPForm(false);
                        setNewIP({});
                        setDeviceInterfaces([]);
                        setIPValidationError(null);
                      }}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold hover:bg-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddIPAddress}
                      className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    >
                      Assign IP
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* IP Ranges Tab */}
          {/* ============================================================== */}
          {activeTab === "ip-ranges" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-indigo-800/50 bg-indigo-900/20 p-4">
                <p className="text-sm text-indigo-300">
                  <span className="font-medium">💡</span> IP ranges are automatically generated from VLAN subnet definitions.
                  Assigned IPs are marked as busy.
                </p>
              </div>

              {/* IP Ranges per VLAN */}
              <div className="space-y-4">
                {vlans.filter((v) => v.subnet).map((vlan) => {
                  const range = calculateIPRange(vlan.subnet!);
                  const assignedIPs = ipAddresses.filter((ip) => ip.vlanId === vlan.id);
                  const busyCount = assignedIPs.filter((ip) => ip.status === "assigned").length;
                  const utilization = range.total > 0 ? ((busyCount / range.total) * 100).toFixed(1) : "0";

                  return (
                    <div
                      key={vlan.id}
                      className="rounded-lg border border-slate-700 bg-slate-800/50 p-4"
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <h4 className="font-medium text-slate-200">
                            VLAN {vlan.id} - {vlan.name}
                          </h4>
                          <p className="text-sm text-slate-400">
                            Subnet: {vlan.subnet} • Gateway: {vlan.gateway || "N/A"}
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-semibold text-slate-200">
                            {busyCount} / {range.total}
                          </div>
                          <div className="text-xs text-slate-400">
                            {utilization}% utilized
                          </div>
                        </div>
                      </div>

                      {/* Utilization Bar */}
                      <div className="h-2 w-full rounded-full bg-slate-700 mb-3">
                        <div
                          className="h-2 rounded-full bg-indigo-500"
                          style={{ width: `${Math.min(100, parseFloat(utilization))}%` }}
                        />
                      </div>

                      {/* IP Range Details */}
                      <div className="grid grid-cols-3 gap-4 text-sm">
                        <div>
                          <span className="text-slate-500">First IP:</span>{" "}
                          <span className="font-mono text-slate-300">{range.firstIP}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Last IP:</span>{" "}
                          <span className="font-mono text-slate-300">{range.lastIP}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Available:</span>{" "}
                          <span className="text-emerald-400">{range.total - busyCount}</span>
                        </div>
                      </div>

                      {/* Assigned IPs in this range with gap indicators */}
                      {assignedIPs.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-slate-700">
                          <span className="text-xs text-slate-500 block mb-2">
                            Assigned Addresses:
                          </span>
                          <div className="flex flex-wrap gap-1 items-center">
                            {(() => {
                              // Helper to convert IP string to number for sorting
                              const ipToNumber = (ip: string): number => {
                                const parts = ip.split("/")[0].split(".").map(Number);
                                return (parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3];
                              };

                              // Sort IPs by numeric value
                              const sortedIPs = [...assignedIPs].sort(
                                (a, b) => ipToNumber(a.address) - ipToNumber(b.address)
                              );

                              // Build elements with gap indicators
                              const elements: React.ReactNode[] = [];
                              sortedIPs.forEach((ip, index) => {
                                // Check if there's a gap before this IP (not consecutive)
                                if (index > 0) {
                                  const prevIPNum = ipToNumber(sortedIPs[index - 1].address);
                                  const currentIPNum = ipToNumber(ip.address);
                                  if (currentIPNum - prevIPNum > 1) {
                                    // There's a gap - add dots
                                    elements.push(
                                      <span
                                        key={`gap-${ip.id}`}
                                        className="text-slate-500 px-1 text-xs"
                                      >
                                        ....
                                      </span>
                                    );
                                  }
                                }
                                // Add the IP badge
                                elements.push(
                                  <span
                                    key={ip.id}
                                    className="rounded bg-emerald-900/30 border border-emerald-700/50 px-2 py-0.5 text-xs font-mono text-emerald-400"
                                  >
                                    {ip.address}
                                  </span>
                                );
                              });
                              return elements;
                            })()}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {vlans.filter((v) => v.subnet).length === 0 && (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-8 text-center">
                    <p className="text-slate-400">
                      No VLANs with subnet definitions. Go to VLANs tab to add subnets.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* Prefixes Tab */}
          {/* ============================================================== */}
          {activeTab === "prefixes" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">IP Prefixes</h3>
                <button
                  onClick={() => setShowAddPrefixForm(true)}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Add Prefix
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-3 py-3 font-medium">Prefix</th>
                      <th className="px-3 py-3 font-medium">VLAN</th>
                      <th className="px-3 py-3 font-medium">Description</th>
                      <th className="px-3 py-3 font-medium">Pool</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {prefixes.map((prefix) => (
                      <tr key={prefix.id} className="border-b border-slate-700/50">
                        <td className="px-3 py-2 font-mono text-sm">{prefix.prefix}</td>
                        <td className="px-3 py-2">
                          {prefix.vlanId ? (
                            <span className="rounded bg-slate-700 px-2 py-0.5 text-xs">
                              VLAN {prefix.vlanId}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 text-sm text-slate-400">
                          {prefix.description || "—"}
                        </td>
                        <td className="px-3 py-2">
                          {prefix.isPool ? (
                            <span className="text-xs text-emerald-400">Yes</span>
                          ) : (
                            <span className="text-xs text-slate-500">No</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-emerald-900/30 px-2 py-0.5 text-xs text-emerald-400">
                            {prefix.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => removePrefix(prefix.id)}
                            className="rounded p-1 text-rose-400 hover:bg-slate-800"
                          >
                            <LuTrash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {prefixes.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                          No prefixes defined. Click "Add Prefix" to create one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add Prefix Form */}
              {showAddPrefixForm && (
                <div className="rounded-lg border border-slate-600 bg-slate-800 p-4 space-y-4">
                  <h4 className="text-md font-medium">Add Prefix</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Prefix (CIDR)
                      </label>
                      <input
                        type="text"
                        placeholder="10.0.0.0/8"
                        value={newPrefix.prefix || ""}
                        onChange={(e) => setNewPrefix({ ...newPrefix, prefix: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        VLAN (optional)
                      </label>
                      <select
                        value={newPrefix.vlanId || ""}
                        onChange={(e) =>
                          setNewPrefix({
                            ...newPrefix,
                            vlanId: e.target.value ? parseInt(e.target.value) : undefined,
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="">— No VLAN —</option>
                        {vlans.map((vlan) => (
                          <option key={vlan.id} value={vlan.id}>
                            VLAN {vlan.id} - {vlan.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Description
                      </label>
                      <input
                        type="text"
                        placeholder="Description"
                        value={newPrefix.description || ""}
                        onChange={(e) =>
                          setNewPrefix({ ...newPrefix, description: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-400">
                        <input
                          type="checkbox"
                          checked={newPrefix.isPool || false}
                          onChange={(e) =>
                            setNewPrefix({ ...newPrefix, isPool: e.target.checked })
                          }
                          className="rounded border-slate-700"
                        />
                        Is Pool
                      </label>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setShowAddPrefixForm(false);
                        setNewPrefix({});
                      }}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold hover:bg-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddPrefix}
                      className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    >
                      Add Prefix
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* Aggregates Tab */}
          {/* ============================================================== */}
          {activeTab === "aggregates" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">IP Aggregates</h3>
                <button
                  onClick={() => setShowAddAggregateForm(true)}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Add Aggregate
                </button>
              </div>

              <p className="text-sm text-slate-500">
                Aggregates define the top-level IP address blocks allocated to your organization by regional internet registries (RIRs).
              </p>

              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-3 py-3 font-medium">Prefix</th>
                      <th className="px-3 py-3 font-medium">RIR</th>
                      <th className="px-3 py-3 font-medium">Description</th>
                      <th className="px-3 py-3 font-medium">Date Added</th>
                      <th className="px-3 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {aggregates.map((agg) => (
                      <tr key={agg.id} className="border-b border-slate-700/50">
                        <td className="px-3 py-2 font-mono text-sm">{agg.prefix}</td>
                        <td className="px-3 py-2 text-sm">{agg.rir || "—"}</td>
                        <td className="px-3 py-2 text-sm text-slate-400">
                          {agg.description || "—"}
                        </td>
                        <td className="px-3 py-2 text-sm text-slate-400">{agg.dateAdded}</td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => removeAggregate(agg.id)}
                            className="rounded p-1 text-rose-400 hover:bg-slate-800"
                          >
                            <LuTrash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {aggregates.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                          No aggregates defined. Click "Add Aggregate" to create one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add Aggregate Form */}
              {showAddAggregateForm && (
                <div className="rounded-lg border border-slate-600 bg-slate-800 p-4 space-y-4">
                  <h4 className="text-md font-medium">Add Aggregate</h4>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Prefix (CIDR)
                      </label>
                      <input
                        type="text"
                        placeholder="10.0.0.0/8"
                        value={newAggregate.prefix || ""}
                        onChange={(e) =>
                          setNewAggregate({ ...newAggregate, prefix: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        RIR
                      </label>
                      <select
                        value={newAggregate.rir || ""}
                        onChange={(e) =>
                          setNewAggregate({ ...newAggregate, rir: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="">— Select RIR —</option>
                        <option value="ARIN">ARIN</option>
                        <option value="RIPE NCC">RIPE NCC</option>
                        <option value="APNIC">APNIC</option>
                        <option value="LACNIC">LACNIC</option>
                        <option value="AFRINIC">AFRINIC</option>
                        <option value="RFC 1918">RFC 1918</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Description
                      </label>
                      <input
                        type="text"
                        placeholder="Description"
                        value={newAggregate.description || ""}
                        onChange={(e) =>
                          setNewAggregate({ ...newAggregate, description: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setShowAddAggregateForm(false);
                        setNewAggregate({});
                      }}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold hover:bg-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddAggregate}
                      className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    >
                      Add Aggregate
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* ASNs Tab */}
          {/* ============================================================== */}
          {activeTab === "asns" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">Autonomous System Numbers</h3>
                <button
                  onClick={() => setShowAddASNForm(true)}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Add ASN
                </button>
              </div>

              <p className="text-sm text-slate-500">
                Track ASNs (Autonomous System Numbers) assigned to your organization or used in BGP configurations.
              </p>

              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-3 py-3 font-medium">ASN</th>
                      <th className="px-3 py-3 font-medium">RIR</th>
                      <th className="px-3 py-3 font-medium">Description</th>
                      <th className="px-3 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {asns.map((asn) => (
                      <tr key={asn.id} className="border-b border-slate-700/50">
                        <td className="px-3 py-2 font-mono text-sm">AS{asn.asn}</td>
                        <td className="px-3 py-2 text-sm">{asn.rir || "—"}</td>
                        <td className="px-3 py-2 text-sm text-slate-400">
                          {asn.description || "—"}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => removeASN(asn.id)}
                            className="rounded p-1 text-rose-400 hover:bg-slate-800"
                          >
                            <LuTrash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {asns.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-slate-500">
                          No ASNs defined. Click "Add ASN" to create one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add ASN Form */}
              {showAddASNForm && (
                <div className="rounded-lg border border-slate-600 bg-slate-800 p-4 space-y-4">
                  <h4 className="text-md font-medium">Add ASN</h4>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        ASN Number
                      </label>
                      <input
                        type="number"
                        placeholder="65000"
                        value={newASN.asn || ""}
                        onChange={(e) =>
                          setNewASN({ ...newASN, asn: parseInt(e.target.value) || 0 })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        RIR
                      </label>
                      <select
                        value={newASN.rir || ""}
                        onChange={(e) => setNewASN({ ...newASN, rir: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="">— Select RIR —</option>
                        <option value="ARIN">ARIN</option>
                        <option value="RIPE NCC">RIPE NCC</option>
                        <option value="APNIC">APNIC</option>
                        <option value="LACNIC">LACNIC</option>
                        <option value="AFRINIC">AFRINIC</option>
                        <option value="Private">Private (64512-65534)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Description
                      </label>
                      <input
                        type="text"
                        placeholder="Description"
                        value={newASN.description || ""}
                        onChange={(e) =>
                          setNewASN({ ...newASN, description: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setShowAddASNForm(false);
                        setNewASN({});
                      }}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold hover:bg-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddASN}
                      className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    >
                      Add ASN
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* VRFs Tab */}
          {/* ============================================================== */}
          {activeTab === "vrfs" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium">Virtual Routing & Forwarding</h3>
                <button
                  onClick={() => setShowAddVRFForm(true)}
                  className="flex items-center gap-2 rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                >
                  <LuPlus size={16} />
                  Add VRF
                </button>
              </div>

              <p className="text-sm text-slate-500">
                VRFs allow you to maintain multiple routing tables on a single device for network segmentation.
              </p>

              <div className="overflow-x-auto rounded-lg border border-slate-700">
                <table className="w-full">
                  <thead className="bg-slate-800 text-left text-sm">
                    <tr>
                      <th className="px-3 py-3 font-medium">Name</th>
                      <th className="px-3 py-3 font-medium">Route Distinguisher</th>
                      <th className="px-3 py-3 font-medium">Description</th>
                      <th className="px-3 py-3 font-medium">Enforce Unique</th>
                      <th className="px-3 py-3 font-medium w-12"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {vrfs.map((vrf) => (
                      <tr key={vrf.id} className="border-b border-slate-700/50">
                        <td className="px-3 py-2 font-medium text-sm">{vrf.name}</td>
                        <td className="px-3 py-2 font-mono text-sm">{vrf.rd || "—"}</td>
                        <td className="px-3 py-2 text-sm text-slate-400">
                          {vrf.description || "—"}
                        </td>
                        <td className="px-3 py-2">
                          {vrf.enforceUnique ? (
                            <span className="text-xs text-emerald-400">Yes</span>
                          ) : (
                            <span className="text-xs text-slate-500">No</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => removeVRF(vrf.id)}
                            className="rounded p-1 text-rose-400 hover:bg-slate-800"
                          >
                            <LuTrash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {vrfs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                          No VRFs defined. Click "Add VRF" to create one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add VRF Form */}
              {showAddVRFForm && (
                <div className="rounded-lg border border-slate-600 bg-slate-800 p-4 space-y-4">
                  <h4 className="text-md font-medium">Add VRF</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Name
                      </label>
                      <input
                        type="text"
                        placeholder="VRF name"
                        value={newVRF.name || ""}
                        onChange={(e) => setNewVRF({ ...newVRF, name: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Route Distinguisher
                      </label>
                      <input
                        type="text"
                        placeholder="65000:1"
                        value={newVRF.rd || ""}
                        onChange={(e) => setNewVRF({ ...newVRF, rd: e.target.value })}
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Description
                      </label>
                      <input
                        type="text"
                        placeholder="Description"
                        value={newVRF.description || ""}
                        onChange={(e) =>
                          setNewVRF({ ...newVRF, description: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1 flex items-center">
                      <label className="flex items-center gap-2 text-sm font-medium text-slate-400">
                        <input
                          type="checkbox"
                          checked={newVRF.enforceUnique || false}
                          onChange={(e) =>
                            setNewVRF({ ...newVRF, enforceUnique: e.target.checked })
                          }
                          className="rounded border-slate-700"
                        />
                        Enforce Unique IP Space
                      </label>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => {
                        setShowAddVRFForm(false);
                        setNewVRF({});
                      }}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-semibold hover:bg-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddVRF}
                      className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
                    >
                      Add VRF
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* Switch Config Tab */}
          {/* ============================================================== */}
          {activeTab === "switches" && (
            <div className="space-y-6">
              {/* Device Selector */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-300">
                  Select Network Switch
                </label>
                <select
                  value={selectedDeviceId || ""}
                  onChange={(e) => setSelectedDeviceId(e.target.value || null)}
                  className="w-full max-w-md rounded border border-slate-700 bg-slate-800 px-3 py-2"
                >
                  <option value="">— Select a switch —</option>
                  {designatedSwitches.map((device) => (
                    <option key={device.id} value={device.id}>
                      {getDeviceUiName(device)} ({device.deviceType || "Unknown Type"})
                    </option>
                  ))}
                </select>
                {designatedSwitches.length === 0 && (
                  <p className="text-sm text-amber-400">
                    No switches have been designated. Go to the Devices tab and click "Designate as Switch" on devices you want to configure.
                  </p>
                )}
              </div>

              {/* Selected Device Configuration */}
              {selectedDeviceData && (
                <div className="space-y-6 rounded-lg border border-slate-700 bg-slate-800/50 p-4">
                  <h4 className="text-lg font-medium">
                    Device Configuration: {getDeviceUiName(selectedDeviceData)}
                  </h4>

                  {/* Device Info Grid */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Management IP
                      </label>
                      <input
                        type="text"
                        value={selectedSwitchConfig?.managementIP || ""}
                        onChange={(e) =>
                          handleUpdateSwitchConfig({ managementIP: e.target.value })
                        }
                        placeholder="10.1.1.1"
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Subnet Mask (CIDR)
                      </label>
                      <input
                        type="text"
                        value={selectedSwitchConfig?.subnet || ""}
                        onChange={(e) =>
                          handleUpdateSwitchConfig({ subnet: e.target.value })
                        }
                        placeholder="24"
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Gateway
                      </label>
                      <input
                        type="text"
                        value={selectedSwitchConfig?.gateway || ""}
                        onChange={(e) =>
                          handleUpdateSwitchConfig({ gateway: e.target.value })
                        }
                        placeholder="10.1.1.254"
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Hostname
                      </label>
                      <input
                        type="text"
                        value={selectedSwitchConfig?.hostname || ""}
                        onChange={(e) =>
                          handleUpdateSwitchConfig({ hostname: e.target.value })
                        }
                        placeholder="sw-core-01"
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-slate-400">
                        Loopback IP
                      </label>
                      <input
                        type="text"
                        value={selectedSwitchConfig?.loopbackIP || ""}
                        onChange={(e) =>
                          handleUpdateSwitchConfig({ loopbackIP: e.target.value })
                        }
                        placeholder="192.168.1.1"
                        className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2"
                      />
                    </div>
                  </div>

                  {/* Port Configuration */}
                  <div className="space-y-3">
                    <h5 className="text-md font-medium text-slate-300">
                      Port Configuration
                    </h5>
                    {selectedDeviceData.ports && selectedDeviceData.ports.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-slate-700">
                        <table className="w-full">
                          <thead className="bg-slate-800 text-left text-xs">
                            <tr>
                              <th className="px-2 py-2 font-medium">Port</th>
                              <th className="px-2 py-2 font-medium">Description</th>
                              <th className="px-2 py-2 font-medium">Mode</th>
                              <th className="px-2 py-2 font-medium">VLAN(s)</th>
                              <th className="px-2 py-2 font-medium">Speed</th>
                              <th className="px-2 py-2 font-medium">Duplex</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedDeviceData.ports.map((port) => {
                              const portConfig =
                                selectedSwitchConfig?.ports[port.id] ||
                                createDefaultPortConfig(port.id);
                              return (
                                <PortConfigRow
                                  key={port.id}
                                  portId={port.id}
                                  config={portConfig}
                                  vlans={vlans}
                                  onUpdate={handleUpdatePortConfig}
                                />
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">
                        No ports defined for this device.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* Export to NetBox Tab */}
          {/* ============================================================== */}
          {activeTab === "generate" && (
            <div className="space-y-6">
              {/* Export Summary */}
              <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-4">
                <h4 className="mb-3 font-medium text-slate-200">Export Summary</h4>
                <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
                  <div className="rounded bg-slate-800 p-3">
                    <span className="text-slate-500">VLANs:</span>
                    <span className="ml-2 font-semibold text-slate-200">{vlans.length}</span>
                  </div>
                  <div className="rounded bg-slate-800 p-3">
                    <span className="text-slate-500">IP Addresses:</span>
                    <span className="ml-2 font-semibold text-slate-200">{ipAddresses.length}</span>
                  </div>
                  <div className="rounded bg-slate-800 p-3">
                    <span className="text-slate-500">Network Switches:</span>
                    <span className="ml-2 font-semibold text-slate-200">{networkSwitchIds.size}</span>
                  </div>
                  <div className="rounded bg-slate-800 p-3">
                    <span className="text-slate-500">Devices with IP Config:</span>
                    <span className="ml-2 font-semibold text-slate-200">
                      {Object.keys(deviceNetworkConfigs).length}
                    </span>
                  </div>
                </div>
              </div>

              {/* Validation Results */}
              <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-slate-200">Validation Results</h4>
                  <button
                    onClick={validateConfig}
                    className="rounded bg-slate-700 px-3 py-1 text-xs hover:bg-slate-600"
                  >
                    Re-validate
                  </button>
                </div>
                {validationErrors.length === 0 ? (
                  <div className="flex items-center gap-2 text-emerald-400">
                    <LuCheck size={18} />
                    <span>Configuration is valid and ready to export</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {validationErrors.map((error, idx) => (
                      <div
                        key={`err-${idx}`}
                        className="flex items-start gap-2 text-rose-400"
                      >
                        <LuAlertCircle size={18} className="mt-0.5 flex-shrink-0" />
                        <span className="text-sm">{error}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Export Options */}
              <div className="grid gap-4 md:grid-cols-2">
                {/* Export to NetBox */}
                <button
                  onClick={handleExportToNetBox}
                  disabled={isExporting || validationErrors.length > 0}
                  className="flex flex-col items-center justify-center gap-3 rounded-lg border border-slate-700 bg-slate-800/50 p-6 hover:border-indigo-500 hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="rounded-full bg-indigo-600/20 p-3">
                    <LuUpload size={24} className="text-indigo-400" />
                  </div>
                  <div className="text-center">
                    <div className="font-semibold text-slate-200">Export to NetBox</div>
                    <div className="text-xs text-slate-400 mt-1">
                      Sync VLANs, IPs, and network config
                    </div>
                  </div>
                  {isExporting && (
                    <span className="text-xs text-indigo-400">Exporting...</span>
                  )}
                </button>

                {/* Download Ansible Playbooks */}
                <button
                  onClick={handleGenerateAnsible}
                  disabled={isGenerating || validationErrors.length > 0}
                  className="flex flex-col items-center justify-center gap-3 rounded-lg border border-slate-700 bg-slate-800/50 p-6 hover:border-emerald-500 hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="rounded-full bg-emerald-600/20 p-3">
                    <LuFileCode size={24} className="text-emerald-400" />
                  </div>
                  <div className="text-center">
                    <div className="font-semibold text-slate-200">Download Ansible</div>
                    <div className="text-xs text-slate-400 mt-1">
                      Generate deployment playbooks
                    </div>
                  </div>
                  {isGenerating && (
                    <span className="text-xs text-emerald-400">Generating...</span>
                  )}
                </button>
              </div>

              {/* Export Result */}
              {exportResult && (
                <div
                  className={`rounded-lg border p-4 ${
                    exportResult.success
                      ? "border-emerald-700/50 bg-emerald-900/10"
                      : "border-rose-700/50 bg-rose-900/10"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {exportResult.success ? (
                      <LuCheck size={20} className="text-emerald-400 mt-0.5" />
                    ) : (
                      <LuAlertCircle size={20} className="text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div
                        className={`font-medium ${
                          exportResult.success ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {exportResult.success ? "Export Successful" : "Export Failed"}
                      </div>
                      {exportResult.details && (
                        <div className="mt-2 text-sm text-slate-400 space-y-1">
                          <div>VLANs: {exportResult.details.vlans?.created || 0} created</div>
                          <div>
                            IP Addresses: {exportResult.details.ip_addresses?.created || 0} created
                          </div>
                          <div>
                            Prefixes: {exportResult.details.prefixes?.created || 0} created
                          </div>
                        </div>
                      )}
                      {exportResult.errors && exportResult.errors.length > 0 && (
                        <div className="mt-2 text-sm text-rose-400">
                          Errors: {exportResult.errors.join(", ")}
                        </div>
                      )}
                    </div>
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
