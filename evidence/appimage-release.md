# AppImage release artifact — evidence (E4)

Date: 2026-12-29 · App version `0.1.0` · Catalog mods `0.2.0` (styles `full` + `subtitles`)
Scope: finalize Linux AppImage artifact, live catalog/release facts, native Xvfb smoke test, and
release docs. No product-code changes (only `src-tauri/src/lib.rs` unused-import cleanup from the
earlier build pass is outside this workstream).

## Artifact

- Built from `src-tauri/target/release/bundle/appimage/Ellinify_0.1.0_amd64.AppImage`
  (v0.2.0 mods/styles/update-system code + `lib.rs` unused-import cleanup).
- Delivery copy: `release/Ellinify_0.1.0_amd64.AppImage` (`release/` is gitignored; binary not
  committed).
- Size: `90,438,136` bytes (`stat -c '%s'`), ~86.24 MiB.
- SHA-256: `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`
  (source bundle and `release/` copy match).
- `release/SHA256SUMS`:

```
fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4  Ellinify_0.1.0_amd64.AppImage
```

- GitHub Release asset URL (published by coordinator right after this commit):
  `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.0/Ellinify_0.1.0_amd64.AppImage`
  (HEAD request at evidence time returned 404 before coordinator upload).
- Max glibc symbol version: `GLIBC_2.39` (checked on extracted
  `squashfs-root/usr/bin/ellinify-app` with `objdump -T`; build host glibc 2.43, Ubuntu 26.04).
  CachyOS rolling (newer glibc) is compatible.
- Unsigned (no Linux package/release signing).

### Build commands

Run from the repository root with Rust on `PATH`:

```bash
PATH="$HOME/.cargo/bin:$PATH" bun run payloads:fetch
PATH="$HOME/.cargo/bin:$PATH" bun run catalog:build --site-url https://github.com/RemiZlatinis/ellinify
PATH="$HOME/.cargo/bin:$PATH" bun run tauri build --bundles appimage
```

Tool versions: `bun 1.4.3`, `node v26.14.0`, `rustc 1.101.0 (4fe83d837 2026-12-22)`,
`cargo 1.101.0`, Tauri CLI `2.13.1`. Build host: Ubuntu 26.04 x64 container.

Resulting built catalog (`dist/catalog/v1/catalog.json`):

- Size: `16,447` bytes
- SHA-256: `512031bf75549fa12cec1f693787d80c9f1be0c40f2475366aa0963a1f13ec54`
- `site_url`: `https://github.com/RemiZlatinis/ellinify`
- Payload URLs point at the independent mod repos' GitHub Releases (`v0.2.0` zips).

## Live GitHub publication

- Repository: `https://github.com/RemiZlatinis/ellinify` (public).
- Catalog release asset (live, published):
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`
  - Downloaded and hashed: `16,447` bytes, SHA-256
    `512031bf75549fa12cec1f693787d80c9f1be0c40f2475366aa0963a1f13ec54` — byte-identical to
    local `dist/catalog/v1/catalog.json`.
  - App native cache (`~/.cache/ellinify/catalog.json`) records `fetched_at: 2026-12-29T20:24:03Z`
    from that URL.
- Mod repos + `v0.2.0` releases live under `RemiZlatinis`:
  - `RemiZlatinis/shadow-of-mordor-greek-language-pack` (`v0.2.0` release asset
    `shadow-of-mordor-greek-0.2.0.zip`)
  - `RemiZlatinis/shadow-of-war-greek-language-pack` (`v0.2.0` release asset
    `shadow-of-war-greek-0.2.0.zip`)
- App release: `v0.1.0` draft/publish handled by coordinator; asset name
  `Ellinify_0.1.0_amd64.AppImage` at the release URL above.

## Native Xvfb smoke test (summary)

Environment: Ubuntu 26.04 container with `xvfb`, `xdotool`, ImageMagick `import`,
`libfuse2t64` 2.9.9 (FUSE direct AppImage execution). AppImage was run natively (not browser mock
mode) with an isolated fake HOME:

- Fake Steam home: `/tmp/opencode/nativehome` with two fake game trees under
  `.local/share/Steam/steamapps/common/ShadowOfMordor` and `.../ShadowOfWar` (fixture-style
  markers/archcfg only; no real game files).
- Isolation env: `HOME=/tmp/opencode/nativehome` (config/cache/log under that HOME).
- Xvfb display 1280x900, e.g.:

```bash
Xvfb :99 -screen 0 1280x900x24 &
export DISPLAY=:99 HOME=/tmp/opencode/nativehome
./release/Ellinify_0.1.0_amd64.AppImage > /tmp/opencode/appimage-smoke2.log 2>&1 &
import -window root /tmp/opencode/shots/appimage-library.png
```

Steps performed (screenshots in `evidence/appimage/` and `docs/screenshots/appimage-*.png`):

1. Pre-catalog state captured (`appimage-first.png`): catalog fetch error state before network/cache
   was available during first smoke run.
2. Library with live GitHub catalog + both fake Steam games detected (`appimage-library.png`);
   log `appimage-smoke.log` only contains a harmless GLib-GIO WebKit sandbox warning on exit;
   later smoke runs (`appimage-smoke2..6.log`) produced empty stderr (`0` bytes).
3. Seeded fake games with a temporary local catalog whose mod version was `0.1.0`
   (`/tmp/opencode/catalog-0.1.json`, local `file://` payload URLs) using the internal CLI, then
   launched the AppImage with the real live catalog (`0.2.0`).
4. Update UI appeared with badge `2`, «Διαθέσιμες ενημερώσεις: 2» and «Ενημέρωση όλων»
   (`appimage-update-before.png`), progress dialog captured (`appimage-update-progress.png`).
5. Clicked «Ενημέρωση όλων» with `xdotool`; final screen showed success
   «Ενημερώθηκαν όλα τα παιχνίδια.» with both games installed (`appimage-update-after.png`).
6. Game detail page captured with style info and manage section (`appimage-gamepage.png`).

### Update-all result (before → after manifests)

Before the click (seeded via CLI temp catalog `0.1.0`): both fake games had
`_ellinify_backup/manifest.json` with `mod_version: "0.1.0"` and `style: "full"`; the app showed
two available updates and «Ενημέρωση όλων».

After clicking «Ενημέρωση όλων» (native click, live catalog `0.2.0`), both manifests show
(trimmed):

```json
{
  "app_version": "0.1.0",
  "game_id": "shadow-of-mordor-goty",
  "mod_id": "greek-el",
  "mod_version": "0.2.0",
  "recipe_kind": "overlay",
  "style": "full",
  "status": "installed",
  "created_at": "2026-12-29T20:22:06.696842335Z",
  "updated_at": "2026-12-29T20:22:54.604005886Z"
}
```

```json
{
  "app_version": "0.1.0",
  "game_id": "shadow-of-war",
  "mod_id": "greek-el",
  "mod_version": "0.2.0",
  "recipe_kind": "overlay",
  "style": "full",
  "status": "installed",
  "created_at": "2026-12-29T20:22:11.390398414Z",
  "updated_at": "2026-12-29T20:22:56.186642313Z"
}
```

Both `el_overlay` trees and `_ellinify_backup` manifests are present with the real `0.2.0`
payload hashes/sizes (SoM 2 created files; SoW 4 created files), preserving the pristine backup
configs.

## Honest limits

- Built on Ubuntu 26.04 (glibc symbols up to `GLIBC_2.39`); not tested on older distros or a
  real desktop session beyond Xvfb.
- AppImage is **unsigned**; no package signing/repository. No `.deb`/`.rpm`/NSIS bundle built in
  this workspace.
- Windows not built or executed; `src-tauri` Windows compile/NSIS install remain CI/operator
  items.
- No real Steam/game installation touched and no real game launched; fake Steam home under
  `/tmp/opencode/nativehome` only. In-game confirmation remains pending for both games/styles.
- GitHub Actions/CI and release workflows not executed here; GitHub release asset upload is done
  by the coordinator after this commit (URL HEAD 404 at evidence time).
- Website custom domain remains optional (`https://ellinify.example` local fallback only).

## Coordinator addendum — dependency security bump + rebuilt AppImage

- Dependabot alerts on the public repo flagged 3 advisories in `zip` 2.6.1 (1 critical / 1 high / 1 medium). Upgraded `crates/ellinify-core/Cargo.toml` to `zip = 9.10.1` (patched; no API changes needed beyond one test helper `file_names()` adaptation in `contracts_testkit.rs`), `Cargo.lock` updated.
- Re-ran `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --locked` → all 275 Rust tests pass (incl. all payload extraction security tests).
- Rebuilt AppImage (`bun run tauri build --bundles appimage`) and re-ran native Xvfb launch smoke; artifact now 90,438,136 B, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`; uploaded to v0.1.0 release with `--clobber` and verified via download (sha256 match).


## Redesign release (2026-12-30) — Aegean Night dark theme + Nano Banana 3 logo

- App + website redesigned via frontend-design skill: dark "Aegean Night" palette (ink #081216, surface #0E1D23, ivory #F4EFE3, bronze gold #E8B563), GFS Didot + Commissioner Variable fonts (OFL 1.1; Inter removed), cleaner flat surfaces/typography, removed uppercase/tracked labels.
- New logo chosen from Nano Banana 3 exploration (model verified: `openrouter/google/gemini-nano-banana-3`; see `docs/logo-banana3.md`, `assets/brand/banana3/final/`): geometric ivory ε + gold check mark, GFS Didot wordmark, dark app tile. Integrated into `src/app/BrandMark.tsx`, `website/src/components/Logo.astro`, `assets/brand/*`, `website/public/brand/*` (favicons + new 1200×630 OG image) and `src-tauri/icons/` regenerated with `bun run tauri icon`.
- Tests/gates: `bun run typecheck` pass; `bun run test:ui` **338 tests / 19 files** pass; `bun run build:web` pass; `bun run site:typecheck` pass; `bun run site:test` **69 tests + verify_site** pass; `bun run test:scripts` **61 pass**; `cargo test --workspace --locked` unaffected (38 suites, 275 tests pass earlier; zip 9.10.1).
- AppImage rebuilt (`bun run tauri build --bundles appimage`): **90,438,136 B**, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4` (86.24 MiB); launched under Xvfb with live catalog + dark fake-home states; native «Ενημέρωση όλων» update test repeated: both manifests 0.1.0 → 0.2.0 full installed; dark screenshots stored in `docs/screenshots/` (`app-native-*`, `app-library-*`, `website-*`, `brand-logo-*`).
- Release asset `Ellinify_0.1.0_amd64.AppImage` + `SHA256SUMS` re-uploaded to v0.1.0 release with `--clobber`; remote download sha256 verified to match.


## New owl logo integration (2026-12-30, user-provided)

- User supplied the new brand logo (`assets/brand/owl/source.png`, transparent PNG): teal owl mascot with Greek α/λ/ε, speech bubbles, leaf, coral dots and the rounded "ellinify" wordmark. It supersedes the earlier ε+check mark.
- Derived assets (`assets/brand/owl/`, `assets/brand/`): `emblem.png` (owl artwork crop), `wordmark-light.png` (ivory recolor for dark UI), `wordmark-dark.png`, `logo-mark.png`/`logo-mark-256.png` (owl emblem on warm cream rounded tile with gold border), `icon-1024.png`, `logo.png` (full original); web copies in `website/public/brand/{logo-mark.png,wordmark-light.png,logo.png,favicon.svg,favicon-32.png,apple-touch-icon.png,og-image.png}` re-rendered (dark 1200×630 OG with owl badge + wordmark + Greek tagline); `docs/screenshots/brand-logo-preview.png`.
- Integrated: `src/app/BrandMark.tsx` (owl badge `<img>`), app header (`wordmark-light.png`), `website/src/components/Logo.astro` (`/brand/logo-mark.png`) and Header/Footer wordmark images; Tauri icons regenerated from `icon-1024.png` (`bun run tauri icon`); `index.html` meta dark + favicon.svg.
- Tests/gates after integration: `bun run typecheck`; `bun run test:ui` **338 tests / 19 files pass**; `bun run build:web`; `bun run site:typecheck`; `bun run site:test` **69 tests + verify_site**; `bun run test:scripts` **61 pass**; `cargo test --workspace --locked` unchanged.
- AppImage rebuilt: **90,438,136 B**, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4` (86.24 MiB); native Xvfb smoke screenshot (`docs/screenshots/app-native-library-owl.png`) confirms owl badge + ivory wordmark in header against live catalog; re-uploaded to v0.1.0 release.

## Bugfix — install rollback on `default.archcfg` without trailing newline (2026-12-30)

- Symptom: install error dialog `INSTALL_FAILED: post-install verification check failed (changes rolled back)` on Shadow of Mordor GOTY.
- Root cause: when `x64/default.archcfg` has no final newline, appending `..\el_overlay` adds the boundary `\r\n` needed to terminate the original last line. `check_overlay` compared `strip_marker_lines(installed)` with `strip_marker_lines(original)` and rejected that expected boundary `\r\n`, so every install on such a config failed its own post-install check and rolled back.
- Fix (`crates/ellinify-core/src/install.rs`): `config_matches_manifest` accepts the single installer-added boundary `\r\n` when the original stripped config has no trailing newline; the failed-check error detail now lists the failing item id(s). Added regression test `installs_with_crlf_config_missing_final_newline` (SoM + SoW, including restore byte-identical).
- Gates: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` PASS.
- AppImage rebuilt and re-uploaded to `v0.1.0` release with `--clobber`: **90,438,136 B**, sha256 `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4` (GitHub digest verified); `release/SHA256SUMS` updated.

