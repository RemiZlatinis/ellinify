import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface CodeTextProps extends HTMLAttributes<HTMLElement> {
  children: string;
  /** Allow wrapping (long paths in lists) instead of single-line ellipsis. */
  wrap?: boolean;
}

export function CodeText({ children, wrap = false, className, title, ...rest }: CodeTextProps) {
  return (
    <code className={cn("ui-code", wrap && "ui-code--wrap", className)} title={title ?? children} {...rest}>
      {children}
    </code>
  );
}
