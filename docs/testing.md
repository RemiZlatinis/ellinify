# Testing

All automated tests avoid real Steam/game folders and the independent mod repo working trees
except the parity harness, which runs the mod repo Python installers on fake game trees. Engine
tests use temporary directories and fake game trees built with `ellinify-core::testkit`; payload
and E2E tests use the real v0.2.0 payload zips fetched by `bun run payloads:fetch` into
`catalog/payloads/` (gitignored). Generated output stays gitignored.

## Test layers and commands

| Layer | Location | Command |
|---|---|---|
| Core unit tests | `#[cfg(test)]` modules in `crates/ellinify-core/src/*.rs` | `cargo test -p ellinify-core` |
| Core integration tests | `crates/ellinify-core/tests/<area>_*.rs` | `cargo test -p ellinify-core` |
| API service tests | `crates/ellinify-api/tests/*.rs` (+ `common/mod.rs`) | `cargo test -p ellinify-api` |
| CLI E2E tests | `crates/ellinify-cli/tests/cli.rs` | `cargo test -p ellinify-cli` |
| All Rust (no `src-tauri`) | workspace crates | `cargo test --workspace --locked` |
| Fixtures | `scripts/fixtures/make_fixtures.ts` + `fixtures.test.ts` | `bun run test:scripts` / `bun run fixtures:make -- --out <dir>` |
| Payload fetch/verification | `scripts/payloads/payloads.test.ts` | `bun run payloads:fetch`; `bun run payloads:verify`; `bun run test:scripts` |
| Catalog pipeline | `scripts/catalog/catalog.test.ts` | `bun run test:scripts`; `bun run catalog:validate`; `bun run catalog:build --check` |
| CI workflow validation | `scripts/ci/validate_workflows.test.ts` | `bun run test:scripts` or `bun test scripts/ci` |
| Parity helpers | `scripts/parity/parity.test.ts` | `bun run test:scripts` |
| Release verifier helpers | `scripts/release/verify_rc.test.ts` | `bun run test:scripts` |
| Frontend unit/component tests | `src/**/*.test.ts(x)`, `src/app/`, features, `lib/`, `state/`, `components/ui/` | `bun run test:ui` |
| Frontend integration/a11y tests | `src/test/integration/*.test.tsx` (mock adapter full-app flows, a11y/audit) | `bun run test:ui` |
| App typecheck/build | `tsconfig.json`, Vite | `bun run typecheck`, `bun run build:web` |
| Website tests + verifier | `website/tests/*.test.ts`, `website/scripts/verify_site.ts` | `bun run site:test` (includes `site:build`) |
| Website typecheck | Astro check | `bun run site:typecheck` |
| Legacy parity harness | `scripts/parity/run_parity.ts` (+ `ltar_fixture.py`) | `bun run scripts/parity/run_parity.ts` (see below) |
| Aggregate local gate | root `package.json` | `bun run check` |

Run Rust commands with `PATH="$HOME/.cargo/bin:$PATH"` if rustup is in `$HOME/.cargo`.

### Core (`ellinify-core`)

- Unit tests cover `archcfg`, `fsutil`, `ltar05`, `backup`, `payload` helpers, legacy parsing.
- Integration suites:
  - `contracts_{schema,serde,testkit}.rs` — schemas/types/testkit fixtures.
  - `catalog_loader.rs` / `catalog_repo.rs` — built/source catalog validation and the real
    catalog source files + payload index (v0.2.0, styles).
  - `detect_{vdf,steam,validation}.rs` — VDF/ACF parser, Steam roots/libraries and injected
    Windows registry/env, manual/marker/glob validation.
  - `archcfg_vectors.rs` — explicit byte vectors matching legacy behavior.
  - `payload_{download,extract}.rs` — local HTTP server (tiny_http) download/cache/progress/errors
    and zip-slip/limits/hash/cleanup safety.
  - `install_{overlay,backup,restore,state}.rs` — fresh install/update/idempotence/rollback,
    style selection/switching and `style` check item, preflight failures, check states,
    byte-identical/partial/modified-overlay/damaged-backup restore, interrupted manifests.
  - `archive_{ltar05,mode}.rs`, `coordinator_archive_manifest.rs` — LTAR v3 read/write/patch,
    archive install/check/restore for both styles (incl. style switch), tamper detection, rollback.
  - Legacy restore/parser coverage includes v0.2 manifests with `style` and v0.1 manifests without
    `style` (default `full`).
  - `settings_{paths,store,cache}.rs` — XDG/APPDATA resolution with injected env, settings
    corruption quarantine, catalog cache.

### API and CLI

- `ellinify-api/tests/`: `dto_contract.rs` (camelCase field names vs `src/lib/contracts.ts`),
  `errors_greek.rs` (all error codes have Greek messages/retryable), `service_state.rs` (state,
  manual override, open paths, offline/stale catalog), `service_catalog.rs` (local HTTP fetch,
  cache fallback, remote `file://` rejection, override precedence), `service_archive_legacy.rs`
  (real-payload overlay SoM/SoW install/check/reinstall/restore for both styles and style
  switching, partial restore, archive mode with styles, legacy v0.1/v0.2 overlay restore, legacy
  archive refusal).
- `ellinify-cli/tests/cli.rs`: spawns the built CLI binary (`CARGO_BIN_EXE_ellinify-cli`) with
  fixture catalogs (`file://` payload URLs to fetched v0.2.0 zips) and fake Steam HOME:
  `catalog validate`, `detect`/`status` JSON & human output, full overlay flow for both games
  (`detect → install → check → reinstall idempotent → restore byte-identical → nothing`),
  `install --style full|subtitles` and unknown style error, SoM archive mode with synthetic LTAR
  archives, legacy restore, and error exit codes/stdout hygiene.

### Fixtures

`bun run fixtures:make -- --out <dir>` creates fake game trees, optional legacy/other-mod variants,
a fixture built catalog (`file://` URLs by default or `--site-url`), and `fixtures.json`.
Flags (`docs/cli.md`): `--kind som|sow|all`, `--legacy-installed`, `--legacy-som`, `--legacy-sow`,
`--other-mod`, `--site-url <url>`. Fixtures are used by CLI/service tests and for manual CLI
experiments; they never touch real game directories.

### Frontend (`src/`)

- Vitest + jsdom + Testing Library; setup in `src/test/setup.ts` (jest-dom, cleanup, matchMedia/
  ResizeObserver stubs). `bun run test:ui` runs all `src/**/*.test.ts(x)`.
- Browser/non-Tauri runs use the deterministic stateful mock adapter (`src/lib/api.mock.ts`);
  scenarios are selectable with `?mock=<scenario>` (`default`, `installed`,
  `installed-subtitles`, `needs-repair`, `update-available`, `update-all`, `legacy`,
  `backup-damaged`, `foreign-overlay`, `offline`, `stale`, `both-detected`, `invalid-manual`,
  `install-error`). Tauri adapter behavior is tested with injected fake
  `invoke`/`listen`/`open` deps (`src/lib/api.test.ts`). Style chooser/style switching, startup
  catalog refresh, per-game update and «Ενημέρωση όλων» flow are covered in feature/provider
  tests.
- Integration tests in `src/test/integration/` render the full app with the provider and mock
  adapter (library → folder/install flow → style picker → manage/restore, updates, legacy,
  offline, settings, about, archive mode) plus accessibility/contrast/Greek-copy audits. UI audit
  notes and mock-mode screenshots: [`ux-audit.md`](ux-audit.md), `docs/screenshots/` (including
  native AppImage screenshots `docs/screenshots/appimage-*.png` from the Xvfb smoke test).

### Website and catalog

- `bun run site:test` rebuilds (`payloads:fetch` + `catalog:build` + Astro), runs
  `website/tests/*.test.ts` (bun test + linkedom: foundation, content pages, game requests/issue
  templates, verify_site helpers, QA site tests), then runs `website/scripts/verify_site.ts`
  against `website/dist`.
- The verifier checks required pages/assets, `lang="el"`, metadata/canonical/OG, skip link and
  landmarks, internal links/fragments, no placeholder tokens, local-only resources, request form
  fields/fallback, catalog byte-match with `dist/catalog/v1/catalog.json`, external `http(s)`
  payload URLs ending with `/<archive>`, matching local mirror zips (SHA-256/size), and
  `robots.txt`. It reads the hostname from catalog `site_url`.
- Catalog tests cover validation failures, deterministic build (fixed `--site-url`/`--generated-at`),
  output byte equality across `dist/` and website copies, checksums, `--check` and stale-file
  detection. `catalog:build --check` is useful after catalog edits.
- Website deploy behavior is documented in [`website-deploy.md`](website-deploy.md).

### Legacy parity harness

`bun run scripts/parity/run_parity.ts [--no-build] [--work <dir>]` builds/reuses
`target/debug/ellinify-cli`, creates fresh fake games (including synthetic SoM LTAR archives via
`scripts/parity/ltar_fixture.py`), runs the **current v0.2.0 legacy Python installers from the
independent mod repositories** (`/home/remi/.t3/projects/shadow-of-mordor-greek-language-pack`
and `.../shadow-of-war-greek-language-pack`, overridable with `ELLINIFY_SOM_MOD_DIR` /
`ELLINIFY_SOW_MOD_DIR`) and the new CLI side by side, and compares installed trees/hashes,
`default.archcfg` bytes, style payloads/manifests/checks, restore behavior (untouched, partial),
idempotent reinstall, preflight refusals, legacy v0.2 detection/restore, and legacy v0.1 manifest
compatibility. Results are written to `evidence/parity/parity.log` and
`evidence/parity/results.json`; the 14-scenario table and justified legacy differences are
documented in [`parity-report.md`](parity-report.md). The harness requires `python3` (stdlib
only), both mod repo checkouts, and a Rust build. `scripts/parity/parity.test.ts` (run by
`test:scripts`) covers the pure comparison helpers without the mod repos.

### Release verifier

`bun run scripts/release/verify_rc.ts` runs the full release-candidate gate (environment probe +
GitHub release asset probe, Rust fmt/clippy/tests, app typecheck/UI tests/script tests/build,
payload fetch + verify, catalog validate/build deterministic/check, site typecheck/build/test,
local HTTP server checks for catalog/mirror/GitHub URLs/pages, CLI real-payload E2E over HTTP
catalog with real GitHub Releases payload downloads for both games including full→subtitles style
switching, idempotent reinstall, restore, parity harness, root `bun run check`), writing
`evidence/rc/*.log` and `evidence/rc/summary.json`. `scripts/release/verify_rc.test.ts` covers its
pure helpers.

## How to add tests

- **Rust core:** add a `#[cfg(test)]` test next to the code, or a new integration test file
  `crates/ellinify-core/tests/<area>_<topic>.rs`. Use `testkit`/`tempfile` and fake game trees
  only. Failure-injection stages are available via `InstallOptions::test_fail_stage`.
- **API:** add a test in `crates/ellinify-api/tests/` using `AppPaths` pointing at temp dirs and
  `AppService` builders (`with_catalog_file`, `with_catalog_url`, `with_detect_env`,
  `with_settings`). Use the fetched v0.2.0 payload zips (`bun run payloads:fetch`) or temp fixture
  zips.
- **CLI:** extend `crates/ellinify-cli/tests/cli.rs` using `std::process::Command` with temp
  config/cache/log dirs and fake fixtures; assert exit codes and stdout/stderr separation.
- **Fixtures:** add options to `scripts/fixtures/make_fixtures.ts` and a test in
  `scripts/fixtures/fixtures.test.ts`; keep temp dirs isolated.
- **Scripts/catalog/payloads:** add Bun tests under the relevant `scripts/<area>/` folder; keep
  tests offline (use `file://` or local tiny HTTP servers and injected `fetchImpl` mocks, not the
  network). Every file in `scripts/` matching `*.test.ts` runs via `bun run test:scripts`.
- **Frontend:** colocate `*.test.tsx`/`*.test.ts` next to the feature; use the mock adapter or a
  custom `setApiAdapter` adapter; assert Greek copy/labels and accessibility roles. Add full-app
  flows under `src/test/integration/`.
- **Website:** add tests in `website/tests/*.test.ts`; when adding pages/assets/links, update
  `website/scripts/verify_site.ts` expectations. Run `bun run site:test`.
- **Workflows:** update `scripts/ci/validate_workflows.test.ts` when changing jobs/scripts; YAML is
  validated locally (parsing, keys, bash syntax), not executed.
- Do not weaken safety assertions or skip tests to make a gate pass; fix the code or report the
  limitation honestly.

## What cannot run locally (this container)

- **Tauri native compile/bundle:** the Tauri shell was compiled locally in this container for the
  Linux AppImage (`bun run tauri build --bundles appimage`) and smoke-tested natively under Xvfb
  with the live catalog (evidence in `evidence/appimage-release.md`, screenshots in
  `evidence/appimage/` and `docs/screenshots/appimage-*.png`). `.deb`/`.rpm` and Windows NSIS
  bundles were **not** built locally; CI's `tauri` job runs
  `cargo check --manifest-path src-tauri/Cargo.toml` on Linux/Windows after `bun run build:web`,
  and the tag-triggered release workflow builds all bundles (not executed on GitHub here).
- **Windows runtime:** `detect`/`paths` have injected `Platform::Windows` tests and `winreg` is
  `cfg(windows)`, but actual Windows execution / registry / NSIS install / UAC behavior is only
  exercised on Windows CI runners and real machines (not yet verified here).
- **Real game installs / in-game confirmation:** prohibited and unavailable here; all engine tests
  use fake games and the real fetched payloads, and the native AppImage smoke test used a fake
  Steam home (`/tmp/opencode/nativehome`). In-game confirmation of both localizations and both
  styles is still pending.
- **GitHub Actions execution and real release publishing:** workflows are validated statically
  and via `bash -n`; no runners are executed locally. Live domain/HTTPS/cloud deploy smoke tests
  require the operator. The catalog release asset is published live; the v0.1.0 AppImage asset
  upload is a coordinator step.
- **Payload fetch / GitHub network:** `payloads:fetch` downloads the v0.2.0 zips from the mod
  repos' GitHub Releases (or copies from `ELLINIFY_PAYLOAD_CACHE`); CI and `bun run check` need
  network once (or a warm cache). Unit tests themselves stay offline.
- **Legacy parity full run:** needs both independent mod repo checkouts (available in this
  container; optionally `ELLINIFY_SOM_MOD_DIR`/`ELLINIFY_SOW_MOD_DIR`) and Python 3; it does not
  run in CI (CI has no mod repo checkouts). The pure helper tests do run in `test:scripts`.

## Evidence conventions

- Each workstream writes a small text log `evidence/<id>.md` (e.g. `evidence/A13.md`): files
  changed, commands run, pass/fail counts, and honest limitations/deviations. Wave gates are
  logged as `evidence/wave-<n>.md`.
- Parity harness output goes to `evidence/parity/`; release-candidate/QA evidence is produced by
  later independent verification steps (`VERIFICATION.md`, `STATUS.md`, `docs/qa-report.md` when
  present).
- Evidence must report real command output (failing checks included); never claim something passed
  if it could not run. Generated build dirs (`target/`, `dist/`, `website/dist/`, node_modules,
  website generated copies) stay gitignored.
