import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { el } from "@/i18n/el";
import { cn } from "@/lib/cn";
import { IconButton } from "./IconButton";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (node) =>
      !node.hasAttribute("hidden") &&
      node.getAttribute("aria-hidden") !== "true" &&
      node.getAttribute("aria-disabled") !== "true" &&
      !node.closest("[hidden], [inert]"),
  );
}

function isDisabled(element: HTMLElement): boolean {
  return element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
}

function canRestoreFocus(element: HTMLElement): boolean {
  if (!document.contains(element)) return false;
  if (element.closest("[hidden], [inert]")) return false;
  return !isDisabled(element);
}

// Stacked dialogs share one scroll lock and only the topmost one handles Escape/Tab/focus.
const openDialogs: symbol[] = [];
let overflowBeforeLock: string | null = null;

function lockBody(token: symbol): void {
  if (openDialogs.length === 0) {
    overflowBeforeLock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openDialogs.push(token);
}

function unlockBody(token: symbol): void {
  const index = openDialogs.indexOf(token);
  if (index >= 0) openDialogs.splice(index, 1);
  if (openDialogs.length === 0 && overflowBeforeLock !== null) {
    document.body.style.overflow = overflowBeforeLock;
    overflowBeforeLock = null;
  }
}

function isTopDialog(token: symbol): boolean {
  return openDialogs[openDialogs.length - 1] === token;
}

export type DialogSize = "sm" | "md" | "lg";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: DialogSize;
  /** When false: no close button, no Esc close, no backdrop close (e.g. install progress). */
  dismissible?: boolean;
  /** Defaults to `dismissible`. */
  closeOnBackdrop?: boolean;
  /** Optional element to focus on open instead of the first footer/body control. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Optional id(s) of elements that describe the dialog (sets `aria-describedby`). */
  describedBy?: string;
  /** Marks the dialog busy and keeps focus inside when its focused control becomes disabled. */
  busy?: boolean;
  className?: string;
  bodyClassName?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
  dismissible = true,
  closeOnBackdrop,
  initialFocusRef,
  describedBy,
  busy = false,
  className,
  bodyClassName,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const tokenRef = useRef<symbol | null>(null);
  if (tokenRef.current === null) {
    tokenRef.current = Symbol("dialog");
  }
  const token: symbol = tokenRef.current;
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;
  const shouldCloseOnBackdrop = closeOnBackdrop ?? dismissible;

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const active = document.activeElement;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    lockBody(token);

    const explicit = initialFocusRef?.current;
    const body = panel.querySelector<HTMLElement>(".ui-dialog__body");
    const footer = panel.querySelector<HTMLElement>(".ui-dialog__footer");
    // Prefer footer actions so error/confirm dialogs land on a safe action instead of an
    // inline control such as the technical-details toggle.
    const target =
      (explicit && panel.contains(explicit) ? explicit : null) ??
      (footer ? getFocusable(footer)[0] : undefined) ??
      (body ? getFocusable(body)[0] : undefined) ??
      getFocusable(panel)[0] ??
      panel;
    target.focus();

    const handleFocusIn = (event: FocusEvent) => {
      if (!isTopDialog(token)) return;
      const currentPanel = panelRef.current;
      if (!currentPanel) return;
      if (event.target instanceof Node && currentPanel.contains(event.target)) return;
      const fallback = getFocusable(currentPanel)[0] ?? currentPanel;
      fallback.focus();
    };
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      unlockBody(token);
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous && canRestoreFocus(previous)) {
        previous.focus();
      } else if (openDialogs.length === 0) {
        const fallback = document.querySelector<HTMLElement>("#main-content, main");
        fallback?.focus();
      }
    };
  }, [open, initialFocusRef, token]);

  useEffect(() => {
    if (!open || !busy) return;
    const panel = panelRef.current;
    if (!panel) return;
    const active = document.activeElement;
    if (
      !(active instanceof HTMLElement) ||
      !panel.contains(active) ||
      isDisabled(active)
    ) {
      panel.focus();
    }
  }, [open, busy]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopDialog(token)) return;
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (event.isComposing || event.keyCode === 229) return;
        if (dismissibleRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== "Tab") return;

      const panel = panelRef.current;
      if (!panel) return;
      const focusable = getFocusable(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === panel || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || active === panel || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, token]);

  if (!open) return null;

  return createPortal(
    <div
      className="ui-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        if (event.target === event.currentTarget && shouldCloseOnBackdrop) {
          // Stop the browser's mousedown focus change from stealing the restored focus.
          event.preventDefault();
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy || undefined}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={cn("ui-dialog", `ui-dialog--${size}`, className)}
      >
        <div className="ui-dialog__header">
          <h2 id={titleId} className="ui-dialog__title">
            {title}
          </h2>
          {dismissible && (
            <IconButton label={el.a11y.closeDialog} size="sm" onClick={() => onCloseRef.current()}>
              <X size={18} />
            </IconButton>
          )}
        </div>
        {children != null && <div className={cn("ui-dialog__body", bodyClassName)}>{children}</div>}
        {footer != null && <div className="ui-dialog__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
