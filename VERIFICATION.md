# Verification — Ellinify v0.1.0 release candidate

Date: 2026-12-29 (run started `2026-12-29T17:56:22Z`, finished `2026-12-29T17:59:58Z`)
Verifier: A29 (independent end-to-end release-candidate verification)
Automation: `bun run scripts/release/verify_rc.ts`
Evidence: [`evidence/rc/summary.json`](evidence/rc/summary.json) + per-step logs in
[`evidence/rc/`](evidence/rc/); parity output in [`evidence/parity/`](evidence/parity/);
audit context in [`docs/qa-report.md`](docs/qa-report.md) and [`evidence/A28.md`](evidence/A28.md).

**Final status (A30): PASS — 20/20 steps PASS, 0 FAIL, 0 skipped** (`evidence/rc/summary.json`,
run 2026-12-29T18:18:16Z → 18:22:42Z; see [A30 addendum](#a30-addendum-final-status) below).

Historical A29 snapshot (before A30 fixes): **FAIL — 18/20 steps PASS, 2 FAIL**, blocked only by
the open High product finding H1 and its four failing QA security regression tests. The A29 table
below is retained as the pre-hardening baseline; the A30 addendum records final counts and the
resolution of all A28 findings (see [`docs/resolution-log.md`](docs/resolution-log.md)).

## Environment

- OS: Linux 7.0.0-56-generic x64 (Ubuntu 26.04 container), 12 CPUs.
- Toolchain: `bun 1.4.3`, `node v26.14.0`, `python3 3.14.4`, `git 2.53.0`,
  `rustc 1.101.0 (4fe83d837 2026-12-22)`, `cargo 1.101.0`, `rustfmt 1.12.0`, `clippy 0.1.101`.
- Rust toolchain lives in `$HOME/.cargo/bin`; all cargo commands run with
  `PATH="$HOME/.cargo/bin:$PATH"` (the verification script prepends it for child processes).
- Fixed build inputs for reproducibility: `SOURCE_DATE_EPOCH=1798416000` (catalog
  `generated_at=2026-12-28T00:00:00Z`), `ELLINIFY_SITE_URL=http://127.0.0.1:8787`,
  local static server on `127.0.0.1:8787`.

## Results table

| # | Gate / step | Result | Key output / counts | Evidence |
|---|---|---|---|---|
| 00 | Environment probe + `bun install --frozen-lockfile` | PASS | versions above; install exit 0, no lock changes | [`00-environment-install.log`](evidence/rc/00-environment-install.log) |
| 01 | `cargo fmt --all --check` | PASS | exit 0 | [`01-cargo-fmt.log`](evidence/rc/01-cargo-fmt.log) |
| 02 | `cargo clippy --workspace --all-targets -- -D warnings` | PASS | exit 0 | [`02-cargo-clippy.log`](evidence/rc/02-cargo-clippy.log) |
| 03 | `cargo test --workspace --locked` | **FAIL** | 33 suites: **229 passed, 4 failed, 3 ignored**. Only failures: 4 H1 tests in `ellinify-core` `tests/qa_security.rs` (`install_overlay_*_symlinked_parent`, `restore_overlay_*_symlinked_parent`, `restore_overlay_must_not_delete_*_symlinked_overlay_dir`, `install_archive_*_symlinked_loose_parent`). All other suites pass. | [`03-cargo-test.log`](evidence/rc/03-cargo-test.log) |
| 04 | `bun run typecheck` (app TS) | PASS | exit 0 | [`04-app-typecheck.log`](evidence/rc/04-app-typecheck.log) |
| 05 | `bun run test:ui` (Vitest) | PASS | 19 files, **270 tests passed** | [`05-test-ui.log`](evidence/rc/05-test-ui.log) |
| 06 | `bun run test:scripts` (Bun tests) | PASS | 6 files, **53 passed, 0 failed** (479 expects; includes 6 release helper tests) | [`06-test-scripts.log`](evidence/rc/06-test-scripts.log) |
| 07 | `bun run build:web` (Vite) | PASS | exit 0; `dist/index.html` built | [`07-build-web.log`](evidence/rc/07-build-web.log) |
| 08 | `bun run payloads:verify` (real committed zips) | PASS | 6 passed, 0 failed (90 expects) | [`08-payloads-verify.log`](evidence/rc/08-payloads-verify.log) |
| 09 | `bun run catalog:validate` | PASS | `2 games, 2 mods, 2 payloads (8 payload files)` | [`09-catalog-validate.log`](evidence/rc/09-catalog-validate.log) |
| 10 | `catalog:build --site-url http://127.0.0.1:8787` (fixed epoch) | PASS | catalog sha256 `1e0069c9457830d91e4ff13ae8505ba2ec4cdb6bf940e0fae2233b66987a37b4`; `generated_at=2026-12-28T00:00:00Z`; dist + website copies match; both zips match catalog sha256/size | [`10-catalog-build-local.log`](evidence/rc/10-catalog-build-local.log) |
| 11 | `bun run site:typecheck` (Astro check, catalog generated) | PASS | exit 0 | [`11-site-typecheck.log`](evidence/rc/11-site-typecheck.log) |
| 12 | `bun run site:build` | PASS | `website/dist/catalog/v1/catalog.json` byte-identical to dist catalog; both zips in `website/dist/downloads/` match; 6 pages present with `lang="el"` | [`12-site-build.log`](evidence/rc/12-site-build.log) |
| 13 | `bun run site:test` | PASS | 69 website tests + `verify_site ok: 6 pages, 72 internal links, 29 local resources, 7 assets, 2 games / 2 mods, 2 payloads verified (sha256 + size)`; catalog hash deterministic across rebuilds | [`13-site-test.log`](evidence/rc/13-site-test.log) |
| 14 | `bun run catalog:build --check --site-url http://127.0.0.1:8787` | PASS | `catalog:build --check ok` with `SOURCE_DATE_EPOCH=1798416000` | [`14-catalog-build-check.log`](evidence/rc/14-catalog-build-check.log) |
| 15 | Local HTTP serve `website/dist` on `127.0.0.1:8787` | PASS | catalog 200 (10718 B, sha256 `1e0069…`); both payload zips 200 with matching sha256/size; `/`, `/games/`, `/safety/`, `/requests/`, `/credits/` 200 with `lang="el"` + Greek markers; `/robots.txt` 200 | [`15-http-site.log`](evidence/rc/15-http-site.log) |
| 16 | `cargo build -p ellinify-cli --locked` | PASS | `ellinify-cli 0.1.0` at `target/debug/ellinify-cli` | [`16-cli-build.log`](evidence/rc/16-cli-build.log) |
| 17 | CLI real-payload E2E over HTTP catalog (SoM + SoW) | PASS | both games: detect/status → install (HTTP download into temp cache, verified hash/size) → check (8/8 items ok) → reinstall idempotent → restore (`restored`, full tree byte-identical); details below | [`17-cli-e2e-http-catalog.log`](evidence/rc/17-cli-e2e-http-catalog.log) |
| 18 | Legacy parity `scripts/parity/run_parity.ts --no-build` | PASS | **8/8 scenarios, 92/92 checks, 0 diffs** (see [`evidence/parity/results.json`](evidence/parity/results.json)) | [`18-legacy-parity.log`](evidence/rc/18-legacy-parity.log) |
| 19 | `bun run check` (aggregate gate, fixed env) | **FAIL** | exit 101 at `cargo test --workspace` — same 4 H1 `qa_security` failures; preceding `cargo fmt` + `cargo clippy` pass; later gates already verified individually at steps 04–14 | [`19-root-check.log`](evidence/rc/19-root-check.log) |

### Real-payload CLI E2E (step 17)

Real committed payloads were downloaded over HTTP from `http://127.0.0.1:8787/downloads/...` into
temp `<cache>/payloads/downloads/<sha256>.zip` and verified before install; fake game trees came
from `bun run fixtures:make` (`target/rc-work/fixtures`), and the CLI used
`--catalog-url http://127.0.0.1:8787/catalog/v1/catalog.json` (not the fixture catalog).

| Game | Payload archive (sha256 / bytes) | archcfg original → installed → restored | Restored full tree | Install/check/reinstall/restore state |
|---|---|---|---|---|
| `shadow-of-mordor-goty` | `shadow-of-mordor-greek-0.1.0.zip` (`61157d3aa072…`, 2,978,714 B) | `e1be550f66e8…` → `37f42b498b2c…` → `e1be550f66e8…` (byte-identical; 1 marker line) | digest `e0fe0a108b5b…` = original | install `installed`/check 8 ok/reinstall identical/`restored`, `keptBackup=false`, no `el_overlay` or `_ellinify_backup` |
| `shadow-of-war` | `shadow-of-war-greek-0.1.0.zip` (`9655f2058d6f…`, 17,241,509 B) | `4e0640b6eaeb…` → `a5e6cbf540cf…` → `4e0640b6eaeb…` (byte-identical; 1 marker line) | digest `509cf68fdf49…` = original | install `installed`/check 8 ok/reinstall identical/`restored`, `keptBackup=false`, no `el_overlay` or `_ellinify_backup` |

Reinstall assertions all passed: normalized install state, `installedAt`, manifest `created_at`,
backup pristine `default.archcfg`, overlay file hashes, and installed config bytes unchanged; no
duplicate marker lines. Raw JSON response hashes per game are recorded in
`evidence/rc/summary.json` (`steps[17].details.games.*.jsonSha256`); `install` and `reinstall`
responses hash identically for both games (`fae4dd7fb218…` SoM, `1bc07904e74a…` SoW).

## Historical A29 blocker — fixed by A30

**H1 (High, product bug): symlinked parent directories inside a game folder escape the game
directory.** Overlay install/restore could write/delete `x64/default.archcfg` or `el_overlay` files
through a symlinked parent; archive install could overwrite loose files behind a symlinked `game/`
folder. Fixed in A30 with `fsutil::safe_game_file_path` containment + `symlink_metadata` guards
(see [`docs/resolution-log.md`](docs/resolution-log.md)). The four regression tests in
`crates/ellinify-core/tests/qa_security.rs` stay and now pass.

All other A28 findings were also resolved in A30: M1 catalog cache URL-keying, M2 legacy+app
backup precedence, L1 `safe_join` nested drive prefix, L2 restore `keptFiles` reporting, L3 website
`https:`-only Steam links, L4 manual path canonicalization, L5 archive strict manifest validation +
symlink guard, L6 dialog `<main>` focus fallback. A29 handoff note: root `check` now runs
`bun run catalog:build` before `site:typecheck`; verified from deleted generated dirs
(`evidence/final/fresh-check.log`).

## Known limitations (environment / honest scope)

- **Tauri desktop shell NOT compiled locally.** This container has no `pkg-config` and no
  `webkit2gtk-4.1-dev`/`gtk+-3.0`/`libsoup` dev headers and no sudo. `src-tauri` is excluded from
  the root Cargo workspace and was only statically reviewed (A28); CI's `tauri` job
  (`cargo check --manifest-path src-tauri/Cargo.toml` on Linux/Windows) is written but **not run**
  here. No `.deb`/`.rpm`/AppImage/NSIS bundles were produced; `bun run tauri build` was not run.
- **Windows not executed.** Windows registry/Steam detection, path handling, NSIS install, and
  UAC/admin-hint behavior are covered only by injected unit tests, static review, and CI config;
  no real Windows runtime test was possible here.
- **No real game launch / no real Steam folder touched.** All install/restore tests use fake game
  trees and the real committed payloads; in-game confirmation of both localizations is still
  pending (catalog notes and site copy state this honestly).
- **CI/release workflows not executed.** `.github/workflows/{ci,release}.yml` are statically
  validated (`scripts/ci/validate_workflows.test.ts` passes) but no GitHub-hosted runner ran; draft
  release creation, asset upload and bundles are untested on GitHub.
- **Unsigned builds.** No code signing/notarization is configured: Windows NSIS installer is not
  Authenticode-signed (SmartScreen warning expected); Linux packages are not signed and no package
  repository exists. No macOS build. No app auto-updater.
- **Parity harness needs the read-only legacy repo + Python 3** (available locally here, not in
  CI). Documented justified legacy differences remain: archive compressed bytes differ while
  logical parity holds, legacy SoM lacks LF-only/foreign-overlay preflight checks, legacy partial
  restore exits 1 vs new CLI 0, manifest metadata differences; legacy archive restore on legacy
  manifests is refused by new CLI (`RESTORE_REFUSED`). See [`docs/parity-report.md`](docs/parity-report.md).
- **GOG/Epic/Heroic detection not implemented in v1** (reserved data type only). Manual folder
  selection is validated. Archive mode is SoM-only.
- **Operator-controlled deployment untested:** local HTTP site serving was verified; real domain,
  HTTPS/TLS, hosting/CDN cache headers, and app bundle release remain operator actions.

## Operator TODOs

1. **Real domain / catalog URL:** replace placeholder `https://ellinify.example` in
   `crates/ellinify-core/src/config.rs` (`DEFAULT_CATALOG_URL`), `website/src/config.ts`
   (`SITE_URL`), and `.github/ISSUE_TEMPLATE/config.yml`; rebuild catalog/site with the real
   `ELLINIFY_SITE_URL`/`--site-url`; host `website/dist/` (see [`docs/website-deploy.md`](docs/website-deploy.md)).
2. **GitHub repository URL:** replace placeholder `https://github.com/ellinify/ellinify`
   (`website/src/config.ts` and issue template contact link).
3. **Release asset URLs:** set `WINDOWS_DOWNLOAD_URL` / `LINUX_DOWNLOAD_URL` in
   `website/src/config.ts` once the first GitHub Release assets exist (currently
   `releases/latest`).
4. **Code signing:** obtain a Windows Authenticode certificate and configure signing in CI;
   decide on Linux package signing; unsigned note already in release workflow/docs.
5. **In-game confirmation:** pending for both Shadow of Mordor GOTY and Shadow of War Greek
   localizations; keep catalog/site/release notes honest and update once confirmed.
6. **GOG:** planned for later; not implemented/detected in v1.
7. **Legacy archive restore:** unsupported (legacy overlay restore works and is parity-tested).
8. **GitHub settings:** ensure Actions `GITHUB_TOKEN` has `contents: write` for draft releases,
   create the `game-request` label, keep blank issues enabled.
9. **First CI/release run:** run CI on a real runner (Tauri compile on Linux + Windows), build and
   review bundles, verify SHA256SUMS, publish draft manually.
10. **Done in A30 (historical A29 item):** root `check` ordering fixed and verified from a fresh
    generated-dir state; A28 findings M1/M2/L1–L6 resolved (see
    [`docs/resolution-log.md`](docs/resolution-log.md)).

## Exact commands to reproduce

Recommended one-command reproduction (runs all 20 steps, writes `evidence/rc/*.log` and
`evidence/rc/summary.json`, exits non-zero while H1 is open; expected `20/20 PASS` after A30 fix):

```bash
bun run scripts/release/verify_rc.ts
# or: bun test scripts/release   # 6 fast helper tests only
```

Individual gates (Fish/POSIX-compatible with `env`):

```bash
env PATH="$HOME/.cargo/bin:$PATH" bun install --frozen-lockfile
env PATH="$HOME/.cargo/bin:$PATH" cargo fmt --all --check
env PATH="$HOME/.cargo/bin:$PATH" cargo clippy --workspace --all-targets -- -D warnings
env PATH="$HOME/.cargo/bin:$PATH" cargo test --workspace --locked
bun run typecheck
bun run test:ui
bun run test:scripts
bun run build:web
bun run payloads:verify
bun run catalog:validate
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run catalog:build --site-url http://127.0.0.1:8787
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:typecheck
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:build
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run site:test
env SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run catalog:build --check --site-url http://127.0.0.1:8787
env PATH="$HOME/.cargo/bin:$PATH" cargo build -p ellinify-cli --locked
env PATH="$HOME/.cargo/bin:$PATH" bun run scripts/parity/run_parity.ts --no-build
env PATH="$HOME/.cargo/bin:$PATH" SOURCE_DATE_EPOCH=1798416000 ELLINIFY_SITE_URL=http://127.0.0.1:8787 bun run check
```

The script starts its own `Bun.serve` static server on `http://127.0.0.1:8787` for step 15
(catalog + payload zip SHA-256/size + Greek page checks) and keeps it up for step 17 (CLI E2E),
then stops it and cleans `target/rc-work` (set `ELLINIFY_RC_KEEP_WORK=1` to keep fixtures/caches).
To reproduce only the CLI real-payload flow manually, start a static server for `website/dist`
built with the local site URL and run `fixtures:make` + `target/debug/ellinify-cli --catalog-url
http://127.0.0.1:8787/catalog/v1/catalog.json --config-dir … --cache-dir … --log-dir … install
--game-id <id> --game-dir <fake> --json` (see [`docs/cli.md`](docs/cli.md)).

## A30 addendum (final status)

Date: 2026-12-29 · Verifier: A30 (release hardening & final gate)

**Result: PASS — `bun run scripts/release/verify_rc.ts` → 20/20 steps PASS, 0 FAIL, 0 skipped**
(run `2026-12-29T18:18:16Z` → `18:22:42Z`, duration 265,846 ms;
[`evidence/rc/summary.json`](evidence/rc/summary.json), per-step logs in
[`evidence/rc/`](evidence/rc/), full console capture in
[`evidence/final/verify-rc.log`](evidence/final/verify-rc.log)).

### Final gate evidence

| Gate | Result | Counts / notes |
|---|---|---|
| `cargo fmt --all --check` | PASS | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | PASS | exit 0 |
| `cargo test --workspace --locked` | PASS | 38 suites: **267 passed, 0 failed, 0 ignored** (was 229/4/3 at A29); H1 tests green; M1/M2/L1 un-ignored |
| `bun run typecheck` / `bun run site:typecheck` | PASS | exit 0 (Astro 0 errors / 0 warnings) |
| `bun run test:ui` | PASS | 19 files, **273 passed** (was 270; +keptFiles warnings, +dialog focus fallback) |
| `bun run test:scripts` | PASS | 6 files, **53 passed, 0 failed** (479 expect calls) |
| `bun run build:web` | PASS | Vite `dist/index.html` |
| `bun run payloads:verify` | PASS | 6 passed |
| `bun run catalog:validate` | PASS | 2 games, 2 mods, 2 payloads (8 files) |
| deterministic `catalog:build` + `--check` | PASS | catalog sha256 `1e0069c9457830d91e4ff13ae8505ba2ec4cdb6bf940e0fae2233b66987a37b4`, `generated_at=2026-12-28T00:00:00Z` |
| `bun run site:build` + `bun run site:test` | PASS | 69 website tests + `verify_site ok` (6 pages, 72 links, 29 resources, 7 assets, 2 payloads sha256+size) |
| CLI real-payload E2E over HTTP catalog (SoM + SoW) | PASS | install → check 8/8 ok → idempotent reinstall → restore `restored`/`keptFiles: []` byte-identical tree/config |
| Legacy parity `run_parity.ts --no-build` | PASS | **8/8 scenarios, 92/92 checks, 0 diffs** (`evidence/parity/results.json`) |
| `bun run check` after deleting `dist`, `website/dist`, `website/public/{catalog,downloads}`, `website/src/generated` | PASS | exit 0, `evidence/final/fresh-check.log` |
| `bun run scripts/qa/static_audit.ts` | PASS | 57 checks |

### Findings resolution

All A28 findings are fixed or accepted/documented; full mapping (file/test per finding) is in
[`docs/resolution-log.md`](docs/resolution-log.md):

- **H1 (High, Fixed):** real-path containment (`safe_game_file_path` + `symlink_metadata` guards)
  before game-file reads/writes/deletes across overlay install/check/restore, legacy restore,
  archive loose/backup/target paths; four original QA tests pass plus new symlink/error-code tests.
- **M1 (Fixed):** catalog cache is served only when its normalized `meta.url` matches the configured
  catalog URL; mismatched cache is ignored and fetch is attempted.
- **M2 (Fixed):** valid app `_ellinify_backup` takes precedence over `_greek_mod_backup` in state,
  install/repair preflight, and restore; legacy folder preserved.
- **L1–L6 (Fixed):** `safe_join` nested drive prefixes; `keptFiles` in `RestoreResultView` + honest
  Greek/UI warnings; website `https:`-only Steam links; manual path canonicalization; archive
  `validate_manifest` + symlink backup guard; dialog `<main>` focus fallback.
- **Root `check` fresh-clone ordering (Fixed):** `catalog:build` runs before `site:typecheck`.

### Remaining limitations / honest scope (unchanged unless noted)

- **Tauri desktop shell NOT compiled locally:** no `pkg-config`/`webkit2gtk-4.1-dev`/`gtk+-3.0` dev
  headers and no sudo; `src-tauri` is excluded from the root workspace and only statically reviewed
  (A28) plus configured for CI's `tauri` job; no bundles/installers were produced locally.
- **Windows not executed:** registry/Steam detection, Windows path handling, NSIS install, and
  UAC/admin hints are covered by injected unit tests, static review, and CI config only.
- **No real game launch / no real Steam folder touched:** all tests use fake game trees and the
  real committed payloads; in-game confirmation of both localizations is still pending.
- **CI/release workflows not executed on GitHub:** statically validated; draft release/bundles/
  signing/upload not run here.
- **Unsigned builds:** Windows NSIS/Linux packages are unsigned; code signing is an operator TODO.
- **Legacy archive restore unsupported** (`RESTORE_REFUSED`); legacy overlay restore supported and
  parity-tested. Archive mode is SoM-only.
- **Accepted residual risks (documented):** contract-permitted HTTP catalog/payload URLs and
  ≤5 redirects without per-hop re-validation; catalog cache has no TTL (now URL-keyed);
  TOCTOU with concurrent local writers; trusted local catalog/settings/env overrides; mock mode
  forceable via `?mock=1`/localStorage; unsigned binaries rely on HTTPS + catalog hashes.
- **Operator TODOs remain:** replace placeholder `https://ellinify.example` and
  `https://github.com/ellinify/ellinify`, set real download URLs, code signing, confirm both
  localizations in-game, configure GitHub release permissions/label, run first CI/release and
  publish draft manually.

Evidence summary also in [`evidence/A30.md`](evidence/A30.md); QA fix mapping in
[`docs/resolution-log.md`](docs/resolution-log.md).
