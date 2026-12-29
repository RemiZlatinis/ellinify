# Catalog authoring

The Ellinify catalog is **author-curated**: source files live in the repository, payload archives
are verified and committed, and a deterministic build step produces the catalog consumed by the
app and website. Adding a game/mod should normally be data-only; new install layouts require Rust
engine work (see the end of this guide).

Sources of truth: [`../PLAN.md`](../PLAN.md) §4.4, [`contracts.md`](contracts.md), and the JSON
Schemas in `catalog/schema/` (`source.schema.json`, `catalog.schema.json`,
`payloads.schema.json`).

## Files involved

| Path | What |
|---|---|
| `catalog/games/<game-id>.json` | source game entry (filename must equal `<id>.json`) |
| `catalog/mods/<game-id>/<mod-id>.json` | source mod entry (path must exactly match ids) |
| `catalog/credits/<game-id>.md` | human-readable credits/provenance; `credits_ref` must point to an existing non-empty file |
| `catalog/payloads/<archive>.zip` | payload archive (flat files at zip root) |
| `catalog/payloads/index.json` | payload index: sha256/size for each archive and file |
| `scripts/payloads/import_legacy.ts` | deterministic builder for the two current legacy payloads |
| `scripts/catalog/validate.ts` | `bun run catalog:validate` |
| `scripts/catalog/build.ts` | `bun run catalog:build` (outputs to `dist/` and `website/`) |

Generated outputs (gitignored; never edit by hand):
`dist/catalog/v1/catalog.json`, `dist/downloads/*.zip`, `dist/checksums.sha256`,
`website/public/catalog/v1/catalog.json`, `website/public/downloads/*.zip`,
`website/src/generated/catalog.json`.

## Adding a game and mod

### 1. Payload zip and index

The zip must contain **only the mod's payload files at the archive root** (flat file names like
`font_latin.embb`; no folders, no extra files). Runtime extraction limits apply: at most 256
entries, at most 200 MiB uncompressed total, exact size and SHA-256 per file. Every file name must
match `^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$`; the archive name must match
`^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$`.

For the two existing games, `bun run payloads:build` rebuilds deterministic zips (sorted entries,
fixed timestamp, level 9) from the read-only legacy repo (`ELLINIFY_LEGACY_DIR` or the default
path) and writes `catalog/payloads/index.json`. New payloads can be zipped with any deterministic
tool and added to `index.json` (or `import_legacy.ts` can be extended); use a new versioned archive
name instead of replacing bytes in place.

Add an entry to `catalog/payloads/index.json`:

```json
{
  "schema_version": 1,
  "payloads": [
    {
      "id": "example-game-greek",
      "archive": "example-game-greek-0.1.0.zip",
      "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
      "size": 12345,
      "files": [
        {
          "name": "example_resources.embb",
          "sha256": "1111111111111111111111111111111111111111111111111111111111111111",
          "size": 12000
        }
      ]
    }
  ]
}
```

Replace the placeholder hashes/sizes with real values (`sha256sum` the zip and each extracted
file). The validator recomputes the zip size/hash and unzips it to check that entries exactly
match `files[]` and their hashes/sizes match.

### 2. Source game JSON

`catalog/games/example-game.json` (all fields required; unknown fields rejected):

```json
{
  "schema_version": 1,
  "id": "example-game",
  "title": "Example Game™",
  "title_el": "Example Game",
  "summary_el": "Ελληνική μετάφραση κειμένων για το Example Game (Steam).",
  "stores": [
    {
      "store": "steam",
      "app_id": "123456",
      "steam_dir_hints": ["ExampleGame"]
    }
  ],
  "platforms": ["windows", "linux"],
  "validation": {
    "strong_markers": ["x64/default.archcfg", "x64/ExampleGame.exe", "ExampleGame.exe"],
    "loose_globs": ["*.arch05"]
  },
  "mods": ["greek-el"]
}
```

- `id`: lowercase hyphenated id; `stores[].store` is `steam` or `gog` (`gog` is reserved in the
  data model; only Steam auto-detection is implemented — manual folder selection works for any
  install).
- `app_id` is a numeric string or `null`; `steam_dir_hints` are fallback folder names under
  `steamapps/common` when `appmanifest_<app_id>.acf` is missing.
- `validation.strong_markers` (at least one) and `loose_globs` are safe relative POSIX paths
  (globs allow `*`); detection requires a marker file or a glob match. `x64/default.archcfg` is
  still checked separately at install time.
- `mods` must list every mod in `catalog/mods/<game-id>/`, and every listed mod must exist.

### 3. Credits file

Create `catalog/credits/<game-id>.md` with provenance, licenses, disclaimers, and what is/is not
distributed. It must be non-empty (the validator checks `credits_ref` exists and is readable). Also
update [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) when distributing new translation
or font data.

### 4. Source mod JSON

`catalog/mods/example-game/greek-el.json`:

```json
{
  "schema_version": 1,
  "game_id": "example-game",
  "id": "greek-el",
  "name_el": "Ελληνικά (Κείμενο)",
  "version": "0.1.0",
  "released_at": "2026-12-29",
  "summary_el": "Πλήρης ελληνική μετάφραση κειμένων για το Example Game. Η αγγλική φωνή παραμένει.",
  "payload": {
    "id": "example-game-greek",
    "archive": "example-game-greek-0.1.0.zip"
  },
  "recipe": {
    "kind": "overlay",
    "files": [
      {
        "payload_file": "example_resources.embb",
        "dest": "el_overlay/globalbundles/example_resources.embb"
      }
    ],
    "config_line": {
      "path": "x64/default.archcfg",
      "line": "..\\el_overlay",
      "strategy": "append_end",
      "require_crlf": true
    }
  },
  "backup": {
    "dir": "_ellinify_backup",
    "legacy_dirs": ["_greek_mod_backup"]
  },
  "notes_el": [
    "Στο Steam: Ιδιότητες → Γλώσσα → English. Η μετάφραση αντικαθιστά το αγγλικό κείμενο.",
    "Η αγγλική φωνή παραμένει αγγλική· αλλάζει μόνο το κείμενο."
  ],
  "changelog_el": [
    {
      "version": "0.1.0",
      "date": "2026-12-29",
      "items_el": ["Αρχική κυκλοφορία"]
    }
  ],
  "credits_ref": "catalog/credits/example-game.md",
  "license": "Fan-made localization (see credits)"
}
```

### 5. Validate, build, test

```bash
bun run catalog:validate
bun run catalog:build --site-url https://ellinify.example
bun run catalog:build --check
bun run site:test
```

`catalog:validate` checks JSON Schema (Ajv 2020-12), unique game/mod ids, filename/path/id match,
mod↔game refs, dates, `payload` id/archive match against the index, zip existence and exact
content/hash/size, safe recipe paths, duplicate destinations, recipe payload files and
`compat_archive_mode.required_payload_files` present in the payload, config line rules, backup dir
names, and `credits_ref` existence. `catalog:build` resolves payload URLs to
`${site_url}/downloads/<archive>`, validates the built catalog against `catalog.schema.json`,
writes all copies/outputs, and produces `dist/checksums.sha256`. Use `--generated-at <RFC3339>` or
`SOURCE_DATE_EPOCH` for deterministic timestamps.

Source URL precedence for `catalog:build`: `--site-url` > `ELLINIFY_SITE_URL` >
`https://ellinify.example`. (`--check` reuses existing metadata when no flag/env is given.)
`catalog:build --check` verifies generated files are up to date and lists stale files.

### 6. Hosting and app catalog URL

Current approach: payload zips are committed (~22 MB total) for reproducible/offline builds. The
catalog build copies them to `dist/downloads/` and `website/public/downloads/`, and the static site
in `website/dist/` hosts `/catalog/v1/catalog.json` and `/downloads/<archive>.zip`.

- Set `ELLINIFY_SITE_URL` (or `--site-url`) to the real `https://` site origin; it controls
  Astro's `site`, catalog `site_url`, and every payload URL. No trailing slash.
- The app default catalog URL is `DEFAULT_CATALOG_URL` in `crates/ellinify-core/src/config.rs`
  (currently placeholder `https://ellinify.example/catalog/v1/catalog.json`). Runtime override:
  `ELLINIFY_CATALOG_URL` env or settings `catalog_url_override`; CLI also supports
  `--catalog-url`/`--catalog-file`.
- Remote catalogs must be `https://` (plain `http://127.0.0.1|localhost|::1` allowed for
  development) and may reference only `http(s)` payload URLs. `file://` payload URLs are allowed
  only for local catalog files (`catalog:build` never emits them) and CLI/tests.
- Alternative hosting (not implemented): serve payload zips from GitHub Releases or another
  host and adjust the build to emit those URLs. Payload archives are immutable per version
  (website deploy docs recommend long cache lifetimes), so never replace bytes under an existing
  archive file name; bump the version/archive name and rebuild.
- Deploy details: [`website-deploy.md`](website-deploy.md).

### 7. Versioning

- Mods use SemVer (`version`, e.g. `0.1.0`); bump `version`, `released_at`, and append a
  `changelog_el` entry when the payload or metadata changes. Keep old changelog entries.
- Add a new payload archive name when payload bytes change (for example
  `example-game-greek-0.1.1.zip`), update `index.json` and the mod's `payload.archive`.
- `app_min_version` in the built catalog is currently fixed to `0.1.0` in
  `scripts/catalog/lib.ts`; bump it only together with the app version/engine requirements.
  Catalog `schema_version` is `1`; bumping it requires Rust/TS/schema updates.

## Currently supported recipes (and what needs engine work)

The engine supports **one mod per game** in v1 (`ellinify-api` picks `greek-el` if present,
otherwise the first mod; the UI uses the first mod) and two recipe shapes:

- **Overlay (both games):** copies payload files to destinations that **must start with
  `el_overlay/`** (`install::build_recipe_plan` enforces this) and writes one `..\el_overlay` line
  into **`x64/default.archcfg`** (both TS and Rust validators require that path and line,
  `require_crlf: true`).
  - `strategy: "append_end"` — appends the marker as the last line (used by Shadow of Mordor GOTY;
    enforced for that game id by the validator).
  - `strategy: "insert_after_hotchunk"` — inserts the marker after the last
    `..\hotchunk.arch06` line (used by Shadow of War; enforced for that game id).
- **Archive compatibility:** only Shadow of Mordor GOTY with
  `compat_archive_mode: { kind: "som-archive", required_payload_files: [...] }`. It patches the
  four fixed target names (`globalresources_en.embb`, `globalresources_en.bndlxml05`,
  `font_latin.embb`, `font_latin.bndlxml05`) inside `*.arch05` LTAR v3 archives and fixed
  `game/...` loose files. Details: [`install-engine.md`](install-engine.md).

To support a new layout you must change Rust code and usually contracts, not just JSON:

- Files outside `el_overlay/` or a different config file/line/strategy → extend schema enums,
  `types.rs`, `archcfg.rs`/`install.rs` recipe planning, validators (TS + Rust), and tests.
- Other archive formats or target files → new engine module/recipe kind (LTAR v3 is SoM-specific);
  `archive.rs` currently hardcodes target names and loose paths.
- Non-Steam auto-detection (e.g. GOG) → `detect.rs` + tests; manual folder selection already works.
- Additional mods per game → UI/API currently assume one mod per game; needs API/UI work.
- Platform beyond Windows/Linux → schema/types/detection/CI changes.

Do not add fields to catalog JSON without updating schemas, Rust types/validators, and docs —
source JSON is strict (`additionalProperties: false`).

## Safety checklist for new entries

- [ ] Payload contains only redistributable translation data/fonts; no game files, executables,
      archives, or unlicensed assets.
- [ ] Credits file and `THIRD_PARTY_NOTICES.md` list provenance and licenses (fonts, fan-patch
      bases, research references, disclaimers).
- [ ] Payload zip is flat, ≤256 entries, ≤200 MiB uncompressed, every file has size >0, hashes in
      `index.json` match the committed zip and extracted files.
- [ ] Recipe destinations stay under `el_overlay/`, config line is `..\el_overlay` in
      `x64/default.archcfg`, `require_crlf: true`, strategy matches the game.
- [ ] `backup.dir` stays `_ellinify_backup` and `legacy_dirs` includes `_greek_mod_backup` (engine
      constants use these names).
- [ ] Notes are honest: English voice stays, Steam language English, in-game confirmation pending,
      known limitations (DLC/CJK caveats) stated; Greek copy follows `docs/ux-copy.md`.
- [ ] `bun run catalog:validate`, `catalog:build`, `payloads:verify`, `cargo test --workspace`
      (catalog repo tests read the real source files), and `bun run site:test` pass.
- [ ] New game payloads needing engine tests also add fixtures in `testkit.rs` / core tests and
      (if relevant) update `scripts/fixtures/make_fixtures.ts` and parity coverage.
