# Ellinify app — UX, accessibility & visual audit (A22)

Date: 2026-12-29 (updated 2026-12-30 for the «Off-Black · Teal» theme 06, replacing the earlier
«Aegean Night» D1 dark redesign)
Scope: `src/**` app UI (library, game page, install flow, manage/restore, settings, about) in
mock mode. Dark theme («Off-Black · Teal», option 06), Greek UI.

Method: manual code review + Testing Library integration/a11y tests + a WCAG contrast test that
parses `src/styles/tokens.css` + headless Chromium (cached Playwright browser binary, no new npm
dependency) for screenshots and overflow measurements. `axe-core` is not a dependency and was not
added; the checks below are explicit assertions in `src/test/integration/`.

## «Aegean Night» dark redesign (D1, 2026-12-30)

The light theme was rejected by the operator. The app now uses a dark, editorial palette grounded
in the Aegean: deep sea-ink canvas (`#081216`), layered ink surfaces (`#0E1D23`, `#13272F`,
`#1A323B`, inset `#0A171C`), marble ivory text (`#F4EFE3` / `#D5DED9` / muted `#93A8A8`) and warm
bronze-gold as the single accent (`#E8B563`; dark ink `#1B1306` on gold). Sea-glass, success,
warning and danger have soft tints and readable text variants. `color-scheme: dark` is set.

- **Typography:** GFS Didot (400) for the brand wordmark, page `h1` titles, game/mod card titles,
  dialog titles and the About/Settings wordmark; Commissioner Variable for all UI text (400 body,
  550 labels/navigation, 600–650 buttons/headings). Inter removed from `main.tsx` and credits.
- **Cleanup, not just recolor:** removed every `text-transform: uppercase` tracked eyebrow
  (library source label, manage meta labels, settings labels); labels are now sentence-case muted
  Commissioner. Cards use flat 1px borders and 16px radius with no drop shadow; nested panels
  (path row, chooser, style options, installed info, settings game rows, safety panel) sit on the
  darker inset `#0A171C` with 12px radius. Dialogs are the only deep-shadow surface. The sticky
  header is translucent ink with a 12px backdrop blur; active nav is gold text on a soft gold pill;
  the update badge is gold with ink text. Gold is reserved for primary actions, focus rings,
  selected state and links so the warm accent stays an event, not wallpaper.
- **Controls:** primary button is solid gold with ink text at weight 650 (radius 10); secondary is
  surface + `border-strong`; ghost is muted → ivory on hover; danger is coral with ink text.
  Style/candidate radios use a custom gold check indicator so selected state reads as
  gold border + gold-soft tint + check. Focus-visible ring is gold 2px with 2px offset everywhere;
  scrollbars are dark; motion is limited to 140–160ms colour/border transitions plus existing
  spinner/progress feedback, disabled under `prefers-reduced-motion`.
- **Brand mark:** inline mark recolored to gold tile, sea-ink epsilon, ivory dot (API unchanged;
  logo agent may replace it later).

## Checklist findings and fixes

| Area | Finding | Action |
|---|---|---|
| Restore feedback (known issue) | Restore started in `ManageSection` switched status to `not_installed`, unmounting the section and hiding the restored/partial notice. | **Fixed** in `src/features/game/GamePage.tsx`: surfaces `restoreResult` when `ManageSection` is unmounted (single alert, no duplicate while manage is visible), clears stale results on install/unmount. Tested in `app.test.tsx` and `GamePage.test.tsx`. |
| Footer wiring | Footer version/catalog label were static optional props only. | **Fixed** in `src/App.tsx`: `FooterMeta` reads provider state (version + `Πηγή καταλόγου: …`) with graceful fallback when rendered without provider; explicit props still win. |
| Route focus | Changing views left focus on a removed control. | **Fixed** in `src/App.tsx`: after first render, view changes focus `<main>` (`tabIndex=-1`, `preventScroll`). Tested in `a11y.test.tsx`. |
| Keyboard focus order | No unexpected tab stops; order is skip link → brand → header nav → page actions. | Verified by test. Skip link targets `#main-content`; `:focus-visible` ring is global. |
| Dialog focus trap | `Dialog` traps Tab/Shift+Tab, closes on Esc/backdrop, restores focus to the opener; non-dismissible progress dialog has no close button and ignores Esc/backdrop. | Verified in integration tests (restore confirm dialog + install progress dialog) and existing `ui.test.tsx`. |
| Progress announcements | Progress message had implicit live via `role=status`. | **Improved** in `InstallFlowDialog.tsx`: explicit `aria-live="polite" aria-atomic="true"` on the phase message; progressbar exposes min/max/now and label. Phase list has `aria-label` and `aria-current="step"`. |
| Feedback announcements | Alerts use `role="status"` (info/success) or `role="alert"` (warn/danger); busy restore text has `role="status"`. | Verified. |
| Form labels / inputs | Candidate chooser fieldset + legend labels wrapping radio inputs; no unlabeled inputs. | Verified by test (`getByRole("group")`, radio accessible names). |
| Region labels | `InstallLocationCard` had `aria-labelledby` on a plain `div`. | **Fixed**: added `role="region"` in `InstallLocationCard.tsx`. |
| Heading hierarchy | One `h1` per view; no skipped levels across library, game (normal + installed), settings, about. | Verified by test. |
| Contrast (text) | `--color-warning` (#B26A00) used as small text failed AA on white/bg (4.24/3.89) and on warning-soft (3.72); chooser problem list and check-issue summary affected. Pills hardcoded darker values. | **Fixed**: added accessible text tokens in `tokens.css` (`--color-warning-text #7A4700`, `--color-success-text #1F5C39`, `--color-danger-text #8C1C16`, `--color-accent-text #6F4A06`); switched pill text, chooser problem text, install note and check-issue summary to them. Icons keep `--color-warning` (≥3:1 non-text). Tested in `audit.test.ts`. |
| Greek copy consistency | Settings differed from copy deck: `Αλλαγή φακέλου` used even with no path, `Αυτόματη ανίχνευση` for clear override, `Δεν έχει βρεθεί` for no path. | **Fixed** in `settings/copy.ts` + `SettingsPage.tsx`: `Επιλογή φακέλου` / `Άλλαξε φάκελο` by state, `Καθαρισμός επιλογής`, `Δεν έχει οριστεί φάκελος`. |
| English UI leftovers | No English action labels on library, game, installed game + restore dialog, settings, about. | Verified by rendered-text regex and Greek-button checks in `app.test.tsx`; copy modules scanned for non-Greek strings except proper nouns/technical names in `audit.test.ts`. |
| Unsafe HTML | No `dangerouslySetInnerHTML` / `innerHTML` in `src`. | Verified by source scan test. |
| Reduced motion | Global `prefers-reduced-motion` rule in `base.css`; game phase spinner disabled in `game.css`. | Verified by source test; progress fill transition is covered by the global rule. |
| Layout / overflow | No horizontal overflow at 900px or 1120px viewports in library, game+manage, settings, about. Header/footer inner width was inset 24px more than main content above 1088px. | **Fixed** shell content width alignment (`max-width: calc(var(--container-max) + 48px)` with 24px padding). Added `overflow-wrap: anywhere` for long card/page titles and `min-width: 0` on game header. Long paths ellipsis in library card and wrap in details/settings. |
| Screenshots | Playwright is not a dependency. | Captured with cached Chromium headless via CDP (no new dependency): `docs/screenshots/{app-library-update-all,app-library-installed,app-native-update-banner,app-native-update-done,app-native-game,app-native-game-manage,website-home,website-games,website-safety,website-requests,website-credits,brand-logo-preview}.png`. |

## Contrast measurements (WCAG 2.x) — Aegean Night

`src/test/integration/audit.test.ts` parses `tokens.css` (hex and rgba), alpha-composites soft
tints over `bg`/`surface`, and asserts every pair below. Text pairs (AA ≥ 4.5:1):

| Pair | Ratio |
|---|---|
| text / bg, surface, surface-2, surface-inset | 16.51, 15.02, 13.47, 15.88 |
| text-soft / bg, surface, surface-2, surface-inset | 13.78, 12.54, 11.24, 13.26 |
| muted / bg, surface, surface-2, surface-inset | 7.58, 6.90, 6.19, 7.30 |
| muted / primary-soft over surface | 5.35 |
| text-soft / primary-soft, warning-soft, success-soft, danger-soft (over surface) | 9.72, 9.51, 9.82, 10.48 |
| primary-on / primary, primary-hover, primary-active | 9.82, 11.56, 7.39 |
| danger-on / danger, danger-hover | 7.76, 9.30 |
| primary / surface, bg, primary-soft over surface | 9.21, 10.12, 7.13 |
| primary-hover / primary-soft over surface | 8.40 |
| accent / surface, bg, accent-soft over surface | 8.72, 9.59, 6.86 |
| accent-text / accent-soft over surface | 9.06 |
| success / surface, bg, success-soft over surface | 9.21, 10.12, 7.21 |
| success-text / success-soft over surface | 9.20 |
| warning / surface, bg, warning-soft over surface | 9.34, 10.27, 7.09 |
| warning-text / surface, bg, warning-soft over surface, surface-2 | 11.54, 12.69, 8.75, 10.35 |
| danger / surface, bg, danger-soft over surface | 7.27, 8.00, 6.08 |
| danger-text / danger-soft over surface | 8.12 |
| focus / surface, bg, surface-2 | 10.70, 11.77, 9.60 |

Non-text icons/controls (≥ 3:1): warning 7.09–10.27, success 7.21–10.12, danger 6.08–8.00,
accent 6.86–9.59, primary 7.13–10.12, focus 9.60–11.77 across their respective surfaces and soft
tints. Text/icon use of the bright tokens on dark surfaces is well above 4.5:1; the darker
`*-text` variants are used on soft alert/pill fills. Light-theme leftovers (`#f6f5f1`, `#135a8a`,
`#ffffff`, Inter, uppercase labels) are guarded by source-scan tests in `audit.test.ts`.

## Visual / responsive review

- Tested viewports: 1120×900 (desktop) and 900×900 (minimum window). In headless Chromium,
  `scrollWidth === clientWidth` and **0 elements** extended outside the viewport on library,
  installed game + ManageSection, settings and about.
- Game layout collapses to one column at ≤ 860px; at 900px the two-column grid fits with the side
  column at ≥ 280px and wraps its buttons/labels cleanly.
- Settings sections stack cards; long catalog URL wraps; folder rows wrap path/buttons.
- Dialog is scrollable (`max-height: calc(100vh - 48px)`) and footer buttons wrap.
- Header nav wraps on narrow widths; no gradients; dark theme tokens only. Re-checked in headless
  Chromium after the redesign at 1120×900 and 900×900: library, game page (below), settings and
  about all have `scrollWidth === clientWidth`; GFS Didot headings wrap cleanly at 900px.

## Known limitations / future polish

- After a successful install/restore the original trigger button may be replaced by the new state
  (`ManageSection`), so closing the dialog cannot restore focus to that removed button; A30 fixed
  this with a fallback focus to `<main id="main-content">` (tested in `ui.test.tsx`). The
  cancel/Esc/abort paths still restore focus to the opener.
- `axe-core` automated rules and real Tauri/WebKit rendering were not run in this container
  (Tauri native build unavailable here); visual screenshots are from mock-mode Chromium.
- Mock progress uses real timers; tests use generous `findBy` timeouts.


## 2026-12-30 — Dark redesign audit (D1/D2)

- Theme switched to dark "Aegean Night" (`src/styles/tokens.css`, `website/src/styles/global.css`): canvas #081216, surface #0E1D23, ivory #F4EFE3, bronze gold #E8B563; AA contrast verified in `src/test/integration/audit.test.ts` (lowest tested text pair 5.35:1; icons/focus ≥ 6.08:1).
- Typography: GFS Didot (display) + Commissioner Variable (UI); Inter removed; credits/notices updated.
- Uppercase/tracked labels removed; cards flat hairline borders; dark dialogs/focus rings; screenshots refreshed in `docs/screenshots/` (`app-*`, `website-*`, `brand-logo-*`); no light-theme screenshots remain.

## 2026-12-30 — Theme 06 «Off-Black · Teal» applied

- Replaced «Aegean Night» with the user-selected theme 06 from `docs/theme-lab/`: neutral canvas
  `#141414`, surfaces `#1C1C1C` / `#252525` / `#303030`, inset `#0E0E0E`, borders `#393939` /
  `#585858`; cream text `#F4ECDB` / `#DAD2C1` / muted `#B2AB9E`.
- Owl logo colours drive the accents: teal primary `#2CB9D2` (hover `#52CCE0`, active `#1FA3BA`,
  on `#031C22`), amber accent/warning `#EBB361` (`#F4CD96` text), olive success `#98B172`
  (`#BCD49D` text), coral danger `#E67052` (`#F78A6E` hover, `#FFA894` text, `#260C06` on), focus
  `#7FE0EE`, selection `rgba(44, 185, 210, 0.28)`, backdrop `rgba(20, 20, 20, 0.76)`.
- Website tokens + `<meta name="theme-color">` + header backdrop token (`--color-header`) updated;
  OG image (`website/public/brand/og-image.png`, source `assets/brand/og-image.svg`) regenerated
  with the new palette.
- `src/test/integration/audit.test.ts` (104 tests) and `website/tests/foundation.test.ts` updated
  to the new palette; all 37 theme-lab contrast pairs pass (lowest AA pair 5.79:1).
