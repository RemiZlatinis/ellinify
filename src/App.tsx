import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Gamepad2, Info, Settings } from "lucide-react";
import { el } from "@/i18n/el";
import { cn } from "@/lib/cn";
import { AppStateContext } from "@/state";
import wordmarkLight from "../assets/brand/owl/wordmark-light.png";
import { BrandMark } from "./app/BrandMark";
import { ErrorBoundary } from "./app/ErrorBoundary";
import type { View } from "./app/view";
import { LibraryPage } from "./features/library/LibraryPage";

const GamePage = lazy(() =>
  import("./features/game/GamePage").then(({ GamePage }) => ({ default: GamePage })),
);
const SettingsPage = lazy(() =>
  import("./features/settings/SettingsPage").then(({ SettingsPage }) => ({
    default: SettingsPage,
  })),
);
const AboutPage = lazy(() =>
  import("./features/about/AboutPage").then(({ AboutPage }) => ({ default: AboutPage })),
);

export type { View } from "./app/view";

export interface AppProps {
  initialView?: View;
  /** App version shown in the footer; A22 wires this to app state. */
  version?: string;
  /** Catalog meta line shown in the footer; A22 wires this to app state. */
  catalogLabel?: string;
}

type NavSection = "games" | "settings" | "about";

function sectionForView(view: View): NavSection {
  switch (view.name) {
    case "library":
    case "game":
      return "games";
    case "settings":
      return "settings";
    case "about":
      return "about";
  }
}

function FooterMeta({
  version,
  catalogLabel,
}: {
  version?: string;
  catalogLabel?: string;
}) {
  const ctx = useContext(AppStateContext);
  const app = ctx?.state?.app;
  const catalog = ctx?.state?.catalog;
  const resolvedVersion = version ?? app?.version;
  const resolvedCatalogLabel =
    catalogLabel ??
    (catalog ? `${el.common.catalogSource}: ${el.status.catalogSource[catalog.source]}` : undefined);
  if (!resolvedVersion && !resolvedCatalogLabel) {
    return <span>{el.app.noTelemetry}</span>;
  }
  return (
    <>
      {resolvedVersion ? (
        <span>
          {el.app.versionLabel} {resolvedVersion}
        </span>
      ) : null}
      {resolvedCatalogLabel ? <span>{resolvedCatalogLabel}</span> : null}
    </>
  );
}

export function App({ initialView = { name: "library" }, version, catalogLabel }: AppProps = {}) {
  const [view, setView] = useState<View>(initialView);
  const activeSection = sectionForView(view);
  const mainRef = useRef<HTMLElement>(null);
  const isFirstViewRef = useRef(true);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
    if (isFirstViewRef.current) {
      isFirstViewRef.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [view]);

  const goLibrary = useCallback(() => setView({ name: "library" }), []);
  const openGame = useCallback((gameId: string) => setView({ name: "game", gameId }), []);
  const goSettings = useCallback(() => setView({ name: "settings" }), []);
  const goAbout = useCallback(() => setView({ name: "about" }), []);
  const backToLibrary = useCallback(() => setView({ name: "library" }), []);

  let page: ReactNode;
  switch (view.name) {
    case "library":
      page = <LibraryPage onOpenGame={openGame} />;
      break;
    case "game":
      page = <GamePage key={view.gameId} gameId={view.gameId} onBack={backToLibrary} />;
      break;
    case "settings":
      page = <SettingsPage onBack={backToLibrary} />;
      break;
    case "about":
      page = <AboutPage onBack={backToLibrary} />;
      break;
  }

  const stateCtx = useContext(AppStateContext);
  const updateCount =
    stateCtx?.state?.games.reduce(
      (count, game) =>
        count +
        (game.mods.some((mod) => mod.installState.status === "update_available") ? 1 : 0),
      0,
    ) ?? 0;

  const navItems: {
    section: NavSection;
    label: string;
    icon: ReactNode;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      section: "games",
      label: el.nav.games,
      icon: <Gamepad2 size={18} aria-hidden="true" />,
      badge: updateCount,
      onClick: goLibrary,
    },
    { section: "settings", label: el.nav.settings, icon: <Settings size={18} aria-hidden="true" />, onClick: goSettings },
    { section: "about", label: el.nav.about, icon: <Info size={18} aria-hidden="true" />, onClick: goAbout },
  ];

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {el.a11y.skipToContent}
      </a>
      <header className="app-header">
        <div className="app-header__inner">
          <button
            type="button"
            className="app-brand"
            aria-label={`${el.app.name} — ${el.nav.home}`}
            onClick={goLibrary}
          >
            <BrandMark size={34} />
            <img
              src={wordmarkLight}
              alt=""
              className="app-brand__wordmark-img"
              aria-hidden="true"
            />
          </button>
          <nav className="app-nav" aria-label={el.a11y.mainNav}>
            {navItems.map((item) => (
              <button
                key={item.section}
                type="button"
                className={cn("app-nav__item", activeSection === item.section && "app-nav__item--active")}
                aria-current={activeSection === item.section ? "page" : undefined}
                onClick={item.onClick}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span
                    className="app-nav__badge"
                    aria-label={el.a11y.updatesAvailable(item.badge)}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main id="main-content" ref={mainRef} className="app-main" tabIndex={-1}>
        <div className="app-container">
          <ErrorBoundary>
            <Suspense
              fallback={
                <p className="page-meta" role="status">
                  {el.app.loading}
                </p>
              }
            >
              {page}
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
      <footer className="app-footer">
        <div className="app-footer__inner">
          <span>
            {el.app.name} — {el.app.subtitle}
          </span>
          <span className="app-footer__meta">
            <FooterMeta version={version} catalogLabel={catalogLabel} />
          </span>
        </div>
      </footer>
    </div>
  );
}
