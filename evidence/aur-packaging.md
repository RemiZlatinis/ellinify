# AUR packaging evidence (`ellinify-bin`)

Date: 2026-12-30 · app version `0.1.3` · package `ellinify-bin 0.1.3-1`

## Sources

- Release `.deb`:
  `https://github.com/RemiZlatinis/ellinify/releases/download/v0.1.3/Ellinify_0.1.3_amd64.deb`
  - sha256 `5c9abcedeaf041d025a44cffbf020f829b5042540bb773e6aa1196be5ee496ce` — matches the
    published `SHA256SUMS.txt` for `v0.1.3`.
- Upstream `LICENSE` at tag `v0.1.3`: sha256
  `943a22d07dd6d2f92e2af730c3944ecaba938853fb3a983afd43437a83ed6398` — matches repo root
  `LICENSE`.
- Canonical package files: `packaging/aur/ellinify-bin/` (`PKGBUILD`, `.SRCINFO`, `LICENSE`
  (0BSD), `REUSE.toml`, `LICENSES/0BSD.txt`).

## Arch container checks

Environment: rootless `podman`, `docker.io/library/archlinux:base`, non-root `builder` user.
Container packages: `base-devel`, `namcap`, `git`, `devtools`, `reuse`, runtime deps
(`cairo dbus gdk-pixbuf2 glib2 gtk3 hicolor-icon-theme libsoup3 webkit2gtk-4.1`), `libarchive`,
`xorg-server-xvfb`.

- `makepkg --nodeps --noconfirm`: built `ellinify-bin 0.1.3-1`
  (`ellinify-bin-0.1.3-1-x86_64.pkg.tar.zst`, 6,179,974 B; makepkg also produced the default
  debug split package).
- `namcap PKGBUILD`: no output (clean).
- `namcap ellinify-bin-0.1.3-1-x86_64.pkg.tar.zst`: only benign warnings — unused dynamic
  linker `ld-linux-x86-64.so.2`, unused `libpthread.so.0`/`libdl.so.2` in the gstreamer plugin,
  and `Dependency gstreamer detected and implicitly satisfied`. No missing dependencies.
- `pacman -U ellinify-bin-0.1.3-1-x86_64.pkg.tar.zst`: installed; icon/desktop cache hooks ran.
- `desktop-file-validate /usr/share/applications/Ellinify.desktop`: exit 0.
- `ldd /usr/bin/ellinify-app` and `ldd /usr/lib/Ellinify/gstreamer-1.0/libgsttauriasset.so`:
  no `not found`.
- Xvfb smoke:
  `su builder -c "HOME=/tmp/ellinify-home timeout 8 xvfb-run -a ellinify-app"` → exit 124
  (still running when the 8s timeout fired); only Mesa DRI3 warnings; created
  `~/.config/ellinify` and `~/.cache/ellinify`.
- `pkgctl license setup`: generated `REUSE.toml` + `LICENSES/0BSD.txt` symlink.
  `pkgctl license check`: `✓ ellinify-bin: repository is REUSE compliant`.
- `makepkg --printsrcinfo > .SRCINFO`: generated output matches the committed `.SRCINFO`.

## Local repo checks

- `bun test scripts/release/aur.test.ts`: 5 pass, 0 fail, 29 `expect()` calls.
- `bun run test:scripts`: 74 pass, 0 fail, 740 `expect()` calls across 9 files.

## AUR publish

- Pushed `master` to `ssh://aur@aur.archlinux.org/ellinify-bin.git` on 2026-12-30: initial AUR
  commit `d627801` (`Initial upload: ellinify-bin 0.1.3-1`), containing `PKGBUILD`, `.SRCINFO`,
  `LICENSE`, `REUSE.toml`, `LICENSES/0BSD.txt`.
- Direct outbound SSH port 22 is blocked from this container; the push used the configured SSH
  jump host `main` (`GIT_SSH_COMMAND='ssh -J main'`). AUR auth check: `Welcome to AUR, Remi!`.
- Verified live: `https://aur.archlinux.org/packages/ellinify-bin` shows
  `Package Details: ellinify-bin 0.1.3-1`; AUR RPC
  `https://aur.archlinux.org/rpc/v5/info?arg[]=ellinify-bin` returns `resultcount: 1`
  (`ellinify-bin`); `https://aur.archlinux.org/cgit/aur.git/plain/PKGBUILD?h=ellinify-bin`
  returns the uploaded `PKGBUILD`.

## 0.1.3-2 icon fix

- Pushed AUR commit `3588eda` (`ellinify-bin 0.1.3-2: fix hicolor icon layout`), same `pkgver`
  `0.1.3`, `pkgrel=2`; AUR remote `master` verified at `3588eda`.
- Added sources `ellinify-64.png` and `ellinify-1024.png` from tag `v0.1.3`; `package()` installs
  a spec-correct hicolor icon set (`32`/`64`/`128`/`256`/`512` scale-1 and
  `16@2`/`32@2`/`64@2`/`128@2`/`256@2`/`512@2` with double-resolution pixels).
- Rebuilt in the Arch container: `ellinify-bin 0.1.3-2` built; `namcap PKGBUILD` clean;
  `namcap` package same benign warnings only; icon dimensions verified; `pacman -U` installed and
  `gtk-update-icon-cache --validate /usr/share/icons/hicolor` passed.
- Root cause + verification details: [`icon-fix.md`](icon-fix.md).

## 0.1.4-1 package

- Pushed AUR commit `ffb38cf` (`Update to 0.1.4`) on 2026-12-30; AUR remote `master` verified at
  `ffb38cf`.
- `pkgver=0.1.4`, `pkgrel=1`; sources: release `.deb` (sha256
  `5abc2b68fe380c55f89e59733d2f94ff755eb29747e6051033c1db7887332ade`), tag `LICENSE`
  (`943a22d0…`), tag `icon-1024.png` (`4b08a9b2…`). Dropped the 0.1.3-only `64x64.png` source
  because the v0.1.4 `.deb` now bundles exact scale-1 hicolor icons 16–512px.
- `package()` copies `/usr` and adds scale-2 dirs `16x16@2`…`256x256@2` from the deb's matching
  scale-1 files plus `512x512@2` from `icon-1024.png`.
- Arch container (`archlinux:base`, `makepkg --nodeps --noconfirm`): built
  `ellinify-bin-0.1.4-1-x86_64.pkg.tar.zst` (6,710,463 B) with all source checksums passing;
  `namcap PKGBUILD` clean; package warnings same benign linker/unused-lib set as 0.1.3;
  `makepkg --printsrcinfo` matches committed `.SRCINFO`; package file list verified to contain
  hicolor 16–512 + `@2` icon set.
- Full release record: [`release-0.1.4.md`](release-0.1.4.md). AUR web/RPC version may lag
  pushes; git `refs/heads/master` is authoritative.

## Not verified

- Interactive GUI use and installing a game on Arch were not exercised; only launch under Xvfb
  and package checks above (0.1.4 package build checked with makepkg/namcap; Xvfb smoke was run
  for 0.1.3-1/0.1.3-2).
