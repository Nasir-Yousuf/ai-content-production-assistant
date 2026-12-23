import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils/cn";

export type BadgeVariant =
  | "neutral"
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "outline";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const BADGE_VARIANT_STYLES: Record<BadgeVariant, string> = {
  neutral: "bg-surface-muted text-foreground-muted border-transparent",
  accent: "bg-accent-muted text-accent border-accent-border",
  success: "bg-success-muted text-success border-success-border",
  warning: "bg-warning-muted text-warning border-warning-border",
  danger: "bg-danger-muted text-danger border-danger-border",
  outline: "bg-transparent text-foreground-muted border-border-strong",
};

export function Badge({
  className,
  variant = "neutral",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        BADGE_VARIANT_STYLES[variant],
        className
      )}
      {...props}
    />
  );
}
