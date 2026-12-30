import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { el, errorCodes } from "@/i18n/el";
import { aboutCopy } from "@/features/about/copy";
import { gameCopy } from "@/features/game/copy";
import { libraryCopy } from "@/features/library/copy";
import { manageCopy } from "@/features/manage/copy";
import { settingsCopy } from "@/features/settings/copy";

const GREEK_RE = /[\u0370-\u03FF]/;
const LATIN_RE = /[A-Za-z]/;

function readSource(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

function walkFiles(dir: string, extension: RegExp): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "test" || entry === "node_modules") continue;
      files.push(...walkFiles(full, extension));
    } else if (extension.test(entry) && !entry.includes(".test.")) {
      files.push(full);
    }
  }
  return files;
}

// --- WCAG contrast ---------------------------------------------------------

type ColorToken =
  | { kind: "hex"; hex: string }
  | { kind: "rgba"; r: number; g: number; b: number; a: number };

function relativeLuminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [
    relativeLuminance(foreground),
    relativeLuminance(background),
  ].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function readColorTokens(): Record<string, ColorToken> {
  const css = readSource("src/styles/tokens.css");
  const tokens: Record<string, ColorToken> = {};
  for (const match of css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6}|rgba\([^)]+\))\s*;/g)) {
    const name = match[1];
    const raw = match[2];
    if (!name || !raw) continue;
    if (raw.startsWith("#")) {
      tokens[name] = { kind: "hex", hex: raw.toLowerCase() };
    } else {
      const inner = raw.slice(raw.indexOf("(") + 1, raw.lastIndexOf(")"));
      const parts = inner.split(",").map((part) => Number(part.trim()));
      const [r = 0, g = 0, b = 0, a = 1] = parts;
      tokens[name] = { kind: "rgba", r, g, b, a };
    }
  }
  return tokens;
}

const tokens = readColorTokens();

function compositeRgba(token: Extract<ColorToken, { kind: "rgba" }>, backgroundHex: string): string {
  const value = backgroundHex.replace("#", "");
  const channels = [0, 2, 4].map((offset, index) => {
    const base = Number.parseInt(value.slice(offset, offset + 2), 16);
    const overlay = [token.r, token.g, token.b][index] ?? 0;
    return Math.round(token.a * overlay + (1 - token.a) * base);
  });
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function rawHex(name: string): string {
  const token = tokens[name];
  if (!token || token.kind !== "hex") {
    throw new Error(`Unknown hex color token: ${name}`);
  }
  return token.hex;
}

/** Resolve a token to a solid hex, compositing rgba tokens over `underlay` (default: bg). */
function resolveColor(name: string, underlay = "bg"): string {
  const token = tokens[name];
  if (!token) throw new Error(`Unknown color token: ${name}`);
  if (token.kind === "hex") return token.hex;
  return compositeRgba(token, resolveColor(underlay));
}

function pairContrast(
  foreground: string,
  background: string,
  underlay = "bg",
): { ratio: number; fg: string; bg: string } {
  const bg = resolveColor(background, underlay);
  const token = tokens[foreground];
  if (!token) throw new Error(`Unknown color token: ${foreground}`);
  const fg = token.kind === "hex" ? token.hex : compositeRgba(token, bg);
  return { ratio: contrastRatio(fg, bg), fg, bg };
}

type Pair = readonly [foreground: string, background: string, underlay?: string];

const TEXT_PAIRS: readonly Pair[] = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surface-2"],
  ["text", "surface-inset"],
  ["text", "primary-soft", "bg"],
  ["text", "primary-soft", "surface"],
  ["text", "warning-soft", "bg"],
  ["text", "warning-soft", "surface"],
  ["text", "success-soft", "bg"],
  ["text", "success-soft", "surface"],
  ["text", "danger-soft", "bg"],
  ["text", "danger-soft", "surface"],
  ["text-soft", "bg"],
  ["text-soft", "surface"],
  ["text-soft", "surface-2"],
  ["text-soft", "surface-inset"],
  ["text-soft", "primary-soft", "bg"],
  ["text-soft", "primary-soft", "surface"],
  ["text-soft", "warning-soft", "bg"],
  ["text-soft", "warning-soft", "surface"],
  ["text-soft", "success-soft", "bg"],
  ["text-soft", "success-soft", "surface"],
  ["text-soft", "danger-soft", "bg"],
  ["text-soft", "danger-soft", "surface"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["muted", "surface-2"],
  ["muted", "surface-inset"],
  ["muted", "primary-soft", "bg"],
  ["muted", "primary-soft", "surface"],
  ["primary-on", "primary"],
  ["primary-on", "primary-hover"],
  ["primary-on", "primary-active"],
  ["danger-on", "danger"],
  ["danger-on", "danger-hover"],
  ["primary", "surface"],
  ["primary", "bg"],
  ["primary", "primary-soft", "bg"],
  ["primary", "primary-soft", "surface"],
  ["primary-hover", "bg"],
  ["primary-hover", "surface"],
  ["primary-hover", "primary-soft", "surface"],
  ["accent", "surface"],
  ["accent", "bg"],
  ["accent", "accent-soft", "bg"],
  ["accent", "accent-soft", "surface"],
  ["accent-text", "accent-soft", "bg"],
  ["accent-text", "accent-soft", "surface"],
  ["success", "surface"],
  ["success", "bg"],
  ["success", "success-soft", "bg"],
  ["success", "success-soft", "surface"],
  ["success-text", "success-soft", "bg"],
  ["success-text", "success-soft", "surface"],
  ["success-text", "surface"],
  ["success-text", "bg"],
  ["warning", "surface"],
  ["warning", "bg"],
  ["warning", "warning-soft", "bg"],
  ["warning", "warning-soft", "surface"],
  ["warning-text", "warning-soft", "bg"],
  ["warning-text", "warning-soft", "surface"],
  ["warning-text", "surface"],
  ["warning-text", "bg"],
  ["warning-text", "surface-2"],
  ["warning-text", "surface-inset"],
  ["danger", "surface"],
  ["danger", "bg"],
  ["danger", "danger-soft", "bg"],
  ["danger", "danger-soft", "surface"],
  ["danger-text", "danger-soft", "bg"],
  ["danger-text", "danger-soft", "surface"],
  ["danger-text", "surface"],
  ["danger-text", "bg"],
  ["focus", "surface"],
  ["focus", "bg"],
  ["focus", "surface-2"],
];

const NON_TEXT_PAIRS: readonly Pair[] = [
  ["warning", "warning-soft"],
  ["warning", "surface"],
  ["warning", "bg"],
  ["success", "success-soft"],
  ["success", "surface"],
  ["success", "bg"],
  ["danger", "surface"],
  ["danger", "danger-soft"],
  ["danger", "bg"],
  ["accent", "accent-soft"],
  ["accent", "surface"],
  ["accent", "bg"],
  ["focus", "surface"],
  ["focus", "bg"],
  ["focus", "surface-2"],
  ["primary", "surface"],
  ["primary", "bg"],
  ["primary", "primary-soft"],
];

describe("WCAG AA contrast for design token pairs", () => {
  it("computes the expected contrast ratios from the parsed tokens", () => {
    expect(rawHex("bg")).toBe("#141414");
    expect(rawHex("text")).toBe("#f4ecdb");
    expect(contrastRatio(rawHex("text"), rawHex("bg"))).toBeCloseTo(15.67, 1);
  });

  it.each(TEXT_PAIRS)(
    "text pair %s on %s meets 4.5:1",
    (foreground: string | undefined, background: string | undefined, underlay?: string) => {
      expect(foreground).toBeTruthy();
      expect(background).toBeTruthy();
      const { ratio, fg, bg } = pairContrast(foreground ?? "", background ?? "", underlay ?? "bg");
      expect(
        ratio,
        `${foreground} (${fg}) on ${background} (${bg}) = ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(NON_TEXT_PAIRS)(
    "UI icon/control pair %s on %s meets 3:1",
    (foreground: string | undefined, background: string | undefined, underlay?: string) => {
      expect(foreground).toBeTruthy();
      expect(background).toBeTruthy();
      const { ratio, fg, bg } = pairContrast(foreground ?? "", background ?? "", underlay ?? "bg");
      expect(
        ratio,
        `${foreground} (${fg}) on ${background} (${bg}) = ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(3);
    },
  );
});

// --- Source and copy audits -------------------------------------------------

describe("Off-Black · Teal design tokens", () => {
  it("uses the dark color scheme and the display/sans typefaces", () => {
    const tokensCss = readSource("src/styles/tokens.css");
    expect(tokensCss).toMatch(/color-scheme:\s*dark/);
    expect(tokensCss).toMatch(/--font-display:\s*"GFS Didot"/);
    expect(tokensCss).toMatch(/--font-sans:\s*"Commissioner Variable"/);
    expect(tokensCss).not.toMatch(/"Inter Variable"/);
    const mainTsx = readSource("src/main.tsx");
    expect(mainTsx).toContain("@fontsource/gfs-didot/greek-400.css");
    expect(mainTsx).toContain("@fontsource/gfs-didot/latin-400.css");
    expect(mainTsx).toContain("@fontsource-variable/commissioner/wght.css");
    expect(mainTsx).not.toMatch(/fontsource-variable\/inter/);
  });

  it("avoids tracked uppercase labels in app styles", () => {
    const files = walkFiles(resolve(process.cwd(), "src"), /\.css$/);
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const css = readFileSync(file, "utf8");
      expect(css, file).not.toMatch(/text-transform:\s*uppercase/);
    }
  });

  it("keeps light-theme palette values out of app styles", () => {
    const files = walkFiles(resolve(process.cwd(), "src"), /\.(css|ts|tsx)$/);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/#f6f5f1|#135a8a|#ffffff/i);
    }
  });
});

describe("static accessibility and safety checks", () => {
  it("never uses dangerouslySetInnerHTML in src", () => {
    const files = walkFiles(resolve(process.cwd(), "src"), /\.(ts|tsx)$/);
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/dangerouslySetInnerHTML|innerHTML\s*=/);
    }
  });

  it("defines focus-visible styling, skip link and prefers-reduced-motion rules", () => {
    const baseCss = readSource("src/styles/base.css");
    expect(baseCss).toMatch(/:focus-visible\s*\{/);
    expect(baseCss).toMatch(/\.skip-link/);
    expect(baseCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(readSource("src/features/game/game.css")).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
    );
  });

  it("covers every error code with Greek copy", () => {
    expect(errorCodes).toHaveLength(28);
    expect(Object.keys(el.errors).sort()).toEqual([...errorCodes].sort());
    for (const code of errorCodes) {
      const entry = el.errors[code];
      expect(entry.title, code).toMatch(GREEK_RE);
      expect(entry.message, code).toMatch(GREEK_RE);
      expect(entry.hint, code).toMatch(GREEK_RE);
    }
  });

  it("covers every install status and progress phase with a label", () => {
    expect(Object.keys(el.status.install).sort()).toEqual(
      [
        "backup_damaged",
        "foreign_overlay",
        "installed",
        "interrupted",
        "legacy_installed",
        "needs_repair",
        "not_installed",
        "unsupported",
        "update_available",
      ].sort(),
    );
    expect(Object.keys(el.phases).sort()).toEqual(
      [
        "done",
        "downloading",
        "extracting",
        "failed",
        "finalizing",
        "installing",
        "preparing",
        "verifying",
      ].sort(),
    );
    for (const value of [...Object.values(el.status.install), ...Object.values(el.phases)]) {
      expect(value).toMatch(GREEK_RE);
    }
  });

  it("keeps copy modules Greek except documented proper nouns", () => {
    const allowedLatin = new Set([
      "Windows",
      "Linux",
      "Steam",
      "GOG",
      "Ellinify",
      "MIT",
      "Bitstream Vera Fonts License (DejaVu fonts)",
      "—",
    ]);
    const offenders: string[] = [];
    const visit = (value: unknown, path: string) => {
      if (typeof value === "string") {
        if (LATIN_RE.test(value) && !GREEK_RE.test(value) && !allowedLatin.has(value)) {
          offenders.push(`${path}: ${JSON.stringify(value)}`);
        }
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item, index) => visit(item, `${path}[${index}]`));
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`);
      }
    };
    visit(el, "el");
    visit(gameCopy, "gameCopy");
    visit(libraryCopy, "libraryCopy");
    visit(manageCopy, "manageCopy");
    visit(settingsCopy, "settingsCopy");
    visit(aboutCopy, "aboutCopy");
    expect(offenders).toEqual([]);
  });
});
