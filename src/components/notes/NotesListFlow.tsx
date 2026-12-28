"use client";

import { useEffect, useMemo, useRef } from "react";
import type { CanvasConnector, CanvasNode } from "@/types/note";
import { getElementCategoryConfig } from "@/lib/nodeRegistry";
import NoteElementCard, { type LinkedChip } from "./NoteElementCard";

interface NotesListFlowProps {
  nodes: CanvasNode[];
  connectors: CanvasConnector[];
  connectingFromId: string | null;
  highlightedNodeId: string | null;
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
}

function getNodeLabel(node: CanvasNode): string {
  return (node.title || node.content || getElementCategoryConfig(node.category).label).slice(0, 28);
}

export default function NotesListFlow({
  nodes,
  connectors,
  connectingFromId,
  highlightedNodeId,
  onStartConnect,
  onCancelConnect,
  onCompleteConnect,
  onDisconnect,
  onJumpToNode,
  onToggleComplete,
  onSaveEdit,
  onDeleteNode,
}: NotesListFlowProps) {
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const nodeById = useMemo(() => {
    const map = new Map<string, CanvasNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  const linkedToSource = useMemo(() => {
    const set = new Set<string>();
    if (!connectingFromId) return set;
    for (const c of connectors) {
      if (c.fromNodeId === connectingFromId) set.add(c.toNodeId);
      if (c.toNodeId === connectingFromId) set.add(c.fromNodeId);
    }
    return set;
  }, [connectors, connectingFromId]);

  useEffect(() => {
    if (!highlightedNodeId) return;
    const el = cardRefs.current.get(highlightedNodeId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedNodeId]);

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
      <div className="flex flex-col items-center justify-center min-h-[260px] rounded-2xl border border-dashed border-[#e5e1d7] bg-[#fbf9f5]/50 text-center p-6 dark:border-[#27272a] dark:bg-[#121215]/50">
        <span className="text-3xl mb-2 block" aria-hidden="true">📌</span>
        <h3 className="font-bold text-sm text-[#232f26] dark:text-[#f4f4f5]">
          No Elements Yet
        </h3>
        <p className="text-xs text-[#737970] dark:text-[#a1a1aa] mt-1 max-w-xs">
          Add Sticky Notes, Shapes, Text Boxes, Images, or Action Starters above. Tap Connect on any card to link thoughts together.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      {nodes.map((node) => (
        <NoteElementCard
          key={node.id}
          cardRef={(el) => {
            if (el) cardRefs.current.set(node.id, el);
            else cardRefs.current.delete(node.id);
          }}
          node={node}
          linkedChips={getLinkedChips(node.id)}
          isConnectingSource={connectingFromId === node.id}
          isAnyConnecting={Boolean(connectingFromId)}
          isAlreadyLinkedToSource={linkedToSource.has(node.id)}
          isHighlighted={highlightedNodeId === node.id}
          enableWholeCardLink
          onWholeCardLink={() => onCompleteConnect(node.id)}
          showDragHandle={false}
          onStartConnect={() => onStartConnect(node.id)}
          onCancelConnect={onCancelConnect}
          onCompleteConnect={() => onCompleteConnect(node.id)}
          onDisconnect={onDisconnect}
          onJumpToNode={onJumpToNode}
          onToggleComplete={() => onToggleComplete(node.id, !node.isCompleted)}
          onSaveEdit={(patch) => onSaveEdit(node.id, patch)}
          onDelete={() => onDeleteNode(node.id)}
        />
      ))}
    </div>
  );
}
