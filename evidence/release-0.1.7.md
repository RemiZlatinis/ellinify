# Release v0.1.7 — evidence

Date: 2026-12-30 · Base: v0.1.6 (`772f0c7` / docs `21392df`) + library UX/update-system overhaul.

## What ships
- **Library UI (Steam-style):** poster grid with official Steam portrait cover art
  (`assets/games/shadow-of-mordor-cover.jpg`, `shadow-of-war-cover.jpg`); tiles show cover, title and
  status only (+ «Νέα έκδοση» badge when an update is available). Path, source, folder change,
  candidate list, platform/store chips and actions live on the game detail page.
- **Automatic language-pack updates:** `bun run catalog:sync` polls the latest GitHub Release of
  each language-pack repo (derived from the mod's `payload.url`), verifies the release zip asset
  (GitHub digest/size, zip `payload/SHA256SUMS`, release `SHA256SUMS`, `BUILD-INFO.json`), and
  updates `catalog/payloads/index.json` + mod source JSON (version, released_at, payload archive/url,
  changelog). `.github/workflows/catalog-sync.yml` runs every 30 min / `workflow_dispatch`, runs the
  full gate, commits/pushes catalog updates (Vercel redeploys) and refreshes the `catalog` release
  mirror.
- **Catalog synced to mod v0.3.0** for both games from `v0.3.0` language-pack releases.
- **Package payload zips supported:** the Rust extractor and TS validators/fetchers accept full
  package zips with payload files under `payload/` (extra package files ignored, never extracted)
  as well as flat payload zips. Runtime limits + per-file size/SHA-256 checks unchanged.

## Verification
- E2E update proof (real network + real catalog): installed both games with the previous published
  catalog (`0.2.0`) into fake game dirs via `ellinify-cli install`; running `status` against the new
  built catalog (`0.3.0`) reported `update_available` for both games (`installedVersion: 0.2.0`,
  catalog version `0.3.0`); running `install` again updated both to `0.3.0` with `check.ok: true`
  (real 0.3.0 package zip download + extraction).
- Visual check (dev server, mock data): poster grid at 1280px and 480px; update-available state
  shows «Νέα έκδοση 0.3.0» badge + amber pill + «Ενημερώσεις» banner + nav counter.
- `bun run catalog:sync` second run: up to date, no file changes.

## Gates (run locally before tagging)
- `bun run check` — PASS: payloads:fetch (0.3.0 zips verified), cargo fmt/clippy clean,
  Rust 351 tests, typecheck, UI 390 tests, scripts 249 tests (incl. new `sync.test.ts`),
  web build, catalog validate/build, payloads verify, site typecheck/build, site 115 tests +
  `verify_site` ok (2 payloads verified 0.3.0).
- Catalog sync on 0.3.0 (`bun run catalog:sync`): up-to-date, idempotent.

## Release flow (to fill after publish)
- Pending.
