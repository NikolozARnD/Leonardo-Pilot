import React, { useState, useEffect, useCallback } from "react";

/* ================================================================
   TYPES
   ================================================================ */
type BibleTab = "ports" | "cables";
type CableCategory = "video" | "audio" | "power" | "control";

type ConnectorDef = {
  name: string;
  abbrev: string;
  shape: "circle" | "trapezoid" | "rectangle" | "diamond" | "d-shape" | "square";
  category: "video" | "audio" | "network" | "control" | "fiber" | "power" | "general";
};

type SignalColorDef = {
  id: string;
  label: string;
  defaultColor: string;
  lineStyle?: "double";
};

type Props = {
  open: boolean;
  onClose: () => void;
};

/* ================================================================
   CATEGORY COLORS (for port shape coloring by signal category)
   ================================================================ */
const CATEGORY_COLORS: Record<string, string> = {
  video:   "#a855f7",
  audio:   "#10b981",
  network: "#0ea5e9",
  control: "#06b6d4",
  fiber:   "#f59e0b",
  power:   "#ef4444",
  general: "#eab308",
};

const CATEGORY_LABELS: Record<string, string> = {
  video:   "Video",
  audio:   "Audio",
  network: "Network",
  control: "Control",
  fiber:   "Fiber",
  power:   "Power",
  general: "General / Camera",
};

/* ================================================================
   PORT CONNECTOR CATALOG
   All connector types with physical shape + abbreviation.
   ================================================================ */
const CONNECTORS: ConnectorDef[] = [
  // ── Video ──
  { name: "BNC",           abbrev: "",    shape: "circle",    category: "video" },
  { name: "BNC/LOOP",      abbrev: "",    shape: "circle",    category: "video" },
  { name: "HDMI",          abbrev: "H",   shape: "trapezoid", category: "video" },
  { name: "DVI-D",         abbrev: "D",   shape: "rectangle", category: "video" },
  { name: "DVI-I",         abbrev: "I",   shape: "rectangle", category: "video" },
  { name: "DisplayPort",   abbrev: "DP",  shape: "rectangle", category: "video" },
  { name: "VGA",           abbrev: "V",   shape: "d-shape",   category: "video" },
  { name: "SCART",         abbrev: "AV",  shape: "rectangle", category: "video" },
  { name: "RCA",           abbrev: "",    shape: "circle",    category: "video" },
  { name: "Y/C VIDEO",     abbrev: "",    shape: "circle",    category: "video" },
  { name: "F Connector",   abbrev: "F",   shape: "circle",    category: "video" },
  { name: "N Connector",   abbrev: "N",   shape: "circle",    category: "video" },
  { name: "SMPTE-F",       abbrev: "",    shape: "rectangle", category: "video" },
  { name: "SMPTE-M",       abbrev: "",    shape: "rectangle", category: "video" },

  // ── Audio ──
  { name: "XLR3-F",        abbrev: "",    shape: "circle",    category: "audio" },
  { name: "XLR3-M",        abbrev: "",    shape: "circle",    category: "audio" },
  { name: "3.5 JACK",      abbrev: "",    shape: "circle",    category: "audio" },
  { name: "6.3 JACK",      abbrev: "",    shape: "circle",    category: "audio" },
  { name: "AES IN 1/2",    abbrev: "",    shape: "rectangle", category: "audio" },
  { name: "AES I/O",       abbrev: "",    shape: "rectangle", category: "audio" },
  { name: "SPEAKON 2P",    abbrev: "S2",  shape: "circle",    category: "audio" },
  { name: "SPEAKON 4P",    abbrev: "S4",  shape: "circle",    category: "audio" },
  { name: "SPEAKON 8P",    abbrev: "S8",  shape: "circle",    category: "audio" },
  { name: "TOSLINK",       abbrev: "TL",  shape: "square",    category: "audio" },

  // ── Network ──
  { name: "RJ45",          abbrev: "8",   shape: "square",    category: "network" },

  // ── Control ──
  { name: "USB-A",         abbrev: "A",   shape: "rectangle", category: "control" },
  { name: "USB-B",         abbrev: "B",   shape: "rectangle", category: "control" },
  { name: "USB 3.0-A",     abbrev: "3A",  shape: "rectangle", category: "control" },
  { name: "USB 3.0-B",     abbrev: "3B",  shape: "rectangle", category: "control" },
  { name: "SUB-D 9-M",     abbrev: "9",   shape: "d-shape",   category: "control" },
  { name: "SUB-D 9-F",     abbrev: "9",   shape: "d-shape",   category: "control" },
  { name: "SUB-D 15-M",    abbrev: "15",  shape: "d-shape",   category: "control" },
  { name: "SUB-D 15-F",    abbrev: "15",  shape: "d-shape",   category: "control" },
  { name: "SUB-D 25P",     abbrev: "25",  shape: "d-shape",   category: "control" },
  { name: "PS/2",          abbrev: "6",   shape: "circle",    category: "control" },
  { name: "PHOENIX",       abbrev: "PX",  shape: "rectangle", category: "control" },
  { name: "+,-,GND",       abbrev: "",    shape: "rectangle", category: "control" },
  { name: "FIREWIRE 400",  abbrev: "F4",  shape: "rectangle", category: "control" },
  { name: "FIREWIRE 800",  abbrev: "F8",  shape: "rectangle", category: "control" },
  { name: "MIDI",          abbrev: "",    shape: "circle",    category: "control" },

  // ── Fiber ──
  { name: "SC-FIBER",      abbrev: "SC",  shape: "diamond",   category: "fiber" },
  { name: "ST-FIBER",      abbrev: "ST",  shape: "diamond",   category: "fiber" },
  { name: "LC-FIBER",      abbrev: "LC",  shape: "diamond",   category: "fiber" },
  { name: "E2000-FIBER",   abbrev: "E2",  shape: "diamond",   category: "fiber" },
  { name: "MTRJ-FIBER",    abbrev: "MT",  shape: "diamond",   category: "fiber" },

  // ── Power ──
  { name: "IEC-CONN",      abbrev: "IE",  shape: "rectangle", category: "power" },
  { name: "POWERCON",      abbrev: "",    shape: "circle",    category: "power" },
  { name: "CEE",           abbrev: "",    shape: "circle",    category: "power" },

  // ── General / Camera ──
  { name: "MULTIPIN",      abbrev: "XY",  shape: "rectangle", category: "general" },
  { name: "MULTIPIN-F",    abbrev: "XY",  shape: "rectangle", category: "general" },
  { name: "MULTIPIN-M",    abbrev: "XY",  shape: "rectangle", category: "general" },
  { name: "D+H CAM",       abbrev: "",    shape: "rectangle", category: "general" },
  { name: "D+H F",         abbrev: "",    shape: "rectangle", category: "general" },
  { name: "FIS F",         abbrev: "",    shape: "rectangle", category: "general" },
  { name: "FIS CCU",       abbrev: "",    shape: "rectangle", category: "general" },
];

/* ================================================================
   CABLE COLOR DEFAULTS — by signal type per category
   ================================================================ */
const DEFAULT_VIDEO_COLORS: SignalColorDef[] = [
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

const DEFAULT_AUDIO_COLORS: SignalColorDef[] = [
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

const DEFAULT_POWER_COLORS: SignalColorDef[] = [
  { id: "p_230perm",   label: "230V AC Permanent",    defaultColor: "#D32F2F", lineStyle: "double" },
  { id: "p_230sw",     label: "230V AC Switched",     defaultColor: "#F57C00", lineStyle: "double" },
  { id: "p_utility",   label: "Utility Power",        defaultColor: "#757575", lineStyle: "double" },
  { id: "p_lowvolt",   label: "Low Voltage",          defaultColor: "#1976D2" },
];

const DEFAULT_CONTROL_COLORS: SignalColorDef[] = [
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

const ALL_DEFAULTS: Record<string, SignalColorDef[]> = {
  video: DEFAULT_VIDEO_COLORS,
  audio: DEFAULT_AUDIO_COLORS,
  power: DEFAULT_POWER_COLORS,
  control: DEFAULT_CONTROL_COLORS,
};

const CABLE_CATEGORY_META: { id: CableCategory; label: string; color: string }[] = [
  { id: "video",   label: "Video",   color: "#a855f7" },
  { id: "audio",   label: "Audio",   color: "#10b981" },
  { id: "power",   label: "Power",   color: "#ef4444" },
  { id: "control", label: "Control", color: "#06b6d4" },
];

/* ================================================================
   LOCAL STORAGE PERSISTENCE
   ================================================================ */
const STORAGE_KEY = "leonardo-bible-cable-colors";

function loadCustomColors(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCustomColors(colors: Record<string, string>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
}

/* ================================================================
   CONNECTOR SVG RENDERER
   ================================================================ */
function ConnectorSvg({ shape, abbrev, fill, size = 36 }: {
  shape: ConnectorDef["shape"];
  abbrev: string;
  fill: string;
  size?: number;
}) {
  const s = size;
  const cx = s / 2;
  const cy = s / 2;
  const r = s / 2 - 2;
  const stroke = "rgba(255,255,255,0.6)";
  const sw = 1.5;
  const textColor = "#fff";
  const fontSize = abbrev.length <= 1 ? r * 0.9
    : abbrev.length <= 2 ? r * 0.7
    : r * 0.55;

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`}>
      {shape === "circle" && (
        <>
          <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} strokeWidth={sw} />
          {abbrev ? (
            <text x={cx} y={cy + 1} fontSize={fontSize} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          ) : (
            <circle cx={cx} cy={cy} r={r * 0.35} fill="none" stroke={stroke} strokeWidth={1} />
          )}
        </>
      )}

      {shape === "trapezoid" && (
        <>
          <polygon
            points={`${cx - r * 0.5},${cy - r * 0.65} ${cx + r * 0.5},${cy - r * 0.65} ${cx + r * 0.8},${cy + r * 0.65} ${cx - r * 0.8},${cy + r * 0.65}`}
            fill={fill} stroke={stroke} strokeWidth={sw}
          />
          {abbrev && (
            <text x={cx} y={cy + 1} fontSize={fontSize} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          )}
        </>
      )}

      {shape === "rectangle" && (
        <>
          <rect x={cx - r * 0.85} y={cy - r * 0.55} width={r * 1.7} height={r * 1.1}
            rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          {abbrev && (
            <text x={cx} y={cy + 1} fontSize={fontSize} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          )}
        </>
      )}

      {shape === "diamond" && (
        <>
          <polygon
            points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
            fill={fill} stroke={stroke} strokeWidth={sw}
          />
          {abbrev && (
            <text x={cx} y={cy + 1} fontSize={fontSize * 0.85} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          )}
        </>
      )}

      {shape === "d-shape" && (
        <>
          <path
            d={`M ${cx - r * 0.5},${cy - r * 0.75} L ${cx + r * 0.2},${cy - r * 0.75} A ${r * 0.55} ${r * 0.75} 0 0 1 ${cx + r * 0.2},${cy + r * 0.75} L ${cx - r * 0.5},${cy + r * 0.75} Z`}
            fill={fill} stroke={stroke} strokeWidth={sw}
          />
          {abbrev && (
            <text x={cx - r * 0.05} y={cy + 1} fontSize={fontSize} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          )}
        </>
      )}

      {shape === "square" && (
        <>
          <rect x={cx - r * 0.7} y={cy - r * 0.7} width={r * 1.4} height={r * 1.4}
            rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          {abbrev && (
            <text x={cx} y={cy + 1} fontSize={fontSize} fill={textColor}
              dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{abbrev}</text>
          )}
        </>
      )}
    </svg>
  );
}

/* ================================================================
   CABLE LINE SVG (single or double line for power)
   ================================================================ */
function CableLineSvg({ color, lineStyle, width = 48, height = 28 }: {
  color: string;
  lineStyle?: "double";
  width?: number;
  height?: number;
}) {
  const cy = height / 2;
  const x1 = 4;
  const x2 = width - 4;

  if (lineStyle === "double") {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
        <line x1={x1} y1={cy - 3} x2={x2} y2={cy - 3} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
        <line x1={x1} y1={cy + 3} x2={x2} y2={cy + 3} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={x1} cy={cy} r={3} fill={color} />
        <circle cx={x2} cy={cy} r={3} fill={color} />
      </svg>
    );
  }

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <line x1={x1} y1={cy} x2={x2} y2={cy} stroke={color} strokeWidth={3} strokeLinecap="round" />
      <circle cx={x1} cy={cy} r={3} fill={color} />
      <circle cx={x2} cy={cy} r={3} fill={color} />
    </svg>
  );
}

/* ================================================================
   MAIN MODAL COMPONENT
   ================================================================ */
export default function PortCableBibleModal({ open, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<BibleTab>("ports");
  const [cableSub, setCableSub] = useState<CableCategory>("video");
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [editingColor, setEditingColor] = useState<string | null>(null);

  // Load custom colors from localStorage on mount
  useEffect(() => {
    setCustomColors(loadCustomColors());
  }, []);

  const getColor = useCallback((signal: SignalColorDef): string => {
    return customColors[signal.id] ?? signal.defaultColor;
  }, [customColors]);

  const setColor = useCallback((id: string, color: string) => {
    setCustomColors(prev => {
      const next = { ...prev, [id]: color };
      saveCustomColors(next);
      return next;
    });
  }, []);

  const resetAllColors = useCallback(() => {
    setCustomColors({});
    localStorage.removeItem(STORAGE_KEY);
    setEditingColor(null);
  }, []);

  const resetCategoryColors = useCallback((category: CableCategory) => {
    const defs = ALL_DEFAULTS[category];
    if (!defs) return;
    setCustomColors(prev => {
      const next = { ...prev };
      for (const def of defs) {
        delete next[def.id];
      }
      saveCustomColors(next);
      return next;
    });
  }, []);

  const hasAnyCustom = Object.keys(customColors).length > 0;
  const hasCategoryCustom = (cat: CableCategory) => {
    const defs = ALL_DEFAULTS[cat];
    return defs?.some(d => customColors[d.id] !== undefined) ?? false;
  };

  if (!open) return null;

  // Group connectors by category for display
  const connectorGroups = Object.entries(CATEGORY_LABELS)
    .map(([catId, label]) => ({
      id: catId,
      label,
      items: CONNECTORS.filter(c => c.category === catId),
    }))
    .filter(g => g.items.length > 0);

  const currentSignals = ALL_DEFAULTS[cableSub] ?? [];
  const currentCatMeta = CABLE_CATEGORY_META.find(m => m.id === cableSub);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background: "rgba(0,0,0,0.75)",
        zIndex: 100,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-xl shadow-2xl w-[860px] max-w-[95vw] h-[85vh] flex flex-col">
        {/* ── Header ── */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              <h2 className="text-lg font-semibold text-white">Port / Cable Bible</h2>
            </div>

            {/* Main tabs */}
            <div className="flex bg-slate-900 rounded-lg p-1">
              {([
                { id: "ports" as const, label: "Port Types" },
                { id: "cables" as const, label: "Cable Colors" },
              ]).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    activeTab === tab.id
                      ? "bg-amber-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white transition-colors p-1 hover:bg-slate-800 rounded"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ── Content ── */}
        <div className="flex-1 overflow-y-auto p-6">

          {/* ════════════════════════════════════════════
              PORT TYPES TAB
              ════════════════════════════════════════════ */}
          {activeTab === "ports" && (
            <div className="space-y-6">
              <p className="text-slate-400 text-sm">
                Port connectors are rendered with shapes matching their physical form factor.
                Colour indicates the signal category. Abbreviations are displayed on the canvas.
              </p>

              {connectorGroups.map(group => (
                <div key={group.id}>
                  {/* Category header */}
                  <div className="flex items-center gap-2 mb-3">
                    <div
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[group.id] }}
                    />
                    <h3
                      className="text-sm font-semibold"
                      style={{ color: CATEGORY_COLORS[group.id] }}
                    >
                      {group.label}
                    </h3>
                    <div className="flex-1 border-b border-slate-800/60" />
                  </div>

                  {/* Connector grid */}
                  <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-7 gap-2">
                    {group.items.map((c, i) => (
                      <div
                        key={`${c.name}-${i}`}
                        className="flex flex-col items-center gap-1 bg-slate-900/60 rounded-lg p-2 border border-slate-800/40 hover:border-slate-600/60 transition-colors"
                        title={c.name}
                      >
                        <ConnectorSvg
                          shape={c.shape}
                          abbrev={c.abbrev}
                          fill={CATEGORY_COLORS[c.category]}
                          size={36}
                        />
                        <span className="text-[10px] text-slate-400 text-center leading-tight w-full truncate">
                          {c.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* Shape legend */}
              <div className="mt-4 p-3 rounded-lg bg-slate-800/60 border border-slate-700/40">
                <div className="text-xs font-semibold text-slate-300 mb-2">Shape Legend</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-xs text-slate-400">
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="circle" abbrev="" fill="#64748b" size={18} />
                    <span>Circle &mdash; BNC, XLR, Jack, RCA, Speakon</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="trapezoid" abbrev="" fill="#64748b" size={18} />
                    <span>Trapezoid &mdash; HDMI</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="rectangle" abbrev="" fill="#64748b" size={18} />
                    <span>Rectangle &mdash; DVI, USB, DP, IEC</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="diamond" abbrev="" fill="#64748b" size={18} />
                    <span>Diamond &mdash; Fiber (SC, LC, ST)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="d-shape" abbrev="" fill="#64748b" size={18} />
                    <span>D-Shape &mdash; VGA, SUB-D</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ConnectorSvg shape="square" abbrev="" fill="#64748b" size={18} />
                    <span>Square &mdash; RJ45, TOSLINK</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════
              CABLE COLORS TAB
              ════════════════════════════════════════════ */}
          {activeTab === "cables" && (
            <div className="space-y-4">
              {/* Sub-tabs + reset buttons */}
              <div className="flex items-center gap-2 flex-wrap">
                {CABLE_CATEGORY_META.map(sub => (
                  <button
                    key={sub.id}
                    onClick={() => { setCableSub(sub.id); setEditingColor(null); }}
                    className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors border ${
                      cableSub === sub.id
                        ? "text-white"
                        : "text-slate-400 border-transparent hover:text-slate-200"
                    }`}
                    style={cableSub === sub.id
                      ? { color: sub.color, borderColor: `${sub.color}60`, backgroundColor: `${sub.color}15` }
                      : undefined
                    }
                  >
                    {sub.label}
                  </button>
                ))}

                <div className="flex-1" />

                {/* Reset category defaults */}
                {hasCategoryCustom(cableSub) && (
                  <button
                    onClick={() => resetCategoryColors(cableSub)}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-600/20 transition-colors"
                  >
                    Reset {currentCatMeta?.label}
                  </button>
                )}

                {/* Reset ALL defaults */}
                {hasAnyCustom && (
                  <button
                    onClick={resetAllColors}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-red-400 border border-red-500/30 hover:bg-red-600/20 transition-colors"
                  >
                    Reset All Defaults
                  </button>
                )}
              </div>

              <p className="text-slate-400 text-xs">
                Cable colours by signal type. Click any colour swatch to customize.
                {hasAnyCustom && (
                  <span className="text-amber-400 ml-1">(Custom colours active)</span>
                )}
              </p>

              {/* Signal colour rows */}
              <div className="grid gap-2">
                {currentSignals.map(signal => {
                  const color = getColor(signal);
                  const isCustom = customColors[signal.id] !== undefined;
                  const isEditing = editingColor === signal.id;

                  return (
                    <div
                      key={signal.id}
                      className={`flex items-center gap-3 bg-slate-900/60 rounded-lg px-4 py-2.5 border transition-colors ${
                        isEditing ? "border-amber-500/40" : "border-slate-800/60"
                      }`}
                    >
                      {/* Cable line preview */}
                      <CableLineSvg color={color} lineStyle={signal.lineStyle} />

                      {/* Label */}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium" style={{ color }}>
                          {signal.label}
                          {isCustom && (
                            <span className="text-[10px] text-amber-400/60 ml-2">(custom)</span>
                          )}
                        </div>
                      </div>

                      {/* Colour swatch + picker */}
                      <div className="flex items-center gap-2">
                        {/* Clickable swatch */}
                        <button
                          onClick={() => setEditingColor(isEditing ? null : signal.id)}
                          className="w-7 h-7 rounded border-2 transition-colors cursor-pointer"
                          style={{
                            backgroundColor: color,
                            borderColor: isEditing ? "#f59e0b" : "#475569",
                          }}
                          title="Click to customize colour"
                        />

                        {/* Native colour picker */}
                        {isEditing && (
                          <input
                            type="color"
                            value={color}
                            onChange={(e) => setColor(signal.id, e.target.value)}
                            className="w-8 h-8 cursor-pointer bg-transparent border-0 p-0"
                          />
                        )}

                        {/* Reset individual colour */}
                        {isCustom && (
                          <button
                            onClick={() => {
                              setCustomColors(prev => {
                                const next = { ...prev };
                                delete next[signal.id];
                                saveCustomColors(next);
                                return next;
                              });
                            }}
                            className="text-xs text-slate-500 hover:text-slate-300 px-1"
                            title="Reset to default"
                          >
                            &#8617;
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Info box */}
              <div className="mt-4 p-3 rounded-lg bg-slate-800/60 border border-slate-700/40">
                <div className="text-xs font-semibold text-slate-300 mb-1">Custom cable colours</div>
                <p className="text-xs text-slate-400">
                  You can override the auto-assigned cable colour per connection in the Properties panel.
                  Bible colours are stored in your browser and can be customised per-project.
                  Use the reset buttons above to restore factory defaults.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-6 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div>Port / Cable Bible | Leonardo</div>
          <span>Press <kbd className="bg-slate-800 px-1.5 py-0.5 rounded">Esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
}
