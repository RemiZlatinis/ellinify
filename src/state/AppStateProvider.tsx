import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "@/lib/api";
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
import { createApiError, normalizeApiError } from "@/lib/errors";
import {
  AppStateContext,
  type AppActions,
  type AppStateContextValue,
  type ChooseFolderResult,
  type UpdateAllResult,
} from "./context";

function styleForUpdate(mod: {
  styles: { id: string }[];
  installState: { installedStyle: string | null };
}): string | undefined {
  const installed = mod.installState.installedStyle;
  if (installed && mod.styles.some((style) => style.id === installed)) return installed;
  return mod.styles[0]?.id;
}

export interface AppStateProviderProps {
  children: ReactNode;
  /** Load app state on mount. Tests can disable to drive actions manually. */
  autoLoad?: boolean;
}

export function AppStateProvider({ children, autoLoad = true }: AppStateProviderProps) {
  const [state, setState] = useState<AppStateView | null>(null);
  const [loading, setLoading] = useState<boolean>(autoLoad);
  const [error, setError] = useState<ApiError | null>(null);
  const [progress, setProgress] = useState<InstallProgressEvent | null>(null);
  const [installResult, setInstallResult] = useState<InstallResultView | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreResultView | null>(null);
  const [installingGameId, setInstallingGameId] = useState<string | null>(null);
  const [restoringGameId, setRestoringGameId] = useState<string | null>(null);
  const [checkingGameId, setCheckingGameId] = useState<string | null>(null);
  const [updatingFolderGameId, setUpdatingFolderGameId] = useState<string | null>(null);
  const [pickingFolderGameId, setPickingFolderGameId] = useState<string | null>(null);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [refreshingDetection, setRefreshingDetection] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);

  const loadSeqRef = useRef(0);
  const stateRevisionRef = useRef(0);
  const unlistenRef = useRef<(() => void) | null>(null);
  const subscriptionReadyRef = useRef<Promise<void> | null>(null);
  const stateRef = useRef<AppStateView | null>(null);
  const installLockRef = useRef(false);

  const commitState = useCallback((view: AppStateView | null) => {
    stateRevisionRef.current += 1;
    stateRef.current = view;
    setState(view);
  }, []);

  useEffect(() => {
    let disposed = false;
    const ready = api
      .onInstallProgress((event) => {
        if (!disposed) setProgress(event);
      })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
          return;
        }
        unlistenRef.current = unlisten;
      })
      .catch(() => undefined);
    subscriptionReadyRef.current = ready;
    return () => {
      disposed = true;
      subscriptionReadyRef.current = null;
      const unlisten = unlistenRef.current;
      unlistenRef.current = null;
      if (unlisten) unlisten();
    };
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const clearProgress = useCallback(() => {
    setProgress(null);
  }, []);

  const clearInstallResult = useCallback(() => {
    setInstallResult(null);
  }, []);

  const clearRestoreResult = useCallback(() => {
    setRestoreResult(null);
  }, []);

  const resetInstall = useCallback(() => {
    setProgress(null);
    setInstallResult(null);
    setError(null);
  }, []);

  const loadState = useCallback(
    async (opts?: GetAppStateArgs, silent = false): Promise<AppStateView> => {
      const seq = loadSeqRef.current + 1;
      loadSeqRef.current = seq;
      const revision = stateRevisionRef.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const view = await api.getAppState(opts);
        if (loadSeqRef.current === seq) {
          if (stateRevisionRef.current === revision) {
            commitState(view);
          }
          if (!silent) setLoading(false);
        }
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        if (loadSeqRef.current === seq) {
          if (!silent) {
            if (stateRevisionRef.current === revision) setError(apiError);
            setLoading(false);
          }
        }
        throw apiError;
      }
    },
    [commitState],
  );

  const load = useCallback(
    (opts?: GetAppStateArgs): Promise<AppStateView> => loadState(opts, false),
    [loadState],
  );

  useEffect(() => {
    if (!autoLoad) return;
    let cancelled = false;
    const start = async () => {
      try {
        const view = await load();
        // Cached state is already on screen; refresh catalog and detection in the background
        // without blocking the UI or disabling actions.
        if (cancelled || view.catalog.source !== "cache" || view.catalog.stale) return;
        void loadState({ refreshCatalog: true, refreshDetection: true }, true).catch(
          () => undefined,
        );
      } catch {
        // Initial load already recorded the error state.
      }
    };
    void start();
    return () => {
      cancelled = true;
      // Invalidate an in-flight load on unmount / StrictMode remount.
      loadSeqRef.current += 1;
    };
  }, [autoLoad, load, loadState]);

  const refreshCatalog = useCallback(async (): Promise<AppStateView> => {
    setRefreshingCatalog(true);
    setError(null);
    try {
      const view = await api.refreshCatalog();
      commitState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setRefreshingCatalog(false);
    }
  }, [commitState]);

  const refreshDetection = useCallback(async (): Promise<AppStateView> => {
    setRefreshingDetection(true);
    setError(null);
    try {
      const view = await api.refreshDetection();
      commitState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setRefreshingDetection(false);
    }
  }, [commitState]);

  const setManualGameDir = useCallback(
    async (gameId: string, path: string): Promise<AppStateView> => {
      setUpdatingFolderGameId(gameId);
      setError(null);
      try {
        const view = await api.setManualGameDir(gameId, path);
        commitState(view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setUpdatingFolderGameId((current) => (current === gameId ? null : current));
      }
    },
    [commitState],
  );

  const clearManualGameDir = useCallback(
    async (gameId: string): Promise<AppStateView> => {
      setUpdatingFolderGameId(gameId);
      setError(null);
      try {
        const view = await api.clearManualGameDir(gameId);
        commitState(view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setUpdatingFolderGameId((current) => (current === gameId ? null : current));
      }
    },
    [commitState],
  );

  const chooseManualFolder = useCallback(
    async (gameId: string): Promise<ChooseFolderResult> => {
      setPickingFolderGameId(gameId);
      setError(null);
      try {
        const path = await api.pickFolder();
        if (path === null) {
          return { ok: true, cancelled: true };
        }
        setPickingFolderGameId(null);
        const view = await setManualGameDir(gameId, path);
        return { ok: true, cancelled: false, state: view };
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        return { ok: false, cancelled: false, error: apiError };
      } finally {
        setPickingFolderGameId((current) => (current === gameId ? null : current));
      }
    },
    [setManualGameDir],
  );

  const install = useCallback(
    async (gameId: string, mode?: InstallMode, style?: string): Promise<InstallResultView> => {
      if (installLockRef.current) {
        throw createApiError("INSTALL_FAILED", {
          detail: "Εκτελείται ήδη άλλη εργασία εγκατάστασης.",
        });
      }
      installLockRef.current = true;
      setError(null);
      setProgress(null);
      setInstallResult(null);
      setInstallingGameId(gameId);
      try {
        const ready = subscriptionReadyRef.current;
        if (ready) await ready;
        const result = await api.installMod(gameId, mode, style);
        commitState(result.state);
        setInstallResult(result);
        return result;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        installLockRef.current = false;
        setInstallingGameId((current) => (current === gameId ? null : current));
      }
    },
    [commitState],
  );

  const updateGame = useCallback(
    async (gameId: string): Promise<InstallResultView> => {
      const view = stateRef.current;
      const game = view?.games.find((item) => item.id === gameId);
      const mod = game?.mods[0];
      if (!mod) {
        const apiError = createApiError("GAME_UNKNOWN", {
          detail: `Το παιχνίδι «${gameId}» δεν βρέθηκε στον κατάλογο.`,
        });
        setError(apiError);
        throw apiError;
      }
      return install(gameId, undefined, styleForUpdate(mod));
    },
    [install],
  );

  const updateAll = useCallback(async (): Promise<UpdateAllResult> => {
    if (installLockRef.current) {
      throw createApiError("INSTALL_FAILED", {
        detail: "Εκτελείται ήδη άλλη εργασία εγκατάστασης.",
      });
    }
    const view = stateRef.current;
    if (!view) return { updatedGameIds: [], failed: [] };
    const targets = view.games.flatMap((game) => {
      const mod = game.mods.find((item) => item.installState.status === "update_available");
      if (!mod) return [];
      return [{ gameId: game.id, style: styleForUpdate(mod) }];
    });
    if (targets.length === 0) return { updatedGameIds: [], failed: [] };

    setError(null);
    setInstallResult(null);
    setRestoreResult(null);
    setUpdatingAll(true);
    const updatedGameIds: string[] = [];
    const failed: UpdateAllResult["failed"] = [];
    try {
      for (const target of targets) {
        try {
          await install(target.gameId, undefined, target.style);
          updatedGameIds.push(target.gameId);
        } catch (err) {
          failed.push({ gameId: target.gameId, error: normalizeApiError(err) });
        }
      }
    } finally {
      setUpdatingAll(false);
    }
    return { updatedGameIds, failed };
  }, [install]);

  const restore = useCallback(
    async (gameId: string): Promise<RestoreResultView> => {
      setRestoringGameId(gameId);
      setError(null);
      setRestoreResult(null);
      try {
        const result = await api.restoreMod(gameId);
        commitState(result.state);
        setRestoreResult(result);
        return result;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setRestoringGameId((current) => (current === gameId ? null : current));
      }
    },
    [commitState],
  );

  const checkMod = useCallback(
    async (gameId: string): Promise<AppStateView> => {
      setCheckingGameId(gameId);
      setError(null);
      try {
        const view = await api.checkMod(gameId);
        commitState(view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setCheckingGameId((current) => (current === gameId ? null : current));
      }
    },
    [commitState],
  );

  const openKnownPath = useCallback(
    async (kind: KnownPathKind, gameId?: string): Promise<void> => {
      setError(null);
      try {
        await api.openKnownPath(kind, gameId);
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      }
    },
    [],
  );

  const restartAsAdmin = useCallback(async (): Promise<void> => {
    await api.restartAsAdmin();
  }, []);

  const actions = useMemo<AppActions>(
    () => ({
      load,
      refreshCatalog,
      refreshDetection,
      setManualGameDir,
      clearManualGameDir,
      chooseManualFolder,
      install,
      updateGame,
      updateAll,
      restore,
      checkMod,
      openKnownPath,
      restartAsAdmin,
      clearError,
      clearProgress,
      clearInstallResult,
      clearRestoreResult,
      resetInstall,
    }),
    [
      load,
      refreshCatalog,
      refreshDetection,
      setManualGameDir,
      clearManualGameDir,
      chooseManualFolder,
      install,
      updateGame,
      updateAll,
      restore,
      checkMod,
      openKnownPath,
      restartAsAdmin,
      clearError,
      clearProgress,
      clearInstallResult,
      clearRestoreResult,
      resetInstall,
    ],
  );

  const busy =
    loading ||
    refreshingCatalog ||
    refreshingDetection ||
    updatingAll ||
    installingGameId !== null ||
    restoringGameId !== null ||
    checkingGameId !== null ||
    updatingFolderGameId !== null ||
    pickingFolderGameId !== null;

  const value = useMemo<AppStateContextValue>(
    () => ({
      ...actions,
      actions,
      state,
      loading,
      error,
      progress,
      installResult,
      restoreResult,
      installingGameId,
      restoringGameId,
      checkingGameId,
      updatingFolderGameId,
      pickingFolderGameId,
      refreshingCatalog,
      refreshingDetection,
      updatingAll,
      busy,
    }),
    [
      actions,
      state,
      loading,
      error,
      progress,
      installResult,
      restoreResult,
      installingGameId,
      restoringGameId,
      checkingGameId,
      updatingFolderGameId,
      pickingFolderGameId,
      refreshingCatalog,
      refreshingDetection,
      updatingAll,
      busy,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export { AppStateContext };
export type {
  AppActions,
  AppStateContextValue,
  ChooseFolderResult,
  UpdateAllFailure,
  UpdateAllResult,
} from "./context";
export { useApp, useGame, type UseGameResult } from "./hooks";
