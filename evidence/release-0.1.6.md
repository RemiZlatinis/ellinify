# Release v0.1.6 — evidence

Date: 2026-12-30 · Base: v0.1.5 (`fb999db` docs commit) + library grid/UX update-check changes.

## What ships
- Library games as a 2-column card grid with bundled Steam banner artwork
  (`assets/games/`, fair-use identification art with `assets/games/NOTICE.md`).
- Translation updates are checked at startup: the catalog refreshes in the background when
  the cached catalog is shown («Έλεγχος ενημερώσεων…» indicator), the header «Έλεγχος ξανά»
  now refreshes catalog + detection, and `update_available` shows as an amber pill plus a
  «Νέα έκδοση» badge on the banner (plus the existing update-all banner and nav counter).
- Game page shows the same banner as a hero image.

## Gates (run locally before tagging)
- `bun run check` — PASS (payloads fetch verified; cargo fmt/clippy clean; Rust 351 tests;
  typecheck; UI 398; scripts 238 incl. AUR sync; web build; catalog validate/build;
  payloads verify; site typecheck/build; site tests 115 + `verify_site` ok).
- Visual check in browser (mock data, 1280px + 480px): grid/banners, update-available card
  (amber pill + «Νέα έκδοση» badge + nav counter + update-all banner), game-page hero.

## Release flow (executed 2026-12-30)
- Commit `772f0c7`, tag `v0.1.6` pushed. CI run 52813345769 success; release run 52813350183
  success (Linux deb/rpm/AppImage + Windows NSIS smoke, `SHA256SUMS.txt`, draft release).
- All 4 downloaded assets verified with `sha256sum -c SHA256SUMS.txt` (all OK) before publishing:
  deb `1b6f8a20…`, AppImage `25b8adc8…`, rpm `8ca4acdc…`, exe `fac6e4e2…`.
- Published: <https://github.com/RemiZlatinis/ellinify/releases/tag/v0.1.6>
- AUR: `ellinify-bin 0.1.6-1` pushed to `ssh://aur@aur.archlinux.org/ellinify-bin.git`
  (AUR commit `0d19e99`, via jump host `main`); deb sha256 taken from the verified
  `SHA256SUMS.txt`. AUR HEAD verified via `git ls-remote` (RPC cache lagged behind).
