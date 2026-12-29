# Credits, provenance and licenses — Shadow of Mordor (GOTY)

This is a fan-made Greek (`el-GR`) **text** localization for *Middle-earth: Shadow of Mordor —
Game of the Year Edition* (Steam app 241930), distributed by Ellinify. It is not affiliated with,
sponsored by or endorsed by Monolith Productions, Warner Bros. Interactive Entertainment,
Middle-earth Enterprises or Valve. The game and all of its assets remain the property of their
respective owners.

## What Ellinify distributes (and what it does not)

Included: Ellinify's installer/checker/restore engine (MIT), the Greek translation data rebuilt as
a string bundle, and a rebuilt Greek-capable font bundle. **No game files are included**: no
`*.arch05` archives, no stock bundle dumps, no executables, no FFDec binaries, no Korean patch
installer, no English source strings and no translation shards.

## Translation

- Greek (`el-GR`) translation of the 27,863-string table of Shadow of Mordor (GOTY era), produced
  for this project as a fan localization (2026-12-29). All 27,863 unique strings are translated
  (32,354 entries are non-empty). English voice audio is untouched; subtitles and text are Greek.
- String table source keys/ids and English reference text come from the public Korean fan patch
  `string.xlsx` data set (Team Waldo / MordorPacker), used locally only to align key hashes with
  text ids; no Korean text is shipped.
- Bundle format (BNDL v4, SKDB v9, `.bndlxml05`) documented in public format research (anduril
  formats) and re-implemented for this project.
- Translators: Greek localization produced by the Ellinify project (2026-12-29). The legacy
  install/check/restore logic and package tooling were created by the original Shadow of Mordor
  Greek fan-localization project and adapted for Ellinify under the MIT license.

## Font provenance and donor license

- `font_latin.embb` wraps a modified Scaleform GFX font (`interface\fonts\fonts_latin.gfx`).
  The base GFX is the public Korean fan patch font `font_latin.ko.embb` (Team Waldo's Korean
  localization patch, itself derived from the game's font). It contains three fonts:
  `Ubuntu Mono`, `FrizQuadrataTT`, `MS PGothic`.
- All 69 Greek letters (24 uppercase, 25 lowercase including final sigma `ς`, 11 accented/dialytika
  lowercase, 9 accented/dialytika uppercase) were added to all three fonts using glyph outlines
  from the **DejaVu fonts**:
  - `DejaVuSerif.ttf` (for `FrizQuadrataTT`) — DejaVu Serif Book
  - `DejaVuSansMono.ttf` (for `Ubuntu Mono`) — DejaVu Sans Mono Book
  - `DejaVuSans.ttf` (for `MS PGothic`, and for the 3 Hebrew letters below) — DejaVu Sans Book
- The final translation quotes one source string that keeps 3 Hebrew letters (`ד` U+05D3,
  `י` U+05D9, `ם` U+05DD). They were missing from all three reference fonts and were added from
  `DejaVuSans.ttf` to every font, so all 192 code points used by the translation have a glyph in
  each font.
- DejaVu fonts: <https://dejavu-fonts.github.io/> — Copyright (c) 2003 by Bitstream, Inc.
  DejaVu changes are in the public domain. DejaVu is distributed under the Bitstream Vera Fonts
  license, reproduced below. Only Greek glyph outlines were merged into the GFX; no DejaVu TTF
  files and no font names containing "Bitstream" or "Vera" are shipped.
- The font bundle is a whole-bundle replacement: it carries the Korean-patch CJK glyph set
  (FrizQuadrataTT 13,594 chars, MS PGothic 545 chars, Ubuntu Mono 705 chars) as well as the new
  Greek and Hebrew glyphs. The 48 basic Greek glyphs that FrizQuadrataTT already had were replaced
  with DejaVuSerif shapes for a consistent Greek style; no Latin glyph was changed. Internal font
  names are unchanged.
- Verification (glyph coverage, outlines, advances, wrappers) was done with JPEXS Free Flash
  Decompiler (FFDec) and fontTools; neither tool is shipped.

### Bitstream Vera Fonts license (DejaVu fonts)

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

## Installer method and archive research

- Overlay install method (drop two bundles in a folder, append that folder to `x64/default.archcfg`,
  keep CRLF, Steam language English) follows public GOTY fan-patch guides, notably awgs Foundry's
  Japanese localization guide for Shadow of Mordor GOTY (awgsfoundry.com/blog-entry-544.html) and
  public Thai fan-patch notes. Only the method was used; none of their files are included.
- LTAR v3 (`.arch05`) parser/writer: implemented from the public MordorFormats C# reference
  (WarpZephyr/MordorFormats, MIT) and QuickBMS scripts; verified on synthetic fixtures and
  round-trip tests.
- BNDL v4 / SKDB v9 / GFX layout: public format documentation and local inspection of the
  reference Korean patch bundles.
- The optional archive mode patches only the four payload entries
  (`globalresources_en.embb`, `globalresources_en.bndlxml05`, `font_latin.embb`,
  `font_latin.bndlxml05`) inside `*.arch05` archives and loose `Game/` files, with a full backup
  and byte-level restore.

## Tools and licenses

- Ellinify and its legacy-derived installer/restore logic, LTAR and bundle helpers: MIT License
  (see the repository `LICENSE`). Python-free at runtime: the app is Rust + TypeScript; no network
  access beyond catalog/payload downloads, no telemetry, no root required.
- Third-party format references: WarpZephyr/MordorFormats (MIT) and public QuickBMS scripts; only
  documented formats were re-implemented, no third-party binaries or game files are shipped.
