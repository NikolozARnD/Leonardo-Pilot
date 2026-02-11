import type { Port } from "./editor";

/* ── Category colors aligned with layer tab colors (Canvas.tsx tabColorMap) ── */
const VIDEO_COLOR      = "#a855f7";   // purple  – video tab
const AUDIO_COLOR      = "#10b981";   // emerald – audio tab
const SYNC_COLOR       = "#64748b";   // slate   – sync tab
const CONTROL_COLOR    = "#06b6d4";   // cyan    – control tab
const NETWORK_COLOR    = "#0ea5e9";   // sky     – network tab
const FIBER_COLOR      = "#f59e0b";   // amber   – fiber tab
const POWER_COLOR      = "#ef4444";   // red     – power tab
const GENERAL_COLOR    = "#eab308";   // yellow  – general

type ColorRule = {
  color: string;
  includes?: string[];
  exact?: string[];
};

const COLOR_RULES: ColorRule[] = [
  {
    color: VIDEO_COLOR,
    includes: [
      "BNC",
      "MICRO-BNC",
      "BNCLOOP",
      "DIN1023",
      "SDI",
      "HDSDI",
      "12GSDI",
      "6GSDI",
      "3GSDI",
      "ASI",
      "CVBS",
      "ANALOGVIDEO",
      "VIDEO",
      "RCA",
      "SCART",
      "YCVIDEO",
      "Y/C",
      "RF",
      "COAX",
      "HDMI",
      "DVI",
      "DISPLAYPORT",
      "DP",
      "VGA",
      "SMPTE",
    ],
    exact: ["F", "N", "SMA"],
  },
  {
    color: AUDIO_COLOR,
    includes: [
      "XLR",
      "JACK",
      "AES",
      "ANALOGAUDIO",
      "ANALOG",
      "SPDIF",
      "TOSLINK",
      "SPEAKON",
      "INTERCOM",
      "LOUDSPEAKER",
      "MADI",
      "DANTE",
      "RAVENNA",
      "AES67",
    ],
  },
  {
    color: SYNC_COLOR,
    includes: [
      "SYNC",
      "GENLOCK",
      "BLACKBURST",
      "BBREF",
      "WORDCLOCK",
      "LTC",
      "TIMECODE",
      "PPS",
      "TRILEVEL",
    ],
    exact: ["REF"],
  },
  {
    color: NETWORK_COLOR,
    includes: ["RJ45", "RJ12", "8P8C", "BASET", "ETHERNET", "NETWORK"],
  },
  {
    color: CONTROL_COLOR,
    includes: [
      "USB",
      "SERIAL",
      "RS232",
      "RS422",
      "RS485",
      "MIDI",
      "GPI",
      "GPIO",
      "TALLY",
      "KVM",
      "PS2",
      "FIREWIRE",
      "THUNDERBOLT",
      "PCIE",
      "SAS",
      "ESATA",
      "SUBD",
      "PHOENIX",
      "CNA",
    ],
  },
  {
    color: FIBER_COLOR,
    includes: [
      "FIBER",
      "LC",
      "SC",
      "ST",
      "MTRJ",
      "E2000",
      "SFP",
      "QSFP",
      "MPO",
      "MTP",
    ],
  },
  {
    color: POWER_COLOR,
    includes: ["POWER", "PSU", "PWR", "IEC", "CEE", "WAGO", "POWERCON", "PWRCON"],
  },
  {
    color: GENERAL_COLOR,
    includes: ["MULTIPIN", "DHI", "DHCAM"],
  },
];

export const PORT_TYPE_PRESETS = Array.from(
  new Set(
    COLOR_RULES.flatMap((rule) => [
      ...(rule.exact ?? []),
      ...(rule.includes ?? []),
    ])
  )
).sort();

function normalizePortTypeKey(type: string): string {
  return type.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function normalizePatternKey(pattern: string): string {
  return pattern.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function matchesRule(typeKey: string, rule: ColorRule): boolean {
  if (!typeKey) return false;
  const exact = rule.exact?.map(normalizePatternKey) ?? [];
  if (exact.includes(typeKey)) return true;
  const includes = rule.includes?.map(normalizePatternKey) ?? [];
  return includes.some((fragment) => fragment && typeKey.includes(fragment));
}

export function getPortTypeColor(port?: Port | null): string | null {
  if (!port?.type) return null;
  const typeKey = normalizePortTypeKey(String(port.type));
  for (const rule of COLOR_RULES) {
    if (matchesRule(typeKey, rule)) return rule.color;
  }
  return null;
}

export function getPortTypeColorFromType(type?: string | null): string | null {
  if (!type) return null;
  const typeKey = normalizePortTypeKey(String(type));
  for (const rule of COLOR_RULES) {
    if (matchesRule(typeKey, rule)) return rule.color;
  }
  return null;
}

function inferInterfaceConnector(typeKey: string): string | null {
  if (!typeKey) return null;
  if (typeKey.includes("BASET") || typeKey.includes("8P8C") || typeKey.includes("RJ45")) {
    return "RJ45";
  }
  if (typeKey.includes("QSFP")) {
    return "QSFP";
  }
  if (typeKey.includes("SFP")) {
    return "SFP";
  }
  if (
    typeKey.includes("LC") ||
    typeKey.includes("SC") ||
    typeKey.includes("ST") ||
    typeKey.includes("MTRJ") ||
    typeKey.includes("E2000")
  ) {
    return "FIBER";
  }
  return null;
}

export function formatPortTypeLabel(port?: Port | null): string {
  if (!port?.type) return "";
  const rawType = String(port.type).trim();
  const normalized = rawType.toUpperCase();
  if (!normalized) return "";
  const kind = (port.kind || port.netboxObjectType || "").toString().toLowerCase();
  if (kind === "interface") {
    const connector = inferInterfaceConnector(normalizePortTypeKey(normalized));
    if (connector && !normalized.startsWith(connector)) {
      return `${connector} - ${normalized}`;
    }
  }
  return normalized;
}

/* ── Connector shape system ──────────────────────────────────── */

/**
 * Shape types for port connector visualisation.
 *
 * circle       – BNC, RCA, XLR, powerCON, CEE, MIDI, etc. (round connectors)
 * rectangle    – HDMI, DVI, IEC, SPDIF, TOSLINK, GPI, MULTIPIN (rectangular)
 * diamond      – Fiber connectors (LC, SC, ST, SFP, QSFP, MPO, MTP)
 * d-shape      – VGA, D-sub, RS-232/422/485 (D-sub shaped)
 * square-letter– USB-A ("A"), USB-B ("B"), USB-C ("C") (black square with letter)
 * trapezoid    – HDMI (trapezoid shape)
 * square       – RJ45, Ethernet, network (square/boxy)
 */
export type PortShapeType =
  | "circle"
  | "rectangle"
  | "diamond"
  | "d-shape"
  | "square-letter"
  | "trapezoid"
  | "square";

export interface PortShapeInfo {
  shape: PortShapeType;
  letter?: string;
}

type ShapeRule = {
  shape: PortShapeType;
  letter?: string;
  includes?: string[];
  exact?: string[];
};

/**
 * Shape rules are checked in order; first match wins.
 * USB-A/B/C must come before generic USB to get the letter shapes.
 */
const SHAPE_RULES: ShapeRule[] = [
  // USB-A / USB-B / USB-C → black square with letter
  { shape: "square-letter", letter: "A", includes: ["USBA"] },
  { shape: "square-letter", letter: "B", includes: ["USBB"] },
  { shape: "square-letter", letter: "C", includes: ["USBC", "THUNDERBOLT"] },
  // Generic USB (no specific sub-type) → rectangle
  { shape: "rectangle", includes: ["USB", "MINIUSB", "MICROUSB"] },

  // HDMI → trapezoid
  { shape: "trapezoid", includes: ["HDMI"] },

  // DVI → rectangle
  { shape: "rectangle", includes: ["DVI"] },

  // DisplayPort → rectangle
  { shape: "rectangle", includes: ["DISPLAYPORT", "DP"] },

  // Fiber connectors → diamond
  {
    shape: "diamond",
    includes: ["FIBER", "LC", "SC", "ST", "MTRJ", "E2000", "SFP", "QSFP", "MPO", "MTP"],
  },

  // VGA / D-sub → d-shape
  { shape: "d-shape", includes: ["VGA", "DSUB", "SUBD"] },

  // RS-232/422/485 / Serial → d-shape
  { shape: "d-shape", includes: ["RS232", "RS422", "RS485", "SERIAL"] },

  // RJ45 / Ethernet → square
  { shape: "square", includes: ["RJ45", "RJ12", "8P8C", "BASET", "ETHERNET", "NETWORK"] },

  // TOSLINK / SPDIF → square
  { shape: "square", includes: ["TOSLINK", "SPDIF"] },

  // DANTE / RAVENNA (network-style) → square
  { shape: "square", includes: ["DANTE", "RAVENNA", "AES67"] },

  // IEC power → rectangle
  { shape: "rectangle", includes: ["IEC"] },

  // GPI/GPIO/TALLY → rectangle
  { shape: "rectangle", includes: ["GPI", "GPIO", "TALLY", "PHOENIX"] },

  // WAGO → rectangle
  { shape: "rectangle", includes: ["WAGO"] },

  // MULTIPIN → rectangle
  { shape: "rectangle", includes: ["MULTIPIN", "DHI", "DHCAM"] },

  // SCART → rectangle
  { shape: "rectangle", includes: ["SCART"] },

  // SMPTE → rectangle
  { shape: "rectangle", includes: ["SMPTE"] },

  // PCIe / SAS / eSATA → rectangle
  { shape: "rectangle", includes: ["PCIE", "SAS", "ESATA", "FIREWIRE"] },

  // KVM / PS2 → circle
  { shape: "circle", includes: ["KVM", "PS2"] },

  // Everything else that's round: BNC, RCA, XLR, powerCON, CEE, MIDI, Jack, etc.
  {
    shape: "circle",
    includes: [
      "BNC", "MICROBNC", "BNCLOOP", "DIN1023",
      "SDI", "HDSDI", "12GSDI", "6GSDI", "3GSDI", "ASI",
      "CVBS", "ANALOGVIDEO", "VIDEO", "RCA",
      "YCVIDEO", "Y/C", "RF", "COAX",
      "XLR", "JACK", "AES", "ANALOGAUDIO", "ANALOG",
      "SPEAKON", "INTERCOM", "LOUDSPEAKER", "MADI",
      "SYNC", "GENLOCK", "BLACKBURST", "BBREF",
      "WORDCLOCK", "LTC", "TIMECODE", "PPS", "TRILEVEL",
      "MIDI", "CNA",
      "POWER", "PSU", "PWR", "CEE", "POWERCON", "PWRCON",
    ],
    exact: ["F", "N", "SMA", "REF"],
  },
];

function matchesShapeRule(typeKey: string, rule: ShapeRule): boolean {
  if (!typeKey) return false;
  const exact = rule.exact?.map(normalizePatternKey) ?? [];
  if (exact.includes(typeKey)) return true;
  const includes = rule.includes?.map(normalizePatternKey) ?? [];
  return includes.some((fragment) => fragment && typeKey.includes(fragment));
}

/**
 * Determine the connector shape for a port based on its physical type.
 */
export function getPortShape(port?: Port | null): PortShapeInfo {
  if (!port?.type) return { shape: "circle" };
  const typeKey = normalizePortTypeKey(String(port.type));
  for (const rule of SHAPE_RULES) {
    if (matchesShapeRule(typeKey, rule)) {
      return { shape: rule.shape, letter: rule.letter };
    }
  }
  return { shape: "circle" };
}

/**
 * Get shape info from a raw type string (no Port object needed).
 */
export function getPortShapeFromType(type?: string | null): PortShapeInfo {
  if (!type) return { shape: "circle" };
  const typeKey = normalizePortTypeKey(String(type));
  for (const rule of SHAPE_RULES) {
    if (matchesShapeRule(typeKey, rule)) {
      return { shape: rule.shape, letter: rule.letter };
    }
  }
  return { shape: "circle" };
}

/**
 * Generate an SVG path/element string for the given shape, centred at (0,0).
 * `r` is the "radius" (half-size) of the shape.
 * Returns an object with the SVG tag name and its attributes.
 */
export function portShapeSvgAttrs(
  shape: PortShapeType,
  r: number,
): Record<string, string> {
  switch (shape) {
    case "circle":
      return { _tag: "circle", r: String(r) };

    case "rectangle":
      return {
        _tag: "rect",
        x: String(-r),
        y: String(-r * 0.7),
        width: String(r * 2),
        height: String(r * 1.4),
        rx: "1",
      };

    case "trapezoid": {
      const tw = r * 0.7; // top half-width (narrower)
      const bw = r;       // bottom half-width
      const h = r * 0.8;
      return {
        _tag: "polygon",
        points: `${-tw},${-h} ${tw},${-h} ${bw},${h} ${-bw},${h}`,
      };
    }

    case "diamond":
      return {
        _tag: "polygon",
        points: `0,${-r} ${r},0 0,${r} ${-r},0`,
      };

    case "d-shape": {
      // Half-circle opening to the right (D-shape)
      return {
        _tag: "path",
        d: `M ${-r * 0.5},${-r} L ${r * 0.3},${-r} A ${r * 0.7} ${r} 0 0 1 ${r * 0.3},${r} L ${-r * 0.5},${r} Z`,
      };
    }

    case "square-letter":
      return {
        _tag: "rect",
        x: String(-r),
        y: String(-r),
        width: String(r * 2),
        height: String(r * 2),
        rx: "1",
      };

    case "square":
      return {
        _tag: "rect",
        x: String(-r * 0.85),
        y: String(-r * 0.85),
        width: String(r * 1.7),
        height: String(r * 1.7),
        rx: "1",
      };

    default:
      return { _tag: "circle", r: String(r) };
  }
}
