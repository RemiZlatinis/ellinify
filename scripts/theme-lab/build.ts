import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Hex = `#${string}`;

export interface ThemeTokens {
  bg: Hex;
  surface: Hex;
  surface2: Hex;
  surface3: Hex;
  inset: Hex;
  border: Hex;
  borderStrong: Hex;
  text: Hex;
  textSoft: Hex;
  muted: Hex;
  primary: Hex;
  primaryHover: Hex;
  primaryActive: Hex;
  primaryOn: Hex;
  accent: Hex;
  accentText: Hex;
  success: Hex;
  successText: Hex;
  warning: Hex;
  warningText: Hex;
  danger: Hex;
  dangerHover: Hex;
  dangerText: Hex;
  dangerOn: Hex;
  focus: Hex;
}

export interface Theme {
  id: string;
  number: string;
  name: string;
  greek: string;
  tagline: string;
  vibe: string;
  bestFor: string;
  tokens: ThemeTokens;
}

export interface ThemeFile {
  title: string;
  subtitle: string;
  themes: Theme[];
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const labDir = join(root, "docs", "theme-lab");
const themesDir = join(labDir, "themes");

const tokenOrder: (keyof ThemeTokens)[] = [
  "bg",
  "surface",
  "surface2",
  "surface3",
  "inset",
  "border",
  "borderStrong",
  "text",
  "textSoft",
  "muted",
  "primary",
  "primaryHover",
  "primaryActive",
  "primaryOn",
  "accent",
  "accentText",
  "success",
  "successText",
  "warning",
  "warningText",
  "danger",
  "dangerHover",
  "dangerText",
  "dangerOn",
  "focus",
];

const tokenMeta: Record<keyof ThemeTokens, [string, string]> = {
  bg: ["Background", "bg"],
  surface: ["Surface", "surface"],
  surface2: ["Surface 2", "surface-2"],
  surface3: ["Surface 3", "surface-3"],
  inset: ["Inset", "inset"],
  border: ["Border", "border"],
  borderStrong: ["Border strong", "border-strong"],
  text: ["Text", "text"],
  textSoft: ["Text soft", "text-soft"],
  muted: ["Muted", "muted"],
  primary: ["Primary", "primary"],
  primaryHover: ["Primary hover", "primary-hover"],
  primaryActive: ["Primary active", "primary-active"],
  primaryOn: ["Primary on", "primary-on"],
  accent: ["Accent", "accent"],
  accentText: ["Accent text", "accent-text"],
  success: ["Success", "success"],
  successText: ["Success text", "success-text"],
  warning: ["Warning", "warning"],
  warningText: ["Warning text", "warning-text"],
  danger: ["Danger", "danger"],
  dangerHover: ["Danger hover", "danger-hover"],
  dangerText: ["Danger text", "danger-text"],
  dangerOn: ["Danger on", "danger-on"],
  focus: ["Focus", "focus"],
};

/**
 * Structural checks for themes.json. The contrast audit assumes every token
 * is a 6-digit hex colour; without this guard a typo'd value (for example
 * `#fff` or `red`) parses as NaN, every ratio comparison is false, and the
 * audit silently passes. Theme ids become file names and HTML anchors, so
 * they must be plain slugs.
 */
export function validateThemeData(data: ThemeFile): void {
  if (!Array.isArray(data?.themes) || data.themes.length === 0) {
    throw new Error("themes.json: themes must be a non-empty array");
  }
  const seen = new Set<string>();
  for (const theme of data.themes) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(theme.id)) {
      throw new Error(`themes.json: unsafe theme id "${theme.id}"`);
    }
    if (seen.has(theme.id)) {
      throw new Error(`themes.json: duplicate theme id "${theme.id}"`);
    }
    seen.add(theme.id);
    const tokens = theme.tokens ?? ({} as ThemeTokens);
    for (const key of Object.keys(tokens)) {
      if (!(tokenOrder as string[]).includes(key)) {
        throw new Error(
          `themes.json: theme "${theme.id}" has unknown token "${key}"`,
        );
      }
    }
    for (const key of tokenOrder) {
      const value = tokens[key];
      if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
        throw new Error(
          `themes.json: theme "${theme.id}" token "${key}" must be a 6-digit hex colour, got "${String(value)}"`,
        );
      }
    }
  }
}

function rgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

interface Pair {
  fg: keyof ThemeTokens;
  bg: keyof ThemeTokens;
  min: number;
}

const pairs: Pair[] = [
  { fg: "text", bg: "bg", min: 4.5 },
  { fg: "text", bg: "surface", min: 4.5 },
  { fg: "text", bg: "surface2", min: 4.5 },
  { fg: "text", bg: "surface3", min: 4.5 },
  { fg: "text", bg: "inset", min: 4.5 },
  { fg: "textSoft", bg: "bg", min: 4.5 },
  { fg: "textSoft", bg: "surface", min: 4.5 },
  { fg: "textSoft", bg: "surface2", min: 4.5 },
  { fg: "textSoft", bg: "surface3", min: 4.5 },
  { fg: "textSoft", bg: "inset", min: 4.5 },
  { fg: "muted", bg: "bg", min: 4.5 },
  { fg: "muted", bg: "surface", min: 4.5 },
  { fg: "muted", bg: "surface2", min: 4.5 },
  { fg: "muted", bg: "surface3", min: 4.5 },
  { fg: "primary", bg: "bg", min: 4.5 },
  { fg: "primary", bg: "surface", min: 4.5 },
  { fg: "primary", bg: "surface2", min: 4.5 },
  { fg: "primaryHover", bg: "bg", min: 4.5 },
  { fg: "primaryHover", bg: "surface", min: 4.5 },
  { fg: "primaryOn", bg: "primary", min: 4.5 },
  { fg: "primaryOn", bg: "primaryHover", min: 4.5 },
  { fg: "primaryOn", bg: "primaryActive", min: 4.5 },
  { fg: "accent", bg: "bg", min: 4.5 },
  { fg: "accent", bg: "surface", min: 4.5 },
  { fg: "accentText", bg: "surface", min: 4.5 },
  { fg: "accentText", bg: "surface2", min: 4.5 },
  { fg: "success", bg: "surface", min: 3 },
  { fg: "successText", bg: "surface2", min: 4.5 },
  { fg: "warning", bg: "surface", min: 3 },
  { fg: "warningText", bg: "surface2", min: 4.5 },
  { fg: "danger", bg: "surface", min: 3 },
  { fg: "dangerHover", bg: "surface", min: 3 },
  { fg: "dangerText", bg: "surface2", min: 4.5 },
  { fg: "dangerOn", bg: "danger", min: 4.5 },
  { fg: "dangerOn", bg: "dangerHover", min: 4.5 },
  { fg: "focus", bg: "bg", min: 3 },
  { fg: "focus", bg: "surface", min: 3 },
];

function validate(data: ThemeFile): void {
  let failed = false;
  for (const theme of data.themes) {
    const results = pairs.map((pair) => ({
      ...pair,
      ratio: contrast(theme.tokens[pair.fg], theme.tokens[pair.bg]),
    }));
    const failures = results.filter((result) => result.ratio < result.min);
    const lowestText = results
      .filter((result) => result.min === 4.5)
      .sort((a, b) => a.ratio - b.ratio)[0];
    console.log(
      `${theme.id.padEnd(16)} ${failures.length === 0 ? "PASS" : "FAIL"}  ` +
        `lowest AA pair: ${lowestText.fg} on ${lowestText.bg} = ${lowestText.ratio.toFixed(2)}:1`,
    );
    for (const failure of failures) {
      console.error(
        `  FAIL ${failure.fg} on ${failure.bg} = ${failure.ratio.toFixed(2)}:1 (needs ${failure.min}:1)`,
      );
      failed = true;
    }
  }
  if (failed) throw new Error("Theme contrast validation failed");
}

function themeCss(theme: Theme): string {
  const t = theme.tokens;
  const vars: [string, string][] = [
    ["color-scheme", "dark"],
    ["--color-bg", t.bg],
    ["--color-header", rgba(t.bg, 0.86)],
    ["--color-surface", t.surface],
    ["--color-surface-2", t.surface2],
    ["--color-surface-3", t.surface3],
    ["--color-surface-inset", t.inset],
    ["--color-inset", t.inset],
    ["--color-border", t.border],
    ["--color-border-strong", t.borderStrong],
    ["--color-text", t.text],
    ["--color-text-soft", t.textSoft],
    ["--color-muted", t.muted],
    ["--color-primary", t.primary],
    ["--color-primary-hover", t.primaryHover],
    ["--color-primary-active", t.primaryActive],
    ["--color-primary-soft", rgba(t.primary, 0.13)],
    ["--color-primary-on", t.primaryOn],
    ["--color-primary-line", rgba(t.primary, 0.36)],
    ["--color-accent", t.accent],
    ["--color-accent-soft", rgba(t.accent, 0.12)],
    ["--color-accent-text", t.accentText],
    ["--color-accent-line", rgba(t.accent, 0.3)],
    ["--color-success", t.success],
    ["--color-success-soft", rgba(t.success, 0.12)],
    ["--color-success-text", t.successText],
    ["--color-success-line", rgba(t.success, 0.3)],
    ["--color-warning", t.warning],
    ["--color-warning-soft", rgba(t.warning, 0.13)],
    ["--color-warning-text", t.warningText],
    ["--color-warning-line", rgba(t.warning, 0.32)],
    ["--color-danger", t.danger],
    ["--color-danger-hover", t.dangerHover],
    ["--color-danger-soft", rgba(t.danger, 0.12)],
    ["--color-danger-text", t.dangerText],
    ["--color-danger-on", t.dangerOn],
    ["--color-danger-line", rgba(t.danger, 0.3)],
    ["--color-focus", t.focus],
    ["--color-selection", rgba(t.primary, 0.28)],
    ["--color-backdrop", rgba(t.bg, 0.76)],
  ];
  return [
    `/* Ellinify theme — ${theme.name} (${theme.greek})`,
    "   Generated from docs/theme-lab/themes.json. Preview candidates; not wired into the app yet. */",
    ":root {",
    ...vars.map(([name, value]) => `  ${name}: ${value};`),
    "}",
    "",
  ].join("\n");
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function galleryHtml(data: ThemeFile): string {
  const cards = data.themes
    .map((theme) => {
      const t = theme.tokens;
      const swatches = tokenOrder
        .map(
          (key) => `
              <li class="token">
                <span class="chip" style="background:${t[key]}"></span>
                <span class="token-name">${tokenMeta[key][0]} <code>--color-${tokenMeta[key][1]}</code></span>
                <code>${t[key]}</code>
              </li>`,
        )
        .join("");
      return `
      <article class="theme-card" id="${escapeHtml(theme.id)}">
        <header class="theme-head">
          <div class="theme-title">
            <span class="theme-number">${escapeHtml(theme.number)}</span>
            <div>
              <h2>${escapeHtml(theme.name)}</h2>
              <p class="theme-greek">${escapeHtml(theme.greek)}</p>
            </div>
          </div>
          <ul class="key-swatches" aria-label="${escapeHtml(theme.name)} key colours">
            ${(["bg", "surface", "primary", "accent", "text"] as (keyof ThemeTokens)[])
              .map(
                (key) =>
                  `<li><span style="background:${t[key]}"></span><span class="visually-hidden">${key} ${t[key]}</span></li>`,
              )
              .join("")}
          </ul>
        </header>
        <p class="theme-tagline">${escapeHtml(theme.tagline)}</p>
        <dl class="theme-meta">
          <div><dt>Vibe</dt><dd>${escapeHtml(theme.vibe)}</dd></div>
          <div><dt>Best for</dt><dd>${escapeHtml(theme.bestFor)}</dd></div>
        </dl>
        <div class="shots">
          <figure>
            <img src="screenshots/site-${escapeHtml(theme.id)}.png" width="1440" height="960" loading="lazy" alt="Ellinify website home page in the ${escapeHtml(theme.name)} palette" />
            <figcaption>Website — home</figcaption>
          </figure>
          <figure>
            <img src="screenshots/app-${escapeHtml(theme.id)}.png" width="1280" height="900" loading="lazy" alt="Ellinify desktop app library in the ${escapeHtml(theme.name)} palette" />
            <figcaption>Desktop app — library</figcaption>
          </figure>
        </div>
        <details class="tokens">
          <summary>All colour tokens</summary>
          <ul class="token-grid">${swatches}
          </ul>
        </details>
        <p class="theme-file">CSS override: <a href="themes/${escapeHtml(theme.id)}.css"><code>themes/${escapeHtml(theme.id)}.css</code></a></p>
      </article>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(data.title)}</title>
    <style>
      :root {
        color-scheme: dark;
        --ink: #0c0c0e;
        --panel: #131316;
        --panel-2: #1a1a1f;
        --line: #2a2a31;
        --line-strong: #3e3e48;
        --paper: #f3f1ec;
        --soft: #c9c6bf;
        --muted: #97948e;
        --radius: 18px;
        --sans: "Commissioner Variable", "Commissioner", system-ui, -apple-system, "Segoe UI", sans-serif;
        --serif: "GFS Didot", "Iowan Old Style", Georgia, serif;
      }
      * { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      body {
        margin: 0;
        background: var(--ink);
        color: var(--paper);
        font-family: var(--sans);
        line-height: 1.6;
        -webkit-font-smoothing: antialiased;
      }
      a { color: var(--paper); }
      .wrap { width: min(1180px, calc(100% - 2.5rem)); margin: 0 auto; }
      .intro { padding: 4rem 0 2.25rem; }
      .kicker { margin: 0 0 0.75rem; color: var(--muted); font-size: 0.9rem; }
      h1 {
        margin: 0 0 1rem;
        max-width: 16ch;
        font-family: var(--serif);
        font-size: clamp(2.6rem, 7vw, 4.6rem);
        font-weight: 400;
        line-height: 1.02;
      }
      .intro p { max-width: 66ch; color: var(--soft); }
      .baseline {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 0.75rem;
        margin-top: 1.5rem;
        padding: 0.85rem 1rem;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: var(--panel);
        color: var(--muted);
        font-size: 0.9rem;
      }
      .baseline strong { color: var(--paper); font-weight: 600; }
      .baseline .dot { width: 0.65rem; height: 0.65rem; border-radius: 50%; background: #e8b563; box-shadow: 0 0 0 3px rgba(232, 181, 99, 0.16); }
      .jump { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1.5rem 0 0; padding: 0; list-style: none; }
      .jump a {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        padding: 0.35rem 0.75rem;
        border: 1px solid var(--line);
        border-radius: 999px;
        color: var(--soft);
        font-size: 0.86rem;
        text-decoration: none;
      }
      .jump a:hover { border-color: var(--line-strong); color: var(--paper); }
      .jump i { width: 0.6rem; height: 0.6rem; border-radius: 50%; }
      main { padding-bottom: 4rem; }
      .cards { display: grid; gap: 2rem; }
      .theme-card {
        padding: clamp(1.15rem, 3vw, 2rem);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--panel);
      }
      .theme-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 1rem; }
      .theme-title { display: flex; align-items: baseline; gap: 1rem; }
      .theme-number { color: var(--muted); font-size: 0.9rem; font-variant-numeric: tabular-nums; letter-spacing: 0.08em; }
      h2 { margin: 0; font-family: var(--serif); font-size: clamp(1.9rem, 4vw, 2.7rem); font-weight: 400; line-height: 1.05; }
      .theme-greek { margin: 0.25rem 0 0; color: var(--soft); font-size: 0.98rem; }
      .key-swatches { display: flex; gap: 0.35rem; margin: 0.35rem 0 0; padding: 0; list-style: none; }
      .key-swatches span { display: block; width: 2rem; height: 2rem; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 8px; }
      .theme-tagline { margin: 1rem 0 0; color: var(--paper); font-size: 1.05rem; }
      .theme-meta { display: flex; flex-wrap: wrap; gap: 0.35rem 2rem; margin: 0.85rem 0 0; color: var(--soft); font-size: 0.92rem; }
      .theme-meta div { display: flex; flex-wrap: wrap; gap: 0.4rem; }
      .theme-meta dt { color: var(--muted); }
      .theme-meta dd { margin: 0; }
      .shots { display: grid; gap: 1rem; margin-top: 1.35rem; }
      @media (min-width: 900px) { .shots { grid-template-columns: 1.28fr 1fr; align-items: start; } }
      figure { margin: 0; }
      figure img {
        display: block;
        width: 100%;
        height: auto;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: #000;
      }
      figcaption { margin-top: 0.5rem; color: var(--muted); font-size: 0.82rem; }
      .tokens { margin-top: 1.25rem; border-top: 1px solid var(--line); padding-top: 0.9rem; }
      .tokens summary { cursor: pointer; color: var(--soft); font-size: 0.9rem; }
      .token-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
        gap: 0.55rem 1rem;
        margin: 1rem 0 0;
        padding: 0;
        list-style: none;
      }
      .token { display: grid; grid-template-columns: 1rem minmax(0, 1fr) auto; align-items: center; gap: 0.5rem; font-size: 0.8rem; color: var(--soft); }
      .chip { width: 1rem; height: 1rem; border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 4px; }
      .token-name code { color: var(--muted); }
      .token code { color: var(--soft); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.76rem; }
      .theme-file { margin: 0.9rem 0 0; color: var(--muted); font-size: 0.82rem; }
      .current-ref { margin-top: 2rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--panel); padding: clamp(1.15rem, 3vw, 2rem); }
      .current-ref summary { cursor: pointer; color: var(--soft); font-family: var(--serif); font-size: 1.4rem; }
      .current-ref p { margin: 0.75rem 0 1rem; color: var(--muted); font-size: 0.9rem; }
      .visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
      footer { padding: 2rem 0 3rem; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.86rem; }
      code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <header class="intro">
        <p class="kicker">Ellinify · colour study</p>
        <h1>${escapeHtml(data.title.replace("Ellinify — ", ""))}</h1>
        <p>${escapeHtml(data.subtitle)} Every variant uses the same layout, type and components; only the colour tokens change. All ${data.themes.length} pass the same WCAG AA contrast checks.</p>
        <p class="baseline"><span class="dot"></span><span><strong>Option 06 «Off-Black · Teal» is applied</strong> in v0.1.2 across the app and website. The other palettes remain here for comparison.</span></p>
        <ul class="jump">
          ${data.themes
            .map(
              (theme) =>
                `<li><a href="#${escapeHtml(theme.id)}"><i style="background:${theme.tokens.primary}"></i>${escapeHtml(theme.number)} · ${escapeHtml(theme.name)}</a></li>`,
            )
            .join("\n          ")}
        </ul>
      </header>
      <main class="cards">
${cards}
      </main>
      <details class="current-ref">
        <summary>For reference: previous «Aegean Night»</summary>
        <p>Deep sea-ink + bronze gold. This was the palette before option 06 was selected; it is shown only for comparison.</p>
        <div class="shots">
          <figure>
            <img src="screenshots/site-current.png" width="1440" height="960" loading="lazy" alt="Ellinify website home page in the previous Aegean Night palette" />
            <figcaption>Website — previous</figcaption>
          </figure>
          <figure>
            <img src="screenshots/app-current.png" width="1280" height="900" loading="lazy" alt="Ellinify desktop app library in the previous Aegean Night palette" />
            <figcaption>Desktop app — previous</figcaption>
          </figure>
        </div>
      </details>
      <footer>Generated from <code>docs/theme-lab/themes.json</code> · Open <code>themes/&lt;name&gt;.css</code> for a ready-to-apply token override.</footer>
    </div>
  </body>
</html>
`;
}

if (import.meta.main) {
  const data = JSON.parse(
    await readFile(join(labDir, "themes.json"), "utf8"),
  ) as ThemeFile;
  validateThemeData(data);
  validate(data);
  await mkdir(themesDir, { recursive: true });
  for (const theme of data.themes) {
    await writeFile(join(themesDir, `${theme.id}.css`), themeCss(theme), "utf8");
  }
  await writeFile(join(labDir, "index.html"), galleryHtml(data), "utf8");
  console.log(`Wrote ${data.themes.length} theme CSS files and docs/theme-lab/index.html`);
}
