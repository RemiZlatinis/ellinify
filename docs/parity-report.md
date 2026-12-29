# Legacy parity report (A14)

Date: 2026-12-29
Harness: `scripts/parity/run_parity.ts` + `scripts/parity/lib.ts` + `scripts/parity/ltar_fixture.py`
Log: `evidence/parity/parity.log` · Structured results: `evidence/parity/results.json`

## How it works

The harness builds the Rust CLI (`cargo build -p ellinify-cli --locked`), generates a local
fixture catalog with `scripts/fixtures/make_fixtures.ts` from the committed `catalog/games`,
`catalog/mods` and `catalog/payloads/index.json` (absolute `file://` URLs to the committed zips,
schema-validated with `validateBuiltCatalogSchema`), then runs paired fake games through:

- legacy: `python3 <legacy>/dist/.../tools/{install.py,sow_install.py} --game-dir ... --payload-dir ...`
  using the real legacy payload directories (`--mode archive` for SoM archive mode);
- new: `target/debug/ellinify-cli --catalog-file <fixture catalog> --config-dir ... --cache-dir ...
  --log-dir ... install|check|restore --game-id ... --game-dir ... [--mode archive] --json`.

Each scenario creates two identical fake game trees, compares full tree snapshots (files, sizes,
sha256, directories), `default.archcfg` bytes, semantic manifest fields (ignoring
`tool`/`package_version`/`app_version`/timestamps/`game_dir` and legacy-vs-new naming like
`mode`/`recipe_kind`, `line_added`/`strategy`), check results, and restore byte-identity.
Scratch data stays in `target/parity/work` (gitignored). Any mismatch makes the harness exit non-zero.

Reproduce:

```
PATH="$HOME/.cargo/bin:$PATH" cargo build -p ellinify-cli --locked
bun run scripts/parity/run_parity.ts --no-build
bun test scripts/parity/parity.test.ts
bun test scripts
```

`ELLINIFY_LEGACY_DIR` overrides the legacy repo location (default read-only path in `AGENTS.md`).

## Results

| # | Scenario | Result | Checks | Notes |
|---|---|---|---|---|
| 1 | SoM overlay fresh install | PASS | 7/7 | Trees, config, 2 overlay payloads, manifest (incl. 2-entry `payloads`), check parity all equal |
| 2 | SoW overlay fresh install | PASS | 7/7 | Trees, config, 4 overlay payloads, manifest, check parity all equal |
| 3 | SoM archive mode install + check + restore | PASS | 12/12 | Logical entry parity + non-target raw streams + restore byte-identical; 2 archive byte diffs flagged |
| 4 | Reinstall/idempotent (SoM + SoW) | PASS | 14/14 | Second install changes no bytes for either; semantic manifests match |
| 5 | Restore untouched (SoM + SoW) | PASS | 10/10 | Final trees byte-identical to original snapshots (digests match) |
| 6 | Restore with `..\other_mod` added (SoM + SoW) | PASS | 12/12 | Partial behavior, config, backup, overlay cleanup, semantic manifests all match |
| 7 | Preflight failures + legacy-installed status/refusal | PASS | 22/22 | SoW LF-only + foreign rejected both; SoM legacy gaps documented; status=`legacy_installed`, fresh install=`LEGACY_INSTALL_PRESENT` both games |
| 8 | Legacy overlay restore via new CLI vs legacy restore | PASS | 8/8 | SoM and SoW final trees byte-identical to originals and to each other |

Overall: **PASS (8/8 scenarios, 92/92 checks, 0 diffs)**.

Key tree digests from the run:
- SoM overlay original/restored digest: `41f7f670c9394909afea489edf0dbce60b12c8958e9d243d49d3ea6e08f2d9cd`
- SoW overlay original/restored digest: `1fa0a6d09ec0a792cab7f57f3c7c8089a506039b224893325a1d662e9b887e6f`
- SoM archive original/restored digest: `91fdff87fda9...` (legacy restore = new restore = original)

## Previously found mismatch — resolved

The first harness run found a SoM overlay backup manifest `payloads` mismatch (new core wrote all
4 payload files, legacy writes only the 2 required overlay payloads). The coordinator fixed
`crates/ellinify-core/src/install.rs` so overlay manifests now record only recipe payload files
(2 for SoM, 4 for SoW), and updated `crates/ellinify-core/tests/install_overlay.rs`. Rebuilt CLI
and reran the full harness: all 8 scenarios pass with 0 diffs, including semantic manifest
`payloads` equality for SoM and SoW across install, reinstall and partial-restore scenarios.

## Justified / known differences (not product bugs)

1. **Archive compressed bytes differ (SoM archive mode).** Legacy patches via `tools/ltar05.py`;
   new uses `rust-ltar05` (`flate2`). Extracted target entries are byte-identical to the real
   payloads, non-target entry raw chunk streams are byte-identical to the originals, non-target
   archives are untouched, `default.archcfg` is unchanged, checks pass, and both restores return
   the exact original trees. Two archives differ only in compressed bytes:
   - `hotchunk_Patch.arch05`: legacy 1,309,508 B (`7b44c34c63a2…`) vs new 1,313,024 B
     (`4baf4d19416b…`); `globalresources_en.embb` entry compressed size 1,230,812 vs 1,234,328.
   - `ui_assets.arch05`: legacy 2,020,080 B (`4a04d2d7685a…`) vs new 2,017,660 B
     (`bc4977d5d60c…`); `font_latin.embb` entry compressed size 1,889,332 vs new 1,886,912.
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
   `strategy`, timestamps and `game_dir`. Backup directory name differs by design
   (`_greek_mod_backup` vs `_ellinify_backup`) and is normalized; backup file bytes are compared.
5. **Legacy archive restore** is not in the requested scenario list (A13 notes legacy archive
   manifests are refused by new legacy restore); parity scenario 3 uses new app archive restore and
   legacy archive restore on their own installs, and both restore byte-identically.

## Test coverage added

`scripts/parity/parity.test.ts` (4 tests, runs in `bun test scripts`): fixture catalog generation +
schema validation, snapshot diff, manifest semantic normalization/diff, cross-installer tree
comparison with backup dir normalization. Full legacy parity run stays manual/full-harness because
it executes Python legacy installers and copies real payloads.
