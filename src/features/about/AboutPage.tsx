import { ArrowLeft } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { el } from "@/i18n/el";
import { BrandMark } from "@/app/BrandMark";

export interface AboutPageProps {
  onBack: () => void;
}

/** Placeholder — replaced by A21 (About/Credits). */
export function AboutPage({ onBack }: AboutPageProps) {
  return (
    <section className="page" aria-labelledby="about-title">
      <div className="page-back">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
          {el.nav.back}
        </Button>
      </div>
      <div className="page-header">
        <div className="placeholder-stack">
          <BrandMark size={56} labelled />
          <h1 id="about-title">{el.nav.about}</h1>
        </div>
        <p>{el.app.subtitle}</p>
      </div>
      <Card>
        <p className="page-meta">Οι πληροφορίες, οι ευχαριστίες και οι άδειες θα εμφανιστούν εδώ.</p>
      </Card>
    </section>
  );
}
