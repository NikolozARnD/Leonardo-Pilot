import type { Port, PortDirection } from "./editor";

export function portDirectionFromText(
  name?: string | null,
  desc?: string | null
): PortDirection {
  const s = `${name || ""} ${desc || ""}`.toLowerCase();
  // explicit hint preferred: dir=in|out
  const m = s.match(/\bdir\s*[:=]\s*(in|out)\b/);
  if (m) return m[1].toUpperCase() as PortDirection;
  const hasIn = /\b(in|input)\b/.test(s);
  const hasOut = /\b(out|output)\b/.test(s);
  if (hasIn && !hasOut) return "IN";
  if (hasOut && !hasIn) return "OUT";
  return "IN";
}

export function getPortDirection(port?: Port | null): PortDirection {
  const raw = (port?.direction || "").toUpperCase();
  if (raw === "IN" || raw === "OUT") return raw as PortDirection;
  return portDirectionFromText(port?.name, port?.description);
}
