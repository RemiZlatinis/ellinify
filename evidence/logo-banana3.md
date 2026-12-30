# Evidence — logo-banana3 (brand exploration)

Date: 2026-12-30

## Model verified

- Requested `opencode/gemini-nano-banana-3#high` → failed: OpenCode API balance empty.
- Fallback `google/gemini-nano-banana-3#high` → failed: Gemini free-tier quota `limit: 0`.
- Working route: **`openrouter/google/gemini-nano-banana-3`** (catalog name "Nano Banana 3",
  no variants exposed). All 11 successful generations used this exact model reference:
  10 mark candidates (`aspect: "1:1"`, `resolution: "1K"`, 1024×1024 JPEG outputs converted
  to PNG) + 1 wordmark test (`aspect: "16:9"`, 1376×768).

## Deliverables

- `assets/brand/banana3/candidates/` — 10 candidate PNGs (`candidate-01` … `candidate-10`) +
  `_contact-sheet.png`.
- `assets/brand/banana3/raw/wordmark-nano.png` — raw Banana 3 wordmark reference.
- `assets/brand/banana3/final/` — `mark.svg`, `mark-1024.png`, `mark-transparent-1024.png`,
  `app-icon.svg`, `app-icon-1024.png`, `wordmark.svg`, `wordmark.png`, `wordmark-nano.png`,
  `lockup-dark.svg`, `preview-dark.png`, `sizes-preview.png`.
- `assets/brand/banana3/scripts/` — `build-final.ts` (re-render final PNGs from SVG masters),
  `review.ts` (contact sheet).
- `docs/logo-banana3.md` — exact prompts, findings, review, geometry, regeneration steps.

## Final choice

Candidate-09-mark-refined-final (primary mark: geometric ivory Greek ε + square-cut amber
checkmark tick, clean gap, dead centred; mark spans 592×511 px in 1024 viewBox) and
candidate-10-appicon-refined (rounded-square `#112026` tile with `#2A454E` edge and centred mark).
Primary mark traced as crisp SVG (`mark.svg`) and rendered at 1024 on `#0B1418`; app icon SVG
standardised to 64 px inset / r=216 / transparent corners and rendered 1024×1024.
Wordmark rendered with GFS Didot (OFL); Greek tagline in Commissioner (OFL) on `#0B1418`.

## Commands run

- `bun assets/brand/banana3/scripts/build-final.ts` → pass (rendered mark, transparent mark,
  app icon, sizes strip, wordmark, preview, wordmark-nano copy).
- `bun assets/brand/banana3/scripts/review.ts` → pass (10-candidate contact sheet).
- Image inspection via `read` on all 10 candidates, contact sheet, final PNGs, preview and
  wordmark reference. Small-size legibility checked at 16/24/32/48/64/128 px
  (`final/sizes-preview.png`).
- Fonts: GFS Didot + Commissioner fetched from Google Fonts GitHub into
  `~/.local/share/fonts` for preview/wordmark rendering only (not committed, not bundled).

## Limitations / notes

- Nano Banana 3 outputs raster JPEGs with mild background noise/vignette; final SVG/PNG assets
  are crisp manual vector reconstructions (colors exact `#0B1418` / `#112026` / `#F2EDE2` /
  `#E6AE5C`) rather than auto-traces.
- `wordmark.svg` depends on the GFS Didot font being installed; outline before shipping.
- No repo code, existing brand files, Tauri icons or website assets were modified.
