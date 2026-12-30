import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";

const websiteRoot = resolve(import.meta.dir, "..");
const dist = join(websiteRoot, "dist");
const readSrc = (rel: string) => readFileSync(join(websiteRoot, rel), "utf8");
const readDist = (rel: string) => readFileSync(join(dist, rel), "utf8");

const PAGES = [
  { route: "/", file: "index.html", currentNav: "Αρχική" },
  { route: "/games/", file: "games/index.html", currentNav: "Παιχνίδια" },
  { route: "/download/", file: "download/index.html", currentNav: "Λήψη" },
  { route: "/safety/", file: "safety/index.html", currentNav: "Ασφάλεια" },
  { route: "/requests/", file: "requests/index.html", currentNav: "Αιτήματα" },
  { route: "/credits/", file: "credits/index.html", currentNav: "Ευχαριστίες" },
  { route: "/404/", file: "404.html", currentNav: null },
] as const;

const hasDist = PAGES.every((page) => existsSync(join(dist, page.file)));
const builtTest = hasDist ? test : test.skip;

type ParsedDocument = ReturnType<typeof parseHTML>["document"];

function parseDocument(file: string): ParsedDocument {
  return parseHTML(readDist(file)).document;
}

function hasAccessibleName(element: Element): boolean {
  const label = (element.getAttribute("aria-label") ?? "").trim();
  if (label.length > 0) return true;
  const labelledBy = (element.getAttribute("aria-labelledby") ?? "").trim();
  return (element.textContent ?? "").trim().length > 0 || labelledBy.length > 0;
}

function idRefs(element: Element, attribute: string): string[] {
  return (element.getAttribute(attribute) ?? "")
    .split(/\s+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace("#", "");
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function cssHexTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of css.matchAll(/--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens[match[1]!] = match[2]!;
  }
  return tokens;
}

describe("a11y: layout, focus, motion and header source guarantees", () => {
  test("BaseLayout keeps skip link, main target, landmarks and image alt metadata", () => {
    const layout = readSrc("src/layouts/BaseLayout.astro");
    expect(layout).toContain('html lang="el"');
    expect(layout).toContain('class="skip-link" href="#main-content"');
    expect(layout).toContain('<main id="main-content" tabindex="-1">');
    expect(layout.indexOf("<Header />")).toBeLessThan(layout.indexOf('<main id="main-content"'));
    expect(layout.indexOf("</main>")).toBeLessThan(layout.indexOf("<Footer />"));
    expect(layout).toContain('property="og:image:alt"');
    expect(layout).toContain('name="twitter:image:alt"');
  });

  test("global CSS defines visible focus, reduced motion and control border contrast", () => {
    const css = readSrc("src/styles/global.css");
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-focus\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*scroll-behavior:\s*auto/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*transition-duration:\s*0\.01ms !important/);
    expect(css).toContain("--color-control-border:");
    expect(css).toMatch(/\.skip-link:focus\s*\{[^}]*transform:\s*translateY/);
  });

  test("header menu hides its dead toggle without JS and restores labels/state", () => {
    const header = readSrc("src/components/Header.astro");
    expect(header).toContain("data-label-open={SITE_COPY.menuOpen}");
    expect(header).toContain("data-label-close={SITE_COPY.menuClose}");
    const headerScript = readSrc("src/scripts/header.ts");
    expect(headerScript).toContain("toggle.dataset.labelOpen");
    expect(headerScript).toContain("toggle.dataset.labelClose");
    expect(headerScript).toContain('"Escape"');
    expect(headerScript).toContain("toggle.focus()");
    expect(headerScript).toContain('addEventListener("click"');
    expect(headerScript).toContain('addEventListener("focusout"');
    expect(header).toMatch(/\.nav-toggle\s*\{[^}]*display:\s*none/);
    expect(header).toMatch(
      /\.site-header\[data-menu-ready="true"\]\s+\.nav-toggle\s*\{[^}]*display:\s*inline-flex/,
    );
  });

  test("shared components respect reduced motion and accessible control borders", () => {
    const card = readSrc("src/components/sections/GameSummaryCard.astro");
    expect(card).toContain("focus-within");
    expect(card).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*transform:\s*none/);

    expect(readSrc("src/components/Button.astro")).toContain("border-color: var(--color-control-border)");
    const form = readSrc("src/components/RequestForm.astro");
    expect(form).toContain("border: 1px solid var(--color-control-border)");
    expect(form).toMatch(/opacity:\s*0\.8/);
    expect(readSrc("src/components/sections/Faq.astro")).toContain(".faq-question::marker");
  });
});

describe("a11y: color contrast tokens", () => {
  const tokens = cssHexTokens(readSrc("src/styles/global.css"));
  const ratio = (foreground: string, background: string) =>
    contrastRatio(tokens[foreground]!, tokens[background]!);

  test("text tokens meet WCAG AA (and body text AAA)", () => {
    const pairs: Array<[string, string, number]> = [
      ["text", "bg", 7],
      ["text", "surface", 7],
      ["text-soft", "bg", 7],
      ["text-soft", "surface", 7],
      ["muted", "bg", 4.5],
      ["muted", "surface", 4.5],
      ["muted", "surface-2", 4.5],
      ["primary", "bg", 4.5],
      ["primary", "surface", 4.5],
      ["primary", "surface-2", 4.5],
      ["primary-on", "primary", 4.5],
      ["accent-text", "surface", 4.5],
      ["danger", "bg", 4.5],
      ["danger", "surface", 4.5],
      ["focus", "bg", 3],
      ["focus", "surface", 3],
    ];
    for (const [foreground, background, minimum] of pairs) {
      expect(tokens[foreground], foreground).toBeTruthy();
      expect(tokens[background], background).toBeTruthy();
      expect(ratio(foreground, background), `${foreground} on ${background}`).toBeGreaterThanOrEqual(
        minimum,
      );
    }
  });

  test("control border meets 3:1 non-text contrast on all surfaces", () => {
    expect(tokens["control-border"]).toBeTruthy();
    for (const surface of ["bg", "surface", "surface-2"]) {
      expect(ratio("control-border", surface), `control-border on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("a11y: request form source guarantees", () => {
  test("RequestForm labels the form, links errors and announces them", () => {
    const form = readSrc("src/components/RequestForm.astro");
    expect(form).toContain('aria-labelledby="heading-form"');
    expect(form.match(/role="alert"/g)?.length).toBe(3);
    expect(form).toContain('id="request-privacy"');
    expect(form).toContain('aria-describedby="request-privacy"');
    const formScript = readSrc("src/scripts/request-form.ts");
    expect(formScript).toContain("if (errorEl.textContent !== nextText) errorEl.textContent = nextText;");
    expect(formScript).toContain('inputEl.setAttribute("aria-invalid", "true")');
    expect(formScript).toContain('inputEl.removeAttribute("aria-invalid")');
    expect(formScript).toContain("focusFirstInvalid()");
    expect(form).toMatch(
      /<a href=\{templateIssueUrl\} target="_blank" rel="noopener noreferrer">[\s\S]*?Άνοιγμα φόρμας αιτήματος στο GitHub[\s\S]*?Ανοίγει σε νέα καρτέλα/,
    );
  });

  test("requests page associates the hero section and marks new-tab links", () => {
    const page = readSrc("src/pages/requests.astro");
    expect(page).toContain('labelledBy="requests-title"');
    expect(page).toContain('<h1 id="requests-title">');
    expect(page).not.toContain('ariaLabel="Άνοιγμα αίτηματος απευθείας στο GitHub"');
    expect(page).toMatch(
      /Άνοιξε αίτημα απευθείας στο GitHub[\s\S]*?<span class="visually-hidden"> \(Ανοίγει σε νέα καρτέλα\)<\/span>/,
    );
  });

  test("download and content pages keep keyboard and decorative fixes", () => {
    expect(readSrc("src/pages/download.astro")).toContain('<pre tabindex="0">');
    expect(readSrc("src/pages/index.astro")).toContain(
      'aria-label="Προεπισκόπηση της εφαρμογής"',
    );
    expect(readSrc("src/pages/safety.astro")).toContain('content: "├──" / ""');
    expect(readSrc("src/pages/safety.astro")).toContain('content: "└──" / ""');
  });
});

describe("a11y: built site structure", () => {
  builtTest("every page has one h1, logical headings, unique ids and valid ARIA references", () => {
    for (const page of PAGES) {
      const document = parseDocument(page.file);
      const html = readDist(page.file);
      expect(html).toMatch(/<html[^>]*\blang="el"/);

      const skip = document.querySelector("a.skip-link");
      expect(skip?.getAttribute("href"), page.file).toBe("#main-content");
      const main = document.querySelector("main#main-content");
      expect(main, page.file).not.toBeNull();
      expect(main?.getAttribute("tabindex"), page.file).toBe("-1");
      expect(document.querySelector(".site-header"), page.file).not.toBeNull();
      expect(document.querySelector(".site-footer"), page.file).not.toBeNull();
      expect(
        document.querySelector('.site-header nav[aria-label="Κύρια πλοήγηση"]'),
        page.file,
      ).not.toBeNull();
      expect(
        document.querySelector('.site-footer nav[aria-label="Πλοήγηση υποσέλιδου"]'),
        page.file,
      ).not.toBeNull();

      const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")];
      expect(document.querySelectorAll("h1").length, page.file).toBe(1);
      expect(headings[0]?.tagName, page.file).toBe("H1");
      let previousLevel = 0;
      for (const heading of headings) {
        const level = Number(heading.tagName.slice(1));
        expect((heading.textContent ?? "").trim().length, page.file).toBeGreaterThan(0);
        if (previousLevel > 0) {
          expect(level, `${page.file}: skipped heading after h${previousLevel}`).toBeLessThanOrEqual(
            previousLevel + 1,
          );
        }
        previousLevel = level;
      }

      const ids = [...document.querySelectorAll("[id]")].map((el) => el.getAttribute("id")!);
      expect(new Set(ids).size, page.file).toBe(ids.length);

      for (const element of document.querySelectorAll(
        "[aria-labelledby],[aria-describedby],[aria-controls]",
      )) {
        for (const attribute of ["aria-labelledby", "aria-describedby", "aria-controls"]) {
          for (const ref of idRefs(element, attribute)) {
            expect(document.getElementById(ref), `${page.file}: ${attribute}=${ref}`).not.toBeNull();
          }
        }
      }

      for (const element of document.querySelectorAll("[tabindex]")) {
        const tabindex = Number(element.getAttribute("tabindex"));
        if (Number.isFinite(tabindex)) {
          expect(tabindex, `${page.file}: positive tabindex`).toBeLessThanOrEqual(0);
        }
      }

      const focusableSelector = [
        "a[href]:not([tabindex='-1'])",
        "button:not([tabindex='-1'])",
        "input:not([type='hidden']):not([tabindex='-1'])",
        "select:not([tabindex='-1'])",
        "textarea:not([tabindex='-1'])",
        "summary:not([tabindex='-1'])",
      ].join(",");
      for (const hidden of document.querySelectorAll('[aria-hidden="true"]')) {
        expect(
          hidden.querySelector(focusableSelector),
          `${page.file}: focusable descendant in aria-hidden`,
        ).toBeNull();
      }
    }
  });

  builtTest("names, images, icons and external links are accessible on every page", () => {
    for (const page of PAGES) {
      const document = parseDocument(page.file);

      for (const link of document.querySelectorAll("a[href]")) {
        if (link.getAttribute("aria-hidden") === "true") {
          expect(link.getAttribute("tabindex"), `${page.file}: hidden link focusable`).toBe("-1");
          continue;
        }
        expect(hasAccessibleName(link), `${page.file}: unnamed link ${link.getAttribute("href")}`).toBe(
          true,
        );
      }

      for (const button of document.querySelectorAll("button")) {
        expect(hasAccessibleName(button), `${page.file}: unnamed button`).toBe(true);
      }

      for (const image of document.querySelectorAll("img")) {
        expect(image.getAttribute("alt"), `${page.file}: img without alt`).not.toBeNull();
      }

      for (const svg of document.querySelectorAll("svg")) {
        const hidden = svg.getAttribute("aria-hidden") === "true";
        const labelled =
          svg.getAttribute("role") === "img" &&
          ((svg.getAttribute("aria-label") ?? "").trim().length > 0 ||
            svg.querySelector("title") !== null);
        expect(hidden || labelled, `${page.file}: unlabeled svg`).toBe(true);
      }

      for (const link of document.querySelectorAll('a[target="_blank"]')) {
        const rel = (link.getAttribute("rel") ?? "").split(/\s+/);
        expect(rel, `${page.file}: external link rel`).toContain("noopener");
        expect(rel, `${page.file}: external link rel`).toContain("noreferrer");
        const text = `${link.textContent ?? ""} ${link.getAttribute("aria-label") ?? ""}`;
        expect(text.toLowerCase(), `${page.file}: missing new-tab warning`).toContain("νέα καρτέλα");
      }
    }
  });

  builtTest("navigation exposes menu attributes and exactly one current page marker", () => {
    for (const page of PAGES) {
      const document = parseDocument(page.file);
      const toggle = document.querySelector("[data-nav-toggle]");
      expect(toggle?.getAttribute("aria-expanded"), page.file).toBe("false");
      expect(toggle?.getAttribute("aria-controls"), page.file).toBe("site-nav");
      expect(toggle?.getAttribute("aria-label"), page.file).toBe("Άνοιγμα μενού");
      expect(toggle?.getAttribute("data-label-open"), page.file).toBe("Άνοιγμα μενού");
      expect(toggle?.getAttribute("data-label-close"), page.file).toBe("Κλείσιμο μενού");
      expect(document.getElementById("site-nav"), page.file).not.toBeNull();

      const current = [...document.querySelectorAll('.site-header [aria-current="page"]')];
      if (page.currentNav === null) {
        expect(current.length, page.file).toBe(0);
      } else {
        expect(current.length, page.file).toBe(1);
        expect((current[0]?.textContent ?? "").trim(), page.file).toBe(page.currentNav);
      }
    }
  });

  builtTest("requests page form labels, alerts, descriptions and preview are wired", () => {
    const html = readDist("requests/index.html");
    const document = parseHTML(html).document;
    const form = document.querySelector("#request-form");
    expect(form).not.toBeNull();
    expect(form?.getAttribute("aria-labelledby")).toBe("heading-form");
    expect((document.getElementById("heading-form")?.textContent ?? "").trim()).toBe(
      "Στείλε το αίτημα",
    );

    const fields = [
      { name: "gameTitle", required: true },
      { name: "steamUrl", required: true },
      { name: "notes", required: false },
    ] as const;
    for (const field of fields) {
      const element = document.querySelector(`[name="${field.name}"]`);
      expect(element, field.name).not.toBeNull();
      const id = element?.getAttribute("id") ?? "";
      expect(id.length, field.name).toBeGreaterThan(0);
      const label = document.querySelector(`label[for="${id}"]`);
      expect((label?.textContent ?? "").trim().length, field.name).toBeGreaterThan(0);
      expect(element?.hasAttribute("required"), field.name).toBe(field.required);
      for (const ref of idRefs(element!, "aria-describedby")) {
        const target = document.getElementById(ref);
        expect(target, `${field.name}: describedby ${ref}`).not.toBeNull();
      }
    }

    const errors = [...document.querySelectorAll("[data-error-for]")];
    expect(errors.length).toBe(3);
    for (const error of errors) {
      expect(error.getAttribute("role")).toBe("alert");
      expect(error.hasAttribute("hidden")).toBe(true);
      const id = error.getAttribute("id") ?? "";
      expect(id.length).toBeGreaterThan(0);
    }

    const preview = document.querySelector("#request-preview");
    expect(preview?.hasAttribute("readonly")).toBe(true);
    expect((document.querySelector('label[for="request-preview"]')?.textContent ?? "").trim()).toBe(
      "Προεπισκόπηση αιτήματος",
    );
    expect(preview?.getAttribute("aria-describedby")).toBe("request-privacy");
    expect(document.getElementById("request-privacy")?.textContent).toContain(
      "Μη βάλεις προσωπικά δεδομένα",
    );

    const status = document.querySelector("[data-request-status]");
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(html).toContain("<noscript>");
  });

  builtTest("download tabs and scrollable command block keep complete ARIA wiring", () => {
    const downloadPage = parseDocument("download/index.html");
    const tablist = downloadPage.querySelector("[data-smart-download] [role='tablist']");
    expect(tablist).not.toBeNull();
    expect(tablist?.getAttribute("aria-label")).toBeTruthy();
    const describedBy = tablist?.getAttribute("aria-describedby") ?? "";
    expect(describedBy.length).toBeGreaterThan(0);
    expect(downloadPage.getElementById(describedBy)).not.toBeNull();

    const tabs = [...downloadPage.querySelectorAll("[data-smart-download] [role='tab']")];
    expect(tabs.length).toBe(2);
    for (const tab of tabs) {
      const controls = tab.getAttribute("aria-controls") ?? "";
      const panel = downloadPage.getElementById(controls);
      expect(panel, controls).not.toBeNull();
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.getAttribute("id"));
    }
    expect(downloadPage.querySelector(".note-card pre")?.getAttribute("tabindex")).toBe("0");

    const buttonsSource = readSrc("src/components/sections/DownloadButtons.astro");
    expect(buttonsSource).toContain("aria-describedby={`${idPrefix}-hint`}");
    expect(buttonsSource).toContain("id={`${idPrefix}-hint`}");
    expect(buttonsSource).not.toContain('data-smart-hint aria-live="polite"');
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"]) {
      expect(buttonsSource, key).toContain(`event.key === "${key}"`);
    }
    expect(buttonsSource).toContain("tab.tabIndex = active ? 0 : -1");
  });

  builtTest("built CSS ships reduced-motion and focus-visible rules", () => {
    const assetsDir = join(dist, "_astro");
    const css = readdirSync(assetsDir)
      .filter((file) => file.endsWith(".css"))
      .map((file) => readFileSync(join(assetsDir, file), "utf8"))
      .join("\n");
    expect(css).toMatch(/prefers-reduced-motion\s*:\s*reduce/);
    expect(css).toContain("focus-visible");
    expect(css).toContain("--color-control-border");
    expect(css).toContain("--color-focus");
  });
});
