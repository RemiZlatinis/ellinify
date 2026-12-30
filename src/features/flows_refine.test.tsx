import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import {
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  mockGetAppState,
  resetMock,
  setMockPickedFolder,
} from "@/lib/api.mock";
import type { AppStateView, RestoreResultView } from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { AppStateProvider } from "@/state";
import { AboutPage } from "./about/AboutPage";
import { aboutCopy } from "./about/copy";
import { GITHUB_URL, LICENSE_URL } from "./about/content/credits";
import { libraryCopy } from "./library/copy";
import { LibraryPage } from "./library/LibraryPage";
import { manageCopy } from "./manage/copy";
import { ManageSection } from "./manage/ManageSection";
import { settingsCopy } from "./settings/copy";
import { SettingsPage } from "./settings/SettingsPage";

const SOM = "shadow-of-mordor-goty";
const SOM_TITLE = "Middle-earth: Shadow of Mordor";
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
    restartAsAdmin: notImplemented,
    onInstallProgress: async () => () => {},
    pickFolder: async () => null,
    ...overrides,
  };
}

function renderLibrary(onOpenGame = vi.fn()) {
  return render(
    <AppStateProvider>
      <LibraryPage onOpenGame={onOpenGame} />
    </AppStateProvider>,
  );
}

function renderSettings(onBack = vi.fn()) {
  return render(
    <AppStateProvider>
      <SettingsPage onBack={onBack} />
    </AppStateProvider>,
  );
}

function renderManage() {
  return render(
    <AppStateProvider>
      <ManageSection gameId={SOM} />
    </AppStateProvider>,
  );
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

describe("library flow refinements", () => {
  it("disables candidate radios and navigation buttons while a detection refresh is pending", async () => {
    const base = await mockGetAppState();
    const state = clone(base);
    const som = state.games.find((game) => game.id === SOM);
    if (!som) throw new Error("missing SOM fixture");
    som.install.detections = [
      { path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] },
      { path: "/games/ShadowOfMordorAlt", source: "steam", valid: true, problems: [] },
    ];
    som.install.active = som.install.detections[0] ?? null;

    let resolveRefresh!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(state),
        refreshDetection: () =>
          new Promise<AppStateView>((resolvePromise) => {
            resolveRefresh = resolvePromise;
          }),
      }),
    );

    const user = userEvent.setup();
    renderLibrary();
    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    const sowCard = screen.getByRole("article", { name: /Shadow of War/ });
    const radios = within(somCard).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).not.toBeDisabled();

    await user.click(within(somCard).getByRole("button", { name: el.common.checkAgain }));

    // While busy: radios, primary navigation and details must be inert.
    expect(radios[0]).toBeDisabled();
    expect(radios[1]).toBeDisabled();
    expect(within(somCard).getByRole("button", { name: el.common.install })).toBeDisabled();
    expect(within(sowCard).getByRole("button", { name: libraryCopy.details })).toBeDisabled();

    await act(async () => {
      resolveRefresh(clone(state));
      await Promise.resolve();
    });

    await waitFor(() => expect(radios[0]).not.toBeDisabled());
    expect(within(somCard).getByRole("button", { name: el.common.install })).not.toBeDisabled();
  });

  it("moves focus to the change-folder button after resetting a manual override", async () => {
    const user = userEvent.setup();
    renderLibrary();
    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });

    setMockPickedFolder("/games/OtherMordor");
    await user.click(within(somCard).getByRole("button", { name: el.common.changeFolder }));
    await waitFor(() => expect(within(somCard).getByText("/games/OtherMordor")).toBeInTheDocument());

    await user.click(within(somCard).getByRole("button", { name: el.common.autoDetect }));

    expect(await within(somCard).findByText(libraryCopy.resetDone)).toBeInTheDocument();
    expect(within(somCard).getByRole("button", { name: el.common.changeFolder })).toHaveFocus();
  });

  it("supports keyboard selection in the candidate chooser and styles focus-visible", async () => {
    const base = await mockGetAppState();
    const state = clone(base);
    const som = state.games.find((game) => game.id === SOM);
    if (!som) throw new Error("missing SOM fixture");
    som.install.detections = [
      { path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] },
      { path: "/games/ShadowOfMordorAlt", source: "steam", valid: true, problems: [] },
    ];
    som.install.active = som.install.detections[0] ?? null;
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(state) }));

    const user = userEvent.setup();
    renderLibrary();
    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    const radios = within(somCard).getAllByRole("radio");
    expect(radios[0]).toBeChecked();

    (radios[0] as HTMLElement).focus();
    await user.keyboard("{ArrowDown}");
    expect(radios[1]).toBeChecked();

    const css = readFileSync(resolve(process.cwd(), "src/features/library/library.css"), "utf8");
    expect(css).toMatch(/\.library-chooser__option:has\(input:focus-visible\)/);
    expect(css).toMatch(/\.library-chooser__option:has\(input:disabled\)/);
  });
});

describe("settings flow refinements", () => {
  it("announces the loading state to assistive tech while the app state is pending", async () => {
    setApiAdapter(
      createStubAdapter({
        getAppState: () => new Promise<AppStateView>(() => undefined),
      }),
    );
    const { container } = renderSettings();

    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent(settingsCopy.loading);
  });

  it("keeps the catalog retry button busy while refreshing, then moves focus to the refresh button", async () => {
    resetMock("stale");
    const stale = await mockGetAppState();
    const fresh = clone(stale);
    fresh.catalog = {
      source: "remote",
      fetchedAt: "2026-12-29T12:00:00Z",
      stale: false,
      error: null,
    };
    let resolveRefresh!: (view: AppStateView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(stale),
        refreshCatalog: () =>
          new Promise<AppStateView>((resolvePromise) => {
            resolveRefresh = resolvePromise;
          }),
      }),
    );

    const user = userEvent.setup();
    renderSettings();
    await screen.findByRole("article", { name: SOM_TITLE });

    await user.click(screen.getByRole("button", { name: el.common.retry }));

    const busyRetry = await screen.findByRole("button", { name: el.common.loading });
    expect(busyRetry).toBeDisabled();
    expect(busyRetry).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveRefresh(clone(fresh));
      await Promise.resolve();
    });

    expect(await screen.findByText(settingsCopy.catalogRefreshSuccess)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: settingsCopy.catalogRefresh })).toHaveFocus(),
    );
  });

  it("moves focus to the folder button after clearing a manual override", async () => {
    setMockPickedFolder(MOCK_SOW_PATH);
    const user = userEvent.setup();
    renderSettings();
    const sowArticle = await screen.findByRole("article", { name: SOW_TITLE });

    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }));
    await waitFor(() => expect(within(sowArticle).getByText(MOCK_SOW_PATH)).toBeInTheDocument());

    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.clearOverride }));

    expect(await within(sowArticle).findByText(settingsCopy.clearFeedback)).toBeInTheDocument();
    expect(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder })).toHaveFocus();
  });

  it("offers a working retry after opening an app folder fails", async () => {
    const state = await mockGetAppState();
    let attempts = 0;
    const openKnownPath = vi.fn(async (_kind: string) => {
      attempts += 1;
      if (attempts === 1) {
        throw createApiError("OPEN_PATH_FAILED", { detail: "δοκιμή: λείπει ο φάκελος" });
      }
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(state),
        openKnownPath,
      }),
    );

    const user = userEvent.setup();
    renderSettings();
    await screen.findByRole("article", { name: SOM_TITLE });

    await user.click(screen.getByRole("button", { name: el.common.openConfigFolder }));
    expect(await screen.findByText(el.errors.OPEN_PATH_FAILED.title)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));

    await waitFor(() => expect(openKnownPath).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText(el.errors.OPEN_PATH_FAILED.title)).toBeNull(),
    );
    expect(openKnownPath.mock.calls.map((call) => call[0])).toEqual(["configDir", "configDir"]);
  });
});

describe("manage flow refinements", () => {
  it("retries a failed check from the error notice, stays busy, then focuses the check button", async () => {
    resetMock("installed");
    const installed = await mockGetAppState();
    let resolveSecond!: (view: AppStateView) => void;
    let attempts = 0;
    const checkMod = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(
          createApiError("IO_ERROR", { detail: "δοκιμή: δεν διαβάστηκε αρχείο" }),
        );
      }
      return new Promise<AppStateView>((resolvePromise) => {
        resolveSecond = resolvePromise;
      });
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        checkMod,
      }),
    );

    const user = userEvent.setup();
    renderManage();
    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });

    await user.click(screen.getByRole("button", { name: el.common.check }));
    expect(await screen.findByText(el.errors.IO_ERROR.title)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));

    const busyRetry = await screen.findByRole("button", { name: el.common.loading });
    expect(busyRetry).toBeDisabled();
    expect(busyRetry).toHaveAttribute("aria-busy", "true");
    expect(checkMod).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveSecond(clone(installed));
      await Promise.resolve();
    });

    expect(await screen.findByText(manageCopy.checkAllOk)).toBeInTheDocument();
    expect(screen.queryByText(el.errors.IO_ERROR.title)).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: el.common.check })).toHaveFocus(),
    );
  });

  it("reopens the restore confirmation dialog when retrying a failed restore", async () => {
    resetMock("installed");
    const installed = await mockGetAppState();
    const restoreMod = vi.fn(async (): Promise<RestoreResultView> => {
      throw createApiError("BACKUP_DAMAGED", {
        detail: "δοκιμή: το αντίγραφο ασφαλείας δεν περνά τον έλεγχο",
      });
    });
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        restoreMod,
      }),
    );

    const user = userEvent.setup();
    renderManage();
    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });

    await user.click(screen.getByRole("button", { name: el.common.restore }));
    let dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    expect(await screen.findByText(el.errors.BACKUP_DAMAGED.title)).toBeInTheDocument();
    expect(restoreMod).toHaveBeenCalledTimes(1);

    // Retry must reopen the confirmation dialog, never restore immediately.
    await user.click(screen.getByRole("button", { name: el.common.retry }));
    dialog = await screen.findByRole("dialog", { name: manageCopy.restoreDialogTitle });
    expect(restoreMod).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole("button", { name: el.common.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(restoreMod).toHaveBeenCalledTimes(1);
  });
});

describe("about flow refinements", () => {
  it("describes external links as opening in a new tab without changing their names", async () => {
    render(<AboutPage onBack={vi.fn()} />);

    const sourceLink = screen.getByRole("link", { name: aboutCopy.sourceCode });
    const licenseLink = screen.getByRole("link", { name: aboutCopy.licenseLink });
    expect(sourceLink).toHaveAttribute("href", GITHUB_URL);
    expect(licenseLink).toHaveAttribute("href", LICENSE_URL);

    for (const link of [sourceLink, licenseLink]) {
      const describedBy = link.getAttribute("aria-describedby");
      expect(describedBy).toBeTruthy();
      const hint = document.getElementById(describedBy ?? "");
      expect(hint).not.toBeNull();
      expect(hint).toHaveTextContent(el.a11y.externalLink);
      expect(hint).toHaveClass("visually-hidden");
    }
  });
});

describe("flow copy consistency", () => {
  it("reuses the shared Greek retry label and gives actionable check guidance", () => {
    expect(libraryCopy.updateRetry).toBe(el.common.retry);
    expect(manageCopy.checkHint).toContain("«Έλεγχος»");
    expect(manageCopy.checkHint).toMatch(/[\u0370-\u03FF]/);
  });
});
