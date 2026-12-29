export type View =
  | { name: "library" }
  | { name: "game"; gameId: string }
  | { name: "settings" }
  | { name: "about" };
