# Architecture

Ellinify is a Tauri v2 desktop app (Windows + Linux) with a pure-Rust engine, a React/TypeScript
UI, a JSON catalog built from repo sources, and a static Astro website that hosts the catalog and
payloads. See the ADRs in [`docs/adr/`](adr/) for the decisions behind this shape.

## Component overview

```
                    ┌──────────────────────────── desktop app ────────────────────────────┐
                    │                                                                     │
  React UI (src/)   │  src/main.tsx → App.tsx (library / game / settings / about views)   │
  Vite → dist/      │  state/AppStateProvider  ←  lib/api.ts (typed adapter)              │
                    │        │                        │                                   │
                    │        │ hooks                  │ invoke(command, args)             │
                    │        │                        │ listen("install-progress")        │
                    │        ▼                        ▼                                   │
  Tauri shell       │  src-tauri/ (Tauri v2, Rust, own Cargo workspace)                   │
  (CI-compiled)     │     commands → ellinify-api::AppService                             │
                    │     plugins: dialog (folder picker), opener (known paths), log      │
                    └────────────────────────────┬────────────────────────────────────────┘
                                                 │
  ellinify-api      ┌────────────────────────────▼────────────────────────────────────────┐
  (crates/)         │ AppService: catalog fetch/cache, settings, detection merge,         │
                    │ state assembly, progress events, install/restore/check dispatch,   │
                    │ open_known_path; DTOs (camelCase), ApiError, Greek messages        │
                    └───────────────┬─────────────────────────────────┬───────────────────┘
                                    │                                 │
  ellinify-core     ┌───────────────▼───────────────┐   ┌─────────────▼───────────────────┐
  (pure Rust)       │ catalog · detect · fsutil ·   │   │ payload acquire/extract         │
                    │ archcfg · backup · install ·  │   │ (cache → verify → staging)      │
                    │ legacy · ltar05 · archive ·   │   │ settings · paths                │
                    │ types · error · testkit       │   │                                 │
                    └───────────────────────────────┘   └─────────────────────────────────┘

  Website (website/)  Astro static pages + generated catalog + local payload mirror
  Catalog pipeline    catalog/sources + mod repo GitHub Releases payloads → scripts/catalog/build.ts
                      → dist/ + website/public/... (catalog release asset published by operator)
```

### Repository layout

| Path | Role |
|---|---|
| `crates/ellinify-core` | Pure engine, no Tauri/async runtime; all safety invariants live here |
| `crates/ellinify-api` | Sync app service, serde DTOs, `ApiError`, Greek messages; no Tauri imports |
| `crates/ellinify-cli` | Internal dev/test CLI (clap) over `ellinify-api`; not shipped |
| `src-tauri` | Thin Tauri v2 shell: `lib.rs` builder/state, `commands.rs` (10 commands incl. Windows-only `restart_as_admin`, install lock, opener), `events.rs` (`install-progress` emit), `logging.rs` (stdout + rotating log file), `capabilities/default.json` (`core:default`, `dialog:allow-open`), restrictive CSP; own `[workspace]`, excluded from root workspace |
| `src` | React 19 + TypeScript app: pages, state, API adapter + mock, i18n, styles, tests |
| `website` | Astro static Greek site; generated catalog/downloads are gitignored |
| `catalog` | Source game/mod JSON (`recipe.styles`), JSON Schemas, credits, payload index; payload zips are fetched into `catalog/payloads/` from the mod repos' GitHub Releases and gitignored |
| `scripts` | TypeScript tooling for payload fetch/verify, catalog build/validate, fixtures, parity, release verifier, CI tests |
| `assets/brand` | Brand SVG/PNG sources (logo, mark, icon, OG) |
| `docs` | Contracts, UX copy, architecture, engine, security, testing, CI/release/deploy, ADRs |
| `evidence` | Per-workstream command logs (text) |

### Where the contracts live (read these first)

| Question | Source of truth |
|---|---|
| Catalog/manifest/settings JSON shape | `PLAN.md` §4.4 + `catalog/schema/*.json` (+ [`contracts.md`](contracts.md)) |
| Tauri commands, DTOs, error codes | `PLAN.md` §4.7 + `crates/ellinify-core/src/{types,error}.rs` + `src/lib/contracts.ts` |
| Install/restore semantics | `crates/ellinify-core/src/{install,archive,legacy}.rs` (+ [`install-engine.md`](install-engine.md)) |
| Safety invariants | `PLAN.md` §5 + [`security.md`](security.md); enforced in `fsutil.rs`/`payload.rs`/`backup.rs` |

## Crate and module responsibilities

### `ellinify-core`

- `config.rs` — constants: app name/version/subtitle, default site/catalog URLs, backup/overlay/
  archcfg names, legacy tool names, environment variable names.
- `types.rs` — strict serde models for source/built catalog (including `recipe.styles`,
  `RecipeStyle`, optional source `payload.url`), payload index, backup manifest (optional `style`),
  settings; enums (`Platform`, `StoreKind`, `RecipeKind`, `ArchCfgStrategy`, `InstallMode`,
  `InstallStatus`, `ProgressPhase`, `CheckItemStatus`, `RestoreKind`, `RestoreOutcome`, …); safe
  id/sha/path helpers.
- `error.rs` — `CoreError` (`thiserror`) with the 28 contract codes (`code()`, `detail()`).
- `detect.rs` — VDF/ACF parser, Steam root/library discovery (Linux paths + Flatpak, Windows
  registry via `winreg` behind `#[cfg(windows)]` + fallbacks), `DetectEnv` injectable for tests,
  `detect_steam`, manual folder validation, strong-marker/loose-glob matching.
- `fsutil.rs` — SHA-256 helpers, `atomic_write_bytes` (same-dir temp + fsync + rename),
  `write_probe_writable`, `safe_join`, `path_is_within`, empty-dir cleanup.
- `archcfg.rs` — marker/hotchunk line matching and byte-preserving install/strip logic for
  `append_end` and `insert_after_hotchunk`; `ArchCfgState` (present/active/CRLF/marker indices).
- `payload.rs` — `acquire_payload` (cache under `<cache>/downloads/<sha>.zip`, streaming download
  via blocking reqwest/rustls, size/hash verification, atomic persist), `extract_payload`
  (staging temp dir, zip entry/path/type/size limits, per-file hash/size verification).
- `catalog.rs` — built/source catalog parsing and validation (`CatalogOrigin` local vs remote;
  URL rules, payload hashes/sizes/files, recipe paths, strategies, compatibility archive files).
- `backup.rs` — `_ellinify_backup/manifest.json` validation/load/save, backup file write/verify,
  manifest path safety checks.
- `install.rs` — overlay install/update/repair/style switch with write journal + rollback,
  `_with_style` variants, `check_overlay` (9 contract items incl. `style`), `restore_overlay`,
  `restore_legacy`, `restore_mod`, `detect_install_state` (exposes `installed_style`).
- `legacy.rs` — legacy `_greek_mod_backup/manifest.json` parsing/validation (v0.1 missing `style`
  defaults to `full`, v0.2 style parsed) and overlay restore semantics; archive-mode legacy restore
  is refused.
- `ltar05.rs` — LTAR v3 (`.arch05`) reader/writer, chunk decode/encode (zlib/raw, 64 KiB chunks),
  table parsing, streaming `patch_archive_file`/`verify_patched_archive`.
- `archive.rs` — Shadow of Mordor archive-mode compatibility: scan `*.arch05` + loose `game/`
  files, per-style target payload mapping (`full` / `subtitles`), patch target entries,
  backup/verify manifest, check, restore, detect state.
- `hashcache.rs` — persistent SHA-256 cache (`hash-cache.json` in the cache dir) keyed by
  path + size + mtime; lets unchanged multi-GB `.arch05` archives skip re-reading on every
  check. Any size/mtime change invalidates the entry; payload/staged-file verification in
  `payload.rs`/`install.rs` always hashes bytes directly.
- `settings.rs` — `settings.json` load/save with corrupt-file quarantine, catalog cache
  read/write, manual game dirs.
- `paths.rs` — `AppEnv`/`AppPaths` for config/cache/log dirs (XDG/Linux, APPDATA/LOCALAPPDATA on
  Windows, env overrides), game-dir helper paths.
- `testkit.rs` — deterministic fake SoM/SoW games, legacy/other-mod fixtures, tiny payload
  zips/spec builders for tests (no real game or mod repo checkout needed).

### `ellinify-api`

- `dto.rs` — camelCase DTOs matching `PLAN.md` §4.7 / `src/lib/contracts.ts`.
- `errors.rs` — `ApiError { code, message, detail, retryable }`.
- `messages_el.rs` — Greek messages for errors, progress phases, statuses, check labels, restore
  outcomes.
- `service.rs` — `AppService`: catalog target resolution (explicit local file/URL > settings
  override > `ELLINIFY_CATALOG_URL` > default site catalog URL), remote
  fetch/cache-first loading, state assembly (catalog + detection + install state incl.
  `installedStyle` and `styles`), `set_manual_game_dir`, `install_mod` /
  `install_mod_with_style` with progress callback, `restore_mod`, `check_mod`, `open_known_path`.

### `ellinify-cli`

Internal clap CLI (`catalog validate`, `detect`, `status`, `install --style <id>`, `check`,
`restore`) with `--catalog-file`/`--catalog-url`, config/cache/log dir overrides, `--json` DTO
output on stdout and progress/errors on stderr. Used by E2E tests and the parity harness; see
[`cli.md`](cli.md).

### `src-tauri` (Tauri shell)

`lib.rs` resolves app paths, ensures app directories, builds the log plugin (stdout +
`<log_dir>/ellinify.log`), manages `Arc<AppService>` and an `InstallLock` (one install at a time),
and registers the 10 commands (the 9 in [`contracts.md`](contracts.md) plus Windows-only
`restart_as_admin`, v0.1.3). `commands.rs` runs blocking service work on
`tauri::async_runtime::spawn_blocking`, converts failures to `ApiError`, emits progress events,
and opens only backend-resolved known paths via the opener plugin. `events.rs` emits
`install-progress`; `logging.rs` configures log levels/rotation. Capabilities grant only
`core:default` + `dialog:allow-open`; `tauri.conf.json` sets an explicit CSP and dev CSP. The
crate is built/checked only in CI and the release workflow; see [`ci.md`](ci.md) and
[`release.md`](release.md).

### Frontend (`src/`)

- `lib/contracts.ts` — TS mirror of DTOs/commands/error codes; `lib/api.ts` — typed command
  wrapper, Tauri adapter (`invoke`, `listen("install-progress")`, dialog `open`), browser mock
  mode selection via `__TAURI_INTERNALS__` / `?mock=1`; `lib/api.mock.ts` — deterministic stateful
  scenarios; `lib/errors.ts` — error normalization + Greek copy mapping.
- `state/AppStateProvider.tsx` — loads app state with startup remote catalog refresh
  (`refreshCatalog: true`), subscribes to progress events, exposes actions (`updateGame`,
  `updateAll` sequential batch with shared progress/partial-failure capture) and
  `useApp`/`useGame` hooks.
- `App.tsx` + `app/` — shell (header/nav/footer, update badge, error boundary, view switching).
- `features/library` — game cards, detection status, folder picker, catalog banners, update banner
  («Ενημέρωση όλων»), inline update progress.
- `features/game` — game page, safety panel, mod card, style chooser (`StyleChooser`), style
  switch, install flow dialog, archive-mode section, one-click «Ενημέρωση» for updates.
- `features/manage` — installed summary (incl. installed style), check report, restore confirm/flow.
- `features/settings`, `features/about` — paths, catalog, app dirs, credits/license/notices.
- `i18n/el.ts` + per-feature `copy.ts` — all Greek copy; `styles/` — design tokens and CSS;
  `components/ui/` — accessible primitives (Dialog, ProgressBar, Alert, etc.).

### Website (`website/`)

Astro static site (`output: "static"`, trailing slashes, directory build) with routes `/`,
`/games/`, `/safety/`, `/requests/`, `/credits/`, `/download/`, `/404`. `src/config.ts` holds `SITE_URL`
(`ELLINIFY_SITE_URL`; production default `https://ellinify.remiservices.uk`, Vercel custom
domain; app catalog is served from there; release assets live on GitHub Releases),
`GITHUB_URL` (`https://github.com/RemiZlatinis/ellinify`), download URLs
(`LINUX_DOWNLOAD_URL` → `Ellinify_0.1.4_amd64.AppImage`; `LINUX_DEB_DOWNLOAD_URL` →
`Ellinify_0.1.4_amd64.deb`; `WINDOWS_DOWNLOAD_URL` → `Ellinify_0.1.4_x64-setup.exe`;
`AUR_PACKAGE_URL` → `ellinify-bin` on the Arch User Repository); game mod credits link to the two mod repositories;
`src/content/*` holds Greek content (both styles per mod);
`BaseLayout.astro` handles SEO/OG/fonts; `components/RequestForm.astro` +
`src/scripts/requests.ts` build a prefilled GitHub issue URL (no backend). `scripts/verify_site.ts`
checks built pages/assets/catalog/payload URLs (external `http(s)` URL ending with `/<archive>`),
local mirror zip hashes/sizes, and links. Build copies generated catalog and fetched payload mirror
zips from the catalog pipeline.

## Data flow: install and restore

1. **Catalog** — `AppService` resolves the catalog URL, uses cached copy when present, or fetches
   over HTTPS (or loopback HTTP) and validates it (`Catalog::from_json_str_remote`); failures are
   reported in `catalog.error` without throwing for `get_app_state`.
2. **Detection** — Steam roots → `libraryfolders.vdf` / `appmanifest_<appid>.acf` → candidate
   dirs, validated against catalog markers; manual override (validated, stored in settings) wins
   over the first valid Steam candidate.
3. **Install / update / style request** — UI invokes `install_mod(gameId, mode?, style?)`;
   service resolves the requested style (explicit/inherited/default), does a quick preflight,
   emits `preparing`/`downloading`/`verifying`/`extracting`/`installing`/`finalizing`/`done`
   progress events, then calls core:
   - `payload::acquire_payload` (cache or HTTPS download from catalog payload URL, zip
     sha256+size verified);
   - `payload::extract_payload` (staging dir, zip safety limits, per-file sha256+size verified);
   - overlay: `install::install_overlay_with_style` (backup manifest + original config → atomic
     selected-style overlay files → stale-style cleanup → canonical `x64/default.archcfg` line →
     manifest `installed` + `style` → check); archive:
     `archive::install_archive_with_style` (LTAR v3 patch for selected style + loose files with
     backup manifest);
   - returns `InstallResultView` with fresh check and updated `AppStateView`.
   The library polls/refreshes catalog and exposes `updateGame`/`updateAll` for games with
   `update_available`; updates use the installed style and keep the pristine backup.
4. **Restore** — `restore_mod` dispatches app overlay/archive backup or legacy overlay backup
   (v0.1/v0.2); restore verifies backup first, restores config only when safe, removes only
   unmodified overlay files, keeps backup on partial restore.
5. **Catalog build** — `payloads:fetch` downloads the v0.2.0 zips from the mod repos' GitHub
   Releases into gitignored `catalog/payloads/` and verifies hashes; `scripts/catalog/validate.ts`
   validates sources + payload zips; `build.ts` resolves payload URLs (source `payload.url` when
   present, else `${site_url}/downloads/<archive>`), emits `dist/catalog/v1/catalog.json`, copies
   payloads to `dist/downloads/` and website mirror dirs, writes `dist/checksums.sha256`
   deterministically. The built catalog is served at
   `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (app default) and mirrored as the
   `catalog` release asset at
   `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`; update the
   mirror after catalog changes with
   `gh release upload catalog dist/catalog/v1/catalog.json --clobber`.

Detailed engine semantics: [`install-engine.md`](install-engine.md). Contracts:
[`contracts.md`](contracts.md). Catalog pipeline: [`catalog-authoring.md`](catalog-authoring.md).

## Build and release architecture

- **App UI:** Vite builds `src/` → `dist/`; Tauri `frontendDist` points at `../dist`.
- **Desktop bundles:** `src-tauri` links core/api, exposes the 10 IPC commands and Tauri plugins
  dialog/opener/log, and is compiled locally for the Linux AppImage build (`bun run tauri build
  --bundles appimage`); CI's `tauri` job checks `cargo check` on Linux + Windows after
  `bun run build:web`, and `windows-smoke` builds the Greek NSIS installer and runs
  `scripts/ci/windows-smoke.ps1` (install/launch/uninstall) on Windows. The tag-triggered
  release workflow runs `bun run tauri build` on Ubuntu 22.04 (deb/rpm/AppImage) and Windows
  (NSIS), runs the Windows smoke test, generates `SHA256SUMS.txt`, and creates a **draft** GitHub
  Release (v0.1.4 published; asset names in `website/src/config.ts` are the current source of
  truth). Bundles are unsigned by early-stage decision (optional future signing). The earlier
  locally built `Ellinify_0.1.0_amd64.AppImage` (tested natively under Xvfb with the live
  catalog, see `STATUS.md`) is a historical test artifact, not the current release; current
  assets are the v0.1.4 files on GitHub Releases (AppImage, `.deb`, Windows NSIS `.exe`).
- **Website:** `site:build` runs `payloads:fetch` + `catalog:build` then `astro build` →
  `website/dist/` (static HTML, hashed `_astro/` assets/fonts, `catalog/v1/catalog.json`, local
  `downloads/*.zip` mirror, `brand/`). The production site at `https://ellinify.remiservices.uk`
  (Vercel) is the canonical landing page/catalog host (`ELLINIFY_SITE_URL` overrides build URL);
  the GitHub `catalog` Release asset is a mirror. Hosting is static; see
  [`website-deploy.md`](website-deploy.md).
- **CI:** jobs `web`, `catalog`, `rust` (Linux/Windows), `tauri` (Linux/Windows), `windows-smoke`,
  `site`; details in [`ci.md`](ci.md) and [`release.md`](release.md). Windows handoff:
  [`windows-build.md`](windows-build.md).

## Architecture decision records

- [ADR 0001 — Tauri v2 + Rust core + React/TS](adr/0001-tauri-rust-react.md)
- [ADR 0002 — Manifest-driven catalog + payload zips](adr/0002-catalog-manifest.md)
- [ADR 0003 — Astro static site](adr/0003-astro-static-site.md)
- [ADR 0004 — Legacy compatibility, parity, and archive mode](adr/0004-legacy-compat.md)
