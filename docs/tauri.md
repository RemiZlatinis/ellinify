# Tauri v2 Shell & IPC

`src-tauri/` is the thin desktop shell for Ellinify. It owns no install or catalog logic: every
command delegates to `ellinify_api::service::AppService` from `crates/ellinify-api`. The React UI
talks to it only through the nine commands and one event defined in `PLAN.md` §4.7 and
`docs/contracts.md`.

## Files

| Path | Role |
|---|---|
| `src-tauri/src/main.rs` | Binary entry point; calls `ellinify_lib::run()` (`windows_subsystem = "windows"` in release). |
| `src-tauri/src/lib.rs` | Resolves `AppPaths`, builds `AppService`, registers log/dialog/opener plugins, managed state, and command handler. |
| `src-tauri/src/commands.rs` | Nine async commands, RAII install lock, `spawn_blocking` wrapper, error mapping. |
| `src-tauri/src/events.rs` | `install-progress` event constant and emitter (`AppHandle::emit`). |
| `src-tauri/src/logging.rs` | `tauri-plugin-log` builder: stdout + `<log_dir>/ellinify.log`. |
| `src-tauri/capabilities/default.json` | Main-window capability: `core:default` + `dialog:allow-open`. |
| `src-tauri/tauri.conf.json` | Window, CSP, bundle metadata, icons, and platform bundle targets. |
| `src-tauri/build.rs` | `tauri_build::build()`. |

## Why `src-tauri` is a separate Cargo workspace

`src-tauri/Cargo.toml` has its own empty `[workspace]` and is excluded from the root Cargo
workspace. The root workspace (`crates/ellinify-core`, `ellinify-api`, `ellinify-cli`) must stay
compilable and testable on machines without WebKitGTK/GTK system headers. Tauri's native
dependencies (`webkit2gtk`, `gtk3`, `libsoup`, etc.) are only needed to compile `src-tauri`; CI
checks it in the `tauri` job on Ubuntu and Windows, and the Linux AppImage was built locally in
this container (`bun run tauri build --bundles appimage`). `src-tauri/Cargo.lock` pins the shell's
dependency graph.

## Local compilation status

The Ubuntu 26.04 container has the Tauri native dependencies installed, so `src-tauri` **was
compiled locally** for the Linux AppImage build and the resulting
`Ellinify_0.1.0_amd64.AppImage` was tested natively under Xvfb with the live catalog (see
[`release.md`](release.md) and [`../evidence/appimage-release.md`](../evidence/appimage-release.md)).
The shell uses:

- `tauri 2.13.1` / `tauri-macros 2.8.1` / `tauri-utils 2.11.1`
- `tauri-plugin-dialog 2.9.0`, `tauri-plugin-opener 2.7.3`, `tauri-plugin-log 2.10.2`

CI's `tauri` job still provides the Linux and Windows compile check:

```
bun install --frozen-lockfile
bun run build:web
cargo check --manifest-path src-tauri/Cargo.toml
```

Formatting check (works without Tauri system deps):

```
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
```

`tauri.conf.json` was validated as JSON and against the official Tauri v2 config schema
(`https://schema.tauri.app/config/2`). `capabilities/default.json` is plain JSON matching the
Tauri v2 capability shape. A Windows build/compile has not been executed here (CI/operator item);
Linux `.deb`/`.rpm` bundles were not built locally.

## Commands (IPC)

All commands are `async fn` and run their blocking work on `tauri::async_runtime::spawn_blocking`,
so the UI/event loop never blocks on network fetches, hashing, or install I/O. All arguments use
`#[tauri::command(rename_all = "camelCase")]`; the frontend sends camelCase keys (`gameId`,
`refreshCatalog`, etc.). Every command returns `Result<T, ApiError>`, where `ApiError` serializes
as `{ code, message, detail, retryable }` from `ellinify-api`.

| Command | Args | Result | Notes |
|---|---|---|---|
| `get_app_state` | `{ refreshCatalog?: boolean, refreshDetection?: boolean }` | `AppStateView` | Catalog/network errors are captured in `catalog.error` by `AppService`. |
| `refresh_catalog` | `{}` | `AppStateView` | Forces a catalog refresh; returns `ApiError` on fetch/validation failure. |
| `refresh_detection` | `{}` | `AppStateView` | Rebuilds state, re-running Steam/manual detection. |
| `set_manual_game_dir` | `{ gameId, path }` | `AppStateView` | `AppService` validates the folder and persists `settings.json`. |
| `clear_manual_game_dir` | `{ gameId }` | `AppStateView` | Drops manual override from settings. |
| `install_mod` | `{ gameId, mode?: "overlay" \| "archive", style?: string }` | `InstallResultView` | Emits `install-progress`; guarded by the install lock; `style` omitted preserves installed/default style. |
| `restore_mod` | `{ gameId }` | `RestoreResultView` | Delegates to overlay/archive/legacy restore in `ellinify-api`. |
| `check_mod` | `{ gameId }` | `AppStateView` | Re-runs integrity checks and returns fresh state. |
| `open_known_path` | `{ kind: "gameDir" \| "backupDir" \| "configDir" \| "logsDir" \| "cacheDir", gameId?: string }` | `()` | Resolves the path in `AppService` and opens it with `OpenerExt::opener().open_path`. Never accepts a frontend-supplied path. |
| `restart_as_admin` | `{}` | `()` on Windows; error on other platforms | Windows-only: starts `powershell.exe -NoProfile -NonInteractive -Command "Start-Process -FilePath '<current exe>' -Verb RunAs"` (UAC prompt), then exits the current instance. Used by the «Άνοιξε ως διαχειριστής» button when `GAME_DIR_NOT_WRITABLE` occurs (e.g. default Steam library under `Program Files`). |

### Install lock

`InstallLock` wraps an `AtomicBool` managed as `Arc<InstallLock>`. `install_mod` acquires an RAII
guard before spawning; the guard is moved into the blocking closure and releases on normal return,
error, or panic unwind. A concurrent call returns an `ApiError` with code `INSTALL_INTERRUPTED`,
retryable `true`, and the Greek message «Υπάρχει ήδη εγκατάσταση σε εξέλιξη. Περίμενε να
τελειώσει.».

### Tasks and errors

`spawn_blocking` join failures are mapped to `ApiError::internal(...)` (`INTERNAL_ERROR`); service
errors already carry Greek messages and error codes from `ellinify-api`. `open_known_path` maps
opener failures to `OPEN_PATH_FAILED`. Command failures are logged with code/detail only (never
payload or file contents); paths are logged as allowed by the plan.

## Event

`install-progress` is emitted per `AppService::install_mod`/`install_mod_with_style` progress
callback via `AppHandle::emit`. Payload is `InstallProgressEvent`:

```json
{
  "gameId": "shadow-of-mordor-goty",
  "phase": "downloading",
  "percent": 42,
  "downloadedBytes": 123456,
  "totalBytes": 789012,
  "messageEl": "Λήψη…"
}
```

`phase` values: `preparing`, `downloading`, `verifying`, `extracting`, `installing`, `finalizing`,
`done`, `failed`. The frontend subscribes with `@tauri-apps/api/event` `listen("install-progress")`
in `src/lib/api.ts`; `core:default` includes `core:event:default` (`allow-listen`).

## Capabilities & security

`src-tauri/capabilities/default.json` targets only the `main` window with:

- `core:default` — core IPC/event/path/window APIs needed by the React app and event listener.
- `dialog:allow-open` — `@tauri-apps/plugin-dialog` `open({ directory: true })` folder picker.
  The frontend passes the chosen path to `set_manual_game_dir`, which validates it in Rust.

No filesystem, shell, HTTP, or opener permissions are exposed to the webview. The opener plugin is
only used from Rust (`open_known_path`) and receives paths resolved by `AppService`; `opener`'s
Rust methods do not consult the JS ACL, so no `opener:*` capability is granted. The log plugin's
JS `log` command is not exposed (no `log:*` capability); logs are written from Rust.

CSP in `tauri.conf.json` is restrictive for built assets (`default-src 'self'`, `script-src
'self'`, `connect-src 'self' ipc: http://ipc.localhost`), plus `style-src 'unsafe-inline'` for
React inline style attributes. `devCsp` additionally allows the Vite dev server and HMR websocket
on `http://localhost:1420` / `ws://localhost:1420`. Fonts and images are local (`font-src 'self'
data:`, `img-src 'self' data: ...`); network access to catalog/payloads happens in Rust, not the
webview.

## Logging

`tauri-plugin-log` writes to stdout and a rotating file `<AppPaths.log_dir>/ellinify.log`
(`ellinify.log` -> retained up to 3 rotated files, max 2 MiB). Level is `info` in debug builds and
`warn` in release builds. On Linux `AppPaths.log_dir` is `${XDG_STATE_HOME:-~/.local/state}/ellinify/logs`
(or `ELLINIFY_LOG_DIR`); on Windows it is `%LOCALAPPDATA%\Ellinify\logs`. The UI's "Open logs
folder" button calls `open_known_path { kind: "logsDir" }`, which creates and opens that same
directory.

## App paths and managed state

`lib.rs` resolves `AppPaths::resolve()` and creates `config`/`cache`/`log` directories before
building the app; failure prints a clear error and exits non-zero (no panic). `AppService::new(paths)`
loads settings and is shared as `Arc<AppService>`; `Arc<InstallLock>` is managed alongside it.

## Bundle configuration

- Linux: `deb`, `rpm`, `appimage`.
- Windows: `nsis` with `installMode: "currentUser"` (per-user install under `%LOCALAPPDATA%\Ellinify`,
  avoids UAC for install), `languages: ["Greek"]` with
  `customLanguageFiles: { "Greek": "windows/nsis-greek.nsh" }` (Tauri does not bundle Greek
  custom messages; NSIS ships `Greek.nlf`/`Greek.nsh`), `installerIcon` /
  `uninstallerIcon: "icons/icon.ico"`, and `installerHooks: "windows/nsis-hooks.nsh"` (removes
  `%APPDATA%\Ellinify` + `%LOCALAPPDATA%\Ellinify\{cache,logs}` when the uninstaller's “Delete
  app data” checkbox is selected and not during an update). Installer UI is Greek and branded;
  `windows-smoke.ps1` exercises silent install/launch/uninstall on Windows CI/release.
- `bundle.targets` lists `["deb", "rpm", "appimage", "nsis"]`; Tauri's bundler filters this list
  to the current platform's supported types, so Linux builds the three Linux formats and Windows
  builds NSIS only. `"all"` is avoided because it would also include pacman/msi.
- Icons: `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`, `icon.png`
  (from A03).
- Metadata: publisher `Ellinify`, category `Utility`, license `MIT`, Greek short/long description,
  homepage `https://ellinify.remiservices.uk/`.
- `createUpdaterArtifacts: false` (no binary auto-updater in v1; catalog/translation updates are
  in-app via the remote catalog + GitHub Releases payloads, the app binary updates via release
  downloads).
- Tauri's bundled NSIS language files do not include Greek, so Tauri's custom installer strings
  come from `src-tauri/windows/nsis-greek.nsh`; the standard NSIS wizard strings come from the
  NSIS distribution's `Greek.nlf`/`Greek.nsh`. The installer is Greek-only (the app UI is also
  Greek-only).

## Release signing TODO

Current builds are unsigned by decision for this early-stage project. Windows SmartScreen may
warn (and Windows 11 Smart App Control blocks unsigned apps); the website/README/FAQ explain the
warning and list `remizlatinis@gmail.com`. Optional future work: Windows Authenticode signing via
`bundle.windows.signCommand` (SignPath Foundation, Azure Artifact Signing, or OV
certificate/cloud HSM; pre-2023 OV certs may use `certificateThumbprint` / `digestAlgorithm:
"sha256"` / `timestampUrl`) and Linux package signing/repository setup; see
[`windows-build.md`](windows-build.md) and `docs/release.md`. Do not enable
`createUpdaterArtifacts` without a signing key.

## Dev workflow

- Browser/mock mode: `bun run dev` — `src/lib/api.ts` uses the in-memory mock adapter outside Tauri.
- Desktop dev: `bun run tauri dev` (requires Tauri system deps locally).
- Desktop build: `bun run tauri build` (Linux AppImage: `bun run tauri build --bundles appimage`).
  With a production web bundle:
  `bun run payloads:fetch`, `bun run catalog:build --site-url https://ellinify.remiservices.uk`,
  then `bun run tauri build --bundles appimage`.
- Local release artifact: `Ellinify_0.1.0_amd64.AppImage` (delivery copy
  `release/Ellinify_0.1.0_amd64.AppImage`, sha256
  `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`, unsigned);
  GitHub Release asset
  `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.0/Ellinify_0.1.0_amd64.AppImage`
  (coordinator upload). The app's default catalog is
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json`; the GitHub `catalog` release asset
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json` is its mirror.
- CI: `.github/workflows/ci.yml` job `tauri` runs `cargo check --manifest-path
  src-tauri/Cargo.toml` on Ubuntu and Windows after `bun run build:web`; job `windows-smoke`
  builds the NSIS installer and runs `scripts/ci/windows-smoke.ps1` on `windows-latest`.
  `.github/workflows/release.yml` builds the bundles on version tags and runs the same Windows
  smoke test before uploading the installer.
