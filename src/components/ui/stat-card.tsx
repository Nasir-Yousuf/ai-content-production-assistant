import type { LucideIcon } from "lucide-react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

export interface StatCardProps {
  label: string;
  value: string;
  meta: string;
  icon: LucideIcon;
  tone?: "default" | "accent" | "success" | "warning";
  className?: string;
}

const ICON_TONE_STYLES: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "bg-surface-muted text-foreground-muted",
  accent: "bg-accent-muted text-accent",
  success: "bg-success-muted text-success",
  warning: "bg-warning-muted text-warning",
};

export function StatCard({
  label,
  value,
  meta,
  icon: Icon,
  tone = "default",
  className,
}: StatCardProps) {
  return (
    <Card className={cn("p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground-muted">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {value}
          </p>
        </div>
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            ICON_TONE_STYLES[tone]
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
      <p className="mt-3 text-xs text-foreground-subtle">{meta}</p>
    </Card>
  );
}
