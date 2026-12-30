import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronDown,
  CircleCheck,
  CircleX,
  Info,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Alert, Button, Card, CodeText, Dialog, StatusPill } from "@/components/ui";
import { el } from "@/i18n/el";
import type {
  CheckItemStatus,
  CheckReportView,
  InstallStatus,
  RestoreResultView,
} from "@/lib/contracts";
import { describeError, type DescribedError } from "@/lib/errorCopy";
import { formatDateTime } from "@/lib/format";
import { useGame } from "@/state";
import { manageCopy } from "./copy";
import { ErrorNotice } from "./ErrorNotice";
import "./manage.css";

export interface ManageSectionProps {
  gameId: string;
}

const MANAGEABLE_STATUSES: readonly InstallStatus[] = [
  "installed",
  "update_available",
  "needs_repair",
  "interrupted",
];

const CHECK_STATUS_META: Record<
  CheckItemStatus,
  { icon: LucideIcon; label: string }
> = {
  ok: { icon: CircleCheck, label: el.a11y.statusOk },
  warn: { icon: TriangleAlert, label: el.a11y.statusWarn },
  fail: { icon: CircleX, label: el.a11y.statusFail },
  info: { icon: Info, label: el.a11y.statusInfo },
};

function summarizeCheck(check: CheckReportView): {
  tone: "success" | "warn" | "danger";
  text: string;
} {
  const hasFail = !check.ok || check.items.some((item) => item.status === "fail");
  if (hasFail) return { tone: "danger", text: manageCopy.checkFail };
  const hasWarn = check.items.some((item) => item.status === "warn");
  if (hasWarn) return { tone: "warn", text: manageCopy.checkWarn };
  return { tone: "success", text: manageCopy.checkAllOk };
}

function joinBackupPath(gamePath: string): string {
  if (gamePath.endsWith("/") || gamePath.endsWith("\\")) {
    return `${gamePath}_ellinify_backup`;
  }
  const separator = gamePath.includes("\\") && !gamePath.includes("/") ? "\\" : "/";
  return `${gamePath}${separator}_ellinify_backup`;
}

function KeptFilesList({ files }: { files: string[] }) {
  if (files.length === 0) return null;
  return (
    <>
      <p>{manageCopy.keptFilesLabel}</p>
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

function RestoreOutcomeAlert({
  result,
  gamePath,
}: {
  result: RestoreResultView;
  gamePath: string | null;
}) {
  if (result.outcome === "restored" && result.keptFiles.length > 0) {
    return (
      <Alert tone="warn" title={manageCopy.restoredKeptTitle}>
        <p>{manageCopy.restoredKeptBody}</p>
        <KeptFilesList files={result.keptFiles} />
        <p>{manageCopy.keptFilesNote}</p>
      </Alert>
    );
  }
  if (result.outcome === "restored") {
    return (
      <Alert tone="success" title={manageCopy.restoredTitle}>
        <p>{manageCopy.restoredBody}</p>
      </Alert>
    );
  }
  if (result.outcome === "partial") {
    return (
      <Alert tone="warn" title={manageCopy.partialTitle}>
        <p>{manageCopy.partialBody}</p>
        <KeptFilesList files={result.keptFiles} />
        {gamePath ? (
          <p>
            {manageCopy.partialWhere} <CodeText wrap>{joinBackupPath(gamePath)}</CodeText>
          </p>
        ) : (
          <p>{manageCopy.partialWhereFallback}</p>
        )}
        <p>{manageCopy.partialNote}</p>
      </Alert>
    );
  }
  return (
    <Alert tone="info" title={manageCopy.nothingTitle}>
      <p>{manageCopy.nothingBody}</p>
    </Alert>
  );
}

export function ManageSection({ gameId }: ManageSectionProps) {
  const {
    game,
    mod,
    installState,
    installLocation,
    checking,
    restoring,
    restoreResult,
    actions,
  } = useGame(gameId);
  const headingId = useId();
  const checkHeadingId = useId();
  // Focus target after a successful check clears the error notice (and its
  // retry button), so keyboard focus does not drop to <body>.
  const checkButtonRef = useRef<HTMLButtonElement | null>(null);
  const [pendingCheckFocus, setPendingCheckFocus] = useState(false);

  // The check button is disabled while checking; focus it once enabled
  // again (focusing a disabled button is a no-op).
  useEffect(() => {
    if (!pendingCheckFocus || checking) return;
    setPendingCheckFocus(false);
    checkButtonRef.current?.focus();
  }, [checking, pendingCheckFocus]);

  const [checkError, setCheckError] = useState<DescribedError | null>(null);
  const [restoreError, setRestoreError] = useState<DescribedError | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [localResult, setLocalResult] = useState<RestoreResultView | null>(null);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(() =>
    Boolean(
      installState?.check?.items.some(
        (item) => item.status === "warn" || item.status === "fail",
      ),
    ),
  );

  if (!game || !mod || !installState) return null;

  const displayedResult =
    localResult && localResult.gameId === gameId
      ? localResult
      : restoreResult && restoreResult.gameId === gameId
        ? restoreResult
        : null;

  const manageable = MANAGEABLE_STATUSES.includes(installState.status);
  if (!manageable && !displayedResult && !restoreError && !checkError) return null;

  const status = installState.status;
  const busy = checking || restoring;
  const check = installState.check;
  const gamePath = installLocation?.active?.path ?? null;
  const isInterrupted = status === "interrupted";
  const installedStyleName = installState.installedStyle
    ? (mod.styles.find((style) => style.id === installState.installedStyle)?.nameEl ??
      installState.installedStyle)
    : manageCopy.fallbackValue;

  const handleCheck = async () => {
    if (busy) return;
    try {
      await actions.checkMod(gameId);
      setCheckError(null);
      setDetailsOpen(true);
      setPendingCheckFocus(true);
    } catch (error) {
      setCheckError(describeError(error));
    }
  };

  const openRestoreDialog = () => {
    if (busy) return;
    setRestoreError(null);
    setDialogOpen(true);
  };

  const closeRestoreDialog = () => {
    if (restoring) return;
    setDialogOpen(false);
  };

  const handleConfirmRestore = async () => {
    if (restoring) return;
    setRestoreError(null);
    try {
      const result = await actions.restore(gameId);
      setLocalResult(result);
      setDialogOpen(false);
    } catch (error) {
      setRestoreError(describeError(error));
      setDialogOpen(false);
    }
  };

  const checkSummary = check ? summarizeCheck(check) : null;

  return (
    <Card className="manage-card">
      <section className="manage" aria-labelledby={headingId}>
        <header className="manage__header">
          <div>
            <h2 id={headingId}>{manageCopy.heading}</h2>
            {installState.messageEl &&
            status !== "update_available" &&
            status !== "needs_repair" ? (
              <p className="manage__message">{installState.messageEl}</p>
            ) : null}
          </div>
        </header>

        <dl className="manage__meta">
          <div className="manage__meta-item">
            <dt>{manageCopy.statusLabel}</dt>
            <dd>
              <StatusPill status={status}>{el.status.install[status]}</StatusPill>
            </dd>
          </div>
          <div className="manage__meta-item">
            <dt>{manageCopy.versionLabel}</dt>
            <dd>{installState.installedVersion ?? manageCopy.fallbackValue}</dd>
          </div>
          <div className="manage__meta-item">
            <dt>{manageCopy.installedAtLabel}</dt>
            <dd>{formatDateTime(installState.installedAt)}</dd>
          </div>
          <div className="manage__meta-item">
            <dt>{manageCopy.modeLabel}</dt>
            <dd>
              {installState.mode
                ? el.status.mode[installState.mode]
                : manageCopy.fallbackValue}
            </dd>
          </div>
          <div className="manage__meta-item">
            <dt>{manageCopy.styleLabel}</dt>
            <dd>{installedStyleName}</dd>
          </div>
        </dl>

        {displayedResult ? (
          <RestoreOutcomeAlert result={displayedResult} gamePath={gamePath} />
        ) : null}
        {restoreError ? (
          <ErrorNotice error={restoreError} onRetry={openRestoreDialog} retryBusy={restoring} />
        ) : null}
        {checkError ? (
          <ErrorNotice
            error={checkError}
            onRetry={() => void handleCheck()}
            retryBusy={checking || restoring}
          />
        ) : null}

        <div className="manage__actions">
          <Button
            ref={checkButtonRef}
            variant={status === "installed" ? "primary" : "secondary"}
            icon={<RefreshCw size={16} />}
            loading={checking}
            disabled={busy}
            onClick={() => void handleCheck()}
          >
            {checking ? manageCopy.checkBusy : el.common.check}
          </Button>
          <Button
            variant="secondary"
            icon={<RotateCcw size={16} />}
            disabled={busy}
            onClick={openRestoreDialog}
          >
            {el.common.restore}
          </Button>
        </div>

        <div
          className="manage__check"
          role="region"
          aria-label={el.a11y.checkReport}
        >
          <h3 id={checkHeadingId} className="manage__check-heading">
            {manageCopy.checkHeading}
          </h3>
          {!check || check.items.length === 0 ? (
            <p className="manage__check-hint">{manageCopy.checkHint}</p>
          ) : (
            <>
              {checkSummary ? (
                <Alert tone={checkSummary.tone} className="manage__summary">
                  <p>{checkSummary.text}</p>
                </Alert>
              ) : null}
              <details
                className="manage__details"
                open={detailsOpen}
                onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
              >
                <summary className="manage__details-toggle">
                  <span className="manage__details-label">
                    {manageCopy.checkDetailsLabel}
                  </span>
                  <span className="manage__details-count">{check.items.length}</span>
                  <ChevronDown size={15} aria-hidden="true" className="manage__details-chevron" />
                </summary>
                <ul className="manage__check-list">
                  {check.items.map((item) => {
                    const meta = CHECK_STATUS_META[item.status];
                    const Icon = meta.icon;
                    const label =
                      item.labelEl.trim() !== ""
                        ? item.labelEl
                        : (manageCopy.checkItemLabels[item.id] ?? item.id);
                    return (
                      <li key={item.id} className="manage__check-item">
                        <span
                          className={`manage__check-icon manage__check-icon--${item.status}`}
                          role="img"
                          aria-label={meta.label}
                        >
                          <Icon size={16} aria-hidden="true" />
                        </span>
                        <div className="manage__check-copy">
                          <p className="manage__check-label">{label}</p>
                          {item.detailEl ? (
                            <p className="manage__check-detail">{item.detailEl}</p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </>
          )}
        </div>

        <Dialog
          open={dialogOpen}
          onClose={closeRestoreDialog}
          title={isInterrupted ? manageCopy.interruptedDialogTitle : manageCopy.restoreDialogTitle}
          dismissible={!restoring}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={closeRestoreDialog}
                disabled={restoring}
              >
                {el.common.cancel}
              </Button>
              <Button
                variant="danger"
                loading={restoring}
                onClick={() => void handleConfirmRestore()}
              >
                {el.common.restore}
              </Button>
            </>
          }
        >
          {isInterrupted ? (
            <p>{manageCopy.interruptedDialogBody}</p>
          ) : (
            <>
              <p>{manageCopy.restoreDialogBody1}</p>
              <p>{manageCopy.restoreDialogBody2}</p>
            </>
          )}
          {restoring ? (
            <>
              <p role="status">{manageCopy.restoreBusy}</p>
              {installState.mode === "archive" ? (
                <p className="manage__restore-note">{manageCopy.restoreArchiveNote}</p>
              ) : null}
            </>
          ) : null}
        </Dialog>
      </section>
    </Card>
  );
}
