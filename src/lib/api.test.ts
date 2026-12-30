import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import {
  PICK_FOLDER_TITLE,
  api,
  createTauriAdapter,
  getAppState,
  isMockMode,
  normalizePickedPath,
  resetApiAdapter,
  setApiAdapter,
  type ApiAdapter,
  type TauriDeps,
} from "./api";
import { resetMock } from "./api.mock";
import {
  INSTALL_PROGRESS_EVENT,
  type AppStateView,
  type InstallProgressEvent,
  type InstallResultView,
  type RestoreResultView,
} from "./contracts";

const TAURI_KEY = "__TAURI_INTERNALS__";

function setTauriRuntime(enabled: boolean): void {
  const w = window as unknown as Record<string, unknown>;
  if (enabled) {
    w[TAURI_KEY] = {};
  } else {
    delete w[TAURI_KEY];
  }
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

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  setTauriRuntime(false);
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  setTauriRuntime(false);
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
});

describe("isMockMode", () => {
  it("uses mock mode outside Tauri", () => {
    expect(isMockMode()).toBe(true);
  });

  it("uses the real adapter inside Tauri by default", () => {
    setTauriRuntime(true);
    expect(isMockMode()).toBe(false);
  });

  it("can be forced with localStorage.ellinify.mock === '1'", () => {
    setTauriRuntime(true);
    localStorage.setItem("ellinify.mock", "1");
    expect(isMockMode()).toBe(true);
    localStorage.setItem("ellinify.mock", "0");
    expect(isMockMode()).toBe(false);
  });

  it("can be forced with a ?mock= query parameter", () => {
    setTauriRuntime(true);
    window.history.replaceState(null, "", "/?mock=1");
    expect(isMockMode()).toBe(true);
    window.history.replaceState(null, "", "/?mock=installed");
    expect(isMockMode()).toBe(true);
    window.history.replaceState(null, "", "/?mock=0");
    expect(isMockMode()).toBe(false);
  });
});

describe("normalizePickedPath", () => {
  it("normalizes string, array and null results", () => {
    expect(normalizePickedPath("/games/ShadowOfMordor")).toBe("/games/ShadowOfMordor");
    expect(normalizePickedPath(["/games/ShadowOfWar", "/other"])).toBe("/games/ShadowOfWar");
    expect(normalizePickedPath([])).toBeNull();
    expect(normalizePickedPath(null)).toBeNull();
    expect(normalizePickedPath(undefined)).toBeNull();
    expect(normalizePickedPath("")).toBeNull();
    expect(normalizePickedPath("   ")).toBeNull();
    expect(normalizePickedPath(["", "/second"])).toBe("/second");
    expect(normalizePickedPath(42)).toBeNull();
  });
});

describe("createTauriAdapter", () => {
  it("invokes every command with snake_case names and camelCase args", async () => {
    const calls: { cmd: string; args: Record<string, unknown> | undefined }[] = [];
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return { echoed: cmd };
    });
    const adapter = createTauriAdapter({ invoke });

    await adapter.getAppState();
    await adapter.getAppState({ refreshCatalog: true });
    await adapter.getAppState({ refreshDetection: true });
    await adapter.refreshCatalog();
    await adapter.refreshDetection();
    await adapter.setManualGameDir("shadow-of-war", "/games/ShadowOfWar");
    await adapter.clearManualGameDir("shadow-of-war");
    await adapter.installMod("shadow-of-mordor-goty");
    await adapter.installMod("shadow-of-mordor-goty", "archive");
    await adapter.installMod("shadow-of-mordor-goty", "overlay", "subtitles");
    await adapter.restoreMod("shadow-of-mordor-goty");
    await adapter.checkMod("shadow-of-mordor-goty");
    await adapter.openKnownPath("gameDir", "shadow-of-mordor-goty");
    await adapter.openKnownPath("configDir");
    await adapter.restartAsAdmin();

    expect(calls).toEqual([
      { cmd: "get_app_state", args: {} },
      { cmd: "get_app_state", args: { refreshCatalog: true } },
      { cmd: "get_app_state", args: { refreshDetection: true } },
      { cmd: "refresh_catalog", args: {} },
      { cmd: "refresh_detection", args: {} },
      { cmd: "set_manual_game_dir", args: { gameId: "shadow-of-war", path: "/games/ShadowOfWar" } },
      { cmd: "clear_manual_game_dir", args: { gameId: "shadow-of-war" } },
      { cmd: "install_mod", args: { gameId: "shadow-of-mordor-goty" } },
      { cmd: "install_mod", args: { gameId: "shadow-of-mordor-goty", mode: "archive" } },
      {
        cmd: "install_mod",
        args: { gameId: "shadow-of-mordor-goty", mode: "overlay", style: "subtitles" },
      },
      { cmd: "restore_mod", args: { gameId: "shadow-of-mordor-goty" } },
      { cmd: "check_mod", args: { gameId: "shadow-of-mordor-goty" } },
      { cmd: "open_known_path", args: { kind: "gameDir", gameId: "shadow-of-mordor-goty" } },
      { cmd: "open_known_path", args: { kind: "configDir" } },
      { cmd: "restart_as_admin", args: {} },
    ]);
    expect(invoke).toHaveBeenCalledTimes(calls.length);
  });

  it("returns the invoke result and normalizes ApiError object rejections", async () => {
    const payload = { app: { name: "Ellinify" } } as unknown as AppStateView;
    const okAdapter = createTauriAdapter({ invoke: async () => payload });
    expect(await okAdapter.refreshCatalog()).toBe(payload);

    const apiError = {
      code: "CATALOG_FETCH_FAILED",
      message: el.errors.CATALOG_FETCH_FAILED.message,
      detail: "offline",
      retryable: true,
    };
    const failAdapter = createTauriAdapter({
      invoke: async () => {
        throw apiError;
      },
    });
    await expect(failAdapter.refreshCatalog()).rejects.toEqual(apiError);
  });

  it("normalizes string, Error and partial-object rejections", async () => {
    const fromString = createTauriAdapter({
      invoke: async () => {
        throw "δεν υπάρχει δίκτυο";
      },
    });
    await expect(fromString.refreshCatalog()).rejects.toEqual({
      code: "INTERNAL_ERROR",
      message: "δεν υπάρχει δίκτυο",
      detail: null,
      retryable: false,
    });

    const fromError = createTauriAdapter({
      invoke: async () => {
        throw new Error("boom");
      },
    });
    await expect(fromError.checkMod("shadow-of-war")).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      message: "boom",
      detail: null,
      retryable: false,
    });

    const fromPartial = createTauriAdapter({
      invoke: async () => {
        throw { code: "GAME_DIR_INVALID", detail: "missing archcfg" };
      },
    });
    await expect(fromPartial.setManualGameDir("shadow-of-war", "/tmp/x")).rejects.toEqual({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
      detail: "missing archcfg",
      retryable: false,
    });
  });

  it("subscribes to install-progress events with listen and forwards payloads", async () => {
    const handlers: ((event: { payload: unknown }) => void)[] = [];
    const unlisten = vi.fn();
    const listen = vi.fn(
      async (_event: string, handler: (event: { payload: unknown }) => void) => {
        handlers.push(handler);
        return unlisten;
      },
    );
    const adapter = createTauriAdapter({ listen });
    const received: InstallProgressEvent[] = [];
    const stop = await adapter.onInstallProgress((event) => received.push(event));

    expect(listen).toHaveBeenCalledTimes(1);
    expect(listen.mock.calls[0]?.[0]).toBe(INSTALL_PROGRESS_EVENT);

    const event: InstallProgressEvent = {
      gameId: "shadow-of-mordor-goty",
      phase: "downloading",
      percent: 47,
      downloadedBytes: 1_400_000,
      totalBytes: 2_978_714,
      messageEl: "Κατεβάζουμε τη μετάφραση…",
    };
    const handler = handlers[0];
    expect(handler).toBeDefined();
    handler?.({ payload: event });
    expect(received).toEqual([event]);

    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("opens a directory picker with Greek title and normalizes results", async () => {
    const open = vi.fn<TauriDeps["open"]>(async () => "/games/ShadowOfMordor");
    const adapter = createTauriAdapter({ open });
    await expect(adapter.pickFolder()).resolves.toBe("/games/ShadowOfMordor");
    expect(open).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: PICK_FOLDER_TITLE,
    });
    expect(PICK_FOLDER_TITLE).toBe("Διάλεξε τον φάκελο του παιχνιδιού");

    open.mockResolvedValueOnce(["/games/ShadowOfWar"]);
    await expect(adapter.pickFolder()).resolves.toBe("/games/ShadowOfWar");

    open.mockResolvedValueOnce(null);
    await expect(adapter.pickFolder()).resolves.toBeNull();

    open.mockRejectedValueOnce("picker crashed");
    await expect(adapter.pickFolder()).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      message: "picker crashed",
    });
  });
});

describe("api adapter indirection", () => {
  it("routes api calls through an injected adapter and normalizes its errors", async () => {
    const state = { games: [] } as unknown as AppStateView;
    const installResult = { gameId: "shadow-of-war" } as unknown as InstallResultView;
    const restoreResult = { gameId: "shadow-of-war" } as unknown as RestoreResultView;
    const progressEvent: InstallProgressEvent = {
      gameId: "shadow-of-war",
      phase: "preparing",
      percent: 2,
      downloadedBytes: null,
      totalBytes: null,
      messageEl: "Ελέγχουμε τα αρχεία του παιχνιδιού…",
    };
    const onInstallProgress = vi.fn(async (cb: (event: InstallProgressEvent) => void) => {
      cb(progressEvent);
      return () => {};
    });
    const adapter = createStubAdapter({
      getAppState: vi.fn(async () => state),
      refreshCatalog: vi.fn(async () => state),
      refreshDetection: vi.fn(async () => state),
      setManualGameDir: vi.fn(async () => state),
      clearManualGameDir: vi.fn(async () => state),
      installMod: vi.fn(async () => installResult),
      restoreMod: vi.fn(async () => restoreResult),
      checkMod: vi.fn(async () => state),
      openKnownPath: vi.fn(async () => undefined),
      restartAsAdmin: vi.fn(async () => undefined),
      onInstallProgress,
      pickFolder: vi.fn(async () => "/games/ShadowOfWar"),
    });
    setApiAdapter(adapter);

    await expect(api.getAppState({ refreshCatalog: true })).resolves.toBe(state);
    expect(adapter.getAppState).toHaveBeenCalledWith({ refreshCatalog: true });
    await expect(api.refreshCatalog()).resolves.toBe(state);
    await expect(api.refreshDetection()).resolves.toBe(state);
    await expect(api.setManualGameDir("shadow-of-war", "/games/ShadowOfWar")).resolves.toBe(state);
    await expect(api.clearManualGameDir("shadow-of-war")).resolves.toBe(state);
    await expect(api.installMod("shadow-of-war", "archive", "subtitles")).resolves.toBe(installResult);
    expect(adapter.installMod).toHaveBeenCalledWith("shadow-of-war", "archive", "subtitles");
    await expect(api.restoreMod("shadow-of-war")).resolves.toBe(restoreResult);
    await expect(api.checkMod("shadow-of-war")).resolves.toBe(state);
    await expect(api.openKnownPath("gameDir", "shadow-of-war")).resolves.toBeUndefined();
    await expect(api.pickFolder()).resolves.toBe("/games/ShadowOfWar");

    const heard: InstallProgressEvent[] = [];
    const stop = await api.onInstallProgress((event) => heard.push(event));
    expect(heard).toEqual([progressEvent]);
    expect(onInstallProgress).toHaveBeenCalledTimes(1);
    stop();

    const broken = createStubAdapter({
      refreshCatalog: async () => {
        throw "network down";
      },
    });
    setApiAdapter(broken);
    await expect(api.refreshCatalog()).rejects.toEqual({
      code: "INTERNAL_ERROR",
      message: "network down",
      detail: null,
      retryable: false,
    });
  });

  it("uses the mock backend by default in the browser", async () => {
    const state = await getAppState();
    expect(state.games).toHaveLength(2);
    expect(api.isMockMode()).toBe(true);
  });
});
