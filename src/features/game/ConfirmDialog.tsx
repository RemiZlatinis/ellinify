import { useId } from "react";
import { Button, Dialog } from "@/components/ui";
import { el } from "@/i18n/el";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  tone?: "primary" | "danger";
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = el.common.cancel,
  busy = false,
  busyLabel,
  tone = "primary",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const bodyId = useId();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      className="game-confirm"
      dismissible={!busy}
      busy={busy}
      describedBy={bodyId}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={tone} loading={busy} onClick={onConfirm}>
            {busy && busyLabel ? busyLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <p id={bodyId} className="game-confirm__body">
        {body}
      </p>
      {busy && busyLabel ? (
        <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {busyLabel}
        </p>
      ) : null}
    </Dialog>
  );
}
