# Contributing to Ellinify

Thanks for helping. Ellinify is a small, safety-focused project: installs must be verifiable,
restores must not lose user data, and the Greek copy must stay plain and honest. Read
[`AGENTS.md`](AGENTS.md), [`PLAN.md`](PLAN.md) §4–§5, and [`docs/contracts.md`](docs/contracts.md)
before changing behavior.

## Setup

Requirements: **Bun 1.4.3**, **Rust stable** with `rustfmt` and `clippy` (rustup), and — only for
native desktop builds — Tauri v2 system dependencies (see the README quickstart and
[`docs/ci.md`](docs/ci.md)). Use Bun, not npm/yarn.

```bash
bun install --frozen-lockfile
PATH="$HOME/.cargo/bin:$PATH" cargo test --workspace --locked
bun run typecheck
bun run test:ui
bun run test:scripts
```

The Tauri shell (`src-tauri`) stays excluded from the root Cargo workspace and is not compiled
by `bun run check`; compile it only with the native dependencies listed in the README
quickstart — CI also checks it on Linux and Windows. Earlier 0.1.x Linux AppImages were
smoke-tested locally under Xvfb with a fake Steam home and the live catalog (see
`evidence/appimage-release.md`); current release assets are built by the tag-triggered release
workflow. Windows paths/registry code is tested with injected environments only. Never modify
the independent mod repository checkouts (used read-only by the parity harness), any real
Steam/game folder, or the old legacy monorepo.

## Workflow

1. Open or pick an issue; keep changes small and focused.
2. Add or update tests for the behavior you change (see [`docs/testing.md`](docs/testing.md)).
3. Run the relevant layer tests while working, then the full local gate before opening a PR:

   ```bash
   bun run check
   ```

   `check` runs `payloads:fetch` (downloads v0.2.0 zips from the mod repos' GitHub Releases),
   `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, app typecheck/tests/build, script tests, catalog validation/build,
   payload verification, and website typecheck/build/test. Run `bun test scripts/ci` when touching
   workflows or scripts, and `bun run scripts/release/verify_rc.ts` for the full release gate.
4. Describe what changed, why, and which commands you ran in the PR. State clearly what could not
   be verified (for example Tauri native build, Windows runtime, real game launch).
5. Do not commit generated output (`dist/`, `node_modules/`, `target/`, `website/dist/`,
   `website/public/catalog/`, `website/public/downloads/`, `website/src/generated/`), secrets, or
   personal data.

No DCO or CLA is required. By contributing you agree your contribution is licensed under the
project's MIT license (see [`LICENSE`](LICENSE)).

## Code style

**Rust (`crates/`)**

- `rustfmt` clean; `clippy -D warnings` with no `unsafe`, no `unwrap()`/`expect()` on user/input
  paths in non-test code.
- `thiserror` errors mapped to the contract codes in `crates/ellinify-core/src/error.rs` and
  `docs/contracts.md`. Do not add codes without updating contracts, tests, and Greek copy.
- All game-relative paths go through `fsutil::safe_join` / `path_is_within`; game file writes use
  atomic temp+rename; hash and verify anything written or restored.
- `ellinify-core` stays pure (no Tauri, no async runtime); app-facing logic and DTOs live in
  `ellinify-api`. Keep Windows-specific code under `#[cfg(windows)]` and injectable for tests.
- Comments are minimal and explain *why* only.

**TypeScript / React (`src/`)**

- Strict TypeScript; no `any` (use `unknown` + narrowing); DTOs mirror `src/lib/contracts.ts`
  and Rust camelCase serde exactly.
- All user-visible copy is Greek and lives in `src/i18n/el.ts` or a feature's `copy.ts`; no
  hardcoded strings in JSX, no English UI text. Follow [`docs/ux-copy.md`](docs/ux-copy.md):
  monotonic Greek, informal «εσύ», «» quotes, verb buttons, honest limitations.
- Accessible markup: labels, roles, focus management, keyboard support. No
  `dangerouslySetInnerHTML`; no UI/CSS libraries beyond the existing deps and design tokens.
- Tests use Vitest + Testing Library and the in-memory mock adapter (`src/lib/api.mock.ts`).

**Astro website (`website/`)**

- Static output only (`output: "static"`, Greek `<html lang="el">`), semantic HTML, no hydration
  framework or external CDNs. Vanilla JS only for the menu, the download platform selector, and
  the game-request form.
- All copy Greek, matching `docs/ux-copy.md`; links use trailing slashes. After adding/changing
  pages run `bun run site:test` (includes `website/scripts/verify_site.ts`).
- Generated catalog/download copies under `website/public/` and `website/src/generated/` are
  build outputs; never edit them by hand.

## Catalog and localization contributions

The catalog is **author-curated**. The project does not accept community uploads, third-party mod
mirrors, or game files.

- **Game requests** are proposals, not promises: use the website request page (`/requests/`, via
  GitHub issue form) or `.github/ISSUE_TEMPLATE/game-request.yml`. Text localizations only; the
  English voice stays.
- **Catalog changes** (new game/mod, payload version, styles, notes, credits) follow
  [`docs/catalog-authoring.md`](docs/catalog-authoring.md) and must pass
  `bun run payloads:fetch`, `bun run payloads:verify`, `bun run catalog:validate`, and
  `bun run site:test`. Do not replace bytes under an existing payload archive name; publish a new
  versioned GitHub Release asset in the mod repo and bump the catalog mod version/payload metadata.
- **Payload provenance**: only redistribute translation data and rebuilt fonts with documented
  provenance and compatible licenses. Credits and third-party notices are required; no game files,
  no unlicensed assets, no game art or logos. Current payload zips live in the independent mod
  repositories (`RemiZlatinis/shadow-of-mordor-greek-language-pack`,
  `RemiZlatinis/shadow-of-war-greek-language-pack`).
- **Do not commit** `catalog/payloads/*.zip` (gitignored) or edit the downloaded zips by hand.
  `bun run payloads:fetch` downloads them from the mod repos' GitHub Releases; pin/update archive
  and file hashes in `scripts/payloads/fetch.ts` (`PAYLOAD_SOURCES`) and
  `catalog/payloads/index.json` together, then verify with `bun run payloads:verify`.
- New install layouts (files outside `el_overlay/`, different config files/strategies, other
  archive formats) require Rust engine work and contract changes; the current recipe support is
  documented in `docs/catalog-authoring.md`.

## Security

Do not open public issues with vulnerability details. Follow [`SECURITY.md`](SECURITY.md).
Reports about safety invariants (path traversal, zip extraction, backup tampering, restore data
loss, catalog URL rules) are highest priority.

## Docs and evidence

- Owned docs live in `docs/`; link rather than duplicate binding contracts.
- Each workstream adds a short `evidence/<id>.md` with commands run, pass/fail counts, and honest
  limitations. Keep evidence small text; generated output stays gitignored.
- Update docs when behavior, commands, schemas, or paths change. Validate relative links and code
  fences.
