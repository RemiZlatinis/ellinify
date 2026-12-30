#!/usr/bin/env bun
/**
 * Release-candidate verification (A29).
 *
 * Runs the complete runnable gate against the real committed payloads and the
 * built static site, writes per-step logs to `evidence/rc/*.log` and a machine
 * readable `evidence/rc/summary.json`, and exits non-zero if any step fails.
 *
 * Run from the repo root:
 *   bun run scripts/release/verify_rc.ts
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { arch as osArch, cpus, homedir, release as osRelease, type as osType, version as osVersion } from "node:os";
import { extname, join, relative, resolve, sep } from "node:path";
import { readModSources } from "../catalog/sync.ts";
import { loadPayloadSources } from "../payloads/fetch.ts";

export const REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const RC_SITE_URL = "http://127.0.0.1:8787";
export const RC_SITE_PORT = 8787;
export const RC_SOURCE_DATE_EPOCH = "1798416000";
export const RC_CATALOG_GENERATED_AT = "2026-12-28T00:00:00Z";
export const EVIDENCE_DIR = join(REPO_ROOT, "evidence", "rc");
export const WORK_DIR = join(REPO_ROOT, "target", "rc-work");
export const SITE_DIST_DIR = join(REPO_ROOT, "website", "dist");
export const CLI_BIN = join(REPO_ROOT, "target", "debug", executableName("ellinify-cli"));

const CATALOG_URL = `${RC_SITE_URL}/catalog/v1/catalog.json`;
const SOM_GAME_ID = "shadow-of-mordor-goty";
const SOW_GAME_ID = "shadow-of-war";
const MOD_ID = "greek-el";
const MOD_STYLES = ["full", "subtitles"] as const;
const PAYLOAD_SOURCES = loadPayloadSources(REPO_ROOT);
const MOD_VERSION_BY_GAME = new Map(
  readModSources(REPO_ROOT).map((source) => [source.gameId, source.version] as const),
);
const EXPECTED_PAYLOAD_BY_ARCHIVE = new Map(
  PAYLOAD_SOURCES.map((source) => [source.archive, source]),
);

function modVersionFor(gameId: string): string {
  const version = MOD_VERSION_BY_GAME.get(gameId);
  if (!version) throw new Error(`catalog has no mod version for game ${gameId}`);
  return version;
}

const HOME_DIR = process.env.HOME ?? homedir();
const CARGO_BIN_DIR = join(HOME_DIR, ".cargo", "bin");
const CARGO_EXE = join(CARGO_BIN_DIR, executableName("cargo"));
const CARGO_BIN = existsSync(CARGO_EXE) ? CARGO_EXE : "cargo";
const RUSTC_BIN = resolveToolBinary("rustc", CARGO_BIN_DIR);
const RUSTFMT_BIN = resolveToolBinary("rustfmt", CARGO_BIN_DIR);
const BASE_PATH = buildSearchPath(CARGO_BIN_DIR, process.env.PATH);
const BUN_BIN = process.execPath;

// ---------------------------------------------------------------------------
// Pure helpers (covered by scripts/release/verify_rc.test.ts)
// ---------------------------------------------------------------------------

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function pathDelimiterFor(platform: string = process.platform): string {
  return platform === "win32" ? ";" : ":";
}

/** Append `.exe` on Windows so cargo-installed tools and the CLI resolve correctly. */
export function executableName(name: string, platform: string = process.platform): string {
  if (platform === "win32" && !name.toLowerCase().endsWith(".exe")) return `${name}.exe`;
  return name;
}

/** Prepend the cargo bin dir using the platform PATH delimiter, dropping empty/duplicate entries. */
export function buildSearchPath(
  cargoBinDir: string,
  currentPath: string | undefined,
  platform: string = process.platform,
): string {
  const delimiter = pathDelimiterFor(platform);
  const parts: string[] = [];
  const seen = new Set<string>();
  const add = (part: string): void => {
    if (part.length === 0 || seen.has(part)) return;
    seen.add(part);
    parts.push(part);
  };
  add(cargoBinDir);
  if (currentPath !== undefined && currentPath.length > 0) {
    for (const part of currentPath.split(delimiter)) add(part);
  }
  return parts.join(delimiter);
}

export function resolveToolBinary(
  name: string,
  cargoBinDir: string,
  platform: string = process.platform,
  exists: (candidate: string) => boolean = existsSync,
): string {
  const candidate = join(cargoBinDir, executableName(name, platform));
  return exists(candidate) ? candidate : name;
}

export function tailText(text: string, maxChars = 1600): string {
  const limit = Math.max(0, Math.floor(maxChars));
  if (text.length <= limit) return text;
  const omitted = text.length - limit;
  if (limit === 0) return `...(truncated ${omitted} chars)...`;
  return `...(truncated ${omitted} chars)...\n${text.slice(-limit)}`;
}

/** First non-empty line, whitespace-collapsed and length-bounded, for concise error lines. */
export function summarizeError(error: string | null | undefined, maxChars = 240): string {
  const firstLine =
    (error ?? "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "(no error message)";
  const collapsed = firstLine.replace(/\s+/g, " ");
  if (maxChars <= 0) return "";
  if (collapsed.length <= maxChars) return collapsed;
  if (maxChars <= 3) return collapsed.slice(0, maxChars);
  return `${collapsed.slice(0, maxChars - 3)}...`;
}

export interface CheckCounts {
  total: number;
  passed: number;
  failed: number;
}

export function aggregateCheckCounts(items: ReadonlyArray<CheckCounts>): CheckCounts {
  let total = 0;
  let passed = 0;
  let failed = 0;
  for (const item of items) {
    total += item.total;
    passed += item.passed;
    failed += item.failed;
  }
  return { total, passed, failed };
}

/** Count marker lines (`..\el_overlay` or `../el_overlay`, trimmed, case-insensitive). */
export function countMarkerLines(text: string): number {
  let count = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().toLowerCase();
    if (line === "..\\el_overlay" || line === "../el_overlay") count += 1;
  }
  return count;
}

export function contentTypeFor(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".zip":
      return "application/zip";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
    case ".mjs":
      return "text/javascript; charset=utf-8";
    case ".woff2":
      return "font/woff2";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".ico":
      return "image/x-icon";
    case ".txt":
      return "text/plain; charset=utf-8";
    case ".webmanifest":
      return "application/manifest+json";
    default:
      return "application/octet-stream";
  }
}

/**
 * Resolve a URL pathname to a file inside distDir. Directory routes map to
 * index.html. Rejects traversal, backslashes, NUL bytes and missing files.
 */
export function resolveDistFile(distDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/")) return null;
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  if (decoded.split("/").includes("..")) return null;
  let rel = decoded.replace(/^\/+/, "");
  if (rel.length === 0 || decoded.endsWith("/")) {
    rel = `${rel}index.html`;
  }
  const root = resolve(distDir);
  const target = resolve(root, rel);
  if (target !== root && !target.startsWith(`${root}${sep}`)) return null;
  if (!existsSync(target)) return null;
  try {
    if (!statSync(target).isFile()) return null;
    const realRoot = realpathSync(root);
    const realTarget = realpathSync(target);
    if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) return null;
  } catch {
    return null;
  }
  return target;
}

export interface TreeSnapshot {
  dirs: string[];
  files: Record<string, { sha256: string; size: number }>;
}

/** Snapshot all dirs/files under root with POSIX-style relative paths. */
export function snapshotTree(root: string): TreeSnapshot {
  const dirs: string[] = [];
  const files: Record<string, { sha256: string; size: number }> = {};

  const walk = (dir: string, prefix: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const rel = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        dirs.push(rel);
        walk(full, rel);
      } else if (entry.isFile()) {
        const data = readFileSync(full);
        files[rel] = { sha256: sha256Hex(data), size: data.length };
      } else {
        files[rel] = { sha256: "special-entry", size: 0 };
      }
    }
  };

  walk(root, "");
  return { dirs: dirs.sort(), files };
}

export function treeSnapshotDigest(snapshot: TreeSnapshot): string {
  return sha256Hex(JSON.stringify(snapshot));
}

/** True when `url` is one of the pinned GitHub Releases payload URLs from the mod repos. */
export function isExpectedModReleaseUrl(url: string): boolean {
  return PAYLOAD_SOURCES.some((source) => source.url === url);
}

/** Built catalog payload URL must stay an external GitHub Releases URL, not the site URL. */
export function isExternalModReleaseUrl(url: string, archive: string): boolean {
  if (archive.length === 0 || archive.includes("/")) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username.length > 0 || parsed.password.length > 0) return false;
  if (parsed.hostname !== "github.com") return false;
  if (parsed.port.length > 0) return false;
  if (parsed.search.length > 0 || parsed.hash.length > 0) return false;
  if (!parsed.pathname.startsWith("/RemiZlatinis/")) return false;
  const source = EXPECTED_PAYLOAD_BY_ARCHIVE.get(archive);
  return source !== undefined && source.url === url;
}

// ---------------------------------------------------------------------------
// Small runtime helpers
// ---------------------------------------------------------------------------

type JsonObject = Record<string, unknown>;

function asObject(value: unknown, what: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`expected object for ${what}`);
  }
  return value as JsonObject;
}

function asArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`expected array for ${what}`);
  return value;
}

function asString(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`expected string for ${what}`);
  return value;
}

function assertCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`assertion failed: ${message}`);
}

function parseJsonText(text: string, what: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`invalid JSON for ${what}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function buildEnv(extraEnv?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...process.env, ...(extraEnv ?? {}) })) {
    if (value !== undefined) merged[key] = value;
  }
  merged.PATH = BASE_PATH;
  return merged;
}

function shellToken(value: string): string {
  return /^[A-Za-z0-9_./:=@%+-]+$/.test(value) ? value : JSON.stringify(value);
}

function formatCommand(
  binary: string,
  args: string[],
  envOverrides?: Record<string, string>,
): string {
  const envPrefix = envOverrides
    ? `${Object.entries(envOverrides)
        .map(([key, value]) => `${key}=${shellToken(value)}`)
        .join(" ")} `
    : "";
  return `${envPrefix}${[binary, ...args].map(shellToken).join(" ")}`;
}

function indentBlock(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .trimEnd()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}

function relToRepo(filePath: string): string {
  const rel = relative(REPO_ROOT, filePath);
  return rel.length > 0 && !rel.startsWith("..") ? rel.split(sep).join("/") : filePath;
}

interface CmdResult {
  code: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  display: string;
}

interface RunCmdOptions {
  env?: Record<string, string>;
  cwd?: string;
  displayBinary?: string;
  allowFailure?: boolean;
}

// ---------------------------------------------------------------------------
// Step context + runner
// ---------------------------------------------------------------------------

class StepContext {
  readonly id: string;
  readonly title: string;
  readonly startedAt: string;
  readonly lines: string[] = [];
  readonly commands: string[] = [];
  readonly notes: string[] = [];
  details: JsonObject = {};
  private checksTotal = 0;
  private checksPassed = 0;
  private checksFailed = 0;

  constructor(id: string, title: string) {
    this.id = id;
    this.title = title;
    this.startedAt = new Date().toISOString();
  }

  log(message: string): void {
    this.lines.push(message);
  }

  echo(message: string): void {
    this.lines.push(message);
    console.log(`[${this.id}] ${message}`);
  }

  note(message: string): void {
    this.notes.push(message);
    this.log(`note: ${message}`);
  }

  async run(
    binary: string,
    args: string[],
    options: RunCmdOptions = {},
  ): Promise<CmdResult> {
    const env = buildEnv(options.env);
    const shownBinary = options.displayBinary ?? binary;
    const display = formatCommand(shownBinary, args, options.env);
    this.commands.push(display);
    this.echo(`$ ${display}`);

    const startMs = performance.now();
    const proc = (() => {
      try {
        return Bun.spawn([binary, ...args], {
          cwd: options.cwd ?? REPO_ROOT,
          env,
          stdout: "pipe",
          stderr: "pipe",
        });
      } catch (spawnError) {
        const detail = spawnError instanceof Error ? spawnError.message : String(spawnError);
        throw new Error(`failed to start command: ${display}: ${detail}`);
      }
    })();
    const { stdout, stderr, code } = await (async () => {
      try {
        const [out, err, exitCode] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]);
        return { stdout: out, stderr: err, code: exitCode };
      } catch (runError) {
        const detail = runError instanceof Error ? runError.message : String(runError);
        throw new Error(`failed while reading command output: ${display}: ${detail}`);
      }
    })();
    const durationMs = Math.round(performance.now() - startMs);
    this.echo(`  exit=${code} (${durationMs}ms)`);
    if (stdout.trim().length > 0) {
      this.lines.push("  --- stdout ---", indentBlock(stdout));
    }
    if (stderr.trim().length > 0) {
      this.lines.push("  --- stderr ---", indentBlock(stderr));
    }
    const result: CmdResult = { code, stdout, stderr, durationMs, display };
    if (options.allowFailure !== true && code !== 0) {
      const excerpt = tailText(`${stderr}\n${stdout}`.trim(), 1800);
      throw new Error(`command failed (exit ${code}): ${display}\n${excerpt}`);
    }
    return result;
  }

  check(condition: unknown, message: string): asserts condition {
    this.checksTotal += 1;
    if (!condition) {
      this.checksFailed += 1;
      throw new Error(`assertion failed: ${message}`);
    }
    this.checksPassed += 1;
    this.log(`  [ok] ${message}`);
  }

  checkCounts(): CheckCounts {
    return { total: this.checksTotal, passed: this.checksPassed, failed: this.checksFailed };
  }
}

type StepStatus = "pass" | "fail" | "skip";

interface StepSummary {
  id: string;
  title: string;
  status: StepStatus;
  durationMs: number;
  logFile: string;
  checks: CheckCounts;
  commands: string[];
  notes: string[];
  details: JsonObject;
  error: string | null;
}

const steps: StepSummary[] = [];
const stepContexts: StepContext[] = [];

function writeStepLog(
  ctx: StepContext,
  status: StepStatus,
  durationMs: number,
  error: string | null,
  checks: CheckCounts,
): string {
  const logFile = join(EVIDENCE_DIR, `${ctx.id}.log`);
  const lines = [
    `=== ${ctx.id}: ${ctx.title} ===`,
    `started_at: ${ctx.startedAt}`,
    `finished_at: ${new Date().toISOString()}`,
    `repo_root: ${REPO_ROOT}`,
    `site_url: ${RC_SITE_URL}`,
    `source_date_epoch: ${RC_SOURCE_DATE_EPOCH}`,
    `duration_ms: ${durationMs}`,
    `checks: ${checks.passed}/${checks.total} passed, ${checks.failed} failed`,
    "",
    ...ctx.lines,
    "",
    `=== status: ${status.toUpperCase()} ===`,
  ];
  if (error !== null) {
    lines.push("error:", indentBlock(error));
  }
  if (ctx.notes.length > 0) {
    lines.push("notes:", ...ctx.notes.map((note) => `  - ${note}`));
  }
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    writeFileSync(logFile, `${lines.join("\n")}\n`);
  } catch (writeError) {
    const message = writeError instanceof Error ? writeError.message : String(writeError);
    console.error(`[WARN] failed to write step log ${logFile}: ${message}`);
    ctx.notes.push(`log write failed: ${message}`);
  }
  return relToRepo(logFile);
}

async function runStep(
  id: string,
  title: string,
  fn: (ctx: StepContext) => Promise<JsonObject | void>,
): Promise<void> {
  const ctx = new StepContext(id, title);
  stepContexts.push(ctx);
  const startMs = performance.now();
  let status: StepStatus = "pass";
  let error: string | null = null;
  let details: JsonObject = {};
  try {
    const result = await fn(ctx);
    if (result !== undefined) {
      ctx.details = { ...ctx.details, ...result };
    }
    details = ctx.details;
  } catch (caught) {
    status = "fail";
    error = caught instanceof Error ? caught.message : String(caught);
    ctx.log(`[FAIL] ${summarizeError(error, 500)}`);
    details = ctx.details;
  }
  const durationMs = Math.round(performance.now() - startMs);
  const checks = ctx.checkCounts();
  const logFile = writeStepLog(ctx, status, durationMs, error, checks);
  const summary: StepSummary = {
    id,
    title,
    status,
    durationMs,
    logFile,
    checks,
    commands: ctx.commands,
    notes: ctx.notes,
    details,
    error,
  };
  steps.push(summary);
  const checkSuffix = checks.total > 0 ? `, ${checks.passed}/${checks.total} checks` : "";
  if (status === "pass") {
    console.log(`[PASS] ${id} — ${title} (${durationMs}ms${checkSuffix}) -> ${logFile}`);
  } else {
    console.log(`[FAIL] ${id} — ${title} (${durationMs}ms${checkSuffix}) -> ${logFile}`);
    console.log(`       ${summarizeError(error, 300)}`);
  }
}

// ---------------------------------------------------------------------------
// Shared state between steps
// ---------------------------------------------------------------------------

let server: ReturnType<typeof Bun.serve> | null = null;
const environmentVersions: Record<string, string> = {};
const osInfo = {
  type: osType(),
  release: osRelease(),
  version: osVersion(),
  arch: osArch(),
  platform: process.platform,
  cpus: cpus().length,
};

let catalogInfo: {
  catalogFileHash: string;
  catalogGeneratedAt: string;
  siteUrl: string;
  payloads: Record<
    string,
    { archive: string; url: string; sha256: string; size: number; gameId: string }
  >;
  games: Array<{
    id: string;
    modId: string;
    version: string;
    styles: string[];
    payloadUrl: string;
    payloadSha256: string;
    payloadSize: number;
  }>;
} | null = null;
let websiteDistCatalogHash: string | null = null;
let servedCatalog: JsonObject | null = null;
let cliBuilt = false;

function stopServer(): string | null {
  if (server === null) return null;
  const active = server;
  server = null;
  try {
    active.stop(true);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function resetRunState(): void {
  const serverWarning = stopServer();
  if (serverWarning !== null) {
    console.error(`[WARN] failed to stop local site server: ${serverWarning}`);
  }
  steps.length = 0;
  stepContexts.length = 0;
  catalogInfo = null;
  websiteDistCatalogHash = null;
  servedCatalog = null;
  cliBuilt = false;
  for (const key of Object.keys(environmentVersions)) delete environmentVersions[key];
}

// ---------------------------------------------------------------------------
// Fixture / JSON helpers for CLI E2E
// ---------------------------------------------------------------------------

function findGame(state: JsonObject, gameId: string): JsonObject {
  const games = asArray(state.games, "state.games").map((item, index) =>
    asObject(item, `state.games[${index}]`),
  );
  const game = games.find((item) => item.id === gameId);
  assertCondition(game !== undefined, `game ${gameId} present in state`);
  return game;
}

function modInstallState(state: JsonObject, gameId: string): JsonObject {
  const game = findGame(state, gameId);
  const mods = asArray(game.mods, `game ${gameId} mods`).map((item, index) =>
    asObject(item, `game ${gameId} mods[${index}]`),
  );
  const mod = mods.find((item) => item.id === MOD_ID) ?? mods[0];
  assertCondition(mod !== undefined, `mod ${MOD_ID} present for ${gameId}`);
  return asObject(mod.installState, `game ${gameId} mod installState`);
}

function normalizeInstallState(installState: JsonObject): JsonObject {
  const check = installState.check === null || installState.check === undefined
    ? null
    : asObject(installState.check, "installState.check");
  return {
    status: installState.status ?? null,
    installedModId: installState.installedModId ?? null,
    installedVersion: installState.installedVersion ?? null,
    installedAt: installState.installedAt ?? null,
    mode: installState.mode ?? null,
    installedStyle: installState.installedStyle ?? null,
    checkOk: check === null ? null : check.ok ?? null,
  };
}

function checkReportSummary(report: unknown, what: string): {
  ok: boolean;
  itemCount: number;
  failItems: string[];
  items: Array<{ id: string; status: string }>;
} {
  const reportObj = asObject(report, what);
  const items = asArray(reportObj.items, `${what}.items`).map((item, index) =>
    asObject(item, `${what}.items[${index}]`),
  );
  const failItems: string[] = [];
  const summarized: Array<{ id: string; status: string }> = [];
  for (const item of items) {
    const id = asString(item.id, `${what} item id`);
    const status = asString(item.status, `${what} item status`);
    summarized.push({ id, status });
    if (status === "fail") failItems.push(id);
  }
  return {
    ok: reportObj.ok === true,
    itemCount: items.length,
    failItems,
    items: summarized,
  };
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function stepEnvironment(ctx: StepContext): Promise<JsonObject> {
  ctx.echo(`os: ${osInfo.type} ${osInfo.release} ${osInfo.arch} (cpus=${osInfo.cpus})`);
  ctx.log(`os.version: ${osInfo.version}`);
  ctx.log(`repo_root: ${REPO_ROOT}`);
  ctx.log(`HOME: ${HOME_DIR}`);
  ctx.log(`cargo_bin_dir: ${CARGO_BIN_DIR}`);
  ctx.log(`cargo_exe_exists: ${existsSync(CARGO_EXE)}`);
  ctx.log(`PATH (for child cargo commands): ${BASE_PATH}`);

  const probes: Array<[string, string, string[]]> = [
    ["bun", BUN_BIN, ["--version"]],
    ["node", "node", ["--version"]],
    ["python3", "python3", ["--version"]],
    ["git", "git", ["--version"]],
    ["rustc", RUSTC_BIN, ["--version"]],
    ["cargo", CARGO_BIN, ["--version"]],
    ["rustfmt", RUSTFMT_BIN, ["--version"]],
    ["cargo-clippy", CARGO_BIN, ["clippy", "--version"]],
  ];
  for (const [key, binary, args] of probes) {
    const displayBinary =
      binary === BUN_BIN
        ? "bun"
        : binary === CARGO_BIN
          ? "cargo"
          : binary === RUSTC_BIN
            ? "rustc"
            : binary === RUSTFMT_BIN
              ? "rustfmt"
              : binary;
    const result = await ctx.run(binary, args, { displayBinary });
    environmentVersions[key] = `${result.stdout}${result.stderr}`.trim();
  }
  ctx.check(existsSync(CARGO_EXE), `cargo binary exists at ${CARGO_EXE}`);
  ctx.check(environmentVersions.bun?.startsWith("1."), "bun version reported");
  ctx.check(environmentVersions.rustc?.startsWith("rustc "), "rustc version reported");
  ctx.check(environmentVersions.cargo?.startsWith("cargo "), "cargo version reported");

  await ctx.run(BUN_BIN, ["install", "--frozen-lockfile"], { displayBinary: "bun" });

  // Probe the GitHub Releases payload assets that the built catalog will reference.
  const githubReleaseAssets: Array<{
    archive: string;
    url: string;
    status: number;
    contentLength: number | null;
  }> = [];
  for (const source of PAYLOAD_SOURCES) {
    const response = await fetch(source.url, { method: "HEAD", redirect: "follow" });
    const lengthHeader = response.headers.get("content-length");
    const contentLength = lengthHeader === null ? null : Number(lengthHeader);
    ctx.log(
      `HEAD ${source.url} -> status=${response.status} content-length=${lengthHeader ?? "(none)"} expected=${source.size}`,
    );
    ctx.check(response.status === 200, `GitHub release asset reachable (HTTP 200): ${source.archive}`);
    ctx.check(
      contentLength === null || contentLength === source.size,
      `GitHub release asset content-length matches ${source.size}: ${source.archive}`,
    );
    githubReleaseAssets.push({
      archive: source.archive,
      url: source.url,
      status: response.status,
      contentLength,
    });
  }
  return {
    versions: { ...environmentVersions },
    os: osInfo,
    cargoPath: CARGO_BIN_DIR,
    githubReleaseAssets,
  };
}

async function stepCatalogBuildLocal(ctx: StepContext): Promise<JsonObject> {
  const env = {
    SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH,
    ELLINIFY_SITE_URL: RC_SITE_URL,
  };
  await ctx.run(
    BUN_BIN,
    ["run", "catalog:build", "--site-url", RC_SITE_URL],
    { displayBinary: "bun", env },
  );

  const distCatalogPath = join(REPO_ROOT, "dist", "catalog", "v1", "catalog.json");
  const websitePublicCatalogPath = join(REPO_ROOT, "website", "public", "catalog", "v1", "catalog.json");
  const websiteGeneratedCatalogPath = join(REPO_ROOT, "website", "src", "generated", "catalog.json");
  for (const filePath of [distCatalogPath, websitePublicCatalogPath, websiteGeneratedCatalogPath]) {
    ctx.check(existsSync(filePath), `catalog build output exists: ${relToRepo(filePath)}`);
  }
  const catalogBytes = readFileSync(distCatalogPath);
  const catalogHash = sha256Hex(catalogBytes);
  const catalog = asObject(parseJsonText(catalogBytes.toString("utf8"), "built catalog"), "built catalog");
  ctx.check(catalog.schema_version === 1, "built catalog schema_version == 1");
  ctx.check(catalog.site_url === RC_SITE_URL, `built catalog site_url == ${RC_SITE_URL}`);
  ctx.check(
    catalog.generated_at === RC_CATALOG_GENERATED_AT,
    `built catalog generated_at == ${RC_CATALOG_GENERATED_AT}`,
  );
  ctx.check(
    sha256Hex(readFileSync(websitePublicCatalogPath)) === catalogHash,
    "website/public catalog copy byte-identical to dist catalog",
  );

  const games = asArray(catalog.games, "catalog.games").map((item, index) =>
    asObject(item, `catalog.games[${index}]`),
  );
  ctx.check(games.length === 2, "built catalog has 2 games");
  const gameIds = games.map((game) => asString(game.id, "game.id")).sort();
  ctx.check(
    JSON.stringify(gameIds) === JSON.stringify([SOM_GAME_ID, SOW_GAME_ID]),
    "built catalog game ids are shadow-of-mordor-goty and shadow-of-war",
  );

  ctx.check(
    sha256Hex(readFileSync(websiteGeneratedCatalogPath)) === catalogHash,
    "website/src/generated catalog copy byte-identical to dist catalog",
  );

  const payloads: Record<
    string,
    { archive: string; url: string; sha256: string; size: number; gameId: string }
  > = {};
  const gameSummaries: Array<{
    id: string;
    modId: string;
    version: string;
    styles: string[];
    payloadUrl: string;
    payloadSha256: string;
    payloadSize: number;
  }> = [];
  for (const game of games) {
    const gameId = asString(game.id, "game.id");
    const mods = asArray(game.mods, `game ${gameId} mods`).map((item, index) =>
      asObject(item, `game ${gameId} mods[${index}]`),
    );
    ctx.check(mods.length === 1, `game ${gameId} has 1 mod`);
    const mod = mods[0]!;
    const modVersion = asString(mod.version, `game ${gameId} mod.version`);
    ctx.check(modVersion === modVersionFor(gameId), `${gameId} mod version == ${modVersionFor(gameId)}`);
    const recipe = asObject(mod.recipe, `game ${gameId} recipe`);
    const styleDefs = asArray(recipe.styles, `game ${gameId} recipe.styles`).map((style, index) =>
      asObject(style, `game ${gameId} style[${index}]`),
    );
    const styleIds = styleDefs.map((style) => asString(style.id, `${gameId} style.id`));
    ctx.check(
      JSON.stringify(styleIds) === JSON.stringify(MOD_STYLES),
      `${gameId} styles are [${MOD_STYLES.join(", ")}] (got ${styleIds.join(", ")})`,
    );
    for (const style of styleDefs) {
      const files = asArray(style.files, `${gameId} style files`);
      ctx.check(files.length > 0, `${gameId} style ${String(style.id)} has overlay files`);
    }

    const payload = asObject(mod.payload, `game ${gameId} payload`);
    const url = asString(payload.url, `game ${gameId} payload.url`);
    const payloadSha = asString(payload.sha256, `game ${gameId} payload.sha256`);
    const payloadSize = Number(payload.size);
    const archive = url.slice(url.lastIndexOf("/") + 1);
    ctx.check(archive.endsWith(".zip"), `${gameId} payload URL ends with .zip`);
    ctx.check(
      isExternalModReleaseUrl(url, archive) && isExpectedModReleaseUrl(url),
      `${gameId} payload URL is the pinned GitHub Releases mod asset (${url})`,
    );
    ctx.check(
      !url.startsWith(`${RC_SITE_URL}/`),
      `${gameId} payload URL is not the local site mirror URL`,
    );
    const expectedSource = EXPECTED_PAYLOAD_BY_ARCHIVE.get(archive);
    ctx.check(expectedSource !== undefined, `${gameId} archive is a known catalog mod payload`);
    if (expectedSource) {
      ctx.check(payloadSha === expectedSource.sha256, `${gameId} payload sha256 matches payload source`);
      ctx.check(payloadSize === expectedSource.size, `${gameId} payload size matches payload source`);
      const builtFiles = asArray(payload.files, `game ${gameId} payload.files`)
        .map((file, index) => asObject(file, `game ${gameId} payload.files[${index}]`))
        .map((file) => ({
          name: asString(file.name, "payload file name"),
          sha256: asString(file.sha256, "payload file sha256"),
          size: Number(file.size),
        }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      ctx.check(
        JSON.stringify(builtFiles) === JSON.stringify(expectedSource.files),
        `${gameId} built payload.files match the source file metadata`,
      );
      for (const style of styleDefs) {
        for (const rawFile of asArray(style.files, `${gameId} style files`)) {
          const file = asObject(rawFile, `${gameId} style file`);
          const payloadFile = asString(file.payload_file, `${gameId} style payload_file`);
          ctx.check(
            expectedSource.files.some((item) => item.name === payloadFile),
            `${gameId} style ${String(style.id)} references payload file ${payloadFile}`,
          );
        }
      }
    }
    ctx.check(/^[0-9a-f]{64}$/.test(payloadSha), `${gameId} payload sha256 is 64 hex chars`);
    ctx.check(Number.isInteger(payloadSize) && payloadSize > 0, `${gameId} payload size is positive`);

    const distZipPath = join(REPO_ROOT, "dist", "downloads", archive);
    const websiteZipPath = join(REPO_ROOT, "website", "public", "downloads", archive);
    const committedZipPath = join(REPO_ROOT, "catalog", "payloads", archive);
    for (const zipPath of [distZipPath, websiteZipPath, committedZipPath]) {
      ctx.check(existsSync(zipPath), `payload zip exists: ${relToRepo(zipPath)}`);
      const data = readFileSync(zipPath);
      ctx.check(sha256Hex(data) === payloadSha, `sha256 matches catalog: ${relToRepo(zipPath)}`);
      ctx.check(data.length === payloadSize, `size matches catalog: ${relToRepo(zipPath)}`);
    }
    payloads[archive] = { archive, url, sha256: payloadSha, size: payloadSize, gameId };
    gameSummaries.push({
      id: gameId,
      modId: asString(mod.id, "mod.id"),
      version: modVersion,
      styles: styleIds,
      payloadUrl: url,
      payloadSha256: payloadSha,
      payloadSize,
    });
  }

  const checksumsPath = join(REPO_ROOT, "dist", "checksums.sha256");
  ctx.check(existsSync(checksumsPath), "dist/checksums.sha256 exists");
  const checksumsText = readFileSync(checksumsPath, "utf8");
  for (const archive of Object.keys(payloads).sort()) {
    ctx.check(
      checksumsText.includes(`downloads/${archive}`),
      `dist/checksums.sha256 includes downloads/${archive}`,
    );
  }

  catalogInfo = {
    catalogFileHash: catalogHash,
    catalogGeneratedAt: asString(catalog.generated_at, "catalog.generated_at"),
    siteUrl: asString(catalog.site_url, "catalog.site_url"),
    payloads,
    games: gameSummaries,
  };
  ctx.echo(`built catalog sha256=${catalogHash} generated_at=${catalogInfo.catalogGeneratedAt}`);
  return {
    catalogSha256: catalogHash,
    catalogGeneratedAt: catalogInfo.catalogGeneratedAt,
    siteUrl: catalogInfo.siteUrl,
    payloads,
    games: gameSummaries,
  };
}

async function stepSiteBuild(ctx: StepContext): Promise<JsonObject> {
  const env = {
    SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH,
    ELLINIFY_SITE_URL: RC_SITE_URL,
  };
  await ctx.run(BUN_BIN, ["run", "site:build"], { displayBinary: "bun", env });

  const distCatalogPath = join(REPO_ROOT, "dist", "catalog", "v1", "catalog.json");
  const siteCatalogPath = join(SITE_DIST_DIR, "catalog", "v1", "catalog.json");
  ctx.check(existsSync(siteCatalogPath), "website/dist/catalog/v1/catalog.json exists");
  const siteCatalogBytes = readFileSync(siteCatalogPath);
  const siteCatalogHash = sha256Hex(siteCatalogBytes);
  ctx.check(
    siteCatalogHash === sha256Hex(readFileSync(distCatalogPath)),
    "website/dist catalog byte-identical to dist/catalog/v1/catalog.json",
  );
  websiteDistCatalogHash = siteCatalogHash;
  const siteCatalog = asObject(parseJsonText(siteCatalogBytes.toString("utf8"), "site catalog"), "site catalog");
  ctx.check(siteCatalog.site_url === RC_SITE_URL, "website/dist catalog site_url is local URL");

  if (catalogInfo === null) throw new Error("catalog build info missing (catalog build step failed)");
  const zipHashes: Record<string, { sha256: string; size: number }> = {};
  let zipCount = 0;
  for (const [archive, expected] of Object.entries(catalogInfo.payloads)) {
    const zipPath = join(SITE_DIST_DIR, "downloads", archive);
    ctx.check(existsSync(zipPath), `website/dist/downloads/${archive} exists`);
    const data = readFileSync(zipPath);
    const sha = sha256Hex(data);
    ctx.check(sha === expected.sha256, `website/dist/downloads/${archive} sha256 matches catalog`);
    ctx.check(data.length === expected.size, `website/dist/downloads/${archive} size matches catalog`);
    zipHashes[archive] = { sha256: sha, size: data.length };
    zipCount += 1;
  }
  ctx.check(zipCount === 2, "website/dist/downloads contains both payload zips");
  const actualZips = readdirSync(join(SITE_DIST_DIR, "downloads")).filter((name) => name.endsWith(".zip")).sort();
  ctx.check(actualZips.length === 2, `website/dist/downloads has exactly 2 zip files (${actualZips.join(", ")})`);

  const requiredPages = [
    "index.html",
    "games/index.html",
    "safety/index.html",
    "requests/index.html",
    "credits/index.html",
    "404.html",
  ];
  for (const page of requiredPages) {
    const pagePath = join(SITE_DIST_DIR, page);
    ctx.check(existsSync(pagePath), `built page exists: website/dist/${page}`);
    const html = readFileSync(pagePath, "utf8");
    ctx.check(html.length > 0, `built page non-empty: website/dist/${page}`);
    ctx.check(html.includes('lang="el"'), `built page has lang="el": website/dist/${page}`);
  }
  ctx.check(requiredPages.length === 6, "6 built pages present");

  ctx.echo(`site catalog sha256=${siteCatalogHash}`);
  return {
    catalogSha256: siteCatalogHash,
    zipHashes,
    pages: requiredPages,
  };
}

async function stepSiteTest(ctx: StepContext): Promise<JsonObject> {
  const env = {
    SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH,
    ELLINIFY_SITE_URL: RC_SITE_URL,
  };
  await ctx.run(BUN_BIN, ["run", "site:test"], { displayBinary: "bun", env });
  const siteCatalogPath = join(SITE_DIST_DIR, "catalog", "v1", "catalog.json");
  const distCatalogPath = join(REPO_ROOT, "dist", "catalog", "v1", "catalog.json");
  const siteCatalogHash = sha256Hex(readFileSync(siteCatalogPath));
  const distCatalogHash = sha256Hex(readFileSync(distCatalogPath));
  ctx.check(siteCatalogHash === distCatalogHash, "site catalog matches dist catalog after site:test rebuild");
  if (websiteDistCatalogHash !== null) {
    ctx.check(
      siteCatalogHash === websiteDistCatalogHash,
      "catalog output is deterministic across site:build + site:test rebuilds",
    );
  }
  if (catalogInfo !== null) {
    ctx.check(
      siteCatalogHash === catalogInfo.catalogFileHash,
      "catalog output matches deterministic local build hash",
    );
  }
  return {
    siteCatalogSha256: siteCatalogHash,
    distCatalogSha256: distCatalogHash,
    deterministic: true,
  };
}

async function stepCatalogBuildCheck(ctx: StepContext): Promise<JsonObject> {
  const env = {
    SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH,
    ELLINIFY_SITE_URL: RC_SITE_URL,
  };
  await ctx.run(
    BUN_BIN,
    ["run", "catalog:build", "--check", "--site-url", RC_SITE_URL],
    { displayBinary: "bun", env },
  );
  return { checkPassed: true, siteUrl: RC_SITE_URL, sourceDateEpoch: RC_SOURCE_DATE_EPOCH };
}

async function stepHttpServeAndFetch(ctx: StepContext): Promise<JsonObject> {
  if (!existsSync(SITE_DIST_DIR)) throw new Error("website/dist missing (site build step failed)");
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: RC_SITE_PORT,
      fetch(request) {
        const url = new URL(request.url);
        if (request.method !== "GET" && request.method !== "HEAD") {
          return new Response("Method Not Allowed", { status: 405 });
        }
        const filePath = resolveDistFile(SITE_DIST_DIR, url.pathname);
        if (filePath === null) {
          const notFoundPath = join(SITE_DIST_DIR, "404.html");
          if (existsSync(notFoundPath)) {
            return new Response(request.method === "HEAD" ? null : readFileSync(notFoundPath), {
              status: 404,
              headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
            });
          }
          return new Response("Not Found", { status: 404 });
        }
        const data = readFileSync(filePath);
        return new Response(request.method === "HEAD" ? null : data, {
          status: 200,
          headers: { "content-type": contentTypeFor(filePath), "cache-control": "no-store" },
        });
      },
    });
  } catch (error) {
    throw new Error(
      `failed to bind local site server on 127.0.0.1:${RC_SITE_PORT}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  ctx.echo(`serving ${relToRepo(SITE_DIST_DIR)} at ${RC_SITE_URL}`);
  ctx.log(`server: ${JSON.stringify({ hostname: server.hostname, port: server.port })}`);

  // Catalog over HTTP.
  const catalogResponse = await fetch(CATALOG_URL);
  const catalogBody = await catalogResponse.text();
  ctx.log(`GET ${CATALOG_URL} -> status=${catalogResponse.status} bytes=${Buffer.byteLength(catalogBody)}`);
  ctx.check(catalogResponse.status === 200, `GET /catalog/v1/catalog.json -> 200`);
  ctx.check(
    (catalogResponse.headers.get("content-type") ?? "").includes("application/json"),
    "catalog content-type is application/json",
  );
  const catalogHash = sha256Hex(catalogBody);
  const catalog = asObject(parseJsonText(catalogBody, "HTTP catalog"), "HTTP catalog");
  servedCatalog = catalog;
  ctx.check(catalog.site_url === RC_SITE_URL, "HTTP catalog site_url is local URL");
  ctx.check(catalogHash === catalogInfo?.catalogFileHash, "HTTP catalog bytes match built dist catalog hash");
  ctx.check(catalog.generated_at === RC_CATALOG_GENERATED_AT, "HTTP catalog generated_at deterministic");
  ctx.echo(`HTTP catalog sha256=${catalogHash}`);

  // Payload URLs stay on GitHub Releases; the site also serves a local mirror copy.
  const games = asArray(catalog.games, "catalog.games").map((item, index) =>
    asObject(item, `catalog.games[${index}]`),
  );
  const zipResults: Array<{
    gameId: string;
    url: string;
    archive: string;
    mirrorUrl: string;
    mirrorStatus: number;
    githubHeadStatus: number;
    githubContentLength: number | null;
    sha256: string;
    size: number;
  }> = [];
  for (const game of games) {
    const gameId = asString(game.id, "game.id");
    const mods = asArray(game.mods, `game ${gameId} mods`).map((item, index) =>
      asObject(item, `game ${gameId} mods[${index}]`),
    );
    for (const mod of mods) {
      const payload = asObject(mod.payload, `game ${gameId} mod payload`);
      const url = asString(payload.url, `game ${gameId} payload.url`);
      const expectedSha = asString(payload.sha256, `game ${gameId} payload.sha256`);
      const expectedSize = Number(payload.size);
      const archive = url.slice(url.lastIndexOf("/") + 1);
      ctx.check(
        isExternalModReleaseUrl(url, archive) && isExpectedModReleaseUrl(url),
        `${gameId} catalog payload URL is GitHub Releases mod asset`,
      );
      ctx.check(
        !url.startsWith(`${RC_SITE_URL}/`),
        `${gameId} catalog payload URL is not the local mirror`,
      );

      // Local mirror served by the static site (fallback download).
      const mirrorPath = `/downloads/${archive}`;
      const mirrorUrl = `${RC_SITE_URL}${mirrorPath}`;
      const mirrorResponse = await fetch(mirrorUrl);
      const mirrorBytes = new Uint8Array(await mirrorResponse.arrayBuffer());
      const mirrorSha = sha256Hex(mirrorBytes);
      ctx.log(
        `GET ${mirrorPath} (mirror) -> status=${mirrorResponse.status} content-type=${mirrorResponse.headers.get("content-type") ?? ""} size=${mirrorBytes.length} sha256=${mirrorSha}`,
      );
      ctx.check(mirrorResponse.status === 200, `GET ${mirrorPath} -> 200`);
      ctx.check(
        (mirrorResponse.headers.get("content-type") ?? "").includes("application/zip"),
        `${mirrorPath} content-type is application/zip`,
      );
      ctx.check(
        mirrorBytes.length === expectedSize,
        `${mirrorPath} mirror size matches catalog (${expectedSize})`,
      );
      ctx.check(mirrorSha === expectedSha, `${mirrorPath} mirror sha256 matches catalog`);

      // External GitHub Releases asset referenced by the catalog (HEAD; full GET in CLI E2E).
      const githubResponse = await fetch(url, { method: "HEAD", redirect: "follow" });
      const lengthHeader = githubResponse.headers.get("content-length");
      const githubContentLength = lengthHeader === null ? null : Number(lengthHeader);
      ctx.log(
        `HEAD ${url} -> status=${githubResponse.status} content-length=${lengthHeader ?? "(none)"}`,
      );
      ctx.check(githubResponse.status === 200, `HEAD GitHub payload asset ${archive} -> 200`);
      ctx.check(
        githubContentLength === null || githubContentLength === expectedSize,
        `GitHub payload asset ${archive} content-length matches catalog (${expectedSize})`,
      );
      zipResults.push({
        gameId,
        url,
        archive,
        mirrorUrl,
        mirrorStatus: mirrorResponse.status,
        githubHeadStatus: githubResponse.status,
        githubContentLength,
        sha256: mirrorSha,
        size: mirrorBytes.length,
      });
    }
  }
  ctx.check(zipResults.length === 2, "verified both payload mirrors and GitHub release asset URLs");

  // Greek pages over HTTP.
  const pageChecks: Array<{ route: string; status: number; markers: string[] }> = [];
  const pageExpectations: Array<{ route: string; markers: string[] }> = [
    { route: "/", markers: ["Ελληνικά στα παιχνίδια σου.", "Ellinify"] },
    { route: "/games/", markers: ["Παιχνίδια", "Shadow of Mordor", "Shadow of War"] },
    { route: "/safety/", markers: ["Ασφάλεια"] },
    { route: "/requests/", markers: ["Ζήτα ένα παιχνίδι"] },
    { route: "/credits/", markers: ["Ευχαριστίες"] },
  ];
  for (const { route, markers } of pageExpectations) {
    const url = `${RC_SITE_URL}${route}`;
    const response = await fetch(url);
    const html = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    ctx.log(
      `GET ${route} -> status=${response.status} content-type=${contentType} bytes=${Buffer.byteLength(html)}`,
    );
    ctx.check(response.status === 200, `GET ${route} -> 200`);
    ctx.check(contentType.includes("text/html"), `GET ${route} content-type is text/html`);
    ctx.check(html.includes('lang="el"'), `GET ${route} has lang="el"`);
    ctx.check(/[\u0370-\u03ff]/.test(html), `GET ${route} contains Greek text`);
    for (const marker of markers) {
      ctx.check(html.includes(marker), `GET ${route} contains Greek marker ${JSON.stringify(marker)}`);
    }
    pageChecks.push({ route, status: response.status, markers });
  }

  const robotsResponse = await fetch(`${RC_SITE_URL}/robots.txt`);
  const robotsBody = await robotsResponse.text();
  ctx.check(robotsResponse.status === 200, "GET /robots.txt -> 200");
  ctx.log(`GET /robots.txt -> status=${robotsResponse.status} bytes=${Buffer.byteLength(robotsBody)}`);
  ctx.check(robotsBody.includes("User-agent"), "robots.txt has User-agent");

  return {
    server: { host: "127.0.0.1", port: RC_SITE_PORT, dist: relToRepo(SITE_DIST_DIR) },
    catalog: { status: catalogResponse.status, sha256: catalogHash, bytes: Buffer.byteLength(catalogBody) },
    zips: zipResults,
    pages: pageChecks,
    robots: { status: robotsResponse.status },
  };
}

async function stepCliBuild(ctx: StepContext): Promise<JsonObject> {
  await ctx.run(CARGO_BIN, ["build", "-p", "ellinify-cli", "--locked"], { displayBinary: "cargo" });
  ctx.check(existsSync(CLI_BIN), `CLI binary exists: ${relToRepo(CLI_BIN)}`);
  const version = await ctx.run(CLI_BIN, ["--version"]);
  const versionLine = version.stdout.trim();
  ctx.check(versionLine.includes("ellinify-cli"), `CLI --version reports ellinify-cli (${versionLine})`);
  cliBuilt = true;
  return { binary: relToRepo(CLI_BIN), version: versionLine };
}

interface CliJsonResponse {
  stdout: string;
  stderr: string;
  json: JsonObject;
  jsonSha256: string;
}

async function runCliJson(
  ctx: StepContext,
  baseArgs: string[],
  commandArgs: string[],
  what: string,
): Promise<CliJsonResponse> {
  const result = await ctx.run(CLI_BIN, [...baseArgs, ...commandArgs]);
  const json = asObject(parseJsonText(result.stdout, `${what} stdout`), `${what} stdout`);
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    json,
    jsonSha256: sha256Hex(result.stdout.trim()),
  };
}

async function stepCliE2e(ctx: StepContext): Promise<JsonObject> {
  if (!cliBuilt) throw new Error("CLI was not built (cli build step failed)");
  if (server === null || servedCatalog === null) {
    throw new Error("local site server or HTTP catalog unavailable");
  }
  if (catalogInfo === null) throw new Error("catalog build info unavailable");

  const fixturesDir = join(WORK_DIR, "fixtures");
  rmSync(fixturesDir, { recursive: true, force: true });
  const fixturesRun = await ctx.run(
    BUN_BIN,
    ["run", "fixtures:make", "--", "--out", fixturesDir, "--site-url", RC_SITE_URL],
    { displayBinary: "bun" },
  );
  const fixturesSummaryPath = join(fixturesDir, "fixtures.json");
  ctx.check(existsSync(fixturesSummaryPath), "fixtures:make wrote fixtures.json");
  const fixturesSummary = asObject(
    parseJsonText(fixturesRun.stdout, "fixtures:make stdout"),
    "fixtures summary",
  );
  ctx.check(
    sha256Hex(readFileSync(fixturesSummaryPath)) ===
      sha256Hex(`${JSON.stringify(fixturesSummary, null, 2)}\n`),
    "fixtures.json matches fixtures:make stdout summary",
  );

  const fixturesGames = asObject(fixturesSummary.games, "fixtures.games");
  const gamesToRun: Array<{ kind: "som" | "sow"; gameId: string }> = [
    { kind: "som", gameId: SOM_GAME_ID },
    { kind: "sow", gameId: SOW_GAME_ID },
  ];
  const results: Record<string, JsonObject> = {};

  for (const { kind, gameId } of gamesToRun) {
    const fixtureGame = asObject(fixturesGames[kind], `fixtures.games.${kind}`);
    const gameDir = asString(fixtureGame.gameDir, `fixtures.games.${kind}.gameDir`);
    const fixtureGameId = asString(fixtureGame.gameId, `fixtures.games.${kind}.gameId`);
    ctx.check(fixtureGameId === gameId, `fixture ${kind} gameId is ${gameId}`);
    ctx.check(existsSync(join(gameDir, "x64/default.archcfg")), `${kind} fixture has x64/default.archcfg`);

    ctx.log(`\n--- CLI real-payload E2E: ${gameId} (${relToRepo(gameDir)}) ---`);

    const appRoot = join(WORK_DIR, "apps", kind);
    rmSync(appRoot, { recursive: true, force: true });
    const configDir = join(appRoot, "config");
    const cacheDir = join(appRoot, "cache");
    const logDir = join(appRoot, "logs");
    for (const dir of [configDir, cacheDir, logDir]) mkdirSync(dir, { recursive: true });
    const baseArgs = [
      "--catalog-url",
      CATALOG_URL,
      "--config-dir",
      configDir,
      "--cache-dir",
      cacheDir,
      "--log-dir",
      logDir,
    ];
    const archcfgPath = join(gameDir, "x64/default.archcfg");
    const originalArchcfg = readFileSync(archcfgPath);
    const originalArchcfgSha = sha256Hex(originalArchcfg);
    const originalTree = snapshotTree(gameDir);
    const originalTreeDigest = treeSnapshotDigest(originalTree);
    ctx.log(
      `original ${gameId}: archcfg sha256=${originalArchcfgSha} size=${originalArchcfg.length} treeDigest=${originalTreeDigest}`,
    );

    const catalogGame = asArray(servedCatalog.games, "servedCatalog.games")
      .map((item, index) => asObject(item, `servedCatalog.games[${index}]`))
      .find((game) => game.id === gameId);
    ctx.check(catalogGame !== undefined, `served catalog includes ${gameId}`);
    const catalogMod = asObject(asArray(catalogGame.mods, `${gameId} mods`)[0], `${gameId} mod[0]`);
    const payloadSpec = asObject(catalogMod.payload, `${gameId} payload`);
    const expectedModVersion = modVersionFor(gameId);
    const expectedPayloadSha = asString(payloadSpec.sha256, `${gameId} payload.sha256`);
    const expectedPayloadSize = Number(payloadSpec.size);
    const payloadUrl = asString(payloadSpec.url, `${gameId} payload.url`);
    const payloadArchive = payloadUrl.slice(payloadUrl.lastIndexOf("/") + 1);
    ctx.check(
      isExternalModReleaseUrl(payloadUrl, payloadArchive) && isExpectedModReleaseUrl(payloadUrl),
      `${gameId} CLI E2E catalog payload URL is the GitHub Releases mod asset`,
    );

    const payloadFileMeta = new Map<string, { sha256: string; size: number }>();
    for (const rawFile of asArray(payloadSpec.files, `${gameId} payload.files`)) {
      const file = asObject(rawFile, `${gameId} payload file`);
      payloadFileMeta.set(asString(file.name, `${gameId} payload file name`), {
        sha256: asString(file.sha256, `${gameId} payload file sha256`),
        size: Number(file.size),
      });
    }
    const recipe = asObject(catalogMod.recipe, `${gameId} recipe`);
    const styleFiles = new Map<
      string,
      Array<{ dest: string; payloadFile: string; sha256: string; size: number }>
    >();
    for (const rawStyle of asArray(recipe.styles, `${gameId} recipe.styles`)) {
      const style = asObject(rawStyle, `${gameId} style`);
      const styleId = asString(style.id, `${gameId} style id`);
      const files = asArray(style.files, `${gameId} style ${styleId} files`).map((rawFile) => {
        const file = asObject(rawFile, `${gameId} style ${styleId} file`);
        const payloadFile = asString(file.payload_file, `${gameId} style payload_file`);
        const meta = payloadFileMeta.get(payloadFile);
        assertCondition(meta !== undefined, `${gameId} payload metadata for ${payloadFile}`);
        return {
          dest: asString(file.dest, `${gameId} style dest`),
          payloadFile,
          sha256: meta.sha256,
          size: meta.size,
        };
      });
      styleFiles.set(styleId, files);
    }
    ctx.check(
      JSON.stringify([...styleFiles.keys()]) === JSON.stringify(MOD_STYLES),
      `${gameId} catalog exposes styles full and subtitles`,
    );

    const manifestPath = join(gameDir, "_ellinify_backup/manifest.json");
    const readManifest = (what: string): JsonObject =>
      asObject(
        parseJsonText(readFileSync(manifestPath, "utf8"), `${gameId} manifest ${what}`),
        `${gameId} manifest ${what}`,
      );

    const verifyStyleInstalled = (styleId: string, label: string): void => {
      const files = styleFiles.get(styleId);
      assertCondition(files !== undefined, `${gameId} style ${styleId} present in catalog`);
      const manifestNow = readManifest(label);
      const createdEntries = asArray(manifestNow.created, `${gameId} manifest.created ${label}`).map(
        (item, index) => asObject(item, `${gameId} manifest.created[${index}]`),
      );
      const createdPaths = createdEntries
        .map((entry) => asString(entry.path, `${gameId} created path`))
        .sort();
      const expectedPaths = files.map((file) => file.dest).sort();
      ctx.check(
        JSON.stringify(createdPaths) === JSON.stringify(expectedPaths),
        `${gameId} ${label} manifest.created matches ${styleId} style destinations`,
      );
      for (const file of files) {
        const targetPath = join(gameDir, file.dest);
        ctx.check(existsSync(targetPath), `${gameId} ${label} overlay file exists: ${file.dest}`);
        if (!existsSync(targetPath)) continue;
        const data = readFileSync(targetPath);
        ctx.check(
          sha256Hex(data) === file.sha256,
          `${gameId} ${label} overlay sha256 matches ${styleId} payload ${file.payloadFile}: ${file.dest}`,
        );
        ctx.check(
          data.length === file.size,
          `${gameId} ${label} overlay size matches ${styleId} payload: ${file.dest}`,
        );
        const createdEntry = createdEntries.find((entry) => entry.path === file.dest);
        ctx.check(
          createdEntry !== undefined &&
            createdEntry.payload === file.payloadFile &&
            createdEntry.sha256 === file.sha256 &&
            Number(createdEntry.size) === file.size,
          `${gameId} ${label} manifest.created entry matches ${styleId}: ${file.dest}`,
        );
      }
      const overlayTree = snapshotTree(join(gameDir, "el_overlay"));
      const overlayFiles = Object.keys(overlayTree.files)
        .map((rel) => `el_overlay/${rel}`)
        .sort();
      ctx.check(
        JSON.stringify(overlayFiles) === JSON.stringify(expectedPaths),
        `${gameId} ${label} el_overlay contains exactly the ${styleId} files`,
      );
    };

    // 1. detect --json
    const detect = await runCliJson(ctx, baseArgs, ["detect", "--json"], `${gameId} detect`);
    const detectCatalog = asObject(detect.json.catalog, `${gameId} detect catalog`);
    const detectSource = asString(detectCatalog.source, `${gameId} detect catalog.source`);
    ctx.check(
      detectSource === "remote" || detectSource === "cache",
      `${gameId} detect loaded catalog from ${detectSource}`,
    );
    ctx.check(detectCatalog.error === null, `${gameId} detect catalog.error == null`);
    const detectGames = asArray(detect.json.games, `${gameId} detect games`);
    ctx.check(detectGames.length === 2, `${gameId} detect lists 2 games`);
    findGame(detect.json, gameId);

    // 2. status --json (fresh fake game; no install; catalog may come from the temp cache)
    const statusBefore = await runCliJson(ctx, baseArgs, ["status", "--json"], `${gameId} status before`);
    const statusBeforeMod = modInstallState(statusBefore.json, gameId);
    ctx.check(statusBeforeMod.status === "not_installed", `${gameId} status before install is not_installed`);
    ctx.check(statusBeforeMod.installedStyle === null, `${gameId} status before install has installedStyle null`);
    const statusBeforeCatalog = asObject(statusBefore.json.catalog, `${gameId} status catalog`);
    const statusSource = asString(statusBeforeCatalog.source, `${gameId} status catalog.source`);
    ctx.check(
      statusSource === "remote" || statusSource === "cache",
      `${gameId} status loaded catalog from ${statusSource}`,
    );
    ctx.check(statusBeforeCatalog.error === null, `${gameId} status catalog.error == null`);

    // 3. install --style full (real GitHub Releases payload download over HTTPS)
    const installFull = await runCliJson(
      ctx,
      baseArgs,
      ["install", "--game-id", gameId, "--game-dir", gameDir, "--style", "full", "--json"],
      `${gameId} install full`,
    );
    ctx.check(installFull.json.gameId === gameId, `${gameId} install full result gameId matches`);
    ctx.check(installFull.json.modId === MOD_ID, `${gameId} install full result modId == greek-el`);
    ctx.check(
      installFull.json.version === expectedModVersion,
      `${gameId} install full result version == ${expectedModVersion}`,
    );
    ctx.check(
      typeof installFull.json.installedPath === "string" &&
        resolve(installFull.json.installedPath) === resolve(gameDir),
      `${gameId} install full installedPath matches fake game dir`,
    );
    ctx.check(installFull.stderr.includes("%"), `${gameId} install full emitted progress lines on stderr`);
    const installFullCheck = checkReportSummary(installFull.json.check, `${gameId} install full check`);
    ctx.check(installFullCheck.ok, `${gameId} install full check.ok == true`);
    ctx.check(installFullCheck.itemCount === 9, `${gameId} install full check has 9 items (incl. style)`);
    ctx.check(installFullCheck.failItems.length === 0, `${gameId} install full check has no fail items`);
    ctx.check(
      installFullCheck.items.some((item) => item.id === "style" && item.status === "ok"),
      `${gameId} install full check includes style ok`,
    );
    const installFullState = asObject(installFull.json.state, `${gameId} install full state`);
    const installFullModState = modInstallState(installFullState, gameId);
    ctx.check(installFullModState.status === "installed", `${gameId} install full state status == installed`);
    ctx.check(installFullModState.installedModId === MOD_ID, `${gameId} install full state installedModId == greek-el`);
    ctx.check(
      installFullModState.installedVersion === expectedModVersion,
      `${gameId} install full state installedVersion == ${expectedModVersion}`,
    );
    ctx.check(installFullModState.mode === "overlay", `${gameId} install full state mode == overlay`);
    ctx.check(installFullModState.installedStyle === "full", `${gameId} install full state installedStyle == full`);
    ctx.check(
      typeof installFullModState.installedAt === "string" && installFullModState.installedAt.length > 0,
      `${gameId} install full state has installedAt`,
    );
    const installGame = findGame(installFullState, gameId);
    const installLocation = asObject(installGame.install, `${gameId} install location`);
    ctx.check(installLocation.status === "ok", `${gameId} active install location status == ok`);
    const activeLocation = asObject(installLocation.active, `${gameId} active location`);
    ctx.check(activeLocation.source === "manual", `${gameId} active location source == manual`);

    // Cache verification: real payload downloaded over HTTPS from GitHub Releases into temp cache.
    const cacheDownloadsDir = join(cacheDir, "payloads", "downloads");
    const cacheZipPath = join(cacheDownloadsDir, `${expectedPayloadSha}.zip`);
    ctx.check(
      existsSync(cacheZipPath),
      `${gameId} payload cached at cache/payloads/downloads/${expectedPayloadSha}.zip`,
    );
    const cacheZipBytes = readFileSync(cacheZipPath);
    ctx.check(sha256Hex(cacheZipBytes) === expectedPayloadSha, `${gameId} cached payload sha256 matches catalog`);
    ctx.check(cacheZipBytes.length === expectedPayloadSize, `${gameId} cached payload size matches catalog`);
    const cacheZips = existsSync(cacheDownloadsDir)
      ? readdirSync(cacheDownloadsDir).filter((name) => name.endsWith(".zip"))
      : [];
    ctx.check(cacheZips.length === 1, `${gameId} cache has exactly 1 downloaded payload zip`);

    // Backup manifest + pristine backup verification (full style).
    const backupDir = join(gameDir, "_ellinify_backup");
    ctx.check(existsSync(backupDir), `${gameId} _ellinify_backup exists after install`);
    ctx.check(existsSync(manifestPath), `${gameId} backup manifest.json exists`);
    const manifestFull = readManifest("after full install");
    ctx.check(manifestFull.manifest_version === 1, `${gameId} manifest_version == 1`);
    ctx.check(manifestFull.tool === "ellinify", `${gameId} manifest tool == ellinify`);
    ctx.check(manifestFull.game_id === gameId, `${gameId} manifest game_id matches`);
    ctx.check(manifestFull.mod_id === MOD_ID, `${gameId} manifest mod_id == greek-el`);
    ctx.check(manifestFull.mod_version === expectedModVersion, `${gameId} manifest mod_version == ${expectedModVersion}`);
    ctx.check(manifestFull.recipe_kind === "overlay", `${gameId} manifest recipe_kind == overlay`);
    ctx.check(manifestFull.style === "full", `${gameId} manifest style == full after full install`);
    ctx.check(manifestFull.status === "installed", `${gameId} manifest status == installed`);
    const manifestCreatedAt = asString(manifestFull.created_at, `${gameId} manifest.created_at`);
    const archcfgManifest = asObject(manifestFull.archcfg, `${gameId} manifest.archcfg`);
    ctx.check(
      archcfgManifest.original_sha256 === originalArchcfgSha,
      `${gameId} manifest archcfg.original_sha256 matches original`,
    );
    const backupConfigPath = join(backupDir, "files/x64/default.archcfg");
    ctx.check(existsSync(backupConfigPath), `${gameId} backup config file exists`);
    const backupConfigBytes = readFileSync(backupConfigPath);
    ctx.check(
      backupConfigBytes.equals(originalArchcfg) && sha256Hex(backupConfigBytes) === originalArchcfgSha,
      `${gameId} backup config bytes identical to original`,
    );
    const backedUpEntries = asArray(manifestFull.backed_up, `${gameId} manifest.backed_up`);
    const configBackupEntry = backedUpEntries
      .map((item, index) => asObject(item, `${gameId} backed_up[${index}]`))
      .find((item) => item.path === "x64/default.archcfg");
    ctx.check(configBackupEntry !== undefined, `${gameId} manifest backed_up records x64/default.archcfg`);
    ctx.check(configBackupEntry?.sha256 === originalArchcfgSha, `${gameId} backed_up sha256 matches original`);
    verifyStyleInstalled("full", "full install");

    // Config line: single marker, CRLF preserved.
    const installedArchcfg = readFileSync(archcfgPath);
    const installedArchcfgSha = sha256Hex(installedArchcfg);
    const installedArchcfgText = installedArchcfg.toString("utf8");
    const markerCountInstalled = countMarkerLines(installedArchcfgText);
    ctx.check(markerCountInstalled === 1, `${gameId} installed archcfg has exactly 1 marker line`);
    ctx.check(!installedArchcfgText.replace(/\r\n/g, "").includes("\n"), `${gameId} installed archcfg keeps CRLF only`);
    ctx.check(
      archcfgManifest.installed_sha256 === installedArchcfgSha,
      `${gameId} manifest archcfg.installed_sha256 matches installed config`,
    );
    ctx.log(
      `installed full ${gameId}: archcfg sha256=${installedArchcfgSha} size=${installedArchcfg.length} markerLines=${markerCountInstalled} overlayFiles=${styleFiles.get("full")?.length ?? 0}`,
    );

    // 4. check --json (full)
    const checkFull = await runCliJson(
      ctx,
      baseArgs,
      ["check", "--game-id", gameId, "--game-dir", gameDir, "--json"],
      `${gameId} check full`,
    );
    const checkFullModState = modInstallState(checkFull.json, gameId);
    ctx.check(checkFullModState.status === "installed", `${gameId} check full state status == installed`);
    ctx.check(checkFullModState.installedStyle === "full", `${gameId} check full state installedStyle == full`);
    const checkFullReport = checkReportSummary(checkFullModState.check, `${gameId} check full report`);
    ctx.check(checkFullReport.ok, `${gameId} check full report ok == true`);
    ctx.check(checkFullReport.itemCount === 9, `${gameId} check full report has 9 items`);
    ctx.check(checkFullReport.failItems.length === 0, `${gameId} check full report has no fail items`);
    ctx.check(
      readFileSync(archcfgPath).equals(installedArchcfg),
      `${gameId} check full leaves installed archcfg unchanged`,
    );

    // 5. style switch full -> subtitles (--style subtitles)
    const switchSubtitles = await runCliJson(
      ctx,
      baseArgs,
      ["install", "--game-id", gameId, "--game-dir", gameDir, "--style", "subtitles", "--json"],
      `${gameId} switch subtitles`,
    );
    ctx.check(switchSubtitles.json.gameId === gameId, `${gameId} switch subtitles result gameId matches`);
    ctx.check(
      switchSubtitles.json.version === expectedModVersion,
      `${gameId} switch subtitles result version == ${expectedModVersion}`,
    );
    const switchCheck = checkReportSummary(switchSubtitles.json.check, `${gameId} switch subtitles check`);
    ctx.check(switchCheck.ok, `${gameId} switch subtitles check.ok == true`);
    ctx.check(switchCheck.itemCount === 9, `${gameId} switch subtitles check has 9 items`);
    ctx.check(switchCheck.failItems.length === 0, `${gameId} switch subtitles check has no fail items`);
    ctx.check(
      switchCheck.items.some((item) => item.id === "style" && item.status === "ok"),
      `${gameId} switch subtitles check includes style ok`,
    );
    const switchState = asObject(switchSubtitles.json.state, `${gameId} switch subtitles state`);
    const switchModState = modInstallState(switchState, gameId);
    ctx.check(switchModState.status === "installed", `${gameId} switch subtitles state status == installed`);
    ctx.check(
      switchModState.installedVersion === expectedModVersion,
      `${gameId} switch subtitles state installedVersion == ${expectedModVersion}`,
    );
    ctx.check(switchModState.mode === "overlay", `${gameId} switch subtitles state mode == overlay`);
    ctx.check(
      switchModState.installedStyle === "subtitles",
      `${gameId} switch subtitles state installedStyle == subtitles`,
    );
    const manifestSubtitles = readManifest("after subtitles switch");
    ctx.check(manifestSubtitles.style === "subtitles", `${gameId} manifest style == subtitles after switch`);
    ctx.check(
      manifestSubtitles.mod_version === expectedModVersion,
      `${gameId} manifest mod_version == ${expectedModVersion} after switch`,
    );
    ctx.check(
      manifestSubtitles.created_at === manifestCreatedAt,
      `${gameId} style switch keeps manifest created_at`,
    );
    ctx.check(
      readFileSync(backupConfigPath).equals(originalArchcfg),
      `${gameId} style switch keeps pristine original backup config`,
    );
    const subtitlesArchcfg = readFileSync(archcfgPath);
    ctx.check(
      subtitlesArchcfg.equals(installedArchcfg),
      `${gameId} style switch keeps archcfg bytes unchanged`,
    );
    ctx.check(
      countMarkerLines(subtitlesArchcfg.toString("utf8")) === 1,
      `${gameId} style switch has no duplicate marker lines`,
    );
    verifyStyleInstalled("subtitles", "subtitles switch");

    // 6. check --json (subtitles)
    const checkSubtitles = await runCliJson(
      ctx,
      baseArgs,
      ["check", "--game-id", gameId, "--game-dir", gameDir, "--json"],
      `${gameId} check subtitles`,
    );
    const checkSubtitlesModState = modInstallState(checkSubtitles.json, gameId);
    ctx.check(checkSubtitlesModState.status === "installed", `${gameId} check subtitles state status == installed`);
    ctx.check(
      checkSubtitlesModState.installedStyle === "subtitles",
      `${gameId} check subtitles state installedStyle == subtitles`,
    );
    const checkSubtitlesReport = checkReportSummary(
      checkSubtitlesModState.check,
      `${gameId} check subtitles report`,
    );
    ctx.check(checkSubtitlesReport.ok, `${gameId} check subtitles report ok == true`);
    ctx.check(checkSubtitlesReport.itemCount === 9, `${gameId} check subtitles report has 9 items`);
    ctx.check(checkSubtitlesReport.failItems.length === 0, `${gameId} check subtitles report has no fail items`);
    ctx.check(
      checkSubtitlesReport.items.some((item) => item.id === "style" && item.status === "ok"),
      `${gameId} check subtitles report includes style ok`,
    );
    ctx.check(
      readFileSync(archcfgPath).equals(installedArchcfg),
      `${gameId} check subtitles leaves archcfg unchanged`,
    );
    const normalizedSubtitlesState = normalizeInstallState(checkSubtitlesModState);

    // 7. reinstall / idempotence without --style (preserves installed subtitles style)
    const treeBeforeReinstall = snapshotTree(gameDir);
    const treeBeforeReinstallDigest = treeSnapshotDigest(treeBeforeReinstall);
    const overlayTreeBeforeReinstall = snapshotTree(join(gameDir, "el_overlay"));
    const reinstall = await runCliJson(
      ctx,
      baseArgs,
      ["install", "--game-id", gameId, "--game-dir", gameDir, "--json"],
      `${gameId} reinstall`,
    );
    const reinstallCheck = checkReportSummary(reinstall.json.check, `${gameId} reinstall check`);
    ctx.check(reinstallCheck.ok, `${gameId} reinstall check.ok == true`);
    ctx.check(reinstallCheck.itemCount === 9, `${gameId} reinstall check has 9 items`);
    ctx.check(reinstallCheck.failItems.length === 0, `${gameId} reinstall check has no fail items`);
    const reinstallState = asObject(reinstall.json.state, `${gameId} reinstall state`);
    const reinstallModState = modInstallState(reinstallState, gameId);
    ctx.check(reinstallModState.status === "installed", `${gameId} reinstall state status == installed`);
    ctx.check(
      reinstallModState.installedStyle === "subtitles",
      `${gameId} reinstall without --style preserves subtitles style`,
    );
    const normalizedReinstallState = normalizeInstallState(reinstallModState);
    ctx.check(
      JSON.stringify(normalizedReinstallState) === JSON.stringify(normalizedSubtitlesState),
      `${gameId} reinstall state matches subtitles check state (status/version/installedAt/mode/style/check)`,
    );
    const reinstallArchcfg = readFileSync(archcfgPath);
    ctx.check(reinstallArchcfg.equals(installedArchcfg), `${gameId} reinstall archcfg bytes unchanged`);
    ctx.check(countMarkerLines(reinstallArchcfg.toString("utf8")) === 1, `${gameId} reinstall has no duplicate marker lines`);
    const reinstallBackupConfig = readFileSync(backupConfigPath);
    ctx.check(
      reinstallBackupConfig.equals(originalArchcfg),
      `${gameId} reinstall backup original archcfg unchanged`,
    );
    const manifestAfterReinstall = readManifest("after reinstall");
    ctx.check(
      manifestAfterReinstall.created_at === manifestCreatedAt,
      `${gameId} reinstall keeps manifest created_at`,
    );
    ctx.check(
      manifestAfterReinstall.style === "subtitles",
      `${gameId} reinstall keeps manifest style subtitles`,
    );
    const reinstallOverlayTree = snapshotTree(join(gameDir, "el_overlay"));
    ctx.check(
      treeSnapshotDigest(reinstallOverlayTree) === treeSnapshotDigest(overlayTreeBeforeReinstall),
      `${gameId} reinstall overlay files unchanged`,
    );
    const reinstallTree = snapshotTree(gameDir);
    ctx.check(
      treeSnapshotDigest(reinstallTree) === treeBeforeReinstallDigest,
      `${gameId} reinstall changes no bytes in the game tree (idempotent)`,
    );
    const installedAtAfterReinstall = asString(reinstallModState.installedAt, `${gameId} reinstall installedAt`);
    ctx.check(
      installedAtAfterReinstall === asString(checkSubtitlesModState.installedAt, `${gameId} subtitles installedAt`),
      `${gameId} reinstall installedAt unchanged`,
    );

    // 8. restore --json (byte-identical original tree)
    const restore = await runCliJson(
      ctx,
      baseArgs,
      ["restore", "--game-id", gameId, "--game-dir", gameDir, "--json"],
      `${gameId} restore`,
    );
    ctx.check(restore.json.gameId === gameId, `${gameId} restore gameId matches`);
    ctx.check(restore.json.kind === "app", `${gameId} restore kind == app`);
    ctx.check(restore.json.outcome === "restored", `${gameId} restore outcome == restored`);
    ctx.check(restore.json.keptBackup === false, `${gameId} restore keptBackup == false`);
    ctx.check(
      Array.isArray(restore.json.keptFiles) && restore.json.keptFiles.length === 0,
      `${gameId} restore keptFiles == []`,
    );
    ctx.check(
      typeof restore.json.messageEl === "string" && restore.json.messageEl.length > 0,
      `${gameId} restore returns Greek messageEl`,
    );
    const restoreState = asObject(restore.json.state, `${gameId} restore state`);
    const restoreModState = modInstallState(restoreState, gameId);
    ctx.check(restoreModState.status === "not_installed", `${gameId} restore state status == not_installed`);
    ctx.check(restoreModState.installedVersion === null, `${gameId} restore clears installedVersion`);
    ctx.check(restoreModState.mode === null, `${gameId} restore clears mode`);
    ctx.check(restoreModState.installedStyle === null, `${gameId} restore clears installedStyle`);

    const restoredArchcfg = readFileSync(archcfgPath);
    ctx.check(restoredArchcfg.equals(originalArchcfg), `${gameId} restored archcfg byte-identical to original`);
    ctx.check(sha256Hex(restoredArchcfg) === originalArchcfgSha, `${gameId} restored archcfg sha256 matches original`);
    ctx.check(!existsSync(join(gameDir, "_ellinify_backup")), `${gameId} restore removes _ellinify_backup`);
    ctx.check(!existsSync(join(gameDir, "el_overlay")), `${gameId} restore removes el_overlay`);
    const restoredTree = snapshotTree(gameDir);
    const restoredTreeDigest = treeSnapshotDigest(restoredTree);
    ctx.check(restoredTreeDigest === originalTreeDigest, `${gameId} restored full game tree identical to original`);
    ctx.log(`restored ${gameId}: treeDigest=${restoredTreeDigest}`);

    results[kind] = {
      gameId,
      fixtureGameDir: relToRepo(gameDir),
      payload: {
        archive: payloadArchive,
        url: payloadUrl,
        sha256: expectedPayloadSha,
        size: expectedPayloadSize,
        cachePath: relToRepo(cacheZipPath),
        cacheVerified: true,
        downloadedFromGitHubReleases: true,
      },
      styles: {
        catalogOrder: [...styleFiles.keys()],
        fileCount: {
          full: styleFiles.get("full")?.length ?? 0,
          subtitles: styleFiles.get("subtitles")?.length ?? 0,
        },
        manifestStyle: {
          fullInstall: manifestFull.style ?? null,
          afterSwitch: manifestSubtitles.style ?? null,
          afterReinstall: manifestAfterReinstall.style ?? null,
        },
        checkItems: {
          full: checkFullReport.items,
          subtitles: checkSubtitlesReport.items,
        },
      },
      archcfg: {
        originalSha256: originalArchcfgSha,
        installedSha256: installedArchcfgSha,
        restoredSha256: sha256Hex(restoredArchcfg),
        originalSize: originalArchcfg.length,
        installedSize: installedArchcfg.length,
        markerLineCountInstalled: markerCountInstalled,
        restoredByteIdentical: true,
      },
      tree: {
        originalDigest: originalTreeDigest,
        restoredDigest: restoredTreeDigest,
        restoredIdentical: true,
      },
      manifest: {
        createdAt: manifestCreatedAt,
        installedSha256: archcfgManifest.installed_sha256,
        createdCount: styleFiles.get("subtitles")?.length ?? 0,
        backupOriginalSha256: sha256Hex(backupConfigBytes),
      },
      states: {
        detectCatalogSource: detectSource,
        statusCatalogSource: statusSource,
        statusBefore: statusBeforeMod.status,
        installFullStatus: installFullModState.status,
        installFullMode: installFullModState.mode,
        installFullVersion: installFullModState.installedVersion,
        installFullStyle: installFullModState.installedStyle,
        installedAt: installFullModState.installedAt,
        checkFullOk: checkFullReport.ok,
        checkFullItemCount: checkFullReport.itemCount,
        switchSubtitlesStatus: switchModState.status,
        switchSubtitlesStyle: switchModState.installedStyle,
        checkSubtitlesStatus: checkSubtitlesModState.status,
        checkSubtitlesOk: checkSubtitlesReport.ok,
        checkSubtitlesItemCount: checkSubtitlesReport.itemCount,
        reinstallStatus: reinstallModState.status,
        reinstallStyle: reinstallModState.installedStyle,
        reinstallCheckOk: reinstallCheck.ok,
        restoreKind: restore.json.kind,
        restoreOutcome: restore.json.outcome,
        restoreKeptBackup: restore.json.keptBackup,
        restoreStatus: restoreModState.status,
      },
      idempotence: {
        sameNormalizedState: true,
        archcfgBytesUnchanged: true,
        markerLineCountAfterReinstall: countMarkerLines(reinstallArchcfg.toString("utf8")),
        backupOriginalUnchanged: true,
        overlayFilesUnchanged: true,
        treeBytesUnchanged: true,
        installedAtUnchanged: true,
        manifestCreatedAtUnchanged: true,
      },
      jsonSha256: {
        detect: detect.jsonSha256,
        statusBefore: statusBefore.jsonSha256,
        installFull: installFull.jsonSha256,
        checkFull: checkFull.jsonSha256,
        switchSubtitles: switchSubtitles.jsonSha256,
        checkSubtitles: checkSubtitles.jsonSha256,
        reinstall: reinstall.jsonSha256,
        restore: restore.jsonSha256,
      },
    };
  }

  return { fixturesDir: relToRepo(fixturesDir), catalogUrl: CATALOG_URL, games: results };
}

async function stepLegacyParity(ctx: StepContext): Promise<JsonObject> {
  if (!cliBuilt) throw new Error("CLI binary not built in this run (cli build step failed)");
  await ctx.run(BUN_BIN, ["run", "scripts/parity/run_parity.ts", "--no-build"], {
    displayBinary: "bun",
  });
  const resultsPath = join(REPO_ROOT, "evidence", "parity", "results.json");
  ctx.check(existsSync(resultsPath), "evidence/parity/results.json exists after parity run");
  const resultsFile = asObject(parseJsonText(readFileSync(resultsPath, "utf8"), "parity results"), "parity results");
  ctx.check(
    typeof resultsFile.somModRoot === "string" && resultsFile.somModRoot.includes("shadow-of-mordor-greek-language-pack"),
    "parity results record the SoM mod repository root",
  );
  ctx.check(
    typeof resultsFile.sowModRoot === "string" && resultsFile.sowModRoot.includes("shadow-of-war-greek-language-pack"),
    "parity results record the SoW mod repository root",
  );
  const results = asArray(resultsFile.results, "parity results.results").map((item, index) =>
    asObject(item, `parity results[${index}]`),
  );
  ctx.check(results.length === 14, "parity harness ran 14 scenarios");
  let passedScenarios = 0;
  let totalChecks = 0;
  let passedChecks = 0;
  let totalDiffs = 0;
  const scenarioTable: Array<{ id: string; ok: boolean; checks: string; diffs: number; notes: number }> = [];
  for (const scenario of results) {
    const id = asString(scenario.id, "parity scenario id");
    const ok = scenario.ok === true;
    if (ok) passedScenarios += 1;
    const checks = asArray(scenario.checks, `parity ${id} checks`).map((check, index) =>
      asObject(check, `parity ${id} check[${index}]`),
    );
    const okChecks = checks.filter((check) => check.ok === true).length;
    totalChecks += checks.length;
    passedChecks += okChecks;
    const diffs = asArray(scenario.diffs, `parity ${id} diffs`);
    totalDiffs += diffs.length;
    const notes = asArray(scenario.notes, `parity ${id} notes`);
    ctx.log(
      `parity scenario ${id}: ok=${ok} checks=${okChecks}/${checks.length} diffs=${diffs.length} notes=${notes.length}`,
    );
    if (!ok) {
      const error = scenario.error ?? "scenario failed";
      ctx.log(`  error: ${String(error)}`);
      for (const diff of diffs) ctx.log(`  diff: ${String(diff)}`);
    }
    ctx.check(ok, `parity scenario ${id} ok`);
    ctx.check(okChecks === checks.length, `parity scenario ${id} all checks pass`);
    ctx.check(diffs.length === 0, `parity scenario ${id} has 0 diffs`);
    scenarioTable.push({
      id,
      ok,
      checks: `${okChecks}/${checks.length}`,
      diffs: diffs.length,
      notes: notes.length,
    });
  }
  ctx.check(passedScenarios === 14, "parity 14/14 scenarios pass");
  ctx.check(passedChecks === totalChecks, `parity all checks pass (${passedChecks}/${totalChecks})`);
  ctx.check(totalDiffs === 0, "parity 0 diffs");
  ctx.echo(`parity: ${passedScenarios}/${results.length} scenarios, ${passedChecks}/${totalChecks} checks, ${totalDiffs} diffs`);
  return {
    resultsFile: relToRepo(resultsPath),
    finishedAt: resultsFile.finishedAt ?? null,
    scenarioCount: results.length,
    passedScenarios,
    totalChecks,
    passedChecks,
    totalDiffs,
    scenarios: scenarioTable,
  };
}

async function stepRootCheck(ctx: StepContext): Promise<JsonObject> {
  const env = {
    SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH,
    ELLINIFY_SITE_URL: RC_SITE_URL,
  };
  await ctx.run(BUN_BIN, ["run", "check"], { displayBinary: "bun", env });
  if (catalogInfo !== null) {
    const distCatalogPath = join(REPO_ROOT, "dist", "catalog", "v1", "catalog.json");
    const siteCatalogPath = join(SITE_DIST_DIR, "catalog", "v1", "catalog.json");
    const distHash = sha256Hex(readFileSync(distCatalogPath));
    const siteHash = sha256Hex(readFileSync(siteCatalogPath));
    ctx.check(distHash === catalogInfo.catalogFileHash, "root check leaves dist catalog deterministic");
    ctx.check(siteHash === catalogInfo.catalogFileHash, "root check leaves site catalog deterministic");
    return {
      rootCheckExit: 0,
      distCatalogSha256: distHash,
      siteCatalogSha256: siteHash,
    };
  }
  return { rootCheckExit: 0 };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface VerifySummary {
  schemaVersion: number;
  tool: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  repoRoot: string;
  environment: {
    os: typeof osInfo;
    versions: Record<string, string>;
    cargoBinDir: string;
    PATH: string;
  };
  config: {
    siteUrl: string;
    sitePort: number;
    sourceDateEpoch: string;
    catalogGeneratedAt: string;
    catalogUrl: string;
    workDir: string;
  };
  overall: "pass" | "fail";
  fatalError: string | null;
  counts: { total: number; pass: number; fail: number; skip: number };
  checks: CheckCounts;
  cleanupWarnings: string[];
  failures: Array<{ id: string; error: string | null; logFile: string }>;
  steps: StepSummary[];
}

async function main(): Promise<number> {
  const startedAt = new Date().toISOString();
  const startMs = performance.now();
  let fatalError: string | null = null;
  let summaryWritten = false;
  const cleanupWarnings: string[] = [];

  resetRunState();

  try {
    rmSync(EVIDENCE_DIR, { recursive: true, force: true });
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    rmSync(WORK_DIR, { recursive: true, force: true });
    mkdirSync(WORK_DIR, { recursive: true });
    await runStep("00-environment-install", "Environment probe and frozen dependency install", stepEnvironment);
    await runStep("01-cargo-fmt", "cargo fmt --all --check", async (ctx) => {
      await ctx.run(CARGO_BIN, ["fmt", "--all", "--check"], { displayBinary: "cargo" });
    });
    await runStep("02-cargo-clippy", "cargo clippy --workspace --all-targets -- -D warnings", async (ctx) => {
      await ctx.run(CARGO_BIN, ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"], {
        displayBinary: "cargo",
      });
    });
    await runStep("03-cargo-test", "cargo test --workspace --locked", async (ctx) => {
      await ctx.run(CARGO_BIN, ["test", "--workspace", "--locked"], { displayBinary: "cargo" });
    });
    await runStep("04-app-typecheck", "bun run typecheck (app TS)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "typecheck"], { displayBinary: "bun" });
    });
    await runStep("05-test-ui", "bun run test:ui (Vitest)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "test:ui"], { displayBinary: "bun" });
    });
    await runStep("06-test-scripts", "bun run test:scripts (Bun tests incl. release helpers)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "test:scripts"], { displayBinary: "bun" });
    });
    await runStep("07-build-web", "bun run build:web (Vite dist/)", async (ctx: StepContext) => {
      await ctx.run(BUN_BIN, ["run", "build:web"], { displayBinary: "bun" });
      ctx.check(existsSync(join(REPO_ROOT, "dist", "index.html")), "dist/index.html exists after build:web");
    });
    await runStep("08-payloads-fetch", "bun run payloads:fetch (GitHub Releases payload zips)", async (ctx: StepContext) => {
      await ctx.run(BUN_BIN, ["run", "payloads:fetch"], { displayBinary: "bun" });
      for (const source of PAYLOAD_SOURCES) {
        const zipPath = join(REPO_ROOT, "catalog", "payloads", source.archive);
        ctx.check(existsSync(zipPath), `payload zip present after fetch: ${relToRepo(zipPath)}`);
        const data = readFileSync(zipPath);
        ctx.check(sha256Hex(data) === source.sha256, `fetched payload sha256 matches source: ${source.archive}`);
        ctx.check(data.length === source.size, `fetched payload size matches source: ${source.archive}`);
      }
    });
    await runStep("09-payloads-verify", "bun run payloads:verify (downloaded catalog payload zips)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "payloads:verify"], { displayBinary: "bun" });
    });
    await runStep("10-catalog-validate", "bun run catalog:validate (catalog sources)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "catalog:validate"], { displayBinary: "bun" });
    });
    await runStep("11-catalog-build-local", "catalog:build with fixed epoch + local site URL", stepCatalogBuildLocal);
    await runStep("12-site-typecheck", "bun run site:typecheck (Astro check, catalog generated)", async (ctx) => {
      await ctx.run(BUN_BIN, ["run", "site:typecheck"], {
        displayBinary: "bun",
        env: { SOURCE_DATE_EPOCH: RC_SOURCE_DATE_EPOCH, ELLINIFY_SITE_URL: RC_SITE_URL },
      });
    });
    await runStep("13-site-build", "bun run site:build (site + catalog + payloads)", stepSiteBuild);
    await runStep("14-site-test", "bun run site:test (site tests + verify_site)", stepSiteTest);
    await runStep("15-catalog-build-check", "catalog:build --check deterministic outputs", stepCatalogBuildCheck);
    await runStep("16-http-site", "Serve website/dist on 127.0.0.1:8787 + HTTP catalog/mirror/pages checks", stepHttpServeAndFetch);
    await runStep("17-cli-build", "cargo build -p ellinify-cli --locked", stepCliBuild);
    await runStep("18-cli-e2e-http-catalog", "CLI real-payload E2E over HTTP catalog + GitHub Releases (SoM + SoW, styles)", stepCliE2e);
    await runStep("19-legacy-parity", "Legacy parity harness --no-build", stepLegacyParity);
    await runStep("20-root-check", "bun run check aggregate gate", stepRootCheck);
  } catch (error) {
    fatalError = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`[FATAL] ${fatalError}`);
  } finally {
    const serverStopWarning = stopServer();
    if (serverStopWarning !== null) {
      const warning = `failed to stop local site server: ${serverStopWarning}`;
      cleanupWarnings.push(warning);
      console.error(`[WARN] ${warning}`);
    }
    if (process.env.ELLINIFY_RC_KEEP_WORK === "1") {
      console.log(`[info] keeping work dir ${relToRepo(WORK_DIR)} (ELLINIFY_RC_KEEP_WORK=1)`);
    } else {
      try {
        rmSync(WORK_DIR, { recursive: true, force: true });
      } catch (cleanupError) {
        const message = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
        const warning = `failed to remove work dir ${relToRepo(WORK_DIR)}: ${message}`;
        cleanupWarnings.push(warning);
        console.error(`[WARN] ${warning}`);
      }
    }
    const finishedAt = new Date().toISOString();
    const durationMs = Math.round(performance.now() - startMs);
    const counts = {
      total: steps.length,
      pass: steps.filter((step) => step.status === "pass").length,
      fail: steps.filter((step) => step.status === "fail").length,
      skip: steps.filter((step) => step.status === "skip").length,
    };
    const checks = aggregateCheckCounts(steps.map((step) => step.checks));
    const overall: "pass" | "fail" =
      fatalError === null && counts.total > 0 && counts.fail === 0 ? "pass" : "fail";
    const summary: VerifySummary = {
      schemaVersion: 2,
      tool: "scripts/release/verify_rc.ts",
      startedAt,
      finishedAt,
      durationMs,
      repoRoot: REPO_ROOT,
      environment: {
        os: osInfo,
        versions: { ...environmentVersions },
        cargoBinDir: CARGO_BIN_DIR,
        PATH: BASE_PATH,
      },
      config: {
        siteUrl: RC_SITE_URL,
        sitePort: RC_SITE_PORT,
        sourceDateEpoch: RC_SOURCE_DATE_EPOCH,
        catalogGeneratedAt: RC_CATALOG_GENERATED_AT,
        catalogUrl: CATALOG_URL,
        workDir: relToRepo(WORK_DIR),
      },
      overall,
      fatalError,
      counts,
      checks,
      cleanupWarnings,
      failures: steps
        .filter((step) => step.status === "fail")
        .map((step) => ({ id: step.id, error: step.error, logFile: step.logFile })),
      steps,
    };
    const summaryPath = join(EVIDENCE_DIR, "summary.json");
    try {
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
      summaryWritten = true;
    } catch (writeError) {
      const message = writeError instanceof Error ? writeError.message : String(writeError);
      console.error(`[FATAL] failed to write summary ${relToRepo(summaryPath)}: ${message}`);
    }
    const failed = overall !== "pass" || !summaryWritten;
    console.log("");
    console.log(`=== verify_rc ${failed ? "FAIL" : "PASS"} ===`);
    console.log(
      `steps: ${counts.pass}/${counts.total} passed, ${counts.fail} failed, ${counts.skip} skipped; duration=${durationMs}ms`,
    );
    console.log(`checks: ${checks.passed}/${checks.total} passed, ${checks.failed} failed`);
    if (summaryWritten) console.log(`summary: ${relToRepo(summaryPath)}`);
    if (summary.failures.length > 0) {
      for (const failure of summary.failures) {
        console.log(
          `  FAILED ${failure.id}: ${summarizeError(failure.error, 300)} -> ${failure.logFile}`,
        );
      }
    }
    if (cleanupWarnings.length > 0) {
      console.log(`cleanup warnings: ${cleanupWarnings.length} (see summary.json)`);
    }
    if (failed) process.exitCode = 1;
  }

  const failed =
    fatalError !== null || !summaryWritten || steps.some((step) => step.status !== "pass");
  return failed ? 1 : 0;
}

if (import.meta.main) {
  const exitCode = await main();
  process.exit(exitCode);
}
