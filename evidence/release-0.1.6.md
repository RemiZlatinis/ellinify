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

## Release flow
- Tag `v0.1.6` triggers `.github/workflows/release.yml`: Linux deb/rpm/AppImage,
  Windows NSIS with smoke test, `SHA256SUMS.txt`, draft release → published after checksum review.
- AUR: `ellinify-bin 0.1.6-1` updated after publishing (see `docs/release.md`).
