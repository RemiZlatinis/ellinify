# Security Policy

Ellinify modifies files inside game folders. Safety is the product, so security and data-loss
reports are taken seriously.

## Reporting a vulnerability

Please report vulnerabilities **privately** through GitHub's private vulnerability reporting:
<https://github.com/RemiZlatinis/ellinify/security/advisories/new>. If private reporting is
unavailable to you, email the maintainer at `remizlatinis@gmail.com` instead of opening a public
issue with exploit details.

Include:

- affected version/commit and platform (Windows/Linux);
- steps to reproduce, ideally with a minimal fake game tree or catalog (never include real game
  files or personal paths);
- impact and any suggested fix.

Do **not** include secrets, tokens, or personal data. Please allow time for a fix and coordinated
disclosure before publishing details. There is no bug bounty.

## Scope

**In scope:**

- `crates/ellinify-core`, `crates/ellinify-api`, `crates/ellinify-cli`, `src-tauri`, `src/`,
  `scripts/`, `catalog/` schemas and build pipeline, and the static `website/`.
- Safety invariants: path traversal, zip-slip/symlink/zip-bomb extraction, payload/catalog hash
  checks, backup/manifest integrity, restore data loss, atomic writes/rollback, URL scheme rules,
  arbitrary file writes, command/argument injection, XSS in catalog/website content, secret or
  telemetry leaks.

**Out of scope:**

- The real games, their files, or third-party fan-patch packages/legacy scripts themselves.
- Attacks that require the user to run a malicious local catalog file (`--catalog-file`) or edit
  their own app settings/logs; those are documented as trusted local input.
- Issues in dependencies without a concrete impact on Ellinify (report upstream, but tell us).
- Social engineering, physical access, or unsupported OSes.

## Supported versions

Pre-1.0: only the latest app release (currently `0.1.x`; catalog mod versions are synced
automatically from the language-pack releases) and `main` receive security fixes. Older builds,
unsigned third-party rebuilds, and modified catalogs are unsupported.

## Design security model (summary)

Full threat model and protections: [`docs/security.md`](docs/security.md).

- **Backup before write.** No game file is touched before `_ellinify_backup/manifest.json` and the
  original file backup exist and verify. All writes are atomic (temp file in the same directory +
  fsync + rename), and installed/restored content is hash-verified.
- **Everything hashed.** Catalog payload zip, each extracted payload file, installed overlay files,
  backup files, and config original/installed bytes are checked with SHA-256 and size.
- **Path safety.** All relative paths are validated; zip extraction rejects absolute paths, `..`,
  backslashes/drive prefixes, symlinks/special files, duplicate names, >256 entries, and >200 MiB
  uncompressed; writes must stay inside the game directory via `safe_join`/`path_is_within` and
  `safe_game_file_path` (symlinked parents rejected). Overlay destinations are restricted to
  `el_overlay/`.
- **Catalog and URL rules.** Built catalogs are schema-validated in Rust and TypeScript
  (including unique styles and per-style recipe files). The default catalog is
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (mirrored as the GitHub Releases asset
  `RemiZlatinis/ellinify/releases/download/catalog/catalog.json`); remote catalogs require
  `https://` (plain `http://` only for loopback dev hosts) and may only reference `http(s)` payload
  URLs (current mods point at pinned GitHub Releases assets in their independent mod repos);
  `file://` payloads are allowed only for local catalog files/CLI/tests. Catalog fetches are
  size-, timeout-, and redirect-limited; payload hashes/sizes are verified before install.
- **Refuse, don't destroy.** Damaged backups, foreign overlay files, LF-only configs, missing
  `x64/default.archcfg`, legacy installs, and interrupted installs are refused with clear error
  codes. Restore removes only files whose hash still matches; other edits are preserved and the
  backup is kept (`partial`).
- **Least privilege, no telemetry.** No accounts, analytics, cookies, or secrets. The Tauri
  frontend gets only the typed command surface (no arbitrary file paths); `open_known_path` opens
  only backend-resolved app/game/backup directories. Network access is limited to catalog and
  payload downloads. Logs contain paths and hashes, never file contents.
- **Windows elevation.** The app never auto-elevates. Protected folders fail with
  `GAME_DIR_NOT_WRITABLE` and a Greek hint to run as administrator or pick a writable folder.
  Current 0.1.x releases are unsigned (SmartScreen warning expected; code signing is a future
  step).

Residual risks (unsigned binaries, running as administrator, local catalog override, game updates
reverting edits, manual Windows 10/11 QA still pending) are listed in
[`docs/security.md`](docs/security.md). In-game confirmation was done manually by the operator on
real games; automated tests use fake game folders only.
