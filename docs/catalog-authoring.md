# Catalog authoring

The Ellinify catalog is **author-curated**: source files live in the repository, payload zips are
hosted as release assets in the independent mod repositories (not committed here), and a
deterministic build step produces the catalog consumed by the app and website. Adding a game/mod
should normally be data-only; new install layouts require Rust engine work (see the end of this
guide).

Sources of truth: [`../PLAN.md`](../PLAN.md) §4.4, [`contracts.md`](contracts.md), and the JSON
Schemas in `catalog/schema/` (`source.schema.json`, `catalog.schema.json`,
`payloads.schema.json`).

## Files involved

| Path | What |
|---|---|
| `catalog/games/<game-id>.json` | source game entry (filename must equal `<id>.json`) |
| `catalog/mods/<game-id>/<mod-id>.json` | source mod entry (path must exactly match ids) |
| `catalog/credits/<game-id>.md` | human-readable credits/provenance; `credits_ref` must point to an existing non-empty file |
| `catalog/payloads/index.json` | committed payload index: sha256/size for each archive and file |
| `catalog/payloads/<archive>.zip` | **gitignored** download cache; fetched by `bun run payloads:fetch` from the mod repos' GitHub Releases |
| `scripts/payloads/fetch.ts` | `loadPayloadSources` (reads mod JSON + index) + `bun run payloads:fetch` |
| `scripts/payloads/layout.ts` | accepts flat payload zips and package zips with files under `payload/` |
| `scripts/payloads/verify.ts` | `bun run payloads:verify` (validates index + downloaded zips against catalog metadata) |
| `scripts/catalog/sync.ts` | `bun run catalog:sync` — discovers the latest language-pack GitHub Releases and updates the catalog |
| `scripts/catalog/validate.ts` | `bun run catalog:validate` |
| `scripts/catalog/build.ts` | `bun run catalog:build` (outputs to `dist/` and `website/`) |

Generated outputs (gitignored; never edit by hand):
`dist/catalog/v1/catalog.json`, `dist/downloads/*.zip`, `dist/checksums.sha256`,
`website/public/catalog/v1/catalog.json`, `website/public/downloads/*.zip`,
`website/src/generated/catalog.json`.

## Current mods (v0.3.0)

The two translations are maintained in independent repositories:

| Game | Mod repo | Release payload |
|---|---|---|
| Shadow of Mordor (`shadow-of-mordor-goty`, all editions) | [`RemiZlatinis/shadow-of-mordor-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack) | `https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.3.0/shadow-of-mordor-greek-0.3.0.zip` |
| Shadow of War (`shadow-of-war`) | [`RemiZlatinis/shadow-of-war-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack) | `https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack/releases/download/v0.3.0/shadow-of-war-greek-0.3.0.zip` |

Both mods are version `0.3.0` and expose two styles in `recipe.styles`:

- `full` (default, first style): all game text in Greek.
- `subtitles`: dialogue/subtitles in Greek, UI/menus/HUD stay English.

Every mod must work with **all editions** of its game: keep `title`/`title_el` edition-neutral, keep
`summary_el` free of edition-only wording, and include a `notes_el` line stating that it works on
all editions. Detection recipes use markers shared by every edition, and recipes apply to the
shared layout (same `x64/default.archcfg` / `*.arch05` or `*.arch06` files).

`catalog/mods/*/greek-el.json` sets `payload.url` to the GitHub Releases asset URL. The build
preserves that URL in the built catalog; the static website still copies the fetched zips into
`dist/downloads/` and `website/public/downloads/` as a local mirror. `catalog/payloads/index.json`
records the archive sha256/size and per-file sha256/size for each payload; `scripts/payloads/fetch.ts`
derives its sources from the mod JSON + index, and `bun run payloads:verify` checks the index and
the downloaded zips against the catalog metadata.

## Automatic release sync (update system)

Language-pack releases are synced automatically into the catalog by
[`scripts/catalog/sync.ts`](../scripts/catalog/sync.ts) (`bun run catalog:sync`) and the scheduled
workflow [`.github/workflows/catalog-sync.yml`](../.github/workflows/catalog-sync.yml) (every 30
minutes and on manual `workflow_dispatch`). Each language-pack repository also has a
`release-notify.yml` workflow (added 2027-01-01) that fires on `release: published`: it attaches
the required `<payload-id>-<version>.zip` asset when the pack release only shipped the `.tar.gz`
package, then dispatches `catalog-sync.yml` in this repository through the `ELLINIFY_SYNC_TOKEN`
secret. New releases therefore start syncing within a minute; the 30-minute schedule is only the
fallback. The sync itself:

1. For every `catalog/mods/<game>/<mod>.json`, the script reads the GitHub repo from its
   `payload.url` and queries the latest published GitHub Release.
2. If the release tag `vX.Y.Z` is newer than the catalog mod version, it downloads the release
   asset `<payload-id>-<version>.zip`, verifies its GitHub asset digest/size, reads the flat
   payload files (root or under `payload/` in a full package zip), verifies them against the zip's
   `payload/SHA256SUMS` and the release `SHA256SUMS` asset, and checks `BUILD-INFO.json` when
   present.
3. It updates `catalog/payloads/index.json`, the mod source JSON (`version`, `released_at`,
   `payload.archive`, `payload.url`, and prepends a `changelog_el` entry if none exists for the
   new version), and saves `catalog/payloads/<archive>.zip` (gitignored).
4. The workflow runs the full local gate (`bun run check`), commits the updated `catalog/` files,
   pushes to `main` (Vercel rebuilds and serves the new catalog), and refreshes the GitHub
   `catalog` release mirror with `dist/catalog/v1/catalog.json`.

No manual catalog edits are needed when a language pack publishes a new release. To trigger the
sync immediately, run `gh workflow run catalog-sync.yml` (or `bun run catalog:sync` locally and
commit the catalog changes).

## Adding a game and mod

### 1. Payload zip and index

A payload zip contains the mod's payload files **either flat at the archive root** (file names like
`font_latin.embb`) **or inside a full package zip under `payload/`** (for example `payload/font_latin.embb`
plus README/tools/installer files). Only files listed in `catalog/payloads/index.json` `files[]` are
verified and extracted at runtime; extra package files are ignored (never extracted) but still count
toward runtime limits: at most 256 entries, at most 200 MiB uncompressed total, exact size and
SHA-256 per payload file. Every payload file name must match `^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$`; the
archive name must match `^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$`.

For the two existing games, publish the zip as a GitHub Release asset in the corresponding mod repo
(tag `vX.Y.Z`, asset `<payload-id>-<version>.zip`, e.g. `example-game-greek-0.3.0.zip`). Then let
`bun run catalog:sync` (or the scheduled workflow) update `catalog/payloads/index.json` and the mod
source JSON automatically. The resulting index entry looks like:

```json
{
  "schema_version": 1,
  "payloads": [
    {
      "id": "example-game-greek",
      "archive": "example-game-greek-0.3.0.zip",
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

`bun run payloads:fetch` downloads the zip into `catalog/payloads/` (or copies it from
`ELLINIFY_PAYLOAD_CACHE`) and verifies the zip and every payload file; `bun run payloads:verify`
re-validates `index.json` and the zips on disk. `catalog:validate` unzips the cached archives to
check the payload files match `files[]` and their hashes/sizes.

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

`catalog/mods/example-game/greek-el.json` with styles (v0.2.0 shape):

```json
{
  "schema_version": 1,
  "game_id": "example-game",
  "id": "greek-el",
  "name_el": "Ελληνικά (Κείμενο)",
  "version": "0.2.0",
  "released_at": "2026-12-29",
  "summary_el": "Πλήρης ελληνική μετάφραση κειμένων για το Example Game. Η αγγλική φωνή παραμένει.",
  "payload": {
    "id": "example-game-greek",
    "archive": "example-game-greek-0.2.0.zip",
    "url": "https://github.com/RemiZlatinis/example-game-greek-language-pack/releases/download/v0.2.0/example-game-greek-0.2.0.zip"
  },
  "recipe": {
    "kind": "overlay",
    "config_line": {
      "path": "x64/default.archcfg",
      "line": "..\\el_overlay",
      "strategy": "append_end",
      "require_crlf": true
    },
    "styles": [
      {
        "id": "full",
        "name_el": "Πλήρη ελληνικά",
        "description_el": "Όλα τα κείμενα στα ελληνικά.",
        "files": [
          {
            "payload_file": "example_resources.embb",
            "dest": "el_overlay/globalbundles/example_resources.embb"
          }
        ]
      },
      {
        "id": "subtitles",
        "name_el": "Μόνο υπότιτλοι & διάλογοι",
        "description_el": "Διάλογοι και υπότιτλοι στα ελληνικά· μενού και HUD μένουν αγγλικά.",
        "files": [
          {
            "payload_file": "example_resources.subtitles.embb",
            "dest": "el_overlay/globalbundles/example_resources.embb"
          }
        ]
      }
    ]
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
      "version": "0.2.0",
      "date": "2026-12-29",
      "items_el": ["Αρχική κυκλοφορία"]
    }
  ],
  "credits_ref": "catalog/credits/example-game.md",
  "license": "Fan-made localization (see credits)"
}
```

`schema_version` on the source mod is `1`; `version` is the mod SemVer. Each style has a unique
`safe id` (e.g. `full`, `subtitles`), Greek display name/description, and `files[]` mapping
`payload_file` to a destination under `el_overlay/`. Styles may share destinations (switching
overwrites the same file atomically and removes stale prior files if destinations differ). The
first style is the default when no style is requested/installed; existing v0.1 backups without
`style` default to `full`. Optional `compat_archive_mode` is per style (Shadow of Mordor only):

```json
"compat_archive_mode": {
  "kind": "som-archive",
  "required_payload_files": ["example_resources.embb", "example_resources.bndlxml05", "font_latin.embb", "font_latin.bndlxml05"]
}
```

When `payload.url` is omitted, `catalog:build` falls back to
`${site_url}/downloads/<archive>`; when present, that exact `http(s)` URL is used in the built
catalog (the build still copies the zip to the local downloads mirror).

### 5. Validate, fetch, build, test

```bash
bun run payloads:fetch
bun run payloads:verify
bun run catalog:validate
bun run catalog:build --site-url https://ellinify.remiservices.uk
bun run catalog:build --check
bun run site:test
```

`catalog:validate` checks JSON Schema (Ajv 2020-12), unique game/mod ids, filename/path/id match,
mod↔game refs, dates, `payload` id/archive match against the index, zip existence and exact
content/hash/size, safe recipe paths, duplicate destinations, recipe payload files and
`compat_archive_mode.required_payload_files` present in the payload, unique style ids/names,
config line rules, backup dir names, and `credits_ref` existence. `catalog:build` resolves payload
URLs (source `payload.url`, else `${site_url}/downloads/<archive>`), validates the built catalog
against `catalog.schema.json`, writes all copies/outputs, and produces `dist/checksums.sha256`. Use
`--generated-at <RFC3339>` or `SOURCE_DATE_EPOCH` for deterministic timestamps.

Source URL precedence for `catalog:build`: `--site-url` > `ELLINIFY_SITE_URL` > default
`https://ellinify.remiservices.uk` (production site). (`--check` reuses existing metadata when no
flag/env is given.)
`catalog:build --check` verifies generated files are up to date and lists stale files.

### 6. Hosting, publishing, and the update system

The app's default catalog URL is:

```
https://ellinify.remiservices.uk/catalog/v1/catalog.json
```

(`DEFAULT_CATALOG_URL` in `crates/ellinify-core/src/config.rs`; runtime override
`ELLINIFY_CATALOG_URL`, settings `catalog_url_override`, or CLI `--catalog-url`/`--catalog-file`).

That URL is a stable entry point, but the JSON the app downloads is the GitHub `catalog` release
asset: `vercel.json` redirects `/catalog/v1/catalog.json` to
`https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`. The
`catalog-sync` workflow uploads the freshly built catalog to that release on every sync
(`gh release upload catalog dist/catalog/v1/catalog.json --clobber`), so **app catalog updates do
not wait for a Vercel/website rebuild** — the app follows the redirect (the HTTP client allows up
to 5 redirects). Vercel still rebuilds the website on each catalog commit so the public
games/download pages show the new versions; the website embeds its own build-time copy of the
catalog and does not fetch the JSON at runtime. The GitHub asset is also a valid catalog URL on
its own and is the documented mirror.

**Automatic path (language-pack releases):** publish a GitHub Release in the language-pack repo
(tag `vX.Y.Z`, asset `<payload-id>-<version>.zip`; the pack's `release-notify.yml` builds and
attaches the zip automatically when it is missing). The pack workflow immediately dispatches
[`catalog-sync`](../.github/workflows/catalog-sync.yml), which also runs on its 30-minute schedule
and on `workflow_dispatch`: `bun run catalog:sync` updates the catalog sources, the full gate
runs, the commit is pushed to `main`, and the workflow refreshes the GitHub `catalog` release
asset. Apps receive the new catalog through the Vercel → GitHub redirect as soon as that asset is
updated, independently of the Vercel build; the Vercel deploy only refreshes the website pages.
Installed apps see the new mod version on next catalog refresh/startup.

**Manual path (catalog metadata changes):**

1. Edit the catalog sources, then `bun run payloads:fetch`, `bun run payloads:verify`,
   `bun run catalog:validate` (or `bun run catalog:sync` to also poll the latest pack releases).
2. Build with `SOURCE_DATE_EPOCH=... bun run catalog:build --site-url https://ellinify.remiservices.uk`
   (`--check` should pass). Pushing to `main` rebuilds/redeploys the site catalog on Vercel.
3. Refresh the GitHub mirror: upload `dist/catalog/v1/catalog.json` as the `catalog.json` asset on
   the `catalog` release tag of `RemiZlatinis/ellinify`:

   ```bash
   gh release upload catalog dist/catalog/v1/catalog.json --clobber
   ```

   (create the `catalog` tag/release if it does not exist; the app checks the remote catalog on
   each startup).

The app checks the remote catalog on startup (`AppStateProvider` load requests a fresh catalog and
refreshes a cached catalog in the background, showing «Έλεγχος ενημερώσεων…»; the library header
«Έλεγχος ξανά» refreshes catalog + detections). Each game compares the installed manifest
`mod_version` with the catalog mod version: `update_available` shows an amber status pill and a
«Νέα έκδοση» badge on the library tile, a library banner with «Ενημέρωση όλων» (sequential batch,
shared progress, partial-failure summary/retry), and a per-game «Ενημέρωση» CTA on the game page
(one-click update using the installed style, or the first style). Choosing a different style on the
game page and pressing «Αλλαγή στυλ» switches styles on top of the same pristine backup. The app
itself has no binary auto-updater; only catalog/mod updates and style switches are handled in-app.

The static website (`website/dist/`) is deployed at `https://ellinify.remiservices.uk/` and serves
`/catalog/v1/catalog.json` plus local mirror zips `/downloads/<archive>.zip` for direct downloads;
the GitHub Release catalog is the mirror. `verify_site.ts` accepts external `http(s)` payload URLs
ending with `/<archive>` and verifies that the matching local mirror zip exists with the catalog
sha256/size. `ELLINIFY_SITE_URL` overrides the build-time site URL (Vercel previews use
`VERCEL_URL`; production resolves the custom domain).

- Remote catalogs must be `https://` (plain `http://127.0.0.1|localhost|::1` allowed for
  development) and may reference only `http(s)` payload URLs. `file://` payload URLs are allowed
  only for local catalog files (`catalog:build` never emits them) and CLI/tests.
- Payload archives are immutable per version. Never replace bytes under an existing archive file
  name; publish a new version tag/asset and bump the archive name and mod version.
- Deploy details: [`website-deploy.md`](website-deploy.md).

### 7. Versioning

- Mods use SemVer (`version`, current `0.3.0`). `bun run catalog:sync` bumps `version`,
  `released_at`, `payload.archive`, `payload.url`, and prepends a `changelog_el` entry (keeping
  old entries) whenever a language-pack repo publishes a newer GitHub Release. You can curate the
  new `changelog_el` entry afterwards; later syncs preserve it.
- Publish a new mod release in the independent mod repo: new tag `vX.Y.Z` and a zip asset
  `<payload-id>-<version>.zip` (flat payload zip, or a full package zip with payload files under
  `payload/`). The `catalog-sync` workflow handles index/mod updates, verification, commit, site
  deploy, and the GitHub `catalog` mirror refresh. Installed apps see the new mod version on next
  startup and show «Ενημέρωση διαθέσιμη» / «Ενημέρωση όλων».
- Add a new payload archive name when payload bytes change (for example
  `example-game-greek-0.3.1.zip`). `catalog:sync` removes old cached archives from
  `catalog/payloads/` when the index no longer lists them.
- `app_min_version` in the built catalog is currently fixed to `0.1.0` in
  `scripts/catalog/lib.ts`; bump it only together with the app version/engine requirements.
  Catalog `schema_version` is `1`; bumping it requires Rust/TS/schema updates.

## Currently supported recipes (and what needs engine work)

The engine supports **one mod per game** in v1 (`ellinify-api` picks `greek-el` if present,
otherwise the first mod; the UI uses the first mod) and two recipe shapes:

- **Overlay (both games):** copies the selected style's payload files to destinations that **must
  start with `el_overlay/`** (`install::build_recipe_plan` enforces this) and writes one
  `..\el_overlay` line into **`x64/default.archcfg`** (both TS and Rust validators require that
  path and line, `require_crlf: true`).
  - `strategy: "append_end"` — appends the marker as the last line (used by Shadow of Mordor;
    enforced for that game id by the validator).
  - `strategy: "insert_after_hotchunk"` — inserts the marker after the last
    `..\hotchunk.arch06` line (used by Shadow of War; enforced for that game id).
- **Archive compatibility:** only Shadow of Mordor (all editions) with per-style
  `compat_archive_mode: { kind: "som-archive", required_payload_files: [...] }`. For `full` the
  required files are `globalresources_en.embb`, `globalresources_en.bndlxml05`, `font_latin.embb`,
  `font_latin.bndlxml05`; for `subtitles` they are
  `globalresources_en.subtitles.embb`, `globalresources_en.subtitles.bndlxml05`,
  `font_latin.embb`, `font_latin.bndlxml05`. It patches the four fixed target names inside
  `*.arch05` LTAR v3 archives and fixed `game/...` loose files. Details:
  [`install-engine.md`](install-engine.md).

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
- [ ] Payload zip is flat or a package zip with payload files under `payload/`, ≤256 entries,
      ≤200 MiB uncompressed, every payload file has size >0, hashes in `index.json` match the
      published release zip and extracted payload files; zip bytes are fetched via
      `payloads:fetch` (not committed).
- [ ] Recipe destinations stay under `el_overlay/`, config line is `..\el_overlay` in
      `x64/default.archcfg`, `require_crlf: true`, strategy matches the game; styles have unique
      ids and valid payload files.
- [ ] `payload.url` points to the immutable GitHub Release asset URL (`https://.../releases/download/vX.Y.Z/<archive>`).
- [ ] `backup.dir` stays `_ellinify_backup` and `legacy_dirs` includes `_greek_mod_backup` (engine
      constants use these names).
- [ ] Notes are honest: English voice stays, Steam language English, in-game confirmation stated,
      known limitations (DLC/CJK caveats) stated; Greek copy follows `docs/ux-copy.md`.
- [ ] `bun run payloads:fetch`, `bun run payloads:verify`, `bun run catalog:validate`,
      `bun run catalog:build`, `cargo test --workspace` (catalog repo tests read the real source
      files), and `bun run site:test` pass.
- [ ] New game payloads needing engine tests also add fixtures in `testkit.rs` / core tests and
      (if relevant) update `scripts/fixtures/make_fixtures.ts` and parity coverage.
