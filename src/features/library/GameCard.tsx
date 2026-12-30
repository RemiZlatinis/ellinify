import { CircleArrowUp, Gamepad2 } from "lucide-react";
import { StatusPill } from "@/components/ui";
import { el } from "@/i18n/el";
import type { GameView } from "@/lib/contracts";
import { gameCoverFor } from "@/lib/gameArt";
import { libraryCopy } from "./copy";

export interface GameCardProps {
  game: GameView;
  onOpenGame: (gameId: string) => void;
}

/**
 * Steam-library style poster tile: cover art, title and status only.
 * Location details, folder choice, chips and actions live on the game page.
 */
export function GameCard({ game, onOpenGame }: GameCardProps) {
  const mod = game.mods[0] ?? null;
  const status = mod?.installState.status ?? "not_installed";
  const title = game.titleEl || game.title;
  const cover = gameCoverFor(game);
  const updateVersion = mod?.version ?? "";

  return (
    <article className="library-tile" aria-label={`${el.a11y.gameCard}: ${title}`}>
      <button type="button" className="library-tile__button" onClick={() => onOpenGame(game.id)}>
        <span className="library-tile__art-wrap">
          {cover ? (
            <img className="library-tile__art" src={cover} alt="" aria-hidden="true" />
          ) : (
            <span className="library-tile__art library-tile__art--fallback" aria-hidden="true">
              <Gamepad2 size={40} />
            </span>
          )}
          {status === "update_available" ? (
            <span className="library-tile__update">
              <CircleArrowUp size={14} aria-hidden="true" />
              {libraryCopy.updateBadge(updateVersion)}
            </span>
          ) : null}
        </span>
        <span className="library-tile__meta">
          <span className="library-tile__title">{title}</span>
          <StatusPill status={status}>{el.status.install[status]}</StatusPill>
        </span>
      </button>
    </article>
  );
}
