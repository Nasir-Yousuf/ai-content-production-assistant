import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { getCurrentSession } from "@/lib/auth";

interface ProtectedPageGateProps {
  children: ReactNode;
  nextPath: string;
}

async function SessionCheck({ children, nextPath }: ProtectedPageGateProps) {
  const session = await getCurrentSession();
  if (!session) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  return <>{children}</>;
}

/**
 * Server-side route protection wrapper compatible with Next.js 16 `cacheComponents`.
 * Redirects unauthenticated visitors to `/login` before streaming protected content.
 */
export function ProtectedPageGate({
  children,
  nextPath,
}: ProtectedPageGateProps) {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-border bg-surface p-10 text-center text-sm text-foreground-muted">
          Verifying session...
        </div>
      }
    >
      <SessionCheck nextPath={nextPath}>{children}</SessionCheck>
    </Suspense>
  );
}
