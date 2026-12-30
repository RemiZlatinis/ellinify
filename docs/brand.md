# Ellinify — brand (Aegean Night)

Dark-first identity for a Greek PC-game localization app. Clean, editorial, calm; deep sea-ink
canvas, marble ivory type, warm bronze gold reserved for primary actions, links, focus and
selection. No neon/gamer RGB, no pure black, no gradients or glow.

## Logo

Chosen from the Nano Banana 3 exploration (`assets/brand/banana3/`, full prompts and review in
[`docs/logo-banana3.md`](logo-banana3.md)): a geometric marble-ivory Greek **ε** with square-cut
inscription terminals, paired with a separate bronze-gold **checkmark** (verified install). The
wordmark `Ellinify` is set in GFS Didot.

| Asset | Path |
|---|---|
| Vector mark (transparent, primary) | `assets/brand/logo-mark.svg` |
| App icon tile (vector) | `assets/brand/icon.svg` |
| Raster sources | `assets/brand/icon-1024.png`, `logo-mark-1024.png` |
| Horizontal lockup | `assets/brand/logo.svg` |
| Web assets | `website/public/brand/{logo-mark.svg,logo.svg,favicon.svg,favicon-32.png,apple-touch-icon.png,og-image.png}` |
| Tauri desktop icons | `src-tauri/icons/` (generated from `icon-1024.png` with `bun run tauri icon`) |
| Logo exploration / candidates | `assets/brand/banana3/` |

App inline mark mirrors `assets/brand/logo-mark.svg` in `src/app/BrandMark.tsx`; website inline
mark mirrors it in `website/src/components/Logo.astro`.

## Palette ("Aegean Night")

| Role | Hex |
|---|---|
| Canvas (bg) | `#081216` |
| Surface / surface-2 / surface-3 | `#0E1D23` / `#13272F` / `#1A323B` |
| Border / border-strong | `#1E3942` / `#2E505A` |
| Text / text-soft / muted | `#F4EFE3` / `#D5DED9` / `#93A8A8` |
| Primary (gold) / hover / active | `#E8B563` / `#F4C67B` / `#CF9B4A` |
| Primary on-color | `#1B1306` |
| Accent (sea-glass) | `#66C9BA` |
| Success / warning / danger | `#63D29B` / `#F0B45C` / `#FF8575` |
| Focus ring | `#F2C57A` |
| Dialog backdrop | `rgba(3, 8, 10, 0.72)` |

Logo mark uses ivory `#F2EDE2` and gold `#E6AE5C`; app tile uses `#112026` with `#2A454E` edge.
Tokens live in `src/styles/tokens.css` and `website/src/styles/global.css`.

## Typography

- **Display:** GFS Didot 400 (Greek + Latin, OFL 1.1) — brand wordmark, page titles, game/mod card
  titles, dialog hero titles, about/settings wordmarks. Bundled via `@fontsource/gfs-didot`.
- **UI/body:** Commissioner Variable 100–900 (Latin + Greek, OFL 1.1) — navigation, body, buttons,
  labels, metadata. Bundled via `@fontsource-variable/commissioner`.
- **Mono:** system monospace stack for paths, hashes, commands only.
- No tracked ALL-CAPS eyebrows or fake mono-micro-labels in UI copy; sentence case and clear
  hierarchy instead. Motion: short state transitions (120–160 ms), reduced-motion respected.

## Usage rules

- Gold is for the single primary action per view plus links/focus/selection; everything else uses
  ivory/muted text on ink surfaces with hairline borders.
- Cards are flat 1px-bordered surfaces (16px radius), no drop shadows; dialogs may use a deep
  shadow. Inset panels use darker `#0A171C`/surface-2.
- Keep the mark's clear space ≥ half the checkmark width; do not place the standalone mark on
  gold/light fills (use `icon.svg` tile there).
- Attribution: GFS Didot © Greek Font Society (Reserved Font Name GFS Didot); Commissioner © The
  Commissioner Project Authors; both SIL OFL 1.1. See `THIRD_PARTY_NOTICES.md`.
