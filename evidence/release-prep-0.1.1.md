# Release prep — v0.1.1

Date: 2026-12-30

## Changes

- App version `0.1.0` → `0.1.1` in `package.json`, `website/package.json`,
  `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `crates/*/Cargo.toml`,
  `Cargo.lock`, and `src-tauri/Cargo.lock`.
- Website `LINUX_DOWNLOAD_URL` now points at `Ellinify_0.1.1_amd64.AppImage` and JSON-LD
  `softwareVersion` is `0.1.1`.
- App mock/fallback version and tests updated to `0.1.1`; Rust tests asserting the app version
  updated (`service_state`), plus the `catalog_loader` `app_min_version` boundary test
  (`0.1.1` accepted, `0.1.2` rejected).
- Docs aligned: `docs/release.md`, `docs/website-deploy.md`, `docs/architecture.md`, `README.md`,
  `STATUS.md`, `VERIFICATION.md`; release workflow note now matches manual in-game confirmation.
- Catalog mods stay `0.2.0`; built catalog `app_min_version` stays `0.1.0` (minimum supported app
  version). No catalog schema/data changes.
- Known remaining operator step: tag/push `v0.1.1` to build the Linux/Windows assets and draft
  GitHub Release; the website link and README point at the v0.1.1 AppImage asset.

## Verification

```text
PATH="$HOME/.cargo/bin:$PATH" TMPDIR=/home/remi/.cache/ellinify-test-tmp bun run check
EXIT:0

cargo test --workspace: 279 passed, 0 failed
bun run typecheck: pass
bun run test:ui: 19 files / 338 tests pass
bun run test:scripts: 62 pass / 0 fail
bun run build:web: pass
payloads:verify ok: 2 payloads (11 files), zips verified
catalog:validate ok: 2 games, 2 mods, 2 payloads (11 payload files)
site:typecheck + site:build + site:test: pass (6 pages, 80 internal links, 59 local resources, 9 assets, 2 games / 2 mods, 2 payloads; 73 website tests)
```

Environment note: default `/tmp` (16G tmpfs) was full in this container, so the gate was run with
`TMPDIR` on the main disk (`/home/remi/.cache/ellinify-test-tmp`). The first failed gate run was
`ENOSPC`; the second exposed the version-boundary test above, fixed and re-run green.
