"use client";

import { useState } from "react";
import type { CanvasNode } from "@/types/note";
import { getElementCategoryConfig } from "@/lib/nodeRegistry";
import { isValidHttpUrl } from "@/lib/notesValidation";

export interface LinkedChip {
  connectorId: string;
  otherNodeId: string;
  otherLabel: string;
}

interface NoteElementCardProps {
  node: CanvasNode;
  linkedChips: LinkedChip[];
  isConnectingSource: boolean;
  isAnyConnecting: boolean;
  isAlreadyLinkedToSource: boolean;
  isHighlighted?: boolean;
  dropState?: "none" | "valid" | "already-linked";
  enableWholeCardLink?: boolean;
  onWholeCardLink?: () => void;
  showDragHandle?: boolean;
  isDragging?: boolean;
  onDragHandlePointerDown?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onStartConnect: () => void;
  onCancelConnect: () => void;
  onCompleteConnect: () => void;
  onDisconnect: (connectorId: string) => void;
  onJumpToNode?: (nodeId: string) => void;
  onToggleComplete: () => void;
  onSaveEdit: (patch: { title: string; content: string; mediaUrl: string }) => Promise<boolean>;
  onDelete: () => void;
  cardRef?: (el: HTMLDivElement | null) => void;
}

function getNodeSnippet(node: CanvasNode): string {
  return (node.title || node.content || getElementCategoryConfig(node.category).label).slice(0, 32);
}

export default function NoteElementCard({
  node,
  linkedChips,
  isConnectingSource,
  isAnyConnecting,
  isAlreadyLinkedToSource,
  isHighlighted = false,
  dropState = "none",
  enableWholeCardLink = false,
  onWholeCardLink,
  showDragHandle = false,
  isDragging = false,
  onDragHandlePointerDown,
  onStartConnect,
  onCancelConnect,
  onCompleteConnect,
  onDisconnect,
  onJumpToNode,
  onToggleComplete,
  onSaveEdit,
  onDelete,
  cardRef,
}: NoteElementCardProps) {
  const catConfig = getElementCategoryConfig(node.category);

  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(node.title || "");
  const [draftContent, setDraftContent] = useState(node.content || "");
  const [draftUrl, setDraftUrl] = useState(node.mediaUrl || "");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const openEdit = () => {
    setDraftTitle(node.title || "");
    setDraftContent(node.content || "");
    setDraftUrl(node.mediaUrl || "");
    setEditError(null);
    setConfirmDelete(false);
    setEditing(true);
  };

  const handleSave = async () => {
    const cleanUrl = draftUrl.trim();
    const cleanContent = draftContent.trim();
    if (cleanUrl && !isValidHttpUrl(cleanUrl)) {
      setEditError("Image URL must start with http:// or https://");
      return;
    }
    if (!cleanContent && !cleanUrl) {
      setEditError("Content or image URL is required.");
      return;
    }
    setSaving(true);
    const ok = await onSaveEdit({
      title: draftTitle.trim(),
      content: cleanContent,
      mediaUrl: cleanUrl,
    });
    setSaving(false);
    if (ok) {
      setImgFailed(false);
      setEditing(false);
    }
  };

  const safeImageUrl = node.mediaUrl && isValidHttpUrl(node.mediaUrl) ? node.mediaUrl : "";

  const isWholeCardLinkActive = Boolean(
    enableWholeCardLink &&
      onWholeCardLink &&
      isAnyConnecting &&
      !isConnectingSource &&
      !isAlreadyLinkedToSource &&
      !editing &&
      !confirmDelete
  );

  const isDimmedTarget = Boolean(
    isAnyConnecting && !isConnectingSource && isAlreadyLinkedToSource && dropState === "none"
  );

  const ringClass =
    dropState === "valid"
      ? "ring-2 ring-[#406852] border-[#406852] dark:ring-[#a3b899] dark:border-[#a3b899] shadow-lg"
      : dropState === "already-linked"
      ? "ring-2 ring-dashed ring-amber-500/80 border-amber-500/70 opacity-85"
      : isConnectingSource
      ? "ring-2 ring-[#406852] border-[#406852] shadow-md"
      : isWholeCardLinkActive
      ? "ring-2 ring-[#406852]/50 hover:ring-[#406852] border-[#406852]/60 cursor-pointer dark:ring-[#a3b899]/40 dark:hover:ring-[#a3b899]"
      : isHighlighted
      ? "ring-2 ring-[#406852] dark:ring-[#a3b899] shadow-lg"
      : isDimmedTarget
      ? "opacity-70"
      : "";

  const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isWholeCardLinkActive) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, textarea, a, label")) return;
    onWholeCardLink?.();
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isWholeCardLinkActive) return;
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onWholeCardLink?.();
    }
  };

  return (
    <div
      ref={cardRef}
      data-node-id={node.id}
      onClick={handleCardClick}
      onKeyDown={handleCardKeyDown}
      role={isWholeCardLinkActive ? "button" : undefined}
      tabIndex={isWholeCardLinkActive ? 0 : undefined}
      aria-label={
        isWholeCardLinkActive ? `Link to ${getNodeSnippet(node)}` : undefined
      }
      className={`group relative flex flex-col justify-between rounded-2xl border p-3.5 sm:p-4 shadow-xs transition-all ${
        catConfig.cardBg
      } ${catConfig.cardBorder} ${ringClass} ${isDragging ? "shadow-2xl opacity-95" : ""}`}
    >
      {/* Floating drop-target pill during drag-to-connect */}
      {dropState === "valid" && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 z-30 rounded-full bg-[#406852] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm whitespace-nowrap"
        >
          Drop to link
        </div>
      )}
      {dropState === "already-linked" && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 z-30 rounded-full bg-amber-600 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm whitespace-nowrap"
        >
          Already linked
        </div>
      )}

      <div className="space-y-2.5">
        {/* Card Header: drag handle + category badge + primary actions */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {showDragHandle && (
              <button
                type="button"
                onPointerDown={onDragHandlePointerDown}
                style={{ touchAction: "none" }}
                title="Drag to move card"
                aria-label={`Move ${getNodeSnippet(node)}`}
                className="flex h-7 w-6 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center rounded-md text-[#737970] hover:bg-black/10 hover:text-[#232f26] dark:text-[#a1a1aa] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                  <circle cx="5" cy="3" r="1.3" />
                  <circle cx="11" cy="3" r="1.3" />
                  <circle cx="5" cy="8" r="1.3" />
                  <circle cx="11" cy="8" r="1.3" />
                  <circle cx="5" cy="13" r="1.3" />
                  <circle cx="11" cy="13" r="1.3" />
                </svg>
              </button>
            )}
            <span
              className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold truncate ${catConfig.badgeBg} ${catConfig.badgeText}`}
            >
              <span aria-hidden="true">{catConfig.icon}</span>
              <span className="truncate">{catConfig.label}</span>
            </span>
          </div>

          {/* Primary Connect / Link Here control (always available for clicks & keyboard) */}
          <div className="flex items-center gap-1 shrink-0">
            {isConnectingSource ? (
              <button
                type="button"
                onClick={onCancelConnect}
                className="rounded-lg border border-[#406852] bg-[#406852] px-2.5 py-1 text-[11px] font-bold text-white min-h-[32px] lg:min-h-[26px]"
              >
                Cancel
              </button>
            ) : isAnyConnecting ? (
              isAlreadyLinkedToSource ? (
                <span className="rounded-lg bg-[#e5e1d7]/60 px-2.5 py-1 text-[10px] font-semibold text-[#737970] dark:bg-[#27272a] dark:text-[#a1a1aa]">
                  Linked
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onCompleteConnect}
                  className="rounded-lg bg-[#406852] px-2.5 py-1 text-[11px] font-bold text-white hover:opacity-90 shadow-xs min-h-[32px] lg:min-h-[26px]"
                >
                  Link here
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onStartConnect}
                title="Click to connect, or drag any edge dot onto another card"
                className="flex items-center gap-1 rounded-lg border border-[#e5e1d7] bg-white/70 px-2 py-1 text-[11px] font-semibold text-[#232f26] hover:border-[#406852] hover:text-[#406852] dark:border-[#3f3f46] dark:bg-[#27272a]/80 dark:text-[#f4f4f5] dark:hover:border-[#a3b899] dark:hover:text-[#a3b899] min-h-[32px] lg:min-h-[26px]"
              >
                <span aria-hidden="true">🔗</span>
                <span>Connect</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile List Mode whole-card tap cue */}
        {isWholeCardLinkActive && (
          <div className="rounded-lg bg-[#406852]/10 px-2.5 py-1 text-[10px] font-bold text-[#406852] dark:bg-[#a3b899]/15 dark:text-[#a3b899]">
            Tap anywhere on this card to link
          </div>
        )}

        {/* Body OR Inline Editor */}
        {editing ? (
          <div className="space-y-2 pt-1">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              maxLength={120}
              placeholder="Title (optional)"
              aria-label="Edit element title"
              className="w-full rounded-lg border border-[#e5e1d7] bg-white px-2.5 py-1.5 text-base md:text-xs font-semibold text-[#232f26] outline-none focus:border-[#406852] dark:border-[#3f3f46] dark:bg-[#18181b] dark:text-[#f4f4f5]"
            />
            <textarea
              value={draftContent}
              onChange={(e) => {
                setDraftContent(e.target.value);
                setEditError(null);
              }}
              maxLength={5000}
              rows={3}
              placeholder="Content"
              aria-label="Edit element content"
              className="w-full resize-none rounded-lg border border-[#e5e1d7] bg-white px-2.5 py-1.5 text-base md:text-xs text-[#232f26] outline-none focus:border-[#406852] dark:border-[#3f3f46] dark:bg-[#18181b] dark:text-[#f4f4f5]"
            />
            {(node.category === "image" || node.mediaUrl) && (
              <input
                type="url"
                value={draftUrl}
                onChange={(e) => {
                  setDraftUrl(e.target.value);
                  setEditError(null);
                }}
                placeholder="Image URL (https://...)"
                aria-label="Edit image URL"
                className="w-full rounded-lg border border-[#e5e1d7] bg-white px-2.5 py-1.5 text-base md:text-xs text-[#232f26] outline-none focus:border-[#406852] dark:border-[#3f3f46] dark:bg-[#18181b] dark:text-[#f4f4f5]"
              />
            )}
            {editError && <p className="text-[11px] font-semibold text-[#be5a38]">{editError}</p>}
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg border border-[#e5e1d7] px-2.5 py-1 text-[11px] font-semibold text-[#737970] dark:border-[#3f3f46] dark:text-[#a1a1aa] min-h-[32px] lg:min-h-[26px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-lg bg-[#232f26] px-2.5 py-1 text-[11px] font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b] min-h-[32px] lg:min-h-[26px] disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {node.category === "action" ? (
              <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(node.isCompleted)}
                  onChange={onToggleComplete}
                  className="mt-0.5 h-4 w-4 rounded accent-[#406852] shrink-0"
                />
                <span
                  className={`text-xs font-medium break-words whitespace-pre-wrap leading-relaxed ${
                    node.isCompleted
                      ? "line-through text-[#737970] dark:text-[#a1a1aa]"
                      : "text-[#232f26] dark:text-[#f4f4f5]"
                  }`}
                >
                  {node.content}
                </span>
              </label>
            ) : (
              <div className="space-y-1">
                {node.title && (
                  <h4 className="font-bold text-xs text-[#232f26] dark:text-[#f4f4f5] break-words">
                    {node.title}
                  </h4>
                )}
                {node.content && (
                  <p className="text-xs text-[#232f26]/90 dark:text-[#f4f4f5]/90 whitespace-pre-wrap break-words leading-relaxed">
                    {node.content}
                  </p>
                )}
              </div>
            )}

            {safeImageUrl && !imgFailed && (
              <div className="mt-2 rounded-xl overflow-hidden border border-[#e5e1d7] dark:border-[#3f3f46] bg-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={safeImageUrl}
                  alt={node.title || "Note media"}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="max-h-40 w-full object-cover"
                />
              </div>
            )}
            {safeImageUrl && imgFailed && (
              <div className="mt-2 rounded-xl border border-dashed border-[#e5e1d7] dark:border-[#3f3f46] px-3 py-2 text-[11px] text-[#737970] dark:text-[#a1a1aa]">
                Image could not be loaded — edit card to update URL.
              </div>
            )}
          </>
        )}

        {/* Linked Elements Chips (touch-friendly disconnect & jump) */}
        {linkedChips.length > 0 && !editing && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {linkedChips.map((chip) => (
              <span
                key={chip.connectorId}
                className="inline-flex items-center gap-1 rounded-full border border-[#406852]/30 bg-[#e3ede6]/60 px-2 py-0.5 text-[10px] font-semibold text-[#232f26] dark:border-[#a3b899]/30 dark:bg-[#14532d]/30 dark:text-[#d1e7d6] max-w-full"
              >
                <button
                  type="button"
                  onClick={() => onJumpToNode?.(chip.otherNodeId)}
                  className="truncate max-w-[140px] hover:underline"
                  title={`Linked to ${chip.otherLabel}`}
                >
                  ↔ {chip.otherLabel}
                </button>
                <button
                  type="button"
                  onClick={() => onDisconnect(chip.connectorId)}
                  aria-label={`Remove connection to ${chip.otherLabel}`}
                  title="Remove connection"
                  className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full hover:bg-[#be5a38]/20 hover:text-[#be5a38]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer: timestamp + Edit + spatially separated two-step Delete */}
      <div className="flex items-center justify-between gap-2 border-t border-[#e5e1d7]/40 pt-2 mt-3 dark:border-[#27272a]/40 text-[10px] text-[#737970] dark:text-[#a1a1aa]">
        <span className="truncate">
          {new Date(node.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>

        {!editing && (
          confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false);
                  onDelete();
                }}
                className="rounded-md bg-[#be5a38] px-2 py-1 text-[10px] font-bold text-white min-h-[28px]"
              >
                Confirm delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-md border border-[#e5e1d7] px-2 py-1 text-[10px] font-semibold text-[#737970] dark:border-[#3f3f46] dark:text-[#a1a1aa] min-h-[28px]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openEdit}
                className="font-semibold hover:text-[#232f26] dark:hover:text-white px-1 py-0.5 min-h-[28px]"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="font-semibold text-[#be5a38] hover:underline px-1 py-0.5 min-h-[28px]"
              >
                Delete
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
