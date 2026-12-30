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
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      className={cn("brand-mark", className)}
      {...(labelled ? { role: "img", "aria-label": el.app.name } : { "aria-hidden": true })}
    >
      <g fill="none">
        <g transform="translate(-81 0)">
          <path
            d="M 585 334 C 558 302, 520 288, 466 288 C 383 288, 328 342, 328 410 C 328 468, 368 511, 430 511 L 511 511 M 430 511 C 360 511, 326 560, 326 630 C 326 700, 382 735, 466 735 C 520 735, 558 721, 585 689"
            stroke="#F2EDE2"
            strokeWidth="59"
            strokeLinecap="butt"
            strokeLinejoin="round"
          />
        </g>
        <path
          d="M 515 556 L 599 640 L 784 455"
          stroke="#E6AE5C"
          strokeWidth="66"
          strokeLinecap="butt"
          strokeLinejoin="miter"
          strokeMiterlimit="10"
        />
      </g>
    </svg>
  );
}
