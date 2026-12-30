# Third-party notices

Ellinify is MIT-licensed open-source software that includes or depends on third-party fonts,
crates, and JavaScript packages, and distributes fan-made Greek localizations with their own
provenance and disclaimers. The v0.2.0 translation payloads (full and subtitles styles) live in the
independent mod repositories
[`RemiZlatinis/shadow-of-mordor-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack)
and [`RemiZlatinis/shadow-of-war-greek-language-pack`](https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack)
and are fetched from their GitHub Releases (`catalog/payloads/*.zip` is not committed here). This
file summarizes those notices; the full per-game credits live in
[`catalog/credits/shadow-of-mordor-goty.md`](catalog/credits/shadow-of-mordor-goty.md) and
[`catalog/credits/shadow-of-war.md`](catalog/credits/shadow-of-war.md).

## Ellinify

Copyright (c) 2026 Ellinify contributors. Licensed under the MIT License; see [`LICENSE`](LICENSE).
The install/check/restore logic (including v0.2.0 style support), LTAR v3 archive implementation,
and tooling are adapted under the MIT license from the original Shadow of Mordor / Shadow of War
Greek fan-localization projects (now maintained in the two independent mod repositories above).

## Game intellectual property disclaimer

Ellinify is an unofficial fan project. It is **not affiliated with, sponsored by, or endorsed by**
Monolith Productions, Warner Bros. Interactive Entertainment / Warner Bros. Games, Middle-earth
Enterprises, or Valve Corporation. *Middle-earth: Shadow of Mordor* and *Middle-earth: Shadow of
War* and all of their assets remain the property of their respective owners; Steam is a trademark
of Valve Corporation. No game files, executables, archives, or game art are included in Ellinify
or its payloads. Users must own a legitimate copy of each game.

## Localizations and font provenance

### Shadow of Mordor (`shadow-of-mordor-goty`)

- Greek text translation of the 27,863-string table for all editions of Shadow of Mordor, produced for the Ellinify project
  (2026-12-29; v0.2.0 added `full` and `subtitles` styles and translation quality fixes). English
  voice audio is untouched; no game files are shipped.
- String keys/ids and English reference text were aligned using the public Korean fan patch
  `string.xlsx` data set (Team Waldo / MordorPacker). No Korean text is shipped; used locally for
  key alignment only.
- `font_latin.embb` wraps a modified Scaleform GFX font based on the public Korean fan patch font
  `font_latin.ko.embb` (Team Waldo's Korean localization patch; fonts Ubuntu Mono, FrizQuadrataTT,
  MS PGothic). 69 Greek letters and 3 Hebrew letters were added using glyph outlines from the
  **DejaVu fonts** (DejaVu Serif for FrizQuadrataTT, DejaVu Sans Mono for Ubuntu Mono, DejaVu Sans
  for MS PGothic and Hebrew). No DejaVu TTF files are shipped and no font internal name contains
  "Bitstream" or "Vera". The bundle also carries the Korean-patch CJK glyph set.
- Method and format references only (no files shipped): public fan-patch guides (awgs
  Foundry Japanese guide, public Thai fan-patch notes), MordorFormats (WarpZephyr, MIT), QuickBMS
  scripts, public BNDL v4 / SKDB v9 / GFX documentation. Verification used FFDec and fontTools
  locally; neither is shipped.
- Full details: [`catalog/credits/shadow-of-mordor-goty.md`](catalog/credits/shadow-of-mordor-goty.md).

### Shadow of War (`shadow-of-war`)

- Greek text translation of 68,547 keys (59,968 unique non-empty source texts) produced for the
  Ellinify project (2026-12-29; v0.2.0 added `full` and `subtitles` styles and translation quality
  fixes). English voice audio, textures, videos, and gameplay files are untouched; no game files
  are shipped.
- English source reference: public fixture of the official English string table from
  `Shadow-of-War-Modding-Community/ImHex-Patterns` (credits: xNightswitch, survivalizeed et al.);
  the table and extracted JSONL are **not** redistributed.
- `font_latin.embb`, `font_latin.bndl`, and `fonts_latin.gfx` are built on the public Vietnamese
  fan patch `font_latin.embb` from `hieutran018/MiddleEarthShadowofWar_VIETHOA` (5 fonts:
  AstoriaRoman, MS PMincho, Anonymous Pro, MS Gothic, Arial Unicode MS). Greek, Hebrew, and
  punctuation glyphs were added from the **DejaVu fonts** (DejaVu Serif / DejaVu Sans); existing
  Latin glyphs were left untouched. No DejaVu TTF files are shipped.
- Research/reference only (no files shipped): Thai 2025 `ShadowOfWar_TH.zip` (NoØnetranslator),
  Persian Poormaz patch, awgs Foundry SoW guide, sow-ce engine/UI documentation,
  `Alistair-Afton/sow-knowledge`, `LordMonstey/sow-workbench`, `rehan-remade/universal-modder`,
  `Shadow-of-War-Modding-Community/ImHex-Patterns`.
- Full details: [`catalog/credits/shadow-of-war.md`](catalog/credits/shadow-of-war.md).

### DejaVu fonts / Bitstream Vera Fonts License

DejaVu fonts: <https://dejavu-fonts.github.io/> — Copyright (c) 2003 by Bitstream, Inc. DejaVu
changes are in the public domain. Only glyph outlines from DejaVu were merged into the rebuilt
GFX fonts shipped in payloads; no DejaVu TTF files are distributed.

```
Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved.
Bitstream Vera is a trademark of Bitstream, Inc.
DejaVu changes are in public domain.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated
documentation files (the "Font Software"), to reproduce and distribute the
Font Software, including without limitation the rights to use, copy, merge,
publish, distribute, and/or sell copies of the Font Software, and to permit
persons to whom the Font Software is furnished to do so, subject to the
following conditions:

The above copyright and trademark notices and this permission notice shall
be included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular
the designs of glyphs or characters in the Fonts may be modified and
additional glyphs or characters may be added to the Fonts, only if the fonts
are renamed to names not containing either the words "Bitstream" or the word
"Vera".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Bitstream
Vera" names.

The Font Software may be sold as part of a larger software package but no
copy of one or more of the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME
FOUNDATION BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING
ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE
FONT SOFTWARE.

Except as contained in this notice, the names of Gnome, the Gnome
Foundation, and Bitstream Inc., shall not be used in advertising or
otherwise to promote the sale, use or other dealings in this Font Software
without prior written authorization from the Gnome Foundation or Bitstream
Inc., respectively. For further information, contact: fonts at gnome dot
org.
```

### Commissioner Variable font — SIL Open Font License 1.1

Commissioner is bundled in the app and website via `@fontsource-variable/commissioner` (Latin +
Greek subset WOFF2 files) as the interface/body typeface. Package metadata declares `OFL-1.1`.

```
Copyright 2019 The Commissioner Project Authors (https://github.com/kosbarts/Commissioner)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://openfontlicense.org
```

### GFS Didot font — SIL Open Font License 1.1

GFS Didot is bundled in the app and website via `@fontsource/gfs-didot` (Greek + Latin subset
WOFF2 files) as the display typeface (brand wordmark, page titles, game titles). Package metadata
declares `OFL-1.1`. Reserved Font Name: GFS Didot.

```
Copyright (c) 17/12/07, GREEK FONT SOCIETY (http://www.greekfontsociety.org, gfs@greekfontsociety.org),
with Reserved Font Name GFS Didot.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Rust crates

Direct dependencies of the workspace crates and Tauri shell, with versions and licenses as
recorded in `Cargo.lock` / `src-tauri/Cargo.lock` and crates.io metadata (checked 2026-12-30).
Ellinify's own crates (`ellinify-core`, `ellinify-api`, `ellinify-cli`, `ellinify-app`) are MIT.
Each transitive crate remains under its own license as listed in its package metadata and the
committed lockfiles.

| Crate | Version | Used by | License |
|---|---|---|---|
| `serde` | 1.0.230 | core, api, tauri | MIT OR Apache-2.0 |
| `serde_json` | 1.0.157 | core, api, cli, tauri | MIT OR Apache-2.0 |
| `thiserror` | 2.0.27 | core, api | MIT OR Apache-2.0 |
| `sha2` | 0.10.9 | core | MIT OR Apache-2.0 |
| `hex` | 0.4.3 | core | MIT OR Apache-2.0 |
| `semver` | 1.0.28 | core | MIT OR Apache-2.0 |
| `zip` | 9.10.1 | core | MIT |
| `flate2` | 1.2.0 | core | MIT OR Apache-2.0 |
| `reqwest` | 0.12.28 | core, api | MIT OR Apache-2.0 |
| `url` | 2.5.9 | core | MIT OR Apache-2.0 |
| `directories` | 6.0.0 | core | MIT OR Apache-2.0 |
| `chrono` | 0.4.46 | core | MIT OR Apache-2.0 |
| `walkdir` | 2.5.1 | core | Unlicense/MIT |
| `tempfile` | 3.27.0 | core | MIT OR Apache-2.0 |
| `tracing` | 0.1.45 | core | MIT |
| `fs2` | 0.4.3 | core | MIT/Apache-2.0 |
| `clap` | 4.6.10 | cli | MIT OR Apache-2.0 |
| `anyhow` | 1.0.105 | cli | MIT OR Apache-2.0 |
| `tiny_http` | 0.12.2 | core (dev) | MIT OR Apache-2.0 |
| `winreg` | 0.55.0 | core (Windows only) | MIT |
| `tauri` | 2.13.1 | tauri | Apache-2.0 OR MIT |
| `tauri-build` | 2.8.1 | tauri (build) | Apache-2.0 OR MIT |
| `tauri-plugin-dialog` | 2.9.0 | tauri | Apache-2.0 OR MIT |
| `tauri-plugin-opener` | 2.7.3 | tauri | Apache-2.0 OR MIT |
| `tauri-plugin-log` | 2.10.2 | tauri | Apache-2.0 OR MIT |

## JavaScript / TypeScript packages

Direct dependencies from root and `website/package.json`, with licenses from installed package
metadata (`node_modules/**/package.json`, checked 2026-12-30). Transitive packages remain under
their own licenses in `bun.lock`; build/test-only packages are listed for completeness and are not
shipped in the desktop app bundle.

| Package | Version | Scope | License |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | app | MIT |
| `lucide-react` | 1.96.0 | app | ISC |
| `clsx` | 2.1.1 | app | MIT |
| `@tauri-apps/api` | 2.13.0 | app | Apache-2.0 OR MIT |
| `@tauri-apps/plugin-dialog` | 2.9.0 | app | MIT OR Apache-2.0 |
| `@tauri-apps/plugin-opener` | 2.7.3 | app | MIT OR Apache-2.0 |
| `@fontsource-variable/commissioner` | 6.0.1 | app, website | OFL-1.1 (Commissioner font) |
| `@fontsource/gfs-didot` | 6.0.1 | app, website | OFL-1.1 (GFS Didot font) |
| `vite` | 8.4.6 | dev | MIT |
| `typescript` | 6.0.3 | dev | Apache-2.0 |
| `vitest` | 5.1.2 | dev | MIT |
| `jsdom` | 31.3.0 | dev | MIT |
| `@vitejs/plugin-react` | 6.4.0 | dev | MIT |
| `@testing-library/react` | 16.3.3 | dev | MIT |
| `@testing-library/user-event` | 14.6.15 | dev | MIT |
| `@testing-library/jest-dom` | 8.0.0 | dev | MIT |
| `@types/bun` | 1.5.0 | dev | MIT |
| `@types/react` | 19.3.4 | dev | MIT |
| `@types/react-dom` | 19.3.0 | dev | MIT |
| `@tauri-apps/cli` | 2.13.1 | dev | Apache-2.0 OR MIT |
| `sharp` | 0.35.6 | dev | Apache-2.0 |
| `fflate` | 0.8.4 | dev | MIT |
| `ajv` | 8.21.0 | dev | MIT |
| `ajv-formats` | 3.0.1 | dev | MIT |
| `yaml` | 2.9.1 | dev | ISC |
| `astro` | 7.5.4 | website | MIT |
| `@astrojs/check` | 0.9.12 | website dev | MIT |
| `linkedom` | 0.18.15 | website dev | ISC |

## Tools and references

- Format/research references only, not shipped: WarpZephyr/MordorFormats (MIT), QuickBMS scripts,
  FFDec (JPEXS Free Flash Decompiler), fontTools, awgs Foundry guides, sow-ce docs,
  `Shadow-of-War-Modding-Community/ImHex-Patterns`, public Thai/Persian/Vietnamese fan-patch notes.
  See the per-game credit files for exact provenance.
- Brand assets (logo, mark, icon, OG image) were created for Ellinify; no game logos or art are
  used.
