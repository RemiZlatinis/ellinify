import { useState, type ReactNode } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { el } from "@/i18n/el";
import {
  resetApiAdapter,
  setApiAdapter,
  type ApiAdapter,
} from "@/lib/api";
import {
  MOCK_SOM_PATH,
  mockGetAppState,
  mockInstallMod,
  resetMock,
} from "@/lib/api.mock";
import type { AppStateView } from "@/lib/contracts";
import { AppStateProvider, useApp } from "./AppStateProvider";

const SOM = "shadow-of-mordor-goty";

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

function makeWrapper(autoLoad = false) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <AppStateProvider autoLoad={autoLoad}>{children}</AppStateProvider>;
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  vi.restoreAllMocks();
  resetApiAdapter();
  resetMock("default");
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("AppStateProvider refinements", () => {
  it("keeps the newest load result and clears loading when it settles", async () => {
    const first = deferred<AppStateView>();
    const second = deferred<AppStateView>();
    const firstState = await mockGetAppState();
    const secondState = await mockGetAppState();
    secondState.catalog.source = "cache";
    const getAppState = vi
      .fn<ApiAdapter["getAppState"]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    setApiAdapter(createStubAdapter({ getAppState }));

    const { result } = renderHook(() => useApp(), { wrapper: makeWrapper() });
    let firstLoad!: Promise<AppStateView>;
    let secondLoad!: Promise<AppStateView>;
    act(() => {
      firstLoad = result.current.load();
      secondLoad = result.current.load();
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      second.resolve(secondState);
      await secondLoad;
    });
    expect(result.current.state).toBe(secondState);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      first.resolve(firstState);
      await firstLoad;
    });
    expect(result.current.state).toBe(secondState);
    expect(result.current.error).toBeNull();
  });

  it("coalesces catalog refreshes and ignores one made stale by a newer action", async () => {
    const refreshResult = await mockGetAppState();
    const actionResult = await mockGetAppState();
    actionResult.games[0]!.install.manualPath = MOCK_SOM_PATH;
    let resolveRefresh!: (view: AppStateView) => void;
    const refreshCatalog = vi.fn(
      () =>
        new Promise<AppStateView>((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    const setManualGameDir = vi.fn(async () => actionResult);
    setApiAdapter(createStubAdapter({ refreshCatalog, setManualGameDir }));

    const { result } = renderHook(() => useApp(), { wrapper: makeWrapper() });
    let refreshA!: Promise<AppStateView>;
    let refreshB!: Promise<AppStateView>;
    act(() => {
      refreshA = result.current.refreshCatalog();
      refreshB = result.current.refreshCatalog();
    });
    expect(refreshA).toBe(refreshB);
    expect(result.current.refreshingCatalog).toBe(true);
    await waitFor(() => expect(refreshCatalog).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.setManualGameDir(SOM, MOCK_SOM_PATH);
    });
    expect(result.current.state).toBe(actionResult);

    await act(async () => {
      resolveRefresh(refreshResult);
      await refreshA;
    });
    expect(result.current.state).toBe(actionResult);
    expect(result.current.refreshingCatalog).toBe(false);
  });

  it("normalizes catalog errors and lets an explicit retry recover", async () => {
    const recoveredState = await mockGetAppState();
    const refreshCatalog = vi
      .fn<ApiAdapter["refreshCatalog"]>()
      .mockRejectedValueOnce({ code: "CATALOG_FETCH_FAILED", detail: "offline" })
      .mockResolvedValueOnce(recoveredState);
    setApiAdapter(createStubAdapter({ refreshCatalog }));

    const { result } = renderHook(() => useApp(), { wrapper: makeWrapper() });
    let failedRefresh!: Promise<AppStateView>;
    act(() => {
      failedRefresh = result.current.refreshCatalog();
    });
    expect(result.current.refreshingCatalog).toBe(true);
    await act(async () => {
      await expect(failedRefresh).rejects.toMatchObject({
        code: "CATALOG_FETCH_FAILED",
        message: el.errors.CATALOG_FETCH_FAILED.message,
        detail: "offline",
        retryable: true,
      });
    });
    expect(result.current.error).toMatchObject({
      code: "CATALOG_FETCH_FAILED",
      retryable: true,
    });
    expect(result.current.refreshingCatalog).toBe(false);

    await act(async () => {
      await result.current.refreshCatalog();
    });
    expect(result.current.state).toBe(recoveredState);
    expect(result.current.error).toBeNull();
    expect(result.current.refreshingCatalog).toBe(false);
  });

  it("does not restore a dismissed error when an older refresh fails", async () => {
    const refresh = deferred<AppStateView>();
    const refreshCatalog = vi.fn(() => refresh.promise);
    setApiAdapter(createStubAdapter({ refreshCatalog }));

    const { result } = renderHook(() => useApp(), { wrapper: makeWrapper() });
    let pending!: Promise<AppStateView>;
    act(() => {
      pending = result.current.refreshCatalog();
    });
    await waitFor(() => expect(refreshCatalog).toHaveBeenCalledTimes(1));
    act(() => result.current.clearError());

    await act(async () => {
      refresh.reject({ code: "CATALOG_FETCH_FAILED", detail: "offline" });
      await expect(pending).rejects.toMatchObject({ code: "CATALOG_FETCH_FAILED" });
    });
    expect(result.current.error).toBeNull();
    expect(result.current.refreshingCatalog).toBe(false);
  });

  it("refreshes stale cached state in the background without blocking it", async () => {
    const cachedState = await mockGetAppState();
    cachedState.catalog = {
      source: "cache",
      fetchedAt: "2026-12-20T09:00:00Z",
      stale: true,
      error: {
        code: "CATALOG_FETCH_FAILED",
        message: el.errors.CATALOG_FETCH_FAILED.message,
        detail: null,
        retryable: true,
      },
    };
    const refreshedState = await mockGetAppState();
    const getAppState = vi
      .fn<ApiAdapter["getAppState"]>()
      .mockResolvedValueOnce(cachedState)
      .mockResolvedValueOnce(refreshedState);
    setApiAdapter(createStubAdapter({ getAppState }));

    const { result } = renderHook(() => useApp(), {
      wrapper: makeWrapper(true),
    });
    await waitFor(() => expect(getAppState).toHaveBeenCalledTimes(2));
    expect(getAppState).toHaveBeenNthCalledWith(2, {
      refreshCatalog: true,
      refreshDetection: true,
    });
    await waitFor(() => expect(result.current.state).toBe(refreshedState));
    expect(result.current.loading).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it("settles an in-flight mock install when the mock backend resets", async () => {
    const install = mockInstallMod(SOM);
    const settled = install.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    resetMock("default");

    await expect(settled).resolves.toMatchObject({
      ok: false,
      error: {
        code: "INSTALL_FAILED",
        retryable: true,
      },
    });
  });
});

let brokenRenderCount = 0;

function BrokenPage(): ReactNode {
  brokenRenderCount += 1;
  throw new Error("broken page");
}

function PageSwitcher() {
  const [showBroken, setShowBroken] = useState(true);
  const [, setTick] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setShowBroken(false)}>
        Open a safe page
      </button>
      <button type="button" onClick={() => setTick((tick) => tick + 1)}>
        Rerender
      </button>
      <ErrorBoundary>
        {showBroken ? <BrokenPage /> : <p>Safe page</p>}
      </ErrorBoundary>
    </>
  );
}

describe("ErrorBoundary recovery", () => {
  it("recovers when the parent replaces a failed page", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<PageSwitcher />);

    expect(screen.getByRole("alert")).toHaveTextContent(el.app.fallbackErrorTitle);
    await user.click(screen.getByRole("button", { name: "Open a safe page" }));
    await waitFor(() => expect(screen.getByText("Safe page")).toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not retry the same failed page on unrelated rerenders", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    brokenRenderCount = 0;
    render(<PageSwitcher />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    const rendersAfterError = brokenRenderCount;
    await user.click(screen.getByRole("button", { name: "Rerender" }));
    await user.click(screen.getByRole("button", { name: "Rerender" }));

    expect(screen.getByRole("alert")).toHaveTextContent(el.app.fallbackErrorTitle);
    expect(brokenRenderCount).toBe(rendersAfterError);
  });
});
