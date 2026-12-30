# Blurry AUR/app icon fix (hicolor HiDPI layout)

Date: 2026-12-30 · app `0.1.3` · AUR `ellinify-bin 0.1.3-2` (AUR commit `3588eda`)

## Symptom

After replacing the AppImage with the AUR package, the Ellinify icon in the GNOME app tile
(about 192 physical pixels on a 2× display) looked blurry/upscaled.

## Root cause

Tauri 2.13's Linux bundler (`tauri-bundler/src/bundle/linux/freedesktop/mod.rs`,
`list_icon_files`) reads each PNG's **pixel** width/height and uses that as the hicolor directory
size; for filenames ending in `@2x` it appends `@2` to the directory name. So
`src-tauri/icons/128x128@2x.png` (256×256 pixels) was packed as
`usr/share/icons/hicolor/256x256@2/apps/ellinify-app.png`, which by icon-theme spec claims
256 logical @2× = 512×512 pixels (it contained only 256×256). The `.deb` also lacked
`128x128@2`, `256x256`, `64x64`, `192x192` and other exact sizes; it only shipped
32×32, 128×128, 256x256@2 (wrongly sized) and 512×512.

GNOME Shell's St icon lookup (`st-icon-theme.c`: `theme_dir_size_difference` /
`compare_dir_matches`) compares requested size × scale with `dir.size × dir.scale`. For the app
grid's 96px @2× request (192 physical px) the package only had:

| dir | physical pixels | diff vs 192 |
|---|---|---|
| 128x128 (scale 1) | 128 | 64 |
| 512x512 (scale 1) | 512 | 320 |
| 256x256@2 (scale 2, wrong content) | 256 (claims 512) | 320 |

It picked the 128×128 PNG and upscaled it 1.5× to 192px → blurry. The screenshot's gradient/edge
energy matched a 128px-upscale / blurred source, not the sharp 512/1024 source.

## Fix

1. **Upstream future bundles** (`src-tauri/tauri.conf.json`, `src-tauri/icons/`, new
   `scripts/brand/build_icons.ts`):
   - Generated exact scale-1 PNGs from `assets/brand/icon-1024.png`:
     16, 24, 32, 48, 64, 96, 128, 192, 256 (plus existing `icon.png` 512).
   - `bundle.icon` now lists these PNGs + `icon.icns`/`icon.ico`, and **excludes**
     `128x128@2x.png` (so Tauri cannot create the broken `256x256@2` dir); files
     `192x192`/`256x256`/`512x512` are exact physical matches for GNOME/KDE 1× and 2× lookups.
   - Test [`scripts/brand/icons.test.ts`](../scripts/brand/icons.test.ts) verifies PNG dimensions,
     config entries and absence of `@2x.png` in `bundle.icon`.
2. **Current AUR package `ellinify-bin 0.1.3-2`** (`packaging/aur/ellinify-bin/PKGBUILD`,
   AUR commit `3588eda`):
   - Keeps using the published v0.1.3 `.deb` (deb checksum unchanged) plus tag files
     `src-tauri/icons/64x64.png` and `assets/brand/icon-1024.png` as extra verified sources.
   - `package()` installs a spec-correct hicolor tree:
     - scale 1: 32×32, 64×64, 128×128, 256×256, 512×512
     - scale 2: 16×16@2 (32px), 32×32@2 (64px), 64×64@2 (128px), 128×128@2 (256px),
       256×256@2 (512px, replacing the wrong 256px file), 512×512@2 (1024px).
   - `scripts/release/aur.test.ts` checks the PKGBUILD icon paths and 4 checksums vs `.SRCINFO`.

## Verification

- Arch container (`archlinux:base`) build:
  `makepkg --nodeps --noconfirm` → `ellinify-bin 0.1.3-2` built;
  `namcap PKGBUILD` clean; `namcap` package only the same benign linker/gstreamer warnings.
- Package icon dimensions verified with `file`:
  `16x16@2`=32, `32x32`=32, `32x32@2`=64, `64x64`=64, `64x64@2`=128, `128x128`=128,
  `128x128@2`=256, `256x256`=256, `256x256@2`=512, `512x512`=512, `512x512@2`=1024.
- `pacman -U` installed the package; icon/desktop cache hook ran; `gtk-update-icon-cache
  --validate /usr/share/icons/hicolor` passed.
- St lookup reasoning after fix: 96px @2× (192px) now hits `128x128@2` (scale 2 wins the tie with
  the 128 scale-1 dir) using the 256px file (downscale, crisp); 48px @2× hits `64x64@2` (128px);
  24px @2× hits `32x32@2` (64px); 128px @2× hits `128x128@2` exact; 256px @2× hits `256x256@2`
  exact.
- `bun test scripts/release/aur.test.ts scripts/brand/icons.test.ts` → 7 pass, 0 fail,
  90 `expect()` calls.
- AUR remote `master` at `3588eda` (verified via `git ls-remote` and cgit PKGBUILD showing
  `pkgrel=2` + new icon install lines); AUR web/RPC version index can lag briefly after push.

## User action

Update the package (`yay -S ellinify-bin` or `paru -S ellinify-bin`, now `0.1.3-2`) and restart
GNOME Shell / log out and back in so the compositor drops its cached 128px icon texture.
