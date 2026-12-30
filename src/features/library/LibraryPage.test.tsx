import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import {
  MOCK_SOM_PATH,
  mockGetAppState,
  mockRefreshDetection,
  resetMock,
  setMockPickedFolder,
  type MockScenario,
} from "@/lib/api.mock";
import * as mockApi from "@/lib/api.mock";
import type { AppStateView, InstallMode } from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { AppStateProvider } from "@/state";
import { libraryCopy } from "./copy";
import { LibraryPage } from "./LibraryPage";

const SOM = "shadow-of-mordor-goty";
const SOW = "shadow-of-war";
const GREEK_RE = /[\u0370-\u03FF]/;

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
    restartAsAdmin: notImplemented,
    onInstallProgress: async () => () => {},
    pickFolder: async () => null,
    ...overrides,
  };
}

function renderLibrary() {
  const onOpenGame = vi.fn();
  const user = userEvent.setup();
  render(
    <AppStateProvider>
      <LibraryPage onOpenGame={onOpenGame} />
    </AppStateProvider>,
  );
  return { onOpenGame, user };
}

async function findCard(name: RegExp) {
  return screen.findByRole("article", { name });
}

function tileButton(card: HTMLElement) {
  return within(card).getByRole("button");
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
  setMockPickedFolder(MOCK_SOM_PATH);
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("LibraryPage loading and catalog states", () => {
  it("shows loading skeletons, then renders poster tiles with cover art and status", async () => {
    const base = await mockGetAppState();
    let resolveLoad!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: () =>
          new Promise<AppStateView>((resolve) => {
            resolveLoad = resolve;
          }),
      }),
    );

    renderLibrary();
    expect(screen.getByRole("status", { name: el.a11y.loading })).toBeInTheDocument();
    expect(screen.getByText(libraryCopy.loading)).toBeInTheDocument();

    await act(async () => {
      resolveLoad(base);
      await Promise.resolve();
    });

    const somCard = await findCard(/Shadow of Mordor/);
    const cover = somCard.querySelector("img.library-tile__art");
    expect(cover).not.toBeNull();
    expect(cover?.getAttribute("src")).toBeTruthy();
    expect(within(somCard).getByText("Middle-earth: Shadow of Mordor")).toBeInTheDocument();
    expect(within(somCard).getByText(el.status.install.not_installed)).toBeInTheDocument();
    // Listing shows only the tile; summaries, paths, chips and actions live on the game page.
    expect(within(somCard).queryByText(MOCK_SOM_PATH)).not.toBeInTheDocument();
    expect(within(somCard).queryByRole("button", { name: el.common.chooseFolder })).not.toBeInTheDocument();
    expect(within(somCard).queryByRole("button", { name: el.common.changeFolder })).not.toBeInTheDocument();
    expect(within(somCard).queryByText("Windows")).not.toBeInTheDocument();
    expect(within(somCard).getAllByRole("button")).toHaveLength(1);

    const sowCard = await findCard(/Shadow of War/);
    expect(within(sowCard).getByText("Middle-earth: Shadow of War")).toBeInTheDocument();
    expect(within(sowCard).getByText(el.status.install.not_installed)).toBeInTheDocument();
  });

  it("opens the game page when a tile is clicked or activated from the keyboard", async () => {
    const { user, onOpenGame } = renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);
    const sowCard = await findCard(/Shadow of War/);

    await user.click(tileButton(somCard));
    expect(onOpenGame).toHaveBeenCalledWith(SOM);

    tileButton(sowCard).focus();
    await user.keyboard("{Enter}");
    expect(onOpenGame).toHaveBeenCalledWith(SOW);
  });

  it("shows the stale cached catalog banner and recovers on retry", async () => {
    resetMock("stale");
    const { user } = renderLibrary();

    await findCard(/Shadow of Mordor/);
    const banner = screen.getByRole("region", { name: el.a11y.catalogBanner });
    expect(within(banner).getByText(libraryCopy.catalogBannerTitle)).toBeInTheDocument();
    expect(within(banner).getByText(/Δείχνουμε τον αποθηκευμένο κατάλογο από/)).toBeInTheDocument();
    expect(within(banner).getByText(el.errors.CATALOG_FETCH_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.cache)).toBeInTheDocument();

    await user.click(within(banner).getByRole("button", { name: el.common.retry }));

    await waitFor(() =>
      expect(screen.queryByRole("region", { name: el.a11y.catalogBanner })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(el.status.catalogSource.cache)).not.toBeInTheDocument();
    expect(await findCard(/Shadow of Mordor/)).toBeInTheDocument();
  });

  it("disables the catalog retry button and shows the busy label while refreshing", async () => {
    resetMock("stale");
    const staleState = await mockGetAppState();
    const freshState = clone(staleState);
    freshState.catalog = {
      source: "remote",
      fetchedAt: "2026-12-29T12:00:00Z",
      stale: false,
      error: null,
    };
    let resolveRefresh!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => staleState,
        refreshCatalog: () =>
          new Promise<AppStateView>((resolve) => {
            resolveRefresh = resolve;
          }),
      }),
    );

    const { user } = renderLibrary();
    const banner = await screen.findByRole("region", { name: el.a11y.catalogBanner });
    await user.click(within(banner).getByRole("button", { name: el.common.retry }));

    const busyButton = await within(banner).findByRole("button", { name: el.common.loading });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveRefresh(freshState);
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: el.a11y.catalogBanner })).not.toBeInTheDocument(),
    );
  });

  it("shows the full catalog error state when offline and retries", async () => {
    resetMock("offline");
    const { user } = renderLibrary();

    expect(
      await screen.findByRole("heading", { level: 2, name: el.errors.CATALOG_FETCH_FAILED.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.hint)).toBeInTheDocument();
    expect(screen.getByText(el.common.technicalDetails)).toBeInTheDocument();
    expect(screen.getByText(/mock: δεν ήταν δυνατή η σύνδεση/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));

    expect(await findCard(/Shadow of Mordor/)).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: el.errors.CATALOG_FETCH_FAILED.title }),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state when the catalog has no games", async () => {
    const base = await mockGetAppState();
    const empty = clone(base);
    empty.games = [];
    const refreshSpy = vi.fn(async () => empty);
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => empty,
        refreshCatalog: refreshSpy,
      }),
    );

    const { user } = renderLibrary();
    expect(
      await screen.findByRole("heading", { level: 2, name: libraryCopy.emptyTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(libraryCopy.emptyBody)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));
    await waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(1));
  });

  it("shows a load error state and retries loading", async () => {
    const base = await mockGetAppState();
    let attempts = 0;
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error("offline");
          return base;
        },
      }),
    );

    const { user } = renderLibrary();
    expect(
      await screen.findByRole("heading", { level: 2, name: el.errors.INTERNAL_ERROR.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(el.errors.INTERNAL_ERROR.message)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));
    expect(await findCard(/Shadow of Mordor/)).toBeInTheDocument();
  });
});

describe("LibraryPage status pills and tile actions", () => {
  it.each<[MockScenario, string]>([
    ["installed", el.status.install.installed],
    ["update-available", el.status.install.update_available],
    ["needs-repair", el.status.install.needs_repair],
    ["legacy", el.status.install.legacy_installed],
    ["backup-damaged", el.status.install.backup_damaged],
    ["foreign-overlay", el.status.install.foreign_overlay],
  ])("scenario %s shows the status pill and opens the game page", async (scenario, label) => {
    resetMock(scenario);
    const { user, onOpenGame } = renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);

    expect(within(somCard).getByText(label)).toBeInTheDocument();
    await user.click(tileButton(somCard));
    expect(onOpenGame).toHaveBeenCalledWith(SOM);
  });

  it("shows the status pill for unsupported games and keeps the tile clickable", async () => {
    const base = await mockGetAppState();
    const state = clone(base);
    const som = state.games.find((game) => game.id === SOM);
    if (!som) throw new Error("missing SOM fixture");
    const mod = som.mods[0];
    if (!mod) throw new Error("missing mod fixture");
    mod.installState.status = "unsupported";
    setApiAdapter(createStubAdapter({ getAppState: async () => state }));

    const { user, onOpenGame } = renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);
    expect(within(somCard).getByText(el.status.install.unsupported)).toBeInTheDocument();
    await user.click(tileButton(somCard));
    expect(onOpenGame).toHaveBeenCalledWith(SOM);
  });

  it("refreshes catalog and detection from the header check button and shows the busy state", async () => {
    const base = await mockGetAppState();
    let resolveDetection!: (view: AppStateView) => void;
    const catalogSpy = vi.fn(async () => clone(base));
    const detectionSpy = vi.fn(
      () =>
        new Promise<AppStateView>((resolve) => {
          resolveDetection = resolve;
        }),
    );
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => base,
        refreshCatalog: catalogSpy,
        refreshDetection: detectionSpy,
      }),
    );

    const { user } = renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);

    const header = document.querySelector<HTMLElement>(".library-header");
    if (!header) throw new Error("missing header");
    await user.click(within(header).getByRole("button", { name: el.common.checkAgain }));
    expect(catalogSpy).toHaveBeenCalledTimes(1);
    expect(detectionSpy).toHaveBeenCalledTimes(1);

    const busyButton = await within(header).findByRole("button", {
      name: libraryCopy.refreshingDetection,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveDetection(clone(base));
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(within(header).getByRole("button", { name: el.common.checkAgain })).not.toBeDisabled(),
    );

    // Tile navigation stays available during the refresh.
    await user.click(tileButton(somCard));
  });

  it("shows a Greek inline error when detection refresh fails", async () => {
    const base = await mockGetAppState();
    const refreshSpy = vi.fn(async () => {
      throw new Error("detection failed");
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => base,
        refreshCatalog: async () => clone(base),
        refreshDetection: refreshSpy,
      }),
    );

    const { user } = renderLibrary();
    await findCard(/Shadow of Mordor/);
    const header = document.querySelector<HTMLElement>(".library-header");
    if (!header) throw new Error("missing header");
    await user.click(within(header).getByRole("button", { name: el.common.checkAgain }));
    expect(await screen.findByText(libraryCopy.refreshFailed)).toBeInTheDocument();
  });
});

describe("LibraryPage updates", () => {
  it("shows the startup update-check indicator while the cached catalog refreshes", async () => {
    const base = await mockGetAppState();
    const cached = clone(base);
    cached.catalog = {
      source: "cache",
      fetchedAt: "2026-12-29T12:00:00Z",
      stale: false,
      error: null,
    };
    let resolveBackground!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => {
          if (opts?.refreshCatalog) {
            return new Promise<AppStateView>((resolve) => {
              resolveBackground = resolve;
            });
          }
          return Promise.resolve(clone(cached));
        },
      }),
    );

    renderLibrary();
    await findCard(/Shadow of Mordor/);
    expect(await screen.findByText(libraryCopy.checkingUpdates)).toBeInTheDocument();

    await act(async () => {
      resolveBackground(clone(base));
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(screen.queryByText(libraryCopy.checkingUpdates)).not.toBeInTheDocument(),
    );
  });

  it("shows the update banner and tile badge, and hides them when no updates exist", async () => {
    resetMock("default");
    const { unmount } = render(
      <AppStateProvider>
        <LibraryPage onOpenGame={vi.fn()} />
      </AppStateProvider>,
    );
    await findCard(/Shadow of Mordor/);
    expect(
      screen.queryByRole("region", { name: libraryCopy.updatesRegion }),
    ).not.toBeInTheDocument();
    unmount();

    resetMock("update-available");
    renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);
    expect(within(somCard).getByText(el.status.install.update_available)).toBeInTheDocument();
    expect(within(somCard).getByText(libraryCopy.updateBadge("0.3.0"))).toBeInTheDocument();
    const banner = screen.getByRole("region", { name: libraryCopy.updatesRegion });
    expect(within(banner).getByText(libraryCopy.updatesAvailable(1))).toBeInTheDocument();
    expect(
      within(banner).getByRole("button", { name: libraryCopy.updateAll }),
    ).toBeInTheDocument();
  });

  it("updates all games sequentially with progress and shows a success alert", async () => {
    resetMock("update-all");
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => mockApi.mockGetAppState(opts),
        installMod: installSpy,
        onInstallProgress: (cb) => mockApi.mockOnInstallProgress(cb),
      }),
    );
    const { user } = renderLibrary();
    await findCard(/Shadow of Mordor/);

    const banner = screen.getByRole("region", { name: libraryCopy.updatesRegion });
    expect(within(banner).getByText(libraryCopy.updatesAvailable(2))).toBeInTheDocument();
    await user.click(within(banner).getByRole("button", { name: libraryCopy.updateAll }));

    expect(
      await within(banner).findByRole("progressbar", { name: libraryCopy.updateProgressLabel }),
    ).toBeInTheDocument();
    expect(
      within(banner).getByText(/Ενημέρωση: Middle-earth: Shadow of Mordor/),
    ).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: libraryCopy.updatingAll })).toBeDisabled();

    expect(
      await screen.findByText(libraryCopy.updateAllSuccess, undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(installSpy.mock.calls.map((call) => call[0])).toEqual([SOM, SOW]);
    expect(installSpy).toHaveBeenNthCalledWith(1, SOM, undefined, "full");
    expect(installSpy).toHaveBeenNthCalledWith(2, SOW, undefined, "full");
    expect(screen.queryByRole("region", { name: libraryCopy.updatesRegion })).toBeNull();
    const somCard = await findCard(/Shadow of Mordor/);
    const sowCard = await findCard(/Shadow of War/);
    expect(within(somCard).getByText(el.status.install.installed)).toBeInTheDocument();
    expect(within(sowCard).getByText(el.status.install.installed)).toBeInTheDocument();
  });

  it("keeps successful updates and reports partial failures with retry", async () => {
    resetMock("update-all");
    const installMod = vi.fn((gameId: string, mode?: InstallMode, style?: string) => {
      if (gameId === SOW) {
        return Promise.reject(
          createApiError("INSTALL_FAILED", { detail: "δοκιμή: αποτυχία κατά την ενημέρωση" }),
        );
      }
      return mockApi.mockInstallMod(gameId, mode, style);
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: (opts) => mockApi.mockGetAppState(opts),
        installMod,
        onInstallProgress: (cb) => mockApi.mockOnInstallProgress(cb),
      }),
    );
    const { user } = renderLibrary();
    const somCard = await findCard(/Shadow of Mordor/);

    await user.click(
      within(screen.getByRole("region", { name: libraryCopy.updatesRegion })).getByRole(
        "button",
        { name: libraryCopy.updateAll },
      ),
    );

    const alert = await screen.findByText(libraryCopy.updateAllPartialTitle, undefined, {
      timeout: 4000,
    });
    expect(alert.closest(".ui-alert")).toHaveClass("ui-alert--danger");
    expect(
      screen.getByText(
        libraryCopy.updateFailedLine(
          "Middle-earth: Shadow of War",
          el.errors.INSTALL_FAILED.message,
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: libraryCopy.updateRetry }),
    ).toBeInTheDocument();
    await waitFor(
      () => expect(within(somCard).getByText(el.status.install.installed)).toBeInTheDocument(),
      { timeout: 4000 },
    );
    const sowCard = await findCard(/Shadow of War/);
    expect(within(sowCard).getByText(el.status.install.update_available)).toBeInTheDocument();
    const banner = screen.getByRole("region", { name: libraryCopy.updatesRegion });
    expect(within(banner).getByText(libraryCopy.updatesAvailable(1))).toBeInTheDocument();
  });
});

describe("LibraryPage copy", () => {
  it("keeps every visible button label in Greek", async () => {
    renderLibrary();
    await findCard(/Shadow of Mordor/);
    for (const button of screen.getAllByRole("button")) {
      expect(button.textContent ?? "").toMatch(GREEK_RE);
    }
  });

  it("keeps feature copy Greek", () => {
    for (const [key, value] of Object.entries(libraryCopy)) {
      if (typeof value === "string") {
        expect(value, key).toMatch(GREEK_RE);
      } else if (typeof value === "function") {
        const result =
          key === "updatesAvailable" || key === "updateAllPartialBody"
            ? (value as (count: number) => string)(2)
            : key === "updatingGame"
              ? (value as (title: string) => string)("Shadow of War")
              : key === "updateFailedLine"
                ? (value as (title: string, message: string) => string)("Shadow of War", "σφάλμα")
                : key === "updatePhase"
                  ? (value as (phase: string, percent: number) => string)("Λήψη", 40)
                  : key === "updateBadge"
                    ? (value as (version: string) => string)("0.3.0")
                    : (value as (value: string) => string)("20 Δεκεμβρίου 2026");
        expect(result, key).toMatch(GREEK_RE);
      }
    }
  });

  it("uses the mock refresh helper as expected in default scenario", async () => {
    resetMock("default");
    const base = await mockGetAppState();
    const spy = vi.fn(mockRefreshDetection);
    setApiAdapter(
      createStubAdapter({
        getAppState: mockGetAppState,
        refreshCatalog: async () => clone(base),
        refreshDetection: spy,
      }),
    );
    const { user } = renderLibrary();
    await findCard(/Shadow of Mordor/);
    const header = document.querySelector<HTMLElement>(".library-header");
    if (!header) throw new Error("missing header");
    await user.click(within(header).getByRole("button", { name: el.common.checkAgain }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });
});
