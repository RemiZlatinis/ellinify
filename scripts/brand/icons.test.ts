import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const ICONS_DIR = join(ROOT, "src-tauri", "icons");
const config = JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8")) as {
  bundle?: { icon?: string[] };
};
const iconPaths = config.bundle?.icon ?? [];

function pngSize(path: string): { width: number; height: number } {
  const data = readFileSync(path);
  expect(data.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(data.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

describe("Tauri Linux icon set", () => {
  test("bundle config ships exact scale-1 sizes and no @2x PNGs", () => {
    expect(iconPaths).toContain("icons/icon.png");
    expect(iconPaths).toContain("icons/icon.ico");
    expect(iconPaths).toContain("icons/icon.icns");
    for (const file of ["icon.png", "icon.ico", "icon.icns"]) {
      expect(existsSync(join(ICONS_DIR, file)), file).toBe(true);
    }
    for (const size of [16, 24, 32, 48, 64, 96, 128, 192, 256]) {
      expect(iconPaths).toContain(`icons/${size}x${size}.png`);
      expect(pngSize(join(ICONS_DIR, `${size}x${size}.png`))).toEqual({
        width: size,
        height: size,
      });
    }
    expect(pngSize(join(ICONS_DIR, "icon.png"))).toEqual({ width: 512, height: 512 });
    // Tauri 2.13 maps @2x PNGs to a directory named after their pixel size
    // (e.g. 128x128@2x.png -> 256x256@2), which breaks scale-2 icon lookup.
    expect(iconPaths.some((path) => path.endsWith("@2x.png"))).toBe(false);
  });
});
