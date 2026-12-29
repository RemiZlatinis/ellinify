import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { unzipSync } from "fflate";

export interface PayloadFileRecord {
  name: string;
  sha256: string;
  size: number;
}

export interface PayloadSource {
  id: string;
  archive: string;
  url: string;
  sha256: string;
  size: number;
  files: readonly PayloadFileRecord[];
}

export interface PayloadRecord {
  id: string;
  archive: string;
  sha256: string;
  size: number;
  files: PayloadFileRecord[];
}

export interface PayloadIndex {
  schema_version: 1;
  payloads: PayloadRecord[];
}

// v0.2.0 payloads published from the independent mod repositories.
export const PAYLOAD_SOURCES: readonly PayloadSource[] = [
  {
    id: "shadow-of-mordor-greek",
    archive: "shadow-of-mordor-greek-0.2.0.zip",
    url: "https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip",
    sha256: "a1ea3beffc3794fc9c8f9f4658f2ab995693d1c3200992f0df8b7ca838648a1f",
    size: 4190229,
    files: [
      {
        name: "font_latin.bndlxml05",
        sha256: "c3f9839e6e0d3acc9cf0cf48d35094142d019c7047dd2d8e2a5e55c702d96a99",
        size: 599,
      },
      {
        name: "font_latin.embb",
        sha256: "1fd80117bbca2a6c1e0822dca87929f46d194f4a6da9f2fe495d3b2d02cf08ac",
        size: 2793349,
      },
      {
        name: "globalresources_en.bndlxml05",
        sha256: "e17e0599389ce4cfbdb1b10a6077eaddb6b66957379f76a860bb2e5747588751",
        size: 601,
      },
      {
        name: "globalresources_en.embb",
        sha256: "20de840e8a839c2f5a0dd87eb20c2a5c4db84990f51427c6a6ef81bf4f8f53d5",
        size: 3948224,
      },
      {
        name: "globalresources_en.subtitles.bndlxml05",
        sha256: "f8d718d4d820d44df7b2b32141618bd23f769728bdb701e8a19b446e98175c8c",
        size: 601,
      },
      {
        name: "globalresources_en.subtitles.embb",
        sha256: "9226f99e26ba9357cfeadc7660f431705e92044149e95de6715fdbe5910e9c70",
        size: 3816576,
      },
    ],
  },
  {
    id: "shadow-of-war-greek",
    archive: "shadow-of-war-greek-0.2.0.zip",
    url: "https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack/releases/download/v0.2.0/shadow-of-war-greek-0.2.0.zip",
    sha256: "e24ddd12e1c0196a12a329ae692c4d1909605273a74d1fce80f32dca0e449ef5",
    size: 19930416,
    files: [
      {
        name: "font_latin.bndl",
        sha256: "96befea0b113ae2f2ad1ca7a6a3c8897913e56e6aa7b0661307ae60f7962d916",
        size: 84,
      },
      {
        name: "font_latin.embb",
        sha256: "13db4fd94b3fb213fe9a5d41bd7a70753acd9feecab5fccc62c1a23ff7a58774",
        size: 9687910,
      },
      {
        name: "fonts_latin.gfx",
        sha256: "23b17ce03b73e9ae0767712dccfb6b09f1a098eb56c735acf018e5b374f2880c",
        size: 9687854,
      },
      {
        name: "string.strdb",
        sha256: "1dc74b62d4bf0e5ea8b0c20351ec1e050878e6d2b769747b4e7f25c5e8d5e3e1",
        size: 8601998,
      },
      {
        name: "string.subtitles.strdb",
        sha256: "dbfdc4513a896a2611b1e5a70b242df6c4caca9dd8a60cfab2cc747924a0bca7",
        size: 8304660,
      },
    ],
  },
];

export const REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const DEFAULT_OUT_DIR = join(REPO_ROOT, "catalog", "payloads");
export const DEFAULT_INDEX_FILE = join(DEFAULT_OUT_DIR, "index.json");
export const DEFAULT_SCHEMA_FILE = join(
  REPO_ROOT,
  "catalog",
  "schema",
  "payloads.schema.json",
);

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function serializeIndex(index: PayloadIndex): string {
  return `${JSON.stringify(index, null, 2)}\n`;
}

export function writeAtomic(filePath: string, data: Uint8Array | string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    writeFileSync(tmpPath, data);
    renameSync(tmpPath, filePath);
  } catch (error) {
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

/** Validate a zip's outer size/sha256 and every extracted payload file against the source metadata. */
export function verifyZipBytes(bytes: Uint8Array, source: PayloadSource): string[] {
  const errors: string[] = [];
  if (bytes.length !== source.size) {
    errors.push(
      `${source.archive}: size mismatch: expected ${source.size}, got ${bytes.length}`,
    );
  }
  const digest = sha256Hex(bytes);
  if (digest !== source.sha256) {
    errors.push(
      `${source.archive}: sha256 mismatch: expected ${source.sha256}, got ${digest}`,
    );
  }
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes);
  } catch (error) {
    errors.push(
      `${source.archive}: invalid zip: ${error instanceof Error ? error.message : String(error)}`,
    );
    return errors;
  }
  const expectedNames = [...source.files.map((file) => file.name)].sort();
  const actualNames = Object.keys(extracted).sort();
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
    errors.push(
      `${source.archive}: zip entries [${actualNames.join(", ")}] do not match expected [${expectedNames.join(", ")}]`,
    );
    return errors;
  }
  for (const expected of source.files) {
    const data = extracted[expected.name];
    if (!data) {
      errors.push(`${source.archive}: missing entry ${expected.name}`);
      continue;
    }
    if (data.length !== expected.size) {
      errors.push(
        `${source.archive}::${expected.name}: size mismatch: expected ${expected.size}, got ${data.length}`,
      );
    }
    const actualSha = sha256Hex(data);
    if (actualSha !== expected.sha256) {
      errors.push(
        `${source.archive}::${expected.name}: sha256 mismatch: expected ${expected.sha256}, got ${actualSha}`,
      );
    }
  }
  return errors;
}

export function verifyZipFile(filePath: string, source: PayloadSource): string[] {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    return [`missing payload zip: ${filePath} (run \`bun run payloads:fetch\`)`];
  }
  return verifyZipBytes(new Uint8Array(readFileSync(filePath)), source);
}

export interface FetchPayloadsOptions {
  outDir?: string;
  cacheDir?: string;
  env?: Record<string, string | undefined>;
  sources?: readonly PayloadSource[];
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

export interface FetchPayloadsResult {
  downloaded: string[];
  cached: string[];
  skipped: string[];
}

function resolveCacheDir(options: FetchPayloadsOptions): string | undefined {
  if (options.cacheDir !== undefined) {
    const trimmed = options.cacheDir.trim();
    return trimmed.length > 0 ? resolve(trimmed) : undefined;
  }
  const envValue = (options.env ?? {}).ELLINIFY_PAYLOAD_CACHE?.trim();
  return envValue !== undefined && envValue.length > 0 ? resolve(envValue) : undefined;
}

async function downloadPayload(
  source: PayloadSource,
  fetchImpl: typeof fetch,
): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetchImpl(source.url);
  } catch (error) {
    throw new Error(
      `failed to download ${source.url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    throw new Error(`failed to download ${source.url}: HTTP ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function fetchPayloads(
  options: FetchPayloadsOptions = {},
): Promise<FetchPayloadsResult> {
  const outDir = resolve(options.outDir ?? DEFAULT_OUT_DIR);
  const cacheDir = resolveCacheDir(options);
  const sources = options.sources ?? PAYLOAD_SOURCES;
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? (() => {});
  const result: FetchPayloadsResult = { downloaded: [], cached: [], skipped: [] };
  mkdirSync(outDir, { recursive: true });
  if (cacheDir !== undefined) mkdirSync(cacheDir, { recursive: true });

  for (const source of sources) {
    const target = join(outDir, source.archive);
    if (existsSync(target) && verifyZipFile(target, source).length === 0) {
      result.skipped.push(source.archive);
      log(`cached (verified) ${source.archive}`);
      continue;
    }
    if (cacheDir !== undefined) {
      const cachedPath = join(cacheDir, source.archive);
      if (existsSync(cachedPath) && verifyZipFile(cachedPath, source).length === 0) {
        writeAtomic(target, new Uint8Array(readFileSync(cachedPath)));
        result.cached.push(source.archive);
        log(`copied from cache ${source.archive}`);
        continue;
      }
    }
    log(`downloading ${source.url}`);
    const bytes = await downloadPayload(source, fetchImpl);
    const errors = verifyZipBytes(bytes, source);
    if (errors.length > 0) {
      throw new Error(`downloaded payload failed verification:\n - ${errors.join("\n - ")}`);
    }
    writeAtomic(target, bytes);
    if (cacheDir !== undefined) {
      writeAtomic(join(cacheDir, source.archive), bytes);
    }
    result.downloaded.push(source.archive);
    log(`downloaded ${source.archive} (${source.size} bytes, sha256 ${source.sha256})`);
  }
  return result;
}

export function parseFetchArgs(argv: readonly string[]): {
  outDir?: string;
  cacheDir?: string;
} {
  const parsed: { outDir?: string; cacheDir?: string } = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined || arg === "--") continue;
    if (arg === "--out-dir" || arg === "--cache-dir") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      index += 1;
      if (arg === "--out-dir") parsed.outDir = value;
      else parsed.cacheDir = value;
      continue;
    }
    if (arg.startsWith("--out-dir=")) {
      parsed.outDir = arg.slice("--out-dir=".length);
      continue;
    }
    if (arg.startsWith("--cache-dir=")) {
      parsed.cacheDir = arg.slice("--cache-dir=".length);
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return parsed;
}

if (import.meta.main) {
  try {
    const args = parseFetchArgs(process.argv.slice(2));
    const result = await fetchPayloads({
      outDir: args.outDir,
      cacheDir: args.cacheDir,
      log: (message) => console.log(message),
    });
    console.log(
      `payloads:fetch ok (${result.downloaded.length} downloaded, ${result.cached.length} cached, ${result.skipped.length} already verified)`,
    );
  } catch (error) {
    console.error(
      `payloads:fetch failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}

