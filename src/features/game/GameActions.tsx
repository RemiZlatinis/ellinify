import { Download, FolderOpen, RefreshCw, RotateCcw, Wrench } from "lucide-react";
import { Alert, Button } from "@/components/ui";
import { ManageSection } from "@/features/manage/ManageSection";
import { el } from "@/i18n/el";
import type {
  InstallLocationStatus,
  InstallMode,
  InstallStateView,
  InstallStatus,
  KnownPathKind,
} from "@/lib/contracts";
import { gameCopy } from "./copy";

export type ConfirmKind = "legacy" | "interrupted" | "archive";

export interface GameActionsProps {
  gameId: string;
  status: InstallStatus;
  installState: InstallStateView;
  locationStatus: InstallLocationStatus;
  restoring: boolean;
  onInstall: (mode?: InstallMode) => void;
  onRequestConfirm: (kind: ConfirmKind) => void;
  onChooseFolder: () => void;
  onRefresh: () => void;
  onOpenPath: (kind: KnownPathKind) => void;
}

function ManageBlock({ gameId }: { gameId: string }) {
  return (
    <div className="game-actions__manage">
      <ManageSection gameId={gameId} />
    </div>
  );
}

export function GameActions({
  gameId,
  status,
  installState,
  locationStatus,
  restoring,
  onInstall,
  onRequestConfirm,
  onChooseFolder,
  onRefresh,
  onOpenPath,
}: GameActionsProps) {
  const locationOk = locationStatus === "ok";

  switch (status) {
    case "not_installed":
      if (locationOk) {
        return (
          <div className="game-actions game-actions--panel game-actions--ready">
            <h2 className="game-actions__title">{gameCopy.ready.title}</h2>
            <p className="game-actions__body">{gameCopy.ready.body}</p>
            <Button
              variant="primary"
              className="game-actions__cta"
              icon={<Download size={17} />}
              onClick={() => onInstall()}
            >
              {el.common.install}
            </Button>
          </div>
        );
      }
      return (
        <div className="game-actions game-actions--panel">
          <div className="game-actions__row">
            <Button
              variant="primary"
              icon={<FolderOpen size={16} />}
              onClick={onChooseFolder}
            >
              {el.common.chooseFolder}
            </Button>
            <Button variant="secondary" disabled icon={<Download size={16} />}>
              {el.common.install}
            </Button>
          </div>
        </div>
      );

    case "installed":
      return <ManageBlock gameId={gameId} />;

    case "update_available":
      return (
        <div className="game-actions">
          <Alert tone="info" title={gameCopy.update.title}>
            <p>{installState.messageEl || gameCopy.update.body}</p>
          </Alert>
          <Button
            variant="primary"
            className="game-actions__cta"
            icon={<Download size={17} />}
            onClick={() => onInstall()}
          >
            {el.common.update}
          </Button>
          <ManageBlock gameId={gameId} />
        </div>
      );

    case "needs_repair":
      return (
        <div className="game-actions">
          <Alert tone="warn" title={gameCopy.repair.title}>
            <p>{installState.messageEl || gameCopy.repair.body}</p>
          </Alert>
          <Button
            variant="primary"
            className="game-actions__cta"
            icon={<Wrench size={16} />}
            onClick={() => onInstall()}
          >
            {el.common.repair}
          </Button>
          <ManageBlock gameId={gameId} />
        </div>
      );

    case "legacy_installed":
      return (
        <div className="game-actions">
          <Alert tone="warn" title={gameCopy.legacy.heading}>
            <p>{gameCopy.legacy.body}</p>
          </Alert>
          <Button
            variant="primary"
            icon={<RotateCcw size={16} />}
            disabled={restoring}
            onClick={() => onRequestConfirm("legacy")}
          >
            {gameCopy.legacy.button}
          </Button>
        </div>
      );

    case "backup_damaged":
      return (
        <div className="game-actions">
          <Alert tone="danger" title={gameCopy.damaged.heading}>
            <p>{gameCopy.damaged.body}</p>
            <p>{gameCopy.damaged.steps}</p>
          </Alert>
          <div className="game-actions__row">
            <Button
              variant="secondary"
              icon={<FolderOpen size={16} />}
              onClick={() => onOpenPath("backupDir")}
            >
              {el.common.openBackupFolder}
            </Button>
            <Button
              variant="secondary"
              icon={<RefreshCw size={16} />}
              onClick={onRefresh}
            >
              {el.common.checkAgain}
            </Button>
          </div>
        </div>
      );

    case "interrupted":
      return (
        <div className="game-actions">
          <Alert tone="warn" title={gameCopy.interrupted.heading}>
            <p>{gameCopy.interrupted.body}</p>
            {installState.messageEl && (
              <p className="game-muted">{installState.messageEl}</p>
            )}
          </Alert>
          <Button
            variant="primary"
            icon={<RotateCcw size={16} />}
            disabled={restoring}
            onClick={() => onRequestConfirm("interrupted")}
          >
            {el.common.restore}
          </Button>
        </div>
      );

    case "foreign_overlay":
      return (
        <div className="game-actions">
          <Alert tone="warn" title={gameCopy.foreign.heading}>
            <p>{gameCopy.foreign.body}</p>
            {installState.messageEl && (
              <p className="game-muted">{installState.messageEl}</p>
            )}
            <p>{gameCopy.foreign.steps}</p>
          </Alert>
          <div className="game-actions__row">
            <Button
              variant="secondary"
              icon={<FolderOpen size={16} />}
              onClick={() => onOpenPath("gameDir")}
            >
              {el.common.openGameFolder}
            </Button>
            <Button
              variant="secondary"
              icon={<RefreshCw size={16} />}
              onClick={onRefresh}
            >
              {el.common.checkAgain}
            </Button>
            <Button variant="primary" disabled icon={<Download size={16} />}>
              {el.common.install}
            </Button>
          </div>
        </div>
      );

    case "unsupported":
      return (
        <div className="game-actions">
          <Alert tone="info" title={el.status.install.unsupported}>
            <p>{gameCopy.unsupported.body}</p>
          </Alert>
          <Button variant="primary" disabled>
            {el.status.install.unsupported}
          </Button>
        </div>
      );
  }
}
