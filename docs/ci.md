# CI

Continuous integration runs on GitHub Actions via `.github/workflows/ci.yml`.
The release workflow is documented in [`docs/release.md`](./release.md).

## Triggers and permissions

- `push` to `main`
- `pull_request`
- `workflow_dispatch` (manual run)

Top-level permissions are minimal: `contents: read`. No secrets are used in CI, and no
caching is configured (Bun/Rust toolchains and dependencies are fetched on each run).

Both workflows are validated locally by `bun test scripts/ci`
(`scripts/ci/validate_workflows.test.ts` + `validate_nsis_language.test.ts`): YAML parsing with
unique keys, no tab characters, expected triggers/jobs/steps, commands aligned with root
`package.json` scripts, platform matrices, apt dependency list, `bash -n` syntax checks for
inline bash scripts, and NSIS Greek config/string/placeholder checks. The tests do **not**
execute GitHub Actions or PowerShell.

## Jobs

| Job | Runner | What it does |
|---|---|---|
| `web` | `ubuntu-latest` | Bun 1.4.3, frozen install, `payloads:fetch`, `typecheck`, `test:ui`, `test:scripts`, `build:web` |
| `catalog` | `ubuntu-latest` | Bun 1.4.3, frozen install, `payloads:fetch`, `payloads:verify`, `catalog:validate`, deterministic `catalog:build` with `--site-url https://ellinify.remiservices.uk`, then asserts the build outputs exist, the built catalog parses with that `site_url`, mods are v0.2.0 with styles full/subtitles, and payload URLs are GitHub Releases assets |
| `rust` | `ubuntu-latest`, `windows-latest` | Rust stable + rustfmt + clippy, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --locked` |
| `tauri` | `ubuntu-latest`, `windows-latest` | Linux apt dependencies, Bun 1.4.3, Rust stable, frozen install, `bun run build:web`, `cargo check --manifest-path src-tauri/Cargo.toml` |
| `windows-smoke` | `windows-latest` | Bun 1.4.3, Rust stable, frozen install, `bun run tauri build --bundles nsis`, then `scripts/ci/windows-smoke.ps1` (silent install, launch app, verify `%APPDATA%\Ellinify` / `%LOCALAPPDATA%\Ellinify\{cache,logs}`, silent uninstall) — passed in CI run 52735876394 and release run 52736943723 |
| `site` | `ubuntu-latest` | Bun 1.4.3, frozen install, `payloads:fetch`, deterministic `site:build` (also fetches payloads/builds catalog), `site:test` |

### Notes

- `SOURCE_DATE_EPOCH=1798416000` (`2026-12-28T00:00:00Z`) keeps catalog and site builds
  deterministic in CI.
- In the `tauri` job, `bun run build:web` runs **before** `cargo check` because Tauri's
  `generate_context!` requires `frontendDist` (`../dist`) to exist.
- The `tauri` job installs: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`,
  `patchelf`, `libayatana-appindicator3-dev`, `libxdo-dev`, `build-essential`, `curl`, `wget`,
  `file`.
- `src-tauri` is not part of the root Cargo workspace; the `rust` job checks only the workspace
  crates, and the `tauri` job checks the Tauri shell separately.
- Catalog job asserts these outputs are non-empty: `dist/catalog/v1/catalog.json`,
  `dist/checksums.sha256`, `website/public/catalog/v1/catalog.json`,
  `website/src/generated/catalog.json`, and payload zips in `dist/downloads/` and
  `website/public/downloads/`.

## Local equivalents

Run from the repo root (prepend `PATH="$HOME/.cargo/bin:$PATH"` if Rust was installed via rustup).

**web**

```bash
bun install --frozen-lockfile
bun run payloads:fetch
bun run typecheck
bun run test:ui
bun run test:scripts
bun run build:web
```

**catalog**

```bash
bun run payloads:fetch
bun run payloads:verify
bun run catalog:validate
SOURCE_DATE_EPOCH=1798416000 bun run catalog:build --site-url https://ellinify.remiservices.uk
test -s dist/catalog/v1/catalog.json
test -s dist/checksums.sha256
test -s website/public/catalog/v1/catalog.json
test -s website/src/generated/catalog.json
ls dist/downloads website/public/downloads
```

**rust**

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
```

**tauri** (Linux dependencies are required first; see the apt list above)

```bash
bun install --frozen-lockfile
bun run build:web
cargo check --manifest-path src-tauri/Cargo.toml
```

**site**

```bash
bun install --frozen-lockfile
bun run payloads:fetch
SOURCE_DATE_EPOCH=1798416000 bun run site:build
bun run site:test
```

Payload zips are fetched from the independent mod repositories' GitHub Releases
(`payloads:fetch`); CI needs network access to GitHub Releases (or a warm
`ELLINIFY_PAYLOAD_CACHE`).

**workflow validation**

```bash
bun test scripts/ci
```

`bun run check` runs the aggregate local gate for the parts that can run in this container.

## What cannot run locally

- **GitHub Actions themselves** cannot be executed here. CI is verified only by YAML parsing,
  command/script alignment tests, and `bash -n` syntax checks.
- **CI and release jobs** run only on GitHub-hosted runners; v0.1.2 CI (including Linux/Windows
  `rust` and `tauri` checks) and release succeeded there. Locally the container has the Tauri
  native dependencies and the shell was compiled for the Linux AppImage (`bun run tauri build
  --bundles appimage`), tested natively under Xvfb with the live catalog (see
  [`release.md`](release.md)).
- **The Windows matrix** (`rust` / `tauri` / `windows-smoke` on `windows-latest`) cannot be run
  here; Windows code is covered by CI configuration, local unit tests with injected
  environments, and the release workflow build recorded for v0.1.2. A Windows installer has not
  been built or executed locally, and the new `windows-smoke` job has not run on GitHub yet.
- **`scripts/ci/windows-smoke.ps1`** is static-checked locally (markers/commands via
  `validate_workflows.test.ts`) but only executed on `windows-latest`; `-RequireSigned` awaits
  code signing credentials.
- **`cargo test --workspace --locked`** on Windows and release bundling for `.deb`/`.rpm`/NSIS
  (the release workflow) are only exercised on GitHub-hosted runners.

## Maintenance

- Keep commands in workflows aligned with binding root script names in `PLAN.md` §4.8 and
  `package.json`; the workflow test fails if a `bun run <script>` references an unknown script.
- When adding or renaming jobs/steps, update `scripts/ci/validate_workflows.test.ts` and this
  doc.
- Workflow YAML must use spaces (no tabs); duplicate keys are rejected by the validator.
