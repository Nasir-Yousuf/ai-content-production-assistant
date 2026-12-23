"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { getActiveNavItem } from "@/lib/config/navigation";

interface TopHeaderProps {
  onOpenMobileMenu: () => void;
}

export function TopHeader({ onOpenMobileMenu }: TopHeaderProps) {
  const pathname = usePathname();
  const activeItem = getActiveNavItem(pathname);

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-surface/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-surface/85 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground-muted hover:bg-surface-muted hover:text-foreground lg:hidden"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <Link
            href="/"
            className="hidden text-foreground-subtle hover:text-foreground sm:inline"
          >
            CastCraft
          </Link>
          <span
            className="hidden text-border-strong sm:inline"
            aria-hidden="true"
          >
            /
          </span>
          <span className="truncate font-medium text-foreground">
            {activeItem?.label ?? "Workspace"}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <Badge variant="neutral" className="hidden sm:inline-flex">
          Local Workspace
        </Badge>
        <Link
          href="/settings"
          className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground"
        >
          Environment
        </Link>
      </div>
    </header>
  );
}
