# Ellinify

**«Ελληνικές μεταφράσεις για παιχνίδια PC»**

Open-source desktop app (Windows + Linux) that makes it **safe** and **easy** to install Greek text localizations for supported PC games.

## What it is

- **Audience:** Greek players.
- **Catalog:** curated by the author only; no third-party uploads.
- **Content:** localization mods only (text; no audio/dubbing).
- **Day-0 games:** Middle-earth: Shadow of Mordor GOTY (Steam 241930), Middle-earth: Shadow of War (Steam 356190).
- **Platforms:** Windows + Linux. Steam only on day 0 (GOG later). Auto-detect when possible; manual game folder picker always available.
- **UX:** pick game/platform → pick localization → install. Safe (backup/restore/verify) and easy.
- **Game requests:** later via a website, not in the app.

## Non-goals

- General mod manager or non-localization mods
- Community submissions
- Public CLI (internal test harness only)
- Game audio / dubbing

## Stack

- **App shell:** Tauri v2 (Windows NSIS; Linux deb/rpm/AppImage)
- **Core engine:** Rust (game detection, manifests, copy/patch, backup/restore, hashing) + internal CLI for tests
- **UI:** TypeScript
- **Catalog:** JSON manifests per game/mod (version, sha256); fetched from the repo / GitHub Releases

## v1 scope

1. Engine: port install/restore/check rules from the SoM/SoW installer (`tools/install.py`) with fake-game E2E tests.
2. Game detection: Steam (registry + `libraryfolders.vdf` on Windows; standard + Flatpak paths on Linux) + manual folder picker; validate game folder before touching anything.
3. GUI: detected games → available localizations → install/remove/restore with status/log.
4. CI: Linux + Windows builds and tests; release artifacts.
5. Packaged payloads for the Greek SoM and SoW localizations.

## Notes / risks

- Windows default Steam folder (`Program Files (x86)`) needs elevation: try normal write, re-launch elevated only if it fails.
- Unsigned exe may trigger SmartScreen; code-sign later.
- Game updates / Steam "Verify integrity" revert overlay edits; app should detect and offer re-install.
- Relationship: the existing SoM/SoW Greek mods (installer + payloads) are the first catalog entries.
