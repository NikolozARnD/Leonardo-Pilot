// frontend/src/lib/routes.ts
export type RoutePoint = { x: number; y: number };

export type RouteAnchor = {
  id: string;
  /** which segment (between points[i] and points[i+1]) this anchor belongs to */
  segIndex: number;
  /** parametric position along the segment: 0 at start, 1 at end */
  t: number;
  label?: string;
  links?: {
    deviceId: string;
    portName: string;
  }[];
};

export type RouteCross = {
  fromAnchorId: string;
  toAnchorId: string;
  fromLabel?: string;
  toLabel?: string;
};

export type RouteShape = {
  id: string;
  name?: string;
  points: RoutePoint[]; // polyline points (V > H > V)
  anchors?: RouteAnchor[]; // “Route points” (parametric)
  cross?: RouteCross[]; // “Cross-Points”
};

export type RouteStyle = { width: number; color: string };

export const DEFAULT_ROUTE_STYLE: RouteStyle = { width: 8, color: "#94a3b8" };
