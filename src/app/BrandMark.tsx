import owlMark from "../../assets/brand/logo-mark-256.png";
import { el } from "@/i18n/el";
import { cn } from "@/lib/cn";

export interface BrandMarkProps {
  size?: number;
  /** Set when the mark stands alone (no visible wordmark next to it). */
  labelled?: boolean;
  className?: string;
}

/** App mark: owl emblem badge from assets/brand/logo-mark-256.png. */
export function BrandMark({ size = 32, labelled = false, className }: BrandMarkProps) {
  return (
    <img
      src={owlMark}
      width={size}
      height={size}
      className={cn("brand-mark", className)}
      decoding="async"
      {...(labelled ? { alt: el.app.name } : { alt: "", "aria-hidden": true })}
    />
  );
}
