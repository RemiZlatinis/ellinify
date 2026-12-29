# Wave 6 — A28 QA/security audit + A29 RC verification

Coordinator status (pre-A30):
- A28 audit: `docs/qa-report.md` — 1 High H1 (symlinked parent dirs allow writes/deletes outside game dir; 4 intentional failing tests in `crates/ellinify-core/tests/qa_security.rs`), 2 Medium (M1 catalog cache ignores configured URL; M2 legacy+app backups both present), 6 Low.
- A29 RC script `scripts/release/verify_rc.ts`: 18/20 PASS; only `03-cargo-test` and `19-root-check` fail, both due to H1 repro tests. HTTP catalog + real-payload CLI E2E both games PASS; parity 8/8 PASS; site verify PASS; UI 270 PASS; scripts 53 PASS.
- `VERIFICATION.md` / `STATUS.md` record H1 as open; A30 to fix and rerun.
