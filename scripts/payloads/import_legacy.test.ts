import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";
import {
  PAYLOAD_SOURCES,
  buildZip,
  importLegacy,
  readLegacyPayloadFiles,
  sha256Hex,
  type PayloadIndex,
  type PayloadSource,
} from "./import_legacy.ts";

const PAYLOADS_DIR = resolve(import.meta.dir, "..", "..", "catalog", "payloads");

function readCommittedIndex(): PayloadIndex {
  return JSON.parse(readFileSync(join(PAYLOADS_DIR, "index.json"), "utf8")) as PayloadIndex;
}

describe("committed legacy payload zips", () => {
  test("payloads directory contains exactly the expected files", () => {
    const expected = ["index.json", ...PAYLOAD_SOURCES.map((source) => source.archive)].sort();
    expect(readdirSync(PAYLOADS_DIR).sort()).toEqual(expected);
  });

  test("index.json matches contract and each zip matches index and legacy hashes", () => {
    const index = readCommittedIndex();
    expect(Object.keys(index).sort()).toEqual(["payloads", "schema_version"]);
    expect(index.schema_version).toBe(1);
    expect(index.payloads.map((payload) => payload.id)).toEqual(
      PAYLOAD_SOURCES.map((source) => source.id),
    );

    for (const source of PAYLOAD_SOURCES) {
      const record = index.payloads.find((payload) => payload.id === source.id);
      expect(record).toBeDefined();
      if (!record) throw new Error(`missing payload record ${source.id}`);

      expect(Object.keys(record).sort()).toEqual([
        "archive",
        "files",
        "id",
        "sha256",
        "size",
      ]);
      expect(record.archive).toBe(source.archive);

      const zipBytes = new Uint8Array(readFileSync(join(PAYLOADS_DIR, record.archive)));
      expect(zipBytes.length).toBe(record.size);
      expect(sha256Hex(zipBytes)).toBe(record.sha256);
      expect(record.sha256).toMatch(/^[0-9a-f]{64}$/);

      const extracted = unzipSync(zipBytes);
      const extractedNames = Object.keys(extracted).sort();
      const expectedFiles = [...source.files].sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      const expectedNames = expectedFiles.map((file) => file.name);

      expect(extractedNames).toEqual(expectedNames);
      for (const name of extractedNames) {
        expect(name).not.toContain("/");
        expect(name).not.toContain("\\");
        expect(name).not.toBe("");
      }

      expect(record.files.map((file) => file.name)).toEqual(expectedNames);
      expect(record.files.map((file) => file.name)).toEqual(
        [...record.files.map((file) => file.name)].sort(),
      );

      for (const expectedFile of expectedFiles) {
        const data = extracted[expectedFile.name];
        expect(data).toBeDefined();
        if (!data) throw new Error(`missing extracted file ${expectedFile.name}`);

        expect(data.length).toBe(expectedFile.size);
        expect(sha256Hex(data)).toBe(expectedFile.sha256);

        const indexFile = record.files.find((file) => file.name === expectedFile.name);
        expect(indexFile).toEqual({
          name: expectedFile.name,
          sha256: expectedFile.sha256,
          size: expectedFile.size,
        });
      }

      const rebuilt = buildZip(
        extractedNames.map((name) => {
          const data = extracted[name];
          if (!data) throw new Error(`missing extracted file ${name}`);
          return { name, data };
        }),
      );
      expect(Buffer.from(rebuilt).equals(Buffer.from(zipBytes))).toBe(true);
    }
  });
});

describe("import helpers", () => {
  test("buildZip is deterministic and sorts entries at archive root", () => {
    const a: Uint8Array[] = [new TextEncoder().encode("alpha"), new TextEncoder().encode("beta")];
    const first = a[0];
    const second = a[1];
    if (!first || !second) throw new Error("missing test data");
    const zip1 = buildZip([
      { name: "b.txt", data: second },
      { name: "a.txt", data: first },
    ]);
    const zip2 = buildZip([
      { name: "a.txt", data: first },
      { name: "b.txt", data: second },
    ]);
    expect(Buffer.from(zip1).equals(Buffer.from(zip2))).toBe(true);
    expect(Object.keys(unzipSync(zip1)).sort()).toEqual(["a.txt", "b.txt"]);
    expect(new TextDecoder().decode(unzipSync(zip1)["a.txt"])).toBe("alpha");
  });

  test("buildZip rejects nested paths and duplicates", () => {
    const data = new Uint8Array([1, 2, 3]);
    expect(() => buildZip([{ name: "dir/file.txt", data }])).toThrow(/flat file names/);
    expect(() => buildZip([{ name: "file.txt", data }, { name: "file.txt", data }])).toThrow(
      /Duplicate/,
    );
  });

  test("readLegacyPayloadFiles fails loudly on missing dir and hash mismatch", () => {
    const root = mkdtempSync(join(tmpdir(), "ellinify-a06-"));
    try {
      const source: PayloadSource = {
        id: "fake",
        archive: "fake.zip",
        legacyPayloadDir: "payload",
        files: [{ name: "data.bin", size: 3, sha256: sha256Hex(new Uint8Array([1, 2, 3])) }],
      };
      expect(() => readLegacyPayloadFiles(root, source)).toThrow(/Legacy payload directory not found/);

      mkdirSync(join(root, "payload"));
      writeFileSync(join(root, "payload", "data.bin"), new Uint8Array([1, 2, 3]));
      expect(readLegacyPayloadFiles(root, source)).toHaveLength(1);

      writeFileSync(join(root, "payload", "data.bin"), new Uint8Array([9, 2, 3]));
      expect(() => readLegacyPayloadFiles(root, source)).toThrow(/sha256 mismatch/);

      const badSize: PayloadSource = {
        ...source,
        files: [{ name: "data.bin", size: 99, sha256: sha256Hex(new Uint8Array([9, 2, 3])) }],
      };
      expect(() => readLegacyPayloadFiles(root, badSize)).toThrow(/size mismatch/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("importLegacy rejects missing legacy dir with clear message", () => {
    expect(() => importLegacy({ legacyDir: "/nonexistent/ellinify-legacy" })).toThrow(
      /Legacy directory not found/,
    );
  });
});
