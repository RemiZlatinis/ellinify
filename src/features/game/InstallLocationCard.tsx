import { FolderOpen, RotateCcw } from "lucide-react";
import { Alert, Button, Card, CodeText } from "@/components/ui";
import { el } from "@/i18n/el";
import type { GameInstallView } from "@/lib/contracts";
import type { DescribedError } from "@/lib/errors";
import { ErrorNotice } from "./ErrorNotice";
import { gameCopy } from "./copy";

export interface InstallLocationCardProps {
  installLocation: GameInstallView;
  updatingFolder: boolean;
  error: DescribedError | null;
  notice: string | null;
  onChooseFolder: () => void;
  onClearManual: () => void;
  onUseCandidate: (path: string) => void;
}

export function InstallLocationCard({
  installLocation,
  updatingFolder,
  error,
  notice,
  onChooseFolder,
  onClearManual,
  onUseCandidate,
}: InstallLocationCardProps) {
  const { active, manualPath, status, detections } = installLocation;
  const hasActive = active !== null;
  const validDetections = detections.filter((candidate) => candidate.valid);
  const showCandidates = validDetections.length > 1;
  const folderButtonLabel = updatingFolder
    ? gameCopy.location.busy
    : hasActive
      ? el.common.changeFolder
      : el.common.chooseFolder;

  return (
    <Card
      role="region"
      className="game-location"
      aria-labelledby="game-location-heading"
      padding="md"
    >
      <div className="game-location__bar">
        <h2 id="game-location-heading">{gameCopy.location.heading}</h2>

        <dl className="game-location__facts">
          <div className="game-location__fact">
            <dt>{el.common.source}</dt>
            <dd>{active ? el.status.source[active.source] : "—"}</dd>
          </div>
          <div className="game-location__fact game-location__fact--path">
            <dt>{el.common.path}</dt>
            <dd>
              {active ? (
                <CodeText wrap>{active.path}</CodeText>
              ) : (
                <span className="game-location__missing">{gameCopy.location.notFoundPath}</span>
              )}
            </dd>
          </div>
        </dl>

        <div className="game-location__actions">
          <Button
            variant={status === "ok" ? "ghost" : "primary"}
            size={status === "ok" ? "sm" : "md"}
            icon={<FolderOpen size={15} />}
            loading={updatingFolder}
            onClick={onChooseFolder}
          >
            {folderButtonLabel}
          </Button>
        </div>
      </div>

      {status === "not_found" && <p className="game-location__body">{gameCopy.location.notFoundBody}</p>}

      {status === "invalid" && (
        <Alert tone="warn" title={gameCopy.location.invalidBody}>
          {active && active.problems.length > 0 && (
            <ul className="game-location__problems">
              {active.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          <p>{gameCopy.location.validationHint}</p>
        </Alert>
      )}

      {manualPath !== null && (
        <div className="game-location__manual">
          <p className="game-muted">{gameCopy.location.manualNote}</p>
          <Button
            variant="ghost"
            size="sm"
            icon={<RotateCcw size={14} />}
            disabled={updatingFolder}
            onClick={onClearManual}
          >
            {el.common.autoDetect}
          </Button>
        </div>
      )}

      {notice && (
        <Alert tone="success" icon={false}>
          {notice}
        </Alert>
      )}
      {error && <ErrorNotice error={error} />}

      {showCandidates && (
        <section className="game-candidates" aria-labelledby="game-candidates-heading">
          <h3 id="game-candidates-heading">{gameCopy.location.candidates.title}</h3>
          <p className="game-muted">{gameCopy.location.candidates.body}</p>
          <ul className="game-candidates__list">
            {validDetections.map((candidate) => (
              <li key={candidate.path} className="game-candidates__item">
                <div className="game-candidates__info">
                  <CodeText wrap>{candidate.path}</CodeText>
                  <span className="game-muted">
                    {el.status.source[candidate.source]} · {gameCopy.location.candidates.valid}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={updatingFolder}
                  onClick={() => onUseCandidate(candidate.path)}
                >
                  {gameCopy.location.candidates.use}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}
