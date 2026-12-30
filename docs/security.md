# Security model

Ellinify writes into game installation folders and downloads translation payloads, so the
security model is built around three questions: *can a malicious catalog/payload trick the app
into writing outside the game folder or destroying files?*, *can a failed or hostile input cause
data loss?*, and *what data leaves the machine?* This page documents the current implementation;
report vulnerabilities privately per [`../SECURITY.md`](../SECURITY.md).

## Assets and trust boundaries

- **Protected assets:** the user's game files (`x64/default.archcfg`, overlay/archive targets),
  the backup `_ellinify_backup` (and legacy `_greek_mod_backup`), user app data
  (`settings.json`, catalog cache, payload cache, logs).
- **Trusted:** the Ellinify binaries and bundled UI; the user's own catalog URL override / local
  catalog file / environment variables; OS filesystem permissions.
- **Untrusted input:** everything fetched over the network (catalog JSON, payload zip), catalog
  and payload contents (URLs, paths, hashes, strings rendered in UI/website), zip archives, and
  existing game-folder state (foreign files, tampered backups, symlinks, modified configs).

The engine is pure Rust (`ellinify-core`); `ellinify-api` is a sync service without Tauri imports;
`src-tauri` is a thin shell. There is no server, no account system, no database.

## Threat model and protections

### Malicious or tampered catalog

- **Catalog URL rules** (`ellinify-api::service::validate_catalog_url`): remote catalog URLs must
  be `https://`; plain `http://` is allowed only for `localhost`, `127.0.0.1`, `::1` (dev/tests);
  credentials in URLs are rejected; only `http`/`https` schemes are fetched. Local catalog files
  are available only through the internal CLI `--catalog-file` and test/dev paths — the desktop UI
  has no file-picker for catalogs.
- **Fetch limits:** blocking reqwest with rustls, connect/request timeouts, max 5 redirects,
  `no_proxy`, 10 MiB response cap, UTF-8 required.
- **Catalog validation in Rust** (`catalog.rs`): schema version `1`; `app_min_version` must be
  ≤ current app version; `site_url` must be absolute http(s); unique game/mod ids; mod belongs to
  its game; payload sha256 format, size > 0, files non-empty with safe flat names; recipe paths
  safe POSIX relative paths without `..`/backslash; unique style ids and valid style file sets;
  config path/line rules; compatibility archive files present in the payload for the style.
- **Payload URL rules:** remote catalogs may reference only `http(s)` payload URLs with a host;
  `file://` payload URLs are accepted only when the catalog itself was loaded from a local file
  (`CatalogOrigin::LocalFile`, used by CLI/tests). Other schemes are rejected. The build pipeline
  preserves source `payload.url` (current v0.2.0 mods point at immutable GitHub Releases assets in
  `RemiZlatinis/shadow-of-mordor-greek-language-pack` and `RemiZlatinis/shadow-of-war-greek-language-pack`)
  or falls back to `${site_url}/downloads/<archive>`; it rejects non-http(s) payload URLs in built
  catalogs. The catalog itself is served over HTTPS at
  `https://ellinify.remiservices.uk/catalog/v1/catalog.json` and mirrored as the `catalog.json`
  asset on the Ellinify `catalog` GitHub Release.
- **Failure isolation:** `get_app_state` never throws for catalog network errors; it reports
  `catalog.error` and falls back to the cached catalog marked `stale` when available. The cache is
  keyed by normalized catalog URL: a cache written for a different URL is ignored and not served
  (fetch is attempted; failure reports no cache/error). Install operations fail closed if no valid
  catalog is available.

### Malicious payload archive

- **Whole-archive verification:** payload zip download/cache requires expected size and SHA-256
  (`payload.rs`); cached files are re-verified and deleted if corrupt. Downloads stream to a temp
  file in the cache directory, reject overlength/truncated content, and are persisted atomically.
  Only `http`/`https` (rustls, redirect limit 5, no proxy, `Accept-Encoding: identity`, 15s connect /
  60s request defaults) or `file://` (local catalog/CLI/tests) are supported.
- **Safe extraction** (`extract_payload`) into a fresh temp staging dir:
  - rejects >256 entries and >200 MiB uncompressed total (both declared and actual sizes counted);
  - rejects non-UTF-8 names, empty names, NUL, absolute paths, `..`/`.` segments, backslashes,
    drive prefixes, duplicate normalized names, unexpected extra files, and missing expected
    files;
  - rejects symlinks and special Unix file modes (`validate_entry_type`);
  - requires every extracted file to match the catalog's per-file size and SHA-256, and verifies
    the staging file stays under the staging directory;
  - staging directories are removed on drop/cleanup.
- **Post-extraction checks:** core re-validates the payload spec structure and every staged
  payload file's size/SHA-256 before planning any game writes; recipe payload references must
  exist in the spec.

### Path traversal and writes outside the game folder

- `fsutil::safe_join(root, rel)` rejects empty paths, NUL, leading `/`, backslashes, empty/`.`/`..`
  components, and Windows drive prefixes in **any** component; all recipe, backup, and archive
  entry paths go through it.
- `fsutil::path_is_within(root, path)` combines lexical normalization and canonicalized
  existing-ancestor checks so symlinked parents cannot escape a root. `fsutil::safe_game_file_path`
  is enforced before every game-file read/write/delete: existing parent components must be real
  directories (symlinks rejected) and their resolved paths must stay within the canonical game
  root. It covers overlay config/overlay-file install and stale removals, check/config reads,
  overlay restore config writes and created-file deletion, legacy restore config/created paths and
  backup paths, archive loose-file scan/writes, archive backup files, and archive restore targets.
  A symlinked parent or escaped path returns `PAYLOAD_UNSAFE_PATH` (or `OVERLAY_FOREIGN_FILES` /
  `BACKUP_DAMAGED` where the flow classifies foreign/damaged structures) before any outside file is
  read/written/deleted. Overlay destination parents must be real directories; overlay final
  components must be regular files (not symlinks).
- `_ellinify_backup` and `_greek_mod_backup` directories/manifests are inspected with
  `symlink_metadata`; symlinked backup directories/manifests are rejected (`BACKUP_DAMAGED`).
- Recipe destinations for overlay installs **must** start with `el_overlay/`; config line path is
  restricted to `x64/default.archcfg` and the marker line to `..\el_overlay` (or `../el_overlay`).
- Writes happen only in the game directory (`el_overlay/`, `x64/default.archcfg`,
  `_ellinify_backup/`, archive target files) and app directories (config/cache/logs resolved by
  `paths.rs`). `open_known_path` in the app accepts only a closed enum of known directories;
  the frontend cannot pass arbitrary paths to open. The folder picker returns a directory path,
  which is validated by the backend as a game folder before use; manual paths are canonicalized
  (absolute normalized paths) before storage.
- Archive mode scans `*.arch05` up to depth 3, skips backup/overlay directories and symlinks, and
  rejects unsafe loose paths/parents/targets. Archive manifests are validated with the same strict
  `backup::validate_manifest` as overlay manifests. LTAR parsing bounds-checks tables/chunks and
  errors on malformed data; patched archives are verified by re-reading before the atomic rename.

### Backup tampering and restore safety

- **Backup before modify:** the original file(s) are copied atomically into `_ellinify_backup/files/...`
  with hash verification, and `manifest.json` (`status: "installing"`) is written, re-read, and
  verified before any game file changes. Overlay restore verifies the manifest and all backed-up
  files first; failure returns `BACKUP_DAMAGED` without touching game files.
- **Manifest validation** (`backup::validate_manifest`): strict schema, known tool/version, safe
  relative paths for all recorded paths/backup entries, valid SHA-256 strings, archive entry paths
  validated (allowing LTAR backslash paths), no unknown fields. Archive mode uses the same
  validator. Legacy manifests are separately validated (`legacy.rs`: known tools, modes, safe
  paths/hashes).
- **Pristine backup preservation:** update/repair never overwrites the original backup bytes;
  if other edits changed the config outside Ellinify, the old backup is moved aside to
  `_ellinify_backup.superseded-*` and a new pristine backup is taken.
- **Non-destructive restore:** restore writes original config bytes only when current bytes
  match the recorded original or installed hash; otherwise it strips only marker line(s), keeps
  other edits, keeps the backup, and reports `partial`. Created overlay files are deleted only if
  their SHA-256 still matches; modified files are kept and exposed in `RestoreResultView.keptFiles`
  with a Greek message/UI warning that does not claim the game is fully back to its previous state
  (legacy outcome semantics stay `restored` when config was untouched). Archive restore verifies
  backups and restores from them atomically (matching legacy archive behavior of overwriting
  tampered targets from the verified backup).
- **Refusals:** damaged backup, foreign overlay files, symlinked/escaping game paths, LF-only
  configs, missing archcfg, legacy install present (when no valid app backup exists), interrupted
  install (`status: installing`), wrong game/mode backup, or non-regular config/target files return
  explicit error codes instead of "fixing" data silently. When both a valid `_ellinify_backup` and
  a legacy `_greek_mod_backup` exist, the app backup consistently takes precedence in state,
  install, and restore; the legacy folder is preserved.
- **Rollback:** overlay install keeps an in-memory journal of prior bytes and applied writes,
  rolls back config/overlay/stale-removal/backup changes on failure, and leaves the manifest
  `installing` if rollback itself fails so restore can recover. Archive install rolls back
  modified archives/loose files from backup and restores/removes the backup folder; interrupted
  rollback leaves the manifest `installing` for restore.

### Atomic writes and integrity

- `fsutil::atomic_write_bytes` creates a unique temp file in the same directory, writes and
  `sync_all`s, preserves permissions best-effort, renames over the target, and fsyncs the directory
  best-effort; temp files are cleaned on failure. Archive patches use a same-directory temp file
  and verified atomic rename. Every written file is re-hashed/verified. All payload, backup,
  overlay, config original/installed, and archive/entry content is hashed with SHA-256.

### Least privilege and isolated UI shell

- Tauri v2 shell (`src-tauri/`): `capabilities/default.json` grants only `core:default` and
  `dialog:allow-open` to the `main` window. Plugins are dialog, opener (used from Rust after
  backend resolution of a known path), and log. Commands delegate to `AppService` on
  `spawn_blocking`; a global `InstallLock` allows only one install at a time. Errors are returned
  as `ApiError` JSON.
- `tauri.conf.json` sets a restrictive CSP (`default-src 'self'`, no remote scripts/styles/frames;
  styles allow `'unsafe-inline'` for the bundled UI; IPC sources limited), separate dev CSP.
- The frontend has no arbitrary filesystem/network/shell APIs; it calls the 10 typed commands and
  listens to `install-progress`. React escapes catalog strings; there is no
  `dangerouslySetInnerHTML`/`innerHTML` usage. The user never supplies arbitrary HTML.
- No binary auto-updater in v1: app binaries update manually from GitHub Releases. The in-app
  update system refreshes the catalog at startup and lets users update translation
  payloads/styles; payload downloads are still size/SHA-256 verified against the catalog before
  any game write.
- No silent auto-elevation: on Windows the app starts at normal user privilege; protected game
  folders fail with `GAME_DIR_NOT_WRITABLE`, and the error dialog offers an explicit
  «Άνοιξε ως διαχειριστής» button that asks for UAC (`restart_as_admin` → PowerShell
  `Start-Process -Verb RunAs` of the current exe, then exits the old instance) or «Άλλαξε
  φάκελο» to pick a writable folder. The NSIS installer installs per-user (`currentUser`).
- The website is static with no backend, login, cookies, analytics, or secrets; the game-request
  form builds a prefilled GitHub issue URL client-side and never sends data to an Ellinify server.

### Privacy, network, and logs

- **No telemetry, no accounts, no secrets.** The app does not send usage data; network requests
  are limited to fetching the catalog at startup from the configured catalog URL
  (default `https://ellinify.remiservices.uk/catalog/v1/catalog.json`; the GitHub Releases
  `catalog.json` asset is a mirror override, not the default), downloading
  payload archives from catalog URLs (GitHub Releases of the two mod repos), and opening a GitHub
  link in the default browser from the About page. CI uses only the default GitHub token in the
  release job; payload release assets are public.
- **Cache/config/log locations** (`paths.rs`): Linux `$XDG_CONFIG_HOME/ellinify` or
  `~/.config/ellinify`, `~/.cache/ellinify`, `~/.local/state/ellinify/logs`; Windows
  `%APPDATA%\Ellinify`, `%LOCALAPPDATA%\Ellinify\cache`, `%LOCALAPPDATA%\Ellinify\logs`; env
  overrides `ELLINIFY_CONFIG_DIR`, `ELLINIFY_CACHE_DIR`, `ELLINIFY_LOG_DIR` for CLI/tests.
- **Corrupt settings** are quarantined as `settings.json.corrupt-<UTC>` and defaults are used,
  rather than crashing or silently overwriting the file. Corrupt catalog cache is ignored.
- **Hash cache** (`hash-cache.json`, `hashcache.rs`): SHA-256 digests of large archive files
  are cached by path + size + mtime so unchanged `.arch05` files are not re-read on every
  check. A size or mtime change invalidates the entry; payload, staged-file, backup, and
  installed-file verification always hashes current bytes directly. A same-size,
  same-mtime in-place rewrite by a local writer is outside this cache's invalidation
  signal (same local-writer boundary as the TOCTOU note below).
- **Logs:** the Tauri log plugin writes stdout + `<log_dir>/ellinify.log` (release level `warn`,
  debug level `info`; 2 MiB rotation, keep 3 files). Log lines contain command names, game ids,
  error codes/details (paths/hashes), and install start/finish metadata — never file contents or
  payload bytes. CLI messages/errors go to stderr; `--json` output only to stdout.

## Residual risks and limitations

- **Unsigned binaries (accepted early-stage policy):** Windows NSIS installers and Linux
  packages/AppImages are not signed; SmartScreen may warn (Windows 11 Smart App Control can block
  unsigned apps) and release downloads rely on HTTPS + `SHA256SUMS.txt`. The website/README/FAQ
  explain this and list `remizlatinis@gmail.com`. A compromised release host or site serving a
  modified catalog/payload is mitigated only by catalog payload hashes (which an attacker
  controlling both catalog and payloads could replace) and app signing is the future trust
  anchor. Code signing is an optional future step.
- **Running as administrator:** if a user accepts the UAC prompt via «Άνοιξε ως διαχειριστής»
  (or launches the app elevated manually), the whole Tauri/WebView app runs with those
  privileges; elevation is only user-triggered on `GAME_DIR_NOT_WRITABLE`. Folder validation,
  `safe_join`, and path-containment checks still constrain writes to the game/app directories.
  The installer stays per-user non-elevated; signing remains the missing trust anchor.
- **Trusted local input:** a local catalog file (`--catalog-file`), a user-edited
  `settings.json` catalog override, or environment overrides (`ELLINIFY_CATALOG_URL`, config/cache
  dirs) are trusted local configuration; a malicious local catalog could point payloads at
  arbitrary `file://` paths (allowed only for local catalog origins) or use an attacker-controlled
  `http(s)` server, though extraction/write safety rules still apply. The desktop UI does not
  expose `--catalog-file`. Payload URLs in the official remote catalog point at public GitHub
  Release assets; a compromised mod repo release could not change bytes without mismatching the
  catalog's pinned SHA-256 (an attacker controlling both catalog and payloads is covered by app
  signing as the missing trust anchor).
- **Game updates / Steam "Verify integrity":** these can revert the config or overlay/archive
  targets. Ellinify detects this as `needs_repair` or missing files and offers reinstall/restore;
  it does not prevent the game/Steam from modifying files.
- **Catalog cache TTL:** cache entries are keyed by URL and refreshed at app startup when online;
  a cached copy persists as offline fallback when a refresh fails (offline-first behavior); this
  is documented and not a path-safety issue.
- **TOCTOU:** a local attacker with concurrent write access to the game folder could race file
  checks/writes; OS permissions on the user's account are the boundary. No privileged daemon is
  used. Path containment checks reject symlinked components present at check time.
- **HTTP redirects:** catalog/payload clients follow up to 5 redirects without re-validating
  scheme/host/credentials on each hop (contract-permitted; hash verification still protects
  payload bytes). Defense-in-depth redirect policy remains a future hardening option.
- **Game/fan-patch provenance:** localizations are unofficial and in-game confirmation has been
  verified; translation/font payloads are hosted in the independent mod repositories
  (`RemiZlatinis/shadow-of-mordor-greek-language-pack`, `...-war-...`) and fetched from GitHub
  Releases with pinned hashes; third-party provenance and licenses are documented in
  `catalog/credits/` and `THIRD_PARTY_NOTICES.md`. Users must own the games; no game files are
  distributed.
- **Legacy archive restore not implemented:** legacy `_greek_mod_backup` archive installs are
  detected but restore is refused (`RESTORE_REFUSED`); use the original legacy tool to restore
  them. Legacy overlay restore is supported for both v0.1 (no `style`) and v0.2 manifests.
- **Archive mode scope:** only Shadow of Mordor `*.arch05` layout (all editions) and fixed target files;
  `*.arch05` archives are modified in place after backing up originals. A bug in LTAR handling
  could affect an archive, mitigated by backup-before-write, verification before rename, and tests
  on synthetic fixtures/parity (not verified on real game archives).
- **Windows-specific code** (`winreg` read, Windows paths) and Tauri native compilation are not
  executable in the Linux dev container; they are reviewed and compiled in CI jobs but not
  security-tested on a real Windows host here.

## Reporting

See [`../SECURITY.md`](../SECURITY.md) for the private reporting process. Include affected
version, platform, reproduction steps, and impact; never attach real game files or personal data.
