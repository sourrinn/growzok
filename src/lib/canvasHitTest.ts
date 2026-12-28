import type { NodeRect, Point, Side } from "./connectorRouting";

const DEFAULT_WIDTH = 260;
const DEFAULT_HEIGHT = 150;
const SIDES: Side[] = ["top", "right", "bottom", "left"];

function toFinite(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function getBounds(rect: NodeRect) {
  const x = toFinite(rect.x, 16);
  const y = toFinite(rect.y, 16);
  const width = Math.max(40, toFinite(rect.width, DEFAULT_WIDTH));
  const height = Math.max(32, toFinite(rect.height, DEFAULT_HEIGHT));
  return {
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    width,
    height,
  };
}

export function getPortPointOnRect(rect: NodeRect, side: Side): Point {
  const b = getBounds(rect);
  switch (side) {
    case "top":
      return { x: b.left + b.width / 2, y: b.top };
    case "bottom":
      return { x: b.left + b.width / 2, y: b.bottom };
    case "left":
      return { x: b.left, y: b.top + b.height / 2 };
    case "right":
      return { x: b.right, y: b.top + b.height / 2 };
  }
}

export function getNearestPortOnRect(
  rect: NodeRect,
  fromPoint: Point
): { side: Side; point: Point } {
  const fx = toFinite(fromPoint.x, 0);
  const fy = toFinite(fromPoint.y, 0);

  let bestSide: Side = "left";
  let bestPoint = getPortPointOnRect(rect, "left");
  let bestDist = Number.POSITIVE_INFINITY;

  for (const side of SIDES) {
    const pt = getPortPointOnRect(rect, side);
    const dist = Math.hypot(pt.x - fx, pt.y - fy);
    if (dist < bestDist) {
      bestDist = dist;
      bestSide = side;
      bestPoint = pt;
    }
  }

  return { side: bestSide, point: bestPoint };
}

/**
 * Pure math hit-test in canvas-local coordinates.
 * Immune to pointerCapture suppressing pointerenter/over and SVG overlay z-index issues.
 */
export function findDropTargetNode(
  pointer: Point,
  rects: NodeRect[],
  excludeId: string,
  halo = 10
): NodeRect | null {
  const px = toFinite(pointer.x, Number.NaN);
  const py = toFinite(pointer.y, Number.NaN);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;

  const pad = Math.max(0, toFinite(halo, 10));

  // Iterate reverse so visually top-most (later rendered) cards win ties
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    if (r.id === excludeId) continue;
    const b = getBounds(r);
    if (
      px >= b.left - pad &&
      px <= b.right + pad &&
      py >= b.top - pad &&
      py <= b.bottom + pad
    ) {
      return r;
    }
  }
  return null;
}

function sideNormal(side: Side): Point {
  switch (side) {
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
  }
}

/**
 * Lightweight smooth cubic Bezier curve for 60fps elastic drag-to-connect preview.
 */
export function buildPreviewBezierPath(
  start: Point,
  startSide: Side,
  end: Point,
  endSide?: Side
): string {
  const sx = toFinite(start.x, 0);
  const sy = toFinite(start.y, 0);
  const ex = toFinite(end.x, sx);
  const ey = toFinite(end.y, sy);

  const dist = Math.hypot(ex - sx, ey - sy);
  const pull = Math.min(120, Math.max(32, dist * 0.4));

  const sN = sideNormal(startSide);
  const cp1x = sx + sN.x * pull;
  const cp1y = sy + sN.y * pull;

  let cp2x: number;
  let cp2y: number;
  if (endSide) {
    const eN = sideNormal(endSide);
    cp2x = ex + eN.x * pull;
    cp2y = ey + eN.y * pull;
  } else {
    cp2x = ex - (ex - sx) * 0.2;
    cp2y = ey - (ey - sy) * 0.2;
  }

  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}

/**
 * Computes auto-scroll pixel deltas when pointer approaches edges of a scrollable canvas container.
 */
export function computeAutoScrollDelta(
  clientX: number,
  clientY: number,
  containerRect: { left: number; right: number; top: number; bottom: number },
  threshold = 48,
  maxStep = 14
): { dx: number; dy: number } {
  let dx = 0;
  let dy = 0;

  if (clientX < containerRect.left + threshold) {
    const ratio = Math.min(1, (containerRect.left + threshold - clientX) / threshold);
    dx = -Math.round(ratio * maxStep);
  } else if (clientX > containerRect.right - threshold) {
    const ratio = Math.min(1, (clientX - (containerRect.right - threshold)) / threshold);
    dx = Math.round(ratio * maxStep);
  }

  if (clientY < containerRect.top + threshold) {
    const ratio = Math.min(1, (containerRect.top + threshold - clientY) / threshold);
    dy = -Math.round(ratio * maxStep);
  } else if (clientY > containerRect.bottom - threshold) {
    const ratio = Math.min(1, (clientY - (containerRect.bottom - threshold)) / threshold);
    dy = Math.round(ratio * maxStep);
  }

  return { dx, dy };
}

/**
 * Estimates dominant exit/entry sides for grouping parallel port spreading per card side.
 */
export function estimateDominantSides(
  src: NodeRect,
  tgt: NodeRect
): { sourceSide: Side; targetSide: Side } {
  const sB = getBounds(src);
  const tB = getBounds(tgt);
  const dx = tB.left + tB.width / 2 - (sB.left + sB.width / 2);
  const dy = tB.top + tB.height / 2 - (sB.top + sB.height / 2);

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceSide: "right", targetSide: "left" }
      : { sourceSide: "left", targetSide: "right" };
  }
  return dy >= 0
    ? { sourceSide: "bottom", targetSide: "top" }
    : { sourceSide: "top", targetSide: "bottom" };
}
