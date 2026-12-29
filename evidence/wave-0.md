# Wave 0 — A01 Foundation & toolchain bootstrap

Coordinator gate (2026-12-29):
- `cargo fmt --all --check` → PASS
- `cargo clippy --workspace --all-targets -- -D warnings` → PASS
- `cargo test --workspace --locked` → PASS (stubs compiled, 0 tests)
- `bun run typecheck` → PASS
- `bun run build:web` → PASS (vite build)
- rustc/cargo 1.101.0, bun 1.4.3; src-tauri excluded from workspace per plan.
