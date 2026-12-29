import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  APP_NAME,
  DEFAULT_LANGUAGE,
  DEFAULT_SITE_URL,
  GITHUB_URL,
  LANGUAGES,
  LINUX_DOWNLOAD_URL,
  LOCALE,
  NAV_ITEMS,
  OG_IMAGE_PATH,
  SITE_COPY,
  SITE_URL,
  SUBTITLE_EL,
  WINDOWS_DOWNLOAD_URL,
  normalizeSiteUrl,
  resolveSiteUrl,
} from "../src/config.ts";
import { absoluteUrl, formatTitle, isNavActive, normalizePath } from "../src/lib/site.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(websiteRoot, rel), "utf8");

describe("site config", () => {
  test("core branding constants match the contract", () => {
    expect(APP_NAME).toBe("Ellinify");
    expect(SUBTITLE_EL).toBe("Ελληνικές μεταφράσεις για παιχνίδια PC");
    expect(GITHUB_URL).toBe("https://github.com/RemiZlatinis/ellinify");
    expect(LANGUAGES).toEqual(["el"]);
    expect(DEFAULT_LANGUAGE).toBe("el");
    expect(LOCALE).toBe("el_GR");
    expect(OG_IMAGE_PATH).toBe("/brand/og-image.png");
  });

  test("download URLs are GitHub Releases placeholders", () => {
    expect(WINDOWS_DOWNLOAD_URL.startsWith(`${GITHUB_URL}/releases/`)).toBe(true);
    expect(LINUX_DOWNLOAD_URL.startsWith(`${GITHUB_URL}/releases/`)).toBe(true);
    expect(WINDOWS_DOWNLOAD_URL).toContain("https://");
    expect(LINUX_DOWNLOAD_URL).toContain("https://");
  });

  test("SITE_URL resolves from ELLINIFY_SITE_URL or fallback", () => {
    expect(resolveSiteUrl({})).toBe(DEFAULT_SITE_URL);
    expect(DEFAULT_SITE_URL).toBe("https://ellinify.example");
    expect(resolveSiteUrl({ ELLINIFY_SITE_URL: "https://ellinify.gr/" })).toBe("https://ellinify.gr");
    expect(resolveSiteUrl({ ELLINIFY_SITE_URL: "  https://example.org/sub/  " })).toBe(
      "https://example.org/sub",
    );
    expect(SITE_URL).toBe(resolveSiteUrl(process.env));
    expect(() => normalizeSiteUrl("ftp://example.org")).toThrow();
    expect(() => normalizeSiteUrl("not a url")).toThrow();
  });

  test("navigation has the five Greek routes", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Αρχική",
      "Παιχνίδια",
      "Ασφάλεια",
      "Αιτήματα",
      "Ευχαριστίες",
    ]);
    expect(NAV_ITEMS.map((i) => i.href)).toEqual([
      "/",
      "/games/",
      "/safety/",
      "/requests/",
      "/credits/",
    ]);
    expect(SITE_COPY.skipLink).toBe("Μετάβαση στο κύριο περιεχόμενο");
    expect(SITE_COPY.footerDisclaimer).toContain("Monolith");
    expect(SITE_COPY.footerDisclaimer).toContain("Valve");
  });
});

describe("site helpers", () => {
  test("absoluteUrl joins paths on the configured site", () => {
    expect(absoluteUrl("/games/", "https://ellinify.example")).toBe(
      "https://ellinify.example/games/",
    );
    expect(absoluteUrl("/", "https://ellinify.example")).toBe("https://ellinify.example/");
    expect(absoluteUrl(OG_IMAGE_PATH, "https://ellinify.example")).toBe(
      "https://ellinify.example/brand/og-image.png",
    );
    expect(absoluteUrl("/brand/og-image.png", "https://example.org/sub")).toBe(
      "https://example.org/sub/brand/og-image.png",
    );
    expect(absoluteUrl("https://cdn.example/x.png", "https://ellinify.example")).toBe(
      "https://cdn.example/x.png",
    );
  });

  test("formatTitle produces consistent Greek page titles", () => {
    expect(formatTitle("Παιχνίδια")).toBe("Παιχνίδια — Ellinify");
    expect(formatTitle("Ellinify")).toBe(
      "Ellinify — Ελληνικές μεταφράσεις για παιχνίδια PC",
    );
    expect(formatTitle("Αρχική — Ellinify")).toBe("Αρχική — Ellinify");
  });

  test("normalizePath and isNavActive normalize trailing slashes", () => {
    expect(normalizePath("")).toBe("/");
    expect(normalizePath("/games/")).toBe("/games");
    expect(normalizePath("/games?x=1")).toBe("/games");
    expect(isNavActive("/", "/")).toBe(true);
    expect(isNavActive("/games/", "/")).toBe(false);
    expect(isNavActive("/games/", "/games/")).toBe(true);
    expect(isNavActive("/games", "/games/")).toBe(true);
    expect(isNavActive("/requests/", "/safety/")).toBe(false);
  });
});

describe("design tokens and shared files", () => {
  test("global CSS defines the brand palette and motion preferences", () => {
    const css = read("src/styles/global.css").toLowerCase();
    for (const token of [
      "#f6f5f1",
      "#ffffff",
      "#efeee8",
      "#e2e0d8",
      "#1b1f23",
      "#5f6b73",
      "#135a8a",
      "#0e466c",
      "#e3eef6",
      "#d9a441",
      "#2e7d4f",
      "#b26a00",
      "#b3261e",
    ]) {
      expect(css).toContain(token);
    }
    expect(css).toContain("--radius-card: 12px");
    expect(css).toContain("--radius-control: 8px");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain(":focus-visible");
    expect(css).not.toContain("linear-gradient");
    expect(css).not.toContain("radial-gradient");
  });

  test("brand assets and robots.txt exist", () => {
    for (const asset of [
      "public/brand/og-image.png",
      "public/brand/favicon.svg",
      "public/brand/favicon-32.png",
      "public/brand/apple-touch-icon.png",
      "public/brand/logo-mark.svg",
    ]) {
      expect(existsSync(join(websiteRoot, asset))).toBe(true);
    }
    const robots = read("public/robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
  });

  test("BaseLayout contains required SEO, landmarks and font setup", () => {
    const layout = read("src/layouts/BaseLayout.astro");
    expect(layout).toContain('lang="el"');
    expect(layout).toContain("@fontsource-variable/inter");
    expect(layout).toContain('charset="utf-8"');
    expect(layout).toContain('name="viewport"');
    expect(layout).toContain("<title>");
    expect(layout).toContain('name="description"');
    expect(layout).toContain('rel="canonical"');
    expect(layout).toContain('property="og:title"');
    expect(layout).toContain('property="og:image"');
    expect(layout).toContain('name="twitter:card"');
    expect(layout).toContain('name="twitter:image"');
    expect(layout).toContain("/brand/favicon.svg");
    expect(layout).toContain("/brand/favicon-32.png");
    expect(layout).toContain("/brand/apple-touch-icon.png");
    expect(layout).toContain("skip-link");
    expect(layout).toContain("main-content");
    expect(layout).toContain("<Header />");
    expect(layout).toContain("<Footer />");
    expect(layout).toContain("<main");
  });

  test("Header, Footer and shared components expose accessible markup", () => {
    const header = read("src/components/Header.astro");
    expect(header).toContain('aria-label={SITE_COPY.mainNavLabel}');
    expect(header).toContain("aria-expanded");
    expect(header).toContain("aria-controls");
    expect(header).toContain("data-nav-toggle");
    expect(header).toContain("aria-current");
    expect(header).toContain("isNavActive");

    const footer = read("src/components/Footer.astro");
    expect(footer).toContain('aria-label={SITE_COPY.footerNavLabel}');
    expect(footer).toContain("footerDisclaimer");
    expect(footer).toContain("LICENSE_URL");
    expect(footer).toContain("GITHUB_URL");
    expect(footer).toContain("getFullYear");

    const button = read("src/components/Button.astro");
    for (const variant of ["primary", "secondary", "ghost"]) {
      expect(button).toContain(`btn--${variant}`);
    }
    expect(button).toContain("<button");
    expect(button).toContain("<a");

    const icon = read("src/components/Icon.astro");
    for (const name of ["windows", "linux", "download", "shield", "check", "arrow-right"]) {
      expect(icon).toContain(name);
    }

    const logo = read("src/components/Logo.astro");
    expect(logo).toContain("viewBox=\"0 0 128 128\"");
    expect(logo).toContain("#135A8A");

    expect(read("src/components/Section.astro")).toContain("<section");
    expect(read("src/components/Prose.astro")).toContain("prose");
  });
});

const builtIndex = join(websiteRoot, "dist/index.html");
const maybeTest = existsSync(builtIndex) ? test : test.skip;

maybeTest("built index.html has layout metadata and landmarks", () => {
  const html = readFileSync(builtIndex, "utf8");
  expect(html).toContain('lang="el"');
  expect(html).toContain("<title>");
  expect(html).toContain('name="description"');
  expect(html).toContain('rel="canonical"');
  expect(html).toContain('property="og:image"');
  expect(html).toContain("/brand/og-image.png");
  expect(html).toContain("/brand/favicon.svg");
  expect(html).toContain("Μετάβαση στο κύριο περιεχόμενο");
  expect(html).toContain("<header");
  expect(html).toContain("<main");
  expect(html).toContain("<footer");
  expect(html).toContain('aria-label="Κύρια πλοήγηση"');
  expect(html).toContain("rel=\"stylesheet\"");

  const astroAssets = readdirSync(join(websiteRoot, "dist/_astro"));
  const cssFile = astroAssets.find((file) => file.endsWith(".css"));
  expect(cssFile).toBeDefined();
  expect(readFileSync(join(websiteRoot, "dist/_astro", cssFile!), "utf8")).toContain(
    "Inter Variable",
  );
  expect(astroAssets.some((file) => file.includes("inter-greek-wght"))).toBe(true);
});
