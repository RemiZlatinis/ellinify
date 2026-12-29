import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export type AlertTone = "info" | "success" | "warn" | "danger";

const TONE_ICONS: Record<AlertTone, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warn: TriangleAlert,
  danger: CircleX,
};

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  tone?: AlertTone;
  title?: ReactNode;
  /** Custom icon; pass `false` to hide it. */
  icon?: ReactNode | false;
  actions?: ReactNode;
}

export function Alert({ tone = "info", title, icon, actions, children, className, role, ...rest }: AlertProps) {
  const Icon = TONE_ICONS[tone];
  const resolvedRole = role ?? (tone === "danger" || tone === "warn" ? "alert" : "status");
  return (
    <div role={resolvedRole} className={cn("ui-alert", `ui-alert--${tone}`, className)} {...rest}>
      {icon !== false && (
        <span className="ui-alert__icon" aria-hidden="true">
          {icon ?? <Icon size={18} />}
        </span>
      )}
      <div className="ui-alert__content">
        {title != null && <p className="ui-alert__title">{title}</p>}
        {children != null && <div className="ui-alert__body">{children}</div>}
        {actions != null && <div className="ui-alert__actions">{actions}</div>}
      </div>
    </div>
  );
}
