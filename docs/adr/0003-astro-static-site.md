# ADR 0003 — Astro static website with build-time catalog and payload hosting

- Status: accepted (amended 2026-12-30 for production domain `https://ellinify.remiservices.uk`
  and the `/download/` page with `.deb`/AUR links)
- Date: 2026-12-29

## Context

The website is Greek-first, must explain the app and games, host the built catalog and payload
downloads, and let users request new games without a backend. It should be cheap to host, fast,
accessible, free of external CDNs/trackers, and share brand tokens with the app. The catalog and
payloads are already generated from repo sources, so the site can be fully static.

## Decision

- Use **Astro** with `output: "static"`, `trailingSlash: "always"`, and directory build format
  (`website/dist/<route>/index.html`), TypeScript strict, zero client framework. Pages: `/`,
  `/games/`, `/safety/`, `/requests/`, `/credits/`, `/download/`, and `404.html`; shared `BaseLayout` for
  Greek `<html lang="el">`, SEO/canonical/OG/Twitter meta, skip link, landmarks, and header/footer.
- All copy lives in Greek content modules (`website/src/content/*`) and config
  (`website/src/config.ts`: `SITE_URL` from `ELLINIFY_SITE_URL` with default
  `https://ellinify.remiservices.uk` and Vercel production/preview resolution;
  `GITHUB_URL = https://github.com/RemiZlatinis/ellinify`;
  `WINDOWS_DOWNLOAD_URL`/`LINUX_DOWNLOAD_URL` pointing at GitHub Releases). Game content reads
  `recipe.styles` (v0.2.0 full/subtitles) and links mod credits to the two independent mod repos.
  Commissioner Variable and GFS Didot fonts are self-hosted via `@fontsource-variable/commissioner` and `@fontsource/gfs-didot`; brand assets are local. No
  external scripts, fonts, analytics, cookies, or secrets.
- `site:build` runs `payloads:fetch` (downloads v0.2.0 zips from the mod repos' GitHub Releases)
  and `catalog:build` first, which copies the built catalog to
  `website/public/catalog/v1/catalog.json`, local payload mirror zips to
  `website/public/downloads/`, and the built catalog to `website/src/generated/catalog.json`
  (page content imports it at build time). These generated copies are gitignored and always
  refreshed by the build. The production site at `https://ellinify.remiservices.uk` hosts the
  primary app catalog at `/catalog/v1/catalog.json` and landing pages; the GitHub Releases
  `catalog.json` asset is a mirror.
- **Game requests** are client-side only: `RequestForm.astro` + `src/scripts/requests.ts` validate
  input, produce a prefilled GitHub new-issue URL (`title` + `body` via `URLSearchParams`) and a
  copy-text fallback, and degrade to a direct `.github/ISSUE_TEMPLATE/game-request.yml` link
  without JavaScript. No data is sent to an Ellinify server.
- Add tiny vanilla JS only for the mobile menu and request form; progressive enhancement over
  static HTML/CSS.
- Verify the built site with `website/scripts/verify_site.ts` (run by `site:test`): required
  pages/assets, `lang="el"`, meta/canonical/OG, internal links/fragments, local-only resources,
  placeholder-token scan, request form/template presence, catalog byte match, payload URLs are
  `http(s)` ending with `/<archive>` and the local `downloads/<archive>` mirror exists with
  matching SHA-256/size, robots.txt. Deploy instructions cover Caddy, nginx, Cloudflare Pages,
  GitHub Pages in [`docs/website-deploy.md`](../website-deploy.md).

## Consequences

- Hosting is plain static files on any static host/CDN; no server runtime, API, database, or
  secrets to manage. Trailing-slash directory routes and `404.html` must be served as static files
  (not an SPA rewrite). `website/dist/` includes `catalog/` and `downloads/` as static assets.
- The site build depends on `payloads:fetch` and the catalog build; editing catalog content
  requires rebuilding the site, and generated website copies must never be edited by hand.
- `ELLINIFY_SITE_URL` (with Vercel environment fallback) controls canonicals and catalog
  `site_url`; default is `https://ellinify.remiservices.uk`. Current mod payload URLs are pinned
  to GitHub Releases assets from the source mod JSON (site mirror zips exist for fallback).
  Changing the site domain requires rebuilding site/catalog and updating `DEFAULT_SITE_URL` /
  `DEFAULT_CATALOG_URL`. `verify_site.ts` reads the hostname from the built catalog rather than
  hardcoding it.
- No dynamic request storage/moderation; requests live in GitHub issues (operator must create the
  `game-request` label; issue-template contact link already points at the GitHub request form).
  Website download URLs may need updating when app release assets are published.
- Any new page/asset or link must be reflected in `verify_site.ts` expectations or `site:test`
  fails; the verifier is the main guard against broken static output.
