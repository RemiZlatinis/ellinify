import { Alert, Button } from "@/components/ui";
import { el } from "@/i18n/el";
import type { DescribedError } from "@/lib/errorCopy";

export interface ErrorNoticeProps {
  error: DescribedError;
  onRetry?: () => void;
}

export function ErrorNotice({ error, onRetry }: ErrorNoticeProps) {
  return (
    <Alert
      tone="danger"
      title={error.title}
      actions={
        onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {el.common.retry}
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
