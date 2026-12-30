import { useContext, useEffect, useRef, useState } from "react";
import { ArrowLeft, Gamepad2 } from "lucide-react";
import { Button, Card, CodeText, EmptyState, Skeleton, StatusPill, Alert } from "@/components/ui";
import { el } from "@/i18n/el";
import type {
  InstallMode,
  KnownPathKind,
  RestoreResultView,
} from "@/lib/contracts";
import { describeError, type DescribedError } from "@/lib/errors";
import { gameHeroFor } from "@/lib/gameArt";
import { AppStateContext, useGame } from "@/state";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorNotice } from "./ErrorNotice";
import { GameActions, type ConfirmKind } from "./GameActions";
import { InstallFlowDialog, type InstallFlowPhase } from "./InstallFlowDialog";
import { InstallLocationCard } from "./InstallLocationCard";
import { ModCard } from "./ModCard";
import { SafetyPanel } from "./SafetyPanel";
import { StyleChooser } from "./StyleChooser";
import { gameCopy } from "./copy";
import "./game.css";

export interface GamePageProps {
  gameId: string;
  onBack: () => void;
}

type RestoreFeedback =
  | { kind: "result"; result: RestoreResultView }
  | { kind: "error"; error: DescribedError };

const ARCHIVE_STATUSES = new Set(["not_installed", "needs_repair", "update_available"]);
const MANAGE_SECTION_STATUSES = new Set(["installed", "update_available", "needs_repair"]);

function KeptFilesList({ files }: { files: string[] }) {
  if (files.length === 0) return null;
  return (
    <>
      <p>{gameCopy.restore.keptFilesLabel}</p>
      <ul>
        {files.map((file) => (
          <li key={file}>
            <CodeText wrap>{file}</CodeText>
          </li>
        ))}
      </ul>
    </>
  );
}

function RestoreFeedbackAlert({ result }: { result: RestoreResultView }) {
  const partial = result.outcome === "partial" || result.keptBackup;
  if (partial) {
    return (
      <Alert tone="warn" title={gameCopy.restore.partialHeading}>
        <p>{gameCopy.restore.partialBody}</p>
        <KeptFilesList files={result.keptFiles} />
        {result.messageEl && result.messageEl !== gameCopy.restore.partialBody && (
          <p className="game-muted">{result.messageEl}</p>
        )}
        <p>{gameCopy.restore.partialNote}</p>
      </Alert>
    );
  }
  if (result.outcome === "nothing_to_restore") {
    return (
      <Alert tone="info" title={gameCopy.restore.nothingHeading}>
        <p>{result.messageEl || gameCopy.restore.nothingBody}</p>
      </Alert>
    );
  }
  if (result.keptFiles.length > 0) {
    return (
      <Alert tone="warn" title={gameCopy.restore.keptHeading}>
        <p>{gameCopy.restore.keptBody}</p>
        <KeptFilesList files={result.keptFiles} />
        <p>{gameCopy.restore.keptNote}</p>
      </Alert>
    );
  }
  return (
    <Alert tone="success" title={gameCopy.restore.restoredHeading}>
      <p>{result.messageEl || gameCopy.restore.restoredBody}</p>
    </Alert>
  );
}

function GamePageContent({ gameId, onBack }: GamePageProps) {
  const {
    game,
    mod,
    installLocation,
    installState,
    progress,
    restoring,
    updatingFolder,
    restoreResult,
    state,
    loading,
    actions,
    clearRestoreResult,
  } = useGame(gameId);

  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [installFlow, setInstallFlow] = useState<InstallFlowPhase>({ kind: "idle" });
  const [restoreFeedback, setRestoreFeedback] = useState<RestoreFeedback | null>(null);
  const [inlineError, setInlineError] = useState<DescribedError | null>(null);
  const [folderNotice, setFolderNotice] = useState<string | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<string | null>(null);
  const [restartingAdmin, setRestartingAdmin] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const flowRef = useRef<InstallFlowPhase>({ kind: "idle" });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRestoreResult();
    };
  }, [clearRestoreResult]);

  const updateFlow = (next: InstallFlowPhase) => {
    flowRef.current = next;
    setInstallFlow(next);
  };

  const backButton = (
    <div className="page-back">
      <Button
        variant="ghost"
        size="sm"
        icon={<ArrowLeft size={16} />}
        aria-label={el.a11y.backToLibrary}
        onClick={onBack}
      >
        {el.nav.back}
      </Button>
    </div>
  );

  if (!state && loading) {
    return (
      <section className="page game-page">
        {backButton}
        <div className="game-loading" role="status" aria-label={el.a11y.loading}>
          <Skeleton width="55%" height="2rem" />
          <Skeleton width="80%" height="1rem" />
          <Skeleton width="100%" height="8rem" radius="12px" />
          <p className="game-muted">{gameCopy.loading}</p>
        </div>
      </section>
    );
  }

  if (!game || !mod || !installLocation || !installState) {
    return (
      <section className="page game-page">
        {backButton}
        <EmptyState
          icon={<Gamepad2 size={28} />}
          title={gameCopy.notFound.title}
          description={gameCopy.notFound.body}
          action={
            <Button variant="primary" icon={<ArrowLeft size={16} />} onClick={onBack}>
              {el.nav.back}
            </Button>
          }
        />
      </section>
    );
  }

  const status = installState.status;
  const locationOk =
    installLocation.status === "ok" && installLocation.active?.valid === true;
  const styleIds = mod.styles.map((style) => style.id);
  const installedStyle =
    installState.installedStyle !== null && styleIds.includes(installState.installedStyle)
      ? installState.installedStyle
      : null;
  const effectiveStyle =
    selectedStyle !== null && styleIds.includes(selectedStyle)
      ? selectedStyle
      : (installedStyle ?? styleIds[0] ?? "");
  const showStyleChooser =
    mod.styles.length > 0 &&
    (status === "not_installed" ||
      status === "installed" ||
      status === "update_available" ||
      status === "needs_repair");
  const manageSectionMounted = MANAGE_SECTION_STATUSES.has(status);
  // A restore started from ManageSection clears that section when the status flips to
  // not_installed, so GamePage keeps the outcome notice visible in that case.
  const contextRestoreResult =
    restoreResult && restoreResult.gameId === gameId ? restoreResult : null;
  const showContextRestore =
    restoreFeedback === null && contextRestoreResult !== null && !manageSectionMounted;

  const handleChooseFolder = async () => {
    setInlineError(null);
    setFolderNotice(null);
    const result = await actions.chooseManualFolder(gameId);
    if (!mountedRef.current) return;
    if (!result.ok) setInlineError(describeError(result.error));
  };

  const handleClearManual = async () => {
    setInlineError(null);
    setFolderNotice(null);
    try {
      await actions.clearManualGameDir(gameId);
      if (mountedRef.current) setFolderNotice(gameCopy.location.autoDetectDone);
    } catch (err) {
      if (mountedRef.current) setInlineError(describeError(err));
    }
  };

  const handleUseCandidate = async (path: string) => {
    setInlineError(null);
    setFolderNotice(null);
    try {
      await actions.setManualGameDir(gameId, path);
    } catch (err) {
      if (mountedRef.current) setInlineError(describeError(err));
    }
  };

  const handleRefresh = async () => {
    setInlineError(null);
    try {
      await actions.refreshDetection();
    } catch (err) {
      if (mountedRef.current) setInlineError(describeError(err));
    }
  };

  const handleOpenPath = async (kind: KnownPathKind) => {
    setInlineError(null);
    try {
      await actions.openKnownPath(kind, gameId);
    } catch (err) {
      if (mountedRef.current) setInlineError(describeError(err));
    }
  };

  const startInstall = (mode: InstallMode = "overlay", styleId?: string) => {
    if (flowRef.current.kind === "running") return;
    clearRestoreResult();
    setRestoreFeedback(null);
    setInlineError(null);
    setFolderNotice(null);
    const style = styleId ?? effectiveStyle;
    const styleName = mod.styles.find((entry) => entry.id === style)?.nameEl ?? style;
    updateFlow({ kind: "running", mode, styleId: style, styleName });
    const arg = mode === "archive" ? "archive" : undefined;
    actions.install(gameId, arg, style).then(
      (result) => {
        if (mountedRef.current) updateFlow({ kind: "success", mode, styleId: style, styleName, result });
      },
      (err: unknown) => {
        if (mountedRef.current) {
          updateFlow({
            kind: "error",
            mode,
            styleId: style,
            styleName,
            error: describeError(err),
          });
        }
      },
    );
  };

  const handleSwitchStyle = () => {
    if (flowRef.current.kind === "running") return;
    const mode: InstallMode = installState.mode === "archive" ? "archive" : "overlay";
    startInstall(mode, effectiveStyle);
  };

  const closeInstallFlow = () => {
    if (flowRef.current.kind === "running") return;
    updateFlow({ kind: "idle" });
    setRestartError(null);
    actions.resetInstall();
  };

  const handleRetryInstall = () => {
    if (flowRef.current.kind === "error") {
      setRestartError(null);
      startInstall(flowRef.current.mode, flowRef.current.styleId);
    }
  };

  const handleChangeFolderFromError = () => {
    if (flowRef.current.kind === "running") return;
    updateFlow({ kind: "idle" });
    setRestartError(null);
    actions.resetInstall();
    void handleChooseFolder();
  };

  const handleRestartAsAdmin = async () => {
    if (restartingAdmin) return;
    setRestartingAdmin(true);
    setRestartError(null);
    try {
      await actions.restartAsAdmin();
    } catch (err) {
      if (mountedRef.current) {
        setRestartingAdmin(false);
        setRestartError(describeError(err).message);
      }
    }
  };

  const handleRestoreConfirm = async () => {
    setRestoreFeedback(null);
    setInlineError(null);
    try {
      const result = await actions.restore(gameId);
      if (!mountedRef.current) return;
      setConfirm(null);
      setRestoreFeedback({ kind: "result", result });
    } catch (err) {
      if (!mountedRef.current) return;
      setConfirm(null);
      setRestoreFeedback({ kind: "error", error: describeError(err) });
    }
  };

  const showArchive =
    mod.supportsArchiveMode && locationOk && ARCHIVE_STATUSES.has(status);

  const title = game.titleEl.trim() !== "" ? game.titleEl : game.title;
  const art = gameHeroFor(game);

  return (
    <section className="page game-page" aria-labelledby="game-title">
      {backButton}

      {art ? (
        <div className="game-hero">
          <img className="game-hero__art" src={art} alt="" aria-hidden="true" />
        </div>
      ) : null}

      <header className="game-header">
        <div className="game-header__main">
          <div className="game-header__top">
            <h1 id="game-title">{title}</h1>
            <div className="game-header__status">
              <StatusPill status={status}>{el.status.install[status]}</StatusPill>
            </div>
          </div>
          <p className="game-header__summary">{game.summaryEl}</p>
          <div className="game-chips">
            {game.platforms.map((platform) => (
              <span key={platform} className="game-chip">
                {gameCopy.platforms[platform]}
              </span>
            ))}
            {game.stores.map((store) => (
              <span key={store.store} className="game-chip">
                {el.status.store[store.store]}
              </span>
            ))}
          </div>
        </div>
      </header>

      {restoreFeedback?.kind === "result" && (
        <RestoreFeedbackAlert result={restoreFeedback.result} />
      )}
      {showContextRestore && contextRestoreResult && (
        <RestoreFeedbackAlert result={contextRestoreResult} />
      )}
      {restoreFeedback?.kind === "error" && <ErrorNotice error={restoreFeedback.error} />}

      <InstallLocationCard
        installLocation={installLocation}
        updatingFolder={updatingFolder}
        error={inlineError}
        notice={folderNotice}
        onChooseFolder={() => void handleChooseFolder()}
        onClearManual={() => void handleClearManual()}
        onUseCandidate={(path) => void handleUseCandidate(path)}
      />

      <div className="game-layout">
        <div className="game-layout__main">
          {showStyleChooser ? (
            <StyleChooser
              gameId={gameId}
              styles={mod.styles}
              selected={effectiveStyle}
              installedStyle={installedStyle}
              showSwitch={status === "installed"}
              switching={installFlow.kind === "running"}
              onSelect={setSelectedStyle}
              onSwitch={handleSwitchStyle}
            />
          ) : null}
          <SafetyPanel />

          {showArchive && (
            <details className="game-archive">
              <summary>{gameCopy.archive.summary}</summary>
              <div className="game-archive__body">
                <Alert tone="warn" icon={false}>
                  {gameCopy.archive.warning}
                </Alert>
                <Button
                  variant="secondary"
                  onClick={() => setConfirm("archive")}
                >
                  {gameCopy.archive.button}
                </Button>
              </div>
            </details>
          )}
        </div>

        <div className="game-layout__side">
          <GameActions
            gameId={gameId}
            status={status}
            installState={installState}
            locationStatus={installLocation.status}
            restoring={restoring}
            onInstall={(mode) => startInstall(mode, effectiveStyle)}
            onRequestConfirm={setConfirm}
            onChooseFolder={() => void handleChooseFolder()}
            onRefresh={() => void handleRefresh()}
            onOpenPath={(kind) => void handleOpenPath(kind)}
          />
        </div>
      </div>

      <ModCard mod={mod} />

      <InstallFlowDialog
        phase={installFlow}
        progress={progress}
        canRestartAsAdmin={state?.app.platform === "windows"}
        restartingAdmin={restartingAdmin}
        restartError={restartError}
        onRestartAsAdmin={() => void handleRestartAsAdmin()}
        onDone={closeInstallFlow}
        onRetry={handleRetryInstall}
        onChangeFolder={handleChangeFolderFromError}
        onClose={closeInstallFlow}
      />

      {confirm === "legacy" && (
        <ConfirmDialog
          open
          title={gameCopy.legacy.confirmTitle}
          body={gameCopy.legacy.confirmBody}
          confirmLabel={el.common.restore}
          busy={restoring}
          busyLabel={gameCopy.legacy.busy}
          onConfirm={() => void handleRestoreConfirm()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === "interrupted" && (
        <ConfirmDialog
          open
          title={gameCopy.interrupted.confirmTitle}
          body={gameCopy.interrupted.confirmBody}
          confirmLabel={el.common.restore}
          busy={restoring}
          busyLabel={gameCopy.legacy.busy}
          onConfirm={() => void handleRestoreConfirm()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === "archive" && (
        <ConfirmDialog
          open
          title={gameCopy.archive.confirmTitle}
          body={gameCopy.archive.confirmBody}
          confirmLabel={el.common.install}
          onConfirm={() => {
            setConfirm(null);
            startInstall("archive", effectiveStyle);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}

/**
 * Per-game page. Outside a provider (e.g. shell-only tests) it renders a static
 * header instead of crashing; the real app always wraps it in AppStateProvider.
 */
export function GamePage(props: GamePageProps) {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    return (
      <section className="page game-page">
        <div className="page-back">
          <Button
            variant="ghost"
            size="sm"
            icon={<ArrowLeft size={16} />}
            aria-label={el.a11y.backToLibrary}
            onClick={props.onBack}
          >
            {el.nav.back}
          </Button>
        </div>
        <div className="page-header">
          <h1>{gameCopy.fallback.title}</h1>
          <p>{gameCopy.fallback.body}</p>
        </div>
        <Card>
          <p className="page-meta">
            {gameCopy.fallback.idLabel} <CodeText>{props.gameId}</CodeText>
          </p>
        </Card>
      </section>
    );
  }
  return <GamePageContent {...props} />;
}
