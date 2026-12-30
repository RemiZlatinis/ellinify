# Independent QA & security audit (A28)

Date: 2026-12-29 · Auditor: A28 (independent of all product workstreams)
Scope: engine (`ellinify-core`), `ellinify-api`, `ellinify-cli`, Tauri shell (static review only),
React UI, catalog/payload pipeline, Astro website, docs/contracts, CI workflows.
Method: fresh gate run, independent adversarial tests, source review, static Tauri/Windows audit.
Evidence logs: [`../evidence/A28.md`](../evidence/A28.md), `evidence/qa/`.

> **Historical audit note:** this A28 report covers the v0.1.0 codebase (old committed payloads,
> v0.1 legacy scripts, 8-scenario parity). Findings were resolved in A30 (see
> [`resolution-log.md`](resolution-log.md)); current v0.2.0 mods/styles/update-system test counts,
> payloads and evidence live in [`../VERIFICATION.md`](../VERIFICATION.md) and
> [`../STATUS.md`](../STATUS.md). Original audit text is preserved below.

## Summary

- Product gates pass fresh: fmt, clippy, typecheck, 264 baseline UI tests (270 with QA tests),
  53 script tests (47 at audit start, A29 added more concurrently),
  `build:web`, `payloads:verify`, `catalog:validate`, deterministic catalog build + `--check`,
  site typecheck/build/test (60 tests + `verify_site`), legacy parity **8/8 scenarios / 92/92
  checks / 0 diffs**. Baseline Rust tests: 220 passed.
- New adversarial QA tests added: 33 active Rust/API/CLI tests (29 pass, **4 fail** proving one
  High finding), plus 6 UI tests, 9 website tests, and a static audit script. Total after adding:
  see "New tests" below.
- **One open High finding (H1)**: pre-existing symlinked directories inside a game folder let the
  engine write or delete files outside the game directory (overlay install/restore on
  `x64/default.archcfg`, overlay restore deletion through symlinked `el_overlay`, archive-mode
  loose files through symlinked `game/`, same class in legacy restore and archive backup dir).
  Four committed regression tests fail until fixed.
- No Blockers. Medium/Low findings and residual risks are listed below; none require product code
  changes outside A30 scope except H1.

## Findings (severity-ranked)

| ID | Severity | Area | Location | Finding |
|---|---|---|---|---|
| H1 | **High** | Engine path containment | `crates/ellinify-core/src/install.rs:768,1256,1659,1688-1694,1720-1742`, `legacy.rs:432-466`, `archive.rs:652,1200,781,321` | Symlinked parent directories inside the game folder escape the game directory for config writes, overlay-file deletion, archive loose-file writes, and archive backup writes. |
| M1 | Medium | Catalog cache | `crates/ellinify-api/src/service.rs:173-185,225,252,266`, `settings.rs:92-105` | Catalog cache is never keyed/checked against the configured catalog URL; after changing catalog URL (`--catalog-url`, env, `catalog_url_override`), the old URL's catalog is served as fresh `cache` and used for install/restore until manual refresh. |
| M2 | Medium | Legacy + app state | `install.rs:1845-1858,797-802,1861+`, `service.rs:631-654` | When both `_greek_mod_backup` and `_ellinify_backup` exist, status reports `legacy_installed` while `restore_mod` restores the app backup first, and install/repair is refused with `LEGACY_INSTALL_PRESENT` even though an app install exists. No data loss; inconsistent UX/behavior. |
| L1 | Low | Windows path safety | `crates/ellinify-core/src/fsutil.rs:160-166` | `safe_join` only rejects Windows drive prefixes in the first path component; `dir/C:evil` is accepted (on Windows `PathBuf::push` would replace the base). All current reachable callers reject `:` or check `path_is_within`, so defense-in-depth only. |
| L2 | Low | Restore reporting | `install.rs:1715-1768`, `dto.rs:179-186`, `messages_el.rs:203-208` | Modified overlay files left in place by restore are not exposed in `RestoreResultView`; `outcome:"restored"` + Greek message says the game is "as before" while a kept file remains (state then shows `foreign_overlay`). Legacy parity preserved; honesty/reporting gap (PLAN §5.7). |
| L3 | Low | Website request form | `website/src/scripts/requests.ts:63-79` | `isValidSteamUrl` accepts `http://` Steam links although the error copy and issue template say `https://` (link is only placed in an issue body). |
| L4 | Low | Manual folder path | `crates/ellinify-api/src/service.rs:293-313` | `set_manual_game_dir` stores the path string verbatim; relative paths are accepted and persisted relative to the process CWD (CLI `--game-dir ./game`), so later runs from another CWD fail. |
| L5 | Low | Archive manifest | `crates/ellinify-core/src/archive.rs:286-314` | `read_manifest_strict` checks only `manifest_version`/`tool`, unlike overlay path's `backup::validate_manifest`; path/backup fields are still guarded at use sites, but malformed hashes/entries are classified later rather than as `BACKUP_DAMAGED`, and symlinked `_ellinify_backup` is not rejected. |
| L6 | Low | UI focus | `src/components/ui/Dialog.tsx:94`, `docs/ux-audit.md` | Documented A22 limitation: closing install-success/restore dialogs after their trigger unmounted returns focus to `<body>` (not a regression). |

### H1 — Symlinked parents write/delete outside the game directory

- **Where:** config path is only `safe_join`-ed (no `path_is_within`/parent-dir check) in
  `install_overlay` (`install.rs:768`, written at `1256`), `restore_overlay`
  (`install.rs:1659`, written at `1688/1694`), and legacy restore (`legacy.rs:432`, written at
  `460/466`). `restore_overlay` removes `manifest.created` files via `safe_join` without a
  containment check (`install.rs:1720-1742`). Archive install scans/writes loose paths with
  `game_dir.join(rel)` (`archive.rs:652` → `1200`), and archive backup dir uses `backup_dir.exists()`
  (follows symlinks) + `write_manifest` (`archive.rs:781`, `321`). `path_is_within` itself works
  (tests pass); `security.md` claims this protection but these paths do not call it.
- **Repro (committed failing tests in `crates/ellinify-core/tests/qa_security.rs`):**
  1. `install_overlay_must_not_write_outside_game_dir_via_symlinked_parent`: game folder has
     `x64` → symlink to `outside/x64` containing `default.archcfg`; `install_overlay` returns
     `Ok(Installed)` and modifies `outside/x64/default.archcfg` (appends `..\el_overlay`).
  2. `restore_overlay_must_not_write_outside_game_dir_via_symlinked_parent`: after install, move
     real `x64` outside and symlink it; `restore_overlay` rewrites the outside config.
  3. `restore_overlay_must_not_delete_outside_game_dir_via_symlinked_overlay_dir`: after install,
     move `el_overlay` outside and symlink it; `restore_overlay` deletes the outside payload file.
  4. `install_archive_must_not_write_outside_game_dir_via_symlinked_loose_parent`: game folder has
     `game` → symlink to `outside/game` with loose payload files; `install_archive` overwrites them.
  Detection (`detect::validate_game_dir`) accepts such folders because markers resolve through the
  symlink, and `security.md` lists existing symlinked game-folder state as untrusted input.
- **Expected fix:** enforce real-path containment before every game-file read/write/delete:
  reject when `!path_is_within(game_dir, &path)` or when any existing parent component is a symlink
  (reuse `check_existing_parents`-style check / `symlink_metadata().file_type().is_dir()`), covering
  overlay config install/restore (`install.rs`), legacy config restore (`legacy.rs`), overlay
  created-file deletion (`install.rs`), archive loose-file plan/write (`archive.rs`), immutability
  of `_ellinify_backup` symlink in archive install/restore, and legacy/archive backup targets.
  Return `PAYLOAD_UNSAFE_PATH` / `OVERLAY_FOREIGN_FILES` / `BACKUP_DAMAGED` and leave files
  untouched. Keep the four QA tests; they pass once outside files are never modified/deleted.

### M1 — Catalog cache ignores configured catalog URL

- **Repro:** `#[ignore]` test `cached_catalog_from_a_different_url_is_not_served` in
  `crates/ellinify-api/tests/qa_api.rs`: write a cache via `settings::write_catalog_cache` with
  `meta.url = "https://old.example/catalog.json"`, then create a service targeting a different
  closed-port URL and call `get_app_state(default)`. Current result: `catalog.source == "cache"`,
  old games returned, no error. Same for `load_for_work()` (install/restore/check use stale old
  catalog).
- **Existing-test caveat:** `crates/ellinify-api/tests/service_catalog.rs:42-65` writes `meta.url`
  as `http://127.0.0.1:9/catalog.json` while targeting a different dead URL, so it relies on the
  current URL-agnostic behaviour; update it to use the same URL when fixing.
- **Expected fix:** make `read_cached_catalog(expected_url: &str)` (or cache lookup) return `None`
  when `meta.url != target_url`; optionally add freshness/TTL or mark stale when old. ~10 lines +
  test update. Note: cache is also served indefinitely as non-stale until an explicit refresh
  fails (documented offline-first behaviour; no auto-refresh in v1).

### M2 — Both legacy and app backups: state/restore disagree

- **Repro:** `#[ignore]` test `both_legacy_and_app_backup_state_agrees_with_restore_target` in
  `crates/ellinify-core/tests/qa_engine.rs`: install app overlay, then add a valid
  `_greek_mod_backup/manifest.json` (legacy overlay). `detect_install_state` returns
  `legacy_installed` (legacy checked first), but `restore_mod` / `service.restore_mod` sees
  `_ellinify_backup` and restores the app install (`kind:"app"`); the returned state is still
  `legacy_installed`. Also `install_overlay` refuses repair/update with `LEGACY_INSTALL_PRESENT`
  because a legacy dir exists, even with a valid app backup.
- **Expected fix:** use one precedence everywhere (prefer app backup in state too, or flag the
  conflict as `backup_damaged`/explicit refusal) and align `install_overlay` preflight; or document
  and refuse restore with `RESTORE_REFUSED` when both exist. Safe either way; no data loss observed.

### L1..L6 notes

- **L1:** `#[ignore]` test `safe_join_rejects_drive_prefix_in_any_component` in
  `qa_security.rs`; fix is one line: apply `is_drive_prefix` to every component.
- **L2:** existing test `restore_leaves_modified_overlay_file_in_place` shows the core behavior;
  add `keptFiles` (or detail) to API/UI or adjust `restore_message` when `kept_files` non-empty.
  Note legacy parity intentionally reports exit 0 restored with the kept file printed to stdout.
- **L3:** reject `http:` in `isValidSteamUrl` (accept `https:` only) or update copy.
- **L4:** normalize/canonicalize (or require absolute) manual path before persisting.
- **L5:** call `backup::validate_manifest` from archive manifest load (entry paths already support
  backslash in `validate_manifest`) and reject symlinked `_ellinify_backup` via `symlink_metadata`.
- **L6:** documented limitation; no action required for v1, optional focus fallback to `<main>`.

## Verified PASS (independent checks)

- **Gates:** `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`;
  `bun run typecheck`; `bun run test:ui` (baseline 264 + 6 QA = 270); `bun run test:scripts`
  (47 at audit start, 53 at final run);
  `bun run build:web`; `bun run payloads:verify` (6); `bun run catalog:validate`;
  `catalog:build --site-url http://127.0.0.1:8787` + `--check`; `bun run site:typecheck`;
  `site:build`; `site:test` (60 baseline + 9 QA + `verify_site`); parity harness `--no-build`
  8/8 scenarios, 92/92 checks, 0 diffs. `bun install --frozen-lockfile` (no changes).
- **Engine/security:** zip-slip variants/backslash/absolute/drive/symlink/special entries/duplicate
  entries/>256 entries/>200 MiB/per-file hash+size/missing+extra files rejected with staging
  cleanup (existing `payload_*` tests reviewed and re-run; QA added catalog-level cases); atomic
  writes; rollback exact tree after injected failures at every stage; tampered backup file,
  tampered manifest paths/hashes/unknown fields → `BACKUP_DAMAGED` with zero game changes;
  duplicate/case/whitespace marker variants normalized to one canonical line; restore byte-identical;
  interrupted manifest → `interrupted`, install refused, restore recovers; backup dir without
  manifest and foreign overlay without manifest classified/refused safely; LF-only/missing archcfg
  refused untouched; read-only dir `GAME_DIR_NOT_WRITABLE` untouched; legacy archive manifest
  detected and `RESTORE_REFUSED` with zero changes; final overlay symlink and symlinked
  `el_overlay`/config file rejected; archive overlay/archive mode conflicts refused both ways with
  files preserved; tampered archive backup refused; tampered archive target detected.
- **Catalog:** remote catalog `file://`/`ftp://`/`javascript:`/`data:` payload URLs rejected and not
  cached (core + HTTP API service); local catalog allows `file://`; bad sha/size/empty files,
  traversal/backslash/absolute/drive recipe paths, wrong config line/path, `require_crlf:false`,
  missing recipe payload file, duplicate ids/dests, unknown fields, malformed JSON, non-UTF-8
  response, `app_min_version` newer (`CATALOG_UNSUPPORTED_VERSION`) and non-semver/oversized
  (`CATALOG_INVALID`) all rejected.
- **API/CLI contracts:** DTO camelCase field names match `src/lib/contracts.ts` (existing
  `dto_contract` + QA runtime JSON key assertions for state/install/restore/error and all mock
  scenarios); all 27 error codes identical across core/api/TS/i18n with Greek messages +
  retryable flags; progress phases monotonic, percent 0→100, downloaded bytes monotonic ≤ total,
  ends `done`; failed installs emit `failed` at last percent; unsupported platform reported/refused;
  corrupt settings quarantined (bytes preserved) and corrupt cache ignored; error shapes serialize
  `{code,message,detail,retryable}`; CLI `--json` stdout is pure JSON (progress only on stderr),
  errors leave stdout empty, exit codes 0/2/3 correct, read-only dir refused.
- **UI:** hostile `<img onerror>`/`<script>` strings in catalog title/summary/notes/changelog/
  check details/messages/errors render as literal text in library and game pages; no injected
  elements or handlers; no `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function` in product
  sources; `main.tsx` wires `AppStateProvider`; mock adapter matches DTO shapes/enums across all 12
  scenarios and emits valid progress events; dialog keyboard trap/focus/Esc, `aria-live`, labels,
  contrast, Greek-only UI verified by existing tests (reviewed, not modified).
- **Tauri static review (cannot compile locally — no pkg-config/webkit2gtk, reproduced):**
  `cargo metadata --offline` OK; 9 command names/args match `api.ts`/`contracts.ts` exactly
  (camelCase), `install-progress` event name matches; `core:default` + `dialog:allow-open` only;
  opener used only from Rust (no JS permission); CSP `default-src 'self'`, no `unsafe-eval`,
  `connect-src` includes `ipc:`/`http://ipc.localhost`; icons exist; bundle targets valid
  (`deb/rpm/appimage/nsis`); NSIS `installMode: currentUser`; `ellinify_lib` matches `main.rs`;
  `src-tauri` excluded from root workspace with own lockfile; plugin APIs (`dialog::init`,
  `opener().open_path`, `log::Builder` targets/rotation/level) checked against cached crate
  sources (tauri 2.13.1, plugins dialog 2.9.0, opener 2.7.3, log 2.10.2) — no compile blockers
  found; optional args are `Option<T>` and Tauri 2 deserializes missing keys to `None`.
  `cargo check --manifest-path src-tauri/Cargo.toml --offline` fails only at `glib-sys`'s missing
  `pkg-config`, before compiling shell code (environment limit, CI covers).
- **Windows/cross-platform review:** no un-gated `std::os::unix` outside `#[cfg(unix)]` tests;
  `winreg` gated by target dep + `#[cfg(windows)]`; paths handled via `Path`/`PathBuf` with POSIX
  relative path strings split on `/`; `safe_join` drive-prefix gap is L1; Windows path key
  normalization/dedupe present in detect; tests for injected Windows env/registry pass. No compile
  blockers found statically; no real Windows execution possible here.
- **Website:** built pages `lang="el"`, skip links/landmarks, no external scripts/styles/fonts, no
  braces/undefined placeholders, only local assets; catalog copy byte-identical to `dist` catalog;
  download links resolve to `dist/downloads` zips matching catalog sha256/size and ZIP magic;
  request form markup + noscript fallback + local script; GitHub issue URL uses `URLSearchParams`
  (hostile title/notes fully percent-encoded, no raw `< > " ' #`), non-Steam/javascript/userinfo/
  spoofed-host links rejected; issue template YAML parses with required fields/checkboxes and no
  placeholder domain; credits/notices mention DejaVu/Bitstream Vera/Commissioner/GFS Didot OFL/Monolith/Warner/Valve
  and match `THIRD_PARTY_NOTICES.md`; no secrets/keys in sources or workflows (release workflow
  uses no repository secrets).
- **Docs spot-check:** README/architecture/CLI/security/testing/tauri/parity claims match code
  except security.md's symlinked-parent containment claim (see H1) and archive/legacy exceptions.
  `flate2` direct dep was added in wave 3 (documented in `evidence/A11.md` as pre-approved; PLAN
  §4.5 list not updated — informational).

## Residual risks / limitations (not findings)

- Unsigned Windows NSIS/Linux bundles; placeholder domain/repo/download URLs and pending in-game
  confirmation are documented operator TODOs (PLAN §9). Not verified on real game installs.
- Remote catalog payload URLs may be plain `http://` and may target private/loopback hosts
  (`catalog.rs:594-620`); contract-permitted and hash-verified, but SSRF/downgrade risk remains
  if a trusted catalog is compromised. Catalog/payload HTTP clients follow up to 5 redirects without
  re-validating scheme/host/credentials on each hop (`service.rs:1077-1088`, `payload.rs:207-220`);
  fixable with a custom redirect policy (LOW/defense-in-depth).
- Catalog cache has no TTL: stale served as fresh until a refresh failure or URL change fix (M1).
- Local catalog files (`--catalog-file`) and local settings/env overrides are trusted local input
  (documented); `file://` payloads accepted there by design.
- TOCTOU races with concurrent local writers remain (documented); app runs with user privileges
  (elevated manual Windows session inherits admin, documented).
- Legacy archive-mode restore remains refused by design; archive mode is SoM-only.
- Tauri native compile/bundling and Windows runtime were not executed locally; CI `tauri` job is
  the first real compile.
- Mock mode can be forced inside Tauri via `?mock=1` or localStorage `ellinify.mock=1`
  (`src/lib/api.ts:63-81`); harmless in the packaged app (no address bar/localStorage writer), but
  worth remembering in operator diagnostics.
- `bun test` website tests assume `site:test` just rebuilt `dist`/catalog (matches script flow).

## New tests (owned by A28)

| Path | Tests | Result |
|---|---|---|
| `crates/ellinify-core/tests/qa_security.rs` | 7 (4 High-finding failures, 2 pass, 1 ignored Low L1) | 2 pass / **4 fail** (H1) / 1 ignored |
| `crates/ellinify-core/tests/qa_catalog.rs` | 6 | 6 pass |
| `crates/ellinify-core/tests/qa_engine.rs` | 10 (9 pass, 1 ignored Medium M2) | 9 pass / 1 ignored |
| `crates/ellinify-core/tests/qa_archive.rs` | 4 | 4 pass |
| `crates/ellinify-api/tests/qa_api.rs` | 6 (5 pass, 1 ignored Medium M1) | 5 pass / 1 ignored |
| `crates/ellinify-cli/tests/qa_cli.rs` | 3 | 3 pass |
| `src/test/qa_ui.test.tsx` | 6 | 6 pass |
| `website/tests/qa_site.test.ts` | 9 | 9 pass |
| `scripts/qa/static_audit.ts` | 57 static checks | PASS |

Run: `cargo test --workspace --locked`; `bun run test:ui`; `bun run site:test`;
`bun run scripts/qa/static_audit.ts`. The 4 failing tests are intentional regression proofs for H1
and become green when H1 is fixed; the 3 ignored tests document L1, M1, M2 (un-ignore after fix).

## Acceptance matrix (PLAN §8)

| Item | Status | Evidence |
|---|---|---|
| `bun install --frozen-lockfile` | PASS | `evidence/qa/bun-install.txt` (no changes) |
| `bun run typecheck` / `site:typecheck` | PASS | `evidence/qa/final-gates.txt` |
| `bun run test:ui` | PASS | 270 passed (264 baseline + 6 QA) |
| `bun run test:scripts` | PASS | 53 pass (47 baseline + concurrent A29 tests) |
| `payloads:verify`; index matches legacy hashes | PASS | 6 pass (`import_legacy.test.ts` verifies committed zips/index/legacy) |
| `catalog:validate`; deterministic build + website copies | PASS | build + `--check` exit 0 |
| `site:build` + `site:test` | PASS | Astro build + 69 website tests (60+9) + `verify_site` green |
| `cargo fmt --all --check` | PASS | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | PASS | exit 0 (after QA test lint fix) |
| `cargo test --workspace` (core, api, cli, real-payload E2E) | **FAIL (expected)** | `--no-fail-fast`: 38 suites, 249 passed / 4 failed (only the new H1 regression tests) / 3 ignored; all 220 baseline tests + 29 new QA tests pass |
| CLI real-payload E2E fake SoM/SoW overlay, SoM archive, legacy restore | PASS | `ellinify-cli/tests/cli.rs` + QA `qa_cli.rs` |
| Legacy parity report all scenarios PASS | PASS | fresh run 8/8, 92/92, 0 diffs |
| `docs/qa-report.md` has no open Blocker/High; `docs/resolution-log.md` maps fixes | **RESOLVED (A30)** | H1/M1/M2/L1–L6 fixed or accepted/documented; [`resolution-log.md`](resolution-log.md); final `cargo test` 267 passed / 0 failed / 0 ignored |
| `VERIFICATION.md` + `STATUS.md` honest + operator TODOs | **DONE (A30)** | Final 20/20 PASS addendum + honest limits in `VERIFICATION.md`; `STATUS.md` final status |
| Git status clean at final commit, evidence committed, generated dirs ignored | PENDING (coordinator) | Only intended new files/evidence; generated dirs ignored |
