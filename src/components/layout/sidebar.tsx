"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AudioLines,
  FileText,
  LayoutDashboard,
  MessageSquareText,
  Mic,
  Search,
  Settings,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  PRIMARY_NAV_ITEMS,
  type NavIconName,
} from "@/lib/config/navigation";
import { cn } from "@/lib/utils/cn";

const ICON_MAP: Record<NavIconName, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  mic: Mic,
  sparkles: Sparkles,
  "file-text": FileText,
  search: Search,
  "message-square-text": MessageSquareText,
  activity: Activity,
  settings: Settings,
};

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const pathname = usePathname();

  const renderContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-surface border-r border-border">
      {/* Brand header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-5">
        <Link
          href="/"
          onClick={isMobile ? onClose : undefined}
          className="flex items-center gap-2.5 text-foreground"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
            <AudioLines className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-sm font-semibold tracking-tight">
              CastCraft
            </span>
            <span className="mt-1 text-[11px] font-medium text-foreground-subtle">
              Production Studio
            </span>
          </span>
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Primary navigation */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-2.5 pb-2 text-[11px] font-semibold tracking-wider text-foreground-subtle uppercase">
          Workspace
        </p>
        <ul className="space-y-1">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = ICON_MAP[item.icon];
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={isMobile ? onClose : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-accent-muted text-accent"
                      : "text-foreground-muted hover:bg-surface-muted hover:text-foreground"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      isActive
                        ? "text-accent"
                        : "text-foreground-subtle group-hover:text-foreground"
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Bottom workspace foundation status */}
      <div className="shrink-0 border-t border-border p-4">
        <div className="rounded-lg border border-border bg-surface-muted/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Production Ready
            </span>
            <Badge variant="success">Phase 8</Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-foreground-muted">
            Session auth, tenant isolation, security headers, and Vercel config active.
          </p>
          <Link
            href="/settings"
            onClick={isMobile ? onClose : undefined}
            className="mt-2.5 inline-flex text-xs font-medium text-accent hover:underline"
          >
            View configuration status
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col">
        {renderContent(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-foreground/30 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col shadow-xl">
            {renderContent(true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
