# Ellinify — Implementation Plan (v1, 2026-12-29)

> **How to execute this plan:** the coordinator (main thread) runs `/goal implement the PLAN.md`.
> It spawns **30 sub-agents (A01–A30)**, all using **DeepSeek V4.1 Flash 1214 Max**
> (`opencode-go/deepseek-v4.1-flash#max`), follows the waves in §7, verifies every wave,
> and commits the result. Workers read `AGENTS.md` first, then their workstream in this file.

---

## 1. Product brief

**Ellinify** — «Ελληνικές μεταφράσεις για παιχνίδια PC»
(site tagline candidate: «Ελληνικά στα παιχνίδια σου. Χωρίς κόπο, χωρίς ρίσκο.»)

Open-source desktop app (Windows + Linux) that installs and manages **Greek text localizations**
for supported PC games. First supported games:

- **Middle-earth: Shadow of Mordor** (Steam app `241930`, game id `shadow-of-mordor-goty`) — all editions
- **Middle-earth: Shadow of War** (Steam app `356190`, game id `shadow-of-war`) — all editions

### Audience & positioning

- **Audience:** Greek players only. UI, catalog content and website are in **Greek** (el-GR).
- **Catalog:** curated by the author only (one open-source app, author-owned catalog).
- **Scope:** localization mods only (text; English voice stays). One mod per game in v1: `greek-el`.
- **Platforms:** Windows + Linux at launch. **Steam only on day 0**; manual game-folder selection is
  always available and must be validated. GOG is designed-for but not implemented in v1.
- **Feel:** **safe** and **easy**. Modern, plain, clear. No clutter, no accounts, no telemetry.
- **Game requests:** via the website (GitHub issue template + prefilled form); the author decides.

### Non-goals (v1)

- General mod manager, non-localization mods, multiple languages, audio/dubbing.
- Community submissions, user accounts, cloud sync, telemetry.
- Public CLI product (internal `ellinify-cli` only for dev/tests).
- Auto-elevation/UAC relaunch (v1 returns a clear error + hint to run as administrator).
- Auto-updater for the app itself (website/GitHub Releases only).
- GOG/Epic/Heroic detection (reserved in data model: `store: "gog"` may exist in types, not detected).
- Real game installation testing (no real game in build environment; fake fixtures only).

### Success criteria

1. A Greek user on Windows or Linux can download the app, see detected game(s) (or pick the folder),
   click install, watch progress, and end with a verified installed localization; restore returns the
   game files byte-identical to before.
2. Adding a game later = new catalog JSON files (+ engine recipe support only if its install layout
   is new), without UI changes.
3. All safety invariants (§5.8) hold in automated tests on fake game fixtures (real payloads included).
4. Website (Greek) builds statically with catalog + payload downloads + game-request flow and deploy docs.
5. All checks that can run in this environment pass; limitations of the environment are documented
   honestly in `VERIFICATION.md`.

---

## 2. Execution model (for coordinator & workers)

### 2.1 Model policy (hard requirement)

Every worker sub-agent **MUST** run **DeepSeek V4.1 Flash 1214 Max**. On the native `subagent` tool
pass `model: "opencode-go/deepseek-v4.1-flash#max"` (provider `opencode-go`, model
`deepseek-v4.1-flash`, variant `max`). Do **not** substitute another model, the `-fast` variant, or
the free tier. If the model string is unavailable, stop and report to the operator.

### 2.2 Workers (30)

- One agent per workstream **A01–A30** (§6). Do not merge workstreams to save agents; the operator
  budgeted 20–30 agents.
- Each agent gets: repo path, instruction to read `AGENTS.md`, `PLAN.md` §4–§5, its own §6 entry,
  its owned paths, and the handoff format in `AGENTS.md`.
- If an agent under-delivers or fails, replace it with a fresh agent (same model) with the failed
  agent's report + concrete gaps. Do not silently accept failing tests.
- Workers **must not** run `git add/commit/stash/reset/checkout` (the coordinator commits per wave).
- Workers **must not** add dependencies unless listed in §4.5/§4.6. If truly needed, report to
  coordinator instead of editing shared manifests.
- Only edit paths listed under your workstream's **Owns**. Shared-file changes (root `Cargo.toml`,
  `lib.rs` wiring, `package.json`, `App.tsx`, `README.md`) go through the coordinator.

### 2.3 Coordinator duties per wave

1. Spawn all agents in the wave in parallel (native `subagent`, `agent: "general"`, model above).
2. Read every report; check owned paths actually exist; run the **wave gate** commands yourself.
3. Fix or delegate small integration glue (module declarations, imports, placeholder replacement).
   Never let a red gate pass to the next wave.
4. Write a short evidence log `evidence/wave-<n>.md` (commands + key output), commit the wave
   (`[Axx] <summary>`). Generated dirs stay gitignored.
5. Track acceptance checkboxes in §8; final report lives in `VERIFICATION.md`.

### 2.4 Invocation prompts

Use prompts like:

> You are agent **A07** in repo `/home/remi/.t3/projects/ellinify`. Read `AGENTS.md` and `PLAN.md`
> (§4, §5, §6 A07). Implement A07 fully in your owned paths. Do not run git write commands; do not
> edit files outside your owned paths; do not add dependencies. Run your tests and return the
> handoff report from `AGENTS.md`.

---

## 3. Environment & constraints (verified 2026-12-29)

- Container: Ubuntu 26.04, 12 cores, **no passwordless sudo** → **cannot install apt packages**.
- Available: `bun 1.4.3`, `node 26.14`, `git 2.53`, `gh 2.91`, `python3 3.14`, `gcc/g++/make`, `curl`.
- **Rust is NOT installed** (no cargo/rustc/rustup). A01 installs rustup in user space:
  `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable && rustup component add rustfmt clippy`
  (then `PATH="$HOME/.cargo/bin:$PATH"`).
- **Tauri cannot be compiled locally**: no `pkg-config`, no `webkit2gtk-4.1`/`gtk+-3.0` dev headers,
  no `libsoup` dev. Therefore:
  - `src-tauri` is **excluded** from the Cargo workspace (§4.2). Local checks run
    `cargo test/clippy/fmt --workspace` on `crates/ellinify-core`, `ellinify-api`, `ellinify-cli`.
  - All app logic lives in pure-Rust `ellinify-api` (fully testable); `src-tauri` is a thin shell
    reviewed against Tauri v2 docs, compiled only in CI (`.github/workflows/ci.yml` job `tauri`).
  - Frontend is fully testable/built in browser/mock mode (`bun run test:ui`, `bun run build:web`).
- Windows cannot be executed here; Windows code is reviewed + covered by CI config. Use `#[cfg]`
  carefully and keep platform-specific code isolated.
- **Legacy source of truth (READ-ONLY, never modify):**
  `/home/remi/.t3/scratch/2026-12-29-i-have-a-wild-idea-3bee9dfc`
  (override env `ELLINIFY_LEGACY_DIR`). Key inputs:
  - SoM package: `dist/shadow-of-mordor-greek/` (`tools/install.py`, `payload/`, `README.md`, `CREDITS.md`)
  - SoW package: `dist-sow/shadow-of-war-greek/` (`tools/sow_install.py`, `payload/`, `README.md`, `CREDITS.md`)
  - research: `research/installer.md`, `research/sow-installer.md`, `research/ltar05.md`, `research/goty-overlay-guide.md`
- Fake game fixtures only. **Never touch a real Steam/game folder** even if found.
- Network: crates.io / npm / GitHub reachable. Keep runtime network use limited to catalog + payloads.
- Production site/catalog domain: `https://ellinify.remiservices.uk`, overridable via
  `ELLINIFY_CATALOG_URL` / `ELLINIFY_SITE_URL`. Document operator TODOs (`docs/release.md`).

---

## 4. Architecture & repository layout

### 4.1 Stack

- **Desktop shell:** Tauri v2 (Rust), Windows NSIS + Linux deb/rpm/AppImage.
- **Core engine:** pure Rust crates (`ellinify-core`, `ellinify-api`, `ellinify-cli`).
- **App UI:** React 19 + TypeScript (strict) + Vite 6, plain CSS design tokens (no UI library),
  `lucide-react` icons, Inter variable font (Greek subset, OFL), Vitest + Testing Library.
- **Website:** Astro (static output, TypeScript, zero client framework; tiny vanilla JS only for
  progressive enhancement), Greek-first, same brand tokens.
- **Tooling:** Bun 1.4 for JS/TS scripts, tests, package management; Cargo for Rust; GitHub Actions CI.
- **Catalog:** JSON files in repo → `scripts/catalog/build.ts` → `dist/catalog/v1/catalog.json`
  (+ copies into `website/public/` and `website/src/generated/`). Payload zips live in
  `catalog/payloads/` (committed, ~22 MB) so CI and site builds are reproducible.

### 4.2 Repository tree (target)

```
/                       root app package (React UI) + Bun workspace (["website"])
├── AGENTS.md  PLAN.md  README.md  LICENSE  CONTRIBUTING.md  SECURITY.md  THIRD_PARTY_NOTICES.md
├── VERIFICATION.md  STATUS.md            (A29/A30)
├── package.json  bun.lock  tsconfig.json  vite.config.ts  vitest.config.ts  index.html
├── .gitignore  .editorconfig  .github/workflows/{ci.yml,release.yml}
├── .github/ISSUE_TEMPLATE/{game-request.yml,config.yml}
├── src/                                  React app (see §4.7)
│   ├── main.tsx  App.tsx  vite-env.d.ts
│   ├── app/  components/ui/  styles/  lib/  state/  i18n/  test/
│   └── features/{library,game,manage,settings,about}/ (+ per-feature copy.ts, tests)
├── src-tauri/                            excluded from root Cargo workspace (own [workspace])
│   ├── Cargo.toml  build.rs  tauri.conf.json  capabilities/default.json
│   ├── icons/                            generated by A03
│   └── src/{main.rs,lib.rs,commands.rs,events.rs,logging.rs}
├── crates/
│   ├── ellinify-core/src/{lib.rs,config.rs,types.rs,error.rs,testkit.rs,catalog.rs,
│   │     detect.rs,fsutil.rs,archcfg.rs,payload.rs,backup.rs,install.rs,legacy.rs,
│   │     ltar05.rs,archive.rs,settings.rs,paths.rs}
│   ├── ellinify-api/src/{lib.rs,dto.rs,errors.rs,service.rs,messages_el.rs}
│   └── ellinify-cli/src/main.rs
├── Cargo.toml                            workspace: crates/* (exclude src-tauri)
├── catalog/
│   ├── schema/{source.schema.json,catalog.schema.json,payloads.schema.json}
│   ├── games/{shadow-of-mordor-goty.json,shadow-of-war.json}
│   ├── mods/<game-id>/greek-el.json
│   ├── credits/{shadow-of-mordor-goty.md,shadow-of-war.md}
│   └── payloads/{index.json,shadow-of-mordor-greek-0.1.0.zip,shadow-of-war-greek-0.1.0.zip}
├── scripts/
│   ├── payloads/{import_legacy.ts,*.test.ts}
│   ├── catalog/{build.ts,validate.ts,lib.ts,*.test.ts}
│   ├── fixtures/{make_fixtures.ts}
│   ├── parity/                           A14 legacy parity harness
│   ├── ci/  release/  qa/
├── website/
│   ├── package.json  astro.config.mjs  tsconfig.json
│   ├── public/{brand/,robots.txt}        (catalog/ & downloads/ are generated, gitignored)
│   ├── src/{layouts,components,styles,lib,content,generated,pages}/
│   ├── scripts/verify_site.ts
│   └── tests/
├── assets/brand/                         logo/icon/OG sources
├── docs/                                 architecture, contracts, adr/, ux-copy, guides, reports
├── evidence/                             wave + QA + RC logs (text)
└── dist/                                 generated (gitignored): catalog/, downloads/, web build
```

### 4.3 Rust crates

- `ellinify-core`: pure engine, no Tauri, no async runtime. Modules per §6 ownership.
  - `config.rs`: constants — `APP_NAME="Ellinify"`, `SUBTITLE_EL="Ελληνικές μεταφράσεις για παιχνίδια PC"`,
    `DEFAULT_CATALOG_URL="https://ellinify.remiservices.uk/catalog/v1/catalog.json"`,
    `BACKUP_DIR="_ellinify_backup"`, `LEGACY_BACKUP_DIR="_greek_mod_backup"`, `OVERLAY_DIR="el_overlay"`,
    `ARCHCFG_REL="x64/default.archcfg"`, `OVERLAY_LINE="..\\el_overlay"`, `LEGACY_DIRS`.
- `ellinify-api`: app-facing sync service + serde DTOs (camelCase) + Greek message bundle +
  `ApiError`. **No Tauri imports.** Fully unit/integration tested.
- `ellinify-cli`: internal dev CLI using `ellinify-api` (not shipped).
- `src-tauri`: Tauri v2 shell. `Cargo.toml` has its own empty `[workspace]` and path deps to
  `../crates/ellinify-core`, `../crates/ellinify-api`.

### 4.4 Catalog contract (binding)

**Game id / mod id:** `shadow-of-mordor-goty`, `shadow-of-war`; mod `greek-el` v`0.1.0`.
(Game ids are stable internal identifiers; display titles and mod copy must stay edition-neutral and
cover every edition of each supported game.)

`catalog/games/<id>.json` (source):
```json
{
  "schema_version": 1,
  "id": "shadow-of-mordor-goty",
  "title": "Middle-earth™: Shadow of Mordor™",
  "title_el": "Middle-earth: Shadow of Mordor",
  "summary_el": "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (Steam).",
  "stores": [{ "store": "steam", "app_id": "241930", "steam_dir_hints": ["ShadowOfMordor", "Shadow of Mordor"] }],
  "platforms": ["windows", "linux"],
  "validation": {
    "strong_markers": ["x64/default.archcfg", "x64/ShadowOfMordor.exe", "ShadowOfMordor.exe"],
    "loose_globs": ["*.arch05"]
  },
  "mods": ["greek-el"]
}
```
For `shadow-of-war`: app_id `356190`, `steam_dir_hints: ["ShadowOfWar", "Shadow of War"]`,
strong markers `["x64/default.archcfg","x64/ShadowOfWar.exe","ShadowOfWar.exe"]`,
loose globs `["*.arch06", "x64/*.arch06"]`.

`catalog/mods/<game-id>/<mod-id>.json` (source):
```json
{
  "schema_version": 1,
  "game_id": "shadow-of-mordor-goty",
  "id": "greek-el",
  "name_el": "Ελληνικά (Κείμενο)",
  "version": "0.1.0",
  "released_at": "2026-12-29",
  "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
  "payload": { "id": "shadow-of-mordor-greek", "archive": "shadow-of-mordor-greek-0.1.0.zip" },
  "recipe": {
    "kind": "overlay",
    "files": [
      { "payload_file": "globalresources_en.embb", "dest": "el_overlay/globalbundles/globalresources_en.embb" },
      { "payload_file": "font_latin.embb", "dest": "el_overlay/interface/bundles/gfx/font_latin.embb" }
    ],
    "config_line": {
      "path": "x64/default.archcfg",
      "line": "..\\el_overlay",
      "strategy": "append_end",
      "require_crlf": true
    },
    "compat_archive_mode": {
      "kind": "som-archive",
      "required_payload_files": ["globalresources_en.embb","globalresources_en.bndlxml05","font_latin.embb","font_latin.bndlxml05"]
    }
  },
  "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
  "notes_el": ["Στο Steam: Ιδιότητες → Γλώσσα → English.", "Τα αγγλικά voice μένουν αγγλικά."],
  "changelog_el": [{ "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }],
  "credits_ref": "catalog/credits/shadow-of-mordor-goty.md",
  "license": "Fan-made localization (see credits)"
}
```
SoW differences: payload `["shadow-of-war-greek", "shadow-of-war-greek-0.1.0.zip"]`; files:
`string.strdb → el_overlay/database/string/enus/string.strdb`,
`font_latin.embb → el_overlay/interface/bundles/gfx/font_latin.embb`,
`font_latin.bndl → el_overlay/interface/bundles/gfx/font_latin.bndl`,
`fonts_latin.gfx → el_overlay/interface/fonts/fonts_latin.gfx`;
`config_line.strategy: "insert_after_hotchunk"`; no `compat_archive_mode`.

**Built** `dist/catalog/v1/catalog.json`:
```json
{
  "schema_version": 1,
  "generated_at": "2026-12-29T00:00:00Z",
  "app_min_version": "0.1.0",
  "site_url": "https://ellinify.remiservices.uk",
  "games": [
    { ...game fields..., "mods": [
      { ...mod fields...,
        "payload": {
          "url": "https://ellinify.remiservices.uk/downloads/shadow-of-mordor-greek-0.1.0.zip",
          "sha256": "<64 hex>", "size": 123,
          "files": [{ "name": "globalresources_en.embb", "sha256": "<64 hex>", "size": 3951288 }]
        } }
    ] }
  ]
}
```
- Source schema rejects unknown fields (`additionalProperties: false`); built schema is a superset
  adding resolved `payload` object on each mod (remove source `payload.id/archive`? keep both
  `payload_archive`? No: built mod replaces `payload` with resolved object including `url, sha256,
  size, files`; keep `payload.id`/`payload.archive` removed in built).
- `catalog/payloads/index.json`:
```json
{ "schema_version": 1, "payloads": [
  { "id": "shadow-of-mordor-greek", "archive": "shadow-of-mordor-greek-0.1.0.zip",
    "sha256": "...", "size": 0, "files": [ { "name": "font_latin.embb", "sha256": "1fd801...", "size": 2793349 } ] }
]}
```
- Payload URLs: absolute `${site_url}/downloads/${archive}`. Site URL precedence:
  `--site-url` > env `ELLINIFY_SITE_URL` > `https://ellinify.remiservices.uk`.
- Loader security: remote catalogs (`http(s)`) may only use `http(s)` payload URLs; `file://` payload
  URLs are allowed only when catalog came from a local file / CLI flag (dev/tests). Remote catalog
  URL must be `https://` except `http://127.0.0.1|localhost` (dev/tests).

### 4.5 Rust dependencies (pre-added by A01, do not add more)

- Workspace root `Cargo.toml`: `[workspace] members = ["crates/ellinify-core","crates/ellinify-api","crates/ellinify-cli"]`, `resolver = "2"`.
- `ellinify-core`: `serde` (derive), `serde_json`, `thiserror`, `sha2`, `hex`, `semver` (serde),
  `zip` (no default features, `deflate`), `reqwest` (default-features=false, features
  `["blocking","rustls-tls"]`), `url`, `directories`, `chrono` (serde), `walkdir`, `tempfile`,
  `tracing`, `fs2`; dev: `tiny_http`; windows target: `winreg`.
- `ellinify-api`: `serde`, `serde_json`, `thiserror`, `ellinify-core`.
- `ellinify-cli`: `clap` (derive), `serde_json`, `anyhow`, `ellinify-api`, `ellinify-core`.
- `src-tauri`: `tauri = "2"`, `tauri-plugin-dialog = "2"`, `tauri-plugin-opener = "2"`,
  `tauri-plugin-log = "2"`, `serde`, `serde_json`, `ellinify-api`, `ellinify-core`;
  build-dep `tauri-build = "2"`.
- Pin exact versions in `Cargo.lock` (committed).

### 4.6 JS dependencies (pre-added by A01)

- Root: `react`, `react-dom`, `lucide-react`, `clsx`, `@tauri-apps/api`,
  `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-opener`, `@fontsource-variable/inter`.
  Dev: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`,
  `@types/bun`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`,
  `@testing-library/jest-dom`, `@tauri-apps/cli`, `sharp`, `fflate`, `ajv`, `ajv-formats`,
  `yaml`.
- `website`: `astro`, `@fontsource-variable/inter`; dev: `typescript`, `@astrojs/check`,
  `linkedom` (`vitest` optional; tests use `bun test`).
- `bun.lock` committed; **Bun only** (no npm/npx/yarn). Scripts in §4.8.

### 4.7 App contract (API, screens, design)

**Tauri commands** (all delegate to `ellinify-api`; args camelCase; errors serialized `ApiError`):

| Command | Args | Returns |
|---|---|---|
| `get_app_state` | `{ refreshCatalog?: boolean, refreshDetection?: boolean }` | `AppStateView` (catalog failures captured in `catalog.error`, never throws for network) |
| `refresh_catalog` | `{}` | `Result<AppStateView, ApiError>` |
| `refresh_detection` | `{}` | `AppStateView` |
| `set_manual_game_dir` | `{ gameId, path }` | `Result<AppStateView, ApiError>` |
| `clear_manual_game_dir` | `{ gameId }` | `AppStateView` |
| `install_mod` | `{ gameId, mode?: "overlay" \| "archive" }` | `Result<InstallResultView, ApiError>` (emits `install-progress`) |
| `restore_mod` | `{ gameId }` | `Result<RestoreResultView, ApiError>` |
| `check_mod` | `{ gameId }` | `Result<AppStateView, ApiError>` |
| `open_known_path` | `{ kind: "gameDir"\|"backupDir"\|"configDir"\|"logsDir"\|"cacheDir", gameId?: string }` | `Result<(), ApiError>` |

Folder picking is done in the frontend with `@tauri-apps/plugin-dialog` `open({ directory: true })`,
then `set_manual_game_dir`. `open_known_path` never opens arbitrary frontend-supplied paths.

**DTOs** (TypeScript, mirrored in Rust with `#[serde(rename_all = "camelCase")]`; source of truth
`src/lib/contracts.ts` + `crates/ellinify-core/src/types.rs`):

```ts
type Platform = "windows" | "linux";
type StoreKind = "steam" | "gog";
interface ApiError { code: string; message: string; detail: string | null; retryable: boolean; }
interface AppInfo { name: string; version: string; subtitleEl: string; catalogUrl: string; platform: Platform; }
interface CatalogStatus { source: "remote" | "cache" | "none"; fetchedAt: string | null; stale: boolean; error: ApiError | null; }
interface GameStore { store: StoreKind; appId: string | null; }
interface DetectedCandidate { path: string; source: "steam" | "manual"; valid: boolean; problems: string[]; }
interface GameInstallView {
  detections: DetectedCandidate[];   // auto-detected only
  manualPath: string | null;
  active: DetectedCandidate | null;  // manual if set, else first valid detection
  status: "not_found" | "invalid" | "ok";
}
interface ModSummaryView {
  id: string; nameEl: string; version: string; sizeBytes: number; releasedAt: string;
  summaryEl: string; notesEl: string[];
  changelogEl: { version: string; date: string; itemsEl: string[] }[];
  supportsArchiveMode: boolean;
}
type InstallStatus = "not_installed" | "installed" | "update_available" | "needs_repair"
  | "legacy_installed" | "backup_damaged" | "interrupted" | "foreign_overlay" | "unsupported";
interface CheckItemView { id: string; labelEl: string; status: "ok" | "warn" | "fail" | "info"; detailEl: string | null; }
interface CheckReportView { ok: boolean; items: CheckItemView[]; }
interface InstallStateView {
  status: InstallStatus; installedModId: string | null; installedVersion: string | null;
  installedAt: string | null; mode: "overlay" | "archive" | null;
  check: CheckReportView | null; messageEl: string | null;
}
interface ModView extends ModSummaryView { installState: InstallStateView; }
interface GameView {
  id: string; title: string; titleEl: string; summaryEl: string;
  platforms: Platform[]; stores: GameStore[];
  install: GameInstallView; mods: ModView[];
}
interface AppStateView { app: AppInfo; catalog: CatalogStatus; games: GameView[]; }
interface InstallProgressEvent {
  gameId: string;
  phase: "preparing" | "downloading" | "verifying" | "extracting" | "installing" | "finalizing" | "done" | "failed";
  percent: number; downloadedBytes: number | null; totalBytes: number | null; messageEl: string;
}
interface InstallResultView { gameId: string; modId: string; version: string; installedPath: string; check: CheckReportView; state: AppStateView; }
interface RestoreResultView { gameId: string; kind: "app" | "legacy" | "none"; outcome: "restored" | "partial" | "nothing_to_restore"; keptBackup: boolean; keptFiles: string[]; messageEl: string; state: AppStateView; }
```

**Error codes (minimum; all have Greek `message` from `ellinify-api`):**
`CATALOG_FETCH_FAILED`, `CATALOG_INVALID`, `CATALOG_UNSUPPORTED_VERSION`, `GAME_UNKNOWN`,
`GAME_DIR_INVALID`, `GAME_DIR_NOT_WRITABLE`, `CONFIG_ARCHCFG_MISSING`, `CONFIG_INVALID_CRLF`,
`PAYLOAD_DOWNLOAD_FAILED`, `PAYLOAD_HASH_MISMATCH`, `PAYLOAD_EXTRACT_FAILED`, `PAYLOAD_UNSAFE_PATH`,
`OVERLAY_FOREIGN_FILES`, `LEGACY_INSTALL_PRESENT`, `BACKUP_EXISTS`, `BACKUP_DAMAGED`,
`BACKUP_MISSING`, `INSTALL_INTERRUPTED`, `INSTALL_FAILED`, `RESTORE_REFUSED`, `RESTORE_FAILED`,
`NOT_INSTALLED`, `UNSUPPORTED_PLATFORM`, `ARCHIVE_MODE_UNAVAILABLE`, `OPEN_PATH_FAILED`, `IO_ERROR`,
`INTERNAL_ERROR`.

**Install engine rules (binding, parity with legacy where noted):**

- Detection: manual override (validated) > first valid Steam candidate. Steam detection details in A07.
- Preflight: game dir exists & valid markers; `x64/default.archcfg` exists; CRLF check (any LF-only
  line → `CONFIG_INVALID_CRLF`, no changes); foreign files in `el_overlay/` (not recorded in our
  manifest and not in recipe) → `OVERLAY_FOREIGN_FILES`; existing legacy backup → `LEGACY_INSTALL_PRESENT`
  (unless calling restore); writable probe (temp file in game dir, delete; fail → `GAME_DIR_NOT_WRITABLE`).
- Fresh install:
  1. acquire payload zip (cache hit/verify or download+progress), verify whole-zip sha256+size;
  2. safe-extract to staging; verify each `payload.files` hash & that no unexpected files exist;
  3. create `_ellinify_backup/files/x64/default.archcfg` (original bytes) + `manifest.json`
     (`status: "installing"`) **before** touching game files;
  4. write overlay files atomically (temp+rename, verify sha after write);
  5. write `default.archcfg` (`archcfg_install_bytes`, atomic, verify);
  6. update manifest `status: "installed"`, `created[]`, hashes; verify;
  7. any failure → roll back applied changes (restore original config bytes if written, remove
     overlay files we created that didn't exist before, remove backup dir if we created it), return
     `INSTALL_FAILED` with detail. If rollback fails, leave manifest `"installing"` so status
     `interrupted` and restore can recover.
- Reinstall/update (same mod): keep pristine original backup untouched; update overlay files +
  config line (canonical placement, single marker), update manifest `mod_version`, `installed_sha256`,
  `created[]`, payloads. Idempotent when already installed & verified.
- Check: verify manifest presence/integrity, backed-up files hashes, overlay files hashes & no
  foreign files in `el_overlay/`, marker line active & exactly one & canonical position, CRLF of
  config when our install unchanged, current config matches `installed_sha256`; if config equals
  original bytes (Steam verify/game update) while backup valid → `needs_repair`; missing/changed
  overlay file → `needs_repair`; damaged backup → `backup_damaged`.
- Restore (app install): **exactly legacy semantics** (`dist/shadow-of-mordor-greek/tools/install.py`
  `overlay_restore` / sow_install.py): verify backup files first (damage → `BACKUP_DAMAGED`, refuse);
  config: `current == original_sha` → leave; `current == installed_sha` → atomic write original
  bytes; else strip our marker line(s) (case-insensitive), keep other edits, mark `kept_backup=true`;
  delete created overlay files only if their sha matches manifest (leave modified ones and report
  them in `keptFiles`), remove empty overlay dirs; if `kept_backup` keep `_ellinify_backup` and
  return `outcome: "partial"`; else remove backup dir and return `restored`. Config after restore
  must be byte-identical to original when partial is false. When both a valid `_ellinify_backup`
  and a legacy `_greek_mod_backup` exist, the app backup takes precedence for state/install/restore;
  the legacy folder is preserved.
- Legacy install: if `_greek_mod_backup/manifest.json` exists (tool `shadow-of-mordor-greek` or
  `shadow-of-war-greek`, valid `mode`): status `legacy_installed`; `restore_mod` restores it using
  the same rules (reading legacy manifest fields `archcfg`, `backed_up`, `created`, archive arrays)
  and returns `kind: "legacy"`; fresh install refused while present.
- Archive mode (SoM only, advanced): port legacy archive mode (LTAR v3 patch of `*.arch05` entries
  + loose `game/` files, backup `archives[]`/`loose[]`, check/restore). Manifest lives in the same
  `_ellinify_backup` with `recipe_kind: "archive"`. One mode at a time; changing mode requires restore.
- `archcfg` recipes: SoM `append_end` (strip existing markers, append `..\el_overlay\r\n` as last
  line; preserve other bytes). SoW `insert_after_hotchunk` (strip markers, insert CRLF line
  immediately after last line matching `..\hotchunk.arch06`/`../hotchunk.arch06` case-insensitively
  trimmed, else after last non-blank line, else prepend). Both require all existing lines CRLF.

**Backup manifest (`_ellinify_backup/manifest.json`):**
```json
{
  "manifest_version": 1, "tool": "ellinify", "app_version": "0.1.0",
  "game_id": "shadow-of-mordor-goty", "mod_id": "greek-el", "mod_version": "0.1.0",
  "recipe_kind": "overlay", "status": "installing" | "installed",
  "created_at": "RFC3339", "updated_at": "RFC3339", "game_dir": "/abs/path",
  "archcfg": { "path": "x64/default.archcfg", "line": "..\\el_overlay",
    "original_sha256": "...", "original_size": 0,
    "installed_sha256": "...", "installed_size": 0, "strategy": "append_end" },
  "backed_up": [ { "path": "x64/default.archcfg", "backup": "files/x64/default.archcfg", "sha256": "...", "size": 0 } ],
  "payloads": { "globalresources_en.embb": { "sha256": "...", "size": 0 } },
  "created": [ { "path": "el_overlay/...", "payload": "globalresources_en.embb", "sha256": "...", "size": 0 } ],
  "archives": [], "loose": []
}
```

**Config line rules:** marker matching is case-insensitive on trimmed line content
(`..\el_overlay` or `../el_overlay`), preserved line endings CRLF. `archcfg_state` reports
`present`, `active` (exactly one marker at canonical position), `crlf_ok`, `lf_only_lines`.

**App screens (light theme only, Greek only):**

1. **Library (`/` view):** header (logo mark + wordmark, settings & about icon buttons); catalog
   status banner when stale/offline; game cards: title, summary, platform/store chips, status pill,
   active path (monospace, ellipsis) + source label, primary button by state
   (`Επιλογή φακέλου` / `Εγκατάσταση` / `Διαχείριση` / `Επιδιόρθωση`), secondary «Έλεγχος ξανά»;
   multiple detections → candidate chooser; manual override visible with «Αυτόματη ανίχνευση» reset;
   loading skeletons; empty state; catalog error state with retry.
2. **Game page:** back; title; install-location card (path/source/change/validation error); mod card
   (name, version, release date, size, summary, notes, changelog); **safety panel** «Τι θα αλλάξει»
   (adds `el_overlay` files, adds one `..\el_overlay` line to `x64/default.archcfg`, creates
   `_ellinify_backup`, restore removes them); main CTA; installed → `ManageSection` (check report,
   «Έλεγχος», «Επαναφορά» with confirm dialog); legacy → legacy banner + restore button; failure
   states (foreign overlay, damaged backup, interrupted) with plain Greek guidance; advanced
   `<details>` archive mode only when `supportsArchiveMode` (warning text + install button
   `mode:"archive"`).
3. **Install progress overlay/modal:** phase list (`Προετοιμασία`, `Λήψη`, `Έλεγχος`, `Εξαγωγή`,
   `Εγκατάσταση`, `Τελικός έλεγχος`), progress bar + %, byte counter (`X / Y MB`), message,
   «Μην κλείσεις την εφαρμογή»; success view (check summary + «Τέλος»); error view (Greek message,
   expandable technical detail, «Δοκιμή ξανά», «Άλλαξε φάκελο»). No cancel in v1.
4. **Settings:** manual paths per game with clear button; catalog URL + last fetch + refresh;
   «Άνοιγμα φακέλου» for config/logs; version; note: κανένα telemetry.
5. **About/Credits:** logo, name, subtitle, version, MIT license, credits/disclaimers (Monolith/WB/
   Middle-earth Enterprises/Valve; DejaVu/Bitstream Vera; Korean fan patch base; translators),
   third-party notice summary.

**Design tokens (app + website share):** bg `#F6F5F1`, surface `#FFFFFF`, surface-2 `#EFEEE8`,
border `#E2E0D8`, text `#1B1F23`, muted `#5F6B73`, primary `#135A8A` (hover `#0E466C`, soft
`#E3EEF6`), accent `#D9A441`, success `#2E7D4F`, warning `#B26A00`, danger `#B3261E`, focus ring
`#135A8A`. Radius 12px cards / 8px controls. Font Inter variable (Greek subset, OFL), fallback
`system-ui, sans-serif`. Light theme only. No gradients; subtle border+shadow; calm editorial layout.
Icons `lucide-react`. All copy in Greek (informal singular «εσύ»); no English UI text.

### 4.8 Scripts (root `package.json`; names are binding)

`dev`, `build:web` (Vite → `dist/`), `typecheck`, `test:ui` (vitest), `test:scripts`
(`bun test scripts`), `test` (all runnable JS tests), `tauri` (`tauri`), `site:dev`, `site:build`
(runs `catalog:build` then Astro build), `site:typecheck`, `site:test` (website tests + build
verification), `payloads:build`, `payloads:verify`, `catalog:validate`, `catalog:build`
(`--site-url`), `fixtures:make`, `check` (aggregate runnable local gates).
Rust: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
`cargo test --workspace` (all exclude `src-tauri`).

### 4.9 Website contract

- Static Astro site, Greek (`<html lang="el">`), routes: `/` (hero + how it works + supported games +
  safety teaser + FAQ), `/games`, `/safety`, `/requests`, `/credits`, `/404`. Nav/footer consistent.
- `website/src/config.ts`: `SITE_URL`, `GITHUB_URL = "https://github.com/ellinify/ellinify"`,
  `WINDOWS_DOWNLOAD_URL`, `LINUX_DOWNLOAD_URL` (default GitHub Releases latest placeholders;
  documented TODO to update with real release asset URLs), `APP_NAME`, `SUBTITLE_EL`.
- Build pipeline copies `catalog.json` → `website/public/catalog/v1/catalog.json`,
  payload zips → `website/public/downloads/`, and generated data →
  `website/src/generated/catalog.json` (all gitignored generated copies; build always refreshes).
- Game requests: `requests` page with eligibility checklist + form (game title, Steam link, notes)
  that builds a prefilled GitHub new-issue URL (`title`, `body`) + «Αντιγραφή κειμένου» fallback;
  `.github/ISSUE_TEMPLATE/game-request.yml` for direct GitHub use. No backend, no cookies/tracking.
- SEO/accessibility: per-page title/description (Greek), canonical, OG/Twitter meta with
  `/brand/og-image.png`, skip link, landmarks, focus styles, AA contrast, responsive 360px+, reduced
  motion respected, meaningful alt text, `robots.txt`; no external CDN fonts/scripts.
- `website/scripts/verify_site.ts` (run by `site:test`): checks required pages/files exist in
  `website/dist`, `lang="el"`, catalog JSON present & parseable, every download link target exists in
  dist and matches sha256 from catalog, internal anchors/links resolve, no placeholder markers.

---

## 5. Cross-cutting invariants (all agents)

1. **Never modify** the legacy repo or any real game install.
2. **Backup before write**: no game file is modified before backup + manifest exist and verify.
3. **Atomic writes**: temp file in same directory + fsync + rename; preserve original bytes where
   promised.
4. **Hash everything**: payload zip, extracted files, installed overlay files, backup files, config
   original/installed.
5. **Path safety**: all relative paths validated (`safe_join`), zip extraction rejects absolute
   paths, `..`, symlinks, special files, excessive entries/total size (> 200 MB).
6. **Idempotence**: reinstall/restore/check safe to repeat; never overwrite pristine original backup.
7. **No silent data loss**: modified overlay files or post-install config edits are preserved and
   reported; damaged backups refuse restore.
8. **No secrets/telemetry**; network only catalog + payload download; logs contain paths/hashes,
   never file contents.
9. **Greek UI**: monotonic Greek, «εσύ», «» quotes, no English leftovers; code/docs English.
10. **Evidence**: every workstream runs its tests and reports exact commands/results.

---

## 6. Workstreams A01–A30

Each entry: **Mission / Owns / Deliverables & acceptance / Depends.** All agents read `AGENTS.md`
and PLAN §3–§5 first. "Tests" means committed automated tests that pass.

### Wave 0 — bootstrap

#### A01 — Foundation & toolchain bootstrap
- **Mission:** make the repo buildable/testable for all later agents with all dependencies and
  script entry points in place.
- **Owns:** `.gitignore`, `.editorconfig`, `LICENSE` (MIT), root `package.json`, `bun.lock`,
  `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/main.tsx`,
  `src/App.tsx` (minimal placeholder), `src/vite-env.d.ts`, root `Cargo.toml`, `Cargo.lock`,
  `crates/ellinify-core/Cargo.toml`, `crates/ellinify-core/src/lib.rs` + empty module stubs
  (`config.rs`, `types.rs`, `error.rs`, `testkit.rs`, `catalog.rs`, `detect.rs`, `fsutil.rs`,
  `archcfg.rs`, `payload.rs`, `backup.rs`, `install.rs`, `legacy.rs`, `ltar05.rs`, `archive.rs`,
  `settings.rs`, `paths.rs`), `crates/ellinify-api/Cargo.toml` + `src/{lib,dto,errors,service,messages_el}.rs`
  stubs, `crates/ellinify-cli/Cargo.toml` + `src/main.rs` stub, `src-tauri/Cargo.toml`, `build.rs`,
  `tauri.conf.json` minimal, `src-tauri/src/{main,lib}.rs` stub, `website/package.json`,
  `website/astro.config.mjs`, `website/tsconfig.json`, `website/src/pages/index.astro` placeholder,
  `scripts/ci/README` placeholder if needed.
- **Requirements:**
  - Install rustup stable + rustfmt + clippy (see §3); run `bun install`.
  - Root workspace `Cargo.toml` excludes `src-tauri`; `src-tauri/Cargo.toml` has own `[workspace]`.
  - `crates/ellinify-core/src/lib.rs` declares all modules with `pub mod ...;` and re-exports
    needed by later agents; stubs compile with no warnings.
  - `.gitignore`: `node_modules`, `dist`, `target`, `src-tauri/target`, `website/dist`,
    `website/.astro`, `website/public/catalog`, `website/public/downloads`,
    `website/src/generated`, `*.log` in evidence excluded? (keep evidence committed), `.DS_Store`,
    `__pycache__`, `catalog/payloads/**/*.tmp`.
  - Vite config: React plugin, port 1420 strict, build outDir `dist`; alias `@` → `src`.
  - Root scripts per §4.8 wired to real commands (some fail until later modules exist — that's OK;
    document status in report). Tauri config: `productName "Ellinify"`, identifier
    `app.ellinify.desktop`, version `0.1.0`, `frontendDist "../dist"`, `devUrl
    "http://localhost:1420"`, beforeDev/Build commands, window 1120x760 min 900x620, title Ellinify.
  - Ensure `cargo test --workspace`, `cargo fmt --all --check`, `cargo clippy --workspace
    --all-targets -- -D warnings`, `bun run build:web`, `bun run typecheck` pass on stubs (where
    behaviourless).
- **Depends:** none.
- **Evidence:** `evidence/A01.md` (rustup version, bun version, command outputs).

### Wave 1 — contracts, brand, copy, payloads, CI

#### A02 — Contracts, schemas, core types & testkit
- **Mission:** write the binding machine-readable contracts and shared Rust/TS types/errors/test
  helpers.
- **Owns:** `catalog/schema/{source.schema.json,catalog.schema.json,payloads.schema.json}`,
  `crates/ellinify-core/src/{config.rs,types.rs,error.rs,testkit.rs}`,
  `crates/ellinify-core/tests/contracts_*.rs`, `src/lib/contracts.ts`,
  `src/lib/contracts.test.ts`, `docs/contracts.md`.
- **Deliverables:**
  - JSON Schema (2020-12) for source game, source mod, built catalog, payload index, backup manifest,
    settings; strict (`additionalProperties:false`), formats/regex for sha256 (`^[0-9a-f]{64}$`),
    ids (`^[a-z0-9]+(-[a-z0-9]+)*$`), semver, dates, safe relative POSIX paths (no leading `/`, no
    `..`, no backslash), platform/store enums, recipe strategy enums.
  - Rust `types.rs`: catalog models (source + built), game/mod, recipe types, archcfg strategy,
    backup manifest types, settings, check/progress/report enums, platform/store; serde strict
    (`deny_unknown_fields` on catalog models where sensible), camelCase JSON matching §4.7 for
    API-facing types; `config.rs` constants per §4.3.
  - Rust `error.rs`: `CoreError` thiserror enum implementing `code() -> &'static str` (codes §4.7)
    + `detail`; helpers for constructing.
  - `testkit.rs`: reusable fake-game builders used by core tests: `make_som_game(root)` (fake
    `x64/default.archcfg` CRLF stock lines (include `..\HotChunk.Arch06` for SoW; e.g. SoM lines
    `..\game`, `..\x64` style + optional `*.arch05` placeholder), `make_sow_game(root)` (archcfg
    with `..\HotChunk.Arch06` + fake `*.arch06`), config line state fixtures (already installed,
    legacy backup fixtures, other-mod line edit), tiny payload dirs/zips (not real payloads), and
    metadata builders. Keep deterministic.
  - TS `contracts.ts`: all DTO/API/catalog types from §4.4/§4.7 (`Contract` types, `ErrorCode`
    union, status unions, command arg/result types), with `contracts.test.ts` type-level tests.
  - `docs/contracts.md`: summarize tables + link schemas (source of truth).
- **Acceptance:** `cargo test -p ellinify-core contracts` passes; `bun run typecheck` passes;
  schemas validate the example objects from §4.4 (include fixtures in tests).
- **Depends:** A01.

#### A03 — Brand & visual assets
- **Mission:** create a clean, modern logo/wordmark + app icons + website OG/favicons, no
  copyrighted game art.
- **Owns:** `assets/**` (replace placeholder `assets/icon.svg`), `src-tauri/icons/**`,
  `website/public/brand/**`, `docs/brand.md`.
- **Deliverables:** brand concept (wordmark "Ellinify", simple monogram mark e.g. rounded square
  with ε/check motif, primary `#135A8A`, accent `#D9A441`), `assets/brand/{logo.svg,logo-mark.svg,
  icon.svg,icon-1024.png}`, website `og-image.png` 1200×630 (wordmark, subtitle Greek, palette,
  font rendered via sharp if available; text must be Greek-correct), favicon set
  (`favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`), Tauri icon set via
  `bunx tauri icon assets/brand/icon-1024.png` into `src-tauri/icons/` (verify files:
  `icon.ico`, `icon.png`, `32x32.png`, `128x128.png`, `128x128@2x.png`, `Square*.png`).
  `docs/brand.md`: usage, colors, clear space, files list.
- **Acceptance:** all files exist, non-empty, PNG dimensions valid (check via sharp metadata);
  `bun run build:web` still passes; no trademarked imagery.
- **Depends:** A01.

#### A04 — Greek UX copy deck
- **Mission:** define the app's voice and all shared Greek strings.
- **Owns:** `docs/ux-copy.md`, `src/i18n/el.ts`.
- **Deliverables:**
  - `docs/ux-copy.md`: tone rules (modern, plain, «εσύ», short sentences, no jargon, technical terms
    only where needed), glossary (π.χ. «μετάφραση», «εγκατάσταση», «επαναφορά», «αντίγραφο
    ασφαλείας», «φάκελος παιχνιδιού», «έλεγχος», «λήψη»), complete copy deck per screen/state
    from §4.7 (library, game page, safety panel, install phases/labels, progress messages, success,
    errors, restore dialog, check labels mapping, legacy/foreign/damaged/interrupted guidance,
    settings, about/credits, dialogs/buttons/a11y labels), plus website headline/subtitle/CTA
    suggestions and the game-request form wording.
  - `src/i18n/el.ts`: typed `el` object with namespaces `app`, `nav`, `common` (buttons/actions),
    `phases`, `a11y`; every value Greek; `export type SharedCopy = typeof el`. Do not include
    feature-specific copy here (each feature owns `copy.ts`); include in the doc a clear handoff.
- **Acceptance:** `bun run typecheck` passes; no English user-visible strings; every error code has
  a suggested Greek message.
- **Depends:** A01 (for TS config).

#### A06 — Legacy payload import & packaging
- **Mission:** turn the legacy mod payload folders into deterministic, verified payload zips committed
  in `catalog/payloads/`.
- **Owns:** `scripts/payloads/**`, `catalog/payloads/**` (index + zips), `evidence/A06.md`.
- **Deliverables:**
  - `scripts/payloads/import_legacy.ts` (`bun run payloads:build`): resolves legacy dir
    (`ELLINIFY_LEGACY_DIR` or default path), verifies each source file against hard-coded expected
    SHA-256 from legacy `SHA256SUMS` + known sizes (appendix §10.2), builds deterministic zip
    (`fflate`, sorted entries, fixed mtime `2026-12-29T00:00:00Z`, no compression surprises) with
    files at zip root, writes `catalog/payloads/<archive>` + `catalog/payloads/index.json`
    (`schema_version`, `payloads[]` with id/archive/sha256/size/files[] name/sha256/size). Idempotent:
    second run produces identical bytes/hash.
  - `scripts/payloads/import_legacy.test.ts` (`bun test scripts`): verifies committed zips: extract
    with fflate, file names exactly expected, sha256/size match, index matches zips, deterministic
    known hashes, source hashes match expectations; `payloads:verify` script.
  - If legacy source dir is missing, fail with clear message; committed zips mean tests still pass
    without legacy dir (`payloads:verify` works offline).
  - Note: zip bytes will be ~20 MB total; commit `catalog/payloads/**` (not gitignored).
- **Depends:** A01.

#### A16 — CI/CD & release workflows
- **Mission:** GitHub Actions covering tests/builds for web, scripts/catalog, Rust core, Tauri
  compile, website; release packaging draft workflow.
- **Owns:** `.github/workflows/**`, `scripts/ci/**`, `docs/ci.md`, `docs/release.md`.
- **Deliverables:**
  - `ci.yml`: jobs `web` (ubuntu: bun setup, `bun install --frozen-lockfile`, `bun run typecheck`,
    `bun run test:ui`, `bun run test:scripts`, `bun run build:web`), `catalog` (`payloads:verify`,
    `catalog:validate`, `catalog:build`, assert outputs), `rust` (matrix ubuntu/windows:
    toolchain stable + rustfmt+clippy, `cargo fmt --all --check`, `cargo clippy --workspace
    --all-targets -- -D warnings`, `cargo test --workspace`), `tauri` (matrix ubuntu/windows:
    ubuntu apt deps `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf
    libayatana-appindicator3-dev libxdo-dev build-essential curl wget file`; bun + rust;
    `cargo check --manifest-path src-tauri/Cargo.toml`; `bun run build:web`), `site` (bun,
    `bun run site:build`, `bun run site:test`).
  - `release.yml`: on `v*` tags: build bundles on `ubuntu-22.04` (Linux: deb/rpm/appimage) and
    `windows-latest` (NSIS), upload artifacts with sha256, create **draft** GitHub Release via
    `gh release create --draft` (GitHub-hosted runner; `GITHUB_TOKEN`). Document unsigned builds +
    code-signing TODO.
  - All scripts/commands aligned with §4.8 script names; YAML valid (parse with `yaml` package in a
    small test/script `scripts/ci/validate_workflows.test.ts`).
- **Acceptance:** `bun test scripts` passes workflow syntax test; docs explain CI + release steps.
- **Depends:** A01 (contracts in §4; can be written before product code is complete).

### Wave 2 — core modules (part 1), frontend foundation, website foundation

#### A05 — Catalog content & Rust catalog loader
- **Mission:** author the real catalog entries for both games (Greek metadata, notes, changelog,
  credits) and implement the Rust catalog parser/validator.
- **Owns:** `catalog/games/*.json`, `catalog/mods/**/*.json`, `catalog/credits/*.md`,
  `crates/ellinify-core/src/catalog.rs`, `crates/ellinify-core/tests/catalog_*.rs`.
- **Deliverables:**
  - Source JSON per §4.4 for both games + mods, facts from legacy README/STATUS/CREDITS (SoM: 27,863
    strings, all translated; 69 Greek letters + 3 Hebrew chars added to 3 fonts; etc. SoW: 68,547
    keys, 59,968 unique non-empty strings; 5 fonts; 12 CJK chars only in 4 native-language-name
    labels caveat). Accurate Greek notes: Steam language English, audio stays English, in-game
    confirmation verified by the author; include honest note if appropriate (catalog `notes_el`).
  - `catalog/credits/shadow-of-mordor-goty.md`, `shadow-of-war.md`: adapted from legacy CREDITS
    (disclaimers, font donors DejaVu/Bitstream Vera, Korean fan patch base, Persian/Thai/Vietnamese
    references as in legacy, translators credits, MIT installer/tools).
  - `catalog.rs`: parse source/built catalog JSON into typed models; validate built catalog:
    schema_version==1, app_min_version semver ≤ current app version (helper), unique game/mod ids,
    mod game refs, payload sha256 format/size, URLs allowed per §4.4, recipe paths safe, strategy
    matches game/platform list, archive-compat payload files exist in payload.files. Errors map to
    `CoreError` codes (`CATALOG_INVALID`, `CATALOG_UNSUPPORTED_VERSION`). Load from str/bytes/file.
  - Tests: valid source/built round-trip, invalid JSON, unknown schema version, app_min_version
    too high, duplicate ids, bad hash, path traversal dest, file:// in remote catalog rejected.
- **Depends:** A02 (types/schema), A06 (payload ids/names known from contract even if not done).

#### A07 — Game detection (Steam / manual; Win + Linux)
- **Mission:** robust game folder detection and validation.
- **Owns:** `crates/ellinify-core/src/detect.rs`, `crates/ellinify-core/tests/detect_*.rs`.
- **Deliverables:**
  - VDF/ACF parser: quoted-key parser handling escaped backslashes/quotes; parse
    `libraryfolders.vdf` (`libraryfolders` map entries with `path`, plus legacy numeric key
    `"1" "D:\\..."`), `appmanifest_<appid>.acf` (`AppState.installdir`); tests.
  - `DetectEnv` injectable (`home`, `xdg_data_home`, `steam_roots`, platform, registry reader trait)
    for deterministic tests; default env from std/os.
  - Steam roots: Linux candidates `$HOME/.steam/steam`, `$HOME/.steam/root`,
    `$HOME/.local/share/Steam`, `$XDG_DATA_HOME/Steam`, Flatpak
    `$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam`; Windows registry
    `HKCU\Software\Valve\Steam\SteamPath` + `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath`
    (cfg(windows) via winreg) + common fallbacks `C:\Program Files (x86)\Steam`; dedupe.
  - For each library: parse its `steamapps/libraryfolders.vdf`; for each game store: locate
    `steamapps/common/<installdir>` from `appmanifest_<appid>.acf` and/or hints; validate with
    markers from `GameValidation`; return `DetectedCandidate { path, source: Steam, valid, problems }`.
  - Manual validation: `validate_game_dir(game, path) -> ValidationResult { ok, problems }` (exists
    dir, strong marker OR loose glob match; install-specific `required_files` `x64/default.archcfg`
    checked separately with precise error). Never panic on unreadable dirs.
  - Tests: VDF fixtures (Linux/Windows paths with backslashes), multi-library, appmanifest missing
    (fallback hints), marker validation strict/loose, manual folder ok/fake/invalid, dedupe, empty.
- **Acceptance:** tests pass on Linux; Windows-only code isolated & reviewed.
- **Depends:** A02.

#### A08 — Safe filesystem & archcfg primitives
- **Mission:** foundational byte-exact file/archcfg utilities.
- **Owns:** `crates/ellinify-core/src/fsutil.rs`, `archcfg.rs`, `crates/ellinify-core/tests/archcfg_*.rs`.
- **Deliverables:**
  - `fsutil.rs`: `sha256_bytes`, `sha256_file`, `atomic_write_bytes(path, data)` (temp same dir,
    fsync, rename; create parent dirs optionally), `write_probe_writable(dir)` (create/delete temp
    probe), `safe_join(root, rel)` (reject absolute, drive letters, `..`, backslashes normalized? paths
    in catalog are POSIX with `/`; reject `\` to avoid Windows ambiguity), `path_is_within`,
    `remove_empty_dirs`, `humanize` not here.
  - `archcfg.rs`: marker matching (trim, lowercase, `..\el_overlay`/`../el_overlay`), strategies
    `AppendEnd` (SoM) and `InsertAfterHotChunk` (SoW per §4.7), `ArchCfgState { present, active,
    marker_indices, anchor_index, expected_index, crlf_ok, lf_only_lines }`,
    `archcfg_install_bytes(original, strategy) -> Vec<u8>`, `strip_marker_lines`, `insert_marker`
    logic, all byte-preserving. Unit tests: legacy edge vectors (empty file, no trailing newline,
    trailing newline, existing marker, duplicate markers, marker elsewhere moved, lowercase/uppercase
    hotchunk, no hotchunk, SoM active=last non-blank, CRLF detection).
  - No game-dir logic beyond these primitives.
- **Acceptance:** tests pass; parity-checked against legacy Python vectors in tests (compare expected
  byte outputs derived from legacy behavior).
- **Depends:** A02.

#### A09 — Payload download, cache & safe zip extraction
- **Mission:** acquire payload zips safely with progress and caching.
- **Owns:** `crates/ellinify-core/src/payload.rs`, `crates/ellinify-core/tests/payload_*.rs`.
- **Deliverables:**
  - `PayloadSpec` (built catalog payload: url/sha256/size/files).
  - `acquire_payload(spec, cache_dir, progress_cb) -> Result<PathBuf>`: cache path
    `<cache_dir>/downloads/<sha256>.zip`; if exists and hash+size match reuse; else download via
    blocking reqwest (rustls, redirects≤5, connect timeout 15s, read timeout 60s, no compressed
    transfer surprises) or read `file://`; stream to temp file in cache dir, emit progress
    (downloaded/total bytes), abort if exceeds expected size, verify sha256+size, rename atomic;
    errors `PAYLOAD_DOWNLOAD_FAILED` / `PAYLOAD_HASH_MISMATCH`; remove temp on failure.
  - `extract_payload(zip_path, spec, staging_root) -> Result<StagingDir>`: safe extraction to fresh
    temp dir under cache `staging/`: reject absolute/`..`/backslash entries, symlinks/special entries,
    directory entries nested fine, duplicate names, >256 entries, uncompressed total >200 MB or
    per-file mismatch; exactly the files listed in `spec.files` (names match set, each sha256+size
    verified); cleanup on failure; returns guard removing dir on drop (and explicit cleanup).
  - Progress callback type `Fn(ProgressUpdate)` (phase/bytes).
  - Tests: local HTTP server (`tiny_http`) success + progress events + 404/timeout + oversized body +
    hash mismatch + cache reuse (server hit count) + truncated download; file:// success; zip slip
    (`../evil`, absolute, symlink entry if constructible, too many entries, zip bomb declared huge,
    extra file, missing file, hash mismatch); cleanup. Use temp dirs.
- **Depends:** A02.

#### A12 — Settings & paths store
- **Mission:** cross-platform app paths + settings/cache metadata persistence.
- **Owns:** `crates/ellinify-core/src/paths.rs`, `settings.rs`, `crates/ellinify-core/tests/settings_*.rs`.
- **Deliverables:**
  - `AppPaths` resolution with env overrides `ELLINIFY_CONFIG_DIR`, `ELLINIFY_CACHE_DIR`,
    `ELLINIFY_LOG_DIR`; platform defaults per §4.7 (use `directories` crate; Linux
    config/cache/state, Windows AppData/LocalAppData); `ensure_dirs()`.
  - `Settings { schema_version: 1, manual_game_dirs: BTreeMap<String,String>, catalog_url_override: Option<String> }`
    load/save atomic; missing → defaults; invalid JSON/version → rename corrupt file to
    `settings.json.corrupt-<timestamp>` and return defaults + warning; tests.
  - Catalog cache helpers: `read_catalog_cache(paths) -> Option<CachedCatalog { fetched_at, url, catalog }>`,
    `write_catalog_cache(...)` atomic; tests round-trip, corrupt cache ignored safely.
  - Helpers: `backup_dir(game_dir) -> PathBuf` (`_ellinify_backup`), `legacy_backup_dir`,
    `overlay_dir`; path validation helpers.
- **Depends:** A02.

#### A17 — Frontend foundation & UI design system
- **Mission:** app shell, theme, font, primitives and page placeholders so feature agents fill
  isolated files.
- **Owns:** `index.html` (final), `src/main.tsx`, `src/App.tsx`, `src/app/**`, `src/styles/**`,
  `src/components/ui/**`, `src/lib/cn.ts`, `src/lib/platform.ts`, `src/lib/format.ts`,
  `src/test/setup.ts`, `vitest.config.ts` (if A01 left minimal; coordinate), placeholder files:
  `src/features/library/LibraryPage.tsx`, `src/features/game/GamePage.tsx`,
  `src/features/manage/ManageSection.tsx`, `src/features/settings/SettingsPage.tsx`,
  `src/features/about/AboutPage.tsx` (each a typed stub; ownership passes to A19/A20/A21).
- **Deliverables:**
  - Shell: App view state (`library` | `game(gameId)` | `settings` | `about`) passed down; top bar
    with brand mark/wordmark, nav buttons (Παιχνίδια/Ρυθμίσεις/Σχετικά) using `el.nav`; main
    container max-width ~1040px; footer small version/catalog line; error boundary; skip-to-content.
  - Styles: CSS reset, tokens from §4.7 (CSS variables), typography, focus-visible ring, button/card
    classes; import `@fontsource-variable/inter` with Greek subset (verify weights 400/500/600/700
    usable; include OFL notice in about/credits or THIRD_PARTY_NOTICES later).
  - UI primitives (typed, accessible, tested): `Button` (primary/secondary/ghost/danger, loading,
    icon), `IconButton`, `Card`, `StatusPill` (tone map), `Dialog` (portal, focus trap, Esc,
    backdrop click optional, aria-modal, labelledby, restore focus), `ProgressBar` (role=progressbar,
    aria-valuenow), `Alert` (info/success/warn/danger), `Spinner`, `Skeleton`, `EmptyState`,
    `CodeText` (path monospace ellipsis+title), `Sheet`? not needed.
  - `platform.ts`: detect `platform === "windows" | "linux"` from app info or navigator.
    `format.ts`: `formatBytes` Greek locale («MB» decimal/SI consistent), `formatDate` el-GR.
  - App.tsx wires placeholders; `bun run build:web` passes; tests for primitives.
- **Depends:** A02 (contracts.ts), A04 (`src/i18n/el.ts`), A01.

#### A23 — Website foundation & design system
- **Mission:** Astro site skeleton, shared layout/components/styles, SEO baseline.
- **Owns:** `website/astro.config.mjs`, `website/tsconfig.json`, `website/package.json` (modify
  existing), `website/src/layouts/**`, `website/src/components/{Header,Footer,Button,Section,Logo,
  Icon,Prose}.astro`, `website/src/styles/**`, `website/src/config.ts`, `website/src/lib/**`,
  `website/public/robots.txt`, `website/src/pages/index.astro` placeholder (ownership passes to
  A24), `website/tests/foundation.test.ts`.
- **Deliverables:** static output config (`output: "static"`, site from `SITE_URL` config at build),
  Greek layout (`lang="el"`, meta/canonical/OG/Twitter tags, skip link), header with responsive
  vanilla JS mobile menu, footer (license/GitHub/credits/requests links), palette/tokens matching
  app, Inter variable (Greek) via fontsource, base components, `website/src/config.ts` constants per
  §4.9, robots.txt. Tests: build succeeds; layout markup has required meta/landmarks.
- **Depends:** A01, A03 (brand paths), A04 (copy deck headline suggestions; can start with contract).

### Wave 3 — install engine, archive mode, API client/state, catalog pipeline

#### A10 — Overlay install/restore/check/backup engine
- **Mission:** the heart of the app: safe install, verify, repair, restore for SoM + SoW overlays,
  plus legacy backup detection/restore.
- **Owns:** `crates/ellinify-core/src/backup.rs`, `install.rs`, `legacy.rs`,
  `crates/ellinify-core/tests/install_*.rs`.
- **Deliverables:**
  - `backup.rs`: read/write/verify `_ellinify_backup` manifest per §4.7; validate paths inside game
    dir; backup files under `files/<rel>`; atomic writes; `verify_backup_files`; legacy manifest
    detection/parsing (`tool` in legacy tools, `mode`, `archcfg`, `backed_up`, `created`).
  - `install.rs`: `install_overlay(game_dir, game, mod, staging_dir, progress_cb) -> InstallReport`;
    `check_overlay(game_dir, game, mod) -> CheckReport` (items ids: `manifest`, `backup`,
    `overlay_files`, `overlay_foreign`, `archcfg_line`, `archcfg_crlf`, `archcfg_original_match`,
    `config_matches_manifest`); `restore_overlay(game_dir, game, mod) -> RestoreReport`; state
    classifier `detect_install_state(game_dir, game, mod) -> InstallStateView` (statuses §4.7 incl.
    `update_available`, `needs_repair`, `backup_damaged`, `interrupted`, `foreign_overlay`,
    `legacy_installed`). Full rules §4.7.
  - `legacy.rs`: detect legacy `_greek_mod_backup` (overlay) and restore via legacy manifest
    semantics; tests with fixture manifests copied in style from legacy (build via testkit).
  - Tests (temp dirs, `testkit`): fresh install both games; file hashes/bytes exact expected
    (fixture payload bytes); archcfg line canonical; backup created before modify; idempotent
    reinstall; update version preserving pristine backup; rollback on injected failure (e.g. test
    hook or read-only target path mid-install if feasible; else simulate via preflight) leaves
    original intact; preflight failures (missing archcfg, LF-only config, foreign overlay, legacy
    present, read-only dir); check states; repair after simulated Steam-verify (config reverted) and
    after deleted overlay; restore byte-identical; partial restore keeps backup & other edits;
    modified overlay file left in place; damaged backup refused; interrupted manifest status.
- **Depends:** A02, A05 (types/catalog recipe), A08, A09, A12.

#### A11 — SoM archive-mode fallback (LTAR v3)
- **Mission:** port legacy archive mode so SoM users have a compatibility fallback (and parity with
  legacy script).
- **Owns:** `crates/ellinify-core/src/ltar05.rs`, `archive.rs`, `crates/ellinify-core/tests/archive_*.rs`.
- **Deliverables:**
  - `ltar05.rs`: LTAR v3 tables read, zlib chunk extract, streaming encode, patch archive copy
    (read legacy `tools/ltar05.py` + `install.py` `ltar_*` functions; replicate header/table
    formats, chunking 65536, pad 0x58).
  - `archive.rs`: archive install/check/restore for SoM: find `*.arch05`, target entries
    (`globalresources_en.embb`, `font_latin.embb` and bndl manifests as per legacy archive mode),
    loose `game/` files, payload mapping from mod recipe `compat_archive_mode.required_payload_files`;
    backup original archives/loose in `_ellinify_backup/files/...` + manifest `archives[]`/`loose[]`
    (`recipe_kind: "archive"`); verify patched archive entries; check & restore; refuse other mode.
    Refuse foreign existing `_ellinify_backup` of different mode; keep unmodified entries
    byte-identical.
  - Tests: build synthetic LTAR archives in tests (mirroring legacy test fixtures; read legacy
    `tools/make_fixture.py`/`make_testgame.py` for format), install archive mode on fake SoM game
    with fixture payloads, check, restore byte-identical, tamper detection, non-target entries
    unchanged, payload missing error. Optional parity against legacy Python if available (A14 will
    do full parity).
- **Depends:** A02, A08 (fsutil), A05 (recipe types), A10 manifest types (can share via types).

#### A18 — Typed API client, mock adapter & app state
- **Mission:** bridge between UI and backend; browser mock mode for dev/tests; app state hooks.
- **Owns:** `src/lib/api.ts`, `src/lib/api.mock.ts`, `src/lib/errors.ts`, `src/lib/errorCopy.ts`,
  `src/state/**`, tests alongside.
- **Deliverables:**
  - `api.ts`: functions per §4.7 commands; typed args/results from `contracts.ts`; JSON error
    normalization (`invoke` rejection → `ApiError`; handle string/object shapes); detect Tauri
    (`'__TAURI_INTERNALS__' in window`); subscribe `onInstallProgress(cb)` via
    `@tauri-apps/api/event` listen `"install-progress"` returning unlisten; `pickFolder()` wrapper
    around `@tauri-apps/plugin-dialog` open directory; in non-Tauri/mock mode delegates to
    `api.mock.ts`.
  - `api.mock.ts`: stateful in-memory backend implementing all commands with realistic scenarios
    (SoM detected valid/not installed; SoW not detected; manual override; installed/checked;
    update/repair/legacy/damaged/foreign; simulated install progress with timers and phase events;
    restore; errors). Scenario selection via `localStorage.ellinify.mockScenario` or query
    `?mock=installed`; deterministic.
  - `errors.ts`/`errorCopy.ts`: `ErrorCode` → Greek hint/title mapping per copy deck; helper
    `describeError(ApiError)`.
  - `state/AppStateProvider.tsx`: React context holding `AppStateView | null`, loading/error flags,
    actions: `load`, `refreshCatalog`, `refreshDetection`, `setManualGameDir`, `clearManualGameDir`,
    `install(gameId, mode?)` (subscribes progress; stores `InstallProgressEvent`), `restore(gameId)`,
    `checkMod(gameId)`, `openKnownPath(kind, gameId?)`; updates state from returned views;
    background progress cleanup. Hooks `useApp()`, `useGame(gameId)`.
  - Tests: api error normalization, mock adapter flows, provider transitions, error mapping.
- **Depends:** A02 (contracts.ts), A04 (copy for errors), A17 (shell/test setup).

#### A26 — Catalog build & validation pipeline
- **Mission:** validate source catalog and generate built catalog + site copies deterministically.
- **Owns:** `scripts/catalog/**` (build.ts, validate.ts, lib.ts, tests), generated outputs
  (`dist/catalog/**`, `website/public/catalog/**`, `website/public/downloads/**`,
  `website/src/generated/catalog.json` rest are gitignored and generated).
- **Deliverables:**
  - `validate.ts`: ajv 2020-12 source schemas + payloads schema; semantic validation per §4.4
    (unique ids, refs, semver, dates, safe dest paths, platform list, recipe strategy vs game,
    `payload.archive` matches `catalog/payloads/index.json` entry, zip exists and contains exactly
    index files with matching hashes/sizes; `compat_archive_mode` references existing payload files).
  - `build.ts`: outputs `dist/catalog/v1/catalog.json` (built schema; resolve payload sha/size/files
    from index; absolute URLs `${site_url}/downloads/${archive}`; `generated_at` from
    `SOURCE_DATE_EPOCH`/`--generated-at` else now UTC; `app_min_version: "0.1.0"`);
    copies zips to `dist/downloads/`, to `website/public/downloads/`; writes catalog to
    `website/public/catalog/v1/catalog.json` and `website/src/generated/catalog.json`; writes
    `dist/checksums.sha256`. `--site-url` handling per §4.4; `--check` mode verifies outputs
    up-to-date (for CI).
  - Tests (`bun test scripts`): validate real repo catalog; build real catalog (site-url override
    deterministic with `SOURCE_DATE_EPOCH`), verify payload files copied & checksums; invalid cases
    (missing payload archive, hash mismatch, bad path, unknown game ref, wrong strategy, duplicate
    id, site-url invalid).
  - Root scripts wiring (`catalog:validate`, `catalog:build`) if A01 names need verification.
- **Depends:** A02, A05, A06.

### Wave 4 — API/CLI, app screens, website pages, site catalog/requests

#### A13 — `ellinify-api` service, internal CLI & fixtures
- **Mission:** app-facing service layer + CLI + fake fixtures; fully tested locally.
- **Owns:** `crates/ellinify-api/**`, `crates/ellinify-cli/**`, `scripts/fixtures/**`,
  `docs/cli.md` (brief), tests inside crates.
- **Deliverables:**
  - `ellinify-api`: DTOs exactly matching §4.7 (`dto.rs`), `ApiError` (`errors.rs`, Serialize,
    Greek messages in `messages_el.rs`), `AppService` holding `AppPaths`, settings, optional catalog
    source override (local file path or URL), cache; methods: `get_app_state(opts)`,
    `refresh_catalog()`, `refresh_detection()`, `set_manual_game_dir`, `clear_manual_game_dir`,
    `install_mod(gameId, mode, progress_cb)`, `restore_mod(gameId)`, `check_mod(gameId)`,
    `open_known_path(kind, gameId?)` (returns resolved PathBuf; opening is Tauri-side),
    `get_app_info()`. Catalog chain: local override/cache/remote (reqwest blocking); on fetch failure
    `get_app_state` uses cache + sets `catalog.error`/`stale`; no cache → `source: "none"` +
    error. State assembly merges catalog + detection + per-game install state from engine. Errors
    from core mapped to `ApiError` codes + Greek message + detail; progress phases mapped.
    `platform`: compile-time cfg; unsupported OS → status `unsupported`/error.
  - `ellinify-cli` (clap): global `--catalog-file <path>` | `--catalog-url <url>`, `--config-dir`,
    `--cache-dir`; commands: `catalog validate --catalog <file>`, `detect [--json]`, `status
    [--json]`, `install --game-id <id> [--game-dir <path>] [--mode overlay|archive] [--json]`,
    `check --game-id <id> [--game-dir <path>] [--json]`, `restore --game-id <id> [--game-dir
    <path>] [--json]`, `open-path ...` not needed. Exit codes: 0 ok, 2 usage/validation, 3 operation
    failed. Progress lines to stderr, JSON only on stdout.
  - `scripts/fixtures/make_fixtures.ts` (`bun run fixtures:make -- --out <dir>`): creates fake
    SoM/SoW game trees using testkit-compatible layout (x64/default.archcfg CRLF etc.), optional
    `--legacy-installed`, `--other-mod`, fake payload zips + fixture catalog with `file://` URLs (for
    offline E2E); prints JSON summary.
  - Tests: DTO JSON field names (camelCase) snapshot; service state merge scenarios (detected,
    manual, installed, legacy, catalog stale, unsupported version, errors Greek non-empty); CLI E2E
    via `assert_cmd`? not in deps → use `std::process::Command` with `CARGO_BIN_EXE_ellinify-cli` on
    fixtures: detect → install (file:// fixture catalog + fixture payload) → check → reinstall →
    restore byte-identical; archive mode CLI on SoM fixture; legacy restore. Tests must not require
    network.
- **Depends:** A05, A07, A08, A09, A10, A11, A12.

#### A19 — Library screen
- **Mission:** the home screen users land on.
- **Owns:** `src/features/library/**` (replace placeholder `LibraryPage.tsx`; own `copy.ts`,
  components, tests).
- **Deliverables:** Cards/states/interactions per §4.7 screen 1 using `useApp`, UI primitives,
  `el` + `copy.ts` (all Greek); includes manual folder picker flow (calls `pickFolder` via state
  action, errors shown inline Greek via `describeError`), candidate chooser for multiple detections
  (choice → `setManualGameDir`), «Αυτόματη ανίχνευση» reset, status pills, catalog offline banner
  with retry, refresh detection, loading skeletons, empty state, responsive 900–1120px. Component
  tests with mocked provider/state hooks covering: not_found → select folder success/error; detected
  & ready; installed; needs repair; legacy; multiple candidates; offline catalog; loading.
- **Depends:** A04, A17, A18.

#### A20 — Game page & install flow
- **Mission:** per-game details, safety panel, install progress flow, error recovery.
- **Owns:** `src/features/game/**` (replace `GamePage.tsx`; own `copy.ts`, components, tests).
- **Deliverables:** §4.7 screen 2 & 3 using `useApp`/`useGame`, `ManageSection` imported from
  `src/features/manage/ManageSection.tsx` (contract: `ManageSection({ gameId }: { gameId: string })`),
  safety panel, CTA matrix, install modal listening to progress state (phases, percent, bytes,
  message, don't-close note), success view with check summary, error view (message/detail/retry/
  change folder), legacy banner with restore confirm, foreign/damaged/interrupted guidance, advanced
  archive mode `<details>` only if `supportsArchiveMode` (confirm dialog warning + call
  `install(gameId, "archive")`), path change via pickFolder. Tests with mocked hooks + progress
  events: not installed → progress phases → success; install error → retry; legacy → confirm restore;
  needs repair → repair; archive mode confirm; safety panel content; no English strings.
- **Depends:** A04, A17, A18 (uses ManageSection stub; A21 fills).

#### A21 — Manage/restore, settings, about/credits
- **Mission:** installed-state management + settings + about.
- **Owns:** `src/features/manage/**` (replace `ManageSection.tsx`), `src/features/settings/**`
  (`SettingsPage.tsx`), `src/features/about/**` (`AboutPage.tsx`, `content/credits.ts`), tests.
- **Deliverables:**
  - `ManageSection({ gameId })`: installed status details, check report list (status icons,
    label/detail), «Έλεγχος» (calls `checkMod`), «Επαναφορά» opens confirm `Dialog` (explains backup
    removal / partial restore; confirm calls `restore(gameId)`; shows partial-restore notice with
    kept backup warning), errors inline; disabled while busy.
  - `SettingsPage`: manual path per game with clear button; catalog section (URL, source, last
    fetched, refresh catalog button + error/success feedback), «Άνοιγμα φακέλου» config/logs via
    `openKnownPath`, app version, no telemetry note.
  - `AboutPage`: logo, name/subtitle, version, MIT license, credits & disclaimers (from legacy
    CREDITS: Monolith/WB/Middle-earth Enterprises/Valve; DejaVu/Bitstream Vera; Korean fan patch;
    Persian/Thai/Vietnamese references; translators), third-party summary (Inter OFL, Tauri, React,
    Lucide, Rust crates). Greek.
  - Tests for each flow.
- **Depends:** A04, A17, A18.

#### A24 — Website content pages
- **Mission:** all public Greek pages with accurate product facts.
- **Owns:** `website/src/pages/{index,games,safety,credits,404}.astro`, `website/src/content/**`,
  `website/tests/content.test.ts`; may add page-specific components under
  `website/src/components/sections/**`.
- **Deliverables:** pages per §4.9 using `website/src/generated/catalog.json` (generated by A26;
  if missing run catalog build first); hero with name/subtitle/pitch + download buttons
  (Windows/Linux from config), «Πώς δουλεύει» 3 steps, supported games from catalog (Greek summaries,
  notes, limitations from legacy facts: string counts, English audio stays, Steam language English,
  in-game confirmation status honest), safety page (what changes, backup/restore, Steam verify,
  FAQ, Windows admin note, manual folder pick), credits page (full attributions), 404. All Greek,
  accessible, responsive, no placeholder text (except configurable download URLs). Build + content
  test.
- **Depends:** A03, A23, A26.

#### A25 — Website downloads, catalog hosting, game requests & deploy docs
- **Mission:** make the site host the catalog/payloads and accept game requests; verify build.
- **Owns:** `website/src/pages/requests.astro`, `website/src/components/RequestForm.astro` (or
  `website/src/scripts/request.ts`), `website/scripts/verify_site.ts`,
  `website/tests/requests.test.ts`, `.github/ISSUE_TEMPLATE/game-request.yml`,
  `.github/ISSUE_TEMPLATE/config.yml`, `docs/website-deploy.md`.
- **Deliverables:**
  - Requests page per §4.9 (checklist, form with validation, builds GitHub new-issue URL using
    `GITHUB_URL` + `title/body`, copy-to-clipboard, no-JS fallback link, Greek); issue template YAML
    (Greek labels/fields).
  - `verify_site.ts` (`site:test` runs it after build): checks required routes & assets exist in
    `website/dist`, `lang="el"`, meta/OG tags, catalog JSON matches built catalog, every payload
    download present with matching sha256, internal links/anchors resolve, request page form
    script builds expected URL (unit test), no unreplaced placeholder tokens (`REPLACE_ME`,
    `TODO_DOMAIN`, lorem ipsum), no external CDN resources. Exit non-zero with report.
  - `docs/website-deploy.md`: static deploy to own subdomain: set `ELLINIFY_SITE_URL`, run
    `bun run site:build`, deploy `website/dist/` (Caddy/nginx/Cloudflare Pages/GitHub Pages
    examples), correct content types/caching, DNS note, how app catalog URL must match
    `${SITE_URL}/catalog/v1/catalog.json`, update app `DEFAULT_CATALOG_URL`/env at release.
- **Depends:** A23, A26.

### Wave 5 — parity, Tauri shell, UI integration polish, docs

#### A14 — Legacy parity harness
- **Mission:** prove the new engine matches legacy Python behavior on identical fake games.
- **Owns:** `scripts/parity/**`, `docs/parity-report.md`, `evidence/parity/**`.
- **Deliverables:** script (Bun or Python stdlib; easiest Python invoking legacy scripts + Rust CLI
  built with cargo; or Bun orchestrating) that for scenarios creates two identical fresh fake game
  trees (real legacy payloads from legacy `dist/.../payload/`), runs legacy installer (`python3
  tools/install.py --game-dir ... --payload-dir ...`) and new CLI (`ellinify-cli --catalog-file
  <built local catalog with file:// payload URLs pointing to zips> install ...`), compares:
  installed tree files/hashes, `default.archcfg` bytes, backup manifest semantic fields, check
  pass/fail parity, restore byte-identical, partial restore with another-line edit, idempotent
  reinstall, LF-only rejection, foreign overlay refusal. Scenarios: SoM overlay, SoW overlay, SoM
  archive mode, legacy backup detection/restore (from a legacy-installed tree). Report table
  PASS/FAIL with diffs; written to `docs/parity-report.md` + log `evidence/parity/parity.log`.
  Any mismatch must be reported clearly (coordinator decides fix owner).
- **Depends:** A13, A11, A10.

#### A15 — Tauri v2 shell & IPC
- **Mission:** thin Tauri app that exposes `ellinify-api` to the React UI.
- **Owns:** `src-tauri/**` (all except `icons/**` owned by A03), `docs/tauri.md`.
- **Deliverables:** per §4.7: `tauri.conf.json` (productName, identifier `app.ellinify.desktop`,
  version 0.1.0, icons list matching A03 files, window 1120×760 min 900×620 title Ellinify,
  `frontendDist: "../dist"`, `devUrl`, `beforeDevCommand: "bun run dev"`,
  `beforeBuildCommand: "bun run build:web"`, bundle active targets linux `["deb","rpm","appimage"]`
  Windows `["nsis"]`, shortDescription/longDescription/category/description, MIT license);
  `capabilities/default.json` minimal (`core:default` + dialog open); `src/main.rs` + `lib.rs`
  (builder setup, plugins dialog/opener/log, managed state `Mutex<AppService>` +
  `AtomicBool` install lock, command registration); `commands.rs` with the 9 commands from §4.7
  (snake_case names; args camelCase via `#[tauri::command(rename_all = "camelCase")]`? ensure invoke
  argument names match frontend: use snake_case Rust args and frontend sends camelCase? Tauri v2
  default converts command arg names? To avoid ambiguity use `#[tauri::command(rename_all =
  "camelCase")]` and document; test TS wrapper call names align with contract); `events.rs` emits
  `install-progress` on `AppHandle` (clone handle into progress closure; throttle? emit per update);
  blocking work via `tauri::async_runtime::spawn_blocking` / thread + oneshot, never block main
  thread; errors serialized `ApiError` via `Result<T, ApiError>` (ApiError implements Serialize);
  `open_known_path` resolves via service then `tauri_plugin_opener::OpenerExt::opener().open_path`
  (string) — only resolved paths; logging via tauri-plugin-log to log dir + stdout.
  `docs/tauri.md`: local build limitation note + exact commands CI uses.
- **Acceptance:** code reviewed against Tauri v2 docs; JSON configs parse; no compile possible
  locally (document); CI job `tauri` will compile (workflow from A16 references `cargo check
  --manifest-path src-tauri/Cargo.toml`). Must keep API usage standard (`tauri::Builder::default()
  .plugin(tauri_plugin_dialog::init()) .plugin(tauri_plugin_opener::init())
  .plugin(tauri_plugin_log::Builder::new().build()) ... .invoke_handler(tauri::generate_handler![...])`).
- **Depends:** A13, A01, A03 (icons), A16 (CI).

#### A22 — UI integration tests, accessibility & visual QA
- **Mission:** verify the whole UI flow end-to-end in mock mode and polish.
- **Owns:** `src/test/integration/**`, `docs/ux-audit.md`, targeted polish edits to any `src/**`
  (allowed after A19–A21 complete; list changes in report), optional `docs/screenshots/**`.
- **Deliverables:** full-app integration tests with mock adapter (render `App` with provider):
  library → manual folder error/success → install progress phases → success → manage check →
  restore confirm → restored; legacy restore; offline catalog; settings refresh; about shows
  credits; archived mode flow. Accessibility audit: run axe? (not in deps; use Testing Library
  queries + manual checklist), focus management for dialogs, keyboard nav, aria labels, contrast
  check of tokens (script computing WCAG ratios for defined pairs), no English strings scan across
  screens (assert Greek copy files cover keys), layout min width 900px no overflow (CSS review).
  Fix issues found (may edit any src file; re-run `bun run test:ui`, `bun run typecheck`,
  `bun run build:web`). Try optional Playwright screenshots of mock mode if easily available; skip
  cleanly if browser download unavailable. Audit report with findings/fixes.
- **Depends:** A19, A20, A21, A18, A17.

#### A27 — Documentation & contributor guide
- **Mission:** make the repo understandable and handoff-ready.
- **Owns:** `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`,
  `docs/architecture.md`, `docs/install-engine.md`, `docs/catalog-authoring.md`, `docs/security.md`,
  `docs/testing.md`, `docs/adr/0001-tauri-rust-react.md`, `docs/adr/0002-catalog-manifest.md`,
  `docs/adr/0003-astro-static-site.md`, `docs/adr/0004-legacy-compat.md`.
- **Deliverables:** read actual implementation before writing. README: product intro Greek + English
  dev quickstart, repo map, prerequisites (Bun, Rust via rustup, Tauri system deps for real builds),
  scripts, how to run tests (and what cannot run locally here), links to docs/PLAN. Catalog-authoring
  guide: add a game/mod, payload packaging, safety rules. Security doc: threat model (path traversal,
  malicious catalog, backup tampering, least privilege). Testing doc: layers, fake fixtures, parity,
  CI. ADRs concise. Notices: Inter OFL, DejaVu/Bitstream Vera, Korean fan patch, Rust/JS dependency
  licenses summary, game IP disclaimer. Ensure README doesn't claim untested things.
- **Depends:** A13, A15, A25, A11.

### Wave 6 — independent QA + release-candidate verification (parallel, read-only product code)

#### A28 — Independent QA & security audit
- **Mission:** try to break the app/engine/catalog/site; report severity-ranked findings.
- **Owns:** `docs/qa-report.md`, `evidence/qa/**`, new test files only (`crates/**/tests/qa_*.rs`,
  `scripts/qa/**`, `src/test/qa*.test.ts(x)`, `website/tests/qa*.test.ts`). **Do not modify product
  code** (except your own new test files/report); fixes go to A30/coordinator.
- **Deliverables:** execute all gates (§8) fresh; write adversarial tests for: zip-slip/absolute/
  symlink/zip-bomb, catalog with file:// payload from remote, tampered payload, backup tamper,
  modified overlay file restore, other-mod config lines, duplicate markers/case variants, LF-only,
  foreign overlay, legacy backups (both games), missing archcfg, read-only dir, interrupted status,
  settings corrupt, mock/production API shape mismatch (DTO field names vs TS contracts), XSS
  vectors in catalog strings rendered by UI (React escaping; check no dangerouslySetInnerHTML),
  website request URL injection/encoding, Tauri capability minimality + command arg names vs
  `api.ts`, Windows compile risks (`cfg(windows)` code, path separators, `\` in strings, registry
  usage, Cargo target deps), cargo fmt/clippy. Static review checklist. Severity table (Blocker /
  High / Medium / Low) with file:line, repro, expected fix. Acceptance matrix from this plan
  PASS/FAIL.
- **Depends:** A01–A27 (all product code).

#### A29 — End-to-end release-candidate verification & evidence
- **Mission:** independently run the complete runnable gate with REAL payloads and the built site,
  producing reproducible evidence.
- **Owns:** `scripts/release/verify_rc.ts`, `VERIFICATION.md`, `STATUS.md`, `evidence/rc/**`.
- **Deliverables:** script/commands that: install deps check (`bun install --frozen-lockfile`);
  run typecheck, UI tests, script tests, catalog validate/build with `SOURCE_DATE_EPOCH` and a local
  `--site-url http://127.0.0.1:<port>`, payload verify, site build, site test; serve `website/dist`
  with a local Bun server; fetch catalog.json and both payload zips over HTTP verifying sha256;
  run `ellinify-cli` against a fresh fake SoM and fake SoW game using the LOCAL HTTP catalog
  (temp config/cache dirs) → detect → install → check → reinstall → restore byte-identical; run
  legacy parity script; run `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D
  warnings`, `cargo test --workspace`; record versions, commands, exit codes, key outputs into
  `evidence/rc/*.log`; write `VERIFICATION.md` with results table + **known limitations** (Tauri
  shell not compiled locally due missing system dev libs; Windows not executed; no real game launch;
  app bundles/signing not produced) and `STATUS.md` (what is done/pending). Do not edit product
  code.
- **Depends:** A01–A27.

### Wave 7 — hardening & final gate

#### A30 — Release hardening & final gate
- **Mission:** resolve all Blocker/High findings from A28/A29 (and Mediums when cheap), re-run the
  full gate, deliver final state.
- **Owns:** any repo files needed for fixes; `docs/resolution-log.md`; `evidence/final/**`.
- **Deliverables:** read A28 report + A29 verification; fix issues (small fixes directly, larger
  ones carefully with tests per fix); re-run `bun run check`, site build/test, CLI real-payload
  E2E, parity, cargo fmt/clippy/test; update `VERIFICATION.md` addendum with final status and
  remaining known limitations (only honest, non-blocking items); `docs/resolution-log.md` mapping
  each finding → fix commit/file/test. Report final summary to coordinator.
- **Depends:** A28, A29 (and all prior).

---

## 7. Waves & scheduling

| Wave | Agents | Parallelism | Gate before next wave |
|---|---|---|---|
| 0 | A01 | 1 | `cargo test --workspace` stubs, `bun run build:web`, `bun run typecheck`, rustup installed |
| 1 | A02, A03, A04, A06, A16 | 5 | contracts tests/typecheck; payloads verify/test; brand files; workflows YAML test |
| 2 | A05, A07, A08, A09, A12, A17, A23 | 7 | per-agent tests; `bun run build:web`; website build; `cargo test -p ellinify-core` |
| 3 | A10, A11, A18, A26 | 4 | install/archive tests; frontend state tests; catalog validate/build on real data |
| 4 | A13, A19, A20, A21, A24, A25 | 6 | API/CLI tests; UI tests/typecheck/build; site build+verify_site |
| 5 | A14, A15, A22, A27 | 4 | parity report; Tauri config review; integration tests/polish; docs links |
| 6 | A28, A29 | 2 | QA + RC evidence; blocker list ready |
| 7 | A30 | 1 | full final gate green (all runnable checks) + `VERIFICATION.md` |

Total workers: **30**. Max parallel: 7. Coordinator may start an agent early once its dependencies'
files exist, but must keep file ownership and re-run the gate.

---

## 8. Final acceptance checklist (coordinator + A29/A30)

Commands (run in repo root unless noted; `PATH="$HOME/.cargo/bin:$PATH"`):

- [ ] `bun install --frozen-lockfile` succeeds.
- [ ] `bun run typecheck` (app TS) and `bun run site:typecheck` succeed.
- [ ] `bun run test:ui` passes (components + integration + QA tests).
- [ ] `bun run test:scripts` passes (payloads, catalog, fixtures, CI yaml, QA, parity helpers).
- [ ] `bun run payloads:verify` passes; `catalog/payloads/index.json` matches real legacy hashes.
- [ ] `bun run catalog:validate` passes; `SOURCE_DATE_EPOCH=... bun run catalog:build --site-url
      http://127.0.0.1:8787` emits dist + website copies; deterministic.
- [ ] `bun run site:build` + `bun run site:test` pass (verify_site green; Greek pages; downloads match).
- [ ] `cargo fmt --all --check` passes.
- [ ] `cargo clippy --workspace --all-targets -- -D warnings` passes.
- [ ] `cargo test --workspace` passes (core, api, cli; includes real-payload fixture E2E via CLI).
- [ ] CLI real-payload E2E on fake SoM & SoW games (overlay): install → check OK → reinstall
      idempotent → restore byte-identical config; SoM archive mode same; legacy restore works.
- [ ] Legacy parity report: all scenarios PASS (or documented equivalent with coordinator sign-off).
- [ ] `docs/qa-report.md` has no open Blocker/High; `docs/resolution-log.md` maps fixes.
- [ ] `VERIFICATION.md` + `STATUS.md` honest about environment limits (no Tauri native build,
      no Windows run, no real-game launch) and list operator TODOs: real domain/catalog URL, GitHub
      repo URL, download URLs, code signing, in-game confirmation of both localizations.
- [ ] Git status clean at final commit; evidence logs committed; generated dirs ignored.

---

## 9. Risks & operator TODOs (documented, not blockers)

- **Catalog/site domain:** production `https://ellinify.remiservices.uk` (Vercel static site +
  catalog, `DEFAULT_SITE_URL`/`DEFAULT_CATALOG_URL`); `ELLINIFY_CATALOG_URL` overrides at runtime
  and `ELLINIFY_SITE_URL` at build time. GitHub catalog release asset is kept as a mirror;
  repository links use `https://github.com/RemiZlatinis/ellinify`.
- **In-game confirmation verified** for the localizations (manually tested in game by the author).
  Catalog notes and website state this positively; do not overclaim beyond what was tested.
- **Tauri compile / Windows runtime** unverified locally → CI workflows + careful review; A28
  explicitly audits for compile pitfalls.
- **App elevation:** Windows default Steam path write error surfaces `GAME_DIR_NOT_WRITABLE` with
  Greek hint to run as administrator (auto-elevation deferred).
- **App signing/notarization:** unsigned binaries trigger SmartScreen; deferred.
- **Payload repo size:** ~22 MB committed; acceptable for reproducibility; alternative (GitHub
  Releases hosting + catalog build from URL) documented in `docs/catalog-authoring.md`.
- **Archive mode** only SoM v1; SoW catalog has none.

---

## 10. Appendix — legacy facts (read-only reference)

### 10.1 Legacy layout/behavior quick reference

- Legacy repo: `/home/remi/.t3/scratch/2026-12-29-i-have-a-wild-idea-3bee9dfc`
- SoM package `dist/shadow-of-mordor-greek/` (v0.1.0): `install.sh`, `tools/install.py` (overlay
  default + archive mode), `tools/ltar05.py`, payload 4 files, README/CREDITS/BUILD-INFO.
  - Backup dir `_greek_mod_backup`, manifest fields: `manifest_version`, `tool`, `package_version`,
    `mode` (`overlay`/`archive`), `status`, `created_at`, `updated_at`, `game_dir`, `archcfg{path,
    line, original_sha256, original_size, installed_sha256, installed_size, line_added}`, `backed_up[]`,
    `payloads{}`, `created[]` (overlay) or `archives[]`/`loose[]` (archive).
  - SoM overlay files: `el_overlay/globalbundles/globalresources_en.embb` ← `globalresources_en.embb`;
    `el_overlay/interface/bundles/gfx/font_latin.embb` ← `font_latin.embb`; config line appended as
    last line of `x64/default.archcfg` (CRLF).
  - Archive mode: scans `*.arch05` + loose `game/` files; entries `globalresources_en.embb`,
    `globalresources_en.bndlxml05`, `font_latin.embb`, `font_latin.bndlxml05`; LTAR v3 chunks.
- SoW package `dist-sow/shadow-of-war-greek/` (v0.1.0): `tools/sow_install.py` (overlay only).
  - Overlay files: `string.strdb → el_overlay/database/string/enus/string.strdb`;
    `font_latin.embb → el_overlay/interface/bundles/gfx/font_latin.embb`;
    `font_latin.bndl → el_overlay/interface/bundles/gfx/font_latin.bndl`;
    `fonts_latin.gfx → el_overlay/interface/fonts/fonts_latin.gfx`.
  - Config line inserted immediately after `..\HotChunk.Arch06` (fallback after last non-blank
    line), CRLF.
- Restore semantics (both): see §4.7 (byte-identical when untouched; preserve other edits and keep
  backup when config changed; only delete overlay files whose sha matches recorded; remove empty
  dirs).
- Legacy game markers: SoM `x64/default.archcfg`, `x64/ShadowOfMordor.exe`, `ShadowOfMordor.exe`,
  `*.arch05`; SoW `x64/default.archcfg`, `x64/ShadowOfWar.exe`, `ShadowOfWar.exe`, `*.arch06`.
- Legacy auto-discovery roots: Linux `~/.steam/steam`, `~/.local/share/Steam`, Flatpak path,
  `steamapps/libraryfolders.vdf`; Windows registry SteamPath + common paths.

### 10.2 Legacy payload hashes (source of truth for A06)

SoM (`dist/shadow-of-mordor-greek/payload/`):
| file | size | sha256 |
|---|---|---|
| globalresources_en.embb | 3951288 | `9d0ea22c17ab5b30d8568423e0c22f411aaca4a50a811fbfb2d4e2d1abbd60a2` |
| globalresources_en.bndlxml05 | 601 | `13503edcbc54b3c46f50f46ae57e59816c36365f8911b67a499e2b44e400ef0e` |
| font_latin.embb | 2793349 | `1fd80117bbca2a6c1e0822dca87929f46d194f4a6da9f2fe495d3b2d02cf08ac` |
| font_latin.bndlxml05 | 599 | `c3f9839e6e0d3acc9cf0cf48d35094142d019c7047dd2d8e2a5e55c702d96a99` |

SoW (`dist-sow/shadow-of-war-greek/payload/`):
| file | size | sha256 |
|---|---|---|
| string.strdb | 8610256 | `40dd0e65f2687b99ee9e92e894daf5edf632af05c2230c9e78441bf510e91bb9` |
| font_latin.embb | 9687910 | `13db4fd94b3fb213fe9a5d41bd7a70753acd9feecab5fccc62c1a23ff7a58774` |
| font_latin.bndl | 84 | `96befea0b113ae2f2ad1ca7a6a3c8897913e56e6aa7b0661307ae60f7962d916` |
| fonts_latin.gfx | 9687854 | `23b17ce03b73e9ae0767712dccfb6b09f1a098eb56c735acf018e5b374f2880c` |

Payload zip names: `shadow-of-mordor-greek-0.1.0.zip` (id `shadow-of-mordor-greek`),
`shadow-of-war-greek-0.1.0.zip` (id `shadow-of-war-greek`); files at zip root with above names.
