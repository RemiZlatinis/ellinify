# Status — Ellinify v0.1.0 (RC snapshot)

Date: 2026-12-29 · Snapshot from A29 verification run (`evidence/rc/summary.json`).
RC gate: **18/20 steps PASS, 2 FAIL** — release-candidate sign-off is blocked only by open High
finding H1 (symlinked-parent writes outside game dir), which makes `cargo test` and
`bun run check` fail. See [`VERIFICATION.md`](VERIFICATION.md).

## Done

| Area | State | Evidence / notes |
|---|---|---|
| Contracts, JSON schemas, core engine, backup/restore, archive mode, legacy restore | Implemented; fmt/clippy clean; **229 Rust tests pass**, 3 ignored (A28 M1/M2/L1); **4 QA H1 regression tests fail pending A30 fix** | `cargo test --workspace --locked` → 229 passed / 4 failed / 3 ignored; `evidence/rc/03-cargo-test.log`; `docs/qa-report.md` |
| API (`ellinify-api`) + internal CLI (`ellinify-cli`) | Implemented & tested | within Rust suites; CLI real-payload E2E over local HTTP catalog PASS for both games (`evidence/rc/17-cli-e2e-http-catalog.log`); `ellinify-cli 0.1.0` |
| Catalog & real payloads | Complete & verified | `catalog:validate` ok: 2 games, 2 mods, 2 payloads (8 payload files); `payloads:verify` 6 pass; deterministic catalog sha256 `1e0069c9…`; zips `61157d3a…` (2,978,714 B) and `9655f205…` (17,241,509 B) |
| Legacy parity | Complete; PASS | 8/8 scenarios, 92/92 checks, 0 diffs (`evidence/parity/results.json`, `18-legacy-parity.log`); known justified differences in `docs/parity-report.md` |
| React app UI (`src/`) | Complete; tested | `bun run typecheck` PASS; `bun run build:web` PASS (`dist/`); Vitest 19 files / 270 tests PASS; Greek copy/a11y/QA tests included |
| Website (Astro, static, Greek) | Complete; built & verified | `site:typecheck` PASS; `site:build` PASS (6 pages, local catalog, both payload zips); `site:test` PASS (69 tests + `verify_site`: 6 pages, 72 links, 29 resources, 7 assets, 2 payloads sha256/size); deterministic `catalog:build --check` PASS; HTTP serve check PASS |
| Scripts & tooling | Complete; tested | `bun run test:scripts` 53 passed / 0 failed (6 files, includes release helpers + workflow validation + payload/catalog/fixtures/parity tests); `bun run scripts/release/verify_rc.ts` + 6 helper tests |
| Docs, notices, release/CI config | Written & statically validated | README/CONTRIBUTING/SECURITY/THIRD_PARTY_NOTICES, docs/*, ADRs; `.github/workflows/{ci,release}.yml` validated by `scripts/ci/validate_workflows.test.ts` (never executed on GitHub here); `docs/release.md`, `docs/website-deploy.md` |
| QA & RC evidence | Complete for this snapshot | `docs/qa-report.md`, `evidence/A28.md`, `evidence/rc/*.log` + `summary.json`, `evidence/A29.md`, `docs/parity-report.md` |

## Pending

1. **A30 must fix H1 (High):** symlinked parent directories inside a game folder must not allow
   install/restore/archive writes or deletes outside the game dir; keep the 4 failing tests in
   `crates/ellinify-core/tests/qa_security.rs` and make them pass. Then re-run
   `bun run scripts/release/verify_rc.ts` (expect 20/20 PASS), `bun run check`, parity, and append
   the A30 addendum to `VERIFICATION.md`; write `docs/resolution-log.md`.
2. **A30 triage of other A28 findings:** M1 catalog cache URL keying, M2 legacy+app backup
   precedence, L1 nested drive prefix (`safe_join`), L2 restore kept-file reporting, L3 website
   `http:` Steam link, L4 relative manual path, L5 archive manifest validation, L6 dialog focus
   fallback (see `docs/qa-report.md`).
3. **Operator TODOs before public release** (details in `docs/release.md` /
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
4. **Not implemented in v1 (by design):** GOG/Epic/Heroic detection (GOG later), legacy archive
   restore (refused; overlay legacy restore works), auto-update, macOS build.
5. **Optional hygiene:** root `bun run check` runs `site:typecheck` before `catalog:build`; on a
   fresh clone the gitignored `website/src/generated/catalog.json` is missing, so `check` should
   generate the catalog first (A29 run generated it before typecheck and passed).

## Honest environment limits (not claimed as tested)

- Tauri shell (`src-tauri`) **not compiled locally** (no `pkg-config`/webkit2gtk/gtk3 dev libs,
  no sudo); only static review + CI config; no app bundles/installers produced.
- **Windows not executed**; no real Steam/game folder touched; **no real game launch**.
- CI/release workflows **not run** on GitHub Actions; release assets/signing not produced.
