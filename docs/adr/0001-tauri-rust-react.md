# ADR 0001 — Tauri v2 shell + pure Rust core + React/TypeScript UI

- Status: accepted
- Date: 2026-12-29
- Update (2026-12-29): Tauri system dependencies were later installed in the build container;
  `src-tauri` compiled locally and the Linux AppImage was built and tested natively under Xvfb
  with the live catalog. The decision below is unchanged (shell stays separate/optional to
  compile; Windows build/runtime remains CI/operator-only).
- Update (2026-12-30, v0.1.3): a 10th command, `restart_as_admin` (Windows-only UAC relaunch
  on `GAME_DIR_NOT_WRITABLE`), was added to the 9 commands listed below — see
  [`../contracts.md`](../contracts.md). The UI theme also moved from light to the dark
  "Off-Black · Teal" tokens in `src/styles/tokens.css` (v0.1.2+); the crate split and
  rejection of a UI framework are unchanged.

## Context

Ellinify must ship on Windows and Linux as a small desktop app that can safely inspect and modify
game folders, detect Steam installs, verify hashes, and restore files. At the time of this
decision the build environment (Linux container) could not compile Tauri (no webkit2gtk/gtk3 dev
headers, no sudo) and could not run Windows, yet the safety-critical engine and most app behavior
must be testable locally with real automated tests. The UI copy is Greek, light-theme, and must be
accessible without adding a large UI framework.

## Decision

- Use **Tauri v2** as the desktop shell. `src-tauri` is a thin Rust crate with its own
  `[workspace]`, excluded from the root Cargo workspace; it exposes the 9 typed IPC commands from
  `PLAN.md` §4.7 (`get_app_state`, `refresh_catalog`, `refresh_detection`, `set_manual_game_dir`,
  `clear_manual_game_dir`, `install_mod`, `restore_mod`, `check_mod`, `open_known_path`), emits
  `install-progress` events, and delegates blocking work to `ellinify-api::AppService` via
  `spawn_blocking`. Plugins: dialog (folder picker), opener (open backend-resolved known paths),
  log. Capabilities are minimal (`core:default`, `dialog:allow-open`). Checked in CI's `tauri`
  job, built in the release workflow, and compiled locally for the Linux AppImage.
- Split Rust into **`ellinify-core`** (pure engine: detection, catalog, safe fs, payload,
  archcfg, backup, overlay install/restore/check, legacy restore, LTAR v3/archive mode, settings,
  testkit; no Tauri, no async runtime), **`ellinify-api`** (sync service, camelCase DTOs, Greek
  messages, `ApiError`; no Tauri imports), and **`ellinify-cli`** (internal dev/test CLI using
  `ellinify-api`, not shipped).
- Build the UI with **React 19 + strict TypeScript + Vite**, plain CSS design tokens (no UI/CSS
  library), `lucide-react` icons,
  self-hosted Commissioner variable + GFS Didot fonts (Greek subsets, OFL), Vitest + Testing Library. `src/lib/api.ts`
  is the typed adapter over Tauri `invoke`/`listen`/dialog `open`; outside Tauri (and with
  `?mock=1`) it uses the stateful in-memory mock adapter so the full UI is testable in the browser.
- Use a single source of truth for contracts: Rust types (`types.rs`/`dto.rs`) and TS
  `src/lib/contracts.ts`, with tests checking camelCase field names and error-code coverage.

## Consequences

- The engine can be developed and tested on Linux against fake game trees and the real v0.2.0
  payload zips fetched from the mod repositories' GitHub Releases; CLI E2E and parity harness
  exercise the same API the desktop commands call. UI style switching and update flows
  (startup catalog refresh, per-game update, «Ενημέρωση όλων») are tested through the same DTOs.
- `src-tauri` compilation is checked in CI (`cargo check` on Linux/Windows), built in the release
  workflow, and compiled locally for the Linux AppImage; local contributors still need Tauri
  system dependencies installed to compile the desktop shell, and Windows builds have not been
  run locally.
- The browser mock adapter is a second implementation of the API surface; drift is prevented by
  contract tests plus DTO-shape and adapter tests, but it is still a maintenance surface.
- Windows-specific code is isolated (`#[cfg(windows)]`, injected `DetectEnv`/`AppEnv`) and cannot
  be runtime-tested in the Linux dev container.
- All UI strings must be kept in Greek copy modules (`src/i18n/el.ts`, feature `copy.ts`), not
  inline JSX; every visible error comes from the Greek error copy mapping backed by Rust codes.
- A native-build dependency (`bun install` + Vite build before `cargo check`/`tauri build`) is
  required because Tauri's `generate_context!` needs `../dist` to exist.
