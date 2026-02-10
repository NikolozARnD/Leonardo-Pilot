// frontend/src/components/modals/CreateProjectModal.tsx
/**
 * CreateProjectModal - Multi-step wizard for creating new projects.
 *
 * Step 1: Name + Source of Truth selection
 * Step 2 (SoT-DB only): Site selection / creation
 * Step 3 (SoT-DB only): Location selection / creation
 * Step 4 (SoT-DB only): Optional Excel import
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchSotSites,
  fetchSotLocations,
  createSotSite,
  createSotLocation,
  parseEquipmentExcel,
  aiEnrichProducts,
  commitImport,
  type SotSite,
  type SotLocation,
  type ExcelParseResult,
  type EnrichedProduct,
  type ImportCommitResult,
} from "../../lib/sotdb";

export type SourceOfTruth = "netbox" | "sotdb";

export type CreateProjectResult = {
  name: string;
  source: SourceOfTruth;
  sotdbSiteId?: number;
  sotdbLocationIds?: number[];
};

type Props = {
  open: boolean;
  onClose: () => void;
  onConfirm: (name: string, source: SourceOfTruth, opts?: { sotdbSiteId?: number; sotdbLocationIds?: number[] }) => void;
  defaultName?: string;
};

type WizardStep = "basics" | "site" | "locations" | "excel" | "confirm";

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  background: "#1e293b",
  border: "2px solid #334155",
  borderRadius: 6,
  color: "#e2e8f0",
  fontSize: 14,
  boxSizing: "border-box",
  outline: "none",
};

const btnPrimary: React.CSSProperties = {
  padding: "8px 16px",
  borderRadius: 6,
  border: "none",
  background: "#3b82f6",
  color: "#fff",
  cursor: "pointer",
  fontSize: 13,
};

const btnSecondary: React.CSSProperties = {
  padding: "8px 16px",
  borderRadius: 6,
  border: "1px solid #475569",
  background: "transparent",
  color: "#94a3b8",
  cursor: "pointer",
  fontSize: 13,
};

export default function CreateProjectModal({
  open,
  onClose,
  onConfirm,
  defaultName = "Untitled Project",
}: Props) {
  // Step 1 state
  const [name, setName] = useState(defaultName);
  const [source, setSource] = useState<SourceOfTruth>("netbox");

  // Wizard step
  const [step, setStep] = useState<WizardStep>("basics");

  // Step 2 - Site
  const [sites, setSites] = useState<SotSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null);
  const [newSiteName, setNewSiteName] = useState("");
  const [creatingSite, setCreatingSite] = useState(false);

  // Step 3 - Locations
  const [allLocations, setAllLocations] = useState<SotLocation[]>([]);
  const [selectedLocationIds, setSelectedLocationIds] = useState<number[]>([]);
  const [newLocationName, setNewLocationName] = useState("");
  const [creatingLocation, setCreatingLocation] = useState(false);

  // Step 4 - Excel import
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [parseResult, setParseResult] = useState<ExcelParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [enriched, setEnriched] = useState<EnrichedProduct[]>([]);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  // Reset on open/close
  useEffect(() => {
    if (open) {
      setName(defaultName);
      setSource("netbox");
      setStep("basics");
      setSelectedSiteId(null);
      setNewSiteName("");
      setSelectedLocationIds([]);
      setNewLocationName("");
      setParseResult(null);
      setEnriched([]);
      setCommitResult(null);
    }
  }, [open, defaultName]);

  // Load sites when entering site step
  useEffect(() => {
    if (step === "site") {
      setLoadingSites(true);
      fetchSotSites()
        .then(setSites)
        .catch(() => {})
        .finally(() => setLoadingSites(false));
    }
  }, [step]);

  // Load locations for selected site
  useEffect(() => {
    if (step === "locations" && selectedSiteId) {
      fetchSotLocations({ site_id: selectedSiteId })
        .then(setAllLocations)
        .catch(() => setAllLocations([]));
    }
  }, [step, selectedSiteId]);

  const handleCreateSite = async () => {
    if (!newSiteName.trim()) return;
    setCreatingSite(true);
    try {
      const site = await createSotSite({ name: newSiteName.trim() });
      setSites((prev) => [...prev, site]);
      setSelectedSiteId(site.id);
      setNewSiteName("");
    } catch (e: any) {
      alert(e?.message || "Failed to create site");
    } finally {
      setCreatingSite(false);
    }
  };

  const handleCreateLocation = async () => {
    if (!newLocationName.trim() || !selectedSiteId) return;
    setCreatingLocation(true);
    try {
      const loc = await createSotLocation({
        name: newLocationName.trim(),
        site_id: selectedSiteId,
      });
      setAllLocations((prev) => [...prev, loc]);
      setSelectedLocationIds((prev) => [...prev, loc.id]);
      setNewLocationName("");
    } catch (e: any) {
      alert(e?.message || "Failed to create location");
    } finally {
      setCreatingLocation(false);
    }
  };

  const toggleLocation = (id: number) => {
    setSelectedLocationIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Excel import handlers
  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".xlsx") && !file.name.toLowerCase().endsWith(".xls")) {
      setParseError("Only .xlsx / .xls files are supported");
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      const result = await parseEquipmentExcel(file);
      setParseResult(result);
      if (!result.ok) setParseError(result.errors?.join(", ") || "Parse failed");
    } catch (e: any) {
      setParseError(e?.message || "Failed to parse file");
    } finally {
      setParsing(false);
    }
  };

  const handleEnrich = async () => {
    if (!parseResult?.products?.length) return;
    setEnriching(true);
    setEnrichError(null);
    try {
      const result = await aiEnrichProducts(parseResult.products);
      setEnriched(result.map((p: any) => ({ ...p, _selected: true })));
    } catch (e: any) {
      setEnrichError(e?.message || "AI enrichment failed");
    } finally {
      setEnriching(false);
    }
  };

  const handleCommitImport = async () => {
    if (!enriched.length || !selectedSiteId) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const selected = enriched.filter((p) => p._selected !== false);
      const result = await commitImport(selected, selectedSiteId, true, {});
      setCommitResult(result);
    } catch (e: any) {
      setCommitError(e?.message || "Import commit failed");
    } finally {
      setCommitting(false);
    }
  };

  const handleNext = () => {
    if (step === "basics") {
      if (source === "netbox") {
        // NetBox projects don't need site/location selection
        onConfirm(name.trim(), source);
        return;
      }
      setStep("site");
    } else if (step === "site") {
      if (!selectedSiteId) return;
      setStep("locations");
    } else if (step === "locations") {
      setStep("excel");
    } else if (step === "excel") {
      setStep("confirm");
    }
  };

  const handleBack = () => {
    if (step === "site") setStep("basics");
    else if (step === "locations") setStep("site");
    else if (step === "excel") setStep("locations");
    else if (step === "confirm") setStep("excel");
  };

  const handleCreate = () => {
    onConfirm(name.trim(), source, {
      sotdbSiteId: selectedSiteId ?? undefined,
      sotdbLocationIds: selectedLocationIds.length ? selectedLocationIds : undefined,
    });
  };

  if (!open) return null;

  const selectedSite = sites.find((s) => s.id === selectedSiteId);
  const siteLocations = allLocations.filter((l) => l.site_id === selectedSiteId);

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
      /* Persistent: do NOT close on backdrop click — only via the ✕ button */
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        style={{
          width: step === "basics" ? 480 : 560,
          maxHeight: "85vh",
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          padding: 20,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexShrink: 0 }}>
          <h3 style={{ margin: 0, color: "#e2e8f0" }}>
            {step === "basics" && "Create New Project"}
            {step === "site" && "Select Site"}
            {step === "locations" && "Select Locations"}
            {step === "excel" && "Import Equipment (Optional)"}
            {step === "confirm" && "Review & Create"}
          </h3>
          <button
            onClick={onClose}
            style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 18 }}
          >
            ✕
          </button>
        </div>

        {/* Step indicator for SoT-DB */}
        {source === "sotdb" && step !== "basics" && (
          <div style={{ display: "flex", gap: 4, marginBottom: 16, flexShrink: 0 }}>
            {(["site", "locations", "excel", "confirm"] as const).map((s, i) => (
              <div
                key={s}
                style={{
                  flex: 1,
                  height: 3,
                  borderRadius: 2,
                  background:
                    s === step ? "#3b82f6" :
                    (["site", "locations", "excel", "confirm"].indexOf(step) > i) ? "#14b8a6" : "#334155",
                }}
              />
            ))}
          </div>
        )}

        {/* Body - scrollable */}
        <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>

          {/* ====== STEP 1: Basics ====== */}
          {step === "basics" && (
            <div>
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
                  Project Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter project name"
                  autoFocus
                  style={inputStyle}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#3b82f6"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "#334155"; }}
                />
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={{ display: "block", marginBottom: 10, color: "#94a3b8", fontSize: 13 }}>
                  Source of Truth
                </label>
                <div style={{ display: "flex", gap: 12 }}>
                  <label
                    style={{
                      flex: 1,
                      padding: 14,
                      background: source === "netbox" ? "#1e3a5f" : "#1e293b",
                      border: source === "netbox" ? "2px solid #3b82f6" : "1px solid #334155",
                      borderRadius: 8,
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    <input
                      type="radio"
                      name="source"
                      value="netbox"
                      checked={source === "netbox"}
                      onChange={() => setSource("netbox")}
                      style={{ display: "none" }}
                    />
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                      <div
                        style={{
                          width: 24, height: 24, borderRadius: 4, background: "#3b82f6",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 12, fontWeight: 600, color: "#fff",
                        }}
                      >
                        NB
                      </div>
                      <span style={{ color: "#e2e8f0", fontWeight: 500 }}>NetBox</span>
                    </div>
                    <p style={{ margin: 0, color: "#64748b", fontSize: 12, lineHeight: 1.4 }}>
                      Use external NetBox instance for infrastructure data. Requires NetBox connection.
                    </p>
                  </label>

                  <label
                    style={{
                      flex: 1,
                      padding: 14,
                      background: source === "sotdb" ? "#134e4a" : "#1e293b",
                      border: source === "sotdb" ? "2px solid #14b8a6" : "1px solid #334155",
                      borderRadius: 8,
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    <input
                      type="radio"
                      name="source"
                      value="sotdb"
                      checked={source === "sotdb"}
                      onChange={() => setSource("sotdb")}
                      style={{ display: "none" }}
                    />
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                      <div
                        style={{
                          width: 24, height: 24, borderRadius: 4, background: "#14b8a6",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 11, fontWeight: 600, color: "#fff",
                        }}
                      >
                        SoT
                      </div>
                      <span style={{ color: "#e2e8f0", fontWeight: 500 }}>SoT-DB</span>
                    </div>
                    <p style={{ margin: 0, color: "#64748b", fontSize: 12, lineHeight: 1.4 }}>
                      Use Leonardo's built-in database. No external dependencies required.
                    </p>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* ====== STEP 2: Site Selection ====== */}
          {step === "site" && (
            <div>
              <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 16 }}>
                Select an existing site or create a new one for this project. Only devices from the selected site will be available.
              </p>

              {loadingSites ? (
                <div style={{ textAlign: "center", padding: 20, color: "#64748b" }}>Loading sites...</div>
              ) : (
                <>
                  {/* Existing sites list */}
                  <div style={{ marginBottom: 16, maxHeight: 240, overflowY: "auto" }}>
                    {sites.map((site) => (
                      <div
                        key={site.id}
                        onClick={() => setSelectedSiteId(site.id)}
                        style={{
                          padding: "10px 14px",
                          marginBottom: 4,
                          borderRadius: 6,
                          cursor: "pointer",
                          background: selectedSiteId === site.id ? "#1e3a5f" : "#1e293b",
                          border: selectedSiteId === site.id ? "2px solid #3b82f6" : "1px solid #334155",
                          transition: "all 0.15s",
                        }}
                      >
                        <div style={{ color: "#e2e8f0", fontWeight: 500, fontSize: 14 }}>{site.name}</div>
                        {site.description && (
                          <div style={{ color: "#64748b", fontSize: 12, marginTop: 2 }}>{site.description}</div>
                        )}
                        {site.status && (
                          <span style={{ fontSize: 11, color: "#94a3b8", marginTop: 2, display: "inline-block" }}>
                            Status: {site.status}
                          </span>
                        )}
                      </div>
                    ))}
                    {sites.length === 0 && (
                      <div style={{ textAlign: "center", padding: 20, color: "#64748b" }}>
                        No sites found. Create a new site below.
                      </div>
                    )}
                  </div>

                  {/* Create new site */}
                  <div style={{ borderTop: "1px solid #334155", paddingTop: 14 }}>
                    <label style={{ display: "block", marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
                      Or create a new site
                    </label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        type="text"
                        value={newSiteName}
                        onChange={(e) => setNewSiteName(e.target.value)}
                        placeholder="New site name"
                        style={{ ...inputStyle, flex: 1 }}
                        onKeyDown={(e) => e.key === "Enter" && handleCreateSite()}
                        onFocus={(e) => { e.currentTarget.style.borderColor = "#3b82f6"; }}
                        onBlur={(e) => { e.currentTarget.style.borderColor = "#334155"; }}
                      />
                      <button
                        onClick={handleCreateSite}
                        disabled={!newSiteName.trim() || creatingSite}
                        style={{
                          ...btnPrimary,
                          opacity: !newSiteName.trim() || creatingSite ? 0.5 : 1,
                          cursor: !newSiteName.trim() || creatingSite ? "not-allowed" : "pointer",
                        }}
                      >
                        {creatingSite ? "Creating..." : "Create"}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ====== STEP 3: Location Selection ====== */}
          {step === "locations" && (
            <div>
              <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 8 }}>
                Site: <strong style={{ color: "#e2e8f0" }}>{selectedSite?.name}</strong>
              </p>
              <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 16 }}>
                Select existing locations or create new ones. Only selected locations will be visible in this project.
              </p>

              {/* Existing locations */}
              <div style={{ marginBottom: 16, maxHeight: 200, overflowY: "auto" }}>
                {siteLocations.map((loc) => (
                  <div
                    key={loc.id}
                    onClick={() => toggleLocation(loc.id)}
                    style={{
                      padding: "10px 14px",
                      marginBottom: 4,
                      borderRadius: 6,
                      cursor: "pointer",
                      background: selectedLocationIds.includes(loc.id) ? "#134e4a" : "#1e293b",
                      border: selectedLocationIds.includes(loc.id) ? "2px solid #14b8a6" : "1px solid #334155",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 3,
                        border: selectedLocationIds.includes(loc.id) ? "2px solid #14b8a6" : "2px solid #475569",
                        background: selectedLocationIds.includes(loc.id) ? "#14b8a6" : "transparent",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 12,
                        color: "#fff",
                        flexShrink: 0,
                      }}
                    >
                      {selectedLocationIds.includes(loc.id) && "✓"}
                    </div>
                    <div>
                      <div style={{ color: "#e2e8f0", fontSize: 14 }}>{loc.name}</div>
                      {loc.description && (
                        <div style={{ color: "#64748b", fontSize: 12, marginTop: 2 }}>{loc.description}</div>
                      )}
                    </div>
                  </div>
                ))}
                {siteLocations.length === 0 && (
                  <div style={{ textAlign: "center", padding: 20, color: "#64748b" }}>
                    No locations for this site. Create one below.
                  </div>
                )}
              </div>

              {/* Create new location */}
              <div style={{ borderTop: "1px solid #334155", paddingTop: 14 }}>
                <label style={{ display: "block", marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
                  Create a new location
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    type="text"
                    value={newLocationName}
                    onChange={(e) => setNewLocationName(e.target.value)}
                    placeholder="New location name"
                    style={{ ...inputStyle, flex: 1 }}
                    onKeyDown={(e) => e.key === "Enter" && handleCreateLocation()}
                    onFocus={(e) => { e.currentTarget.style.borderColor = "#14b8a6"; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = "#334155"; }}
                  />
                  <button
                    onClick={handleCreateLocation}
                    disabled={!newLocationName.trim() || creatingLocation}
                    style={{
                      ...btnPrimary,
                      background: "#14b8a6",
                      opacity: !newLocationName.trim() || creatingLocation ? 0.5 : 1,
                      cursor: !newLocationName.trim() || creatingLocation ? "not-allowed" : "pointer",
                    }}
                  >
                    {creatingLocation ? "Creating..." : "Create"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ====== STEP 4: Excel Import (Optional) ====== */}
          {step === "excel" && (
            <div>
              <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 16 }}>
                Optionally import equipment from an Excel file. Existing device types in SoT-DB that match by Name and Type will be reused (not duplicated). You can skip this step.
              </p>

              {!parseResult && !commitResult && (
                <div
                  style={{
                    border: "2px dashed #334155",
                    borderRadius: 8,
                    padding: 40,
                    textAlign: "center",
                    cursor: "pointer",
                    background: "#0f172a",
                  }}
                  onClick={() => fileRef.current?.click()}
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".xlsx,.xls"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFile(f);
                    }}
                  />
                  {parsing ? (
                    <div style={{ color: "#94a3b8" }}>Parsing...</div>
                  ) : (
                    <>
                      <div style={{ color: "#e2e8f0", fontSize: 14, marginBottom: 4 }}>
                        Click to upload Excel file
                      </div>
                      <div style={{ color: "#64748b", fontSize: 12 }}>
                        .xlsx or .xls files supported
                      </div>
                    </>
                  )}
                </div>
              )}

              {parseError && (
                <div style={{ marginTop: 12, padding: "8px 12px", background: "#450a0a", border: "1px solid #991b1b", borderRadius: 6, color: "#fca5a5", fontSize: 13 }}>
                  {parseError}
                </div>
              )}

              {parseResult && !enriched.length && !commitResult && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ color: "#e2e8f0", fontSize: 14, marginBottom: 8 }}>
                    Parsed {parseResult.total_rows} products from "{parseResult.sheet_name}"
                  </div>
                  <div style={{ color: "#94a3b8", fontSize: 12, marginBottom: 12 }}>
                    Unique manufacturers: {parseResult.unique_manufacturers?.join(", ") || "N/A"}
                  </div>
                  <button
                    onClick={handleEnrich}
                    disabled={enriching}
                    style={{ ...btnPrimary, background: "#14b8a6" }}
                  >
                    {enriching ? "Enriching with AI..." : "Enrich with AI & Import"}
                  </button>
                  {enrichError && (
                    <div style={{ marginTop: 8, color: "#fca5a5", fontSize: 12 }}>{enrichError}</div>
                  )}
                </div>
              )}

              {enriched.length > 0 && !commitResult && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ color: "#e2e8f0", fontSize: 14, marginBottom: 8 }}>
                    {enriched.filter((p) => p._selected !== false).length} / {enriched.length} products selected for import
                  </div>
                  <div style={{ maxHeight: 180, overflowY: "auto", marginBottom: 12 }}>
                    {enriched.map((p, i) => (
                      <div
                        key={i}
                        onClick={() => {
                          setEnriched((prev) =>
                            prev.map((item, idx) =>
                              idx === i ? { ...item, _selected: !item._selected } : item
                            )
                          );
                        }}
                        style={{
                          padding: "6px 10px",
                          borderBottom: "1px solid #1e293b",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                          opacity: p._selected === false ? 0.4 : 1,
                        }}
                      >
                        <div
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: 3,
                            border: p._selected !== false ? "2px solid #14b8a6" : "2px solid #475569",
                            background: p._selected !== false ? "#14b8a6" : "transparent",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 10,
                            color: "#fff",
                            flexShrink: 0,
                          }}
                        >
                          {p._selected !== false && "✓"}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: "#e2e8f0", fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {p.manufacturer || p.ai_manufacturer_normalized || "Unknown"} - {p.model_code || "N/A"}
                          </div>
                          <div style={{ color: "#64748b", fontSize: 11 }}>
                            Role: {p.ai_role || "N/A"} | Qty: {p.quantity || 1}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={handleCommitImport}
                    disabled={committing}
                    style={{ ...btnPrimary, background: "#14b8a6" }}
                  >
                    {committing ? "Importing..." : "Import Selected"}
                  </button>
                  {commitError && (
                    <div style={{ marginTop: 8, color: "#fca5a5", fontSize: 12 }}>{commitError}</div>
                  )}
                </div>
              )}

              {commitResult && (
                <div style={{ marginTop: 12, padding: 12, background: "#052e16", border: "1px solid #166534", borderRadius: 6 }}>
                  <div style={{ color: "#86efac", fontSize: 14, marginBottom: 4 }}>Import Complete</div>
                  <div style={{ color: "#94a3b8", fontSize: 12 }}>
                    Created: {commitResult.created.manufacturers} manufacturers, {commitResult.created.roles} roles, {commitResult.created.device_types} device types, {commitResult.created.devices} devices
                  </div>
                  {commitResult.errors?.length > 0 && (
                    <div style={{ color: "#fca5a5", fontSize: 12, marginTop: 4 }}>
                      Errors: {commitResult.errors.join("; ")}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ====== STEP 5: Review & Create ====== */}
          {step === "confirm" && (
            <div>
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ padding: 12, background: "#1e293b", borderRadius: 6 }}>
                    <div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>Project Name</div>
                    <div style={{ color: "#e2e8f0", fontSize: 14, fontWeight: 500 }}>{name}</div>
                  </div>
                  <div style={{ padding: 12, background: "#1e293b", borderRadius: 6 }}>
                    <div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>Source of Truth</div>
                    <div style={{ color: "#14b8a6", fontSize: 14, fontWeight: 500 }}>SoT-DB</div>
                  </div>
                  <div style={{ padding: 12, background: "#1e293b", borderRadius: 6 }}>
                    <div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>Site</div>
                    <div style={{ color: "#e2e8f0", fontSize: 14, fontWeight: 500 }}>
                      {selectedSite?.name || "Not selected"}
                    </div>
                  </div>
                  <div style={{ padding: 12, background: "#1e293b", borderRadius: 6 }}>
                    <div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>Locations ({selectedLocationIds.length})</div>
                    <div style={{ color: "#e2e8f0", fontSize: 14 }}>
                      {selectedLocationIds.length > 0
                        ? siteLocations
                            .filter((l) => selectedLocationIds.includes(l.id))
                            .map((l) => l.name)
                            .join(", ")
                        : "All locations"}
                    </div>
                  </div>
                  {commitResult && (
                    <div style={{ padding: 12, background: "#052e16", borderRadius: 6 }}>
                      <div style={{ color: "#64748b", fontSize: 11, marginBottom: 4 }}>Excel Import</div>
                      <div style={{ color: "#86efac", fontSize: 14 }}>
                        {commitResult.created.devices} devices imported
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 16, flexShrink: 0 }}>
          {step !== "basics" && (
            <button onClick={handleBack} style={btnSecondary}>
              Back
            </button>
          )}
          {step === "basics" && (
            <button onClick={onClose} style={btnSecondary}>
              Cancel
            </button>
          )}

          {step === "basics" && (
            <button
              onClick={handleNext}
              disabled={!name.trim()}
              style={{
                ...btnPrimary,
                opacity: name.trim() ? 1 : 0.5,
                cursor: name.trim() ? "pointer" : "not-allowed",
              }}
            >
              {source === "netbox" ? "Create Project" : "Next"}
            </button>
          )}

          {step === "site" && (
            <button
              onClick={handleNext}
              disabled={!selectedSiteId}
              style={{
                ...btnPrimary,
                opacity: selectedSiteId ? 1 : 0.5,
                cursor: selectedSiteId ? "pointer" : "not-allowed",
              }}
            >
              Next
            </button>
          )}

          {step === "locations" && (
            <button onClick={handleNext} style={btnPrimary}>
              Next
            </button>
          )}

          {step === "excel" && (
            <button onClick={handleNext} style={btnPrimary}>
              {parseResult || commitResult ? "Next" : "Skip"}
            </button>
          )}

          {step === "confirm" && (
            <button onClick={handleCreate} style={{ ...btnPrimary, background: "#14b8a6" }}>
              Create Project
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
