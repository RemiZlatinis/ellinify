# Internal CLI (`ellinify-cli`) & fixtures

`ellinify-cli` is an internal dev/test tool (not shipped in the desktop app). It uses
`ellinify-api` (`AppService`) and `ellinify-core`. Human output is English; API error messages and
restore-result messages are Greek. Install progress goes to **stderr**; `--json` writes JSON only
to **stdout**.

## Build

```sh
cargo build -p ellinify-cli
# Run without installing the binary:
cargo run -p ellinify-cli -- <args>
```

## Global options

| Option | Meaning |
|---|---|
| `--catalog-file <path>` | Local built catalog JSON (allows `file://` payload URLs). Conflicts with `--catalog-url`. |
| `--catalog-url <url>` | Catalog URL (`https://`, or `http://127.0.0.1\|localhost` for dev/tests). |
| `--config-dir <path>` | Override config dir (`ELLINIFY_CONFIG_DIR`). |
| `--cache-dir <path>` | Override cache dir (`ELLINIFY_CACHE_DIR`). |
| `--log-dir <path>` | Override log dir (`ELLINIFY_LOG_DIR`). |

Catalog precedence: explicit `--catalog-file` / `--catalog-url` > settings `catalog_url_override`
> env `ELLINIFY_CATALOG_URL` > `config::DEFAULT_CATALOG_URL`. Remote payload URLs must be
`http(s)://`; a remote catalog with `file://` payload URLs is rejected (`CATALOG_INVALID`).

## Commands

```sh
ellinify-cli catalog validate --catalog <built-catalog.json>
ellinify-cli detect [--json]
ellinify-cli status [--json]
ellinify-cli install --game-id <id> [--game-dir <path>] [--mode overlay|archive] [--style <id>] [--json]
ellinify-cli check   --game-id <id> [--game-dir <path>] [--json]
ellinify-cli restore --game-id <id> [--game-dir <path>] [--json]
```

- `--game-dir <path>` validates the folder and saves it as the manual override for the game in the
  config dir (so a following `status`/`check`/`restore` with the same `--config-dir` reuses it).
- `install` emits progress lines to stderr. Human-mode `restore` prints its outcome and Greek
  message; `restore --json` prints the `RestoreResultView`.
- `install --style <id>` selects a recipe style (`full` or `subtitles` for v0.2.0 mods). When
  omitted, the installed manifest style is preserved (updates/repairs/style-preserving reinstall),
  otherwise the first style (`full`) is used. Unknown style ids exit `3` with
  `MOD_STYLE_UNKNOWN`. `state.games[].mods[].installState.installedStyle` reports the style;
  overlay checks include a `style` item (9 items total).
- `install --mode archive` is available only for games/styles with `compat_archive_mode` (Shadow
  of Mordor, `full` or `subtitles`); otherwise exits `3` with `ARCHIVE_MODE_UNAVAILABLE`.
  Archive mode requires fake game `.arch05` archives containing the target LTAR entries (see core
  tests); legacy overlay restore (v0.1/v0.2) is supported, legacy archive restore is refused with
  `RESTORE_REFUSED`.

### JSON on stdout (`--json`)

Pretty-printed single JSON object, using the exact `ellinify-api` DTO contract (`PLAN.md` §4.7):

| Command | JSON shape |
|---|---|
| `detect --json` | `AppStateView` (focus: `games[].install`) |
| `status --json` | `AppStateView` |
| `install --json` | `InstallResultView` |
| `check --json` | `AppStateView` |
| `restore --json` | `RestoreResultView` |

On failure stdout is empty; the error (code, Greek message, optional detail) is printed to stderr.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `2` | Usage error (clap) or validation failure (`catalog validate`, conflicting catalog flags) |
| `3` | Operation failed (`ApiError`, e.g. `GAME_DIR_INVALID`, `CONFIG_INVALID_CRLF`, `MOD_STYLE_UNKNOWN`, `ARCHIVE_MODE_UNAVAILABLE`) |

`--kind` belongs to the fixture generator, not this CLI.

## Fixtures

`bun run fixtures:make -- --out <dir>` creates fake game trees and a fixture built catalog
(`recipe.styles` full + subtitles) with `file://` URLs to the v0.2.0 payload zips in
`catalog/payloads/` (run `bun run payloads:fetch` first; works offline afterwards):

```sh
bun run fixtures:make -- --out /tmp/ellinify-fixtures
bun run fixtures:make -- --out /tmp/ellinify-fixtures --kind som --legacy-installed --other-mod
bun run fixtures:make -- --out /tmp/ellinify-fixtures --site-url http://127.0.0.1:8787
```

Flags:

- `--out <dir>` (required)
- `--kind som|sow|all` (default `all`)
- `--site-url <url>`: use `${url}/downloads/<archive>` payload URLs instead of `file://`
- `--legacy-installed`: also create `games/{som,sow}-legacy` trees with `_greek_mod_backup`
  (legacy overlay install, real payload files, valid v0.2-style legacy manifest with
  `"style": "full"`)
- `--legacy-som`, `--legacy-sow`: per-game legacy trees
- `--other-mod`: create `games/{som,sow}-other-mod` trees with another mod's archcfg marker

Output layout: `catalog.json`, `fixtures.json` (same JSON summary printed to stdout), and
`games/som`, `games/sow` (+ optional `-legacy`, `-other-mod`) with testkit-compatible layout
(`x64/default.archcfg` CRLF, exe markers, fake `.arch05`/`.arch06` files). The pure helper is
exported: `makeFixtures(options)` / `parseFixturesArgs(argv)` from `scripts/fixtures/make_fixtures.ts`.

Example (the `--` passes arguments through to the CLI):

```sh
cargo run -p ellinify-cli -- --catalog-file /tmp/ellinify-fixtures/catalog.json \
  --config-dir /tmp/cfg --cache-dir /tmp/cache \
  install --game-id shadow-of-war --game-dir /tmp/ellinify-fixtures/games/sow --json
```

See [Testing](testing.md) for the automated CLI coverage and
[Legacy parity report](parity-report.md) for the full installer comparison.
