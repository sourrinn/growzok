"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AppSidebar from "@/components/AppSidebar";
import CommandPalette from "@/components/CommandPalette";
import MobileBottomNav from "@/components/MobileBottomNav";

import { useSession } from "next-auth/react";

interface Props {
  userLabel?: string;
  secondarySidebar?: React.ReactNode;
  /** Breakpoint where secondarySidebar docks beside the primary sidebar. Default "md" preserves AdminPortalView. */
  secondarySidebarBreakpoint?: "md" | "lg";
  /** Whether to include secondarySidebar inside the global mobile hamburger drawer. Default true preserves AdminPortalView. */
  showSecondaryInMobileDrawer?: boolean;
  children: React.ReactNode;
}

export default function AppShell({
  userLabel = "Workspace",
  secondarySidebar,
  secondarySidebarBreakpoint = "md",
  showSecondaryInMobileDrawer = true,
  children,
}: Props) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  useSession();

  useEffect(() => {
    const saved = localStorage.getItem("growzok_sidebar_collapsed");
    if (saved !== null) {
      setIsCollapsed(saved === "true");
    }
  }, []);

  // Lock body scroll and support Escape key when mobile drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("growzok_sidebar_collapsed", String(next));
      return next;
    });
  };

  const secondaryDockClass =
    secondarySidebarBreakpoint === "lg"
      ? `hidden lg:fixed lg:inset-y-0 lg:flex lg:flex-col z-20 transition-all duration-300 ${
          isCollapsed ? "lg:left-16" : "lg:left-64"
        }`
      : `hidden md:fixed md:inset-y-0 md:flex md:flex-col z-20 transition-all duration-300 ${
          isCollapsed ? "md:left-16" : "md:left-64"
        }`;

  const mainPaddingClass = secondarySidebar
    ? secondarySidebarBreakpoint === "lg"
      ? isCollapsed
        ? "md:pl-16 lg:pl-[19rem]" // md: primary only; lg: 4rem + 15rem (w-60)
        : "md:pl-64 lg:pl-[31rem]" // md: primary only; lg: 16rem + 15rem (w-60)
      : isCollapsed
        ? "md:pl-[19rem]" // 4rem (w-16) + 15rem (w-60)
        : "md:pl-[31rem]" // 16rem (w-64) + 15rem (w-60)
    : isCollapsed
      ? "md:pl-16"
      : "md:pl-64";

  return (
    <div className="min-h-screen bg-[#fbf9f5]/50 dark:bg-[#09090b]">
      {/* Primary Fixed Left Sidebar */}
      <div
        className={`hidden md:fixed md:inset-y-0 md:flex md:flex-col z-30 transition-all duration-300 ${
          isCollapsed ? "md:w-16" : "md:w-64"
        }`}
      >
        <AppSidebar
          userLabel={userLabel}
          isCollapsed={isCollapsed}
          onToggleCollapse={toggleCollapse}
        />
      </div>

      {/* Secondary Fixed Sub-Sidebar (Attached to the right of primary sidebar) */}
      {secondarySidebar && (
        <div className={secondaryDockClass}>
          {secondarySidebar}
        </div>
      )}

      {/* Mobile Top Navigation Bar (Left: Menu, Center: Branding, Right: Profile) */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-[#e5e1d7] bg-[#fbf9f5]/90 dark:border-[#27272a] dark:bg-[#09090b]/90 px-4 py-2.5 backdrop-blur-md md:hidden">
        {/* Left: Menu Toggle Button (Icon-Only Hamburger) */}
        <button
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e5e1d7] bg-white text-[#232f26] dark:border-[#27272a] dark:bg-[#18181b] dark:text-[#f4f4f5] shadow-xs active:scale-95 transition-all shrink-0"
          aria-label="Toggle menu"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
            {mobileMenuOpen ? (
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" strokeLinejoin="round" />
            )}
          </svg>
        </button>

        {/* Center: Branding */}
        <Link href="/" className="flex items-center">
          <span className="font-display text-lg font-bold tracking-tight text-[#232f26] dark:text-[#f4f4f5]">
            Growzok
          </span>
        </Link>

        {/* Right: Profile Account Tab (Light theme, Profile SVG symbol, No text) */}
        <Link
          href="/account"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e5e1d7] bg-white text-[#232f26] dark:border-[#27272a] dark:bg-[#18181b] dark:text-[#f4f4f5] shadow-xs active:scale-95 transition-all shrink-0"
          aria-label="Profile Account Settings"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </Link>
      </div>

      {/* Mobile Menu Slide-Over Drawer with backdrop */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation Menu">
          {/* Semi-transparent backdrop — tap to close */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          {/* Slide-in panel from left */}
          <div className="absolute inset-y-0 left-0 z-10 w-72 max-w-[85vw] flex flex-col bg-[#fbf9f5] dark:bg-[#18181b] shadow-2xl animate-slide-in-left">
            <div className="flex justify-end p-3 border-b border-[#e5e1d7] dark:border-[#27272a]">
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-[#737970] dark:text-[#a1a1aa] hover:bg-[#e5e1d7]/40 dark:hover:bg-[#27272a]"
              >
                ✕ Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-4 p-3">
              <AppSidebar userLabel={userLabel} isCollapsed={false} />
              {secondarySidebar && showSecondaryInMobileDrawer && (
                <div className="border-t border-[#e5e1d7] dark:border-[#27272a] pt-4">
                  {secondarySidebar}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area (Dynamic padding matching primary + secondary sidebar states) */}
      <div className={`transition-all duration-300 ${mainPaddingClass}`}>
        <main className="mx-auto max-w-7xl px-4 py-5 sm:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {/* Global Ctrl+K Command Palette */}
      <CommandPalette />

      {/* Fixed Mobile Bottom Navigation (Icon-Only, Excludes Admin) */}
      <MobileBottomNav />
    </div>
  );
}
