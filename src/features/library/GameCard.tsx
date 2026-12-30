import { useEffect, useRef, useState } from "react";
import { CircleArrowUp, Download, FolderOpen, RefreshCw } from "lucide-react";
import { Alert, Button, Card, CodeText, ProgressBar, StatusPill } from "@/components/ui";
import { el } from "@/i18n/el";
import type { ApiError, GameView, InstallStatus } from "@/lib/contracts";
import { gameArtFor } from "@/lib/gameArt";
import { normalizeApiError } from "@/lib/errors";
import { useApp } from "@/state";
import { libraryCopy } from "./copy";
import { ErrorAlert } from "./ErrorAlert";

type PendingAction = "choose" | "reset" | "candidate" | "update" | null;

export interface GameCardProps {
  game: GameView;
  onOpenGame: (gameId: string) => void;
}

interface PrimaryAction {
  label: string;
  disabled: boolean;
}

function primaryActionFor(status: InstallStatus): PrimaryAction {
  switch (status) {
    case "not_installed":
      return { label: el.common.install, disabled: false };
    case "update_available":
      return { label: el.common.update, disabled: false };
    case "needs_repair":
      return { label: el.common.repair, disabled: false };
    case "installed":
    case "legacy_installed":
    case "backup_damaged":
    case "interrupted":
    case "foreign_overlay":
      return { label: el.common.manage, disabled: false };
    case "unsupported":
      return { label: el.status.install.unsupported, disabled: true };
  }
}

export function GameCard({ game, onOpenGame }: GameCardProps) {
  const {
    busy,
    refreshingDetection,
    chooseManualFolder,
    setManualGameDir,
    clearManualGameDir,
    refreshDetection,
    updateGame,
    progress,
  } = useApp();

  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [resetNote, setResetNote] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  // After resetting a manual override its button unmounts; move focus to the
  // folder button that remains so keyboard users do not lose their place.
  const focusAfterResetRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (resetNote) focusAfterResetRef.current?.focus();
  }, [resetNote]);

  const mod = game.mods[0] ?? null;
  const installStatus: InstallStatus = mod?.installState.status ?? "not_installed";
  const title = game.titleEl || game.title;
  const install = game.install;
  const active = install.active;
  const locationStatus = install.status;
  const hasManual = install.manualPath !== null;
  const firstValidPath = install.detections.find((candidate) => candidate.valid)?.path ?? null;
  const effectiveSelectedPath =
    selectedPath !== null && install.detections.some((candidate) => candidate.path === selectedPath)
      ? selectedPath
      : firstValidPath;
  const selectedCandidate =
    install.detections.find((candidate) => candidate.path === effectiveSelectedPath) ?? null;
  const showChooser = install.detections.length > 1;

  const clearFeedback = () => {
    setActionError(null);
    setRefreshFailed(false);
    setResetNote(false);
  };

  const handleChooseFolder = async () => {
    clearFeedback();
    setPendingAction("choose");
    try {
      const result = await chooseManualFolder(game.id);
      if (!result.ok) setActionError(result.error);
    } catch (err) {
      setActionError(normalizeApiError(err));
    } finally {
      setPendingAction(null);
    }
  };

  const handleClearManual = async () => {
    clearFeedback();
    setPendingAction("reset");
    try {
      await clearManualGameDir(game.id);
      setResetNote(true);
    } catch (err) {
      setActionError(normalizeApiError(err));
    } finally {
      setPendingAction(null);
    }
  };

  const handleUseCandidate = async () => {
    if (effectiveSelectedPath === null) return;
    clearFeedback();
    setPendingAction("candidate");
    try {
      await setManualGameDir(game.id, effectiveSelectedPath);
    } catch (err) {
      setActionError(normalizeApiError(err));
    } finally {
      setPendingAction(null);
    }
  };

  const handleRefresh = async () => {
    clearFeedback();
    try {
      await refreshDetection();
    } catch {
      setRefreshFailed(true);
    }
  };

  const handleUpdate = async () => {
    clearFeedback();
    setPendingAction("update");
    try {
      await updateGame(game.id);
    } catch (err) {
      setActionError(normalizeApiError(err));
    } finally {
      setPendingAction(null);
    }
  };

  const chooseLoading = pendingAction === "choose";
  const resetLoading = pendingAction === "reset";
  const candidateLoading = pendingAction === "candidate";
  const updateLoading = pendingAction === "update";
  const cardProgress =
    updateLoading && progress && progress.gameId === game.id ? progress : null;
  const cardProgressPercent = cardProgress
    ? Math.min(100, Math.max(0, Math.round(cardProgress.percent)))
    : 0;

  const chooseDisabled = busy && !chooseLoading;
  const resetDisabled = busy && !resetLoading;
  const candidateDisabled =
    !selectedCandidate?.valid || (busy && !candidateLoading);

  const primaryAction = primaryActionFor(installStatus);
  const art = gameArtFor(game);
  const installedVersion = mod?.installState.installedVersion ?? null;

  const locationActions =
    locationStatus === "ok" || hasManual ? (
      <div className="library-card__location-actions">
        {locationStatus === "ok" ? (
          <Button
            ref={focusAfterResetRef}
            variant="ghost"
            size="sm"
            loading={chooseLoading}
            disabled={chooseDisabled}
            onClick={() => void handleChooseFolder()}
          >
            {el.common.changeFolder}
          </Button>
        ) : null}
        {hasManual ? (
          <Button
            variant="ghost"
            size="sm"
            loading={resetLoading}
            disabled={resetDisabled}
            onClick={() => void handleClearManual()}
          >
            {el.common.autoDetect}
          </Button>
        ) : null}
      </div>
    ) : null;

  return (
    <Card
      role="article"
      aria-label={`${el.a11y.gameCard}: ${title}`}
      className="library-card"
      padding="lg"
    >
      {art ? (
        <div className="library-card__banner">
          <img className="library-card__art" src={art} alt="" aria-hidden="true" />
          <StatusPill className="library-card__banner-status" status={installStatus}>
            {el.status.install[installStatus]}
          </StatusPill>
          {installStatus === "update_available" ? (
            <span className="library-card__update-badge">
              <CircleArrowUp size={14} aria-hidden="true" />
              {libraryCopy.updateBadge(mod?.version ?? "")}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="library-card__body">
      <div className="library-card__header">
        <div className="library-card__heading">
          <h2 className="library-card__title">{title}</h2>
          <p className="library-card__summary">{game.summaryEl}</p>
          {installedVersion !== null && installStatus !== "update_available" ? (
            <p className="library-card__version">
              {libraryCopy.installedVersionLine(installedVersion)}
            </p>
          ) : null}
        </div>
        {art ? null : (
          <StatusPill status={installStatus}>{el.status.install[installStatus]}</StatusPill>
        )}
      </div>

      <div className="library-card__location">
        {locationStatus === "ok" && active ? (
          <>
            <div className="library-card__path-row">
              <span className="library-card__source" aria-label={el.a11y.sourceBadge}>
                {libraryCopy.sourcePrefix} {el.status.source[active.source]}
              </span>
              <div className="library-card__path">
                <CodeText>{active.path}</CodeText>
              </div>
            </div>
            {hasManual ? (
              <p className="library-card__note">{libraryCopy.manualNote}</p>
            ) : null}
          </>
        ) : locationStatus === "invalid" ? (
          <div className="library-card__location-copy">
            <p className="library-card__path-line">{libraryCopy.invalidFolder}</p>
            <p className="library-card__helper">{libraryCopy.invalidFolderHelper}</p>
            {active ? (
              <div className="library-card__path">
                <CodeText>{active.path}</CodeText>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="library-card__location-copy">
            <p className="library-card__path-line">{libraryCopy.noFolder}</p>
            <p className="library-card__helper">{libraryCopy.noFolderHelper}</p>
          </div>
        )}

        {installStatus === "unsupported" ? (
          <p className="library-card__helper">{libraryCopy.unsupportedHelper}</p>
        ) : null}

        {locationActions}

        {resetNote ? (
          <p role="status" className="library-card__note">
            {libraryCopy.resetDone}
          </p>
        ) : null}

        {actionError ? <ErrorAlert error={actionError} /> : null}
        {refreshFailed ? <Alert tone="danger">{libraryCopy.refreshFailed}</Alert> : null}
      </div>

      {showChooser ? (
        <fieldset className="library-chooser">
          <legend className="library-chooser__title">{libraryCopy.candidatesTitle}</legend>
          <p className="library-chooser__body">{libraryCopy.candidatesBody}</p>
          <div className="library-chooser__options">
            {install.detections.map((candidate, index) => {
              const checked = effectiveSelectedPath === candidate.path;
              return (
                <label
                  key={`${candidate.path}-${candidate.source}-${index}`}
                  className="library-chooser__option"
                >
                  <input
                    type="radio"
                    name={`${game.id}-candidates`}
                    value={candidate.path}
                    checked={checked}
                    disabled={busy || candidateLoading}
                    onChange={() => setSelectedPath(candidate.path)}
                  />
                  <span className="library-chooser__option-body">
                    <CodeText wrap className="library-chooser__path">
                      {candidate.path}
                    </CodeText>
                    <span className="library-chooser__meta">
                      <span>
                        {libraryCopy.sourcePrefix} {el.status.source[candidate.source]}
                      </span>
                      <span>
                        {candidate.valid
                          ? libraryCopy.candidateValid
                          : libraryCopy.candidateInvalid}
                      </span>
                    </span>
                    {!candidate.valid && candidate.problems.length > 0 ? (
                      <ul className="library-chooser__problems">
                        {candidate.problems.map((problem) => (
                          <li key={problem}>{problem}</li>
                        ))}
                      </ul>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="library-chooser__actions">
            <Button
              size="sm"
              variant="secondary"
              loading={candidateLoading}
              disabled={candidateDisabled}
              onClick={() => void handleUseCandidate()}
            >
              {libraryCopy.candidateConfirm}
            </Button>
          </div>
        </fieldset>
      ) : null}

      {cardProgress ? (
        <div className="library-progress" role="status" aria-live="polite">
          <p className="library-progress__phase">
            {libraryCopy.updatePhaseLine(el.phases[cardProgress.phase], cardProgressPercent)}
          </p>
          <ProgressBar
            value={cardProgressPercent}
            label={libraryCopy.updateProgressLabel}
            showValue
          />
        </div>
      ) : null}

      <div className="library-card__footer">
        <ul className="library-card__chips">
          {game.platforms.map((platform) => (
            <li key={`platform-${platform}`} className="library-chip">
              {libraryCopy.platforms[platform]}
            </li>
          ))}
          {game.stores.map((store) => (
            <li key={`store-${store.store}`} className="library-chip">
              {el.status.store[store.store]}
            </li>
          ))}
        </ul>

        <div className="library-card__actions">
          {installStatus === "update_available" && locationStatus === "ok" ? (
            <>
              <Button
                variant="primary"
                icon={<Download size={16} />}
                loading={updateLoading}
                disabled={busy && !updateLoading}
                onClick={() => void handleUpdate()}
              >
                {updateLoading ? libraryCopy.updating : el.common.update}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => onOpenGame(game.id)}>
                {libraryCopy.manage}
              </Button>
            </>
          ) : installStatus === "unsupported" ? (
            <Button variant="primary" disabled>
              {primaryAction.label}
            </Button>
          ) : locationStatus !== "ok" ? (
            <Button
              ref={focusAfterResetRef}
              variant="primary"
              icon={<FolderOpen size={16} />}
              loading={chooseLoading}
              disabled={chooseDisabled}
              onClick={() => void handleChooseFolder()}
            >
              {el.common.chooseFolder}
            </Button>
          ) : (
            <Button variant="primary" disabled={busy} onClick={() => onOpenGame(game.id)}>
              {primaryAction.label}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={15} />}
            loading={refreshingDetection}
            disabled={busy && !refreshingDetection}
            onClick={() => void handleRefresh()}
          >
            {refreshingDetection ? libraryCopy.refreshingDetection : el.common.checkAgain}
          </Button>
          {locationStatus !== "ok" ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onOpenGame(game.id)}>
              {libraryCopy.details}
            </Button>
          ) : null}
        </div>
      </div>
      </div>
    </Card>
  );
}
