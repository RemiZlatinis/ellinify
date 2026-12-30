# Verification — Ellinify (v0.2.0 mods/styles/update system)

Date: 2026-12-29 (run started `2026-12-29T20:05:36Z`, finished `2026-12-29T20:12:54Z`, duration
438,521 ms). This file records the app `0.1.0` RC gate; app `0.1.1` release prep (version bump,
download link and docs) is verified in [`evidence/release-prep-0.1.1.md`](evidence/release-prep-0.1.1.md).
App `0.1.2` («Off-Black · Teal» theme 06, rebuilt Linux/Windows release assets, live site check)
is verified in [`evidence/release-0.1.2.md`](evidence/release-0.1.2.md) and
[`evidence/theme06-release-check.log`](evidence/theme06-release-check.log).
Verifier: E3 (release engineering update & final gate) · App version `0.1.0` · Catalog mods
`0.2.0` (`full` + `subtitles`)
Automation: `bun run scripts/release/verify_rc.ts` → **21/21 steps PASS, 0 FAIL, 0 skipped**
Evidence: [`evidence/rc/summary.json`](evidence/rc/summary.json), per-step logs in
[`evidence/rc/`](evidence/rc/) (plus console capture
[`evidence/rc/verify-rc-console.log`](evidence/rc/verify-rc-console.log)), parity output in
[`evidence/parity/`](evidence/parity/), fresh check in
[`evidence/final/fresh-check-v020.log`](evidence/final/fresh-check-v020.log), handoff in
[`evidence/E3.md`](evidence/E3.md). Historical v0.1.0 audit context remains in
[`docs/qa-report.md`](docs/qa-report.md) and [`docs/resolution-log.md`](docs/resolution-log.md).

## Environment

- OS: Linux 7.0.0-56-generic x64 (Ubuntu 26.04 container), 12 CPUs.
- Toolchain: `bun 1.4.3`, `node v26.14.0`, `python3 3.14.4`, `git 2.53.0`,
  `rustc 1.101.0 (4fe83d837 2026-12-22)`, `cargo 1.101.0`, `rustfmt 1.12.0`, `clippy 0.1.101`.
- Rust lives in `$HOME/.cargo/bin`; verifier prepends it to `PATH` for child processes.
- Fixed build inputs: `SOURCE_DATE_EPOCH=1798416000` (catalog
  `generated_at=2026-12-28T00:00:00Z`), `ELLINIFY_SITE_URL=http://127.0.0.1:8787`, local static
  server on `127.0.0.1:8787`.
- Current catalog payloads are **not committed**: `payloads:fetch` downloads them from the mod
  repositories' GitHub Releases. Built catalog `payload.url` stays the external pinned GitHub
  Releases URL; the built site carries a local `downloads/` mirror.

## Results table

| # | Gate / step | Result | Key output / counts | Evidence |
|---|---|---|---|---|
| 00 | Environment probe, frozen install, GitHub release asset probe | PASS | versions above; `bun install --frozen-lockfile` exit 0; HEAD both mod release assets HTTP 200 with content-length 4,190,229 / 19,930,416 | [`00-environment-install.log`](evidence/rc/00-environment-install.log) |
| 01 | `cargo fmt --all --check` | PASS | exit 0 | [`01-cargo-fmt.log`](evidence/rc/01-cargo-fmt.log) |
| 02 | `cargo clippy --workspace --all-targets -- -D warnings` | PASS | exit 0 | [`02-cargo-clippy.log`](evidence/rc/02-cargo-clippy.log) |
| 03 | `cargo test --workspace --locked` | PASS | 38 suites: **275 passed, 0 failed, 0 ignored** | [`03-cargo-test.log`](evidence/rc/03-cargo-test.log) |
| 04 | `bun run typecheck` (app TS) | PASS | exit 0 | [`04-app-typecheck.log`](evidence/rc/04-app-typecheck.log) |
| 05 | `bun run test:ui` (Vitest) | PASS | 19 files, **288 tests passed** | [`05-test-ui.log`](evidence/rc/05-test-ui.log) |
| 06 | `bun run test:scripts` (Bun tests) | PASS | 6 files, **61 passed, 0 failed** (489 expects; includes release verifier 7, parity 6, CI workflow tests) | [`06-test-scripts.log`](evidence/rc/06-test-scripts.log) |
| 07 | `bun run build:web` (Vite) | PASS | exit 0; `dist/index.html` built | [`07-build-web.log`](evidence/rc/07-build-web.log) |
| 08 | `bun run payloads:fetch` | PASS | verifies/caches both v0.2.0 zips from GitHub Releases; sha256/size match | [`08-payloads-fetch.log`](evidence/rc/08-payloads-fetch.log) |
| 09 | `bun run payloads:verify` | PASS | `2 payloads (11 files), zips verified` | [`09-payloads-verify.log`](evidence/rc/09-payloads-verify.log) |
| 10 | `bun run catalog:validate` | PASS | `2 games, 2 mods, 2 payloads (11 payload files)` | [`10-catalog-validate.log`](evidence/rc/10-catalog-validate.log) |
| 11 | `catalog:build --site-url http://127.0.0.1:8787` (fixed epoch) | PASS | catalog sha256 `9f2895d0638a6db64d2e19f1d1a0f9850355b1e70e1fe3d976d42f0741f0de3f`; `generated_at=2026-12-28T00:00:00Z`; dist/website copies match; payload URL = pinned GitHub Releases mod asset; mods v0.2.0 with styles `full,subtitles`; local mirror zips match sha256/size | [`11-catalog-build-local.log`](evidence/rc/11-catalog-build-local.log) |
| 12 | `bun run site:typecheck` (Astro check) | PASS | exit 0 | [`12-site-typecheck.log`](evidence/rc/12-site-typecheck.log) |
| 13 | `bun run site:build` | PASS | `website/dist/catalog/v1/catalog.json` byte-identical to dist catalog; both mirror zips match; 6 pages `lang="el"` | [`13-site-build.log`](evidence/rc/13-site-build.log) |
| 14 | `bun run site:test` | PASS | **69 website tests** + `verify_site ok: 6 pages, 72 internal links, 29 local resources, 7 assets, 2 games / 2 mods, 2 payloads verified (sha256 + size)`; deterministic catalog across rebuilds | [`14-site-test.log`](evidence/rc/14-site-test.log) |
| 15 | `catalog:build --check --site-url http://127.0.0.1:8787` | PASS | `catalog:build --check ok` | [`15-catalog-build-check.log`](evidence/rc/15-catalog-build-check.log) |
| 16 | Local HTTP serve `website/dist` on `127.0.0.1:8787` | PASS | catalog 200 (16,428 B, sha256 `9f2895…`), `site_url` local, external GitHub payload URLs; local mirror `/downloads/<archive>` 200 with matching sha256/size; HEAD GitHub release assets 200 with matching content-length; `/`, `/games/`, `/safety/`, `/requests/`, `/credits/` 200 Greek + `lang="el"`; `/robots.txt` 200 | [`16-http-site.log`](evidence/rc/16-http-site.log) |
| 17 | `cargo build -p ellinify-cli --locked` | PASS | `ellinify-cli 0.1.0` at `target/debug/ellinify-cli` | [`17-cli-build.log`](evidence/rc/17-cli-build.log) |
| 18 | CLI real-payload E2E over HTTP catalog + GitHub Releases (SoM + SoW, styles) | PASS | both games: real HTTPS download from GitHub Releases → full install (check 9/9) → switch `subtitles` (check 9/9) → reinstall without `--style` preserves subtitles idempotently (zero tree-byte changes) → restore `restored`/`keptFiles: []` byte-identical tree/config | [`18-cli-e2e-http-catalog.log`](evidence/rc/18-cli-e2e-http-catalog.log) |
| 19 | Legacy parity `scripts/parity/run_parity.ts --no-build` | PASS | **14/14 scenarios, 186/186 checks, 0 diffs** vs current v0.2.0 legacy Python installers from the independent mod repos | [`19-legacy-parity.log`](evidence/rc/19-legacy-parity.log), [`evidence/parity/`](evidence/parity/) |
| 20 | `bun run check` (aggregate gate, fixed env) | PASS | exit 0; leaves deterministic dist/site catalog sha256 `9f2895…` | [`20-root-check.log`](evidence/rc/20-root-check.log) |

### Real-payload CLI E2E (step 18)

Real v0.2.0 payloads were downloaded over HTTPS from the GitHub Releases URLs in the served
catalog (using the `payload.url` in the built catalog, not the local mirror) into temp
`<cache>/payloads/downloads/<sha256>.zip` and verified before install; fake game trees came from
`bun run fixtures:make`; CLI used `--catalog-url http://127.0.0.1:8787/catalog/v1/catalog.json`.

| Game | Payload (archive, sha256 / bytes) | Styles exercised | archcfg original → installed → restored | Restored full tree | Check / idempotence / restore |
|---|---|---|---|---|---|
| `shadow-of-mordor-goty` | `shadow-of-mordor-greek-0.2.0.zip`, `a1ea3beffc37…`, 4,190,229 B | `--style full` (2 files) → `--style subtitles` (2 files) | `e1be550f66e8…` (140 B) → `37f42b498b2c…` (155 B) → `e1be550f66e8…` (byte-identical, 1 marker line) | digest `e0fe0a108b5b…` = original | 9/9 check items incl. `style` (both styles); reinstall preserves `subtitles`, tree bytes unchanged, manifest `created_at`/`installedAt` unchanged; restore `restored`, `keptBackup=false`, `keptFiles=[]`, no `el_overlay`/`_ellinify_backup` |
| `shadow-of-war` | `shadow-of-war-greek-0.2.0.zip`, `e24ddd12e1c0…`, 19,930,416 B | `--style full` (4 files) → `--style subtitles` (4 files) | `4e0640b6eaeb…` (287 B) → `a5e6cbf540cf…` (302 B) → `4e0640b6eaeb…` (byte-identical, 1 marker line) | digest `509cf68fdf49…` = original | Same assertions; style switch keeps pristine backup config and same archcfg bytes; raw install-subtitles and reinstall JSON responses are byte-identical per game (`a4ad9b02…` SoM, `4bd0fce3…` SoW) |

Check item ids for both styles: `manifest`, `backup`, `overlay_files`, `overlay_foreign`,
`archcfg_line`, `archcfg_crlf`, `archcfg_original_match`, `config_matches_manifest`, `style`
(9 total). Full details/JSON hashes are recorded in `evidence/rc/summary.json`
(`steps[18].details.games.*`).

### Parity (step 19)

14/14 scenarios, 186/186 checks, 0 diffs vs the current legacy installers in
`/home/remi/.t3/projects/shadow-of-mordor-greek-language-pack` and
`.../shadow-of-war-greek-language-pack`: SoM/SoW overlay `full` + `subtitles`, style switches
`full → subtitles → full` (+ restore), SoM archive `full` + `subtitles` (+ restore), idempotent
reinstall, restore untouched/partial, preflight failures (incl. `MOD_STYLE_UNKNOWN`), legacy v0.2
backup detection + restore (both games), and legacy v0.1 manifest compatibility. Justified
differences (archive compressed bytes, legacy SoM preflight gaps, partial-restore exit code,
legacy v0.1 payload bytes synthetic) are documented in [`docs/parity-report.md`](docs/parity-report.md).

### Fresh aggregate gate

`evidence/final/fresh-check-v020.log`: after deleting `dist/`, `website/dist/`,
`website/public/{catalog,downloads}`, `website/src/generated/`, and `catalog/payloads/*.zip`,
`SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run check` exited 0;
`payloads:fetch` downloaded both zips from GitHub Releases (2 downloaded), all Rust/UI/script/
catalog/site gates passed, and `verify_site` passed with the same counts (6 pages, 72 links, 29
resources, 7 assets, 2 payloads).

### Bug found & fixed during this gate

The first verifier run caught a real update-path bug: `AppService::install_mod_with_style` with
`style: None` resolved the first recipe style before core could preserve the installed style, so
reinstall/update without `--style` reset an installed `subtitles` game to `full`. Fixed in
`crates/ellinify-api/src/service.rs` (installed manifest style is preserved when no explicit style
is given and still exists in the recipe; explicit unknown style still returns
`MOD_STYLE_UNKNOWN`), with a CLI regression assertion in `crates/ellinify-cli/tests/cli.rs`; the
re-run passed 21/21.

## AppImage / release artifact (coordinator)

- **Linux AppImage built and tested natively** (after the 21-step gate):
  `release/Ellinify_0.1.0_amd64.AppImage` (gitignored delivery copy of
  `src-tauri/target/release/bundle/appimage/Ellinify_0.1.0_amd64.AppImage`), size `90,438,136` B
  (~86.24 MiB), SHA-256
  `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`, max glibc symbol
  `GLIBC_2.39`. `release/SHA256SUMS` holds the checksum. Build commands:
  `bun run payloads:fetch`, `bun run catalog:build --site-url https://ellinify.remiservices.uk`,
  `bun run tauri build --bundles appimage`. Unsigned.
- **GitHub release asset URL:**
  `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.0/Ellinify_0.1.0_amd64.AppImage`
  (uploaded by coordinator right after this commit; HEAD returned 404 at evidence time).
- **Catalog published live:** `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (served
  by the Vercel site; deterministic build via `SOURCE_DATE_EPOCH`). GitHub mirror:
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json` (refresh after
  catalog changes with `gh release upload catalog dist/catalog/v1/catalog.json --clobber`).
  Repo, mod repos and `v0.2.0` mod releases are live under `RemiZlatinis`.
- **Native Xvfb smoke test:** AppImage ran under Xvfb with `libfuse2t64` (FUSE) and an isolated
  fake HOME (`/tmp/opencode/nativehome`, two fake Steam games); it fetched the live GitHub catalog,
  detected both games, showed badge `2` / «Διαθέσιμες ενημερώσεις: 2» / «Ενημέρωση όλων» after
  seeding v0.1 manifests, and clicking «Ενημέρωση όλων» updated both to catalog `0.2.0` with
  `style: "full"`, `status: "installed"` in both `_ellinify_backup/manifest.json`. Screenshots:
  `evidence/appimage/`, `docs/screenshots/appimage-*.png`; details
  [`evidence/appimage-release.md`](evidence/appimage-release.md).
- **Known gaps (historical v0.1.0 gate):** automated gate does not launch real games (in-game
  confirmation was done manually by the operator); Windows not built/run locally; unsigned;
  AppImage built on Ubuntu 26.04 (not tested on older distros). Windows NSIS was later built by
  the v0.1.2 release workflow; Windows readiness work (Greek installer, restart-as-admin, path
  fix, smoke job) is documented in [`docs/windows-build.md`](docs/windows-build.md).

## Known limitations (environment / honest scope)

- **Tauri desktop shell compiled locally for the AppImage build** on Ubuntu 26.04 (Tauri native
  dependencies installed in this container); the Linux AppImage was built and exercised natively
  under Xvfb with the live catalog. CI's `tauri` job ran on GitHub for v0.1.2 (Linux + Windows
  `cargo check`). No `.deb`/`.rpm` or Windows NSIS bundle was built locally; Windows NSIS is built
  and smoke-tested in CI/release (`scripts/ci/windows-smoke.ps1`).
- **Hosted catalog is published live.** The app default catalog URL is
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (served by the Vercel deployment;
  GitHub `catalog` release asset is kept as a mirror). Local deterministic builds fix
  `generated_at` via `SOURCE_DATE_EPOCH`; Vercel uses its deploy time. The v0.1.0 AppImage release
  asset upload is performed by the coordinator after this commit.
- **Windows not executed locally.** Registry/Steam detection, path handling, NSIS install, and
  UAC/elevation behavior are covered by injected unit tests, static review, CI config, and the
  Windows `windows-smoke` job — now **passed** on `windows-latest` (CI run 52754699617;
  `v0.1.4` release smoke run 52754741085; earlier v0.1.3 runs 52735876394/52736943723). Greek
  NSIS strings compile with `makensis` locally; a manual Windows 10/11 QA pass on a real PC/VM is
  still required.
- **No real game launch / no real Steam folder touched by the automated gate.** All install/restore
  tests use fake game trees and the real v0.2.0 payload files; the native AppImage smoke test used
  a fake Steam home under `/tmp/opencode/nativehome`. In-game confirmation was done manually by
  the operator on real games.
- **CI/release workflows executed for v0.1.2, v0.1.3, and v0.1.4** — CI 52754699617 all 8 jobs
  passed including `windows-smoke`; release 52754741085 succeeded; `v0.1.4` published with
  verified `SHA256SUMS.txt` (`evidence/release-0.1.4.md`). Binaries are unsigned by decision
  for this early-stage project (SmartScreen/Smart App Control warnings explained on
  site/README/FAQ; signing is optional future work).
- **Parity harness needs the independent mod repo checkouts + Python 3** (available locally;
  override with `ELLINIFY_SOM_MOD_DIR`/`ELLINIFY_SOW_MOD_DIR`); it does not run in CI. Justified
  differences documented in `docs/parity-report.md`.
- **Website/catalog domain:** production `https://ellinify.remiservices.uk` (Vercel custom
  domain); `website/src/config.ts`, catalog build default, schema `$id` and app
  `DEFAULT_CATALOG_URL` use it; `ELLINIFY_SITE_URL` overrides at build time. Repository and
  issue-template URLs use `https://github.com/RemiZlatinis/ellinify`.
- **Not implemented in v1 (by design):** GOG/Epic/Heroic detection (GOG reserved type; manual
  folder works), legacy archive-mode restore (`RESTORE_REFUSED`; overlay legacy restore works),
  binary app auto-updater (in-app catalog/translation updates and style switching work; app
  binaries update via GitHub Releases downloads), additional mods per game, macOS build.

## Operator TODOs

1. **Release v0.1.2:** DONE — tag `v0.1.2` pushed; Release workflow run 52721881429 succeeded
   (Linux `.deb`/`.rpm`/`.AppImage`, Windows NSIS `.exe`, `SHA256SUMS.txt`); published as Latest
   and live site verified (`evidence/release-0.1.2.md`).
2. **Windows readiness:** DONE in `v0.1.3` — Greek installer, restart-as-admin, path
   normalization, SmartScreen/contact explanation, `windows-smoke` CI/release pass, release
   published, live site updated (`evidence/release-0.1.3.md`). **Release v0.1.4:** DONE —
   PR #1 merged, tag `v0.1.4` released via run 52754741085, live site + AUR `0.1.4-1` updated
   (`evidence/release-0.1.4.md`). Only remaining step: manual Windows 10/11 QA on a real PC/VM
   ([`docs/windows-build.md`](docs/windows-build.md)); code signing skipped for now.
3. **In-game confirmation:** done manually by the operator on real games; keep copy honest about
   what was verified manually vs on simulated folders in automated tests.
4. **GitHub settings:** Actions `GITHUB_TOKEN` has `contents: write` and release workflow runs
   succeeded; create the `game-request` label if not already present; keep blank issues enabled.
5. **Website/catalog deployment:** live at `https://ellinify.remiservices.uk` (Vercel custom
   domain), updated with v0.1.4 download links + SmartScreen/email note (no “σύντομα”), `/download/`
   page and smart selector live. Keep the GitHub `catalog` release mirror updated with
   `gh release upload catalog dist/catalog/v1/catalog.json --clobber`.
6. **Run CI/release on GitHub:** DONE for `v0.1.2`, `v0.1.3`, and `v0.1.4` (CI run 52754699617,
   Release run 52754741085); continue monitoring future tags.

For catalog updates (including mod updates): bump the mod repo release, update catalog mod JSON +
`PAYLOAD_SOURCES`/`catalog/payloads/index.json` URLs/hashes/sizes, build, and upload the new
`catalog.json` with
`gh release upload catalog dist/catalog/v1/catalog.json --clobber` (see
[`docs/catalog-authoring.md`](docs/catalog-authoring.md)).

## Exact commands to reproduce

One-command reproduction (runs all 21 steps, writes `evidence/rc/*.log` and
`evidence/rc/summary.json`; needs network for GitHub Releases asset checks/downloads):

```bash
PATH="$HOME/.cargo/bin:$PATH" bun run scripts/release/verify_rc.ts
# fast helper tests only: bun test scripts/release/verify_rc.test.ts
```

Individual gates (Fish/POSIX-compatible with `env`):

```bash
bun install --frozen-lockfile
bun run payloads:fetch
env PATH="$HOME/.cargo/bin:$PATH" cargo fmt --all --check
env PATH="$HOME/.cargo/bin:$PATH" cargo clippy --workspace --all-targets -- -D warnings
env PATH="$HOME/.cargo/bin:$PATH" cargo test --workspace --locked
bun run typecheck
bun run test:ui
bun run test:scripts
bun run build:web
bun run catalog:validate
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run catalog:build --site-url http://127.0.0.1:8787
bun run payloads:verify
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:typecheck
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:build
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:test
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run catalog:build --check --site-url http://127.0.0.1:8787
env PATH="$HOME/.cargo/bin:$PATH" cargo build -p ellinify-cli --locked
env PATH="$HOME/.cargo/bin:$PATH" bun run scripts/parity/run_parity.ts --no-build
env PATH="$HOME/.cargo/bin:$PATH" SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run check
```

`verify_rc.ts` starts its own `Bun.serve` static server on `http://127.0.0.1:8787`, serves the
built site + catalog, tests real GitHub Release URLs and local mirror downloads, runs the CLI
real-payload E2E (downloading the GitHub Release zips into temp cache), runs the full parity
harness, then the aggregate `bun run check`; it stops the server and cleans `target/rc-work` (set
`ELLINIFY_RC_KEEP_WORK=1` to keep fixtures/caches).


## Redesign addendum (2026-12-30)

Dark "Aegean Night" redesign applied to app and website with new Nano Banana 3 logo (see `evidence/appimage-release.md` addendum, `evidence/D1.md`, `evidence/D2.md`, `evidence/logo-banana3.md`, `docs/logo-banana3.md`). Final AppImage: 90,438,136 B, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`; uploaded to v0.1.0 release. Gates after redesign: app typecheck/build pass, UI 338 tests pass, website typecheck/build/verify_site/69 tests pass, scripts 61 tests pass; cargo suite unchanged (275 tests pass). Native Xvfb smoke + «Ενημέρωση όλων» re-verified on the rebuilt AppImage.
