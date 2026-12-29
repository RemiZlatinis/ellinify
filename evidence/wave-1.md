# Wave 1 — A02, A03, A04, A06, A16

Coordinator gate (2026-12-29):
- `cargo fmt --all --check` → PASS
- `cargo clippy --workspace --all-targets -- -D warnings` → PASS
- `cargo test --workspace --locked` → PASS (A02: 23 tests in core)
- `bun run typecheck` → PASS
- `bun run test:ui` → PASS (8 tests, contracts)
- `bun run test:scripts` → PASS (21 tests: payloads 6, CI workflows 15)
- `bun run payloads:verify` → PASS (6 tests; committed zips deterministic, sha256 per PLAN §10.2)
- `bun run build:web` → PASS
- Brand: assets/brand, website/public/brand, src-tauri/icons generated and verified by A03.
- Docs: docs/contracts.md, docs/ux-copy.md, docs/ci.md, docs/release.md, docs/brand.md.
