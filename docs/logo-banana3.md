# Ellinify — Logo exploration with Nano Banana 3

Date: 2026-12-30 · Workstream: brand exploration (`assets/brand/banana3/**`, this doc)

## Result in one line

**Aegean night / black-figure ink**: a geometric marble-ivory Greek epsilon (ε) answered by a
straight-cut bronze-amber checkmark tick, as a compact 590 × 505 optical unit on `#0B1418`.
Gold: `#E6AE5C` · Marble: `#F2EDE2` · Night: `#0B1418` / tile `#112026`.

Final package: `assets/brand/banana3/final/` (crisp SVG masters + 1024 PNGs + preview + wordmark).

## Generating with Banana 3 — what actually worked

The image tool is `tools.generate_image` (Code Mode), results arrive asynchronously as saved files.

| Model reference tried | Outcome |
|---|---|
| `opencode/gemini-nano-banana-3#high` (user-requested) | **Failed** — "This model is from OpenCode API, which is billed from your balance, not your Go subscription. Your balance is empty." |
| `google/gemini-nano-banana-3#high` | **Failed** — Gemini API free-tier quota: `limit: 0` for `gemini-nano-banana-3`, asks to retry in ~1h15m |
| `openrouter/google/gemini-nano-banana-3` | **Worked** for all 11 successful generations (10 mark candidates + 1 wordmark test) |

Model catalog check (`tools.opencode.models({ type: "image" })`) confirms the display name
**Nano Banana 3** for all three provider entries (`opencode/…` variants `minimal|medium|high`,
`google/…` variants `minimal|medium|high`, `openrouter/google/gemini-nano-banana-3` has no
variants exposed). All successful calls therefore used the OpenRouter route with default (unset)
variant; output is JPEG: `1024×1024` for `aspect: "1:1"`, `1376×768` for the `16:9` wordmark.
The tool saves with the real extension (`.jpg`); candidates were re-containered to PNG with
`sharp` (no visual change).

Two failed provider attempts produced no images. Total successful image generations: **11**
(10 candidates + 1 wordmark reference), inside the ~8–12 budget.

Reproduce a generation (Code Mode / `execute`):

```js
await tools.generate_image({
  prompt: "<exact prompt from the table below>",
  model: "openrouter/google/gemini-nano-banana-3",
  aspect: "1:1",            // "16:9" for the wordmark test
  resolution: "1K",
  path: "assets/brand/banana3/candidates/candidate-XX-name.png",
});
```

## Design brief

- **Product:** Ellinify — open-source Windows/Linux desktop app that safely installs Greek text
  localizations for PC games. Greek UI, curated catalog, calm and trustworthy.
- **Direction:** "Aegean night / black-figure ink" — deep sea-teal/near-black ground, warm marble
  ivory, bronze amber accent. No generic gamer neon, no flag/laurel/Parthenon clipart, no gradients.
- **Core idea:** geometric Greek lowercase epsilon (ε) + verified-install checkmark tick; legible
  at 16 px favicon and 1024 px app icon; flat vector look.
- **Palette:** `#0B1418` night ground · `#112026` icon tile · `#2A454E` tile edge ·
  `#F2EDE2` marble ivory · `#E6AE5C` bronze amber.
- **Typography:** GFS Didot (OFL) for the display wordmark; Commissioner (OFL) for the Greek tagline
  and UI-adjacent text.

## Candidates (`assets/brand/banana3/candidates/`)

All prompts below were sent verbatim with `model: "openrouter/google/gemini-nano-banana-3"`,
`resolution: "1K"`, `aspect: "1:1"`. `_contact-sheet.png` is a labeled review sheet.

### candidate-01-epsilon-tick-ivory.png — first contact sheet / swoosh tick

Prompt:
> Flat vector logo mark for a desktop software brand, a single minimalist geometric Greek lowercase letter epsilon (ε) merged with a checkmark tick. Thick uniform rounded strokes, warm marble ivory (#F2EDE2) epsilon whose lower arm flicks upward into a crisp bronze-amber (#E6AE5C) checkmark. Centered on a solid deep near-black sea-teal background (#0B1418). Geometric sans-serif construction, strong silhouette, balanced negative space, premium timeless tech identity, black-figure pottery ink feel without ornaments. Flat solid colors only, no gradients, no shadows, no texture, no 3D, no photorealistic effects, no mockup. Square 1:1, generous even margins, no text, no words, no other letters, no watermark, no border.

Review: attractive soft swoosh but it reads as an underline/motion tail, not clearly as a check mark. Not centered optically (empty lower-right). Rejected as final; kept as the baseline style reference.

### candidate-02-epsilon-ring-negative-space.png — seal ring

Prompt:
> Minimal flat vector logo symbol for a premium desktop app: a bold circular ring in deep slate teal (#17323A) containing a negative-space cutout of a geometric Greek lowercase epsilon (ε) combined with a checkmark tick, like a stencil or seal. The cut-out mark glows in warm marble ivory (#F2EDE2) with a single amber gold (#E6AE5C) checkmark stroke. Solid deep near-black sea-teal background (#0B1418). Flat solid colors only, crisp vector edges, no gradients, no glow effects, no shadows, no texture, no 3D, no mockup. Square 1:1, perfectly centered, generous margins, no text, no words, no extra letters, no watermark.

Review: strong, classy "seal" composition and the ε + check reads clearly. The outer ring adds a second shape that crowds 16 px favicons and makes lockups heavier. Good alternate/emblem option, not the primary mark.

### candidate-03-appicon-tile.png — first rounded-square app icon

Prompt:
> Flat vector app icon design: a single rounded-square tile centered on a solid deep near-black sea-teal background (#0B1418), tile fill dark sea-teal (#112026) with a very subtle thin inner border in muted teal. Inside the tile, one bold geometric Greek lowercase epsilon (ε) in warm marble ivory (#F2EDE2) with a clean distinct amber gold (#E6AE5C) checkmark tick crossing its lower right opening. Thick uniform strokes, rounded ends, compact balanced silhouette, legible at 16 pixels, premium calm dark-mode desktop software icon, black-figure pottery restraint. Flat solid colors, no gradient, no bevel, no drop shadow, no glass, no gloss, no texture, no 3D, no photo. Straight-on front view, square 1:1, no text, no words, no watermark, no extra symbols.

Review: very good first tile, check nests inside the lower bowl. Tile leaves large outer margins (~20% each side) and the tile edge is a bit faint; rounded check corners feel softer than the sharp black-figure direction. Superseded by candidate-10.

### candidate-04-epsilon-check-balanced.png — detached check, first balanced mark

Prompt:
> Flat vector logo mark, ultra minimal: a bold geometric Greek lowercase epsilon (ε) drawn with thick warm marble ivory (#F2EDE2) strokes, its open right side answered by a crisp, separate, unmistakable bronze amber (#E6AE5C) checkmark tick positioned in the lower right opening. The checkmark has a sharp corner and confident upward right stroke, clearly a tick, not a swoosh. Solid deep near-black sea-teal background (#0B1418). Centered composition, optical balance, modern timeless tech brand mark, geometric sans-serif letterform, strong simple silhouette, generous negative space. Flat solid colors only, no gradients, no shadows, no texture, no 3D, no mockup. Square 1:1, generous margins, no text, no words, no other letters, no watermark.

Review: clear ε + clear tick, sharp editorial terminals, excellent black-figure restraint. Minor issues: whole lockup sits ~40 px right of canvas center, check is smaller relative to epsilon than ideal. Direct ancestor of the final mark.

### candidate-05-epsilon-stroke-check.png — single joined rounded stroke

Prompt:
> Flat vector emblem for a software brand: an abstract geometric mark made of two strokes. First, a single continuous thick stroke in warm marble ivory (#F2EDE2) drawing a simplified rounded lowercase Greek epsilon (ε) as two stacked left-facing arcs connected by a short horizontal middle bar. Second, a bold amber gold (#E6AE5C) checkmark whose short down stroke starts at the epsilon middle bar and whose long stroke climbs up to the right. The two colors join seamlessly into one unified glyph, like a monogram, strong silhouette, equal stroke weight, rounded caps. Solid deep near-black sea-teal background (#0B1418). Pure flat vector, no gradients, no glow, no shadow, no texture, no 3D, no text, no extra letters, no watermark. Square 1:1, centered with ample margin.

Review: clever unified glyph and friendly rounded look, but the check growing straight out of the middle bar makes the bottom bowl ambiguous, and the round caps feel less "inscriptional". Good alternate, not final.

### candidate-06-epsilon-check-refined.png — refine attempt (overlap)

Prompt:
> Flat vector logo mark, refined masterwork: a geometric Greek lowercase epsilon (ε) in warm marble ivory (#F2EDE2) with thick uniform strokes and subtly rounded stroke terminals, paired with a compact crisp amber gold (#E6AE5C) checkmark tucked closely into the lower right opening of the epsilon like a puzzle piece. The checkmark has a clear sharp-cornered V shape with its long arm rising up-right. One cohesive compact silhouette, optically centered on the canvas with equal margins. Solid deep near-black sea-teal background (#0B1418). Premium calm dark-mode software brand, Aegean night and black-figure pottery ink spirit, timeless and minimal. Pure flat solid colors with crisp clean vector edges, no gradients, no shadows, no glow, no texture, no noise, no 3D, no mockup. Square 1:1, no text, no words, no extra letters, no symbols, no watermark, no border.

Review: model interpreted "tucked like a puzzle piece" as touching/overlapping the ivory lower arc, creating a clipped notch where amber meets ivory. Rejected — the comparison proved a clean gap between ε and tick is essential.

### candidate-07-epsilon-verified-badge.png — epsilon + amber verified badge

Prompt:
> Flat vector logo mark: a bold geometric Greek lowercase epsilon (ε) in warm marble ivory (#F2EDE2) with thick rounded strokes, centered slightly left, plus a clean amber gold (#E6AE5C) circular verification badge overlapping its lower right corner, with a crisp checkmark cut out of the amber circle in the deep background color (#0B1418). A thin gap of background color separates the badge from the epsilon. Solid deep near-black sea-teal background (#0B1418). Simple, confident, premium app icon feel, strong silhouette, reads clearly at small size, Aegean night palette. Flat solid colors only, crisp vector edges, no gradients, no shadows, no glow, no texture, no 3D, no mockup. Square 1:1, optically centered, generous margins, no text, no words, no watermark, no extra symbols.

Review: strongest runner-up — iconic, warm, instantly readable, great small-size mass. It leans toward "verified social account" badge semantics and has a small rendering irregularity where the badge grazes the epsilon. Slightly more app-consumer than timeless-editorial; kept as alternate direction.

### candidate-08-one-stroke-check-epsilon.png — abstract single-stroke

Prompt:
> Abstract flat vector monogram symbol for a software brand: a single seamless rounded-stroke glyph. Its upper part is a warm marble ivory (#F2EDE2) geometric lowercase epsilon top bowl with a short middle bar; the stroke then flows down into a crisp amber gold (#E6AE5C) checkmark forming the lower part, with the long arm sweeping boldly up to the right. One continuous unified stroke with uniform thickness and rounded caps, inventive but instantly legible, balanced negative space, compact centered silhouette. Solid deep near-black sea-teal background (#0B1418). Pure flat vector, solid colors only, crisp edges, no gradients, no shadows, no glow, no texture, no 3D, no text, no extra letters, no watermark. Square 1:1, centered with generous even margins.

Review: distinctive but reads as a "3" turning into a swoosh; epsilon ambiguity too high, color split awkward. Rejected.

### candidate-09-mark-refined-final.png — SELECTED primary mark

Prompt:
> Precise flat vector brand mark on a solid deep near-black sea-teal background (#0B1418), dead centered. Left: a bold geometric Greek lowercase epsilon (ε) in warm marble ivory (#F2EDE2), thick uniform strokes, clean flat cut terminals like carved inscription lettering, middle bar ending cleanly. Lower right: a crisp bronze amber (#E6AE5C) checkmark tick with the same stroke thickness, sharp square-cut ends, clean V corner, rising confidently up-right. A clear even gap of background color separates the checkmark from the epsilon; no overlap, no touching, no swoosh, no curve on the checkmark. The pair together forms one compact balanced silhouette fitted inside the central 60 percent of the canvas, with equal outer margins on all sides. Flat solid colors only, razor sharp vector edges, no gradients, no shadows, no glow, no texture, no grain, no vignette, no 3D, no mockup. Square 1:1, no text, no words, no extra letters, no border, no watermark.

Review: best of all criteria — exact optical centering (measured art bbox x 216–806, y 259–764 → centre 511, 511.5), proportional ε (319 × 505 px) and check (308 × 253 px, ~66 px stroke), clean gap, crisp square-cut ends, no artifacts, reads as both Greek ε and a confident verified tick. Selected as final.

### candidate-10-appicon-refined.png — SELECTED app icon reference

Prompt:
> Precise flat vector desktop app icon, straight-on front view, dead centered on a square 1:1 canvas. A single rounded-square tile occupying the central 80 percent of the canvas, tile fill deep sea-teal (#112026) with a subtle 8-pixel muted teal border (#284852), large uniform corner radius. Inside the tile, a compact mark dead centered: a bold geometric Greek lowercase epsilon (ε) in warm marble ivory (#F2EDE2) on the left with clean cut terminals, and a crisp bronze amber (#E6AE5C) straight-edge checkmark tick tucked in its lower right opening with a clear gap of dark tile between them. Thick uniform strokes, strong contrast, minimal, balanced, legible at 16 pixels, premium calm dark-mode software icon. Outer canvas background solid near-black sea-teal (#0B1418). Flat solid colors only, razor sharp vector edges, no gradient, no bevel, no drop shadow, no glass, no gloss, no texture, no noise, no 3D. No text, no words, no watermark, no other symbols.

Review: same mark language as candidate-09 inside a quiet rounded tile. The model's tile sits at ~67% width with a large outer ground; our SVG master standardises it to a real app-icon geometry (tile inset 64 px, radius 216, transparent corners, mark at 95% of the mark grid) while keeping the look.

### Wordmark reference (not a mark candidate) — `raw/wordmark-nano.png`

Generated with `aspect: "16:9"` (1376×768) and later moved out of `candidates/` so the candidate
set stays at 10:

> Elegant typographic wordmark lockup for a premium open-source software brand: the single word "Ellinify" in a refined high-contrast Greek Didot serif typeface (GFS Didot style, fine hairlines, ball terminals, capital E, lowercase llinify) in warm marble ivory (#F2EDE2), perfectly spelled, crisp, generously spaced, centered horizontally on a solid flat deep near-black sea-teal background (#0B1418). A tiny subtle bronze amber (#E6AE5C) accent dot after the word is optional and omitted. Editorial, calm, timeless, luxury publishing feel, flat solid colors, clean razor-sharp text edges, no gradients, no shadows, no glow, no texture, no 3D, no mockup, no extra words, no taglines, no other letters, no watermark. Wide horizontal banner composition 16:9 with ample margins.

Review: spelled "Ellinify" correctly and nailed the Didot mood. Kept as a reference render
(`final/wordmark-nano.png`). The production `wordmark.png` uses the real GFS Didot font instead
(crisper, reproducible, proper Greek font license) and matches the reference closely.

## Critical review summary

| Criterion | 04 | 07 | 02 | 05 | 09 (final) |
|---|---|---|---|---|---|
| Silhouette / balance | good (off-centre) | strong | strong | good | **best** (dead centred, 59% wide) |
| 16 px legibility | tick small | circle reads well | ring crowds | soft | **clear** (thick tick) |
| Distinctiveness | good | high (badge trope) | high | medium | **high, ownable** |
| Greek feel without cliché | high | high | high | high | **high (inscriptional)** |
| Cleanliness / artifacts | clean | tiny grazing artifact | clean | clean | **cleanest** |
| Works with GFS Didot wordmark | good | slightly busy | formal | friendly | **excellent** |

Why 09 over 07 (verified badge): the badge is immediately readable but carries "social verified
account" connotations and a rounder, more consumer-app tone. 09 keeps the editorial
"carved inscription + bronze tick" character, pairs better with GFS Didot, and has the cleanest
geometry. Why not 02 (ring seal): the ring is attractive but adds a third mass and disappears at
16 px.

## Final assets (`assets/brand/banana3/final/`)

| File | What it is |
|---|---|
| `mark.svg` | **Vector master** (transparent background, 1024 viewBox) — crisp geometric redraw of candidate-09. ε: ivory `#F2EDE2`, 59-unit butt-cut strokes; tick: amber `#E6AE5C`, 66-unit 45° stroke, gap to ε. |
| `mark-1024.png` | 1024×1024 PNG rendered from `mark.svg` on `#0B1418`. |
| `mark-transparent-1024.png` | Same mark on transparent background (for compositing on dark UI). |
| `app-icon.svg` | **App-icon vector master**: rounded tile (`#112026`, edge `#2A454E`, 64 px inset, r=216) with the mark at 95%; transparent outer corners. |
| `app-icon-1024.png` | 1024×1024 PNG rendered from `app-icon.svg`. |
| `wordmark.png` | GFS Didot wordmark "Ellinify" in `#F2EDE2`, transparent background, trimmed + 24 px padding (869×287). |
| `wordmark.svg` | Same wordmark as live text (needs GFS Didot; convert to outlines before shipping anywhere without the font). |
| `wordmark-nano.png` | Raw Nano Banana 3 wordmark reference (1376×768, on `#0B1418`). |
| `lockup-dark.svg` | 1600×900 horizontal lockup source: mark + hairline + GFS Didot wordmark + Commissioner Greek tagline «Ελληνικές μεταφράσεις για παιχνίδια PC». |
| `preview-dark.png` | 1600×900 raster of `lockup-dark.svg` — review mockup. |
| `sizes-preview.png` | Legibility strip: mark at 16/24/32/48/64/128 px and app icon at 16/32/64/128 px. |

Review evidence: `assets/brand/banana3/candidates/_contact-sheet.png` (all 10 candidates).

### Geometry notes (SVG ↔ Banana 3 match)

The final mark is a clean manual vector reconstruction of candidate-09 (same approach as
candidate-04, whose pixel runs were measured):
- ε outer bbox ≈ 319 × 505 inside 1024; drawn with stroke 59 and butt caps; optical centre
  of the combined ε + tick is (511, 511.5) — dead centre after the `translate(-81 0)` shift.
- tick centreline `M 515 556 L 599 640 L 784 455` (45° arms), stroke 66, miter join,
  square-cut ends; outer bbox ≈ 492–807 × 432–687. Combined mark spans 215–807 × 256–767
  (592 × 511) = 58% of the 1024 canvas — identical to candidate-09's measured 590 × 505 lockup.
- App icon: tile fills 64–960 px (896 px), corner radius 216, edge stroke 10; mark scaled 0.95
  around the tile centre, so glyph occupies ≈ 55% of the tile.

## Regenerate / rebuild

1. Generate candidates with the exact prompts above and `model: "openrouter/google/gemini-nano-banana-3"`.
2. Install fonts (OFL, from Google Fonts GitHub) for wordmark/preview rendering:
   ```sh
   mkdir -p ~/.local/share/fonts
   curl -fsSL -o ~/.local/share/fonts/GFSDidot-Regular.ttf https://github.com/google/fonts/raw/main/ofl/gfsdidot/GFSDidot-Regular.ttf
   curl -fsSL -o ~/.local/share/fonts/Commissioner.ttf 'https://github.com/google/fonts/raw/main/ofl/commissioner/Commissioner%5BFLAR,VOLM,slnt,wght%5D.ttf'
   fc-cache -f
   ```
3. Render all final PNGs from SVGs:
   ```sh
   bun assets/brand/banana3/scripts/build-final.ts
   ```
   (sharp's librsvg rasterises at 1.333× the SVG pixel size; the script resizes to the
   exact 1024 / 1600×900 targets.)
4. Rebuild the candidate contact sheet:
   ```sh
   bun assets/brand/banana3/scripts/review.ts
   ```

## Integration notes for coordinator

- Use `final/mark.svg` / `final/app-icon.svg` as UI/website/Tauri sources. `app-icon-1024.png`
  is the intended input for `bunx tauri icon`; regenerate favicons from `app-icon.svg` or
  `mark.svg` on `#0B1418`.
- Do not overwrite `assets/brand/*`, `src-tauri/icons/**`, `website/public/brand/**` from this
  workstream — integration is a coordinator step.
- Keep `wordmark.svg` only in environments with GFS Didot installed, or outline the text.
  `wordmark.png` is already rasterised.
- Fonts used are OFL (GFS Didot, Commissioner); add attributions to `THIRD_PARTY_NOTICES.md`
  if bundles ship the font files.
- Old brand tokens in the repo (`#135A8A` blue, Inter) are untouched and superseded only if
  the coordinator decides to adopt this direction.
