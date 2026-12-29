import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SpinnerProps {
  size?: number;
  /** When set, the spinner is announced as a status; otherwise it is decorative. */
  label?: string;
  className?: string;
}

export function Spinner({ size = 18, label, className }: SpinnerProps) {
  if (label) {
    return (
      <span role="status" aria-label={label} className={cn("ui-spinner", className)}>
        <LoaderCircle size={size} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={cn("ui-spinner", className)}>
      <LoaderCircle size={size} aria-hidden="true" />
    </span>
  );
}
