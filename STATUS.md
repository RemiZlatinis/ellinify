# Status — Ellinify (v0.3.0 mods/styles + auto-synced updates)

Date: 2026-12-30 · App version `0.1.8` (released) · catalog mods `0.3.0` (styles `full` + `subtitles`).

**v0.1.8 — archive-mode update fix (2026-12-30, released):** updating a game installed in Shadow
of Mordor's archive mode failed with `BACKUP_EXISTS` because updates defaulted to overlay mode.
`install_mod` now preserves the installed mode when no explicit mode is given, so «Ενημέρωση όλων»
and the game-page update CTA work for both overlay and archive installs. See
[`evidence/release-0.1.8.md`](evidence/release-0.1.8.md).

**v0.1.7 — Steam-style library + automatic update sync (2026-12-30, released):** the library is now a
Steam-like poster grid (portrait cover art, title and status only); path, folder chooser, chips and
actions live on each game's page. Language-pack updates are handled automatically: language packs
publish GitHub Releases (`vX.Y.Z` + `<payload-id>-<version>.zip`, flat or package `payload/` layout),
`bun run catalog:sync` + the scheduled `catalog-sync` workflow update the catalog sources, run the
full gate, push to `main` (Vercel redeploys) and refresh the `catalog` mirror. The catalog was
synced to mod `0.3.0`; the runtime accepts package payload zips. See
[`evidence/release-0.1.7.md`](evidence/release-0.1.7.md).

**v0.1.6 — library grid + visible update check (2026-12-30, released):** games are now a card grid with
bundled Steam banner artwork; the catalog is re-checked in the background at startup (visible
«Έλεγχος ενημερώσεων…») and the header «Έλεγχος ξανά» now refreshes the catalog too, so available
translation updates show immediately (amber pill + «Νέα έκδοση» badge + update-all banner).
Bundled banners are fair-use identification art (`assets/games/NOTICE.md`). See
[`evidence/release-0.1.6.md`](evidence/release-0.1.6.md).

**v0.1.5 — refinement merge (2026-12-30, released):** reviewed and merged 30 refinement PRs
(#2–#31) plus the theme-color refresh (#32): website accessibility/copy/JS, app dialog a11y,
Greek copy consistency, state-race and focus fixes, lazy route loading, Rust core hardening
(paths, install/restore, archive/LTAR, detection/settings) with new integration tests, catalog
and payload pipeline hardening, CI caching/permissions, QA scripts (repo hygiene, static audit,
Greek copy lint), and docs sweep. All reviewer follow-up fixes applied on merge; full local gate
passes (see [`evidence/release-0.1.5.md`](evidence/release-0.1.5.md)).

**Distribution (2026-12-30):** AUR package `ellinify-bin` published at
<https://aur.archlinux.org/packages/ellinify-bin> — `0.1.3-1` initial upload (AUR commit
`d627801`), `0.1.3-2` (AUR commit `3588eda`) fixing blurry HiDPI hicolor icons from Tauri's
bundler layout (`evidence/icon-fix.md`), and `0.1.4-1` (AUR commit `ffb38cf`) with the v0.1.4
release, `0.1.5-1` (AUR commit `663b6bf`) with the v0.1.5 release, `0.1.6-1`
(AUR commit `0d19e99`) with the v0.1.6 release, `0.1.7-1` (AUR commit `47e3b88`) with the
v0.1.7 release, and `0.1.8-1` (AUR commit `eff9053`) with the v0.1.8 release. Bundles now ship exact scale-1 PNG sizes via `scripts/brand/build_icons.ts`; the AUR
package adds matching scale-2 hicolor dirs. Arch container build/namcap evidence in
[`evidence/aur-packaging.md`](evidence/aur-packaging.md).
Website has a `/download/` page and a smart platform selector on the hero/CTA (Windows
installer, Linux AppImage, Linux `.deb`, Arch AUR) with no-JS fallback; header/footer links,
sitemap, Vercel redirect, README and tests updated (`evidence/downloads-distribution.md`).

**v0.1.4 — fast startup + hero refresh + HiDPI icons (2026-12-30, released):** merged PR #1
(`b2ad1f6`) with fast archive-mode state detection and cached explicit SHA-256 verification;
refreshed homepage hero with translation-style panel (`91950e5`); exact 16–256px HiDPI icons
from `icon-1024.png` plus AUR hicolor fix (`504d9df`). Local `bun run check` PASS (285 Rust, 343
UI, 76 scripts, 77 site); `verify_rc` 21/21 PASS. CI run 52754699617 passed all 8 jobs; release
workflow run 52754741085 succeeded; `v0.1.4` published as Latest `2026-12-30T13:05:35Z`; live
site shows v0.1.4 links; AUR `ellinify-bin 0.1.4-1` pushed. Details:
[`evidence/release-0.1.4.md`](evidence/release-0.1.4.md).

**v0.1.3 — Windows readiness (2026-12-30, released):** Greek branded NSIS installer
(`nsis-greek.nsh` + icon + uninstall hook), `restart_as_admin` command + «Άνοιξε ως διαχειριστής»
button on `GAME_DIR_NOT_WRITABLE`, `\\?\` path normalization, website Windows download button +
SmartScreen/contact note (`remizlatinis@gmail.com`), `windows-smoke` CI/release smoke test (silent
install → launch → app dirs → silent uninstall), cached-state background refresh, CI flake fixes.
Local `bun run check` PASS (280 Rust, 343 UI, 69 scripts, 73 site). CI run 52735876394 passed all
8 jobs including first real Windows smoke; release workflow run 52736943723 succeeded; `v0.1.3`
published as Latest `2026-12-30T11:14:30Z`; live site updated with both v0.1.3 links. Details:
[`evidence/release-0.1.3.md`](evidence/release-0.1.3.md). Only remaining Windows step: manual
Windows 10/11 QA pass ([`docs/windows-build.md`](docs/windows-build.md)). Code signing skipped
for now (early-stage; optional future).

**v0.1.2 «Off-Black · Teal» (2026-12-30, released):** user selected theme 06 from
`docs/theme-lab/`; app + website updated to neutral `#141414` blacks with owl logo
teal `#2CB9D2` / amber `#EBB361` / coral `#E67052` / olive `#98B172` / cream `#F4ECDB`; OG image
regenerated. Version `0.1.2` bumped across manifests/lockfiles/UI/website link; local
`bun run check` PASS (279 Rust, 338 UI, 65 scripts, 73 site; log
`evidence/theme06-release-check.log`). GitHub release `v0.1.2` published as Latest with Linux
`.deb`/`.rpm`/`.AppImage`, Windows `.exe`, `SHA256SUMS.txt`; AppImage (`85,428,728` B, sha256
`b88b54f10ed5361f9f1e21589a840a624233bfa0cacdd499ae7fe7f944d115f9`) smoke-tested natively under
Xvfb; local `release/` refreshed and Vercel live site verified with the new palette/download link.
Details: [`evidence/release-0.1.2.md`](evidence/release-0.1.2.md).

**Windows readiness:** shipped in `v0.1.3` (see above). Details/evidence:
[`evidence/windows-readiness.md`](evidence/windows-readiness.md),
[`docs/windows-build.md`](docs/windows-build.md). Remaining operator-only step: manual Windows
10/11 QA on a real PC/VM.
Final evidence: [`evidence/rc/summary.json`](evidence/rc/summary.json) (run
`2026-12-29T20:05:36Z` → `20:12:54Z`), [`evidence/final/fresh-check-v020.log`](evidence/final/fresh-check-v020.log),
[`evidence/parity/results.json`](evidence/parity/results.json), [`evidence/E3.md`](evidence/E3.md).

**RC gate: 21/21 steps PASS, 0 FAIL, 0 skipped.** Redesign (2026-12-30): dark "Aegean Night" theme, new Nano Banana 3 logo, GFS Didot + Commissioner fonts, new AppImage sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4` (90,438,136 B) uploaded to v0.1.0 release (`evidence/appimage-release.md` addendum). UI 338 tests / site 69 tests / scripts 61 pass. Fresh `bun run check` from deleted generated
dirs + deleted payload cache (re-downloaded zips from GitHub Releases) also PASS.

**v0.1.1 release prep (2026-12-30):** app version bumped to `0.1.1`; website download link and
JSON-LD updated; docs/tests aligned. Full `bun run check` passes (279 Rust tests, 338 UI, 62
scripts, 73 site, 6-page site build/verify, catalog validate/build, payloads verify); evidence in
[`evidence/release-prep-0.1.1.md`](evidence/release-prep-0.1.1.md). Tag/push `v0.1.1` and release
workflow draft build remain operator steps; v0.1.1 assets are not built locally yet.

## Done

| Area | State | Evidence / notes |
|---|---|---|
| Core engine (styles, style switching, backup/restore, archive, legacy) | Implemented; fmt/clippy clean; **275 Rust tests pass, 0 failed, 0 ignored (38 suites)** | `evidence/rc/03-cargo-test.log`; style-preservation bug in API update path fixed (`install_mod`/CLI without `--style` now preserves installed style) with CLI regression test |
| API + internal CLI (`--style`) | Implemented & tested | CLI real-payload E2E over HTTP catalog with **real GitHub Releases downloads** for both games: install `--style full` (check 9 items), switch `--style subtitles` (check 9 items), reinstall without `--style` preserves subtitles idempotently (zero tree byte changes), restore byte-identical original (`evidence/rc/18-cli-e2e-http-catalog.log`) |
| Catalog v0.2.0 | Complete & verified | `catalog:validate` 2 games/2 mods/2 payloads (11 files); payload zips fetched from independent mod repo GitHub Releases (`shadow-of-mordor-greek-0.2.0.zip` sha `a1ea3b…`, 4,190,229 B; `shadow-of-war-greek-0.2.0.zip` sha `e24ddd…`, 19,930,416 B); built catalog `payload.url` external GitHub Releases; deterministic local build sha256 `9f2895d0638a6db64d2e19f1d1a0f9850355b1e70e1fe3d976d42f0741f0de3f` |
| Payload pipeline | Complete; tested | `payloads:fetch` downloads/verifies 2 zips from GitHub Releases (or `ELLINIFY_PAYLOAD_CACHE`); `payloads:verify` 2 payloads/11 files pass; zips gitignored |
| Legacy parity (v0.2.0 mods + styles) | Complete; PASS | **14/14 scenarios, 186/186 checks, 0 diffs** vs current legacy Python installers from the two mod repos; covers SoM/SoW full+subtitles, style switches, archive full+subtitles, reinstall, restore untouched/partial, preflight, legacy v0.2 detect/restore, v0.1 manifest compatibility |
| React app UI | Complete; tested | `typecheck` PASS; `build:web` PASS; **Vitest 19 files / 288 tests PASS** (style picker/switching, startup catalog refresh, per-game update, «Ενημέρωση όλων», partial-failure/retry, update badge); `src-tauri` shell updated for `style` arg and compiled locally for the AppImage build |
| Linux AppImage + live catalog | Built, tested natively, unsigned | `Ellinify_0.1.0_amd64.AppImage` (90,438,136 B, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`, max glibc `GLIBC_2.39`); local path `release/Ellinify_0.1.0_amd64.AppImage` + `release/SHA256SUMS` (gitignored); GitHub release asset `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.0/Ellinify_0.1.0_amd64.AppImage` (coordinator uploads right after this commit; HEAD 404 at evidence time). Tested natively under Xvfb with live GitHub catalog: fake Steam games detected, «Ενημέρωση όλων» clicked → both manifests `mod_version` `0.2.0`, style `full`, status `installed` (`evidence/appimage-release.md`, `evidence/appimage/`, `docs/screenshots/appimage-*.png`). Catalog now served at `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (Vercel build); GitHub mirror `releases/download/catalog/catalog.json` refreshed on catalog releases with `gh release upload catalog dist/catalog/v1/catalog.json --clobber`. App release unsigned. |
| Website (Astro, Greek) | Complete; built & verified | `site:typecheck` PASS; `site:build` PASS; `site:test` PASS (69 tests + `verify_site ok`: 6 pages, 72 internal links, 29 resources, 7 assets, 2 games/2 mods, 2 payloads sha256+size; external GitHub payload URLs + local mirrors) |
| Scripts/tooling/release verifier | Complete; tested | `test:scripts` **61 passed / 0 failed** (6 files, 489 expects; incl. release verifier 7 helper tests, parity 6 tests, CI workflow tests); `scripts/release/verify_rc.ts` 21/21 steps PASS |
| CI/workflows/issue templates | Updated & statically validated | CI fetches payloads before tests/verify/catalog/site; catalog job checks v0.2.0 styles+GitHub payload URLs; issue template contact link points at real GitHub request form |
| Docs & evidence | Updated | README/STATUS/VERIFICATION/CONTRIBUTING/SECURITY/THIRD_PARTY_NOTICES, docs/* (architecture, install-engine, catalog-authoring, security, testing, tauri, website-deploy, release, ci, cli, ux-copy, parity-report), ADRs; `evidence/E3.md`; `evidence/rc/*`; `evidence/final/fresh-check-v020.log`; `evidence/appimage-release.md` + `evidence/appimage/` + `docs/screenshots/appimage-*.png` |

## Pending (operator / by design)

1. **Manual Windows 10/11 QA (only remaining Windows step):** CI passed real silent
   install/launch/uninstall on `windows-latest` and release smoke passed for `v0.1.4`; run the
   real-PC checklist in [`docs/windows-build.md`](docs/windows-build.md) (Steam detection,
   restart-as-admin UAC, fake-game install/restore). Code signing remains optional future work.
2. **GitHub CI/release workflows:** CI run 52754699617 passed all 8 jobs including
   `windows-smoke`; release run 52754741085 succeeded; `v0.1.4` published and `SHA256SUMS.txt`
   verified.
3. **Website/catalog deployment:** live at `https://ellinify.remiservices.uk/` (Vercel custom
   domain), updated with v0.1.4 download links + SmartScreen/contact note, `/download/` page and
   smart selector verified live. Keep the GitHub `catalog` release mirror updated with
   `gh release upload catalog dist/catalog/v1/catalog.json --clobber`.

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

- **Linux AppImage built and tested natively** on Ubuntu 26.04 under Xvfb (fake Steam home,
  `libfuse2t64` FUSE execution, live GitHub catalog); the released `v0.1.2` AppImage was also
  launched natively under Xvfb with fake Steam games and the live catalog
  (`evidence/release-0.1.2.md`). glibc symbols up to `GLIBC_2.39` for the local v0.1.0 build;
  v0.1.2 bundles are built on CI runners (ubuntu-22.04). `.deb`/`.rpm`/NSIS bundles are not
  executed locally; Linux/Windows bundles are **unsigned**.
- **Windows not executed locally**; Windows runtime/registry/NSIS/UAC behavior covered by
  injected tests, static review, Windows CI (`rust`/`tauri`), the `windows-smoke` CI/release job
  (passed on `windows-latest` for `v0.1.4`), and the Greek NSIS local `makensis` check. A manual
  Windows 10/11 QA pass on a real PC/VM is still required. Automated gates use fake game folders
  only; in-game confirmation was done manually by the operator on real games. Signing skipped by
  early-stage decision.
