import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFixtures, parseFixturesArgs } from "./make_fixtures.ts";

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "ellinify-fixtures-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("fixtures:make", () => {
  test("creates fake games, legacy fixtures, and a valid file:// catalog", () => {
    withTempDir((outDir) => {
      const summary = makeFixtures({
        outDir,
        kind: "all",
        legacyInstalled: true,
        otherMod: true,
      });
      expect(existsSync(summary.catalogFile)).toBe(true);
      expect(existsSync(summary.summaryFile)).toBe(true);
      const catalog = JSON.parse(readFileSync(summary.catalogFile, "utf8"));
      expect(catalog.schema_version).toBe(1);
      expect(catalog.games).toHaveLength(2);
      expect(catalog.games[0].id).toBe("shadow-of-mordor-goty");
      expect(catalog.games[0].mods[0].payload.url).toStartWith("file://");
      expect(catalog.games[1].id).toBe("shadow-of-war");
      expect(catalog.games[1].mods[0].payload.url).toStartWith("file://");

      const som = summary.games.som!;
      const sow = summary.games.sow!;
      expect(existsSync(join(som.gameDir, "x64/default.archcfg"))).toBe(true);
      expect(existsSync(join(sow.gameDir, "HotChunk.Arch06"))).toBe(true);
      expect(som.legacyGameDir).not.toBeNull();
      expect(existsSync(join(som.legacyGameDir!, "_greek_mod_backup/manifest.json"))).toBe(true);
      expect(existsSync(join(sow.legacyGameDir!, "_greek_mod_backup/manifest.json"))).toBe(true);
      const legacyConfig = readFileSync(join(sow.legacyGameDir!, "x64/default.archcfg"), "utf8");
      expect(legacyConfig).toContain("..\\el_overlay\r\n");
      expect(existsSync(join(som.otherModGameDir!, "x64/default.archcfg"))).toBe(true);
      expect(readFileSync(join(som.otherModGameDir!, "x64/default.archcfg"), "utf8")).toContain(
        "..\\th\r\n",
      );
      expect(summary.payloads).toHaveLength(2);
      for (const payload of summary.payloads) {
        expect(existsSync(payload.path)).toBe(true);
      }
    });
  });

  test("uses --site-url for payload URLs and supports single-kind output", () => {
    withTempDir((outDir) => {
      const summary = makeFixtures({
        outDir,
        kind: "sow",
        siteUrl: "http://127.0.0.1:8787/",
      });
      expect(summary.siteUrl).toBe("http://127.0.0.1:8787");
      expect(summary.games.som).toBeUndefined();
      expect(summary.games.sow).toBeDefined();
      const catalog = JSON.parse(readFileSync(summary.catalogFile, "utf8"));
      expect(catalog.games).toHaveLength(1);
      expect(catalog.site_url).toBe("http://127.0.0.1:8787");
      const archive = (summary.payloads[0] as { archive: string }).archive;
      expect(catalog.games[0].mods[0].payload.url).toBe(
        `http://127.0.0.1:8787/downloads/${archive}`,
      );
    });
  });

  test("parses CLI args", () => {
    const parsed = parseFixturesArgs([
      "--",
      "--out",
      "/tmp/x",
      "--kind=som",
      "--legacy-som",
      "--other-mod",
    ]);
    expect(parsed.outDir).toBe("/tmp/x");
    expect(parsed.kind).toBe("som");
    expect(parsed.legacySom).toBe(true);
    expect(parsed.otherMod).toBe(true);
    expect(() => parseFixturesArgs([])).toThrow("--out");
    expect(() => parseFixturesArgs(["--out", "/tmp/x", "--kind", "bad"])).toThrow("--kind");
  });
});
