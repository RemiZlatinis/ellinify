import { Alert, Button } from "@/components/ui";
import { el } from "@/i18n/el";
import type { DescribedError } from "@/lib/errorCopy";

export interface ErrorNoticeProps {
  error: DescribedError;
  onRetry?: () => void;
  /** True while the retry action runs; keeps the button visible but busy. */
  retryBusy?: boolean;
}

export function ErrorNotice({ error, onRetry, retryBusy = false }: ErrorNoticeProps) {
  return (
    <Alert
      tone="danger"
      title={error.title}
      actions={
        onRetry ? (
          <Button
            variant="secondary"
            size="sm"
            loading={retryBusy}
            disabled={retryBusy}
            onClick={onRetry}
          >
            {retryBusy ? el.common.loading : el.common.retry}
          </Button>
        ) : undefined
      }
    >
      <p>{error.message}</p>
      {error.hint ? <p>{error.hint}</p> : null}
      {error.detail ? (
        <details className="settings-error__details">
          <summary>{el.common.technicalDetails}</summary>
          <pre className="settings-error__detail-text">{error.detail}</pre>
        </details>
      ) : null}
    </Alert>
  );
}
