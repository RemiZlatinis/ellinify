import { buildCatalog, checkCatalogOutputs, parseBuildArgs } from "./lib.ts";

try {
  const args = parseBuildArgs(process.argv.slice(2));
  if (args.check) {
    const result = checkCatalogOutputs({
      siteUrl: args.siteUrl,
      generatedAt: args.generatedAt,
    });
    if (!result.ok) {
      console.error("catalog:build --check failed:");
      for (const error of result.errors) console.error(`  - ${error}`);
      process.exit(1);
    }
    console.log("catalog:build --check ok");
  } else {
    const catalog = buildCatalog({
      siteUrl: args.siteUrl,
      generatedAt: args.generatedAt,
    });
    const modCount = catalog.games.reduce((sum, game) => sum + game.mods.length, 0);
    console.log(
      `catalog:build ok: ${catalog.games.length} games, ${modCount} mods, site_url=${catalog.site_url}, generated_at=${catalog.generated_at}`,
    );
  }
} catch (error) {
  console.error(`catalog:build failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
