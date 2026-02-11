import React, { useState } from "react";

type BibleTab = "ports" | "cables" | "colors";

type Props = {
  open: boolean;
  onClose: () => void;
};

/* ── Category colours (must stay in sync with portTypeStyles.ts) ── */
const CATEGORIES = [
  { id: "video",   label: "Video",   color: "#a855f7", desc: "SDI, HDMI, DVI, DP, VGA, BNC, RCA, RF/Coax, SMPTE, SCART" },
  { id: "audio",   label: "Audio",   color: "#10b981", desc: "XLR, Jack/TRS, AES/EBU, S/PDIF, TOSLINK, Speakon, MADI, DANTE" },
  { id: "network", label: "Network", color: "#0ea5e9", desc: "RJ45, Ethernet, 100/1000/10G BaseT" },
  { id: "control", label: "Control", color: "#06b6d4", desc: "USB-A/B/C, RS-232/422/485, MIDI, GPI/GPIO, Tally, KVM" },
  { id: "fiber",   label: "Fiber",   color: "#f59e0b", desc: "Fiber MM/SM, LC, SC, ST, SFP, QSFP, MPO/MTP" },
  { id: "power",   label: "Power",   color: "#ef4444", desc: "IEC, powerCON, CEE, Wago, PSU" },
  { id: "sync",    label: "Sync",    color: "#64748b", desc: "Genlock, Black Burst, Word Clock, LTC, Tri-level, PPS" },
  { id: "ip",      label: "KVM/IP",  color: "#6366f1", desc: "IP Video, IP Audio, KVM-over-IP streams" },
  { id: "monitoring", label: "Monitoring", color: "#84cc16", desc: "Multiview, Monitor feeds" },
];

/* ── Connector shapes ── */
type ShapeEntry = {
  label: string;
  shape: "circle" | "trapezoid" | "rectangle" | "diamond" | "d-shape" | "square" | "square-letter";
  letter?: string;
  examples: string;
};

const SHAPES: ShapeEntry[] = [
  { label: "BNC / Round",       shape: "circle",        examples: "BNC, Micro-BNC, RCA, XLR, Jack/TRS, powerCON, CEE, MIDI" },
  { label: "HDMI",              shape: "trapezoid",     examples: "HDMI, Mini-HDMI, Micro-HDMI" },
  { label: "Rectangular",       shape: "rectangle",     examples: "DVI, DisplayPort, IEC, SCART, SMPTE, GPI/GPIO, Wago" },
  { label: "Fiber (Diamond)",   shape: "diamond",       examples: "LC, SC, ST, SFP, QSFP, MPO/MTP, Fiber MM/SM" },
  { label: "D-Sub",             shape: "d-shape",       examples: "VGA, RS-232, RS-422, RS-485, D-Sub" },
  { label: "Network (Square)",  shape: "square",        examples: "RJ45, Ethernet, TOSLINK, S/PDIF, DANTE" },
  { label: "USB-A",             shape: "square-letter", letter: "A", examples: "USB Type-A" },
  { label: "USB-B",             shape: "square-letter", letter: "B", examples: "USB Type-B" },
  { label: "USB-C",             shape: "square-letter", letter: "C", examples: "USB Type-C, Thunderbolt 3/4" },
];

/* ── Cable colour conventions ── */
const CABLE_COLORS = [
  { color: "#a855f7", label: "Video cables",   desc: "SDI, HDMI, component video" },
  { color: "#10b981", label: "Audio cables",   desc: "AES, analog audio, MADI" },
  { color: "#0ea5e9", label: "Network cables", desc: "Ethernet, IP streams" },
  { color: "#06b6d4", label: "Control cables", desc: "USB, serial, GPI/GPIO" },
  { color: "#f59e0b", label: "Fiber cables",   desc: "Single-mode, multi-mode fiber" },
  { color: "#ef4444", label: "Power cables",   desc: "AC/DC power" },
  { color: "#64748b", label: "Sync cables",    desc: "Genlock, word clock, LTC" },
  { color: "#94a3b8", label: "Untyped / other", desc: "Default when no signal type is set" },
];

/* ── Small SVG shape renderer ── */
function ShapeSvg({ shape, letter, fill, size = 28 }: {
  shape: ShapeEntry["shape"];
  letter?: string;
  fill: string;
  size?: number;
}) {
  const r = size / 2;
  const cx = size / 2;
  const cy = size / 2;
  const stroke = "rgba(255,255,255,0.5)";
  const sw = 1.5;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {shape === "circle" && (
        <circle cx={cx} cy={cy} r={r - 2} fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === "trapezoid" && (
        <polygon
          points={`${cx - r * 0.5},${cy - r * 0.6} ${cx + r * 0.5},${cy - r * 0.6} ${cx + r * 0.75},${cy + r * 0.6} ${cx - r * 0.75},${cy + r * 0.6}`}
          fill={fill} stroke={stroke} strokeWidth={sw}
        />
      )}
      {shape === "rectangle" && (
        <rect x={cx - r * 0.75} y={cy - r * 0.5} width={r * 1.5} height={r} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === "diamond" && (
        <polygon
          points={`${cx},${cy - r + 2} ${cx + r - 2},${cy} ${cx},${cy + r - 2} ${cx - r + 2},${cy}`}
          fill={fill} stroke={stroke} strokeWidth={sw}
        />
      )}
      {shape === "d-shape" && (
        <path
          d={`M ${cx - r * 0.4},${cy - r * 0.7} L ${cx + r * 0.2},${cy - r * 0.7} A ${r * 0.5} ${r * 0.7} 0 0 1 ${cx + r * 0.2},${cy + r * 0.7} L ${cx - r * 0.4},${cy + r * 0.7} Z`}
          fill={fill} stroke={stroke} strokeWidth={sw}
        />
      )}
      {shape === "square" && (
        <rect x={cx - r * 0.6} y={cy - r * 0.6} width={r * 1.2} height={r * 1.2} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === "square-letter" && (<>
        <rect x={cx - r * 0.7} y={cy - r * 0.7} width={r * 1.4} height={r * 1.4} rx={2} fill="#1e293b" stroke={stroke} strokeWidth={sw} />
        <text x={cx} y={cy + 1} fontSize={r * 0.9} fill="#fff" dominantBaseline="middle" textAnchor="middle" fontWeight="bold">{letter}</text>
      </>)}
    </svg>
  );
}

export default function PortCableBibleModal({ open, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<BibleTab>("ports");

  if (!open) return null;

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
      <div className="bg-slate-950 border border-slate-800 rounded-xl shadow-2xl w-[780px] max-w-[95vw] h-[80vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              <h2 className="text-lg font-semibold text-white">Port / Cable Bible</h2>
            </div>

            {/* Tabs */}
            <div className="flex bg-slate-900 rounded-lg p-1">
              {([
                { id: "ports" as const,  label: "Port Shapes" },
                { id: "colors" as const, label: "Signal Colors" },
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">

          {/* ── Port Shapes tab ── */}
          {activeTab === "ports" && (
            <div className="space-y-2">
              <p className="text-slate-400 text-sm mb-4">
                Port connectors are rendered with shapes that match their physical form factor.
              </p>
              <div className="grid gap-3">
                {SHAPES.map((s) => (
                  <div key={s.label} className="flex items-center gap-4 bg-slate-900/60 rounded-lg px-4 py-3 border border-slate-800/60">
                    <ShapeSvg shape={s.shape} letter={s.letter} fill={s.shape === "square-letter" ? "#1e293b" : "#94a3b8"} size={32} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-200">{s.label}</div>
                      <div className="text-xs text-slate-400 truncate">{s.examples}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Signal Colors tab ── */}
          {activeTab === "colors" && (
            <div className="space-y-2">
              <p className="text-slate-400 text-sm mb-4">
                Port colours match the layer tab they belong to. Fiber connectors always use amber regardless of category.
              </p>
              <div className="grid gap-3">
                {CATEGORIES.map((cat) => (
                  <div key={cat.id} className="flex items-center gap-4 bg-slate-900/60 rounded-lg px-4 py-3 border border-slate-800/60">
                    <div
                      className="w-8 h-8 rounded-full shrink-0 border-2"
                      style={{ backgroundColor: cat.color, borderColor: `${cat.color}80` }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold" style={{ color: cat.color }}>{cat.label}</div>
                      <div className="text-xs text-slate-400">{cat.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Multi-category note */}
              <div className="mt-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                <div className="text-xs font-semibold text-amber-400 mb-1">Multi-category signals</div>
                <p className="text-xs text-slate-400">
                  Some connectors (e.g. Fiber MM/SM, RCA) appear in multiple categories (Video, Audio, Control).
                  The colour is determined by the first matching rule, and Fiber connectors always use the dedicated Fiber colour (amber).
                </p>
              </div>
            </div>
          )}

          {/* ── Cable Colors tab ── */}
          {activeTab === "cables" && (
            <div className="space-y-2">
              <p className="text-slate-400 text-sm mb-4">
                Cable colours are automatically assigned based on the signal type of the connected ports.
              </p>
              <div className="grid gap-3">
                {CABLE_COLORS.map((cc) => (
                  <div key={cc.label} className="flex items-center gap-4 bg-slate-900/60 rounded-lg px-4 py-3 border border-slate-800/60">
                    {/* Cable line sample */}
                    <svg width="40" height="28" viewBox="0 0 40 28" className="shrink-0">
                      <line x1="4" y1="14" x2="36" y2="14" stroke={cc.color} strokeWidth="3" strokeLinecap="round" />
                      <circle cx="4" cy="14" r="3" fill={cc.color} />
                      <circle cx="36" cy="14" r="3" fill={cc.color} />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold" style={{ color: cc.color }}>{cc.label}</div>
                      <div className="text-xs text-slate-400">{cc.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 p-3 rounded-lg bg-slate-800/60 border border-slate-700/40">
                <div className="text-xs font-semibold text-slate-300 mb-1">Custom cable colours</div>
                <p className="text-xs text-slate-400">
                  You can override the auto-assigned cable colour by selecting a connection and changing its colour in the Properties panel.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div>Port / Cable Bible | Leonardo</div>
          <span>Press <kbd className="bg-slate-800 px-1.5 py-0.5 rounded">Esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
}
