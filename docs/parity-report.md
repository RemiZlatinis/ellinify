# Legacy parity report (v0.2.0 mods + styles)

Date: 2026-12-30
Harness: `scripts/parity/run_parity.ts` + `scripts/parity/lib.ts` + `scripts/parity/ltar_fixture.py`
Log: [`../evidence/parity/parity.log`](../evidence/parity/parity.log) · Structured results:
[`../evidence/parity/results.json`](../evidence/parity/results.json)

## How it works

The harness builds the Rust CLI (`cargo build -p ellinify-cli --locked`), generates a local
fixture catalog with `scripts/fixtures/make_fixtures.ts` from `catalog/games`, `catalog/mods` and
`catalog/payloads/index.json` (absolute `file://` URLs to the downloaded `catalog/payloads` zips,
schema-validated with `validateBuiltCatalogSchema`), then runs paired fake games through:

- **Current legacy v0.2.0 installers** from the independent mod repositories:
  - SoM: `/home/remi/.t3/projects/shadow-of-mordor-greek-language-pack/tools/install.py`
    (`--payload-dir .../payload`, `--mode overlay|archive`, `--style full|subtitles`)
  - SoW: `/home/remi/.t3/projects/shadow-of-war-greek-language-pack/tools/sow_install.py`
    (`--payload-dir .../payload`, `--style full|subtitles`)
  - Override paths with `ELLINIFY_SOM_MOD_DIR` / `ELLINIFY_SOW_MOD_DIR`. The old legacy monorepo is
    not used.
- **New Rust CLI**:
  `target/debug/ellinify-cli --catalog-file <fixture catalog> --config-dir ... --cache-dir ...
  --log-dir ... install|check|restore --game-id ... --game-dir ... [--mode archive] [--style
  <full|subtitles>] --json`.

Each scenario creates two identical fake game trees and compares full tree snapshots (files,
sizes, sha256, directories), `default.archcfg` bytes, semantic manifest fields (including
`style`; ignoring `tool`/`package_version`/`app_version`/timestamps/`game_dir` and legacy-vs-new
naming like `mode`/`recipe_kind`, `line_added`/`strategy`), check results, and restore
byte-identity. Backup directory names differ by design (`_greek_mod_backup` vs
`_ellinify_backup`) and are normalized; backup file bytes are compared. Scratch data stays in
`target/parity/work` (gitignored). Any mismatch makes the harness exit non-zero.

Reproduce:

``` 
env PATH="$HOME/.cargo/bin:$PATH" cargo build -p ellinify-cli --locked
bun run scripts/parity/run_parity.ts --no-build
bun test scripts/parity/parity.test.ts
bun run test:scripts
```

The fixture catalog must be regenerated when catalog sources change (the full harness does this
itself).

## Results

Run: 2026-12-30 · **PASS — 14/14 scenarios, 186/186 checks, 0 diffs**.

| # | Scenario | Result | Checks | Notes |
|---|---|---|---|---|
| 1 | SoM overlay fresh install (`full`) | PASS | 8/8 | Trees, config, full-style overlay payloads, manifest + style, check parity |
| 2 | SoM overlay fresh install (`subtitles`) | PASS | 8/8 | Subtitles string payload installed; full payload not written |
| 3 | SoW overlay fresh install (`full`) | PASS | 8/8 | Trees, config, 4 overlay payloads, manifest + style, check parity |
| 4 | SoW overlay fresh install (`subtitles`) | PASS | 8/8 | Subtitles string table installed; fonts unchanged |
| 5 | SoM style switch `full → subtitles → full` + restore | PASS | 24/24 | Trees/manifests/checks match at every step; backup original preserved; restore byte-identical |
| 6 | SoW style switch `full → subtitles → full` + restore | PASS | 24/24 | Same checks for SoW; style flag reflected in manifest/state |
| 7 | SoM archive mode (`full`) install + check + restore | PASS | 12/12 | Logical entry parity + non-target raw streams + restore byte-identical; 2 archive byte diffs flagged |
| 8 | SoM archive mode (`subtitles`) install + check + restore | PASS | 12/12 | Subtitles `.embb`/`.bndlxml05` entries patched; logical parity; 2 archive byte diffs flagged |
| 9 | Reinstall / idempotency (SoM + SoW, `full`) | PASS | 14/14 | Second install changes no tree bytes; semantic manifests match |
| 10 | Restore untouched (SoM + SoW) | PASS | 10/10 | Final trees byte-identical to original snapshots |
| 11 | Restore with `..\other_mod` added (SoM + SoW) | PASS | 12/12 | Partial behavior, config, backup, overlay cleanup, semantic manifests match |
| 12 | Preflight failures + legacy-installed status/unknown style | PASS | 24/24 | SoW LF-only + foreign rejected both; SoM legacy gaps documented; unknown style `MOD_STYLE_UNKNOWN`; legacy_installed status + `LEGACY_INSTALL_PRESENT` |
| 13 | Legacy v0.2.0 backup detect + restore via new CLI (SoM + SoW) | PASS | 10/10 | Created with mod repo installer (`subtitles`); status reports `legacy_installed`, style `subtitles`; new CLI restore matches legacy restore and original |
| 14 | Legacy v0.1 manifest compatibility (style omitted, SoM + SoW) | PASS | 12/12 | Synthetic v0.1 manifest (from v0.2 install, `style` removed, version `0.1.0`); detected as `legacy_installed`, default style `full`; restore byte-identical |

Key tree digests from the run:
- SoM overlay original/restored digest: `41f7f670c9394909afea489edf0dbce60b12c8958e9d243d49d3ea6e08f2d9cd`
- SoW overlay original/restored digest: `1fa0a6d09ec0a792cab7f57f3c7c8089a506039b224893325a1d662e9b887e6f`
- SoM archive full original/restored digest: `91fdff87fda9…` (legacy restore = new restore = original)
- SoM archive subtitles: legacy restore = new restore = original (byte-identical)

## Justified / known differences (not product bugs)

1. **Archive compressed bytes differ (SoM archive mode, both styles).** Legacy patches via
   `tools/ltar05.py`; new uses `rust-ltar05` (`flate2`). Extracted target entries are
   byte-identical to the real payloads, non-target entry raw chunk streams are byte-identical to
   the originals, non-target archives are untouched, `default.archcfg` is unchanged, checks pass,
   and both restores return the exact original trees. Two archives differ only in compressed
   bytes:
   - `full`: `hotchunk_Patch.arch05` legacy 1,309,924 B (`d56af1b9b0db…`) vs new 1,313,420 B
     (`229db4a92230…`); `ui_assets.arch05` legacy 2,020,080 B (`4a04d2d7685a…`) vs new 2,017,660 B
     (`bc4977d5d60c…`).
   - `subtitles`: `hotchunk_Patch.arch05` legacy 1,333,048 B (`16c918045fbd…`) vs new 1,335,752 B
     (`20c0ad036a07…`); `ui_assets.arch05` differs the same way as full (font payload unchanged).
   - `global.arch05`, `patch_1.arch05`, `ui_assets_patch.arch05` are byte-identical.
   Consequently manifest `archives[].installed_sha256/size` differ for those two archives, and
   `backend` is `ltar05.py` vs `rust-ltar05`. Harness flags these as notes; logical parity passed.
2. **Legacy SoM preflight checks missing vs PLAN.** Legacy SoM overlay accepts LF-only
   `default.archcfg` and pre-existing `el_overlay/evil.txt` (exit 0, mutates tree). New CLI rejects
   both with `CONFIG_INVALID_CRLF` / `OVERLAY_FOREIGN_FILES` and leaves the tree unchanged per PLAN
   §4.7. SoW legacy rejects both, matching new CLI.
3. **Partial restore exit convention.** Legacy exits 1 on partial restore; new CLI exits 0 and
   returns JSON `outcome: "partial", keptBackup: true`. Resulting config (other mod line preserved,
   marker stripped), overlay cleanup, kept backup and semantic manifest match.
4. **Manifest metadata ignored by comparison:** `tool`/`package_version` vs `app_version`,
   `mode` vs `recipe_kind`, `line_added`/`after_hotchunk`/`font_overlay_rels`/`overlay_files` vs
   `strategy`, timestamps and `game_dir`. Style is compared semantically (`full`/`subtitles`,
   defaulting a missing style to `full` for v0.1 manifests). Backup directory name differs by
   design (`_greek_mod_backup` vs `_ellinify_backup`) and is normalized; backup file bytes are
   compared.
5. **Legacy archive restore** remains unsupported by the new CLI (`RESTORE_REFUSED`); archive
   parity scenario 7/8 uses new app archive restore and legacy archive restore on their own
   installs, and both restore byte-identically.
6. **Legacy v0.1 payload bytes not available.** Scenario 14 uses a synthetic v0.1 manifest (v0.2
   installer tree with `style` removed and `package_version: "0.1.0"`) because the independent mod
   repos contain v0.2.0 payloads only; this verifies legacy manifest parsing and restore defaulting
   to `full`.

## Previously found mismatch — resolved

The earlier v0.1.0 harness found a SoM overlay backup manifest `payloads` mismatch (new core wrote
all 4 payload files, legacy wrote only the 2 required overlay payloads). Fixed in
`crates/ellinify-core/src/install.rs` (record only recipe payload files) with tests; the current
v0.2.0 run has 0 diffs across all 14 scenarios including style switches.

## Test coverage added

`scripts/parity/parity.test.ts` (6 tests, runs in `bun run test:scripts`): fixture catalog generation +
schema validation (including v0.2.0 styles), independent mod repo root resolution, snapshot diff,
manifest semantic normalization/diff (style and v0.1 omitted-style default; extra v0.2 legacy
fields tolerated), cross-installer tree comparison with backup dir normalization. The full harness
stays manual/full (runs Python installers and copies real payloads from the mod repos).

For the broader test matrix and internal CLI examples, see [Testing](testing.md) and [CLI](cli.md).
