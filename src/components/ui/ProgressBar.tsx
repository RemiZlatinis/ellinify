import { cn } from "@/lib/cn";

export interface ProgressBarProps {
  /** Progress in percent (0–100). Values outside the range are clamped. */
  value: number;
  /** Accessible name for the progress bar. */
  label: string;
  showValue?: boolean;
  valueText?: string;
  tone?: "primary" | "success";
  className?: string;
}

export function ProgressBar({
  value,
  label,
  showValue = false,
  valueText,
  tone = "primary",
  className,
}: ProgressBarProps) {
  const clamped = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const rounded = Math.round(clamped);
  return (
    <div className={cn("ui-progress", className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-valuetext={valueText ?? `${rounded}%`}
        className={cn("ui-progress__track", `ui-progress__track--${tone}`)}
      >
        <div className="ui-progress__fill" style={{ width: `${clamped}%` }} />
      </div>
      {showValue && (
        <span className="ui-progress__value" aria-hidden="true">
          {rounded}%
        </span>
      )}
    </div>
  );
}
