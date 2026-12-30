# Contracts

Binding source: `PLAN.md` §4.3, §4.4, §4.7 and §5. Machine-readable schemas live in
`catalog/schema/`; Rust types in `crates/ellinify-core/src/{config,types,error,testkit}.rs`; TS
types in `src/lib/contracts.ts`.

## JSON Schemas (draft 2020-12)

| File | Root validates | Extra definitions |
|---|---|---|
| `catalog/schema/source.schema.json` | `oneOf` source game / source mod | `#/$defs/game`, `#/$defs/mod` |
| `catalog/schema/catalog.schema.json` | built `catalog/v1/catalog.json` | `#/$defs/backup_manifest`, `#/$defs/settings` |
| `catalog/schema/payloads.schema.json` | `catalog/payloads/index.json` | `#/$defs/payloadIndexEntry` |

Rules across schemas:

- Every object sets `additionalProperties: false` (maps use schema-valued `additionalProperties`).
- `sha256`: `^[0-9a-f]{64}$`; ids: `^[a-z0-9]+(-[a-z0-9]+)*$`; semver, `date`
  (`YYYY-MM-DD`), `date-time` (RFC3339).
- Safe relative POSIX paths: no leading `/`, no backslash, no empty/`.`/`..` segments.
- Enums: `platform` = `windows|linux`; `store` = `steam|gog`; `strategy` =
  `append_end|insert_after_hotchunk`; `recipe.kind` / manifest `recipe_kind` =
  `overlay|archive`; `compat_archive_mode.kind` = `som-archive`; manifest `status` =
  `installing|installed`.

### Source game / mod (`PLAN.md` §4.4)

Game: `schema_version` (1), `id`, `title`, `title_el`, `summary_el`, `stores[]` (`store`,
`app_id`, `steam_dir_hints[]`), `platforms[]`, `validation{strong_markers[], loose_globs[]}`,
`mods[]` (source mod ids).

Source mod: `schema_version` (1), `game_id`, `id`, `name_el`, `version`, `released_at`,
`summary_el`, `payload{id, archive, url?}`, `recipe`, `backup{dir, legacy_dirs[]}`, `notes_el[]`,
`changelog_el[]` (`version`, `date`, `items_el[]`), `credits_ref`, `license`.
Recipe: `kind`, `config_line{path, line, strategy, require_crlf}`, `styles[]` where each style is
`{id, name_el, description_el, files[{payload_file, dest}],
compat_archive_mode?{kind, required_payload_files[]}}`. Styles have unique ids; v0.2.0 mods expose
`full` (default, first style) and `subtitles`. Generated manifests store the installed style id
(`full` when an older manifest omitted it).

### Built catalog

Root: `schema_version` (1), `generated_at`, `app_min_version`, `site_url`, `games[]`.
Built game mirrors source game except `mods[]` contains built mod objects. Built mod mirrors source
mod except `payload` is the resolved object `{url, sha256, size, files[{name, sha256, size}]}`;
source `payload.id`/`payload.archive` are removed. `payload.url` uses the source `payload.url` when
present, otherwise `${site_url}/downloads/${archive}` (the build still copies zips into
`dist/downloads` and `website/public/downloads`). Payload URL must be `http(s)://` for remote
catalogs; `file://` is allowed only for local catalog files / CLI dev. Remote catalog URLs must be
`https://` except loopback dev hosts.

### Payload index

`{schema_version: 1, payloads: [{id, archive, sha256, size, files[{name, sha256, size}]}]}`.
Payload zips are downloaded from the mod repositories (`scripts/payloads/fetch.ts`,
`bun run payloads:fetch`, optional `ELLINIFY_PAYLOAD_CACHE`) and are gitignored; the index remains
committed and is verified against the downloaded zips by `bun run payloads:verify`.

### Backup manifest and settings

Manifest (`_ellinify_backup/manifest.json`, schema `#/$defs/backup_manifest`):
`manifest_version`, `tool` (`"ellinify"`), `app_version`, `game_id`, `mod_id`, `mod_version`,
`recipe_kind`, optional `style` (installed recipe style id; older manifests default to `full`),
`status`, `created_at`, `updated_at`, `game_dir`, optional `archcfg{path, line,
original_sha256, original_size, installed_sha256, installed_size, strategy}`, `backed_up[]`,
`payloads{name: {sha256,size}}`, `created[]`, `archives[]` (with `entries[]`), `loose[]`.
Archive records: `path`, `backup`, original/installed sha256+size, optional `backend`, `entries[]`;
loose records add `payload`. Legacy `_greek_mod_backup` manifests are parsed separately by
`legacy.rs`; `testkit` builds fixture versions.

Settings (`settings.json`, schema `#/$defs/settings`): `{schema_version: 1, manual_game_dirs:
{gameId: path}, catalog_url_override?: string | null}`. Manual game folders are stored as
canonical absolute paths. The catalog cache is only served when its recorded URL matches the
configured catalog URL (normalized).

## Rust (`ellinify-core`)

- `config.rs`: `APP_NAME`, `APP_VERSION`, `SUBTITLE_EL`, `DEFAULT_SITE_URL`,
  `DEFAULT_CATALOG_URL`, `BACKUP_DIR`, `LEGACY_BACKUP_DIR`, `OVERLAY_DIR`, `ARCHCFG_REL`,
  `OVERLAY_LINE`, `LEGACY_DIRS`, manifest/env constants.
- `types.rs`: strict serde models (`deny_unknown_fields`) for source/built catalog (including
  `RecipeStyle` / `recipe.styles` and optional `SourcePayloadRef.url`), payload index, backup
  manifest (optional `style`), settings; enums `Platform`, `StoreKind`, `RecipeKind`,
  `ArchCfgStrategy`, `InstallMode`, `InstallStatus`, `ProgressPhase`, `CheckItemStatus`,
  `CatalogSource`, `DetectionSource`, `RestoreKind`, `RestoreOutcome`, `KnownPathKind`,
  `ManifestStatus`; `CheckItem`/`CheckReport`/`ProgressUpdate` helpers; path/id/sha helpers.
  Catalog and manifest JSON stays `snake_case`; API-facing enums serialize to the §4.7 strings.
- `error.rs`: `CoreError` (thiserror) with `code() -> &'static str`, `detail() -> &str`,
  constructors and `CoreResult<T>`.
- `hashcache.rs`: persistent SHA-256 cache (`hash-cache.json`, schema v1) keyed by path +
  size + mtime; used only to speed archive checks on unchanged files (see
  [`architecture.md`](architecture.md)).
- `testkit.rs`: deterministic fake SoM/SoW games, config fixtures, legacy-installed fixtures,
  fixture payloads/zips, metadata/spec builders (no dev-dependencies).
- `tests/contracts_*.rs`: schema structure tests, §4.4 example serde round-trips, invalid-input
  rejection, testkit checks. Ajv validation of the same examples lives in
  `src/lib/contracts.test.ts`.

## TypeScript (`src/lib/contracts.ts`)

- DTOs are camelCase exactly as in `PLAN.md` §4.7 (`AppStateView`, `GameView`, `ModView`,
  `InstallStateView`, `CheckReportView`, `InstallProgressEvent`, `InstallResultView`,
  `RestoreResultView`, `ApiError`, …). `RestoreResultView` includes `keptFiles: string[]`: overlay
  files left in place by restore because their content changed since install (empty otherwise;
  outcome semantics still match legacy parity).
- Catalog types mirror snake_case JSON (`SourceGame`, `SourceMod`, `BuiltCatalog`, `PayloadIndex`,
  `PayloadSpec`); `BuiltMod` replaces `payload` with `PayloadSpec`.
- `ERROR_CODES` / `ErrorCode` cover the error union; `isErrorCode` narrows strings.
- `CommandName`, `CommandArgsMap`, `CommandResultMap` describe the 10 Tauri commands; event name
  `INSTALL_PROGRESS_EVENT = "install-progress"`.

## Commands (`PLAN.md` §4.7)

| Command | Args | Result |
|---|---|---|
| `get_app_state` | `{refreshCatalog?, refreshDetection?}` | `AppStateView` (network errors captured in `catalog.error`) |
| `refresh_catalog` | `{}` | `AppStateView` |
| `refresh_detection` | `{}` | `AppStateView` |
| `set_manual_game_dir` | `{gameId, path}` | `AppStateView` |
| `clear_manual_game_dir` | `{gameId}` | `AppStateView` |
| `install_mod` | `{gameId, mode?, style?}` | `InstallResultView` (emits `install-progress`) |
| `restore_mod` | `{gameId}` | `RestoreResultView` |
| `check_mod` | `{gameId}` | `AppStateView` |
| `open_known_path` | `{kind, gameId?}` | empty / error |
| `restart_as_admin` | `{}` | empty on Windows (exits current instance after UAC `runas` spawn); `UNSUPPORTED_PLATFORM` elsewhere |

Requested `style` defaults to the installed style when updating/repairing, otherwise the first
recipe style (`full`); an unknown style returns `MOD_STYLE_UNKNOWN`. CLI: `install --style <id>`.
DTO additions: `ModStyleView {id, nameEl, descriptionEl}`, `ModSummaryView.styles` (so
`ModView.styles`), and `InstallStateView.installedStyle: string | null`.

`install-progress` payload: `InstallProgressEvent` (`phase`: `preparing`, `downloading`,
`verifying`, `extracting`, `installing`, `finalizing`, `done`, `failed`).

## Error codes

`CATALOG_FETCH_FAILED`, `CATALOG_INVALID`, `CATALOG_UNSUPPORTED_VERSION`, `GAME_UNKNOWN`,
`GAME_DIR_INVALID`, `GAME_DIR_NOT_WRITABLE`, `CONFIG_ARCHCFG_MISSING`, `CONFIG_INVALID_CRLF`,
`PAYLOAD_DOWNLOAD_FAILED`, `PAYLOAD_HASH_MISMATCH`, `PAYLOAD_EXTRACT_FAILED`,
`PAYLOAD_UNSAFE_PATH`, `OVERLAY_FOREIGN_FILES`, `LEGACY_INSTALL_PRESENT`, `BACKUP_EXISTS`,
`BACKUP_DAMAGED`, `BACKUP_MISSING`, `INSTALL_INTERRUPTED`, `INSTALL_FAILED`, `RESTORE_REFUSED`,
`RESTORE_FAILED`, `NOT_INSTALLED`, `UNSUPPORTED_PLATFORM`, `ARCHIVE_MODE_UNAVAILABLE`,
`MOD_STYLE_UNKNOWN`, `OPEN_PATH_FAILED`, `IO_ERROR`, `INTERNAL_ERROR`.

Rust: one `CoreError` variant per code with a detail string. API: `ApiError {code, message, detail,
retryable}` with Greek `message` from `ellinify-api`.
