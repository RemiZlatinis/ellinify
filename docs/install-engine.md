# Install engine

This document describes the behavior implemented in `crates/ellinify-core` and exposed through
`ellinify-api`. It is intentionally literal: if code and this page disagree, the code is wrong or
the page needs updating. Binding contracts live in [`contracts.md`](contracts.md) and
[`../PLAN.md`](../PLAN.md) §4.7/§5.

## Entry points

| Layer | Function / command | Purpose |
|---|---|---|
| API | `AppService::install_mod(game_id, mode?, progress_cb)` | wrapper calling `install_mod_with_style(..., None)` (preserves installed style or first style) |
| API | `AppService::install_mod_with_style(game_id, mode?, style?, progress_cb)` | quick preflight, payload download/extract with progress, resolve requested/installed/default style, dispatch overlay/archive install, fresh state |
| API | `AppService::restore_mod(game_id)` | dispatch app overlay, app archive, or legacy overlay restore |
| API | `AppService::check_mod(game_id)` / `get_app_state` | re-detect and return fresh `InstallStateView` (includes `installedStyle`) |
| Core | `install::install_overlay` / `install_overlay_with_style` | overlay install/update/repair/style switch with backup journal + rollback |
| Core | `install::check_overlay` / `check_overlay_with_style` | 9-item check report for overlay installs (includes `style`) |
| Core | `install::restore_overlay` / `restore_mod` | app overlay restore / dispatch helper |
| Core | `legacy::detect_legacy` / `install::restore_legacy` | legacy `_greek_mod_backup` detect/restore (v0.1 and v0.2 manifests) |
| Core | `archive::install_archive` / `install_archive_with_style` / `check_archive_with_style` / `restore_archive` | SoM archive-mode compatibility (LTAR v3, per-style payloads) |
| Core | `install::detect_install_state` | classify status: installed/update/repair/legacy/damaged/interrupted/foreign/unsupported (`installed_style` exposed) |

## Styles (`recipe.styles`)

Mods expose one or more styles in `recipe.styles` (v0.2.0: `full` first/default, `subtitles`).
Each style has `id`, Greek `name_el`/`description_el`, `files[{payload_file, dest}]`, and optional
`compat_archive_mode`. Style resolution when installing:

1. Explicit `style` argument / CLI `--style <id>` (unknown id → `MOD_STYLE_UNKNOWN` before any
   game write).
2. Otherwise the style recorded in the existing `_ellinify_backup/manifest.json` (so updates,
   repairs and reinstall/`Ενημέρωση` preserve the installed style).
3. Otherwise the first recipe style (`full`).

Switching style on an existing install keeps the same pristine backup (`files/x64/default.archcfg`)
and updates overlay files, manifest `style`/`created[]`/`payloads{}` and state
`installedStyle`. Destinations that belonged to the previous style but are not in the new style are
removed only if their hash still matches the old manifest (`created[]`), otherwise kept/reported.
An older manifest without `style` defaults to `full`.

The API performs a quick preflight before downloading anything, then verifies the downloaded zip
size again after `payload::acquire_payload`. The core performs the full preflight and repeats
payload file verification inside the install call.

## Detection and folder validation

`detect.rs` is pure and configurable through `DetectEnv` (home, XDG data home, extra Steam roots,
platform, optional registry reader).

- **Steam roots:**
  - Linux: `$HOME/.steam/steam`, `$HOME/.steam/root`, `$HOME/.local/share/Steam`,
    `$XDG_DATA_HOME/Steam`, Flatpak
    `$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam`.
  - Windows: registry `HKCU\Software\Valve\Steam\SteamPath` and
    `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath` (via `winreg`, `#[cfg(windows)]`), plus
    `C:\Program Files (x86)\Steam` and `C:\Program Files\Steam` fallbacks.
- **Libraries:** each root plus paths listed in `steamapps/libraryfolders.vdf` (current object
  format and legacy numeric-key format).
- **Game folder:** `steamapps/appmanifest_<app_id>.acf` → `AppState.installdir` →
  `steamapps/common/<installdir>`; otherwise existing `steam_dir_hints` folders. Candidates are
  deduplicated and validated.
- **Validation:** directory exists; at least one `strong_markers` file exists (e.g.
  `x64/default.archcfg`, `x64/ShadowOfMordor.exe`) or a `loose_globs` pattern matches
  (`*.arch05`, `*.arch06`, `x64/*.arch06`; simple `*`, case-insensitive, confined to the folder).
  Reading errors never panic. `x64/default.archcfg` is still checked separately at install time.
- **Manual override:** a validated manual folder stored in settings wins over the first valid
  Steam detection. `set_manual_game_dir` canonicalizes the path (relative paths resolved against
  the process CWD, e.g. CLI `--game-dir ./game`) and stores the normalized absolute path. A stored
  manual path that no longer validates makes the install location `invalid`; clearing it restores
  automatic detection. Setting an invalid or missing manual path returns `GAME_DIR_INVALID`.
- **Platform:** games whose `platforms` do not include the current OS are reported `unsupported`
  and install refuses `UNSUPPORTED_PLATFORM`.

## Overlay preflight (no game writes)

Before any modification, `install_overlay_with_options` verifies:

1. `game_dir` is a directory (symlinks are not followed as directories).
2. Payload spec structure is sane (safe file names, valid sha256, no duplicates).
3. Recipe plan for the resolved style is valid: `game_id` matches, `recipe.kind == overlay`, safe
   config path/line, every destination starts with `el_overlay/`, payload files exist in the spec,
   unique style ids and destinations.
4. The payload staging directory contains every expected file with exact size + SHA-256.
5. Every path is contained: `safe_game_file_path` rejects symlinked/non-directory parent
   components and paths escaping the canonical game directory before any game read/write/delete
   (`PAYLOAD_UNSAFE_PATH`; foreign overlay entries/symlinks still classify as
   `OVERLAY_FOREIGN_FILES`). This applies to config, overlay files, stale removals, restore, legacy
   restore, and archive loose/backup/target paths.
6. `x64/default.archcfg` exists and is a regular file (`CONFIG_ARCHCFG_MISSING`).
7. Every existing line of `default.archcfg` ends with CRLF when `require_crlf` is true
   (`CONFIG_INVALID_CRLF`; LF-only lines counted).
8. Existing `_ellinify_backup` (if any) is a valid Ellinify overlay backup for the same
   game/mod, `status: installed`, with verified backup hashes and matching original config
   (`BACKUP_DAMAGED` / `BACKUP_EXISTS` / `INSTALL_INTERRUPTED`).
9. If there is no app backup, a `_greek_mod_backup` directory refuses `LEGACY_INSTALL_PRESENT`.
   When both a valid app backup and a legacy folder exist, the app backup takes precedence:
   repair/update is allowed and the legacy folder is preserved untouched.
10. No foreign files in `el_overlay/`: files are allowed only if listed in the recipe or in the
    existing manifest's `created[]` (`OVERLAY_FOREIGN_FILES`). Parent path components must be
    directories, not files/symlinks.
11. The game directory is writable via a create/delete temp probe (`GAME_DIR_NOT_WRITABLE`).

If an existing overlay backup exists and the current config hashes to neither the recorded
original nor installed state (other edits happened), the old backup is moved aside to
`_ellinify_backup.superseded-<UTC timestamp>[-n]` and a fresh backup is taken from the current
config, so the pristine pre-install bytes are still recorded.

## Overlay install state machine

Status values: `installed` / `installing` (manifest `status`), and install outcomes `Installed`,
`Updated`, `Repaired`, `Unchanged`.

1. **Plan writes (selected style).** For each file in the resolved style: skip if destination
   already has the expected hash; refuse if it exists with different content and is not a prior
   `created[]` file; verify payload bytes size/hash again. Files previously created but no longer
   in the recipe/style are scheduled for removal only if their current hash matches the old
   manifest; modified ones are kept and reported. Ancestor directories are collected for
   empty-dir cleanup.
2. **Backup before modify.** On a fresh backup: create `_ellinify_backup/`, write
   `files/x64/default.archcfg` atomically with original bytes, verify hash, write
   `manifest.json` with `status: "installing"`, then verify the backup (`BACKUP_EXISTS` if the
   folder already unexpectedly exists). On update/repair the existing manifest is rewritten with
   `status: "installing"` while pristine backups are preserved.
3. **Write overlay files.** Each file is written atomically (temp in the same directory + fsync +
   rename), then re-hashed and verified.
4. **Stale file cleanup.** Remove scheduled stale files only if hash still matches; otherwise keep
   and record. Remove empty ancestor directories bottom-up.
5. **Write config.** Compute `archcfg_install_bytes(original_config, strategy)`; if different from
   current bytes, write atomically and verify exact bytes.
6. **Finalize.** Update manifest to `status: "installed"`, `mod_version`, `style`, `created[]`,
   `payloads`, `game_dir`, save and reload/verify; re-verify every installed overlay file hash;
   run `check_overlay_with_style` and require it to pass (only exception: unrelated foreign files
   that were intentionally kept).
7. **Idempotence.** If an existing installed manifest matches version, style, payload map, created
   list, archcfg record, no writes/removals/config change are needed, return `Unchanged` with a
   fresh check report. A style change (all other fields equal) is `Updated` and keeps `created_at`
   and the pristine original backup.
8. **Rollback.** On any failure: restore prior config bytes if touched; restore removed stale
   files; restore overwritten overlay files or delete files this install created; remove the
   fresh backup (or restore the superseded/prior backup and manifest); remove empty dirs. If
   rollback succeeds, return `INSTALL_FAILED` with the original code/detail plus
   `(changes rolled back)`. If rollback fails, leave/force manifest `status: "installing"` so the
   UI reports `interrupted` and restore can recover.

The write journal has hidden test hooks (`InstallOptions::test_fail_stage`) used to test failures
at each stage; production callers use defaults.

## Backup manifest

`_ellinify_backup/manifest.json` is schema-defined at
`catalog/schema/catalog.schema.json#/$defs/backup_manifest` and validated strictly by
`backup::validate_manifest` (`manifest_version: 1`, `tool: "ellinify"`, safe paths, sha256 format,
no unknown fields). Example overlay manifest:

```json
{
  "manifest_version": 1,
  "tool": "ellinify",
  "app_version": "0.1.4",
  "game_id": "shadow-of-mordor-goty",
  "mod_id": "greek-el",
  "mod_version": "0.2.0",
  "recipe_kind": "overlay",
  "style": "full",
  "status": "installed",
  "created_at": "2026-12-29T00:00:00Z",
  "updated_at": "2026-12-29T00:00:00Z",
  "game_dir": "/games/ShadowOfMordor",
  "archcfg": {
    "path": "x64/default.archcfg",
    "line": "..\\el_overlay",
    "original_sha256": "<64 hex>",
    "original_size": 123,
    "installed_sha256": "<64 hex>",
    "installed_size": 140,
    "strategy": "append_end"
  },
  "backed_up": [
    {
      "path": "x64/default.archcfg",
      "backup": "files/x64/default.archcfg",
      "sha256": "<64 hex>",
      "size": 123
    }
  ],
  "payloads": {
    "globalresources_en.embb": { "sha256": "<64 hex>", "size": 3951288 }
  },
  "created": [
    {
      "path": "el_overlay/globalbundles/globalresources_en.embb",
      "payload": "globalresources_en.embb",
      "sha256": "<64 hex>",
      "size": 3951288
    }
  ],
  "archives": [],
  "loose": []
}
```

- `backed_up[].backup` is relative to `_ellinify_backup/` (always `files/<path>`).
- `style` records the installed recipe style id (`full` or `subtitles` for v0.2.0). Older
  manifests that omit it are treated as `full`.
- `archcfg` is omitted in archive mode; `created` is empty there.
- Archive manifests add `archives[]` records (`path`, `backup`, original/installed sha256+size,
  `backend: "rust-ltar05"`, `entries[]` with entry path/payload/original/installed hashes) and
  `loose[]` records (`path`, `payload`, `backup`, hashes/sizes).

## `archcfg` strategies

`archcfg.rs` works on raw bytes and preserves all unrelated bytes/line endings.

- **Marker matching:** a line is the overlay marker if, after stripping trailing `\r` and
  trimming whitespace, it equals `..\el_overlay` or `../el_overlay` case-insensitively.
- **`append_end` (Shadow of Mordor, all editions):** if exactly one marker is the last non-blank line, the
  file is active. Otherwise existing marker lines are stripped, and `..\el_overlay\r\n` is
  appended as the new last line (adding `\r\n` first if the file does not end in a newline; empty
  file becomes just the marker line).
- **`insert_after_hotchunk` (Shadow of War):** anchor is the last line matching
  `..\hotchunk.arch06`/`../hotchunk.arch06` (case-insensitive, trimmed), else the last non-blank
  line excluding markers, else prepend. Existing markers are stripped; `..\el_overlay\r\n` is
  inserted immediately after the anchor line. A single marker is active only when it sits at that
  expected position (after the hotchunk anchor when one exists).
- **`archcfg_state`:** returns `present`, `active`, `marker_indices`, `anchor_index`,
  `expected_index`, `crlf_ok`, `lf_only_lines`. `crlf_ok` is false when any non-final line lacks
  `\r` before `\n`.
- `require_crlf: true` in recipes makes both install and API preflight reject LF-only configs
  with `CONFIG_INVALID_CRLF` before any change.

## Check report (`check_overlay`)

Nine contract items (ids are stable; labels in `ellinify-api::messages_el`):

| Item id | OK when |
|---|---|
| `manifest` | valid manifest exists for this game/mod, `recipe_kind: overlay`, `status: installed` |
| `backup` | every `backed_up[]` file exists, is a regular file, matches size + sha256 |
| `overlay_files` | every `created[]` file exists with exact size + sha256 |
| `overlay_foreign` | no unexpected file/symlink in `el_overlay/` (only manifest `created` + recipe dests allowed) |
| `archcfg_line` | marker is active at canonical position exactly once |
| `archcfg_crlf` | config has no LF-only lines |
| `archcfg_original_match` | backup config exists and matches manifest `original_sha256` and backed-up entry hash |
| `config_matches_manifest` | current config hash equals `installed_sha256` and stripping marker(s) from current equals stripping marker(s) from original (allowing the one boundary `\r\n` added when the original last line had no newline) |
| `style` | installed manifest style matches the requested/expected style (check with no requested style expects the manifest's own style; defaults to first style if manifest omitted it) |

The API `check` report item count for a healthy v0.2.0 overlay install is 9 (this includes the
`style` item).

`CheckReport.ok` is true only when every item is `ok`. `detect_install_state` classifies the game
as:

| Status | Condition |
|---|---|
| `backup_damaged` | `_ellinify_backup` present but missing manifest/invalid/backup hash mismatch, or (only when no app backup) legacy dir with invalid manifest |
| `interrupted` | manifest `status != installed` |
| `update_available` | manifest `mod_version` differs from catalog mod version (installed style is preserved by update) |
| `needs_repair` | check fails (for example Steam "Verify integrity" reverted config, deleted/modified overlay file, style mismatch) |
| `installed` | check passes, version matches |
| `legacy_installed` | no `_ellinify_backup`, but `_greek_mod_backup` exists with a valid legacy manifest (overlay or archive) |
| `foreign_overlay` | no backup/legacy, but `el_overlay/` has any entries |
| `not_installed` | none of the above |
| `unsupported` | mod missing or backup belongs to another game/mod/mode |

Archive-mode state is classified by `archive::detect_archive_state` with the same statuses; the
API routes archive manifests to it before overlay detection.

## Restore semantics

`restore_mod` chooses: existing `_ellinify_backup` with archive manifest → `archive::restore_archive`;
existing `_ellinify_backup` → `install::restore_overlay`; else existing `_greek_mod_backup` →
`install::restore_legacy`; else `kind: none`, `outcome: nothing_to_restore`.

### Overlay restore

1. Verify manifest + backup files first (`BACKUP_DAMAGED` refuses; no game file is touched).
   Refuse if backup belongs to another game or is archive mode (`RESTORE_REFUSED`).
2. Config:
   - `current == original_sha` → leave untouched.
   - `current == installed_sha` → atomically write original bytes and verify.
   - otherwise → strip our marker line(s) (case-insensitive), keeping all other edits and their
     line endings; write back if markers were removed. `kept_backup` becomes true when the
     resulting bytes differ from the original.
   - If `kept_backup` is false, verify the config is byte-identical to the original.
3. Overlay files in `created[]`: delete only those whose current sha256 equals the recorded hash;
   modified or non-regular entries are kept and reported in `RestoreResultView.keptFiles` (and the
   Greek restore message names them without claiming the game returned fully to its previous
   state). Remove empty ancestor directories bottom-up.
4. If `kept_backup` → keep `_ellinify_backup`, return `outcome: partial`, `keptBackup: true`.
   Else remove `_ellinify_backup` and return `outcome: restored`, `keptBackup: false`. Outcome
   semantics intentionally match legacy parity even if `keptFiles` is non-empty.
   If config is missing or not a regular file, restore refuses `RESTORE_REFUSED`.
5. If both `_ellinify_backup` (valid app manifest) and `_greek_mod_backup` exist, state, install,
   and restore all prefer the app backup; legacy folder is preserved/documented.

### Legacy restore

`legacy.rs` parses `_greek_mod_backup/manifest.json` tolerantly of extra legacy fields, validates
the tool (`shadow-of-mordor-greek` / `shadow-of-war-greek`), mode, safe paths, hashes, and optional
v0.2 `style` (v0.1 manifests omit `style` and default to `full` in state/UI).
`restore_legacy_overlay` implements the same config/overlay/backup rules as overlay restore using
legacy fields (`archcfg.original_sha256`, optional `installed_sha256`, `backed_up[]`,
`created[]`). **Only legacy overlay mode is restored.** A legacy manifest with `mode: "archive"`
is refused with `RESTORE_REFUSED` (restore it with the original legacy tool). Fresh installs are
refused while `_greek_mod_backup` exists (`LEGACY_INSTALL_PRESENT`). Legacy v0.2.0 backups created
by the independent mod repo installers (both games, full or subtitles) are detected as
`legacy_installed` with their `style`/`installedStyle` and restored byte-identically; legacy
overlay restore works for both v0.1 and v0.2 manifests.

### Archive restore (SoM)

`archive::restore_archive` verifies manifest + all backed-up files (`BACKUP_DAMAGED` refuses),
refuses other recipe kinds/games (`RESTORE_REFUSED`), then restores every backed-up archive and
loose file from backup atomically with hash verification; files already equal to the original are
skipped. It removes `_ellinify_backup` and returns `outcome: restored` (no partial mode; it
overwrites modified targets from the verified backup, matching legacy archive semantics). Archive
manifest reads use `backup::validate_manifest` (strict entries/hashes/paths) and reject a
symlinked `_ellinify_backup` directory or manifest (`BACKUP_DAMAGED`); target/loose paths reject
symlinked parents and escapes before writes.

## Archive mode (Shadow of Mordor, all editions, LTAR v3)

Archive mode is an advanced compatibility fallback for SoM only, enabled by the mod recipe:

```json
"compat_archive_mode": {
  "kind": "som-archive",
  "required_payload_files": [
    "globalresources_en.embb",
    "globalresources_en.bndlxml05",
    "font_latin.embb",
    "font_latin.bndlxml05"
  ]
}
```

- `ellinify-api` allows `mode: "archive"` only when `compat_archive_mode` is present;
  otherwise it returns `ARCHIVE_MODE_UNAVAILABLE` (before progress). Core also requires the
  required files in the payload.
- **LTAR v3 (`ltar05.rs`):** 48-byte header (magic `LTAR`, version 3, path table offset/size,
  folder/file counts), path table at `0x30` (NUL-terminated names padded to 4 bytes), 32-byte file
  entries and 16-byte folder entries, 64 KiB chunks with zlib (level 9) or raw storage, padding
  byte `0x58` to 4-byte stream alignment. `patch_archive_file` copies header/path/folder tables
  and untouched compressed streams byte-for-byte, recomputes offsets, writes replaced entries into
  a same-directory temp file, and `verify_patched_archive` re-reads and verifies before the
  atomic rename. Untouched entries keep their raw chunk streams.
- **Styles in archive mode:** style resolves like overlay (`--style` / explicit style otherwise
  installed manifest style otherwise first style). Per-style `compat_archive_mode.required_payload_files`
  lists the required payload files (`full`: `globalresources_en.embb` +
  `globalresources_en.bndlxml05`; `subtitles`: `globalresources_en.subtitles.embb` +
  `globalresources_en.subtitles.bndlxml05`; plus `font_latin.embb` + `font_latin.bndlxml05`).
  Archive entries still target the fixed asset names `globalresources_en.embb`,
  `globalresources_en.bndlxml05`, `font_latin.embb`, `font_latin.bndlxml05`, so switching style
  replaces the string archive entries with the selected style's payload while keeping the same
  backup of the pristine original archives. Manifest `style` and `payloads` record the selected
  style/files.
- **Scan/plan:** finds `*.arch05` up to depth 3, skipping `_ellinify_backup*`,
  `_greek_mod_backup*`, `el_overlay`, and symlinks. Target entries are matched by case-insensitive
  basename against the required payload files (mapped to archive asset names). Existing entries
  already equal to the selected style's payload are skipped. Unreadable archives are skipped with
  warnings. Loose files are fixed paths:
  `game/globalbundles/globalresources_en.{embb,bndlxml05}` and
  `game/interface/bundles/gfx/font_latin.{embb,bndlxml05}`. If the required strings/font embb are
  not found, install fails with `ARCHIVE_MODE_UNAVAILABLE` and a diagnostic (nothing changed).
  Missing `.bndlxml05` files only warn.
- **Style switch:** re-running archive install with a different style repatches only entries whose
  data differs; the backup of originals is preserved, and restore returns the original archives.
- **Preflight:** game dir exists; with no `_ellinify_backup`, a legacy backup manifest →
  `LEGACY_INSTALL_PRESENT` (a valid app archive backup takes precedence and allows repair while
  preserving a legacy folder); existing `_ellinify_backup` must be a real (non-symlink) directory
  with a strict-validated archive backup for this game/mod (overlay/other → `BACKUP_EXISTS`,
  corrupt/malformed/symlinked → `BACKUP_DAMAGED`, interrupted → `INSTALL_INTERRUPTED`); files
  modified since the last archive install (neither original nor installed hash) are refused with
  `INSTALL_FAILED`; symlinked loose/archive paths → `PAYLOAD_UNSAFE_PATH`; writable probe.
- **Backup/install:** copies originals of every archive/loose file to
  `_ellinify_backup/files/<rel>` verified, writes manifest `status: installing`
  (`recipe_kind: "archive"`, `archcfg` omitted), re-reads/verifies it, then patches archives and
  writes loose files atomically with verification. Final manifest records `archives[]`/`loose[]`,
  status `installed`, and is re-read/verified. Reinstall/update preserves pristine backups and
  returns `already_installed` when nothing needs patching. Failure rolls back modified files from
  backup and removes the backup folder (or keeps manifest `installing` for restore if rollback
  cannot complete).
- **Check items:** `manifest`, `status`, `backup`, `payloads` (warn if manifest payload map
  differs from current mod), `archive:<rel>` (whole archive hash + table readability),
  `archive_entry:<rel>::<entry path>` (extracted entry hash), and `loose:<rel>`. Whole-archive
  hashing in check/detect may reuse `hashcache.rs` (path + size + mtime keyed; any change
  re-hashes) — see [`architecture.md`](architecture.md).
- **One mode at a time:** switching between overlay and archive requires restoring the current
  mode first; restore refuses the wrong recipe kind. Switching between `full` and `subtitles`
  inside overlay or archive is done in place without restore (pristine backup preserved).

## Legacy detection and migration

A game folder with only `_greek_mod_backup/manifest.json` shows status `legacy_installed`; overlay
restore works for both games' legacy manifests. Fresh installs (overlay or archive) refuse while
the legacy folder exists and no `_ellinify_backup` exists. When both a valid app backup and a
legacy folder exist, the app backup takes precedence for state/install/restore and the legacy
folder is preserved. A legacy folder without a valid manifest (and no app backup) is reported
`backup_damaged`; symlinked legacy backup dirs/manifests are refused and legacy restore rejects
symlinked game paths before writing or deleting.

## Error codes (install/restore relevant)

All official codes are defined in `crates/ellinify-core/src/error.rs`; Greek messages live in
`ellinify-api::messages_el` and `docs/ux-copy.md`.

| Code | Typical trigger |
|---|---|
| `GAME_UNKNOWN`, `UNSUPPORTED_PLATFORM` | game not in catalog / OS not in game platforms |
| `GAME_DIR_INVALID`, `GAME_DIR_NOT_WRITABLE` | folder invalid or write probe failed (e.g. Windows Program Files without admin) |
| `CONFIG_ARCHCFG_MISSING`, `CONFIG_INVALID_CRLF` | missing/non-file `x64/default.archcfg`, or LF-only lines |
| `OVERLAY_FOREIGN_FILES` | unexpected/modified file in `el_overlay/`, non-dir parent |
| `LEGACY_INSTALL_PRESENT` | `_greek_mod_backup` exists during install |
| `MOD_STYLE_UNKNOWN` | requested style id not present in the mod's `recipe.styles` |
| `BACKUP_EXISTS`, `BACKUP_DAMAGED`, `BACKUP_MISSING` | wrong-mode/foreign backup, corrupt manifest/backup hashes, missing manifest |
| `INSTALL_INTERRUPTED` | manifest `status: installing` from a prior interrupted run |
| `PAYLOAD_DOWNLOAD_FAILED`, `PAYLOAD_HASH_MISMATCH`, `PAYLOAD_EXTRACT_FAILED`, `PAYLOAD_UNSAFE_PATH` | download/cache/zip verification/safety failures; symlinked or escaping game paths |
| `ARCHIVE_MODE_UNAVAILABLE` | archive mode not configured for the style or required SoM assets not found |
| `INSTALL_FAILED`, `RESTORE_REFUSED`, `RESTORE_FAILED` | engine failure (rolled back/partial), unsafe restore, write failure during restore |
| `NOT_INSTALLED` | check against a folder with no installation |
| `CATALOG_FETCH_FAILED`, `CATALOG_INVALID`, `CATALOG_UNSUPPORTED_VERSION` | catalog load/validation |
| `OPEN_PATH_FAILED`, `IO_ERROR`, `INTERNAL_ERROR` | path opening, OS I/O, unexpected internal failure |

## Safety invariants and known limitations

Invariants implemented and tested: backup exists and verifies before any game write; atomic writes;
every payload/overlay/backup/config hash checked; zip extraction rejects traversal, absolute
paths, backslashes/drive prefixes, symlinks/special files, duplicate names, >256 entries, >200 MiB
uncompressed, extra/missing files; damaged backups refuse restore; modified overlay files are
never silently deleted; the pristine original backup is never overwritten by update/repair; writes
stay inside the game/app directories.

Known limitations (honest status):

- Legacy archive-mode restore is **not implemented**; API returns `RESTORE_REFUSED`.
- Archive mode supports only Shadow of Mordor's `*.arch05` layout (all editions) and the four fixed
  target files/loose paths above; Shadow of War has no archive mode.
- Overlay destinations must be inside `el_overlay/`; config handling supports only
  `x64/default.archcfg` with the two strategies above.
- No install cancel in v1; no silent Windows auto-elevation — on `GAME_DIR_NOT_WRITABLE` the
  UI offers user-triggered «Άνοιξε ως διαχειριστής» (UAC relaunch via `restart_as_admin`) or a
  writable folder; in-game confirmation verified manually on real installations (tests use fake
  game trees and synthetic LTAR archives, with the real payload files).
