import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { el } from "@/i18n/el";

export interface TechnicalDetailsProps {
  detail: string;
}

/** Expandable raw technical detail (monospace, never rendered as HTML). */
export function TechnicalDetails({ detail }: TechnicalDetailsProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="game-details">
      <button
        type="button"
        className="game-details__toggle"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={open ? "game-details__chevron game-details__chevron--open" : "game-details__chevron"}
        />
        <span>{el.common.technicalDetails}</span>
      </button>
      {open && (
        <pre className="game-details__text">
          <code>{detail}</code>
        </pre>
      )}
    </div>
  );
}
