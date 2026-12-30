import { Card, StatusPill } from "@/components/ui";
import { el } from "@/i18n/el";
import type { ModView } from "@/lib/contracts";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";
import { gameCopy } from "./copy";

export interface ModCardProps {
  mod: ModView;
}

const INSTALLED_STATUSES = new Set(["installed", "update_available", "needs_repair"]);

export function ModCard({ mod }: ModCardProps) {
  const { installState } = mod;
  const showInstalledInfo =
    INSTALLED_STATUSES.has(installState.status) && installState.installedVersion !== null;
  const installedStyleName =
    installState.installedStyle !== null
      ? (mod.styles.find((style) => style.id === installState.installedStyle)?.nameEl ??
        installState.installedStyle)
      : null;

  return (
    <Card role="region" aria-label={el.a11y.modCard} className="game-mod">
      <header className="game-mod__header">
        <div className="game-mod__title">
          <h2>{mod.nameEl}</h2>
          <p className="game-mod__summary">{mod.summaryEl}</p>
        </div>
        <StatusPill status={installState.status}>{el.status.install[installState.status]}</StatusPill>
      </header>

      <div className="game-mod__grid">
        <div className="game-mod__meta">
          <dl className="game-facts">
            <div className="game-facts__row">
              <dt>{el.common.version}</dt>
              <dd>{mod.version}</dd>
            </div>
            <div className="game-facts__row">
              <dt>{el.common.releaseDate}</dt>
              <dd>{formatDate(mod.releasedAt)}</dd>
            </div>
            <div className="game-facts__row">
              <dt>{el.common.size}</dt>
              <dd>{formatBytes(mod.sizeBytes)}</dd>
            </div>
          </dl>

          {showInstalledInfo && (
            <section className="game-installed" aria-label={gameCopy.mod.installedVersion}>
              <dl className="game-facts">
                <div className="game-facts__row">
                  <dt>{gameCopy.mod.installedVersion}</dt>
                  <dd>{installState.installedVersion}</dd>
                </div>
                <div className="game-facts__row">
                  <dt>{gameCopy.mod.mode}</dt>
                  <dd>{installState.mode ? el.status.mode[installState.mode] : "—"}</dd>
                </div>
                {installedStyleName !== null ? (
                  <div className="game-facts__row">
                    <dt>{gameCopy.mod.style}</dt>
                    <dd>{installedStyleName}</dd>
                  </div>
                ) : null}
                <div className="game-facts__row">
                  <dt>{gameCopy.mod.installedAt}</dt>
                  <dd>{formatDateTime(installState.installedAt)}</dd>
                </div>
              </dl>
            </section>
          )}
        </div>

        {mod.notesEl.length > 0 && (
          <section className="game-mod__section game-mod__notes">
            <h3>{el.common.notes}</h3>
            <ul className="game-mod__list">
              {mod.notesEl.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        )}

        {mod.changelogEl.length > 0 && (
          <section className="game-mod__section game-mod__changelog">
            <h3>{el.common.changelog}</h3>
            {mod.changelogEl.map((entry) => (
              <div key={`${entry.version}-${entry.date}`} className="game-changelog__entry">
                <h4>
                  {gameCopy.mod.changelogEntry
                    .replace("{{version}}", entry.version)
                    .replace("{{date}}", formatDate(entry.date))}
                </h4>
                {entry.itemsEl.length > 0 && (
                  <ul className="game-mod__list">
                    {entry.itemsEl.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </Card>
  );
}
