import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import {
  MOCK_INVALID_PATH,
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  getMockOpenedPaths,
  mockGetAppState,
  resetMock,
  setMockPickedFolder,
} from "@/lib/api.mock";
import type { AppStateView } from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { AppStateProvider } from "@/state";
import { SettingsPage } from "./SettingsPage";
import { settingsCopy } from "./copy";

const SOM_TITLE = "Middle-earth: Shadow of Mordor — Game of the Year Edition";
const SOW_TITLE = "Middle-earth: Shadow of War";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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
    onInstallProgress: async () => () => {},
    pickFolder: async () => null,
    ...overrides,
  };
}

function renderSettings(onBack = vi.fn()) {
  const view = render(
    <AppStateProvider>
      <SettingsPage onBack={onBack} />
    </AppStateProvider>,
  );
  return { ...view, onBack };
}

beforeEach(() => {
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
});

describe("SettingsPage rendering and navigation", () => {
  it("renders game paths, catalog details, app info and back callback", async () => {
    const user = userEvent.setup();
    const { onBack } = renderSettings();

    expect(
      await screen.findByRole("heading", { level: 1, name: settingsCopy.title }),
    ).toBeInTheDocument();
    const somArticle = await screen.findByRole("article", { name: SOM_TITLE });
    const sowArticle = screen.getByRole("article", { name: SOW_TITLE });

    expect(within(somArticle).getByText(MOCK_SOM_PATH)).toBeInTheDocument();
    expect(within(somArticle).getByText("Πηγή: Steam")).toBeInTheDocument();
    expect(
      within(somArticle).queryByRole("button", { name: settingsCopy.clearOverride }),
    ).toBeNull();

    expect(within(sowArticle).getByText(settingsCopy.noPath)).toBeInTheDocument();
    expect(within(sowArticle).queryByText(/Πηγή:/)).toBeNull();

    expect(
      screen.getByText(
        "https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.remote)).toBeInTheDocument();
    expect(screen.getByText(formatDateTime("2026-12-29T12:00:00Z"))).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: settingsCopy.catalogRefresh }),
    ).toBeInTheDocument();

    expect(screen.getByText("Ellinify")).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    expect(screen.getByText(settingsCopy.noTelemetry)).toBeInTheDocument();
    expect(screen.getByText(settingsCopy.languageValue)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();

    await user.click(screen.getByRole("button", { name: el.nav.back }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders the page header and back button when used without a provider", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(<SettingsPage onBack={onBack} />);
    expect(
      screen.getByRole("heading", { level: 1, name: settingsCopy.title }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: el.nav.back }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsPage game folders", () => {
  it("shows an inline Greek validation error when the picked folder is invalid", async () => {
    resetMock("default");
    setMockPickedFolder(MOCK_INVALID_PATH);
    const user = userEvent.setup();
    renderSettings();

    const sowArticle = await screen.findByRole("article", { name: SOW_TITLE });
    const somArticle = screen.getByRole("article", { name: SOM_TITLE });
    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }));

    expect(await within(sowArticle).findByText(el.errors.GAME_DIR_INVALID.title)).toBeInTheDocument();
    expect(within(sowArticle).getByText(el.errors.GAME_DIR_INVALID.message)).toBeInTheDocument();
    expect(within(sowArticle).getByText(el.errors.GAME_DIR_INVALID.hint)).toBeInTheDocument();
    expect(within(sowArticle).getByText(settingsCopy.noPath)).toBeInTheDocument();
    expect(within(somArticle).queryByText(el.errors.GAME_DIR_INVALID.title)).toBeNull();
    expect(
      within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }),
    ).toBeEnabled();
  });

  it("sets a manual folder, shows the override, then clears it back to auto detection", async () => {
    resetMock("default");
    setMockPickedFolder(MOCK_SOW_PATH);
    const user = userEvent.setup();
    renderSettings();

    const sowArticle = await screen.findByRole("article", { name: SOW_TITLE });
    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }));

    await waitFor(() =>
      expect(within(sowArticle).getByText(MOCK_SOW_PATH)).toBeInTheDocument(),
    );
    expect(within(sowArticle).getByText(settingsCopy.manualNote)).toBeInTheDocument();
    expect(within(sowArticle).getByText("Πηγή: Χειροκίνητο")).toBeInTheDocument();
    const clearButton = within(sowArticle).getByRole("button", {
      name: settingsCopy.clearOverride,
    });

    await user.click(clearButton);
    await waitFor(() => expect(within(sowArticle).queryByText(MOCK_SOW_PATH)).toBeNull());
    expect(within(sowArticle).getByText(settingsCopy.noPath)).toBeInTheDocument();
    expect(within(sowArticle).getByText(settingsCopy.clearFeedback)).toBeInTheDocument();
    expect(
      within(sowArticle).queryByRole("button", { name: settingsCopy.clearOverride }),
    ).toBeNull();
  });
});

describe("SettingsPage catalog refresh", () => {
  it("refreshes a stale catalog and shows success feedback", async () => {
    resetMock("stale");
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByText(el.status.catalogStale)).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.cache)).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.title)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: settingsCopy.catalogRefresh }));

    expect(await screen.findByText(settingsCopy.catalogRefreshSuccess)).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.remote)).toBeInTheDocument();
    expect(screen.queryByText(el.status.catalogStale)).toBeNull();
    expect(screen.queryByText(el.errors.CATALOG_FETCH_FAILED.title)).toBeNull();
  });

  it("shows inline Greek error feedback when refresh fails", async () => {
    resetMock("default");
    const state = await mockGetAppState();
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(state),
        refreshCatalog: async () => {
          throw createApiError("CATALOG_FETCH_FAILED", {
            detail: "δοκιμή: εκτός σύνδεσης",
          });
        },
      }),
    );
    const user = userEvent.setup();
    renderSettings();

    await screen.findByRole("article", { name: SOM_TITLE });
    await user.click(screen.getByRole("button", { name: settingsCopy.catalogRefresh }));

    expect(await screen.findByText(el.errors.CATALOG_FETCH_FAILED.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.hint)).toBeInTheDocument();
    expect(screen.getByText("δοκιμή: εκτός σύνδεσης")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.retry })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: settingsCopy.catalogRefresh }),
    ).toBeEnabled();
  });
});

describe("SettingsPage app files", () => {
  it("opens the config and logs folders", async () => {
    resetMock("default");
    const user = userEvent.setup();
    renderSettings();

    await screen.findByRole("article", { name: SOM_TITLE });
    await user.click(screen.getByRole("button", { name: el.common.openConfigFolder }));
    await waitFor(() =>
      expect(getMockOpenedPaths()).toContainEqual({
        kind: "configDir",
        path: "/home/user/.config/ellinify",
        gameId: null,
      }),
    );

    await user.click(screen.getByRole("button", { name: el.common.openLogsFolder }));
    await waitFor(() =>
      expect(getMockOpenedPaths()).toContainEqual({
        kind: "logsDir",
        path: "/home/user/.local/state/ellinify/logs",
        gameId: null,
      }),
    );
  });

  it("shows an inline Greek error when opening a folder fails", async () => {
    resetMock("default");
    const state: AppStateView = await mockGetAppState();
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(state),
        openKnownPath: async () => {
          throw createApiError("OPEN_PATH_FAILED", { detail: "δοκιμή: λείπει ο φάκελος" });
        },
      }),
    );
    const user = userEvent.setup();
    renderSettings();

    await screen.findByRole("article", { name: SOM_TITLE });
    await user.click(screen.getByRole("button", { name: el.common.openConfigFolder }));

    expect(await screen.findByText(el.errors.OPEN_PATH_FAILED.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.OPEN_PATH_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.OPEN_PATH_FAILED.hint)).toBeInTheDocument();
    expect(screen.getByText("δοκιμή: λείπει ο φάκελος")).toBeInTheDocument();
  });
});
