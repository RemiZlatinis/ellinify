import { useRef, useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import {
  Alert,
  Button,
  Card,
  CodeText,
  Dialog,
  EmptyState,
  IconButton,
  ProgressBar,
  Skeleton,
  Spinner,
  StatusPill,
  installStatusTone,
} from "./index";

describe("Button", () => {
  it("renders a button and fires clicks", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Εγκατάσταση</Button>);
    const button = screen.getByRole("button", { name: "Εγκατάσταση" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("ui-btn--primary");
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("supports variants, sizes, icons and full width", () => {
    render(
      <Button variant="secondary" size="sm" fullWidth icon={<span data-testid="icon">i</span>}>
        Άλλαξε φάκελο
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Άλλαξε φάκελο" });
    expect(button).toHaveClass("ui-btn--secondary", "ui-btn--sm", "ui-btn--full");
    expect(screen.getByTestId("icon").parentElement).toHaveAttribute("aria-hidden", "true");
  });

  it("does not fire clicks when disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Δεν υποστηρίζεται
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Δεν υποστηρίζεται" });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows a spinner, disables and marks aria-busy while loading", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { container } = render(
      <Button loading onClick={onClick}>
        Εγκατάσταση
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Εγκατάσταση" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-spinner")).not.toBeNull();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("IconButton", () => {
  it("exposes an accessible name and fires clicks", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <IconButton label="Άνοιγμα ρυθμίσεων" onClick={onClick}>
        <svg />
      </IconButton>,
    );
    const button = screen.getByRole("button", { name: "Άνοιγμα ρυθμίσεων" });
    expect(button).toHaveClass("ui-icon-btn--ghost");
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("Card", () => {
  it("renders children with variant and padding classes", () => {
    render(
      <Card variant="subtle" padding="md" data-testid="card">
        Περιεχόμενο
      </Card>,
    );
    const card = screen.getByTestId("card");
    expect(card).toHaveClass("ui-card", "ui-card--subtle", "ui-card--pad-md");
    expect(card).toHaveTextContent("Περιεχόμενο");
  });
});

describe("StatusPill", () => {
  it("renders the requested tone and label", () => {
    render(<StatusPill tone="success">Εγκατεστημένη</StatusPill>);
    const pill = screen.getByText("Εγκατεστημένη");
    expect(pill).toHaveClass("ui-pill", "ui-pill--success");
  });

  it("derives the tone from an install status", () => {
    render(
      <StatusPill status="backup_damaged" dot={false}>
        Κατεστραμμένο αντίγραφο ασφαλείας
      </StatusPill>,
    );
    const pill = screen.getByText("Κατεστραμμένο αντίγραφο ασφαλείας");
    expect(pill).toHaveClass("ui-pill--danger");
    expect(pill.querySelector(".ui-pill__dot")).toBeNull();
    expect(installStatusTone.installed).toBe("success");
    expect(installStatusTone.needs_repair).toBe("warning");
    expect(installStatusTone.not_installed).toBe("neutral");
  });
});

describe("ProgressBar", () => {
  it("exposes progressbar semantics", () => {
    render(<ProgressBar value={42} label="Πρόοδος εγκατάστασης" showValue />);
    const bar = screen.getByRole("progressbar", { name: "Πρόοδος εγκατάστασης" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    expect(bar).toHaveAttribute("aria-valuetext", "42%");
    expect(screen.getByText("42%")).toHaveAttribute("aria-hidden", "true");
    expect(bar.firstElementChild).toHaveStyle({ width: "42%" });
  });

  it("clamps values and accepts custom value text", () => {
    const { rerender } = render(<ProgressBar value={140} label="Πρόοδος" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    rerender(<ProgressBar value={-10} label="Πρόοδος" valueText="Λήψη" />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveAttribute("aria-valuetext", "Λήψη");
    rerender(<ProgressBar value={Number.NaN} label="Πρόοδος" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });
});

describe("Alert", () => {
  it("renders warning and danger tones as alerts", () => {
    const { rerender } = render(
      <Alert tone="warn" title="Προσοχή">
        Κάτι χρειάζεται έλεγχο.
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("ui-alert--warn");
    expect(screen.getByText("Προσοχή")).toBeInTheDocument();
    rerender(<Alert tone="danger">Σφάλμα.</Alert>);
    expect(screen.getByRole("alert")).toHaveClass("ui-alert--danger");
  });

  it("renders info and success tones as status regions", () => {
    const { rerender } = render(<Alert tone="info" title="Πληροφορία" />);
    expect(screen.getByRole("status")).toHaveClass("ui-alert--info");
    rerender(
      <Alert tone="success" actions={<button type="button">Δοκιμή ξανά</button>}>
        Ολοκληρώθηκε.
      </Alert>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveClass("ui-alert--success");
    expect(screen.getByRole("button", { name: "Δοκιμή ξανά" })).toBeInTheDocument();
  });
});

describe("Spinner, Skeleton, EmptyState, CodeText", () => {
  it("renders a decorative spinner by default and a status when labelled", () => {
    const { container, rerender } = render(<Spinner />);
    expect(container.querySelector(".ui-spinner")).toHaveAttribute("aria-hidden", "true");
    rerender(<Spinner label="Φόρτωση" />);
    expect(screen.getByRole("status", { name: "Φόρτωση" })).toBeInTheDocument();
  });

  it("renders a decorative skeleton", () => {
    const { container } = render(<Skeleton width={120} height={16} />);
    const skeleton = container.querySelector(".ui-skeleton");
    expect(skeleton).toHaveAttribute("aria-hidden", "true");
    expect(skeleton).toHaveStyle({ width: "120px", height: "16px" });
  });

  it("renders an empty state heading, description and action", () => {
    const { rerender } = render(
      <EmptyState title="Κενή βιβλιοθήκη" description="Δεν υπάρχουν παιχνίδια." action={<button type="button">Δοκιμή ξανά</button>} />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Κενή βιβλιοθήκη" })).toBeInTheDocument();
    expect(screen.getByText("Δεν υπάρχουν παιχνίδια.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Δοκιμή ξανά" })).toBeInTheDocument();
    rerender(<EmptyState title="Κενή βιβλιοθήκη" headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3, name: "Κενή βιβλιοθήκη" })).toBeInTheDocument();
  });

  it("renders monospace code with a title fallback and wrap option", () => {
    const { container } = render(<CodeText>/home/user/game/x64/default.archcfg</CodeText>);
    const code = screen.getByText("/home/user/game/x64/default.archcfg");
    expect(code.tagName).toBe("CODE");
    expect(code).toHaveAttribute("title", "/home/user/game/x64/default.archcfg");
    expect(code).toHaveClass("ui-code");
    expect(code).not.toHaveClass("ui-code--wrap");
    expect(container.querySelector("code")).not.toBeNull();
  });

  it("allows wrapping long code", () => {
    render(<CodeText wrap>/very/long/path</CodeText>);
    expect(screen.getByText("/very/long/path")).toHaveClass("ui-code--wrap");
  });
});

function DialogHarness({
  dismissible = true,
  closeOnBackdrop,
}: {
  dismissible?: boolean;
  closeOnBackdrop?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Άνοιγμα παραθύρου
      </button>
      <button type="button">Άλλο κουμπί</button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Επαναφορά αρχικών αρχείων;"
        dismissible={dismissible}
        closeOnBackdrop={closeOnBackdrop}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Ακύρωση
            </Button>
            <Button variant="danger" onClick={() => setOpen(false)}>
              Επαναφορά
            </Button>
          </>
        }
      >
        <p>Θα αφαιρεθούν τα αρχεία της μετάφρασης.</p>
      </Dialog>
    </div>
  );
}

describe("Dialog", () => {
  it("renders nothing while closed", () => {
    render(<DialogHarness />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens as a modal dialog labelled by its title and focuses the first footer action", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole("button", { name: "Άνοιγμα παραθύρου" }));
    const dialog = screen.getByRole("dialog", { name: "Επαναφορά αρχικών αρχείων;" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const title = screen.getByRole("heading", { level: 2, name: "Επαναφορά αρχικών αρχείων;" });
    expect(dialog).toHaveAttribute("aria-labelledby", title.id);
    expect(screen.getByRole("button", { name: "Ακύρωση" })).toHaveFocus();
    expect(screen.getByText("Θα αφαιρεθούν τα αρχεία της μετάφρασης.")).toBeInTheDocument();
  });

  it("traps Tab and Shift+Tab inside the dialog", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole("button", { name: "Άνοιγμα παραθύρου" }));
    const cancel = screen.getByRole("button", { name: "Ακύρωση" });
    const confirm = screen.getByRole("button", { name: "Επαναφορά" });
    const close = screen.getByRole("button", { name: el.a11y.closeDialog });

    expect(cancel).toHaveFocus();
    await user.tab();
    expect(confirm).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm).toHaveFocus();
  });

  it("closes on Escape, closes via the close button and restores focus", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    const trigger = screen.getByRole("button", { name: "Άνοιγμα παραθύρου" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: el.a11y.closeDialog }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("falls back to <main> when the trigger unmounted while the dialog was open", async () => {
    const user = userEvent.setup();
    function UnmountingTrigger() {
      const [open, setOpen] = useState(false);
      return (
        <main id="main-content" tabIndex={-1}>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)}>
              Άνοιγμα παραθύρου
            </button>
          ) : null}
          <Dialog open={open} onClose={() => setOpen(false)} title="Επαναφορά;">
            <button type="button" onClick={() => setOpen(false)}>
              Κλείσιμο
            </button>
          </Dialog>
        </main>
      );
    }
    render(<UnmountingTrigger />);
    await user.click(screen.getByRole("button", { name: "Άνοιγμα παραθύρου" }));
    await user.click(screen.getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("closes on backdrop click but not when clicking inside the panel", async () => {
    const user = userEvent.setup();
    const { container } = render(<DialogHarness />);
    await user.click(screen.getByRole("button", { name: "Άνοιγμα παραθύρου" }));
    await user.click(screen.getByText("Θα αφαιρεθούν τα αρχεία της μετάφρασης."));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const backdrop = container.ownerDocument.querySelector(".ui-dialog-backdrop");
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cannot be dismissed when dismissible is false", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Εγκατάσταση μετάφρασης" dismissible={false}>
        <p>Μην κλείσεις την εφαρμογή όσο γίνεται η εγκατάσταση.</p>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Εγκατάσταση μετάφρασης" });
    expect(dialog).toHaveFocus();
    expect(screen.queryByRole("button", { name: el.a11y.closeDialog })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    const backdrop = document.querySelector(".ui-dialog-backdrop");
    await user.click(backdrop as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("focuses the element passed via initialFocusRef", async () => {
    function CustomFocusHarness() {
      const [open, setOpen] = useState(false);
      const confirmRef = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Άνοιγμα
          </button>
          <Dialog
            open={open}
            onClose={() => setOpen(false)}
            title="Επιβεβαίωση"
            initialFocusRef={confirmRef}
            footer={
              <>
                <Button variant="secondary" onClick={() => setOpen(false)}>
                  Ακύρωση
                </Button>
                <Button ref={confirmRef} onClick={() => setOpen(false)}>
                  Επιβεβαίωση
                </Button>
              </>
            }
          />
        </>
      );
    }
    render(<CustomFocusHarness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Άνοιγμα" }));
    expect(screen.getByRole("dialog", { name: "Επιβεβαίωση" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Επιβεβαίωση" })).toHaveFocus();
  });
});
