# edition-support — all editions for all mods

Date: 2026-12-30

## Change summary

- Removed edition-locked display titles/summaries from the catalog (`shadow-of-mordor-goty` is
  displayed as **Middle-earth: Shadow of Mordor**, `shadow-of-war` as **Middle-earth: Shadow of
  War**; internal game id stays `shadow-of-mordor-goty` per the binding contract).
- Both mods (`greek-el` for both games) now state in `notes_el` that they work on **all editions**,
  and their changelogs mention all-edition support. Copy in website credits, game pages,
  `THIRD_PARTY_NOTICES.md`, README and docs is edition-neutral.
- Added `Shadow of Mordor` to SoM Steam directory fallback hints; appmanifest detection already
  accepts any edition install folder.
- Added `crates/ellinify-core/tests/edition_compat.rs`:
  - standard + complete-edition layouts validate for both games;
  - Steam detection accepts fallback folder names and edition-named `installdir`s;
  - every mod style (`full`/`subtitles`) installs, checks and restores byte-identically on both
    standard and complete-edition layouts for both games.
- Added catalog/website tests asserting edition-neutral titles and all-editions notes for every
  game/mod.

## Verification run

```
bun run catalog:validate
  catalog:validate ok: 2 games, 2 mods, 2 payloads (11 payload files)
bun run catalog:build
  catalog:build ok: 2 games, 2 mods, site_url=https://ellinify.remiservices.uk
bun run payloads:verify
  payloads:verify ok: 2 payloads (11 files), zips verified
cargo test --workspace
  all suites pass (ellinify-core 38 suites incl. edition_compat 3/3; ellinify-api; ellinify-cli)
cargo fmt --all --check            pass
cargo clippy --workspace --all-targets -- -D warnings   pass
bun run typecheck                  pass
bun run test:ui                    19 files / 338 tests pass
bun run test:scripts               62 tests pass
bun run build:web                  pass
bun run site:typecheck             pass (0 errors)
bun run site:build                 pass (6 pages)
cd website && bun test             73 tests pass
cd website && bun run scripts/verify_site.ts   verify_site ok
```

Built catalog output:
- `shadow-of-mordor-goty`: title `Middle-earth: Shadow of Mordor`, summary `Ελληνική μετάφραση κειμένων για το Shadow of Mordor (Steam).`
- `shadow-of-war`: title `Middle-earth: Shadow of War`, summary `Ελληνική μετάφραση κειμένων για το Shadow of War (Steam).`
- both mods: `Λειτουργεί σε όλες τις εκδόσεις ...` note present.
