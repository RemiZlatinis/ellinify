# Windows Build — Status & Operator Handoff

Date: 2026-12-30 · App version `0.1.2` (released) · Windows readiness changes are **unreleased**
in the working tree.

Decision (2026-12-30): **skip code signing for now.** The project is one day old; an unsigned
installer with a clear SmartScreen explanation + contact email is accepted for this early stage.
Signing is optional future work (see the end of this file).

## Done in this pass

| Area | Change | Where |
|---|---|---|
| Website download | Home/CTA/footer offer Windows + Linux; `WINDOWS_DOWNLOAD_URL` points at `Ellinify_0.1.2_x64-setup.exe`; no “σύντομα”; early-stage warning explains the SmartScreen prompt and lists `remizlatinis@gmail.com`; safety FAQ has a SmartScreen entry; JSON-LD `downloadUrl` uses the Windows asset. | `website/src/config.ts`, `website/src/components/sections/DownloadButtons.astro`, `website/src/content/safety.ts`, `website/src/pages/index.astro`, `website/tests/*` |
| Windows installer | Greek NSIS (`languages: ["Greek"]` + `src-tauri/windows/nsis-greek.nsh`); `icons/icon.ico` for installer/uninstaller; per-user `currentUser`; uninstall hook makes “Delete the application data” remove `%APPDATA%\Ellinify` + `%LOCALAPPDATA%\Ellinify\{cache,logs}` (only when checked and not updating). | `src-tauri/tauri.conf.json`, `src-tauri/windows/{nsis-greek,nsis-hooks}.nsh` |
| Restart as administrator | `restart_as_admin` command (Windows: PowerShell `Start-Process -Verb RunAs`, exits old instance; elsewhere `UNSUPPORTED_PLATFORM`). Install error dialog shows «Άνοιξε ως διαχειριστής» on Windows when `GAME_DIR_NOT_WRITABLE`. | `src-tauri/src/{commands,lib}.rs`, `src/lib/*`, `src/state/*`, `src/features/game/*`, `src/i18n/el.ts` |
| Windows paths | `display_path` strips `\\?\`/`\\?\UNC\` for UI, API, manifests; auto-detected Steam paths no longer leak verbatim prefixes. | `crates/ellinify-core/src/{fsutil,archive}.rs`, `crates/ellinify-api/src/service.rs` |
| Real Windows smoke test | `scripts/ci/windows-smoke.ps1`: silent install (`/S`), checks app exe/uninstaller/registry, launches app, checks process + `%APPDATA%\Ellinify` and `%LOCALAPPDATA%\Ellinify\{cache,logs}`, silent uninstall, checks removal. Optional `-RequireSigned` exists for future signing. Wired into CI `windows-smoke` and release `build-windows` before upload. | `scripts/ci/windows-smoke.ps1`, `.github/workflows/{ci,release}.yml` |
| Docs/copy | Updated README, STATUS, VERIFICATION, Windows/release/CI/Tauri/security/install-engine/contracts/UX-copy/website-deploy/architecture docs. | `docs/*`, `README.md`, `STATUS.md`, `VERIFICATION.md` |
| Tests | New tests for path normalization, restart-admin UI/API, Greek NSIS config/strings/placeholders, uninstall hook, workflow smoke wiring. | `scripts/ci/*.test.ts`, `src/features/game/GamePage.test.tsx`, `src/lib/api.test.ts`, `crates/ellinify-core/src/fsutil.rs` |

### Local verification (2026-12-30)

- `TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check` → exit 0:
  Rust 39 result groups / **280 passed** (fmt + clippy clean); UI **343 passed**; scripts
  **69 passed** (711 expects); site **73 passed** + `verify_site ok` (6 pages, 80 links, 59
  resources, 9 assets, 2 games/2 mods, 2 payloads verified).
- `cargo check --manifest-path src-tauri/Cargo.toml` + `cargo fmt --manifest-path
  src-tauri/Cargo.toml -- --check` → pass on Linux (Windows-only branch checked by Windows CI).
- Greek NSIS strings + uninstall hook compiled with local `makensis` (NSIS 3.10 from Ubuntu
  debs) in minimal MUI2 scripts; full template compiles on Windows CI/release.
- `scripts/ci/windows-smoke.ps1` parsed with PowerShell 7.7.1 → syntax OK (662 tokens).
- Not runnable here: `windows-smoke.ps1` execution, Windows `cargo check` of `restart_as_admin`,
  Vercel deploy. First real run happens on the next push.

## What you (operator) need to do

1. **Commit and push** (current changes are uncommitted on top of `b60c5b2`). Watch CI:
   `windows-smoke` on `windows-latest` builds the real Greek installer and runs the smoke script
   for the first time; `rust`/`tauri` compile the Windows-only code. Fix anything it catches.
2. **Deploy the website** (Vercel) and verify the live page shows «Λήψη για Windows», the
   SmartScreen warning/email note, and no «σύντομα»:
   ```bash
   curl -sL https://ellinify.remiservices.uk/ | grep -E "Λήψη για Windows|SmartScreen|remizlatinis@gmail.com|σύντομα"
   ```
3. **Manual Windows 10/11 QA** on a real PC/VM (only you can do this; use a fake/copied game
   folder, not a real game install):
   - [ ] Download from the live site; SmartScreen warning appears and the site/FAQ explains it
         (More info → Run anyway); installer UI is Greek with the Ellinify icon.
   - [ ] Per-user install under `%LOCALAPPDATA%\Ellinify`; Start Menu shortcut; app launches
         without a console window; `%APPDATA%\Ellinify` + `%LOCALAPPDATA%\Ellinify\logs` created.
   - [ ] Steam detection (default + secondary library) shows normal `C:\...`/`D:\...` paths,
         never `\\?\...`.
   - [ ] `Program Files` game folder → `GAME_DIR_NOT_WRITABLE` → «Άνοιξε ως διαχειριστής» →
         UAC → app reopens elevated → install works; «Άλλαξε φάκελο» still works.
   - [ ] Manual folder picker, install/check/switch style/restore, open folders, upgrade over
         v0.1.2, uninstall with/without “Delete application data”.
4. **Cut the next release** so users get these app fixes (v0.1.2 only has the older build):
   bump version (e.g. `0.1.3`) per `docs/release.md` (`package.json`, `website/package.json`,
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `crates/*/Cargo.toml`, lockfiles,
   `website/src/config.ts` both download URLs, `website/src/pages/index.astro`
   `softwareVersion`, version tests); run `bun run check` + `bun test scripts/ci`; commit, tag,
   push; verify the draft release + `SHA256SUMS.txt`, publish manually; redeploy/verify site.
5. **Optional future signing:** if the project later wants to remove SmartScreen/Smart App
   Control warnings, choose SignPath Foundation (free OSS), Azure Artifact Signing, or an OV
   cert; add Tauri `bundle.windows.signCommand` + provider secrets in the `build-windows` job
   and switch the smoke step to `-RequireSigned`. Not needed for the next release.

## Definition of done (current early-stage policy)

- [x] Website links the live Windows `.exe`, explains the unsigned/SmartScreen warning, and
      gives contact email; FAQ entry added.
- [x] Greek branded NSIS installer + uninstall-data hook + tests.
- [x] Restart-as-admin flow + tests; `\\?\` path fix + test.
- [x] `windows-smoke` wired into CI/release (first GitHub run pending push).
- [ ] `windows-smoke` passes on GitHub `windows-latest`.
- [ ] Website redeployed and live links/warning verified.
- [ ] Manual Windows 10/11 QA pass completed.
- [ ] Next release tagged, draft verified, published, website URLs updated for it.
- [ ] *(Optional future)* Authenticode signing + `-RequireSigned`.

## Evidence commands

```bash
TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check
bun test scripts/ci
curl -sL https://ellinify.remiservices.uk/ | grep -E "Λήψη για Windows|SmartScreen|remizlatinis@gmail.com|σύντομα"
gh run list --workflow CI --limit 3   # expect windows-smoke success after push
```
