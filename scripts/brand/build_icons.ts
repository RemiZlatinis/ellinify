import { mkdir, rename, writeFile } from "node:fs/promises";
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

export const MIN_SOURCE_SIZE = 512;

export async function validateIconSource(
  source: string,
): Promise<{ width: number; height: number }> {
  const meta = await sharp(source).metadata();
  if (meta.format !== "png" || !meta.width || !meta.height) {
    throw new Error(`Icon source ${source} must be a PNG with known dimensions`);
  }
  if (meta.width !== meta.height) {
    throw new Error(
      `Icon source ${source} must be square, got ${meta.width}x${meta.height}`,
    );
  }
  if (meta.width < MIN_SOURCE_SIZE) {
    throw new Error(
      `Icon source ${source} must be at least ${MIN_SOURCE_SIZE}x${MIN_SOURCE_SIZE}, got ${meta.width}x${meta.height}`,
    );
  }
  return { width: meta.width, height: meta.height };
}

export async function renderIconPng(source: string, size: number): Promise<Buffer> {
  return sharp(source).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
}

if (import.meta.main) {
  await validateIconSource(SOURCE);
  await mkdir(OUT_DIR, { recursive: true });
  for (const size of HICOLOR_SIZES) {
    const out = join(OUT_DIR, `${size}x${size}.png`);
    const tmp = `${out}.tmp-${process.pid}`;
    await writeFile(tmp, await renderIconPng(SOURCE, size));
    await rename(tmp, out);
    console.log(`wrote ${out}`);
  }
}
