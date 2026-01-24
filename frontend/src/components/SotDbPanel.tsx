// frontend/src/components/SotDbPanel.tsx
/**
 * SoT-DB Panel - Main UI for Leonardo's internal Source of Truth Database.
 *
 * This component provides a NetBox-like interface for managing infrastructure data:
 * - Sites, Locations, Racks
 * - Manufacturers, Device Roles, Device Types
 * - Devices
 */

import React, { useCallback, useEffect, useState } from "react";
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

type Tab = "overview" | "sites" | "locations" | "racks" | "manufacturers" | "roles" | "device-types" | "devices";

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

  // Filter state
  const [selectedSite, setSelectedSite] = useState<number | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<number | null>(null);

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createFormData, setCreateFormData] = useState<Record<string, any>>({});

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
    }
  }, [activeTab, open]);

  // Reload when filters change
  useEffect(() => {
    if (activeTab === "locations") loadLocations();
    if (activeTab === "racks") loadRacks();
    if (activeTab === "devices") loadDevices();
  }, [selectedSite, selectedLocation]);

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
          await createSotRack(createFormData as { name: string; site_id: number });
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
        case "devices":
          await createSotDevice(createFormData as { name: string; device_type_id: number; role_id: number; site_id: number });
          await loadDevices();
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
                    <input
                      type="color"
                      value={`#${createFormData.color || "9e9e9e"}`}
                      onChange={(e) => setCreateFormData({ ...createFormData, color: e.target.value.slice(1) })}
                      style={{
                        padding: "4px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        cursor: "pointer",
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
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 100px", gap: 12, marginBottom: 12 }}>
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
                  <div style={{ display: "flex", gap: 8 }}>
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
        </div>
      </div>
    </div>
  );
}
