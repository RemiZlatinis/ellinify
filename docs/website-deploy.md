# Website deploy (static hosting + catalog + payloads)

The Ellinify website is a static Astro build (`website/dist/`) that also mirrors the built catalog
(`/catalog/v1/catalog.json`) and the translation payload downloads
(`/downloads/<archive>.zip`). The app's primary catalog URL is the GitHub Release asset
`https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`; the static site
is an optional landing page/mirror and can use a custom domain via `ELLINIFY_SITE_URL`. There is
no server runtime, database, cookie, or secret in the site.

## 1. What gets deployed

`bun run site:build` runs `catalog:build` and then `astro build`. The output in `website/dist/`
contains:

| Path | What it is |
|---|---|
| `index.html`, `games/index.html`, `safety/index.html`, `requests/index.html`, `credits/index.html`, `404.html` | Greek static pages (trailing-slash directory routes) |
| `catalog/v1/catalog.json` | Built catalog, identical to `dist/catalog/v1/catalog.json` (mods v0.2.0, styles full/subtitles) |
| `downloads/shadow-of-mordor-greek-0.2.0.zip`, `downloads/shadow-of-war-greek-0.2.0.zip` | Local mirror of the v0.2.0 payload archives (same bytes as `catalog/payloads/`); catalog `payload.url` points at the GitHub Releases assets of the mod repos |
| `brand/*` | Logo, favicons, `og-image.png` (local only, no CDN) |
| `_astro/*` | Hashed CSS/JS and Commissioner / GFS Didot (Greek subsets) WOFF2 fonts |
| `robots.txt` | Crawler policy |

`website/public/catalog/`, `website/public/downloads/`, `website/src/generated/`,
`website/dist/`, and `website/.astro/` are generated and gitignored. Never edit them by hand.

## 2. Before the first deploy (operator TODOs)

The app and catalog are already usable from GitHub Releases; deploying this static site (and
using a custom domain) is optional.

1. **Optional custom domain:** pick a site URL (for example `https://ellinify.<your-domain>`),
   always `https://`, no trailing slash in `ELLINIFY_SITE_URL`. The website source falls back to
   `https://ellinify.example` (placeholder default for local builds only); the app does not depend
   on a website domain.
2. **Set `ELLINIFY_SITE_URL`** for the website build. It controls Astro `site`
   (canonical/OG/Twitter URLs) and built catalog `site_url`. Current v0.2.0 mod payload URLs are
   external GitHub Releases URLs from the source `payload.url` (not `${SITE_URL}/downloads/...`);
   the build still copies fetched zips to the local `downloads/` mirror.
3. **Catalog release asset (separate from the website, already published):** the built
   `dist/catalog/v1/catalog.json` is live as `catalog.json` on the `catalog` release of
   `RemiZlatinis/ellinify`:
   `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json` (16,447 B,
   sha256 `512031bf75549fa12cec1f693787d80c9f1be0c40f2475366aa0963a1f13ec54`). This is the app's
   `DEFAULT_CATALOG_URL` (`crates/ellinify-core/src/config.rs`); runtime override
   `ELLINIFY_CATALOG_URL`. A remote catalog URL must be `https://`. Update it after catalog
   changes with `gh release upload catalog dist/catalog/v1/catalog.json --clobber` (the website
   deployment is optional; the app catalog does not depend on it).
4. **Website config** (`website/src/config.ts`) already uses
   `GITHUB_URL = https://github.com/RemiZlatinis/ellinify` and the two mod repository credits
   links. `LINUX_DOWNLOAD_URL` points at the v0.1.0 AppImage release asset
   (`releases/latest/download/Ellinify_0.1.0_amd64.AppImage`); `WINDOWS_DOWNLOAD_URL` currently
   points at the releases page until a Windows NSIS asset is published — update it then, and
   update both if asset names/version change.
5. **Issue templates** (`.github/ISSUE_TEMPLATE/config.yml`, `game-request.yml`) already point at
   the real GitHub repository request form; no placeholder domain remains.
6. **Create the `game-request` label** on GitHub (the issue form applies it) and keep blank issues
   enabled (`blank_issues_enabled: true`) because the prefilled form opens a blank issue with
   `?title=...&body=...`.
7. **No secrets are needed** for the static site: do not add analytics, tokens, or `.env` files.

## 3. Build and verify locally

Use `env VAR=value ...` so the command works in Fish and POSIX shells.

```fish
bun install --frozen-lockfile
env ELLINIFY_SITE_URL=https://ellinify.example.org bun run site:build
env ELLINIFY_SITE_URL=https://ellinify.example.org bun run site:test
```

`site:build` runs `payloads:fetch` (downloads v0.2.0 zips from the mod repos' GitHub Releases) +
`catalog:build` + Astro. `site:test` re-runs the build, runs the website tests, then runs
`website/scripts/verify_site.ts`. The verifier fails (non-zero exit with a detailed error list) if
any page, asset, catalog copy, payload URL pattern, local mirror zip hash/size, internal
link/fragment, nav route, OG tag, form field, or issue-link fallback is missing or inconsistent.
It reads the hostname from the built catalog `site_url`; it does not hardcode `ellinify.example`.
Payload URLs are validated as external `http(s)` URLs ending with `/<archive>` (current mods:
GitHub Releases), and the matching local `website/dist/downloads/<archive>` mirror is checked
against the catalog sha256/size.

Quick manual checks:

```fish
sha256sum website/dist/downloads/*.zip
ls website/dist/catalog/v1/catalog.json website/dist/requests/index.html
```

## 4. Hosting examples

Deploy the **contents** of `website/dist/` as the web root for the chosen subdomain. Serve
`index.html` for directory URLs (Astro uses trailing slashes and directory output) and serve
`404.html` for unknown paths. Do not rewrite all paths to `index.html` (this is not an SPA).

### Caddy (own VPS)

Replace the domain and root path. Caddy gets/renews TLS automatically.

```caddyfile
ellinify.example.org {
    root * /var/www/ellinify
    encode zstd gzip
    file_server {
        hide .git .DS_Store
    }
    try_files {path} {path}/ {path}.html =404
    handle_errors 404 {
        rewrite * /404.html
        file_server
    }

    @catalog path /catalog/v1/*
    header @catalog Cache-Control "public, max-age=300"

    @downloads path /downloads/*
    header @downloads Cache-Control "public, max-age=31536000, immutable"

    @hashed path /_astro/*
    header @hashed Cache-Control "public, max-age=31536000, immutable"

    @html path / *.html
    header @html Cache-Control "public, max-age=0, must-revalidate"

    @brand path /brand/*
    header @brand Cache-Control "public, max-age=86400"
}
```

Deploy by copying `website/dist/` to `/var/www/ellinify` (for example
`rsync -a --delete website/dist/ user@server:/var/www/ellinify/`). Caddy serves `.json` as
`application/json`, `.zip` as `application/zip`, `.woff2` as `font/woff2`, `.svg` as `image/svg+xml`
from its built-in MIME table.

### nginx (own VPS)

```nginx
server {
    listen 443 ssl http2;
    server_name ellinify.example.org;
    # ssl_certificate / ssl_certificate_key managed by certbot or your CA
    root /var/www/ellinify;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    error_page 404 /404.html;

    types {
        text/html html;
        text/css css;
        text/javascript js;
        application/json json;
        application/zip zip;
        font/woff2 woff2;
        image/svg+xml svg;
        image/png png;
        image/jpeg jpg;
        text/plain txt;
    }
    default_type application/octet-stream;

    location = /catalog/v1/catalog.json {
        add_header Cache-Control "public, max-age=300";
    }

    location /downloads/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location /_astro/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location /brand/ {
        add_header Cache-Control "public, max-age=86400";
    }

    location ~* \.html$ {
        add_header Cache-Control "public, max-age=0, must-revalidate";
    }
}
```

Also add port 80 → 443 redirect and TLS certificates (`certbot --nginx` or your CA). Deploy by
copying `website/dist/` to `/var/www/ellinify`.

### Cloudflare Pages

- Connect the repository in Cloudflare Pages.
- Framework preset: none / Astro (static). Build command:
  `env ELLINIFY_SITE_URL=https://ellinify.example.org bun run site:build`
- Build output directory: `website/dist`
- Environment variable `ELLINIFY_SITE_URL=https://ellinify.example.org` (also set for preview
  deployments to your preview domain if you want correct canonicals there).
- `BUN_VERSION=1.4.3` (or rely on the pinned `packageManager`/lockfile; use Bun, not npm).
- Add a custom domain `ellinify.example.org` under **Custom domains**; Cloudflare creates the DNS
  record and certificate.
- Optional `website/public/_headers` (not committed yet) or Pages dashboard headers rules:

  ```
  /catalog/v1/*
    Cache-Control: public, max-age=300
  /downloads/*
    Cache-Control: public, max-age=31536000, immutable
  /_astro/*
    Cache-Control: public, max-age=31536000, immutable
  /*.html
    Cache-Control: public, max-age=0, must-revalidate
  ```

Cloudflare Pages serves `404.html` automatically and has correct MIME types. No SPA fallback.

### GitHub Pages

- Enable Pages: **Settings → Pages → Source: GitHub Actions** (or deploy `website/dist` to a
  `gh-pages` branch).
- Build with `env ELLINIFY_SITE_URL=https://ellinify.example.org bun run site:build` and upload
  `website/dist` (`actions/upload-pages-artifact`, `actions/deploy-pages`).
- Important: add an empty `.nojekyll` file to the artifact (`touch website/dist/.nojekyll` after the
  build) so Jekyll does not drop the `_astro/` directory.
- Add the custom domain `ellinify.example.org` under **Settings → Pages → Custom domain**; GitHub
  writes a `CNAME` file and provisions a TLS certificate. For custom domains on GitHub Pages, if
  using a branch deploy, include `CNAME` in the published directory; with the Actions artifact,
  configure the custom domain in settings instead.
- `trailingSlash: "always"` + directory output matches GitHub Pages directory-index serving; 404
  uses `404.html`.

## 5. DNS

For a subdomain (for example `ellinify.example.org` on `example.org`):

- VPS with Caddy/nginx: create an `A` record (and `AAAA` if IPv6) for `ellinify` pointing at the
  server IP, or a `CNAME` pointing at your host.
- Cloudflare Pages: `CNAME ellinify → <project>.pages.dev` (or let Cloudflare create it when adding
  the custom domain).
- GitHub Pages: `CNAME ellinify → <user-or-org>.github.io`.
- For an apex domain instead of a subdomain, use the host's apex instructions (ALIAS/ANAME or
  `A`/`AAAA` records).
- Wait for DNS propagation and certificate issuance, then confirm `https://` with no mixed content
  and a valid certificate.

## 6. Caching and content types

| Path | Cache-Control | Notes |
|---|---|---|
| `/downloads/*.zip` | `public, max-age=31536000, immutable` | File names include the version; never replace bytes under the same name — publish a new version name instead |
| `/_astro/*` | `public, max-age=31536000, immutable` | Hashed assets/fonts |
| `/brand/*` | `public, max-age=86400` | Stable brand assets |
| `/catalog/v1/catalog.json` | `public, max-age=300` | Short cache; the app refreshes the catalog and payload URLs point at immutable archives |
| `/*.html` | `public, max-age=0, must-revalidate` | HTML references current hashed assets |
| `robots.txt` | any | Static |

MIME types that must be correct: `catalog.json` → `application/json`; `.zip` →
`application/zip`; `.woff2` → `font/woff2`; `.svg` → `image/svg+xml`; `.js` →
`text/javascript`; `.css` → `text/css`. Do not gzip/compress `.zip` files.

## 7. Keep app and site in sync

- The app's default catalog URL is the GitHub Release asset
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`
  (`DEFAULT_CATALOG_URL` in `crates/ellinify-core/src/config.rs`); runtime env override is
  `ELLINIFY_CATALOG_URL`. The catalog update workflow is described in
  [`catalog-authoring.md`](catalog-authoring.md): edit sources, `bun run payloads:fetch`, validate,
  build, and upload the new `catalog.json` asset.
- The built catalog embeds each mod's configured `payload.url` (current v0.2.0 mods: GitHub
  Releases assets of the independent mod repos) or `${site_url}/downloads/<archive>` when a source
  omits `payload.url`. Changing the website URL changes `site_url`/canonical links; source payload
  URLs stay pinned to their release assets.
- Rebuilding the catalog keeps the same payload hashes; the app verifies zip `sha256` and `size`
  from the catalog before installing. After any catalog/content edit run:
  `env ELLINIFY_SITE_URL=... bun run site:test`.
- `catalog:build --check` verifies generated outputs are up to date (used by CI).

## 8. Smoke test after deploy

Replace `ellinify.example.org` with your deployed domain (the website and custom domain are
optional; the app catalog and AppImage download are hosted on GitHub Releases).

```fish
curl -fsS https://ellinify.example.org/catalog/v1/catalog.json | head -c 400
curl -fsSI https://ellinify.example.org/downloads/shadow-of-mordor-greek-0.2.0.zip
curl -fsSI https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip
curl -fsS https://ellinify.example.org/requests/ | grep -o 'template=game-request.yml' | head -1
curl -fsS -o /dev/null -w '%{http_code}\n' https://ellinify.example.org/does-not-exist
```

Check manually:

1. `/`, `/games/`, `/safety/`, `/requests/`, `/credits/` load over HTTPS; fonts/CSS come from the
   same origin.
2. `/requests/`: invalid input shows Greek errors; valid input updates «Άνοιγμα αιτήματος στο
   GitHub» to a prefilled GitHub issue (not the template URL); «Αντιγραφή κειμένου» copies text;
   with JavaScript disabled the template link still opens the GitHub issue form.
3. `/does-not-exist` returns the Greek 404 page with status 404.
4. Catalog `site_url` uses the production `https://` domain, catalog `payload.url` values point
   at the pinned GitHub Releases mod assets (or local mirror when configured), and downloaded zips
   match the catalog `sha256`/`size`.
5. `robots.txt` resolves at `/robots.txt`.


## Vercel deployment (recommended)

The website stays in the main `ellinify` repo. `vercel.json` at the repo root configures the whole
build, so Vercel needs no custom dashboard settings:

- **Framework:** Other (static output)
- **Install Command:** `bun install --frozen-lockfile` (pinned via `packageManager: bun@1.4.3`)
- **Build Command:** `bun run site:build` → `payloads:fetch` → `catalog:build` → `astro build`
- **Output Directory:** `website/dist`

### Steps

1. Push the repo to GitHub (done: `RemiZlatinis/ellinify`).
2. Go to <https://vercel.com/new>, sign in with GitHub, import `RemiZlatinis/ellinify`.
3. Leave the detected settings as-is (they come from `vercel.json`; Root Directory is the repo
   root). No environment variables or secrets are required.
4. Click **Deploy**. The build downloads the public v0.2.0 payload zips from the mod repos' GitHub
   Releases, builds the catalog + static site, and serves it on `https://<project>.vercel.app`.
5. **Canonical URL:** the build resolves `SITE_URL` automatically:
   `ELLINIFY_SITE_URL` / `SITE_URL` → `VERCEL_PROJECT_PRODUCTION_URL` (production deployment) →
   `VERCEL_URL` (preview deployment) → `https://ellinify.example` fallback. For a custom domain,
   add it in Vercel → Project → Settings → Domains and redeploy so canonical/OG/catalog use it (or
   set `SITE_URL=https://your.domain` explicitly in Project Settings → Environment Variables).
6. Every push to `main` redeploys production; PRs get preview URLs. `/catalog/v1/catalog.json`,
   `/downloads/*.zip`, `/sitemap.xml`, `/robots.txt` and `/brand/*` are generated/served
   automatically with the caching headers in `vercel.json`.
7. Optional: the app's default catalog URL remains the GitHub `catalog` Release asset; the Vercel
   site serves a mirror at `https://<project>.vercel.app/catalog/v1/catalog.json`. Switch the app
   default only if you want the domain to be the single catalog host.
