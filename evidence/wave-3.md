# Wave 3 — A10, A11, A18, A26

Coordinator gate (2026-12-29):
- `cargo fmt --all --check` → PASS
- `cargo clippy --workspace --all-targets -- -D warnings` → PASS
- `cargo test --workspace --locked` → PASS (core lib 37; archive 5+12; install 4+11+10+3; all other suites green)
- `bun run typecheck` → PASS
- `bun run test:ui` → PASS (10 files, 126 tests)
- `bun run test:scripts` → PASS (40 tests)
- `bun run build:web` → PASS
- `bun run catalog:validate` → PASS (2 games, 2 mods, 2 payloads, 8 payload files)
- `catalog:build --site-url http://127.0.0.1:8787` + `--check` → PASS (deterministic)
- Coordinator glue: wrapped `<App />` with `<AppStateProvider>` in src/main.tsx.
