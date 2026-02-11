import type { Port } from "./editor";

const VIDEO_COLOR = "#f97316";
const AUDIO_COLOR = "#ec4899";
const SYNC_COLOR = "#14b8a6";
const CONTROL_COLOR = "#38bdf8";
const NETWORK_COLOR = "#22c55e";
const FIBER_COLOR = "#a855f7";
const POWER_COLOR = "#ef4444";
const GENERAL_COLOR = "#eab308";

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
