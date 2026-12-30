# Ellinify — brand (Off-Black · Teal)

Dark, calm identity for a Greek PC-game localization app. Neutral black surfaces
(`#141414` → `#1C1C1C` → `#252525` → `#303030`, inset `#0E0E0E`) with the owl logo's own colours:
teal for primary actions and links, amber for highlights and warnings, coral for danger, olive for
success, and warm cream for text. No tinted backgrounds, no gradients or glow.

Theme 06 «Off-Black · Teal» was selected from the theme lab
([`theme-lab/README.md`](theme-lab/README.md)) and applied to app + website.

## Logo

Current logo (2026-12-30, user-provided transparent PNG): a friendly teal **owl mascot** surrounded
by Greek letters (α, λ, ε), speech bubbles and a leaf, with the rounded lowercase **ellinify**
wordmark. It is presented on dark UI as a warm cream rounded badge (`#F4EDDC` fill, gold `#EBB361`
border) plus a cream wordmark (`#F4ECDB`). The earlier Nano Banana 3 ε+check exploration in
`assets/brand/banana3/` (`docs/logo-banana3.md`) is kept as history and superseded.

| Asset | Path |
|---|---|
| Source logo (transparent PNG) | `assets/brand/owl/source.png`, `assets/brand/logo.png` |
| Emblem crop / wordmark variants | `assets/brand/owl/{emblem.png,wordmark-light.png,wordmark-dark.png}` |
| App mark badge (cream rounded tile) | `assets/brand/logo-mark.png`, `logo-mark-256.png` |
| App icon tile | `assets/brand/icon-1024.png` |
| Web assets | `website/public/brand/{logo-mark.png,wordmark-light.png,logo.png,favicon.svg,favicon-32.png,apple-touch-icon.png,og-image.png}` |
| OG source | `assets/brand/og-image.svg` (dark theme 06 lockup, embedded owl + wordmark) |
| Tauri desktop icons | `src-tauri/icons/` (`bun run scripts/brand/build_icons.ts` regenerates the Linux hicolor PNGs from `icon-1024.png`; `icon.ico`/`icon.icns` stay Tauri-generated) |
| Previous explorations (superseded) | `assets/brand/banana3/`, `docs/theme-lab/` |

App uses `assets/brand/logo-mark-256.png` via `src/app/BrandMark.tsx` and `wordmark-light.png` in
the header; website uses `/brand/logo-mark.png` via `website/src/components/Logo.astro` and
`/brand/wordmark-light.png` in Header/Footer.

### Linux hicolor icon sizes

`src-tauri/tauri.conf.json` lists exact scale-1 PNGs `16x16` … `256x256` plus `icon.png` (512×512);
`128x128@2x.png` is kept in the folder but excluded from `bundle.icon`. Tauri 2.13's Linux bundler
treats `@2x` filenames as high-density and writes them under a directory named with their **pixel**
size + `@2` (`128x128@2x.png` 256px → `256x256@2`, which claims 512px), leaving `128x128@2` and
`256x256` missing. GNOME Shell's St icon lookup then picks the 128px icon for a 192px render
(96px @2x) and upscales it, which looks blurry. Shipping 192×192/256×256/512×512 exact-size PNGs
makes the lookup exact; the AUR `PKGBUILD` additionally installs the proper `128x128@2` (256px),
`256x256` (256px), `256x256@2` (512px) and `512x512@2` (1024px) layout for 0.1.3.

## Palette («Off-Black · Teal», theme 06)

| Role | Hex |
|---|---|
| Canvas (bg) | `#141414` |
| Header backdrop | `rgba(13, 13, 13, 0.86)` |
| Surface / surface-2 / surface-3 | `#1C1C1C` / `#252525` / `#303030` |
| Inset | `#0E0E0E` |
| Border / border-strong | `#393939` / `#272626` |
| Text / text-soft / muted | `#E6EAEC` / `#98A7AD` / `#909598` |
| Primary (logo teal) / hover / active | `#00BABE` / `#52CCE0` / `#1FA3BA` |
| Primary on-color | `#020E11` |
| Accent (logo amber) / soft / text | `#36D8D8` / `rgba(235, 179, 97, 0.12)` / `#F4CD96` |
| Success (logo olive) / text | `#98B172` / `#BCD49D` |
| Warning (logo amber) / text | `#EBB361` / `#F4CD96` |
| Danger (logo coral) / hover / text / on | `#E67052` / `#F78A6E` / `#FFA894` / `#260C06` |
| Focus ring | `#7FE0EE` |
| Selection | `rgba(44, 185, 210, 0.28)` |
| Dialog backdrop | `rgba(20, 20, 20, 0.76)` |

Logo feature colours sampled from the owl artwork: teal `#1FB0CD`, amber `#EBB361`, coral
`#E67052`, olive `#8EA267`, cream `#F4ECDB`, deep navy outline `#142E51`. Tokens live in
`src/styles/tokens.css` and `website/src/styles/global.css`.

All foreground/background pairs pass WCAG AA (4.5:1 text, 3:1 UI/focus); verified by
`src/test/integration/audit.test.ts` and `scripts/theme-lab/build.ts`.

## Typography

- **Display:** GFS Didot 400 (Greek + Latin, OFL 1.1) — brand wordmark, page titles, game/mod card
  titles, dialog hero titles, about/settings wordmarks. Bundled via `@fontsource/gfs-didot`.
- **UI/body:** Commissioner Variable 100–900 (Latin + Greek, OFL 1.1) — navigation, body, buttons,
  labels, metadata. Bundled via `@fontsource-variable/commissioner`.
- **Mono:** system monospace stack for paths, hashes, commands only.
- No tracked ALL-CAPS eyebrows or fake mono-micro-labels in UI copy; sentence case and clear
  hierarchy instead. Motion: short state transitions (120–160 ms), reduced-motion respected.

## Usage rules

- Teal is the single primary action colour per view, plus links/focus/selection; amber is a
  secondary highlight and warning colour; coral is reserved for destructive/danger states; olive
  for success.
- Cards are flat 1px-bordered surfaces (16px radius), no drop shadows; dialogs may use a deep
  shadow. Inset panels use darker `#0E0E0E` / surface-2.
- Keep the mark's clear space ≥ half the badge width; the owl badge already supplies its own cream
  tile, so do not place it inside another light container.
- Attribution: GFS Didot © Greek Font Society (Reserved Font Name GFS Didot); Commissioner © The
  Commissioner Project Authors; both SIL OFL 1.1. See `THIRD_PARTY_NOTICES.md`.
