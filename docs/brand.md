# Ellinify — brand (Aegean Night)

Dark-first identity for a Greek PC-game localization app. Clean, editorial, calm; deep sea-ink
canvas, marble ivory type, warm bronze gold reserved for primary actions, links, focus and
selection. No neon/gamer RGB, no pure black, no gradients or glow.

## Logo

Current logo (2026-12-30, user-provided transparent PNG): a friendly teal **owl mascot** surrounded
by Greek letters (α, λ, ε), speech bubbles and a leaf, with the rounded lowercase **ellinify**
wordmark. It is presented on dark UI as a warm cream rounded badge (`#F4EDDC` fill, gold `#E8B563`
border) plus an ivory wordmark (`#F4EFE3`). The earlier Nano Banana 3 ε+check exploration in
`assets/brand/banana3/` (`docs/logo-banana3.md`) is kept as history and superseded.

| Asset | Path |
|---|---|
| Source logo (transparent PNG) | `assets/brand/owl/source.png`, `assets/brand/logo.png` |
| Emblem crop / wordmark variants | `assets/brand/owl/{emblem.png,wordmark-light.png,wordmark-dark.png}` |
| App mark badge (cream rounded tile) | `assets/brand/logo-mark.png`, `logo-mark-256.png` |
| App icon tile | `assets/brand/icon-1024.png` |
| Web assets | `website/public/brand/{logo-mark.png,wordmark-light.png,logo.png,favicon.svg,favicon-32.png,apple-touch-icon.png,og-image.png}` |
| Tauri desktop icons | `src-tauri/icons/` (generated from `icon-1024.png` with `bun run tauri icon`) |
| Previous exploration (superseded) | `assets/brand/banana3/` |

App uses `assets/brand/logo-mark-256.png` via `src/app/BrandMark.tsx` and `wordmark-light.png` in the header; website uses `/brand/logo-mark.png` via `website/src/components/Logo.astro` and `/brand/wordmark-light.png` in Header/Footer.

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
