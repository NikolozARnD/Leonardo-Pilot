import React from "react";

type Props = {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
};

export default function LeonardoLogo({ size = "md", showText = true }: Props) {
  const dimensions = {
    sm: { container: 120, circle: 100, square: 84, circleBlue: 90, letter: 54 },
    md: { container: 200, circle: 170, square: 140, circleBlue: 150, letter: 90 },
    lg: { container: 400, circle: 340, square: 280, circleBlue: 300, letter: 180 },
  };
  const d = dimensions[size];

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className="relative flex justify-center items-center"
        style={{ width: d.container, height: d.container }}
      >
        {/* Geometric background - Vitruvian circles and square */}
        <div
          className="absolute rounded-full animate-spin"
          style={{
            width: d.circle,
            height: d.circle,
            border: "2px solid rgba(239, 68, 68, 0.5)",
            boxShadow: "0 0 20px rgba(239, 68, 68, 0.3), inset 0 0 20px rgba(34, 197, 94, 0.2)",
            animationDuration: "20s",
          }}
        />
        <div
          className="absolute rounded-full"
          style={{
            width: d.circleBlue,
            height: d.circleBlue,
            border: "1px solid rgba(59, 130, 246, 0.4)",
            animation: "spin 30s linear infinite reverse",
          }}
        />
        <div
          className="absolute"
          style={{
            width: d.square,
            height: d.square,
            border: "2px solid rgba(34, 197, 94, 0.5)",
            boxShadow: "0 0 20px rgba(34, 197, 94, 0.3), inset 0 0 20px rgba(59, 130, 246, 0.2)",
            transform: "rotate(45deg)",
            animation: "spin 25s linear infinite reverse",
          }}
        />

        {/* Golden ratio spiral */}
        <svg
          className="absolute"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
          style={{ filter: "drop-shadow(0 0 10px rgba(239, 68, 68, 0.3))" }}
        >
          <defs>
            <linearGradient id="spiralGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.5" />
              <stop offset="50%" stopColor="#22C55E" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.5" />
            </linearGradient>
          </defs>
          <path
            d="M 200 200 Q 200 150 250 150 Q 300 150 300 200 Q 300 280 220 280 Q 120 280 120 180 Q 120 80 220 80 Q 340 80 340 200"
            fill="none"
            stroke="url(#spiralGradient)"
            strokeWidth="2"
          />
        </svg>

        {/* Technical sketch lines */}
        <svg
          className="absolute opacity-30"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
        >
          <line x1="0" y1="200" x2="400" y2="200" stroke="#EF4444" strokeWidth="1" />
          <line x1="200" y1="0" x2="200" y2="400" stroke="#22C55E" strokeWidth="1" />
          <line x1="50" y1="50" x2="350" y2="350" stroke="#3B82F6" strokeWidth="0.5" />
          <line x1="350" y1="50" x2="50" y2="350" stroke="#3B82F6" strokeWidth="0.5" />
        </svg>

        {/* Corner ornaments */}
        <svg
          className="absolute opacity-20"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
        >
          <path d="M 20 20 L 80 20 L 80 30 L 30 30 L 30 80 L 20 80 Z" fill="#EF4444" />
          <path d="M 380 20 L 320 20 L 320 30 L 370 30 L 370 80 L 380 80 Z" fill="#22C55E" />
          <path d="M 20 380 L 80 380 L 80 370 L 30 370 L 30 320 L 20 320 Z" fill="#3B82F6" />
          <path d="M 380 380 L 320 380 L 320 370 L 370 370 L 370 320 L 380 320 Z" fill="#EF4444" />
        </svg>

        {/* Central "L" letter */}
        <div
          className="relative z-10 italic"
          style={{
            fontSize: d.letter,
            fontWeight: 300,
            fontFamily: "'Garamond', 'Georgia', serif",
            background: "linear-gradient(135deg, #EF4444 0%, #22C55E 50%, #3B82F6 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
            letterSpacing: -5,
            filter: `drop-shadow(0 0 ${size === "sm" ? 10 : 20}px rgba(239, 68, 68, 0.4))
                     drop-shadow(0 0 ${size === "sm" ? 10 : 20}px rgba(34, 197, 94, 0.4))
                     drop-shadow(0 0 ${size === "sm" ? 10 : 20}px rgba(59, 130, 246, 0.4))`,
            animation: "pulse 3s ease-in-out infinite alternate",
          }}
        >
          L
        </div>
      </div>

      {showText && (
        <div className="text-center">
          <div
            className="uppercase tracking-widest"
            style={{
              fontSize: size === "sm" ? 16 : size === "md" ? 24 : 48,
              fontWeight: 300,
              fontFamily: "'Garamond', 'Georgia', serif",
              background: "linear-gradient(90deg, #EF4444 0%, #22C55E 50%, #3B82F6 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
              filter: "drop-shadow(0 2px 10px rgba(239, 68, 68, 0.3))",
            }}
          >
            LEONARDO
          </div>
          <div className="text-xs text-slate-400 tracking-wider uppercase mt-1">
            Engineering Excellence
          </div>
        </div>
      )}

      <style>{`
        @keyframes pulse {
          from {
            filter: drop-shadow(0 0 20px rgba(239, 68, 68, 0.4))
                    drop-shadow(0 0 20px rgba(34, 197, 94, 0.4))
                    drop-shadow(0 0 20px rgba(59, 130, 246, 0.4));
          }
          to {
            filter: drop-shadow(0 0 35px rgba(239, 68, 68, 0.6))
                    drop-shadow(0 0 35px rgba(34, 197, 94, 0.6))
                    drop-shadow(0 0 35px rgba(59, 130, 246, 0.6));
          }
        }
      `}</style>
    </div>
  );
}
