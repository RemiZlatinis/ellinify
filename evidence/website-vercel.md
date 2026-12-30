# Website refinement + Vercel readiness (2026-12-30)

- Stayed in the main `ellinify` monorepo (single source for catalog/copy/design; Vercel builds from
  repo root via `vercel.json`). No separate website repository created.
- `vercel.json` (root): framework null (static), install `bun install --frozen-lockfile`, build
  `bun run site:build`, output `website/dist`, trailingSlash true, security headers, immutable
  caching for `/_astro/*` + `/downloads/*`, revalidate for `/catalog/*`, 1-day cache for `/brand/*`,
  redirects `/download`, `/github`, `/mods`.
- `package.json`: `packageManager: bun@1.4.3`.
- Automatic canonical URL resolution in both `website/src/config.ts` and `scripts/catalog/lib.ts`:
  `ELLINIFY_SITE_URL`/`SITE_URL` → Vercel production URL (`VERCEL_PROJECT_PRODUCTION_URL` when
  `VERCEL_ENV=production`) → `VERCEL_URL` (previews) → placeholder default.
- SEO/static endpoints: `sitemap.xml` and `robots.txt` generated at build from `SITE_URL`/`ROUTES`;
  home page adds JSON-LD (`SoftwareApplication` + `FAQPage`); removed public/robots.txt.
- Refinement: download section now shows **Linux AppImage** as the available primary action and
  **Windows — σύντομα** (non-link) with availability note (glibc ≥ 2.39); footer keeps releases link;
  updated dark website screenshot `docs/screenshots/website-home.png`; copy/credits unchanged facts.
- Tests added: `website/tests/vercel.test.ts` (config/build/caching/redirects); site URL Vercel env
  cases in `website/tests/foundation.test.ts` + `scripts/catalog/catalog.test.ts`; updated download
  expectations + JSON-LD/sitemap/robots checks in content/foundation tests and `verify_site.ts`.

## Verification
- `bun install --frozen-lockfile` → pass.
- `bun run site:typecheck` → pass (0 errors; 2 pre-existing hints).
- `bun run site:test` → **73 tests pass**, `verify_site ok: 6 pages, 78 internal links, 55 local
  resources, 9 assets, 2 games / 2 mods, 2 payloads verified`.
- Vercel env emulation build (`VERCEL_ENV=production VERCEL_PROJECT_PRODUCTION_URL=ellinify.vercel.app
  VERCEL_URL=ellinify-preview.vercel.app SOURCE_DATE_EPOCH=1798416000 bun run site:build`): exit 0;
  catalog `site_url=https://ellinify.vercel.app`; canonical `https://ellinify.vercel.app/`;
  OG image absolute `https://ellinify.vercel.app/brand/og-image.png`; `robots.txt` includes
  `Sitemap: https://ellinify.vercel.app/sitemap.xml`; sitemap lists all 5 routes.
- `bun run test:scripts` → 61 pass; `bun run typecheck` / `bun run test:ui` → 338 UI tests pass.

## Frontend-design feedback pass (2026-12-30)

- **Hero:** increased vertical rhythm/spacing (padding-block clamp 4–6.75rem / 4.5–7.25rem, larger grid gap 3–5.75rem, more space around kicker/tagline/lead/actions/note); pitch reduced from ~33 words to 15: «Δωρεάν, ανοιχτού κώδικα. Δύο στυλ: «Πλήρη ελληνικά» ή «Μόνο υπότιτλοι & διάλογοι». Ασφαλής εγκατάσταση και επαναφορά.», note shortened «Χωρίς λογαριασμό, διαφημίσεις ή τηλεμετρία.», secondary CTA moved to its own row for breathing room; lead constrained to 38ch.
- **Supported games:** official Steam library-hero banners added locally (`website/public/games/shadow-of-mordor-goty-banner.jpg`, `shadow-of-war-banner.jpg`, 1200×500 WebP-quality JPEG crops) shown on home summary cards and `/games/` article headers; home cards now drop the paragraph (banner + serif title + version + platforms + link only); intro shortened to «Δύο παιχνίδια έτοιμα στα ελληνικά.»; artwork credit note under grid and on games page («επίσημο artwork των παιχνιδιών· ανήκουν στους δικαιούχους… μόνο για αναγνώριση»).
- **Request callout merged into the supported-games section** on both home and `/games/` (removed separate section); inline compact card with shortened copy «Στείλε αίτημα με το παιχνίδι που θέλεις.»
- Tests updated (73 website tests pass, `verify_site` 6 pages / 80 links / 59 resources / 9 assets) and screenshots refreshed (`docs/screenshots/website-home.png`, `website-games.png`).
