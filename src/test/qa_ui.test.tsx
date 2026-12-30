import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MOCK_SCENARIOS,
  MOCK_SOM_PATH,
  resetMock,
  setMockPickedFolder,
  mockCheckMod,
  mockGetAppState,
  mockInstallMod,
  mockRestoreMod,
  mockSetManualGameDir,
} from "@/lib/api.mock";
import { resetApiAdapter, setApiAdapter } from "@/lib/api";
import type {
  AppStateView,
  InstallProgressEvent,
  InstallResultView,
  RestoreResultView,
} from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { SOM_ID, mockAdapterWith, renderApp } from "./integration/helpers";

const XSS_IMG = '<img src=x onerror="window.__xss=1">';
const XSS_SCRIPT = "<script>window.__xss=2</script>";

function expectKeys(value: unknown, names: string[], label: string) {
  expect(Object.keys(value as Record<string, unknown>).sort(), label).toEqual(
    [...names].sort(),
  );
}

function assertStateShape(state: AppStateView) {
  expectKeys(state, ["app", "catalog", "games"], "AppStateView");
  expectKeys(state.app, ["name", "version", "subtitleEl", "catalogUrl", "platform"], "AppInfo");
  expectKeys(state.catalog, ["source", "fetchedAt", "stale", "error"], "CatalogStatus");
  expect(["remote", "cache", "none"]).toContain(state.catalog.source);
  if (state.catalog.error) {
    expectKeys(
      state.catalog.error,
      ["code", "message", "detail", "retryable"],
      "ApiError",
    );
  }
  for (const game of state.games) {
    expectKeys(
      game,
      ["id", "title", "titleEl", "summaryEl", "platforms", "stores", "install", "mods"],
      "GameView",
    );
    expectKeys(
      game.install,
      ["detections", "manualPath", "active", "status"],
      "GameInstallView",
    );
    expect(["not_found", "invalid", "ok"]).toContain(game.install.status);
    if (game.install.active) {
      expectKeys(
        game.install.active,
        ["path", "source", "valid", "problems"],
        "DetectedCandidate",
      );
    }
    for (const mod of game.mods) {
      expectKeys(
        mod,
        [
          "id",
          "nameEl",
          "version",
          "sizeBytes",
          "releasedAt",
          "summaryEl",
          "notesEl",
          "changelogEl",
          "supportsArchiveMode",
          "styles",
          "installState",
        ],
        "ModView",
      );
      for (const style of mod.styles) {
        expectKeys(style, ["id", "nameEl", "descriptionEl"], "ModStyleView");
      }
      expectKeys(
        mod.installState,
        [
          "status",
          "installedModId",
          "installedVersion",
          "installedAt",
          "mode",
          "installedStyle",
          "check",
          "messageEl",
        ],
        "InstallStateView",
      );
      if (mod.installState.check) {
        expectKeys(mod.installState.check, ["ok", "items"], "CheckReportView");
        for (const item of mod.installState.check.items) {
          expectKeys(item, ["id", "labelEl", "status", "detailEl"], "CheckItemView");
        }
      }
    }
  }
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
  setMockPickedFolder(MOCK_SOM_PATH);
  delete (window as unknown as { __xss?: unknown }).__xss;
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("QA: catalog text is escaped (XSS vectors)", () => {
  it("renders hostile catalog/mod strings as literal text in library and game pages", async () => {
    resetMock("installed");
    const state = JSON.parse(JSON.stringify(await mockGetAppState())) as AppStateView;
    const game = state.games[0]!;
    game.title = `${game.title} ${XSS_IMG}`;
    game.titleEl = `${game.titleEl} ${XSS_SCRIPT}`;
    game.summaryEl = `${game.summaryEl} ${XSS_IMG}`;
    const mod = game.mods[0]!;
    mod.nameEl = `${mod.nameEl} ${XSS_IMG}`;
    mod.summaryEl = `${mod.summaryEl} ${XSS_SCRIPT}`;
    mod.notesEl = [`${XSS_IMG} note`, ...mod.notesEl];
    mod.changelogEl = [
      {
        ...mod.changelogEl[0]!,
        itemsEl: [`${XSS_SCRIPT} changelog`, ...mod.changelogEl[0]!.itemsEl],
      },
    ];
    if (mod.installState.check) {
      mod.installState.check.items[0]!.detailEl = `${XSS_IMG} detail`;
    }
    mod.installState.messageEl = `${mod.installState.messageEl ?? ""} ${XSS_SCRIPT}`;

    setApiAdapter(mockAdapterWith({ getAppState: async () => state }));
    const { unmount } = renderApp();

    const card = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    expect(card.textContent).toContain(XSS_SCRIPT);
    // Decorative bundled game covers (.library-tile__art) are static app assets, not catalog input.
    expect(
      document.querySelectorAll(
        "main img:not(.library-tile__art):not(.game-hero__art), main script, main iframe, main object, main embed",
      ),
    ).toHaveLength(0);
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined();
    unmount();

    // Game page renders the hostile summary and mod strings too.
    renderApp({ name: "game", gameId: SOM_ID });
    await waitFor(() => {
      expect(document.body.textContent).toContain(`${XSS_SCRIPT} changelog`);
    });
    expect(document.body.textContent).toContain(`${XSS_IMG} note`);
    expect(document.body.textContent).toContain(`${XSS_IMG} detail`);
    expect(document.body.textContent).toContain(XSS_SCRIPT);
    expect(document.body.textContent).toContain(XSS_IMG);
    // Decorative bundled game artwork (.game-hero__art) is a static app asset, not catalog input.
    expect(
      document.querySelectorAll(
        "main img:not(.library-tile__art):not(.game-hero__art), main script, main iframe, main object, main embed",
      ),
    ).toHaveLength(0);
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined();
  });

  it("renders hostile API error messages as text in the error state", async () => {
    setApiAdapter(
      mockAdapterWith({
        getAppState: async () => {
          throw createApiError("CATALOG_FETCH_FAILED", {
            detail: `${XSS_IMG} detail`,
            message: `${XSS_SCRIPT} μήνυμα`,
          });
        },
      }),
    );
    renderApp();
    await screen.findByRole("alert");
    expect(document.body.textContent).toContain(XSS_SCRIPT);
    expect(document.querySelectorAll("main img, main script")).toHaveLength(0);
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined();
  });
});

describe("QA: mock adapter matches DTO contract shapes", () => {
  it("matches contract field names and enums for every mock scenario", async () => {
    for (const scenario of MOCK_SCENARIOS) {
      resetMock(scenario);
      const state = await mockGetAppState();
      if (scenario === "offline") {
        expect(state.catalog.source, scenario).toBe("none");
        expect(state.catalog.error?.code, scenario).toBe("CATALOG_FETCH_FAILED");
      }
      assertStateShape(state);
    }
  });

  it("install/check/restore mock results match DTO field names", async () => {
    resetMock("default");
    const state = await mockSetManualGameDir(SOM_ID, MOCK_SOM_PATH);
    assertStateShape(state);

    const events: InstallProgressEvent[] = [];
    const stop = await (
      await import("@/lib/api.mock")
    ).mockOnInstallProgress((event) => events.push(event));
    const result: InstallResultView = await mockInstallMod(SOM_ID);
    stop();
    expectKeys(
      result,
      ["gameId", "modId", "version", "installedPath", "check", "state"],
      "InstallResultView",
    );
    assertStateShape(result.state);
    expect(events.length).toBeGreaterThan(0);
    let lastPercent = 0;
    for (const event of events) {
      expectKeys(
        event,
        ["gameId", "phase", "percent", "downloadedBytes", "totalBytes", "messageEl"],
        "InstallProgressEvent",
      );
      expect(event.percent).toBeGreaterThanOrEqual(lastPercent);
      lastPercent = event.percent;
    }
    expect(events.at(-1)?.phase).toBe("done");
    expect(events.at(-1)?.percent).toBe(100);

    const checked = await mockCheckMod(SOM_ID);
    assertStateShape(checked);

    resetMock("installed");
    const restored: RestoreResultView = await mockRestoreMod(SOM_ID);
    expectKeys(
      restored,
      ["gameId", "kind", "outcome", "keptBackup", "keptFiles", "messageEl", "state"],
      "RestoreResultView",
    );
    assertStateShape(restored.state);
  });
});

describe("QA: static wiring and injection source checks", () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

  it("main.tsx wires App inside AppStateProvider", () => {
    const main = read("src/main.tsx");
    expect(main).toContain("AppStateProvider");
    expect(main).toMatch(/<AppStateProvider>\s*<App\s*\/>\s*<\/AppStateProvider>/);
  });

  it("app and website sources avoid DOM HTML injection sinks", () => {
    for (const rel of [
      "src/App.tsx",
      "src/main.tsx",
      "src/state/AppStateProvider.tsx",
      "website/src/scripts/requests.ts",
    ]) {
      expect(read(rel), rel).not.toMatch(
        /dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|eval\(|new Function/,
      );
    }
  });
});
