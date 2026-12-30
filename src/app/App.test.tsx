import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { App } from "../App";
import { ErrorBoundary } from "./ErrorBoundary";

describe("App shell", () => {
  it("renders header, navigation, main landmark, skip link and footer", () => {
    render(<App />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: el.a11y.mainNav })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(screen.getByRole("link", { name: el.a11y.skipToContent })).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("contentinfo")).toHaveTextContent(el.app.name);
    expect(screen.getByRole("heading", { level: 1, name: el.nav.library })).toBeInTheDocument();
  });

  it("switches between library, settings and about views via the top nav", async () => {
    const user = userEvent.setup();
    render(<App />);
    const nav = screen.getByRole("navigation", { name: el.a11y.mainNav });

    const games = screen.getByRole("button", { name: el.nav.games });
    expect(games).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("button", { name: el.nav.settings }));
    expect(await screen.findByRole("heading", { level: 1, name: el.nav.settings })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.nav.settings })).toHaveAttribute("aria-current", "page");
    expect(nav).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.nav.about }));
    expect(await screen.findByRole("heading", { level: 1, name: el.nav.about })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.nav.about })).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("button", { name: el.nav.games }));
    expect(await screen.findByRole("heading", { level: 1, name: el.nav.library })).toBeInTheDocument();
  });

  it("returns to the library from the brand button and from a game page", async () => {
    const user = userEvent.setup();
    render(<App initialView={{ name: "game", gameId: "shadow-of-war" }} />);
    expect(await screen.findByText("shadow-of-war")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.nav.games })).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("button", { name: new RegExp(el.app.name) }));
    expect(await screen.findByRole("heading", { level: 1, name: el.nav.library })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: el.nav.about }));
    await screen.findByRole("button", { name: el.nav.back });
    await user.click(screen.getByRole("button", { name: el.nav.back }));
    expect(await screen.findByRole("heading", { level: 1, name: el.nav.library })).toBeInTheDocument();
  });

  it("shows version and catalog metadata in the footer when provided", () => {
    render(<App version="0.1.0" catalogLabel="Κατάλογος: Από το διαδίκτυο" />);
    expect(screen.getByText(`${el.app.versionLabel} 0.1.0`)).toBeInTheDocument();
    expect(screen.getByText("Κατάλογος: Από το διαδίκτυο")).toBeInTheDocument();
  });
});

function Boom(): ReactNode {
  throw new Error("boom");
}

describe("ErrorBoundary", () => {
  it("renders the Greek fallback when a child throws", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(el.app.fallbackErrorTitle);
    expect(screen.getByText(el.app.fallbackErrorMessage)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: el.common.retry })).toBeInTheDocument();
    spy.mockRestore();
  });
});
