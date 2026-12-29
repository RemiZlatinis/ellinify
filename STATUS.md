# Status — Ellinify v0.1.0 (final gate)

Date: 2026-12-29 · Final status from A30 verification (`evidence/rc/summary.json`, run
`2026-12-29T18:18:16Z` → `18:22:42Z`).
**RC gate: 20/20 steps PASS, 0 FAIL, 0 skipped.** All A28 findings (H1, M1, M2, L1–L6) are fixed
or accepted/documented; see [`docs/resolution-log.md`](docs/resolution-log.md) and
[`VERIFICATION.md`](VERIFICATION.md).

## Done

| Area | State | Evidence / notes |
|---|---|---|
| Contracts, JSON schemas, core engine, backup/restore, archive mode, legacy restore | Implemented; fmt/clippy clean; **267 Rust tests pass, 0 failed, 0 ignored** | `cargo test --workspace --locked`; `evidence/rc/03-cargo-test.log`; H1/M1/M2/L1 QA tests un-ignored and green |
| Path containment hardening (H1) | Fixed & tested | `fsutil::safe_game_file_path` + symlink guards in overlay/restore/legacy/archive; outside files untouched; original 4 QA tests + new symlink tests pass |
| API (`ellinify-api`) + internal CLI (`ellinify-cli`) | Implemented & tested | CLI real-payload E2E over HTTP catalog PASS for both games (`evidence/rc/17-cli-e2e-http-catalog.log`); catalog cache URL-keyed; manual dir canonicalized |
| Catalog & real payloads | Complete & verified | `catalog:validate` 2 games/2 mods/2 payloads (8 files); `payloads:verify` 6 pass; deterministic catalog sha256 `1e0069c9…` |
| Legacy parity | Complete; PASS | 8/8 scenarios, 92/92 checks, 0 diffs (`evidence/parity/results.json`); known justified differences in `docs/parity-report.md` |
| React app UI (`src/`) | Complete; tested | `bun run typecheck` PASS; `bun run build:web` PASS; **Vitest 19 files / 273 tests PASS** (incl. keptFiles warnings + dialog focus fallback); DTO `keptFiles` wired through contracts/API/mock/UI |
| Website (Astro, static, Greek) | Complete; built & verified | `site:typecheck` PASS; `site:build` PASS; `site:test` PASS (69 tests + `verify_site`); Steam request URLs accept `https://` only |
| Scripts & tooling | Complete; tested | `bun run test:scripts` 53 passed / 0 failed; `verify_rc.ts` 6 helper tests; fresh generated-dir `bun run check` PASS (`evidence/final/fresh-check.log`); static audit 57 PASS |
| Docs, notices, release/CI config | Written & consistent | README/CONTRIBUTING/SECURITY/THIRD_PARTY_NOTICES, docs/* (contracts, security, install-engine, ux-copy, ux-audit, qa-report pointer), ADRs; `docs/resolution-log.md`; A30 addendum in `VERIFICATION.md` |
| QA & RC evidence | Complete | `docs/qa-report.md` (historical audit + resolution pointer), `evidence/A28.md`, `evidence/A29.md`, `evidence/A30.md`, `evidence/rc/*.log` + `summary.json`, `evidence/final/*.log`, `evidence/parity/` |

## Pending (operator / by design)

1. **Operator TODOs before public release** (details in `docs/release.md` /
   `docs/website-deploy.md` / `VERIFICATION.md`):
   - replace placeholder domain `https://ellinify.example` (site URL, catalog URL, app
     `DEFAULT_CATALOG_URL`, issue template), rebuild catalog/site and host `website/dist/`;
   - replace placeholder GitHub repo URL `https://github.com/ellinify/ellinify`;
   - set real `WINDOWS_DOWNLOAD_URL` / `LINUX_DOWNLOAD_URL` release asset URLs;
   - code signing (Windows Authenticode + signing secrets, optional Linux package signing) —
     current bundles are unsigned;
   - **in-game confirmation still pending** for both Greek localizations; keep copy honest;
   - GitHub repo settings (`contents: write` token permission, `game-request` label, blank issues);
   - run CI on GitHub (Tauri compile on Linux/Windows), build/review bundles, publish draft
     release manually.
2. **Not implemented in v1 (by design):** GOG/Epic/Heroic detection (GOG later), legacy archive
   restore (refused; overlay legacy restore works), auto-update, macOS build.
3. **Accepted residual risks (documented, non-blocking):** HTTP catalog/payload redirects ≤5 hops
   without per-hop re-validation; catalog cache has no TTL (now URL-keyed); TOCTOU with concurrent
   local writers; trusted local catalog/settings/env overrides; mock mode forceable via
   `?mock=1`/localStorage. See `docs/security.md` and `docs/qa-report.md`.

## Honest environment limits (not claimed as tested)

- Tauri shell (`src-tauri`) **not compiled locally** (no `pkg-config`/webkit2gtk/gtk3 dev libs,
  no sudo); only static review + CI config; no app bundles/installers produced.
- **Windows not executed**; no real Steam/game folder touched; **no real game launch**.
- CI/release workflows **not run** on GitHub Actions; release assets/signing not produced.
