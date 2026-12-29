import { Card, EmptyState } from "@/components/ui";
import { el } from "@/i18n/el";

export interface LibraryPageProps {
  onOpenGame: (gameId: string) => void;
}

/** Placeholder — replaced by A19 (Library screen). */
export function LibraryPage(_props: LibraryPageProps) {
  return (
    <section className="page" aria-labelledby="library-title">
      <div className="page-header">
        <h1 id="library-title">{el.nav.library}</h1>
        <p>Τα παιχνίδια σου, στα ελληνικά.</p>
      </div>
      <Card>
        <EmptyState
          title="Η βιβλιοθήκη θα εμφανιστεί εδώ"
          description="Η λίστα με τα παιχνίδια και τις μεταφράσεις θα προστεθεί στην επόμενη φάση."
        />
      </Card>
    </section>
  );
}
