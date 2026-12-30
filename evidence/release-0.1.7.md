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

## Release flow (executed 2026-12-30)
- Commit `f2805f4`, tag `v0.1.7` pushed to `main`.
- CI run 52823150777 success (web, catalog, rust, tauri, windows-smoke, site);
  Release run 52823155406 success (Linux deb/rpm/AppImage + Windows NSIS smoke,
  `SHA256SUMS.txt`, draft release); catalog-sync `workflow_dispatch` run 52823283251 success
  (up to date, no-op).
- All 4 downloaded release assets verified with `sha256sum -c SHA256SUMS.txt` (all OK) before
  publishing: deb `be8bce35…`, AppImage `5cbc03b6…`, rpm `6c07a476…`, exe `e761af15…`.
- Published: <https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.7>
- Site deploy verified live: `https://ellinify.remiservices.uk/catalog/v1/catalog.json` serves mod
  `0.3.0` for both games; local mirror downloads match catalog sizes (4,237,652 B SoM /
  19,964,811 B SoW); `github.com/.../releases/download/catalog/catalog.json` refreshed.
- AUR: `ellinify-bin 0.1.7-1` pushed to `ssh://aur@aur.archlinux.org/ellinify-bin.git`
  (AUR commit `47e3b88`, via jump host `main`); deb sha256 taken from the verified
  `SHA256SUMS.txt`; `LICENSE` / icon hashes unchanged; `bun test scripts/release/aur.test.ts`
  6/6 pass; AUR HEAD verified via `git ls-remote` (RPC cache lagged at 0.1.6-1 at evidence time).
