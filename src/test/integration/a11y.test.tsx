import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter } from "@/lib/api";
import { MOCK_SOM_PATH, mockGetAppState, resetMock } from "@/lib/api.mock";
import { aboutCopy } from "@/features/about/copy";
import { libraryCopy } from "@/features/library/copy";
import { manageCopy } from "@/features/manage/copy";
import {
  SOW_TITLE,
  SOM_ID,
  SOM_TITLE,
  mockAdapterWith,
  renderApp,
} from "./helpers";

function assertHeadingHierarchy() {
  const headings = Array.from(document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"));
  const h1s = headings.filter((heading) => heading.tagName === "H1");
  expect(h1s).toHaveLength(1);
  const levels = headings.map((heading) => Number(heading.tagName.slice(1)));
  for (let i = 1; i < levels.length; i += 1) {
    const previous = levels[i - 1] ?? 1;
    const current = levels[i] ?? 1;
    expect(
      current,
      `heading level jumped from h${previous} to h${current} at "${headings[i]?.textContent ?? ""}"`,
    ).toBeLessThanOrEqual(previous + 1);
  }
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

describe("keyboard focus order and landmarks", () => {
  it("starts tab order at the skip link, then brand and header nav; moves focus to main on view change", async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole("article", { name: /Shadow of Mordor/ });

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();

    await user.tab();
    expect(screen.getByRole("link", { name: el.a11y.skipToContent })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: `${el.app.name} — ${el.nav.home}` })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: el.nav.games })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: el.nav.settings })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: el.nav.about })).toHaveFocus();
    const refreshButtons = screen.getAllByRole("button", { name: el.common.checkAgain });
    await user.tab();
    expect(refreshButtons[0]).toHaveFocus();

    await user.click(screen.getByRole("button", { name: el.nav.settings }));
    await screen.findByRole("heading", { level: 1, name: el.nav.settings });
    expect(screen.getByRole("main")).toHaveFocus();
    expect(
      screen.getByRole("navigation", { name: el.a11y.mainNav }),
    ).toBeInTheDocument();
  });
});

describe("dialog focus management in real flows", () => {
  it("traps focus, closes on Escape and restores focus on the restore confirm dialog", async () => {
    const user = userEvent.setup();
    resetMock("installed");
    renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });

    const trigger = screen.getByRole("button", { name: el.common.restore });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", {
      name: manageCopy.restoreDialogTitle,
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby");

    const close = within(dialog).getByRole("button", { name: el.a11y.closeDialog });
    const cancel = within(dialog).getByRole("button", { name: el.common.cancel });
    const confirm = within(dialog).getByRole("button", { name: el.common.restore });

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
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("does not close the install progress dialog with Escape and names its progressbar", async () => {
    const user = userEvent.setup();
    renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });

    await user.click(screen.getByRole("button", { name: el.common.install }));
    const dialog = await screen.findByRole("dialog", { name: "Εγκατάσταση μετάφρασης" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).queryByRole("button", { name: el.a11y.closeDialog })).toBeNull();
    expect(
      within(dialog).getByRole("progressbar", { name: el.a11y.progress }),
    ).toHaveAttribute("aria-valuenow");
    const status = within(dialog).getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("dialog", { name: "Εγκατάσταση μετάφρασης" }),
    ).toBeInTheDocument();
  });
});

describe("form labels and candidate chooser", () => {
  it("labels candidate radio inputs through their wrapping labels inside a named fieldset", async () => {
    resetMock("default");
    const base = await mockGetAppState();
    const withChoices = structuredClone(base);
    const som = withChoices.games.find((game) => game.id === SOM_ID);
    if (!som) throw new Error("missing SoM fixture");
    som.install.detections = [
      { path: MOCK_SOM_PATH, source: "steam", valid: true, problems: [] },
      { path: "/games/ShadowOfMordorAlt", source: "steam", valid: true, problems: [] },
    ];
    setApiAdapter(mockAdapterWith({ getAppState: async () => withChoices }));

    renderApp();
    const card = await screen.findByRole("article", { name: /Shadow of Mordor/ });
    const group = within(card).getByRole("group", { name: libraryCopy.candidatesTitle });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(within(group).getByRole("radio", { name: /ShadowOfMordorAlt/ })).toBeInTheDocument();
    expect(within(group).getByRole("radio", { name: /\/games\/ShadowOfMordor\b/ })).toBeInTheDocument();
  });
});

describe("heading hierarchy", () => {
  it("has one h1 and no skipped levels across library, game, installed game, settings and about", async () => {
    const libraryView = renderApp();
    await screen.findByRole("article", { name: /Shadow of Mordor/ });
    assertHeadingHierarchy();
    libraryView.unmount();

    resetMock("default");
    const gameView = renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    assertHeadingHierarchy();
    gameView.unmount();

    resetMock("installed");
    const installedView = renderApp({ name: "game", gameId: SOM_ID });
    await screen.findByRole("heading", { level: 1, name: SOM_TITLE });
    await screen.findByRole("heading", { level: 2, name: manageCopy.heading });
    assertHeadingHierarchy();
    installedView.unmount();

    resetMock("default");
    const settingsView = renderApp({ name: "settings" });
    await screen.findByRole("heading", { level: 1, name: el.nav.settings });
    await screen.findByRole("article", { name: SOM_TITLE });
    expect(await screen.findByRole("article", { name: SOW_TITLE })).toBeInTheDocument();
    assertHeadingHierarchy();
    settingsView.unmount();

    const aboutView = renderApp({ name: "about" });
    await screen.findByRole("heading", { level: 1, name: aboutCopy.title });
    await screen.findByRole("heading", { level: 2, name: aboutCopy.creditsHeading });
    assertHeadingHierarchy();
    aboutView.unmount();
  });
});
