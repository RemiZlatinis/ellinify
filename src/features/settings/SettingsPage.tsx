import { useContext, useEffect, useRef, useState } from "react";
import { ArrowLeft, FolderOpen, RefreshCw } from "lucide-react";
import { Alert, Button, Card, CodeText } from "@/components/ui";
import { el } from "@/i18n/el";
import type { KnownPathKind } from "@/lib/contracts";
import { describeError, type DescribedError } from "@/lib/errorCopy";
import { formatDateTime } from "@/lib/format";
import { AppStateContext } from "@/state";
import { settingsCopy } from "./copy";
import { ErrorNotice } from "./ErrorNotice";
import "./settings.css";

export interface SettingsPageProps {
  onBack: () => void;
}

type GameAction = "choose" | "clear";

export function SettingsPage({ onBack }: SettingsPageProps) {
  const ctx = useContext(AppStateContext);

  const [gameErrors, setGameErrors] = useState<
    Record<string, DescribedError | undefined>
  >({});
  const [gameActions, setGameActions] = useState<
    Record<string, GameAction | undefined>
  >({});
  const [clearedGames, setClearedGames] = useState<Record<string, boolean>>({});
  const [refreshError, setRefreshError] = useState<DescribedError | null>(null);
  const [refreshSuccess, setRefreshSuccess] = useState(false);
  const [openError, setOpenError] = useState<DescribedError | null>(null);
  const [openErrorKind, setOpenErrorKind] = useState<KnownPathKind | null>(null);
  const [opening, setOpening] = useState<KnownPathKind | null>(null);
  // Buttons that stay mounted after their sibling action button unmounts;
  // focus moves there instead of dropping to <body>.
  const chooseButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const catalogRefreshRef = useRef<HTMLButtonElement | null>(null);
  const pendingFolderFocusRef = useRef<string | null>(null);
  const pendingCatalogFocusRef = useRef(false);

  // The clear button unmounts on success; focus its folder button once the
  // busy flag clears (focusing a disabled button would be a no-op).
  useEffect(() => {
    const gameId = pendingFolderFocusRef.current;
    if (!gameId || gameActions[gameId] !== undefined) return;
    pendingFolderFocusRef.current = null;
    chooseButtonRefs.current[gameId]?.focus();
  }, [gameActions, clearedGames]);

  // The retry button is disabled while refreshing; focus it once enabled
  // again (focusing a disabled button is a no-op).
  useEffect(() => {
    if (!pendingCatalogFocusRef.current || ctx?.refreshingCatalog) return;
    pendingCatalogFocusRef.current = false;
    catalogRefreshRef.current?.focus();
  }, [ctx?.refreshingCatalog, refreshSuccess]);

  const setGameError = (gameId: string, error: DescribedError | undefined) => {
    setGameErrors((current) => ({ ...current, [gameId]: error }));
  };

  const setGameAction = (gameId: string, action: GameAction | undefined) => {
    setGameActions((current) => ({ ...current, [gameId]: action }));
  };

  const handleChooseFolder = async (gameId: string) => {
    if (!ctx) return;
    setGameError(gameId, undefined);
    setClearedGames((current) => ({ ...current, [gameId]: false }));
    setGameAction(gameId, "choose");
    try {
      const result = await ctx.actions.chooseManualFolder(gameId);
      if (!result.ok) {
        setGameError(gameId, describeError(result.error));
      }
    } catch (error) {
      setGameError(gameId, describeError(error));
    } finally {
      setGameAction(gameId, undefined);
    }
  };

  const handleClearManual = async (gameId: string) => {
    if (!ctx) return;
    setGameError(gameId, undefined);
    setGameAction(gameId, "clear");
    try {
      await ctx.actions.clearManualGameDir(gameId);
      setClearedGames((current) => ({ ...current, [gameId]: true }));
      pendingFolderFocusRef.current = gameId;
    } catch (error) {
      setGameError(gameId, describeError(error));
    } finally {
      setGameAction(gameId, undefined);
    }
  };

  const handleRefreshCatalog = async () => {
    if (!ctx) return;
    setRefreshError(null);
    setRefreshSuccess(false);
    try {
      await ctx.actions.refreshCatalog();
      setRefreshSuccess(true);
      pendingCatalogFocusRef.current = true;
    } catch (error) {
      setRefreshError(describeError(error));
    }
  };

  const handleOpenPath = async (kind: KnownPathKind) => {
    if (!ctx) return;
    setOpening(kind);
    try {
      await ctx.actions.openKnownPath(kind);
      setOpenError(null);
      setOpenErrorKind(null);
    } catch (error) {
      setOpenError(describeError(error));
      setOpenErrorKind(kind);
    } finally {
      setOpening((current) => (current === kind ? null : current));
    }
  };

  if (!ctx || !ctx.state) {
    return (
      <section className="page settings-page" aria-labelledby="settings-title">
        <div className="page-back">
          <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
            {el.nav.back}
          </Button>
        </div>
        <div className="page-header">
          <h1 id="settings-title">{settingsCopy.title}</h1>
          <p>{settingsCopy.subtitle}</p>
        </div>
        <Card>
          <p className="page-meta" role="status" aria-busy="true">
            {settingsCopy.loading}
          </p>
        </Card>
      </section>
    );
  }

  const { state } = ctx;
  const catalogError =
    refreshError ?? (state.catalog.error ? describeError(state.catalog.error) : null);

  return (
    <section className="page settings-page" aria-labelledby="settings-title">
      <div className="page-back">
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack}>
          {el.nav.back}
        </Button>
      </div>
      <div className="page-header">
        <h1 id="settings-title">{settingsCopy.title}</h1>
        <p>{settingsCopy.subtitle}</p>
      </div>

      <Card>
        <section className="settings-section" aria-labelledby="settings-games-heading">
          <div className="settings-section__head">
            <h2 id="settings-games-heading">{settingsCopy.gameFoldersHeading}</h2>
            <p>{settingsCopy.gameFoldersIntro}</p>
          </div>
          {state.games.length === 0 ? (
            <p className="settings-empty">{settingsCopy.noGames}</p>
          ) : (
            <ul className="settings-games">
              {state.games.map((game) => {
                const title = game.titleEl || game.title;
                const titleId = `settings-game-${game.id}-title`;
                const install = game.install;
                const activePath = install.active?.path ?? null;
                const action = gameActions[game.id];
                const providerBusy =
                  ctx.pickingFolderGameId === game.id ||
                  ctx.updatingFolderGameId === game.id;
                const busy = action !== undefined || providerBusy;
                const error = gameErrors[game.id];
                const cleared = clearedGames[game.id] === true;
                return (
                  <li key={game.id}>
                    <article className="settings-game" aria-labelledby={titleId}>
                      <div className="settings-game__head">
                        <h3 id={titleId}>{title}</h3>
                        <Button
                          ref={(element) => {
                            chooseButtonRefs.current[game.id] = element;
                          }}
                          variant="secondary"
                          size="sm"
                          icon={<FolderOpen size={16} />}
                          loading={action === "choose"}
                          disabled={busy}
                          onClick={() => void handleChooseFolder(game.id)}
                        >
                          {activePath ? settingsCopy.changeFolder : settingsCopy.chooseFolder}
                        </Button>
                      </div>

                      <div className="settings-game__path">
                        <span className="settings-game__label">
                          {settingsCopy.pathLabel}
                        </span>
                        {activePath ? (
                          <CodeText wrap>{activePath}</CodeText>
                        ) : (
                          <span className="settings-game__missing">
                            {settingsCopy.noPath}
                          </span>
                        )}
                      </div>

                      {install.active ? (
                        <p className="settings-game__source">
                          {settingsCopy.sourceLine(install.active.source)}
                        </p>
                      ) : null}

                      {install.manualPath ? (
                        <div className="settings-game__manual">
                          <p>{settingsCopy.manualNote}</p>
                          <div className="settings-game__manual-action">
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={action === "clear"}
                              disabled={busy}
                              onClick={() => void handleClearManual(game.id)}
                            >
                              {settingsCopy.clearOverride}
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      {cleared && !install.manualPath ? (
                        <Alert tone="success">{settingsCopy.clearFeedback}</Alert>
                      ) : null}
                      {error ? <ErrorNotice error={error} /> : null}
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </Card>

      <Card>
        <section className="settings-section" aria-labelledby="settings-catalog-heading">
          <div className="settings-section__head">
            <h2 id="settings-catalog-heading">{settingsCopy.catalogHeading}</h2>
          </div>
          <dl className="settings-dl">
            <div className="settings-dl__item">
              <dt>{settingsCopy.catalogUrlLabel}</dt>
              <dd>
                <CodeText wrap>{state.app.catalogUrl}</CodeText>
              </dd>
            </div>
            <div className="settings-dl__item">
              <dt>{settingsCopy.catalogSourceLabel}</dt>
              <dd>{el.status.catalogSource[state.catalog.source]}</dd>
            </div>
            <div className="settings-dl__item">
              <dt>{settingsCopy.catalogLastFetchLabel}</dt>
              <dd>
                {state.catalog.fetchedAt
                  ? formatDateTime(state.catalog.fetchedAt)
                  : settingsCopy.fallbackValue}
              </dd>
            </div>
          </dl>
          {state.catalog.stale ? (
            <Alert tone="warn">{el.status.catalogStale}</Alert>
          ) : null}
          {refreshSuccess ? (
            <Alert tone="success">{settingsCopy.catalogRefreshSuccess}</Alert>
          ) : null}
          {catalogError ? (
            <ErrorNotice
              error={catalogError}
              onRetry={
                catalogError.retryable ? () => void handleRefreshCatalog() : undefined
              }
              retryBusy={ctx.refreshingCatalog}
            />
          ) : null}
          <div className="settings-actions">
            <Button
              ref={catalogRefreshRef}
              variant="primary"
              icon={<RefreshCw size={16} />}
              loading={ctx.refreshingCatalog}
              disabled={ctx.refreshingCatalog}
              onClick={() => void handleRefreshCatalog()}
            >
              {ctx.refreshingCatalog
                ? settingsCopy.catalogRefreshBusy
                : settingsCopy.catalogRefresh}
            </Button>
          </div>
        </section>
      </Card>

      <Card>
        <section className="settings-section" aria-labelledby="settings-files-heading">
          <div className="settings-section__head">
            <h2 id="settings-files-heading">{settingsCopy.appFilesHeading}</h2>
            <p>{settingsCopy.appFilesIntro}</p>
          </div>
          {openError ? (
            <ErrorNotice
              error={openError}
              onRetry={
                openErrorKind ? () => void handleOpenPath(openErrorKind) : undefined
              }
              retryBusy={opening !== null}
            />
          ) : null}
          <div className="settings-actions">
            <Button
              variant="secondary"
              icon={<FolderOpen size={16} />}
              loading={opening === "configDir"}
              disabled={opening !== null}
              onClick={() => void handleOpenPath("configDir")}
            >
              {el.common.openConfigFolder}
            </Button>
            <Button
              variant="secondary"
              icon={<FolderOpen size={16} />}
              loading={opening === "logsDir"}
              disabled={opening !== null}
              onClick={() => void handleOpenPath("logsDir")}
            >
              {el.common.openLogsFolder}
            </Button>
          </div>
        </section>
      </Card>

      <Card variant="subtle" className="settings-about-card">
        <section className="settings-about" aria-labelledby="settings-about-heading">
          <h2 id="settings-about-heading" className="settings-about__name">
            {state.app.name || el.app.name}
          </h2>
          <dl className="settings-dl">
            <div className="settings-dl__item">
              <dt>{settingsCopy.appVersionLabel}</dt>
              <dd>{state.app.version || "0.1.4"}</dd>
            </div>
            <div className="settings-dl__item">
              <dt>{settingsCopy.languageLabel}</dt>
              <dd>{settingsCopy.languageValue}</dd>
            </div>
          </dl>
          <p className="settings-about__note">{settingsCopy.noTelemetry}</p>
        </section>
      </Card>
    </section>
  );
}
