"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { getActiveNavItem } from "@/lib/config/navigation";

interface TopHeaderProps {
  onOpenMobileMenu: () => void;
}

interface HeaderUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
}

export function TopHeader({ onOpenMobileMenu }: TopHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const activeItem = getActiveNavItem(pathname);
  const [user, setUser] = useState<HeaderUser | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setUser(null);
          return;
        }
        const json = await res.json().catch(() => null);
        setUser(json?.data?.user ?? null);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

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
            {activeItem?.label ??
              (pathname === "/login"
                ? "Sign In"
                : pathname === "/register"
                  ? "Create Account"
                  : "Workspace")}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {user ? (
          <>
            <Badge variant="neutral" className="hidden sm:inline-flex">
              {user.name}
            </Badge>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </>
        ) : (
          <>
            <Link
              href="/login"
              className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="hidden h-8 items-center rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover sm:inline-flex"
            >
              Register
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
