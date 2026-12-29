import type { ReactNode } from "react";
import { Alert, CodeText } from "@/components/ui";
import { el } from "@/i18n/el";
import { describeError } from "@/lib/errors";

export interface ErrorAlertProps {
  error: unknown;
  title?: string;
  actions?: ReactNode;
}

/** Greek error block: title/message/hint from describeError + expandable technical detail. */
export function ErrorAlert({ error, title, actions }: ErrorAlertProps) {
  const desc = describeError(error);
  return (
    <Alert tone="danger" title={title ?? desc.title} actions={actions} className="library-error">
      <p>{desc.message}</p>
      <p>{desc.hint}</p>
      {desc.detail ? (
        <details className="library-details">
          <summary>{el.common.technicalDetails}</summary>
          <CodeText wrap>{desc.detail}</CodeText>
        </details>
      ) : null}
    </Alert>
  );
}
