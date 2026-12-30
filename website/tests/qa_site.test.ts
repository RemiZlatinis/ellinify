import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  buildIssueBody,
  buildIssueTitle,
  buildIssueUrl,
  isValidSteamUrl,
  validateRequestForm,
} from "../src/scripts/requests.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const repoRoot = resolve(websiteRoot, "..");
const dist = join(websiteRoot, "dist");
const readDist = (rel: string) => readFileSync(join(dist, rel), "utf8");

const PAGES = [
  "index.html",
  "games/index.html",
  "download/index.html",
  "safety/index.html",
  "requests/index.html",
  "credits/index.html",
  "404.html",
];

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

describe("QA: website request URL encoding and validation", () => {
  test("hostile title/notes are fully percent-encoded into query params", () => {
    const title = 'Batman <script>alert("x")</script> & ? #';
    const notes = "Γραμμή 1\r\nΓραμμή 2 <img src=x onerror=alert(1)> & ?=#";
    const url = buildIssueUrl({
      gameTitle: title,
      steamUrl: "https://store.steampowered.com/app/2100/",
      notes,
    });
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      "https://github.com/RemiZlatinis/ellinify/issues/new",
    );
    expect(parsed.searchParams.get("title")).toBe(buildIssueTitle({ gameTitle: title, steamUrl: "" }));
    expect(parsed.searchParams.get("body")).toBe(
      buildIssueBody({
        gameTitle: title,
        steamUrl: "https://store.steampowered.com/app/2100/",
        notes,
      }),
    );
    // Raw URL must not carry unescaped HTML, quotes, spaces or fragments.
    const rawQuery = url.slice(url.indexOf("?") + 1);
    expect(rawQuery).not.toMatch(/[<>"'\s#]/);
    expect(url).not.toContain("alert(");
  });

  test("rejects non-Steam, userinfo, javascript and spoofed-host links", () => {
    for (const bad of [
      "",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "https://evil.example/app/1",
      "https://steampowered.com.evil.example/app/1",
      "https://store.steampowered.com@evil.example/app/1",
      "https://user:pass@store.steampowered.com/app/1",
      "http://store.steampowered.com/app/1/",
      "https://store.steampowered.com/",
      "https://store.steampowered.com/app/1 extra",
    ]) {
      expect(isValidSteamUrl(bad), bad).toBe(false);
    }
    expect(isValidSteamUrl("https://store.steampowered.com/app/356190/Shadow_of_War/")).toBe(true);
    const result = validateRequestForm({
      gameTitle: "Test",
      steamUrl: "javascript:alert(1)",
      notes: "",
    });
    expect(result.ok).toBe(false);
    expect(result.errors.steamUrl).toBeTruthy();
  });
});

describe("QA: built site independent checks", () => {
  test("required pages exist with Greek lang, landmarks and skip link", () => {
    for (const page of PAGES) {
      const path = join(dist, page);
      expect(existsSync(path), page).toBe(true);
      const html = readFileSync(path, "utf8");
      expect(html, page).toMatch(/<html[^>]*\blang="el"/);
      expect(html, page).toContain('class="skip-link"');
      expect(html, page).toContain("<main");
      expect(html, page).toContain("<footer");
      expect(html, page).not.toMatch(/\{\{|\[object Object\]|TODO:/);
    }
  });

  test("no external scripts, styles or CDN fonts are loaded by built pages", () => {
    for (const page of PAGES) {
      const html = readDist(page);
      const externalScript = /<script[^>]*\bsrc=["']https?:\/\//i;
      const externalStyle = /<link[^>]*rel=["']stylesheet["'][^>]*href=["']https?:\/\//i;
      const importHttp = /@import\s+(?:url\()?["']?https?:\/\//i;
      expect(html, page).not.toMatch(externalScript);
      expect(html, page).not.toMatch(externalStyle);
      expect(html, page).not.toMatch(importHttp);
      for (const match of html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/gi)) {
        const src = match[1]!;
        if (src.startsWith("/")) {
          expect(existsSync(join(dist, src.slice(1))), `${page}: ${src}`).toBe(true);
        }
      }
    }
  });

  test("catalog downloads match catalog sha256/size and catalog copies agree", () => {
    const catalogBytes = readFileSync(join(dist, "catalog/v1/catalog.json"));
    const repoCatalog = readFileSync(join(repoRoot, "dist/catalog/v1/catalog.json"));
    expect(sha256Hex(catalogBytes)).toBe(sha256Hex(repoCatalog));

    const catalog = JSON.parse(catalogBytes.toString("utf8")) as {
      schema_version: number;
      games: Array<{
        mods: Array<{
          version: string;
          payload: {
            url: string;
            sha256: string;
            size: number;
            files: Array<{ name: string; sha256: string; size: number }>;
          };
        }>;
      }>;
    };
    expect(catalog.schema_version).toBe(1);
    let payloads = 0;
    for (const game of catalog.games) {
      for (const mod of game.mods) {
        const payload = mod.payload;
        const url = new URL(payload.url);
        expect(["http:", "https:"]).toContain(url.protocol);
        const archive = url.pathname.split("/").pop()!;
        expect(url.pathname.endsWith(`/${archive}`)).toBe(true);
        expect(archive.endsWith(".zip")).toBe(true);
        expect(payload.url.startsWith("https://github.com/RemiZlatinis/")).toBe(true);
        expect(payload.url).toContain(`/releases/download/v${mod.version}/`);
        expect(archive).toContain(`-${mod.version}.zip`);
        const filePath = join(dist, "downloads", archive);
        expect(existsSync(filePath), archive).toBe(true);
        const bytes = readFileSync(filePath);
        expect(bytes.length).toBe(payload.size);
        expect(sha256Hex(bytes)).toBe(payload.sha256);
        for (const file of payload.files) {
          expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
          expect(file.size).toBeGreaterThan(0);
        }
        payloads += 1;
      }
    }
    expect(payloads).toBe(2);
    // Downloaded zips are actually zip archives (PK\x03\x04).
    for (const entry of readdirSync(join(dist, "downloads"))) {
      if (entry.endsWith(".zip")) {
        const bytes = readFileSync(join(dist, "downloads", entry));
        expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
      }
    }
  });

  test("requests page has a working form with Greek labels and noscript fallback", () => {
    const html = readDist("requests/index.html");
    expect(html).toContain("<form");
    expect(html).toMatch(/<(input|textarea)[^>]*name="(gameTitle|steamUrl|notes)"/);
    expect(html).toContain("<noscript>");
    expect(html).toContain("steampowered.com");
    expect(html).toContain("github.com/RemiZlatinis/ellinify/issues");
    // Client script is inline/local only.
    expect(html).not.toMatch(/<script[^>]*src=["']https?:/i);
  });

  test("issue template YAML parses and requires game title/steam link", () => {
    const raw = readFileSync(
      join(repoRoot, ".github/ISSUE_TEMPLATE/game-request.yml"),
      "utf8",
    );
    const template = parseYaml(raw) as {
      name?: string;
      description?: string;
      body?: Array<{
        type?: string;
        id?: string;
        attributes?: { label?: string; options?: unknown[] };
        validations?: { required?: boolean };
      }>;
    };
    expect(template.name).toBeTruthy();
    expect(template.description).toBeTruthy();
    const fields = new Map((template.body ?? []).map((item) => [item.id, item]));
    expect(fields.get("game-title")?.validations?.required).toBe(true);
    expect(fields.get("steam-link")?.validations?.required).toBe(true);
    const checkboxes = template.body?.find((item) => item.type === "checkboxes");
    expect(Array.isArray(checkboxes?.attributes?.options)).toBe(true);
    expect(checkboxes?.attributes?.options?.length).toBeGreaterThanOrEqual(3);
    // Notes/placeholders example URLs must not point to a placeholder domain.
    expect(raw).not.toContain("ellinify.example");
  });

  test("credits page and notices cover third-party attributions", () => {
    const html = readDist("credits/index.html");
    for (const needle of [
      "DejaVu",
      "Bitstream Vera",
      "Monolith",
      "Warner Bros",
      "Valve",
      "Commissioner",
      "GFS Didot",
      "MIT",
    ]) {
      expect(html, needle).toContain(needle);
    }
    const notices = readFileSync(join(repoRoot, "THIRD_PARTY_NOTICES.md"), "utf8");
    expect(notices).toContain("Bitstream Vera Fonts License");
    expect(notices).toContain("SIL Open Font License");
    expect(notices).toMatch(/Korean fan patch/i);
    // Repository code license file is MIT.
    expect(readFileSync(join(repoRoot, "LICENSE"), "utf8")).toContain("MIT License");
  });

  test("no secrets or obvious placeholder tokens in built site", () => {
    const files = [
      ...PAGES,
      "robots.txt",
    ];
    for (const rel of files) {
      const text = readDist(rel);
      expect(text, rel).not.toMatch(/ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/);
      expect(text, rel).not.toContain("TODO:");
    }
    expect(readDist("robots.txt").trim().length).toBeGreaterThan(0);
  });
});
