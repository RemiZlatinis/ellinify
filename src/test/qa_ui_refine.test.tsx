import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (relativePath: string) => readFileSync(resolve(process.cwd(), relativePath), "utf8");

const STYLE_FILES = [
  "src/styles/tokens.css",
  "src/styles/base.css",
  "src/styles/components.css",
  "src/styles/shell.css",
  "src/features/about/about.css",
  "src/features/game/game.css",
  "src/features/library/library.css",
  "src/features/manage/manage.css",
  "src/features/settings/settings.css",
] as const;

const css = Object.fromEntries(STYLE_FILES.map((file) => [file, read(file)])) as Record<
  (typeof STYLE_FILES)[number],
  string
>;

/** Extract the body of the first `@media <query>` block. */
function mediaBlock(source: string, query: string): string {
  const marker = `@media ${query}`;
  const start = source.indexOf(marker);
  expect(start, `missing @media ${query}`).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`unclosed @media ${query}`);
}

type ColorToken = { kind: "hex"; hex: string } | { kind: "rgba"; r: number; g: number; b: number; a: number };

function readColorTokens(): Record<string, ColorToken> {
  const tokens: Record<string, ColorToken> = {};
  for (const match of css["src/styles/tokens.css"].matchAll(
    /--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6}|rgba\([^)]+\))\s*;/g,
  )) {
    const name = match[1];
    const raw = match[2];
    if (!name || !raw) continue;
    if (raw.startsWith("#")) {
      tokens[name] = { kind: "hex", hex: raw.toLowerCase() };
    } else {
      const parts = raw
        .slice(raw.indexOf("(") + 1, raw.lastIndexOf(")"))
        .split(",")
        .map((part) => Number(part.trim()));
      const [r = 0, g = 0, b = 0, a = 1] = parts;
      tokens[name] = { kind: "rgba", r, g, b, a };
    }
  }
  return tokens;
}

const tokens = readColorTokens();

function rawHex(name: string): string {
  const token = tokens[name];
  if (!token || token.kind !== "hex") throw new Error(`unknown hex token: ${name}`);
  return token.hex;
}

function composite(foreground: string, background: string): string {
  const token = tokens[foreground];
  if (!token) throw new Error(`unknown token: ${foreground}`);
  if (token.kind === "hex") return token.hex;
  const base = background.replace("#", "");
  const channels = [0, 2, 4].map((offset, index) => {
    const under = Number.parseInt(base.slice(offset, offset + 2), 16);
    const over = [token.r, token.g, token.b][index] ?? 0;
    return Math.round(token.a * over + (1 - token.a) * under);
  });
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function pngSize(buffer: Buffer): { width: number; height: number } {
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe("QA refine: design tokens and contrast", () => {
  it("defines every referenced custom property once in tokens.css", () => {
    const tokenSource = css["src/styles/tokens.css"];
    const definitions = new Map<string, number>();
    for (const match of tokenSource.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)) {
      const name = match[1]!;
      definitions.set(name, (definitions.get(name) ?? 0) + 1);
    }
    expect(definitions.get("--color-control-border")).toBe(1);
    expect(definitions.get("--color-selection")).toBe(1);
    expect(definitions.get("--color-header")).toBe(1);
    expect(definitions.get("--icon-check")).toBe(1);
    for (const [name, count] of definitions) {
      expect(count, `${name} defined ${count} times`).toBe(1);
    }
    for (const file of STYLE_FILES) {
      for (const match of css[file].matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
        expect(definitions.has(match[1]!), `${file}: ${match[1]} is undefined`).toBe(true);
      }
    }
  });

  it("keeps raw color literals out of component CSS (tokens only)", () => {
    for (const file of STYLE_FILES) {
      if (file === "src/styles/tokens.css") continue;
      expect(css[file], file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|%23[0-9a-fA-F]{6}/);
    }
  });

  it("matches the brand selection and translucent header tokens", () => {
    expect(tokens.selection).toEqual({ kind: "rgba", r: 0, g: 186, b: 190, a: 0.28 });
    expect(tokens.header).toEqual({ kind: "rgba", r: 13, g: 13, b: 13, a: 0.86 });
    expect(css["src/styles/base.css"]).toMatch(/::selection\s*\{[^}]*background:\s*var\(--color-selection\)/s);
    expect(css["src/styles/shell.css"]).toMatch(/\.app-header\s*\{[^}]*background:\s*var\(--color-header\)/s);
    expect(css["src/styles/shell.css"]).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)/);
    expect(css["src/styles/shell.css"]).toMatch(/@media \(prefers-reduced-transparency: reduce\)/);
    const textOnSelection = composite("text", composite("selection", rawHex("bg")));
    expect(contrast(textOnSelection, composite("selection", rawHex("bg")))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps interactive control borders at >=3:1 contrast on all surfaces", () => {
    const border = rawHex("control-border");
    for (const surface of ["bg", "surface", "surface-2", "surface-inset"]) {
      const ratio = contrast(border, rawHex(surface));
      expect(ratio, `control-border on ${surface} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    }
    expect(css["src/styles/components.css"]).toMatch(
      /\.ui-btn--secondary\s*\{[^}]*border-color:\s*var\(--color-control-border\)/s,
    );
    expect(css["src/styles/components.css"]).toMatch(
      /\.ui-icon-btn--secondary\s*\{[^}]*border-color:\s*var\(--color-control-border\)/s,
    );
    expect(css["src/features/game/game.css"]).toMatch(/border:\s*1px solid var\(--color-control-border\)/);
    expect(css["src/features/library/library.css"]).toMatch(
      /\.library-tile__art-wrap\s*\{[^}]*border:\s*1px solid var\(--color-border\)/s,
    );
  });

  it("derives the SVG radio checkmark from the primary-on token", () => {
    const checkToken = css["src/styles/tokens.css"].match(/--icon-check:\s*url\("([^"]+)"\)/)?.[1] ?? "";
    expect(checkToken).toContain("data:image/svg+xml");
    const stroke = /stroke='%23([0-9a-fA-F]{6})'/.exec(checkToken)?.[1] ?? "";
    expect(`#${stroke.toLowerCase()}`).toBe(rawHex("primary-on"));
    expect(css["src/features/game/game.css"]).toContain("background-image: var(--icon-check)");
    expect(css["src/styles/tokens.css"]).not.toMatch(/%231B1306/i);
    expect(css["src/features/library/library.css"]).not.toMatch(/%231B1306/i);
    expect(css["src/features/game/game.css"]).not.toMatch(/%231B1306/i);
  });

  it("keeps index.html metadata aligned with the dark theme tokens", () => {
    const html = read("index.html");
    expect(html).toMatch(/<meta name="color-scheme" content="dark"\s*\/?>/);
    expect(html).toMatch(new RegExp(`<meta name="theme-color" content="${rawHex("bg")}"`, "i"));
    expect(css["src/styles/tokens.css"]).toMatch(/color-scheme:\s*dark/);
  });
});

describe("QA refine: responsive layout and overflow safeguards", () => {
  it("constrains page grids so long tokens cannot widen the layout", () => {
    expect(css["src/styles/shell.css"]).toMatch(
      /\.page\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s,
    );
    expect(css["src/styles/shell.css"]).toMatch(/\.page > \*\s*\{\s*min-width:\s*0;/s);
    expect(css["src/styles/base.css"]).toMatch(/overflow-wrap:\s*break-word/);
    expect(css["src/features/about/about.css"]).toMatch(
      /\.about-credits\s*\{[^}]*overflow-wrap:\s*anywhere/s,
    );
  });

  it("hides the wordmark on very narrow headers and keeps nav items on one line", () => {
    expect(css["src/styles/shell.css"]).toMatch(/\.app-brand\s*\{[^}]*flex:\s*0 0 auto/s);
    expect(css["src/styles/shell.css"]).toMatch(/\.app-nav__item\s*\{[^}]*white-space:\s*nowrap/s);
    const narrow = mediaBlock(css["src/styles/shell.css"], "(max-width: 420px)");
    expect(narrow).toMatch(/\.app-brand__wordmark-img\s*\{[^}]*display:\s*none/s);
    expect(narrow).toMatch(/\.app-header__inner\s*\{[^}]*padding:\s*0 12px/s);
  });

  it("collapses manage metadata to one column on narrow viewports", () => {
    const narrow = mediaBlock(css["src/features/manage/manage.css"], "(max-width: 460px)");
    expect(narrow).toMatch(/\.manage__meta\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
    expect(narrow).toMatch(/\.manage__meta-item:nth-child\(3\)\s*\{[^}]*grid-column:\s*auto/s);
  });

  it("keeps long archive check labels, hashes and side-column cards inside the viewport", () => {
    const game = css["src/features/game/game.css"];
    const manage = css["src/features/manage/manage.css"];
    expect(game).toMatch(/\.game-layout__side > \*\s*\{[^}]*min-width:\s*0/s);
    expect(game).toMatch(/\.game-actions > \*\s*\{[^}]*min-width:\s*0/s);
    expect(game).toMatch(/\.game-actions__manage\s*\{[^}]*min-width:\s*0/s);
    expect(manage).toMatch(/\.ui-card\.manage-card\s*\{[^}]*min-width:\s*0/s);
    expect(manage).toMatch(/\.manage__check-label\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    expect(manage).toMatch(/\.manage__check-detail\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  });

  it("tightens the library poster grid on narrow viewports", () => {
    const narrow = mediaBlock(css["src/features/library/library.css"], "(max-width: 640px)");
    expect(narrow).toMatch(
      /\.library-grid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(140px,\s*1fr\)\)/s,
    );
  });

  it("uses dynamic viewport heights with a vh fallback and compact mobile dialogs", () => {
    for (const file of ["src/styles/base.css", "src/styles/shell.css", "src/styles/components.css"] as const) {
      expect(css[file], file).toMatch(/100vh[\s\S]*?100dvh/);
    }
    const compact = mediaBlock(css["src/styles/components.css"], "(max-width: 520px)");
    expect(compact).toMatch(/\.ui-dialog-backdrop\s*\{[^}]*padding:\s*12px/s);
    expect(compact).toMatch(/\.ui-dialog\s*\{[^}]*padding:\s*20px 18px/s);
    const short = mediaBlock(css["src/styles/components.css"], "(max-height: 520px)");
    expect(short).toMatch(/\.ui-dialog\s*\{[^}]*max-height:\s*calc\(100dvh - 20px\)/s);
    expect(css["src/styles/components.css"]).toMatch(/\.ui-dialog__body\s*\{[^}]*overflow-y:\s*auto/s);
  });
});

describe("QA refine: focus, motion, touch and forced colors", () => {
  it("adds focus-visible rings to custom option cards and poster tiles", () => {
    const base = css["src/styles/base.css"];
    expect(base).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-focus\)/s);
    const game = css["src/features/game/game.css"];
    expect(game).toContain("@supports selector(:has(*))");
    expect(game).toMatch(/:has\(input:focus-visible\)\s*\{[^}]*outline:\s*2px solid var\(--color-focus\)/s);
    expect(game).toMatch(/input:focus-visible\s*\{\s*outline:\s*none;/s);
    expect(game).toMatch(
      /\.game-style__option:has\(input:disabled\)\s*\{[^}]*cursor:\s*not-allowed/s,
    );
    expect(css["src/features/library/library.css"]).toMatch(
      /\.library-tile__button:focus-visible \.library-tile__art-wrap\s*\{[^}]*outline:\s*2px solid var\(--color-focus\)/s,
    );
  });

  it("resets animation and transition delays and stops decorative motion when reduced motion is requested", () => {
    const reduced = mediaBlock(css["src/styles/base.css"], "(prefers-reduced-motion: reduce)");
    expect(reduced).toMatch(/animation-duration:\s*0\.01ms !important/);
    expect(reduced).toMatch(/animation-delay:\s*0s !important/);
    expect(reduced).toMatch(/transition-duration:\s*0\.01ms !important/);
    expect(reduced).toMatch(/transition-delay:\s*0s !important/);
    const componentReduced = mediaBlock(css["src/styles/components.css"], "(prefers-reduced-motion: reduce)");
    expect(componentReduced).toMatch(/\.ui-spinner,\s*\.ui-skeleton\s*\{[^}]*animation:\s*none/s);
    const gameReduced = mediaBlock(css["src/features/game/game.css"], "(prefers-reduced-motion: reduce)");
    expect(gameReduced).toMatch(/animation:\s*none/);
  });

  it("enlarges touch targets on coarse pointers", () => {
    const coarse = mediaBlock(css["src/styles/components.css"], "(pointer: coarse)");
    expect(coarse).toMatch(/\.ui-btn\s*\{[^}]*min-height:\s*44px/s);
    expect(coarse).toMatch(/\.ui-btn--sm\s*\{[^}]*min-height:\s*40px/s);
    expect(coarse).toMatch(/\.ui-icon-btn\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s);
    const manageCoarse = mediaBlock(css["src/features/manage/manage.css"], "(pointer: coarse)");
    expect(manageCoarse).toMatch(/\.manage__details-toggle\s*\{[^}]*min-height:\s*36px/s);
    expect(css["src/styles/components.css"]).toMatch(/\.ui-btn\s*\{[^}]*min-height:\s*38px/);
  });

  it("supports Windows high-contrast (forced-colors) for native controls and selection state", () => {
    const forced = mediaBlock(css["src/styles/base.css"], "(forced-colors: active)");
    expect(forced).toMatch(/\.ui-btn,\s*\.ui-icon-btn\s*\{[^}]*border-color:\s*ButtonText/s);
    expect(forced).toMatch(/outline-color:\s*Highlight/);
    const featureForcedGame = mediaBlock(css["src/features/game/game.css"], "(forced-colors: active)");
    expect(featureForcedGame).toMatch(/appearance:\s*auto/);
    expect(featureForcedGame).toMatch(/Highlight/);
    const featureForcedLibrary = mediaBlock(css["src/features/library/library.css"], "(forced-colors: active)");
    expect(featureForcedLibrary).toMatch(/Highlight/);
  });
});

describe("QA refine: HiDPI brand assets", () => {
  it("ships brand rasters at >=2x their largest CSS display size", () => {
    const shellCss = css["src/styles/shell.css"];
    const wordmarkCssHeight = Number(/\.app-brand__wordmark-img\s*\{[^}]*height:\s*(\d+)px/s.exec(shellCss)?.[1]);
    expect(wordmarkCssHeight).toBe(21);
    const wordmark = pngSize(readFileSync(resolve(process.cwd(), "assets/brand/owl/wordmark-light.png")));
    expect(wordmark.height).toBeGreaterThanOrEqual(wordmarkCssHeight * 2);
    expect(wordmark.width / wordmark.height).toBeCloseTo(501 / 161, 2);

    const about = read("src/features/about/AboutPage.tsx");
    const aboutMarkSize = Number(/<BrandMark size=\{(\d+)\}/.exec(about)?.[1]);
    expect(aboutMarkSize).toBe(72);
    const mark = pngSize(readFileSync(resolve(process.cwd(), "assets/brand/logo-mark-256.png")));
    expect(Math.min(mark.width, mark.height)).toBeGreaterThanOrEqual(aboutMarkSize * 2);
  });
});
