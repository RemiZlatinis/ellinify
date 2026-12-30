# Release v0.1.5 — evidence

Date: 2026-12-30 · Base: v0.1.4 (a3084e4) + reviewed merge of PRs #2–#32.

## What shipped
30 refinement PRs (website 3, application 6, project-wide 21) + theme-color refresh,
each reviewed by an independent agent (KEEP verdicts; follow-up fixes applied in the
consolidation commit), plus the local hero copy tweak.

## Gates (run locally before tagging)
- `bun run check` — see log excerpt in STATUS.md update for this release.
- Tag `v0.1.5` triggers `.github/workflows/release.yml`: Linux deb/rpm/AppImage,
  Windows NSIS with smoke test, `SHA256SUMS.txt`, draft release → published after checksum review.
- AUR: `packaging/aur/ellinify-bin/PKGBUILD` pkgver bumped to 0.1.5 (push to AUR is an operator step).
