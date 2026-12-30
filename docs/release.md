# Release

Release packaging is defined in `.github/workflows/release.yml`. It builds unsigned Linux and
Windows bundles and creates a **draft** GitHub Release for operator review.

## Triggers and permissions

- `push` of tags matching `v*`
- `workflow_dispatch` (manual; must run on a `v*` tag ref, otherwise jobs are skipped)

Top-level permissions are `contents: write` so the release job can create the draft release and
upload assets with the default `GITHUB_TOKEN` (`GH_TOKEN: ${{ github.token }}`). Both build jobs
also guard with `startsWith(github.ref, 'refs/tags/v')`.

## Versioning

- SemVer `MAJOR.MINOR.PATCH`; current app version is `0.1.4` (catalog mods are version `0.2.0`,
  maintained in their independent mod repositories).
- The git tag is `vX.Y.Z` (for example `v0.1.4`) and must match the app version. There is no
  automatic version bump; the operator edits the version-bearing files together:
  - `package.json` and `website/package.json`
  - `src-tauri/tauri.conf.json`
  - `src-tauri/Cargo.toml`
  - `crates/*/Cargo.toml` (when crate versions change) and committed lockfiles (`Cargo.lock`,
    `src-tauri/Cargo.lock`)
  - AUR package: `packaging/aur/ellinify-bin/` (`pkgver`, `sha256sums`, `.SRCINFO`) is updated
    after the GitHub release is published — see [AUR package](#aur-package-ellinify-bin)
  - `website/src/config.ts` (`WINDOWS_DOWNLOAD_URL`, `LINUX_DOWNLOAD_URL`,
    `LINUX_DEB_DOWNLOAD_URL` asset names; `SHA256SUMS_URL`) and
    `website/src/pages/index.astro` (`softwareVersion`)
  - `website/tests/content.test.ts` / `website/tests/foundation.test.ts` if they assert the
    asset file name
  - app mock/fallback version (`src/lib/api.mock.ts`, About/Settings fallbacks) and tests that
    assert the app version
  - catalog mod `version` / `released_at` / `changelog_el` when payloads or release metadata
    change (see `PLAN.md` §4.4 and [`catalog-authoring.md`](catalog-authoring.md)), then rebuild
    catalog/site
- **Catalog release asset (mirror):** the app's default catalog is served by the production site
  at `https://ellinify.remiservices.uk/catalog/v1/catalog.json` (rebuilt by Vercel on each main
  deploy). The built `dist/catalog/v1/catalog.json` is also published as the `catalog.json` asset
  on the `catalog` release tag of `RemiZlatinis/ellinify`:
  `https://github.com/RemiZlatinis/ellinify/releases/download/catalog/catalog.json`. Update the
  mirror after catalog/mod changes with
  `gh release upload catalog dist/catalog/v1/catalog.json --clobber` (create the `catalog`
  tag/release if needed). Current v0.2.0 mod payload zips live in their own repo releases
  (`shadow-of-mordor-greek-language-pack` / `shadow-of-war-greek-language-pack`, tag `v0.2.0`).
- The release title is `Ellinify vX.Y.Z`. The draft body is generated inline in the workflow
  and states that builds are unsigned and that in-game confirmation is verified.

## Tag flow

1. Make sure `main` is green in CI.
2. Run the local gate (`bun run check`, plus `bun run scripts/release/verify_rc.ts` and
   `bun test scripts/ci`). The Tauri shell can be compiled locally for a Linux AppImage (see
   [Local AppImage build](#local-appimage-build)); CI still runs the `tauri` job on Linux/Windows.
3. Bump the version files (see above) and commit.
4. Create and push the tag (operator action; workers do not run git write commands):

   ```bash
   git tag -a v0.1.4 -m "v0.1.4"
   git push origin v0.1.4
   ```

5. The release workflow runs:
   - `build-linux` on `ubuntu-22.04`: installs Linux Tauri dependencies, Bun 1.4.3, Rust stable,
     runs `bun install --frozen-lockfile` then `bun run tauri build`, collects bundles from
     `src-tauri/target/release/bundle/`:
     - `deb/*.deb`
     - `rpm/*.rpm`
     - `appimage/*.AppImage`
     Uploads them as artifact `ellinify-linux`.
   - `build-windows` on `windows-latest`: same toolchain setup, `bun run tauri build`, then runs
     `scripts/ci/windows-smoke.ps1` (silent install, launch installed app, verify app dirs,
     silent uninstall), collects `src-tauri/target/release/bundle/nsis/*.exe`, uploads artifact
     `ellinify-windows`. The smoke script supports `-RequireSigned` once signing is configured.
   - Both build jobs fail if their expected bundles are missing.
   - `release` on `ubuntu-latest` (needs both builds): downloads the artifacts, generates
     `SHA256SUMS.txt` over all downloaded bundles, creates a draft release with
     `gh release create "${GITHUB_REF_NAME}" --draft --verify-tag --title ... --notes-file ...`
     and uploads bundles plus `SHA256SUMS.txt` with `gh release upload --clobber`.
6. Review the draft release on GitHub: check asset names, release notes, and verify checksums
   (`sha256sum -c SHA256SUMS.txt` after downloading all assets into one directory).
7. Publish the draft manually when satisfied. There is no auto-publish step.
8. After publishing, update the AUR package (`ellinify-bin`) — see
   [AUR package](#aur-package-ellinify-bin).

Manual dispatch: `gh workflow run release.yml --ref v0.1.4`. Re-running on a tag whose draft
release already exists will fail at `gh release create`; delete the draft release first (or
re-run assets upload manually) before retrying.

## Artifacts and naming

Tauri writes bundles under `src-tauri/target/release/bundle/`:

| Platform | Target | Path |
|---|---|---|
| Linux | Debian | `src-tauri/target/release/bundle/deb/*.deb` |
| Linux | RPM | `src-tauri/target/release/bundle/rpm/*.rpm` |
| Linux | AppImage | `src-tauri/target/release/bundle/appimage/*.AppImage` |
| Windows | NSIS | `src-tauri/target/release/bundle/nsis/*.exe` |

`SHA256SUMS.txt` is generated by the `release` job from the downloaded artifacts and uploaded
alongside them. Artifact retention on GitHub Actions is 7 days; the draft GitHub Release holds
the durable copies.

`bun run tauri build` invokes the Tauri CLI from root devDependencies and runs
`beforeBuildCommand` (`bun run build:web`) automatically. The Linux build uses `ubuntu-22.04`
for broader glibc compatibility.

### Local AppImage build

The v0.1.0 Linux AppImage was built locally in the Ubuntu 26.04 container and tested natively
under Xvfb with the live catalog; the same steps produce the v0.1.2 asset after the version bump:

```bash
PATH="$HOME/.cargo/bin:$PATH" bun run payloads:fetch
PATH="$HOME/.cargo/bin:$PATH" bun run catalog:build --site-url https://ellinify.remiservices.uk
PATH="$HOME/.cargo/bin:$PATH" bun run tauri build --bundles appimage
```

- Built artifact: `src-tauri/target/release/bundle/appimage/Ellinify_0.1.0_amd64.AppImage`
- Delivery copy (gitignored): `release/Ellinify_0.1.0_amd64.AppImage` + `release/SHA256SUMS`
- Size / SHA-256: `90,438,136` B /
  `fd9c6ed8b11d7fdc65936edd1e8bab835c5ce6a6094840345d8447f8f694efe4`
- Max glibc symbol: `GLIBC_2.39` (Ubuntu 26.04 build; older distros would need the
  `ubuntu-22.04` CI build)
- GitHub Release asset (published by coordinator after the final commit):
  `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.0/Ellinify_0.1.0_amd64.AppImage`
- Evidence: [`../evidence/appimage-release.md`](../evidence/appimage-release.md),
  `evidence/appimage/`, `docs/screenshots/appimage-*.png`.

Windows NSIS and `.deb`/`.rpm` bundles are not built locally; the tag-triggered workflow builds
and drafts them. Website download URLs live in `website/src/config.ts`:
`WINDOWS_DOWNLOAD_URL` (`Ellinify_0.1.4_x64-setup.exe`), `LINUX_DOWNLOAD_URL`
(`Ellinify_0.1.4_amd64.AppImage`), `LINUX_DEB_DOWNLOAD_URL` (`Ellinify_0.1.4_amd64.deb`),
`SHA256SUMS_URL`, and `AUR_PACKAGE_URL` (`ellinify-bin`). They are shown on the
[`/download/`](https://ellinify.remiservices.uk/download/) page and in the smart platform
selector on the hero/CTA (`DownloadButtons.astro` detects Windows/Linux in the browser, with a
no-JS fallback showing all options). Release workflow run
[52736943723](https://github.com/RemiZlatinis/ellinify/actions/runs/52736943723) built Linux +
Windows bundles, ran the Windows smoke test, and drafted `v0.1.3`; published as Latest
`2026-12-30T11:14:30Z`. Full details + asset hashes:
[`../evidence/release-0.1.3.md`](../evidence/release-0.1.3.md). `v0.1.3` Windows NSIS `.exe`
= 4,130,747 B, sha256 `8f9b277733f7a42f8d9ad2e651f22b408756d22bd8894e66b96f355fc0abba4d`;
AppImage 85,445,112 B; `.deb` 7,537,920 B; `.rpm` 7,542,426 B; `SHA256SUMS.txt` verified.
Published `v0.1.2` assets remain on their release page (see `evidence/release-0.1.2.md`).

Release workflow run
[52754741085](https://github.com/RemiZlatinis/ellinify/actions/runs/52754741085) built Linux +
Windows bundles, ran the Windows smoke test, and drafted `v0.1.4`; published as Latest
`2026-12-30T13:05:35Z`. Full details + asset hashes:
[`../evidence/release-0.1.4.md`](../evidence/release-0.1.4.md). `v0.1.4` Windows NSIS `.exe`
= 4,141,632 B, sha256 `8d1c3d25daefeaa84c61aff7df67e3920773458a22be15fbef2405eae50b2649`;
AppImage 85,522,936 B; `.deb` 7,622,292 B; `.rpm` 7,630,082 B; `SHA256SUMS.txt` verified.
CI run [52754699617](https://github.com/RemiZlatinis/ellinify/actions/runs/52754699617) passed
all 8 jobs on main `dbb8926`.

## AUR package (`ellinify-bin`)

The Arch User Repository package is `ellinify-bin` (`x86_64`), because AUR rules require the
`-bin` suffix for prebuilt deliverables when sources are available; it provides/conflicts with
`ellinify`. Published 2026-12-30 at <https://aur.archlinux.org/packages/ellinify-bin>:
`0.1.3-1` initial upload (AUR commit `d627801`), `0.1.3-2` (AUR commit `3588eda`) fixing the
hicolor icon layout for HiDPI desktops, and `0.1.4-1` (AUR commit `ffb38cf`) for the v0.1.4
release (Tauri 2.13 misplaced `128x128@2x.png` at `256x256@2` and omitted
`128x128@2`/`256x256`; see [`brand.md`](brand.md#linux-hicolor-icon-sizes) and
[`../evidence/icon-fix.md`](../evidence/icon-fix.md)). The canonical
package files live in `packaging/aur/ellinify-bin/` and are copied verbatim into the AUR git
repository (`ssh://aur@aur.archlinux.org/ellinify-bin.git`, branch `master`):

- `PKGBUILD` — downloads the release `.deb` (`Ellinify_<pkgver>_amd64.deb`), the tag `LICENSE`,
  and the tag `icon-1024.png` (0.1.3 packages also used `64x64.png`), verifies `sha256sums`,
  extracts the `.deb` `data.tar.gz` with `bsdtar`, installs `/usr` (binary `ellinify-app`,
  desktop entry, hicolor icons, gstreamer asset plugin), installs a spec-correct hicolor icon
  set (scale-1 sizes plus `16x16@2`/`32x32@2`/`64x64@2`/`128x128@2`/`256x256@2`/`512x512@2`
  with double-resolution files; for 0.1.4+ the scale-2 dirs are derived from the deb's exact
  scale-1 icons + `icon-1024.png`) and installs the upstream MIT license to
  `/usr/share/licenses/ellinify-bin/LICENSE`.
- `.SRCINFO` — generated with `makepkg --printsrcinfo > .SRCINFO`.
- `LICENSE` (0BSD, Arch packaging license) + `REUSE.toml` + `LICENSES/0BSD.txt` — package
  source licensing per current Arch rules (`pkgctl license check` passes).

Runtime `depends`: `cairo dbus gdk-pixbuf2 glib2 glibc gtk3 hicolor-icon-theme libgcc libsoup3
webkit2gtk-4.1` (matches the direct ELF dependencies of the `.deb`; `namcap` reports no missing
dependencies). The package was built, installed and smoke-launched under Xvfb in an
`archlinux:base` container; `namcap`, `desktop-file-validate` and `pkgctl license check` passed.
Details: [`../evidence/aur-packaging.md`](../evidence/aur-packaging.md).
`scripts/release/aur.test.ts` (part of `bun run test:scripts`) keeps the AUR files in sync with
the app version, release URL, upstream `LICENSE` checksum and required 0BSD files.

### AUR publishing setup

The AUR account `Remi` exists; the SSH public key saved in the AUR profile must match the private
key used to push (multiple keys can be added on the AUR account page). AUR write access is SSH on
port 22 only; if port 22 is blocked on the current network, use an SSH jump host/proxy that can
reach it (the initial upload used `GIT_SSH_COMMAND='ssh -J main'`). From a machine/network that
can reach port 22:

```fish
git -c init.defaultBranch=master clone ssh://aur@aur.archlinux.org/ellinify-bin.git
cd ellinify-bin
cp /path/to/ellinify/packaging/aur/ellinify-bin/PKGBUILD /path/to/ellinify/packaging/aur/ellinify-bin/.SRCINFO /path/to/ellinify/packaging/aur/ellinify-bin/LICENSE /path/to/ellinify/packaging/aur/ellinify-bin/REUSE.toml .
cp -r /path/to/ellinify/packaging/aur/ellinify-bin/LICENSES .
git add PKGBUILD .SRCINFO LICENSE REUSE.toml LICENSES
git commit -m "Initial upload: ellinify-bin 0.1.3-1"
git push
```

The clone of a new package name prints an empty-repository warning; the first push creates the
AUR package page. AUR only accepts pushes to `master`.

### Updating the AUR package for a release

1. After the GitHub release is published, bump `pkgver` in
   `packaging/aur/ellinify-bin/PKGBUILD` (reset/increment `pkgrel` per Arch rules).
2. Update `sha256sums`: the `.deb` value from the release `SHA256SUMS.txt`, the `LICENSE` value
   from the tag `LICENSE` (usually unchanged; `sha256sum LICENSE`).
3. On Arch (`base-devel` + `devtools`), regenerate `.SRCINFO`:
   `cd packaging/aur/ellinify-bin && makepkg --printsrcinfo > .SRCINFO`.
4. Validate in Arch: `makepkg --nodeps` (or `makepkg -s`), `namcap PKGBUILD *.pkg.tar.zst`,
   `pkgctl license check`; from the repo root run `bun test scripts/release/aur.test.ts`.
5. Copy the updated files into the AUR clone, commit (`Update to X.Y.Z`), and push.
6. README/website downloads already link to `https://aur.archlinux.org/packages/ellinify-bin`;
   keep the AUR URL/package name in sync if it changes.

## Unsigned builds (early-stage policy)

Release bundles are **unsigned by decision** while the project is new (2026-12-30):

- **Windows:** the NSIS installer is not Authenticode-signed, so SmartScreen may warn.
  Website/README/FAQ explain the warning («Περισσότερες πληροφορίες» → «Εκτέλεση ούτως ή άλλως»)
  and list `remizlatinis@gmail.com` for questions; note Windows 11 Smart App Control can block
  unsigned apps entirely. No certificate or signing secret is configured.
- **Linux:** `.deb`, `.rpm`, and `.AppImage` are not signed and no package repository is
  published. Verify downloads with `SHA256SUMS.txt`.
- No macOS build is produced in v1.

**Optional future signing** (not a shipment blocker; see [`windows-build.md`](windows-build.md)):
SignPath Foundation (free OSS), Azure Artifact Signing, or an OV certificate; wire Tauri
`bundle.windows.signCommand` + provider secrets into `build-windows` and use
`scripts/ci/windows-smoke.ps1 -RequireSigned`. Linux package signing and binary auto-update
signing are also future work (no binary auto-updater in v1).

## Windows NSIS per-user install note

The NSIS installer uses Tauri's default per-user install mode (`currentUser`): it installs under
`%LOCALAPPDATA%\Ellinify` without requiring administrator rights. The installer is Greek
(`bundle.windows.nsis.languages: ["Greek"]` + `src-tauri/windows/nsis-greek.nsh`) and uses the
Ellinify app icon for the installer/uninstaller. Installing a localization into a game directory
under a protected location (for example the default Steam library under
`C:\Program Files (x86)\Steam\...`) fails with `GAME_DIR_NOT_WRITABLE` for a non-elevated process;
on Windows the install error dialog offers «Άνοιξε ως διαχειριστής», which relaunches the app
elevated via UAC (`restart_as_admin` command) or lets the user choose a writable folder. The app
does not auto-elevate silently. `scripts/ci/windows-smoke.ps1` exercises silent install, launch,
app data dirs, and silent uninstall on Windows CI/release. The uninstall hook
(`src-tauri/windows/nsis-hooks.nsh`) makes the installer's “Delete the application data”
checkbox remove `%APPDATA%\Ellinify` and `%LOCALAPPDATA%\Ellinify\{cache,logs}` when selected
(and not during an update).

## Operator TODOs

- **Release v0.1.4:** DONE — PR #1 merged (`b2ad1f6`); tag `v0.1.4` triggered release workflow
  run [52754741085](https://github.com/RemiZlatinis/ellinify/actions/runs/52754741085) (Linux
  `.deb`/`.rpm`/`.AppImage`, Windows NSIS `.exe` with smoke test, `SHA256SUMS.txt`), published as
  Latest `2026-12-30T13:05:35Z`; live site verified with v0.1.4 download links
  (`evidence/release-0.1.4.md`). Future releases: use the version bump checklist above.
- **AUR package (`ellinify-bin`):** DONE — `ellinify-bin 0.1.4-1` published at
  <https://aur.archlinux.org/packages/ellinify-bin> (AUR commit `ffb38cf`; earlier `0.1.3-1`
  `d627801`, `0.1.3-2` `3588eda`); packaging files verified in an Arch container and kept in
  `packaging/aur/ellinify-bin/`
  ([`../evidence/aur-packaging.md`](../evidence/aur-packaging.md)). Future releases: follow
  [Updating the AUR package](#updating-the-aur-package-for-a-release).
- **Release v0.1.3 (Windows readiness):** DONE — tag `v0.1.3` triggered release workflow run
  52736943723 (Linux `.deb`/`.rpm`/`.AppImage`, Windows Greek NSIS `.exe` with smoke test,
  `SHA256SUMS.txt`), published as Latest `2026-12-30T11:14:30Z`; live site verified with both
  v0.1.3 download links + SmartScreen/contact note (`evidence/release-0.1.3.md`). The catalog
  release asset is already published live; update it after catalog changes with
  `gh release upload catalog dist/catalog/v1/catalog.json --clobber`.
- **Manual Windows QA:** only remaining Windows step — run the checklist in
  [`windows-build.md`](windows-build.md) on a real Windows 10/11 PC/VM (CI already covers
  silent install, launch, app data dirs, and silent uninstall on `windows-latest`).
- **Catalog/mod update workflow:** bump the mod repo release (new tag + zip asset), update the
  catalog mod JSON (`version`, `released_at`, `payload.archive`, `payload.url`, `changelog_el`),
  `PAYLOAD_SOURCES` in `scripts/payloads/fetch.ts` and `catalog/payloads/index.json`
  (hashes/sizes), then `bun run payloads:fetch`, `bun run payloads:verify`,
  `bun run catalog:validate`, `bun run catalog:build --site-url https://ellinify.remiservices.uk`,
  and upload the mirror with `gh release upload catalog dist/catalog/v1/catalog.json --clobber`
  (see [`catalog-authoring.md`](catalog-authoring.md)).
- **GitHub repository URL:** `website/src/config.ts` and the issue templates use
  `https://github.com/RemiZlatinis/ellinify`; update if the repository moves.
- **Website/catalog deployment:** live at `https://ellinify.remiservices.uk` (Vercel custom
  domain); `website/src/config.ts` and catalog build default to it (`ELLINIFY_SITE_URL`
  overrides at build time / for previews). Redeploy after domain changes so canonical/robots/
  catalog `site_url` use the custom domain; the GitHub `catalog` Release asset is a mirror.
- **Workflow token permissions:** confirm repository/org Actions settings allow the workflow's
  `GITHUB_TOKEN` to have `contents: write`, otherwise draft release creation/upload fails; create
  the `game-request` label.
- **Code signing (optional future):** skipped for this early-stage project; keep the unsigned
  note + SmartScreen/contact explanation in release bodies, docs, and site. If revisited, see
  [`windows-build.md`](windows-build.md).
- **In-game confirmation:** confirmed manually by the operator on real games; keep release
  notes, catalog copy, and website copy honest about what was verified manually vs on simulated
  game folders in automated tests.
- **Run CI/release workflows on GitHub:** DONE — v0.1.2/v0.1.3 CI and release runs passed,
  including `windows-smoke` (CI run 52735876394, release run 52736943723). Continue monitoring
  future tags; review each draft release and `SHA256SUMS.txt`, then publish manually.
- **Windows installer details:** if a machine-wide install is ever desired, change the NSIS
  install mode intentionally and document the UAC implications; v1 stays per-user.
- **Version bump nuance:** if the coordinator bumps the app version (e.g. `0.1.1` → `0.2.0`),
  update all version-bearing files together (see Versioning) and rebuild catalog/site.

## Local validation

```bash
bun test scripts/ci
```

This parses both workflow files and checks triggers, jobs, commands against `package.json`,
matrices, apt dependencies, draft release commands, inline bash syntax, the NSIS Greek
config/language file, and the Windows smoke script invocation/contents. Workflows themselves
only run on GitHub-hosted runners; the Tauri shell and Linux AppImage can be compiled and
smoke-tested locally in this container (see [Local AppImage build](#local-appimage-build)), and
the Greek NSIS strings were compiled with `makensis` during validation (see
[`windows-build.md`](windows-build.md)).
