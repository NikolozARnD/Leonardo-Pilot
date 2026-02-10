// frontend/src/components/modals/ExcelImportModal.tsx
/**
 * ExcelImportModal - 3-step wizard for importing equipment from Excel proposals.
 *
 * Steps:
 * 1. Upload & Parse — file picker, preview parsed products
 * 2. AI Enrich & Review — AI classification, user can toggle/edit
 * 3. Commit — select site, choose what to create, commit to SoT-DB
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  parseEquipmentExcel,
  aiEnrichProducts,
  commitImport,
  fetchSotSites,
  fetchSotRoles,
  fetchSotChoices,
  updateSotRole,
  type ExcelParseResult,
  type EnrichedProduct,
  type ImportCommitResult,
  type SotSite,
  type SotDeviceRole,
} from "../../lib/sotdb";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete: () => void;
};

type Step = "upload" | "enrich" | "commit";

export default function ExcelImportModal({
  isOpen,
  onClose,
  onImportComplete,
}: Props) {
  const [step, setStep] = useState<Step>("upload");

  // Upload state
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseResult, setParseResult] = useState<ExcelParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Enrich state
  const [enriching, setEnriching] = useState(false);
  const [enriched, setEnriched] = useState<EnrichedProduct[]>([]);
  const [enrichError, setEnrichError] = useState<string | null>(null);

  // Commit state
  const [sites, setSites] = useState<SotSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null);
  const [createDevices, setCreateDevices] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(
    null,
  );
  const [commitError, setCommitError] = useState<string | null>(null);

  // Role colors from SoT-DB
  const [roleColors, setRoleColors] = useState<Record<string, string>>({});

  // Role color editing in enrichment step
  const [editingColorIdx, setEditingColorIdx] = useState<number | null>(null);

  // Expanded port detail row
  const [expandedRow, setExpandedRow] = useState<number | null>(null);

  // Load role colors when enrichment step is active
  useEffect(() => {
    if (step === "enrich" && Object.keys(roleColors).length === 0) {
      fetchSotRoles()
        .then((roles: SotDeviceRole[]) => {
          const map: Record<string, string> = {};
          for (const r of roles) {
            map[r.slug] = r.color;
            map[r.name] = r.color;
          }
          setRoleColors(map);
        })
        .catch(() => {
          // non-fatal, colors won't show
        });
    }
  }, [step]);

  if (!isOpen) return null;

  // ---------- Upload Step ----------

  const handleFile = async (file: File) => {
    if (
      !file.name.toLowerCase().endsWith(".xlsx") &&
      !file.name.toLowerCase().endsWith(".xls")
    ) {
      setParseError("Only .xlsx / .xls files are supported");
      return;
    }
    setParsing(true);
    setParseError(null);
    setParseResult(null);
    try {
      const result = await parseEquipmentExcel(file);
      setParseResult(result);
      if (!result.ok) {
        setParseError(result.errors.join("; "));
      }
    } catch (err: any) {
      setParseError(err.message || "Failed to parse file");
    } finally {
      setParsing(false);
    }
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, []);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  // ---------- Enrich Step ----------

  const handleEnrich = async () => {
    if (!parseResult?.products.length) return;
    setEnriching(true);
    setEnrichError(null);
    try {
      const result = await aiEnrichProducts(
        parseResult.products.map((p) => ({
          row_number: p.row_number,
          supplier: p.supplier,
          manufacturer: p.manufacturer,
          model_code: p.model_code,
          description: p.description,
          description_en: p.description_en,
          quantity: p.quantity,
          weight: p.weight,
          height: p.height,
          power: p.power,
          material_id: p.material_id,
        })),
      );
      const withSelection = result.enriched.map((p) => ({
        ...p,
        _selected: p.is_device !== false,
      }));
      setEnriched(withSelection);
      setStep("enrich");
    } catch (err: any) {
      setEnrichError(err.message || "AI enrichment failed");
    } finally {
      setEnriching(false);
    }
  };

  const toggleProduct = (idx: number) => {
    setEnriched((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, _selected: !p._selected } : p)),
    );
  };

  const updateProductField = (
    idx: number,
    field: string,
    value: string | number,
  ) => {
    setEnriched((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)),
    );
  };

  // ---------- Commit Step ----------

  const goToCommit = async () => {
    try {
      const s = await fetchSotSites();
      setSites(s);
    } catch {
      // non-fatal
    }
    setStep("commit");
  };

  const handleCommit = async () => {
    const selected = enriched.filter((p) => p._selected !== false && p.is_device !== false);
    if (!selected.length) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const result = await commitImport(selected, selectedSiteId, createDevices, roleColors);
      setCommitResult(result);
    } catch (err: any) {
      setCommitError(err.message || "Commit failed");
    } finally {
      setCommitting(false);
    }
  };

  // ---------- Render ----------

  const selectedCount = enriched.filter((p) => p._selected !== false).length;
  const deviceCount = enriched.filter((p) => p.is_device !== false).length;
  const nonDeviceCount = enriched.filter((p) => p.is_device === false).length;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.55)",
        display: "grid",
        placeItems: "center",
        zIndex: 80,
      }}
      onClick={undefined}
    >
      <div
        style={{
          width: "92vw",
          maxWidth: 1200,
          maxHeight: "92vh",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 28,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 20,
          }}
        >
          <h2 style={{ color: "#e2e8f0", margin: 0, fontSize: 22 }}>
            Import Equipment from Excel
          </h2>
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              color: "#94a3b8",
              fontSize: 20,
              cursor: "pointer",
            }}
          >
            ×
          </button>
        </div>

        {/* Step Indicator */}
        <div
          style={{
            display: "flex",
            gap: 8,
            marginBottom: 20,
          }}
        >
          {(["upload", "enrich", "commit"] as Step[]).map((s, i) => (
            <div
              key={s}
              style={{
                flex: 1,
                padding: "8px 0",
                textAlign: "center",
                fontSize: 15,
                fontWeight: step === s ? 600 : 400,
                color: step === s ? "#fff" : "#64748b",
                borderBottom: `2px solid ${step === s ? "#2563eb" : "#1e293b"}`,
              }}
            >
              {i + 1}. {s === "upload" ? "Upload & Parse" : s === "enrich" ? "AI Enrich & Review" : "Commit"}
            </div>
          ))}
        </div>

        {/* Content area (scrollable) */}
        <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
          {/* ============ STEP 1: UPLOAD ============ */}
          {step === "upload" && (
            <div>
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClick={() => fileRef.current?.click()}
                style={{
                  border: `2px dashed ${dragOver ? "#2563eb" : "#334155"}`,
                  borderRadius: 8,
                  padding: 40,
                  textAlign: "center",
                  cursor: "pointer",
                  background: dragOver ? "rgba(37,99,235,0.1)" : "#0f172a",
                  transition: "all 0.2s",
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: "none" }}
                  onChange={onFileChange}
                />
                <div
                  style={{ fontSize: 32, marginBottom: 8, color: "#64748b" }}
                >
                  {parsing ? "..." : "+"}
                </div>
                <div style={{ color: "#94a3b8", fontSize: 14 }}>
                  {parsing
                    ? "Parsing Excel file..."
                    : "Drop an Excel file here or click to browse"}
                </div>
                <div style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}>
                  Supports .xlsx and .xls files (max 20MB)
                </div>
              </div>

              {/* Parse Error */}
              {parseError && (
                <div
                  style={{
                    marginTop: 12,
                    padding: 12,
                    background: "#1c1117",
                    border: "1px solid #7f1d1d",
                    borderRadius: 8,
                    color: "#fca5a5",
                    fontSize: 13,
                  }}
                >
                  {parseError}
                </div>
              )}

              {/* Parse Result Preview */}
              {parseResult?.ok && (
                <div style={{ marginTop: 16 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 12,
                    }}
                  >
                    <span style={{ color: "#e2e8f0", fontSize: 14 }}>
                      Found{" "}
                      <strong>{parseResult.total_rows}</strong> products from{" "}
                      <strong>
                        {parseResult.unique_manufacturers.length}
                      </strong>{" "}
                      manufacturers
                    </span>
                    <span
                      style={{ color: "#64748b", fontSize: 12 }}
                    >
                      Sheet: {parseResult.sheet_name}
                    </span>
                  </div>

                  {/* Product table preview */}
                  <div
                    style={{
                      maxHeight: 300,
                      overflowY: "auto",
                      borderRadius: 8,
                      border: "1px solid #1e293b",
                    }}
                  >
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: 12,
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            background: "#1e293b",
                            position: "sticky",
                            top: 0,
                          }}
                        >
                          <th style={thStyle}>#</th>
                          <th style={thStyle}>Manufacturer</th>
                          <th style={thStyle}>Model</th>
                          <th style={thStyle}>Description</th>
                          <th style={thStyle}>Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parseResult.products.map((p, i) => (
                          <tr
                            key={i}
                            style={{
                              background: i % 2 === 0 ? "#0f172a" : "#131c2e",
                            }}
                          >
                            <td style={tdStyle}>{p.row_number}</td>
                            <td style={tdStyle}>{p.manufacturer || "-"}</td>
                            <td style={tdStyle}>{p.model_code || "-"}</td>
                            <td
                              style={{
                                ...tdStyle,
                                maxWidth: 250,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {p.description || p.description_en || "-"}
                            </td>
                            <td style={tdStyle}>{p.quantity}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {parseResult.errors.length > 0 && (
                    <div
                      style={{
                        marginTop: 8,
                        color: "#fbbf24",
                        fontSize: 12,
                      }}
                    >
                      {parseResult.errors.length} parse warning(s)
                    </div>
                  )}

                  <div style={{ marginTop: 16, textAlign: "right" }}>
                    <button onClick={handleEnrich} disabled={enriching} style={primaryBtnStyle}>
                      {enriching
                        ? `AI is analyzing ${parseResult.total_rows} products (in batches of 30)...`
                        : `Enrich ${parseResult.total_rows} products with AI`}
                    </button>
                  </div>

                  {enrichError && (
                    <div
                      style={{
                        marginTop: 8,
                        color: "#fca5a5",
                        fontSize: 13,
                      }}
                    >
                      {enrichError}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ============ STEP 2: ENRICH ============ */}
          {step === "enrich" && (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                }}
              >
                <span style={{ color: "#e2e8f0", fontSize: 16 }}>
                  {selectedCount} of {enriched.length} products selected
                  {nonDeviceCount > 0 && (
                    <span style={{ color: "#94a3b8", fontSize: 13, marginLeft: 12 }}>
                      ({deviceCount} device{deviceCount !== 1 ? "s" : ""}, {nonDeviceCount} non-device{nonDeviceCount !== 1 ? "s" : ""} detected)
                    </span>
                  )}
                </span>
                <button
                  onClick={() =>
                    setEnriched((prev) =>
                      prev.map((p) => ({
                        ...p,
                        _selected: selectedCount < enriched.length,
                      })),
                    )
                  }
                  style={secondaryBtnStyle}
                >
                  {selectedCount === enriched.length
                    ? "Deselect All"
                    : "Select All"}
                </button>
              </div>

              <div
                style={{
                  maxHeight: 500,
                  overflowY: "auto",
                  borderRadius: 8,
                  border: "1px solid #1e293b",
                }}
              >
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
                        background: "#1e293b",
                        position: "sticky",
                        top: 0,
                        zIndex: 2,
                      }}
                    >
                      <th style={thStyle}></th>
                      <th style={thStyle}>Manufacturer</th>
                      <th style={thStyle}>Model</th>
                      <th style={thStyle}>Role</th>
                      <th style={thStyle}>U</th>
                      <th style={thStyle}>Ports</th>
                      <th style={thStyle}>Description</th>
                      <th style={thStyle}>Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enriched.map((p, i) => {
                      const isNonDevice = p.is_device === false;
                      const roleColor = roleColors[p.ai_role || "other"] || roleColors[p.ai_role || ""] || "";
                      const portCount = p.ai_ports?.length ?? 0;
                      const interfaces = p.ai_ports?.filter((pt) => pt.direction === "interface" || pt.type?.includes("base") || pt.type === "virtual" || pt.type === "other") || [];
                      const rearPorts = p.ai_ports?.filter((pt) => pt.direction === "rear" || pt.type?.includes("p8c") || pt.type?.includes("bnc") || pt.type?.includes("lc") || pt.type?.includes("fc") || pt.type?.includes("sc") || pt.type === "8p8c") || [];
                      // If no clear categorization, show all as generic ports
                      const hasCategories = interfaces.length > 0 || rearPorts.length > 0;
                      const isExpanded = expandedRow === i;
                      return (
                        <React.Fragment key={i}>
                          <tr
                            style={{
                              background: isNonDevice ? "#0d1117" : (i % 2 === 0 ? "#0f172a" : "#131c2e"),
                              opacity: p._selected === false ? 0.4 : (isNonDevice ? 0.55 : 1),
                            }}
                          >
                            <td style={tdStyle}>
                              <input
                                type="checkbox"
                                checked={p._selected !== false}
                                onChange={() => toggleProduct(i)}
                                style={{ width: 16, height: 16 }}
                              />
                            </td>
                            <td style={{ ...tdStyle, fontWeight: 500, color: isNonDevice ? "#64748b" : "#e2e8f0" }}>
                              {p.ai_manufacturer_normalized || p.manufacturer || "-"}
                            </td>
                            <td style={{ ...tdStyle, fontWeight: 600, color: isNonDevice ? "#64748b" : "#e2e8f0" }}>{p.model_code || "-"}</td>
                            <td style={tdStyle}>
                              {isNonDevice ? (
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span style={{
                                    padding: "2px 8px",
                                    borderRadius: 4,
                                    background: "#1c1117",
                                    border: "1px solid #7f1d1d",
                                    color: "#fca5a5",
                                    fontSize: 10,
                                    fontWeight: 700,
                                    textTransform: "uppercase",
                                    letterSpacing: "0.05em",
                                    whiteSpace: "nowrap",
                                  }}>
                                    NON-DEVICE
                                  </span>
                                  {p.skip_reason && (
                                    <span style={{ color: "#94a3b8", fontSize: 11 }} title={p.skip_reason}>
                                      {p.skip_reason}
                                    </span>
                                  )}
                                </div>
                              ) : (
                              <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative" }}>
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingColorIdx(editingColorIdx === i ? null : i);
                                  }}
                                  title="Click to change color"
                                  style={{
                                    display: "inline-block",
                                    width: 14,
                                    height: 14,
                                    borderRadius: 3,
                                    background: roleColor ? `#${roleColor.replace(/^#/, "")}` : "#64748b",
                                    border: editingColorIdx === i ? "2px solid #60a5fa" : "1px solid #475569",
                                    flexShrink: 0,
                                    cursor: "pointer",
                                  }}
                                />
                                {editingColorIdx === i && (
                                  <div
                                    style={{
                                      position: "absolute",
                                      top: 22,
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
                                    {ROLE_COLOR_PALETTE.map((c) => (
                                      <div
                                        key={c}
                                        onClick={() => {
                                          const role = p.ai_role || "other";
                                          setRoleColors((prev) => ({
                                            ...prev,
                                            [role]: c,
                                          }));
                                          setEditingColorIdx(null);
                                        }}
                                        style={{
                                          width: 20,
                                          height: 20,
                                          borderRadius: 3,
                                          background: `#${c.replace(/^#/, "")}`,
                                          cursor: "pointer",
                                          border: roleColor === c ? "2px solid #fff" : "2px solid transparent",
                                        }}
                                        title={`#${c}`}
                                      />
                                    ))}
                                  </div>
                                )}
                                <select
                                  value={p.ai_role || "other"}
                                  onChange={(e) =>
                                    updateProductField(i, "ai_role", e.target.value)
                                  }
                                  style={inlineSelectStyle}
                                >
                                  {ROLE_OPTIONS.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              )}
                            </td>
                            <td style={{ ...tdStyle, color: isNonDevice ? "#64748b" : "#e2e8f0" }}>
                              {isNonDevice ? (
                                <span style={{ color: "#64748b" }}>-</span>
                              ) : (
                              <input
                                type="number"
                                min={0}
                                max={50}
                                value={p.ai_u_height ?? 1}
                                onChange={(e) =>
                                  updateProductField(
                                    i,
                                    "ai_u_height",
                                    parseInt(e.target.value) || 0,
                                  )
                                }
                                style={{
                                  ...inlineSelectStyle,
                                  width: 48,
                                  textAlign: "center",
                                }}
                              />
                              )}
                            </td>
                            <td style={tdStyle}>
                              {isNonDevice ? (
                                <span style={{ color: "#64748b" }}>-</span>
                              ) : portCount > 0 ? (
                                <button
                                  onClick={() => setExpandedRow(isExpanded ? null : i)}
                                  style={{
                                    background: "none",
                                    border: "1px solid #334155",
                                    borderRadius: 4,
                                    color: "#60a5fa",
                                    cursor: "pointer",
                                    fontSize: 12,
                                    padding: "2px 8px",
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 4,
                                  }}
                                >
                                  <span>{portCount} port{portCount > 1 ? "s" : ""}</span>
                                  <span style={{ fontSize: 10 }}>{isExpanded ? "\u25B2" : "\u25BC"}</span>
                                </button>
                              ) : (
                                <span style={{ color: "#64748b" }}>-</span>
                              )}
                            </td>
                            <td
                              style={{
                                ...tdStyle,
                                maxWidth: 220,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: isNonDevice ? "#64748b" : "#e2e8f0",
                              }}
                              title={p.ai_description || p.description || ""}
                            >
                              {p.ai_description || p.description || "-"}
                            </td>
                            <td style={{ ...tdStyle, textAlign: "center", color: isNonDevice ? "#64748b" : "#e2e8f0" }}>{p.quantity ?? 1}</td>
                          </tr>
                          {/* Expanded port detail row */}
                          {isExpanded && portCount > 0 && (
                            <tr style={{ background: "#0a1628" }}>
                              <td colSpan={8} style={{ padding: "8px 16px 12px 40px", borderBottom: "1px solid #1e293b" }}>
                                <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 6, fontWeight: 600 }}>
                                  Port Details for {p.model_code || "this product"}
                                </div>
                                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                                  <thead>
                                    <tr style={{ borderBottom: "1px solid #1e293b" }}>
                                      <th style={{ textAlign: "left", padding: "4px 8px", color: "#64748b", fontSize: 11, fontWeight: 500 }}>Name</th>
                                      <th style={{ textAlign: "left", padding: "4px 8px", color: "#64748b", fontSize: 11, fontWeight: 500 }}>Type</th>
                                      <th style={{ textAlign: "left", padding: "4px 8px", color: "#64748b", fontSize: 11, fontWeight: 500 }}>Direction / Kind</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {p.ai_ports!.map((port, pi) => (
                                      <tr key={pi} style={{ borderBottom: "1px solid #141d2e" }}>
                                        <td style={{ padding: "4px 8px", color: "#e2e8f0", fontFamily: "monospace" }}>{port.name}</td>
                                        <td style={{ padding: "4px 8px" }}>
                                          <span style={{
                                            padding: "1px 6px",
                                            borderRadius: 3,
                                            background: "#1e293b",
                                            color: "#93c5fd",
                                            fontSize: 11,
                                          }}>
                                            {port.type || "other"}
                                          </span>
                                        </td>
                                        <td style={{ padding: "4px 8px" }}>
                                          <span style={{
                                            padding: "1px 6px",
                                            borderRadius: 3,
                                            background: port.direction === "OUT" ? "#1a1a2e" : port.direction === "IN" ? "#0f2a1a" : "#1e293b",
                                            color: port.direction === "OUT" ? "#f87171" : port.direction === "IN" ? "#4ade80" : "#94a3b8",
                                            fontSize: 11,
                                          }}>
                                            {port.direction || "interface"}
                                          </span>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                {!hasCategories && (
                                  <div style={{ marginTop: 4, color: "#64748b", fontSize: 11, fontStyle: "italic" }}>
                                    All ports listed as generic interface ports. Port types will be determined during commit.
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  marginTop: 16,
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <button
                  onClick={() => setStep("upload")}
                  style={secondaryBtnStyle}
                >
                  Back
                </button>
                <button
                  onClick={goToCommit}
                  disabled={selectedCount === 0}
                  style={{
                    ...primaryBtnStyle,
                    opacity: selectedCount === 0 ? 0.5 : 1,
                  }}
                >
                  Continue with {selectedCount} products
                </button>
              </div>
            </div>
          )}

          {/* ============ STEP 3: COMMIT ============ */}
          {step === "commit" && (
            <div>
              {!commitResult ? (
                <>
                  <div style={{ marginBottom: 16 }}>
                    <label
                      style={{
                        color: "#94a3b8",
                        fontSize: 13,
                        display: "block",
                        marginBottom: 6,
                      }}
                    >
                      Target Site (required for creating device instances)
                    </label>
                    <select
                      value={selectedSiteId ?? ""}
                      onChange={(e) =>
                        setSelectedSiteId(
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: 6,
                        color: "#e2e8f0",
                        fontSize: 13,
                      }}
                    >
                      <option value="">-- No site (types only) --</option>
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ marginBottom: 20 }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        color: "#e2e8f0",
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={createDevices}
                        onChange={(e) => setCreateDevices(e.target.checked)}
                        disabled={!selectedSiteId}
                      />
                      Also create device instances (not just types)
                    </label>
                    {createDevices && !selectedSiteId && (
                      <div
                        style={{
                          color: "#fbbf24",
                          fontSize: 12,
                          marginTop: 4,
                        }}
                      >
                        Select a site to create device instances
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      padding: 16,
                      background: "#1e293b",
                      borderRadius: 8,
                      marginBottom: 16,
                    }}
                  >
                    <div
                      style={{
                        color: "#94a3b8",
                        fontSize: 13,
                        marginBottom: 8,
                      }}
                    >
                      This will create:
                    </div>
                    <ul
                      style={{
                        color: "#e2e8f0",
                        fontSize: 13,
                        margin: 0,
                        paddingLeft: 20,
                      }}
                    >
                      <li>Manufacturers (as needed)</li>
                      <li>Device Roles (as needed)</li>
                      <li>
                        Device Types with interface templates (
                        {selectedCount} types)
                      </li>
                      {createDevices && selectedSiteId && (
                        <li>
                          Device Instances (
                          {enriched
                            .filter((p) => p._selected !== false)
                            .reduce(
                              (sum, p) => sum + (p.quantity ?? 1),
                              0,
                            )}{" "}
                          devices)
                        </li>
                      )}
                    </ul>
                  </div>

                  {commitError && (
                    <div
                      style={{
                        marginBottom: 12,
                        padding: 12,
                        background: "#1c1117",
                        border: "1px solid #7f1d1d",
                        borderRadius: 8,
                        color: "#fca5a5",
                        fontSize: 13,
                      }}
                    >
                      {commitError}
                    </div>
                  )}

                  {/* Device vs non-device summary */}
                  {nonDeviceCount > 0 && (
                    <div
                      style={{
                        marginBottom: 12,
                        padding: 10,
                        background: "#131c2e",
                        borderRadius: 6,
                        fontSize: 13,
                        color: "#94a3b8",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span style={{ color: "#4ade80", fontWeight: 600 }}>
                        {enriched.filter((p) => p._selected !== false && p.is_device !== false).length} device{enriched.filter((p) => p._selected !== false && p.is_device !== false).length !== 1 ? "s" : ""} selected
                      </span>
                      <span>,</span>
                      <span style={{ color: "#fca5a5" }}>
                        {nonDeviceCount} non-device{nonDeviceCount !== 1 ? "s" : ""} excluded
                      </span>
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <button
                      onClick={() => setStep("enrich")}
                      style={secondaryBtnStyle}
                    >
                      Back
                    </button>
                    <button
                      onClick={handleCommit}
                      disabled={committing || enriched.filter((p) => p._selected !== false && p.is_device !== false).length === 0}
                      style={{
                        ...primaryBtnStyle,
                        opacity: enriched.filter((p) => p._selected !== false && p.is_device !== false).length === 0 ? 0.5 : 1,
                      }}
                    >
                      {committing
                        ? "Committing..."
                        : `Commit ${enriched.filter((p) => p._selected !== false && p.is_device !== false).length} devices to SoT-DB`}
                    </button>
                  </div>
                </>
              ) : (
                /* Commit Result Summary */
                <div>
                  <div
                    style={{
                      padding: 20,
                      background: "#0f2a1a",
                      border: "1px solid #166534",
                      borderRadius: 8,
                      marginBottom: 16,
                    }}
                  >
                    <h3
                      style={{
                        color: "#4ade80",
                        margin: "0 0 12px",
                        fontSize: 16,
                      }}
                    >
                      Import Complete
                    </h3>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 8,
                        fontSize: 13,
                        color: "#e2e8f0",
                      }}
                    >
                      <div>
                        Manufacturers created:{" "}
                        <strong>{commitResult.created.manufacturers}</strong>
                      </div>
                      <div>
                        Roles created:{" "}
                        <strong>{commitResult.created.roles}</strong>
                      </div>
                      <div>
                        Device Types created:{" "}
                        <strong>{commitResult.created.device_types}</strong>
                      </div>
                      <div>
                        Devices created:{" "}
                        <strong>{commitResult.created.devices}</strong>
                      </div>
                    </div>
                  </div>

                  {commitResult.errors.length > 0 && (
                    <div
                      style={{
                        padding: 12,
                        background: "#1c1117",
                        border: "1px solid #7f1d1d",
                        borderRadius: 8,
                        marginBottom: 16,
                        maxHeight: 120,
                        overflowY: "auto",
                      }}
                    >
                      <div
                        style={{
                          color: "#fbbf24",
                          fontSize: 12,
                          marginBottom: 4,
                        }}
                      >
                        {commitResult.errors.length} warning(s):
                      </div>
                      {commitResult.errors.map((e, i) => (
                        <div
                          key={i}
                          style={{ color: "#fca5a5", fontSize: 12 }}
                        >
                          {e}
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ textAlign: "right" }}>
                    <button
                      onClick={() => {
                        onImportComplete();
                        onClose();
                      }}
                      style={primaryBtnStyle}
                    >
                      Done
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

// ---------- Constants ----------

const ROLE_OPTIONS = [
  "camera",
  "switcher",
  "router",
  "monitor",
  "recorder",
  "encoder",
  "decoder",
  "embedder",
  "distribution_amp",
  "ccu",
  "multiviewer",
  "sync",
  "framesync",
  "converter",
  "patch_panel",
  "power_supply",
  "server",
  "network_switch",
  "audio_mixer",
  "intercom",
  "test_generator",
  "media_player",
  "graphics",
  "tally",
  "antenna",
  "transmitter",
  "receiver",
  "other",
];

// NetBox-compatible color palette for role colors
const ROLE_COLOR_PALETTE = [
  "9e9e9e", "607d8b", "795548", "f44336", "e91e63",
  "9c27b0", "673ab7", "3f51b5", "2196f3", "03a9f4",
  "00bcd4", "009688", "4caf50", "8bc34a", "cddc39",
  "ffeb3b", "ffc107", "ff9800", "ff5722", "aa1409",
  "c4122f", "2f6a31", "3f51b5", "0277bd", "d32f2f",
];

// ---------- Shared Inline Styles ----------

const thStyle: React.CSSProperties = {
  padding: "10px 12px",
  textAlign: "left",
  color: "#94a3b8",
  fontWeight: 600,
  fontSize: 12,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
};

const tdStyle: React.CSSProperties = {
  padding: "8px 12px",
  color: "#e2e8f0",
  borderBottom: "1px solid #1e293b",
};

const primaryBtnStyle: React.CSSProperties = {
  padding: "10px 20px",
  background: "#2563eb",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  cursor: "pointer",
  fontSize: 14,
  fontWeight: 600,
};

const secondaryBtnStyle: React.CSSProperties = {
  padding: "8px 16px",
  background: "#334155",
  color: "#e2e8f0",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
  fontSize: 13,
};

const inlineSelectStyle: React.CSSProperties = {
  background: "#1e293b",
  border: "1px solid #334155",
  borderRadius: 4,
  color: "#e2e8f0",
  fontSize: 12,
  padding: "4px 6px",
};
