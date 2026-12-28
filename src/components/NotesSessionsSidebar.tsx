"use client";

import { useMemo, useState } from "react";
import type { NoteSession } from "@/types/note";
import type { SessionStatus } from "@/lib/notesValidation";
import { HorseLoader } from "@/components/HorseLoader";

interface Props {
  sessions: NoteSession[];
  activeSession: NoteSession | null;
  loading: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter?: SessionStatus;
  onStatusFilterChange?: (status: SessionStatus) => void;
  onSelectSession: (session: NoteSession) => void;
  onSessionSelected?: () => void;
  onCreateSession: () => void;
  onTogglePinSession: (id: string) => void;
  onRenameSession?: (id: string, title: string) => Promise<boolean>;
  onArchiveSession?: (id: string, nextStatus: SessionStatus) => void;
  onDeleteSession: (id: string) => void;
  /** True when rendered inside the full-width mobile drawer */
  embeddedInDrawer?: boolean;
}

export default function NotesSessionsSidebar({
  sessions,
  activeSession,
  loading,
  searchQuery,
  onSearchChange,
  statusFilter = "active",
  onStatusFilterChange,
  onSelectSession,
  onSessionSelected,
  onCreateSession,
  onTogglePinSession,
  onRenameSession,
  onArchiveSession,
  onDeleteSession,
  embeddedInDrawer = false,
}: Props) {
  const pinnedSessions = useMemo(() => sessions.filter((s) => s.isPinned), [sessions]);
  const unpinnedSessions = useMemo(() => sessions.filter((s) => !s.isPinned), [sessions]);

  const handleSelect = (sess: NoteSession) => {
    onSelectSession(sess);
    onSessionSelected?.();
  };

  return (
    <div
      className={`flex h-full flex-col bg-[#fbf9f5] dark:bg-[#121215] text-xs select-none ${
        embeddedInDrawer
          ? "w-full"
          : "w-full lg:w-60 border-r border-[#e5e1d7] dark:border-[#27272a]"
      }`}
    >
      {/* Sidebar Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#e5e1d7] px-3 py-3 dark:border-[#27272a]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm shrink-0" aria-hidden="true">💬</span>
          <h2 className="font-bold text-[11px] uppercase tracking-wider text-[#232f26] dark:text-[#f4f4f5] truncate">
            Thought Sessions
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            onCreateSession();
            onSessionSelected?.();
          }}
          className="flex items-center gap-1 rounded-lg bg-[#232f26] px-2.5 py-1.5 text-[11px] font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b] hover:opacity-90 transition-all shadow-xs shrink-0 min-h-[32px]"
          title="Create new session thread"
        >
          <span>+ New</span>
        </button>
      </div>

      {/* Search Bar & Active/Archived Toggle */}
      <div className="p-2.5 border-b border-[#e5e1d7]/60 dark:border-[#27272a]/60 space-y-2">
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search sessions..."
            aria-label="Search sessions"
            className="w-full rounded-xl border border-[#e5e1d7] bg-white px-3 py-2 md:py-1.5 pl-8 pr-7 text-base md:text-xs text-[#232f26] outline-none focus:border-[#406852] dark:border-[#3f3f46] dark:bg-[#18181b] dark:text-[#f4f4f5] placeholder:text-[#737970] dark:placeholder:text-[#a1a1aa]"
          />
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#737970] dark:text-[#a1a1aa]"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#737970] hover:text-[#232f26] dark:text-[#a1a1aa] dark:hover:text-white"
            >
              ×
            </button>
          )}
        </div>

        {onStatusFilterChange && (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#e5e1d7]/40 p-0.5 dark:bg-[#18181b]">
            {(["active", "archived"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => onStatusFilterChange(status)}
                className={`rounded-md py-1.5 md:py-1 text-[11px] font-semibold capitalize transition-all ${
                  statusFilter === status
                    ? "bg-white text-[#232f26] shadow-xs dark:bg-[#27272a] dark:text-[#f4f4f5]"
                    : "text-[#737970] hover:text-[#232f26] dark:text-[#a1a1aa] dark:hover:text-white"
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Threads List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loading ? (
          <HorseLoader size="sm" label="Loading sessions..." />
        ) : sessions.length === 0 ? (
          <div className="p-5 text-center text-[#737970] dark:text-[#a1a1aa]">
            <p className="text-xs">
              {statusFilter === "archived"
                ? "No archived sessions."
                : searchQuery
                ? "No matching sessions."
                : "No sessions yet."}
            </p>
            {statusFilter === "active" && !searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onCreateSession();
                  onSessionSelected?.();
                }}
                className="mt-2 text-xs font-bold text-[#406852] dark:text-[#a3b899] underline"
              >
                + Create Thread
              </button>
            )}
          </div>
        ) : (
          <>
            {pinnedSessions.length > 0 && (
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#737970] dark:text-[#a1a1aa]">
                Pinned
              </div>
            )}
            {pinnedSessions.map((sess) => (
              <SessionItemRow
                key={sess.id}
                session={sess}
                isActive={activeSession?.id === sess.id}
                onClick={() => handleSelect(sess)}
                onTogglePin={() => onTogglePinSession(sess.id)}
                onRename={onRenameSession ? (title) => onRenameSession(sess.id, title) : undefined}
                onArchive={
                  onArchiveSession
                    ? () => onArchiveSession(sess.id, sess.status === "archived" ? "active" : "archived")
                    : undefined
                }
                onDelete={() => onDeleteSession(sess.id)}
              />
            ))}

            {pinnedSessions.length > 0 && unpinnedSessions.length > 0 && (
              <div className="px-2 pt-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#737970] dark:text-[#a1a1aa]">
                Recent
              </div>
            )}
            {unpinnedSessions.map((sess) => (
              <SessionItemRow
                key={sess.id}
                session={sess}
                isActive={activeSession?.id === sess.id}
                onClick={() => handleSelect(sess)}
                onTogglePin={() => onTogglePinSession(sess.id)}
                onRename={onRenameSession ? (title) => onRenameSession(sess.id, title) : undefined}
                onArchive={
                  onArchiveSession
                    ? () => onArchiveSession(sess.id, sess.status === "archived" ? "active" : "archived")
                    : undefined
                }
                onDelete={() => onDeleteSession(sess.id)}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function SessionItemRow({
  session,
  isActive,
  onClick,
  onTogglePin,
  onRename,
  onArchive,
  onDelete,
}: {
  session: NoteSession;
  isActive: boolean;
  onClick: () => void;
  onTogglePin: () => void;
  onRename?: (title: string) => Promise<boolean>;
  onArchive?: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(session.title);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const commitRename = async () => {
    const trimmed = draftTitle.trim();
    if (!trimmed || trimmed === session.title) {
      setDraftTitle(session.title);
      setEditing(false);
      return;
    }
    if (onRename) {
      const ok = await onRename(trimmed);
      if (ok) setEditing(false);
    } else {
      setEditing(false);
    }
  };

  return (
    <div
      className={`group rounded-xl px-2.5 py-2 transition-all border ${
        isActive
          ? "bg-[#232f26] text-[#fbf9f5] border-transparent dark:bg-[#27272a] dark:text-[#f4f4f5] dark:border-[#3f3f46] shadow-xs font-semibold"
          : "border-transparent hover:bg-[#e5e1d7]/40 dark:hover:bg-[#27272a]/70 text-[#232f26] dark:text-[#f4f4f5]"
      }`}
    >
      {editing ? (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setDraftTitle(session.title);
                setEditing(false);
              }
            }}
            autoFocus
            maxLength={120}
            aria-label="Rename session"
            className="w-full min-w-0 rounded-md border border-[#406852] bg-white px-2 py-1 text-base md:text-xs text-[#232f26] outline-none dark:bg-[#18181b] dark:text-[#f4f4f5]"
          />
          <button
            type="button"
            onClick={commitRename}
            className="rounded px-1.5 py-1 text-[10px] font-bold bg-[#406852] text-white shrink-0"
          >
            Save
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={onClick}
            className="flex flex-1 items-center gap-1.5 min-w-0 text-left py-0.5"
          >
            {session.isPinned && (
              <span className="text-[11px] shrink-0" aria-label="Pinned">📌</span>
            )}
            <span className="truncate text-xs">{session.title}</span>
          </button>

          {confirmingDelete ? (
            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  setConfirmingDelete(false);
                  onDelete();
                }}
                className="rounded bg-[#be5a38] px-1.5 py-1 text-[10px] font-bold text-white min-h-[28px]"
              >
                Del
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={`rounded px-1.5 py-1 text-[10px] font-bold min-h-[28px] ${
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-[#e5e1d7] text-[#232f26] dark:bg-[#3f3f46] dark:text-[#f4f4f5]"
                }`}
              >
                No
              </button>
            </div>
          ) : (
            <div
              className="flex items-center gap-0.5 shrink-0 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onTogglePin}
                className="rounded p-1.5 lg:p-1 hover:bg-black/10 dark:hover:bg-white/10 min-h-[30px] min-w-[28px] flex items-center justify-center"
                title={session.isPinned ? "Unpin thread" : "Pin thread"}
                aria-label={session.isPinned ? "Unpin thread" : "Pin thread"}
              >
                <span className="text-[11px]" aria-hidden="true">📌</span>
              </button>
              {onRename && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(session.title);
                    setEditing(true);
                  }}
                  className="rounded p-1.5 lg:p-1 hover:bg-black/10 dark:hover:bg-white/10 min-h-[30px] min-w-[28px] flex items-center justify-center"
                  title="Rename thread"
                  aria-label="Rename thread"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                    <path d="M12 20h9" strokeLinecap="round" />
                    <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4 12.5-12.5z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
              {onArchive && (
                <button
                  type="button"
                  onClick={onArchive}
                  className="rounded p-1.5 lg:p-1 hover:bg-black/10 dark:hover:bg-white/10 min-h-[30px] min-w-[28px] flex items-center justify-center"
                  title={session.status === "archived" ? "Restore thread" : "Archive thread"}
                  aria-label={session.status === "archived" ? "Restore thread" : "Archive thread"}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                    <polyline points="21 8 21 21 3 21 3 8" />
                    <rect x="1" y="3" width="22" height="5" />
                    <line x1="10" y1="12" x2="14" y2="12" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="rounded p-1.5 lg:p-1 text-[#be5a38] hover:bg-[#be5a38]/15 min-h-[30px] min-w-[28px] flex items-center justify-center"
                title="Delete thread"
                aria-label="Delete thread"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                </svg>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
