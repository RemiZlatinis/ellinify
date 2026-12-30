import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zipSync } from "fflate";
import {
  PayloadFetchError,
  fetchPayloads,
  parseFetchArgs,
  serializeIndex,
  sha256Hex,
  verifyZipBytes,
  verifyZipFile,
  writeAtomic,
  type PayloadSource,
} from "./fetch.ts";
import { verifyPayloads } from "./verify.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const SCHEMA_FILE = join(REPO_ROOT, "catalog", "schema", "payloads.schema.json");

function fixture(id: string, text: string): { source: PayloadSource; zip: Uint8Array<ArrayBuffer> } {
  const data = new TextEncoder().encode(text);
  const zip: Uint8Array<ArrayBuffer> = zipSync({ "a.bin": data });
  const archive = `${id}-0.2.0.zip`;
  return {
    zip,
    source: {
      id,
      archive,
      url: `https://example.test/${archive}`,
      sha256: sha256Hex(zip),
      size: zip.length,
      files: [{ name: "a.bin", sha256: sha256Hex(data), size: data.length }],
    },
  };
}

function tmpFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true }).map(String).filter((name) => name.endsWith(".tmp"));
}

async function catchFetchError(run: () => Promise<unknown>): Promise<PayloadFetchError> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(PayloadFetchError);
    return error as PayloadFetchError;
  }
  throw new Error("expected fetchPayloads to throw");
}

describe("fetchPayloads partial / offline handling", () => {
  test("continues past one failed payload and keeps the good ones", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-partial-"));
    try {
      const good1 = fixture("good-one", "one");
      const bad = fixture("bad-one", "bad");
      const good2 = fixture("good-two", "two");
      const byUrl = new Map([
        [good1.source.url, good1.zip],
        [good2.source.url, good2.zip],
      ]);
      const fetchImpl = (async (url: string) => {
        const zip = byUrl.get(url);
        if (zip === undefined) return new Response("oops", { status: 503 });
        return new Response(zip);
      }) as unknown as typeof fetch;

      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: dir, sources: [good1.source, bad.source, good2.source], fetchImpl }),
      );
      expect(error.message).toContain("HTTP 503");
      expect(error.result.downloaded).toEqual([good1.source.archive, good2.source.archive]);
      expect(error.result.failed).toHaveLength(1);
      expect(error.result.failed[0]?.archive).toBe(bad.source.archive);
      expect(existsSync(join(dir, good1.source.archive))).toBe(true);
      expect(existsSync(join(dir, good2.source.archive))).toBe(true);
      expect(existsSync(join(dir, bad.source.archive))).toBe(false);
      expect(tmpFiles(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("corrupt target + offline fetch: clear error, corrupt file untouched, no tmp left", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-offline-"));
    try {
      const { source } = fixture("offline-one", "data");
      writeFileSync(join(dir, source.archive), "garbage");
      const fetchImpl = (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch;

      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl }),
      );
      expect(error.message).toContain("failed to download");
      expect(error.message).toContain("existing");
      expect(error.message).toContain("failed verification");
      expect(error.message).toContain("ELLINIFY_PAYLOAD_CACHE");
      expect(readFileSync(join(dir, source.archive), "utf8")).toBe("garbage");
      expect(tmpFiles(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("corrupt cache is ignored, download succeeds, cache is refreshed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-badcache-"));
    try {
      const { source, zip } = fixture("cache-one", "cached-data");
      const cacheDir = join(dir, "cache");
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(join(cacheDir, source.archive), "garbage");
      let calls = 0;
      const fetchImpl = (async () => {
        calls += 1;
        return new Response(zip);
      }) as unknown as typeof fetch;

      const result = await fetchPayloads({
        outDir: join(dir, "out"),
        cacheDir,
        sources: [source],
        fetchImpl,
      });
      expect(result.downloaded).toEqual([source.archive]);
      expect(calls).toBe(1);
      expect(Array.from(readFileSync(join(cacheDir, source.archive)))).toEqual(Array.from(zip));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("corrupt target is replaced from a valid cache without network", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-cachefix-"));
    try {
      const { source, zip } = fixture("cache-two", "fixed-data");
      const outDir = join(dir, "out");
      const cacheDir = join(dir, "cache");
      mkdirSync(outDir, { recursive: true });
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(join(outDir, source.archive), "garbage");
      writeFileSync(join(cacheDir, source.archive), zip);
      const fetchImpl = (async () => {
        throw new Error("network must not be used");
      }) as unknown as typeof fetch;

      const result = await fetchPayloads({ outDir, cacheDir, sources: [source], fetchImpl });
      expect(result.cached).toEqual([source.archive]);
      expect(Array.from(readFileSync(join(outDir, source.archive)))).toEqual(Array.from(zip));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("hash-mismatched download writes neither target nor cache", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-mismatch-"));
    try {
      const { source } = fixture("mismatch-one", "real-data");
      const cacheDir = join(dir, "cache");
      const fetchImpl = (async () => new Response(new TextEncoder().encode("wrong"))) as unknown as typeof fetch;

      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: join(dir, "out"), cacheDir, sources: [source], fetchImpl }),
      );
      expect(error.message).toContain("verification");
      expect(existsSync(join(dir, "out", source.archive))).toBe(false);
      expect(existsSync(join(cacheDir, source.archive))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("fetchPayloads download guards", () => {
  test("rejects Content-Length that disagrees with expected size", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-clen-"));
    try {
      const { source, zip } = fixture("clen-one", "data");
      const fetchImpl = (async () =>
        new Response(zip, {
          headers: { "content-length": String(zip.length + 10) },
        })) as unknown as typeof fetch;
      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl }),
      );
      expect(error.message).toContain("Content-Length");
      expect(existsSync(join(dir, source.archive))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("aborts a streamed body that grows past the expected size", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-toobig-"));
    try {
      const { source, zip } = fixture("big-one", "data");
      const oversized = new Uint8Array([...zip, 1, 2, 3]);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(oversized);
          controller.close();
        },
      });
      const fetchImpl = (async () => new Response(stream)) as unknown as typeof fetch;
      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl }),
      );
      expect(error.message).toContain("too large");
      expect(existsSync(join(dir, source.archive))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("times out a hanging download instead of waiting forever", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-timeout-"));
    try {
      const { source } = fixture("slow-one", "data");
      const fetchImpl = (async (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })) as unknown as typeof fetch;
      const error = await catchFetchError(() =>
        fetchPayloads({ outDir: dir, sources: [source], fetchImpl, timeoutMs: 20 }),
      );
      expect(error.message).toContain("timed out after 20ms");
      expect(existsSync(join(dir, source.archive))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rejects invalid source metadata before any fetch", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-invalidsrc-"));
    try {
      const { source } = fixture("evil-one", "data");
      let calls = 0;
      const fetchImpl = (async () => {
        calls += 1;
        return new Response(new Uint8Array());
      }) as unknown as typeof fetch;
      await expect(
        fetchPayloads({
          outDir: dir,
          sources: [{ ...source, archive: "../evil.zip" }],
          fetchImpl,
        }),
      ).rejects.toThrow(/invalid payload source metadata/);
      expect(calls).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("zip verification guards", () => {
  test("rejects path-traversal entries", () => {
    const { source } = fixture("traversal-one", "data");
    const zip = zipSync({
      "a.bin": new TextEncoder().encode("data"),
      "../evil.bin": new TextEncoder().encode("x"),
    });
    expect(verifyZipBytes(zip, source).join("\n")).toContain("unsafe zip entry");
  });

  test("rejects archives with too many entries", () => {
    const { source } = fixture("many-one", "data");
    const entries: Record<string, Uint8Array> = { "a.bin": new TextEncoder().encode("data") };
    for (let i = 0; i < 257; i += 1) entries[`f${i}.bin`] = new TextEncoder().encode("x");
    const zip = zipSync(entries);
    expect(verifyZipBytes(zip, source).join("\n")).toContain("too many zip entries");
  });

  test("verifyZipFile rejects wrong size without hashing the whole file", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-size-"));
    try {
      const { source } = fixture("size-one", "data");
      const path = join(dir, source.archive);
      writeFileSync(path, "short");
      const errors = verifyZipFile(path, source);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain("size mismatch");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("verifyPayloads index hardening", () => {
  test("flags unsafe archive names instead of joining them to outDir", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-unsafe-"));
    try {
      const { source } = fixture("unsafe-one", "data");
      writeFileSync(
        join(dir, "index.json"),
        serializeIndex({
          schema_version: 1,
          payloads: [
            {
              id: source.id,
              archive: "../outside.zip",
              sha256: source.sha256,
              size: source.size,
              files: [...source.files],
            },
          ],
        }),
      );
      const result = verifyPayloads({
        outDir: dir,
        indexFile: join(dir, "index.json"),
        schemaFile: SCHEMA_FILE,
        sources: [source],
      });
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toContain("unsafe archive name");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("flags duplicate payload ids in the index", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-dup-"));
    try {
      const { source, zip } = fixture("dup-one", "data");
      writeFileSync(join(dir, source.archive), zip);
      const entry = {
        id: source.id,
        archive: source.archive,
        sha256: source.sha256,
        size: source.size,
        files: [...source.files],
      };
      writeFileSync(
        join(dir, "index.json"),
        serializeIndex({ schema_version: 1, payloads: [entry, entry] }),
      );
      const result = verifyPayloads({
        outDir: dir,
        indexFile: join(dir, "index.json"),
        schemaFile: SCHEMA_FILE,
        sources: [source],
      });
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toContain("duplicate payload id");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("writeAtomic and CLI args", () => {
  test("writeAtomic overwrites in place and leaves no temp files", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-payloads-atomic-"));
    try {
      const path = join(dir, "sub", "file.zip");
      writeAtomic(path, "one");
      writeAtomic(path, "two-two");
      expect(readFileSync(path, "utf8")).toBe("two-two");
      expect(tmpFiles(join(dir, "sub"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("parseFetchArgs rejects empty and flag-like values", () => {
    expect(() => parseFetchArgs(["--out-dir="])).toThrow(/missing value/);
    expect(() => parseFetchArgs(["--cache-dir="])).toThrow(/missing value/);
    expect(() => parseFetchArgs(["--out-dir", "--cache-dir=/tmp/x"])).toThrow(/missing value/);
    expect(() => parseFetchArgs(["--out-dir", ""])).toThrow(/missing value/);
  });
});
