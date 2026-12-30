# Release v0.1.5 — evidence

Date: 2026-12-30 · Base: v0.1.4 (a3084e4) + reviewed merge of PRs #2–#32.

## What shipped
30 refinement PRs (website 3, application 6, project-wide 21) + theme-color refresh,
each reviewed by an independent agent (KEEP verdicts; follow-up fixes applied in the
consolidation commit), plus the local hero copy tweak.

## Gates (run locally before tagging)
- `bun run check` — PASS (Rust 351 tests, UI 396, scripts 238, site 115 + verify_site ok).
- Tag `v0.1.5` triggers `.github/workflows/release.yml`: Linux deb/rpm/AppImage,
  Windows NSIS with smoke test, `SHA256SUMS.txt`, draft release → published after checksum review.
- AUR: `ellinify-bin 0.1.5-1` pushed to `ssh://aur@aur.archlinux.org/ellinify-bin.git`
  (AUR commit `663b6bf`, via jump host `main`); `.deb` sha256 taken from the verified
  `SHA256SUMS.txt` (`0a372d4d…`); LICENSE/icon hashes unchanged. AGENTS.md now requires the
  AUR update for every release.
