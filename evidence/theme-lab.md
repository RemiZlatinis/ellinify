# Theme lab — black + logo-feature colours (preview only, not applied)

Date: 2026-12-30 (logo palette pass; added 06 between 01/04, then 07 greener-teal comparison)

## Direction

- Neutral grayscale blacks only: `#000000` → `#101010` → `#141414` → `#1A1A1A` → `#242424`.
- Accent colours sampled from the owl logo: cream `#F4ECDB`, teal `#1FB0CD` (UI `#2CB9D2`),
  amber `#EBB361`, coral `#E67052` (UI `#F08367`), leaf olive `#8EA267` (UI `#98B172` / `#A3BC76`).
- Status colours: success `#98B172`, warning `#EBB361`, danger `#E67052`.

## Variants

| id | Name | Background | Primary | Accent |
|---|---|---|---|---|
| black-teal | 01 Black · Teal | `#000000` | teal `#2CB9D2` | amber `#EBB361` |
| black-amber | 02 Black · Amber | `#000000` | amber `#EBB361` | teal `#3FC1D8` |
| soft-black-coral | 03 Soft Black · Coral | `#101010` | coral `#F08367` | teal `#4CC6DB` |
| charcoal-teal | 04 Charcoal · Teal | `#1A1A1A` | teal `#2CB9D2` | amber `#EBB361` |
| graphite-olive | 05 Graphite · Olive | `#242424` | olive `#A3BC76` | amber `#EBB361` |
| off-black-teal | 06 Off-Black · Teal | `#141414` | teal `#2CB9D2` | amber `#EBB361` |
| off-black-green-teal | 07 Off-Black · Green Teal | `#141414` | green teal `#32C7AE` | amber `#EBB361` |

- Option 06 (`#141414`) is ~80% of the way from 01 (`#000000`) to 04 (`#1A1A1A`), with neutral
  surfaces interpolated in the same ratio (`#1C1C1C`, `#252525`, `#303030`, border `#393939`).
- Option 07 uses the exact same surfaces/amber/cream/status colours as 06; only the teal shifts
  from blue-leaning `#2CB9D2` (~190° hue) to greener `#32C7AE` (~168° hue), with hover `#57D8C2`,
  active `#24AD97`, on `#05201B`, focus `#7FE3D2`.

## What was produced

- `docs/theme-lab/themes.json` — 7 palettes with metadata + base tokens.
- `docs/theme-lab/themes/<id>.css` — ready-to-apply app + website token overrides.
- `docs/theme-lab/picker.html` — interactive CSS-only tab picker (portable, relative images;
  opens on 07 Off-Black · Green Teal).
- `docs/theme-lab/index.html` — full gallery with screenshots + all tokens + Aegean Night baseline.
- `docs/theme-lab/screenshots/` — real website home (1440×960) and app library (1280×900, mock mode)
  screenshots per palette, current baseline, `overview.png`, `between-01-06-04.png`, and
  `teal-compare-01-06-07-04.png`.
- `scripts/theme-lab/build.ts` — contrast audit + generates CSS overrides & gallery.
- `scripts/theme-lab/theme-lab.test.ts` — 3 tests (palette AA pass, token files + screenshots
  exist, gallery/picker reference all variants).
- Supporting cleanup: website header backdrop uses `--color-header`; game banner placeholders use
  `--color-inset`.
- Nothing wired into app/site defaults; shipped theme remains Aegean Night.

## Contrast validation (`bun run scripts/theme-lab/build.ts`)

```
black-teal           PASS  lowest AA pair: primaryOn on primaryActive = 5.87:1
black-amber          PASS  lowest AA pair: dangerOn on danger = 5.98:1
soft-black-coral     PASS  lowest AA pair: primaryOn on primaryActive = 5.32:1
charcoal-teal        PASS  lowest AA pair: muted on surface3 = 5.42:1
graphite-olive       PASS  lowest AA pair: muted on surface3 = 5.07:1
off-black-teal       PASS  lowest AA pair: muted on surface3 = 5.79:1
off-black-green-teal PASS  lowest AA pair: muted on surface3 = 5.79:1
Wrote 7 theme CSS files and docs/theme-lab/index.html
```

37 foreground/background pairs per theme checked (4.5:1 text, 3:1 UI/focus).

## Tests run

| Command | Result |
|---|---|
| `bun test scripts/theme-lab` | 3 pass, 0 fail (115 expects) |
| `bun run test:scripts` | 65 pass, 0 fail (609 expects, 7 files) |
| `bun run typecheck` (root) | PASS |
| `bun run test:ui -- --run src/test/integration/audit.test.ts src/app/App.test.tsx src/test/qa_ui.test.tsx` | 3 files, 115 pass |
| `bun run typecheck` (website) | 0 errors (2 pre-existing hints) |
| `bun test && bun run scripts/verify_site.ts` (website) | 73 pass; `verify_site ok: 6 pages, 80 internal links, 59 local resources, 9 assets, 2 games / 2 mods, 2 payloads verified` |

## Browser verification

- Playwright/Chromium rendered website (`website/dist` via local server) and app (Vite dev server
  `/?mock=1`) with each theme CSS injected as `:root` override; option 07 screenshots added.
- Picker tab test: opens on `Off-Black · Green Teal`; switching showed `Black · Teal`,
  `Charcoal · Teal`, `Off-Black · Teal`, `Off-Black · Green Teal`, `Black · Amber`,
  `Soft Black · Coral`, `Graphite · Olive`; all 14 images loaded; console errors: none.
- Gallery: all 16 images loaded (natural widths 1440/1280/1600), console errors: none;
  page height 6526px.
- Comparison image `teal-compare-01-06-07-04.png`: 1440×778, generated from real screenshots.
