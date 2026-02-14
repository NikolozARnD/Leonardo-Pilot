/**
 * ManualExcelRegistrationModal — Manual equipment registration from AX-format Excel files.
 *
 * Parses Lithuanian ERP Excel exports, shows an editable equipment table,
 * and registers items (manufacturers, device types, devices) into SoT-DB
 * one-by-one or in bulk.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  parseEquipmentExcelManual,
  fetchSotRoles,
  fetchSotSites,
  fetchSotManufacturers,
  fetchSotDeviceTypes,
  createSotManufacturer,
  createSotDeviceType,
  createSotDevice,
  createSotRole,
  createSotLicense,
  type ManualExcelItem,
  type ManualExcelParseResult,
  type SotDeviceRole,
  type SotSite,
  type SotManufacturer,
  type SotDeviceType,
} from "../../lib/sotdb";

// ── Types ──

type ItemType = "device" | "license";

type TableItem = ManualExcelItem & {
  _index: number;
  _selected: boolean;
  _roleId: number | null;
  _type: ItemType;
  _registered: boolean;
  _registering: boolean;
  _error: string | null;
};

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onComplete: () => void;
};

// ── Color palette for roles ──
const ROLE_COLORS = [
  "#2196f3", "#e91e63", "#9c27b0", "#00bcd4", "#4caf50", "#ff9800",
  "#f44336", "#3f51b5", "#009688", "#ffc107", "#795548", "#607d8b",
];

// ── Slug helper ──
function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ── Component ──

export default function ManualExcelRegistrationModal({ isOpen, onClose, onComplete }: Props) {
  // ── Data state ──
  const [items, setItems] = useState<TableItem[]>([]);
  const [parseResult, setParseResult] = useState<ManualExcelParseResult | null>(null);

  // ── Reference data ──
  const [roles, setRoles] = useState<SotDeviceRole[]>([]);
  const [sites, setSites] = useState<SotSite[]>([]);
  const [manufacturers, setManufacturers] = useState<SotManufacturer[]>([]);
  const [deviceTypes, setDeviceTypes] = useState<SotDeviceType[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null);

  // ── Upload state ──
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Bulk registration ──
  const [bulkRegistering, setBulkRegistering] = useState(false);

  // ── Serial popover ──
  const [serialPopoverIdx, setSerialPopoverIdx] = useState<number | null>(null);

  // ── Create role inline ──
  const [creatingRoleForIdx, setCreatingRoleForIdx] = useState<number | null>(null);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleColor, setNewRoleColor] = useState(ROLE_COLORS[0]);
  const [creatingRole, setCreatingRole] = useState(false);

  // ── Load reference data on mount ──
  useEffect(() => {
    if (!isOpen) return;
    Promise.all([
      fetchSotRoles(),
      fetchSotSites(),
      fetchSotManufacturers(),
      fetchSotDeviceTypes(),
    ]).then(([r, s, m, dt]) => {
      setRoles(r);
      setSites(s);
      setManufacturers(m);
      setDeviceTypes(dt);
      if (s.length === 1) setSelectedSiteId(s[0].id);
    });
  }, [isOpen]);

  // ── File handling ──
  const handleFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".xlsx") && !file.name.toLowerCase().endsWith(".xls")) {
      setUploadError("Only .xlsx / .xls files are supported");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setUploadError("File too large (max 20MB)");
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const result = await parseEquipmentExcelManual(file);
      setParseResult(result);
      setItems(
        result.unique_items.map((item, idx) => ({
          ...item,
          _index: idx,
          _selected: true,
          _roleId: null,
          _type: "device" as ItemType,
          _registered: false,
          _registering: false,
          _error: null,
        })),
      );
    } catch (e: any) {
      setUploadError(e.message || "Failed to parse Excel file");
    } finally {
      setUploading(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  // ── Item field update ──
  const updateItem = useCallback((idx: number, patch: Partial<TableItem>) => {
    setItems((prev) => prev.map((it) => (it._index === idx ? { ...it, ...patch } : it)));
  }, []);

  // ── Select all / deselect all ──
  const selectedCount = items.filter((i) => i._selected && !i._registered).length;
  const totalUnregistered = items.filter((i) => !i._registered).length;

  const toggleSelectAll = useCallback(() => {
    const allSelected = selectedCount === totalUnregistered;
    setItems((prev) =>
      prev.map((it) => (it._registered ? it : { ...it, _selected: !allSelected })),
    );
  }, [selectedCount, totalUnregistered]);

  // ── Find or create manufacturer ──
  const findOrCreateManufacturer = useCallback(
    async (name: string): Promise<number> => {
      const slug = toSlug(name);
      const existing = manufacturers.find(
        (m) => m.name.toLowerCase() === name.toLowerCase() || m.slug === slug,
      );
      if (existing) return existing.id;

      const created = await createSotManufacturer({ name, slug });
      setManufacturers((prev) => [...prev, created]);
      return created.id;
    },
    [manufacturers],
  );

  // ── Find or create device type ──
  const findOrCreateDeviceType = useCallback(
    async (model: string, manufacturerId: number, partNumber: string, description: string): Promise<number> => {
      const existing = deviceTypes.find(
        (dt) =>
          dt.model.toLowerCase() === model.toLowerCase() &&
          dt.manufacturer_id === manufacturerId,
      );
      if (existing) return existing.id;

      const slug = toSlug(`${model}`);
      const created = await createSotDeviceType({
        model,
        slug,
        manufacturer_id: manufacturerId,
        part_number: partNumber,
        description,
        u_height: 1,
      });
      setDeviceTypes((prev) => [...prev, created]);
      return created.id;
    },
    [deviceTypes],
  );

  // ── Register a single item ──
  const registerItem = useCallback(
    async (idx: number) => {
      const item = items.find((i) => i._index === idx);
      if (!item || item._registered || item._registering) return;

      // Validation
      if (!item._roleId) {
        updateItem(idx, { _error: "Please select a role" });
        return;
      }
      if (item._type === "device" && !selectedSiteId) {
        updateItem(idx, { _error: "Please select a site" });
        return;
      }

      updateItem(idx, { _registering: true, _error: null });

      try {
        if (item._type === "license") {
          // Create license catalog entry
          await createSotLicense({
            license_name: item.model,
            product_code: item.model_code,
            model: item.model,
            description: item.description,
          });
        } else {
          // Device registration
          const manufacturerId = await findOrCreateManufacturer(item.manufacturer || "Unknown");
          const deviceTypeId = await findOrCreateDeviceType(
            item.model,
            manufacturerId,
            item.model_code,
            item.description,
          );

          for (let n = 0; n < item.quantity; n++) {
            const serial = item.serial_numbers[n] || undefined;
            await createSotDevice({
              name: `${item.model} #${n + 1}`,
              device_type_id: deviceTypeId,
              role_id: item._roleId!,
              site_id: selectedSiteId!,
              serial,
            });
          }
        }

        updateItem(idx, { _registered: true, _registering: false });
      } catch (e: any) {
        updateItem(idx, { _registering: false, _error: e.message || "Registration failed" });
      }
    },
    [items, selectedSiteId, findOrCreateManufacturer, findOrCreateDeviceType, updateItem],
  );

  // ── Bulk register ──
  const registerSelected = useCallback(async () => {
    const toRegister = items.filter((i) => i._selected && !i._registered && !i._registering);
    if (toRegister.length === 0) return;

    // Validate all
    let hasError = false;
    for (const item of toRegister) {
      if (!item._roleId) {
        updateItem(item._index, { _error: "Please select a role" });
        hasError = true;
      }
      if (item._type === "device" && !selectedSiteId) {
        updateItem(item._index, { _error: "Please select a site" });
        hasError = true;
      }
    }
    if (hasError) return;

    setBulkRegistering(true);
    for (const item of toRegister) {
      await registerItem(item._index);
    }
    setBulkRegistering(false);
  }, [items, selectedSiteId, registerItem, updateItem]);

  // ── Create role handler ──
  const handleCreateRole = useCallback(async () => {
    if (!newRoleName.trim()) return;
    setCreatingRole(true);
    try {
      const created = await createSotRole({
        name: newRoleName.trim(),
        slug: toSlug(newRoleName.trim()),
        color: newRoleColor.replace("#", ""),
      });
      setRoles((prev) => [...prev, created]);
      if (creatingRoleForIdx !== null) {
        updateItem(creatingRoleForIdx, { _roleId: created.id });
      }
      setCreatingRoleForIdx(null);
      setNewRoleName("");
      setNewRoleColor(ROLE_COLORS[0]);
    } catch (e: any) {
      // swallow
    } finally {
      setCreatingRole(false);
    }
  }, [newRoleName, newRoleColor, creatingRoleForIdx, updateItem]);

  // ── Close handler ──
  const handleClose = useCallback(() => {
    const registeredCount = items.filter((i) => i._registered).length;
    if (registeredCount > 0) {
      onComplete();
    } else {
      onClose();
    }
  }, [items, onClose, onComplete]);

  if (!isOpen) return null;

  const registeredCount = items.filter((i) => i._registered).length;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.7)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        style={{
          width: "95vw",
          height: "95vh",
          background: "#0b1220",
          borderRadius: 12,
          border: "1px solid #1e293b",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* ── Header ── */}
        <div
          style={{
            padding: "16px 24px",
            borderBottom: "1px solid #1e293b",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <h2 style={{ margin: 0, color: "#e2e8f0", fontSize: 18, fontWeight: 600 }}>
              Manual Equipment Registration
            </h2>
            {parseResult && (
              <span style={{ color: "#94a3b8", fontSize: 13 }}>
                {parseResult.unique_items.length} unique items from "{parseResult.sheet_name}"
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* Site selector */}
            {items.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label style={{ color: "#94a3b8", fontSize: 12, fontWeight: 500 }}>Site:</label>
                <select
                  value={selectedSiteId ?? ""}
                  onChange={(e) => setSelectedSiteId(e.target.value ? Number(e.target.value) : null)}
                  style={{
                    background: "#1e293b",
                    color: "#e2e8f0",
                    border: "1px solid #334155",
                    borderRadius: 6,
                    padding: "4px 8px",
                    fontSize: 13,
                  }}
                >
                  <option value="">-- Select Site --</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              onClick={handleClose}
              style={{
                background: "none",
                border: "none",
                color: "#94a3b8",
                fontSize: 22,
                cursor: "pointer",
                padding: "4px 8px",
                lineHeight: 1,
              }}
            >
              &times;
            </button>
          </div>
        </div>

        {/* ── Upload zone (shown when no items parsed) ── */}
        {items.length === 0 && (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 40 }}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              style={{
                width: 500,
                padding: "60px 40px",
                border: `2px dashed ${dragOver ? "#14b8a6" : "#334155"}`,
                borderRadius: 12,
                background: dragOver ? "rgba(20,184,166,0.05)" : "#0f172a",
                textAlign: "center",
                cursor: uploading ? "wait" : "pointer",
                transition: "border-color 0.2s, background 0.2s",
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                  e.target.value = "";
                }}
              />
              {uploading ? (
                <p style={{ color: "#94a3b8", fontSize: 15 }}>Parsing Excel file...</p>
              ) : (
                <>
                  <p style={{ color: "#e2e8f0", fontSize: 16, fontWeight: 500, margin: "0 0 8px" }}>
                    Drop an AX-format Excel file here
                  </p>
                  <p style={{ color: "#64748b", fontSize: 13, margin: 0 }}>
                    or click to browse (.xlsx / .xls, max 20MB)
                  </p>
                </>
              )}
              {uploadError && (
                <p style={{ color: "#ef4444", fontSize: 13, marginTop: 12 }}>{uploadError}</p>
              )}
            </div>
          </div>
        )}

        {/* ── Equipment table ── */}
        {items.length > 0 && (
          <div style={{ flex: 1, overflow: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 13,
              }}
            >
              <thead>
                <tr
                  style={{
                    position: "sticky",
                    top: 0,
                    background: "#0f172a",
                    zIndex: 2,
                  }}
                >
                  <th style={thStyle}>
                    <input
                      type="checkbox"
                      checked={selectedCount === totalUnregistered && totalUnregistered > 0}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th style={thStyle}>#</th>
                  <th style={{ ...thStyle, minWidth: 150 }}>Model</th>
                  <th style={{ ...thStyle, minWidth: 140 }}>Part Number</th>
                  <th style={{ ...thStyle, minWidth: 200 }}>Description</th>
                  <th style={{ ...thStyle, minWidth: 130 }}>Manufacturer</th>
                  <th style={thStyle}>Qty</th>
                  <th style={thStyle}>Serials</th>
                  <th style={{ ...thStyle, minWidth: 170 }}>Role</th>
                  <th style={thStyle}>Type</th>
                  <th style={{ ...thStyle, minWidth: 100 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item._index}
                    style={{
                      borderBottom: "1px solid #1e293b",
                      borderLeft: item._registered ? "3px solid #22c55e" : "3px solid transparent",
                      background: item._registered
                        ? "rgba(34,197,94,0.04)"
                        : "transparent",
                      opacity: item._registered ? 0.7 : 1,
                    }}
                    onMouseEnter={(e) => {
                      if (!item._registered) {
                        (e.currentTarget as HTMLElement).style.background = "rgba(37,99,235,0.08)";
                      }
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.background = item._registered
                        ? "rgba(34,197,94,0.04)"
                        : "transparent";
                    }}
                  >
                    {/* Checkbox */}
                    <td style={tdStyle}>
                      <input
                        type="checkbox"
                        checked={item._selected}
                        disabled={item._registered}
                        onChange={(e) => updateItem(item._index, { _selected: e.target.checked })}
                      />
                    </td>

                    {/* Row number */}
                    <td style={{ ...tdStyle, color: "#64748b" }}>{item._index + 1}</td>

                    {/* Model (editable) */}
                    <td style={tdStyle}>
                      <input
                        value={item.model}
                        disabled={item._registered}
                        onChange={(e) => updateItem(item._index, { model: e.target.value })}
                        style={inlineInputStyle}
                      />
                    </td>

                    {/* Part Number (editable) */}
                    <td style={tdStyle}>
                      <input
                        value={item.model_code}
                        disabled={item._registered}
                        onChange={(e) => updateItem(item._index, { model_code: e.target.value })}
                        style={inlineInputStyle}
                      />
                    </td>

                    {/* Description (editable) */}
                    <td style={tdStyle}>
                      <input
                        value={item.description}
                        disabled={item._registered}
                        onChange={(e) => updateItem(item._index, { description: e.target.value })}
                        style={{ ...inlineInputStyle, width: "100%" }}
                      />
                    </td>

                    {/* Manufacturer (editable dropdown) */}
                    <td style={tdStyle}>
                      <input
                        list={`mfr-list-${item._index}`}
                        value={item.manufacturer}
                        disabled={item._registered}
                        onChange={(e) => updateItem(item._index, { manufacturer: e.target.value })}
                        style={inlineInputStyle}
                      />
                      <datalist id={`mfr-list-${item._index}`}>
                        {manufacturers.map((m) => (
                          <option key={m.id} value={m.name} />
                        ))}
                      </datalist>
                    </td>

                    {/* Quantity (read-only) */}
                    <td style={{ ...tdStyle, textAlign: "center", fontWeight: 600 }}>
                      {item.quantity}
                    </td>

                    {/* Serials */}
                    <td style={{ ...tdStyle, position: "relative" }}>
                      {item.serial_numbers.length > 0 ? (
                        <button
                          onClick={() =>
                            setSerialPopoverIdx(serialPopoverIdx === item._index ? null : item._index)
                          }
                          style={{
                            background: "#1e293b",
                            border: "1px solid #334155",
                            borderRadius: 4,
                            color: "#e2e8f0",
                            padding: "2px 8px",
                            cursor: "pointer",
                            fontSize: 12,
                          }}
                        >
                          {item.serial_numbers.length} SN{item.serial_numbers.length !== 1 ? "s" : ""}
                        </button>
                      ) : (
                        <span style={{ color: "#475569" }}>&mdash;</span>
                      )}
                      {serialPopoverIdx === item._index && item.serial_numbers.length > 0 && (
                        <div
                          style={{
                            position: "absolute",
                            top: "100%",
                            left: 0,
                            zIndex: 10,
                            background: "#1e293b",
                            border: "1px solid #334155",
                            borderRadius: 6,
                            padding: 8,
                            minWidth: 180,
                            maxHeight: 200,
                            overflow: "auto",
                          }}
                        >
                          {item.serial_numbers.map((sn, snIdx) => (
                            <div
                              key={snIdx}
                              style={{ color: "#e2e8f0", fontSize: 12, padding: "2px 0", fontFamily: "monospace" }}
                            >
                              {sn}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>

                    {/* Role dropdown */}
                    <td style={tdStyle}>
                      {creatingRoleForIdx === item._index ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <input
                            placeholder="Role name"
                            value={newRoleName}
                            onChange={(e) => setNewRoleName(e.target.value)}
                            style={{ ...inlineInputStyle, width: 120 }}
                            autoFocus
                          />
                          <div style={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
                            {ROLE_COLORS.map((c) => (
                              <div
                                key={c}
                                onClick={() => setNewRoleColor(c)}
                                style={{
                                  width: 14,
                                  height: 14,
                                  borderRadius: "50%",
                                  background: c,
                                  cursor: "pointer",
                                  border: c === newRoleColor ? "2px solid #fff" : "2px solid transparent",
                                }}
                              />
                            ))}
                          </div>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button
                              onClick={handleCreateRole}
                              disabled={creatingRole || !newRoleName.trim()}
                              style={{
                                background: "#2563eb",
                                color: "#fff",
                                border: "none",
                                borderRadius: 4,
                                padding: "2px 8px",
                                fontSize: 11,
                                cursor: "pointer",
                              }}
                            >
                              Create
                            </button>
                            <button
                              onClick={() => {
                                setCreatingRoleForIdx(null);
                                setNewRoleName("");
                              }}
                              style={{
                                background: "none",
                                color: "#94a3b8",
                                border: "none",
                                fontSize: 11,
                                cursor: "pointer",
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          {item._roleId && (
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: "50%",
                                background: `#${roles.find((r) => r.id === item._roleId)?.color || "666"}`,
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <select
                            value={item._roleId ?? ""}
                            disabled={item._registered}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "__create__") {
                                setCreatingRoleForIdx(item._index);
                              } else {
                                updateItem(item._index, {
                                  _roleId: val ? Number(val) : null,
                                  _error: null,
                                });
                              }
                            }}
                            style={{
                              background: "#1e293b",
                              color: "#e2e8f0",
                              border: item._error?.includes("role")
                                ? "1px solid #ef4444"
                                : "1px solid #334155",
                              borderRadius: 4,
                              padding: "2px 4px",
                              fontSize: 12,
                              maxWidth: 140,
                            }}
                          >
                            <option value="">-- Select --</option>
                            {roles
                              .filter((r) => r.is_default)
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            {roles.filter((r) => !r.is_default).length > 0 && (
                              <optgroup label="Custom Roles">
                                {roles
                                  .filter((r) => !r.is_default)
                                  .map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {r.name}
                                    </option>
                                  ))}
                              </optgroup>
                            )}
                            <option value="__create__">+ Create Role</option>
                          </select>
                        </div>
                      )}
                    </td>

                    {/* Type toggle */}
                    <td style={tdStyle}>
                      <select
                        value={item._type}
                        disabled={item._registered}
                        onChange={(e) =>
                          updateItem(item._index, { _type: e.target.value as ItemType })
                        }
                        style={{
                          background: "#1e293b",
                          color: "#e2e8f0",
                          border: "1px solid #334155",
                          borderRadius: 4,
                          padding: "2px 4px",
                          fontSize: 12,
                        }}
                      >
                        <option value="device">Device</option>
                        <option value="license">License</option>
                      </select>
                    </td>

                    {/* Actions */}
                    <td style={tdStyle}>
                      {item._registered ? (
                        <span style={{ color: "#22c55e", fontWeight: 600, fontSize: 16 }}>&#10003;</span>
                      ) : item._registering ? (
                        <span style={{ color: "#94a3b8", fontSize: 12 }}>...</span>
                      ) : (
                        <div>
                          <button
                            onClick={() => registerItem(item._index)}
                            style={{
                              background: "#2563eb",
                              color: "#fff",
                              border: "none",
                              borderRadius: 4,
                              padding: "3px 10px",
                              fontSize: 12,
                              cursor: "pointer",
                            }}
                          >
                            Register
                          </button>
                          {item._error && (
                            <div style={{ color: "#ef4444", fontSize: 11, marginTop: 2 }}>
                              {item._error}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Action bar ── */}
        {items.length > 0 && (
          <div
            style={{
              padding: "12px 24px",
              borderTop: "1px solid #1e293b",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexShrink: 0,
              background: "#0f172a",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button
                onClick={toggleSelectAll}
                style={{
                  background: "none",
                  border: "1px solid #334155",
                  borderRadius: 6,
                  color: "#94a3b8",
                  padding: "6px 12px",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {selectedCount === totalUnregistered ? "Deselect All" : "Select All"}
              </button>
              {registeredCount > 0 && (
                <span style={{ color: "#22c55e", fontSize: 13 }}>
                  {registeredCount} of {items.length} registered
                </span>
              )}
            </div>

            <span style={{ color: "#94a3b8", fontSize: 13 }}>
              {selectedCount} of {totalUnregistered} items selected
            </span>

            <button
              onClick={registerSelected}
              disabled={bulkRegistering || selectedCount === 0}
              style={{
                background: bulkRegistering || selectedCount === 0 ? "#334155" : "#2563eb",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                padding: "8px 20px",
                fontSize: 14,
                fontWeight: 600,
                cursor: bulkRegistering || selectedCount === 0 ? "not-allowed" : "pointer",
              }}
            >
              {bulkRegistering
                ? "Registering..."
                : `Register Selected (${selectedCount})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Shared styles ──

const thStyle: React.CSSProperties = {
  padding: "8px 10px",
  textAlign: "left",
  color: "#94a3b8",
  fontWeight: 600,
  fontSize: 12,
  borderBottom: "1px solid #1e293b",
  whiteSpace: "nowrap",
};

const tdStyle: React.CSSProperties = {
  padding: "6px 10px",
  color: "#e2e8f0",
  verticalAlign: "middle",
};

const inlineInputStyle: React.CSSProperties = {
  background: "#0f172a",
  color: "#e2e8f0",
  border: "1px solid #334155",
  borderRadius: 4,
  padding: "3px 6px",
  fontSize: 12,
  width: "100%",
};
