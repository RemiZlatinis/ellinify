import { useContext } from "react";
import type {
  GameInstallView,
  GameView,
  InstallProgressEvent,
  InstallStateView,
  ModView,
} from "@/lib/contracts";
import { AppStateContext, type AppStateContextValue } from "./context";

export function useApp(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useApp must be used within AppStateProvider");
  }
  return ctx;
}

export interface UseGameResult extends AppStateContextValue {
  game: GameView | null;
  mod: ModView | null;
  /** Install location view for this game (the `install` action stays on the context). */
  installLocation: GameInstallView | null;
  installState: InstallStateView | null;
  /** Progress filtered to this game, or null when another game is installing. */
  progress: InstallProgressEvent | null;
  installing: boolean;
  restoring: boolean;
  checking: boolean;
  updatingFolder: boolean;
}

/** Convenience selector for one game: game/mod view + busy flags + all actions. */
export function useGame(gameId: string): UseGameResult {
  const ctx = useApp();
  const game = ctx.state?.games.find((item) => item.id === gameId) ?? null;
  const mod = game?.mods[0] ?? null;
  const installState = mod?.installState ?? null;
  const progress = ctx.progress && ctx.progress.gameId === gameId ? ctx.progress : null;
  return {
    ...ctx,
    game,
    mod,
    installLocation: game?.install ?? null,
    installState,
    progress,
    installing: ctx.installingGameId === gameId,
    restoring: ctx.restoringGameId === gameId,
    checking: ctx.checkingGameId === gameId,
    updatingFolder:
      ctx.updatingFolderGameId === gameId || ctx.pickingFolderGameId === gameId,
  };
}
