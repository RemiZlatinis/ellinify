import { useId } from "react";
import { Check, Circle, LoaderCircle, Shield } from "lucide-react";
import { Alert, Button, Dialog, ProgressBar } from "@/components/ui";
import { el } from "@/i18n/el";
import type {
  InstallMode,
  InstallProgressEvent,
  InstallResultView,
  ProgressPhase,
} from "@/lib/contracts";
import type { DescribedError } from "@/lib/errors";
import { formatBytes } from "@/lib/format";
import { CheckSummary } from "./CheckSummary";
import { TechnicalDetails } from "./TechnicalDetails";
import { gameCopy } from "./copy";

export type InstallFlowPhase =
  | { kind: "idle" }
  | { kind: "running"; mode: InstallMode; styleId: string; styleName: string }
  | { kind: "success"; mode: InstallMode; styleId: string; styleName: string; result: InstallResultView }
  | {
      kind: "error";
      mode: InstallMode;
      styleId: string;
      styleName: string;
      error: DescribedError;
    };

const MAIN_PHASES: readonly Exclude<ProgressPhase, "done" | "failed">[] = [
  "preparing",
  "downloading",
  "verifying",
  "extracting",
  "installing",
  "finalizing",
];

function clampPercent(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function phaseState(
  phase: ProgressPhase,
  index: number,
): "complete" | "active" | "pending" {
  if (phase === "done") return "complete";
  if (phase === "failed") return "pending";
  const activeIndex = MAIN_PHASES.indexOf(phase as Exclude<ProgressPhase, "done" | "failed">);
  if (activeIndex < 0) return "pending";
  if (index < activeIndex) return "complete";
  if (index === activeIndex) return "active";
  return "pending";
}

export interface InstallFlowDialogProps {
  phase: InstallFlowPhase;
  progress: InstallProgressEvent | null;
  canRestartAsAdmin?: boolean;
  restartingAdmin?: boolean;
  restartError?: string | null;
  onRestartAsAdmin?: () => void;
  onDone: () => void;
  onRetry: () => void;
  onChangeFolder: () => void;
  onClose: () => void;
}

export function InstallFlowDialog({
  phase,
  progress,
  canRestartAsAdmin = false,
  restartingAdmin = false,
  restartError = null,
  onRestartAsAdmin,
  onDone,
  onRetry,
  onChangeFolder,
  onClose,
}: InstallFlowDialogProps) {
  const errorSummaryId = useId();
  if (phase.kind === "idle") return null;

  if (phase.kind === "running") {
    const title = phase.mode === "archive" ? gameCopy.install.archiveTitle : gameCopy.install.overlayTitle;
    const currentPhase: ProgressPhase = progress?.phase ?? "preparing";
    const percent = clampPercent(progress?.percent);
    const message =
      progress?.messageEl && progress.messageEl.trim() !== ""
        ? progress.messageEl
        : gameCopy.install.phaseMessages[currentPhase];
    const downloaded = progress?.downloadedBytes ?? null;
    const total = progress?.totalBytes ?? null;

    return (
      <Dialog key="running" open onClose={onClose} title={title} size="lg" dismissible={false}>
        <div className="game-progress">
          <ol className="game-phases" aria-label={el.a11y.phaseList}>
            {MAIN_PHASES.map((item, index) => {
              const state = phaseState(currentPhase, index);
              return (
                <li
                  key={item}
                  className={`game-phase game-phase--${state}`}
                  aria-current={state === "active" ? "step" : undefined}
                >
                  <span className="game-phase__icon" aria-hidden="true">
                    {state === "complete" ? (
                      <Check size={16} />
                    ) : state === "active" ? (
                      <LoaderCircle size={16} />
                    ) : (
                      <Circle size={16} />
                    )}
                  </span>
                  <span className="game-phase__label">{el.phases[item]}</span>
                  {state === "complete" && (
                    <span className="visually-hidden"> — {el.common.success}</span>
                  )}
                </li>
              );
            })}
          </ol>

          <div className="game-progress__bar">
            <ProgressBar
              value={percent}
              label={el.a11y.progress}
              valueText={`${el.phases[currentPhase]} — ${Math.round(percent)}%`}
              showValue
            />
          </div>

          {downloaded !== null && (
            <p className="game-progress__bytes">
              <span className="visually-hidden">{el.a11y.downloadProgress}: </span>
              {total !== null
                ? `${formatBytes(downloaded)} / ${formatBytes(total)}`
                : formatBytes(downloaded)}
            </p>
          )}

          <p className="game-progress__style">{gameCopy.style.selected(phase.styleName)}</p>
          <p className="game-progress__message" role="status" aria-live="polite" aria-atomic="true">
            <span className="visually-hidden">{el.phases[currentPhase]}: </span>
            {message}
          </p>
          <p className="game-progress__note">{gameCopy.install.dontClose}</p>
        </div>
      </Dialog>
    );
  }

  if (phase.kind === "success") {
    return (
      <Dialog
        key="success"
        open
        onClose={onDone}
        title={gameCopy.install.successTitle}
        size="lg"
        footer={
          <Button variant="primary" onClick={onDone}>
            {el.common.done}
          </Button>
        }
      >
        <div className="game-success">
          <p>{gameCopy.install.successBody}</p>
          <p className="game-success__style">{gameCopy.style.applied(phase.styleName)}</p>
          <CheckSummary report={phase.result.check} />
          <p className="game-muted">{gameCopy.install.viewInManage}</p>
          <p className="game-muted">{gameCopy.install.voiceNote}</p>
        </div>
      </Dialog>
    );
  }

  const { error } = phase;
  const showRestartAdmin =
    canRestartAsAdmin && error.code === "GAME_DIR_NOT_WRITABLE" && onRestartAsAdmin !== undefined;
  return (
    <Dialog
      key="error"
      open
      onClose={onClose}
      title={gameCopy.install.errorTitle}
      size="lg"
      describedBy={errorSummaryId}
      footer={
        <>
          <Button variant="primary" onClick={onRetry}>
            {el.common.retry}
          </Button>
          {showRestartAdmin && (
            <Button
              variant="secondary"
              icon={<Shield size={15} />}
              loading={restartingAdmin}
              onClick={onRestartAsAdmin}
            >
              {restartingAdmin ? gameCopy.install.restartAdminBusy : gameCopy.install.restartAdmin}
            </Button>
          )}
          <Button variant="secondary" onClick={onChangeFolder}>
            {gameCopy.install.changeFolder}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {el.common.close}
          </Button>
        </>
      }
    >
      <div className="game-error">
        <div id={errorSummaryId} className="game-error__summary">
          <p className="game-error__title">{error.title}</p>
          <p>{error.message}</p>
          <p className="game-error__hint">{error.hint}</p>
          {showRestartAdmin && (
            <p className="game-error__hint">{gameCopy.install.restartAdminNote}</p>
          )}
        </div>
        {restartError && (
          <Alert tone="danger" icon={false}>
            {restartError}
          </Alert>
        )}
        {error.detail && <TechnicalDetails detail={error.detail} />}
        {!error.retryable && (
          <Alert tone="info" icon={false}>
            {gameCopy.install.retryHint}
          </Alert>
        )}
      </div>
    </Dialog>
  );
}
