// Builds a labeled contact sheet from candidate PNGs and renders sharp previews.
// Usage: bun assets/brand/banana3/scripts/review.ts
import sharp from "sharp";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const CAND = join(ROOT, "candidates");
const files = readdirSync(CAND).filter((f) => /\.(png|jpg)$/.test(f) && !f.startsWith("_")).sort();
const cols = 4;
const cell = 420;
const labelH = 44;
const rows = Math.ceil(files.length / cols);
const comps: sharp.OverlayOptions[] = [];
for (let i = 0; i < files.length; i++) {
  const x = (i % cols) * cell;
  const y = Math.floor(i / cols) * (cell + labelH);
  const img = await sharp(join(CAND, files[i]))
    .resize(cell - 24, cell - 24, { fit: "cover" })
    .png()
    .toBuffer();
  comps.push({ input: img, left: x + 12, top: y + 12 });
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${labelH}"><rect width="100%" height="100%" fill="#0B1418"/><text x="14" y="28" font-family="DejaVu Sans" font-size="16" fill="#F2EDE2">${files[i].replace(/\.(png|jpg)$/, "")}</text></svg>`
  );
  comps.push({ input: label, left: x, top: y + cell });
}
await sharp({
  create: {
    width: cols * cell,
    height: rows * (cell + labelH),
    channels: 4,
    background: "#0B1418",
  },
})
  .composite(comps)
  .png()
  .toFile(join(ROOT, "candidates", "_contact-sheet.png"));
console.log("wrote candidates/_contact-sheet.png");
