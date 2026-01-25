import React from "react";

type Props = {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
};

export default function LeonardoLogo({ size = "md", showText = true }: Props) {
  const dimensions = {
    sm: { container: 120, circleRed: 100, circleGreen: 90, circleBlue: 80, square: 70, letter: 54 },
    md: { container: 200, circleRed: 170, circleGreen: 150, circleBlue: 130, square: 115, letter: 90 },
    lg: { container: 400, circleRed: 340, circleGreen: 310, circleBlue: 280, square: 260, letter: 180 },
  };
  const d = dimensions[size];

  // Generate unique IDs for gradients based on component instance
  const gradientId = React.useId();
  const spiralGradientId = `spiralGradient-${gradientId}`;

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className="relative flex justify-center items-center"
        style={{ width: d.container, height: d.container }}
      >
        {/* Red circle - outermost, rotates clockwise with dissolving */}
        <div
          className="absolute rounded-full"
          style={{
            width: d.circleRed,
            height: d.circleRed,
            border: "2px solid rgba(239, 68, 68, 0.8)",
            animation: "logo-rotate-red 20s linear infinite",
          }}
        />

        {/* Green circle - middle, rotates counter-clockwise with dissolving */}
        <div
          className="absolute rounded-full"
          style={{
            width: d.circleGreen,
            height: d.circleGreen,
            border: "2px solid rgba(34, 197, 94, 0.6)",
            animation: "logo-rotate-green 25s linear infinite",
          }}
        />

        {/* Blue circle - inner, rotates clockwise with dissolving */}
        <div
          className="absolute rounded-full"
          style={{
            width: d.circleBlue,
            height: d.circleBlue,
            border: "2px solid rgba(59, 130, 246, 0.4)",
            animation: "logo-rotate-blue 30s linear infinite",
          }}
        />

        {/* White square - rotates smoothly */}
        <div
          className="absolute"
          style={{
            width: d.square,
            height: d.square,
            border: "2px solid rgba(255, 255, 255, 0.7)",
            boxShadow: "0 0 15px rgba(255, 255, 255, 0.2)",
            animation: "logo-rotate-square 25s linear infinite",
          }}
        />

        {/* Golden ratio spiral with animated RGB gradient */}
        <svg
          className="absolute"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
          style={{ animation: "logo-spiral-glow 6s ease-in-out infinite" }}
        >
          <defs>
            <linearGradient id={spiralGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.6">
                <animate
                  attributeName="stop-color"
                  values="#EF4444;#22C55E;#3B82F6;#EF4444"
                  dur="6s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="50%" stopColor="#22C55E" stopOpacity="0.6">
                <animate
                  attributeName="stop-color"
                  values="#22C55E;#3B82F6;#EF4444;#22C55E"
                  dur="6s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.6">
                <animate
                  attributeName="stop-color"
                  values="#3B82F6;#EF4444;#22C55E;#3B82F6"
                  dur="6s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          </defs>
          <path
            d="M 200 200 Q 200 150 250 150 Q 300 150 300 200 Q 300 280 220 280 Q 120 280 120 180 Q 120 80 220 80 Q 340 80 340 200"
            fill="none"
            stroke={`url(#${spiralGradientId})`}
            strokeWidth="2"
          />
        </svg>

        {/* Technical sketch lines - RGB pulsing */}
        <svg
          className="absolute"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
        >
          <line
            x1="0" y1="200" x2="400" y2="200"
            stroke="#EF4444" strokeWidth="1"
            style={{ animation: "logo-pulse-red 3s ease-in-out infinite" }}
          />
          <line
            x1="200" y1="0" x2="200" y2="400"
            stroke="#22C55E" strokeWidth="1"
            style={{ animation: "logo-pulse-green 3s ease-in-out infinite 1s" }}
          />
          <line
            x1="50" y1="50" x2="350" y2="350"
            stroke="#3B82F6" strokeWidth="0.5"
            style={{ animation: "logo-pulse-blue 3s ease-in-out infinite 2s" }}
          />
          <line
            x1="350" y1="50" x2="50" y2="350"
            stroke="#EF4444" strokeWidth="0.5"
            style={{ animation: "logo-pulse-red 3s ease-in-out infinite 0.5s" }}
          />
        </svg>

        {/* Corner ornaments - RGB pulsing */}
        <svg
          className="absolute"
          width={d.container}
          height={d.container}
          viewBox="0 0 400 400"
        >
          <path
            d="M 20 20 L 80 20 L 80 30 L 30 30 L 30 80 L 20 80 Z"
            fill="#EF4444"
            style={{ animation: "logo-pulse-red 4s ease-in-out infinite" }}
          />
          <path
            d="M 380 20 L 320 20 L 320 30 L 370 30 L 370 80 L 380 80 Z"
            fill="#22C55E"
            style={{ animation: "logo-pulse-green 4s ease-in-out infinite 1.3s" }}
          />
          <path
            d="M 20 380 L 80 380 L 80 370 L 30 370 L 30 320 L 20 320 Z"
            fill="#3B82F6"
            style={{ animation: "logo-pulse-blue 4s ease-in-out infinite 2.6s" }}
          />
          <path
            d="M 380 380 L 320 380 L 320 370 L 370 370 L 370 320 L 380 320 Z"
            fill="#EF4444"
            style={{ animation: "logo-pulse-red 4s ease-in-out infinite 0.7s" }}
          />
        </svg>

        {/* Central "L" letter - WHITE with glow */}
        <div
          className="relative z-10 italic"
          style={{
            fontSize: d.letter,
            fontWeight: 300,
            fontFamily: "'Garamond', 'Georgia', serif",
            color: "#FFFFFF",
            letterSpacing: -5,
            animation: "logo-glow-white 3s ease-in-out infinite",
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
              textShadow: "0 2px 10px rgba(255, 255, 255, 0.2)",
            }}
          >
            LEONARDO
          </div>
          <div className="text-xs text-slate-400 tracking-wider uppercase mt-1">
            Engineering Excellence
          </div>
        </div>
      )}
    </div>
  );
}
