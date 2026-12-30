import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zipSync } from "fflate";
import {
  DEFAULT_INDEX_FILE,
  DEFAULT_OUT_DIR,
  fetchPayloads,
  loadPayloadSources,
  parseFetchArgs,
  serializeIndex,
  sha256Hex,
  verifyZipBytes,
  verifyZipFile,
  type PayloadIndex,
  type PayloadSource,
} from "./fetch.ts";
import { verifyPayloadIndex, verifyPayloads } from "./verify.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const SCHEMA_FILE = join(REPO_ROOT, "catalog", "schema", "payloads.schema.json");
const INDEX_SOURCE = JSON.parse(readFileSync(DEFAULT_INDEX_FILE, "utf8")) as PayloadIndex;
const PAYLOAD_SOURCES = loadPayloadSources(REPO_ROOT);

function fixtureSource(): { source: PayloadSource; zip: Uint8Array } {
  const files = [
    { name: "a.bin", data: new TextEncoder().encode("alpha") },
    { name: "b.bin", data: new TextEncoder().encode("beta-beta") },
  ];
  const zip = zipSync(Object.fromEntries(files.map((file) => [file.name, file.data])));
  const source: PayloadSource = {
    id: "fixture",
    archive: "fixture-0.2.0.zip",
    url: "https://example.test/fixture-0.2.0.zip",
    sha256: sha256Hex(zip),
    size: zip.length,
    files: files
      .map((file) => ({
        name: file.name,
        sha256: sha256Hex(file.data),
        size: file.data.length,
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
  return { source, zip };
}

describe("payload index metadata", () => {
  test("index.json is schema-valid and matches the catalog mod payload metadata", () => {
    expect(verifyPayloadIndex(INDEX_SOURCE, SCHEMA_FILE)).toEqual([]);
    expect(INDEX_SOURCE.payloads.map((entry) => entry.id)).toEqual(
      PAYLOAD_SOURCES.map((source) => source.id),
    );
    for (const source of PAYLOAD_SOURCES) {
      const entry = INDEX_SOURCE.payloads.find((item) => item.id === source.id);
      expect(entry).toBeDefined();
      if (!entry) throw new Error(`missing ${source.id}`);
      expect(entry.archive).toBe(source.archive);
      expect(entry.sha256).toBe(source.sha256);
      expect(entry.size).toBe(source.size);
      expect(entry.files).toEqual(source.files);
      expect(entry.files.map((file) => file.name)).toEqual(
        [...entry.files.map((file) => file.name)].sort(),
      );
      for (const file of entry.files) {
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(file.size).toBeGreaterThan(0);
      }
    }
  });

  test("real zips are verified when present", () => {
    for (const source of PAYLOAD_SOURCES) {
      const zipPath = join(DEFAULT_OUT_DIR, source.archive);
      if (!existsSync(zipPath)) continue;
      expect(verifyZipFile(zipPath, source)).toEqual([]);
    }
  });

  test("verifyPayloads reports a clear hint when zips are missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-missing-"));
    try {
      const result = verifyPayloads({
        outDir: dir,
        indexFile: DEFAULT_INDEX_FILE,
        schemaFile: SCHEMA_FILE,
      });
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toContain("bun run payloads:fetch");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyPayloads accepts matching fixture zip and rejects tampering", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-verify-"));
    try {
      const { source, zip } = fixtureSource();
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, source.archive), zip);
      writeFileSync(
        join(dir, "index.json"),
        serializeIndex({
          schema_version: 1,
          payloads: [
            {
              id: source.id,
              archive: source.archive,
              sha256: source.sha256,
              size: source.size,
              files: [...source.files],
            },
          ],
        }),
      );
      const ok = verifyPayloads({
        outDir: dir,
        indexFile: join(dir, "index.json"),
        schemaFile: SCHEMA_FILE,
        sources: [source],
      });
      expect(ok.errors).toEqual([]);
      expect(ok.ok).toBe(true);

      const tampered = new Uint8Array(zip);
      tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
      writeFileSync(join(dir, source.archive), tampered);
      const bad = verifyPayloads({
        outDir: dir,
        indexFile: join(dir, "index.json"),
        schemaFile: SCHEMA_FILE,
        sources: [source],
      });
      expect(bad.ok).toBe(false);
      expect(bad.errors.join("\n")).toMatch(/sha256 mismatch|size mismatch/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyPayloadIndex rejects schema violations", () => {
    expect(
      verifyPayloadIndex({ ...INDEX_SOURCE, extra: true }, SCHEMA_FILE).join("\n"),
    ).toMatch(/additional properties/);
    expect(
      verifyPayloadIndex({ schema_version: 2, payloads: [] }, SCHEMA_FILE).join("\n").length,
    ).toBeGreaterThan(0);
  });

  test("verifyZipBytes detects bad entry metadata", () => {
    const { source, zip } = fixtureSource();
    expect(verifyZipBytes(zip, source)).toEqual([]);
    const bad: PayloadSource = {
      ...source,
      files: source.files.map((file) =>
        file.name === "a.bin" ? { ...file, size: file.size + 1 } : file,
      ),
    };
    expect(verifyZipBytes(zip, bad).join("\n")).toMatch(/size mismatch/);
  });

  test("verifyZipBytes accepts package zips with payload/ files and extra entries", () => {
    const files = [
      { name: "a.bin", data: new TextEncoder().encode("alpha") },
      { name: "b.bin", data: new TextEncoder().encode("beta-beta") },
    ];
    const zip = zipSync({
      "README.md": new TextEncoder().encode("readme"),
      "tools/install.py": new TextEncoder().encode("print('hi')"),
      "payload/SHA256SUMS": new TextEncoder().encode("checksum list"),
      "payload/a.bin": files[0]!.data,
      "payload/b.bin": files[1]!.data,
    });
    const source: PayloadSource = {
      id: "package-fixture",
      archive: "package-fixture-0.3.0.zip",
      url: "https://example.test/package-fixture-0.3.0.zip",
      sha256: sha256Hex(zip),
      size: zip.length,
      files: files
        .map((file) => ({
          name: file.name,
          sha256: sha256Hex(file.data),
          size: file.data.length,
        }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    };
    expect(verifyZipBytes(zip, source)).toEqual([]);

    const unsafe = zipSync({
      "../evil.bin": new TextEncoder().encode("x"),
      "payload/a.bin": files[0]!.data,
      "payload/b.bin": files[1]!.data,
    });
    const unsafeSource = { ...source, sha256: sha256Hex(unsafe), size: unsafe.length };
    expect(verifyZipBytes(unsafe, unsafeSource).join("\n")).toMatch(/unsafe zip entry/);
  });
});

describe("fetchPayloads", () => {
  test("downloads, verifies, and is idempotent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-fetch-"));
    try {
      const { source, zip } = fixtureSource();
      let calls = 0;
      const fetchImpl = (async () => {
        calls += 1;
        return new Response(zip);
      }) as unknown as typeof fetch;
      const first = await fetchPayloads({
        outDir: dir,
        sources: [source],
        fetchImpl,
      });
      expect(first.downloaded).toEqual([source.archive]);
      expect(calls).toBe(1);
      expect(readFileSync(join(dir, source.archive)).length).toBe(zip.length);

      const second = await fetchPayloads({
        outDir: dir,
        sources: [source],
        fetchImpl,
      });
      expect(second.skipped).toEqual([source.archive]);
      expect(calls).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("uses ELLINIFY_PAYLOAD_CACHE when valid", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-cache-"));
    try {
      const { source, zip } = fixtureSource();
      const cacheDir = join(dir, "cache");
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(join(cacheDir, source.archive), zip);
      let calls = 0;
      const fetchImpl = (async () => {
        calls += 1;
        return new Response(zip);
      }) as unknown as typeof fetch;
      const result = await fetchPayloads({
        outDir: join(dir, "out"),
        env: { ELLINIFY_PAYLOAD_CACHE: cacheDir },
        sources: [source],
        fetchImpl,
      });
      expect(result.cached).toEqual([source.archive]);
      expect(calls).toBe(0);
      expect(existsSync(join(dir, "out", source.archive))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails loudly on hash mismatch and HTTP errors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-bad-"));
    try {
      const { source } = fixtureSource();
      const wrong = new TextEncoder().encode("not the zip");
      const badHashFetch = (async () => new Response(wrong)) as unknown as typeof fetch;
      await expect(
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl: badHashFetch }),
      ).rejects.toThrow(/verification/);

      const badStatusFetch = (async () =>
        new Response("missing", { status: 404 })) as unknown as typeof fetch;
      await expect(
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl: badStatusFetch }),
      ).rejects.toThrow(/HTTP 404/);
      expect(existsSync(join(dir, source.archive))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("parses CLI arguments", () => {
    expect(parseFetchArgs(["--out-dir", "/tmp/a", "--cache-dir=/tmp/b"])).toEqual({
      outDir: "/tmp/a",
      cacheDir: "/tmp/b",
    });
    expect(() => parseFetchArgs(["--unknown"])).toThrow(/unknown argument/);
    expect(() => parseFetchArgs(["--out-dir"])).toThrow(/missing value/);
  });
});
