import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { el } from "@/i18n/el";
import {
  MOCK_INVALID_PATH,
  MOCK_SOM_PATH,
  MOCK_SOW_PATH,
  getMockOpenedPaths,
  getMockScenario,
  mockCheckMod,
  mockClearManualGameDir,
  mockGetAppState,
  mockInstallMod,
  mockOnInstallProgress,
  mockOpenKnownPath,
  mockPickFolder,
  mockRefreshCatalog,
  mockRefreshDetection,
  mockRestoreMod,
  mockSetManualGameDir,
  resetMock,
  setMockPickedFolder,
  setMockScenario,
} from "./api.mock";
import type {
  AppStateView,
  GameView,
  InstallProgressEvent,
  InstallStatus,
} from "./contracts";

const SOM = "shadow-of-mordor-goty";
const SOW = "shadow-of-war";
const GREEK_RE = /[\u0370-\u03FF]/;

function game(state: AppStateView, gameId: string): GameView {
  const found = state.games.find((item) => item.id === gameId);
  if (!found) throw new Error(`missing game ${gameId}`);
  return found;
}

function installOf(state: AppStateView, gameId: string) {
  const mod = game(state, gameId).mods[0];
  if (!mod) throw new Error(`missing mod for ${gameId}`);
  return mod.installState;
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetMock("default");
});

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetMock("default");
});

describe("mock scenarios", () => {
  it("serves the default state with realistic catalog metadata", async () => {
    const state = await mockGetAppState();

    expect(state.app).toEqual({
      name: "Ellinify",
      version: "0.1.0",
      subtitleEl: el.app.subtitle,
      catalogUrl:
        "https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json",
      platform: "linux",
    });
    expect(state.catalog).toMatchObject({ source: "remote", stale: false, error: null });
    expect(state.catalog.fetchedAt).toBe("2026-12-29T12:00:00Z");
    expect(state.games.map((item) => item.id)).toEqual([SOM, SOW]);

    const som = game(state, SOM);
    expect(som.titleEl).toBe("Middle-earth: Shadow of Mordor — Game of the Year Edition");
    expect(som.platforms).toEqual(["windows", "linux"]);
    expect(som.stores).toEqual([{ store: "steam", appId: "241930" }]);
    expect(som.install).toEqual({
      detections: [{ path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] }],
      manualPath: null,
      active: { path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] },
      status: "ok",
    });
    expect(som.mods[0]).toMatchObject({
      id: "greek-el",
      nameEl: "Ελληνικά (Κείμενο)",
      version: "0.2.0",
      sizeBytes: 4_190_229,
      releasedAt: "2026-12-29",
      supportsArchiveMode: true,
    });
    expect(som.mods[0]?.styles.map((style) => style.id)).toEqual(["full", "subtitles"]);
    expect(som.mods[0]?.styles[0]?.nameEl).toBe("Πλήρη ελληνικά");
    expect(som.mods[0]?.styles[1]?.nameEl).toBe("Μόνο υπότιτλοι & διάλογοι");
    expect(som.mods[0]?.installState.status).toBe("not_installed");
    expect(som.mods[0]?.installState.installedStyle).toBeNull();

    const sow = game(state, SOW);
    expect(sow.stores).toEqual([{ store: "steam", appId: "356190" }]);
    expect(sow.install).toEqual({
      detections: [],
      manualPath: null,
      active: null,
      status: "not_found",
    });
    expect(sow.mods[0]).toMatchObject({
      id: "greek-el",
      sizeBytes: 19_930_416,
      supportsArchiveMode: false,
    });
    expect(sow.mods[0]?.styles.map((style) => style.id)).toEqual(["full", "subtitles"]);
    expect(sow.mods[0]?.installState.status).toBe("not_installed");
    expect(sow.mods[0]?.installState.installedStyle).toBeNull();
  });

  it.each<readonly [string, InstallStatus, boolean]>([
    ["installed", "installed", true],
    ["needs-repair", "needs_repair", false],
    ["update-available", "update_available", true],
    ["backup-damaged", "backup_damaged", false],
    ["foreign-overlay", "foreign_overlay", false],
  ])("scenario %s sets Shadow of Mordor install state", async (scenario, status, checkOk) => {
    resetMock(scenario as Parameters<typeof resetMock>[0]);
    const state = await mockGetAppState();
    const som = installOf(state, SOM);
    expect(som.status).toBe(status);
    expect(som.check?.ok).toBe(checkOk);
    expect(som.check?.items.length).toBe(9);
    expect(som.check?.items.some((item) => item.id === "style")).toBe(true);
    expect(som.installedStyle).toBe(status === "foreign_overlay" ? null : "full");
    expect(installOf(state, SOW).status).toBe("not_installed");
  });

  it("supports installed subtitles and update-all scenarios", async () => {
    resetMock("installed-subtitles");
    let state = await mockGetAppState();
    expect(installOf(state, SOM)).toMatchObject({
      status: "installed",
      installedStyle: "subtitles",
    });

    resetMock("update-all");
    state = await mockGetAppState();
    for (const gameId of [SOM, SOW]) {
      expect(installOf(state, gameId)).toMatchObject({
        status: "update_available",
        installedVersion: "0.1.0",
        installedStyle: "full",
      });
      expect(game(state, gameId).install.status).toBe("ok");
    }
  });

  it("applies legacy, both-detected, invalid-manual and install-error scenarios", async () => {
    resetMock("legacy");
    let state = await mockGetAppState();
    expect(installOf(state, SOM)).toMatchObject({
      status: "legacy_installed",
      check: null,
    });
    expect(installOf(state, SOM).messageEl).toMatch(GREEK_RE);

    resetMock("both-detected");
    state = await mockGetAppState();
    expect(game(state, SOM).install.status).toBe("ok");
    expect(game(state, SOW).install).toEqual({
      detections: [{ path: MOCK_SOW_PATH, source: "steam", valid: true, problems: [] }],
      manualPath: null,
      active: { path: MOCK_SOW_PATH, source: "steam", valid: true, problems: [] },
      status: "ok",
    });

    resetMock("invalid-manual");
    state = await mockGetAppState();
    const somInstall = game(state, SOM).install;
    expect(somInstall.manualPath).toBe(MOCK_INVALID_PATH);
    expect(somInstall.status).toBe("invalid");
    expect(somInstall.active).toMatchObject({
      path: MOCK_INVALID_PATH,
      source: "manual",
      valid: false,
    });
    expect(somInstall.active?.problems.length).toBeGreaterThan(0);

    resetMock("install-error");
    state = await mockGetAppState();
    expect(installOf(state, SOM).status).toBe("not_installed");
  });

  it("handles offline and stale catalogs and recovers on refresh", async () => {
    resetMock("offline");
    let state = await mockGetAppState();
    expect(state.catalog.source).toBe("none");
    expect(state.catalog.fetchedAt).toBeNull();
    expect(state.catalog.error).toMatchObject({
      code: "CATALOG_FETCH_FAILED",
      message: el.errors.CATALOG_FETCH_FAILED.message,
      retryable: true,
    });
    expect(state.games).toEqual([]);

    state = await mockRefreshCatalog();
    expect(state.catalog).toMatchObject({ source: "remote", stale: false, error: null });
    expect(state.games).toHaveLength(2);

    resetMock("stale");
    state = await mockGetAppState();
    expect(state.catalog.source).toBe("cache");
    expect(state.catalog.stale).toBe(true);
    expect(state.catalog.fetchedAt).toBe("2026-12-20T09:00:00Z");
    expect(state.catalog.error?.code).toBe("CATALOG_FETCH_FAILED");
    expect(state.games).toHaveLength(2);

    state = await mockRefreshCatalog();
    expect(state.catalog).toMatchObject({
      source: "remote",
      fetchedAt: "2026-12-29T12:00:00Z",
      stale: false,
      error: null,
    });

    // A failed startup refresh keeps the offline state; explicit retry recovers.
    resetMock("offline");
    state = await mockGetAppState({ refreshCatalog: true });
    expect(state.catalog.source).toBe("none");
    expect(state.catalog.error?.code).toBe("CATALOG_FETCH_FAILED");
    state = await mockRefreshCatalog();
    expect(state.catalog.source).toBe("remote");
    expect(state.games).toHaveLength(2);
  });

  it("selects scenarios from ?mock= then localStorage", async () => {
    window.history.replaceState(null, "", "/?mock=installed");
    localStorage.setItem("ellinify.mockScenario", "offline");
    resetMock();
    expect(getMockScenario()).toBe("installed");
    expect(installOf(await mockGetAppState(), SOM).status).toBe("installed");

    window.history.replaceState(null, "", "/");
    resetMock();
    expect(getMockScenario()).toBe("offline");
    expect((await mockGetAppState()).games).toEqual([]);

    localStorage.clear();
    setMockScenario("legacy");
    expect(getMockScenario()).toBe("legacy");
    expect(installOf(await mockGetAppState(), SOM).status).toBe("legacy_installed");
  });
});

describe("mock manual folders and known paths", () => {
  it("validates and applies manual overrides, then clears them", async () => {
    const set = await mockSetManualGameDir(SOW, `  ${MOCK_SOW_PATH}  `);
    const sow = game(set, SOW);
    expect(sow.install.manualPath).toBe(MOCK_SOW_PATH);
    expect(sow.install.status).toBe("ok");
    expect(sow.install.active).toEqual({
      path: MOCK_SOW_PATH,
      source: "manual",
      valid: true,
      problems: [],
    });
    expect(sow.install.detections).toEqual([]);

    const cleared = await mockClearManualGameDir(SOW);
    expect(game(cleared, SOW).install).toEqual({
      detections: [],
      manualPath: null,
      active: null,
      status: "not_found",
    });
  });

  it("keeps auto-detection when a manual override is cleared", async () => {
    await mockSetManualGameDir(SOM, "/other/Mordor");
    const cleared = await mockClearManualGameDir(SOM);
    const som = game(cleared, SOM);
    expect(som.install.manualPath).toBeNull();
    expect(som.install.active?.path).toBe(MOCK_SOM_PATH);
    expect(som.install.active?.source).toBe("steam");
    expect(som.install.status).toBe("ok");
  });

  it("rejects invalid paths and unknown games with Greek ApiErrors", async () => {
    await expect(mockSetManualGameDir(SOW, MOCK_SOM_PATH)).rejects.toMatchObject({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
      retryable: false,
    });
    await expect(mockSetManualGameDir(SOM, "/tmp/not-a-game")).rejects.toMatchObject({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
    });
    await expect(mockSetManualGameDir(SOM, "   ")).rejects.toMatchObject({
      code: "GAME_DIR_INVALID",
    });
    await expect(mockSetManualGameDir("unknown-game", MOCK_SOM_PATH)).rejects.toMatchObject({
      code: "GAME_UNKNOWN",
      message: el.errors.GAME_UNKNOWN.message,
    });
    await expect(mockClearManualGameDir("unknown-game")).rejects.toMatchObject({
      code: "GAME_UNKNOWN",
    });

    const state = await mockGetAppState();
    expect(game(state, SOW).install.manualPath).toBeNull();
    expect(game(state, SOM).install.manualPath).toBeNull();
  });

  it("resolves mock picked folders and lets tests configure them", async () => {
    await expect(mockPickFolder()).resolves.toBe(MOCK_SOM_PATH);
    setMockPickedFolder(MOCK_SOW_PATH);
    await expect(mockPickFolder()).resolves.toBe(MOCK_SOW_PATH);
    setMockPickedFolder(null);
    await expect(mockPickFolder()).resolves.toBeNull();
    setMockPickedFolder(MOCK_INVALID_PATH);
    await expect(mockPickFolder()).resolves.toBe(MOCK_INVALID_PATH);

    resetMock("invalid-manual");
    await expect(mockPickFolder()).resolves.toBe(MOCK_INVALID_PATH);
  });

  it("records open_known_path targets and refuses missing folders", async () => {
    await mockOpenKnownPath("configDir");
    await mockOpenKnownPath("logsDir");
    await mockOpenKnownPath("cacheDir");
    await mockOpenKnownPath("gameDir", SOM);
    expect(getMockOpenedPaths()).toEqual([
      { kind: "configDir", path: "/home/user/.config/ellinify", gameId: null },
      { kind: "logsDir", path: "/home/user/.local/state/ellinify/logs", gameId: null },
      { kind: "cacheDir", path: "/home/user/.cache/ellinify", gameId: null },
      { kind: "gameDir", path: MOCK_SOM_PATH, gameId: SOM },
    ]);

    await expect(mockOpenKnownPath("backupDir", SOM)).rejects.toMatchObject({
      code: "OPEN_PATH_FAILED",
      message: el.errors.OPEN_PATH_FAILED.message,
    });
    await expect(mockOpenKnownPath("gameDir", "unknown-game")).rejects.toMatchObject({
      code: "GAME_UNKNOWN",
    });
    await expect(mockOpenKnownPath("gameDir")).rejects.toMatchObject({ code: "GAME_UNKNOWN" });
    await expect(mockOpenKnownPath("gameDir", SOW)).rejects.toMatchObject({
      code: "OPEN_PATH_FAILED",
    });

    resetMock("installed");
    await mockOpenKnownPath("backupDir", SOM);
    expect(getMockOpenedPaths()).toEqual([
      { kind: "backupDir", path: `${MOCK_SOM_PATH}/_ellinify_backup`, gameId: SOM },
    ]);

    resetMock("legacy");
    await mockOpenKnownPath("backupDir", SOM);
    expect(getMockOpenedPaths()).toEqual([
      { kind: "backupDir", path: `${MOCK_SOM_PATH}/_greek_mod_backup`, gameId: SOM },
    ]);
  });
});

describe("mock install, restore and check flows", () => {
  it("emits ordered progress phases and lands in installed state", async () => {
    const eventsA: InstallProgressEvent[] = [];
    const eventsB: InstallProgressEvent[] = [];
    const stopA = await mockOnInstallProgress((event) => eventsA.push(event));
    const stopB = await mockOnInstallProgress((event) => eventsB.push(event));
    stopA();

    const result = await mockInstallMod(SOM);
    stopB();

    expect(eventsA).toEqual([]);
    expect(eventsB.length).toBeGreaterThan(0);
    const phases = eventsB.map((event) => event.phase);
    expect(phases[0]).toBe("preparing");
    expect(phases[phases.length - 1]).toBe("done");
    const uniquePhases = phases.filter(
      (phase, index) => index === 0 || phase !== phases[index - 1],
    );
    expect(uniquePhases).toEqual([
      "preparing",
      "downloading",
      "verifying",
      "extracting",
      "installing",
      "finalizing",
      "done",
    ]);

    let previousPercent = -1;
    for (const event of eventsB) {
      expect(event.gameId).toBe(SOM);
      expect(event.messageEl).toMatch(GREEK_RE);
      expect(event.percent).toBeGreaterThanOrEqual(previousPercent);
      expect(event.percent).toBeGreaterThanOrEqual(0);
      expect(event.percent).toBeLessThanOrEqual(100);
      previousPercent = event.percent;
    }

    const firstDownload = eventsB.find((event) => event.phase === "downloading");
    expect(firstDownload?.downloadedBytes).not.toBeNull();
    expect(firstDownload?.totalBytes).toBe(4_190_229);
    expect(eventsB[eventsB.length - 1]).toMatchObject({
      phase: "done",
      percent: 100,
      downloadedBytes: 4_190_229,
      totalBytes: 4_190_229,
      messageEl: "Ολοκληρώθηκε.",
    });

    expect(result.gameId).toBe(SOM);
    expect(result.modId).toBe("greek-el");
    expect(result.version).toBe("0.2.0");
    expect(result.installedPath).toBe(MOCK_SOM_PATH);
    expect(result.check.ok).toBe(true);
    expect(result.check.items).toHaveLength(9);
    expect(result.check.items.every((item) => item.status === "ok")).toBe(true);

    const installed = installOf(result.state, SOM);
    expect(installed).toMatchObject({
      status: "installed",
      installedModId: "greek-el",
      installedVersion: "0.2.0",
      installedAt: "2026-12-29T12:10:00Z",
      mode: "overlay",
      installedStyle: "full",
      messageEl: null,
    });
    expect(installed.check?.ok).toBe(true);
    expect(installOf(await mockGetAppState(), SOM).status).toBe("installed");
  });

  it("supports choosing and preserving styles and rejects unknown styles", async () => {
    const subtitles = await mockInstallMod(SOM, undefined, "subtitles");
    expect(installOf(subtitles.state, SOM)).toMatchObject({
      status: "installed",
      installedStyle: "subtitles",
    });

    // Omitting the style preserves the installed one (e.g. repair/update).
    const repaired = await mockInstallMod(SOM);
    expect(installOf(repaired.state, SOM).installedStyle).toBe("subtitles");

    const switched = await mockInstallMod(SOM, undefined, "full");
    expect(installOf(switched.state, SOM).installedStyle).toBe("full");

    await expect(mockInstallMod(SOM, undefined, "bogus")).rejects.toMatchObject({
      code: "MOD_STYLE_UNKNOWN",
      message: el.errors.MOD_STYLE_UNKNOWN.message,
    });
  });

  it("supports archive mode on Shadow of Mordor only", async () => {
    await mockSetManualGameDir(SOW, MOCK_SOW_PATH);
    await expect(mockInstallMod(SOW, "archive")).rejects.toMatchObject({
      code: "ARCHIVE_MODE_UNAVAILABLE",
      message: el.errors.ARCHIVE_MODE_UNAVAILABLE.message,
    });

    const result = await mockInstallMod(SOM, "archive");
    expect(installOf(result.state, SOM)).toMatchObject({
      status: "installed",
      mode: "archive",
    });
  });

  it("refuses installs in blocking scenarios", async () => {
    resetMock("legacy");
    await expect(mockInstallMod(SOM)).rejects.toMatchObject({
      code: "LEGACY_INSTALL_PRESENT",
      message: el.errors.LEGACY_INSTALL_PRESENT.message,
    });
    resetMock("backup-damaged");
    await expect(mockInstallMod(SOM)).rejects.toMatchObject({
      code: "BACKUP_DAMAGED",
      message: el.errors.BACKUP_DAMAGED.message,
    });
    resetMock("foreign-overlay");
    await expect(mockInstallMod(SOM)).rejects.toMatchObject({
      code: "OVERLAY_FOREIGN_FILES",
      message: el.errors.OVERLAY_FOREIGN_FILES.message,
    });
    resetMock("default");
    await expect(mockInstallMod(SOW)).rejects.toMatchObject({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
    });
    await expect(mockInstallMod("unknown-game")).rejects.toMatchObject({
      code: "GAME_UNKNOWN",
      message: el.errors.GAME_UNKNOWN.message,
    });
  });

  it("emits a failed progress event and rejects in install-error scenario", async () => {
    resetMock("install-error");
    const events: InstallProgressEvent[] = [];
    const stop = await mockOnInstallProgress((event) => events.push(event));

    await expect(mockInstallMod(SOM)).rejects.toMatchObject({
      code: "INSTALL_FAILED",
      message: el.errors.INSTALL_FAILED.message,
      retryable: true,
    });
    stop();

    expect(events.map((event) => event.phase)).toEqual(["preparing", "downloading", "failed"]);
    expect(events[events.length - 1]).toMatchObject({
      phase: "failed",
      messageEl: "Η εγκατάσταση σταμάτησε.",
    });
    expect(events[events.length - 1]?.percent).toBeGreaterThan(0);
    expect(installOf(await mockGetAppState(), SOM).status).toBe("not_installed");
  });

  it("restores app installs, legacy installs and reports nothing to restore", async () => {
    resetMock("installed");
    const restored = await mockRestoreMod(SOM);
    expect(restored).toMatchObject({
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
    });
    expect(restored.messageEl).toMatch(GREEK_RE);
    expect(installOf(restored.state, SOM).status).toBe("not_installed");

    const again = await mockRestoreMod(SOM);
    expect(again).toMatchObject({ kind: "none", outcome: "nothing_to_restore", keptBackup: false });
    expect(again.messageEl).toMatch(GREEK_RE);

    resetMock("legacy");
    const legacy = await mockRestoreMod(SOM);
    expect(legacy).toMatchObject({
      gameId: SOM,
      kind: "legacy",
      outcome: "restored",
      keptBackup: false,
    });
    expect(installOf(legacy.state, SOM).status).toBe("not_installed");

    resetMock("foreign-overlay");
    const foreign = await mockRestoreMod(SOM);
    expect(foreign).toMatchObject({ kind: "none", outcome: "nothing_to_restore" });

    await expect(mockRestoreMod("unknown-game")).rejects.toMatchObject({ code: "GAME_UNKNOWN" });
  });

  it("refuses restore when the backup is damaged", async () => {
    resetMock("backup-damaged");
    await expect(mockRestoreMod(SOM)).rejects.toMatchObject({
      code: "BACKUP_DAMAGED",
      message: el.errors.BACKUP_DAMAGED.message,
    });
    expect(installOf(await mockGetAppState(), SOM).status).toBe("backup_damaged");
  });

  it("checks installed state and rejects checks when nothing is installed", async () => {
    await expect(mockCheckMod(SOM)).rejects.toMatchObject({
      code: "NOT_INSTALLED",
      message: el.errors.NOT_INSTALLED.message,
    });

    resetMock("installed");
    const checked = await mockCheckMod(SOM);
    expect(installOf(checked, SOM)).toMatchObject({
      status: "installed",
    });
    expect(installOf(checked, SOM).check?.ok).toBe(true);
    expect(installOf(checked, SOM).check?.items).toHaveLength(9);

    resetMock("needs-repair");
    const repair = await mockCheckMod(SOM);
    expect(installOf(repair, SOM).status).toBe("needs_repair");
    expect(installOf(repair, SOM).check?.ok).toBe(false);

    await expect(mockCheckMod("unknown-game")).rejects.toMatchObject({ code: "GAME_UNKNOWN" });
  });

  it("refresh_detection returns the current state snapshot", async () => {
    const before = await mockGetAppState();
    await mockSetManualGameDir(SOW, MOCK_SOW_PATH);
    const refreshed = await mockRefreshDetection();
    expect(game(refreshed, SOW).install.manualPath).toBe(MOCK_SOW_PATH);
    expect(game(refreshed, SOM).install.manualPath).toBe(before.games[0]?.install.manualPath);
  });

  it("resetMock clears pending timers, listeners and in-flight installs", async () => {
    const events: InstallProgressEvent[] = [];
    await mockOnInstallProgress((event) => events.push(event));
    void mockInstallMod(SOM).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 55));
    const countBefore = events.length;
    expect(countBefore).toBeGreaterThan(0);
    expect(countBefore).toBeLessThan(12);

    resetMock("default");
    await new Promise((resolve) => setTimeout(resolve, 280));
    expect(events.length).toBe(countBefore);
    expect(installOf(await mockGetAppState(), SOM).status).toBe("not_installed");
  });
});
