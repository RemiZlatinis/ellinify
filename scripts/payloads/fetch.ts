import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { unzipSync } from "fflate";
import { isSafeZipEntryPath, payloadEntryName } from "./layout.ts";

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

/** Same zip limits as the Rust extractor (PLAN §5): refuse oversized archives early. */
export const MAX_ZIP_ENTRIES = 256;
export const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 60_000;

const SHA256_RE = /^[0-9a-f]{64}$/;
const ARCHIVE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/;
const ENTRY_NAME_RE = /^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$/;

export function isSafeArchiveName(name: string): boolean {
  return ARCHIVE_RE.test(name) && !name.includes("..");
}

export function isSafeEntryName(name: string): boolean {
  return ENTRY_NAME_RE.test(name) && !name.includes("..");
}

function validateSources(sources: readonly PayloadSource[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const archives = new Set<string>();
  for (const source of sources) {
    const label = source.id || "(missing id)";
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(source.id ?? "")) {
      errors.push(`${label}: invalid payload id`);
    }
    if (ids.has(source.id)) errors.push(`${label}: duplicate payload id`);
    ids.add(source.id);
    if (!isSafeArchiveName(source.archive ?? "")) {
      errors.push(`${label}: unsafe archive name ${JSON.stringify(source.archive)}`);
    }
    if (archives.has(source.archive)) errors.push(`${label}: duplicate archive ${source.archive}`);
    archives.add(source.archive);
    let urlOk = false;
    try {
      const parsed = new URL(source.url);
      urlOk = parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      urlOk = false;
    }
    if (!urlOk) errors.push(`${label}: payload url must be http(s), got ${JSON.stringify(source.url)}`);
    if (!SHA256_RE.test(source.sha256 ?? "")) errors.push(`${label}: invalid sha256 metadata`);
    if (!Number.isInteger(source.size) || source.size < 0) {
      errors.push(`${label}: invalid size metadata`);
    }
    if (!Array.isArray(source.files) || source.files.length === 0) {
      errors.push(`${label}: no payload files listed`);
      continue;
    }
    const fileNames = new Set<string>();
    for (const file of source.files) {
      if (!isSafeEntryName(file.name ?? "")) {
        errors.push(`${label}: unsafe payload file name ${JSON.stringify(file.name)}`);
      }
      if (fileNames.has(file.name)) errors.push(`${label}: duplicate payload file ${file.name}`);
      fileNames.add(file.name);
      if (!SHA256_RE.test(file.sha256 ?? "")) {
        errors.push(`${label}::${file.name}: invalid sha256 metadata`);
      }
      if (!Number.isInteger(file.size) || file.size < 0) {
        errors.push(`${label}::${file.name}: invalid size metadata`);
      }
    }
  }
  return errors;
}

export const REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const DEFAULT_OUT_DIR = join(REPO_ROOT, "catalog", "payloads");
export const DEFAULT_INDEX_FILE = join(DEFAULT_OUT_DIR, "index.json");
export const DEFAULT_SITE_URL = "https://ellinify.remiservices.uk";

interface SourceModPayloadRef {
  id?: unknown;
  archive?: unknown;
  url?: unknown;
}

function listJsonFiles(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsonFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".json")) out.push(full);
  }
  return out;
}

/**
 * Load payload sources from the committed catalog sources: every
 * `catalog/mods/<game>/<mod>.json` names the payload id/archive/url, and
 * `catalog/payloads/index.json` holds the verified sha256/size/files.
 */
export function loadPayloadSources(repoRoot: string = REPO_ROOT): PayloadSource[] {
  const root = resolve(repoRoot);
  const indexFile = join(root, "catalog", "payloads", "index.json");
  const index = JSON.parse(readFileSync(indexFile, "utf8")) as PayloadIndex;
  const entries = new Map((index.payloads ?? []).map((entry) => [entry.id, entry]));
  const sources: PayloadSource[] = [];
  const seenIds = new Set<string>();
  for (const modFile of listJsonFiles(join(root, "catalog", "mods"))) {
    const mod = JSON.parse(readFileSync(modFile, "utf8")) as { payload?: SourceModPayloadRef };
    const payload = mod.payload;
    if (!payload || typeof payload.id !== "string") {
      throw new Error(`${modFile}: missing payload.id`);
    }
    if (seenIds.has(payload.id)) continue;
    seenIds.add(payload.id);
    const entry = entries.get(payload.id);
    if (!entry) {
      throw new Error(
        `${modFile}: payload ${payload.id} is not listed in catalog/payloads/index.json`,
      );
    }
    const url =
      typeof payload.url === "string" && payload.url.length > 0
        ? payload.url
        : `${DEFAULT_SITE_URL}/downloads/${entry.archive}`;
    sources.push({
      id: payload.id,
      archive: entry.archive,
      url,
      sha256: entry.sha256,
      size: entry.size,
      files: entry.files,
    });
  }
  return sources;
}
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
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  let fd: number | undefined;
  try {
    fd = openSync(tmpPath, "w");
    writeFileSync(fd, data);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // best effort cleanup only
      }
    }
    rmSync(tmpPath, { force: true });
    throw error;
  }
  // Best effort: make the rename itself durable. Some platforms cannot fsync dirs.
  let dirFd: number | undefined;
  try {
    dirFd = openSync(dirname(filePath), "r");
    fsyncSync(dirFd);
  } catch {
    // ignore: file data is already fsynced before rename
  } finally {
    if (dirFd !== undefined) {
      try {
        closeSync(dirFd);
      } catch {
        // ignore
      }
    }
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
  const expectedNames = new Set(source.files.map((file) => file.name));
  let extracted: Record<string, Uint8Array>;
  const guardErrors: string[] = [];
  let seenEntries = 0;
  let declaredBytes = 0;
  try {
    extracted = unzipSync(bytes, {
      filter: (file) => {
        seenEntries += 1;
        declaredBytes += file.originalSize;
        // Package zips (v0.3.0+) may carry README/tools/installer files plus the
        // payload files under `payload/`. Only listed payload files are kept;
        // every entry still counts toward the safety limits and is path-checked.
        const isDir = file.name.endsWith("/");
        const entryPath = isDir ? file.name.slice(0, -1) : file.name;
        if (!isSafeZipEntryPath(entryPath)) {
          guardErrors.push(`${source.archive}: unsafe zip entry name ${JSON.stringify(file.name)}`);
          return false;
        }
        // (attrs >>> 16) is the Unix st_mode; only regular files (or no mode) are payloads.
        const fileType = (file.attrs >>> 16) & 0o170000;
        if (isDir) {
          if (fileType !== 0 && fileType !== 0o040000) {
            guardErrors.push(`${source.archive}: non-regular zip entry ${file.name}`);
          }
          return false;
        }
        if (fileType !== 0 && fileType !== 0o100000) {
          guardErrors.push(`${source.archive}: non-regular zip entry ${file.name}`);
          return false;
        }
        if (seenEntries > MAX_ZIP_ENTRIES) {
          if (seenEntries === MAX_ZIP_ENTRIES + 1) {
            guardErrors.push(
              `${source.archive}: too many zip entries (limit ${MAX_ZIP_ENTRIES})`,
            );
          }
          return false;
        }
        if (declaredBytes > MAX_UNCOMPRESSED_BYTES) {
          if (declaredBytes - file.originalSize <= MAX_UNCOMPRESSED_BYTES) {
            guardErrors.push(
              `${source.archive}: uncompressed size exceeds ${MAX_UNCOMPRESSED_BYTES} bytes`,
            );
          }
          return false;
        }
        return payloadEntryName(file.name, expectedNames) !== null;
      },
    });
  } catch (error) {
    errors.push(
      `${source.archive}: invalid zip: ${error instanceof Error ? error.message : String(error)}`,
    );
    return errors;
  }
  errors.push(...guardErrors);
  const actualBytes = Object.values(extracted).reduce((sum, data) => sum + data.length, 0);
  if (Object.keys(extracted).length > MAX_ZIP_ENTRIES) {
    errors.push(`${source.archive}: too many zip entries (limit ${MAX_ZIP_ENTRIES})`);
  }
  if (actualBytes > MAX_UNCOMPRESSED_BYTES) {
    errors.push(`${source.archive}: uncompressed size exceeds ${MAX_UNCOMPRESSED_BYTES} bytes`);
  }
  if (guardErrors.length > 0) return errors;
  const byName = new Map<string, Uint8Array>();
  for (const [entryName, data] of Object.entries(extracted)) {
    const flat = payloadEntryName(entryName, expectedNames);
    if (flat === null) continue;
    if (byName.has(flat)) {
      errors.push(`${source.archive}: duplicate payload entry ${flat}`);
      continue;
    }
    byName.set(flat, data);
  }
  for (const expected of source.files) {
    const data = byName.get(expected.name);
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
  let size: number;
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return [`missing payload zip: ${filePath} (run \`bun run payloads:fetch\`)`];
    }
    size = stat.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return [`missing payload zip: ${filePath} (run \`bun run payloads:fetch\`)`];
    }
    return [
      `could not read payload zip ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    ];
  }
  // Cheap reject before reading/unzipping a wrong-sized file.
  if (size !== source.size) {
    return [
      `${source.archive}: size mismatch: expected ${source.size}, got ${size} (${filePath})`,
    ];
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(filePath));
  } catch (error) {
    return [
      `could not read payload zip ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    ];
  }
  return verifyZipBytes(bytes, source);
}

/** Read a zip once and verify those exact bytes before they are reused. */
function readVerifiedZip(
  filePath: string,
  source: PayloadSource,
): { bytes?: Uint8Array; errors: string[] } {
  let size: number;
  try {
    size = statSync(filePath).size;
  } catch (error) {
    return {
      errors: [
        `could not read payload zip ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
  if (size !== source.size) {
    return {
      errors: [`${source.archive}: size mismatch: expected ${source.size}, got ${size} (${filePath})`],
    };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(filePath));
  } catch (error) {
    return {
      errors: [
        `could not read payload zip ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
  const errors = verifyZipBytes(bytes, source);
  return errors.length > 0 ? { errors } : { bytes, errors: [] };
}

export interface FetchPayloadsOptions {
  outDir?: string;
  cacheDir?: string;
  env?: Record<string, string | undefined>;
  sources?: readonly PayloadSource[];
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  /** Per-download timeout in ms. Defaults to {@link DEFAULT_FETCH_TIMEOUT_MS}. */
  timeoutMs?: number;
}

export interface PayloadFetchFailure {
  archive: string;
  error: string;
}

export interface FetchPayloadsResult {
  downloaded: string[];
  cached: string[];
  skipped: string[];
  failed: PayloadFetchFailure[];
  warnings: string[];
}

/** Thrown after all payloads were attempted; `result` keeps the partial progress. */
export class PayloadFetchError extends Error {
  readonly result: FetchPayloadsResult;
  readonly failures: PayloadFetchFailure[];

  constructor(message: string, result: FetchPayloadsResult) {
    super(message);
    this.name = "PayloadFetchError";
    this.result = result;
    this.failures = result.failed;
  }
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
  timeoutMs: number,
): Promise<Uint8Array> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const timeoutError = () =>
    new Error(`timed out after ${timeoutMs}ms downloading ${source.url}`);
  try {
    let response: Response;
    try {
      response = await fetchImpl(source.url, { signal: controller.signal });
    } catch (error) {
      if (timedOut) throw timeoutError();
      throw new Error(
        `failed to download ${source.url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      throw new Error(`failed to download ${source.url}: HTTP ${response.status}`);
    }
    const declaredRaw = response.headers?.get("content-length");
    const declared = declaredRaw === null || declaredRaw === undefined ? Number.NaN : Number(declaredRaw);
    if (Number.isFinite(declared) && declared >= 0 && declared !== source.size) {
      throw new Error(
        `failed to download ${source.url}: size mismatch from Content-Length: expected ${source.size}, got ${declared}`,
      );
    }
    const body = response.body as ReadableStream<Uint8Array> | null;
    if (body !== null && typeof body.getReader === "function") {
      const reader = body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value === undefined) continue;
          total += value.length;
          if (total > source.size) {
            await reader.cancel().catch(() => {});
            throw new Error(
              `downloaded payload too large from ${source.url}: expected ${source.size} bytes, aborting after ${total} bytes`,
            );
          }
          chunks.push(value);
        }
      } catch (error) {
        if (timedOut) throw timeoutError();
        if (error instanceof Error && error.message.includes("downloaded payload too large")) {
          throw error;
        }
        throw new Error(
          `failed to download ${source.url}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return bytes;
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch (error) {
      if (timedOut) throw timeoutError();
      throw new Error(
        `failed to download ${source.url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (buffer.byteLength > source.size) {
      throw new Error(
        `downloaded payload too large from ${source.url}: expected ${source.size} bytes, got ${buffer.byteLength} bytes`,
      );
    }
    return new Uint8Array(buffer);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPayloads(
  options: FetchPayloadsOptions = {},
): Promise<FetchPayloadsResult> {
  const outDir = resolve(options.outDir ?? DEFAULT_OUT_DIR);
  const cacheDir = resolveCacheDir(options);
  const sources = options.sources ?? loadPayloadSources();
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? (() => {});
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const result: FetchPayloadsResult = {
    downloaded: [],
    cached: [],
    skipped: [],
    failed: [],
    warnings: [],
  };

  const sourceErrors = validateSources(sources);
  if (sourceErrors.length > 0) {
    throw new Error(`invalid payload source metadata:\n - ${sourceErrors.join("\n - ")}`);
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`invalid fetch timeoutMs: ${timeoutMs}`);
  }
  try {
    mkdirSync(outDir, { recursive: true });
    if (cacheDir !== undefined) mkdirSync(cacheDir, { recursive: true });
  } catch (error) {
    throw new Error(
      `could not create payload directory: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const offlineHint =
    "check the network, or set ELLINIFY_PAYLOAD_CACHE to a directory with a verified copy, then retry `bun run payloads:fetch`";

  for (const source of sources) {
    const target = join(outDir, source.archive);
    const notes: string[] = [];

    if (existsSync(target)) {
      const targetErrors = verifyZipFile(target, source);
      if (targetErrors.length === 0) {
        result.skipped.push(source.archive);
        log(`cached (verified) ${source.archive}`);
        continue;
      }
      notes.push(`existing ${target} failed verification: ${targetErrors[0]}`);
      log(`${notes[notes.length - 1]}; will replace it if a valid copy is found`);
    }

    let cacheBytes: Uint8Array | undefined;
    if (cacheDir !== undefined) {
      const cachedPath = join(cacheDir, source.archive);
      if (existsSync(cachedPath)) {
        const cached = readVerifiedZip(cachedPath, source);
        if (cached.bytes !== undefined) {
          cacheBytes = cached.bytes;
        } else {
          notes.push(`cached ${cachedPath} failed verification: ${cached.errors[0]}`);
          log(`${notes[notes.length - 1]}; ignoring it`);
        }
      }
    }
    if (cacheBytes !== undefined) {
      try {
        writeAtomic(target, cacheBytes);
      } catch (error) {
        const message = `could not copy payload from cache to ${target}: ${error instanceof Error ? error.message : String(error)}`;
        result.failed.push({ archive: source.archive, error: message });
        log(message);
        continue;
      }
      result.cached.push(source.archive);
      log(`copied from cache ${source.archive}`);
      continue;
    }

    log(`downloading ${source.url}`);
    let bytes: Uint8Array;
    try {
      bytes = await downloadPayload(source, fetchImpl, timeoutMs);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const context = notes.length > 0 ? ` (${notes.join("; ")}; ${offlineHint})` : ` (${offlineHint})`;
      const message = `${detail}${context}`;
      result.failed.push({ archive: source.archive, error: message });
      log(`failed ${source.archive}: ${message}`);
      continue;
    }
    const errors = verifyZipBytes(bytes, source);
    if (errors.length > 0) {
      const message = `downloaded payload failed verification for ${source.archive}:\n - ${errors.join("\n - ")}`;
      result.failed.push({ archive: source.archive, error: message });
      log(`failed ${source.archive}: ${message}`);
      continue;
    }
    try {
      writeAtomic(target, bytes);
    } catch (error) {
      const message = `could not write payload ${target}: ${error instanceof Error ? error.message : String(error)}`;
      result.failed.push({ archive: source.archive, error: message });
      log(`failed ${source.archive}: ${message}`);
      continue;
    }
    if (cacheDir !== undefined) {
      try {
        writeAtomic(join(cacheDir, source.archive), bytes);
      } catch (error) {
        const warning = `could not update payload cache for ${source.archive}: ${error instanceof Error ? error.message : String(error)}`;
        result.warnings.push(warning);
        log(`warning: ${warning}`);
      }
    }
    result.downloaded.push(source.archive);
    log(`downloaded ${source.archive} (${source.size} bytes, sha256 ${source.sha256})`);
  }

  if (result.failed.length > 0) {
    const lines = result.failed
      .map((failure) => ` - ${failure.archive}: ${failure.error}`)
      .join("\n");
    throw new PayloadFetchError(
      `payloads:fetch failed for ${result.failed.length} payload(s) (${result.downloaded.length} downloaded, ${result.cached.length} from cache, ${result.skipped.length} already verified):\n${lines}`,
      result,
    );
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
      if (value === undefined || value.trim().length === 0 || value.startsWith("--")) {
        throw new Error(`missing value for ${arg}`);
      }
      index += 1;
      if (arg === "--out-dir") parsed.outDir = value;
      else parsed.cacheDir = value;
      continue;
    }
    if (arg.startsWith("--out-dir=")) {
      const value = arg.slice("--out-dir=".length);
      if (value.trim().length === 0) throw new Error("missing value for --out-dir");
      parsed.outDir = value;
      continue;
    }
    if (arg.startsWith("--cache-dir=")) {
      const value = arg.slice("--cache-dir=".length);
      if (value.trim().length === 0) throw new Error("missing value for --cache-dir");
      parsed.cacheDir = value;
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

