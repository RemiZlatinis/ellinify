# Testing

All automated tests avoid real Steam/game folders and the read-only legacy repository. Engine
tests use temporary directories and fake game trees built with `ellinify-core::testkit`; payload
tests use the committed real payload zips. Generated output stays gitignored.

## Test layers and commands

| Layer | Location | Command |
|---|---|---|
| Core unit tests | `#[cfg(test)]` modules in `crates/ellinify-core/src/*.rs` | `cargo test -p ellinify-core` |
| Core integration tests | `crates/ellinify-core/tests/<area>_*.rs` | `cargo test -p ellinify-core` |
| API service tests | `crates/ellinify-api/tests/*.rs` (+ `common/mod.rs`) | `cargo test -p ellinify-api` |
| CLI E2E tests | `crates/ellinify-cli/tests/cli.rs` | `cargo test -p ellinify-cli` |
| All Rust (no `src-tauri`) | workspace crates | `cargo test --workspace --locked` |
| Fixtures | `scripts/fixtures/make_fixtures.ts` + `fixtures.test.ts` | `bun run test:scripts` / `bun run fixtures:make -- --out <dir>` |
| Payload verification | `scripts/payloads/import_legacy.test.ts` | `bun run payloads:verify` |
| Catalog pipeline | `scripts/catalog/catalog.test.ts` | `bun run test:scripts`; `bun run catalog:validate`; `bun run catalog:build --check` |
| CI workflow validation | `scripts/ci/validate_workflows.test.ts` | `bun run test:scripts` or `bun test scripts/ci` |
| Parity helpers | `scripts/parity/parity.test.ts` | `bun run test:scripts` |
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
    committed catalog files + payload index.
  - `detect_{vdf,steam,validation}.rs` — VDF/ACF parser, Steam roots/libraries and injected
    Windows registry/env, manual/marker/glob validation.
  - `archcfg_vectors.rs` — explicit byte vectors matching legacy behavior.
  - `payload_{download,extract}.rs` — local HTTP server (tiny_http) download/cache/progress/errors
    and zip-slip/limits/hash/cleanup safety.
  - `install_{overlay,backup,restore,state}.rs` — fresh install/update/idempotence/rollback,
    preflight failures, check states, byte-identical/partial/modified-overlay/damaged-backup
    restore, interrupted manifests.
  - `archive_{ltar05,mode}.rs`, `coordinator_archive_manifest.rs` — LTAR v3 read/write/patch,
    archive install/check/restore, tamper detection, rollback.
  - `settings_{paths,store,cache}.rs` — XDG/APPDATA resolution with injected env, settings
    corruption quarantine, catalog cache.

### API and CLI

- `ellinify-api/tests/`: `dto_contract.rs` (camelCase field names vs `src/lib/contracts.ts`),
  `errors_greek.rs` (all error codes have Greek messages/retryable), `service_state.rs` (state,
  manual override, open paths, offline/stale catalog), `service_catalog.rs` (local HTTP fetch,
  cache fallback, remote `file://` rejection, override precedence), `service_archive_legacy.rs`
  (real-payload overlay SoM/SoW install/check/reinstall/restore, partial restore, archive mode,
  legacy overlay restore, legacy archive refusal).
- `ellinify-cli/tests/cli.rs`: spawns the built CLI binary (`CARGO_BIN_EXE_ellinify-cli`) with
  fixture catalogs (`file://` payload URLs) and fake Steam HOME: `catalog validate`, `detect`/
  `status` JSON & human output, full overlay flow for both games with the committed payload zips
  (`detect → install → check → reinstall idempotent → restore byte-identical → nothing`), SoM
  archive mode with synthetic LTAR archives, legacy restore, and error exit codes/stdout hygiene.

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
  scenarios are selectable with `?mock=<scenario>` (`default`, `installed`, `needs-repair`,
  `update-available`, `legacy`, `backup-damaged`, `foreign-overlay`, `offline`, `stale`,
  `both-detected`, `invalid-manual`, `install-error`). Tauri adapter behavior is tested with
  injected fake `invoke`/`listen`/`open` deps (`src/lib/api.test.ts`).
- Integration tests in `src/test/integration/` render the full app with the provider and mock
  adapter (library → folder/install flow → manage/restore, legacy, offline, settings, about,
  archive mode) plus accessibility/contrast/Greek-copy audits. UI audit notes and mock-mode
  screenshots: [`ux-audit.md`](ux-audit.md), `docs/screenshots/`.

### Website and catalog

- `bun run site:test` rebuilds (`catalog:build` + Astro), runs `website/tests/*.test.ts` (bun test +
  linkedom: foundation, content pages, game requests/issue templates, verify_site helpers), then
  runs `website/scripts/verify_site.ts` against `website/dist`.
- The verifier checks required pages/assets, `lang="el"`, metadata/canonical/OG, skip link and
  landmarks, internal links/fragments, no placeholder tokens, local-only resources, request form
  fields/fallback, catalog byte-match with `dist/catalog/v1/catalog.json`, payload download paths
  and SHA-256/size, and `robots.txt`. It reads the hostname from catalog `site_url`.
- Catalog tests cover validation failures, deterministic build (fixed `--site-url`/`--generated-at`),
  output byte equality across `dist/` and website copies, checksums, `--check` and stale-file
  detection. `catalog:build --check` is useful after catalog edits.
- Website deploy behavior is documented in [`website-deploy.md`](website-deploy.md).

### Legacy parity harness

`bun run scripts/parity/run_parity.ts [--no-build] [--work <dir>]` builds/reuses
`target/debug/ellinify-cli`, creates fresh fake games (including synthetic SoM LTAR archives via
`scripts/parity/ltar_fixture.py`), runs the legacy Python installers (read-only legacy repo from
`ELLINIFY_LEGACY_DIR` or the default path) and the new CLI side by side, and compares installed
trees/hashes, `default.archcfg` bytes, check results, restore behavior (untouched, partial,
modified files), idempotent reinstall, preflight refusals, and legacy overlay restore. Results are
written to `evidence/parity/parity.log` and `evidence/parity/results.json`; the scenario table,
known mismatch, and justified legacy differences are documented in
[`parity-report.md`](parity-report.md). The harness requires `python3` (stdlib only), the legacy
repo, and a Rust build. `scripts/parity/parity.test.ts` (run by `test:scripts`) covers the pure
comparison helpers without the legacy repo.

## How to add tests

- **Rust core:** add a `#[cfg(test)]` test next to the code, or a new integration test file
  `crates/ellinify-core/tests/<area>_<topic>.rs`. Use `testkit`/`tempfile` and fake game trees
  only. Failure-injection stages are available via `InstallOptions::test_fail_stage`.
- **API:** add a test in `crates/ellinify-api/tests/` using `AppPaths` pointing at temp dirs and
  `AppService` builders (`with_catalog_file`, `with_catalog_url`, `with_detect_env`,
  `with_settings`). Use the committed payload zips or temp fixture zips.
- **CLI:** extend `crates/ellinify-cli/tests/cli.rs` using `std::process::Command` with temp
  config/cache/log dirs and fake fixtures; assert exit codes and stdout/stderr separation.
- **Fixtures:** add options to `scripts/fixtures/make_fixtures.ts` and a test in
  `scripts/fixtures/fixtures.test.ts`; keep temp dirs isolated.
- **Scripts/catalog/payloads:** add Bun tests under the relevant `scripts/<area>/` folder; keep
  tests offline (use `file://` or local tiny HTTP servers, not the network). Every file in
  `scripts/` matching `*.test.ts` runs via `bun run test:scripts`.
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

- **Tauri native compile/bundle:** no `pkg-config`, no webkit2gtk-4.1/gtk3 dev headers, no sudo.
  `src-tauri` is excluded from the root Cargo workspace; CI's `tauri` job runs
  `cargo check --manifest-path src-tauri/Cargo.toml` on Linux/Windows after `bun run build:web`.
  Release bundling (`bun run tauri build`) happens only in the tag-triggered release workflow.
- **Windows runtime:** `detect`/`paths` have injected `Platform::Windows` tests and `winreg` is
  `cfg(windows)`, but actual Windows execution / registry / NSIS install / UAC behavior is only
  exercised on Windows CI runners and real machines (not yet verified here).
- **Real game installs / in-game confirmation:** prohibited and unavailable here; all engine tests
  use fake games and the committed payloads. In-game confirmation of both localizations is still
  pending.
- **GitHub Actions execution and real release publishing:** workflows are validated statically
  and via `bash -n`; no runners are executed locally. Live domain/HTTPS/cloud deploy smoke tests
  require the operator.
- **Legacy parity full run:** needs the legacy reference repo at `ELLINIFY_LEGACY_DIR` (available
  in this container) and Python 3; it does not run in CI (CI has no legacy repo). The pure helper
  tests do run in `test:scripts`.
- **Real payload rebuild:** `bun run payloads:build` needs the read-only legacy repo; the
  committed zips mean `payloads:verify` works offline without it.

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
