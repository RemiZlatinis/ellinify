import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, posix, resolve, sep } from "node:path";
import { parseHTML } from "linkedom";

export const REQUIRED_PAGES = [
  { route: "/", file: "index.html" },
  { route: "/games/", file: "games/index.html" },
  { route: "/download/", file: "download/index.html" },
  { route: "/safety/", file: "safety/index.html" },
  { route: "/requests/", file: "requests/index.html" },
  { route: "/credits/", file: "credits/index.html" },
  { route: "/404", file: "404.html" },
] as const;

export const KNOWN_ROUTES = ["/", "/games/", "/download/", "/safety/", "/requests/", "/credits/"] as const;

export const REQUIRED_ASSETS = [
  "brand/og-image.png",
  "brand/favicon.svg",
  "brand/favicon-32.png",
  "brand/apple-touch-icon.png",
  "brand/logo-mark.png",
  "brand/wordmark-light.png",
  "brand/logo.png",
  "robots.txt",
  "sitemap.xml",
] as const;

const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /REPLACE_ME/i,
  /TODO_DOMAIN/i,
  /lorem ipsum/i,
  /dolor sit amet/i,
  /\bTODO\b/,
];

const SCRIPT_DIR = import.meta.dir;
export const DEFAULT_DIST_DIR = resolve(SCRIPT_DIR, "..", "dist");
export const DEFAULT_REPO_ROOT = resolve(SCRIPT_DIR, "..", "..");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface HtmlLink {
  tag: string;
  attribute: string;
  value: string;
  resource: boolean;
  text?: string;
}

export function extractHtmlLinks(html: string): HtmlLink[] {
  const { document } = parseHTML(html);
  const links: HtmlLink[] = [];

  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    const text = (anchor.textContent ?? "").replace(/\s+/g, " ").trim();
    links.push({ tag: "a", attribute: "href", value: href, resource: false, text });
  }

  for (const element of document.querySelectorAll("link[href]")) {
    const rel = (element.getAttribute("rel") ?? "").toLowerCase();
    if (rel === "canonical" || rel === "alternate") continue;
    links.push({
      tag: "link",
      attribute: "href",
      value: element.getAttribute("href") ?? "",
      resource: true,
    });
  }

  for (const tag of ["script", "img", "source"] as const) {
    for (const element of document.querySelectorAll(`${tag}[src]`)) {
      links.push({
        tag,
        attribute: "src",
        value: element.getAttribute("src") ?? "",
        resource: true,
      });
    }
  }

  return links;
}

export interface HtmlMetaInfo {
  lang: string;
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  ogTitle: string;
  skipHref: string;
  mainId: string | null;
  hasMain: boolean;
  hasHeader: boolean;
  hasFooter: boolean;
  bodyText: string;
}

export function extractHtmlMeta(html: string): HtmlMetaInfo {
  const { document } = parseHTML(html);
  const attr = (selector: string, attribute: string): string =>
    (document.querySelector(selector)?.getAttribute(attribute) ?? "").trim();
  const skip = document.querySelector("a.skip-link") ?? document.querySelector('a[href="#main-content"]');
  const main = document.querySelector("main");

  return {
    lang: (document.documentElement?.getAttribute("lang") ?? "").trim(),
    title: (document.querySelector("title")?.textContent ?? "").trim(),
    description: attr('meta[name="description"]', "content"),
    canonical: attr('link[rel="canonical"]', "href"),
    ogImage: attr('meta[property="og:image"]', "content"),
    ogTitle: attr('meta[property="og:title"]', "content"),
    skipHref: (skip?.getAttribute("href") ?? "").trim(),
    mainId: main?.getAttribute("id") ?? null,
    hasMain: Boolean(main),
    hasHeader: Boolean(document.querySelector("header")),
    hasFooter: Boolean(document.querySelector("footer")),
    bodyText: (document.querySelector("main")?.textContent ?? document.body?.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim(),
  };
}

export interface ResolvedHref {
  raw: string;
  kind: "empty" | "external" | "internal" | "ignored" | "dangerous";
  pathname?: string;
  fragment?: string;
}

export function classifyHref(raw: string, pageRoute: string, siteOrigin?: string): ResolvedHref {
  const value = raw.trim();
  if (value.length === 0) return { raw, kind: "empty" };
  if (/^(mailto:|tel:|sms:)/i.test(value)) return { raw, kind: "ignored" };
  if (/^(javascript:|data:|vbscript:)/i.test(value)) return { raw, kind: "dangerous" };
  if (value.startsWith("//")) return { raw, kind: "external" };

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
  if (hasScheme) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return { raw, kind: "dangerous" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { raw, kind: "dangerous" };
    }
    if (siteOrigin && url.origin === siteOrigin) {
      return {
        raw,
        kind: "internal",
        pathname: url.pathname,
        fragment: decodeFragment(url.hash),
      };
    }
    return { raw, kind: "external" };
  }

  let url: URL;
  try {
    url = new URL(
      value,
      `https://verify.invalid${pageRoute.startsWith("/") ? pageRoute : `/${pageRoute}`}`,
    );
  } catch {
    return { raw, kind: "dangerous" };
  }
  return {
    raw,
    kind: "internal",
    pathname: url.pathname,
    fragment: decodeFragment(url.hash),
  };
}

function decodeFragment(hash: string): string {
  if (!hash) return "";
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function decodePathname(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

export function resolveBuiltTarget(distDir: string, pathname: string): string | null {
  const decoded = decodePathname(pathname);
  if (decoded === null) return null;
  if (!decoded.startsWith("/") || decoded.includes("\0")) return null;
  const normalized = posix.normalize(decoded);
  if (!normalized.startsWith("/") || normalized.startsWith("/..")) return null;
  const rel = normalized.replace(/^\/+/, "");
  const candidates: string[] = [];

  if (normalized.endsWith("/")) {
    candidates.push(join(distDir, rel, "index.html"));
  } else if (extname(rel) !== "") {
    candidates.push(join(distDir, rel));
  } else {
    candidates.push(join(distDir, rel, "index.html"));
    candidates.push(join(distDir, `${rel}.html`));
  }

  const root = resolve(distDir);
  for (const candidate of candidates) {
    const abs = resolve(candidate);
    if (abs !== root && !abs.startsWith(root + sep)) continue;
    if (existsSync(abs) && statSync(abs).isFile()) return abs;
  }
  return null;
}

function resolveSiteAsset(distDir: string, pathname: string, siteBasePath: string): string | null {
  const direct = resolveBuiltTarget(distDir, pathname);
  if (direct) return direct;
  if (siteBasePath && pathname.startsWith(`${siteBasePath}/`)) {
    return resolveBuiltTarget(distDir, pathname.slice(siteBasePath.length));
  }
  return null;
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function normalizeRoute(pathname: string): string {
  if (pathname === "/" || pathname === "") return "/";
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

export interface VerifySiteOptions {
  distDir?: string;
  repoRoot?: string;
}

export interface VerifySummary {
  pages: number;
  internalLinks: number;
  resources: number;
  assets: number;
  games: number;
  mods: number;
  payloads: number;
  errors: number;
}

export interface VerifyReport {
  ok: boolean;
  errors: string[];
  summary: VerifySummary;
}

interface CatalogPayloadShape {
  url: string;
  sha256: string;
  size: number;
}

interface CatalogModShape {
  id?: string;
  payload?: CatalogPayloadShape;
}

interface CatalogGameShape {
  id?: string;
  mods?: CatalogModShape[];
}

interface ParsedCatalog {
  siteOrigin: string;
  siteBasePath: string;
  siteBase: string;
  games: CatalogGameShape[];
}

function parseCatalogJson(raw: unknown, label: string, errors: string[]): ParsedCatalog | null {
  if (!isRecord(raw)) {
    errors.push(`${label}: catalog root must be a JSON object`);
    return null;
  }
  if (raw.schema_version !== 1) {
    errors.push(`${label}: unsupported schema_version ${JSON.stringify(raw.schema_version)}`);
  }
  const siteUrlRaw = typeof raw.site_url === "string" ? raw.site_url.trim() : "";
  let siteOrigin = "";
  let siteBasePath = "";
  let siteBase = "";
  try {
    const parsed = new URL(siteUrlRaw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      errors.push(`${label}: site_url must be http(s): ${siteUrlRaw}`);
    } else if (parsed.search.length > 0 || parsed.hash.length > 0) {
      errors.push(`${label}: site_url must not contain query or fragment: ${siteUrlRaw}`);
    } else {
      siteOrigin = parsed.origin;
      siteBasePath = parsed.pathname.replace(/\/+$/, "");
      siteBase = `${siteOrigin}${siteBasePath}`;
    }
  } catch {
    errors.push(`${label}: invalid site_url: ${JSON.stringify(raw.site_url)}`);
  }
  if (!Array.isArray(raw.games)) {
    errors.push(`${label}: games must be an array`);
    return null;
  }
  if (siteOrigin === "") return null;
  return {
    siteOrigin,
    siteBasePath,
    siteBase,
    games: raw.games as CatalogGameShape[],
  };
}

interface PageContext {
  distDir: string;
  siteOrigin?: string;
  siteBasePath: string;
  idCache: Map<string, Set<string>>;
  errors: string[];
  summary: VerifySummary;
}

function getElementIds(filePath: string, cache: Map<string, Set<string>>): Set<string> {
  const cached = cache.get(filePath);
  if (cached) return cached;
  const html = readFileSync(filePath, "utf8");
  const { document } = parseHTML(html);
  const ids = new Set<string>();
  for (const element of document.querySelectorAll("[id]")) {
    const id = element.getAttribute("id");
    if (id) ids.add(id);
  }
  cache.set(filePath, ids);
  return ids;
}

function verifyRequestForm(html: string, errors: string[]): void {
  const { document } = parseHTML(html);
  const form = document.querySelector("form#request-form") ?? document.querySelector("form");
  if (!form) {
    errors.push("requests: missing request form");
    return;
  }
  const action = (form.getAttribute("action") ?? "").trim();
  if (action !== "" && action !== "#") {
    errors.push(`requests: request form must not post to a backend (action="${action}")`);
  }
  const fieldNames = ["gameTitle", "steamUrl", "notes"] as const;
  for (const name of fieldNames) {
    const field = form.querySelector(`[name="${name}"]`);
    if (!field) {
      errors.push(`requests: missing form field "${name}"`);
      continue;
    }
    const id = field.getAttribute("id");
    if (!id) {
      errors.push(`requests: form field "${name}" has no id for its label`);
    } else {
      const label = form.querySelector(`label[for="${id}"]`);
      if (!label || (label.textContent ?? "").trim().length === 0) {
        errors.push(`requests: form field "${name}" has no visible label`);
      }
    }
  }
  const fallbackLink = Array.from(document.querySelectorAll("a[href]")).find((anchor) => {
    const href = anchor.getAttribute("href") ?? "";
    return (
      href.includes("github.com/RemiZlatinis/ellinify/issues/new") &&
      href.includes("template=game-request.yml")
    );
  });
  if (!fallbackLink) {
    errors.push("requests: missing fallback GitHub issue template link");
  }
  if (!html.includes('aria-live="polite"')) {
    errors.push("requests: missing aria-live status region");
  }
  if (!/<noscript[\s>]/i.test(html)) {
    errors.push("requests: missing <noscript> fallback");
  }
  if (!html.includes("Δεν υπόσχεται κάθε αίτημα")) {
    errors.push("requests: missing «Δεν υπόσχεται κάθε αίτημα» note");
  }
}

function verifyPage(ctx: PageContext, route: string, file: string, html: string): void {
  const { document } = parseHTML(html);
  const meta = extractHtmlMeta(html);
  const err = (message: string) => ctx.errors.push(`[${file}] ${message}`);

  if (meta.lang.toLowerCase() !== "el") err(`expected <html lang="el">, got ${JSON.stringify(meta.lang)}`);
  if (meta.title.length === 0) err("missing <title>");
  if (meta.description.length === 0) err("missing meta description");
  if (meta.ogTitle.length === 0) err("missing meta og:title");

  let canonicalUrl: URL | null = null;
  try {
    canonicalUrl = new URL(meta.canonical);
    if (canonicalUrl.protocol !== "http:" && canonicalUrl.protocol !== "https:") {
      err(`canonical must be http(s): ${meta.canonical}`);
    } else if (ctx.siteOrigin && canonicalUrl.origin !== ctx.siteOrigin) {
      err(`canonical origin ${canonicalUrl.origin} does not match catalog site_url ${ctx.siteOrigin}`);
    }
  } catch {
    err(`missing or invalid canonical URL: ${JSON.stringify(meta.canonical)}`);
  }
  void canonicalUrl;

  let ogImageUrl: URL | null = null;
  try {
    ogImageUrl = new URL(meta.ogImage);
    if (ogImageUrl.protocol !== "http:" && ogImageUrl.protocol !== "https:") {
      err(`og:image must be http(s): ${meta.ogImage}`);
      ogImageUrl = null;
    } else if (ctx.siteOrigin && ogImageUrl.origin !== ctx.siteOrigin) {
      err(`og:image origin ${ogImageUrl.origin} does not match catalog site_url ${ctx.siteOrigin}`);
      ogImageUrl = null;
    }
  } catch {
    err(`missing or invalid og:image URL: ${JSON.stringify(meta.ogImage)}`);
  }
  if (ogImageUrl) {
    const target = resolveSiteAsset(ctx.distDir, ogImageUrl.pathname, ctx.siteBasePath);
    if (!target) err(`og:image does not exist in dist: ${ogImageUrl.pathname}`);
  }

  if (!meta.hasMain) err("missing <main> landmark");
  if (!meta.hasHeader) err("missing <header> landmark");
  if (!meta.hasFooter) err("missing <footer> landmark");
  if (!meta.skipHref) {
    err("missing skip link");
  } else if (!meta.skipHref.startsWith("#")) {
    err(`skip link should target an in-page anchor, got ${JSON.stringify(meta.skipHref)}`);
  } else {
    const targetId = meta.skipHref.slice(1);
    const hasId = Boolean(targetId && document.getElementById(targetId));
    if (!hasId) err(`skip link target ${meta.skipHref} not found`);
  }
  if (meta.bodyText.length === 0) err("empty main content");

  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern.test(html)) {
      err(`placeholder token found: ${pattern.source}`);
    }
  }

  const links = extractHtmlLinks(html);
  const pageRoutesLinked = new Set<string>();
  const anchorLinks: HtmlLink[] = [];

  for (const link of links) {
    const resolved = classifyHref(link.value, route, ctx.siteOrigin);
    if (resolved.kind === "empty") {
      err(`empty ${link.tag}[${link.attribute}]`);
      continue;
    }
    if (resolved.kind === "dangerous") {
      err(`unsafe ${link.tag}[${link.attribute}]: ${link.value}`);
      continue;
    }
    if (resolved.kind === "ignored") continue;
    if (resolved.kind === "external") {
      if (link.resource) err(`external resource not allowed: ${link.value}`);
      else if (link.tag === "a") anchorLinks.push(link);
      continue;
    }

    const pathname = resolved.pathname ?? "/";
    const targetFile = resolveBuiltTarget(ctx.distDir, pathname);
    if (!targetFile) {
      err(`broken internal ${link.tag}[${link.attribute}]: ${link.value}`);
      continue;
    }

    if (link.resource) {
      ctx.summary.resources += 1;
    } else {
      ctx.summary.internalLinks += 1;
      pageRoutesLinked.add(normalizeRoute(pathname));
      if (link.tag === "a") anchorLinks.push(link);
    }

    if (resolved.fragment && targetFile.endsWith(".html")) {
      const ids = getElementIds(targetFile, ctx.idCache);
      if (!ids.has(resolved.fragment)) {
        err(`broken fragment ${link.value} (missing #${resolved.fragment})`);
      }
    }
  }

  for (const known of KNOWN_ROUTES) {
    if (!pageRoutesLinked.has(known)) {
      err(`missing navigation link to ${known}`);
    }
  }

  if (file === "index.html") {
    const downloadLinks = anchorLinks.filter((link) => /^Λήψη για (Windows|Linux)/i.test(link.text ?? ""));
    if (downloadLinks.length < 2) {
      err("expected at least two download links («Λήψη για Windows», «Λήψη για Linux»)");
    }
  }

  if (file === "requests/index.html") {
    verifyRequestForm(html, ctx.errors);
  }
}

export function verifySite(options: VerifySiteOptions = {}): VerifyReport {
  const errors: string[] = [];
  const summary: VerifySummary = {
    pages: 0,
    internalLinks: 0,
    resources: 0,
    assets: 0,
    games: 0,
    mods: 0,
    payloads: 0,
    errors: 0,
  };
  const distDir = resolve(options.distDir ?? DEFAULT_DIST_DIR);
  const repoRoot = resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);

  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    errors.push(`dist directory not found: ${distDir}`);
    summary.errors = errors.length;
    return { ok: false, errors, summary };
  }

  for (const asset of REQUIRED_ASSETS) {
    const assetPath = join(distDir, asset);
    if (!existsSync(assetPath) || !statSync(assetPath).isFile()) {
      errors.push(`missing required file: ${asset}`);
      continue;
    }
    summary.assets += 1;
    if (asset === "robots.txt") {
      const robots = readFileSync(assetPath, "utf8");
      if (!/user-agent:\s*\*/i.test(robots) || !/allow:\s*\//i.test(robots)) {
        errors.push("robots.txt must contain «User-agent: *» and «Allow: /»");
      }
      if (!/sitemap:\s*https?:\/\//i.test(robots)) {
        errors.push("robots.txt must point to an absolute Sitemap URL");
      }
    }
    if (asset === "sitemap.xml") {
      const sitemap = readFileSync(assetPath, "utf8");
      for (const route of ["/", "/games/", "/download/", "/safety/", "/requests/", "/credits/"]) {
        if (!sitemap.includes(`<loc>`) || !new RegExp(`<loc>https?://[^<]+${route.replace(/\//g, "\\/")}</loc>`).test(sitemap)) {
          errors.push(`sitemap.xml is missing route ${route}`);
        }
      }
    }
  }

  let catalog: ParsedCatalog | null = null;
  const distCatalog = join(distDir, "catalog", "v1", "catalog.json");
  const repoCatalog = join(repoRoot, "dist", "catalog", "v1", "catalog.json");

  if (!existsSync(distCatalog) || !statSync(distCatalog).isFile()) {
    errors.push("missing required file: catalog/v1/catalog.json");
  } else {
    let catalogBytes: Buffer | null = null;
    try {
      catalogBytes = readFileSync(distCatalog);
    } catch (error) {
      errors.push(`could not read catalog/v1/catalog.json: ${String(error)}`);
    }
    if (catalogBytes) {
      if (!existsSync(repoCatalog) || !statSync(repoCatalog).isFile()) {
        errors.push("missing built catalog at dist/catalog/v1/catalog.json (run catalog:build first)");
      } else {
        const builtBytes = readFileSync(repoCatalog);
        if (!catalogBytes.equals(builtBytes)) {
          errors.push(
            "catalog/v1/catalog.json in website/dist does not match dist/catalog/v1/catalog.json",
          );
        }
      }
      let parsedRaw: unknown;
      try {
        parsedRaw = JSON.parse(catalogBytes.toString("utf8"));
      } catch (error) {
        errors.push(`catalog/v1/catalog.json is not valid JSON: ${String(error)}`);
      }
      if (parsedRaw !== undefined) {
        catalog = parseCatalogJson(parsedRaw, "catalog/v1/catalog.json", errors);
      }
    }
  }

  if (catalog) {
    summary.games = catalog.games.length;
    const seenUrls = new Set<string>();
    for (const game of catalog.games) {
      if (!isRecord(game)) {
        errors.push("catalog: game entry is not an object");
        continue;
      }
      const mods = Array.isArray(game.mods) ? game.mods : [];
      summary.mods += mods.length;
      for (const mod of mods) {
        if (!isRecord(mod)) {
          errors.push("catalog: mod entry is not an object");
          continue;
        }
        const gameId = typeof game.id === "string" ? game.id : "(unknown game)";
        const modId = typeof mod.id === "string" ? mod.id : "(unknown mod)";
        const label = `catalog ${gameId}/${modId} payload`;
        const payload = mod.payload;
        if (!isRecord(payload)) {
          errors.push(`${label}: missing payload object`);
          continue;
        }
        const urlValue = typeof payload.url === "string" ? payload.url : "";
        const sha = typeof payload.sha256 === "string" ? payload.sha256 : "";
        const size = typeof payload.size === "number" ? payload.size : Number.NaN;
        if (!/^[0-9a-f]{64}$/.test(sha)) errors.push(`${label}: invalid sha256 ${JSON.stringify(sha)}`);
        if (!Number.isInteger(size) || size < 0) {
          errors.push(`${label}: invalid size ${JSON.stringify(payload.size)}`);
        }
        let url: URL | null = null;
        try {
          url = new URL(urlValue);
        } catch {
          errors.push(`${label}: invalid url ${JSON.stringify(urlValue)}`);
          continue;
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") {
          errors.push(`${label}: url must be http(s): ${urlValue}`);
          continue;
        }
        if (url.search.length > 0 || url.hash.length > 0) {
          errors.push(`${label}: url must not contain query or fragment: ${urlValue}`);
          continue;
        }
        const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
        const lastRaw = segments[segments.length - 1] ?? "";
        if (segments.length < 2 || lastRaw.length === 0 || url.pathname.endsWith("/")) {
          errors.push(`${label}: url must be http(s) ending with /<archive>, got ${urlValue}`);
          continue;
        }
        let archive: string;
        try {
          archive = decodeURIComponent(lastRaw);
        } catch {
          errors.push(`${label}: invalid percent-encoding in ${url.pathname}`);
          continue;
        }
        if (
          archive.length === 0 ||
          archive.includes("/") ||
          archive.includes("\\") ||
          archive.includes("..") ||
          archive === "."
        ) {
          errors.push(`${label}: invalid archive name in ${urlValue}`);
          continue;
        }
        if (seenUrls.has(urlValue)) {
          errors.push(`${label}: duplicate payload url ${urlValue}`);
        }
        seenUrls.add(urlValue);

        const archivePath = join(distDir, "downloads", archive);
        if (!existsSync(archivePath) || !statSync(archivePath).isFile()) {
          errors.push(`${label}: missing download file downloads/${archive}`);
          continue;
        }
        summary.payloads += 1;
        const actualSize = statSync(archivePath).size;
        if (Number.isInteger(size) && actualSize !== size) {
          errors.push(`${label}: size mismatch for downloads/${archive} (catalog=${size}, file=${actualSize})`);
        }
        const actualSha = sha256File(archivePath);
        if (/^[0-9a-f]{64}$/.test(sha) && actualSha !== sha) {
          errors.push(
            `${label}: sha256 mismatch for downloads/${archive} (catalog=${sha}, file=${actualSha})`,
          );
        }
      }
    }
  }

  const ctx: PageContext = {
    distDir,
    siteOrigin: catalog?.siteOrigin,
    siteBasePath: catalog?.siteBasePath ?? "",
    idCache: new Map(),
    errors,
    summary,
  };

  for (const page of REQUIRED_PAGES) {
    const pagePath = join(distDir, page.file);
    if (!existsSync(pagePath) || !statSync(pagePath).isFile()) {
      errors.push(`missing required page: ${page.file} (route ${page.route})`);
      continue;
    }
    summary.pages += 1;
    const html = readFileSync(pagePath, "utf8");
    verifyPage(ctx, page.route, page.file, html);
  }

  summary.errors = errors.length;
  return { ok: errors.length === 0, errors, summary };
}

if (import.meta.main) {
  const report = verifySite();
  if (!report.ok) {
    console.error(`verify_site failed: ${report.errors.length} error(s)`);
    for (const error of report.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(
    `verify_site ok: ${report.summary.pages} pages, ${report.summary.internalLinks} internal links, ${report.summary.resources} local resources, ${report.summary.assets} assets, ${report.summary.games} games / ${report.summary.mods} mods, ${report.summary.payloads} payloads verified (sha256 + size)`,
  );
}
