import { createContext } from "react";
import type {
  ApiError,
  AppStateView,
  GetAppStateArgs,
  InstallMode,
  InstallProgressEvent,
  InstallResultView,
  KnownPathKind,
  RestoreResultView,
} from "@/lib/contracts";

export type ChooseFolderResult =
  | { ok: true; cancelled: true }
  | { ok: true; cancelled: false; state: AppStateView }
  | { ok: false; cancelled: false; error: ApiError };

export interface UpdateAllFailure {
  gameId: string;
  error: ApiError;
}

export interface UpdateAllResult {
  updatedGameIds: string[];
  failed: UpdateAllFailure[];
}

export interface AppActions {
  load(opts?: GetAppStateArgs): Promise<AppStateView>;
  refreshCatalog(): Promise<AppStateView>;
  refreshDetection(): Promise<AppStateView>;
  setManualGameDir(gameId: string, path: string): Promise<AppStateView>;
  clearManualGameDir(gameId: string): Promise<AppStateView>;
  chooseManualFolder(gameId: string): Promise<ChooseFolderResult>;
  install(gameId: string, mode?: InstallMode, style?: string): Promise<InstallResultView>;
  updateGame(gameId: string): Promise<InstallResultView>;
  updateAll(): Promise<UpdateAllResult>;
  restore(gameId: string): Promise<RestoreResultView>;
  checkMod(gameId: string): Promise<AppStateView>;
  openKnownPath(kind: KnownPathKind, gameId?: string): Promise<void>;
  restartAsAdmin(): Promise<void>;
  clearError(): void;
  clearProgress(): void;
  clearInstallResult(): void;
  clearRestoreResult(): void;
  resetInstall(): void;
}

export interface AppStateContextValue extends AppActions {
  state: AppStateView | null;
  loading: boolean;
  error: ApiError | null;
  progress: InstallProgressEvent | null;
  installResult: InstallResultView | null;
  restoreResult: RestoreResultView | null;
  installingGameId: string | null;
  restoringGameId: string | null;
  checkingGameId: string | null;
  updatingFolderGameId: string | null;
  pickingFolderGameId: string | null;
  refreshingCatalog: boolean;
  /** Startup background catalog check; informational only, never blocks actions. */
  checkingUpdates: boolean;
  refreshingDetection: boolean;
  updatingAll: boolean;
  busy: boolean;
  actions: AppActions;
}

export const AppStateContext = createContext<AppStateContextValue | null>(null);
