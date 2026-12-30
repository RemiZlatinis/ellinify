import { join, resolve } from "node:path";
import sharp from "sharp";

const ROOT = resolve(import.meta.dir, "..", "..");
const SOURCE = join(ROOT, "assets", "brand", "icon-1024.png");
const OUT_DIR = join(ROOT, "src-tauri", "icons");

/**
 * Fixed-size PNG icons packaged into hicolor by Tauri's Linux bundler.
 * Tauri 2.13 treats `@2x` filenames as high-density and writes them under a
 * directory named with their pixel dimensions + `@2` (for example 256px
 * `128x128@2x.png` -> `256x256@2`, which claims 512px), so we ship exact
 * scale-1 sizes instead (including 192px, which GNOME's 96px @2x lookup needs).
 * `icon.png` (512px) remains the default window icon / 512x512 hicolor icon.
 */
export const HICOLOR_SIZES = [16, 24, 32, 48, 64, 96, 128, 192, 256] as const;

if (import.meta.main) {
  for (const size of HICOLOR_SIZES) {
    const out = join(OUT_DIR, `${size}x${size}.png`);
    await sharp(SOURCE).resize(size, size, { kernel: "lanczos3" }).png().toFile(out);
    console.log(`wrote ${out}`);
  }
}
