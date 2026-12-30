# Ellinify app — UX, accessibility & visual audit (A22)

Date: 2026-12-30 · Scope: app UI in `src/**` (library, game, install, manage/restore, settings,
about). Copy is Greek; the current theme is «Off-Black · Teal» (theme 06).

Method: source review, Testing Library integration/accessibility tests, token contrast tests, and
headless Chromium screenshots/overflow checks. The assertions live in
[`src/test/integration/audit.test.ts`](../src/test/integration/audit.test.ts) and related UI tests.
There is no `axe-core` scan. The results are not a substitute for manual screen-reader testing.

## Current visual system

- **Palette:** neutral dark canvas `#141414`; surfaces `#1C1C1C`, `#252525`, `#303030`; inset
  `#0E0E0E`; cream text `#F4ECDB` / `#DAD2C1` and muted `#B2AB9E`.
- **Accents:** teal primary `#2CB9D2` (hover `#52CCE0`, active `#1FA3BA`), amber accent/warning
  `#EBB361`, olive success `#98B172`, coral danger `#E67052`, and pale teal focus `#7FE0EE`.
- **Typography:** GFS Didot for display text, Commissioner Variable for UI, and a system monospace
  stack for paths and technical details. Inter is not used.
- **Controls:** dark surfaces with clear borders; focus-visible outlines; selected styles/candidates
  use the teal accent. Reduced-motion preferences are respected.
- App and website palette tokens are checked in
  [`tokens.css`](../src/styles/tokens.css) and
  [`global.css`](../website/src/styles/global.css).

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
| Contrast | Token pairs are checked against WCAG AA text and non-text thresholds. | The current automated test enforces at least 4.5:1 for text pairs and 3:1 for UI indicators. It tests selected token combinations, not every rendered component. |
| Greek copy consistency | Settings differed from copy deck: `Αλλαγή φακέλου` used even with no path, `Αυτόματη ανίχνευση` for clear override, `Δεν έχει βρεθεί` for no path. | **Fixed** in `settings/copy.ts` + `SettingsPage.tsx`: `Επιλογή φακέλου` / `Άλλαξε φάκελο` by state, `Καθαρισμός επιλογής`, `Δεν έχει οριστεί φάκελος`. |
| English UI leftovers | No English action labels on library, game, installed game + restore dialog, settings, about. | Verified by rendered-text regex and Greek-button checks in `app.test.tsx`; copy modules scanned for non-Greek strings except proper nouns/technical names in `audit.test.ts`. |
| Unsafe HTML | No `dangerouslySetInnerHTML` / `innerHTML` in `src`. | Verified by source scan test. |
| Reduced motion | Global `prefers-reduced-motion` rule in `base.css`; game phase spinner disabled in `game.css`. | Verified by source test; progress fill transition is covered by the global rule. |
| Layout / overflow | No horizontal overflow at 900px or 1120px viewports in library, game+manage, settings, about. Header/footer inner width was inset 24px more than main content above 1088px. | **Fixed** shell content width alignment (`max-width: calc(var(--container-max) + 48px)` with 24px padding). Added `overflow-wrap: anywhere` for long card/page titles and `min-width: 0` on game header. Long paths ellipsis in library card and wrap in details/settings. |
| Screenshots | Playwright is not a dependency. | Captured with cached Chromium headless via CDP (no new dependency): `docs/screenshots/{app-library-update-all,app-library-installed,app-native-update-banner,app-native-update-done,app-native-game,app-native-game-manage,website-home,website-games,website-safety,website-requests,website-credits,brand-logo-preview}.png`. |

## Contrast checks

`audit.test.ts` reads the current app color tokens, composites translucent colors over their
underlays, then checks selected text pairs at **4.5:1 or higher** and UI indicator pairs at
**3:1 or higher**. It also guards against the old light palette, Inter, and uppercase labels.
Website theme tokens, reduced-motion behavior, focus styles, and metadata are checked by
[`website/tests/foundation.test.ts`](../website/tests/foundation.test.ts).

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
- No `axe-core` scan, screen-reader review, or manual Windows accessibility pass is recorded.
  The screenshots listed above use the mock UI in headless Chromium; they do not prove native
  WebView accessibility.
- Mock progress uses real timers; tests use generous `findBy` timeouts.

