import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { unzipSync } from "fflate";
import { isSafeZipEntryPath, payloadEntryName } from "../payloads/layout.ts";
import type {
  ArchCfgStrategy,
  BuiltCatalog,
  BuiltGame,
  BuiltMod,
  CompatArchiveKind,
  PayloadFile,
  PayloadIndex,
  PayloadSpec,
  SourceGame,
  SourceMod,
} from "../../src/lib/contracts.ts";

export const DEFAULT_REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const DEFAULT_SITE_URL = "https://ellinify.remiservices.uk";
export const APP_MIN_VERSION = "0.1.0";
export const ARCHCFG_REL = "x64/default.archcfg";
export const OVERLAY_DIR = "el_overlay";
export const OVERLAY_LINE = "..\\el_overlay";
export const CREDITS_DIR = "catalog/credits/";
export const MAX_PAYLOAD_ENTRIES = 256;
export const MAX_PAYLOAD_TOTAL_BYTES = 200 * 1024 * 1024;

export const GAME_STRATEGIES: Readonly<Record<string, ArchCfgStrategy>> = {
  "shadow-of-mordor-goty": "append_end",
  "shadow-of-war": "insert_after_hotchunk",
};

export const GAME_COMPAT_ARCHIVE_MODES: Readonly<Record<string, CompatArchiveKind>> = {
  "shadow-of-mordor-goty": "som-archive",
};

export interface CatalogPaths {
  repoRoot: string;
  catalogDir: string;
  schemaDir: string;
  sourceSchemaFile: string;
  catalogSchemaFile: string;
  payloadsSchemaFile: string;
  gamesDir: string;
  modsDir: string;
  payloadsDir: string;
  payloadIndexFile: string;
  distDir: string;
  distCatalogDir: string;
  distCatalogFile: string;
  distDownloadsDir: string;
  distChecksumsFile: string;
  websitePublicDir: string;
  websiteCatalogDir: string;
  websiteCatalogFile: string;
  websiteDownloadsDir: string;
  websiteGeneratedDir: string;
  websiteGeneratedCatalogFile: string;
}

export function createCatalogPaths(root: string = DEFAULT_REPO_ROOT): CatalogPaths {
  const repoRoot = resolve(root);
  const catalogDir = join(repoRoot, "catalog");
  const schemaDir = join(catalogDir, "schema");
  const distDir = join(repoRoot, "dist");
  const websitePublicDir = join(repoRoot, "website", "public");
  return {
    repoRoot,
    catalogDir,
    schemaDir,
    sourceSchemaFile: join(schemaDir, "source.schema.json"),
    catalogSchemaFile: join(schemaDir, "catalog.schema.json"),
    payloadsSchemaFile: join(schemaDir, "payloads.schema.json"),
    gamesDir: join(catalogDir, "games"),
    modsDir: join(catalogDir, "mods"),
    payloadsDir: join(catalogDir, "payloads"),
    payloadIndexFile: join(catalogDir, "payloads", "index.json"),
    distDir,
    distCatalogDir: join(distDir, "catalog"),
    distCatalogFile: join(distDir, "catalog", "v1", "catalog.json"),
    distDownloadsDir: join(distDir, "downloads"),
    distChecksumsFile: join(distDir, "checksums.sha256"),
    websitePublicDir,
    websiteCatalogDir: join(websitePublicDir, "catalog"),
    websiteCatalogFile: join(websitePublicDir, "catalog", "v1", "catalog.json"),
    websiteDownloadsDir: join(websitePublicDir, "downloads"),
    websiteGeneratedDir: join(repoRoot, "website", "src", "generated"),
    websiteGeneratedCatalogFile: join(repoRoot, "website", "src", "generated", "catalog.json"),
  };
}

export function resolvePaths(rootOrPaths?: string | CatalogPaths): CatalogPaths {
  if (rootOrPaths === undefined) return createCatalogPaths();
  return typeof rootOrPaths === "string" ? createCatalogPaths(rootOrPaths) : rootOrPaths;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sha256Bytes(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function sha256File(filePath: string): string {
  return sha256Bytes(new Uint8Array(readFileSync(filePath)));
}

export function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function serializeJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function readJsonFile(filePath: string): unknown {
  const text = readFileSync(filePath, "utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`invalid JSON in ${filePath}: ${errorMessage(error)}`);
  }
}

export function listFilesRecursive(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    compareStrings(a.name, b.name),
  );
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesRecursive(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

export function collectGameFiles(paths: CatalogPaths): string[] {
  if (!existsSync(paths.gamesDir) || !statSync(paths.gamesDir).isDirectory()) return [];
  return readdirSync(paths.gamesDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort(compareStrings)
    .map((name) => join(paths.gamesDir, name));
}

export function collectModFiles(paths: CatalogPaths): string[] {
  return listFilesRecursive(paths.modsDir).filter((file) => file.endsWith(".json"));
}

export function writeFileAtomic(filePath: string, data: Uint8Array | string): void {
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

export function removeDir(dirPath: string): void {
  rmSync(dirPath, { recursive: true, force: true });
}

export function pathIsInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

const SAFE_PATH_SEGMENT_RE = /^[A-Za-z0-9_+-](?:[A-Za-z0-9_+-]|\.[A-Za-z0-9_+-])*$/;
const SAFE_GLOB_SEGMENT_RE = /^[A-Za-z0-9_*+-](?:[A-Za-z0-9_*+-]|\.[A-Za-z0-9_*+-])*$/;
const SEMVER_RE =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function isSafeFileName(value: string): boolean {
  return SAFE_PATH_SEGMENT_RE.test(value);
}

export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.startsWith("/") || value.includes("\\") || value.includes("//")) {
    return false;
  }
  return value.split("/").every((segment) => isSafeFileName(segment));
}

export function isSafeGlob(value: string): boolean {
  if (value.length === 0 || value.startsWith("/") || value.includes("\\") || value.includes("//")) {
    return false;
  }
  return value.split("/").every((segment) => SAFE_GLOB_SEGMENT_RE.test(segment));
}

export function isValidSemver(value: string): boolean {
  return SEMVER_RE.test(value);
}

export function isHttpUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.hostname.length === 0) return false;
  if (parsed.username.length > 0 || parsed.password.length > 0) return false;
  return true;
}

export function isSafeArchiveName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/.test(value) && value.length > 4;
}

export function safeResolve(baseDir: string, relPath: string): string | null {
  if (!isSafeRelativePath(relPath)) return null;
  const base = resolve(baseDir);
  const target = resolve(base, relPath);
  if (!pathIsInside(base, target)) return null;
  return target;
}

export function normalizeSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) throw new Error("site URL must not be empty");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`invalid site URL: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`site URL must use http(s): ${raw}`);
  }
  if (parsed.hostname.length === 0) throw new Error(`site URL must include a host: ${raw}`);
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error(`site URL must not include credentials: ${raw}`);
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error(`site URL must not include a query or fragment: ${raw}`);
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${pathname}`;
}

export function joinUrl(base: string, ...segments: string[]): string {
  const left = base.replace(/\/+$/, "");
  const right = segments
    .map((segment) => segment.replace(/^\/+|\/+$/g, ""))
    .filter((segment) => segment.length > 0)
    .join("/");
  return right.length > 0 ? `${left}/${right}` : left;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function isValidRfc3339(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(
      value,
    );
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (!isValidDateString(`${match[1]}-${match[2]}-${match[3]}`)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  const zone = match[8];
  if (zone !== "Z") {
    const offsetHour = Number(match[10]);
    const offsetMinute = Number(match[11]);
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return false;
  return year >= 1;
}

export function formatUtcRfc3339(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function unixSecondsToRfc3339(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`SOURCE_DATE_EPOCH must be a non-negative integer: ${raw}`);
  }
  const seconds = Number(trimmed);
  if (!Number.isSafeInteger(seconds)) {
    throw new Error(`SOURCE_DATE_EPOCH is out of range: ${raw}`);
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`SOURCE_DATE_EPOCH is out of range: ${raw}`);
  }
  return formatUtcRfc3339(date);
}

export function expectedStrategyForGame(gameId: string): ArchCfgStrategy | undefined {
  return GAME_STRATEGIES[gameId];
}

export function expectedCompatArchiveModeForGame(gameId: string): CompatArchiveKind | undefined {
  return GAME_COMPAT_ARCHIVE_MODES[gameId];
}

export type Ajv2020Instance = InstanceType<typeof Ajv2020>;
export type Validator = ReturnType<Ajv2020Instance["compile"]>;

export interface SchemaValidators {
  validateGame: Validator;
  validateMod: Validator;
  validateCatalog: Validator;
  validatePayloads: Validator;
}

export function createAjv(): Ajv2020Instance {
  const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
  addFormats(ajv);
  return ajv;
}

export function readSchemaJson(filePath: string): Record<string, unknown> {
  const value = readJsonFile(filePath);
  if (!isRecord(value)) throw new Error(`schema must be a JSON object: ${filePath}`);
  return value;
}

export interface AjvErrorLike {
  instancePath?: string;
  message?: string;
  params?: Record<string, unknown>;
}

export function formatAjvErrors(errors: readonly AjvErrorLike[]): string[] {
  return errors.map((error) => {
    const rawPath = error.instancePath ?? "";
    const path = rawPath.length > 0 ? rawPath.replace(/^\//, "").replace(/\//g, ".") : "(root)";
    const additionalProperty =
      typeof error.params?.additionalProperty === "string"
        ? error.params.additionalProperty
        : undefined;
    if (additionalProperty !== undefined && (error.message ?? "").includes("additional properties")) {
      return `${path}: unknown property ${JSON.stringify(additionalProperty)}`;
    }
    return `${path}: ${error.message ?? "invalid"}`;
  });
}

export function loadValidators(paths: CatalogPaths): SchemaValidators {
  const sourceSchema = readSchemaJson(paths.sourceSchemaFile);
  const catalogSchema = readSchemaJson(paths.catalogSchemaFile);
  const payloadsSchema = readSchemaJson(paths.payloadsSchemaFile);
  const ajv = createAjv();
  ajv.addSchema(sourceSchema);
  ajv.addSchema(catalogSchema);
  ajv.addSchema(payloadsSchema);
  const sourceId = sourceSchema.$id;
  const catalogId = catalogSchema.$id;
  const payloadsId = payloadsSchema.$id;
  if (typeof sourceId !== "string" || typeof catalogId !== "string" || typeof payloadsId !== "string") {
    throw new Error("schemas must declare string $id values");
  }
  const validateGame = ajv.compile({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "urn:ellinify:validator:source-game",
    $ref: `${sourceId}#/$defs/game`,
  });
  const validateMod = ajv.compile({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "urn:ellinify:validator:source-mod",
    $ref: `${sourceId}#/$defs/mod`,
  });
  const validateCatalog = ajv.compile({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "urn:ellinify:validator:catalog",
    $ref: catalogId,
  });
  const validatePayloads = ajv.compile({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "urn:ellinify:validator:payloads",
    $ref: payloadsId,
  });
  return { validateGame, validateMod, validateCatalog, validatePayloads };
}

export function validateBuiltCatalogSchema(
  value: unknown,
  rootOrPaths?: string | CatalogPaths,
): string[] {
  const paths = resolvePaths(rootOrPaths);
  const schema = readSchemaJson(paths.catalogSchemaFile);
  const ajv = createAjv();
  const validate = ajv.compile(schema);
  if (validate(value)) return [];
  return formatAjvErrors(validate.errors ?? []);
}

export interface ValidationIssue {
  file: string;
  message: string;
}

export interface ValidationCounts {
  games: number;
  mods: number;
  payloads: number;
  payloadFiles: number;
}

export interface ValidatedCatalogData {
  games: SourceGame[];
  mods: SourceMod[];
  payloadIndex: PayloadIndex;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  issues: ValidationIssue[];
  counts: ValidationCounts;
  data?: ValidatedCatalogData;
}

interface PayloadLookupEntry {
  id: string;
  archive: string;
  sha256: string;
  size: number;
  files: PayloadFile[];
  fileNames: Set<string>;
}

function relFromRepo(paths: CatalogPaths, absPath: string): string {
  return relative(paths.repoRoot, absPath).split(sep).join("/");
}

function addIssue(issues: ValidationIssue[], file: string, message: string): void {
  issues.push({ file, message });
}

function addSchemaIssues(
  issues: ValidationIssue[],
  file: string,
  errors: readonly AjvErrorLike[] | null | undefined,
): void {
  for (const message of formatAjvErrors(errors ?? [])) addIssue(issues, file, message);
}

function extractPayloadLookup(rawIndex: PayloadIndex): PayloadLookupEntry[] {
  return rawIndex.payloads.map((entry) => ({
    id: entry.id,
    archive: entry.archive,
    sha256: entry.sha256,
    size: entry.size,
    files: entry.files,
    fileNames: new Set(entry.files.map((file) => file.name)),
  }));
}

function validateRecipeSemantics(
  issues: ValidationIssue[],
  paths: CatalogPaths,
  file: string,
  gameId: string | undefined,
  recipe: unknown,
  payloadFiles: Set<string> | undefined,
): void {
  if (!isRecord(recipe)) return;
  if (isRecord(recipe.config_line)) {
    const cl = recipe.config_line;
    const clFile = `${file}#/recipe/config_line`;
    if (typeof cl.path === "string") {
      if (!isSafeRelativePath(cl.path)) {
        addIssue(issues, clFile, `path is not a safe relative path: ${JSON.stringify(cl.path)}`);
      } else if (cl.path !== ARCHCFG_REL) {
        addIssue(issues, clFile, `path must be ${JSON.stringify(ARCHCFG_REL)}, got ${JSON.stringify(cl.path)}`);
      }
    }
    if (typeof cl.line === "string") {
      const line = cl.line.trim();
      if (line !== OVERLAY_LINE && line !== "../el_overlay") {
        addIssue(issues, clFile, `line must be ${JSON.stringify(OVERLAY_LINE)}, got ${JSON.stringify(cl.line)}`);
      }
    }
    if (cl.require_crlf !== true) {
      addIssue(issues, clFile, "require_crlf must be true");
    }
    if (typeof cl.strategy === "string") {
      const expected = gameId ? expectedStrategyForGame(gameId) : undefined;
      if (expected !== undefined && cl.strategy !== expected) {
        addIssue(
          issues,
          clFile,
          `strategy ${JSON.stringify(cl.strategy)} is wrong for game ${JSON.stringify(gameId)} (expected ${JSON.stringify(expected)})`,
        );
      }
    }
  }
  if (!Array.isArray(recipe.styles)) {
    addIssue(issues, `${file}#/recipe/styles`, "recipe.styles must be a non-empty array");
    return;
  }
  if (recipe.styles.length === 0) {
    addIssue(issues, `${file}#/recipe/styles`, "recipe.styles must not be empty");
  }
  const styleIds = new Set<string>();
  const styleNames = new Set<string>();
  recipe.styles.forEach((styleRaw, styleIndex) => {
    if (!isRecord(styleRaw)) return;
    const styleFile = `${file}#/recipe/styles/${styleIndex}`;
    const styleId = typeof styleRaw.id === "string" ? styleRaw.id : undefined;
    if (styleId !== undefined) {
      if (styleIds.has(styleId)) {
        addIssue(issues, styleFile, `duplicate recipe style id: ${JSON.stringify(styleId)}`);
      }
      styleIds.add(styleId);
    }
    if (typeof styleRaw.name_el === "string") {
      if (styleRaw.name_el.trim().length === 0) {
        addIssue(issues, styleFile, "style name_el must not be empty");
      }
      if (styleNames.has(styleRaw.name_el)) {
        addIssue(issues, styleFile, `duplicate recipe style name: ${JSON.stringify(styleRaw.name_el)}`);
      }
      styleNames.add(styleRaw.name_el);
    }
    if (typeof styleRaw.description_el === "string" && styleRaw.description_el.trim().length === 0) {
      addIssue(issues, styleFile, "style description_el must not be empty");
    }
    const dests = new Set<string>();
    const filesRaw = Array.isArray(styleRaw.files) ? styleRaw.files : [];
    if (filesRaw.length === 0) {
      addIssue(issues, styleFile, "style files must not be empty");
    }
    filesRaw.forEach((fileRaw, index) => {
      if (!isRecord(fileRaw)) return;
      const itemFile = `${styleFile}/files/${index}`;
      const payloadFile = typeof fileRaw.payload_file === "string" ? fileRaw.payload_file : undefined;
      const dest = typeof fileRaw.dest === "string" ? fileRaw.dest : undefined;
      if (payloadFile !== undefined) {
        if (!isSafeFileName(payloadFile)) {
          addIssue(issues, itemFile, `payload_file is not a safe file name: ${JSON.stringify(payloadFile)}`);
        } else if (payloadFiles && !payloadFiles.has(payloadFile)) {
          addIssue(issues, itemFile, `payload_file ${JSON.stringify(payloadFile)} is not present in payload.files`);
        }
      }
      if (dest !== undefined) {
        if (!isSafeRelativePath(dest)) {
          addIssue(issues, itemFile, `dest is not a safe relative path: ${JSON.stringify(dest)}`);
        } else {
          if (!dest.startsWith(`${OVERLAY_DIR}/`)) {
            addIssue(issues, itemFile, `dest must stay inside ${JSON.stringify(`${OVERLAY_DIR}/`)}: ${JSON.stringify(dest)}`);
          }
          if (dests.has(dest)) {
            addIssue(issues, itemFile, `duplicate recipe destination: ${JSON.stringify(dest)}`);
          }
        }
        dests.add(dest);
      }
    });
    if (isRecord(styleRaw.compat_archive_mode)) {
      const compat = styleRaw.compat_archive_mode;
      const compatFile = `${styleFile}/compat_archive_mode`;
      if (typeof gameId === "string" && GAME_STRATEGIES[gameId] !== undefined) {
        const expectedCompat = expectedCompatArchiveModeForGame(gameId);
        if (expectedCompat === undefined) {
          addIssue(issues, compatFile, `compat_archive_mode is not supported for game ${JSON.stringify(gameId)}`);
        } else if (typeof compat.kind === "string" && compat.kind !== expectedCompat) {
          addIssue(
            issues,
            compatFile,
            `kind ${JSON.stringify(compat.kind)} is wrong for game ${JSON.stringify(gameId)} (expected ${JSON.stringify(expectedCompat)})`,
          );
        }
      }
      if (Array.isArray(compat.required_payload_files)) {
        const seen = new Set<string>();
        compat.required_payload_files.forEach((nameRaw, index) => {
          if (typeof nameRaw !== "string") return;
          const itemFile = `${styleFile}/compat_archive_mode/required_payload_files/${index}`;
          if (!isSafeFileName(nameRaw)) {
            addIssue(issues, itemFile, `unsafe payload file name: ${JSON.stringify(nameRaw)}`);
            return;
          }
          if (seen.has(nameRaw)) addIssue(issues, itemFile, `duplicate payload file: ${JSON.stringify(nameRaw)}`);
          seen.add(nameRaw);
          if (payloadFiles && !payloadFiles.has(nameRaw)) {
            addIssue(
              issues,
              itemFile,
              `required payload file ${JSON.stringify(nameRaw)} is not present in payload.files`,
            );
          }
        });
      }
    }
  });
  void paths;
}

export function validateCatalog(rootOrPaths?: string | CatalogPaths): ValidationResult {
  const paths = resolvePaths(rootOrPaths);
  const issues: ValidationIssue[] = [];
  const counts: ValidationCounts = { games: 0, mods: 0, payloads: 0, payloadFiles: 0 };

  let validators: SchemaValidators;
  try {
    validators = loadValidators(paths);
  } catch (error) {
    return {
      ok: false,
      errors: [`catalog/schema: ${errorMessage(error)}`],
      issues: [{ file: "catalog/schema", message: errorMessage(error) }],
      counts,
    };
  }

  let payloadIndexCandidate: PayloadIndex | undefined;
  let payloadLookup: PayloadLookupEntry[] = [];
  const indexRel = relFromRepo(paths, paths.payloadIndexFile);

  if (!existsSync(paths.payloadIndexFile)) {
    addIssue(issues, indexRel, "payload index not found");
  } else {
    let rawIndex: unknown;
    try {
      rawIndex = readJsonFile(paths.payloadIndexFile);
    } catch (error) {
      addIssue(issues, indexRel, errorMessage(error));
    }
    if (rawIndex !== undefined) {
      const schemaOk = validators.validatePayloads(rawIndex);
      if (!schemaOk) addSchemaIssues(issues, indexRel, validators.validatePayloads.errors);
      if (schemaOk && isRecord(rawIndex)) {
        payloadIndexCandidate = rawIndex as unknown as PayloadIndex;
        payloadLookup = extractPayloadLookup(payloadIndexCandidate);
        counts.payloads = payloadIndexCandidate.payloads.length;
        counts.payloadFiles = payloadIndexCandidate.payloads.reduce(
          (sum, entry) => sum + entry.files.length,
          0,
        );
      }
      const payloadsRaw = isRecord(rawIndex) && Array.isArray(rawIndex.payloads) ? rawIndex.payloads : [];
      const ids = new Set<string>();
      const archives = new Set<string>();
      payloadsRaw.forEach((entryRaw, index) => {
        if (!isRecord(entryRaw)) return;
        const entryFile = `${indexRel}#/payloads/${index}`;
        const id = typeof entryRaw.id === "string" ? entryRaw.id : undefined;
        const archive = typeof entryRaw.archive === "string" ? entryRaw.archive : undefined;
        if (id !== undefined) {
          if (ids.has(id)) addIssue(issues, entryFile, `duplicate payload id ${JSON.stringify(id)}`);
          ids.add(id);
        }
        if (archive !== undefined) {
          if (archives.has(archive)) {
            addIssue(issues, entryFile, `duplicate payload archive ${JSON.stringify(archive)}`);
          }
          archives.add(archive);
        }
        if (typeof entryRaw.size === "number" && entryRaw.size <= 0) {
          addIssue(issues, entryFile, "payload size must be greater than 0");
        }
        const filesRaw = Array.isArray(entryRaw.files) ? entryRaw.files : [];
        const filesByName = new Map<string, { sha256: string; size: number }>();
        filesRaw.forEach((fileRaw, fileIndex) => {
          if (!isRecord(fileRaw)) return;
          const fileItem = `${entryFile}/files/${fileIndex}`;
          const name = typeof fileRaw.name === "string" ? fileRaw.name : undefined;
          const sha = typeof fileRaw.sha256 === "string" ? fileRaw.sha256 : "";
          const size = typeof fileRaw.size === "number" ? fileRaw.size : Number.NaN;
          if (name === undefined) return;
          if (!isSafeFileName(name)) {
            addIssue(issues, fileItem, `payload file name is not safe: ${JSON.stringify(name)}`);
          }
          if (typeof fileRaw.size === "number" && fileRaw.size <= 0) {
            addIssue(issues, fileItem, "payload file size must be greater than 0");
          }
          if (filesByName.has(name)) {
            addIssue(issues, fileItem, `duplicate payload file name ${JSON.stringify(name)}`);
          }
          filesByName.set(name, { sha256: sha, size });
        });
        if (archive === undefined) return;
        if (!isSafeArchiveName(archive)) {
          addIssue(issues, entryFile, `archive name is not safe: ${JSON.stringify(archive)}`);
          return;
        }
        const archivePath = join(paths.payloadsDir, archive);
        if (!existsSync(archivePath) || !statSync(archivePath).isFile()) {
          addIssue(issues, entryFile, `missing payload archive: catalog/payloads/${archive} (run \`bun run payloads:fetch\`)`);
          return;
        }
        let zipBytes: Uint8Array;
        try {
          zipBytes = new Uint8Array(readFileSync(archivePath));
        } catch (error) {
          addIssue(issues, entryFile, `could not read archive ${archive}: ${errorMessage(error)}`);
          return;
        }
        if (zipBytes.length > MAX_PAYLOAD_TOTAL_BYTES) {
          addIssue(
            issues,
            entryFile,
            `archive ${archive} size exceeds the limit of ${MAX_PAYLOAD_TOTAL_BYTES} bytes`,
          );
          return;
        }
        if (typeof entryRaw.size === "number" && zipBytes.length !== entryRaw.size) {
          addIssue(
            issues,
            entryFile,
            `archive size mismatch for ${archive}: index=${entryRaw.size}, file=${zipBytes.length}`,
          );
        }
        if (typeof entryRaw.sha256 === "string") {
          const actualSha = sha256Bytes(zipBytes);
          if (actualSha !== entryRaw.sha256) {
            addIssue(
              issues,
              entryFile,
              `archive sha256 mismatch for ${archive}: index=${entryRaw.sha256}, file=${actualSha}`,
            );
          }
        }
        let extracted: Record<string, Uint8Array>;
        const guardIssues: string[] = [];
        let seenEntries = 0;
        let declaredBytes = 0;
        const expectedNameSet = new Set(filesByName.keys());
        try {
          extracted = unzipSync(zipBytes, {
            filter: (file) => {
              seenEntries += 1;
              declaredBytes += file.originalSize;
              // Package zips (v0.3.0+) may include README/tools/installer files and
              // keep the payload files under `payload/`. Extra entries are ignored
              // (never extracted); every entry still counts toward the limits and
              // must have a safe path.
              const isDir = file.name.endsWith("/");
              const entryPath = isDir ? file.name.slice(0, -1) : file.name;
              if (!isSafeZipEntryPath(entryPath)) {
                guardIssues.push(`unsafe zip entry name ${JSON.stringify(file.name)}`);
                return false;
              }
              const fileType = (file.attrs >>> 16) & 0o170000;
              if (isDir) {
                if (fileType !== 0 && fileType !== 0o040000) {
                  guardIssues.push(`non-regular zip entry ${file.name}`);
                }
                return false;
              }
              if (fileType !== 0 && fileType !== 0o100000) {
                guardIssues.push(`non-regular zip entry ${file.name}`);
                return false;
              }
              if (seenEntries > MAX_PAYLOAD_ENTRIES) {
                if (seenEntries === MAX_PAYLOAD_ENTRIES + 1) {
                  guardIssues.push(
                    `payload archive has more than ${MAX_PAYLOAD_ENTRIES} entries (limit)`,
                  );
                }
                return false;
              }
              if (declaredBytes > MAX_PAYLOAD_TOTAL_BYTES) {
                if (declaredBytes - file.originalSize <= MAX_PAYLOAD_TOTAL_BYTES) {
                  guardIssues.push(
                    `payload archive uncompressed size exceeds the limit of ${MAX_PAYLOAD_TOTAL_BYTES} bytes`,
                  );
                }
                return false;
              }
              return payloadEntryName(file.name, expectedNameSet) !== null;
            },
          });
        } catch (error) {
          addIssue(issues, entryFile, `archive is not a valid zip: ${archive}: ${errorMessage(error)}`);
          return;
        }
        for (const guard of guardIssues) {
          addIssue(issues, entryFile, `payload archive guard: ${guard} in ${archive}`);
        }
        const extractedNames = Object.keys(extracted);
        if (extractedNames.length > MAX_PAYLOAD_ENTRIES) {
          addIssue(
            issues,
            entryFile,
            `payload archive has ${extractedNames.length} entries, more than the limit of ${MAX_PAYLOAD_ENTRIES}`,
          );
        }
        let totalExtractedBytes = 0;
        for (const name of extractedNames) {
          totalExtractedBytes += extracted[name]?.length ?? 0;
        }
        if (totalExtractedBytes > MAX_PAYLOAD_TOTAL_BYTES) {
          addIssue(
            issues,
            entryFile,
            `payload uncompressed size ${totalExtractedBytes} exceeds the limit of ${MAX_PAYLOAD_TOTAL_BYTES} bytes`,
          );
        }
        const byPayloadName = new Map<string, Uint8Array>();
        for (const name of extractedNames) {
          const flat = payloadEntryName(name, expectedNameSet);
          if (flat === null) continue;
          if (byPayloadName.has(flat)) {
            addIssue(issues, entryFile, `archive ${archive} has duplicate payload entry ${JSON.stringify(flat)}`);
            continue;
          }
          byPayloadName.set(flat, extracted[name]!);
        }
        for (const [name, expected] of filesByName) {
          const data = byPayloadName.get(name);
          if (!data) {
            addIssue(issues, entryFile, `archive ${archive} is missing payload file ${JSON.stringify(name)}`);
            continue;
          }
          if (!Number.isNaN(expected.size) && data.length !== expected.size) {
            addIssue(
              issues,
              entryFile,
              `payload file ${JSON.stringify(name)} size mismatch: index=${expected.size}, zip=${data.length}`,
            );
          }
          const actualSha = sha256Bytes(data);
          if (expected.sha256.length > 0 && actualSha !== expected.sha256) {
            addIssue(
              issues,
              entryFile,
              `payload file ${JSON.stringify(name)} sha256 mismatch: index=${expected.sha256}, zip=${actualSha}`,
            );
          }
        }
      });
    }
  }

  interface RawGameEntry {
    file: string;
    raw: unknown;
    id: string | undefined;
  }
  const rawGames: RawGameEntry[] = [];
  const gameIds = new Set<string>();
  const gameModRefs = new Map<string, Set<string>>();
  const storeAppIds = new Map<string, string>();

  const gameFiles = collectGameFiles(paths);
  if (!existsSync(paths.gamesDir) || !statSync(paths.gamesDir).isDirectory()) {
    addIssue(issues, relFromRepo(paths, paths.gamesDir), "games directory not found");
  }
  for (const absPath of gameFiles) {
    const file = relFromRepo(paths, absPath);
    let raw: unknown;
    try {
      raw = readJsonFile(absPath);
    } catch (error) {
      addIssue(issues, file, errorMessage(error));
      continue;
    }
    const schemaOk = validators.validateGame(raw);
    if (!schemaOk) addSchemaIssues(issues, file, validators.validateGame.errors);
    const id = isRecord(raw) && typeof raw.id === "string" ? raw.id : undefined;
    if (isRecord(raw)) {
      if (id !== undefined) {
        if (gameIds.has(id)) addIssue(issues, file, `duplicate game id ${JSON.stringify(id)}`);
        gameIds.add(id);
        const baseName = absPath.split(sep).pop() ?? "";
        if (baseName !== `${id}.json`) {
          addIssue(issues, file, `game file name must match id ${JSON.stringify(`${id}.json`)}`);
        }
        const platforms = Array.isArray(raw.platforms) ? raw.platforms : [];
        if (platforms.length === 0) {
          addIssue(issues, file, "platforms must not be empty");
        }
        if (Array.isArray(raw.mods)) {
          if (raw.mods.length === 0) addIssue(issues, file, "mods must not be empty");
          const refs = new Set<string>();
          raw.mods.forEach((modIdRaw, index) => {
            if (typeof modIdRaw !== "string") return;
            if (refs.has(modIdRaw)) {
              addIssue(issues, `${file}#/mods/${index}`, `duplicate mod reference ${JSON.stringify(modIdRaw)}`);
            }
            refs.add(modIdRaw);
          });
          gameModRefs.set(id, refs);
        }
      }
      for (const field of ["title", "title_el", "summary_el"] as const) {
        const value = raw[field];
        if (typeof value === "string" && value.trim().length === 0) {
          addIssue(issues, file, `${field} must not be empty`);
        }
      }
      if (Array.isArray(raw.stores)) {
        const storeKinds = new Set<string>();
        raw.stores.forEach((storeRaw, index) => {
          if (!isRecord(storeRaw)) return;
          const storeFile = `${file}#/stores/${index}`;
          const store = typeof storeRaw.store === "string" ? storeRaw.store : undefined;
          if (store !== undefined) {
            if (storeKinds.has(store)) {
              addIssue(issues, storeFile, `duplicate store ${JSON.stringify(store)}`);
            }
            storeKinds.add(store);
          }
          const appId = typeof storeRaw.app_id === "string" ? storeRaw.app_id : undefined;
          const hints = Array.isArray(storeRaw.steam_dir_hints) ? storeRaw.steam_dir_hints : [];
          if (store === "steam") {
            if (appId === undefined) {
              addIssue(issues, `${storeFile}/app_id`, "steam store requires a string app_id");
            }
            if (hints.length === 0) {
              addIssue(
                issues,
                `${storeFile}/steam_dir_hints`,
                "steam store requires at least one steam_dir_hints entry",
              );
            }
          }
          const seenHints = new Set<string>();
          hints.forEach((hintRaw, hintIndex) => {
            if (typeof hintRaw !== "string") return;
            if (hintRaw.trim().length === 0) {
              addIssue(
                issues,
                `${storeFile}/steam_dir_hints/${hintIndex}`,
                "steam_dir_hints entry must not be empty",
              );
            }
            if (seenHints.has(hintRaw)) {
              addIssue(
                issues,
                `${storeFile}/steam_dir_hints/${hintIndex}`,
                `duplicate steam_dir_hints entry ${JSON.stringify(hintRaw)}`,
              );
            }
            seenHints.add(hintRaw);
          });
          if (store !== undefined && appId !== undefined) {
            const appKey = `${store}:${appId}`;
            const existing = storeAppIds.get(appKey);
            if (existing !== undefined && existing !== file) {
              addIssue(
                issues,
                storeFile,
                `duplicate ${store} app_id ${JSON.stringify(appId)} (already used by ${existing})`,
              );
            } else {
              storeAppIds.set(appKey, file);
            }
          }
        });
      }
      if (isRecord(raw.validation) && Array.isArray(raw.validation.strong_markers)) {
        if (!raw.validation.strong_markers.includes(ARCHCFG_REL)) {
          addIssue(
            issues,
            `${file}#/validation/strong_markers`,
            `strong_markers must include ${JSON.stringify(ARCHCFG_REL)}`,
          );
        }
      }
    }
    rawGames.push({ file, raw, id });
  }
  counts.games = gameFiles.length;

  interface RawModEntry {
    file: string;
    raw: unknown;
    gameId: string | undefined;
    id: string | undefined;
  }
  const rawMods: RawModEntry[] = [];
  const modKeys = new Set<string>();
  const modIdsByGame = new Map<string, Set<string>>();
  const modFiles = collectModFiles(paths);
  if (!existsSync(paths.modsDir) || !statSync(paths.modsDir).isDirectory()) {
    addIssue(issues, relFromRepo(paths, paths.modsDir), "mods directory not found");
  }

  for (const absPath of modFiles) {
    const file = relFromRepo(paths, absPath);
    let raw: unknown;
    try {
      raw = readJsonFile(absPath);
    } catch (error) {
      addIssue(issues, file, errorMessage(error));
      continue;
    }
    const schemaOk = validators.validateMod(raw);
    if (!schemaOk) addSchemaIssues(issues, file, validators.validateMod.errors);
    const gameId = isRecord(raw) && typeof raw.game_id === "string" ? raw.game_id : undefined;
    const id = isRecord(raw) && typeof raw.id === "string" ? raw.id : undefined;
    if (isRecord(raw)) {
      for (const field of ["name_el", "summary_el", "license"] as const) {
        const value = raw[field];
        if (typeof value === "string" && value.trim().length === 0) {
          addIssue(issues, file, `${field} must not be empty`);
        }
      }
      if (Array.isArray(raw.notes_el)) {
        raw.notes_el.forEach((noteRaw, index) => {
          if (typeof noteRaw === "string" && noteRaw.trim().length === 0) {
            addIssue(issues, `${file}#/notes_el/${index}`, "note must not be empty");
          }
        });
      }
      if (typeof raw.version === "string" && !isValidSemver(raw.version)) {
        addIssue(issues, file, `version is not valid semver: ${JSON.stringify(raw.version)}`);
      }
      if (gameId !== undefined && id !== undefined) {
        const key = `${gameId}/${id}`;
        if (modKeys.has(key)) {
          addIssue(issues, file, `duplicate mod id ${JSON.stringify(id)} for game ${JSON.stringify(gameId)}`);
        }
        modKeys.add(key);
        const relFromMods = relative(paths.modsDir, absPath).split(sep).join("/");
        if (relFromMods !== `${gameId}/${id}.json`) {
          addIssue(issues, file, `mod file path must be catalog/mods/${gameId}/${id}.json`);
        }
        let idsForGame = modIdsByGame.get(gameId);
        if (!idsForGame) {
          idsForGame = new Set<string>();
          modIdsByGame.set(gameId, idsForGame);
        }
        idsForGame.add(id);
      }
      if (gameId !== undefined) {
        if (!gameIds.has(gameId)) {
          addIssue(issues, file, `mod references unknown game ${JSON.stringify(gameId)}`);
        } else if (id !== undefined) {
          const refs = gameModRefs.get(gameId);
          if (refs && !refs.has(id)) {
            addIssue(
              issues,
              file,
              `game ${JSON.stringify(gameId)} does not list mod ${JSON.stringify(id)} in mods`,
            );
          }
        }
      }
      if (typeof raw.released_at === "string" && !isValidDateString(raw.released_at)) {
        addIssue(issues, file, `released_at is not a valid date: ${JSON.stringify(raw.released_at)}`);
      }
      if (Array.isArray(raw.changelog_el)) {
        const seenChangelogVersions = new Set<string>();
        const releasedAt =
          typeof raw.released_at === "string" && isValidDateString(raw.released_at)
            ? raw.released_at
            : undefined;
        raw.changelog_el.forEach((entryRaw, index) => {
          if (!isRecord(entryRaw)) return;
          const entryFile = `${file}#/changelog_el/${index}`;
          if (typeof entryRaw.version === "string") {
            if (!isValidSemver(entryRaw.version)) {
              addIssue(
                issues,
                `${entryFile}/version`,
                `version is not valid semver: ${JSON.stringify(entryRaw.version)}`,
              );
            }
            if (seenChangelogVersions.has(entryRaw.version)) {
              addIssue(
                issues,
                `${entryFile}/version`,
                `duplicate changelog version ${JSON.stringify(entryRaw.version)}`,
              );
            }
            seenChangelogVersions.add(entryRaw.version);
          }
          if (typeof entryRaw.date === "string") {
            if (!isValidDateString(entryRaw.date)) {
              addIssue(
                issues,
                `${entryFile}/date`,
                `date is not a valid date: ${JSON.stringify(entryRaw.date)}`,
              );
            } else if (releasedAt !== undefined && entryRaw.date > releasedAt) {
              addIssue(
                issues,
                `${entryFile}/date`,
                `changelog date ${JSON.stringify(entryRaw.date)} is after released_at ${JSON.stringify(releasedAt)}`,
              );
            }
          }
          if (Array.isArray(entryRaw.items_el)) {
            entryRaw.items_el.forEach((itemRaw, itemIndex) => {
              if (typeof itemRaw === "string" && itemRaw.trim().length === 0) {
                addIssue(
                  issues,
                  `${entryFile}/items_el/${itemIndex}`,
                  "changelog item must not be empty",
                );
              }
            });
          }
        });
        if (
          typeof raw.version === "string" &&
          !raw.changelog_el.some(
            (entryRaw) => isRecord(entryRaw) && entryRaw.version === raw.version,
          )
        ) {
          addIssue(
            issues,
            `${file}#/changelog_el`,
            `changelog_el must include an entry for mod version ${JSON.stringify(raw.version)}`,
          );
        }
        const currentEntryIndex = raw.changelog_el.findIndex(
          (entryRaw) => isRecord(entryRaw) && entryRaw.version === raw.version,
        );
        if (
          currentEntryIndex >= 0 &&
          typeof raw.released_at === "string" &&
          typeof raw.changelog_el[currentEntryIndex]?.date === "string" &&
          raw.changelog_el[currentEntryIndex]!.date !== raw.released_at
        ) {
          addIssue(
            issues,
            `${file}#/changelog_el/${currentEntryIndex}/date`,
            `changelog date for version ${JSON.stringify(raw.version)} does not match released_at ${JSON.stringify(raw.released_at)}`,
          );
        }
      }
      if (isRecord(raw.payload)) {
        const payloadId = typeof raw.payload.id === "string" ? raw.payload.id : undefined;
        const payloadArchive = typeof raw.payload.archive === "string" ? raw.payload.archive : undefined;
        if (typeof raw.payload.url === "string" && !isHttpUrl(raw.payload.url)) {
          addIssue(
            issues,
            `${file}#/payload/url`,
            `payload.url must be an absolute http(s) URL with a host: ${JSON.stringify(raw.payload.url)}`,
          );
        }
        let matchedEntry: PayloadLookupEntry | undefined;
        if (payloadId !== undefined && payloadArchive !== undefined) {
          matchedEntry = payloadLookup.find(
            (entry) => entry.id === payloadId && entry.archive === payloadArchive,
          );
          if (!matchedEntry) {
            const sameId = payloadLookup.find((entry) => entry.id === payloadId);
            if (sameId) {
              addIssue(
                issues,
                `${file}#/payload`,
                `archive ${JSON.stringify(payloadArchive)} does not match payload index archive ${JSON.stringify(sameId.archive)} for id ${JSON.stringify(payloadId)}`,
              );
            } else {
              addIssue(
                issues,
                `${file}#/payload`,
                `payload ${JSON.stringify(payloadId)} (${JSON.stringify(payloadArchive)}) not found in catalog/payloads/index.json`,
              );
            }
          }
        }
        validateRecipeSemantics(
          issues,
          paths,
          file,
          gameId,
          raw.recipe,
          matchedEntry?.fileNames,
        );
      } else {
        validateRecipeSemantics(issues, paths, file, gameId, raw.recipe, undefined);
      }
      if (typeof raw.credits_ref === "string") {
        const creditsPath = safeResolve(paths.repoRoot, raw.credits_ref);
        if (creditsPath === null) {
          addIssue(issues, file, `credits_ref is not a safe relative path: ${JSON.stringify(raw.credits_ref)}`);
        } else {
          if (!raw.credits_ref.startsWith(CREDITS_DIR) || !raw.credits_ref.endsWith(".md")) {
            addIssue(
              issues,
              `${file}#/credits_ref`,
              `credits_ref must be a .md file under ${CREDITS_DIR}: ${JSON.stringify(raw.credits_ref)}`,
            );
          }
          if (!existsSync(creditsPath) || !statSync(creditsPath).isFile()) {
            addIssue(issues, file, `credits_ref file not found: ${raw.credits_ref}`);
          } else {
            try {
              const content = readFileSync(creditsPath, "utf8");
              if (content.trim().length === 0) {
                addIssue(issues, file, `credits_ref file is empty: ${raw.credits_ref}`);
              }
            } catch (error) {
              addIssue(issues, file, `credits_ref file could not be read: ${raw.credits_ref}: ${errorMessage(error)}`);
            }
          }
        }
      }
      if (isRecord(raw.backup)) {
        if (typeof raw.backup.dir === "string" && !isSafeFileName(raw.backup.dir)) {
          addIssue(issues, file, `backup.dir is not a safe directory name: ${JSON.stringify(raw.backup.dir)}`);
        }
        if (
          typeof raw.backup.dir === "string" &&
          Array.isArray(raw.backup.legacy_dirs) &&
          raw.backup.legacy_dirs.includes(raw.backup.dir)
        ) {
          addIssue(
            issues,
            `${file}#/backup/legacy_dirs`,
            `legacy_dirs must not include backup.dir ${JSON.stringify(raw.backup.dir)}`,
          );
        }
        if (Array.isArray(raw.backup.legacy_dirs)) {
          const seen = new Set<string>();
          raw.backup.legacy_dirs.forEach((dirRaw, index) => {
            if (typeof dirRaw !== "string") return;
            if (!isSafeFileName(dirRaw)) {
              addIssue(
                issues,
                `${file}#/backup/legacy_dirs/${index}`,
                `legacy dir is not a safe directory name: ${JSON.stringify(dirRaw)}`,
              );
            }
            if (seen.has(dirRaw)) {
              addIssue(
                issues,
                `${file}#/backup/legacy_dirs/${index}`,
                `duplicate legacy dir: ${JSON.stringify(dirRaw)}`,
              );
            }
            seen.add(dirRaw);
          });
        }
      }
    }
    rawMods.push({ file, raw, gameId, id });
  }
  counts.mods = modFiles.length;

  for (const game of rawGames) {
    if (game.id === undefined) continue;
    const refs = gameModRefs.get(game.id);
    if (!refs) continue;
    const available = modIdsByGame.get(game.id) ?? new Set<string>();
    for (const modId of refs) {
      if (!available.has(modId)) {
        addIssue(issues, game.file, `game references unknown mod ${JSON.stringify(modId)}`);
      }
    }
  }

  const errors = issues.map((issue) => `${issue.file}: ${issue.message}`);
  const ok = issues.length === 0;
  let data: ValidatedCatalogData | undefined;
  if (ok && payloadIndexCandidate) {
    data = {
      games: rawGames.map((game) => game.raw as SourceGame).sort((a, b) => compareStrings(a.id, b.id)),
      mods: rawMods.map((mod) => mod.raw as SourceMod),
      payloadIndex: payloadIndexCandidate,
    };
  }
  return { ok, errors, issues, counts, data };
}

export interface BuildOptions {
  repoRoot?: string;
  siteUrl?: string;
  generatedAt?: string;
  env?: Record<string, string | undefined>;
}

export interface GenerateOptions extends BuildOptions {
  fallbackSiteUrl?: string;
  fallbackGeneratedAt?: string;
  paths?: CatalogPaths;
}

export interface GeneratedOutputs {
  paths: CatalogPaths;
  catalog: BuiltCatalog;
  catalogJson: string;
  checksums: string;
  files: Map<string, Uint8Array>;
}

export interface CheckResult {
  ok: boolean;
  errors: string[];
}

interface ExistingMetadata {
  site_url?: string;
  generated_at?: string;
}

function readExistingMetadata(paths: CatalogPaths): ExistingMetadata | undefined {
  for (const candidate of [paths.distCatalogFile, paths.websiteCatalogFile]) {
    if (!existsSync(candidate) || !statSync(candidate).isFile()) continue;
    try {
      const value = readJsonFile(candidate);
      if (!isRecord(value)) continue;
      const metadata: ExistingMetadata = {};
      if (typeof value.site_url === "string") metadata.site_url = value.site_url;
      if (typeof value.generated_at === "string") metadata.generated_at = value.generated_at;
      if (metadata.site_url !== undefined || metadata.generated_at !== undefined) return metadata;
    } catch {
      continue;
    }
  }
  return undefined;
}

function withScheme(host: string): string {
  return /^https?:\/\//i.test(host) ? host : `https://${host}`;
}

export function resolveSiteUrl(
  explicit: string | undefined,
  env: Record<string, string | undefined>,
  fallback?: string,
): string {
  if (explicit !== undefined) return normalizeSiteUrl(explicit);
  const envValue = env.ELLINIFY_SITE_URL?.trim() || env.SITE_URL?.trim();
  if (envValue !== undefined && envValue.length > 0) return normalizeSiteUrl(envValue);
  const vercelProduction = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProduction && env.VERCEL_ENV === "production") {
    return normalizeSiteUrl(withScheme(vercelProduction));
  }
  const vercelUrl = env.VERCEL_URL?.trim();
  if (vercelUrl) return normalizeSiteUrl(withScheme(vercelUrl));
  if (vercelProduction) return normalizeSiteUrl(withScheme(vercelProduction));
  if (fallback !== undefined) return normalizeSiteUrl(fallback);
  return DEFAULT_SITE_URL;
}

export function resolveGeneratedAt(
  explicit: string | undefined,
  env: Record<string, string | undefined>,
  fallback?: string,
): string {
  if (explicit !== undefined) {
    const trimmed = explicit.trim();
    if (!isValidRfc3339(trimmed)) {
      throw new Error(`invalid --generated-at value (expected RFC3339): ${explicit}`);
    }
    return trimmed;
  }
  const epoch = env.SOURCE_DATE_EPOCH?.trim();
  if (epoch !== undefined && epoch.length > 0) return unixSecondsToRfc3339(epoch);
  if (fallback !== undefined && isValidRfc3339(fallback)) return fallback;
  return formatUtcRfc3339(new Date());
}

function buildOutputs(
  paths: CatalogPaths,
  data: ValidatedCatalogData,
  siteUrl: string,
  generatedAt: string,
): GeneratedOutputs {
  const modsByGame = new Map<string, SourceMod>();
  for (const mod of data.mods) modsByGame.set(`${mod.game_id}/${mod.id}`, mod);
  const payloadsById = new Map<string, PayloadIndex["payloads"][number]>();
  for (const entry of data.payloadIndex.payloads) payloadsById.set(`${entry.id}/${entry.archive}`, entry);

  const games: BuiltGame[] = [];
  for (const game of data.games) {
    const builtMods: BuiltMod[] = [];
    for (const modId of game.mods) {
      const sourceMod = modsByGame.get(`${game.id}/${modId}`);
      if (!sourceMod) throw new Error(`mod ${game.id}/${modId} not found while building`);
      const entry = payloadsById.get(`${sourceMod.payload.id}/${sourceMod.payload.archive}`);
      if (!entry) throw new Error(`payload index entry not found for mod ${game.id}/${modId}`);
      const payload: PayloadSpec = {
        url:
          typeof sourceMod.payload.url === "string" && sourceMod.payload.url.length > 0
            ? sourceMod.payload.url
            : joinUrl(siteUrl, "downloads", entry.archive),
        sha256: entry.sha256,
        size: entry.size,
        files: entry.files.map((file) => ({
          name: file.name,
          sha256: file.sha256,
          size: file.size,
        })),
      };
      builtMods.push({ ...sourceMod, payload });
    }
    games.push({ ...game, mods: builtMods });
  }

  const catalog: BuiltCatalog = {
    schema_version: 1,
    generated_at: generatedAt,
    app_min_version: APP_MIN_VERSION,
    site_url: siteUrl,
    games,
  };

  const schemaErrors = validateBuiltCatalogSchema(catalog, paths);
  if (schemaErrors.length > 0) {
    throw new Error(`built catalog failed schema validation:\n${schemaErrors.map((e) => ` - ${e}`).join("\n")}`);
  }
  for (const game of catalog.games) {
    for (const mod of game.mods) {
      if (!isHttpUrl(mod.payload.url)) {
        throw new Error(`built payload URL must be an absolute http(s) URL with a host: ${mod.payload.url}`);
      }
    }
  }

  const catalogJson = serializeJson(catalog);
  const catalogBytes = utf8Bytes(catalogJson);
  const archiveNames = data.payloadIndex.payloads.map((entry) => entry.archive).sort(compareStrings);
  const archiveBytes = new Map<string, Uint8Array>();
  for (const archive of archiveNames) {
    const archivePath = join(paths.payloadsDir, archive);
    archiveBytes.set(archive, new Uint8Array(readFileSync(archivePath)));
  }

  const checksumEntries = [
    { relPath: "catalog/v1/catalog.json", bytes: catalogBytes },
    ...archiveNames.map((archive) => ({
      relPath: `downloads/${archive}`,
      bytes: archiveBytes.get(archive) as Uint8Array,
    })),
  ].sort((a, b) => compareStrings(a.relPath, b.relPath));
  const checksums = `${checksumEntries
    .map((entry) => `${sha256Bytes(entry.bytes)}  ${entry.relPath}`)
    .join("\n")}\n`;

  const files = new Map<string, Uint8Array>();
  files.set(paths.distCatalogFile, catalogBytes);
  for (const archive of archiveNames) {
    files.set(join(paths.distDownloadsDir, archive), archiveBytes.get(archive) as Uint8Array);
  }
  files.set(paths.distChecksumsFile, utf8Bytes(checksums));
  files.set(paths.websiteCatalogFile, catalogBytes);
  for (const archive of archiveNames) {
    files.set(join(paths.websiteDownloadsDir, archive), archiveBytes.get(archive) as Uint8Array);
  }
  files.set(paths.websiteGeneratedCatalogFile, catalogBytes);

  return { paths, catalog, catalogJson, checksums, files };
}

export function generateCatalogOutputs(options: GenerateOptions = {}): GeneratedOutputs {
  const paths = options.paths ?? createCatalogPaths(options.repoRoot);
  const env = options.env ?? process.env;
  const validation = validateCatalog(paths);
  if (!validation.ok || !validation.data) {
    throw new Error(
      `catalog validation failed (${validation.errors.length} errors):\n${validation.errors
        .map((error) => ` - ${error}`)
        .join("\n")}`,
    );
  }
  const siteUrl = resolveSiteUrl(options.siteUrl, env, options.fallbackSiteUrl);
  const generatedAt = resolveGeneratedAt(options.generatedAt, env, options.fallbackGeneratedAt);
  return buildOutputs(paths, validation.data, siteUrl, generatedAt);
}

export function writeGeneratedOutputs(outputs: GeneratedOutputs): void {
  const { paths, files } = outputs;
  for (const dir of [
    paths.distCatalogDir,
    paths.distDownloadsDir,
    paths.websiteCatalogDir,
    paths.websiteDownloadsDir,
    paths.websiteGeneratedDir,
  ]) {
    removeDir(dir);
  }
  for (const [absPath, bytes] of files) {
    writeFileAtomic(absPath, bytes);
  }
}

export function buildCatalog(options: BuildOptions = {}): BuiltCatalog {
  const outputs = generateCatalogOutputs(options);
  writeGeneratedOutputs(outputs);
  return outputs.catalog;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function checkCatalogOutputs(options: BuildOptions = {}): CheckResult {
  const paths = createCatalogPaths(options.repoRoot);
  const existing = readExistingMetadata(paths);
  let outputs: GeneratedOutputs;
  try {
    // Check mode reuses existing metadata when no flag/env was supplied so repeated
    // checks do not fail just because the clock advanced.
    outputs = generateCatalogOutputs({
      ...options,
      paths,
      fallbackSiteUrl: existing?.site_url,
      fallbackGeneratedAt: existing?.generated_at,
    });
  } catch (error) {
    return { ok: false, errors: [errorMessage(error)] };
  }

  const errors: string[] = [];
  const managedDirs = [
    paths.distCatalogDir,
    paths.distDownloadsDir,
    paths.websiteCatalogDir,
    paths.websiteDownloadsDir,
    paths.websiteGeneratedDir,
  ];
  const expected = outputs.files;
  const checked = new Set<string>();

  for (const dir of managedDirs) {
    const expectedInDir = [...expected.keys()].filter((file) => pathIsInside(dir, file));
    if (existsSync(dir) && statSync(dir).isDirectory()) {
      for (const existingFile of listFilesRecursive(dir)) {
        const rel = relFromRepo(paths, existingFile);
        const wanted = expected.get(existingFile);
        if (!wanted) {
          errors.push(`unexpected stale file: ${rel}`);
          continue;
        }
        checked.add(existingFile);
        let actual: Uint8Array;
        try {
          actual = new Uint8Array(readFileSync(existingFile));
        } catch (error) {
          errors.push(`could not read output ${rel}: ${errorMessage(error)}`);
          continue;
        }
        if (!bytesEqual(actual, wanted)) errors.push(`out of date: ${rel}`);
      }
    }
    for (const file of expectedInDir) {
      if (!checked.has(file)) {
        errors.push(`missing output: ${relFromRepo(paths, file)}`);
      }
    }
  }

  for (const [absPath, wanted] of expected) {
    if (managedDirs.some((dir) => pathIsInside(dir, absPath))) continue;
    const rel = relFromRepo(paths, absPath);
    if (!existsSync(absPath) || !statSync(absPath).isFile()) {
      errors.push(`missing output: ${rel}`);
      continue;
    }
    const actual = new Uint8Array(readFileSync(absPath));
    if (!bytesEqual(actual, wanted)) errors.push(`out of date: ${rel}`);
  }

  return { ok: errors.length === 0, errors };
}

export interface BuildCliArgs {
  siteUrl?: string;
  generatedAt?: string;
  check: boolean;
}

export function parseBuildArgs(argv: readonly string[]): BuildCliArgs {
  const result: BuildCliArgs = { check: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "--") continue;
    if (arg === "--check") {
      result.check = true;
      continue;
    }
    if (arg === "--site-url" || arg === "--generated-at") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      i += 1;
      if (arg === "--site-url") result.siteUrl = value;
      else result.generatedAt = value;
      continue;
    }
    if (arg.startsWith("--site-url=")) {
      result.siteUrl = arg.slice("--site-url=".length);
      continue;
    }
    if (arg.startsWith("--generated-at=")) {
      result.generatedAt = arg.slice("--generated-at=".length);
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return result;
}
