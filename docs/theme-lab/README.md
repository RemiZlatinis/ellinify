# Ellinify — dark theme directions (logo colours, neutral blacks)

**Status:** option 06 «Off-Black · Teal» was selected and applied to the app + website in v0.1.2.
The other variants remain here as a comparison record; the shipped theme is no longer
«Aegean Night».

## Direction

- Backgrounds are **neutral black / grayscale only** (no teal, blue, green or purple tint):
  `#000000` → `#101010` → `#141414` → `#1A1A1A` → `#242424`.
- Accent colours come from the owl logo: **cream** text, **teal** owl body, **amber** beak/feet,
  **coral** wing tips and **olive** leaf.
- Two true-black options, then three progressively lighter black options.

## The five options

| # | Name | Greek | Background | Primary | Accent |
|---|---|---|---|---|---|
| 01 | Black · Teal | Μαύρο & τιρκουάζ | `#000000` (pure black) | teal `#2CB9D2` | amber `#EBB361` |
| 02 | Black · Amber | Μαύρο & κεχριμπάρι | `#000000` (pure black) | amber `#EBB361` | teal `#3FC1D8` |
| 03 | Soft Black · Coral | Απαλό μαύρο & κοραλί | `#101010` | coral `#F08367` | teal `#4CC6DB` |
| 04 | Charcoal · Teal | Κάρβουνο & τιρκουάζ | `#1A1A1A` | teal `#2CB9D2` | amber `#EBB361` |
| 05 | Graphite · Olive | Γραφίτης & ελιά | `#242424` (lightest black) | olive `#A3BC76` | amber `#EBB361` |
| 06 | Off-Black · Teal | Μισομαύρο & τιρκουάζ | `#141414` (closer to 04) | teal `#2CB9D2` | amber `#EBB361` |
| 07 | Off-Black · Green Teal | Μισομαύρο & πράσινο τιρκουάζ | `#141414` (same as 06) | green teal `#32C7AE` | amber `#EBB361` |

Option 06 was added after feedback: it sits about 80% of the way from 01 (`#000000`) to 04
(`#1A1A1A`), so it keeps 04's softer charcoal feel while staying just a step deeper and easy on
the eyes. Background steps: `#000000` → `#141414` → `#1A1A1A`. **Option 06 was selected for the
shipped theme (v0.1.2).**

Option 07 is a controlled comparison against 06: identical `#141414` surfaces, amber, cream and
status colours; only the teal moves greener (`#2CB9D2` ≈ 190° hue → `#32C7AE` ≈ 168° hue), away
from the logo's blue-leaning cyan toward sea-glass teal.

Status colours are shared across variants: leaf/sage `#98B172` for success, amber `#EBB361` for
warning, coral `#E67052` for danger. Text is logo cream `#F4ECDB`.

## See the variants

| What | File |
|---|---|
| Interactive picker (click between all five) | [`picker.html`](picker.html) |
| Full gallery with screenshots + all colour tokens | [`index.html`](index.html) |
| One-image scan | [`screenshots/overview.png`](screenshots/overview.png) |
| Direct 01 / 06 / 04 comparison | [`screenshots/between-01-06-04.png`](screenshots/between-01-06-04.png) |
| Teal comparison: 01 / 06 / 07 / 04 | [`screenshots/teal-compare-01-06-07-04.png`](screenshots/teal-compare-01-06-07-04.png) |
| Per-theme CSS overrides | [`themes/`](themes/) |

The screenshots in this folder show each candidate side by side; the shipped app/website now use
`themes/off-black-teal.css` values in `src/styles/tokens.css` and `website/src/styles/global.css`.

## Contrast check

`bun run scripts/theme-lab/build.ts` checks 37 foreground/background pairs per theme (WCAG AA:
4.5:1 text, 3:1 UI/focus) and regenerates `themes/*.css` + `index.html`.

| Theme | Result | Lowest AA pair |
|---|---|---|
| Black · Teal | PASS | primary-on on primary-active = 5.87:1 |
| Black · Amber | PASS | danger-on on danger = 5.98:1 |
| Soft Black · Coral | PASS | primary-on on primary-active = 5.32:1 |
| Charcoal · Teal | PASS | muted on surface-3 = 5.42:1 |
| Graphite · Olive | PASS | muted on surface-3 = 5.07:1 |
| Off-Black · Teal | PASS | muted on surface-3 = 5.79:1 |
| Off-Black · Green Teal | PASS | muted on surface-3 = 5.79:1 |

## Files

- `themes.json` — canonical base tokens, names and tags.
- `themes/<id>.css` — generated `:root` overrides with both app and website variable names.
- `picker.html` — portable interactive picker (relative paths, opens in any browser).
- `index.html` — generated full gallery (relative paths).
- `screenshots/` — real website home (1440×960) and app library (1280×900, mock mode) with each
  theme's CSS injected as a `:root` override; `site-current.png` / `app-current.png` show the
  shipped Aegean Night for comparison; `between-01-06-04.png` and `teal-compare-01-06-07-04.png`
  compare the teal/charcoal steps side by side.

## Applying a chosen theme

1. Copy `themes/<id>.css` into `src/styles/tokens.css` and `website/src/styles/global.css` (or
   import the override after the existing tokens).
2. Update `<meta name="theme-color">` in `index.html` and `website/src/layouts/BaseLayout.astro`
   to the chosen `--color-bg`.
3. Update palette assertions in `src/test/integration/audit.test.ts`,
   `website/tests/foundation.test.ts` and `docs/brand.md`.
4. Run `bun run check`.

Supporting cleanup already in place: website header backdrop uses `--color-header` and game banner
placeholders use `--color-inset`, so overriding tokens changes the whole site.
