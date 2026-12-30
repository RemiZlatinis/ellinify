import { useContext, useId } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { BrandMark } from "@/app/BrandMark";
import { Button, Card } from "@/components/ui";
import { el } from "@/i18n/el";
import { AppStateContext } from "@/state";
import {
  BITSTREAM_VERA_LICENSE,
  GITHUB_URL,
  LICENSE_URL,
  creditItems,
  disclaimerParagraphs,
  thirdPartyLines,
} from "./content/credits";
import { aboutCopy } from "./copy";
import "./about.css";

export interface AboutPageProps {
  onBack: () => void;
}

export function AboutPage({ onBack }: AboutPageProps) {
  const ctx = useContext(AppStateContext);
  const version = ctx?.state?.app.version || "0.1.4";
  const appName = ctx?.state?.app.name || el.app.name;
  const subtitle = ctx?.state?.app.subtitleEl || el.app.subtitle;
  const externalLinkHintId = useId();

  return (
    <section className="page about-page" aria-labelledby="about-title">
      <div className="page-back">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
          {el.nav.back}
        </Button>
      </div>

      <div className="page-header">
        <h1 id="about-title">{aboutCopy.title}</h1>
      </div>

      <Card>
        <header className="about-hero">
          <BrandMark size={72} labelled />
          <div className="about-hero__copy">
            <h2 className="about-hero__name">{appName}</h2>
            <p className="about-hero__subtitle">{subtitle}</p>
            <p className="about-hero__tagline">{el.app.tagline}</p>
            <p className="about-hero__version">{aboutCopy.versionLine(version)}</p>
          </div>
        </header>
        <p className="about-intro">{aboutCopy.intro}</p>
        <span id={externalLinkHintId} className="visually-hidden">
          {el.a11y.externalLink}
        </span>
        <div className="about-links">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-describedby={externalLinkHintId}
          >
            {aboutCopy.sourceCode}
            <ExternalLink size={15} aria-hidden="true" />
          </a>
        </div>
      </Card>

      <Card>
        <section className="about-section" aria-labelledby="about-license-heading">
          <h2 id="about-license-heading">{aboutCopy.licenseHeading}</h2>
          <p>{aboutCopy.licenseBody}</p>
          <div className="about-links">
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={externalLinkHintId}
            >
              {aboutCopy.licenseLink}
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
      </Card>

      <Card>
        <section className="about-section" aria-labelledby="about-credits-heading">
          <h2 id="about-credits-heading">{aboutCopy.creditsHeading}</h2>
          <ul className="about-credits">
            {creditItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </Card>

      <Card>
        <section className="about-section" aria-labelledby="about-disclaimer-heading">
          <h2 id="about-disclaimer-heading">{aboutCopy.disclaimerHeading}</h2>
          {disclaimerParagraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      </Card>

      <Card>
        <section className="about-section" aria-labelledby="about-third-party-heading">
          <h2 id="about-third-party-heading">{aboutCopy.thirdPartyHeading}</h2>
          <p>{aboutCopy.thirdPartyIntro}</p>
          <ul className="about-credits">
            {thirdPartyLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <details className="about-details">
            <summary>{aboutCopy.fullNoticesSummary}</summary>
            <div className="about-details__body">
              <h3>{aboutCopy.licenseTitle}</h3>
              <pre className="about-license-text">{BITSTREAM_VERA_LICENSE}</pre>
            </div>
          </details>
        </section>
      </Card>

      <p className="about-no-telemetry">{el.app.noTelemetry}</p>
    </section>
  );
}
