export type Viewport = { pan: { x: number; y: number }; zoom: number };

export function worldToScreen(
  p: { x: number; y: number },
  vp: Viewport
) {
  return {
    x: p.x * vp.zoom + vp.pan.x,
    y: p.y * vp.zoom + vp.pan.y,
  };
}

export function screenToWorld(
  p: { x: number; y: number },
  vp: Viewport
) {
  return {
    x: (p.x - vp.pan.x) / vp.zoom,
    y: (p.y - vp.pan.y) / vp.zoom,
  };
}

export function viewportCssTransform(vp: Viewport) {
  return `translate(${vp.pan.x}px, ${vp.pan.y}px) scale(${vp.zoom})`;
}

export function eventToCanvasPoint(
  e: MouseEvent | PointerEvent,
  vp: Viewport,
  canvasRect: DOMRect
) {
  const localX = e.clientX - canvasRect.left;
  const localY = e.clientY - canvasRect.top;

  return {
    x: (localX - vp.pan.x) / vp.zoom,
    y: (localY - vp.pan.y) / vp.zoom,
  };
}
