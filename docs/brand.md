# Ellinify — Brand Guide

Ellinify — «Ελληνικές μεταφράσεις για παιχνίδια PC».

Calm, modern, plain. Safe and easy. No game art, no Tolkien trademarks, no clutter.

## Concept

- **Mark:** a rounded-square tile in primary blue `#135A8A` holding a geometric lowercase
  Greek epsilon (ε) drawn with rounded strokes, finished with a gold accent dot `#D9A441`.
  The epsilon stands for Greek; the dot echoes a full stop and a verified check point.
- **Wordmark:** `Ellinify` set in Inter Bold, tight tracking, ink `#1B1F23`.
- **Lockup:** mark + wordmark + Greek subtitle «Ελληνικές μεταφράσεις για παιχνίδια PC».
- **Mood:** editorial, quiet, trustworthy. Flat fills, no gradients.

## Colors

| Token | Hex | Usage |
|---|---|---|
| Primary | `#135A8A` | Mark tile, primary actions, links, focus ring |
| Primary hover | `#0E466C` | Hover/pressed primary states |
| Primary soft | `#E3EEF6` | Soft fills, selected states |
| Accent | `#D9A441` | Accent dot in mark, small highlights, palette swatch |
| Background | `#F6F5F1` | Page background, OG canvas |
| Surface | `#FFFFFF` | Cards, surfaces |
| Surface 2 | `#EFEEE8` | Secondary panels |
| Border | `#E2E0D8` | Hairlines, card borders |
| Text | `#1B1F23` | Wordmark, headings, body text |
| Muted | `#5F6B73` | Subtitle, secondary text |
| Success | `#2E7D4F` | Positive status |
| Warning | `#B26A00` | Caution status |
| Danger | `#B3261E` | Error/refused states |

Light theme only. No gradients.

## Typography

- **Brand / UI font:** **Inter** variable (Greek subset, OFL), bundled via
  `@fontsource-variable/inter`. Fallback: `system-ui, sans-serif`.
- **Brand asset text:** SVGs declare `Inter, 'DejaVu Sans', system-ui, sans-serif`.
  The committed PNG renders were produced with `sharp` (librsvg) in the build container,
  where Inter is not installed as a system font; DejaVu Sans was used as the fallback. Greek
  text (monotonic tonos/dialytika) renders correctly in every committed PNG. Re-render PNGs
  on a machine with Inter installed (or keep the fallback) for a pure Inter rendering.
- Wordmark: bold (700), tracking `-1.5` at 68 px in `logo.svg`.

## Files

### `assets/brand/`
- `logo-mark.svg` — mark only (128×128 viewBox, transparent corners).
- `logo.svg` — horizontal lockup: mark + wordmark + Greek subtitle (720×176 viewBox).
- `icon.svg` — app icon source (1024×1024, 6.25% padding, rounded tile).
- `icon-1024.png` — rendered 1024×1024 app icon; source for Tauri icon generation.
- `og-image.svg` — source for the 1200×630 Open Graph image.

### `assets/`
- `icon.svg` — repo icon source (same design as `assets/brand/icon.svg`; replaced placeholder).

### `src-tauri/icons/`
Generated with `bun run tauri icon assets/brand/icon-1024.png`:
`icon.ico`, `icon.icns`, `icon.png`, `32x32.png`, `64x64.png`, `128x128.png`,
`128x128@2x.png`, `Square*Logo.png` (Windows Store), `StoreLogo.png`, plus the CLI's
default `android/` and `ios/` icon sets.

### `website/public/brand/`
- `logo.svg`, `logo-mark.svg` — copies of the brand SVGs.
- `og-image.png` — 1200×630 social card (wordmark, Greek subtitle, tagline, palette, icon).
- `favicon.svg` — scalable favicon (64×64 viewBox mark).
- `favicon-32.png` — 32×32 favicon.
- `apple-touch-icon.png` — 180×180 full-bleed blue tile (iOS masks corners itself).

## Clear space & minimum size

- Keep clear space around the lockup equal to **half the mark width** (for the 128 px mark:
  64 px) on all sides. Never place text or other marks inside this zone.
- Mark alone: clear space equal to **25% of the mark** on all sides.
- Minimum sizes: mark **24 px**; horizontal lockup **160 px** wide. Below that use the mark only.
- Do not recolor the mark, rotate it, add shadows/gradients, stretch it, or change the ε
  stroke to a sharp style. Do not place the dark wordmark on dark backgrounds; use the mark
  tile alone there.
- Do not add game logos, screenshots, or trademarked art to brand assets.

## Re-rendering

PNGs are produced from SVG with `sharp` (already a root devDependency), e.g.:

```ts
import sharp from "sharp";
await sharp("assets/brand/icon.svg").resize(1024, 1024).png().toFile("assets/brand/icon-1024.png");
```

After changing `icon-1024.png`, regenerate the Tauri set:

```
bun run tauri icon assets/brand/icon-1024.png
```
