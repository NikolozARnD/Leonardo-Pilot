// frontend/src/lib/canvasExportSvg.ts
// Pure function that builds a standalone SVG string from canvas state for vector export.

import type { GraphState, Device, Port, Connection } from "./editor";
import type { DrawingsState, DrawingObject, ShapePresetType } from "./drawing";
import { getShapePreviewPath, LINE_VARIANTS } from "./drawing";
import type { RouteShape, RouteStyle } from "./routes";
import { getPortCategoryColor, getPortShape, portShapeSvgAttrs } from "./portTypeStyles";
import { getPortDirection } from "./portDirection";

// Page dimensions in mm
const PAGE_SIZES: Record<string, { w: number; h: number }> = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
  A1: { w: 841, h: 594 },
  A0: { w: 1189, h: 841 },
  "ARCH-E": { w: 1219, h: 914 },
};

export interface CanvasExportOptions {
  pageSize: "A4" | "A3" | "A1" | "A0" | "ARCH-E" | "custom";
  orientation: "landscape" | "portrait";
  customWidth?: number;
  customHeight?: number;
  margin: number;
  scale: "fit" | number;
  showGrid: boolean;
  showTitleBlock: boolean;
  titleBlockInfo?: {
    projectName: string;
    canvasName: string;
    date: string;
    revision: string;
    drawnBy: string;
    company: string;
  };
  bwMode: boolean;
  layerFilter?: string;
  includeDrawings: boolean;
  backgroundColor: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toBw(color: string): string {
  if (!color) return "#000000";
  const c = color.toLowerCase();
  if (c === "#ffffff" || c === "white" || c === "#fff") return "#ffffff";
  if (c === "none" || c === "transparent") return "none";
  return "#000000";
}

function getPageDimensions(
  options: CanvasExportOptions
): { pageW: number; pageH: number } {
  let pageW: number;
  let pageH: number;

  if (options.pageSize === "custom") {
    pageW = options.customWidth || 297;
    pageH = options.customHeight || 210;
  } else {
    const size = PAGE_SIZES[options.pageSize] || PAGE_SIZES.A4;
    pageW = size.w;
    pageH = size.h;
  }

  if (options.orientation === "portrait") {
    [pageW, pageH] = [Math.min(pageW, pageH), Math.max(pageW, pageH)];
  } else {
    [pageW, pageH] = [Math.max(pageW, pageH), Math.min(pageW, pageH)];
  }

  return { pageW, pageH };
}

// Constants matching Canvas.tsx
const BOX_W = 160;
const BOX_H = 128;
const HEADER_H = 40;
const PIN_INSET = 7;
const PORT_FONT = 10;
const BODY_PAD_TOP = 15;
const BODY_PAD_BOTTOM = 15;

function computeBoundingBox(
  graph: GraphState,
  drawings: DrawingsState,
  routes: RouteShape[]
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const dev of graph.devices) {
    expand(dev.x, dev.y - HEADER_H);
    expand(dev.x + (dev.w || BOX_W), dev.y + (dev.h || BOX_H));
  }

  for (const obj of drawings.objects) {
    if (obj.type === "arrow" || obj.type === "line") {
      expand(obj.x, obj.y);
      expand(obj.endX, obj.endY);
    } else if (obj.type === "rectangle" || obj.type === "textbox" || obj.type === "shape") {
      expand(obj.x, obj.y);
      expand(obj.x + obj.width, obj.y + obj.height);
    }
  }

  for (const route of routes) {
    for (const pt of route.points) {
      expand(pt.x, pt.y);
    }
  }

  if (minX === Infinity) {
    minX = 0;
    minY = 0;
    maxX = 800;
    maxY = 600;
  }

  return { minX, minY, maxX, maxY };
}

function renderDevice(dev: Device, bwMode: boolean): string {
  const w = dev.w || BOX_W;
  const h = dev.h || BOX_H;
  const color = bwMode ? "#000000" : (dev.color || "#334155");
  const fillColor = bwMode ? "#ffffff" : color;

  const lines: string[] = [];

  // Device header
  lines.push(`<g transform="translate(${dev.x}, ${dev.y - HEADER_H})">`);
  lines.push(
    `  <rect x="0" y="0" width="${w}" height="${HEADER_H}" fill="${fillColor}" opacity="0.8" rx="4" ry="4" />`
  );
  lines.push(
    `  <text x="${w / 2}" y="${HEADER_H / 2 - 6}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="bold" fill="${bwMode ? "#000" : "#fff"}" font-family="sans-serif">${escapeXml(dev.id)}</text>`
  );

  // Device type and manufacturer
  const deviceType = dev.type || "";
  const mfgModel = [dev.manufacturer, dev.model].filter(Boolean).join(" - ");
  if (deviceType) {
    lines.push(
      `  <text x="${w / 2}" y="${HEADER_H / 2 + 6}" text-anchor="middle" dominant-baseline="middle" font-size="9" fill="${bwMode ? "#333" : "#ccc"}" font-family="sans-serif">${escapeXml(deviceType.toUpperCase())}</text>`
    );
  }
  if (mfgModel) {
    lines.push(
      `  <text x="${w / 2}" y="${HEADER_H / 2 + 16}" text-anchor="middle" dominant-baseline="middle" font-size="8" fill="${bwMode ? "#555" : "#aaa"}" font-family="sans-serif">${escapeXml(mfgModel)}</text>`
    );
  }
  lines.push(`</g>`);

  // Device body
  lines.push(`<g transform="translate(${dev.x}, ${dev.y})">`);
  lines.push(
    `  <rect x="0" y="0" width="${w}" height="${h}" fill="${fillColor}" opacity="0.6" stroke="${bwMode ? "#000" : color}" stroke-width="1" />`
  );

  // Ports
  const ins = (dev.ports || []).filter((p) => getPortDirection(p) === "IN");
  const outs = (dev.ports || []).filter((p) => getPortDirection(p) === "OUT");

  const renderPortList = (ports: Port[], side: "left" | "right") => {
    const maxPorts = Math.max(ins.length, outs.length, 1);
    const spacing = Math.max(
      18,
      (h - BODY_PAD_TOP - BODY_PAD_BOTTOM) / Math.max(maxPorts, 1)
    );

    ports.forEach((port, i) => {
      const py = BODY_PAD_TOP + i * spacing;
      const px = side === "left" ? 0 : w;
      const portColor = bwMode ? "#000" : (getPortCategoryColor(port) || "#94a3b8");
      const strokeCol = bwMode ? "#000" : "#1e293b";
      const shapeInfo = getPortShape(port);
      const r = 4;

      // Port shape (connector-type aware)
      if (shapeInfo.shape === "square-letter") {
        lines.push(
          `  <rect x="${px - r}" y="${py - r}" width="${r * 2}" height="${r * 2}" rx="1" fill="${bwMode ? "#000" : "#1e293b"}" stroke="${strokeCol}" stroke-width="1" />`
        );
        if (shapeInfo.letter) {
          lines.push(
            `  <text x="${px}" y="${py}" text-anchor="middle" dominant-baseline="middle" font-size="${r * 1.3}" fill="#fff" font-weight="bold">${shapeInfo.letter}</text>`
          );
        }
      } else {
        const attrs = portShapeSvgAttrs(shapeInfo.shape, r);
        const tag = attrs._tag;
        const fill = portColor;
        if (tag === "circle") {
          lines.push(
            `  <circle cx="${px}" cy="${py}" r="${r}" fill="${fill}" stroke="${strokeCol}" stroke-width="1" />`
          );
        } else if (tag === "rect") {
          lines.push(
            `  <rect x="${px + Number(attrs.x)}" y="${py + Number(attrs.y)}" width="${attrs.width}" height="${attrs.height}" rx="${attrs.rx || 0}" fill="${fill}" stroke="${strokeCol}" stroke-width="1" />`
          );
        } else if (tag === "polygon") {
          // Offset points by px,py
          const pts = (attrs.points || "").split(" ").map(p => {
            const [x, y] = p.split(",").map(Number);
            return `${px + x},${py + y}`;
          }).join(" ");
          lines.push(
            `  <polygon points="${pts}" fill="${fill}" stroke="${strokeCol}" stroke-width="1" />`
          );
        } else if (tag === "path") {
          // For d-shape, we need to translate the path
          lines.push(
            `  <g transform="translate(${px},${py})"><path d="${attrs.d}" fill="${fill}" stroke="${strokeCol}" stroke-width="1" /></g>`
          );
        }
      }

      // Port label
      const textX = side === "left" ? PIN_INSET + 8 : w - PIN_INSET - 8;
      const anchor = side === "left" ? "start" : "end";
      lines.push(
        `  <text x="${textX}" y="${py}" text-anchor="${anchor}" dominant-baseline="middle" font-size="${PORT_FONT}" fill="${bwMode ? "#000" : "#e2e8f0"}" font-family="monospace">${escapeXml(port.name)}</text>`
      );
    });
  };

  renderPortList(ins, "left");
  renderPortList(outs, "right");

  // Device comments (movable text boxes)
  if (Array.isArray(dev.comments)) {
    for (const comment of dev.comments) {
      if (!comment.text) continue;
      const cColor = bwMode ? "#000" : (comment.color || "#fff");
      lines.push(
        `  <text x="${comment.x}" y="${comment.y}" dominant-baseline="middle" font-size="${comment.fontSize || 12}" fill="${cColor}" font-family="sans-serif">${escapeXml(comment.text)}</text>`
      );
    }
  }

  lines.push(`</g>`);
  return lines.join("\n");
}

function renderConnection(
  conn: Connection,
  graph: GraphState,
  bwMode: boolean
): string {
  const fromDev = graph.devices.find((d) => d.id === conn.from.deviceId);
  const toDev = graph.devices.find((d) => d.id === conn.to.deviceId);
  if (!fromDev || !toDev) return "";

  const fromPort = fromDev.ports.find(
    (p) => (conn.from.portId && p.id === conn.from.portId) || p.name === conn.from.portName
  );
  const toPort = toDev.ports.find(
    (p) => (conn.to.portId && p.id === conn.to.portId) || p.name === conn.to.portName
  );

  // Calculate port positions
  const fromOuts = fromDev.ports.filter((p) => getPortDirection(p) === "OUT");
  const toIns = toDev.ports.filter((p) => getPortDirection(p) === "IN");
  const fromIdx = fromOuts.findIndex((p) => p.id === (fromPort?.id || ""));
  const toIdx = toIns.findIndex((p) => p.id === (toPort?.id || ""));

  const fromW = fromDev.w || BOX_W;
  const fromH = fromDev.h || BOX_H;
  const toH = toDev.h || BOX_H;

  const fromMaxPorts = Math.max(
    fromDev.ports.filter((p) => getPortDirection(p) === "IN").length,
    fromOuts.length,
    1
  );
  const toMaxPorts = Math.max(
    toIns.length,
    toDev.ports.filter((p) => getPortDirection(p) === "OUT").length,
    1
  );

  const fromSpacing =
    (fromH - BODY_PAD_TOP - BODY_PAD_BOTTOM) / Math.max(fromMaxPorts, 1);
  const toSpacing =
    (toH - BODY_PAD_TOP - BODY_PAD_BOTTOM) / Math.max(toMaxPorts, 1);

  const x1 = fromDev.x + fromW;
  const y1 = fromDev.y + BODY_PAD_TOP + Math.max(0, fromIdx) * fromSpacing;
  const x2 = toDev.x;
  const y2 = toDev.y + BODY_PAD_TOP + Math.max(0, toIdx) * toSpacing;

  const color = bwMode ? "#000000" : (conn.color || "#94a3b8");
  const midX = (x1 + x2) / 2;

  const lines: string[] = [];
  lines.push(
    `<path d="M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="2" />`
  );

  // Cable label
  if (conn.label) {
    const labelX = midX;
    const labelY = (y1 + y2) / 2 - 6;
    lines.push(
      `<text x="${labelX}" y="${labelY}" text-anchor="middle" font-size="8" fill="${bwMode ? "#000" : "#94a3b8"}" font-family="sans-serif">${escapeXml(conn.label)}</text>`
    );
  }

  return lines.join("\n");
}

function renderRoute(
  route: RouteShape,
  routeStyle: RouteStyle,
  bwMode: boolean
): string {
  if (route.points.length < 2) return "";

  const color = bwMode ? "#000000" : routeStyle.color;
  const width = routeStyle.width;

  const parts: string[] = [];
  const d = route.points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");

  parts.push(
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="0.6" />`
  );

  // Render anchors
  if (route.anchors) {
    for (const anchor of route.anchors) {
      const seg = anchor.segIndex;
      if (seg >= route.points.length - 1) continue;
      const p0 = route.points[seg];
      const p1 = route.points[seg + 1];
      const ax = p0.x + (p1.x - p0.x) * anchor.t;
      const ay = p0.y + (p1.y - p0.y) * anchor.t;

      parts.push(
        `<circle cx="${ax}" cy="${ay}" r="${width / 2 + 2}" fill="${bwMode ? "#000" : "#22c55e"}" stroke="${bwMode ? "#000" : "#1e293b"}" stroke-width="1" />`
      );
      if (anchor.label) {
        parts.push(
          `<text x="${ax}" y="${ay - width / 2 - 6}" text-anchor="middle" font-size="9" fill="${bwMode ? "#000" : "#22c55e"}" font-family="sans-serif">${escapeXml(anchor.label)}</text>`
        );
      }
    }
  }

  return parts.join("\n");
}

function renderDrawingObject(obj: DrawingObject, bwMode: boolean): string {
  const color = bwMode ? toBw(obj.color) : obj.color;
  const parts: string[] = [];

  switch (obj.type) {
    case "rectangle": {
      const fill = bwMode ? "none" : (obj.fillColor || "none");
      const fillOpacity = obj.fillOpacity ?? 0;
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="${color}" stroke-width="${obj.strokeWidth}" />`
      );
      break;
    }
    case "textbox": {
      const bg = bwMode ? "#ffffff" : (obj.backgroundColor || "rgba(0,0,0,0.7)");
      const border = bwMode ? "#000000" : (obj.borderColor || color);
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" fill="${bg}" stroke="${border}" stroke-width="1" rx="2" />`
      );
      parts.push(
        `<text x="${obj.x + 8}" y="${obj.y + obj.height / 2}" dominant-baseline="middle" font-size="${obj.fontSize}" fill="${bwMode ? "#000" : color}" font-family="sans-serif">${escapeXml(obj.text)}</text>`
      );
      break;
    }
    case "arrow": {
      const variant = LINE_VARIANTS.find((v) => v.type === obj.variant) || LINE_VARIANTS[1];
      const dashArray = variant.dashed ? `stroke-dasharray="6 4"` : "";

      if (variant.curved) {
        const midX = (obj.x + obj.endX) / 2;
        const midY = Math.min(obj.y, obj.endY) - 40;
        parts.push(
          `<path d="M ${obj.x} ${obj.y} Q ${midX} ${midY} ${obj.endX} ${obj.endY}" fill="none" stroke="${color}" stroke-width="${obj.strokeWidth}" ${dashArray} />`
        );
      } else {
        parts.push(
          `<line x1="${obj.x}" y1="${obj.y}" x2="${obj.endX}" y2="${obj.endY}" stroke="${color}" stroke-width="${obj.strokeWidth}" ${dashArray} />`
        );
      }

      // Arrowheads
      const headSize = obj.headSize || 10;
      if (variant.hasEndHead) {
        const angle = Math.atan2(obj.endY - obj.y, obj.endX - obj.x);
        const ax = obj.endX - headSize * Math.cos(angle - 0.4);
        const ay = obj.endY - headSize * Math.sin(angle - 0.4);
        const bx = obj.endX - headSize * Math.cos(angle + 0.4);
        const by = obj.endY - headSize * Math.sin(angle + 0.4);
        parts.push(
          `<polygon points="${obj.endX},${obj.endY} ${ax},${ay} ${bx},${by}" fill="${color}" />`
        );
      }
      if (variant.hasStartHead) {
        const angle = Math.atan2(obj.y - obj.endY, obj.x - obj.endX);
        const ax = obj.x - headSize * Math.cos(angle - 0.4);
        const ay = obj.y - headSize * Math.sin(angle - 0.4);
        const bx = obj.x - headSize * Math.cos(angle + 0.4);
        const by = obj.y - headSize * Math.sin(angle + 0.4);
        parts.push(
          `<polygon points="${obj.x},${obj.y} ${ax},${ay} ${bx},${by}" fill="${color}" />`
        );
      }
      break;
    }
    case "shape": {
      const pathData = getShapePreviewPath(obj.shapeType);
      const scaleX = obj.width / 16;
      const scaleY = obj.height / 16;
      const fill = bwMode ? "none" : (obj.fillColor || "none");
      const fillOpacity = obj.fillOpacity ?? 0.1;
      const rotation = obj.rotation || 0;
      parts.push(
        `<g transform="translate(${obj.x}, ${obj.y}) scale(${scaleX}, ${scaleY}) rotate(${rotation} 8 8)">`
      );
      parts.push(
        `  <path d="${pathData}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="${color}" stroke-width="${obj.strokeWidth / scaleX}" />`
      );
      parts.push(`</g>`);
      break;
    }
    case "line": {
      const lineVariant = LINE_VARIANTS.find((v) => v.type === obj.variant);
      const dashed = obj.dashed || lineVariant?.dashed;
      const dashArray = dashed ? `stroke-dasharray="6 4"` : "";

      if (obj.variant === "elbow" || obj.variant === "elbow-arrow") {
        const midY = obj.endY;
        parts.push(
          `<path d="M ${obj.x} ${obj.y} L ${obj.x} ${midY} L ${obj.endX} ${obj.endY}" fill="none" stroke="${color}" stroke-width="${obj.strokeWidth}" ${dashArray} />`
        );
      } else if (lineVariant?.curved) {
        const midX = (obj.x + obj.endX) / 2;
        const midY = Math.min(obj.y, obj.endY) - 40;
        parts.push(
          `<path d="M ${obj.x} ${obj.y} Q ${midX} ${midY} ${obj.endX} ${obj.endY}" fill="none" stroke="${color}" stroke-width="${obj.strokeWidth}" ${dashArray} />`
        );
      } else {
        parts.push(
          `<line x1="${obj.x}" y1="${obj.y}" x2="${obj.endX}" y2="${obj.endY}" stroke="${color}" stroke-width="${obj.strokeWidth}" ${dashArray} />`
        );
      }

      if (lineVariant?.hasEndHead) {
        const angle = Math.atan2(obj.endY - obj.y, obj.endX - obj.x);
        const hs = 8;
        const ax = obj.endX - hs * Math.cos(angle - 0.4);
        const ay = obj.endY - hs * Math.sin(angle - 0.4);
        const bx = obj.endX - hs * Math.cos(angle + 0.4);
        const by = obj.endY - hs * Math.sin(angle + 0.4);
        parts.push(
          `<polygon points="${obj.endX},${obj.endY} ${ax},${ay} ${bx},${by}" fill="${color}" />`
        );
      }
      if (lineVariant?.hasStartHead) {
        const angle = Math.atan2(obj.y - obj.endY, obj.x - obj.endX);
        const hs = 8;
        const ax = obj.x - hs * Math.cos(angle - 0.4);
        const ay = obj.y - hs * Math.sin(angle - 0.4);
        const bx = obj.x - hs * Math.cos(angle + 0.4);
        const by = obj.y - hs * Math.sin(angle + 0.4);
        parts.push(
          `<polygon points="${obj.x},${obj.y} ${ax},${ay} ${bx},${by}" fill="${color}" />`
        );
      }
      break;
    }
  }

  return parts.join("\n");
}

function renderTitleBlock(
  info: NonNullable<CanvasExportOptions["titleBlockInfo"]>,
  pageW: number,
  pageH: number,
  bwMode: boolean
): string {
  const blockW = 180;
  const blockH = 80;
  const x = pageW - blockW - 10;
  const y = pageH - blockH - 10;
  const textColor = bwMode ? "#000" : "#e2e8f0";
  const borderColor = bwMode ? "#000" : "#475569";
  const bgColor = bwMode ? "#fff" : "#0f172a";

  const lines: string[] = [];
  lines.push(
    `<rect x="${x}" y="${y}" width="${blockW}" height="${blockH}" fill="${bgColor}" stroke="${borderColor}" stroke-width="1" />`
  );

  const fields = [
    { label: "Project", value: info.projectName },
    { label: "Canvas", value: info.canvasName },
    { label: "Date", value: info.date },
    { label: "Rev", value: info.revision },
    { label: "Drawn", value: info.drawnBy },
    { label: "Company", value: info.company },
  ];

  fields.forEach((field, i) => {
    const fy = y + 10 + i * 11;
    lines.push(
      `<text x="${x + 4}" y="${fy}" font-size="7" fill="${bwMode ? "#666" : "#94a3b8"}" font-family="sans-serif">${escapeXml(field.label)}:</text>`
    );
    lines.push(
      `<text x="${x + 50}" y="${fy}" font-size="7" fill="${textColor}" font-family="sans-serif">${escapeXml(field.value || "")}</text>`
    );
  });

  return lines.join("\n");
}

export function canvasToSVG(
  graph: GraphState,
  drawings: DrawingsState,
  routes: RouteShape[],
  routeStyle: { width: number; color: string },
  options: CanvasExportOptions
): string {
  const { pageW, pageH } = getPageDimensions(options);
  const margin = options.margin;
  const drawableW = pageW - 2 * margin;
  const drawableH = pageH - 2 * margin;

  const bbox = computeBoundingBox(graph, drawings, routes);
  const contentW = bbox.maxX - bbox.minX || 1;
  const contentH = bbox.maxY - bbox.minY || 1;

  let scale: number;
  if (options.scale === "fit") {
    scale = Math.min(drawableW / contentW, drawableH / contentH);
  } else {
    scale = options.scale;
  }

  // Convert mm to SVG viewBox units using the scale
  const svgW = pageW;
  const svgH = pageH;

  const offsetX = margin + (drawableW - contentW * scale) / 2 - bbox.minX * scale;
  const offsetY = margin + (drawableH - contentH * scale) / 2 - bbox.minY * scale;

  const parts: string[] = [];

  // SVG header with dimensions in mm
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}mm" height="${svgH}mm" viewBox="0 0 ${svgW} ${svgH}">`
  );

  // Background
  parts.push(
    `<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="${options.bwMode ? "#ffffff" : options.backgroundColor}" />`
  );

  // Grid
  if (options.showGrid) {
    const gridSpacing = 20 * scale;
    const gridColor = options.bwMode ? "#ddd" : "#1e293b";
    parts.push(`<defs><pattern id="grid" width="${gridSpacing}" height="${gridSpacing}" patternUnits="userSpaceOnUse">`);
    parts.push(`<path d="M ${gridSpacing} 0 L 0 0 0 ${gridSpacing}" fill="none" stroke="${gridColor}" stroke-width="0.3" />`);
    parts.push(`</pattern></defs>`);
    parts.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="url(#grid)" />`);
  }

  // Content group with transform
  parts.push(
    `<g transform="translate(${offsetX}, ${offsetY}) scale(${scale})">`
  );

  // Render routes
  for (const route of routes) {
    parts.push(renderRoute(route, routeStyle, options.bwMode));
  }

  // Render connections
  for (const conn of graph.connections) {
    parts.push(renderConnection(conn, graph, options.bwMode));
  }

  // Render drawing objects below devices
  if (options.includeDrawings) {
    for (const obj of drawings.objects.filter((o) => !o.aboveDevices)) {
      parts.push(renderDrawingObject(obj, options.bwMode));
    }
  }

  // Render devices
  for (const dev of graph.devices) {
    parts.push(renderDevice(dev, options.bwMode));
  }

  // Render drawing objects above devices
  if (options.includeDrawings) {
    for (const obj of drawings.objects.filter((o) => o.aboveDevices)) {
      parts.push(renderDrawingObject(obj, options.bwMode));
    }
  }

  parts.push(`</g>`);

  // Title block
  if (options.showTitleBlock && options.titleBlockInfo) {
    parts.push(renderTitleBlock(options.titleBlockInfo, svgW, svgH, options.bwMode));
  }

  parts.push(`</svg>`);

  return parts.join("\n");
}

/**
 * Trigger a browser download of the SVG string.
 */
export function downloadSvg(svgString: string, filename: string): void {
  const blob = new Blob([svgString], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".svg") ? filename : `${filename}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Send SVG to backend for PDF conversion and trigger download.
 */
export async function downloadPdf(
  svgString: string,
  filename: string,
  apiRoot: string
): Promise<void> {
  const pdfFilename = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;

  const res = await fetch(`${apiRoot}/export/canvas-pdf`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ svg: svgString, filename: pdfFilename }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try { const j = JSON.parse(text); if (j && typeof j.detail === "string") detail = j.detail; } catch {}
    throw new Error(detail || `PDF export failed (${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = pdfFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
