import { useContext, useState, type ReactNode } from "react";
import { CircleAlert, Download, Gamepad2, RefreshCw } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CodeText,
  EmptyState,
  ProgressBar,
  Skeleton,
  StatusPill,
} from "@/components/ui";
import { el } from "@/i18n/el";
import type { ApiError } from "@/lib/contracts";
import { describeError, normalizeApiError } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { AppStateContext, useApp } from "@/state";
import type { UpdateAllResult } from "@/state/context";
import { ErrorAlert } from "./ErrorAlert";
import { libraryCopy } from "./copy";
import { GameCard } from "./GameCard";
import "./library.css";

export interface LibraryPageProps {
  onOpenGame: (gameId: string) => void;
}

function LibrarySkeleton() {
  return (
    <div className="library-skeleton" role="status" aria-label={el.a11y.loading} aria-busy="true">
      <p className="library-skeleton__label">{libraryCopy.loading}</p>
      {[0, 1].map((index) => (
        <Card key={index} className="library-card library-skeleton__card">
          <Skeleton className="library-skeleton__banner" height={124} />
          <div className="library-card__header">
            <div className="library-card__heading">
              <Skeleton width="55%" height={20} />
              <Skeleton width="82%" height={14} />
            </div>
            <Skeleton width={128} height={22} radius={999} />
          </div>
          <div className="library-skeleton__chips">
            <Skeleton width={72} height={22} radius={999} />
            <Skeleton width={64} height={22} radius={999} />
            <Skeleton width={58} height={22} radius={999} />
          </div>
          <Skeleton width="100%" height={44} />
          <div className="library-skeleton__actions">
            <Skeleton width={132} height={36} />
            <Skeleton width={118} height={36} />
          </div>
        </Card>
      ))}
    </div>
  );
}

interface LibraryErrorStateProps {
  error: ApiError;
  busy: boolean;
  onRetry: () => void;
}

function LibraryErrorState({ error, busy, onRetry }: LibraryErrorStateProps) {
  const desc = describeError(error);
  return (
    <Card className="library-state">
      <div className="library-error-state" role="alert">
        <span className="library-error-state__icon" aria-hidden="true">
          <CircleAlert size={28} />
        </span>
        <h2>{desc.title}</h2>
        <p>{desc.message}</p>
        <p className="library-error-state__hint">{desc.hint}</p>
        {desc.detail ? (
          <details className="library-details">
            <summary>{el.common.technicalDetails}</summary>
            <CodeText wrap>{desc.detail}</CodeText>
          </details>
        ) : null}
        <Button loading={busy} onClick={onRetry}>
          {busy ? el.common.loading : el.common.retry}
        </Button>
      </div>
    </Card>
  );
}

function LibraryScreen({ onOpenGame }: LibraryPageProps) {
  const {
    state,
    loading,
    error,
    busy,
    load,
    refreshCatalog,
    refreshDetection,
    refreshingCatalog,
    checkingUpdates,
    refreshingDetection,
    updateAll,
    updatingAll,
    progress,
  } = useApp();

  const [catalogActionError, setCatalogActionError] = useState<ApiError | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateAllResult | null>(null);
  const [updateError, setUpdateError] = useState<ApiError | null>(null);

  const catalog = state?.catalog ?? null;
  const catalogError = catalogActionError ?? catalog?.error ?? null;
  const games = state?.games ?? [];
  const hasGames = games.length > 0;
  const updateGames = games.filter((game) =>
    game.mods.some((mod) => mod.installState.status === "update_available"),
  );
  const updateCount = updateGames.length;
  const gameTitle = (gameId: string | null | undefined): string => {
    const game = games.find((item) => item.id === gameId);
    return game ? game.titleEl || game.title : "";
  };
  const progressPercent = progress ? Math.min(100, Math.max(0, Math.round(progress.percent))) : 0;
  const currentProgressGame = progress?.gameId ?? null;
  const currentProgressTitle = gameTitle(currentProgressGame);
  const failedGames = updateResult?.failed ?? [];
  const allUpdated =
    updateResult !== null &&
    updateResult.failed.length === 0 &&
    updateResult.updatedGameIds.length > 0 &&
    updateCount === 0;

  const handleUpdateAll = async () => {
    setUpdateError(null);
    setUpdateResult(null);
    try {
      const result = await updateAll();
      setUpdateResult(result);
    } catch (err) {
      setUpdateError(normalizeApiError(err));
    }
  };

  const handleHeaderRefresh = async () => {
    setRefreshFailed(false);
    setCatalogActionError(null);
    // «Έλεγχος ξανά» re-checks folders and the catalog, so translation
    // updates from the server also show up without restarting the app.
    const [catalogResult, detectionResult] = await Promise.allSettled([
      refreshCatalog(),
      refreshDetection(),
    ]);
    if (catalogResult.status === "rejected") {
      setCatalogActionError(normalizeApiError(catalogResult.reason));
    }
    if (detectionResult.status === "rejected") {
      setRefreshFailed(true);
    }
  };

  const handleRefreshCatalog = async () => {
    setCatalogActionError(null);
    try {
      await refreshCatalog();
    } catch (err) {
      setCatalogActionError(normalizeApiError(err));
    }
  };

  const handleRetryLoad = () => {
    void load().catch(() => undefined);
  };

  const retryCatalogButton = (size: "sm" | "md" = "sm") => (
    <Button
      size={size}
      variant={size === "sm" ? "secondary" : "primary"}
      loading={refreshingCatalog}
      disabled={busy && !refreshingCatalog}
      onClick={() => void handleRefreshCatalog()}
    >
      {refreshingCatalog ? el.common.loading : el.common.retry}
    </Button>
  );

  let banner: ReactNode = null;
  if (state && hasGames && catalogError) {
    const desc = describeError(catalogError);
    const cachedDate = catalog?.fetchedAt ? formatDate(catalog.fetchedAt) : null;
    banner = (
      <div className="library-banner" role="region" aria-label={el.a11y.catalogBanner}>
        <Alert tone="warn" title={libraryCopy.catalogBannerTitle} actions={retryCatalogButton()}>
          {catalog?.source === "cache" && cachedDate ? (
            <p>{libraryCopy.cachedFrom(cachedDate)}</p>
          ) : catalog?.source !== "remote" ? (
            <p>{libraryCopy.offlineBanner}</p>
          ) : null}
          <p>{desc.message}</p>
        </Alert>
      </div>
    );
  } else if (state && hasGames && catalog?.stale) {
    const date = catalog.fetchedAt ? formatDate(catalog.fetchedAt) : el.common.never;
    banner = (
      <div className="library-banner" role="region" aria-label={el.a11y.catalogBanner}>
        <Alert tone="info" actions={retryCatalogButton()}>
          {libraryCopy.staleBanner(date)}
        </Alert>
      </div>
    );
  }

  return (
    <section className="page library-page" aria-labelledby="library-title">
      <div className="library-header">
        <div className="page-header">
          <h1 id="library-title">{el.nav.library}</h1>
          <p>{libraryCopy.subtitle}</p>
        </div>
        <div className="library-header__actions">
          {checkingUpdates ? (
            <StatusPill tone="info" dot={false} role="status">
              {libraryCopy.checkingUpdates}
            </StatusPill>
          ) : null}
          {catalog?.source === "cache" ? (
            <StatusPill tone="neutral" dot={false}>
              {el.status.catalogSource.cache}
            </StatusPill>
          ) : null}
          <Button
            variant="secondary"
            icon={<RefreshCw size={16} />}
            loading={refreshingDetection}
            disabled={busy && !refreshingDetection}
            onClick={() => void handleHeaderRefresh()}
          >
            {refreshingDetection ? libraryCopy.refreshingDetection : el.common.checkAgain}
          </Button>
        </div>
      </div>

      {refreshFailed ? <Alert tone="danger">{libraryCopy.refreshFailed}</Alert> : null}

      {updateCount > 0 || updatingAll ? (
        <div className="library-banner" role="region" aria-label={libraryCopy.updatesRegion}>
          <Alert
            tone="info"
            title={libraryCopy.updatesAvailable(updateCount)}
            actions={
              <Button
                variant="primary"
                icon={<Download size={16} />}
                loading={updatingAll}
                disabled={busy && !updatingAll}
                onClick={() => void handleUpdateAll()}
              >
                {updatingAll ? libraryCopy.updatingAll : libraryCopy.updateAll}
              </Button>
            }
          >
            {updatingAll ? (
              <div className="library-update-progress">
                <p role="status" aria-live="polite">
                  {currentProgressTitle
                    ? libraryCopy.updatingGame(currentProgressTitle)
                    : libraryCopy.updatesBody}
                </p>
                <p className="library-update-progress__phase">
                  {progress
                    ? libraryCopy.updatePhase(el.phases[progress.phase], progressPercent)
                    : el.phases.preparing}
                </p>
                <ProgressBar
                  value={progressPercent}
                  label={libraryCopy.updateProgressLabel}
                  showValue
                />
              </div>
            ) : (
              <p>{libraryCopy.updatesBody}</p>
            )}
          </Alert>
        </div>
      ) : null}

      {allUpdated ? (
        <Alert tone="success">{libraryCopy.updateAllSuccess}</Alert>
      ) : null}

      {failedGames.length > 0 ? (
        <Alert
          tone="danger"
          title={libraryCopy.updateAllPartialTitle}
          actions={
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleUpdateAll()}
            >
              {libraryCopy.updateRetry}
            </Button>
          }
        >
          <p>{libraryCopy.updateAllPartialBody(failedGames.length)}</p>
          <ul className="library-update-errors">
            {failedGames.map((failure) => {
              const desc = describeError(failure.error);
              return (
                <li key={failure.gameId}>
                  {libraryCopy.updateFailedLine(
                    gameTitle(failure.gameId) || failure.gameId,
                    desc.message,
                  )}
                </li>
              );
            })}
          </ul>
        </Alert>
      ) : null}

      {updateError ? (
        <ErrorAlert
          error={updateError}
          title={libraryCopy.updateAllPartialTitle}
          actions={
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleUpdateAll()}
            >
              {libraryCopy.updateRetry}
            </Button>
          }
        />
      ) : null}

      {state === null ? (
        loading ? (
          <LibrarySkeleton />
        ) : error ? (
          <LibraryErrorState error={error} busy={loading} onRetry={handleRetryLoad} />
        ) : (
          <LibrarySkeleton />
        )
      ) : catalogError && !hasGames ? (
        <LibraryErrorState
          error={catalogError}
          busy={refreshingCatalog}
          onRetry={() => void handleRefreshCatalog()}
        />
      ) : (
        <>
          {banner}
          {!hasGames ? (
            <Card className="library-state">
              <EmptyState
                title={libraryCopy.emptyTitle}
                description={libraryCopy.emptyBody}
                icon={<Gamepad2 size={24} />}
                action={retryCatalogButton("md")}
              />
            </Card>
          ) : (
            <ul className="library-grid">
              {games.map((game) => (
                <li key={game.id} className="library-grid__item">
                  <GameCard game={game} onOpenGame={onOpenGame} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function LibraryFallback() {
  return (
    <section className="page library-page" aria-labelledby="library-title">
      <div className="library-header">
        <div className="page-header">
          <h1 id="library-title">{el.nav.library}</h1>
          <p>{libraryCopy.subtitle}</p>
        </div>
      </div>
      <LibrarySkeleton />
    </section>
  );
}

/**
 * Home screen. Outside a provider (e.g. shell-only tests) it renders the static
 * header/skeleton instead of crashing; the real app always wraps it in AppStateProvider.
 */
export function LibraryPage(props: LibraryPageProps) {
  const ctx = useContext(AppStateContext);
  if (!ctx) return <LibraryFallback />;
  return <LibraryScreen {...props} />;
}
