# Windows readiness — evidence (2026-12-30)

Shipped in `v0.1.3` (commits `0c28355`, `9f21c62`, `1cebacf`; release
[`v0.1.3`](https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.3)). Release evidence:
[`release-0.1.3.md`](release-0.1.3.md). Handoff checklist:
[`../docs/windows-build.md`](../docs/windows-build.md).

## GitHub CI / release / live evidence

- CI main `9f21c62` run [52735876394](https://github.com/RemiZlatinis/ellinify/actions/runs/52735876394):
  **all 8 jobs passed**, including first real `windows-smoke` (job 163216778303):
  installer built, silent install, window `Ellinify`, app dirs created, silent uninstall passed.
- Release v0.1.3 run [52736943723](https://github.com/RemiZlatinis/ellinify/actions/runs/52736943723):
  all jobs passed; Windows smoke job 163220305912 passed before upload; draft published
  `2026-12-30T11:14:30Z` as Latest.
- Published `Ellinify_0.1.3_x64-setup.exe` = 4,130,747 B, sha256
  `8f9b277733f7a42f8d9ad2e651f22b408756d22bd8894e66b96f355fc0abba4d`; `SHA256SUMS.txt` verified.
- Live `https://ellinify.remiservices.uk/` deployed after main push (try 2): links both v0.1.3
  assets, contains `mailto:remizlatinis@gmail.com` + `SmartScreen`, zero «σύντομα».
- Earlier CI run 52734446637 failed two things fixed in `9f21c62`: CLI QA temp-dir collision
  (`qa_cli.rs` now uses an atomic counter) and smoke script checking uninstall registry before
  NSIS finished cleanup (now waits).

## Local evidence (pre-release)

## Local gates (all pass)

`TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check` → exit 0:

- Rust: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace --locked` → 39 result groups, **280 passed, 0 failed** (new
  `display_path_strips_windows_verbatim_prefixes` test included).
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` and
  `cargo check --manifest-path src-tauri/Cargo.toml` → pass on Linux (Windows-only
  `restart_as_admin` branch is not compiled on Linux; covered by Windows CI `tauri` check).
- App: `bun run typecheck` pass; `bun run test:ui` → 19 files, **343 passed** (includes
  restart-as-admin Windows/Linux tests and API `restart_as_admin` mapping).
- Scripts: `bun run test:scripts` → 8 files, **69 passed**, 711 expects (includes
  `validate_nsis_language.test.ts` and `windows-smoke` workflow checks).
- Website: `bun run site:build`, `bun run site:typecheck`, `bun run site:test` → **73 passed** +
  `verify_site ok: 6 pages, 80 internal links, 59 local resources, 9 assets, 2 games / 2 mods,
  2 payloads verified (sha256 + size)`.

Built `website/dist/index.html` checks:

- contains `https://github.com/RemiZlatinis/ellinify/releases/latest/download/Ellinify_0.1.2_x64-setup.exe`
  (3 occurrences: hero, CTA, footer);
- contains `Λήψη για Windows`; `grep -c σύντομα` → `0`.

## Greek NSIS language file

Compiled `src-tauri/windows/nsis-greek.nsh` with local `makensis` (NSIS 3.10 extracted from
Ubuntu `nsis` + `nsis-common` debs) in a minimal MUI2 script using `!insertmacro MUI_LANGUAGE
"Greek"` and `!define PRODUCTNAME/VERSION`:

```
Output: "/home/remi/.cache/ellinify-win/test-greek.exe"
Install: 2 pages ... 1 section ... 1 language table (250 bytes).
Uninstall: 2 pages ... 1 language table (246 bytes).
```

No Greek language errors/warnings (only the test script's expected "WriteUninstaller never used"
warning). `nsis-hooks.nsh` also compiled in a minimal script with `$DeleteAppDataCheckboxState` /
`$UpdateMode` declared; the full Tauri NSIS template is compiled in Windows CI/release.

## PowerShell smoke script

`scripts/ci/windows-smoke.ps1` parsed with PowerShell 7.7.1:

```
PowerShell syntax OK (662 tokens)
```

Executed on `windows-latest` via `ci.yml` job `windows-smoke` and `release.yml`
`build-windows`; both passed for `v0.1.3` (see GitHub section above).

## Signing decision

- Code signing is **skipped by decision** for this early-stage project (2026-12-30). Site/README/
  FAQ explain the SmartScreen warning (More info → Run anyway), warn that Windows 11 Smart App
  Control blocks unsigned apps, and list `remizlatinis@gmail.com`. Built site has
  `mailto:remizlatinis@gmail.com` and SmartScreen copy; site tests 73 pass / 1156 expects.
  Signing remains optional future work (`-RequireSigned` support already in smoke script).
