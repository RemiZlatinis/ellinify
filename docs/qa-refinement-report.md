# Production QA report

Date: 2026-12-30

Target: <https://ellinify.remiservices.uk> (site shows app v0.1.4)

## Result

No blocking runtime issues found on the six requested pages: `/`, `/games/`, `/safety/`,
`/requests/`, `/credits/`, and `/download/`.

The live browser reported no console entries on page loads. All internal page links checked
returned HTTP 200, and linked page fragments resolved. Thirteen sampled external links and
download targets returned HTTP 200 after redirects. The unauthenticated GitHub request-template
URL redirects to GitHub sign-in; no issue was created.

At 1280×800, 390×844, and 360×800, all pages fit without horizontal overflow. Each page had
`lang="el"`, one main heading, main/footer landmarks, and a skip link. Checked links and controls had
accessible names; the request fields had labels; images loaded and had alt attributes. Keyboard
focus made the homepage skip link visible and its target existed. The mobile menu opened, closed
with Escape, and returned focus to its button. Platform tabs changed the visible download panel by
click and ArrowRight.

The request form showed a Greek validation error and `aria-invalid` for a non-Steam URL. A valid
sample populated the preview and encoded GitHub draft URL. The external draft link was not opened
and no request was submitted.

For no-JavaScript behavior, the browser fetched and inspected the production HTML response; this
browser has no JavaScript-disable control. The request response contains its `<noscript>` guidance,
form fields, and GitHub issue-template fallback. The home and download responses keep both platform
download panels available while hiding the tab controls, so direct download links remain present
without JavaScript.

## Follow-ups

1. **P2 — Standalone site typecheck needs a generated catalog.** Before the site build,
   `bun run site:typecheck` failed because the ignored generated file
   `website/src/generated/catalog.json` did not exist. It passed after `bun run site:test`
   generated the catalog. The root `check` script is unaffected (it runs `catalog:build`
   before `site:typecheck`); only the standalone command needs `bun run catalog:build` first.
2. **P3 — Request sign-in expectation.** The GitHub issue-template URL redirects anonymous visitors
   to sign-in. Consider stating that a GitHub account is needed to publish a request.
3. **P3 — Copy fallback hint.** `bun run site:typecheck` reports two deprecation hints for
   `document.execCommand("copy")` in `website/src/components/RequestForm.astro:216`. Replace this
   fallback when a supported alternative is available.
4. **Documentation drift.** `PLAN.md` §4.7 still lists the earlier light palette; the released
   site, `STATUS.md`, and website tests use the Off-Black · Teal palette. `PLAN.md` §4.9 also lists
   `github.com/ellinify/ellinify`, while the live links use `github.com/RemiZlatinis/ellinify`.
   Align the binding plan or document these as intentional updates.

## Checks

- `bun run typecheck` — pass.
- `bun run test:ui` — 19 files, 343 tests passed.
- `bun run site:test` — pass; 77 tests, 0 failed; verifier: 7 pages, 102 internal links, 68 local
  resources, 9 assets, 2 games, 2 mods, and 2 payloads verified.
- `bun run site:typecheck` — first attempt failed on the missing generated catalog; rerun after the
  site build passed with 0 errors and 2 deprecation hints.
- `bun run payloads:verify` — pass; 2 payloads and 11 files verified.

The full `bun run check`, Rust gates, and Tauri build were not run. This refinement changes only
documentation/evidence; local Tauri builds also require native libraries unavailable in this
container.
