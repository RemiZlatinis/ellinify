import { el } from "@/i18n/el";
import { cn } from "@/lib/cn";

export interface BrandMarkProps {
  size?: number;
  /** Set when the mark stands alone (no visible wordmark next to it). */
  labelled?: boolean;
  className?: string;
}

/** Inline mirror of assets/brand/logo-mark.svg so the app does not depend on asset paths. */
export function BrandMark({ size = 32, labelled = false, className }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      className={cn("brand-mark", className)}
      {...(labelled ? { role: "img", "aria-label": el.app.name } : { "aria-hidden": true })}
    >
      <rect width="128" height="128" rx="28" fill="#135A8A" />
      <path
        d="M 88 42 C 80 32 69 28 57 28 C 40 28 30 41 30 54 C 30 61 36 64 48 64 L 68 64 M 48 64 C 36 64 30 67 30 74 C 30 87 40 100 57 100 C 69 100 80 96 88 86"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="84" cy="64" r="8" fill="#D9A441" />
    </svg>
  );
}
