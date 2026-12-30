// Renders the final Ellinify Banana 3 brand assets from their SVG masters.
// Requirements: run from repo root with root devDeps installed (sharp), and
// GFS Didot + Commissioner (both OFL) available to fontconfig for wordmark/preview:
//   ~/.local/share/fonts/GFSDidot-Regular.ttf
//   ~/.local/share/fonts/Commissioner.ttf  (variable)
// Usage: bun assets/brand/banana3/scripts/build-final.ts
import sharp from "sharp";
import { readFileSync, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const FINAL = join(ROOT, "final");
const svg = (name: string) => readFileSync(join(FINAL, name));

// 1. Mark: transparent master + 1024 PNG on #0B1418.
await sharp(svg("mark.svg")).resize(1024, 1024).png().toFile(join(FINAL, "mark-transparent-1024.png"));
const darkBg = await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: { r: 11, g: 20, b: 24, alpha: 1 } },
})
  .png()
  .toBuffer();
await sharp(darkBg)
  .composite([{ input: join(FINAL, "mark-transparent-1024.png") }])
  .png()
  .toFile(join(FINAL, "mark-1024.png"));

// 2. App icon: rounded tile, 1024 PNG (transparent corners).
await sharp(svg("app-icon.svg")).resize(1024, 1024).png().toFile(join(FINAL, "app-icon-1024.png"));

// 3. Small-size review strip: mark at 16/24/32/48/64/128 px, app icon at 16/32/64/128 px.
const comps: sharp.OverlayOptions[] = [];
let x = 32;
for (const s of [16, 24, 32, 48, 64, 128]) {
  const buf = await sharp(join(FINAL, "mark-1024.png")).resize(s, s, { kernel: "lanczos3" }).png().toBuffer();
  comps.push({ input: buf, left: x, top: 80 });
  x += s + 28;
}
x += 30;
for (const s of [16, 32, 64, 128]) {
  const buf = await sharp(join(FINAL, "app-icon-1024.png")).resize(s, s, { kernel: "lanczos3" }).png().toBuffer();
  comps.push({ input: buf, left: x, top: 80 });
  x += s + 24;
}
await sharp({ create: { width: x + 10, height: 240, channels: 4, background: "#0B1418" } })
  .composite(comps)
  .png()
  .toFile(join(FINAL, "sizes-preview.png"));

// 4. Wordmark: GFS Didot, ivory, transparent background, trimmed with 24 px padding.
const wordSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="520" viewBox="0 0 1400 520"><text x="700" y="360" text-anchor="middle" font-family="GFS Didot" font-size="250" letter-spacing="2" fill="#F2EDE2">Ellinify</text></svg>`;
const rawWord = await sharp(Buffer.from(wordSvg)).png().toBuffer();
const trimmed = await sharp(rawWord).trim({ threshold: 10 }).png().toBuffer();
const meta = await sharp(trimmed).metadata();
await sharp({
  create: {
    width: (meta.width ?? 0) + 48,
    height: (meta.height ?? 0) + 48,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite([{ input: trimmed, left: 24, top: 24 }])
  .png()
  .toFile(join(FINAL, "wordmark.png"));

// 5. Dark lockup preview (1600x900).
await sharp(svg("lockup-dark.svg"), { density: 96 }).resize(1600, 900).png().toFile(join(FINAL, "preview-dark.png"));

// 6. Copy the raw Banana 3 wordmark render (candidate-09 equivalent, wordmark test) if present.
const rawWordmark = join(ROOT, "raw", "wordmark-nano.png");
if (existsSync(rawWordmark)) copyFileSync(rawWordmark, join(FINAL, "wordmark-nano.png"));

console.log("Built final assets in", FINAL);
