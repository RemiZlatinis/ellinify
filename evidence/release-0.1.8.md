# Release v0.1.8 — evidence

Date: 2026-12-30 · Base: v0.1.7 (`f2805f4` / docs `112909d`).

## Bugs fixed
1. **Update failed on archive-mode installs:** pressing «Ενημέρωση όλων» for a game installed in
   **Shadow of Mordor archive mode** failed with `BACKUP_EXISTS` («Βρέθηκε φάκελος
   _ellinify_backup που δεν μπορούμε να αντικαταστήσουμε με ασφάλεια.»): updates sent
   `mode = None`, which defaulted to overlay mode, while the existing backup manifest had
   `recipe_kind = "archive"` (and the archive installer refuses an overlay backup).
   - Fix: `AppService::install_mod_with_style` reads the existing backup manifest (same
     game/mod) and, when no explicit mode is passed, uses the installed mode. Covers library
     «Ενημέρωση όλων», the game-page update CTA, and `ellinify-cli install` updates.
2. **Game page horizontal overflow / clipped right column (broken UI):** in archive-mode update
   state, long unbreakable check labels/hashes (e.g. `Καταχώριση globalbundles\…embb`,
   `sha256 <64 hex>`) widened the right column past the viewport, clipping the «Ενημέρωση» button
   and «Διαχείριση» card and adding a horizontal scrollbar. Reproduced on a virtual screen at
   1120px (`scrollWidth 1160 > 1120`); fixed by `min-width: 0` on side-column/grid children and
   `overflow-wrap: anywhere` on check labels/details, alert text and cards. Verified at 1120,
   1000, 920, 900, 720, 560, 480, 420px (`scrollWidth <= clientWidth`, 0 overflowing elements).
   Added mock scenario `update-archive` and regression checks.
3. **Archive-mode restore slow (~1 min):** restore hashed every large game archive up to four
   times and copied GBs back to the game folder. `archive::restore_archive` now:
   - hashes the backup once (integrity check) and skips hashing the live target when its size
     cannot match the original;
   - restores each verified backup file with a hard link + atomic rename (instant, no GB copy,
     backup link removed when the backup folder is deleted) and falls back to the verified
     streaming copy if hard links are unavailable.
   The restore dialog also shows a calm Greek note in archive mode explaining that large game
   files are being restored.

## Verification
- New integration test `update_without_explicit_mode_preserves_archive_install_mode` in
  `crates/ellinify-api/tests/service_archive_fast.rs`: installs 0.3.0 in archive mode, sets the
  manifest `mod_version` to `0.1.0` (simulating an older install), confirms `update_available`,
  then calls `install_mod(SOM, None, …)` and asserts the update succeeds in archive mode with the
  catalog version (`check.ok`, manifest updated).
- Archive restore optimization covered by `cargo test -p ellinify-core --test archive_mode`
  (restore/full/partial/roundtrip cases).
- UI regression: `update-archive` mock scenario rendered on GamePage/ManageSection; CSS guards in
  `qa_ui_refine.test.tsx`; visual check on virtual screen at 1120px and 480px (0 overflow).
- Full local gate and release verification below.

## Gates (run locally before tagging)
- `bun run check` — PASS: payloads:fetch/verify (0.3.0 zips), cargo fmt/clippy clean,
  Rust 352 tests (incl. new archive-update integration test), typecheck, UI 393 tests
  (incl. `update-archive` scenario, archive restore note, CSS overflow guards), scripts 249,
  web build, catalog validate/build, site typecheck/build, site 115 tests + `verify_site` ok.
- Virtual screen re-check after fix: `update-archive` game page at 1120/920/900/720/480/420px
  has `scrollWidth <= clientWidth` and 0 overflowing elements (previously 1160px at 1120px).

## Release flow (to fill after publish)
- Pending.
