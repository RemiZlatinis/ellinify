# CI

Continuous integration runs on GitHub Actions via `.github/workflows/ci.yml`.
The release workflow is documented in [`docs/release.md`](./release.md).
The local test layers are listed in [Testing](testing.md); manual Windows checks are in
[Windows build](windows-build.md).

## Triggers and permissions

- `push` to `main`
- `pull_request`
- `workflow_dispatch` (manual run)

Top-level permissions are minimal: `contents: read` (the release job elevates to
`contents: write`). No secrets are used in CI. Bun dependencies are cached between runs
(`actions/cache` on `~/.bun/install/cache`); Rust toolchains are still fetched per run.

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
| `windows-smoke` | `windows-latest` | Bun 1.4.3, Rust stable, frozen install, `bun run tauri build --bundles nsis`, then `scripts/ci/windows-smoke.ps1` (silent install, launch app, verify `%APPDATA%\Ellinify` / `%LOCALAPPDATA%\Ellinify\{cache,logs}`, silent uninstall) |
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
- Latest recorded run: [CI 52754699617](https://github.com/RemiZlatinis/ellinify/actions/runs/52754699617)
  passed all 8 jobs on `main` (`dbb8926`); the v0.1.4 release run is recorded in
  [Release](release.md).

## Local equivalents

Run from the repo root. If Rust was installed via rustup, prefix Cargo commands with
`env PATH="$HOME/.cargo/bin:$PATH"`.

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
env SOURCE_DATE_EPOCH=1798416000 bun run catalog:build --site-url https://ellinify.remiservices.uk
test -s dist/catalog/v1/catalog.json
test -s dist/checksums.sha256
test -s website/public/catalog/v1/catalog.json
test -s website/src/generated/catalog.json
ls dist/downloads website/public/downloads
```

**rust**

```bash
env PATH="$HOME/.cargo/bin:$PATH" cargo fmt --all --check
env PATH="$HOME/.cargo/bin:$PATH" cargo clippy --workspace --all-targets -- -D warnings
env PATH="$HOME/.cargo/bin:$PATH" cargo test --workspace --locked
```

**tauri** (Linux dependencies are required first; see the apt list above)

```bash
bun install --frozen-lockfile
bun run build:web
env PATH="$HOME/.cargo/bin:$PATH" cargo check --manifest-path src-tauri/Cargo.toml
```

**site**

```bash
bun install --frozen-lockfile
bun run payloads:fetch
env SOURCE_DATE_EPOCH=1798416000 bun run site:build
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
- **Tauri native compile/bundle:** this container lacks the GTK/WebKit development packages.
  CI checks the Tauri shell on Linux and Windows; the v0.1.4 release workflow built both
  platforms. Earlier local AppImage smoke evidence is in
  [`../evidence/appimage-release.md`](../evidence/appimage-release.md), but that build cannot be
  reproduced here.
- **Windows runners** (`rust`, `tauri`, `windows-smoke`) cannot run locally. The v0.1.4 CI and
  release smoke jobs passed on `windows-latest`; manual Windows 10/11 QA is still pending.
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
