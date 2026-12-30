import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildParityCatalog,
  compareManifestSemantics,
  compareSnapshots,
  compareTreesAcrossInstallers,
  snapshotTree,
  SOM_MOD_ROOT,
  SOW_MOD_ROOT,
} from "./lib.ts";

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "ellinify-parity-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manifest_version: 1,
    tool: "ellinify",
    app_version: "0.1.0",
    game_id: "shadow-of-mordor-goty",
    mod_id: "greek-el",
    mod_version: "0.2.0",
    recipe_kind: "overlay",
    style: "full",
    status: "installed",
    created_at: "2026-12-29T00:00:01Z",
    updated_at: "2026-12-29T00:00:02Z",
    game_dir: "/tmp/one",
    archcfg: {
      path: "x64/default.archcfg",
      line: "..\\el_overlay",
      original_sha256: "a".repeat(64),
      original_size: 10,
      installed_sha256: "b".repeat(64),
      installed_size: 18,
      strategy: "append_end",
    },
    backed_up: [
      {
        path: "x64/default.archcfg",
        backup: "files/x64/default.archcfg",
        sha256: "a".repeat(64),
        size: 10,
      },
    ],
    payloads: { "globalresources_en.embb": { sha256: "c".repeat(64), size: 7 } },
    created: [
      {
        path: "el_overlay/globalbundles/globalresources_en.embb",
        payload: "globalresources_en.embb",
        sha256: "c".repeat(64),
        size: 7,
      },
    ],
    archives: [],
    loose: [],
    ...overrides,
  };
}

describe("parity helpers", () => {
  test("builds and schema-validates a file:// payload catalog for both games", () => {
    withTempDir((dir) => {
      const catalog = buildParityCatalog(dir);
      expect(catalog.validationErrors).toEqual([]);
      const raw = JSON.parse(readFileSync(catalog.catalogFile, "utf8")) as {
        games: Array<{
          id: string;
          mods: Array<{
            version: string;
            payload: { url: string };
            recipe: { styles: Array<{ id: string; files: unknown[] }> };
          }>;
        }>;
      };
      expect(raw.games.map((game) => game.id)).toEqual([
        "shadow-of-mordor-goty",
        "shadow-of-war",
      ]);
      for (const game of raw.games) {
        const mod = game.mods[0]!;
        const sourceMod = JSON.parse(
          readFileSync(
            join(import.meta.dir, "..", "..", "catalog", "mods", game.id, "greek-el.json"),
            "utf8",
          ),
        ) as { version: string };
        expect(mod.version).toBe(sourceMod.version);
        expect(mod.payload.url.startsWith("file://")).toBe(true);
        expect(mod.payload.url).toContain("catalog/payloads/shadow-of-");
        expect(mod.recipe.styles.map((style) => style.id)).toEqual(["full", "subtitles"]);
        for (const style of mod.recipe.styles) {
          expect(style.files.length).toBeGreaterThan(0);
        }
      }
    });
  });

  test("legacy reference roots point at the independent v0.2.0 mod repositories", () => {
    expect(SOM_MOD_ROOT.endsWith("shadow-of-mordor-greek-language-pack")).toBe(true);
    expect(SOW_MOD_ROOT.endsWith("shadow-of-war-greek-language-pack")).toBe(true);
  });

  test("snapshot comparison detects identical trees and byte changes", () => {
    withTempDir((dir) => {
      const a = join(dir, "a");
      const b = join(dir, "b");
      writeFile(join(a, "x64/default.archcfg"), "one\r\n");
      writeFile(join(a, "el_overlay/file.bin"), "payload");
      writeFile(join(b, "x64/default.archcfg"), "one\r\n");
      writeFile(join(b, "el_overlay/file.bin"), "payload");
      const snapA = snapshotTree(a);
      const snapB = snapshotTree(b);
      expect(compareSnapshots(snapA, snapB)).toEqual([]);
      writeFile(join(b, "el_overlay/file.bin"), "changed");
      const diffs = compareSnapshots(snapshotTree(b), snapA);
      expect(diffs.some((diff) => diff.includes("file differs") && diff.includes("file.bin"))).toBe(
        true,
      );
    });
  });

  test("manifest semantic comparison ignores timestamps/tool paths but catches field changes", () => {
    const legacy: Record<string, unknown> = {
      ...manifest(),
      tool: "shadow-of-mordor-greek",
      package_version: "0.2.0",
      mode: "overlay",
      style: "subtitles",
      game_dir: "/tmp/legacy",
      font_overlay_rels: ["el_overlay/interface/bundles/gfx/font_latin.embb"],
      overlay_files: {
        "el_overlay/globalbundles/globalresources_en.embb": "globalresources_en.subtitles.embb",
      },
      archcfg: {
        path: "x64/default.archcfg",
        line: "..\\el_overlay",
        original_sha256: "a".repeat(64),
        original_size: 10,
        installed_sha256: "b".repeat(64),
        installed_size: 18,
        line_added: true,
      },
    };
    delete legacy.recipe_kind;
    delete legacy.app_version;
    delete legacy.game_id;
    delete legacy.mod_id;
    delete legacy.mod_version;
    const newer = manifest({ style: "subtitles" });
    const equal = compareManifestSemantics(legacy, newer);
    expect(equal.diffs).toEqual([]);
    expect(equal.notes.length).toBeGreaterThan(0);

    const changed = manifest({
      style: "subtitles",
      archcfg: {
        path: "x64/default.archcfg",
        line: "..\\el_overlay",
        original_sha256: "a".repeat(64),
        original_size: 10,
        installed_sha256: "d".repeat(64),
        installed_size: 18,
        strategy: "append_end",
      },
    });
    const diff = compareManifestSemantics(legacy, changed);
    expect(diff.diffs.some((item) => item.startsWith("manifest.archcfg differs"))).toBe(true);

    const wrongStyle = manifest({ style: "full" });
    const styleDiff = compareManifestSemantics(legacy, wrongStyle);
    expect(styleDiff.diffs.some((item) => item.startsWith("manifest.style differs"))).toBe(true);
  });

  test("legacy v0.1 manifests without style compare as full", () => {
    const legacyV1: Record<string, unknown> = { ...manifest(), mode: "overlay" };
    delete legacyV1.recipe_kind;
    delete legacyV1.style;
    delete legacyV1.app_version;
    delete legacyV1.game_id;
    delete legacyV1.mod_id;
    delete legacyV1.mod_version;
    legacyV1.tool = "shadow-of-mordor-greek";
    const newer = manifest({ style: "full" });
    const equal = compareManifestSemantics(legacyV1, newer);
    expect(equal.diffs).toEqual([]);
    const fullLegacy = { ...legacyV1, style: "full" };
    const mismatch = manifest({ style: "subtitles" });
    expect(compareManifestSemantics(fullLegacy, mismatch).diffs).toHaveLength(1);
  });

  test("cross-installer tree comparison normalizes backup dir name and manifest semantics", () => {
    withTempDir((dir) => {
      const legacyRoot = join(dir, "legacy");
      const newRoot = join(dir, "new");
      for (const root of [legacyRoot, newRoot]) {
        writeFile(join(root, "x64/default.archcfg"), "installed\r\n");
        writeFile(join(root, "el_overlay/a.bin"), "payload");
      }
      writeFile(join(legacyRoot, "_greek_mod_backup/files/x64/default.archcfg"), "stock\r\n");
      writeFile(join(newRoot, "_ellinify_backup/files/x64/default.archcfg"), "stock\r\n");
      const legacyManifest = {
        ...manifest(),
        tool: "shadow-of-mordor-greek",
        mode: "overlay",
        package_version: "0.1.0",
      };
      delete (legacyManifest as Record<string, unknown>).recipe_kind;
      const newManifest = manifest();
      writeFile(
        join(legacyRoot, "_greek_mod_backup/manifest.json"),
        JSON.stringify(legacyManifest),
      );
      writeFile(join(newRoot, "_ellinify_backup/manifest.json"), JSON.stringify(newManifest));
      const result = compareTreesAcrossInstallers(legacyRoot, newRoot);
      expect(result.diffs).toEqual([]);

      writeFile(join(newRoot, "el_overlay/extra.bin"), "foreign");
      const withExtra = compareTreesAcrossInstallers(legacyRoot, newRoot);
      expect(withExtra.diffs.some((diff) => diff.includes("extra file"))).toBe(true);
    });
  });
});
