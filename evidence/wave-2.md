# Wave 2 — A05, A07, A08, A09, A12, A17, A23

Coordinator gate (2026-12-29):
- `cargo fmt --all --check` → PASS
- `cargo clippy --workspace --all-targets -- -D warnings` → PASS
- `cargo test --workspace --locked` → PASS (core: 23 lib + catalog 11+5 + detect + archcfg + payload 9+13 + settings + contracts; all green)
- `bun run typecheck` → PASS
- `bun run test:ui` → PASS (5 files, 52 tests)
- `bun run build:web` → PASS
- `bun run site:typecheck` → PASS (0 errors/0 warnings)
- website `bun run build` → PASS (placeholder page)
- website `bun test` → PASS (12 tests)
