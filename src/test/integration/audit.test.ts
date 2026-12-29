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

function readColorTokens(): Record<string, string> {
  const css = readSource("src/styles/tokens.css");
  const tokens: Record<string, string> = {};
  for (const match of css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    const name = match[1];
    const value = match[2];
    if (name && value) tokens[name] = value.toLowerCase();
  }
  return tokens;
}

const tokens = readColorTokens();
// Not a design token, used as text on primary/danger buttons.
const colors: Record<string, string> = { ...tokens, white: "#ffffff" };

function color(name: string): string {
  const value = colors[name];
  if (!value) throw new Error(`Unknown color token: ${name}`);
  return value;
}

const TEXT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surface-2"],
  ["text", "primary-soft"],
  ["text", "warning-soft"],
  ["text", "success-soft"],
  ["text", "danger-soft"],
  ["text-soft", "bg"],
  ["text-soft", "surface"],
  ["text-soft", "surface-2"],
  ["text-soft", "primary-soft"],
  ["text-soft", "warning-soft"],
  ["text-soft", "success-soft"],
  ["text-soft", "danger-soft"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["muted", "surface-2"],
  ["muted", "primary-soft"],
  ["white", "primary"],
  ["white", "primary-hover"],
  ["white", "danger"],
  ["white", "danger-hover"],
  ["primary", "surface"],
  ["primary", "bg"],
  ["primary", "primary-soft"],
  ["primary-hover", "primary-soft"],
  ["focus", "surface"],
  ["focus", "bg"],
  ["danger", "surface"],
  ["danger", "bg"],
  ["danger", "danger-soft"],
  ["success", "surface"],
  ["success", "bg"],
  ["success-text", "success-soft"],
  ["warning-text", "warning-soft"],
  ["warning-text", "surface"],
  ["warning-text", "bg"],
  ["warning-text", "surface-2"],
  ["danger-text", "danger-soft"],
  ["accent-text", "accent-soft"],
];

const NON_TEXT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["warning", "warning-soft"],
  ["warning", "surface"],
  ["warning", "bg"],
  ["success", "success-soft"],
  ["success", "surface"],
  ["success", "bg"],
  ["danger", "surface"],
  ["danger", "danger-soft"],
];

describe("WCAG AA contrast for design token pairs", () => {
  it("computes the expected contrast ratios from the parsed tokens", () => {
    expect(color("bg")).toBe("#f6f5f1");
    expect(color("text")).toBe("#1b1f23");
    expect(contrastRatio(color("text"), color("bg"))).toBeCloseTo(15.19, 1);
  });

  it.each(TEXT_PAIRS)("text pair %s on %s meets 4.5:1", (foreground, background) => {
    const ratio = contrastRatio(color(foreground), color(background));
    expect(
      ratio,
      `${foreground} (${color(foreground)}) on ${background} (${color(background)}) = ${ratio.toFixed(2)}:1`,
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NON_TEXT_PAIRS)(
    "UI icon/control pair %s on %s meets 3:1",
    (foreground, background) => {
      const ratio = contrastRatio(color(foreground), color(background));
      expect(
        ratio,
        `${foreground} (${color(foreground)}) on ${background} (${color(background)}) = ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(3);
    },
  );
});

// --- Source and copy audits -------------------------------------------------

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
