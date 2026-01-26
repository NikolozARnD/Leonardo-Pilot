/**
 * Network Switch Configuration Modal
 *
 * Provides UI for configuring network switches:
 * - VLAN database management
 * - Per-switch configuration (management IP, hostname, etc.)
 * - Per-port Layer 2/3 settings
 * - Ansible playbook generation
 */

import React, { useState, useMemo, useCallback } from "react";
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

// ============================================================================
// Types
// ============================================================================

interface NetworkConfigModalProps {
  open: boolean;
  onClose: () => void;
  devices: GraphState["devices"];
  projectId: string | null;
}

type TabId = "vlans" | "switches" | "generate";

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
  const [activeTab, setActiveTab] = useState<TabId>("vlans");
  const [vlans, setVlans] = useState<VLAN[]>(DEFAULT_VLANS);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [switchConfigs, setSwitchConfigs] = useState<Record<string, SwitchConfig>>({});
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validationWarnings, setValidationWarnings] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Filter only network switches from devices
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

  // Get selected device
  const selectedDevice = useMemo(() => {
    if (!selectedDeviceId) return null;
    return networkSwitches.find((d) => d.id === selectedDeviceId) || null;
  }, [networkSwitches, selectedDeviceId]);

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
  // Render
  // -------------------------------------------------------------------------

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[85vh] w-[90vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <div className="flex items-center gap-3">
            <LuNetwork className="h-6 w-6 text-indigo-400" />
            <h2 className="text-xl font-semibold">Network Switch Configuration</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <LuX size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-700">
          {[
            { id: "vlans" as TabId, label: "VLANs", icon: LuList },
            { id: "switches" as TabId, label: "Switch Config", icon: LuSettings },
            { id: "generate" as TabId, label: "Generate Ansible", icon: LuDownload },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-3 text-sm font-medium transition-colors ${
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
                  {networkSwitches.map((device) => (
                    <option key={device.id} value={device.id}>
                      {getDeviceUiName(device)} ({device.deviceType || "Unknown Type"})
                    </option>
                  ))}
                </select>
                {networkSwitches.length === 0 && (
                  <p className="text-sm text-amber-400">
                    No network switches found in the project. Add a network switch device from the catalog.
                  </p>
                )}
              </div>

              {/* Selected Device Configuration */}
              {selectedDevice && (
                <div className="space-y-6 rounded-lg border border-slate-700 bg-slate-800/50 p-4">
                  <h4 className="text-lg font-medium">
                    Device Configuration: {getDeviceUiName(selectedDevice)}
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
                    {selectedDevice.ports && selectedDevice.ports.length > 0 ? (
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
                            {selectedDevice.ports.map((port) => {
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
          {/* Generate Ansible Tab */}
          {/* ============================================================== */}
          {activeTab === "generate" && (
            <div className="space-y-6">
              {/* Validation Results */}
              <div className="space-y-3">
                <h4 className="text-lg font-medium">Validation Results</h4>
                <button
                  onClick={validateConfig}
                  className="rounded bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600"
                >
                  Run Validation
                </button>

                {validationErrors.length === 0 && validationWarnings.length === 0 ? (
                  <div className="flex items-center gap-2 text-emerald-400">
                    <LuCheck size={18} />
                    <span>Configuration is valid</span>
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
                    {validationWarnings.map((warning, idx) => (
                      <div
                        key={`warn-${idx}`}
                        className="flex items-start gap-2 text-amber-400"
                      >
                        <LuAlertCircle size={18} className="mt-0.5 flex-shrink-0" />
                        <span className="text-sm">{warning}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Output Preview */}
              <div className="space-y-3">
                <h4 className="text-lg font-medium">Ansible Playbook Output</h4>
                <div className="rounded-lg border border-slate-700 bg-slate-800 p-4">
                  <p className="mb-2 text-sm text-slate-400">
                    The following files will be generated:
                  </p>
                  <ul className="list-inside list-disc space-y-1 text-sm font-mono text-slate-300">
                    <li>inventory.yml</li>
                    <li>group_vars/switches.yml</li>
                    <li>host_vars/&lt;hostname&gt;.yml (per device)</li>
                    <li>playbooks/01-base-config.yml</li>
                    <li>playbooks/02-vlan-config.yml</li>
                    <li>playbooks/03-interface-config.yml</li>
                  </ul>
                </div>
              </div>

              {/* Summary */}
              <div className="rounded-lg border border-slate-700 bg-slate-800 p-4">
                <h5 className="mb-2 font-medium">Configuration Summary</h5>
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <span className="text-slate-400">VLANs:</span>{" "}
                    <span className="font-medium">{vlans.length}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Switches:</span>{" "}
                    <span className="font-medium">
                      {Object.keys(switchConfigs).length}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Configured Ports:</span>{" "}
                    <span className="font-medium">
                      {Object.values(switchConfigs).reduce(
                        (sum, cfg) => sum + Object.keys(cfg.ports).length,
                        0
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Generate Button */}
              <button
                onClick={handleGenerateAnsible}
                disabled={isGenerating || validationErrors.length > 0}
                className="flex w-full items-center justify-center gap-2 rounded bg-indigo-600 px-4 py-3 font-semibold hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LuDownload size={20} />
                {isGenerating ? "Generating..." : "Download Ansible Playbooks"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
