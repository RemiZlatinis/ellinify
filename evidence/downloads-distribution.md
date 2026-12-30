# Downloads & distribution evidence (AppImage, .deb, AUR, smart selector)

Date: 2026-12-30 · app version `0.1.3` · AUR package `ellinify-bin 0.1.3-1`

## What shipped

- **AUR:** `ellinify-bin` published at <https://aur.archlinux.org/packages/ellinify-bin>
  (initial AUR commit `d627801`; see [`aur-packaging.md`](aur-packaging.md)).
- **Website `/download/` page:** new Greek page with the smart platform selector, format cards
  (Windows installer, Linux AppImage, Debian/Ubuntu `.deb`, Arch Linux AUR), SmartScreen warning,
  `SHA256SUMS.txt` verification instructions, releases/source links.
- **Smart selector (`DownloadButtons.astro`):** reusable on home hero, home/safety CTA, games
  page and `/download/` page:
  - client-side OS detection (`website/src/scripts/download.ts`) selects Windows or Linux tab;
    mobile/macOS/unknown shows "other" hint and defaults to Windows;
  - accessible tabs (`role="tablist"`, `role="tab"`, `role="tabpanel"`, `aria-selected`,
    arrow/Home/End keyboard support), hint `aria-live="polite"`;
  - no-JS fallback: tabs hidden, both platform panels visible with all links;
  - links: Windows installer, Linux AppImage, Linux `.deb`, Arch AUR package page (`yay`/`paru`
    command shown), plus `/download/` link from other CTAs.
- **Wiring:** header CTA → `/download/`, footer download links (all + Windows + AppImage + `.deb`
  + AUR), sitemap entry, Vercel `/download` redirect → `/download/`, JSON-LD unchanged
  (Windows `downloadUrl`); config constants:
  `LINUX_DEB_DOWNLOAD_URL`, `SHA256SUMS_URL`, `AUR_PACKAGE_NAME`, `AUR_PACKAGE_URL`.
- **Docs:** README downloads (`.deb`, AUR, `/download/`), `docs/release.md` versioning/AUR
  section/operator TODO, `STATUS.md`.

## Verification run

- `bun run site:typecheck` → `Result (41 files): 0 errors, 0 warnings, 2 hints` (existing
  `document.execCommand` deprecation hints in `RequestForm.astro`).
- `bun run site:build` → `7 page(s) built` including `/download/index.html`.
- `cd website && bun test` → 77 pass, 0 fail, 1298 `expect()` calls across 5 files.
  - includes smart platform detection tests (Windows, Linux, Android, macOS, CrOS, Darwin,
    unknown → other) and built `/download/` page checks for all four download URLs, AUR commands,
    checksum link, tabs/panels/hints.
- `cd website && bun run scripts/verify_site.ts` → `verify_site ok: 7 pages, 102 internal links,
  68 local resources, 9 assets, 2 games / 2 mods, 2 payloads verified (sha256 + size)`.
- `bun run test:scripts` → 74 pass, 0 fail, 740 `expect()` calls across 9 files (includes
  `scripts/release/aur.test.ts`).
- `bun run typecheck` → pass.
- `env TMPDIR=<repo>/target/tmp bun run check` → pass (Rust fmt/clippy/tests + UI + scripts +
  web build + catalog/payloads + site typecheck/build/test/verify_site; TMPDIR redirected to the
  workspace because `/tmp` tmpfs was full in this container).
- AUR RPC `https://aur.archlinux.org/rpc/v5/info?arg[]=ellinify-bin` → `resultcount: 1`
  (`ellinify-bin`); AUR page shows `Package Details: ellinify-bin 0.1.3-1`.
- Built `website/dist/download/index.html` contains the inline smart-selector script + tabs/
  panels and all four format URLs (AppImage, `.deb`, AUR, Windows installer); duplicate-id check
  across built index/download/games/safety pages: none.
- One-off DOM smoke against built `website/dist/download/index.html` (Node + `jsdom`):
  Linux UA → Linux tab/panel visible; Windows UA → Windows visible; Android UA → Windows with
  the "other" hint; clicking the Linux tab and ArrowRight keyboard navigation switch panels
  correctly.

## Not verified

- Live Vercel deployment of `/download/` and the updated hero: requires the next deploy; site
  build/tests/verify_site passed locally against `website/dist/`.
- Real browser click/keyboard interaction with the selector was not run with a browser tool;
  the pure detection logic is unit tested and the built markup/script are covered by site tests
  and `verify_site`.
