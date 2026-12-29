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
import { normalizeApiError } from "@/lib/errors";
import {
  AppStateContext,
  type AppActions,
  type AppStateContextValue,
  type ChooseFolderResult,
} from "./context";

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

  const loadSeqRef = useRef(0);
  const unlistenRef = useRef<(() => void) | null>(null);
  const subscriptionReadyRef = useRef<Promise<void> | null>(null);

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

  const load = useCallback(async (opts?: GetAppStateArgs): Promise<AppStateView> => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setLoading(true);
    setError(null);
    try {
      const view = await api.getAppState(opts);
      if (loadSeqRef.current === seq) {
        setState(view);
        setLoading(false);
      }
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      if (loadSeqRef.current === seq) {
        setError(apiError);
        setLoading(false);
      }
      throw apiError;
    }
  }, []);

  useEffect(() => {
    if (!autoLoad) return;
    void load().catch(() => undefined);
    return () => {
      // Invalidate an in-flight load on unmount / StrictMode remount.
      loadSeqRef.current += 1;
    };
  }, [autoLoad, load]);

  const refreshCatalog = useCallback(async (): Promise<AppStateView> => {
    setRefreshingCatalog(true);
    setError(null);
    try {
      const view = await api.refreshCatalog();
      setState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setRefreshingCatalog(false);
    }
  }, []);

  const refreshDetection = useCallback(async (): Promise<AppStateView> => {
    setRefreshingDetection(true);
    setError(null);
    try {
      const view = await api.refreshDetection();
      setState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setRefreshingDetection(false);
    }
  }, []);

  const setManualGameDir = useCallback(
    async (gameId: string, path: string): Promise<AppStateView> => {
      setUpdatingFolderGameId(gameId);
      setError(null);
      try {
        const view = await api.setManualGameDir(gameId, path);
        setState(view);
        return view;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setUpdatingFolderGameId((current) => (current === gameId ? null : current));
      }
    },
    [],
  );

  const clearManualGameDir = useCallback(async (gameId: string): Promise<AppStateView> => {
    setUpdatingFolderGameId(gameId);
    setError(null);
    try {
      const view = await api.clearManualGameDir(gameId);
      setState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setUpdatingFolderGameId((current) => (current === gameId ? null : current));
    }
  }, []);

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
    async (gameId: string, mode?: InstallMode): Promise<InstallResultView> => {
      setError(null);
      setProgress(null);
      setInstallResult(null);
      setInstallingGameId(gameId);
      try {
        const ready = subscriptionReadyRef.current;
        if (ready) await ready;
        const result = await api.installMod(gameId, mode);
        setState(result.state);
        setInstallResult(result);
        return result;
      } catch (err) {
        const apiError = normalizeApiError(err);
        setError(apiError);
        throw apiError;
      } finally {
        setInstallingGameId((current) => (current === gameId ? null : current));
      }
    },
    [],
  );

  const restore = useCallback(async (gameId: string): Promise<RestoreResultView> => {
    setRestoringGameId(gameId);
    setError(null);
    setRestoreResult(null);
    try {
      const result = await api.restoreMod(gameId);
      setState(result.state);
      setRestoreResult(result);
      return result;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setRestoringGameId((current) => (current === gameId ? null : current));
    }
  }, []);

  const checkMod = useCallback(async (gameId: string): Promise<AppStateView> => {
    setCheckingGameId(gameId);
    setError(null);
    try {
      const view = await api.checkMod(gameId);
      setState(view);
      return view;
    } catch (err) {
      const apiError = normalizeApiError(err);
      setError(apiError);
      throw apiError;
    } finally {
      setCheckingGameId((current) => (current === gameId ? null : current));
    }
  }, []);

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

  const actions = useMemo<AppActions>(
    () => ({
      load,
      refreshCatalog,
      refreshDetection,
      setManualGameDir,
      clearManualGameDir,
      chooseManualFolder,
      install,
      restore,
      checkMod,
      openKnownPath,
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
      restore,
      checkMod,
      openKnownPath,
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
      busy,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export { AppStateContext };
export type { AppActions, AppStateContextValue, ChooseFolderResult };
export { useApp, useGame, type UseGameResult } from "./hooks";
