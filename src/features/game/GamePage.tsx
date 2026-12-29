import { ArrowLeft } from "lucide-react";
import { Button, Card, CodeText } from "@/components/ui";
import { el } from "@/i18n/el";

export interface GamePageProps {
  gameId: string;
  onBack: () => void;
}

/** Placeholder — replaced by A20 (Game page & install flow). */
export function GamePage({ gameId, onBack }: GamePageProps) {
  return (
    <section className="page" aria-labelledby="game-title">
      <div className="page-back">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
          {el.nav.back}
        </Button>
      </div>
      <div className="page-header">
        <h1 id="game-title">Παιχνίδι</h1>
        <p>Η σελίδα του παιχνιδιού θα εμφανιστεί εδώ.</p>
      </div>
      <Card>
        <p className="page-meta">
          Αναγνωριστικό παιχνιδιού: <CodeText>{gameId}</CodeText>
        </p>
      </Card>
    </section>
  );
}
