# ADR 0002 — Manifest-driven catalog with GitHub-hosted, hashed payload zips

- Status: accepted (amended 2026-12-29 for v0.2.0 mods, styles, and GitHub Releases hosting;
  amended 2026-12-30 for site/catalog domain `https://ellinify.remiservices.uk`)
- Date: 2026-12-29

## Context

New supported games should be addable mostly through catalog data without UI changes, while
keeping the app safe: downloads must be verifiable, builds reproducible, tests work with real
payload files, and the catalog curated by the author. Earlier v0.1.0 kept the two legacy payload
zips committed in this repository (~22 MB) and hosted catalog/payloads on the static site. For
v0.2.0 the translations moved to dedicated mod repositories
(`RemiZlatinis/shadow-of-mordor-greek-language-pack`,
`RemiZlatinis/shadow-of-war-greek-language-pack`) with their own installers and GitHub Releases;
mods now expose two styles (`full`, `subtitles`). The project still has no server backend.

## Decision

- Store **source entries** as strict JSON in the repo:
  `catalog/games/<game-id>.json` and `catalog/mods/<game-id>/<mod-id>.json`, validated by JSON
  Schema draft 2020-12 (`catalog/schema/source.schema.json`, `additionalProperties: false`) via
  Ajv in `scripts/catalog/validate.ts`, plus semantic validation (unique ids, refs, dates, payload
  index/zip content and hashes, safe recipe paths, unique styles and per-style files, config
  line/strategy rules, credits file). v0.2.0 mod JSON carries `recipe.styles[]` and `payload.url`.
- **Payload zips are hosted in the independent mod repositories' GitHub Releases** (tag `v0.2.0`):
  `shadow-of-mordor-greek-0.2.0.zip` and `shadow-of-war-greek-0.2.0.zip`. They are **not
  committed** here: `catalog/payloads/*.zip` is gitignored and downloaded by
  `bun run payloads:fetch` (`scripts/payloads/fetch.ts`, `PAYLOAD_SOURCES` pins archive URL,
  sha256/size, and per-file sha256/size; optional `ELLINIFY_PAYLOAD_CACHE`). The committed
  `catalog/payloads/index.json` mirrors the same metadata; `bun run payloads:verify` validates the
  index and downloaded zips. The zips are flat archives at the root with the same safety/extraction
  limits.
- Build a **resolved catalog** with `scripts/catalog/build.ts` (`catalog:build`): resolves each
  mod's `payload` to `{url, sha256, size, files[]}` using the source `payload.url` when present
  (current mods: GitHub Releases URLs), else `${site_url}/downloads/<archive>`; sets
  `generated_at` (from `--generated-at` / `SOURCE_DATE_EPOCH` else UTC now), `app_min_version`, and
  `site_url` (`--site-url` > `ELLINIFY_SITE_URL` > default `https://ellinify.remiservices.uk`), then
  validates against `catalog.schema.json` and writes:
  `dist/catalog/v1/catalog.json`, local mirror zips `dist/downloads/*.zip`,
  `dist/checksums.sha256`, `website/public/catalog/v1/catalog.json`,
  `website/public/downloads/*.zip`, `website/src/generated/catalog.json`.
  `catalog:build --check` verifies outputs are current.
- Serve the built catalog from the production static site at
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (Vercel custom domain; rebuilt on
  deploy). This is `DEFAULT_CATALOG_URL` in `crates/ellinify-core/src/config.rs` (overridable by
  settings / `ELLINIFY_CATALOG_URL` / CLI). Mirror the built catalog as the **`catalog.json`
  asset on the Ellinify `catalog` GitHub Release**:
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`. The app
  checks the catalog at startup and exposes per-game one-click updates and «Ενημέρωση όλων»;
  installed style is preserved on update.
- The app validates the **built catalog** again in Rust (`catalog.rs`): schema version,
  `app_min_version ≤ app version`, unique ids, payload hashes/sizes/files, safe paths, style
  constraints, recipe constraints. Remote catalogs require `https://` (loopback `http://` for dev)
  and may only use `http(s)` payload URLs; `file://` payload URLs are allowed only for local
  catalog files (CLI/tests).
- Keep the catalog author-curated and one mod per game (`greek-el`) in v1; versions are SemVer in
  the source mod JSON (current `0.2.0`); archive file names carry the version and are immutable.

## Consequences

- Adding/updating a game/mod is mostly JSON + release asset + validation; the catalog pipeline is
  deterministic (fixed epoch support) and CI/site builds fetch payloads from GitHub Releases (or a
  warm `ELLINIFY_PAYLOAD_CACHE`).
- The app repository no longer grows with ~22 MB payload zips per version; payload bytes live in
  the mod repositories and are pinned by SHA-256 in both `PAYLOAD_SOURCES`/`index.json` and the
  built catalog. The static site still carries a copied mirror of the zips in `website/dist` for
  direct downloads/fallback, while catalog `payload.url` remains the immutable GitHub Releases URL.
- Validation logic exists in both TypeScript (Ajv + semantics) and Rust (defense in depth); the
  two implementations must be kept aligned through shared schemas, contract tests, and the
  `catalog_repo` Rust tests that parse the real source files.
- The catalog release asset and mod release assets are published by the operator/coordinator;
  changing the default catalog URL requires an app release.
- New install layouts are not purely data-driven: recipe kinds/strategies/config paths and archive
  modes are fixed by the schema and Rust engine, so new layouts need engine/contract work.
- No server, database, accounts, or upload endpoint; game requests remain GitHub issues.
