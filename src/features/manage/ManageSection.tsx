import { Card, CodeText } from "@/components/ui";
import { el } from "@/i18n/el";

export interface ManageSectionProps {
  gameId: string;
}

/** Placeholder — replaced by A21 (Manage/restore). */
export function ManageSection({ gameId }: ManageSectionProps) {
  return (
    <Card>
      <div className="placeholder-stack">
        <h2>{el.common.manage}</h2>
        <p>
          Οι επιλογές διαχείρισης για το παιχνίδι <CodeText>{gameId}</CodeText> θα εμφανιστούν εδώ.
        </p>
      </div>
    </Card>
  );
}
