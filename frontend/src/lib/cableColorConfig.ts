/**
 * Shared cable-colour configuration.
 *
 * Single source of truth used by:
 *   • PortCableBibleModal – reference display + user customisation
 *   • portTypeStyles      – getPortTypeColor / getPortTypeColorFromType
 *   • Canvas              – auto-colour for new connections
 *
 * Colours are resolved per *signal type* (not broad category).
 * User overrides are persisted in localStorage.
 */

/* ================================================================
   SIGNAL COLOR DEFINITIONS
   ================================================================ */
export type SignalColorDef = {
  id: string;
  label: string;
  defaultColor: string;
  lineStyle?: "double";
};

/* ── Video ── */
export const DEFAULT_VIDEO_COLORS: SignalColorDef[] = [
  { id: "v_12gsdi",    label: "12G-SDI",              defaultColor: "#E53935" },
  { id: "v_asi",       label: "ASI",                  defaultColor: "#78909C" },
  { id: "v_cvbs",      label: "CVBS / Analog Video",  defaultColor: "#4CAF50" },
  { id: "v_dvi",       label: "DVI",                  defaultColor: "#212121" },
  { id: "v_fibermm",   label: "Fiber MM",             defaultColor: "#9E9E9E" },
  { id: "v_fibersm",   label: "Fiber SM",             defaultColor: "#2196F3" },
  { id: "v_hdsdi",     label: "HD-SDI",               defaultColor: "#9C27B0" },
  { id: "v_hdmi",      label: "HDMI / DisplayPort",   defaultColor: "#37474F" },
  { id: "v_bb",        label: "BB / Trilevel Sync",   defaultColor: "#455A64" },
  { id: "v_rf",        label: "RF",                   defaultColor: "#546E7A" },
  { id: "v_sdsdi",     label: "SD-SDI",               defaultColor: "#FF9800" },
  { id: "v_special",   label: "Special Signal",       defaultColor: "#78909C" },
  { id: "v_vga",       label: "VGA",                  defaultColor: "#66BB6A" },
];

/* ── Audio ── */
export const DEFAULT_AUDIO_COLORS: SignalColorDef[] = [
  { id: "a_aes110",    label: "AES 110\u03A9",        defaultColor: "#1E88E5" },
  { id: "a_aes75",     label: "AES 75\u03A9",         defaultColor: "#EC407A" },
  { id: "a_analog",    label: "Analog Audio",         defaultColor: "#43A047" },
  { id: "a_fibermm",   label: "Fiber MM",             defaultColor: "#9E9E9E" },
  { id: "a_fibersm",   label: "Fiber SM",             defaultColor: "#2196F3" },
  { id: "a_intercom",  label: "Intercom",             defaultColor: "#EF5350" },
  { id: "a_speaker",   label: "Loudspeaker",          defaultColor: "#37474F" },
  { id: "a_ltc",       label: "LTC",                  defaultColor: "#546E7A" },
  { id: "a_netaudio",  label: "Network Audio",        defaultColor: "#00BCD4" },
  { id: "a_spdif",     label: "S/PDIF",               defaultColor: "#455A64" },
  { id: "a_telephone", label: "Telephone",            defaultColor: "#00ACC1" },
  { id: "a_special",   label: "Special Signal",       defaultColor: "#607D8B" },
  { id: "a_wordclock", label: "Wordclock",            defaultColor: "#455A64" },
];

/* ── Power ── */
export const DEFAULT_POWER_COLORS: SignalColorDef[] = [
  { id: "p_230perm",   label: "230V AC Permanent",    defaultColor: "#D32F2F", lineStyle: "double" },
  { id: "p_230sw",     label: "230V AC Switched",     defaultColor: "#F57C00", lineStyle: "double" },
  { id: "p_utility",   label: "Utility Power",        defaultColor: "#757575", lineStyle: "double" },
  { id: "p_lowvolt",   label: "Low Voltage",          defaultColor: "#1976D2" },
];

/* ── Control ── */
export const DEFAULT_CONTROL_COLORS: SignalColorDef[] = [
  { id: "c_dvi",       label: "DVI",                  defaultColor: "#212121" },
  { id: "c_fibermm",   label: "Fiber MM",             defaultColor: "#9E9E9E" },
  { id: "c_fibersm",   label: "Fiber SM",             defaultColor: "#2196F3" },
  { id: "c_gpi",       label: "GPI",                  defaultColor: "#455A64" },
  { id: "c_hdmi",      label: "HDMI / DisplayPort",   defaultColor: "#E91E63" },
  { id: "c_kvm",       label: "KVM",                  defaultColor: "#37474F" },
  { id: "c_midi",      label: "MIDI",                 defaultColor: "#546E7A" },
  { id: "c_network",   label: "Network",              defaultColor: "#42A5F5" },
  { id: "c_serial",    label: "Serial",               defaultColor: "#455A64" },
  { id: "c_usb",       label: "USB",                  defaultColor: "#FF9800" },
  { id: "c_special",   label: "Special Signal",       defaultColor: "#607D8B" },
  { id: "c_vga",       label: "VGA",                  defaultColor: "#4CAF50" },
];

export const ALL_SIGNAL_DEFAULTS: Record<string, SignalColorDef[]> = {
  video:   DEFAULT_VIDEO_COLORS,
  audio:   DEFAULT_AUDIO_COLORS,
  power:   DEFAULT_POWER_COLORS,
  control: DEFAULT_CONTROL_COLORS,
};

/* ================================================================
   LOCAL STORAGE PERSISTENCE
   ================================================================ */
const STORAGE_KEY = "leonardo-bible-cable-colors";

// Cache to avoid repeated JSON.parse on every color lookup
let _cache: Record<string, string> | null = null;

export function loadCustomColors(): Record<string, string> {
  if (_cache !== null) return _cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    _cache = raw ? JSON.parse(raw) : {};
  } catch {
    _cache = {};
  }
  return _cache!;
}

export function saveCustomColors(colors: Record<string, string>) {
  _cache = colors;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
}

export function clearCustomColors() {
  _cache = {};
  localStorage.removeItem(STORAGE_KEY);
}

/** Invalidate the in-memory cache (call after external mutation). */
export function invalidateCache() {
  _cache = null;
}

/* ================================================================
   SIGNAL COLOR LOOKUP
   ================================================================ */
const _defaultMap = new Map<string, string>();
for (const defs of Object.values(ALL_SIGNAL_DEFAULTS)) {
  for (const d of defs) {
    _defaultMap.set(d.id, d.defaultColor);
  }
}

/** Get the resolved colour for a signal id, respecting user overrides. */
export function getSignalColor(signalId: string): string {
  const custom = loadCustomColors();
  return custom[signalId] ?? _defaultMap.get(signalId) ?? "#94a3b8";
}

/* ================================================================
   PORT TYPE → SIGNAL TYPE RESOLUTION
   ================================================================

   Rules are checked top-to-bottom; first match wins.
   More specific patterns MUST come before generic ones
   (e.g. "12GSDI" before "SDI", "AES110" before "AES").
   ================================================================ */
type SignalRule = {
  signalId: string;
  includes?: string[];
  exact?: string[];
};

const SIGNAL_RULES: SignalRule[] = [
  /* ── Video: specific SDI variants first ── */
  { signalId: "v_12gsdi",  includes: ["12GSDI", "12G"] },
  { signalId: "v_hdsdi",   includes: ["HDSDI", "3GSDI", "6GSDI"] },
  { signalId: "v_sdsdi",   includes: ["SDSDI"] },
  { signalId: "v_asi",     includes: ["ASI"] },
  { signalId: "v_cvbs",    includes: ["CVBS", "ANALOGVIDEO", "COMPOSITE", "YCVIDEO"] },
  { signalId: "v_rf",      includes: ["RF", "COAX"] },

  /* ── Video: connector-specific signal types ── */
  { signalId: "v_hdmi",    includes: ["HDMI", "DISPLAYPORT"] },
  { signalId: "v_dvi",     includes: ["DVI"] },
  { signalId: "v_vga",     includes: ["VGA"] },
  { signalId: "v_cvbs",    includes: ["SCART"] },

  /* ── Sync (mapped into Video Bible category) ── */
  { signalId: "v_bb",      includes: ["SYNC", "GENLOCK", "BLACKBURST", "BBREF", "TRILEVEL", "PPS"] },
  { signalId: "v_bb",      exact: ["REF"] },

  /* ── Generic SDI (no specific variant) → default to HD-SDI ── */
  { signalId: "v_hdsdi",   includes: ["SDI"] },

  /* ── Audio: specific first ── */
  { signalId: "a_aes110",  includes: ["AES110"] },
  { signalId: "a_aes75",   includes: ["AES75"] },
  { signalId: "a_spdif",   includes: ["SPDIF", "TOSLINK"] },
  { signalId: "a_intercom", includes: ["INTERCOM"] },
  { signalId: "a_speaker", includes: ["SPEAKON", "LOUDSPEAKER"] },
  { signalId: "a_netaudio", includes: ["MADI", "DANTE", "RAVENNA", "AES67"] },
  { signalId: "a_ltc",     includes: ["LTC", "TIMECODE"] },
  { signalId: "a_wordclock", includes: ["WORDCLOCK"] },
  /* Generic AES → AES 110Ω */
  { signalId: "a_aes110",  includes: ["AES"] },
  /* Generic audio connectors → Analog Audio */
  { signalId: "a_analog",  includes: ["XLR", "JACK", "ANALOGAUDIO", "ANALOG"] },

  /* ── Network ── */
  { signalId: "c_network", includes: ["RJ45", "RJ12", "8P8C", "BASET", "ETHERNET", "NETWORK"] },

  /* ── Control: specific first ── */
  { signalId: "c_usb",     includes: ["USB"] },
  { signalId: "c_midi",    includes: ["MIDI"] },
  { signalId: "c_gpi",     includes: ["GPI", "GPIO", "TALLY"] },
  { signalId: "c_kvm",     includes: ["KVM"] },
  { signalId: "c_serial",  includes: ["SERIAL", "RS232", "RS422", "RS485", "PS2"] },
  { signalId: "c_usb",     includes: ["FIREWIRE", "THUNDERBOLT"] },
  { signalId: "c_serial",  includes: ["SUBD", "PHOENIX", "CNA", "PCIE", "SAS", "ESATA"] },

  /* ── Fiber (distinguish SM vs MM) ── */
  { signalId: "v_fibersm", includes: ["FIBERSM", "SINGLEMODE"] },
  { signalId: "v_fibermm", includes: ["FIBER", "LC", "SC", "ST", "MTRJ", "E2000", "SFP", "QSFP", "MPO", "MTP"] },

  /* ── Power ── */
  { signalId: "p_230perm", includes: ["IEC", "CEE", "POWERCON", "PWRCON", "WAGO"] },
  { signalId: "p_230perm", includes: ["POWER", "PSU", "PWR"] },

  /* ── General / Camera ── */
  { signalId: "v_special", includes: ["MULTIPIN", "DHI", "DHCAM", "SMPTE"] },

  /* ── Video: generic BNC last (most common broadcast use → HD-SDI) ── */
  { signalId: "v_hdsdi",   includes: ["BNC", "MICROBNCLOOP", "BNCLOOP", "DIN1023"] },
  { signalId: "v_cvbs",    includes: ["RCA", "VIDEO"] },
  { signalId: "v_special", exact: ["F", "N", "SMA"] },
];

function normalizeKey(type: string): string {
  return type.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function matchesSignalRule(typeKey: string, rule: SignalRule): boolean {
  if (!typeKey) return false;
  const exact = rule.exact?.map(normalizeKey) ?? [];
  if (exact.includes(typeKey)) return true;
  const includes = rule.includes?.map(normalizeKey) ?? [];
  return includes.some((frag) => frag && typeKey.includes(frag));
}

/**
 * Resolve a port type string to a signal-type-specific cable colour.
 *
 * Checks the SIGNAL_RULES in priority order, then resolves the colour
 * from user customisation (localStorage) or the default Bible palette.
 *
 * Returns `null` if the port type doesn't match any known rule.
 */
export function resolveSignalColor(portType: string): string | null {
  if (!portType) return null;
  const typeKey = normalizeKey(portType);
  for (const rule of SIGNAL_RULES) {
    if (matchesSignalRule(typeKey, rule)) {
      return getSignalColor(rule.signalId);
    }
  }
  return null;
}

/**
 * Resolve the signal-type *id* for a port type string.
 * Returns null if no match.
 */
export function resolveSignalId(portType: string): string | null {
  if (!portType) return null;
  const typeKey = normalizeKey(portType);
  for (const rule of SIGNAL_RULES) {
    if (matchesSignalRule(typeKey, rule)) {
      return rule.signalId;
    }
  }
  return null;
}

/* ================================================================
   PORT CATEGORY COLOURS (for port shape fills on the canvas)
   ================================================================
   These match the Port Types tab in the Bible modal.
   Port fills use broad category colours for quick visual scanning,
   while cable colours use the signal-specific colours above.
   ================================================================ */
export const PORT_CATEGORY_COLORS: Record<string, string> = {
  video:   "#a855f7",
  audio:   "#10b981",
  network: "#0ea5e9",
  control: "#06b6d4",
  fiber:   "#f59e0b",
  power:   "#ef4444",
  general: "#eab308",
};

type CategoryRule = {
  category: string;
  includes?: string[];
  exact?: string[];
};

/**
 * Category rules – checked in order, first match wins.
 * Fiber & Network come first because their connectors can carry
 * signals from multiple broader categories.
 */
const CATEGORY_RULES: CategoryRule[] = [
  { category: "fiber",   includes: ["FIBER", "LC", "SC", "ST", "MTRJ", "E2000", "SFP", "QSFP", "MPO", "MTP", "FIBERSM", "SINGLEMODE"] },
  { category: "network", includes: ["RJ45", "RJ12", "8P8C", "BASET", "ETHERNET", "NETWORK", "DANTE", "RAVENNA", "AES67"] },
  { category: "power",   includes: ["POWER", "PSU", "PWR", "IEC", "CEE", "POWERCON", "PWRCON", "WAGO"] },
  { category: "audio",   includes: ["XLR", "JACK", "AES", "ANALOGAUDIO", "ANALOG", "SPDIF", "TOSLINK", "SPEAKON", "INTERCOM", "LOUDSPEAKER", "MADI", "LTC", "TIMECODE", "WORDCLOCK", "TELEPHONE"] },
  { category: "control", includes: ["USB", "SERIAL", "RS232", "RS422", "RS485", "MIDI", "GPI", "GPIO", "TALLY", "KVM", "PS2", "FIREWIRE", "THUNDERBOLT", "SUBD", "PHOENIX", "CNA", "PCIE", "SAS", "ESATA"] },
  { category: "general", includes: ["MULTIPIN", "DHI", "DHCAM", "SMPTE"] },
  { category: "video",   includes: ["BNC", "MICROBNC", "BNCLOOP", "DIN1023", "SDI", "HDSDI", "12GSDI", "6GSDI", "3GSDI", "ASI", "CVBS", "ANALOGVIDEO", "VIDEO", "RCA", "SCART", "YCVIDEO", "RF", "COAX", "HDMI", "DISPLAYPORT", "DVI", "VGA", "SYNC", "GENLOCK", "BLACKBURST", "BBREF", "TRILEVEL", "PPS"] },
  { category: "video",   exact: ["F", "N", "SMA", "REF", "DP"] },
];

function matchesCategoryRule(typeKey: string, rule: CategoryRule): boolean {
  if (!typeKey) return false;
  const exact = rule.exact?.map(normalizeKey) ?? [];
  if (exact.includes(typeKey)) return true;
  const includes = rule.includes?.map(normalizeKey) ?? [];
  return includes.some((frag) => frag && typeKey.includes(frag));
}

/** Resolve the Bible category for a port type string (e.g. "video", "audio", "fiber"). */
export function resolvePortCategory(portType: string): string | null {
  if (!portType) return null;
  const typeKey = normalizeKey(portType);
  for (const rule of CATEGORY_RULES) {
    if (matchesCategoryRule(typeKey, rule)) {
      return rule.category;
    }
  }
  return null;
}

/** Resolve the Bible category colour for a port type string. */
export function resolvePortCategoryColor(portType: string): string | null {
  const cat = resolvePortCategory(portType);
  return cat ? PORT_CATEGORY_COLORS[cat] ?? null : null;
}

/* ================================================================
   SIGNAL LINE STYLE RESOLUTION
   ================================================================ */
const _lineStyleMap = new Map<string, "double">();
for (const defs of Object.values(ALL_SIGNAL_DEFAULTS)) {
  for (const d of defs) {
    if (d.lineStyle) _lineStyleMap.set(d.id, d.lineStyle);
  }
}

/** Get the line style for a signal id (e.g. "double" for power cables). */
export function getSignalLineStyle(signalId: string): "double" | undefined {
  return _lineStyleMap.get(signalId);
}

/** Resolve the cable line style from a port type string. */
export function resolveSignalLineStyle(portType: string): "double" | undefined {
  const signalId = resolveSignalId(portType);
  if (!signalId) return undefined;
  return _lineStyleMap.get(signalId);
}
