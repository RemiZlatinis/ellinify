import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type CardVariant = "default" | "subtle";
export type CardPadding = "md" | "lg";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { variant = "default", padding = "lg", className, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn("ui-card", `ui-card--${variant}`, `ui-card--pad-${padding}`, className)}
      {...rest}
    />
  );
});
