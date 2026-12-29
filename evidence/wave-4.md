# Wave 4 — A13, A19, A20, A21, A24, A25

Coordinator gate (2026-12-29):
- `cargo fmt --all --check` → PASS; `cargo clippy --workspace --all-targets -- -D warnings` → PASS
- `cargo test --workspace --locked` → PASS (api 22 tests, cli 6 tests, core all green)
- `bun run typecheck` → PASS; `bun run test:ui` → PASS (15 files, 190 tests)
- `bun run test:scripts` → PASS (43 tests)
- `bun run build:web` → PASS
- `bun run site:typecheck` → PASS (0 errors; 2 hints)
- `SOURCE_DATE_EPOCH=1798416000 bun run site:build` → PASS (6 pages)
- `SOURCE_DATE_EPOCH=1798416000 bun run site:test` → PASS (60 tests; verify_site: 6 pages, 72 internal links, 29 local resources, 7 assets, 2 games / 2 mods, 2 payloads verified)
- Coordinator fix: `backup::validate_manifest` now accepts archive entry paths with `\` separators (validated relative, no `..`/absolute/drive/empty); regression tests in `crates/ellinify-core/tests/coordinator_archive_manifest.rs` (2 tests).
