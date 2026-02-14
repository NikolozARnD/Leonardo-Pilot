// frontend/src/components/modals/ExportCanvasPdfModal.tsx
// Modal for exporting canvas schematics as vector SVG/PDF.

import React, { useState, useMemo } from "react";
import type { GraphState } from "../../lib/editor";
import type { DrawingsState } from "../../lib/drawing";
import type { RouteShape } from "../../lib/routes";
import {
  canvasToSVG,
  downloadSvg,
  downloadPdf,
  type CanvasExportOptions,
} from "../../lib/canvasExportSvg";
import { API_ROOT } from "../lib/auth";
import type { CanvasLayerId } from "../../state/editorSlice";

type PageSize = CanvasExportOptions["pageSize"];

interface Props {
  open: boolean;
  onClose: () => void;
  graph: GraphState;
  drawings: DrawingsState;
  routes: RouteShape[];
  routeStyle: { width: number; color: string };
  projectName?: string;
  canvasName?: string;
  activeLayer?: CanvasLayerId;
  userName?: string;
}

export default function ExportCanvasPdfModal({
  open,
  onClose,
  graph,
  drawings,
  routes,
  routeStyle,
  projectName = "",
  canvasName = "",
  activeLayer,
  userName = "",
}: Props) {
  const [pageSize, setPageSize] = useState<PageSize>("A0");
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("landscape");
  const [scaleMode, setScaleMode] = useState<"fit" | "custom">("fit");
  const [customScale, setCustomScale] = useState(1);
  const [margin, setMargin] = useState(10);
  const [showGrid, setShowGrid] = useState(false);
  const [showTitleBlock, setShowTitleBlock] = useState(true);
  const [bwMode, setBwMode] = useState(false);
  const [includeDrawings, setIncludeDrawings] = useState(true);
  const [backgroundColor, setBackgroundColor] = useState("#0f172a");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Title block fields
  const [tbProjectName, setTbProjectName] = useState(projectName);
  const [tbCanvasName, setTbCanvasName] = useState(canvasName);
  const [tbDate, setTbDate] = useState(new Date().toISOString().split("T")[0]);
  const [tbRevision, setTbRevision] = useState("A");
  const [tbDrawnBy, setTbDrawnBy] = useState(userName);
  const [tbCompany, setTbCompany] = useState("");

  // Custom page size
  const [customWidth, setCustomWidth] = useState(1189);
  const [customHeight, setCustomHeight] = useState(841);

  const exportOptions: CanvasExportOptions = useMemo(
    () => ({
      pageSize,
      orientation,
      customWidth: pageSize === "custom" ? customWidth : undefined,
      customHeight: pageSize === "custom" ? customHeight : undefined,
      margin,
      scale: scaleMode === "fit" ? "fit" : customScale,
      showGrid,
      showTitleBlock,
      titleBlockInfo: showTitleBlock
        ? {
            projectName: tbProjectName,
            canvasName: tbCanvasName,
            date: tbDate,
            revision: tbRevision,
            drawnBy: tbDrawnBy,
            company: tbCompany,
          }
        : undefined,
      bwMode,
      layerFilter: undefined,
      includeDrawings,
      backgroundColor: bwMode ? "#ffffff" : backgroundColor,
    }),
    [
      pageSize, orientation, customWidth, customHeight, margin,
      scaleMode, customScale, showGrid, showTitleBlock,
      tbProjectName, tbCanvasName, tbDate, tbRevision, tbDrawnBy, tbCompany,
      bwMode, includeDrawings, backgroundColor,
    ]
  );

  function generateSvg(): string {
    return canvasToSVG(graph, drawings, routes, routeStyle, exportOptions);
  }

  async function handleDownloadSvg() {
    setError(null);
    setExporting(true);
    try {
      const svgString = generateSvg();
      downloadSvg(svgString, `${projectName || "canvas"}-export.svg`);
    } catch (err: any) {
      setError(err?.message || "SVG export failed");
    } finally {
      setExporting(false);
    }
  }

  async function handleDownloadPdf() {
    setError(null);
    setExporting(true);
    try {
      const svgString = generateSvg();
      await downloadPdf(svgString, `${projectName || "canvas"}-export.pdf`, API_ROOT);
    } catch (err: any) {
      setError(err?.message || "PDF export failed");
    } finally {
      setExporting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "grid",
        placeItems: "center",
        zIndex: 70,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-lg shadow-xl w-[700px] max-w-[95vw] max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="text-sm font-semibold text-white">Export Canvas as Vector PDF / SVG</div>
          <button onClick={onClose} className="text-slate-300 hover:text-white">&#10005;</button>
        </div>

        <div className="p-4 space-y-4">
          {error && <div className="text-sm text-red-400 bg-red-900/30 rounded px-3 py-2">{error}</div>}

          {/* Page Size & Orientation */}
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <div className="text-xs text-slate-400 mb-1">Page Size</div>
              <select
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm text-slate-100"
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as PageSize)}
              >
                <option value="A4">A4 (297 x 210 mm)</option>
                <option value="A3">A3 (420 x 297 mm)</option>
                <option value="A1">A1 (841 x 594 mm)</option>
                <option value="A0">A0 (1189 x 841 mm)</option>
                <option value="ARCH-E">ARCH-E (1219 x 914 mm)</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            <label className="block">
              <div className="text-xs text-slate-400 mb-1">Orientation</div>
              <div className="flex gap-2">
                <button
                  className={`flex-1 px-2 py-1.5 rounded text-sm border ${
                    orientation === "landscape"
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-slate-800 border-slate-700 text-slate-300"
                  }`}
                  onClick={() => setOrientation("landscape")}
                >
                  Landscape
                </button>
                <button
                  className={`flex-1 px-2 py-1.5 rounded text-sm border ${
                    orientation === "portrait"
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-slate-800 border-slate-700 text-slate-300"
                  }`}
                  onClick={() => setOrientation("portrait")}
                >
                  Portrait
                </button>
              </div>
            </label>
          </div>

          {/* Custom page size */}
          {pageSize === "custom" && (
            <div className="grid grid-cols-2 gap-4">
              <label className="block">
                <div className="text-xs text-slate-400 mb-1">Width (mm)</div>
                <input
                  type="number"
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm"
                  value={customWidth}
                  onChange={(e) => setCustomWidth(Number(e.target.value))}
                  min={100}
                />
              </label>
              <label className="block">
                <div className="text-xs text-slate-400 mb-1">Height (mm)</div>
                <input
                  type="number"
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm"
                  value={customHeight}
                  onChange={(e) => setCustomHeight(Number(e.target.value))}
                  min={100}
                />
              </label>
            </div>
          )}

          {/* Scale & Margin */}
          <div className="grid grid-cols-3 gap-4">
            <label className="block">
              <div className="text-xs text-slate-400 mb-1">Scale</div>
              <select
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm text-slate-100"
                value={scaleMode}
                onChange={(e) => setScaleMode(e.target.value as "fit" | "custom")}
              >
                <option value="fit">Fit to page</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            {scaleMode === "custom" && (
              <label className="block">
                <div className="text-xs text-slate-400 mb-1">Scale Factor</div>
                <input
                  type="number"
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm"
                  value={customScale}
                  onChange={(e) => setCustomScale(Number(e.target.value))}
                  min={0.01}
                  step={0.1}
                />
              </label>
            )}
            <label className="block">
              <div className="text-xs text-slate-400 mb-1">Margin (mm)</div>
              <input
                type="number"
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-sm"
                value={margin}
                onChange={(e) => setMargin(Number(e.target.value))}
                min={0}
              />
            </label>
          </div>

          {/* Checkboxes */}
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
              Include grid
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={showTitleBlock} onChange={(e) => setShowTitleBlock(e.target.checked)} />
              Include title block
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={bwMode} onChange={(e) => setBwMode(e.target.checked)} />
              B&W mode
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={includeDrawings} onChange={(e) => setIncludeDrawings(e.target.checked)} />
              Include drawings
            </label>
          </div>

          {/* Title block fields */}
          {showTitleBlock && (
            <div className="rounded border border-slate-700 p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-300">Title Block</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <div className="text-[10px] text-slate-400">Project Name</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbProjectName}
                    onChange={(e) => setTbProjectName(e.target.value)}
                  />
                </label>
                <label className="block">
                  <div className="text-[10px] text-slate-400">Canvas Name</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbCanvasName}
                    onChange={(e) => setTbCanvasName(e.target.value)}
                  />
                </label>
                <label className="block">
                  <div className="text-[10px] text-slate-400">Date</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbDate}
                    onChange={(e) => setTbDate(e.target.value)}
                  />
                </label>
                <label className="block">
                  <div className="text-[10px] text-slate-400">Revision</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbRevision}
                    onChange={(e) => setTbRevision(e.target.value)}
                  />
                </label>
                <label className="block">
                  <div className="text-[10px] text-slate-400">Drawn By</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbDrawnBy}
                    onChange={(e) => setTbDrawnBy(e.target.value)}
                  />
                </label>
                <label className="block">
                  <div className="text-[10px] text-slate-400">Company</div>
                  <input
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs"
                    value={tbCompany}
                    onChange={(e) => setTbCompany(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}

          {/* Preview summary */}
          <div className="rounded border border-slate-700 p-3">
            <div className="text-xs text-slate-400">
              Export summary: {graph.devices.length} device(s), {graph.connections.length} connection(s),{" "}
              {routes.length} route(s), {includeDrawings ? drawings.objects.length : 0} drawing(s)
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-800">
          <button
            className="px-3 py-1.5 rounded bg-slate-700 text-slate-200 text-sm hover:bg-slate-600"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50"
            onClick={handleDownloadSvg}
            disabled={exporting}
          >
            {exporting ? "Exporting..." : "Download SVG"}
          </button>
          <button
            className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
            onClick={handleDownloadPdf}
            disabled={exporting}
          >
            {exporting ? "Exporting..." : "Download PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
