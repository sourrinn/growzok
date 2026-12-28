"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasConnector, CanvasNode } from "@/types/note";
import {
  calculateCollisionFreeRoute,
  type NodeRect,
  type RouteResult,
  type Side,
} from "@/lib/connectorRouting";
import {
  buildPreviewBezierPath,
  computeAutoScrollDelta,
  estimateDominantSides,
  findDropTargetNode,
  getNearestPortOnRect,
  getPortPointOnRect,
} from "@/lib/canvasHitTest";
import { NOTES_LIMITS, normalizePosition } from "@/lib/notesValidation";
import { getElementCategoryConfig } from "@/lib/nodeRegistry";
import NoteElementCard, { type LinkedChip } from "./NoteElementCard";

interface NotesCanvasStageProps {
  nodes: CanvasNode[];
  connectors: CanvasConnector[];
  connectingFromId: string | null;
  highlightedNodeId: string | null;
  snapToGrid: boolean;
  onStartConnect: (nodeId: string) => void;
  onCancelConnect: () => void;
  onCompleteConnect: (toNodeId: string) => void;
  onConnectPair: (fromNodeId: string, toNodeId: string) => void;
  onDisconnect: (connectorId: string) => void;
  onJumpToNode: (nodeId: string) => void;
  onToggleComplete: (nodeId: string, nextVal: boolean) => void;
  onSaveEdit: (
    nodeId: string,
    patch: { title: string; content: string; mediaUrl: string }
  ) => Promise<boolean>;
  onDeleteNode: (nodeId: string) => void;
  onDragPositionLocal: (nodeId: string, position: { x: number; y: number }) => void;
  onCommitPosition: (nodeId: string, position: { x: number; y: number }) => void;
}

const CARD_WIDTH = 260;
const DEFAULT_CARD_HEIGHT = 150;
const GRID_STEP = 16;
const DRAG_THRESHOLD_PX = 6;
const SIDES: Side[] = ["top", "right", "bottom", "left"];

function getNodeLabel(node: CanvasNode): string {
  return (node.title || node.content || getElementCategoryConfig(node.category).label).slice(0, 28);
}

const PORT_POSITION_STYLE: Record<Side, React.CSSProperties> = {
  top: { left: "50%", top: "0px", transform: "translate(-50%, -50%)" },
  bottom: { left: "50%", bottom: "0px", transform: "translate(-50%, 50%)" },
  left: { left: "0px", top: "50%", transform: "translate(-50%, -50%)" },
  right: { right: "0px", top: "50%", transform: "translate(50%, -50%)" },
};

export default function NotesCanvasStage({
  nodes,
  connectors,
  connectingFromId,
  highlightedNodeId,
  snapToGrid,
  onStartConnect,
  onCancelConnect,
  onCompleteConnect,
  onConnectPair,
  onDisconnect,
  onJumpToNode,
  onToggleComplete,
  onSaveEdit,
  onDeleteNode,
  onDragPositionLocal,
  onCommitPosition,
}: NotesCanvasStageProps) {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const innerCanvasRef = useRef<HTMLDivElement | null>(null);
  const cardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const observerRef = useRef<ResizeObserver | null>(null);

  // Refs for locked 60fps drag-to-connect preview (zero React re-renders per pointermove!)
  const previewPathRef = useRef<SVGPathElement | null>(null);
  const previewStartDotRef = useRef<SVGCircleElement | null>(null);
  const previewEndDotRef = useRef<SVGCircleElement | null>(null);

  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoveredConnectorId, setHoveredConnectorId] = useState<string | null>(null);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);

  // Minimal React state for drag-to-connect visual rings (only updates on snap target change!)
  const [linkDragVisual, setLinkDragVisual] = useState<{
    sourceId: string;
    sourceSide: Side;
    targetId: string | null;
    targetStatus: "none" | "valid" | "already-linked";
  } | null>(null);

  const dragStateRef = useRef<{
    nodeId: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    latestClientX: number;
    latestClientY: number;
    latestX: number;
    latestY: number;
    rafId: number | null;
    autoScrollRafId: number | null;
  } | null>(null);

  const connectDragRef = useRef<{
    sourceId: string;
    sourceSide: Side;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    latestClientX: number;
    latestClientY: number;
    isDragging: boolean;
    snappedTargetId: string | null;
    snappedStatus: "none" | "valid" | "already-linked";
    autoScrollRafId: number | null;
  } | null>(null);

  // Keep fresh refs for event listeners without tearing down effects
  const nodeRectsRef = useRef<NodeRect[]>([]);
  const connectorsRef = useRef<CanvasConnector[]>(connectors);
  connectorsRef.current = connectors;

  const isPairAlreadyLinked = useCallback((idA: string, idB: string): boolean => {
    return connectorsRef.current.some(
      (c) =>
        (c.fromNodeId === idA && c.toNodeId === idB) ||
        (c.fromNodeId === idB && c.toNodeId === idA)
    );
  }, []);

  // Measure actual rendered card dimensions via ResizeObserver
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      const updates: Record<string, { w: number; h: number }> = {};
      for (const entry of entries) {
        const el = entry.target as HTMLDivElement;
        const id = el.dataset.nodeId;
        if (!id) continue;
        const rect = el.getBoundingClientRect();
        updates[id] = { w: Math.round(rect.width), h: Math.round(rect.height) };
      }
      if (Object.keys(updates).length === 0) return;
      setSizes((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, sz] of Object.entries(updates)) {
          const old = prev[id];
          if (!old || Math.abs(old.w - sz.w) > 1 || Math.abs(old.h - sz.h) > 1) {
            next[id] = sz;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    observerRef.current = obs;
    cardElsRef.current.forEach((el) => obs.observe(el));
    return () => {
      obs.disconnect();
      observerRef.current = null;
    };
  }, []);

  // Prune stale deleted node entries from sizes state
  useEffect(() => {
    const aliveIds = new Set(nodes.map((n) => n.id));
    setSizes((prev) => {
      let changed = false;
      const next: Record<string, { w: number; h: number }> = {};
      for (const [id, sz] of Object.entries(prev)) {
        if (aliveIds.has(id)) next[id] = sz;
        else changed = true;
      }
      return changed ? next : prev;
    });
    // Also clear selected connector if deleted
    if (selectedConnectorId && !connectors.some((c) => c.id === selectedConnectorId)) {
      setSelectedConnectorId(null);
    }
  }, [nodes, connectors, selectedConnectorId]);

  const setCardRef = useCallback(
    (nodeId: string) => (el: HTMLDivElement | null) => {
      const prevEl = cardElsRef.current.get(nodeId);
      if (prevEl && prevEl !== el && observerRef.current) {
        observerRef.current.unobserve(prevEl);
      }
      if (el) {
        cardElsRef.current.set(nodeId, el);
        observerRef.current?.observe(el);
      } else {
        cardElsRef.current.delete(nodeId);
      }
    },
    []
  );

  // Normalized positioned rects for layout, bounds, hit-testing, and A* routing
  const nodeRects = useMemo<NodeRect[]>(() => {
    return nodes.map((n, idx) => {
      const pos = normalizePosition(n.position, idx);
      const measured = sizes[n.id];
      return {
        id: n.id,
        x: pos.x,
        y: pos.y,
        width: measured?.w || n.width || CARD_WIDTH,
        height: measured?.h || n.height || DEFAULT_CARD_HEIGHT,
      };
    });
  }, [nodes, sizes]);

  nodeRectsRef.current = nodeRects;

  const rectById = useMemo(() => {
    const map = new Map<string, NodeRect>();
    for (const r of nodeRects) map.set(r.id, r);
    return map;
  }, [nodeRects]);

  const nodeById = useMemo(() => {
    const map = new Map<string, CanvasNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  // Compute collision-free orthogonal routes with accurate per-(nodeId, side) port spreading
  const routedConnectors = useMemo<
    Array<{ connector: CanvasConnector; route: RouteResult; fromLabel: string; toLabel: string }>
  >(() => {
    const valid = connectors
      .map((c) => {
        const src = rectById.get(c.fromNodeId);
        const tgt = rectById.get(c.toNodeId);
        const fromNode = nodeById.get(c.fromNodeId);
        const toNode = nodeById.get(c.toNodeId);
        if (!src || !tgt || !fromNode || !toNode) return null;
        const { sourceSide, targetSide } = estimateDominantSides(src, tgt);
        return { c, src, tgt, fromNode, toNode, sourceSide, targetSide };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);

    const sideCounts = new Map<string, number>();
    for (const item of valid) {
      const sk = `${item.c.fromNodeId}:${item.sourceSide}`;
      const tk = `${item.c.toNodeId}:${item.targetSide}`;
      sideCounts.set(sk, (sideCounts.get(sk) || 0) + 1);
      sideCounts.set(tk, (sideCounts.get(tk) || 0) + 1);
    }

    const sideIdx = new Map<string, number>();
    const spreadRatio = (nodeId: string, side: Side): number => {
      const key = `${nodeId}:${side}`;
      const total = sideCounts.get(key) || 1;
      const idx = sideIdx.get(key) || 0;
      sideIdx.set(key, idx + 1);
      if (total <= 1) return 0.5;
      return 0.28 + (0.44 * idx) / Math.max(1, total - 1);
    };

    return valid.map(({ c, src, tgt, fromNode, toNode, sourceSide, targetSide }) => ({
      connector: c,
      route: calculateCollisionFreeRoute(src, tgt, nodeRects, {
        clearance: 18,
        stubLength: 18,
        cornerRadius: 14,
        sourceOffsetRatio: spreadRatio(c.fromNodeId, sourceSide),
        targetOffsetRatio: spreadRatio(c.toNodeId, targetSide),
      }),
      fromLabel: getNodeLabel(fromNode),
      toLabel: getNodeLabel(toNode),
    }));
  }, [connectors, nodeRects, rectById, nodeById]);

  // Dynamic unclipped canvas bounds covering both cards and routed paths
  const canvasSize = useMemo(() => {
    let maxW = 900;
    let maxH = 520;
    for (const r of nodeRects) {
      maxW = Math.max(maxW, r.x + (r.width || CARD_WIDTH) + 120);
      maxH = Math.max(maxH, r.y + (r.height || DEFAULT_CARD_HEIGHT) + 120);
    }
    for (const rc of routedConnectors) {
      for (const p of rc.route.points) {
        maxW = Math.max(maxW, p.x + 80);
        maxH = Math.max(maxH, p.y + 80);
      }
    }
    return { width: Math.ceil(maxW), height: Math.ceil(maxH) };
  }, [nodeRects, routedConnectors]);

  // ---- Direct SVG ref updates for 60fps Drag-to-Connect preview ----
  const hidePreviewSvg = useCallback(() => {
    previewPathRef.current?.setAttribute("d", "");
    previewPathRef.current?.setAttribute("opacity", "0");
    previewStartDotRef.current?.setAttribute("opacity", "0");
    previewEndDotRef.current?.setAttribute("opacity", "0");
  }, []);

  const updatePreviewFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const cd = connectDragRef.current;
      const innerEl = innerCanvasRef.current;
      if (!cd || !innerEl) return;

      const srcRect = nodeRectsRef.current.find((r) => r.id === cd.sourceId);
      if (!srcRect) return;

      const canvasRect = innerEl.getBoundingClientRect();
      const pointerX = Math.max(0, clientX - canvasRect.left);
      const pointerY = Math.max(0, clientY - canvasRect.top);

      const startPt = getPortPointOnRect(srcRect, cd.sourceSide);
      const targetRect = findDropTargetNode(
        { x: pointerX, y: pointerY },
        nodeRectsRef.current,
        cd.sourceId,
        12
      );

      let endPt = { x: pointerX, y: pointerY };
      let endSide: Side | undefined;
      let nextTargetId: string | null = null;
      let nextStatus: "none" | "valid" | "already-linked" = "none";

      if (targetRect) {
        const snap = getNearestPortOnRect(targetRect, startPt);
        endPt = snap.point;
        endSide = snap.side;
        nextTargetId = targetRect.id;
        nextStatus = isPairAlreadyLinked(cd.sourceId, targetRect.id)
          ? "already-linked"
          : "valid";
      }

      const d = buildPreviewBezierPath(startPt, cd.sourceSide, endPt, endSide);
      const pathEl = previewPathRef.current;
      if (pathEl) {
        pathEl.setAttribute("d", d);
        pathEl.setAttribute("opacity", "1");
        pathEl.setAttribute("stroke-dasharray", nextStatus === "valid" ? "none" : "6 5");
        pathEl.setAttribute(
          "stroke",
          nextStatus === "already-linked" ? "#d97706" : "#406852"
        );
      }

      if (previewStartDotRef.current) {
        previewStartDotRef.current.setAttribute("cx", String(startPt.x));
        previewStartDotRef.current.setAttribute("cy", String(startPt.y));
        previewStartDotRef.current.setAttribute("opacity", "1");
      }
      if (previewEndDotRef.current) {
        previewEndDotRef.current.setAttribute("cx", String(endPt.x));
        previewEndDotRef.current.setAttribute("cy", String(endPt.y));
        previewEndDotRef.current.setAttribute("opacity", "1");
        previewEndDotRef.current.setAttribute(
          "fill",
          nextStatus === "already-linked" ? "#d97706" : "#406852"
        );
      }

      if (cd.snappedTargetId !== nextTargetId || cd.snappedStatus !== nextStatus) {
        cd.snappedTargetId = nextTargetId;
        cd.snappedStatus = nextStatus;
        setLinkDragVisual({
          sourceId: cd.sourceId,
          sourceSide: cd.sourceSide,
          targetId: nextTargetId,
          targetStatus: nextStatus,
        });
      }
    },
    [isPairAlreadyLinked]
  );

  const cancelConnectDrag = useCallback(() => {
    const cd = connectDragRef.current;
    if (cd?.autoScrollRafId != null) cancelAnimationFrame(cd.autoScrollRafId);
    connectDragRef.current = null;
    hidePreviewSvg();
    setLinkDragVisual(null);
  }, [hidePreviewSvg]);

  // Cancel active link drag if source node disappears (deleted or session switched)
  useEffect(() => {
    const cd = connectDragRef.current;
    if (!cd) return;
    if (!nodes.some((n) => n.id === cd.sourceId)) {
      cancelConnectDrag();
    }
  }, [nodes, cancelConnectDrag]);

  // Cleanup any pending rAF loops on unmount
  useEffect(() => {
    return () => {
      if (dragStateRef.current?.rafId != null) cancelAnimationFrame(dragStateRef.current.rafId);
      if (dragStateRef.current?.autoScrollRafId != null)
        cancelAnimationFrame(dragStateRef.current.autoScrollRafId);
      if (connectDragRef.current?.autoScrollRafId != null)
        cancelAnimationFrame(connectDragRef.current.autoScrollRafId);
    };
  }, []);

  // Global Escape clears selected connector on touch canvas
  useEffect(() => {
    if (!selectedConnectorId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedConnectorId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedConnectorId]);

  // ---- Start Drag-to-Connect from any edge port handle ----
  const handlePortPointerDown = (nodeId: string, side: Side) => (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    setSelectedConnectorId(null);
    e.currentTarget.setPointerCapture(e.pointerId);

    const cd = {
      sourceId: nodeId,
      sourceSide: side,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      latestClientX: e.clientX,
      latestClientY: e.clientY,
      isDragging: false,
      snappedTargetId: null as string | null,
      snappedStatus: "none" as "none" | "valid" | "already-linked",
      autoScrollRafId: null as number | null,
    };
    connectDragRef.current = cd;

    const tickAutoScroll = () => {
      const curr = connectDragRef.current;
      const wrap = scrollWrapRef.current;
      if (!curr || !wrap) return;
      if (curr.isDragging) {
        const { dx, dy } = computeAutoScrollDelta(
          curr.latestClientX,
          curr.latestClientY,
          wrap.getBoundingClientRect(),
          48,
          12
        );
        if (dx !== 0 || dy !== 0) {
          wrap.scrollLeft += dx;
          wrap.scrollTop += dy;
          updatePreviewFromPointer(curr.latestClientX, curr.latestClientY);
        }
      }
      curr.autoScrollRafId = requestAnimationFrame(tickAutoScroll);
    };

    const onMove = (ev: PointerEvent) => {
      const curr = connectDragRef.current;
      if (!curr || ev.pointerId !== curr.pointerId) return;
      curr.latestClientX = ev.clientX;
      curr.latestClientY = ev.clientY;

      if (!curr.isDragging) {
        const moved = Math.hypot(ev.clientX - curr.startClientX, ev.clientY - curr.startClientY);
        if (moved < DRAG_THRESHOLD_PX) return;
        curr.isDragging = true;
        // Clear any lingering 2-click connect banner cleanly when user switches to drag-connect
        onCancelConnect();
        setLinkDragVisual({
          sourceId: curr.sourceId,
          sourceSide: curr.sourceSide,
          targetId: null,
          targetStatus: "none",
        });
        if (curr.autoScrollRafId == null) {
          curr.autoScrollRafId = requestAnimationFrame(tickAutoScroll);
        }
      }

      updatePreviewFromPointer(ev.clientX, ev.clientY);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onCancel);
    };

    const onCancel = () => {
      cleanup();
      cancelConnectDrag();
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onCancel();
    };

    const onUp = (ev: PointerEvent) => {
      const curr = connectDragRef.current;
      if (!curr || ev.pointerId !== curr.pointerId) return;
      cleanup();

      const wasDragging = curr.isDragging;
      const sourceId = curr.sourceId;
      const targetId = curr.snappedTargetId;
      const status = curr.snappedStatus;

      cancelConnectDrag();

      if (!wasDragging) {
        // Intentional click/tap on port dot (< 6px): enter accessible 2-step flow
        onStartConnect(sourceId);
        return;
      }

      if (targetId && status === "valid") {
        onConnectPair(sourceId, targetId);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onCancel);
  };

  // ---- Card Position Dragging (Grip Handle Only) with Edge Auto-Scroll ----
  const handleDragPointerDown = (node: CanvasNode, index: number) => (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    const startPos = normalizePosition(node.position, index);
    e.currentTarget.setPointerCapture(e.pointerId);

    dragStateRef.current = {
      nodeId: node.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPosX: startPos.x,
      startPosY: startPos.y,
      latestClientX: e.clientX,
      latestClientY: e.clientY,
      latestX: startPos.x,
      latestY: startPos.y,
      rafId: null,
      autoScrollRafId: null,
    };
    setDraggingId(node.id);
  };

  useEffect(() => {
    if (!draggingId) return;

    const tickCardAutoScroll = () => {
      const ds = dragStateRef.current;
      const wrap = scrollWrapRef.current;
      if (!ds || !wrap) return;
      const { dx, dy } = computeAutoScrollDelta(
        ds.latestClientX,
        ds.latestClientY,
        wrap.getBoundingClientRect(),
        48,
        12
      );
      if (dx !== 0 || dy !== 0) {
        wrap.scrollLeft += dx;
        wrap.scrollTop += dy;
      }
      ds.autoScrollRafId = requestAnimationFrame(tickCardAutoScroll);
    };

    if (dragStateRef.current && dragStateRef.current.autoScrollRafId == null) {
      dragStateRef.current.autoScrollRafId = requestAnimationFrame(tickCardAutoScroll);
    }

    const handleMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      ds.latestClientX = e.clientX;
      ds.latestClientY = e.clientY;

      let nextX = ds.startPosX + (e.clientX - ds.startClientX);
      let nextY = ds.startPosY + (e.clientY - ds.startClientY);

      if (snapToGrid) {
        nextX = Math.round(nextX / GRID_STEP) * GRID_STEP;
        nextY = Math.round(nextY / GRID_STEP) * GRID_STEP;
      }

      nextX = Math.max(NOTES_LIMITS.MIN_POS, Math.min(NOTES_LIMITS.MAX_POS, Math.round(nextX)));
      nextY = Math.max(NOTES_LIMITS.MIN_POS, Math.min(NOTES_LIMITS.MAX_POS, Math.round(nextY)));

      ds.latestX = nextX;
      ds.latestY = nextY;

      if (ds.rafId == null) {
        ds.rafId = requestAnimationFrame(() => {
          const curr = dragStateRef.current;
          if (!curr) return;
          curr.rafId = null;
          onDragPositionLocal(curr.nodeId, { x: curr.latestX, y: curr.latestY });
        });
      }
    };

    const finishDrag = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      if (ds.rafId != null) cancelAnimationFrame(ds.rafId);
      if (ds.autoScrollRafId != null) cancelAnimationFrame(ds.autoScrollRafId);

      const moved =
        Math.abs(ds.latestX - ds.startPosX) >= 2 ||
        Math.abs(ds.latestY - ds.startPosY) >= 2;

      const nodeId = ds.nodeId;
      const finalPos = { x: ds.latestX, y: ds.latestY };
      dragStateRef.current = null;
      setDraggingId(null);

      if (moved) {
        onCommitPosition(nodeId, finalPos);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
    };
  }, [draggingId, snapToGrid, onDragPositionLocal, onCommitPosition]);

  // Smooth scroll to highlighted node when jumping from a linked chip
  useEffect(() => {
    if (!highlightedNodeId) return;
    const el = cardElsRef.current.get(highlightedNodeId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
  }, [highlightedNodeId]);

  const linkedToSource = useMemo(() => {
    const set = new Set<string>();
    if (!connectingFromId) return set;
    for (const c of connectors) {
      if (c.fromNodeId === connectingFromId) set.add(c.toNodeId);
      if (c.toNodeId === connectingFromId) set.add(c.fromNodeId);
    }
    return set;
  }, [connectors, connectingFromId]);

  const getLinkedChips = (nodeId: string): LinkedChip[] => {
    const chips: LinkedChip[] = [];
    for (const c of connectors) {
      if (c.fromNodeId === nodeId) {
        const other = nodeById.get(c.toNodeId);
        if (other) chips.push({ connectorId: c.id, otherNodeId: other.id, otherLabel: getNodeLabel(other) });
      } else if (c.toNodeId === nodeId) {
        const other = nodeById.get(c.fromNodeId);
        if (other) chips.push({ connectorId: c.id, otherNodeId: other.id, otherLabel: getNodeLabel(other) });
      }
    }
    return chips;
  };

  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[340px] rounded-2xl border border-dashed border-[#e5e1d7] bg-[#fbf9f5]/50 text-center p-8 dark:border-[#27272a] dark:bg-[#121215]/50">
        <span className="text-3xl mb-2 block" aria-hidden="true">📌</span>
        <h3 className="font-bold text-sm text-[#232f26] dark:text-[#f4f4f5]">
          Empty Canvas Stage
        </h3>
        <p className="text-xs text-[#737970] dark:text-[#a1a1aa] mt-1 max-w-xs">
          Use the palette above to drop Sticky Notes, Shapes, Text Boxes, Images, or Action Starters. Drag any edge dot onto another card to link them!
        </p>
      </div>
    );
  }

  return (
    <div
      ref={scrollWrapRef}
      onClick={(e) => {
        if (e.target === e.currentTarget || e.target === innerCanvasRef.current) {
          setSelectedConnectorId(null);
        }
      }}
      className={`relative overflow-auto rounded-2xl border border-[#e5e1d7] bg-[#fbf9f5]/70 dark:border-[#27272a] dark:bg-[#0e0e11] ${
        draggingId || linkDragVisual ? "select-none" : ""
      }`}
      style={{
        backgroundImage:
          "radial-gradient(circle, rgba(115, 121, 112, 0.22) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
        maxHeight: "72vh",
      }}
    >
      <div
        ref={innerCanvasRef}
        className="relative"
        style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px` }}
      >
        {/* Collision-Free Rounded Orthogonal SVG Connectors Layer */}
        <svg
          width={canvasSize.width}
          height={canvasSize.height}
          className="absolute inset-0 z-10 pointer-events-none overflow-visible"
          aria-hidden="true"
        >
          {routedConnectors.map(({ connector, route }) => {
            const isActiveLine =
              hoveredConnectorId === connector.id || selectedConnectorId === connector.id;
            return (
              <g key={connector.id}>
                <path
                  d={route.d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isActiveLine ? 3.5 : 2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`transition-colors duration-150 ${
                    isActiveLine
                      ? "text-[#be5a38]"
                      : "text-[#406852] dark:text-[#a3b899] opacity-85"
                  }`}
                />
                {/* Invisible wider hit-area supporting mouse hover AND touch tap */}
                <path
                  d={route.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="18"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  onMouseEnter={() => setHoveredConnectorId(connector.id)}
                  onMouseLeave={() => setHoveredConnectorId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedConnectorId((curr) =>
                      curr === connector.id ? null : connector.id
                    );
                  }}
                />
              </g>
            );
          })}
        </svg>

        {/* Positioned Draggable Element Cards + 4 Outer Edge Connector Ports */}
        {nodes.map((node, idx) => {
          const rect = rectById.get(node.id) || {
            id: node.id,
            ...normalizePosition(node.position, idx),
            width: CARD_WIDTH,
          };
          const isDragging = draggingId === node.id;
          const isLinkSource = linkDragVisual?.sourceId === node.id;
          const dropState: "none" | "valid" | "already-linked" =
            linkDragVisual && linkDragVisual.targetId === node.id
              ? linkDragVisual.targetStatus
              : "none";

          return (
            <div
              key={node.id}
              className="group/node"
              style={{
                position: "absolute",
                left: `${rect.x}px`,
                top: `${rect.y}px`,
                width: `${CARD_WIDTH}px`,
                zIndex: isDragging ? 40 : isLinkSource || dropState !== "none" || highlightedNodeId === node.id ? 30 : 20,
              }}
            >
              <NoteElementCard
                cardRef={setCardRef(node.id)}
                node={node}
                linkedChips={getLinkedChips(node.id)}
                isConnectingSource={connectingFromId === node.id || isLinkSource}
                isAnyConnecting={Boolean(connectingFromId)}
                isAlreadyLinkedToSource={linkedToSource.has(node.id)}
                isHighlighted={highlightedNodeId === node.id}
                dropState={dropState}
                showDragHandle
                isDragging={isDragging}
                onDragHandlePointerDown={handleDragPointerDown(node, idx)}
                onStartConnect={() => onStartConnect(node.id)}
                onCancelConnect={onCancelConnect}
                onCompleteConnect={() => onCompleteConnect(node.id)}
                onDisconnect={onDisconnect}
                onJumpToNode={onJumpToNode}
                onToggleComplete={() => onToggleComplete(node.id, !node.isCompleted)}
                onSaveEdit={(patch) => onSaveEdit(node.id, patch)}
                onDelete={() => onDeleteNode(node.id)}
              />

              {/* 4 Edge Drag-to-Connect Port Handles (Top, Right, Bottom, Left) */}
              {SIDES.map((side) => {
                const isActiveOrigin = isLinkSource && linkDragVisual?.sourceSide === side;
                return (
                  <button
                    key={side}
                    type="button"
                    onPointerDown={handlePortPointerDown(node.id, side)}
                    style={{
                      position: "absolute",
                      ...PORT_POSITION_STYLE[side],
                      touchAction: "none",
                      zIndex: 35,
                    }}
                    title="Drag to another card to connect (or click)"
                    aria-label={`Drag from ${side} edge of ${getNodeLabel(node)} to connect`}
                    className={`flex h-9 w-9 lg:h-7 lg:w-7 cursor-crosshair items-center justify-center rounded-full focus:outline-none transition-opacity ${
                      isActiveOrigin || dropState === "valid"
                        ? "opacity-100"
                        : linkDragVisual
                        ? "opacity-0 pointer-events-none"
                        : "opacity-65 lg:opacity-0 lg:group-hover/node:opacity-100 focus:opacity-100"
                    }`}
                  >
                    <span
                      className={`block rounded-full border-2 shadow-sm transition-transform ${
                        isActiveOrigin
                          ? "h-3.5 w-3.5 scale-110 border-white bg-[#406852] dark:bg-[#a3b899]"
                          : "h-3 w-3 border-[#406852] bg-white hover:scale-125 hover:bg-[#406852] dark:border-[#a3b899] dark:bg-[#18181b] dark:hover:bg-[#a3b899]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          );
        })}

        {/* Dedicated 60fps Live Drag-to-Connect Preview Layer (ref-updated, zero React re-renders!) */}
        <svg
          width={canvasSize.width}
          height={canvasSize.height}
          className="absolute inset-0 z-50 pointer-events-none overflow-visible"
          aria-hidden="true"
        >
          <path
            ref={previewPathRef}
            d=""
            fill="none"
            stroke="#406852"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0"
          />
          <circle
            ref={previewStartDotRef}
            r="5"
            fill="#406852"
            stroke="#ffffff"
            strokeWidth="2"
            opacity="0"
          />
          <circle
            ref={previewEndDotRef}
            r="6"
            fill="#406852"
            stroke="#ffffff"
            strokeWidth="2"
            opacity="0"
          />
        </svg>

        {/* Hover / Focus / Touch-Selected Midpoint Remove Pill for Connectors */}
        {routedConnectors.map(({ connector, route, fromLabel, toLabel }) => {
          const isActiveLine =
            hoveredConnectorId === connector.id || selectedConnectorId === connector.id;
          return (
            <button
              key={`rm-${connector.id}`}
              type="button"
              onMouseEnter={() => setHoveredConnectorId(connector.id)}
              onMouseLeave={() => setHoveredConnectorId(null)}
              onFocus={() => setHoveredConnectorId(connector.id)}
              onBlur={() => setHoveredConnectorId(null)}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedConnectorId(null);
                onDisconnect(connector.id);
              }}
              aria-label={`Remove connection between ${fromLabel} and ${toLabel}`}
              title={`Disconnect ${fromLabel} ↔ ${toLabel}`}
              style={{
                position: "absolute",
                left: `${route.midPoint.x}px`,
                top: `${route.midPoint.y}px`,
                transform: "translate(-50%, -50%)",
                zIndex: isActiveLine ? 45 : 15,
              }}
              className={`flex h-7 w-7 lg:h-6 lg:w-6 items-center justify-center rounded-full border text-xs font-bold shadow-sm transition-all ${
                isActiveLine
                  ? "opacity-100 scale-100 border-[#be5a38] bg-[#be5a38] text-white"
                  : "opacity-0 pointer-events-none focus:pointer-events-auto focus:opacity-100 scale-90 border-[#e5e1d7] bg-white text-[#737970] dark:border-[#3f3f46] dark:bg-[#18181b]"
              }`}
            >
              ×
            </button>
          );
        })}
      </div>
    </div>
  );
}
