"use client";

import { useEffect } from "react";

interface SessionsDrawerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export default function SessionsDrawer({ open, onClose, children }: SessionsDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Thought Sessions"
    >
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="absolute inset-y-0 right-0 w-80 max-w-[90vw] bg-[#fbf9f5] dark:bg-[#121215] shadow-2xl border-l border-[#e5e1d7] dark:border-[#27272a] flex flex-col">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[#e5e1d7] dark:border-[#27272a]">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#737970] dark:text-[#a1a1aa]">
            Switch Session
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#737970] hover:bg-[#e5e1d7]/40 dark:text-[#a1a1aa] dark:hover:bg-[#27272a] min-h-[36px]"
            aria-label="Close sessions drawer"
          >
            ✕ Close
          </button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col">
          {children}
        </div>
      </div>
    </div>
  );
}
