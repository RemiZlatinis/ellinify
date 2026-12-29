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

  Website (website/)  Astro static pages + generated catalog + payload downloads
  Catalog pipeline    catalog/sources → scripts/catalog/build.ts → dist/ + website/public/...
```

### Repository layout

| Path | Role |
|---|---|
| `crates/ellinify-core` | Pure engine, no Tauri/async runtime; all safety invariants live here |
| `crates/ellinify-api` | Sync app service, serde DTOs, `ApiError`, Greek messages; no Tauri imports |
| `crates/ellinify-cli` | Internal dev/test CLI (clap) over `ellinify-api`; not shipped |
| `src-tauri` | Thin Tauri v2 shell: `lib.rs` builder/state, `commands.rs` (9 commands, install lock, opener), `events.rs` (`install-progress` emit), `logging.rs` (stdout + rotating log file), `capabilities/default.json` (`core:default`, `dialog:allow-open`), restrictive CSP; own `[workspace]`, excluded from root workspace |
| `src` | React 19 + TypeScript app: pages, state, API adapter + mock, i18n, styles, tests |
| `website` | Astro static Greek site; generated catalog/downloads are gitignored |
| `catalog` | Source game/mod JSON, JSON Schemas, credits, payload index + zips |
| `scripts` | TypeScript tooling for payloads, catalog build/validate, fixtures, parity, CI tests |
| `assets/brand` | Brand SVG/PNG sources (logo, mark, icon, OG) |
| `docs` | Contracts, UX copy, architecture, engine, security, testing, CI/release/deploy, ADRs |
| `evidence` | Per-workstream command logs (text) |

## Crate and module responsibilities

### `ellinify-core`

- `config.rs` — constants: app name/version/subtitle, default site/catalog URLs, backup/overlay/
  archcfg names, legacy tool names, environment variable names.
- `types.rs` — strict serde models for source/built catalog, payload index, backup manifest,
  settings; enums (`Platform`, `StoreKind`, `RecipeKind`, `ArchCfgStrategy`, `InstallMode`,
  `InstallStatus`, `ProgressPhase`, `CheckItemStatus`, `RestoreKind`, `RestoreOutcome`, …); safe
  id/sha/path helpers.
- `error.rs` — `CoreError` (`thiserror`) with the 27 contract codes (`code()`, `detail()`).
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
- `install.rs` — overlay install/update/repair with write journal + rollback, `check_overlay`
  (8 contract items), `restore_overlay`, `restore_legacy`, `restore_mod`,
  `detect_install_state`.
- `legacy.rs` — legacy `_greek_mod_backup/manifest.json` parsing/validation and overlay restore
  semantics; archive-mode legacy restore is refused.
- `ltar05.rs` — LTAR v3 (`.arch05`) reader/writer, chunk decode/encode (zlib/raw, 64 KiB chunks),
  table parsing, streaming `patch_archive_file`/`verify_patched_archive`.
- `archive.rs` — Shadow of Mordor archive-mode compatibility: scan `*.arch05` + loose `game/`
  files, patch target entries, backup/verify manifest, check, restore, detect state.
- `settings.rs` — `settings.json` load/save with corrupt-file quarantine, catalog cache
  read/write, manual game dirs.
- `paths.rs` — `AppEnv`/`AppPaths` for config/cache/log dirs (XDG/Linux, APPDATA/LOCALAPPDATA on
  Windows, env overrides), game-dir helper paths.
- `testkit.rs` — deterministic fake SoM/SoW games, legacy/other-mod fixtures, tiny payload
  zips/spec builders for tests (no real game or legacy repo needed).

### `ellinify-api`

- `dto.rs` — camelCase DTOs matching `PLAN.md` §4.7 / `src/lib/contracts.ts`.
- `errors.rs` — `ApiError { code, message, detail, retryable }`.
- `messages_el.rs` — Greek messages for errors, progress phases, statuses, check labels, restore
  outcomes.
- `service.rs` — `AppService`: catalog target resolution (explicit local file/URL > settings
  override > `ELLINIFY_CATALOG_URL` > default), remote fetch/cache-first loading, state assembly
  (catalog + detection + install state), `set_manual_game_dir`, `install_mod` with progress
  callback, `restore_mod`, `check_mod`, `open_known_path`.

### `ellinify-cli`

Internal clap CLI (`catalog validate`, `detect`, `status`, `install`, `check`, `restore`) with
`--catalog-file`/`--catalog-url`, config/cache/log dir overrides, `--json` DTO output on stdout
and progress/errors on stderr. Used by E2E tests and the parity harness; see [`cli.md`](cli.md).

### `src-tauri` (Tauri shell)

`lib.rs` resolves app paths, ensures app directories, builds the log plugin (stdout +
`<log_dir>/ellinify.log`), manages `Arc<AppService>` and an `InstallLock` (one install at a time),
and registers the 9 commands. `commands.rs` runs blocking service work on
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
- `state/AppStateProvider.tsx` — loads app state, subscribes to progress events, exposes actions
  and `useApp`/`useGame` hooks.
- `App.tsx` + `app/` — shell (header/nav/footer, error boundary, view switching).
- `features/library` — game cards, detection status, folder picker, catalog banners.
- `features/game` — game page, safety panel, mod card, install flow dialog, archive-mode section.
- `features/manage` — installed summary, check report, restore confirm/flow.
- `features/settings`, `features/about` — paths, catalog, app dirs, credits/license/notices.
- `i18n/el.ts` + per-feature `copy.ts` — all Greek copy; `styles/` — design tokens and CSS;
  `components/ui/` — accessible primitives (Dialog, ProgressBar, Alert, etc.).

### Website (`website/`)

Astro static site (`output: "static"`, trailing slashes, directory build) with routes `/`,
`/games/`, `/safety/`, `/requests/`, `/credits/`, `/404`. `src/config.ts` holds `SITE_URL`
(`ELLINIFY_SITE_URL`), GitHub/download URLs; `src/content/*` holds Greek content;
`BaseLayout.astro` handles SEO/OG/fonts; `components/RequestForm.astro` +
`src/scripts/requests.ts` build a prefilled GitHub issue URL (no backend). `scripts/verify_site.ts`
checks built pages/assets/catalog/payload hashes/links. Build copies generated catalog/payloads
from the catalog pipeline.

## Data flow: install and restore

1. **Catalog** — `AppService` resolves the catalog URL, uses cached copy when present, or fetches
   over HTTPS (or loopback HTTP) and validates it (`Catalog::from_json_str_remote`); failures are
   reported in `catalog.error` without throwing for `get_app_state`.
2. **Detection** — Steam roots → `libraryfolders.vdf` / `appmanifest_<appid>.acf` → candidate
   dirs, validated against catalog markers; manual override (validated, stored in settings) wins
   over the first valid Steam candidate.
3. **Install request** — UI invokes `install_mod(gameId, mode?)`; service does a quick preflight,
   emits `preparing`/`downloading`/`verifying`/`extracting`/`installing`/`finalizing`/`done`
   progress events, then calls core:
   - `payload::acquire_payload` (cache or download, zip sha256+size verified);
   - `payload::extract_payload` (staging dir, zip safety limits, per-file sha256+size verified);
   - overlay: `install::install_overlay` (backup manifest + original config → atomic overlay files
     → canonical `x64/default.archcfg` line → manifest `installed` → check); archive:
     `archive::install_archive` (LTAR v3 patch + loose files with backup manifest);
   - returns `InstallResultView` with fresh check and updated `AppStateView`.
4. **Restore** — `restore_mod` dispatches app overlay/archive backup or legacy overlay backup;
   restore verifies backup first, restores config only when safe, removes only unmodified overlay
   files, keeps backup on partial restore.
5. **Catalog build** — `scripts/catalog/validate.ts` validates sources + payload zips;
   `build.ts` resolves payload URLs (`${site_url}/downloads/<archive>`), emits
   `dist/catalog/v1/catalog.json`, copies payloads to `dist/downloads/` and website dirs, writes
   `dist/checksums.sha256` deterministically.

Detailed engine semantics: [`install-engine.md`](install-engine.md). Contracts:
[`contracts.md`](contracts.md). Catalog pipeline: [`catalog-authoring.md`](catalog-authoring.md).

## Build and release architecture

- **App UI:** Vite builds `src/` → `dist/`; Tauri `frontendDist` points at `../dist`.
- **Desktop bundles:** `src-tauri` links core/api, exposes the 9 IPC commands and Tauri plugins
  dialog/opener/log, and is compiled only in CI (`tauri` job runs `cargo check` on Linux + Windows
  after `bun run build:web`).
  The tag-triggered release workflow runs `bun run tauri build` on Ubuntu 22.04 (deb/rpm/AppImage)
  and Windows (NSIS), generates `SHA256SUMS.txt`, and creates a **draft** GitHub Release. Bundles
  are unsigned.
- **Website:** `site:build` runs `catalog:build` then `astro build` → `website/dist/` (static HTML,
  hashed `_astro/` assets/fonts, `catalog/v1/catalog.json`, `downloads/*.zip`, `brand/`). Hosting
  is static (Caddy/nginx/Cloudflare Pages/GitHub Pages); see [`website-deploy.md`](website-deploy.md).
- **CI:** jobs `web`, `catalog`, `rust` (Linux/Windows), `tauri` (Linux/Windows), `site`; details
  in [`ci.md`](ci.md) and [`release.md`](release.md).

## Architecture decision records

- [ADR 0001 — Tauri v2 + Rust core + React/TS](adr/0001-tauri-rust-react.md)
- [ADR 0002 — Manifest-driven catalog + payload zips](adr/0002-catalog-manifest.md)
- [ADR 0003 — Astro static site](adr/0003-astro-static-site.md)
- [ADR 0004 — Legacy compatibility, parity, and archive mode](adr/0004-legacy-compat.md)
