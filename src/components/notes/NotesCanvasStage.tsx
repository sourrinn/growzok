"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasConnector, CanvasNode } from "@/types/note";
import {
  calculateCollisionFreeRoute,
  type NodeRect,
  type RouteResult,
} from "@/lib/connectorRouting";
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

function getNodeLabel(node: CanvasNode): string {
  return (node.title || node.content || getElementCategoryConfig(node.category).label).slice(0, 28);
}

export default function NotesCanvasStage({
  nodes,
  connectors,
  connectingFromId,
  highlightedNodeId,
  snapToGrid,
  onStartConnect,
  onCancelConnect,
  onCompleteConnect,
  onDisconnect,
  onJumpToNode,
  onToggleComplete,
  onSaveEdit,
  onDeleteNode,
  onDragPositionLocal,
  onCommitPosition,
}: NotesCanvasStageProps) {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const cardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const observerRef = useRef<ResizeObserver | null>(null);

  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoveredConnectorId, setHoveredConnectorId] = useState<string | null>(null);

  const dragStateRef = useRef<{
    nodeId: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    latestX: number;
    latestY: number;
    rafId: number | null;
  } | null>(null);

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

  // Cancel any pending rAF on unmount
  useEffect(() => {
    return () => {
      if (dragStateRef.current?.rafId != null) {
        cancelAnimationFrame(dragStateRef.current.rafId);
      }
    };
  }, []);

  // Normalized positioned rects for layout, bounds, and A* routing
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

  // Compute collision-free orthogonal routes with spread offsets for nodes with multiple links
  const routedConnectors = useMemo<
    Array<{ connector: CanvasConnector; route: RouteResult; fromLabel: string; toLabel: string }>
  >(() => {
    const nodeLinkCounts = new Map<string, number>();
    for (const c of connectors) {
      if (!rectById.has(c.fromNodeId) || !rectById.has(c.toNodeId)) continue;
      nodeLinkCounts.set(c.fromNodeId, (nodeLinkCounts.get(c.fromNodeId) || 0) + 1);
      nodeLinkCounts.set(c.toNodeId, (nodeLinkCounts.get(c.toNodeId) || 0) + 1);
    }

    const nodeLinkIdx = new Map<string, number>();
    const spreadRatio = (nodeId: string): number => {
      const total = nodeLinkCounts.get(nodeId) || 1;
      const idx = nodeLinkIdx.get(nodeId) || 0;
      nodeLinkIdx.set(nodeId, idx + 1);
      if (total <= 1) return 0.5;
      return 0.28 + (0.44 * idx) / Math.max(1, total - 1);
    };

    const results: Array<{
      connector: CanvasConnector;
      route: RouteResult;
      fromLabel: string;
      toLabel: string;
    }> = [];

    for (const c of connectors) {
      const src = rectById.get(c.fromNodeId);
      const tgt = rectById.get(c.toNodeId);
      const fromNode = nodeById.get(c.fromNodeId);
      const toNode = nodeById.get(c.toNodeId);
      if (!src || !tgt || !fromNode || !toNode) continue;

      const route = calculateCollisionFreeRoute(src, tgt, nodeRects, {
        clearance: 18,
        stubLength: 18,
        cornerRadius: 14,
        sourceOffsetRatio: spreadRatio(c.fromNodeId),
        targetOffsetRatio: spreadRatio(c.toNodeId),
      });

      results.push({
        connector: c,
        route,
        fromLabel: getNodeLabel(fromNode),
        toLabel: getNodeLabel(toNode),
      });
    }
    return results;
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
      latestX: startPos.x,
      latestY: startPos.y,
      rafId: null,
    };
    setDraggingId(node.id);
  };

  useEffect(() => {
    if (!draggingId) return;

    const handleMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;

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
          Use the palette above to drop Sticky Notes, Shapes, Text Boxes, Images, or Action Starters. Drag cards by their grip handle and connect them smoothly.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={scrollWrapRef}
      className="relative overflow-auto rounded-2xl border border-[#e5e1d7] bg-[#fbf9f5]/70 dark:border-[#27272a] dark:bg-[#0e0e11]"
      style={{
        backgroundImage:
          "radial-gradient(circle, rgba(115, 121, 112, 0.22) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
        maxHeight: "72vh",
      }}
    >
      <div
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
            const isHovered = hoveredConnectorId === connector.id;
            return (
              <g key={connector.id}>
                {/* Subtle clean connector stroke (zero arrowheads, zero label clutter) */}
                <path
                  d={route.d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isHovered ? 3.5 : 2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`transition-colors duration-150 ${
                    isHovered
                      ? "text-[#be5a38]"
                      : "text-[#406852] dark:text-[#a3b899] opacity-85"
                  }`}
                />
                {/* Invisible wider hit-area so users can hover/click connectors effortlessly */}
                <path
                  d={route.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  onMouseEnter={() => setHoveredConnectorId(connector.id)}
                  onMouseLeave={() => setHoveredConnectorId(null)}
                />
              </g>
            );
          })}
        </svg>

        {/* Positioned Draggable Element Cards */}
        {nodes.map((node, idx) => {
          const rect = rectById.get(node.id) || {
            id: node.id,
            ...normalizePosition(node.position, idx),
            width: CARD_WIDTH,
          };
          const isDragging = draggingId === node.id;

          return (
            <div
              key={node.id}
              style={{
                position: "absolute",
                left: `${rect.x}px`,
                top: `${rect.y}px`,
                width: `${CARD_WIDTH}px`,
                zIndex: isDragging ? 40 : highlightedNodeId === node.id ? 30 : 20,
              }}
            >
              <NoteElementCard
                cardRef={setCardRef(node.id)}
                node={node}
                linkedChips={getLinkedChips(node.id)}
                isConnectingSource={connectingFromId === node.id}
                isAnyConnecting={Boolean(connectingFromId)}
                isAlreadyLinkedToSource={linkedToSource.has(node.id)}
                isHighlighted={highlightedNodeId === node.id}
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
            </div>
          );
        })}

        {/* Hover/Focus Midpoint Remove Pill for Connectors */}
        {routedConnectors.map(({ connector, route, fromLabel, toLabel }) => {
          const isHovered = hoveredConnectorId === connector.id;
          return (
            <button
              key={`rm-${connector.id}`}
              type="button"
              onMouseEnter={() => setHoveredConnectorId(connector.id)}
              onMouseLeave={() => setHoveredConnectorId(null)}
              onFocus={() => setHoveredConnectorId(connector.id)}
              onBlur={() => setHoveredConnectorId(null)}
              onClick={() => onDisconnect(connector.id)}
              aria-label={`Remove connection between ${fromLabel} and ${toLabel}`}
              title={`Disconnect ${fromLabel} ↔ ${toLabel}`}
              style={{
                position: "absolute",
                left: `${route.midPoint.x}px`,
                top: `${route.midPoint.y}px`,
                transform: "translate(-50%, -50%)",
                zIndex: isHovered ? 45 : 15,
              }}
              className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold shadow-sm transition-all ${
                isHovered
                  ? "opacity-100 scale-100 border-[#be5a38] bg-[#be5a38] text-white"
                  : "opacity-0 focus:opacity-100 scale-90 border-[#e5e1d7] bg-white text-[#737970] dark:border-[#3f3f46] dark:bg-[#18181b]"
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
