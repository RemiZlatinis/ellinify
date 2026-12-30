# Release v0.1.3 — Windows readiness

Date: 2026-12-30 · Tag `v0.1.3` · published as Latest `2026-12-30T11:14:30Z` ·
[release](https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.3)

## What changed

- Greek branded NSIS installer (`languages: ["Greek"]` + `src-tauri/windows/nsis-greek.nsh` +
  `icons/icon.ico`); uninstall hook for Ellinify's real data paths; unsigned by early-stage
  decision.
- `restart_as_admin` Tauri command + «Άνοιξε ως διαχειριστής» button on `GAME_DIR_NOT_WRITABLE`.
- Windows `\\?\` verbatim path normalization in API/UI/manifests.
- Website Windows download button, early-stage SmartScreen warning + `remizlatinis@gmail.com`,
  safety FAQ entry.
- `scripts/ci/windows-smoke.ps1` wired into CI (`windows-smoke`) and release `build-windows`.
- Cached-state background refresh on startup; CI flake fixes (unique QA temp dirs; wait for
  uninstall registry cleanup).
- Version `0.1.3` across manifests/lockfiles/mock/UI/website tests; catalog mods stay `0.2.0`.

## Local gate

`TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check` → exit 0:
Rust 39 groups / 280 passed (fmt + clippy clean); UI 343 passed; scripts 69 passed; site 73
passed + `verify_site ok` (6 pages, 80 links, 59 resources, 9 assets, 2 games/2 mods, 2 payloads).

## CI (main `9f21c62`, run [52735876394](https://github.com/RemiZlatinis/ellinify/actions/runs/52735876394))

All 8 jobs passed, including the first real Windows run:

- `Windows install, launch, uninstall smoke` (job 163216778303): built NSIS installer, silent
  install, app window `Ellinify`, `%APPDATA%\Ellinify` + `%LOCALAPPDATA%\Ellinify\{cache,logs}`
  created, silent uninstall passed.
- `Rust (windows-latest)`, `Tauri check (windows-latest)` passed (Windows compile of
  `restart_as_admin` etc.).
- Earlier run 52734446637 failed two jobs fixed in `9f21c62`: CLI QA temp-dir collision and
  smoke script checking registry immediately after uninstaller file removal.

## Release workflow (run [52736943723](https://github.com/RemiZlatinis/ellinify/actions/runs/52736943723))

All jobs passed: Linux bundles, Windows installer (with smoke test before upload), draft release.

Windows smoke log (job 163220305912):

```
Windows smoke test installer: ...\Ellinify_0.1.3_x64-setup.exe
Running installer silently (/S)...
Installed ellinify-app.exe (15364608 bytes); registry entry present.
Launching installed app...
App window: handle=393324 title='Ellinify'
App directories present: C:\Users\runneradmin\AppData\Roaming\Ellinify,
  C:\Users\runneradmin\AppData\Local\Ellinify\cache, C:\Users\runneradmin\AppData\Local\Ellinify\logs
Running uninstaller silently (/S)...
Windows smoke test passed: install, launch, app data dirs, and uninstall OK.
```

Published assets (`SHA256SUMS.txt` verified):

| Asset | Size (B) | SHA-256 |
|---|---:|---|
| `Ellinify_0.1.3_x64-setup.exe` | 4,130,747 | `8f9b277733f7a42f8d9ad2e651f22b408756d22bd8894e66b96f355fc0abba4d` |
| `Ellinify_0.1.3_amd64.AppImage` | 85,445,112 | `505fe87edc4f1d95efc0735a6b61a9bca26638f095ec0d9ea929658c92aa0e4e` |
| `Ellinify_0.1.3_amd64.deb` | 7,537,920 | `5c9abcedeaf041d025a44cffbf020f829b5042540bb773e6aa1196be5ee496ce` |
| `Ellinify-0.1.3-1.x86_64.rpm` | 7,542,426 | `7dc2cf63f51bbeb5e1917ff546ce390570e8f4dc6f72bd5613139a505f63c664` |
| `SHA256SUMS.txt` | 376 | `4854ab1aee3f2395fa838816fe370441720daf18664e40363cd4a1d72a9b04ec` |

## Live site

`https://ellinify.remiservices.uk/` deployed after main push (try 2): links
`releases/latest/download/Ellinify_0.1.3_amd64.AppImage` and
`releases/latest/download/Ellinify_0.1.3_x64-setup.exe`, contains `mailto:remizlatinis@gmail.com`
and `SmartScreen`, zero occurrences of `σύντομα`.

## Still operator-only

Manual Windows 10/11 QA pass on a real PC/VM (checklist in `docs/windows-build.md`).
