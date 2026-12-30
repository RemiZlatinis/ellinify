import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";
import {
  LINUX_DEB_DOWNLOAD_URL,
  LINUX_DOWNLOAD_URL,
  SITE_URL,
  WINDOWS_DOWNLOAD_URL,
} from "../src/config.ts";
import {
  APP_VERSION,
  ROUTES,
  SITE_ORIGIN,
  breadcrumbJsonLd,
  websiteJsonLd,
} from "../src/content/site.ts";
import { CREATOR_COPY, HOME_FAQ, HOME_GAMES_COPY } from "../src/content/home.ts";
import { GAMES_PAGE_COPY, getGames } from "../src/content/games.ts";
import { DOWNLOAD_COPY } from "../src/content/download.ts";
import { SAFETY_FAQ } from "../src/content/safety.ts";
import { GET as sitemapGet } from "../src/pages/sitemap.xml.ts";
import { GET as robotsGet } from "../src/pages/robots.txt.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(websiteRoot, rel), "utf8");

const PAGE_SOURCES = [
  "src/pages/index.astro",
  "src/pages/games.astro",
  "src/pages/download.astro",
  "src/pages/safety.astro",
  "src/pages/requests.astro",
  "src/pages/credits.astro",
  "src/pages/404.astro",
] as const;

const BUILT_PAGES = [
  "dist/index.html",
  "dist/games/index.html",
  "dist/download/index.html",
  "dist/safety/index.html",
  "dist/requests/index.html",
  "dist/credits/index.html",
  "dist/404.html",
] as const;

function extractDescription(source: string): string {
  const match = /(?:pageDescription|description)\s*=\s*\n?\s*"([^"]+)"/.exec(source);
  return match?.[1] ?? "";
}

function jsonLdScripts(html: string): Array<Record<string, unknown>> {
  const { document } = parseHTML(html);
  return [...document.querySelectorAll('script[type="application/ld+json"]')].map((node) =>
    JSON.parse(node.textContent ?? "{}") as Record<string, unknown>,
  );
}

function graphOf(doc: Record<string, unknown>): Array<Record<string, unknown>> {
  return (doc["@graph"] as Array<Record<string, unknown>> | undefined) ?? [doc];
}

describe("W02: SEO metadata polish", () => {
  test("app version is derived from config download URLs and stays 0.1.7", () => {
    expect(APP_VERSION).toBe("0.1.7");
    expect(WINDOWS_DOWNLOAD_URL).toContain(`Ellinify_${APP_VERSION}_`);
    expect(LINUX_DOWNLOAD_URL).toContain(`Ellinify_${APP_VERSION}_`);
    expect(LINUX_DEB_DOWNLOAD_URL).toContain(`Ellinify_${APP_VERSION}_`);
    expect(SITE_ORIGIN).toBe(SITE_URL.replace(/\/+$/, ""));
  });

  test("meta descriptions are short, unique, Greek and sentence-final", () => {
    const descriptions = PAGE_SOURCES.map((file) => extractDescription(read(file)));
    for (const [index, description] of descriptions.entries()) {
      expect(description.length, PAGE_SOURCES[index]).toBeGreaterThanOrEqual(60);
      expect(description.length, PAGE_SOURCES[index]).toBeLessThanOrEqual(170);
      expect(/[Α-ω]/.test(description), PAGE_SOURCES[index]).toBe(true);
      expect(description.endsWith("."), PAGE_SOURCES[index]).toBe(true);
      expect(description.includes("?"), PAGE_SOURCES[index]).toBe(false);
    }
    expect(new Set(descriptions).size).toBe(PAGE_SOURCES.length);
  });

  test("BaseLayout emits OG/Twitter image alt, hreflang and conditional noindex", () => {
    const layout = read("src/layouts/BaseLayout.astro");
    expect(layout).toContain('property="og:image:alt"');
    expect(layout).toContain('property="og:image:type" content="image/png"');
    expect(layout).toContain('name="twitter:image:alt"');
    expect(layout).toContain('hreflang="el"');
    expect(layout).toContain('hreflang="x-default"');
    expect(layout).toContain("noindex?: boolean");
    expect(layout).toContain("{noindex && <meta name=\"robots\" content=\"noindex\" />}");
    expect(layout).toContain('rel="canonical"');
    expect(layout).toContain('lang="el"');
  });

  test("WebSite and breadcrumb JSON-LD helpers produce absolute Greek data", () => {
    const site = websiteJsonLd();
    expect(site["@type"]).toBe("WebSite");
    expect(site["inLanguage"]).toBe("el-GR");
    expect(site["url"]).toBe(`${SITE_ORIGIN}/`);
    expect(String(site["description"])).toContain("Windows");
    const publisher = site["publisher"] as Record<string, unknown>;
    expect(publisher["@type"]).toBe("Organization");

    const crumb = breadcrumbJsonLd("Παιχνίδια", "/games/");
    expect(crumb["@type"]).toBe("BreadcrumbList");
    const items = crumb["itemListElement"] as Array<Record<string, unknown>>;
    expect(items.map((item) => item["position"])).toEqual([1, 2]);
    expect(items[0]?.["name"]).toBe("Αρχική");
    expect(items[0]?.["item"]).toBe(`${SITE_ORIGIN}/`);
    expect(items[1]?.["name"]).toBe("Παιχνίδια");
    expect(items[1]?.["item"]).toBe(`${SITE_ORIGIN}/games/`);
  });

  test("subpages wire page-specific JSON-LD via the head slot", () => {
    const games = read("src/pages/games.astro");
    expect(games).toContain('"ItemList"');
    expect(games).toContain('"VideoGame"');
    expect(games).toContain('breadcrumbJsonLd("Παιχνίδια", "/games/")');
    expect(games).toContain('slot="head"');

    const safety = read("src/pages/safety.astro");
    expect(safety).toContain('"FAQPage"');
    expect(safety).toContain("SAFETY_FAQ.map");
    expect(safety).toContain('breadcrumbJsonLd("Ασφάλεια", "/safety/")');

    const download = read("src/pages/download.astro");
    expect(download).toContain('"SoftwareApplication"');
    expect(download).toContain("softwareVersion: APP_VERSION");
    expect(download).toContain('breadcrumbJsonLd("Λήψεις", "/download/")');

    for (const file of ["src/pages/requests.astro", "src/pages/credits.astro"] as const) {
      expect(read(file)).toContain("breadcrumbJsonLd(");
      expect(read(file)).toContain("websiteJsonLd()");
    }

    const index = read("src/pages/index.astro");
    expect(index).toContain("softwareVersion: APP_VERSION");
    expect(index).not.toContain('softwareVersion: "0.1.7"');
  });
});

describe("W02: Greek copy polish", () => {
  test("creator quote, artwork notes and download warning use plain Greek", () => {
    expect(CREATOR_COPY.quote).toContain("γρι αγγλικά");
    expect(CREATOR_COPY.quote).toContain("εμπόδιο");
    expect(CREATOR_COPY.quote).not.toContain("αυτό το app");
    expect(CREATOR_COPY.quote).not.toContain("ιστορία/σενάριο");
    expect(HOME_GAMES_COPY.artworkNote).toContain("εικόνες εξωφύλλου");
    expect(HOME_GAMES_COPY.artworkNote).not.toContain("banners");
    expect(GAMES_PAGE_COPY.artworkNote).toBe(HOME_GAMES_COPY.artworkNote);
    expect(DOWNLOAD_COPY.warningStrong).toBe("Νέο έργο — ανυπόγραφο πρόγραμμα εγκατάστασης:");
  });

  test("requests and credits pages drop redundant or abbreviated wording", () => {
    const requests = read("src/pages/requests.astro");
    expect(requests).not.toContain("Στείλε μας αίτημα");
    expect(requests).toContain("Δεν υπόσχεται κάθε αίτημα");
    expect(requests).not.toContain("Κανένα αίτημα δεν είναι υπόσχεση.");
    expect(requests).toContain("σύστημα κατά της εξαπάτησης (anti-cheat)");

    const credits = read("src/pages/credits.astro");
    expect(credits).not.toContain("βλ. αρχεία");
    expect(credits).toContain("Πλήρη κείμενα αδειών βρίσκεις στα αρχεία");
  });

  test("404 actions are verbs and the page is noindex via the layout prop", () => {
    const notFound = read("src/pages/404.astro");
    expect(notFound).toContain("noindex");
    expect(notFound).toContain("Γύρνα στην αρχική");
    expect(notFound).toContain("Δες τα παιχνίδια");
    expect(notFound).toContain("Ζήτα ένα παιχνίδι");
    expect(notFound).not.toContain('slot="head"');
  });

  test("visible FAQ copy stays Greek-punctuated and informal singular", () => {
    for (const item of [...HOME_FAQ, ...SAFETY_FAQ]) {
      expect(item.question.endsWith(";")).toBe(true);
      expect(item.question.includes("?")).toBe(false);
      expect(item.answer.includes("?")).toBe(false);
      expect(item.answer.includes("εσείς")).toBe(false);
    }
  });
});

describe("W02: sitemap and robots endpoints", () => {
  test("sitemap lists every public route once with lastmod and no 404", async () => {
    const response = await sitemapGet({} as Parameters<typeof sitemapGet>[0]);
    expect(response.headers.get("content-type")).toContain("application/xml");
    const xml = await response.text();
    expect(xml).toContain("<urlset");
    for (const route of Object.values(ROUTES)) {
      expect(xml).toContain(`<loc>${SITE_ORIGIN}${route}</loc>`);
    }
    expect(xml.match(/<lastmod>2026-12-30<\/lastmod>/g)).toHaveLength(Object.values(ROUTES).length);
    expect(xml).not.toContain("/404");
  });

  test("robots allows the site, disallows downloadable zips and points at the sitemap", async () => {
    const response = await robotsGet({} as Parameters<typeof robotsGet>[0]);
    expect(response.headers.get("content-type")).toContain("text/plain");
    const body = await response.text();
    expect(body).toContain("User-agent: *");
    expect(body).toContain("Allow: /");
    expect(body).toContain("Disallow: /downloads/");
    expect(body).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
  });
});

const hasDist = BUILT_PAGES.every((file) => existsSync(join(websiteRoot, file)));
const builtTest = hasDist ? test : test.skip;

describe("W02: built pages", () => {
  builtTest("every built page has OG image alt, hreflang and parseable JSON-LD", () => {
    for (const file of BUILT_PAGES) {
      const html = read(file);
      const { document } = parseHTML(html);
      const ogAlt = document
        .querySelector('meta[property="og:image:alt"]')
        ?.getAttribute("content");
      expect(ogAlt, file).toBeTruthy();
      expect(/[Α-ω]/.test(ogAlt ?? ""), file).toBe(true);
      expect(
        document.querySelector('link[rel="alternate"][hreflang="el"]')?.getAttribute("href"),
        file,
      ).toBeTruthy();
      for (const script of jsonLdScripts(html)) {
        expect(script["@context"], file).toBe("https://schema.org");
      }
      const description =
        document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
      expect(description.length, file).toBeLessThanOrEqual(170);
    }
  });

  builtTest("built safety FAQ JSON-LD mirrors the visible safety FAQ", () => {
    const graph = graphOf(jsonLdScripts(read("dist/safety/index.html"))[0]!);
    const faq = graph.find((item) => item["@type"] === "FAQPage");
    expect(faq).toBeDefined();
    const entities = faq?.["mainEntity"] as Array<Record<string, unknown>>;
    expect(entities.map((entity) => entity["name"])).toEqual(
      SAFETY_FAQ.map((item) => item.question),
    );
  });

  builtTest("built games and download JSON-LD match catalog games and 0.1.7 release", () => {
    const gamesGraph = graphOf(jsonLdScripts(read("dist/games/index.html"))[0]!);
    const list = gamesGraph.find((item) => item["@type"] === "ItemList");
    const elements = list?.["itemListElement"] as Array<Record<string, unknown>>;
    const videoGames = elements.map(
      (element) => element["item"] as Record<string, unknown>,
    );
    expect(videoGames.map((game) => game["@type"])).toEqual(["VideoGame", "VideoGame"]);
    expect(videoGames.map((game) => game["name"])).toEqual(
      getGames().map((game) => game.title.replace(/™/g, "")),
    );

    const downloadGraph = graphOf(jsonLdScripts(read("dist/download/index.html"))[0]!);
    const app = downloadGraph.find((item) => item["@type"] === "SoftwareApplication");
    expect(app?.["softwareVersion"]).toBe(APP_VERSION);
    expect(app?.["inLanguage"]).toBe("el-GR");
    const offers = app?.["offers"] as Record<string, unknown>;
    expect(offers["price"]).toBe("0");
    expect(offers["url"]).toBe(WINDOWS_DOWNLOAD_URL);
  });

  builtTest("built 404 is noindex with verb actions", () => {
    const html = read("dist/404.html");
    const { document } = parseHTML(html);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex",
    );
    const text = document.querySelector("main")?.textContent ?? "";
    expect(text).toContain("Γύρνα στην αρχική");
    expect(text).toContain("Δες τα παιχνίδια");
    expect(text).toContain("Ζήτα ένα παιχνίδι");
  });
});
