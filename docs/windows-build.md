# Windows Build — Research & Gap Analysis

Date: 2026-12-30 · Research only (no app/build changes applied in this pass).

Question: **what is needed for the project to have a proper working build for Windows users?**

## Verdict

The Windows build pipeline itself works. GitHub Actions compiles the Rust crates on Windows, checks
the Tauri shell, and produces an NSIS x64 installer that is published with the release.

It is **not yet a proper end-user Windows release** because of four user-facing gaps:

1. The website still hides the Windows download (“Windows — σύντομα”).
2. The installer/app binaries are unsigned (SmartScreen warning; blocked by Windows 11 Smart App Control).
3. No test ever installs or launches the app on Windows.
4. The default Steam library (`C:\Program Files (x86)\Steam`) is not writable by a normal user, and the
   app has no elevation flow — only a hint to run it as administrator.

Smaller gaps: auto-detected Steam paths leak Windows `\\?\` prefixes into the UI/manifest, and the
installer is English with the generic NSIS icon instead of Greek with Ellinify branding.

## Verified current state (2026-12-30)

| Fact | Evidence |
|---|---|
| Release workflow builds and publishes the Windows installer | Run [52721881429](https://github.com/RemiZlatinis/ellinify/actions/runs/52721881429) `success`; Windows job built `Ellinify_0.1.2_x64-setup.exe` (3.87 MiB); `v0.1.2` published `2026-12-30T09:38:48Z`. |
| Live asset | `Ellinify_0.1.2_x64-setup.exe`, 4,060,447 B, `sha256:38e9a95c97ced392638f24ede31d307949acddfa8066abea094eb43e178a5110`; latest-download URL responds. `SHA256SUMS.txt` is uploaded with all assets. |
| Windows tests pass | CI run [52721875676](https://github.com/RemiZlatinis/ellinify/actions/runs/52721875676) `success`: `Rust (windows-latest)` = 39 test-result groups, 265 passed, 0 failed; `Tauri check (windows-latest)` = `cargo check` passed. |
| Installer/binary shape (inspected on v0.1.1 exe) | 4,059,020 B, NSIS 3 Unicode installer (`PE32` GUI stub); extracts `ellinify-app.exe` = `PE32+ x86-64` GUI. Same build steps as v0.1.2. |
| Unsigned | `tauri.conf.json` has no `certificateThumbprint`/`signCommand`; `release.yml` has no signing step/secrets. v0.1.1 installer and app exe both had PE Security Directory size `0`. |
| Config | `src-tauri/tauri.conf.json`: NSIS `installMode: "currentUser"` only; no `languages`, no `installerIcon`, no Windows signing, default `webviewInstallMode` (`downloadBootstrapper`). |
| Runtime deps | Tauri default static VC runtime (`build.windows.staticVCRuntime` defaults `true`; build log compiles `static_vcruntime v3.0.0`), so no separate VC++ redistributable. Need WebView2; Windows 10 (1803+) / 11 normally ship it. |
| Website hides Windows | `website/src/config.ts:13-14` sets `WINDOWS_DOWNLOAD_URL = RELEASES_URL`; `DownloadButtons.astro` renders a disabled “Windows — σύντομα” span; `website/tests/content.test.ts:105-107` asserts the Windows URL is absent. Live `https://ellinify.remiservices.uk/` still contains “Windows — σύντομα”. |
| No Windows runtime test | `ci.yml` runs Rust unit/integration tests + `cargo check` for Tauri on Windows; `release.yml` builds the NSIS installer but does not install, launch, or uninstall it. |

## What is needed

### P0 — expose the Windows download (quick, no new infrastructure)

`v0.1.2` is published, so only the website still blocks Windows users:

- `website/src/config.ts`: point `WINDOWS_DOWNLOAD_URL` at
  `${RELEASES_URL}/download/Ellinify_0.1.2_x64-setup.exe` (same pattern as Linux).
- `DownloadButtons.astro`: render a real download button/link for Windows (primary or secondary) and
  remove “Windows — σύντομα” copy/notes.
- `website/src/config.ts` (`SITE_COPY.footer.downloadWindows`) and the content tests
  (`website/tests/foundation.test.ts`, `website/tests/content.test.ts`) that currently assert the
  link is absent.
- `docs/release.md`: add `WINDOWS_DOWNLOAD_URL` to the version-bump checklist (currently only
  `LINUX_DOWNLOAD_URL` is listed there).
- After deploy: verify the live page links to the `.exe` and tests pass.

### P0 — Authenticode code signing (needs an operator decision / external account)

Why it matters: unsigned downloads trigger SmartScreen, and Windows 11 with Smart App Control on
**blocks unknown unsigned apps entirely** (the user cannot allow a single app). Signing also protects
the update trust chain and publisher identity. Note: since 2024 EV certificates no longer bypass
SmartScreen; reputation builds over time with a consistent signing identity.

Options (prices/eligibility checked 2026-12-30; verify before buying):

| Option | Cost | Fit / caveats |
|---|---|---|
| **SignPath Foundation** | Free for qualifying OSS | OV-level cert issued to SignPath Foundation (publisher shown is SignPath Foundation); requires OSI license, already-released project, maintained, code-signing policy page, team roles/2FA, manual approval per release. Good first application for an MIT open-source project; expect manual release approval. Ensure both the inner app exe and NSIS installer are signed, not only the installer. |
| **Azure Artifact Signing** (formerly Trusted Signing) | ~$9.99/month | Cloud HSM, integrates with Tauri via `artifact-signing-cli`; Microsoft lists eligibility as organizations in US/Canada/EU/UK and individuals in US/Canada only. Confirm eligibility; still builds SmartScreen reputation over time. |
| **OV code-signing certificate** | ~$150–300/year | Worldwide availability; since June 2023 private keys must be on HSM/hardware token or cloud HSM. Best used with a cloud-signing `signCommand` in CI. |
| EV certificate | $400+/year | No longer gives instant SmartScreen bypass; not worth the premium for this alone. |

Tauri wiring:

- Add `bundle.windows.signCommand` in `src-tauri/tauri.conf.json` (custom signer such as
  `artifact-signing-cli ... %1`, SignPath/CA tool, or `relic` with Azure Key Vault). Tauri's
  `signCommand` signs the app binary before bundling, the NSIS installer, and the uninstaller.
  For pre-2023 OV `.pfx` certificates, Tauri can alternatively use `certificateThumbprint` +
  `digestAlgorithm: "sha256"` + `timestampUrl`, but modern HSM-bound certificates need a custom
  signer.
- Add the signing step/tool + repository secrets (`AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`,
  `AZURE_TENANT_ID`, or SignPath/CA credentials) to the `build-windows` job in
  `.github/workflows/release.yml`; never commit keys.
- Verify in CI before upload: `Get-AuthenticodeSignature` on `ellinify-app.exe` and on
  `Ellinify_*_x64-setup.exe` must report `Status: Valid` with the expected signer; run
  `signtool verify /pa /v` or equivalent.
- Update release notes/website copy to drop the unsigned warning once signed.
- Optional: submit the signed installer to Microsoft for SmartScreen reputation review; keep the
  same signing identity across releases.

### P0 — real Windows install/launch smoke test + manual checklist

Current Windows CI proves compilation and engine tests, not that the installed app starts. Add a
Windows job (can reuse the release build artifact):

1. Silent install: run `Ellinify_<ver>_x64-setup.exe /S`; assert files exist under
   `%LOCALAPPDATA%\Ellinify` (app exe, uninstaller) and the uninstall registry entry exists.
2. Launch the installed app on `windows-latest` (WebView2 is present); wait a few seconds and assert
   the process is alive / has a window, and that `%APPDATA%\Ellinify` and
   `%LOCALAPPDATA%\Ellinify\logs` were created. (Release log level is `warn`, so don't rely on an
   info line in `ellinify.log`.)
3. Stop the app, run the uninstaller silently, assert app files are removed.
4. Manual pass on a real Windows 10/11 VM (automated tests must not touch real Steam/game installs):
   SmartScreen/UAC prompts, Greek/English OS install, Steam registry detection for default and
   secondary libraries, manual folder picker, install/check/switch-style/restore on a copied game
   folder, Program Files failure path, “Open folder” buttons, upgrade install over the previous
   version, uninstall with/without deleting app data.

### P0 — decide how to handle protected game folders (default Steam library)

Steam's default Windows library is typically `C:\Program Files (x86)\Steam`; standard users cannot
create `_ellinify_backup` / `el_overlay` or edit `x64/default.archcfg` there. The app is installed
per-user and runs `asInvoker`, so `write_probe_writable` fails with `GAME_DIR_NOT_WRITABLE`; today
the UI only tells the user to close the game and open Ellinify as administrator (no button). This
will affect most default Steam installs.

Recommended: keep the app non-elevated by default, but when Windows + write probe fails and the
process is not elevated, show a clear Greek error with a **“Restart as administrator”** action
(relaunch itself elevated via `ShellExecuteW` verb `runas` or PowerShell `Start-Process -Verb
RunAs`, then exit the current instance). Alternative: `requireAdministrator` in the app manifest
(`tauri-build` custom Windows manifest) — simpler but prompts UAC on every launch and runs the
WebView with admin rights, so not preferred. Minimum fallback is keeping the documented manual
“Run as administrator” instruction; that is functional but poor UX for the common case.

### P1 — fix `\\?\` paths from auto-detected Steam games

`fs::canonicalize` on Windows returns extended-length paths (`\\?\C:\...`; Rust docs warn they are
incompatible with other applications and should not be written/displayed). Code path:

- `crates/ellinify-core/src/detect.rs:758-764` canonicalizes Steam roots/libraries; detected game
  paths therefore contain `\\?\`.
- `crates/ellinify-api/src/service.rs:1091-1100` returns the path verbatim in `DetectedCandidate`;
  manual paths already go through `display_canonical_path` (`service.rs:1018-1029`), auto-detected
  paths do not.
- The UI displays it (`GameCard.tsx`, `InstallLocationCard.tsx`), and `installedPath` / manifest
  `game_dir` can record `\\?\...` (`service.rs:580`, `install.rs:1167`). Tests on Windows currently
  only normalize expectations (`normalized_path_display`) instead of fixing the output.

Fix: strip the `\\?\` / `\\?\UNC\` prefix at the API/display boundary (reuse
`display_canonical_path`) for detections, `installedPath`, and stored manifest display paths, while
keeping canonical paths for filesystem checks. Add a platform-independent helper test for the
prefix stripping so it is covered on Linux too. “Open folder” likely still works because the
`open` crate simplifies paths with `dunce` for folders, but the displayed/stored paths are wrong.

### P1 — Greek installer + Ellinify branding

`tauri.conf.json` sets no NSIS `languages` (defaults to English) and no `installerIcon` /
`uninstallerIcon` / header/sidebar images (NSIS falls back to its generic icon/art; the 7-Zip
listing shows the stock `modern-wizard.bmp`). For a Greek-only app this looks unfinished.

- Add `bundle.windows.nsis.languages: ["Greek"]` (or `["Greek", "English"]`; OS language is picked
  automatically and falls back to the first entry). NSIS ships `Greek.nlf`/`Greek.nsh`, but Tauri
  does not bundle Greek custom messages, so provide `customLanguageFiles: { "Greek":
  "./windows/nsis-greek.nsh" }` (Tauri warns and leaves Tauri-specific messages untranslated
  otherwise). Translate the keys from Tauri's
  `English.nsh` (`addOrReinstall`, `alreadyInstalled`, `createDesktop`, `uninstallApp`,
  `installingWebview2`, WebView2 errors, `deleteAppData`, etc.; keep placeholders like
  `${PRODUCTNAME}`, `{{product_name}}`, `$ExistingVersionKind` intact; UTF-8 is rewritten with BOM
  by Tauri).
- Add `installerIcon: "icons/icon.ico"`, `uninstallerIcon: "icons/icon.ico"`; optionally brand
  header (150×57 BMP) and sidebar (164×314 BMP) images.
- Verify with a Windows NSIS build and inspect the installer UI; update `docs/tauri.md` which
  currently says Greek NSIS strings are unavailable.

### P2 — requirements, packaging and release hygiene

- **Declare system requirements**: Windows 10 x64 (1803+) or Windows 11 x64; WebView2 runtime
  (present by default; if missing, the installer downloads the bootstrapper, so installation
  needs internet). `embedBootstrapper` adds ~1.8 MB and avoids the separate initial bootstrapper
  download if that matters; offline installer would add ~127 MB (probably unnecessary). No VC++
  redistributable needed (static CRT confirmed).
- **Architecture**: x64 only is fine for these 64-bit games; Windows 11 ARM runs x64 via emulation.
  Native ARM64 is optional later (`--target aarch64-pc-windows-msvc`). NSIS is sufficient; MSI is
  not required.
- **Version/URL upkeep**: no binary auto-updater exists, so every release must bump
  `WINDOWS_DOWNLOAD_URL` (and Linux) together with the app version. As an alternative, upload an
  unversioned copy (e.g. `Ellinify_x64-setup.exe`) so the website can use
  `/releases/latest/download/` without a version edit. Test an upgrade install over the previous
  version (settings in `%APPDATA%\Ellinify` must survive).
- **Reproducibility (nice-to-have)**: workflows use `rust-toolchain@stable` and Tauri's downloaded
  NSIS; pinning the Rust version and NSIS version makes Windows artifacts more reproducible.
- **Honesty/verification**: Windows runtime behavior is still unverified on a real machine; keep
  saying so until the smoke/manual checks above pass.

## Definition of done (Windows)

- [ ] Website offers the Windows `.exe` and live deploy links to the current release asset.
- [ ] Installer + bundled `ellinify-app.exe` are Authenticode-signed (Valid), same identity each release.
- [ ] Windows CI installs silently, launches the app, verifies it stays alive, and uninstalls cleanly.
- [ ] Manual Windows 10/11 pass completed (install, detect, install/restore on copied game folder, upgrade, uninstall).
- [ ] Large default Steam-library folders are handled via an elevation flow (or documented fallback accepted).
- [ ] No `\\?\` paths shown in UI or written to manifests/logs for auto-detected games.
- [ ] Installer is Greek and branded (or explicitly accepted as English/generic).
- [ ] System requirements (Windows 10/11 x64, WebView2) documented on site/README.

## Evidence commands

```bash
gh run view 52721881429 --json conclusion,jobs        # release: Windows build + draft/publish success
gh release view v0.1.2 --json isDraft,assets,publishedAt
gh run view 52721875676 --json conclusion,jobs        # CI: Rust/Tauri checks pass on windows-latest
gh run view 52716859403 --job 163152576828 --log       # Windows NSIS build log (v0.1.1)
file Ellinify_0.1.1_x64-setup.exe                     # PE32 NSIS installer
7z x Ellinify_0.1.1_x64-setup.exe && file ellinify-app.exe   # PE32+ x86-64 GUI
objdump -x Ellinify_0.1.1_x64-setup.exe | grep -A3 "Security Directory"   # size 0 => unsigned
curl -sL https://ellinify.remiservices.uk/ | grep "σύντομα"               # live site still hides Windows
```

External references used: Tauri v2 Windows Code Signing and Windows Installer docs
(`v2.tauri.app/distribute/sign/windows`, `v2.tauri.app/distribute/windows-installer`), Microsoft
“Code signing options for Windows app developers” (updated 2026-11-10), SignPath Foundation terms,
and Rust `std::fs::canonicalize` docs (Windows extended-length paths).
