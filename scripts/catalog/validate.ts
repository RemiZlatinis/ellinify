import { validateCatalog } from "./lib.ts";

function parseRoot(argv: readonly string[]): string | undefined {
  let root: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--root") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error("missing value for --root");
      i += 1;
      root = value;
      continue;
    }
    if (arg !== undefined && arg.startsWith("--root=")) {
      root = arg.slice("--root=".length);
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return root;
}

try {
  const root = parseRoot(process.argv.slice(2));
  const result = validateCatalog(root);
  if (!result.ok) {
    console.error(`catalog:validate failed (${result.errors.length} errors):`);
    for (const error of result.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  const { games, mods, payloads, payloadFiles } = result.counts;
  console.log(
    `catalog:validate ok: ${games} games, ${mods} mods, ${payloads} payloads (${payloadFiles} payload files)`,
  );
} catch (error) {
  console.error(`catalog:validate failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
