import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import { mockGetAppState, resetMock } from "@/lib/api.mock";
import type { AppStateView, RestoreResultView } from "@/lib/contracts";
import { createApiError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { AppStateProvider } from "@/state";
import { ManageSection } from "./ManageSection";
import { manageCopy } from "./copy";

const SOM = "shadow-of-mordor-goty";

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

function renderManage() {
  return render(
    <AppStateProvider>
      <ManageSection gameId={SOM} />
    </AppStateProvider>,
  );
}

function setCheck(state: AppStateView, check: AppStateView["games"][number]["mods"][number]["installState"]["check"]) {
  const next = clone(state);
  const som = next.games.find((game) => game.id === SOM);
  if (!som?.mods[0]) throw new Error("missing SOM fixture");
  som.mods[0].installState.check = check;
  return next;
}

function setNotInstalled(state: AppStateView): AppStateView {
  const next = clone(state);
  const som = next.games.find((game) => game.id === SOM);
  if (!som?.mods[0]) throw new Error("missing SOM fixture");
  som.mods[0].installState = {
    status: "not_installed",
    installedModId: null,
    installedVersion: null,
    installedAt: null,
    mode: null,
    installedStyle: null,
    check: null,
    messageEl: null,
  };
  return next;
}

async function loadInstalledState(): Promise<AppStateView> {
  resetMock("installed");
  return mockGetAppState();
}

beforeEach(() => {
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
});

describe("ManageSection installed state and check report", () => {
  it("renders installed details and check items with status icons", async () => {
    const installed = await loadInstalledState();
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(installed) }));
    renderManage();

    expect(
      await screen.findByRole("heading", { level: 2, name: manageCopy.heading }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(el.status.install.installed)).not.toHaveLength(0);
    expect(screen.getByText("0.3.0")).toBeInTheDocument();
    expect(screen.getByText(el.status.mode.overlay)).toBeInTheDocument();
    expect(screen.getByText(manageCopy.styleLabel)).toBeInTheDocument();
    expect(screen.getAllByText("Πλήρη ελληνικά").length).toBeGreaterThan(0);
    expect(screen.getByText(manageCopy.installedAtLabel)).toBeInTheDocument();
    expect(screen.getByText(formatDateTime("2026-12-29T12:10:00Z"))).toBeInTheDocument();

    const region = screen.getByRole("region", { name: el.a11y.checkReport });
    expect(
      within(region).getByRole("heading", { level: 3, name: manageCopy.checkHeading }),
    ).toBeInTheDocument();
    expect(within(region).getByText(manageCopy.checkAllOk)).toBeInTheDocument();
    expect(within(region).getAllByRole("img", { name: el.a11y.statusOk })).toHaveLength(9);
    expect(within(region).getByText("Αρχείο καταγραφής")).toBeInTheDocument();
    expect(within(region).getByText("Το αρχείο καταγραφής είναι έγκυρο.")).toBeInTheDocument();
    expect(within(region).getByText("Γραμμή ..\\el_overlay")).toBeInTheDocument();
    expect(within(region).getByText("Στυλ μετάφρασης")).toBeInTheDocument();
    expect(within(region).queryByRole("img", { name: el.a11y.statusFail })).toBeNull();
  });

  it("shows the installed subtitles style name", async () => {
    resetMock("installed-subtitles");
    const subtitles = await mockGetAppState();
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(subtitles) }));
    renderManage();

    expect(await screen.findByRole("heading", { level: 2, name: manageCopy.heading })).toBeInTheDocument();
    expect(screen.getByText(manageCopy.styleLabel)).toBeInTheDocument();
    expect(screen.getAllByText("Μόνο υπότιτλοι & διάλογοι").length).toBeGreaterThan(0);
  });

  it("shows the check hint when there is no check data", async () => {
    const installed = await loadInstalledState();
    const withoutCheck = setCheck(installed, null);
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(withoutCheck) }));
    renderManage();

    expect(await screen.findByText(manageCopy.checkHint)).toBeInTheDocument();
    expect(screen.queryByText(manageCopy.checkAllOk)).toBeNull();
  });

  it("renders warn and fail summaries for problem reports", async () => {
    resetMock("needs-repair");
    const state = await mockGetAppState();
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(state) }));
    renderManage();

    expect(await screen.findByText(manageCopy.checkFail)).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: el.a11y.statusFail })).toHaveLength(2);
    expect(
      screen.getByText("Η γραμμή ..\\el_overlay λείπει ή υπάρχει πάνω από μία φορά."),
    ).toBeInTheDocument();
  });
});

describe("ManageSection check action", () => {
  it("runs check, disables controls while pending and shows the updated report", async () => {
    const installed = await loadInstalledState();
    const withoutCheck = setCheck(installed, null);
    let resolveCheck!: (value: AppStateView) => void;
    const checkMod = vi.fn(
      (gameId: string) =>
        new Promise<AppStateView>((resolve) => {
          expect(gameId).toBe(SOM);
          resolveCheck = resolve;
        }),
    );
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(withoutCheck),
        checkMod,
      }),
    );
    const user = userEvent.setup();
    renderManage();

    expect(await screen.findByText(manageCopy.checkHint)).toBeInTheDocument();
    const checkButton = screen.getByRole("button", { name: el.common.check });
    const restoreButton = screen.getByRole("button", { name: el.common.restore });
    await user.click(checkButton);

    expect(checkMod).toHaveBeenCalledWith(SOM);
    const busyButton = screen.getByRole("button", { name: manageCopy.checkBusy });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(restoreButton).toBeDisabled();

    await act(async () => {
      resolveCheck(clone(installed));
    });

    expect(await screen.findByText(manageCopy.checkAllOk)).toBeInTheDocument();
    expect(screen.getByText("Αρχείο καταγραφής")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.check })).toBeEnabled();
    expect(screen.getByRole("button", { name: el.common.restore })).toBeEnabled();
  });

  it("shows a Greek error alert when check fails", async () => {
    const installed = await loadInstalledState();
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        checkMod: async () => {
          throw createApiError("IO_ERROR", { detail: "δοκιμή: δεν διαβάστηκε αρχείο" });
        },
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.check }));

    expect(await screen.findByText(el.errors.IO_ERROR.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.IO_ERROR.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.IO_ERROR.hint)).toBeInTheDocument();
    expect(screen.getByText("δοκιμή: δεν διαβάστηκε αρχείο")).toBeInTheDocument();
  });
});

describe("ManageSection restore flow", () => {
  it("opens the confirm dialog, cancels without restoring, then confirms and shows restored result", async () => {
    const installed = await loadInstalledState();
    const afterRestore = setNotInstalled(installed);
    const restored: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Η επαναφορά ολοκληρώθηκε.",
      state: afterRestore,
    };
    const restoreMod = vi.fn(async () => restored);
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
    expect(within(dialog).getByText(manageCopy.restoreDialogBody1)).toBeInTheDocument();
    expect(within(dialog).getByText(manageCopy.restoreDialogBody2)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: el.common.cancel }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(restoreMod).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: el.common.restore }));
    dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(restoreMod).toHaveBeenCalledWith(SOM));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(manageCopy.restoredTitle)).toBeInTheDocument();
    expect(screen.getByText(manageCopy.restoredBody)).toBeInTheDocument();
  });

  it("locks the dialog while restoring (spinner, disabled controls, no Escape close)", async () => {
    const installed = await loadInstalledState();
    const afterRestore = setNotInstalled(installed);
    let resolveRestore!: (value: RestoreResultView) => void;
    const restoreMod = vi.fn(
      () =>
        new Promise<RestoreResultView>((resolve) => {
          resolveRestore = resolve;
        }),
    );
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
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(screen.getByText(manageCopy.restoreBusy)).toBeInTheDocument());
    expect(screen.queryByText(manageCopy.restoreArchiveNote)).toBeNull();
    const dialogWhileBusy = screen.getByRole("dialog", {
      name: manageCopy.restoreDialogTitle,
    });
    expect(within(dialogWhileBusy).queryByRole("button", { name: el.a11y.closeDialog })).toBeNull();
    expect(within(dialogWhileBusy).getByRole("button", { name: el.common.cancel })).toBeDisabled();
    const confirm = within(dialogWhileBusy).getByRole("button", { name: el.common.restore });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAttribute("aria-busy", "true");
    expect(document.querySelector(".ui-spinner")).not.toBeNull();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle })).toBeInTheDocument();

    await act(async () => {
      resolveRestore({
        gameId: SOM,
        kind: "app",
        outcome: "restored",
        keptBackup: false,
        keptFiles: [],
        messageEl: "Η επαναφορά ολοκληρώθηκε.",
        state: afterRestore,
      });
    });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(manageCopy.restoredTitle)).toBeInTheDocument();
  });

  it("explains the longer archive-mode restore while it is running", async () => {
    resetMock("update-archive");
    const archiveState = await mockGetAppState();
    let resolveRestore!: (value: RestoreResultView) => void;
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => archiveState,
        restoreMod: () =>
          new Promise<RestoreResultView>((resolve) => {
            resolveRestore = resolve;
          }),
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    expect(await screen.findByText(manageCopy.restoreBusy)).toBeInTheDocument();
    expect(screen.getByText(manageCopy.restoreArchiveNote)).toBeInTheDocument();

    resolveRestore({
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Η επαναφορά ολοκληρώθηκε.",
      state: setNotInstalled(archiveState),
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows a partial restore warning with kept backup location even after status changes", async () => {
    const installed = await loadInstalledState();
    const afterPartial = setNotInstalled(installed);
    const partial: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "partial",
      keptBackup: true,
      keptFiles: [],
      messageEl: "Έγινε μερική επαναφορά.",
      state: afterPartial,
    };
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        restoreMod: async () => partial,
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(manageCopy.partialTitle);
    expect(alert).toHaveTextContent(manageCopy.partialBody);
    expect(alert).toHaveTextContent("_ellinify_backup");
    expect(alert).toHaveTextContent(manageCopy.partialNote);
    expect(alert).toHaveTextContent("/games/ShadowOfMordor/_ellinify_backup");
    expect(alert).toHaveClass("ui-alert--warn");
  });

  it("warns and names kept modified files when restored with keptFiles", async () => {
    const installed = await loadInstalledState();
    const afterRestore = setNotInstalled(installed);
    const kept = "el_overlay/globalbundles/globalresources_en.embb";
    const restored: RestoreResultView = {
      gameId: SOM,
      kind: "app",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [kept],
      messageEl: "Η επαναφορά ολοκληρώθηκε, αλλά κρατήθηκαν αρχεία που είχαν αλλάξει.",
      state: afterRestore,
    };
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        restoreMod: async () => restored,
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveClass("ui-alert--warn");
    expect(alert).toHaveTextContent(manageCopy.restoredKeptTitle);
    expect(alert).toHaveTextContent(kept);
    expect(alert).toHaveTextContent(manageCopy.keptFilesNote);
    expect(screen.queryByText(manageCopy.restoredTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(manageCopy.restoredBody)).not.toBeInTheDocument();
  });

  it("shows an info alert when there is nothing to restore", async () => {
    const installed = await loadInstalledState();
    const nothing: RestoreResultView = {
      gameId: SOM,
      kind: "none",
      outcome: "nothing_to_restore",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Δεν υπάρχει κάτι να επανέλθει.",
      state: clone(installed),
    };
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        restoreMod: async () => nothing,
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    expect(await screen.findByText(manageCopy.nothingTitle)).toBeInTheDocument();
    expect(screen.getByText(manageCopy.nothingBody)).toBeInTheDocument();
  });

  it("shows a Greek error alert when restore fails and closes the dialog", async () => {
    const installed = await loadInstalledState();
    setApiAdapter(
      createStubAdapter({
        getAppState: async () => clone(installed),
        restoreMod: async () => {
          throw createApiError("BACKUP_DAMAGED", {
            detail: "δοκιμή: το αντίγραφο ασφαλείας δεν περνά τον έλεγχο",
          });
        },
      }),
    );
    const user = userEvent.setup();
    renderManage();

    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    await user.click(screen.getByRole("button", { name: el.common.restore }));
    const dialog = screen.getByRole("dialog", { name: manageCopy.restoreDialogTitle });
    await user.click(within(dialog).getByRole("button", { name: el.common.restore }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText(el.errors.BACKUP_DAMAGED.title)).toBeInTheDocument();
    expect(screen.getByText(el.errors.BACKUP_DAMAGED.message)).toBeInTheDocument();
    expect(screen.getByText(el.errors.BACKUP_DAMAGED.hint)).toBeInTheDocument();
    expect(screen.getByText(el.common.technicalDetails)).toBeInTheDocument();
    expect(
      screen.getByText("δοκιμή: το αντίγραφο ασφαλείας δεν περνά τον έλεγχο"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.check })).toBeEnabled();
    expect(screen.getByRole("button", { name: el.common.restore })).toBeEnabled();
  });

  it("returns nothing for a game without an app-managed install", async () => {
    resetMock("default");
    const state = await mockGetAppState();
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(state) }));
    renderManage();

    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 2, name: manageCopy.heading })).toBeNull(),
    );
  });
});
