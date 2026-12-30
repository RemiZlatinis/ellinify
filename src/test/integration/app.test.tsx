import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter } from "@/lib/api";
import * as mockApi from "@/lib/api.mock";
import {
  MOCK_INVALID_PATH,
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  getMockOpenedPaths,
  mockGetAppState,
  resetMock,
  setMockPickedFolder,
} from "@/lib/api.mock";
import type { InstallMode } from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { aboutCopy } from "@/features/about/copy";
import { creditItems, LICENSE_URL } from "@/features/about/content/credits";
import { gameCopy } from "@/features/game/copy";
import { libraryCopy } from "@/features/library/copy";
import { manageCopy } from "@/features/manage/copy";
import { settingsCopy } from "@/features/settings/copy";
import {
  LONG_TIMEOUT,
  SOW_TITLE,
  SOM_ID,
  SOM_TITLE,
  SOW_ID,
  mockAdapterWith,
  renderApp,
} from "./helpers";

const GREEK_RE = /[\u0370-\u03FF]/;
const ENGLISH_UI_RE =
  /\b(Install|Restore|Settings|About|Cancel|Close|Retry|Error|Loading|Back|Done|Refresh|Check|Save|Delete|Confirm)\b/;

function expectGreekVisibleText() {
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(ENGLISH_UI_RE);
}

function expectButtonsGreek() {
  for (const button of screen.getAllByRole("button")) {
    const label = (button.textContent ?? "").trim();
    if (label.length > 0 && label !== el.app.name) expect(label).toMatch(GREEK_RE);
  }
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
  setMockPickedFolder(MOCK_SOM_PATH);
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
  setMockPickedFolder(MOCK_SOM_PATH);
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("full app flow: library → install → manage check → restore", () => {
  it("installs SoM from the library, shows the check report and keeps the restore notice visible", async () => {
    const user = userEvent.setup();
    const checkSpy = vi.fn((gameId: string) => mockApi.mockCheckMod(gameId));
    const restoreSpy = vi.fn((gameId: string) => mockApi.mockRestoreMod(gameId));
    setApiAdapter(mockAdapterWith({ checkMod: checkSpy, restoreMod: restoreSpy }));

    renderApp();

    expect(
      await screen.findByRole("heading", { level: 1, name: el.nav.library }),
    ).toBeInTheDocument();
    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    const sowCard = screen.getByRole("article", { name: /Shadow of War/ });

    expect(within(somCard).getByText(el.status.install.not_installed)).toBeInTheDocument();
    expect(within(somCard).getByText(MOCK_SOM_PATH)).toBeInTheDocument();
    expect(within(somCard).getByRole("button", { name: el.common.install })).toBeEnabled();
    expect(within(sowCard).getByText(libraryCopy.noFolder)).toBeInTheDocument();
    expect(within(sowCard).getByRole("button", { name: el.common.chooseFolder })).toBeEnabled();

    // Open the SoM game page from the library card.
    await user.click(within(somCard).getByRole("button", { name: el.common.install }));
    expect(await screen.findByRole("heading", { level: 1, name: SOM_TITLE })).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: el.a11y.safetyPanel }),
    ).toBeInTheDocument();

    // Start the install.
    await user.click(screen.getByRole("button", { name: el.common.install }));
    const progressDialog = await screen.findByRole("dialog", {
      name: gameCopy.install.overlayTitle,
    });
    for (const phase of [
      "preparing",
      "downloading",
      "verifying",
      "extracting",
      "installing",
      "finalizing",
    ] as const) {
      expect(within(progressDialog).getByText(el.phases[phase])).toBeInTheDocument();
    }
    const progressBar = within(progressDialog).getByRole("progressbar", {
      name: el.a11y.progress,
    });
    expect(progressBar).toHaveAttribute("aria-valuemin", "0");
    expect(progressBar).toHaveAttribute("aria-valuemax", "100");
    const statusMessage = within(progressDialog).getByRole("status");
    expect(statusMessage).toHaveAttribute("aria-live", "polite");
    expect(within(progressDialog).getByText(gameCopy.install.dontClose)).toBeInTheDocument();

    // The progress dialog is modal and not dismissible while running.
    expect(
      within(progressDialog).queryByRole("button", { name: el.a11y.closeDialog }),
    ).toBeNull();
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("dialog", { name: gameCopy.install.overlayTitle }),
    ).toBeInTheDocument();

    // Download phase message and success view.
    expect(await screen.findByText("Κατεβάζουμε τη μετάφραση…")).toBeInTheDocument();
    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    const successDialog = screen.getByRole("dialog", {
      name: gameCopy.install.successTitle,
    });
    expect(within(successDialog).getByText(gameCopy.install.checkAllOk)).toBeInTheDocument();
    expect(within(successDialog).getByText(gameCopy.install.voiceNote)).toBeInTheDocument();
    await user.click(within(successDialog).getByRole("button", { name: el.common.done }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Installed state with ManageSection check report.
    expect(
      await screen.findByRole("heading", { level: 2, name: manageCopy.heading }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(el.status.install.installed).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: el.common.install })).toBeNull();
    const report = screen.getByRole("region", { name: el.a11y.checkReport });
    expect(
      within(report).getByRole("heading", { level: 3, name: manageCopy.checkHeading }),
    ).toBeInTheDocument();
    expect(within(report).getByText(manageCopy.checkAllOk)).toBeInTheDocument();
    expect(within(report).getAllByRole("img", { name: el.a11y.statusOk })).toHaveLength(9);
    expect(within(report).getByText("Αρχείο καταγραφής")).toBeInTheDocument();

    // Manual check action.
    await user.click(screen.getByRole("button", { name: el.common.check }));
    await waitFor(() => expect(checkSpy).toHaveBeenCalledWith(SOM_ID));
    expect(
      await screen.findByRole("button", { name: el.common.check }),
    ).toBeEnabled();
    expect(within(report).getByText(manageCopy.checkAllOk)).toBeInTheDocument();

    // Restore confirmation: cancel first, then confirm.
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    let dialog = await screen.findByRole("dialog", { name: manageCopy.restoreDialogTitle });
    expect(within(dialog).getByText(manageCopy.restoreDialogBody1)).toBeInTheDocument();
    expect(within(dialog).getByText(manageCopy.restoreDialogBody2)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: el.common.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(restoreSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: el.common.restore }));
    dialog = await screen.findByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(restoreSpy).toHaveBeenCalledWith(SOM_ID));
    expect(
      await screen.findByText(gameCopy.restore.restoredHeading),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Η επαναφορά ολοκληρώθηκε. Το παιχνίδι είναι ξανά όπως πριν."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.queryByRole("heading", { level: 2, name: manageCopy.heading }),
    ).toBeNull();
    expect(screen.getAllByText(el.status.install.not_installed).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: el.common.install })).toBeEnabled();
  });
});

describe("manual folder flow", () => {
  it("handles invalid pick, cancel and valid pick on the Shadow of War card", async () => {
    const user = userEvent.setup();
    renderApp();

    const sowCard = await screen.findByRole("article", { name: /Shadow of War/ });
    expect(within(sowCard).getByText(libraryCopy.noFolder)).toBeInTheDocument();

    // Invalid picked folder → inline Greek error, state unchanged.
    setMockPickedFolder(MOCK_INVALID_PATH);
    await user.click(within(sowCard).getByRole("button", { name: el.common.chooseFolder }));
    expect(
      await within(sowCard).findByText(el.errors.GAME_DIR_INVALID.title),
    ).toBeInTheDocument();
    expect(within(sowCard).getByText(el.errors.GAME_DIR_INVALID.message)).toBeInTheDocument();
    expect(within(sowCard).getByText(el.errors.GAME_DIR_INVALID.hint)).toBeInTheDocument();
    expect(within(sowCard).getByText(libraryCopy.noFolder)).toBeInTheDocument();
    expect(within(sowCard).queryByText(libraryCopy.manualNote)).toBeNull();

    // Cancelled picker → no message, state unchanged.
    setMockPickedFolder(null);
    await user.click(within(sowCard).getByRole("button", { name: el.common.chooseFolder }));
    await waitFor(() =>
      expect(within(sowCard).queryByText(el.errors.GAME_DIR_INVALID.title)).toBeNull(),
    );
    expect(within(sowCard).getByText(libraryCopy.noFolder)).toBeInTheDocument();
    expect(within(sowCard).queryByText(libraryCopy.manualNote)).toBeNull();
    expect(within(sowCard).queryByText(MOCK_SOW_PATH)).toBeNull();

    // Valid picked folder → card becomes ready.
    setMockPickedFolder(MOCK_SOW_PATH);
    await user.click(within(sowCard).getByRole("button", { name: el.common.chooseFolder }));
    expect(await within(sowCard).findByText(MOCK_SOW_PATH)).toBeInTheDocument();
    expect(within(sowCard).getByText(libraryCopy.manualNote)).toBeInTheDocument();
    expect(within(sowCard).getByText("Πηγή: Χειροκίνητο")).toBeInTheDocument();
    expect(within(sowCard).getByRole("button", { name: el.common.install })).toBeEnabled();
    expect(within(sowCard).queryByText(libraryCopy.noFolder)).toBeNull();
  });
});

describe("legacy install flow", () => {
  it("shows the legacy banner, confirms restore and reports success", async () => {
    const user = userEvent.setup();
    resetMock("legacy");
    const restoreSpy = vi.fn((gameId: string) => mockApi.mockRestoreMod(gameId));
    setApiAdapter(mockAdapterWith({ restoreMod: restoreSpy }));
    renderApp();

    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    expect(
      within(somCard).getByText(el.status.install.legacy_installed),
    ).toBeInTheDocument();
    await user.click(within(somCard).getByRole("button", { name: el.common.manage }));

    expect(await screen.findByRole("heading", { level: 1, name: SOM_TITLE })).toBeInTheDocument();
    expect(screen.getByText(gameCopy.legacy.heading)).toBeInTheDocument();
    expect(screen.getByText(gameCopy.legacy.body)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: gameCopy.legacy.button }));
    const dialog = await screen.findByRole("dialog", { name: gameCopy.legacy.confirmTitle });
    expect(within(dialog).getByText(gameCopy.legacy.confirmBody)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: el.common.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(restoreSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: gameCopy.legacy.button }));
    const confirmDialog = await screen.findByRole("dialog", {
      name: gameCopy.legacy.confirmTitle,
    });
    await user.click(within(confirmDialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(restoreSpy).toHaveBeenCalledWith(SOM_ID));
    expect(await screen.findByText(gameCopy.restore.restoredHeading)).toBeInTheDocument();
    expect(
      screen.getByText("Η παλαιότερη εγκατάσταση αφαιρέθηκε. Το παιχνίδι είναι ξανά όπως πριν."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getAllByText(el.status.install.not_installed).length).toBeGreaterThan(0);
    expect(await screen.findByRole("button", { name: el.common.install })).toBeEnabled();
  });
});

describe("archive mode flow", () => {
  it("installs Shadow of Mordor in archive mode after confirmation", async () => {
    const user = userEvent.setup();
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockAdapterWith({ installMod: installSpy }));
    renderApp({ name: "game", gameId: SOM_ID });

    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    await user.click(screen.getByText(gameCopy.archive.summary));
    expect(screen.getByText(gameCopy.archive.warning)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: gameCopy.archive.button }));

    const confirmDialog = await screen.findByRole("dialog", {
      name: gameCopy.archive.confirmTitle,
    });
    expect(within(confirmDialog).getByText(gameCopy.archive.confirmBody)).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole("button", { name: el.common.install }));

    expect(
      await screen.findByRole("dialog", { name: gameCopy.install.archiveTitle }),
    ).toBeInTheDocument();
    expect(installSpy).toHaveBeenCalledWith(SOM_ID, "archive", "full");
    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    await user.click(screen.getByRole("button", { name: el.common.done }));

    expect(
      await screen.findByRole("heading", { level: 2, name: manageCopy.heading }),
    ).toBeInTheDocument();
    const modCard = screen.getByRole("region", { name: el.a11y.modCard });
    expect(within(modCard).getByText(el.status.mode.archive)).toBeInTheDocument();
  });

  it("does not offer archive mode for Shadow of War", async () => {
    resetMock("default");
    // Give Shadow of War a valid manual folder so the game page is fully usable.
    await mockApi.mockSetManualGameDir(SOW_ID, MOCK_SOW_PATH);
    renderApp({ name: "game", gameId: SOW_ID });
    await screen.findByRole("heading", { level: 1, name: SOW_TITLE });
    expect(screen.getByRole("button", { name: el.common.install })).toBeEnabled();
    expect(screen.queryByText(gameCopy.archive.summary)).toBeNull();
  });
});

describe("library update banner flows", () => {
  it("shows the updates banner and nav badge, updates all games and reports success", async () => {
    const user = userEvent.setup();
    resetMock("update-all");
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockAdapterWith({ installMod: installSpy }));
    renderApp();

    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    const sowCard = screen.getByRole("article", { name: /Shadow of War/ });
    expect(within(somCard).getByText(el.status.install.update_available)).toBeInTheDocument();
    expect(within(sowCard).getByText(el.status.install.update_available)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: el.a11y.mainNav });
    expect(
      within(nav).getByRole("button", { name: new RegExp(el.a11y.updatesAvailable(2)) }),
    ).toBeInTheDocument();

    const banner = screen.getByRole("region", { name: libraryCopy.updatesRegion });
    expect(within(banner).getByText(libraryCopy.updatesAvailable(2))).toBeInTheDocument();
    await user.click(within(banner).getByRole("button", { name: libraryCopy.updateAll }));

    await waitFor(
      () => expect(screen.getByRole("progressbar", { name: libraryCopy.updateProgressLabel })).toBeInTheDocument(),
    );
    await screen.findByText(libraryCopy.updateAllSuccess, undefined, LONG_TIMEOUT);
    expect(installSpy).toHaveBeenNthCalledWith(1, SOM_ID, undefined, "full");
    expect(installSpy).toHaveBeenNthCalledWith(2, SOW_ID, undefined, "full");
    expect(screen.queryByRole("region", { name: libraryCopy.updatesRegion })).toBeNull();
    expect(await within(somCard).findByText(el.status.install.installed)).toBeInTheDocument();
    expect(within(sowCard).getByText(el.status.install.installed)).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: el.a11y.mainNav })).queryByLabelText(
        el.a11y.updatesAvailable(2),
      ),
    ).toBeNull();
  });
});

describe("offline and stale catalog states", () => {
  it("shows the offline catalog error and recovers on retry", async () => {
    const user = userEvent.setup();
    resetMock("offline");
    renderApp();

    expect(
      await screen.findByText(el.errors.CATALOG_FETCH_FAILED.title),
    ).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.hint)).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: /Shadow of Mordor/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: el.common.retry }));
    expect(await screen.findByRole("article", { name: /Shadow of Mordor/ })).toBeInTheDocument();
    expect(screen.queryByText(el.errors.CATALOG_FETCH_FAILED.title)).toBeNull();
  });

  it("shows the stale cached catalog banner and clears it after refresh", async () => {
    const user = userEvent.setup();
    resetMock("stale");
    renderApp();

    const banner = await screen.findByRole("region", { name: el.a11y.catalogBanner });
    expect(within(banner).getByText(libraryCopy.catalogBannerTitle)).toBeInTheDocument();
    expect(
      within(banner).getByText(/Δείχνουμε τον αποθηκευμένο κατάλογο από/),
    ).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.cache)).toBeInTheDocument();

    await user.click(within(banner).getByRole("button", { name: el.common.retry }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: el.a11y.catalogBanner })).toBeNull(),
    );
    expect(screen.getByRole("article", { name: /Shadow of Mordor/ })).toBeInTheDocument();
    expect(
      screen.getByText(`${el.common.catalogSource}: ${el.status.catalogSource.remote}`),
    ).toBeInTheDocument();
  });

  it("keeps the stale banner and re-enables retry when refresh fails", async () => {
    const user = userEvent.setup();
    resetMock("stale");
    const staleState = await mockGetAppState();
    setApiAdapter(
      mockAdapterWith({
        getAppState: async () => staleState,
        refreshCatalog: async () => {
          throw createApiError("CATALOG_FETCH_FAILED", { detail: "δοκιμή: εκτός σύνδεσης" });
        },
      }),
    );
    renderApp();

    const banner = await screen.findByRole("region", { name: el.a11y.catalogBanner });
    const retryButton = within(banner).getByRole("button", { name: el.common.retry });
    await user.click(retryButton);
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: el.a11y.catalogBanner })).getByRole(
          "button",
          { name: el.common.retry },
        ),
      ).toBeEnabled(),
    );
    expect(screen.getByRole("article", { name: /Shadow of Mordor/ })).toBeInTheDocument();
    expect(screen.getByText(el.errors.CATALOG_FETCH_FAILED.message)).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("handles folder errors/success, catalog refresh and opening app folders", async () => {
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole("heading", { level: 1, name: el.nav.library });
    await user.click(screen.getByRole("button", { name: el.nav.settings }));
    expect(
      await screen.findByRole("heading", { level: 1, name: settingsCopy.title }),
    ).toBeInTheDocument();

    const somArticle = await screen.findByRole("article", { name: SOM_TITLE });
    const sowArticle = screen.getByRole("article", { name: SOW_TITLE });
    expect(within(somArticle).getByText(MOCK_SOM_PATH)).toBeInTheDocument();
    expect(within(sowArticle).getByText(settingsCopy.noPath)).toBeInTheDocument();

    // Invalid folder → inline Greek error.
    setMockPickedFolder(MOCK_INVALID_PATH);
    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }));
    expect(
      await within(sowArticle).findByText(el.errors.GAME_DIR_INVALID.title),
    ).toBeInTheDocument();
    expect(within(sowArticle).getByText(el.errors.GAME_DIR_INVALID.message)).toBeInTheDocument();
    expect(within(sowArticle).getByText(el.errors.GAME_DIR_INVALID.hint)).toBeInTheDocument();

    // Valid folder → path shown, button label changes, then clear back to auto.
    setMockPickedFolder(MOCK_SOW_PATH);
    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.chooseFolder }));
    expect(await within(sowArticle).findByText(MOCK_SOW_PATH)).toBeInTheDocument();
    expect(within(sowArticle).getByText(settingsCopy.manualNote)).toBeInTheDocument();
    expect(within(sowArticle).getByText("Πηγή: Χειροκίνητο")).toBeInTheDocument();
    expect(
      within(sowArticle).getByRole("button", { name: settingsCopy.changeFolder }),
    ).toBeInTheDocument();

    await user.click(within(sowArticle).getByRole("button", { name: settingsCopy.clearOverride }));
    expect(
      await within(sowArticle).findByText(settingsCopy.clearFeedback),
    ).toBeInTheDocument();
    expect(within(sowArticle).getByText(settingsCopy.noPath)).toBeInTheDocument();
    expect(within(sowArticle).queryByText(MOCK_SOW_PATH)).toBeNull();

    // Refresh catalog.
    await user.click(screen.getByRole("button", { name: settingsCopy.catalogRefresh }));
    expect(
      await screen.findByText(settingsCopy.catalogRefreshSuccess),
    ).toBeInTheDocument();
    expect(screen.getByText(el.status.catalogSource.remote)).toBeInTheDocument();

    // Open config/logs folders through the mock backend.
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
});

describe("about page", () => {
  it("renders credits, license and disclaimer, then returns to the library", async () => {
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole("heading", { level: 1, name: el.nav.library });
    await user.click(screen.getByRole("button", { name: el.nav.about }));
    expect(
      await screen.findByRole("heading", { level: 1, name: aboutCopy.title }),
    ).toBeInTheDocument();

    const credits = screen.getByRole("region", { name: aboutCopy.creditsHeading });
    for (const item of creditItems) {
      expect(within(credits).getByText(item)).toBeInTheDocument();
    }
    expect(
      screen.getByRole("region", { name: aboutCopy.disclaimerHeading }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: aboutCopy.thirdPartyHeading }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: aboutCopy.licenseLink })).toHaveAttribute(
      "href",
      LICENSE_URL,
    );

    await user.click(screen.getByRole("button", { name: el.nav.back }));
    expect(
      await screen.findByRole("heading", { level: 1, name: el.nav.library }),
    ).toBeInTheDocument();
  });
});

describe("navigation and footer wiring", () => {
  it("moves across views via header nav and back buttons and shows live footer meta", async () => {
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole("heading", { level: 1, name: el.nav.library });
    const nav = screen.getByRole("navigation", { name: el.a11y.mainNav });
    expect(within(nav).getByRole("button", { name: el.nav.games })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByText(`${el.app.versionLabel} 0.1.4`)).toBeInTheDocument();
    expect(
      screen.getByText(`${el.common.catalogSource}: ${el.status.catalogSource.remote}`),
    ).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: el.nav.settings }));
    expect(
      await screen.findByRole("heading", { level: 1, name: el.nav.settings }),
    ).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: el.nav.settings })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(screen.getByRole("button", { name: el.nav.back }));
    await screen.findByRole("heading", { level: 1, name: el.nav.library });

    await user.click(within(nav).getByRole("button", { name: el.nav.about }));
    await screen.findByRole("heading", { level: 1, name: el.nav.about });
    expect(within(nav).getByRole("button", { name: el.nav.about })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(
      screen.getByRole("button", { name: `${el.app.name} — ${el.nav.home}` }),
    );
    await screen.findByRole("heading", { level: 1, name: el.nav.library });

    // Open a game page and go back with the page back button.
    const somCard = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    await user.click(within(somCard).getByRole("button", { name: el.common.install }));
    expect(await screen.findByRole("heading", { level: 1, name: SOM_TITLE })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: el.nav.games })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(screen.getByRole("button", { name: el.a11y.backToLibrary }));
    expect(
      await screen.findByRole("heading", { level: 1, name: el.nav.library }),
    ).toBeInTheDocument();
  });
});

describe("Greek-only UI", () => {
  it("keeps the library free of English labels", async () => {
    renderApp();
    await screen.findByRole("article", { name: /Shadow of Mordor/ });
    expectGreekVisibleText();
    expectButtonsGreek();
    expect(screen.getByRole("button", { name: el.common.install })).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: el.common.checkAgain }).length,
    ).toBeGreaterThan(0);
  });

  it("keeps the game page free of English labels", async () => {
    renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    expectGreekVisibleText();
    expectButtonsGreek();
    expect(screen.getByRole("button", { name: el.common.install })).toBeInTheDocument();
    expect(screen.getByText(gameCopy.archive.summary)).toBeInTheDocument();
  });

  it("keeps the installed game page and restore dialog free of English labels", async () => {
    const user = userEvent.setup();
    resetMock("installed");
    renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    expectGreekVisibleText();
    expectButtonsGreek();

    await user.click(screen.getByRole("button", { name: el.common.restore }));
    await screen.findByRole("dialog", { name: manageCopy.restoreDialogTitle });
    expectGreekVisibleText();
    expectButtonsGreek();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps settings and about free of English labels", async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole("heading", { level: 1, name: el.nav.library });

    await user.click(screen.getByRole("button", { name: el.nav.settings }));
    await screen.findByRole("heading", { level: 1, name: settingsCopy.title });
    await screen.findByRole("article", { name: SOM_TITLE });
    expectGreekVisibleText();
    expectButtonsGreek();
    expect(
      screen.getByRole("button", { name: settingsCopy.catalogRefresh }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.nav.about }));
    await screen.findByRole("heading", { level: 1, name: aboutCopy.title });
    expectGreekVisibleText();
    expectButtonsGreek();
    expect(
      screen.getByRole("heading", { level: 2, name: aboutCopy.creditsHeading }),
    ).toBeInTheDocument();
  });
});
