# ADR 0004 — Legacy compatibility, byte-exact restore, parity, and archive mode

- Status: accepted
- Date: 2026-12-29

## Context

Two Python fan packages now live in independent mod repositories: Shadow of Mordor (all editions)
(`RemiZlatinis/shadow-of-mordor-greek-language-pack`: `tools/install.py` with overlay + optional
LTAR v3 archive mode + `--style full|subtitles`) and Shadow of War
(`RemiZlatinis/shadow-of-war-greek-language-pack`: `tools/sow_install.py`, overlay only, same
styles). They define the expected install/restore behavior (v0.2.0 added styles) and have users
with `_greek_mod_backup` installations (v0.1 without style, v0.2 with style). The new Rust app
must not lose user data, must restore game files byte-identically when untouched, and must
preserve other edits (other mods, user changes) rather than overwriting them. The mod repo
checkouts are read-only reference material and Python must not be required at runtime.

## Decision

- **Port overlay semantics to Rust with golden vectors.** `archcfg.rs` reproduces legacy line
  matching (trimmed, case-insensitive `..\el_overlay`/`../el_overlay`) and placement:
  `append_end` for Shadow of Mordor, `insert_after_hotchunk` for Shadow of War (`..\hotchunk.arch06`
  anchor, fallback last non-blank line, else prepend), all byte-preserving with CRLF required.
  `archcfg_vectors.rs` encodes explicit byte vectors from the legacy scripts.
- **New backup layout, same restore guarantees.** Ellinify writes `_ellinify_backup/manifest.json`
  (strict schema v1, `tool: "ellinify"`, `recipe_kind: overlay|archive`, optional `style:
  full|subtitles`, `status: installing|installed`, hashes/sizes for config and files) and backups
  under `_ellinify_backup/files/<rel>`. Backup + manifest are created and verified before any game
  file is modified; writes are atomic; install failures roll back; interrupted installs leave
  `status: installing` so restore can recover. Update/repair/style switch keeps the pristine
  original backup; switching style overwrites the same style destinations and removes only stale
  prior files whose hash still matches.
- **Restore semantics match legacy:** verify backup first (damaged → `BACKUP_DAMAGED`, refuse);
  restore original config bytes when current matches original or installed; otherwise remove only
  the marker line(s), keep other edits, and keep the backup (`partial`); delete created overlay
  files only when their hash still matches (keep modified ones); remove empty dirs; remove backup
  only when fully restored. Config after full restore is byte-identical to the original.
- **Recognize and restore legacy `_greek_mod_backup` installs:** parse legacy manifests
  (tolerant of extra legacy fields; validate known tools/modes/paths/hashes; v0.2 `style` parsed,
  v0.1 missing `style` defaults to `full`), show `legacy_installed` with
  `installedStyle`, refuse fresh installs while present, and restore legacy **overlay** installs
  using legacy fields. Legacy archive-mode backups are detected but restore is refused
  (`RESTORE_REFUSED`); the original legacy tool must be used for those.
- **Shadow of Mordor archive mode as an optional compatibility fallback:** port LTAR v3
  (`ltar05.rs`: 48-byte header, path/folder/file tables, 64 KiB zlib/raw chunks, 0x58 padding,
  streaming patch with untouched entries copied byte-for-byte) and `archive.rs` scan/patch/check/
  restore with manifest `recipe_kind: "archive"`, `style`, `archives[]`/`loose[]` records, fixed
  target names (`globalresources_en.embb`, `globalresources_en.bndlxml05`, `font_latin.embb`,
  `font_latin.bndlxml05`) and fixed loose `game/...` paths; per-style payload selection maps
  subtitles payload files onto the same target names. One mode at a time; switching requires
  restore first. Switching `full`↔`subtitles` within a mode works in place. Overlay remains the
  default for both games.
- **Documented intentional deviations from legacy scripts:** backup dir/schema
  (`_ellinify_backup` instead of `_greek_mod_backup`), rollback-on-failure behavior (instead of
  leaving `installing`), refusal of foreign file modifications during archive reinstall (legacy
  moved backups aside), payload structure checks limited to catalog hash/size (legacy also parsed
  BNDL/EMBB internals), no disk free-space precheck, backend tag `rust-ltar05`.
- **Prove parity empirically:** `scripts/parity/run_parity.ts` runs the current v0.2.0 legacy
  Python installers from the independent mod repos and the Rust CLI on identical fresh fake games
  (fetched real payloads; synthetic LTAR archives) and compares installed trees/hashes,
  archcfg bytes, style payloads/manifests (`style` included)/checks, style switches, restores
  (untouched, partial), reinstall idempotence, preflight refusals, legacy v0.2 detection/restore,
  and legacy v0.1 manifest compatibility (14 scenarios, 186 checks, 0 diffs). Results go to
  `evidence/parity/`. Synthetic LTAR fixtures and legacy-format archives are also tested directly
  in Rust (`archive_ltar05.rs`, `archive_mode.rs`).

## Consequences

- Users with legacy overlay installs can detect and restore them from Ellinify; legacy
  archive-install users cannot restore via Ellinify yet (documented limitation, clear error).
- Two backup folder formats are understood; Ellinify never converts a legacy backup silently.
- Archive mode modifies `.arch05` archives in place (after verified backups and with verified
  temp+rename); a parser bug could corrupt an archive, mitigated by backups, re-read verification,
  synthetic tests, and parity — but not verified against a real game installation in this
  environment.
- Parity harness requires the read-only independent mod repo checkouts (or
  `ELLINIFY_SOM_MOD_DIR`/`ELLINIFY_SOW_MOD_DIR`) and Python 3, so it is a developer/local tool,
  not a CI job; golden vectors and Rust/TS tests keep the core parity properties guarded without
  it.
- New install layouts or archive formats cannot reuse the current recipes; they require explicit
  engine modules and contract additions rather than bending legacy compatibility fields.
- The parity harness and intentional-deviation list are the reference to consult when a legacy
  behavior question comes up; update both when changing engine semantics.
