import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { el } from "@/i18n/el";
import { resetApiAdapter, setApiAdapter, type ApiAdapter } from "@/lib/api";
import { mockGetAppState, resetMock } from "@/lib/api.mock";
import type { AppStateView } from "@/lib/contracts";
import { AppStateProvider } from "@/state";
import { AboutPage } from "./AboutPage";
import {
  GITHUB_URL,
  LICENSE_URL,
  creditItems,
  disclaimerParagraphs,
  thirdPartyLines,
} from "./content/credits";
import { aboutCopy } from "./copy";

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

beforeEach(() => {
  resetApiAdapter();
  resetMock("default");
});

afterEach(() => {
  resetApiAdapter();
  resetMock("default");
});

describe("AboutPage", () => {
  it("renders version from app state, license, credits, disclaimer and third-party notices", async () => {
    resetMock("default");
    const state: AppStateView = await mockGetAppState();
    state.app.version = "1.2.3";
    setApiAdapter(createStubAdapter({ getAppState: async () => clone(state) }));
    render(
      <AppStateProvider>
        <AboutPage onBack={vi.fn()} />
      </AppStateProvider>,
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: aboutCopy.title }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Έκδοση 1.2.3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Ellinify" })).toBeInTheDocument();
    expect(screen.getByText(el.app.subtitle)).toBeInTheDocument();
    expect(screen.getByText(el.app.tagline)).toBeInTheDocument();
    expect(screen.getByText(aboutCopy.intro)).toBeInTheDocument();

    const licenseSection = screen.getByRole("region", { name: aboutCopy.licenseHeading });
    expect(within(licenseSection).getByText(aboutCopy.licenseBody)).toBeInTheDocument();
    const licenseLink = within(licenseSection).getByRole("link", {
      name: aboutCopy.licenseLink,
    });
    expect(licenseLink).toHaveAttribute("href", LICENSE_URL);
    expect(licenseLink).toHaveAttribute("target", "_blank");
    expect(licenseLink).toHaveAttribute("rel", "noopener noreferrer");

    const creditsSection = screen.getByRole("region", { name: aboutCopy.creditsHeading });
    for (const item of creditItems) {
      expect(within(creditsSection).getByText(item)).toBeInTheDocument();
    }
    expect(within(creditsSection).getByText(/Team Waldo \/ MordorPacker/)).toBeInTheDocument();
    expect(within(creditsSection).getByText(/hieutran018\/MiddleEarthShadowofWar_VIETHOA/)).toBeInTheDocument();
    expect(within(creditsSection).getByText(/DejaVu/)).toBeInTheDocument();
    expect(within(creditsSection).getByText(/Bitstream Vera Fonts License/)).toBeInTheDocument();
    expect(within(creditsSection).getByText(/GFS Didot \(τίτλοι\) και Commissioner/)).toBeInTheDocument();
    expect(within(creditsSection).getByText(/SIL Open Font License 1\.1/)).toBeInTheDocument();

    const disclaimerSection = screen.getByRole("region", {
      name: aboutCopy.disclaimerHeading,
    });
    for (const paragraph of disclaimerParagraphs) {
      expect(within(disclaimerSection).getByText(paragraph)).toBeInTheDocument();
    }
    expect(within(disclaimerSection).getByText(/Monolith Productions/)).toBeInTheDocument();
    expect(within(disclaimerSection).getByText(/Warner Bros\. Games/)).toBeInTheDocument();
    expect(within(disclaimerSection).getByText(/Middle-earth Enterprises/)).toBeInTheDocument();
    expect(within(disclaimerSection).getByText(/Valve/)).toBeInTheDocument();

    const thirdPartySection = screen.getByRole("region", {
      name: aboutCopy.thirdPartyHeading,
    });
    for (const line of thirdPartyLines) {
      expect(within(thirdPartySection).getByText(line)).toBeInTheDocument();
    }
    expect(
      within(thirdPartySection).getByText("Commissioner — SIL Open Font License 1.1"),
    ).toBeInTheDocument();
    expect(
      within(thirdPartySection).getByText("GFS Didot — SIL Open Font License 1.1"),
    ).toBeInTheDocument();
    expect(within(thirdPartySection).getByText(aboutCopy.fullNoticesSummary)).toBeInTheDocument();
    expect(within(thirdPartySection).getByText(/Bitstream Vera is a trademark/)).toBeInTheDocument();

    const sourceLink = screen.getByRole("link", { name: aboutCopy.sourceCode });
    expect(sourceLink).toHaveAttribute("href", GITHUB_URL);
    expect(sourceLink).toHaveAttribute("target", "_blank");
    expect(sourceLink).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("falls back to version 0.1.7 and calls onBack", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(<AboutPage onBack={onBack} />);

    expect(screen.getByText("Έκδοση 0.1.7")).toBeInTheDocument();
    expect(screen.getByText(aboutCopy.licenseBody)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: el.nav.back }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders the Greek labels and no English UI leftovers", async () => {
    render(<AboutPage onBack={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
    const headings = screen
      .getAllByRole("heading")
      .map((heading) => heading.textContent ?? "");
    expect(headings).toContain(aboutCopy.title);
    expect(headings).toContain(aboutCopy.licenseHeading);
    expect(headings).toContain(aboutCopy.creditsHeading);
    expect(headings).toContain(aboutCopy.disclaimerHeading);
    expect(headings).toContain(aboutCopy.thirdPartyHeading);
    expect(screen.queryByRole("button", { name: /back|cancel|close/i })).toBeNull();
  });
});
