import { ArrowLeft } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { el } from "@/i18n/el";

export interface SettingsPageProps {
  onBack: () => void;
}

/** Placeholder — replaced by A21 (Settings). */
export function SettingsPage({ onBack }: SettingsPageProps) {
  return (
    <section className="page" aria-labelledby="settings-title">
      <div className="page-back">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
          {el.nav.back}
        </Button>
      </div>
      <div className="page-header">
        <h1 id="settings-title">{el.nav.settings}</h1>
        <p>Ρύθμισε φακέλους, κατάλογο και αρχεία της εφαρμογής.</p>
      </div>
      <Card>
        <p className="page-meta">Οι ρυθμίσεις θα εμφανιστούν εδώ.</p>
      </Card>
    </section>
  );
}
