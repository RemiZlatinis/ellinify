import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const labDir = join(root, "docs", "theme-lab");

interface ThemeFile {
  themes: {
    id: string;
    name: string;
    tokens: Record<string, string>;
  }[];
}

const data = JSON.parse(readFileSync(join(labDir, "themes.json"), "utf8")) as ThemeFile;

describe("dark theme variants", () => {
  test("builder validates all palettes and regenerates CSS + gallery", () => {
    const result = Bun.spawnSync(["bun", "run", "scripts/theme-lab/build.ts"], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    const stdout = result.stdout.toString();
    for (const theme of data.themes) {
      expect(stdout).toContain(`${theme.id}`);
      expect(stdout).toContain("PASS");
    }
  });

  test("each variant ships app + website tokens and real screenshots", () => {
    expect(data.themes.map((theme) => theme.id)).toEqual([
      "black-teal",
      "black-amber",
      "soft-black-coral",
      "charcoal-teal",
      "graphite-olive",
      "off-black-teal",
      "off-black-green-teal",
    ]);
    for (const theme of data.themes) {
      const css = readFileSync(join(labDir, "themes", `${theme.id}.css`), "utf8");
      expect(css).toContain(`--color-bg: ${theme.tokens.bg};`);
      expect(css).toContain(`--color-primary: ${theme.tokens.primary};`);
      expect(css).toContain("--color-surface-inset:");
      expect(css).toContain("--color-inset:");
      expect(css).toContain("color-scheme: dark;");
      expect(css).not.toContain("#081216");
      for (const file of [
        `screenshots/site-${theme.id}.png`,
        `screenshots/app-${theme.id}.png`,
      ]) {
        expect(existsSync(join(labDir, file))).toBe(true);
      }
    }
  });

  test("gallery, picker and overview reference every variant", () => {
    const gallery = readFileSync(join(labDir, "index.html"), "utf8");
    const picker = readFileSync(join(labDir, "picker.html"), "utf8");
    for (const theme of data.themes) {
      expect(gallery).toContain(theme.name);
      expect(gallery).toContain(`screenshots/site-${theme.id}.png`);
      expect(gallery).toContain(`screenshots/app-${theme.id}.png`);
      expect(picker).toContain(theme.name);
      expect(picker).toContain(`screenshots/site-${theme.id}.png`);
      expect(picker).toContain(`screenshots/app-${theme.id}.png`);
    }
    expect(existsSync(join(labDir, "screenshots", "overview.png"))).toBe(true);
  });
});
