# Ellinify

**«Ελληνικές μεταφράσεις για παιχνίδια PC»**

Το **Ellinify** είναι μια δωρεάν, ανοιχτού κώδικα εφαρμογή για **Windows και Linux** που
εγκαθιστά και διαχειρίζεται ελληνικές μεταφράσεις κειμένων σε παιχνίδια PC, με ασφάλεια και
εύκολα. Φτιάχνει αντίγραφο ασφαλείας πριν αγγίξει οποιοδήποτε αρχείο, ελέγχει όλα τα αρχεία με
SHA-256 και επαναφέρει τα αρχεία του παιχνιδιού όπως ήταν.

- **Παιχνίδια (v1):** Middle-earth: Shadow of Mordor (Steam 241930) και
  Middle-earth: Shadow of War (Steam 356190), για όλες τις εκδόσεις τους. Η αγγλική φωνή παραμένει
  αγγλική· αλλάζει μόνο το κείμενο.
- **Δύο στυλ μετάφρασης:** «Πλήρη ελληνικά» (`full`) ή «Μόνο υπότιτλοι & διάλογοι»
  (`subtitles`, μενού/HUD μένουν αγγλικά). Αλλάζεις στυλ όποτε θέλεις χωρίς επαναφορά.
- **Ανεξάρτητα mod repos:** οι μεταφράσεις και οι οδηγίες εγκατάστασης ζουν στα
  [`RemiZlatinis/shadow-of-mordor-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack)
  και [`RemiZlatinis/shadow-of-war-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack).
  Το Ellinify κατεβάζει τα zip τους από τα GitHub Releases των mod repos (`catalog/payloads/*.zip`
  δεν είναι committed στο repo της εφαρμογής).
- **Κατάλογος:** επιμελημένος από τον δημιουργό του έργου, με δύο στυλ ανά παιχνίδι. Οι εκδόσεις
  των mods συγχρονίζονται αυτόματα από τα GitHub Releases των language packs. Το app
  ενημερώνει τον κατάλογο στην εκκίνηση, δείχνει «Ενημέρωση διαθέσιμη» ανά παιχνίδι, «Ενημέρωση
  όλων» για όλα μαζί, και αλλάζει στυλ με ένα κλικ. Το app δεν έχει δικό του auto-updater· οι
  ενημερώσεις αφορούν μεταφράσεις/κατάλογο. Ο προεπιλεγμένος κατάλογος φορτώνεται από τον
  ιστότοπο `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (καθρέφτης στο GitHub
  Release asset `catalog/catalog.json`).
- **Ασφάλεια:** αντίγραφο ασφαλείας + αρχείο καταγραφής πριν από κάθε αλλαγή, ατομικές εγγραφές,
  επαναφορά byte-προς-byte όταν το αρχείο ρυθμίσεων δεν έχει αλλαχθεί, μερική επαναφορά που
  κρατάει αλλαγές άλλων και αρνείται κατεστραμμένα αντίγραφα.
- **Χωρίς λογαριασμούς, χωρίς τηλεμετρία.** Το δίκτυο χρησιμοποιείται μόνο για τον κατάλογο και
  τα αρχεία της μετάφρασης.
- **Άδεια:** ο κώδικας είναι MIT. Οι μεταφράσεις είναι ανεπίσημες, φτιαγμένες από φαν για φαν.
  Αναλυτικές αναφορές και άδειες: [`catalog/credits/`](catalog/credits/) και
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). Το Ellinify δεν έχει σχέση με τη Monolith
  Productions, τη Warner Bros., τη Middle-earth Enterprises ή τη Valve.

> **Κατάσταση:** η εφαρμογή, ο κατάλογος και ο ιστότοπος έχουν υλοποιηθεί και ελεγχθεί με
> αυτόματα τεστ και με πραγματικά αρχεία μετάφρασης πάνω σε **προσομοιωμένους φακέλους παιχνιδιού**
> (fixtures). Υπάρχουν Linux AppImage (δοκιμασμένο natively) και Windows NSIS installer (unsigned,
> δοκιμασμένος με αυτόματο smoke test στο CI). Η μετάφραση έχει επιβεβαιωθεί μέσα στα πραγματικά
> παιχνίδια. Δες [Project status](#project-status), [Λήψεις](#λήψεις) και
> [`docs/windows-build.md`](docs/windows-build.md) για τα Windows.

---

## Λήψεις

- **Linux AppImage (v0.1.8):**
  [`Ellinify_0.1.8_amd64.AppImage`](https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.8/Ellinify_0.1.8_amd64.AppImage)
  (χωρίς υπογραφή / unsigned· το asset παράγεται από το release workflow στο tag `v0.1.8`). Στο
  ίδιο release υπάρχουν και `.deb` / `.rpm` (x86_64) και `SHA256SUMS.txt`. Τοπικά αντίγραφα:
  `release/` (gitignored). Το `v0.1.8` διορθώνει την ενημέρωση μεταφράσεων για εγκαταστάσεις σε
  λειτουργία αρχείου (archive mode): η ενημέρωση διατηρεί πλέον αυτόματα τη λειτουργία
  εγκατάστασης αντί να αποτυγχάνει με `BACKUP_EXISTS`. Περιλαμβάνει επίσης τη βιβλιοθήκη σε στυλ
  Steam (v0.1.7) και τον αυτόματο συγχρονισμό καταλόγου από τα GitHub Releases των language packs.
- **Linux `.deb` (v0.1.8):**
  [`Ellinify_0.1.8_amd64.deb`](https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.8/Ellinify_0.1.8_amd64.deb)
  (x86_64, για Debian/Ubuntu· χωρίς υπογραφή).
- **Linux `.rpm` (v0.1.8):**
  [`Ellinify-0.1.8-1.x86_64.rpm`](https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.8/Ellinify-0.1.8-1.x86_64.rpm)
  (x86_64· χωρίς υπογραφή). Όλα τα assets του release συνοδεύονται από `SHA256SUMS.txt`.
- **Arch Linux (AUR):**
  [`ellinify-bin`](https://aur.archlinux.org/packages/ellinify-bin) (`yay -S ellinify-bin` ή
  `paru -S ellinify-bin`). Πακέτο prebuilt από το release `.deb`, συντηρείται από τον δημιουργό.
- **Σελίδα λήψεων:** [`https://ellinify.remiservices.uk/download/`](https://ellinify.remiservices.uk/download/)
  με έξυπνο επιλογέα πλατφόρμας (Windows, Linux AppImage, `.deb`, AUR).
- **Windows installer (v0.1.8):**
  [`Ellinify_0.1.8_x64-setup.exe`](https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.8/Ellinify_0.1.8_x64-setup.exe)
  (unsigned NSIS, per-user, Windows 10/11 x64, ελληνική διεπαφή εγκαταστάτη). Το έργο είναι νέο
  και ο installer δεν έχει ακόμα ψηφιακή υπογραφή, γι' αυτό το SmartScreen μπορεί να δείξει
  προειδοποίηση: πάτα «Περισσότερες πληροφορίες» → «Εκτέλεση ούτως ή άλλως». Σε Windows 11 με
  ενεργό Smart App Control τα ανυπόγραφα προγράμματα μπορεί να μπλοκαριστούν. Για απορίες:
  `remizlatinis@gmail.com`. Λεπτομέρειες: [`docs/windows-build.md`](docs/windows-build.md).
- **Κατάλογος (app default):** `https://ellinify.remiservices.uk/catalog/v1/catalog.json`
  (ιστότοπος· καθρέφτης: GitHub Release asset
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`).
  Τα zip των μεταφράσεων κατεβαίνουν από τα GitHub Releases των mod repos.
- **Ενημερώσεις μέσα στο app:** ο κατάλογος ελέγχεται στην εκκίνηση· «Ενημέρωση» ανά παιχνίδι ή
  «Ενημέρωση όλων» εγκαθιστά τη νεότερη έκδοση με το ίδιο στυλ· «Αλλαγή στυλ» αλλάζει `full` /
  `subtitles`. Το app δεν έχει binary auto-updater — νέα έκδοση app κατεβαίνει από τα Releases.

---

## Development quickstart (English)

Ellinify is a Tauri v2 desktop app with a pure-Rust engine, a React/TypeScript UI, a JSON-driven
catalog, and a static Astro website. UI, catalog content, and website copy are Greek (`el-GR`);
code and docs are English.

### Repository map

```
crates/
  ellinify-core/     Pure Rust engine: detection, catalog, safe fs/payload, archcfg, backup,
                     overlay install/restore/check (styles), style switching, legacy restore,
                     LTAR v3 archive mode, settings/paths, fixtures (testkit)
  ellinify-api/      App-facing sync service, DTOs (camelCase), Greek messages, ApiError
  ellinify-cli/      Internal dev/test CLI (not shipped; install --style <id>)
src/                 React UI (Vite): features/{library,game,manage,settings,about}, state, lib,
                     components, i18n, styles, tests
src-tauri/           Thin Tauri v2 shell (own Cargo workspace; excluded from root workspace)
website/             Astro static website (Greek): pages, components, content, tests, verify_site
catalog/             Source games/mods, JSON schemas, credits, payload index
                     (payload zips are fetched from GitHub Releases into catalog/payloads/ and
                     gitignored)
scripts/             payloads fetch/verify, catalog validate/build, fixtures, parity harness,
                     release verifier, CI tests
assets/brand/        Logo, mark, icon, OG sources
packaging/aur/       Arch Linux AUR package (ellinify-bin PKGBUILD)
docs/                Contracts, UX copy, architecture, install engine, security, testing,
                     catalog authoring, CI/release/deploy docs, ADRs
evidence/            Per-workstream test logs
PLAN.md, AGENTS.md   Implementation plan and contributor/agent rules
```

### Prerequisites

- **Bun 1.4.3** (package manager, scripts, tests). Do not use npm/yarn.
- **Rust stable** with `rustfmt` and `clippy` (via rustup):
  `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable && rustup component add rustfmt clippy`
  Prefix Rust commands with `PATH="$HOME/.cargo/bin:$PATH"` if needed.
- **Tauri native build dependencies** only needed to compile the desktop shell:
  - Linux (Debian/Ubuntu): `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf libayatana-appindicator3-dev libxdo-dev build-essential curl wget file` (same list as CI/release).
  - Windows: WebView2 runtime, MSVC build tools, and NSIS (Tauri v2 prerequisites).
- No real game installation is needed or touched by tests. Network access is needed once to fetch
  the payload zips from the GitHub Releases of the two mod repositories.

### Setup and core scripts

```bash
bun install --frozen-lockfile
bun run dev              # Vite dev server (browser mock mode by default)
bun run build:web        # Vite production build -> dist/
bun run typecheck        # tsc --noEmit
bun run test:ui          # Vitest (components, state, mock API, integration)
bun run test:scripts     # bun test scripts (payloads, catalog, fixtures, CI, parity, release)
bun run test             # test:ui + test:scripts
bun run fixtures:make -- --out /tmp/ellinify-fixtures   # fake games + local catalog
```

Catalog and payloads:

```bash
bun run payloads:fetch                      # download language-pack zips from GitHub Releases -> catalog/payloads/ (gitignored)
bun run payloads:verify                     # verify payload index against the downloaded zips
bun run catalog:validate
bun run catalog:build --site-url http://127.0.0.1:8787   # local build/test URL
bun run catalog:build --site-url https://ellinify.remiservices.uk  # production catalog
bun run catalog:build --check               # verify generated outputs are current
```

Website:

```bash
bun run site:typecheck
bun run site:build                          # payloads:fetch + catalog:build + Astro build -> website/dist
bun run site:test                           # build + website tests + verify_site.ts
bun run site:dev
```

Rust (workspace excludes `src-tauri`):

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
bun run check               # aggregate local gate (payloads fetch + Rust + JS + catalog + site)
```

Useful environment variables: `ELLINIFY_CATALOG_URL` (runtime catalog override),
`ELLINIFY_SITE_URL` (site/catalog build URL), `ELLINIFY_PAYLOAD_CACHE` (optional payload zip
cache dir for `payloads:fetch`), `ELLINIFY_CONFIG_DIR` / `ELLINIFY_CACHE_DIR` / `ELLINIFY_LOG_DIR`
(CLI/tests), `SOURCE_DATE_EPOCH` or `--generated-at` (deterministic catalog/site builds),
`ELLINIFY_SOM_MOD_DIR` / `ELLINIFY_SOW_MOD_DIR` (parity harness overrides for the independent mod
repo checkouts).

See [`docs/cli.md`](docs/cli.md) for the internal CLI and fixture options,
[`docs/testing.md`](docs/testing.md) for test layers, [`docs/catalog-authoring.md`](docs/catalog-authoring.md)
for adding/updating games and mods, and [`docs/architecture.md`](docs/architecture.md) for how the
pieces fit together.

### Environment limitation (this container)

- `src-tauri` stays excluded from the root Cargo workspace, so the local gate (`bun run check`)
  does not compile the Tauri shell. CI's `tauri` job checks it on Linux and Windows; the v0.1.4
  CI run passed all 8 jobs including `windows-smoke` (`evidence/release-0.1.4.md`).
- Linux AppImages from 0.1.x builds were smoke-tested locally under Xvfb with a fake Steam home
  and the live catalog. Current v0.1.4 assets (`.AppImage`, `.deb`, `.rpm`, NSIS) are built by
  the tag-triggered release workflow on GitHub and verified against `SHA256SUMS.txt`
  (`evidence/release-0.1.4.md`); `.deb`/`.rpm` bundles are not built locally.
- Windows-only code (registry lookup, Windows paths, restart-as-admin) is tested with injected
  environments on Linux and is not executed on a real Windows machine in this container. The
  CI/release workflows build the NSIS installer and run `scripts/ci/windows-smoke.ps1` (silent
  install, launch, data dirs, silent uninstall) on `windows-latest`. A manual Windows 10/11 QA
  pass on a real PC/VM is the only remaining operator step
  ([`docs/windows-build.md`](docs/windows-build.md)).
- No real Steam/game installation is used. All engine tests use temporary fake game trees and the
  real payload files extracted from the downloaded v0.2.0 zips; the native smoke test used fake
  Steam games under `/tmp/opencode/nativehome`.
- GitHub Actions/release workflows only run on GitHub. Binaries are unsigned by decision for
  this early-stage project (SmartScreen warning expected on Windows).

### Project status

**Implemented and covered by automated tests:**

- Pure Rust engine in `ellinify-core`: Steam/manual detection, catalog loading/validation,
  payload download/cache/extraction safety, overlay install/check/restore with backup and rollback,
  two recipe styles (`full`, `subtitles`) with style switching, legacy `_greek_mod_backup` v0.1/v0.2
  overlay detection/restore, Shadow of Mordor archive mode (LTAR v3, both styles), settings/paths.
- `ellinify-api` service + DTOs + Greek error messages, internal `ellinify-cli` (`--style`), and
  fixture generator; CLI E2E tests run both games with the real payload zips on fake game trees.
- React UI flows in browser mock mode and Tauri adapter behavior with injected fakes: style
  chooser/style switching, startup catalog refresh, one-click per-game update, «Ενημέρωση όλων»
  batch update, update badge (Vitest suite).
- Catalog v0.2.0 sources for both games (`recipe.styles` full/subtitles), JSON schemas, GitHub
  Releases payload URLs, deterministic catalog build, URL/hash validation. The built v0.2.0
  catalog is served live at `https://ellinify.remiservices.uk/catalog/v1/catalog.json` and
  mirrored as the `catalog` release asset
  (`https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`, refreshed
  after catalog changes).
- Payload pipeline: `scripts/payloads/fetch.ts` downloads the two v0.2.0 zips from the mod
  repositories' GitHub Releases and verifies sha256/size/files; zips are gitignored and verified
  against `catalog/payloads/index.json`.
- Static Greek website (home, games, download, safety, requests, credits, 404) with built-site
  verifier, smart platform selector on the hero/download page, prefilled GitHub game-request
  flow, catalog + local payload download mirrors, deploy docs.
- Linux AppImage builds (0.1.x) were built locally and smoke-tested natively under Xvfb with the
  live catalog and a fake Steam home: both fake games detected, «Ενημέρωση όλων» clicked → both
  manifests updated to mod `0.2.0`, style `full`, status `installed`. Evidence:
  `evidence/appimage-release.md`, `evidence/appimage/`, `docs/screenshots/appimage-*.png`.
  Current v0.1.4 assets are built by the tag-triggered release workflow and verified against
  `SHA256SUMS.txt` (`evidence/release-0.1.4.md`).
- Release v0.1.2 (theme 06 «Off-Black · Teal»): app + website now use neutral black `#141414`
  surfaces with the owl logo's teal/amber/coral/olive/cream palette; OG image regenerated.
  Version `0.1.2` across manifests/lockfiles/UI/mock/website link; local `bun run check` passes
  (`evidence/release-0.1.2.md`). Linux `.deb`/`.rpm`/`.AppImage` and Windows NSIS assets are
  produced by the tag-triggered release workflow on `v0.1.2` and published on GitHub Releases.
- Release v0.1.3 (Windows readiness): Greek branded NSIS installer, `restart_as_admin` command +
  «Άνοιξε ως διαχειριστής» button on `GAME_DIR_NOT_WRITABLE`, Windows `\\?\` path normalization,
  website Windows download button + SmartScreen/contact explanation, `windows-smoke`
  install/launch/uninstall CI/release job, and cached-state background refresh on startup.
- Release v0.1.4: fast library loading (archive hash verification deferred to explicit check with
  persistent hash cache), refreshed homepage hero with translation-style panel, download page and
  smart platform selector, and exact-size HiDPI app icons (AUR hicolor layout fix).
- Release v0.1.5 (refinement merge): reviewed merge of 30 refinement PRs + theme refresh —
  website/app accessibility and Greek copy, dialog keyboard flow, state race fixes, lazy route
  loading (~20% smaller initial bundle), core path/install/archive/detection hardening with new
  integration tests, catalog/payload validation, CI caching + least-privilege permissions,
  repo-hygiene/static-audit/Greek-copy QA scripts, and extensive doc updates.
- CI workflows (web, catalog, rust on Linux/Windows, tauri check, windows smoke, site) and draft
  release workflow.
- Parity harness vs the current v0.2.0 legacy Python installers from the independent mod repos
  (14 scenarios, 186 checks, 0 diffs; `docs/parity-report.md`).

**Not verified locally / known limitations:**

- **Windows** NSIS installers are built on GitHub (`v0.1.5` is published); CI job `windows-smoke`
  passed a real silent install, launch (window `Ellinify` + app data dirs), and silent uninstall
  on `windows-latest` (`evidence/windows-readiness.md`). Windows registry/Steam detection and
  restart-as-admin UAC behaviour still need a manual pass on a real Windows 10/11 PC/VM; no
  `.deb`/`.rpm` bundles were built locally.
- **GitHub Actions/release workflows**: CI and release ran successfully for `v0.1.2`–`v0.1.5` and
  CI `windows-smoke` passed before each release. Binaries are unsigned by design for this
  early-stage project (SmartScreen warning expected and explained on the site; Windows 11 Smart
  App Control blocks unsigned apps). Code signing is an optional future step.
- In-game confirmation was done manually by the operator on real games; automated tests cover
  simulated game folders only (CLI + native Xvfb AppImage smoke test with fake Steam home).
- **Archive mode** exists only for Shadow of Mordor (compatibility fallback, all editions). Legacy
  `_greek_mod_backup` restore supports **overlay** installs only; legacy archive-mode backups are
  refused with `RESTORE_REFUSED` (restore them with the original legacy installer).
- Windows folders under `Program Files` (including the default Steam library) need administrator
  rights; the app returns `GAME_DIR_NOT_WRITABLE` and offers «Άνοιξε ως διαχειριστής» (relaunches
  elevated with UAC). It does not auto-elevate silently.
- The AppImage was built on Ubuntu 26.04 (glibc up to `GLIBC_2.39`) and tested under Xvfb; older
  distros and real desktop sessions are untested.
- The production website/catalog domain is `https://ellinify.remiservices.uk` (Vercel);
  `website/src/config.ts` and catalog build default to it, and `ELLINIFY_SITE_URL` overrides at
  build time. The GitHub Release catalog is a mirror; payload zips stay on the mod repo releases.

**Remaining operator step:** run the manual Windows 10/11 QA pass on a real PC/VM (checklist in
[`docs/windows-build.md`](docs/windows-build.md)). Binaries stay unsigned for now (early-stage
project; SmartScreen warning explained on the site); code signing is an optional future step.
Keep the GitHub catalog mirror updated when catalog/mod data changes — see
[`docs/release.md`](docs/release.md), [`docs/website-deploy.md`](docs/website-deploy.md), and
[`STATUS.md`](STATUS.md).

### Documentation

- [Architecture](docs/architecture.md) · [ADRs](docs/adr/)
- [Install engine](docs/install-engine.md) · [Catalog authoring](docs/catalog-authoring.md)
- [Security](docs/security.md) · [Testing](docs/testing.md)
- [Contracts](docs/contracts.md) · [Greek UX copy](docs/ux-copy.md) · [Brand](docs/brand.md)
- [CI](docs/ci.md) · [Release](docs/release.md) · [Windows build](docs/windows-build.md) · [Website deploy](docs/website-deploy.md)
- [Tauri shell & IPC](docs/tauri.md) · [Legacy parity report](docs/parity-report.md) · [UI audit](docs/ux-audit.md) · [QA audit](docs/qa-report.md) · [QA resolution log](docs/resolution-log.md)
- [CLI & fixtures](docs/cli.md) · [Verification](VERIFICATION.md) · [Status](STATUS.md)
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)
- [PLAN.md](PLAN.md) (binding implementation plan) · [AGENTS.md](AGENTS.md) (repository rules)
