import shadowOfMordorArt from "../../assets/games/shadow-of-mordor.jpg";
import shadowOfWarArt from "../../assets/games/shadow-of-war.jpg";
import type { GameView } from "./contracts";

/**
 * Bundled Steam store artwork per game id (see assets/games/NOTICE.md).
 * Unknown/future catalog games get no banner and render a text-only card.
 */
const GAME_ART_BY_ID: Readonly<Record<string, string>> = {
  "shadow-of-mordor-goty": shadowOfMordorArt,
  "shadow-of-war": shadowOfWarArt,
};

export function gameArtFor(game: Pick<GameView, "id">): string | null {
  return GAME_ART_BY_ID[game.id] ?? null;
}
