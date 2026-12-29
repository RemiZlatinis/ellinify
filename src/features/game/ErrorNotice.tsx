import type { ReactNode } from "react";
import { Alert } from "@/components/ui";
import type { DescribedError } from "@/lib/errors";
import { TechnicalDetails } from "./TechnicalDetails";

export interface ErrorNoticeProps {
  error: DescribedError;
  title?: ReactNode;
}

/** Inline Greek error block (title, message, hint and optional technical detail). */
export function ErrorNotice({ error, title }: ErrorNoticeProps) {
  return (
    <Alert tone="danger" title={title ?? error.title}>
      <p>{error.message}</p>
      <p className="game-error__hint">{error.hint}</p>
      {error.detail && <TechnicalDetails detail={error.detail} />}
    </Alert>
  );
}
