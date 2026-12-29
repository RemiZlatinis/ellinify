import { ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui";
import { el } from "@/i18n/el";
import { gameCopy } from "./copy";

export function SafetyPanel() {
  return (
    <Card
      role="region"
      aria-label={el.a11y.safetyPanel}
      variant="subtle"
      className="game-safety"
    >
      <div className="game-safety__heading">
        <span className="game-safety__icon" aria-hidden="true">
          <ShieldCheck size={20} />
        </span>
        <h2>{gameCopy.safety.heading}</h2>
      </div>
      <p className="game-safety__intro">{gameCopy.safety.intro}</p>
      <ul className="game-safety__list">
        {gameCopy.safety.bullets.map((bullet) => (
          <li key={bullet}>{bullet}</li>
        ))}
      </ul>
      <ul className="game-safety__notes">
        {gameCopy.safety.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </Card>
  );
}
