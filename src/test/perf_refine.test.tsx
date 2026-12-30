import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter } from "@/lib/api";
import { resetMock } from "@/lib/api.mock";
import { renderApp, SOM_ID } from "./integration/helpers";

const routeLoads = vi.hoisted(() => ({ game: 0, settings: 0, about: 0 }));

vi.mock("../features/game/GamePage", () => {
  routeLoads.game += 1;
  return { GamePage: () => <div data-testid="game-page-chunk" /> };
});

vi.mock("../features/settings/SettingsPage", () => {
  routeLoads.settings += 1;
  return { SettingsPage: () => <div data-testid="settings-page-chunk" /> };
});

vi.mock("../features/about/AboutPage", () => {
  routeLoads.about += 1;
  return { AboutPage: () => <div data-testid="about-page-chunk" /> };
});

beforeEach(() => {
  routeLoads.game = 0;
  routeLoads.settings = 0;
  routeLoads.about = 0;
  localStorage.clear();
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
  localStorage.clear();
});

describe("lazy app routes", () => {
  it("loads secondary screens only when opened", async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp();

    await screen.findByRole("heading", { level: 1, name: el.nav.library });
    expect(routeLoads).toEqual({ game: 0, settings: 0, about: 0 });

    await user.click(screen.getByRole("button", { name: el.nav.settings }));
    expect(await screen.findByTestId("settings-page-chunk")).toBeInTheDocument();
    expect(routeLoads).toEqual({ game: 0, settings: 1, about: 0 });

    await user.click(screen.getByRole("button", { name: el.nav.about }));
    expect(await screen.findByTestId("about-page-chunk")).toBeInTheDocument();
    expect(routeLoads).toEqual({ game: 0, settings: 1, about: 1 });

    unmount();
    renderApp({ name: "game", gameId: SOM_ID });
    expect(await screen.findByTestId("game-page-chunk")).toBeInTheDocument();
    expect(routeLoads).toEqual({ game: 1, settings: 1, about: 1 });
  });
});
