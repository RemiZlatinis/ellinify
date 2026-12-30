import shadowOfMordorCover from "../../assets/games/shadow-of-mordor-cover.jpg";
import shadowOfMordorHero from "../../assets/games/shadow-of-mordor-hero.jpg";
import shadowOfWarCover from "../../assets/games/shadow-of-war-cover.jpg";
import shadowOfWarHero from "../../assets/games/shadow-of-war-hero.jpg";
import type { GameView } from "./contracts";

/**
 * Bundled Steam store artwork per game id (see assets/games/NOTICE.md).
 * Unknown/future catalog games get no artwork and render a text-only tile.
 */
const GAME_ART_BY_ID: Readonly<Record<string, { cover: string; hero: string }>> = {
  "shadow-of-mordor-goty": { cover: shadowOfMordorCover, hero: shadowOfMordorHero },
  "shadow-of-war": { cover: shadowOfWarCover, hero: shadowOfWarHero },
};

export function gameCoverFor(game: Pick<GameView, "id">): string | null {
  return GAME_ART_BY_ID[game.id]?.cover ?? null;
}

export function gameHeroFor(game: Pick<GameView, "id">): string | null {
  return GAME_ART_BY_ID[game.id]?.hero ?? null;
}
