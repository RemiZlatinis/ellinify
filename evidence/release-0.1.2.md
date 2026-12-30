# Release v0.1.2 — «Off-Black · Teal» (theme 06) + rebuilt release assets

Date: 2026-12-30
Status: **published** — GitHub release `v0.1.2` published as Latest at `2026-12-30T09:38:48Z`
(<https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.2>). Theme commit `0f83d78`
(`Theme 06 Off-Black Teal + v0.1.2 release prep`), CI `main` run
[52721875676](https://github.com/RemiZlatinis/ellinify/actions/runs/52721875676) success,
release run [52721881429](https://github.com/RemiZlatinis/ellinify/actions/runs/52721881429)
success (Linux + Windows builds, draft created and assets uploaded; draft published manually with
release notes updated).

## What changed

- Theme 06 «Off-Black · Teal» selected from `docs/theme-lab/` and applied to app + website:
  - bg `#141414`, header `rgba(20,20,20,0.86)`, surfaces `#1C1C1C` / `#252525` / `#303030`,
    inset `#0E0E0E`;
  - borders `#393939` / `#585858`; text `#F4ECDB` / `#DAD2C1` / muted `#B2AB9E`;
  - primary teal `#2CB9D2` (hover `#52CCE0`, active `#1FA3BA`, on `#031C22`);
  - accent/warning amber `#EBB361` (`#F4CD96` text), success olive `#98B172` (`#BCD49D` text),
    danger coral `#E67052` (`#F78A6E` hover, `#FFA894` text, `#260C06` on), focus `#7FE0EE`;
  - selection `rgba(44,185,210,0.28)`, backdrop `rgba(20,20,20,0.76)`.
- `src/styles/tokens.css`, `website/src/styles/global.css`, `index.html`,
  `website/src/layouts/BaseLayout.astro` (`theme-color #141414`), website header/banner token
  cleanup (`--color-header`, `--color-inset`), OG image (`website/public/brand/og-image.png` +
  `assets/brand/og-image.svg`) regenerated with the new palette.
- App + website tests updated to the new palette; `audit.test.ts` WCAG AA pairs all pass.
- Version bumped `0.1.1` → `0.1.2` in `package.json`, `website/package.json`,
  `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `crates/ellinify-{core,api,cli}/Cargo.toml`,
  `Cargo.lock`, `src-tauri/Cargo.lock`, app mock/fallbacks/tests, Rust version tests,
  `website/src/config.ts` (`LINUX_DOWNLOAD_URL` → `Ellinify_0.1.2_amd64.AppImage`) and
  `website/src/pages/index.astro` (`softwareVersion: "0.1.2"`).
- Docs updated: `README.md`, `docs/release.md`, `docs/brand.md`, `docs/ux-audit.md`,
  `docs/website-deploy.md`, `docs/architecture.md`, `docs/theme-lab/README.md`,
  STATUS/VERIFICATION; `docs/screenshots/website-*.png` and
  `docs/screenshots/app-native-library-owl.png` refreshed with the new theme.

## Local gate

`TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check` → exit 0
(log: `evidence/theme06-release-check.log`):

- Rust: 39 test-result groups, **279 passed, 0 failed** (fmt/clippy clean);
- app TypeScript: `bun run typecheck` pass; UI **338 tests** pass; `build:web` pass;
- scripts: **65 pass, 0 fail** (609 expects; includes theme-lab 3 tests);
- catalog: validate 2 games / 2 mods / 2 payloads; build ok; payloads verify ok (2 payloads,
  11 files);
- website: typecheck pass; `site:test` **73 pass**; `verify_site ok: 6 pages, 80 internal links,
  59 local resources, 9 assets, 2 games / 2 mods, 2 payloads verified (sha256 + size)`.

Note: the first `bun run check` attempt hit `No space left on device` because `/tmp` (tmpfs,
16 GB) was full; reran with `TMPDIR=/home/remi/.cache/ellinify-tmp` (disk-backed) and it passed
with no code change.

## Published release assets (`v0.1.2`)

All five assets downloaded to local `release/` (gitignored; old `v0.1.0` files backed up outside
the repo) and verified with `(cd release && sha256sum -c SHA256SUMS.txt)` → all OK:

| Asset | Size (bytes) | SHA-256 |
|---|---|---|
| `Ellinify-0.1.2-1.x86_64.rpm` | 7,538,278 | `80faad20ad15e831f2b125b4d367a797a33ae168b6113af1e5d3fe67e622b54c` |
| `Ellinify_0.1.2_amd64.AppImage` | 85,428,728 | `b88b54f10ed5361f9f1e21589a840a624233bfa0cacdd499ae7fe7f944d115f9` |
| `Ellinify_0.1.2_amd64.deb` | 7,532,594 | `4e4b979ea91e50a189e6f332b0e0d4e9a27c422ed64f3a49479355dddcd93fc5` |
| `Ellinify_0.1.2_x64-setup.exe` | 4,060,447 | `38e9a95c97ced392638f24ede31d307949acddfa8066abea094eb43e178a5110` |
| `SHA256SUMS.txt` | 376 | `eba909c7a51e9738a3eb95f0f6dab3ecac860cf57c3619a3246ef742752b4531` |

- `https://github.com/RemiZlatinis/ellinify/releases/latest` resolves to `v0.1.2`.
- Public download
  `https://github.com/RemiZlatinis/ellinify/releases/latest/download/Ellinify_0.1.2_amd64.AppImage`
  was downloaded fresh; its SHA-256 is
  `b88b54f10ed5361f9f1e21589a840a624233bfa0cacdd499ae7fe7f944d115f9` (matches `release/` and
  the GitHub asset digest).
- Local `release/SHA256SUMS.txt` contains all four artefacts + the AppImage in sorted order.

## Live website verification (https://ellinify.remiservices.uk)

Vercel deployed commit `0f83d78` automatically. Live checks after deployment:

- HTML contains `<meta name="theme-color" content="#141414" />` and Linux download link
  `.../releases/latest/download/Ellinify_0.1.2_amd64.AppImage`.
- Live CSS (`/_astro/BaseLayout.BurE4403.css`) contains `--color-bg:#141414`,
  `--color-text:#f4ecdb`, `--color-primary:#2cb9d2`, `--color-accent:#ebb361`.
- Live `/brand/og-image.png` SHA-256 matches local `website/public/brand/og-image.png`
  (`c954721cf11ca2fbfc2996cdf69a0e518ec2d467bdc6bedc4f977f316e06b049`).

## Native AppImage smoke test (`v0.1.2`)

The published AppImage was run natively under Xvfb `:97` (1280×900) inside `dbus-run-session`
with an isolated fake HOME (`/home/remi/.cache/ellinify-smoke-home`), fake Steam games copied from
`fixtures:make` (`ShadowOfMordor`, `ShadowOfWar`), live GitHub catalog, fake `XDG_RUNTIME_DIR`:

- Window mapped `1120x760` (`Ellinify`); footer shows `Έκδοση 0.1.2` and remote catalog source.
- Both fake games detected; library cards use theme 06 surfaces `#1C1C1C` on `#141414` with teal
  install buttons (`#2CB9D2`), amber/cream accents and cream wordmark/owl badge.
- Screenshot: `docs/screenshots/app-native-library-owl.png` (copy in
  `evidence/release-v0.1.2-appimage-library.png`).
- Note: `import` needed a running D-Bus session; without it GTK/WebKit only mapped a 10×10
  helper window. With `dbus-run-session` the app window rendered normally; harmless Mesa
  DRI3 warning only.
