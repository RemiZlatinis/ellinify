import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { describe, expect, test } from "bun:test";
import { makeFixtures } from "./make_fixtures.ts";

interface LegacyFixtureManifest {
  archcfg: {
    original_sha256: string;
    installed_sha256: string;
  };
  backed_up: Array<{
    path: string;
    sha256: string;
    size: number;
  }>;
  created: Array<{
    path: string;
    sha256: string;
    size: number;
  }>;
}

function withTempDir<T>(fn: (dir: string) => T): T {
  const parent = join(tmpdir(), "opencode");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "ellinify-fixtures-refine-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertCrlf(bytes: Uint8Array): void {
  const text = new TextDecoder().decode(bytes);
  expect(text.endsWith("\r\n")).toBe(true);
  expect(text.replace(/\r\n/g, "")).not.toContain("\n");
}

function ltarPaths(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("LTAR");
  expect(view.getUint32(4, true)).toBe(3);

  const pathSize = view.getUint32(8, true);
  const folderCount = view.getUint32(12, true);
  const fileCount = view.getUint32(16, true);
  const pathTableStart = 48;
  const fileTableStart = pathTableStart + pathSize;
  const folderTableStart = fileTableStart + fileCount * 32;
  const dataStart = folderTableStart + folderCount * 16;
  expect(folderCount).toBe(2);
  expect(dataStart).toBeLessThanOrEqual(bytes.length);

  const readName = (offset: number): string => {
    expect(offset).toBeLessThan(pathSize);
    const start = pathTableStart + offset;
    let end = start;
    while (end < fileTableStart && bytes[end] !== 0) end += 1;
    expect(end).toBeLessThan(fileTableStart);
    return new TextDecoder().decode(bytes.subarray(start, end));
  };
  const rootTable = folderTableStart;
  expect(readName(view.getUint32(rootTable, true))).toBe("");
  expect(view.getInt32(rootTable + 4, true)).toBe(1);
  expect(view.getInt32(rootTable + 12, true)).toBe(0);

  const folderTable = folderTableStart + 16;
  const folderName = readName(view.getUint32(folderTable, true));
  expect(view.getInt32(folderTable + 4, true)).toBe(-1);
  expect(view.getInt32(folderTable + 8, true)).toBe(-1);
  expect(view.getInt32(folderTable + 12, true)).toBe(fileCount);

  const readUint64 = (offset: number): number =>
    view.getUint32(offset, true) + view.getUint32(offset + 4, true) * 0x1_0000_0000;
  const paths: string[] = [];
  for (let index = 0; index < fileCount; index += 1) {
    const tableOffset = fileTableStart + index * 32;
    const name = readName(view.getUint32(tableOffset, true));
    const dataOffset = readUint64(tableOffset + 4);
    const compressedSize = readUint64(tableOffset + 12);
    const size = readUint64(tableOffset + 20);
    expect(dataOffset + compressedSize).toBeLessThanOrEqual(bytes.length);
    expect(view.getUint32(dataOffset, true)).toBe(size);
    expect(view.getUint32(dataOffset + 4, true)).toBe(size);
    paths.push(`${folderName}\\${name}`);
  }
  return paths;
}

function isWithin(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`));
}

function snapshotFiles(root: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  const visit = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile()) {
        snapshot[relative(root, path)] = sha256(readFileSync(path));
      } else {
        throw new Error(`unexpected non-file fixture output: ${path}`);
      }
    }
  };
  visit(root);
  return snapshot;
}

function verifyLegacyFixture(gameDir: string): void {
  const backupDir = join(gameDir, "_greek_mod_backup");
  const manifest = JSON.parse(
    readFileSync(join(backupDir, "manifest.json"), "utf8"),
  ) as LegacyFixtureManifest;
  const backedUp = manifest.backed_up[0];
  if (!backedUp) throw new Error("legacy fixture has no backed-up config");
  const backupBytes = readFileSync(join(backupDir, "files", backedUp.path));
  expect(manifest.archcfg.original_sha256).toBe(sha256(backupBytes));
  expect(backedUp.sha256).toBe(sha256(backupBytes));
  expect(backedUp.size).toBe(backupBytes.length);
  assertCrlf(backupBytes);

  for (const file of manifest.created) {
    const bytes = readFileSync(join(gameDir, file.path));
    expect(file.sha256).toBe(sha256(bytes));
    expect(file.size).toBe(bytes.length);
    expect(isWithin(gameDir, join(gameDir, file.path))).toBe(true);
  }
}

describe("refined fake game fixtures", () => {
  test("creates repeatable SoM archive, SoW, legacy, and CRLF fixtures in a temp dir", () => {
    withTempDir((outDir) => {
      const options = {
        outDir,
        kind: "all" as const,
        legacyInstalled: true,
        otherMod: true,
      };
      const summary = makeFixtures(options);
      const som = summary.games.som;
      const sow = summary.games.sow;
      if (!som || !sow || !som.legacyGameDir || !sow.legacyGameDir) {
        throw new Error("expected SoM/SoW and legacy fixture directories");
      }

      for (const path of [
        summary.catalogFile,
        summary.summaryFile,
        som.gameDir,
        som.legacyGameDir,
        som.otherModGameDir,
        sow.gameDir,
        sow.legacyGameDir,
        sow.otherModGameDir,
      ]) {
        if (path !== null) expect(isWithin(outDir, path)).toBe(true);
      }

      assertCrlf(readFileSync(join(som.gameDir, "x64/default.archcfg")));
      assertCrlf(readFileSync(join(sow.gameDir, "x64/default.archcfg")));
      expect(
        readFileSync(join(sow.gameDir, "x64/default.archcfg"), "utf8"),
      ).toContain("..\\HotChunk.Arch06\r\n");

      const expectedArchiveEntries: Record<string, string[]> = {
        "global.arch05": ["globalbundles\\base_assets.embb"],
        "ui_assets_patch.arch05": ["interface\\ui\\patch.gfx"],
        "hotchunk.arch05": ["globalbundles\\hotchunk.embb"],
        "hotchunk_Patch.arch05": [
          "globalbundles\\globalresources_en.embb",
          "globalbundles\\globalresources_en.bndlxml05",
        ],
        "patch_1.arch05": ["globalbundles\\patch_1.embb"],
        "ui_assets.arch05": [
          "interface\\bundles\\gfx\\font_latin.embb",
          "interface\\bundles\\gfx\\font_latin.bndlxml05",
        ],
      };
      for (const [name, expectedPaths] of Object.entries(expectedArchiveEntries)) {
        const paths = ltarPaths(readFileSync(join(som.gameDir, name)));
        for (const expectedPath of expectedPaths) expect(paths).toContain(expectedPath);
      }

      expect(
        existsSync(join(som.gameDir, "game/globalbundles/globalresources_en.embb")),
      ).toBe(true);

      verifyLegacyFixture(som.legacyGameDir);
      verifyLegacyFixture(sow.legacyGameDir);
      assertCrlf(readFileSync(join(som.otherModGameDir!, "x64/default.archcfg")));
      assertCrlf(readFileSync(join(sow.otherModGameDir!, "x64/default.archcfg")));

      const firstSnapshot = snapshotFiles(outDir);
      writeFileSync(join(som.gameDir, "stale.fixture"), "remove on regeneration");
      makeFixtures(options);
      expect(snapshotFiles(outDir)).toEqual(firstSnapshot);
      expect(existsSync(join(som.gameDir, "stale.fixture"))).toBe(false);
    });
  });
});
