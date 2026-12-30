# Domain update — `https://ellinify.remiservices.uk`

Added the production custom domain `https://ellinify.remiservices.uk` (Vercel) as the single
canonical site/catalog host.

## Changed

- Website/catalog defaults: `website/src/config.ts` and `scripts/catalog/lib.ts`
  `DEFAULT_SITE_URL` → `https://ellinify.remiservices.uk`.
- App config: `crates/ellinify-core/src/config.rs` `DEFAULT_SITE_URL` →
  `https://ellinify.remiservices.uk`; `DEFAULT_CATALOG_URL` →
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json`; mock/api and UI tests updated.
- Catalog schemas: `catalog/schema/*.json` `$id` → new domain; Rust schema test updated.
- Tauri bundle homepage → `https://ellinify.remiservices.uk/`.
- CI catalog job builds/asserts `site_url=https://ellinify.remiservices.uk`;
  workflow validation test updated.
- Brand source `assets/brand/og-image.svg` text updated. `website/public/brand/og-image.png`
  already uses the newer owl artwork (no domain text), so it was left unchanged.
- Docs/config references updated: README, STATUS, VERIFICATION, AGENTS, PLAN, SECURITY,
  `docs/{architecture,catalog-authoring,ci,release,security,tauri,website-deploy,adr/0002,adr/0003}`.
  GitHub `catalog` Release asset is documented as a mirror.

## Verification

- `SOURCE_DATE_EPOCH=1798416000 bun run site:test` → build ok; **73 website tests pass**;
  `verify_site ok: 6 pages, 80 internal links, 59 local resources, 9 assets, 2 games / 2 mods,
  2 payloads verified (sha256 + size)`.
- Built site check: canonical `https://ellinify.remiservices.uk/`, `robots.txt` sitemap
  `https://ellinify.remiservices.uk/sitemap.xml`, catalog `site_url`
  `https://ellinify.remiservices.uk`.
- `bun run test:scripts` → **62 pass / 0 fail** (494 expects).
- `bun run typecheck` → pass; `bun run test:ui` → **338 pass / 0 fail** (19 files);
  `bun run build:web` → pass.
- `cargo fmt --all --check` → pass; `cargo clippy --workspace --all-targets -- -D warnings` →
  pass.
- `cargo test --workspace --locked` → one unrelated failure in
  `catalog_repo::real_source_games_match_the_contract` (concurrent edit changed
  `catalog/games/shadow-of-mordor-goty.json` title to `Middle-earth™: Shadow of Mordor™` while
  the test expects the GOTY suffix); all other tests passed. Not caused by the domain change.

## Operator notes

- Redeploy Vercel (push the changes) so the production build switches from
  `https://ellinify.vercel.app` to `https://ellinify.remiservices.uk` for canonical/OG/robots and
  catalog `site_url`; the deployment checked before this change still served `vercel.app`.
- The GitHub `catalog` Release asset was not re-uploaded here because catalog sources are being
  edited concurrently; refresh it after catalog changes with
  `gh release upload catalog dist/catalog/v1/catalog.json --clobber`.
