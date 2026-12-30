# Windows Build — Status & Operator Handoff

Date: 2026-12-30 · App version `0.1.3` (**released** as `v0.1.3`) · Windows readiness shipped.

Decision (2026-12-30): **code signing skipped for now.** The project is new; an unsigned
installer with a clear SmartScreen explanation + contact email is accepted for this early stage.
Signing remains optional future work.

## What shipped in v0.1.3

- **Website:** Windows + Linux download buttons (`Ellinify_0.1.3_x64-setup.exe` /
  `Ellinify_0.1.3_amd64.AppImage`), early-stage SmartScreen warning + `remizlatinis@gmail.com`,
  safety FAQ entry, JSON-LD `downloadUrl`; live site verified after Vercel deploy.
- **Installer:** Greek NSIS (`languages: ["Greek"]` + `src-tauri/windows/nsis-greek.nsh`),
  Ellinify icon for installer/uninstaller, per-user `currentUser`, uninstall hook
  (`nsis-hooks.nsh`) that makes “Delete the application data” remove `%APPDATA%\Ellinify` and
  `%LOCALAPPDATA%\Ellinify\{cache,logs}` when selected (and not during update).
- **Elevation:** `restart_as_admin` command + Windows «Άνοιξε ως διαχειριστής» button on
  `GAME_DIR_NOT_WRITABLE` (PowerShell `Start-Process -Verb RunAs`, exits old instance).
- **Paths:** `display_path` strips `\\?\`/`\\?\UNC\` from UI, API, `installedPath`, archive
  manifest `game_dir`.
- **Smoke test:** `scripts/ci/windows-smoke.ps1` (silent install → launch → app dirs → silent
  uninstall; optional `-RequireSigned` for future signing) wired into CI `windows-smoke` and
  release `build-windows` before upload.
- **Startup refresh:** cached state shows immediately, catalog/detection refresh runs in the
  background (from working tree).
- **CI fixes:** unique CLI QA temp dirs; smoke script waits for uninstall registry cleanup.

## Verified

- **CI run [52735876394](https://github.com/RemiZlatinis/ellinify/actions/runs/52735876394)
  (main `9f21c62`) — all 8 jobs passed**, including the first real Windows run:
  - `windows-smoke` job 163216778303: NSIS installer built, silent install, window `Ellinify`
    opened, `%APPDATA%\Ellinify` + `%LOCALAPPDATA%\Ellinify\{cache,logs}` created, silent uninstall
    passed.
  - `Rust (windows-latest)` and `Tauri check (windows-latest)` passed (Windows compile of
    `restart_as_admin` etc.).
- **Release run [52736943723](https://github.com/RemiZlatinis/ellinify/actions/runs/52736943723)
  — all jobs passed** (Linux bundles, Windows installer + smoke test, draft release). `v0.1.3`
  published as Latest `2026-12-30T11:14:30Z`; `SHA256SUMS.txt` verified; `Ellinify_0.1.3_x64-setup.exe`
  = 4,130,747 B, sha256 `8f9b277733f7a42f8d9ad2e651f22b408756d22bd8894e66b96f355fc0abba4d`.
- **Live site:** `https://ellinify.remiservices.uk/` now links both v0.1.3 assets; contains
  `mailto:remizlatinis@gmail.com` and `SmartScreen`; no «σύντομα».
- **Local gate:** `bun run check` passed on 0.1.3 (Rust 39 groups/280, UI 343, scripts 69, site
  73 + `verify_site ok`); Greek NSIS strings + hooks compiled with local `makensis`; smoke script
  parsed with PowerShell 7.7.1. Details: `evidence/release-0.1.3.md`,
  `evidence/windows-readiness.md`.

## Only remaining step: manual Windows 10/11 QA (operator)

Automated CI covered silent install/launch/uninstall on `windows-latest`; a human should still
verify on a real Windows 10/11 PC/VM (use a fake/copied game folder, not a real game install):

- [ ] Download from the live site; SmartScreen shows the warning and the site/FAQ explains it
      (More info → Run anyway); installer UI is Greek with the Ellinify icon.
- [ ] Per-user install under `%LOCALAPPDATA%\Ellinify`; Start Menu shortcut; app opens without a
      console window.
- [ ] Steam detection (default + secondary library) shows normal `C:\...`/`D:\...` paths, never
      `\\?\...`.
- [ ] Game folder under `Program Files` → `GAME_DIR_NOT_WRITABLE` → «Άνοιξε ως διαχειριστής» →
      UAC → app reopens elevated → install succeeds; «Άλλαξε φάκελο» works for a writable folder.
- [ ] Manual folder picker, install/check/switch style/restore on copied/fake game folder, open
      folders, upgrade over v0.1.2, uninstall with/without “Delete application data”.
- [ ] Windows 11 Smart App Control: confirm unsigned-installer warning/blocking matches the FAQ
      wording (optional).

If QA finds a bug: fix, bump to `0.1.4` per `docs/release.md`, tag/push, verify draft, publish.

## Optional future work

- **Code signing:** SignPath Foundation (free OSS), Azure Artifact Signing, or OV cert; add
  Tauri `bundle.windows.signCommand` + provider secrets in `build-windows`, then use
  `scripts/ci/windows-smoke.ps1 -RequireSigned`.
- **Installer art:** optional 150×57 header BMP / 164×314 sidebar BMP via NSIS config (icons and
  Greek UI are already branded).
- **WebView2:** default `downloadBootstrapper` works (Win10 1803+/Win11 ship WebView2);
  `embedBootstrapper` adds ~1.8 MB if ever needed. Static VC runtime already linked.
- **ARM64:** x64 is fine (Windows 11 ARM emulates x64); native `aarch64-pc-windows-msvc` optional.
- **Reproducibility:** pin Rust/NSIS versions if reproducible Windows builds are needed.

## Evidence commands

```bash
gh run view 52735876394 --json conclusion,jobs   # CI incl. windows-smoke success
gh run view 52736943723 --json conclusion,jobs   # v0.1.3 release success
gh release view v0.1.3 --json isDraft,assets,publishedAt
curl -sL https://ellinify.remiservices.uk/ | grep -E "Ellinify_0.1.3_(x64-setup.exe|amd64.AppImage)|SmartScreen|remizlatinis@gmail.com|σύντομα"
```
