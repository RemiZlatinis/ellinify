import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  INSTALL_PROGRESS_EVENT,
  type ApiError,
  type AppStateView,
  type CommandName,
  type GetAppStateArgs,
  type InstallMode,
  type InstallProgressEvent,
  type InstallResultView,
  type KnownPathKind,
  type RestoreResultView,
} from "./contracts";
import { normalizeApiError } from "./errors";
import {
  mockCheckMod,
  mockClearManualGameDir,
  mockGetAppState,
  mockInstallMod,
  mockOnInstallProgress,
  mockOpenKnownPath,
  mockPickFolder,
  mockRestartAsAdmin,
  mockRefreshCatalog,
  mockRefreshDetection,
  mockRestoreMod,
  mockSetManualGameDir,
} from "./api.mock";

export const PICK_FOLDER_TITLE = "Διάλεξε τον φάκελο του παιχνιδιού";

export interface ApiAdapter {
  getAppState(opts?: GetAppStateArgs): Promise<AppStateView>;
  refreshCatalog(): Promise<AppStateView>;
  refreshDetection(): Promise<AppStateView>;
  setManualGameDir(gameId: string, path: string): Promise<AppStateView>;
  clearManualGameDir(gameId: string): Promise<AppStateView>;
  installMod(gameId: string, mode?: InstallMode, style?: string): Promise<InstallResultView>;
  restoreMod(gameId: string): Promise<RestoreResultView>;
  checkMod(gameId: string): Promise<AppStateView>;
  openKnownPath(kind: KnownPathKind, gameId?: string): Promise<void>;
  restartAsAdmin(): Promise<void>;
  onInstallProgress(cb: (event: InstallProgressEvent) => void): Promise<() => void>;
  pickFolder(): Promise<string | null>;
}

export interface TauriDeps {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  listen: (event: string, handler: (event: { payload: unknown }) => void) => Promise<() => void>;
  open: (options: { directory: boolean; multiple: boolean; title: string }) => Promise<unknown>;
}

const defaultTauriDeps: TauriDeps = {
  invoke: (cmd, args) => invoke<unknown>(cmd, args),
  listen: (event, handler) => listen<unknown>(event, (eventPayload) => handler({ payload: eventPayload.payload })),
  open: (options) => open(options),
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function isMockForced(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const param = new URLSearchParams(window.location.search).get("mock");
    if (param !== null && param !== "0") return true;
  } catch {
    // Ignore malformed locations.
  }
  try {
    return window.localStorage.getItem("ellinify.mock") === "1";
  } catch {
    return false;
  }
}

/** Mock mode is the default outside Tauri; `?mock=1` or localStorage can force it inside Tauri too. */
export function isMockMode(): boolean {
  return !isTauriRuntime() || isMockForced();
}

export function normalizePickedPath(value: unknown): string | null {
  if (typeof value === "string") {
    return value.trim() === "" ? null : value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && item.trim() !== "") return item;
    }
    return null;
  }
  return null;
}

export function createTauriAdapter(overrides: Partial<TauriDeps> = {}): ApiAdapter {
  const deps: TauriDeps = { ...defaultTauriDeps, ...overrides };

  const call = async <T>(cmd: CommandName, args: Record<string, unknown>): Promise<T> => {
    try {
      return (await deps.invoke(cmd, args)) as T;
    } catch (error) {
      throw normalizeApiError(error);
    }
  };

  return {
    getAppState(opts = {}) {
      const args: Record<string, unknown> = {};
      if (opts.refreshCatalog !== undefined) args.refreshCatalog = opts.refreshCatalog;
      if (opts.refreshDetection !== undefined) args.refreshDetection = opts.refreshDetection;
      return call<AppStateView>("get_app_state", args);
    },
    refreshCatalog: () => call<AppStateView>("refresh_catalog", {}),
    refreshDetection: () => call<AppStateView>("refresh_detection", {}),
    setManualGameDir: (gameId, path) =>
      call<AppStateView>("set_manual_game_dir", { gameId, path }),
    clearManualGameDir: (gameId) => call<AppStateView>("clear_manual_game_dir", { gameId }),
    installMod: (gameId, mode, style) => {
      const args: Record<string, unknown> = { gameId };
      if (mode !== undefined) args.mode = mode;
      if (style !== undefined) args.style = style;
      return call<InstallResultView>("install_mod", args);
    },
    restoreMod: (gameId) => call<RestoreResultView>("restore_mod", { gameId }),
    checkMod: (gameId) => call<AppStateView>("check_mod", { gameId }),
    openKnownPath: (kind, gameId) => {
      const args: Record<string, unknown> = { kind };
      if (gameId !== undefined) args.gameId = gameId;
      return call<void>("open_known_path", args);
    },
    restartAsAdmin: () => call<void>("restart_as_admin", {}),
    async onInstallProgress(cb) {
      try {
        return await deps.listen(INSTALL_PROGRESS_EVENT, (event) => {
          cb(event.payload as InstallProgressEvent);
        });
      } catch (error) {
        throw normalizeApiError(error);
      }
    },
    async pickFolder() {
      try {
        const result = await deps.open({
          directory: true,
          multiple: false,
          title: PICK_FOLDER_TITLE,
        });
        return normalizePickedPath(result);
      } catch (error) {
        throw normalizeApiError(error);
      }
    },
  };
}

const mockAdapter: ApiAdapter = {
  getAppState: mockGetAppState,
  refreshCatalog: mockRefreshCatalog,
  refreshDetection: mockRefreshDetection,
  setManualGameDir: mockSetManualGameDir,
  clearManualGameDir: mockClearManualGameDir,
  installMod: mockInstallMod,
  restoreMod: mockRestoreMod,
  checkMod: mockCheckMod,
  openKnownPath: mockOpenKnownPath,
  restartAsAdmin: mockRestartAsAdmin,
  onInstallProgress: mockOnInstallProgress,
  pickFolder: mockPickFolder,
};

const tauriAdapter = createTauriAdapter();
let overrideAdapter: ApiAdapter | null = null;

/** Override the adapter in tests (pass null to restore runtime selection). */
export function setApiAdapter(adapter: ApiAdapter | null): void {
  overrideAdapter = adapter;
}

export function resetApiAdapter(): void {
  overrideAdapter = null;
}

function currentAdapter(): ApiAdapter {
  if (overrideAdapter) return overrideAdapter;
  return isMockMode() ? mockAdapter : tauriAdapter;
}

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw normalizeApiError(error);
  }
}

export function getAppState(opts?: GetAppStateArgs): Promise<AppStateView> {
  return run(() => currentAdapter().getAppState(opts));
}

export function refreshCatalog(): Promise<AppStateView> {
  return run(() => currentAdapter().refreshCatalog());
}

export function refreshDetection(): Promise<AppStateView> {
  return run(() => currentAdapter().refreshDetection());
}

export function setManualGameDir(gameId: string, path: string): Promise<AppStateView> {
  return run(() => currentAdapter().setManualGameDir(gameId, path));
}

export function clearManualGameDir(gameId: string): Promise<AppStateView> {
  return run(() => currentAdapter().clearManualGameDir(gameId));
}

export function installMod(
  gameId: string,
  mode?: InstallMode,
  style?: string,
): Promise<InstallResultView> {
  return run(() => currentAdapter().installMod(gameId, mode, style));
}

export function restoreMod(gameId: string): Promise<RestoreResultView> {
  return run(() => currentAdapter().restoreMod(gameId));
}

export function checkMod(gameId: string): Promise<AppStateView> {
  return run(() => currentAdapter().checkMod(gameId));
}

export function openKnownPath(kind: KnownPathKind, gameId?: string): Promise<void> {
  return run(() => currentAdapter().openKnownPath(kind, gameId));
}

export function restartAsAdmin(): Promise<void> {
  return run(() => currentAdapter().restartAsAdmin());
}

export function onInstallProgress(
  cb: (event: InstallProgressEvent) => void,
): Promise<() => void> {
  return run(() => currentAdapter().onInstallProgress(cb));
}

export function pickFolder(): Promise<string | null> {
  return run(() => currentAdapter().pickFolder());
}

export const api = {
  getAppState,
  refreshCatalog,
  refreshDetection,
  setManualGameDir,
  clearManualGameDir,
  installMod,
  restoreMod,
  checkMod,
  openKnownPath,
  restartAsAdmin,
  onInstallProgress,
  pickFolder,
  isMockMode,
};

export type Api = typeof api;

/** Narrow ApiError re-export for consumers that only import the client. */
export type { ApiError };

export default api;
