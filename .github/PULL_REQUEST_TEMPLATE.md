## Summary

<!-- What changed and why? Link the issue (e.g. Fixes #123) or the game request. -->

## Type of change

- [ ] Bug fix
- [ ] Feature / behavior change
- [ ] Refactor, docs, tests, or tooling
- [ ] Catalog or localization change (game, mod, payload, styles, credits)
- [ ] CI, release, packaging, or website

## Safety, contracts, and copy

- [ ] I read `CONTRIBUTING.md`, `AGENTS.md`, and `PLAN.md` §4–§5 (and `docs/contracts.md` when behavior changes); contracts, error codes, and DTOs stay intact or are updated together with Rust, TypeScript, docs, and tests.
- [ ] Safety invariants are preserved: backup + manifest verify before any game-file write; atomic temp+fsync+rename writes; SHA-256 hashes for payloads, extracted files, overlay files, backups, and config states; zip-slip/symlink/limit validation; byte-identical restore (or `partial` that keeps user edits and the backup); refuse damaged backups, foreign overlay files, legacy installs, LF-only configs, and missing `x64/default.archcfg` instead of silently fixing.
- [ ] No real Steam/game directories, game files, secrets, tokens, or personal data were touched or included; tests use temp dirs and fake fixtures only.
- [ ] No generated output or payload zips are committed (`dist/`, `node_modules/`, `target/`, `website/dist/`, `website/public/catalog/`, `website/public/downloads/`, `website/src/generated/`, `catalog/payloads/*.zip`).
- [ ] User-visible copy (app, website, issue templates) is Greek and follows `docs/ux-copy.md`: monotonic Greek, informal «εσύ», «» quotes, Greek punctuation, verb buttons, honest limitations (English voice stays, Steam language English, in-game confirmation status).
- [ ] Catalog/payload changes keep provenance, compatible licenses, credits/third-party notices, and versioned archive names (`docs/catalog-authoring.md`); I did not replace bytes under an existing payload archive name, commit community uploads/game files, or touch the read-only legacy repo / mod repo checkouts.
- [ ] N/A where a checklist item does not apply.

## Tests and evidence

Paste the real commands and results (pass/fail counts). Run `bun run check` for the full local gate; run the layers you touched while iterating.

- [ ] `bun run check` — full local gate (Rust fmt/clippy/tests, app typecheck/UI tests/build, script tests, catalog validate/build, payload verify, site typecheck/build/test)
- [ ] `cargo test --workspace --locked` — Rust core/api/cli changes
- [ ] `bun run typecheck`, `bun run test:ui`, `bun run build:web` — app changes
- [ ] `bun run test:scripts` and `bun test scripts/ci` — scripts, catalog/payload tooling, or workflow/issue-template changes
- [ ] `bun run payloads:verify` and `bun run catalog:validate` — catalog or payload changes
- [ ] `bun run site:test` — website, request flow, or catalog changes
- [ ] `bun run scripts/release/verify_rc.ts` — release-gate or packaging changes

**Commands run and results:**

```text
(paste commands → pass/fail + counts)
```

**Evidence:** `evidence/<id>.md` (short summary with commands, real pass/fail counts, and limitations)

**Not verified / limitations:** <!-- e.g. Tauri native build, Windows runtime/NSIS, real game launch, in-game confirmation, live deploy; state honestly what could not be verified here -->
