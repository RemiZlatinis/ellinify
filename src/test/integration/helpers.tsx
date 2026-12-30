import { render } from "@testing-library/react";
import { App } from "@/App";
import type { View } from "@/app/view";
import { type ApiAdapter } from "@/lib/api";
import * as mockApi from "@/lib/api.mock";
import { AppStateProvider } from "@/state";

export const SOM_ID = "shadow-of-mordor-goty";
export const SOW_ID = "shadow-of-war";
export const SOM_TITLE = "Middle-earth: Shadow of Mordor";
export const SOW_TITLE = "Middle-earth: Shadow of War";
export const LONG_TIMEOUT = { timeout: 6000 };

export function mockAdapterWith(overrides: Partial<ApiAdapter> = {}): ApiAdapter {
  return {
    getAppState: (opts) => mockApi.mockGetAppState(opts),
    refreshCatalog: () => mockApi.mockRefreshCatalog(),
    refreshDetection: () => mockApi.mockRefreshDetection(),
    setManualGameDir: (gameId, path) => mockApi.mockSetManualGameDir(gameId, path),
    clearManualGameDir: (gameId) => mockApi.mockClearManualGameDir(gameId),
    installMod: (gameId, mode, style) => mockApi.mockInstallMod(gameId, mode, style),
    restoreMod: (gameId) => mockApi.mockRestoreMod(gameId),
    checkMod: (gameId) => mockApi.mockCheckMod(gameId),
    openKnownPath: (kind, gameId) => mockApi.mockOpenKnownPath(kind, gameId),
    restartAsAdmin: () => mockApi.mockRestartAsAdmin(),
    onInstallProgress: (cb) => mockApi.mockOnInstallProgress(cb),
    pickFolder: () => mockApi.mockPickFolder(),
    ...overrides,
  };
}

export function renderApp(initialView?: View) {
  return render(
    <AppStateProvider>
      <App initialView={initialView} />
    </AppStateProvider>,
  );
}
