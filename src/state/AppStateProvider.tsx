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
import { el } from "@/i18n/el";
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

function latestActiveGameId(requests: ReadonlyMap<number, string>): string | null {
  let active: string | null = null;
  for (const gameId of requests.values()) active = gameId;
  return active;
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
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [refreshingDetection, setRefreshingDetection] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);

  const stateRequestSeqRef = useRef(0);
  const stateCommitSeqRef = useRef(0);
  const errorRequestSeqRef = useRef(0);
  const loadRequestSeqRef = useRef(0);
  const visibleLoadRequestRef = useRef(0);
  const gameActionSeqRef = useRef(0);
  const activeFolderRequestsRef = useRef(new Map<number, string>());
  const activePickerRequestsRef = useRef(new Map<number, string>());
  const activeRestoreRequestsRef = useRef(new Map<number, string>());
  const activeCheckRequestsRef = useRef(new Map<number, string>());
  const mountedRef = useRef(false);
  const refreshCatalogRequestRef = useRef<Promise<AppStateView> | null>(null);
  const refreshDetectionRequestRef = useRef<Promise<AppStateView> | null>(null);
  const unlistenRef = useRef<(() => void) | null>(null);
  const subscriptionReadyRef = useRef<Promise<void> | null>(null);
  const stateRef = useRef<AppStateView | null>(null);
  const installLockRef = useRef(false);

  const commitState = useCallback((view: AppStateView) => {
    stateRef.current = view;
    setState(view);
  }, []);

  const beginStateRequest = useCallback(() => {
    stateRequestSeqRef.current += 1;
    return stateRequestSeqRef.current;
  }, []);

  const beginErrorRequest = useCallback(() => {
    errorRequestSeqRef.current += 1;
    setError(null);
    return errorRequestSeqRef.current;
  }, []);

  const commitRequestState = useCallback(
    (request: number, view: AppStateView) => {
      // Older responses may finish late, but must not replace a newer committed snapshot.
      if (!mountedRef.current || request < stateCommitSeqRef.current) return false;
      stateCommitSeqRef.current = request;
      commitState(view);
      return true;
    },
    [commitState],
  );

  const commitRequestError = useCallback((request: number, apiError: ApiError) => {
    if (!mountedRef.current || errorRequestSeqRef.current !== request) return;
    setError(apiError);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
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
      mountedRef.current = false;
      setCheckingUpdates(false);
      stateRequestSeqRef.current += 1;
      stateCommitSeqRef.current = stateRequestSeqRef.current;
      errorRequestSeqRef.current += 1;
      visibleLoadRequestRef.current += 1;
      activeFolderRequestsRef.current.clear();
      activePickerRequestsRef.current.clear();
      activeRestoreRequestsRef.current.clear();
      activeCheckRequestsRef.current.clear();
      refreshCatalogRequestRef.current = null;
      refreshDetectionRequestRef.current = null;
      subscriptionReadyRef.current = null;
      const unlisten = unlistenRef.current;
      unlistenRef.current = null;
      if (unlisten) unlisten();
    };
  }, []);

  const clearError = useCallback(() => {
    errorRequestSeqRef.current += 1;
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
    errorRequestSeqRef.current += 1;
    setError(null);
  }, []);

  const loadState = useCallback(
    async (opts?: GetAppStateArgs, silent = false): Promise<AppStateView> => {
      const request = beginStateRequest();
      const errorRequest = silent ? null : beginErrorRequest();
      const loadRequest = silent ? null : ++loadRequestSeqRef.current;
      if (loadRequest !== null) {
        visibleLoadRequestRef.current = loadRequest;
        setLoading(true);
      }
      try {
        const view = await api.getAppState(opts);
        commitRequestState(request, view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        if (
          errorRequest !== null &&
          stateRequestSeqRef.current === request &&
          errorRequestSeqRef.current === errorRequest
        ) {
          commitRequestError(errorRequest, apiError);
        }
        throw apiError;
      } finally {
        if (
          loadRequest !== null &&
          mountedRef.current &&
          visibleLoadRequestRef.current === loadRequest
        ) {
          setLoading(false);
        }
      }
    },
    [beginErrorRequest, beginStateRequest, commitRequestError, commitRequestState],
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
        // without blocking the UI or disabling actions. This is the startup update check:
        // a newer catalog flips installed mods to update_available.
        if (cancelled || view.catalog.source !== "cache") return;
        setCheckingUpdates(true);
        void loadState({ refreshCatalog: true, refreshDetection: true }, true)
          .catch(() => undefined)
          .finally(() => {
            if (mountedRef.current) setCheckingUpdates(false);
          });
      } catch {
        // Initial load already recorded the error state.
      }
    };
    void start();
    return () => {
      cancelled = true;
      // Invalidate an in-flight load on unmount / StrictMode remount.
      stateRequestSeqRef.current += 1;
      stateCommitSeqRef.current = stateRequestSeqRef.current;
    };
  }, [autoLoad, load, loadState]);

  const refreshCatalog = useCallback((): Promise<AppStateView> => {
    const inFlight = refreshCatalogRequestRef.current;
    if (inFlight) return inFlight;

    const request = beginStateRequest();
    const errorRequest = beginErrorRequest();
    setRefreshingCatalog(true);
    let pending: Promise<AppStateView>;
    pending = Promise.resolve()
      .then(() => api.refreshCatalog())
      .then((view) => {
        commitRequestState(request, view);
        return view;
      })
      .catch((err: unknown) => {
        const apiError = normalizeApiError(err);
        if (stateRequestSeqRef.current === request) {
          commitRequestError(errorRequest, apiError);
        }
        throw apiError;
      })
      .finally(() => {
        if (refreshCatalogRequestRef.current !== pending) return;
        refreshCatalogRequestRef.current = null;
        if (mountedRef.current) setRefreshingCatalog(false);
      });
    refreshCatalogRequestRef.current = pending;
    return pending;
  }, [beginErrorRequest, beginStateRequest, commitRequestError, commitRequestState]);

  const refreshDetection = useCallback((): Promise<AppStateView> => {
    const inFlight = refreshDetectionRequestRef.current;
    if (inFlight) return inFlight;

    const request = beginStateRequest();
    const errorRequest = beginErrorRequest();
    setRefreshingDetection(true);
    let pending: Promise<AppStateView>;
    pending = Promise.resolve()
      .then(() => api.refreshDetection())
      .then((view) => {
        commitRequestState(request, view);
        return view;
      })
      .catch((err: unknown) => {
        const apiError = normalizeApiError(err);
        if (stateRequestSeqRef.current === request) {
          commitRequestError(errorRequest, apiError);
        }
        throw apiError;
      })
      .finally(() => {
        if (refreshDetectionRequestRef.current !== pending) return;
        refreshDetectionRequestRef.current = null;
        if (mountedRef.current) setRefreshingDetection(false);
      });
    refreshDetectionRequestRef.current = pending;
    return pending;
  }, [beginErrorRequest, beginStateRequest, commitRequestError, commitRequestState]);

  const setManualGameDir = useCallback(
    async (gameId: string, path: string): Promise<AppStateView> => {
      const request = beginStateRequest();
      const errorRequest = beginErrorRequest();
      const actionId = ++gameActionSeqRef.current;
      activeFolderRequestsRef.current.set(actionId, gameId);
      setUpdatingFolderGameId(gameId);
      try {
        const view = await api.setManualGameDir(gameId, path);
        commitRequestState(request, view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      } finally {
        activeFolderRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setUpdatingFolderGameId(latestActiveGameId(activeFolderRequestsRef.current));
        }
      }
    },
    [
      beginErrorRequest,
      beginStateRequest,
      commitRequestError,
      commitRequestState,
    ],
  );

  const clearManualGameDir = useCallback(
    async (gameId: string): Promise<AppStateView> => {
      const request = beginStateRequest();
      const errorRequest = beginErrorRequest();
      const actionId = ++gameActionSeqRef.current;
      activeFolderRequestsRef.current.set(actionId, gameId);
      setUpdatingFolderGameId(gameId);
      try {
        const view = await api.clearManualGameDir(gameId);
        commitRequestState(request, view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      } finally {
        activeFolderRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setUpdatingFolderGameId(latestActiveGameId(activeFolderRequestsRef.current));
        }
      }
    },
    [
      beginErrorRequest,
      beginStateRequest,
      commitRequestError,
      commitRequestState,
    ],
  );

  const chooseManualFolder = useCallback(
    async (gameId: string): Promise<ChooseFolderResult> => {
      const errorRequest = beginErrorRequest();
      const actionId = ++gameActionSeqRef.current;
      activePickerRequestsRef.current.set(actionId, gameId);
      setPickingFolderGameId(gameId);
      try {
        const path = await api.pickFolder();
        if (path === null) {
          return { ok: true, cancelled: true };
        }
        activePickerRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setPickingFolderGameId(latestActiveGameId(activePickerRequestsRef.current));
        }
        const view = await setManualGameDir(gameId, path);
        return { ok: true, cancelled: false, state: view };
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        return { ok: false, cancelled: false, error: apiError };
      } finally {
        activePickerRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setPickingFolderGameId(latestActiveGameId(activePickerRequestsRef.current));
        }
      }
    },
    [beginErrorRequest, commitRequestError, setManualGameDir],
  );

  const install = useCallback(
    async (gameId: string, mode?: InstallMode, style?: string): Promise<InstallResultView> => {
      if (installLockRef.current) {
        throw createApiError("INSTALL_FAILED", {
          detail: el.state.installBusyDetail,
        });
      }
      installLockRef.current = true;
      const errorRequest = beginErrorRequest();
      if (mountedRef.current) {
        setProgress(null);
        setInstallResult(null);
        setInstallingGameId(gameId);
      }
      try {
        const ready = subscriptionReadyRef.current;
        if (ready) await ready;
        const request = beginStateRequest();
        const result = await api.installMod(gameId, mode, style);
        const committed = commitRequestState(request, result.state);
        if (mountedRef.current && committed) setInstallResult(result);
        return result;
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      } finally {
        installLockRef.current = false;
        if (mountedRef.current) {
          setInstallingGameId((current) => (current === gameId ? null : current));
        }
      }
    },
    [beginErrorRequest, beginStateRequest, commitRequestError, commitRequestState],
  );

  const updateGame = useCallback(
    async (gameId: string): Promise<InstallResultView> => {
      const view = stateRef.current;
      const game = view?.games.find((item) => item.id === gameId);
      const mod = game?.mods[0];
      if (!mod) {
        const apiError = createApiError("GAME_UNKNOWN", {
          detail: el.state.gameUnknownDetail(gameId),
        });
        const request = beginErrorRequest();
        commitRequestError(request, apiError);
        throw apiError;
      }
      return install(gameId, undefined, styleForUpdate(mod));
    },
    [beginErrorRequest, commitRequestError, install],
  );

  const updateAll = useCallback(async (): Promise<UpdateAllResult> => {
    if (installLockRef.current) {
      throw createApiError("INSTALL_FAILED", {
        detail: el.state.installBusyDetail,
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

    beginErrorRequest();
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
      if (mountedRef.current) setUpdatingAll(false);
    }
    return { updatedGameIds, failed };
  }, [beginErrorRequest, install]);

  const restore = useCallback(
    async (gameId: string): Promise<RestoreResultView> => {
      const request = beginStateRequest();
      const errorRequest = beginErrorRequest();
      const actionId = ++gameActionSeqRef.current;
      activeRestoreRequestsRef.current.set(actionId, gameId);
      setRestoringGameId(gameId);
      setRestoreResult(null);
      try {
        const result = await api.restoreMod(gameId);
        const committed = commitRequestState(request, result.state);
        if (mountedRef.current && committed) setRestoreResult(result);
        return result;
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      } finally {
        activeRestoreRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setRestoringGameId(latestActiveGameId(activeRestoreRequestsRef.current));
        }
      }
    },
    [
      beginErrorRequest,
      beginStateRequest,
      commitRequestError,
      commitRequestState,
    ],
  );

  const checkMod = useCallback(
    async (gameId: string): Promise<AppStateView> => {
      const request = beginStateRequest();
      const errorRequest = beginErrorRequest();
      const actionId = ++gameActionSeqRef.current;
      activeCheckRequestsRef.current.set(actionId, gameId);
      setCheckingGameId(gameId);
      try {
        const view = await api.checkMod(gameId);
        commitRequestState(request, view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      } finally {
        activeCheckRequestsRef.current.delete(actionId);
        if (mountedRef.current) {
          setCheckingGameId(latestActiveGameId(activeCheckRequestsRef.current));
        }
      }
    },
    [
      beginErrorRequest,
      beginStateRequest,
      commitRequestError,
      commitRequestState,
    ],
  );

  const openKnownPath = useCallback(
    async (kind: KnownPathKind, gameId?: string): Promise<void> => {
      const errorRequest = beginErrorRequest();
      try {
        await api.openKnownPath(kind, gameId);
      } catch (err) {
        const apiError = normalizeApiError(err);
        commitRequestError(errorRequest, apiError);
        throw apiError;
      }
    },
    [beginErrorRequest, commitRequestError],
  );

  const restartAsAdmin = useCallback(async (): Promise<void> => {
    const errorRequest = beginErrorRequest();
    try {
      await api.restartAsAdmin();
    } catch (err) {
      const apiError = normalizeApiError(err);
      commitRequestError(errorRequest, apiError);
      throw apiError;
    }
  }, [beginErrorRequest, commitRequestError]);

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
      checkingUpdates,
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
      checkingUpdates,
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
