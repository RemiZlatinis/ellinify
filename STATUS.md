# Status — Ellinify (v0.2.0 mods/styles/update system, final gate)

Date: 2026-12-29 · App version `0.1.0`, catalog mods `0.2.0` (styles `full` + `subtitles`).
Final evidence: [`evidence/rc/summary.json`](evidence/rc/summary.json) (run
`2026-12-29T20:05:36Z` → `20:12:54Z`), [`evidence/final/fresh-check-v020.log`](evidence/final/fresh-check-v020.log),
[`evidence/parity/results.json`](evidence/parity/results.json), [`evidence/E3.md`](evidence/E3.md).

**RC gate: 21/21 steps PASS, 0 FAIL, 0 skipped.** Fresh `bun run check` from deleted generated
dirs + deleted payload cache (re-downloaded zips from GitHub Releases) also PASS.

## Done

| Area | State | Evidence / notes |
|---|---|---|
| Core engine (styles, style switching, backup/restore, archive, legacy) | Implemented; fmt/clippy clean; **275 Rust tests pass, 0 failed, 0 ignored (38 suites)** | `evidence/rc/03-cargo-test.log`; style-preservation bug in API update path fixed (`install_mod`/CLI without `--style` now preserves installed style) with CLI regression test |
| API + internal CLI (`--style`) | Implemented & tested | CLI real-payload E2E over HTTP catalog with **real GitHub Releases downloads** for both games: install `--style full` (check 9 items), switch `--style subtitles` (check 9 items), reinstall without `--style` preserves subtitles idempotently (zero tree byte changes), restore byte-identical original (`evidence/rc/18-cli-e2e-http-catalog.log`) |
| Catalog v0.2.0 | Complete & verified | `catalog:validate` 2 games/2 mods/2 payloads (11 files); payload zips fetched from independent mod repo GitHub Releases (`shadow-of-mordor-greek-0.2.0.zip` sha `a1ea3b…`, 4,190,229 B; `shadow-of-war-greek-0.2.0.zip` sha `e24ddd…`, 19,930,416 B); built catalog `payload.url` external GitHub Releases; deterministic local build sha256 `9f2895d0638a6db64d2e19f1d1a0f9850355b1e70e1fe3d976d42f0741f0de3f` |
| Payload pipeline | Complete; tested | `payloads:fetch` downloads/verifies 2 zips from GitHub Releases (or `ELLINIFY_PAYLOAD_CACHE`); `payloads:verify` 2 payloads/11 files pass; zips gitignored |
| Legacy parity (v0.2.0 mods + styles) | Complete; PASS | **14/14 scenarios, 186/186 checks, 0 diffs** vs current legacy Python installers from the two mod repos; covers SoM/SoW full+subtitles, style switches, archive full+subtitles, reinstall, restore untouched/partial, preflight, legacy v0.2 detect/restore, v0.1 manifest compatibility |
| React app UI | Complete; tested | `typecheck` PASS; `build:web` PASS; **Vitest 19 files / 288 tests PASS** (style picker/switching, startup catalog refresh, per-game update, «Ενημέρωση όλων», partial-failure/retry, update badge); `src-tauri` shell updated for `style` arg (not compiled locally) |
| Website (Astro, Greek) | Complete; built & verified | `site:typecheck` PASS; `site:build` PASS; `site:test` PASS (69 tests + `verify_site ok`: 6 pages, 72 internal links, 29 resources, 7 assets, 2 games/2 mods, 2 payloads sha256+size; external GitHub payload URLs + local mirrors) |
| Scripts/tooling/release verifier | Complete; tested | `test:scripts` **61 passed / 0 failed** (6 files, 489 expects; incl. release verifier 7 helper tests, parity 6 tests, CI workflow tests); `scripts/release/verify_rc.ts` 21/21 steps PASS |
| CI/workflows/issue templates | Updated & statically validated | CI fetches payloads before tests/verify/catalog/site; catalog job checks v0.2.0 styles+GitHub payload URLs; issue template contact link points at real GitHub request form |
| Docs & evidence | Updated | README/STATUS/VERIFICATION/CONTRIBUTING/SECURITY/THIRD_PARTY_NOTICES, docs/* (architecture, install-engine, catalog-authoring, security, testing, tauri, website-deploy, release, ci, cli, ux-copy, parity-report), ADRs; `evidence/E3.md`; `evidence/rc/*`; `evidence/final/fresh-check-v020.log` |

## Pending (operator / by design)

1. **Publish the catalog release asset** (coordinator after final build): upload
   `dist/catalog/v1/catalog.json` as `catalog.json` on the `catalog` release of
   `RemiZlatinis/ellinify` so the app default URL resolves:
   `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`.
2. **Build/publish desktop bundles (including Linux AppImage):** no `.AppImage`/`.deb`/`.rpm`/NSIS
   artifact exists in this workspace yet; the coordinator builds the AppImage/bundles separately
   (`bun run tauri build` or the release workflow) and updates final verification. Website
   `LINUX_DOWNLOAD_URL` currently points at `releases/latest/download/Ellinify_0.1.0_amd64.AppImage`;
   update if app version/asset names change.
3. **Windows build/signing + code signing:** Tauri shell not compiled locally; Windows runtime not
   executed. Unsigned builds (SmartScreen warning expected); signing deferred. GitHub CI/release
   workflows not run here; repository needs `contents: write` token permission and `game-request`
   label.
4. **In-game confirmation still pending** for both games and both styles (`full`/`subtitles`);
   verified only on simulated game folders. Keep catalog/site copy honest.
5. **Optional website custom domain:** website `DEFAULT_SITE_URL` fallback is
   `https://ellinify.example` for local builds; set `ELLINIFY_SITE_URL` and rebuild if hosting the
   optional static site on a custom domain. Repo/issue/catalog URLs already use
   `https://github.com/RemiZlatinis/ellinify`; payload URLs point at the mod repo releases.
   `WINDOWS_DOWNLOAD_URL`/`LINUX_DOWNLOAD_URL` in `website/src/config.ts` may be updated once
   release assets exist.

## Not implemented / by design

- GOG/Epic/Heroic detection (GOG reserved; manual folder works); additional mods per game; macOS
  build; binary app auto-updater (catalog/translation updates and style switching are in-app;
  binaries update via GitHub Releases downloads).
- Legacy `_greek_mod_backup` **archive-mode** restore (overlay restore works for v0.1 and v0.2;
  legacy archive restore is refused with `RESTORE_REFUSED`).

## Accepted residual risks (documented, non-blocking)

HTTP catalog/payload redirects ≤5 hops without per-hop re-validation; catalog cache has no TTL
(refresh at app startup, offline fallback); TOCTOU with concurrent local writers; trusted local
catalog/settings/env overrides; mock mode forceable via `?mock=1`/localStorage; pinned payload
hashes in catalog protect against a swapped mod release asset unless the catalog itself is
compromised (app signing is the missing trust anchor). See `docs/security.md`.

## Honest environment limits (not claimed as tested)

- Tauri shell (`src-tauri`) **not compiled locally** (no `pkg-config`/webkit2gtk/gtk3 dev libs,
  no sudo); only static review + CI config; no app bundles/installers/AppImage produced here.
- **Windows not executed**; no real Steam/game folder touched; **no real game launch**.
- CI/release workflows **not run** on GitHub Actions; release assets/catalog asset/signing not
  published here.
