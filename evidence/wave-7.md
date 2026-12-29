# Wave 7 — A30 Release hardening & final gate

Coordinator independent verification (2026-12-29):
- Re-ran `bun run scripts/release/verify_rc.ts` → **PASS 20/20** (0 failed, 0 skipped; duration 321s):
  - cargo fmt/clippy PASS; cargo test 267 passed, 0 failed, 0 ignored (H1/M1/M2/L1–L5 QA tests un-ignored and green)
  - UI 273 tests PASS; scripts 53 tests PASS; typecheck/build PASS
  - payloads verify 6 PASS; catalog validate/build/check deterministic PASS
  - site typecheck/build/test PASS (69 tests + verify_site: 6 pages, 72 links, 2 payloads)
  - CLI real-payload E2E over HTTP catalog PASS both games (detect/install/check/reinstall-idempotent/restore byte-identical)
  - legacy parity 8/8 scenarios, 92/92 checks, 0 diffs
  - root `bun run check` from clean generated dirs PASS
- Findings resolved: H1 fixed (symlink containment + tests), M1 fixed (URL-keyed catalog cache), M2 fixed (app backup precedence), L1–L6 fixed, fresh-clone check ordering fixed. Map in `docs/resolution-log.md`.
- `VERIFICATION.md` final addendum + `STATUS.md` updated; environment limits retained honestly (Tauri shell not compiled locally, Windows not executed, no real game launch, unsigned bundles, operator TODOs).
