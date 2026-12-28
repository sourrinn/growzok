export interface Point {
  x: number;
  y: number;
}

export interface NodeRect {
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export type Side = "top" | "right" | "bottom" | "left";

export interface RouteResult {
  d: string;
  points: Point[];
  midPoint: Point;
  sourceSide: Side;
  targetSide: Side;
  usedFallback: boolean;
}

export interface RouteOptions {
  clearance?: number;
  gridSize?: number;
  stubLength?: number;
  cornerRadius?: number;
  sourceOffsetRatio?: number; // 0.25 - 0.75 spread for multiple links on one edge
  targetOffsetRatio?: number;
  maxIterations?: number;
}

interface NormalizedRect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

const DEFAULT_WIDTH = 260;
const DEFAULT_HEIGHT = 150;
const SIDES: Side[] = ["top", "right", "bottom", "left"];

function toFinite(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function normalizeRect(node: NodeRect): NormalizedRect {
  const x = toFinite(node.x, 16);
  const y = toFinite(node.y, 16);
  const width = Math.max(40, toFinite(node.width, DEFAULT_WIDTH));
  const height = Math.max(32, toFinite(node.height, DEFAULT_HEIGHT));
  return {
    id: node.id,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    width,
    height,
    cx: x + width / 2,
    cy: y + height / 2,
  };
}

function getPortPoint(rect: NormalizedRect, side: Side, ratio = 0.5): Point {
  const clamped = Math.min(0.8, Math.max(0.2, ratio));
  switch (side) {
    case "top":
      return { x: rect.left + rect.width * clamped, y: rect.top };
    case "bottom":
      return { x: rect.left + rect.width * clamped, y: rect.bottom };
    case "left":
      return { x: rect.left, y: rect.top + rect.height * clamped };
    case "right":
      return { x: rect.right, y: rect.top + rect.height * clamped };
  }
}

function getSideNormal(side: Side): Point {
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

function isPointInsideRect(p: Point, r: { left: number; top: number; right: number; bottom: number }): boolean {
  return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
}

function inflate(r: NormalizedRect, pad: number) {
  return {
    left: r.left - pad,
    top: r.top - pad,
    right: r.right + pad,
    bottom: r.bottom + pad,
  };
}

function selectBestPorts(
  src: NormalizedRect,
  tgt: NormalizedRect,
  obstacles: Array<{ left: number; top: number; right: number; bottom: number }>,
  stubLen: number,
  srcRatio: number,
  tgtRatio: number
): { sourceSide: Side; targetSide: Side; sPort: Point; tPort: Point; sStub: Point; tStub: Point } {
  const dx = tgt.cx - src.cx;
  const dy = tgt.cy - src.cy;

  let bestScore = Number.POSITIVE_INFINITY;
  let best = {
    sourceSide: "right" as Side,
    targetSide: "left" as Side,
    sPort: getPortPoint(src, "right", srcRatio),
    tPort: getPortPoint(tgt, "left", tgtRatio),
    sStub: { x: src.right + stubLen, y: src.cy },
    tStub: { x: tgt.left - stubLen, y: tgt.cy },
  };

  for (const sSide of SIDES) {
    const sPort = getPortPoint(src, sSide, srcRatio);
    const sNorm = getSideNormal(sSide);
    const sStub = {
      x: Math.max(4, sPort.x + sNorm.x * stubLen),
      y: Math.max(4, sPort.y + sNorm.y * stubLen),
    };

    const sAlignPenalty =
      (sSide === "right" && dx < -10) ||
      (sSide === "left" && dx > 10) ||
      (sSide === "bottom" && dy < -10) ||
      (sSide === "top" && dy > 10)
        ? 140
        : 0;

    const sBlockedPenalty =
      obstacles.some((o) => isPointInsideRect(sStub, o)) || isPointInsideRect(sStub, tgt)
        ? 500
        : 0;

    for (const tSide of SIDES) {
      const tPort = getPortPoint(tgt, tSide, tgtRatio);
      const tNorm = getSideNormal(tSide);
      const tStub = {
        x: Math.max(4, tPort.x + tNorm.x * stubLen),
        y: Math.max(4, tPort.y + tNorm.y * stubLen),
      };

      const tAlignPenalty =
        (tSide === "left" && dx < -10) ||
        (tSide === "right" && dx > 10) ||
        (tSide === "top" && dy < -10) ||
        (tSide === "bottom" && dy > 10)
          ? 140
          : 0;

      const tBlockedPenalty =
        obstacles.some((o) => isPointInsideRect(tStub, o)) || isPointInsideRect(tStub, src)
          ? 500
          : 0;

      const dist = Math.abs(sStub.x - tStub.x) + Math.abs(sStub.y - tStub.y);
      const score = dist + sAlignPenalty + tAlignPenalty + sBlockedPenalty + tBlockedPenalty;

      if (score < bestScore) {
        bestScore = score;
        best = { sourceSide: sSide, targetSide: tSide, sPort, tPort, sStub, tStub };
      }
    }
  }

  return best;
}

class MinHeap<T extends { f: number }> {
  private items: T[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: T) {
    this.items.push(item);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): T | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(idx: number) {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.items[idx].f >= this.items[parent].f) break;
      [this.items[idx], this.items[parent]] = [this.items[parent], this.items[idx]];
      idx = parent;
    }
  }

  private sinkDown(idx: number) {
    const len = this.items.length;
    while (true) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < len && this.items[left].f < this.items[smallest].f) smallest = left;
      if (right < len && this.items[right].f < this.items[smallest].f) smallest = right;
      if (smallest === idx) break;
      [this.items[idx], this.items[smallest]] = [this.items[smallest], this.items[idx]];
      idx = smallest;
    }
  }
}

export function simplifyOrthogonalPoints(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const deduped: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = points[i];
    if (Math.abs(curr.x - prev.x) > 0.5 || Math.abs(curr.y - prev.y) > 0.5) {
      deduped.push(curr);
    }
  }
  if (deduped.length <= 2) return deduped;

  const out: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = out[out.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const collinearX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const collinearY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!collinearX && !collinearY) {
      out.push(b);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}

function buildRoundedSvgPath(points: Point[], radius = 14): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}, ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }

  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function getArcMidPoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    segLengths.push(len);
    total += len;
  }

  if (total === 0) return points[0];
  const half = total / 2;
  let acc = 0;

  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (acc + len >= half) {
      const t = len === 0 ? 0 : (half - acc) / len;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    acc += len;
  }
  return points[points.length - 1];
}

function segmentIntersectsRect(
  a: Point,
  b: Point,
  r: { left: number; top: number; right: number; bottom: number }
): boolean {
  // Liang-Barsky clipping for axis-aligned and diagonal segments
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);

  if (maxX <= r.left || minX >= r.right || maxY <= r.top || minY >= r.bottom) {
    return false;
  }

  // Orthogonal fast-path
  if (Math.abs(a.x - b.x) < 0.5) {
    return a.x > r.left && a.x < r.right && maxY > r.top && minY < r.bottom;
  }
  if (Math.abs(a.y - b.y) < 0.5) {
    return a.y > r.top && a.y < r.bottom && maxX > r.left && minX < r.right;
  }

  return true;
}

/**
 * Pure collision check used by tests and diagnostics to assert zero overlap with obstacles.
 */
export function doesPolylineIntersectObstacles(
  points: Point[],
  obstacles: NodeRect[],
  excludeIds: string[] = []
): boolean {
  const excluded = new Set(excludeIds);
  const rects = obstacles.filter((o) => !excluded.has(o.id)).map(normalizeRect);
  for (let i = 1; i < points.length; i++) {
    for (const r of rects) {
      if (segmentIntersectsRect(points[i - 1], points[i], r)) {
        return true;
      }
    }
  }
  return false;
}

function buildPerimeterFallback(
  sPort: Point,
  tPort: Point,
  sStub: Point,
  tStub: Point,
  inflatedObstacles: Array<{ left: number; top: number; right: number; bottom: number }>,
  clearance: number
): Point[] {
  let minLeft = Math.min(sStub.x, tStub.x);
  let maxRight = Math.max(sStub.x, tStub.x);
  let minTop = Math.min(sStub.y, tStub.y);
  let maxBottom = Math.max(sStub.y, tStub.y);

  for (const o of inflatedObstacles) {
    minLeft = Math.min(minLeft, o.left);
    maxRight = Math.max(maxRight, o.right);
    minTop = Math.min(minTop, o.top);
    maxBottom = Math.max(maxBottom, o.bottom);
  }

  const topLane = Math.max(8, minTop - clearance);
  const bottomLane = maxBottom + clearance;
  const leftLane = Math.max(8, minLeft - clearance);
  const rightLane = maxRight + clearance;

  const candidates: Point[][] = [
    [sPort, sStub, { x: sStub.x, y: topLane }, { x: tStub.x, y: topLane }, tStub, tPort],
    [sPort, sStub, { x: sStub.x, y: bottomLane }, { x: tStub.x, y: bottomLane }, tStub, tPort],
    [sPort, sStub, { x: leftLane, y: sStub.y }, { x: leftLane, y: tStub.y }, tStub, tPort],
    [sPort, sStub, { x: rightLane, y: sStub.y }, { x: rightLane, y: tStub.y }, tStub, tPort],
  ];

  // Choose candidate with fewest obstacle hits and shortest length
  let bestPath = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    let hits = 0;
    let length = 0;
    for (let i = 1; i < cand.length; i++) {
      length += Math.hypot(cand[i].x - cand[i - 1].x, cand[i].y - cand[i - 1].y);
      for (const o of inflatedObstacles) {
        if (segmentIntersectsRect(cand[i - 1], cand[i], o)) hits++;
      }
    }
    const score = hits * 10000 + length;
    if (score < bestScore) {
      bestScore = score;
      bestPath = cand;
    }
  }

  return simplifyOrthogonalPoints(bestPath);
}

/**
 * Computes a collision-free orthogonal route with rounded corners between two nodes.
 * Uses padded A* on a bounded coarse grid with deterministic perimeter fallback.
 */
export function calculateCollisionFreeRoute(
  source: NodeRect,
  target: NodeRect,
  obstacles: NodeRect[],
  options: RouteOptions = {}
): RouteResult {
  const src = normalizeRect(source);
  const tgt = normalizeRect(target);

  const clearance = Math.max(8, toFinite(options.clearance, 18));
  const stubLen = Math.max(10, toFinite(options.stubLength, 18));
  const cornerRadius = Math.max(4, toFinite(options.cornerRadius, 14));
  const srcRatio = toFinite(options.sourceOffsetRatio, 0.5);
  const tgtRatio = toFinite(options.targetOffsetRatio, 0.5);
  const maxIterations = Math.max(500, toFinite(options.maxIterations, 3500));

  const hardObstacles = obstacles
    .filter((o) => o.id !== src.id && o.id !== tgt.id)
    .map(normalizeRect);
  const inflated = hardObstacles.map((o) => inflate(o, clearance));

  const { sourceSide, targetSide, sPort, tPort, sStub, tStub } = selectBestPorts(
    src,
    tgt,
    inflated,
    stubLen,
    srcRatio,
    tgtRatio
  );

  // Degenerate overlap check
  if (Math.hypot(src.cx - tgt.cx, src.cy - tgt.cy) < 2) {
    const pts = [sPort, tPort];
    return {
      d: buildRoundedSvgPath(pts, cornerRadius),
      points: pts,
      midPoint: sPort,
      sourceSide,
      targetSide,
      usedFallback: true,
    };
  }

  // Fast-path: check direct clean L-route or Z-route with zero obstacle intersection
  const midX = (sStub.x + tStub.x) / 2;
  const midY = (sStub.y + tStub.y) / 2;
  const directCandidates: Point[][] = [
    [sPort, sStub, { x: midX, y: sStub.y }, { x: midX, y: tStub.y }, tStub, tPort],
    [sPort, sStub, { x: sStub.x, y: midY }, { x: tStub.x, y: midY }, tStub, tPort],
    [sPort, sStub, { x: tStub.x, y: sStub.y }, tStub, tPort],
    [sPort, sStub, { x: sStub.x, y: tStub.y }, tStub, tPort],
  ];

  const allBlockedRects = [
    ...inflated,
    inflate(src, 4),
    inflate(tgt, 4),
  ];

  for (const cand of directCandidates) {
    const simp = simplifyOrthogonalPoints(cand);
    let blocked = false;
    // Check inner segments (skip tiny port->stub segments touching src/tgt intentionally)
    for (let i = 1; i < simp.length; i++) {
      for (const o of inflated) {
        if (segmentIntersectsRect(simp[i - 1], simp[i], o)) {
          blocked = true;
          break;
        }
      }
      if (blocked) break;
      // Also avoid cutting across the body of source or target cards
      if (i > 1 && i < simp.length - 1) {
        if (
          segmentIntersectsRect(simp[i - 1], simp[i], src) ||
          segmentIntersectsRect(simp[i - 1], simp[i], tgt)
        ) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked) {
      return {
        d: buildRoundedSvgPath(simp, cornerRadius),
        points: simp,
        midPoint: getArcMidPoint(simp),
        sourceSide,
        targetSide,
        usedFallback: false,
      };
    }
  }

  // Build bounded A* search grid
  let minX = Math.min(src.left, tgt.left, sStub.x, tStub.x);
  let maxX = Math.max(src.right, tgt.right, sStub.x, tStub.x);
  let minY = Math.min(src.top, tgt.top, sStub.y, tStub.y);
  let maxY = Math.max(src.bottom, tgt.bottom, sStub.y, tStub.y);
  for (const o of inflated) {
    minX = Math.min(minX, o.left);
    maxX = Math.max(maxX, o.right);
    minY = Math.min(minY, o.top);
    maxY = Math.max(maxY, o.bottom);
  }

  const margin = 120;
  const originX = Math.max(0, Math.floor(minX - margin));
  const originY = Math.max(0, Math.floor(minY - margin));
  const spanX = Math.max(200, maxX + margin - originX);
  const spanY = Math.max(200, maxY + margin - originY);

  let gridSize = Math.max(16, toFinite(options.gridSize, 24));
  // Coarsen grid automatically if canvas span is very large to keep search fast
  while (Math.ceil(spanX / gridSize) * Math.ceil(spanY / gridSize) > 9000 && gridSize < 64) {
    gridSize += 8;
  }

  const cols = Math.ceil(spanX / gridSize) + 1;
  const rows = Math.ceil(spanY / gridSize) + 1;

  const toCol = (x: number) => Math.max(0, Math.min(cols - 1, Math.round((x - originX) / gridSize)));
  const toRow = (y: number) => Math.max(0, Math.min(rows - 1, Math.round((y - originY) / gridSize)));
  const toX = (c: number) => originX + c * gridSize;
  const toY = (r: number) => originY + r * gridSize;

  const startCol = toCol(sStub.x);
  const startRow = toRow(sStub.y);
  const endCol = toCol(tStub.x);
  const endRow = toRow(tStub.y);

  // Direction index: 0=up, 1=right, 2=down, 3=left, 4=none
  const dirs = [
    { dc: 0, dr: -1 },
    { dc: 1, dr: 0 },
    { dc: 0, dr: 1 },
    { dc: -1, dr: 0 },
  ];

  const isCellBlocked = (c: number, r: number): boolean => {
    if ((c === startCol && r === startRow) || (c === endCol && r === endRow)) return false;
    const p = { x: toX(c), y: toY(r) };
    for (const o of allBlockedRects) {
      if (isPointInsideRect(p, o)) return true;
    }
    return false;
  };

  // Precompute blocked grid bytes
  const blockedGrid = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isCellBlocked(c, r)) blockedGrid[r * cols + c] = 1;
    }
  }

  // State key encodes cell + incoming direction so turn penalty is exact
  const stateCount = cols * rows * 5;
  const gScore = new Float32Array(stateCount);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(stateCount);
  parent.fill(-1);
  const closed = new Uint8Array(stateCount);

  const encode = (c: number, r: number, d: number) => (r * cols + c) * 5 + d;
  const h = (c: number, r: number) => (Math.abs(c - endCol) + Math.abs(r - endRow)) * 10;

  const heap = new MinHeap<{ key: number; c: number; r: number; d: number; g: number; f: number }>();
  const startKey = encode(startCol, startRow, 4);
  gScore[startKey] = 0;
  heap.push({ key: startKey, c: startCol, r: startRow, d: 4, g: 0, f: h(startCol, startRow) });

  let goalKey = -1;
  let iterations = 0;

  while (heap.size > 0 && iterations < maxIterations) {
    iterations++;
    const curr = heap.pop()!;
    if (closed[curr.key]) continue;
    closed[curr.key] = 1;

    if (curr.c === endCol && curr.r === endRow) {
      goalKey = curr.key;
      break;
    }

    for (let nd = 0; nd < 4; nd++) {
      const nc = curr.c + dirs[nd].dc;
      const nr = curr.r + dirs[nd].dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      if (blockedGrid[nr * cols + nc]) continue;

      const nKey = encode(nc, nr, nd);
      if (closed[nKey]) continue;

      const turnCost = curr.d === 4 || curr.d === nd ? 0 : 14;
      const tentativeG = curr.g + 10 + turnCost;
      if (tentativeG < gScore[nKey]) {
        gScore[nKey] = tentativeG;
        parent[nKey] = curr.key;
        heap.push({ key: nKey, c: nc, r: nr, d: nd, g: tentativeG, f: tentativeG + h(nc, nr) });
      }
    }
  }

  let routePoints: Point[];
  let usedFallback = false;

  if (goalKey !== -1) {
    const rawGridPoints: Point[] = [];
    let k = goalKey;
    while (k !== -1) {
      const cellIdx = Math.floor(k / 5);
      const r = Math.floor(cellIdx / cols);
      const c = cellIdx % cols;
      rawGridPoints.push({ x: toX(c), y: toY(r) });
      k = parent[k];
    }
    rawGridPoints.reverse();

    // Stitch cleanly from exact sPort -> sStub -> grid -> tStub -> tPort using orthogonal elbows
    const stitched: Point[] = [sPort, sStub];
    if (rawGridPoints.length > 0) {
      const first = rawGridPoints[0];
      if (Math.abs(first.x - sStub.x) > 0.5 && Math.abs(first.y - sStub.y) > 0.5) {
        stitched.push({ x: first.x, y: sStub.y });
      }
      stitched.push(...rawGridPoints);
      const last = rawGridPoints[rawGridPoints.length - 1];
      if (Math.abs(last.x - tStub.x) > 0.5 && Math.abs(last.y - tStub.y) > 0.5) {
        stitched.push({ x: last.x, y: tStub.y });
      }
    }
    stitched.push(tStub, tPort);
    routePoints = simplifyOrthogonalPoints(stitched);
  } else {
    usedFallback = true;
    routePoints = buildPerimeterFallback(sPort, tPort, sStub, tStub, inflated, clearance);
  }

  return {
    d: buildRoundedSvgPath(routePoints, cornerRadius),
    points: routePoints,
    midPoint: getArcMidPoint(routePoints),
    sourceSide,
    targetSide,
    usedFallback,
  };
}

/**
 * Backward-compatible helper returning only the SVG path string.
 */
export function calculateCollisionFreePath(
  source: { x: number; y: number; width?: number; height?: number },
  target: { x: number; y: number; width?: number; height?: number },
  obstacles: Array<{ id: string; x: number; y: number; width?: number; height?: number }>,
  sourceId: string,
  targetId: string
): string {
  return calculateCollisionFreeRoute(
    { id: sourceId, ...source },
    { id: targetId, ...target },
    obstacles
  ).d;
}
