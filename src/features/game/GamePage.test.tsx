import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import * as mockApi from "@/lib/api.mock";
import {
  MOCK_INVALID_PATH,
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  resetMock,
  setMockPickedFolder,
} from "@/lib/api.mock";
import type {
  AppStateView,
  InstallMode,
  InstallStateView,
  RestoreResultView,
} from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { AppStateProvider } from "@/state/AppStateProvider";
import { GamePage } from "./GamePage";
import { gameCopy } from "./copy";

const SOM = "shadow-of-mordor-goty";
const SOW = "shadow-of-war";
const SOM_TITLE = "Middle-earth: Shadow of Mordor";
const SOW_TITLE = "Middle-earth: Shadow of War";
const LONG_TIMEOUT = { timeout: 4000 };

function mockSpyAdapter(overrides: Partial<ApiAdapter> = {}): ApiAdapter {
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

function renderGame(gameId = SOM, onBack = vi.fn()) {
  const utils = render(
    <AppStateProvider autoLoad>
      <GamePage gameId={gameId} onBack={onBack} />
    </AppStateProvider>,
  );
  return { ...utils, onBack };
}

async function waitForTitle(title: string) {
  return screen.findByRole("heading", { level: 1, name: title });
}

function withInstallState(
  base: AppStateView,
  gameId: string,
  patch: Partial<InstallStateView>,
): AppStateView {
  const copy = structuredClone(base);
  const game = copy.games.find((item) => item.id === gameId);
  const mod = game?.mods[0];
  if (!mod) throw new Error(`missing fixture for ${gameId}`);
  mod.installState = { ...mod.installState, ...patch };
  return copy;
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

describe("GamePage states and content", () => {
  it("shows the safety panel, location and install CTA when not installed", async () => {
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const safety = screen.getByRole("region", { name: el.a11y.safetyPanel });
    expect(within(safety).getByRole("heading", { name: gameCopy.safety.heading })).toBeInTheDocument();
    expect(within(safety).getByText(gameCopy.safety.intro)).toBeInTheDocument();
    for (const bullet of gameCopy.safety.bullets) {
      expect(within(safety).getByText(bullet)).toBeInTheDocument();
    }
    for (const note of gameCopy.safety.notes) {
      expect(within(safety).getByText(note)).toBeInTheDocument();
    }

    expect(screen.getByText(gameCopy.safety.bullets[1]!)).toBeInTheDocument();
    expect(screen.getByText(MOCK_SOM_PATH)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.install })).toBeEnabled();
    expect(screen.getByRole("region", { name: el.a11y.modCard })).toBeInTheDocument();
    expect(screen.getByText("Ελληνικά (Κείμενο)")).toBeInTheDocument();
    expect(screen.getByText(el.common.notes)).toBeInTheDocument();
    expect(screen.getByText(el.common.changelog)).toBeInTheDocument();

    const styleRegion = screen.getByRole("region", { name: gameCopy.style.heading });
    expect(within(styleRegion).getByText("Πλήρη ελληνικά")).toBeInTheDocument();
    expect(within(styleRegion).getByText("Μόνο υπότιτλοι & διάλογοι")).toBeInTheDocument();
    const radios = within(styleRegion).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toBeChecked();
    expect(screen.getByText(gameCopy.style.selected("Πλήρη ελληνικά"))).toBeInTheDocument();
  });

  it("preselects the installed style and allows switching styles", async () => {
    const user = userEvent.setup();
    resetMock("installed-subtitles");
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockSpyAdapter({ installMod: installSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const styleRegion = screen.getByRole("region", { name: gameCopy.style.heading });
    const radios = within(styleRegion).getAllByRole("radio");
    expect(radios[1]).toBeChecked();
    const switchButton = within(styleRegion).getByRole("button", {
      name: gameCopy.style.switchButton,
    });
    expect(switchButton).toBeDisabled();

    await user.click(radios[0]!);
    expect(radios[0]).toBeChecked();
    expect(switchButton).toBeEnabled();
    await user.click(switchButton);

    expect(installSpy).toHaveBeenCalledWith(SOM, undefined, "full");
    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    const successDialog = screen.getByRole("dialog", { name: gameCopy.install.successTitle });
    expect(
      within(successDialog).getByText(gameCopy.style.applied("Πλήρη ελληνικά")),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: el.common.done }));
  });

  it("lets a new install choose the subtitles style and shows it in progress and success", async () => {
    const user = userEvent.setup();
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockSpyAdapter({ installMod: installSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const styleRegion = screen.getByRole("region", { name: gameCopy.style.heading });
    await user.click(within(styleRegion).getByRole("radio", { name: /Μόνο υπότιτλοι/ }));
    await user.click(screen.getByRole("button", { name: el.common.install }));

    const dialog = await screen.findByRole("dialog", { name: gameCopy.install.overlayTitle });
    expect(
      within(dialog).getByText(gameCopy.style.selected("Μόνο υπότιτλοι & διάλογοι")),
    ).toBeInTheDocument();
    expect(installSpy).toHaveBeenCalledWith(SOM, undefined, "subtitles");

    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    const successDialog = screen.getByRole("dialog", { name: gameCopy.install.successTitle });
    expect(
      within(successDialog).getByText(gameCopy.style.applied("Μόνο υπότιτλοι & διάλογοι")),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: el.common.done }));
    expect(
      within(screen.getByRole("region", { name: el.a11y.modCard })).getAllByText(
        "Μόνο υπότιτλοι & διάλογοι",
      ).length,
    ).toBeGreaterThan(0);
  });

  it("calls onBack from the top back button", async () => {
    const user = userEvent.setup();
    const { onBack } = renderGame(SOM);
    await waitForTitle(SOM_TITLE);
    await user.click(screen.getByRole("button", { name: el.a11y.backToLibrary }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows an empty state when the game is missing from state", async () => {
    renderGame("unknown-game");
    expect(
      await screen.findByRole("heading", { level: 2, name: gameCopy.notFound.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(gameCopy.notFound.body)).toBeInTheDocument();
  });

  it("shows ManageSection placeholder for installed games", async () => {
    resetMock("installed");
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(screen.getByRole("heading", { level: 2, name: el.common.manage })).toBeInTheDocument();
    expect(screen.getAllByText(el.status.install.installed).length).toBeGreaterThan(0);
    expect(screen.getByText(gameCopy.mod.installedVersion)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: el.common.install })).not.toBeInTheDocument();
  });

  it("renders long archive check labels and sha256 details without truncating content", async () => {
    resetMock("update-archive");
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(
      screen.getByText("Καταχώριση globalbundles\\globalresources_en.embb"),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^sha256 e843f4/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(el.status.mode.archive).length).toBeGreaterThan(0);
  });

  it("shows update CTA and ManageSection when an update is available", async () => {
    resetMock("update-available");
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(screen.getAllByText(gameCopy.update.title).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Υπάρχει διαθέσιμη ενημέρωση για τη μετάφραση.").length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: el.common.update })).toBeEnabled();
    expect(screen.getByRole("heading", { level: 2, name: el.common.manage })).toBeInTheDocument();
  });

  it("shows backup-damaged guidance without restore", async () => {
    resetMock("backup-damaged");
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(gameCopy.damaged.heading)).toBeInTheDocument();
    expect(within(alert).getByText(gameCopy.damaged.body)).toBeInTheDocument();
    expect(within(alert).getByText(gameCopy.damaged.steps)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: el.common.restore })).not.toBeInTheDocument();
    expect(screen.queryByText(/Οι επιλογές διαχείρισης για το παιχνίδι/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.openBackupFolder })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.checkAgain })).toBeInTheDocument();
  });

  it("shows foreign-overlay guidance with disabled install", async () => {
    resetMock("foreign-overlay");
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(gameCopy.foreign.heading)).toBeInTheDocument();
    expect(within(alert).getByText(gameCopy.foreign.steps)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.install })).toBeDisabled();
    expect(screen.queryByRole("button", { name: el.common.restore })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.openGameFolder })).toBeInTheDocument();
  });
});

describe("GamePage install flow", () => {
  it("runs install with progress phases, shows success, and closes with Τέλος", async () => {
    const user = userEvent.setup();
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: el.common.install }));

    const dialog = await screen.findByRole("dialog", { name: gameCopy.install.overlayTitle });
    expect(within(dialog).getByRole("progressbar", { name: el.a11y.progress })).toBeInTheDocument();
    expect(within(dialog).getByText(gameCopy.install.dontClose)).toBeInTheDocument();
    for (const phase of [
      "preparing",
      "downloading",
      "verifying",
      "extracting",
      "installing",
      "finalizing",
    ] as const) {
      expect(within(dialog).getByText(el.phases[phase])).toBeInTheDocument();
    }

    // Not dismissible while running.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: gameCopy.install.overlayTitle })).toBeInTheDocument();

    // Progress events update the message and byte line.
    await screen.findByText("Κατεβάζουμε τη μετάφραση…");
    expect(screen.getByText(/ \/ .* MB/)).toBeInTheDocument();

    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    const successDialog = screen.getByRole("dialog", {
      name: gameCopy.install.successTitle,
    });
    expect(within(successDialog).getByText(gameCopy.install.checkHeading)).toBeInTheDocument();
    expect(within(successDialog).getByText(gameCopy.install.checkAllOk)).toBeInTheDocument();
    expect(within(successDialog).getByText("Αρχείο καταγραφής")).toBeInTheDocument();
    expect(within(successDialog).getByText(gameCopy.install.voiceNote)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.done }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: el.common.manage })).toBeInTheDocument();
  });

  it("shows Greek error with expandable detail and retries", async () => {
    const user = userEvent.setup();
    resetMock("install-error");
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockSpyAdapter({ installMod: installSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: el.common.install }));
    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.errorTitle },
      LONG_TIMEOUT,
    );

    expect(installSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(el.errors.INSTALL_FAILED.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.INSTALL_FAILED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.INSTALL_FAILED.hint)).toBeInTheDocument();

    const dialog = screen.getByRole("dialog", { name: gameCopy.install.errorTitle });
    expect(
      within(dialog).getByRole("button", { name: gameCopy.install.changeFolder }),
    ).toBeInTheDocument();

    const detailButton = screen.getByRole("button", { name: el.common.technicalDetails });
    expect(detailButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/προσομοιωμένη αποτυχία/)).not.toBeInTheDocument();
    await user.click(detailButton);
    expect(detailButton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/προσομοιωμένη αποτυχία/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.common.retry }));
    expect(installSpy).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("heading", { level: 2, name: gameCopy.install.overlayTitle }),
    ).toBeInTheDocument();

    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.errorTitle },
      LONG_TIMEOUT,
    );
    expect(installSpy).toHaveBeenCalledTimes(2);
  });

  it("offers restart as administrator on Windows when the game folder is not writable", async () => {
    const user = userEvent.setup();
    resetMock("default");
    const state = structuredClone(await mockApi.mockGetAppState());
    state.app.platform = "windows";
    const restartSpy = vi.fn(async () => undefined);
    const installSpy = vi.fn(async () => {
      throw createApiError("GAME_DIR_NOT_WRITABLE", { detail: "mock: denied" });
    });
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => state,
        installMod: installSpy,
        restartAsAdmin: restartSpy,
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: el.common.install }));
    const dialog = await screen.findByRole(
      "dialog",
      { name: gameCopy.install.errorTitle },
      LONG_TIMEOUT,
    );
    expect(within(dialog).getByText(gameCopy.install.restartAdminNote)).toBeInTheDocument();
    const restartButton = within(dialog).getByRole("button", {
      name: gameCopy.install.restartAdmin,
    });
    await user.click(restartButton);
    expect(restartSpy).toHaveBeenCalledTimes(1);
  });

  it("hides the administrator restart action outside Windows", async () => {
    const user = userEvent.setup();
    resetMock("default");
    const state = structuredClone(await mockApi.mockGetAppState());
    state.app.platform = "linux";
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => state,
        installMod: async () => {
          throw createApiError("GAME_DIR_NOT_WRITABLE", { detail: "mock: denied" });
        },
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: el.common.install }));
    const dialog = await screen.findByRole(
      "dialog",
      { name: gameCopy.install.errorTitle },
      LONG_TIMEOUT,
    );
    expect(
      within(dialog).queryByRole("button", { name: gameCopy.install.restartAdmin }),
    ).not.toBeInTheDocument();
  });

  it("starts repair install from needs_repair", async () => {
    const user = userEvent.setup();
    resetMock("needs-repair");
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockSpyAdapter({ installMod: installSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(screen.getAllByText(gameCopy.repair.title).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Το x64/default.archcfg χρειάζεται επιδιόρθωση.").length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 2, name: el.common.manage })).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: gameCopy.style.heading })).getByRole("radio", {
        name: /Πλήρη ελληνικά/,
      }),
    ).toBeChecked();

    await user.click(screen.getByRole("button", { name: el.common.repair }));
    expect(installSpy).toHaveBeenCalledWith(SOM, undefined, "full");
    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    await user.click(screen.getByRole("button", { name: el.common.done }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByText(el.status.install.installed).length).toBeGreaterThan(0);
  });
});

describe("GamePage legacy, interrupted and archive flows", () => {
  it("restores a legacy install after confirmation and shows the result", async () => {
    const user = userEvent.setup();
    resetMock("legacy");
    const restoreSpy = vi.fn((gameId: string) => mockApi.mockRestoreMod(gameId));
    setApiAdapter(mockSpyAdapter({ restoreMod: restoreSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(screen.getByText(gameCopy.legacy.heading)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: gameCopy.legacy.button }));

    const dialog = await screen.findByRole("dialog", { name: gameCopy.legacy.confirmTitle });
    expect(within(dialog).getByText(gameCopy.legacy.confirmBody)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await screen.findByText(gameCopy.restore.restoredHeading);
    expect(
      screen.getByText("Η παλαιότερη εγκατάσταση αφαιρέθηκε. Το παιχνίδι είναι ξανά όπως πριν."),
    ).toBeInTheDocument();
    expect(restoreSpy).toHaveBeenCalledWith(SOM);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: el.common.install })).toBeEnabled();
  });

  it("warns when restore kept the backup (partial outcome)", async () => {
    const user = userEvent.setup();
    resetMock("legacy");
    const base = await mockApi.mockGetAppState();
    const restoredState = withInstallState(base, SOM, {
      status: "not_installed",
      installedModId: null,
      installedVersion: null,
      installedAt: null,
      mode: null,
      check: null,
      messageEl: null,
    });
    const partialResult: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "partial",
      keptBackup: true,
      keptFiles: [],
      messageEl: "Αφαιρέσαμε μόνο τη γραμμή της μετάφρασης.",
      state: restoredState,
    };
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => base,
        restoreMod: vi.fn(async () => partialResult),
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: gameCopy.legacy.button }));
    const dialog = await screen.findByRole("dialog", { name: gameCopy.legacy.confirmTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await screen.findByText(gameCopy.restore.partialHeading);
    expect(screen.getByText(gameCopy.restore.partialBody)).toBeInTheDocument();
    expect(screen.getByText(gameCopy.restore.partialNote)).toBeInTheDocument();
  });

  it("warns and names kept files instead of claiming the game is as before", async () => {
    const user = userEvent.setup();
    resetMock("legacy");
    const base = await mockApi.mockGetAppState();
    const restoredState = withInstallState(base, SOM, {
      status: "not_installed",
      installedModId: null,
      installedVersion: null,
      installedAt: null,
      mode: null,
      check: null,
      messageEl: null,
    });
    const kept = "el_overlay/globalbundles/globalresources_en.embb";
    const result: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [kept],
      messageEl: "Η επαναφορά ολοκληρώθηκε, αλλά κρατήθηκαν αρχεία που είχαν αλλάξει.",
      state: restoredState,
    };
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => base,
        restoreMod: vi.fn(async () => result),
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: gameCopy.legacy.button }));
    const dialog = await screen.findByRole("dialog", { name: gameCopy.legacy.confirmTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    const heading = await screen.findByText(gameCopy.restore.keptHeading);
    const alert = heading.closest(".ui-alert");
    expect(alert).not.toBeNull();
    expect(alert).toHaveClass("ui-alert--warn");
    expect(within(alert as HTMLElement).getByText(kept)).toBeInTheDocument();
    expect(within(alert as HTMLElement).getByText(gameCopy.restore.keptNote)).toBeInTheDocument();
    expect(screen.queryByText(gameCopy.restore.restoredHeading)).not.toBeInTheDocument();
    expect(screen.queryByText(gameCopy.restore.restoredBody)).not.toBeInTheDocument();
  });

  it("cleans up an interrupted install after confirmation", async () => {
    const user = userEvent.setup();
    const base = await mockApi.mockGetAppState();
    const interruptedState = withInstallState(base, SOM, {
      status: "interrupted",
      installedModId: "greek-el",
      installedVersion: null,
      installedAt: null,
      mode: "overlay",
      check: null,
      messageEl: null,
    });
    const restoredState = withInstallState(interruptedState, SOM, {
      status: "not_installed",
      installedModId: null,
      installedVersion: null,
      installedAt: null,
      mode: null,
      check: null,
      messageEl: null,
    });
    const restoreResult: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Η ημιτελής εγκατάσταση καθαρίστηκε.",
      state: restoredState,
    };
    const restoreSpy = vi.fn(async () => restoreResult);
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => interruptedState,
        restoreMod: restoreSpy,
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(gameCopy.interrupted.heading)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: el.common.restore }));

    const dialog = await screen.findByRole("dialog", { name: gameCopy.interrupted.confirmTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await screen.findByText(gameCopy.restore.restoredHeading);
    expect(screen.getByText("Η ημιτελής εγκατάσταση καθαρίστηκε.")).toBeInTheDocument();
    expect(restoreSpy).toHaveBeenCalledWith(SOM);
    expect(await screen.findByRole("button", { name: el.common.install })).toBeInTheDocument();
  });

  it("offers archive mode for Shadow of Mordor and installs in archive mode after confirm", async () => {
    const user = userEvent.setup();
    const installSpy = vi.fn((gameId: string, mode?: InstallMode, style?: string) =>
      mockApi.mockInstallMod(gameId, mode, style),
    );
    setApiAdapter(mockSpyAdapter({ installMod: installSpy }));
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    const summary = screen.getByText(gameCopy.archive.summary);
    await user.click(summary);
    expect(screen.getByText(gameCopy.archive.warning)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: gameCopy.archive.button }));
    const dialog = await screen.findByRole("dialog", { name: gameCopy.archive.confirmTitle });
    expect(within(dialog).getByText(gameCopy.archive.confirmBody)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: el.common.install }));

    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.archiveTitle },
      LONG_TIMEOUT,
    );
    expect(installSpy).toHaveBeenCalledWith(SOM, "archive", "full");

    await screen.findByRole(
      "heading",
      { level: 2, name: gameCopy.install.successTitle },
      LONG_TIMEOUT,
    );
    await user.click(screen.getByRole("button", { name: el.common.done }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: el.a11y.modCard })).getByText(
        el.status.mode.archive,
      ),
    ).toBeInTheDocument();
  });

  it("does not offer archive mode for Shadow of War", async () => {
    await mockApi.mockSetManualGameDir(SOW, MOCK_SOW_PATH);
    renderGame(SOW);
    await waitForTitle(SOW_TITLE);

    expect(screen.getByText(MOCK_SOW_PATH)).toBeInTheDocument();
    expect(screen.queryByText(gameCopy.archive.summary)).not.toBeInTheDocument();
  });
});

describe("GamePage folder selection", () => {
  it("shows an inline Greek error when the picked folder is invalid", async () => {
    const user = userEvent.setup();
    setMockPickedFolder(MOCK_INVALID_PATH);
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    await user.click(screen.getByRole("button", { name: el.common.changeFolder }));

    expect(await screen.findByText(el.errors.GAME_DIR_INVALID.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.GAME_DIR_INVALID.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.GAME_DIR_INVALID.hint)).toBeInTheDocument();
    expect(screen.getByText(MOCK_SOM_PATH)).toBeInTheDocument();
  });

  it("offers candidate chooser when multiple valid detections exist", async () => {
    const user = userEvent.setup();
    const base = await mockApi.mockGetAppState();
    const withCandidates = structuredClone(base);
    const som = withCandidates.games.find((item) => item.id === SOM);
    if (!som) throw new Error("missing SoM fixture");
    som.install.detections = [
      { path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] },
      { path: "/games/ShadowOfMordorAlt", source: "steam", valid: true, problems: [] },
    ];
    const useManual = vi.fn(async (_gameId: string, _path: string) => {
      return withInstallState(withCandidates, SOM, {});
    });
    setApiAdapter(
      mockSpyAdapter({
        getAppState: async () => withCandidates,
        setManualGameDir: useManual,
      }),
    );
    renderGame(SOM);
    await waitForTitle(SOM_TITLE);

    expect(screen.getByText(gameCopy.location.candidates.title)).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: gameCopy.location.candidates.use });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1]!);
    await waitFor(() =>
      expect(useManual).toHaveBeenCalledWith(SOM, "/games/ShadowOfMordorAlt"),
    );
  });
});
