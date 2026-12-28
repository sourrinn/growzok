"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/AppShell";
import NotesSessionsSidebar from "@/components/NotesSessionsSidebar";
import SessionsDrawer from "@/components/notes/SessionsDrawer";
import ElementPaletteForm from "@/components/notes/ElementPaletteForm";
import NotesCanvasStage from "@/components/notes/NotesCanvasStage";
import NotesListFlow from "@/components/notes/NotesListFlow";
import { useNotesSessions } from "@/hooks/useNotesSessions";
import { getElementCategoryConfig } from "@/lib/nodeRegistry";
import { normalizePosition } from "@/lib/notesValidation";

interface NotesClientProps {
  userLabel: string;
}

type ViewMode = "canvas" | "list";

export function NotesClient({ userLabel }: NotesClientProps) {
  const {
    sessions,
    activeSession,
    setActiveSession,
    loading,
    error,
    clearError,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    createNewSession,
    togglePinSession,
    renameSession,
    setSessionStatus,
    deleteSession,
    addNode,
    updateNode,
    updateNodePositionLocal,
    deleteNode,
    addConnector,
    deleteConnector,
  } = useNotesSessions();

  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);

  // Header inline session rename
  const [renamingHeader, setRenamingHeader] = useState(false);
  const [headerDraft, setHeaderDraft] = useState("");

  // Connector Creation & Undo state
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null);
  const [undoLink, setUndoLink] = useState<{ fromNodeId: string; toNodeId: string; label?: string } | null>(null);

  // Default to Canvas on desktop (>=1024px) and List on tablet/mobile (<1024px) without hydration mismatch
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      setViewMode("canvas");
    }
  }, []);

  // Clear ghost connecting state whenever active session switches or source node disappears
  useEffect(() => {
    if (!connectingFromId) return;
    const stillExists = activeSession?.nodes.some((n) => n.id === connectingFromId);
    if (!stillExists) setConnectingFromId(null);
  }, [activeSession, connectingFromId]);

  useEffect(() => {
    setConnectingFromId(null);
    setRenamingHeader(false);
  }, [activeSession?.id]);

  // Escape exits connecting mode
  useEffect(() => {
    if (!connectingFromId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConnectingFromId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connectingFromId]);

  // Auto-dismiss undo toast
  useEffect(() => {
    if (!undoLink) return;
    const t = setTimeout(() => setUndoLink(null), 5000);
    return () => clearTimeout(t);
  }, [undoLink]);

  // Auto-clear jump highlight pulse
  useEffect(() => {
    if (!highlightedNodeId) return;
    const t = setTimeout(() => setHighlightedNodeId(null), 1800);
    return () => clearTimeout(t);
  }, [highlightedNodeId]);

  const connectingSourceNode = useMemo(() => {
    if (!connectingFromId || !activeSession) return null;
    return activeSession.nodes.find((n) => n.id === connectingFromId) || null;
  }, [connectingFromId, activeSession]);

  const handleAddElement = async (data: {
    category: string;
    title: string;
    content: string;
    mediaUrl: string;
  }): Promise<boolean> => {
    const currentCount = activeSession?.nodes.length || 0;
    const position = normalizePosition(null, currentCount);

    return addNode({
      category: data.category,
      title: data.title,
      content: data.content,
      mediaUrl: data.mediaUrl,
      position,
    });
  };

  const inFlightLinksRef = useRef<Set<string>>(new Set());

  const handleConnectPair = useCallback(
    async (fromNodeId: string, toNodeId: string): Promise<boolean> => {
      if (!fromNodeId || !toNodeId || fromNodeId === toNodeId) return false;
      const pairKey = fromNodeId < toNodeId ? `${fromNodeId}:${toNodeId}` : `${toNodeId}:${fromNodeId}`;
      if (inFlightLinksRef.current.has(pairKey)) return false;

      inFlightLinksRef.current.add(pairKey);
      try {
        return await addConnector(fromNodeId, toNodeId);
      } finally {
        inFlightLinksRef.current.delete(pairKey);
      }
    },
    [addConnector]
  );

  const handleCompleteConnect = async (toNodeId: string) => {
    if (!connectingFromId || connectingFromId === toNodeId) {
      setConnectingFromId(null);
      return;
    }
    const ok = await handleConnectPair(connectingFromId, toNodeId);
    if (ok) {
      setConnectingFromId(null);
    }
  };

  const handleDisconnect = async (connectorId: string) => {
    const existing = activeSession?.connectors.find((c) => c.id === connectorId);
    const ok = await deleteConnector(connectorId);
    if (ok && existing) {
      setUndoLink({
        fromNodeId: existing.fromNodeId,
        toNodeId: existing.toNodeId,
        label: existing.label,
      });
    }
  };

  const handleUndoDisconnect = async () => {
    if (!undoLink) return;
    const target = undoLink;
    setUndoLink(null);
    await addConnector(target.fromNodeId, target.toNodeId, target.label);
  };

  const handleJumpToNode = useCallback((nodeId: string) => {
    setHighlightedNodeId(nodeId);
  }, []);

  const handleCommitPosition = useCallback(
    (nodeId: string, position: { x: number; y: number }) => {
      updateNode(nodeId, { position });
    },
    [updateNode]
  );

  const commitHeaderRename = async () => {
    if (!activeSession) return;
    const trimmed = headerDraft.trim();
    if (!trimmed || trimmed === activeSession.title) {
      setRenamingHeader(false);
      return;
    }
    const ok = await renameSession(activeSession.id, trimmed);
    if (ok) setRenamingHeader(false);
  };

  const renderSidebar = (embeddedInDrawer = false) => (
    <NotesSessionsSidebar
      sessions={sessions}
      activeSession={activeSession}
      loading={loading}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      statusFilter={statusFilter}
      onStatusFilterChange={setStatusFilter}
      onSelectSession={(sess) => setActiveSession(sess)}
      onSessionSelected={embeddedInDrawer ? () => setMobileSessionsOpen(false) : undefined}
      onCreateSession={() => createNewSession("New Session Deck")}
      onTogglePinSession={togglePinSession}
      onRenameSession={renameSession}
      onArchiveSession={setSessionStatus}
      onDeleteSession={deleteSession}
      embeddedInDrawer={embeddedInDrawer}
    />
  );

  return (
    <AppShell
      userLabel={userLabel}
      secondarySidebar={renderSidebar(false)}
      secondarySidebarBreakpoint="lg"
      showSecondaryInMobileDrawer={false}
    >
      <div className="space-y-4 sm:space-y-5 animate-fade-in">
        {/* Global Error Banner */}
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-[#be5a38]/40 bg-[#be5a38]/10 px-4 py-2.5 text-xs font-semibold text-[#be5a38]"
          >
            <span className="break-words">{error}</span>
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss error"
              className="rounded px-2 py-1 hover:bg-[#be5a38]/20 shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* Undo Connector Removal Toast */}
        {undoLink && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#406852]/30 bg-[#e3ede6] px-4 py-2.5 text-xs font-semibold text-[#232f26] dark:border-[#a3b899]/30 dark:bg-[#14532d]/40 dark:text-[#d1e7d6]">
            <span>Connection removed.</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleUndoDisconnect}
                className="rounded-lg bg-[#232f26] px-2.5 py-1 text-[11px] font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b]"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => setUndoLink(null)}
                aria-label="Dismiss notification"
                className="px-1"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Active Connect Mode Banner */}
        {connectingSourceNode && (
          <div className="sticky top-14 lg:top-3 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#406852] bg-[#e3ede6] px-4 py-2.5 text-xs text-[#232f26] shadow-md dark:border-[#a3b899] dark:bg-[#14532d] dark:text-[#f4f4f5]">
            <span className="font-semibold">
              Connecting from{" "}
              <span className="font-bold">
                &ldquo;
                {(
                  connectingSourceNode.title ||
                  connectingSourceNode.content ||
                  getElementCategoryConfig(connectingSourceNode.category).label
                ).slice(0, 32)}
                &rdquo;
              </span>{" "}
              — tap <strong>Link here</strong> on another card
            </span>
            <button
              type="button"
              onClick={() => setConnectingFromId(null)}
              className="rounded-lg bg-[#232f26] px-3 py-1 text-[11px] font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b] min-h-[32px]"
            >
              Cancel (Esc)
            </button>
          </div>
        )}

        {!activeSession ? (
          <div className="flex flex-col items-center justify-center min-h-[50vh] rounded-2xl border border-dashed border-[#e5e1d7] bg-white p-8 sm:p-12 text-center dark:border-[#27272a] dark:bg-[#18181b]">
            <span className="text-4xl mb-3 block" aria-hidden="true">🔲</span>
            <h3 className="font-bold text-lg text-[#232f26] dark:text-[#f4f4f5]">
              {statusFilter === "archived"
                ? "No Archived Sessions"
                : "Select or Create a Session"}
            </h3>
            <p className="text-xs text-[#737970] dark:text-[#a1a1aa] mt-1 max-w-sm">
              Sessions organize your sticky notes, shapes, text boxes, images, action starters, and smooth collision-free connectors.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(true)}
                className="lg:hidden rounded-xl border border-[#e5e1d7] px-4 py-2.5 text-xs font-bold text-[#232f26] dark:border-[#3f3f46] dark:text-[#f4f4f5]"
              >
                Browse Sessions
              </button>
              <button
                type="button"
                onClick={() => createNewSession("New Session Deck")}
                className="rounded-xl bg-[#232f26] px-4 py-2.5 text-xs font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b]"
              >
                + Create Session Deck
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Session Header */}
            <div className="flex flex-col gap-3 rounded-2xl border border-[#e5e1d7] bg-white p-3.5 sm:p-4 dark:border-[#27272a] dark:bg-[#18181b] shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileSessionsOpen(true)}
                    className="lg:hidden inline-flex items-center gap-1.5 rounded-xl border border-[#e5e1d7] bg-[#fbf9f5] px-3 py-1.5 text-xs font-bold text-[#232f26] dark:border-[#3f3f46] dark:bg-[#27272a] dark:text-[#f4f4f5] min-h-[36px]"
                  >
                    <span aria-hidden="true">💬</span>
                    <span>Sessions ({sessions.length})</span>
                  </button>
                  <span className="rounded-full bg-[#406852]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#406852] dark:bg-[#27272a] dark:text-[#a3b899] uppercase tracking-wider">
                    Note Canvas
                  </span>
                  <span className="text-xs text-[#737970] dark:text-[#a1a1aa]">
                    {activeSession.nodes.length} elements · {activeSession.connectors.length} links
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* View Mode Switcher: Canvas (desktop default) vs List (mobile/tablet default) */}
                  <div className="inline-flex rounded-xl border border-[#e5e1d7] bg-[#fbf9f5] p-0.5 dark:border-[#3f3f46] dark:bg-[#27272a]">
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-all min-h-[32px] ${
                        viewMode === "list"
                          ? "bg-[#232f26] text-white dark:bg-[#f4f4f5] dark:text-[#18181b] shadow-xs"
                          : "text-[#737970] dark:text-[#a1a1aa]"
                      }`}
                    >
                      List
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("canvas")}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-all min-h-[32px] ${
                        viewMode === "canvas"
                          ? "bg-[#232f26] text-white dark:bg-[#f4f4f5] dark:text-[#18181b] shadow-xs"
                          : "text-[#737970] dark:text-[#a1a1aa]"
                      }`}
                    >
                      Canvas
                    </button>
                  </div>

                  {viewMode === "canvas" && (
                    <button
                      type="button"
                      onClick={() => setSnapToGrid((prev) => !prev)}
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-all min-h-[36px] ${
                        snapToGrid
                          ? "bg-[#406852]/15 text-[#406852] border border-[#406852]/30 dark:text-[#a3b899] dark:border-[#a3b899]/30"
                          : "border border-[#e5e1d7] text-[#737970] dark:border-[#3f3f46] dark:text-[#a1a1aa]"
                      }`}
                      title="Snap dragged elements to 16px grid"
                    >
                      Grid
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => togglePinSession(activeSession.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all min-h-[36px] ${
                      activeSession.isPinned
                        ? "bg-[#406852] text-white"
                        : "border border-[#e5e1d7] text-[#737970] dark:border-[#3f3f46] dark:text-[#a1a1aa]"
                    }`}
                  >
                    📌 {activeSession.isPinned ? "Pinned" : "Pin"}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setSessionStatus(
                        activeSession.id,
                        activeSession.status === "archived" ? "active" : "archived"
                      )
                    }
                    className="rounded-xl border border-[#e5e1d7] px-3 py-1.5 text-xs font-bold text-[#737970] hover:text-[#232f26] dark:border-[#3f3f46] dark:text-[#a1a1aa] dark:hover:text-white min-h-[36px]"
                  >
                    {activeSession.status === "archived" ? "Restore" : "Archive"}
                  </button>
                </div>
              </div>

              {/* Inline Renameable Session Title */}
              {renamingHeader ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={headerDraft}
                    onChange={(e) => setHeaderDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitHeaderRename();
                      if (e.key === "Escape") setRenamingHeader(false);
                    }}
                    autoFocus
                    maxLength={120}
                    aria-label="Rename active session"
                    className="flex-1 min-w-0 rounded-xl border border-[#406852] bg-[#fbf9f5] px-3 py-1.5 font-display text-lg font-bold text-[#232f26] outline-none dark:bg-[#27272a] dark:text-[#f4f4f5]"
                  />
                  <button
                    type="button"
                    onClick={commitHeaderRename}
                    className="rounded-xl bg-[#406852] px-3 py-1.5 text-xs font-bold text-white min-h-[36px]"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingHeader(false)}
                    className="rounded-xl border border-[#e5e1d7] px-3 py-1.5 text-xs font-semibold text-[#737970] dark:border-[#3f3f46] dark:text-[#a1a1aa] min-h-[36px]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-[#232f26] dark:text-[#f4f4f5] truncate">
                    {activeSession.title}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderDraft(activeSession.title);
                      setRenamingHeader(true);
                    }}
                    aria-label="Rename session title"
                    title="Rename session"
                    className="rounded-lg p-1.5 text-[#737970] hover:bg-[#e5e1d7]/40 hover:text-[#232f26] dark:text-[#a1a1aa] dark:hover:bg-[#27272a] dark:hover:text-white shrink-0"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                      <path d="M12 20h9" strokeLinecap="round" />
                      <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4 12.5-12.5z" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              )}
            </div>

            {/* Element Creation Palette */}
            <ElementPaletteForm onAddElement={handleAddElement} />

            {/* Dual-Mode Responsive Stage (List default <1024px, Freeform Canvas default >=1024px) */}
            {viewMode === "canvas" ? (
              <NotesCanvasStage
                nodes={activeSession.nodes}
                connectors={activeSession.connectors}
                connectingFromId={connectingFromId}
                highlightedNodeId={highlightedNodeId}
                snapToGrid={snapToGrid}
                onStartConnect={setConnectingFromId}
                onCancelConnect={() => setConnectingFromId(null)}
                onCompleteConnect={handleCompleteConnect}
                onConnectPair={handleConnectPair}
                onDisconnect={handleDisconnect}
                onJumpToNode={handleJumpToNode}
                onToggleComplete={(nodeId, nextVal) => updateNode(nodeId, { isCompleted: nextVal })}
                onSaveEdit={(nodeId, patch) => updateNode(nodeId, patch)}
                onDeleteNode={deleteNode}
                onDragPositionLocal={updateNodePositionLocal}
                onCommitPosition={handleCommitPosition}
              />
            ) : (
              <NotesListFlow
                nodes={activeSession.nodes}
                connectors={activeSession.connectors}
                connectingFromId={connectingFromId}
                highlightedNodeId={highlightedNodeId}
                onStartConnect={setConnectingFromId}
                onCancelConnect={() => setConnectingFromId(null)}
                onCompleteConnect={handleCompleteConnect}
                onDisconnect={handleDisconnect}
                onJumpToNode={handleJumpToNode}
                onToggleComplete={(nodeId, nextVal) => updateNode(nodeId, { isCompleted: nextVal })}
                onSaveEdit={(nodeId, patch) => updateNode(nodeId, patch)}
                onDeleteNode={deleteNode}
              />
            )}
          </div>
        )}
      </div>

      {/* Dedicated Mobile & Tablet Sessions Drawer (<1024px) */}
      <SessionsDrawer open={mobileSessionsOpen} onClose={() => setMobileSessionsOpen(false)}>
        {renderSidebar(true)}
      </SessionsDrawer>
    </AppShell>
  );
}
