import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/components/ui";
import { ConfirmDialog } from "@/features/game/ConfirmDialog";
import { InstallFlowDialog, type InstallFlowPhase } from "@/features/game/InstallFlowDialog";
import { gameCopy } from "@/features/game/copy";
import { el } from "@/i18n/el";
import { resetApiAdapter } from "@/lib/api";
import { mockGetAppState, resetMock } from "@/lib/api.mock";
import type { InstallProgressEvent, InstallResultView } from "@/lib/contracts";
import type { DescribedError } from "@/lib/errors";
import { formatBytes } from "@/lib/format";
import { SOM_ID, SOM_TITLE, renderApp } from "./helpers";

function makeError(overrides: Partial<DescribedError> = {}): DescribedError {
  return {
    code: "INSTALL_FAILED",
    title: el.errors.INSTALL_FAILED.title,
    message: el.errors.INSTALL_FAILED.message,
    hint: el.errors.INSTALL_FAILED.hint,
    detail: "mock: προσομοιωμένη αποτυχία εγκατάστασης.",
    retryable: true,
    known: true,
    ...overrides,
  };
}

const RUNNING_PHASE: InstallFlowPhase = {
  kind: "running",
  mode: "overlay",
  styleId: "full",
  styleName: "Πλήρη ελληνικά",
};

function progressEvent(overrides: Partial<InstallProgressEvent> = {}): InstallProgressEvent {
  return {
    gameId: SOM_ID,
    phase: "downloading",
    percent: 47.4,
    downloadedBytes: 4_200_000,
    totalBytes: 8_400_000,
    messageEl: "",
    ...overrides,
  };
}

function ConfirmHarness({
  busy = false,
  busyLabel,
  onConfirm,
  onCancel,
}: {
  busy?: boolean;
  busyLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Άνοιγμα επιβεβαίωσης
      </button>
      <ConfirmDialog
        open={open}
        title="Επαναφορά αρχικών αρχείων;"
        body="Θα αφαιρεθούν τα αρχεία της μετάφρασης."
        confirmLabel={el.common.restore}
        busy={busy}
        busyLabel={busyLabel}
        onConfirm={() => {
          onConfirm?.();
          setOpen(false);
        }}
        onCancel={() => {
          onCancel?.();
          setOpen(false);
        }}
      />
    </div>
  );
}

function BusyTransitionHarness() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setBusy(false);
          setOpen(true);
        }}
      >
        Άνοιγμα επιβεβαίωσης
      </button>
      <ConfirmDialog
        open={open}
        title="Επαναφορά αρχικών αρχείων;"
        body="Θα αφαιρεθούν τα αρχεία της μετάφρασης."
        confirmLabel={el.common.restore}
        busy={busy}
        busyLabel={gameCopy.legacy.busy}
        onConfirm={() => setBusy(true)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

function StackedDialogsHarness() {
  const [first, setFirst] = useState(false);
  const [second, setSecond] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setFirst(true)}>
        Άνοιγμα πρώτου
      </button>
      <Dialog
        open={first}
        onClose={() => setFirst(false)}
        title="Πρώτο παράθυρο"
        footer={
          <>
            <button type="button" onClick={() => setSecond(true)}>
              Άνοιγμα δεύτερου
            </button>
            <button type="button" onClick={() => setFirst(false)}>
              Κλείσιμο πρώτου
            </button>
          </>
        }
      >
        <p>Περιεχόμενο πρώτου.</p>
      </Dialog>
      <Dialog
        open={second}
        onClose={() => setSecond(false)}
        title="Δεύτερο παράθυρο"
        footer={
          <button type="button" onClick={() => setSecond(false)}>
            Κλείσιμο δεύτερου
          </button>
        }
      >
        <p>Περιεχόμενο δεύτερου.</p>
      </Dialog>
    </>
  );
}

function ErrorDialogHarness({
  canRestartAsAdmin = false,
  restartingAdmin = false,
  restartError = null,
  error = makeError(),
  onRestartAsAdmin,
}: {
  canRestartAsAdmin?: boolean;
  restartingAdmin?: boolean;
  restartError?: string | null;
  error?: DescribedError;
  onRestartAsAdmin?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const onRetry = vi.fn();
  const onChangeFolder = vi.fn();
  const onClose = vi.fn();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Έναρξη δοκιμής
      </button>
      {open && (
        <InstallFlowDialog
          phase={{ kind: "error", mode: "overlay", styleId: "full", styleName: "Πλήρη ελληνικά", error }}
          progress={null}
          canRestartAsAdmin={canRestartAsAdmin}
          restartingAdmin={restartingAdmin}
          restartError={restartError}
          onRestartAsAdmin={onRestartAsAdmin}
          onDone={vi.fn()}
          onRetry={() => {
            onRetry();
            setOpen(false);
          }}
          onChangeFolder={onChangeFolder}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  resetApiAdapter();
  resetMock("default");
  document.body.style.overflow = "";
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  document.body.style.overflow = "";
});

describe("ConfirmDialog accessibility and keyboard flow", () => {
  it("links its title and body, traps focus and restores focus after Escape", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<ConfirmHarness onCancel={onCancel} />);

    const trigger = screen.getByRole("button", { name: "Άνοιγμα επιβεβαίωσης" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    const title = within(dialog).getByRole("heading", { level: 2, name: "Επαναφορά αρχικών αρχείων;" });
    expect(dialog).toHaveAttribute("aria-labelledby", title.id);
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent(
      "Θα αφαιρεθούν τα αρχεία της μετάφρασης.",
    );

    const cancel = within(dialog).getByRole("button", { name: el.common.cancel });
    const confirm = within(dialog).getByRole("button", { name: el.common.restore });
    const close = within(dialog).getByRole("button", { name: el.a11y.closeDialog });
    expect(cancel).toHaveFocus();
    await user.tab();
    expect(confirm).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("closes on primary backdrop press only and keeps focus restoration intact", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<ConfirmHarness onCancel={onCancel} />);
    const trigger = screen.getByRole("button", { name: "Άνοιγμα επιβεβαίωσης" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });

    await user.click(within(dialog).getByText("Θα αφαιρεθούν τα αρχεία της μετάφρασης."));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const backdrop = document.querySelector(".ui-dialog-backdrop");
    expect(backdrop).not.toBeNull();
    fireEvent.mouseDown(backdrop as HTMLElement, { button: 2 });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();

    await user.click(backdrop as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("locks the dialog while busy: no dismiss, disabled actions, status announcement", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<ConfirmHarness busy busyLabel={gameCopy.legacy.busy} onCancel={onCancel} />);

    await user.click(screen.getByRole("button", { name: "Άνοιγμα επιβεβαίωσης" }));
    const dialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });
    expect(dialog).toHaveAttribute("aria-busy", "true");
    expect(dialog).toHaveFocus();
    expect(within(dialog).queryByRole("button", { name: el.a11y.closeDialog })).toBeNull();
    expect(within(dialog).getByRole("button", { name: el.common.cancel })).toBeDisabled();
    const confirm = within(dialog).getByRole("button", { name: gameCopy.legacy.busy });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAttribute("aria-busy", "true");
    const status = within(dialog).getByRole("status");
    expect(status).toHaveTextContent(gameCopy.legacy.busy);
    expect(status).toHaveAttribute("aria-live", "polite");

    await user.keyboard("{Escape}");
    const backdrop = document.querySelector(".ui-dialog-backdrop");
    await user.click(backdrop as HTMLElement);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("moves focus to the dialog panel when the focused confirm button becomes disabled", async () => {
    const user = userEvent.setup();
    render(<BusyTransitionHarness />);

    await user.click(screen.getByRole("button", { name: "Άνοιγμα επιβεβαίωσης" }));
    const dialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });
    const confirm = within(dialog).getByRole("button", { name: el.common.restore });
    await user.click(confirm);

    const busyDialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });
    expect(busyDialog).toHaveAttribute("aria-busy", "true");
    expect(busyDialog).toHaveFocus();
    expect(within(busyDialog).getByRole("status")).toHaveTextContent(gameCopy.legacy.busy);
    await user.tab();
    expect(busyDialog).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("Dialog stacking and scroll lock", () => {
  it("lets only the top dialog handle Escape/Tab and restores scroll and focus in order", async () => {
    const user = userEvent.setup();
    render(<StackedDialogsHarness />);
    document.body.style.overflow = "scroll";

    const outerTrigger = screen.getByRole("button", { name: "Άνοιγμα πρώτου" });
    await user.click(outerTrigger);
    expect(document.body.style.overflow).toBe("hidden");
    const firstDialog = screen.getByRole("dialog", { name: "Πρώτο παράθυρο" });
    const openSecond = within(firstDialog).getByRole("button", { name: "Άνοιγμα δεύτερου" });
    expect(openSecond).toHaveFocus();

    await user.click(openSecond);
    expect(document.body.style.overflow).toBe("hidden");
    const secondDialog = screen.getByRole("dialog", { name: "Δεύτερο παράθυρο" });
    expect(within(secondDialog).getByRole("button", { name: "Κλείσιμο δεύτερου" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Δεύτερο παράθυρο" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Πρώτο παράθυρο" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    await waitFor(() => expect(openSecond).toHaveFocus());

    await user.tab();
    expect(within(firstDialog).getByRole("button", { name: "Κλείσιμο πρώτου" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("scroll");
    await waitFor(() => expect(outerTrigger).toHaveFocus());
  });
});

describe("InstallFlowDialog progress and outcome accessibility", () => {
  it("announces progress phase, percent and bytes without hiding the byte count", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { rerender } = render(
      <InstallFlowDialog
        phase={RUNNING_PHASE}
        progress={progressEvent()}
        onDone={vi.fn()}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: gameCopy.install.overlayTitle });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    const title = within(dialog).getByRole("heading", { level: 2, name: gameCopy.install.overlayTitle });
    expect(dialog).toHaveAttribute("aria-labelledby", title.id);

    const bar = within(dialog).getByRole("progressbar", { name: el.a11y.progress });
    expect(bar).toHaveAttribute("aria-valuenow", "47");
    expect(bar).toHaveAttribute("aria-valuetext", `${el.phases.downloading} — 47%`);

    const status = within(dialog).getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");
    expect(status).toHaveTextContent(el.phases.downloading);
    expect(status).toHaveTextContent(gameCopy.install.phaseMessages.downloading);

    const bytes = dialog.querySelector(".game-progress__bytes");
    expect(bytes).not.toBeNull();
    expect(bytes).not.toHaveAttribute("aria-label");
    expect(bytes).toHaveTextContent(el.a11y.downloadProgress);
    expect(bytes).toHaveTextContent(formatBytes(4_200_000));
    expect(bytes).toHaveTextContent(formatBytes(8_400_000));

    const phaseList = within(dialog).getByRole("list", { name: el.a11y.phaseList });
    const items = within(phaseList).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[0]).toHaveTextContent(el.phases.preparing);
    expect(items[0]).toHaveTextContent(el.common.success);
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveTextContent(el.phases.downloading);
    expect(items[2]).not.toHaveAttribute("aria-current");

    rerender(
      <InstallFlowDialog
        phase={RUNNING_PHASE}
        progress={progressEvent({ phase: "verifying", percent: 68, messageEl: "" })}
        onDone={vi.fn()}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={onClose}
      />,
    );
    const updatedItems = within(phaseList).getAllByRole("listitem");
    expect(updatedItems[0]).toHaveTextContent(el.common.success);
    expect(updatedItems[1]).toHaveTextContent(el.common.success);
    expect(updatedItems[2]).toHaveAttribute("aria-current", "step");
    expect(within(dialog).getByRole("status")).toHaveTextContent(el.phases.verifying);
    expect(within(dialog).getByRole("progressbar")).toHaveAttribute("aria-valuetext", `${el.phases.verifying} — 68%`);

    await user.keyboard("{Escape}");
    const backdrop = document.querySelector(".ui-dialog-backdrop");
    await user.click(backdrop as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: gameCopy.install.overlayTitle })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: el.a11y.closeDialog })).toBeNull();
  });

  it("moves focus to the done action when a running install succeeds and closes on Escape", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const state = await mockGetAppState();
    const result: InstallResultView = {
      gameId: SOM_ID,
      modId: "greek-el",
      version: "0.3.0",
      installedPath: "/games/ShadowOfMordor",
      check: {
        ok: true,
        items: [
          {
            id: "manifest",
            labelEl: gameCopy.checkLabels.manifest ?? "Αρχείο καταγραφής",
            status: "ok",
            detailEl: null,
          },
        ],
      },
      state,
    };
    const { rerender } = render(
      <InstallFlowDialog
        phase={RUNNING_PHASE}
        progress={null}
        onDone={onDone}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog", { name: gameCopy.install.overlayTitle })).toHaveFocus();

    rerender(
      <InstallFlowDialog
        phase={{
          kind: "success",
          mode: "overlay",
          styleId: "full",
          styleName: "Πλήρη ελληνικά",
          result,
        }}
        progress={null}
        onDone={onDone}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const successDialog = await screen.findByRole("dialog", {
      name: gameCopy.install.successTitle,
    });
    expect(within(successDialog).getByRole("button", { name: el.common.done })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("links the error summary, focuses retry first, supports technical details by keyboard and restores focus", async () => {
    const user = userEvent.setup();
    render(<ErrorDialogHarness />);
    const trigger = screen.getByRole("button", { name: "Έναρξη δοκιμής" });
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: gameCopy.install.errorTitle });
    const retry = within(dialog).getByRole("button", { name: el.common.retry });
    expect(retry).toHaveFocus();
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const description = document.getElementById(describedBy ?? "");
    expect(description).not.toBeNull();
    expect(description).toHaveTextContent(el.errors.INSTALL_FAILED.title);
    expect(description).toHaveTextContent(el.errors.INSTALL_FAILED.message);
    expect(description).toHaveTextContent(el.errors.INSTALL_FAILED.hint);

    const detailButton = within(dialog).getByRole("button", { name: el.common.technicalDetails });
    expect(detailButton).toHaveAttribute("aria-expanded", "false");
    detailButton.focus();
    await user.keyboard("{Enter}");
    expect(detailButton).toHaveAttribute("aria-expanded", "true");
    expect(within(dialog).getByText(/προσομοιωμένη αποτυχία/)).toBeInTheDocument();

    const closeIcon = within(dialog).getByRole("button", { name: el.a11y.closeDialog });
    const closeFooter = within(dialog).getByRole("button", { name: el.common.close });
    closeFooter.focus();
    await user.tab();
    expect(closeIcon).toHaveFocus();
    await user.tab();
    expect(detailButton).toHaveFocus();
    await user.tab({ shift: true });
    expect(closeIcon).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("offers restart-as-admin with busy state and announces restart errors", async () => {
    const user = userEvent.setup();
    const onRestartAsAdmin = vi.fn();
    const adminError = makeError({
      code: "GAME_DIR_NOT_WRITABLE",
      title: el.errors.GAME_DIR_NOT_WRITABLE.title,
      message: el.errors.GAME_DIR_NOT_WRITABLE.message,
      hint: el.errors.GAME_DIR_NOT_WRITABLE.hint,
      detail: null,
    });
    const errorPhase: InstallFlowPhase = {
      kind: "error",
      mode: "overlay",
      styleId: "full",
      styleName: "Πλήρη ελληνικά",
      error: adminError,
    };
    const { rerender } = render(
      <InstallFlowDialog
        phase={errorPhase}
        progress={null}
        canRestartAsAdmin
        onRestartAsAdmin={onRestartAsAdmin}
        onDone={vi.fn()}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: gameCopy.install.errorTitle });
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent(
      gameCopy.install.restartAdminNote,
    );
    const restart = within(dialog).getByRole("button", { name: gameCopy.install.restartAdmin });
    await user.click(restart);
    expect(onRestartAsAdmin).toHaveBeenCalledTimes(1);

    const restartError = "Δεν ξεκίνησε η επανεκκίνηση ως διαχειριστής.";
    rerender(
      <InstallFlowDialog
        phase={errorPhase}
        progress={null}
        canRestartAsAdmin
        restartingAdmin
        restartError={restartError}
        onRestartAsAdmin={onRestartAsAdmin}
        onDone={vi.fn()}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const busyDialog = screen.getByRole("dialog", { name: gameCopy.install.errorTitle });
    const busyRestart = within(busyDialog).getByRole("button", {
      name: gameCopy.install.restartAdminBusy,
    });
    expect(busyRestart).toBeDisabled();
    expect(busyRestart).toHaveAttribute("aria-busy", "true");
    expect(within(busyDialog).getByRole("alert")).toHaveTextContent(restartError);
  });

  it("hides restart-as-admin outside Windows even for GAME_DIR_NOT_WRITABLE", async () => {
    render(
      <InstallFlowDialog
        phase={{
          kind: "error",
          mode: "overlay",
          styleId: "full",
          styleName: "Πλήρη ελληνικά",
          error: makeError({
            code: "GAME_DIR_NOT_WRITABLE",
            title: el.errors.GAME_DIR_NOT_WRITABLE.title,
            message: el.errors.GAME_DIR_NOT_WRITABLE.message,
            hint: el.errors.GAME_DIR_NOT_WRITABLE.hint,
          }),
        }}
        progress={null}
        onDone={vi.fn()}
        onRetry={vi.fn()}
        onChangeFolder={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: gameCopy.install.errorTitle });
    expect(
      within(dialog).queryByRole("button", { name: gameCopy.install.restartAdmin }),
    ).toBeNull();
  });
});

describe("game confirmation dialog in the real flow", () => {
  it("describes the archive confirmation and restores focus to its trigger", async () => {
    const user = userEvent.setup();
    renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    await user.click(screen.getByText(gameCopy.archive.summary));
    const trigger = screen.getByRole("button", { name: gameCopy.archive.button });
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: gameCopy.archive.confirmTitle });
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent(
      gameCopy.archive.confirmBody,
    );
    expect(within(dialog).getByRole("button", { name: el.common.cancel })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("dialog reduced-motion CSS", () => {
  it("stops dialog spinners and progress/detail transitions for reduced motion", () => {
    const css = readFileSync(resolve(process.cwd(), "src/features/game/game.css"), "utf8");
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toMatch(/\.game-phase--active \.game-phase__icon svg/);
    expect(block).toMatch(/\.game-confirm \.ui-spinner/);
    expect(block).toMatch(/\.game-progress \.ui-spinner/);
    expect(block).toMatch(
      /\.game-progress \.ui-progress__fill,\s*\.game-details__chevron\s*\{\s*transition:\s*none;/,
    );
  });
});
