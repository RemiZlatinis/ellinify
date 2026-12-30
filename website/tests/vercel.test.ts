import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "..", "..");
const vercel = JSON.parse(readFileSync(join(repoRoot, "vercel.json"), "utf8")) as {
  buildCommand: string;
  outputDirectory: string;
  installCommand: string;
  headers: { source: string; headers: { key: string; value: string }[] }[];
  redirects: { source: string; destination: string; permanent: boolean }[];
};
const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
  packageManager?: string;
  scripts?: Record<string, string>;
};

describe("Vercel deployment config", () => {
  test("builds the static Astro site from the monorepo root", () => {
    expect(vercel.buildCommand).toBe("bun run site:build");
    expect(vercel.outputDirectory).toBe("website/dist");
    expect(vercel.installCommand).toBe("bun install --frozen-lockfile");
    expect(pkg.scripts?.["site:build"]).toBeDefined();
    expect(pkg.packageManager).toBe("bun@1.4.3");
  });

  test("sets caching and security headers", () => {
    const bySource = new Map(vercel.headers.map((entry) => [entry.source, entry.headers]));
    const global = bySource.get("/(.*)") ?? [];
    expect(global.map((h) => h.key)).toEqual(
      expect.arrayContaining([
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "Permissions-Policy",
      ]),
    );
    expect(bySource.get("/_astro/(.*)")?.some((h) => h.value.includes("immutable"))).toBe(true);
    expect(bySource.get("/catalog/(.*)")?.some((h) => h.value.includes("must-revalidate"))).toBe(
      true,
    );
    expect(bySource.get("/downloads/(.*)")?.some((h) => h.value.includes("immutable"))).toBe(true);
  });

  test("redirects legacy/short links", () => {
    const redirects = new Map(vercel.redirects.map((r) => [r.source, r]));
    expect(redirects.get("/download")?.destination).toBe("/#download");
    expect(redirects.get("/github")?.destination).toBe("https://github.com/RemiZlatinis/ellinify");
    expect(redirects.get("/mods")?.destination).toBe("/games/");
  });
});
