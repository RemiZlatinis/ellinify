import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  contrast,
  escapeHtml,
  validateThemeData,
  type ThemeFile,
} from "./build.ts";

const root = resolve(import.meta.dir, "../..");
const valid = JSON.parse(
  readFileSync(join(root, "docs", "theme-lab", "themes.json"), "utf8"),
) as ThemeFile;

function mutated(mutate: (data: ThemeFile) => void): ThemeFile {
  const data = structuredClone(valid);
  mutate(data);
  return data;
}

function tokens(data: ThemeFile): Record<string, string> {
  return data.themes[0]?.tokens as unknown as Record<string, string>;
}

describe("theme-lab data validation", () => {
  test("accepts the committed themes.json", () => {
    expect(() => validateThemeData(valid)).not.toThrow();
  });

  test("rejects colours the contrast audit cannot parse", () => {
    expect(() =>
      validateThemeData(
        mutated((data) => {
          tokens(data).bg = "#fff";
        }),
      ),
    ).toThrow(/token "bg" must be a 6-digit hex/);
    expect(() =>
      validateThemeData(
        mutated((data) => {
          tokens(data).bg = "red";
        }),
      ),
    ).toThrow(/token "bg" must be a 6-digit hex/);
    expect(() =>
      validateThemeData(
        mutated((data) => {
          tokens(data).bg = "#gggggg";
        }),
      ),
    ).toThrow(/token "bg" must be a 6-digit hex/);
  });

  test("rejects missing and unknown token keys", () => {
    expect(() =>
      validateThemeData(
        mutated((data) => {
          delete tokens(data).focus;
        }),
      ),
    ).toThrow(/token "focus"/);
    expect(() =>
      validateThemeData(
        mutated((data) => {
          tokens(data).primery = "#000000";
        }),
      ),
    ).toThrow(/unknown token "primery"/);
  });

  test("rejects duplicate, unsafe and missing theme ids", () => {
    expect(() =>
      validateThemeData(
        mutated((data) => {
          data.themes[1]!.id = data.themes[0]!.id;
        }),
      ),
    ).toThrow(/duplicate theme id/);
    expect(() =>
      validateThemeData(
        mutated((data) => {
          data.themes[0]!.id = "../evil";
        }),
      ),
    ).toThrow(/unsafe theme id/);
    expect(() =>
      validateThemeData(
        mutated((data) => {
          data.themes = [];
        }),
      ),
    ).toThrow(/non-empty/);
  });
});

describe("theme-lab helpers", () => {
  test("contrast ratio spans 1 (same colour) to 21 (black on white)", () => {
    expect(contrast("#2cb9d2", "#2cb9d2")).toBe(1);
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
  });

  test("escapeHtml neutralises markup characters", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
    );
  });
});
