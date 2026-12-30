# Release v0.1.4 — fast startup, hero refresh, HiDPI icons

Date: 2026-12-30 · Tag `v0.1.4` · published as Latest `2026-12-30T13:05:35Z` ·
[release](https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.4)

## What changed

- **Merged PR #1** (`fix/fast-startup-archive-verification`, merge commit `b2ad1f6`): archive-mode
  state loading (`get_app_state` / `refresh_detection`) now uses metadata/size checks plus ltar
  table/entry checks instead of hashing multi-GB archives; explicit `check_mod` keeps SHA-256
  verification with persistent `hash-cache.json` keyed by path + size + mtime.
- **Homepage hero refresh** (`91950e5`): top-aligned preview panel, translation-style sheet
  (`Πλήρη ελληνικά` / `Μόνο υπότιτλοι & διάλογοι`), tighter hero layout, Windows warning scoped to
  the Windows tab.
- **HiDPI icon fix** (`504d9df`): exact 16–256px PNGs from `icon-1024.png` via
  `scripts/brand/build_icons.ts`; `src-tauri/tauri.conf.json` no longer ships `@2x` files that
  Tauri misplaced.
- **Distribution page/smart selector** (`3154815`): `/download/` page + platform selector
  (Windows installer, AppImage, `.deb`, AUR); already live on the site.
- Version `0.1.4` across manifests/lockfiles/UI/mock/website links/tests; AUR `ellinify-bin`
  bumped to `0.1.4-1`; catalog mods stay `0.2.0`.

## Local gate

`TMPDIR=/home/remi/.cache/ellinify-tmp PATH="$HOME/.cargo/bin:$PATH" bun run check` → exit 0:
Rust 285 passed (fmt + clippy clean); UI 343 passed; scripts 76 passed (after AUR test update);
site 77 passed + `verify_site ok` (7 pages, 102 internal links, 68 local resources, 9 assets,
2 games/2 mods, 2 payloads).

`bun test scripts/ci` → 19 pass, 0 fail (279 expects).

`bun run scripts/release/verify_rc.ts` → **PASS 21/21** (0 failed, 0 skipped, 350,176 ms);
summary in `evidence/rc/summary.json`; console log in `evidence/rc/verify-rc-console.log`.

## CI (main `dbb8926`, run [52754699617](https://github.com/RemiZlatinis/ellinify/actions/runs/52754699617))

All 8 jobs passed (Web, Catalog and payloads, Rust Linux/Windows, Tauri check Linux/Windows,
Windows smoke, Website build and tests).

## Release workflow (run [52754741085](https://github.com/RemiZlatinis/ellinify/actions/runs/52754741085))

All jobs passed: Linux bundles (6m25s), Windows installer + smoke test (4m35s), draft release.
Windows smoke test passed before upload. Assets downloaded and verified with
`sha256sum -c SHA256SUMS.txt`:

| Asset | Size (B) | SHA-256 |
|---|---:|---|
| `Ellinify_0.1.4_x64-setup.exe` | 4,141,632 | `8d1c3d25daefeaa84c61aff7df67e3920773458a22be15fbef2405eae50b2649` |
| `Ellinify_0.1.4_amd64.AppImage` | 85,522,936 | `295888e85ac983714cfd80ae7b1a215cfcb8d9f66b05408ea95339d7b9b96c81` |
| `Ellinify_0.1.4_amd64.deb` | 7,622,292 | `5abc2b68fe380c55f89e59733d2f94ff755eb29747e6051033c1db7887332ade` |
| `Ellinify-0.1.4-1.x86_64.rpm` | 7,630,082 | `012580ff2508ffe887549cf3792f689c3657ef44738d5e62b2d50bb10c501fdb` |
| `SHA256SUMS.txt` | 376 | `c67aaf8a5bf0366267bc3d415cdfc7f38ecaee0cdc24a6fbdd419acbf1052704` |

Local copies of the verified artifacts are in `target/release-assets-v0.1.4/` (gitignored).

## Live site

`https://ellinify.remiservices.uk/` and `/download/` show v0.1.4 links
(`Ellinify_0.1.4_amd64.AppImage`, `Ellinify_0.1.4_amd64.deb`,
`Ellinify_0.1.4_x64-setup.exe`) and JSON-LD `softwareVersion: "0.1.4"`; all three release
downloads return HTTP 200.

## AUR package (`ellinify-bin 0.1.4-1`)

- AUR `master` commit `ffb38cf` (`Update to 0.1.4`), pushed via jump host `main`.
- `PKGBUILD`: `pkgver=0.1.4`, `pkgrel=1`; sources are the release `.deb`, tag `LICENSE`, and tag
  `icon-1024.png`; checksums match release `SHA256SUMS.txt` and tag files.
- The v0.1.4 `.deb` now bundles exact scale-1 hicolor icons 16–512px; `package()` adds the
  matching scale-2 dirs (`16x16@2` … `512x512@2`) from those files plus `icon-1024.png`. The old
  `64x64.png` extra source was dropped because the deb now includes a correct 64px icon.
- Validated in `archlinux:base` podman container: `makepkg --nodeps --noconfirm` built
  `ellinify-bin-0.1.4-1-x86_64.pkg.tar.zst` (6,710,463 B) with all source checksums passing;
  `namcap PKGBUILD` clean; package only the same benign linker/unused-lib warnings as 0.1.3;
  `makepkg --printsrcinfo` matches committed `.SRCINFO`; resulting package contains hicolor
  16–512 plus `@2` icon set.
- Remote `master` verified at `ffb38cf` via `git ls-remote`. AUR web/RPC `Version` can lag briefly
  after push (RPC showed `0.1.3-2` immediately after push).

## Still operator-only

Manual Windows 10/11 QA pass on a real PC/VM (checklist in `docs/windows-build.md`).
