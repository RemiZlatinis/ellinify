import { StrictMode, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import {
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  getMockOpenedPaths,
  mockGetAppState,
  mockInstallMod,
  resetMock,
  setMockPickedFolder,
} from "@/lib/api.mock";
import { createApiError } from "@/lib/errors";
import type {
  AppStateView,
  InstallMode,
  InstallResultView,
  RestoreResultView,
} from "@/lib/contracts";
import {
  AppStateProvider,
  useApp,
  useGame,
  type ChooseFolderResult,
  type UpdateAllResult,
} from "./AppStateProvider";

const SOM = "shadow-of-mordor-goty";
const SOW = "shadow-of-war";

function makeWrapper(options: { autoLoad?: boolean; strict?: boolean } = {}) {
  const autoLoad = options.autoLoad ?? false;
  return function Wrapper({ children }: { children: ReactNode }) {
    const content = <AppStateProvider autoLoad={autoLoad}>{children}</AppStateProvider>;
    return options.strict ? <StrictMode>{content}</StrictMode> : content;
  };
}

function createStubAdapter(overrides: Partial<ApiAdapter> = {}): ApiAdapter {
  const notImplemented = () => Promise.reject(new Error("not implemented"));
  return {
    getAppState: notImplemented,
    refreshCatalog: notImplemented,
    refreshDetection: notImplemented,
    setManualGameDir: notImplemented,
    clearManualGameDir: notImplemented,
    installMod: notImplemented,
    restoreMod: notImplemented,
    checkMod: notImplemented,
    openKnownPath: notImplemented,
    restartAsAdmin: notImplemented,
    onInstallProgress: async () => () => {},
    pickFolder: async () => null,
    ...overrides,
  };
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    if (ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    } else {
      await Promise.resolve();
    }
  });
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("AppStateProvider loading", () => {
  it("auto-loads app state and exposes useGame selection", async () => {
    const { result } = renderHook(
      () => ({ app: useApp(), som: useGame(SOM), sow: useGame(SOW) }),
      { wrapper: makeWrapper({ autoLoad: true }) },
    );

    await waitFor(() => expect(result.current.app.loading).toBe(false));

    const { app, som, sow } = result.current;
    expect(app.error).toBeNull();
    expect(app.state?.games).toHaveLength(2);
    expect(app.busy).toBe(false);
    expect(app.actions).toBe(app.actions);
    expect(som.actions).toBe(app.actions);
    expect(som.game?.id).toBe(SOM);
    expect(som.mod?.nameEl).toBe("Ελληνικά (Κείμενο)");
    expect(som.installLocation?.status).toBe("ok");
    expect(som.installLocation?.active?.path).toBe(MOCK_SOM_PATH);
    expect(som.installState?.status).toBe("not_installed");
    expect(som.installing).toBe(false);
    expect(sow.game?.id).toBe(SOW);
    expect(sow.installLocation?.status).toBe("not_found");
    expect(typeof app.actions.install).toBe("function");
    expect(typeof app.actions.load).toBe("function");
  });

  it("loads safely under StrictMode double effects", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true, strict: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    const loadedState = result.current.state;
    await flush(10);
    expect(result.current.state).toBe(loadedState);
  });

  it("tracks loading and normalizes load rejections", async () => {
    let rejectLoad!: (reason: unknown) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: () =>
          new Promise<AppStateView>((_resolve, reject) => {
            rejectLoad = reject;
          }),
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.state).toBeNull();

    await act(async () => {
      rejectLoad("network down");
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.state).toBeNull();
    expect(result.current.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "network down",
      detail: null,
      retryable: false,
    });
    expect(result.current.busy).toBe(false);
  });

  it("does not auto-load when autoLoad is false", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: false }),
    });
    await flush(5);
    expect(result.current.state).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("throws when hooks are used outside the provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useApp())).toThrow(
      "useApp must be used within AppStateProvider",
    );
    spy.mockRestore();
  });
});

describe("AppStateProvider catalog and folder actions", () => {
  it("refreshes an offline catalog into a ready state", async () => {
    resetMock("offline");
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.state?.catalog.source).toBe("none");
    expect(result.current.state?.catalog.error?.code).toBe("CATALOG_FETCH_FAILED");
    expect(result.current.state?.games).toEqual([]);

    await act(async () => {
      await result.current.refreshCatalog();
    });
    expect(result.current.state?.catalog).toMatchObject({
      source: "remote",
      stale: false,
      error: null,
    });
    expect(result.current.state?.games).toHaveLength(2);
    expect(result.current.refreshingCatalog).toBe(false);
    expect(result.current.error).toBeNull();

    await act(async () => {
      await result.current.refreshDetection();
    });
    expect(result.current.refreshingDetection).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("stores normalized errors from failing actions and keeps state", async () => {
    const state = await mockGetAppState();
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => state,
        refreshCatalog: async () => {
          throw { code: "CATALOG_INVALID", detail: "bad json" };
        },
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    await act(async () => {
      await expect(result.current.refreshCatalog()).rejects.toMatchObject({
        code: "CATALOG_INVALID",
        message: el.errors.CATALOG_INVALID.message,
        detail: "bad json",
      });
    });
    expect(result.current.error).toMatchObject({
      code: "CATALOG_INVALID",
      message: el.errors.CATALOG_INVALID.message,
    });
    expect(result.current.state).toBe(state);
    expect(result.current.refreshingCatalog).toBe(false);
    expect(result.current.busy).toBe(false);

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it("tracks manual folder busy flags while a request is pending", async () => {
    const state = await mockGetAppState();
    let resolveManual!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        setManualGameDir: () =>
          new Promise<AppStateView>((resolve) => {
            resolveManual = resolve;
          }),
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: false }),
    });

    let pending!: Promise<AppStateView>;
    act(() => {
      pending = result.current.setManualGameDir(SOW, MOCK_SOW_PATH);
    });
    expect(result.current.updatingFolderGameId).toBe(SOW);
    expect(result.current.busy).toBe(true);

    await act(async () => {
      resolveManual(state);
      await pending;
    });
    expect(result.current.updatingFolderGameId).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(result.current.state).toBe(state);
  });

  it("supports chooseManualFolder success, cancel, invalid path and clearing", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    setMockPickedFolder(MOCK_SOW_PATH);
    let choice!: ChooseFolderResult;
    await act(async () => {
      choice = await result.current.chooseManualFolder(SOW);
    });
    expect(choice).toMatchObject({ ok: true, cancelled: false });
    expect(result.current.error).toBeNull();
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.manualPath).toBe(
      MOCK_SOW_PATH,
    );
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.status).toBe("ok");

    setMockPickedFolder(null);
    await act(async () => {
      choice = await result.current.chooseManualFolder(SOW);
    });
    expect(choice).toEqual({ ok: true, cancelled: true });
    expect(result.current.error).toBeNull();
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.manualPath).toBe(
      MOCK_SOW_PATH,
    );

    setMockPickedFolder("/tmp/not-a-game");
    await act(async () => {
      choice = await result.current.chooseManualFolder(SOW);
    });
    expect(choice.ok).toBe(false);
    if (!choice.ok) {
      expect(choice.error.code).toBe("GAME_DIR_INVALID");
      expect(choice.error.message).toBe(el.errors.GAME_DIR_INVALID.message);
    }
    expect(result.current.error?.code).toBe("GAME_DIR_INVALID");
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.manualPath).toBe(
      MOCK_SOW_PATH,
    );
    expect(result.current.pickingFolderGameId).toBeNull();
    expect(result.current.updatingFolderGameId).toBeNull();

    await act(async () => {
      await result.current.clearManualGameDir(SOW);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.manualPath).toBeNull();
    expect(result.current.state?.games.find((g) => g.id === SOW)?.install.status).toBe(
      "not_found",
    );

    await act(async () => {
      await expect(result.current.setManualGameDir(SOM, "/tmp/wrong")).rejects.toMatchObject({
        code: "GAME_DIR_INVALID",
        message: el.errors.GAME_DIR_INVALID.message,
      });
    });
    expect(result.current.error?.code).toBe("GAME_DIR_INVALID");
  });
});

describe("AppStateProvider install flow", () => {
  it("runs install with progress updates and stores the result state", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let installPromise!: Promise<InstallResultView>;
    act(() => {
      installPromise = result.current.install(SOM);
    });
    expect(result.current.installingGameId).toBe(SOM);
    expect(result.current.busy).toBe(true);

    await flush(55);
    expect(result.current.progress?.phase).toBe("downloading");
    expect(result.current.progress?.gameId).toBe(SOM);
    expect(result.current.progress?.percent).toBeGreaterThan(0);
    expect(result.current.installingGameId).toBe(SOM);

    await flush(320);
    let installed!: InstallResultView;
    await act(async () => {
      installed = await installPromise;
    });
    expect(installed.gameId).toBe(SOM);
    expect(result.current.progress).toMatchObject({
      phase: "done",
      percent: 100,
      messageEl: "Ολοκληρώθηκε.",
    });
    expect(result.current.installingGameId).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.installResult).toBe(installed);
    const som = result.current.state?.games.find((g) => g.id === SOM);
    expect(som?.mods[0]?.installState.status).toBe("installed");
    expect(som?.mods[0]?.installState.check?.ok).toBe(true);

    act(() => {
      result.current.resetInstall();
    });
    expect(result.current.progress).toBeNull();
    expect(result.current.installResult).toBeNull();
  });

  it("receives install progress under StrictMode", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true, strict: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let installPromise!: Promise<InstallResultView>;
    act(() => {
      installPromise = result.current.install(SOM);
    });
    await flush(320);
    let installed!: InstallResultView;
    await act(async () => {
      installed = await installPromise;
    });
    expect(installed.check.ok).toBe(true);
    expect(result.current.progress?.phase).toBe("done");
    expect(result.current.installingGameId).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("surfaces install failures with failed progress and clears busy state", async () => {
    resetMock("install-error");
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    type Settled =
      | { ok: true; result: InstallResultView }
      | { ok: false; error: unknown };
    let settled!: Promise<Settled>;
    act(() => {
      settled = result.current.install(SOM).then(
        (value): Settled => ({ ok: true, result: value }),
        (error: unknown): Settled => ({ ok: false, error }),
      );
    });
    expect(result.current.installingGameId).toBe(SOM);
    await flush(150);

    const outcome = await act(async () => settled);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("expected install failure");
    expect(outcome.error).toMatchObject({
      code: "INSTALL_FAILED",
      message: el.errors.INSTALL_FAILED.message,
    });
    expect(result.current.error).toMatchObject({
      code: "INSTALL_FAILED",
      retryable: true,
    });
    expect(result.current.error?.detail).toEqual(expect.any(String));
    expect(result.current.progress).toMatchObject({
      phase: "failed",
      messageEl: "Η εγκατάσταση σταμάτησε.",
    });
    expect(result.current.installingGameId).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(
      result.current.state?.games.find((g) => g.id === SOM)?.mods[0]?.installState.status,
    ).toBe("not_installed");
  });

  it("rejects preflight install errors and stores the API error", async () => {
    resetMock("legacy");
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    await act(async () => {
      await expect(result.current.install(SOM)).rejects.toMatchObject({
        code: "LEGACY_INSTALL_PRESENT",
        message: el.errors.LEGACY_INSTALL_PRESENT.message,
      });
    });
    expect(result.current.error?.code).toBe("LEGACY_INSTALL_PRESENT");
    expect(result.current.progress).toBeNull();
    expect(result.current.installingGameId).toBeNull();
    expect(result.current.busy).toBe(false);
  });
});

describe("AppStateProvider restore, check and open paths", () => {
  it("restores an installed game and stores the restore result", async () => {
    resetMock("installed");
    const { result } = renderHook(() => useGame(SOM), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.game).not.toBeNull());
    expect(result.current.installState?.status).toBe("installed");

    let restored!: RestoreResultView;
    await act(async () => {
      restored = await result.current.restore(SOM);
    });
    expect(restored).toMatchObject({ kind: "app", outcome: "restored", keptBackup: false });
    expect(result.current.restoreResult).toBe(restored);
    expect(result.current.restoringGameId).toBeNull();
    expect(result.current.restoring).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.installState?.status).toBe("not_installed");
    expect(result.current.busy).toBe(false);

    act(() => {
      result.current.clearRestoreResult();
    });
    expect(result.current.restoreResult).toBeNull();

    let again!: RestoreResultView;
    await act(async () => {
      again = await result.current.restore(SOM);
    });
    expect(again).toMatchObject({ kind: "none", outcome: "nothing_to_restore" });
  });

  it("handles restore refusal and keeps the damaged state", async () => {
    resetMock("backup-damaged");
    const { result } = renderHook(() => useGame(SOM), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.game).not.toBeNull());

    await act(async () => {
      await expect(result.current.restore(SOM)).rejects.toMatchObject({
        code: "BACKUP_DAMAGED",
        message: el.errors.BACKUP_DAMAGED.message,
      });
    });
    expect(result.current.error?.code).toBe("BACKUP_DAMAGED");
    expect(result.current.restoringGameId).toBeNull();
    expect(result.current.restoring).toBe(false);
    expect(result.current.restoreResult).toBeNull();
    expect(result.current.installState?.status).toBe("backup_damaged");
  });

  it("checks an installed mod and updates state", async () => {
    resetMock("installed");
    const { result } = renderHook(() => useGame(SOM), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.game).not.toBeNull());

    let checked!: AppStateView;
    await act(async () => {
      checked = await result.current.checkMod(SOM);
    });
    expect(checked.games[0]?.mods[0]?.installState.check?.ok).toBe(true);
    expect(result.current.checkingGameId).toBeNull();
    expect(result.current.checking).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.installState?.status).toBe("installed");
  });

  it("tracks checkMod busy state while pending", async () => {
    const state = await mockGetAppState();
    let resolveCheck!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        checkMod: () =>
          new Promise<AppStateView>((resolve) => {
            resolveCheck = resolve;
          }),
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: false }),
    });

    let pending!: Promise<AppStateView>;
    act(() => {
      pending = result.current.checkMod(SOM);
    });
    expect(result.current.checkingGameId).toBe(SOM);
    expect(result.current.busy).toBe(true);

    await act(async () => {
      resolveCheck(state);
      await pending;
    });
    expect(result.current.checkingGameId).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(result.current.state).toBe(state);
  });

  it("opens known paths and stores open errors", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    await act(async () => {
      await result.current.openKnownPath("gameDir", SOM);
    });
    expect(getMockOpenedPaths()).toContainEqual({
      kind: "gameDir",
      path: MOCK_SOM_PATH,
      gameId: SOM,
    });
    expect(result.current.error).toBeNull();

    await act(async () => {
      await expect(result.current.openKnownPath("backupDir", SOM)).rejects.toMatchObject({
        code: "OPEN_PATH_FAILED",
        message: el.errors.OPEN_PATH_FAILED.message,
      });
    });
    expect(result.current.error?.code).toBe("OPEN_PATH_FAILED");
  });
});

describe("AppStateProvider startup refresh and updates", () => {
  it("shows cached state immediately and refreshes catalog and detection in background", async () => {
    const cachedState = await mockGetAppState();
    cachedState.catalog = {
      source: "cache",
      fetchedAt: "2026-12-20T09:00:00Z",
      stale: false,
      error: null,
    };
    const freshState = await mockGetAppState();
    let resolveRefresh!: (view: AppStateView) => void;
    const getAppState = vi
      .fn()
      .mockResolvedValueOnce(cachedState)
      .mockImplementationOnce(
        () =>
          new Promise<AppStateView>((resolve) => {
            resolveRefresh = resolve;
          }),
      );
    setApiAdapter(createStubAdapter({ getAppState }));
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });

    await waitFor(() => expect(result.current.state).toEqual(cachedState));
    expect(result.current.loading).toBe(false);
    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBeNull();

    await waitFor(() => expect(getAppState).toHaveBeenCalledTimes(2));
    expect(getAppState.mock.calls[0]).toEqual([undefined]);
    expect(getAppState).toHaveBeenNthCalledWith(2, {
      refreshCatalog: true,
      refreshDetection: true,
    });
    expect(result.current.state).toEqual(cachedState);
    expect(result.current.busy).toBe(false);

    await act(async () => {
      resolveRefresh(freshState);
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.state).toEqual(freshState));
    expect(result.current.loading).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it("skips the startup refresh when the initial load was already remote", async () => {
    const state = await mockGetAppState();
    const getAppState = vi.fn(async () => state);
    setApiAdapter(createStubAdapter({ getAppState }));
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).toEqual(state));
    await flush(10);
    expect(getAppState).toHaveBeenCalledTimes(1);
  });

  it("keeps cached state usable when the background refresh fails", async () => {
    const cachedState = await mockGetAppState();
    cachedState.catalog = {
      source: "cache",
      fetchedAt: "2026-12-20T09:00:00Z",
      stale: false,
      error: null,
    };
    let rejectRefresh!: (reason: unknown) => void;
    const getAppState = vi
      .fn()
      .mockResolvedValueOnce(cachedState)
      .mockImplementationOnce(
        () =>
          new Promise<AppStateView>((_resolve, reject) => {
            rejectRefresh = reject;
          }),
      );
    setApiAdapter(createStubAdapter({ getAppState }));
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });

    await waitFor(() => expect(result.current.state).toEqual(cachedState));
    await waitFor(() => expect(getAppState).toHaveBeenCalledTimes(2));
    await act(async () => {
      rejectRefresh(new Error("offline"));
      await Promise.resolve();
    });
    await flush(10);
    expect(result.current.state).toEqual(cachedState);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it("does not let a late startup refresh overwrite newer action state", async () => {
    const cachedState = await mockGetAppState();
    cachedState.catalog = {
      source: "cache",
      fetchedAt: "2026-12-20T09:00:00Z",
      stale: false,
      error: null,
    };
    const staleRefresh = await mockGetAppState();
    const actionState = await mockGetAppState();
    const actionMod = actionState.games[0]?.mods[0];
    if (!actionMod) throw new Error("missing mod in mock state");
    actionMod.installState.status = "installed";
    let resolveRefresh!: (view: AppStateView) => void;
    const getAppState = vi
      .fn()
      .mockResolvedValueOnce(cachedState)
      .mockImplementationOnce(
        () =>
          new Promise<AppStateView>((resolve) => {
            resolveRefresh = resolve;
          }),
      );
    setApiAdapter(
      createStubAdapter({
        getAppState,
        setManualGameDir: async () => actionState,
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });

    await waitFor(() => expect(result.current.state).toEqual(cachedState));
    await waitFor(() => expect(getAppState).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.setManualGameDir(SOM, MOCK_SOM_PATH);
    });
    expect(result.current.state).toEqual(actionState);

    await act(async () => {
      resolveRefresh(staleRefresh);
      await Promise.resolve();
    });
    await flush(10);
    expect(result.current.state).toEqual(actionState);
  });

  it("passes the selected style to install and stores it", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let installed!: InstallResultView;
    let pending!: Promise<InstallResultView>;
    act(() => {
      pending = result.current.install(SOM, undefined, "subtitles");
    });
    await flush(320);
    await act(async () => {
      installed = await pending;
    });
    expect(installed.state.games.find((g) => g.id === SOM)?.mods[0]?.installState).toMatchObject({
      status: "installed",
      installedStyle: "subtitles",
    });
  });

  it("updateGame picks the installed style when updating a game", async () => {
    resetMock("installed-subtitles");
    const installSpy = vi.fn((gameId: string, _mode?: InstallMode, style?: string) =>
      mockInstallMod(gameId, undefined, style),
    );
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => mockGetAppState(opts),
        installMod: installSpy,
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let pending!: Promise<InstallResultView>;
    act(() => {
      pending = result.current.updateGame(SOM);
    });
    await flush(320);
    await act(async () => {
      await pending;
    });
    expect(installSpy).toHaveBeenCalledWith(SOM, undefined, "subtitles");
  });

  it("rejects overlapping installs while one is running", async () => {
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let first!: Promise<InstallResultView>;
    act(() => {
      first = result.current.install(SOM);
    });
    await expect(result.current.install(SOM)).rejects.toMatchObject({
      code: "INSTALL_FAILED",
    });
    await flush(320);
    await act(async () => {
      await first;
    });
  });

  it("updates all available games sequentially in catalog order", async () => {
    resetMock("update-all");
    const order: string[] = [];
    const installMod = vi.fn((gameId: string, mode?: InstallMode, style?: string) => {
      order.push(gameId);
      return mockInstallMod(gameId, mode, style);
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => mockGetAppState(opts),
        installMod,
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let pending!: Promise<UpdateAllResult>;
    act(() => {
      pending = result.current.updateAll();
    });
    expect(result.current.updatingAll).toBe(true);
    await flush(650);
    let outcome!: UpdateAllResult;
    await act(async () => {
      outcome = await pending;
    });
    expect(outcome).toEqual({ updatedGameIds: [SOM, SOW], failed: [] });
    expect(order).toEqual([SOM, SOW]);
    expect(result.current.updatingAll).toBe(false);
    expect(result.current.busy).toBe(false);
    const updated = result.current.state?.games.map((game) => [
      game.id,
      game.mods[0]?.installState.status,
      game.mods[0]?.installState.installedStyle,
    ]);
    expect(updated).toEqual([
      [SOM, "installed", "full"],
      [SOW, "installed", "full"],
    ]);
  });

  it("collects partial update failures and keeps going", async () => {
    resetMock("update-all");
    const installMod = vi.fn((gameId: string, mode?: InstallMode, style?: string) => {
      if (gameId === SOW) {
        return Promise.reject(
          createApiError("INSTALL_FAILED", { detail: "δοκιμή: απέτυχε" }),
        );
      }
      return mockInstallMod(gameId, mode, style);
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => mockGetAppState(opts),
        installMod,
      }),
    );
    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper({ autoLoad: true }),
    });
    await waitFor(() => expect(result.current.state).not.toBeNull());

    let pending!: Promise<UpdateAllResult>;
    act(() => {
      pending = result.current.updateAll();
    });
    await flush(400);
    let outcome!: UpdateAllResult;
    await act(async () => {
      outcome = await pending;
    });
    expect(outcome.updatedGameIds).toEqual([SOM]);
    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0]).toMatchObject({
      gameId: SOW,
      error: { code: "INSTALL_FAILED", message: el.errors.INSTALL_FAILED.message },
    });
    const somState = result.current.state?.games.find((g) => g.id === SOM)?.mods[0]?.installState;
    const sowState = result.current.state?.games.find((g) => g.id === SOW)?.mods[0]?.installState;
    expect(somState?.status).toBe("installed");
    expect(sowState?.status).toBe("update_available");
    expect(result.current.updatingAll).toBe(false);
  });
});
