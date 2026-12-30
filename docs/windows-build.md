# Windows Build — Status & Operator Handoff

Date: 2026-12-30 · Current app version `0.1.4` (**released**) · Windows readiness shipped in
`v0.1.3`.

Decision (2026-12-30): **code signing skipped for now.** The project is new; an unsigned
installer with a clear SmartScreen explanation + contact email is accepted for this early stage.
Signing remains optional future work.

## Windows readiness shipped in v0.1.3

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

- **CI:** [run 52754699617](https://github.com/RemiZlatinis/ellinify/actions/runs/52754699617)
  passed all 8 jobs, including Windows Rust/Tauri checks and `windows-smoke`.
- **Release:** [run 52754741085](https://github.com/RemiZlatinis/ellinify/actions/runs/52754741085)
  built the v0.1.4 NSIS installer, passed the install/launch/uninstall smoke test, and published
  the release. `Ellinify_0.1.4_x64-setup.exe` is 4,141,632 B
  (SHA-256 `8d1c3d25daefeaa84c61aff7df67e3920773458a22be15fbef2405eae50b2649`).
- **Live site:** the download page links the v0.1.4 installer and explains SmartScreen; all release
  downloads returned HTTP 200 in the release check.
- **Local checks:** the v0.1.4 gate passed (Rust 285, UI 343, scripts 76, site 77). The Greek NSIS
  resources were compiled with `makensis`; the smoke script was parsed locally but only executed
  on Windows. See [`../evidence/release-0.1.4.md`](../evidence/release-0.1.4.md) and
  [`../evidence/windows-readiness.md`](../evidence/windows-readiness.md).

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
- [ ] Manual folder picker, install/check/switch style/restore on a copied/fake game folder, open
      folders, upgrade from a previous release, uninstall with/without “Delete application data”.
- [ ] Windows 11 Smart App Control: confirm unsigned-installer warning/blocking matches the FAQ
      wording (optional).

If QA finds a bug, fix it and follow the version/tag/release steps in
[Release](release.md); do not reuse an existing release version.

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
gh run view 52754699617 --json conclusion,jobs
gh run view 52754741085 --json conclusion,jobs
gh release view v0.1.4 --json isDraft,assets,publishedAt
curl -fsSL https://ellinify.remiservices.uk/download/ | grep -E "Ellinify_0.1.4_x64-setup.exe|SmartScreen|remizlatinis@gmail.com"
```
