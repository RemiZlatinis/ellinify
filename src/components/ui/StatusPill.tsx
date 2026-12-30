import type { HTMLAttributes, ReactNode } from "react";
import type { InstallStatus } from "@/lib/contracts";
import { cn } from "@/lib/cn";

export type StatusPillTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

/** Tone per InstallStatus (labels come from `el.status.install`). */
export const installStatusTone: Record<InstallStatus, StatusPillTone> = {
  not_installed: "neutral",
  installed: "success",
  update_available: "warning",
  needs_repair: "warning",
  legacy_installed: "accent",
  backup_damaged: "danger",
  interrupted: "warning",
  foreign_overlay: "warning",
  unsupported: "neutral",
};

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusPillTone;
  /** Convenience: derive the tone from an InstallStatus (overrides `tone`). */
  status?: InstallStatus;
  /** Show the small leading status dot (default true). */
  dot?: boolean;
  icon?: ReactNode;
}

export function StatusPill({
  tone = "neutral",
  status,
  dot = true,
  icon,
  className,
  children,
  ...rest
}: StatusPillProps) {
  const resolvedTone = status ? installStatusTone[status] : tone;
  return (
    <span className={cn("ui-pill", `ui-pill--${resolvedTone}`, className)} {...rest}>
      {icon != null ? (
        <span className="ui-pill__icon" aria-hidden="true">
          {icon}
        </span>
      ) : dot ? (
        <span className="ui-pill__dot" aria-hidden="true" />
      ) : null}
      {children}
    </span>
  );
}
