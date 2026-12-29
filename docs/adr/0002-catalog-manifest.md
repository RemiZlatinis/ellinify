# ADR 0002 — Manifest-driven catalog with committed, hashed payload zips

- Status: accepted
- Date: 2026-12-29

## Context

New supported games should be addable mostly through catalog data without UI changes, while
keeping the app safe: downloads must be verifiable, builds reproducible, tests offline-capable,
and the catalog curated by the author. The legacy Shadow of Mordor / Shadow of War payloads (~22 MB
combined) already exist and must be distributed without altering their bytes. The project has no
server backend; hosting is static website files.

## Decision

- Store **source entries** as strict JSON in the repo:
  `catalog/games/<game-id>.json` and `catalog/mods/<game-id>/<mod-id>.json`, validated by JSON
  Schema draft 2020-12 (`catalog/schema/source.schema.json`, `additionalProperties: false`) via
  Ajv in `scripts/catalog/validate.ts`, plus semantic validation (unique ids, refs, dates, payload
  index/zip content and hashes, safe recipe paths, config line/strategy rules, credits file).
- Package payloads as flat zip archives in **`catalog/payloads/`** with an index
  `index.json` (`schema_version: 1`, `payloads[]` with archive `sha256`/`size` and per-file
  `name`/`sha256`/`size`). The two current zips are built deterministically from the read-only
  legacy repo by `scripts/payloads/import_legacy.ts` (`bun run payloads:build`: sorted entries,
  fixed timestamp, level 9) and committed so CI/tests/site builds work offline. `payloads:verify`
  re-checks committed zips and index without the legacy repo.
- Build a **resolved catalog** with `scripts/catalog/build.ts` (`catalog:build`): resolves each
  mod's `payload` to `{url: "${site_url}/downloads/<archive>", sha256, size, files[]}`, sets
  `generated_at` (from `--generated-at` / `SOURCE_DATE_EPOCH` else UTC now), `app_min_version`,
  and `site_url` (`--site-url` > `ELLINIFY_SITE_URL` > default `https://ellinify.example`), then
  validates against `catalog.schema.json` and writes:
  `dist/catalog/v1/catalog.json`, `dist/downloads/*.zip`, `dist/checksums.sha256`,
  `website/public/catalog/v1/catalog.json`, `website/public/downloads/*.zip`,
  `website/src/generated/catalog.json`. `catalog:build --check` verifies outputs are current.
- The app loads the **built catalog** from its configured URL (`DEFAULT_CATALOG_URL`, overridable
  by settings/env/CLI) and validates it again in Rust (`catalog.rs`): schema version,
  `app_min_version ≤ app version`, unique ids, payload hashes/sizes/files, safe paths, recipe
  constraints. Remote catalogs require `https://` (loopback `http://` for dev) and may only use
  `http(s)` payload URLs; `file://` payload URLs are allowed only for local catalog files
  (CLI/tests). The built catalog and payloads are served from the static website origin.
- Keep the catalog author-curated and one mod per game (`greek-el`) in v1; versions are SemVer in
  the source mod JSON; archive file names carry the version and are treated as immutable.

## Consequences

- Adding a game/mod is mostly JSON + zip + validation; the committed catalog pipeline makes CI
  and offline tests reproducible and deterministic (fixed epoch support).
- The repo carries ~22 MB of payload zips; Git history grows when new versions are added. An
  alternative (hosting payloads on GitHub Releases and building URLs from there) fits the same
  built-catalog shape but requires changing the payload import/build inputs.
- Validation logic exists in both TypeScript (Ajv + semantics) and Rust (defense in depth); the
  two implementations must be kept aligned through shared schemas, contract tests, and the
  `catalog_repo` Rust tests that parse the real source files.
- Payload URLs embed the site origin; changing the domain requires rebuilding the catalog and
  shipping an app release with the new default catalog URL.
- New install layouts are not purely data-driven: recipe kinds/strategies/config paths and archive
  modes are fixed by the schema and Rust engine, so new layouts need engine/contract work.
- No server, database, accounts, or upload endpoint; game requests remain GitHub issues.
