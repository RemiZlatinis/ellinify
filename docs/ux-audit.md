# Ellinify app — UX, accessibility & visual audit (A22)

Date: 2026-12-29
Scope: `src/**` app UI (library, game page, install flow, manage/restore, settings, about) in
mock mode. Light theme only, Greek UI.

Method: manual code review + Testing Library integration/a11y tests + a WCAG contrast test that
parses `src/styles/tokens.css` + headless Chromium (cached Playwright browser binary, no new npm
dependency) for screenshots and overflow measurements. `axe-core` is not a dependency and was not
added; the checks below are explicit assertions in `src/test/integration/`.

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
| Screenshots | Playwright is not a dependency. | Captured with cached Chromium headless via CDP (no new dependency): `docs/screenshots/{library-installed-1120,library-installed-900,game-manage-1120,game-manage-900,settings-1120,about-1120}.png`. |

## Contrast measurements (WCAG 2.x)

Text pairs (AA requires ≥ 4.5:1 for normal text):

| Pair | Ratio |
|---|---|
| text / bg, surface, surface-2 | 15.19, 16.58, 14.26 |
| text-soft / bg, surface, surface-2 | 9.09, 9.92, 8.53 |
| muted / bg, surface, surface-2, primary-soft | 5.02, 5.47, 4.71, 4.65 |
| white / primary, primary-hover, danger, danger-hover | 7.35, 9.95, 6.54, 8.91 |
| primary / surface, bg, primary-soft | 7.35, 6.74, 6.24 |
| primary-hover / primary-soft | 8.44 |
| danger / surface, danger-soft | 6.54, 5.48 |
| success / surface | 5.05 |
| success-text / success-soft (pill) | 6.85 |
| warning-text / surface, bg, warning-soft, surface-2 | 7.70, 7.05, 6.76, 6.62 |
| danger-text / danger-soft (pill) | 7.67 |
| accent-text / accent-soft (pill) | 6.85 |

Non-text UI icons/controls (≥ 3:1): warning on surface/bg/warning-soft = 4.24 / 3.89 / 3.72;
success on surface/success-soft = 5.05 / 4.36; danger on surface/danger-soft = 6.54 / 5.48.
`--color-accent` is only used for the decorative logo dot (exempt).

## Visual / responsive review

- Tested viewports: 1120×900 (desktop) and 900×900 (minimum window). In headless Chromium,
  `scrollWidth === clientWidth` and **0 elements** extended outside the viewport on library,
  installed game + ManageSection, settings and about.
- Game layout collapses to one column at ≤ 860px; at 900px the two-column grid fits with the side
  column at ≥ 280px and wraps its buttons/labels cleanly.
- Settings sections stack cards; long catalog URL wraps; folder rows wrap path/buttons.
- Dialog is scrollable (`max-height: calc(100vh - 48px)`) and footer buttons wrap.
- Header nav wraps on narrow widths; no gradients; light theme tokens only.

## Known limitations / future polish

- After a successful install/restore the original trigger button may be replaced by the new state
  (`ManageSection`), so closing the dialog cannot restore focus to that removed button; A30 fixed
  this with a fallback focus to `<main id="main-content">` (tested in `ui.test.tsx`). The
  cancel/Esc/abort paths still restore focus to the opener.
- `axe-core` automated rules and real Tauri/WebKit rendering were not run in this container
  (Tauri native build unavailable here); visual screenshots are from mock-mode Chromium.
- Mock progress uses real timers; tests use generous `findBy` timeouts.
