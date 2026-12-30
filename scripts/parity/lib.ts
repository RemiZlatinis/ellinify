import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  realpathSync,
  statSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, parse, relative, resolve, sep } from "node:path";
import { validateBuiltCatalogSchema } from "../catalog/lib.ts";
import { makeFixtures } from "../fixtures/make_fixtures.ts";

export const REPO_ROOT = resolve(import.meta.dir, "..", "..");

export function resolveModRoot(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return resolve(trimmed.length > 0 ? trimmed : fallback);
}

// v0.2.0 legacy reference installers live in the independent mod repositories.
export const SOM_MOD_ROOT = resolveModRoot(
  process.env.ELLINIFY_SOM_MOD_DIR,
  "/home/remi/.t3/projects/shadow-of-mordor-greek-language-pack",
);
export const SOW_MOD_ROOT = resolveModRoot(
  process.env.ELLINIFY_SOW_MOD_DIR,
  "/home/remi/.t3/projects/shadow-of-war-greek-language-pack",
);

function isSameOrInside(child: string, parent: string): boolean {
  const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child === parent || child.startsWith(prefix);
}

function isStrictInside(child: string, parent: string): boolean {
  const prefix = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child.startsWith(prefix);
}

export interface WorkDirOptions {
  repoRoot?: string;
  homeDir?: string;
  tmpDir?: string;
  forbiddenRoots?: string[];
}

/**
 * Validate a directory the harness may wipe with rmSync(recursive).
 * Allowed: strict descendants of the system temp dir or of <repo>/target.
 * Rejected: filesystem root, the repo (outside target/), home and its
 * ancestors, the temp dir itself, legacy mod repos, and system dirs.
 */
/** Canonicalize a path through symlinks (nearest existing ancestor + remainder). */
function canonicalizePath(p: string): string {
  const resolved = resolve(p);
  let ancestor = resolved;
  const rest: string[] = [];
  while (!existsSync(ancestor)) {
    const parent = parse(ancestor).root === ancestor ? ancestor : resolve(ancestor, "..");
    if (parent === ancestor) break;
    rest.unshift(relative(parent, ancestor));
    ancestor = parent;
  }
  try {
    return join(realpathSync(ancestor), ...rest);
  } catch {
    return resolved;
  }
}

export function validateWorkDir(workDir: string, options: WorkDirOptions = {}): string {
  if (!workDir?.trim()) {
    throw new Error("refusing unsafe parity work dir: empty path");
  }
  const resolved = canonicalizePath(resolve(workDir.trim()));
  const repoRoot = resolve(options.repoRoot ?? REPO_ROOT);
  const homeDir = resolve(options.homeDir ?? homedir());
  const tmpDir = canonicalizePath(resolve(options.tmpDir ?? tmpdir()));
  const forbidden = (options.forbiddenRoots ?? [SOM_MOD_ROOT, SOW_MOD_ROOT]).map((p) =>
    resolve(p),
  );
  const refuse = (why: string): never => {
    throw new Error(`refusing unsafe parity work dir: ${resolved} (${why})`);
  };
  if (resolved === parse(resolved).root) refuse("filesystem root");
  for (const bad of forbidden) {
    if (isSameOrInside(resolved, bad)) refuse("inside a legacy mod repository");
  }
  if (resolved === tmpDir) refuse("the temp directory itself");
  if (isStrictInside(resolved, tmpDir)) return resolved;
  if (isStrictInside(resolved, join(canonicalizePath(repoRoot), "target"))) return resolved;
  if (isSameOrInside(resolved, repoRoot) || isSameOrInside(repoRoot, resolved)) {
    refuse("inside the repository outside target/ (or an ancestor of it)");
  }
  if (isSameOrInside(resolved, homeDir) || isSameOrInside(homeDir, resolved)) {
    refuse("the home directory or an ancestor of it");
  }
  for (const system of ["/usr", "/etc", "/bin", "/sbin", "/boot", "/dev", "/proc", "/sys", "/opt"]) {
    if (isSameOrInside(resolved, system)) refuse(`system directory ${system}`);
  }
  return resolved;
}

export interface ParityArgs {
  workDir: string;
  noBuild: boolean;
  keepWork: boolean;
  help: boolean;
}

export function parityUsage(): string {
  return [
    "usage: bun run scripts/parity/run_parity.ts [--no-build] [--keep-work] [--work <dir>] [--help]",
    "  --work <dir>   scratch dir the harness may wipe; must be under the system temp dir or <repo>/target/",
    "  --keep-work    keep the work dir after a passing run (default: removed on success, kept on failure)",
    "  --no-build     reuse target/debug/ellinify-cli instead of building it",
  ].join("\n");
}

export function parseParityArgs(
  argv: string[],
  options: WorkDirOptions & { defaultWorkDir?: string } = {},
): ParityArgs {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  let workDir = options.defaultWorkDir ?? join(repoRoot, "target/parity/work");
  let seenWork = false;
  let noBuild = false;
  let keepWork = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") return { workDir, noBuild, keepWork, help: true };
    if (arg === "--no-build") {
      noBuild = true;
      continue;
    }
    if (arg === "--keep-work" || arg === "--cleanup") {
      keepWork = arg === "--keep-work";
      continue;
    }
    if (arg === "--work") {
      if (seenWork) throw new Error("duplicate --work argument");
      const value = argv[i + 1];
      if (!value || value.startsWith("--") || value.startsWith("-h")) {
        throw new Error("missing value for --work");
      }
      workDir = value;
      seenWork = true;
      i += 1;
      continue;
    }
    if (arg?.startsWith("--work=")) {
      if (seenWork) throw new Error("duplicate --work argument");
      const value = arg.slice("--work=".length).trim();
      if (!value) throw new Error("missing value for --work (empty --work=)");
      workDir = value;
      seenWork = true;
      continue;
    }
    throw new Error(`unknown argument: ${arg}\n${parityUsage()}`);
  }
  return { workDir: validateWorkDir(workDir, options), noBuild, keepWork, help: false };
}

export interface LegacyToolPaths {
  kind: ParityKind;
  root: string;
  script: string;
  payloadDir: string;
  envHint: "ELLINIFY_SOM_MOD_DIR" | "ELLINIFY_SOW_MOD_DIR";
}

export function legacyToolPaths(
  kind: ParityKind,
  roots: { som?: string; sow?: string } = {},
): LegacyToolPaths {
  if (kind === "som") {
    const root = resolveModRoot(roots.som, SOM_MOD_ROOT);
    return {
      kind,
      root,
      script: join(root, "tools/install.py"),
      payloadDir: join(root, "payload"),
      envHint: "ELLINIFY_SOM_MOD_DIR",
    };
  }
  const root = resolveModRoot(roots.sow, SOW_MOD_ROOT);
  return {
    kind,
    root,
    script: join(root, "tools/sow_install.py"),
    payloadDir: join(root, "payload"),
    envHint: "ELLINIFY_SOW_MOD_DIR",
  };
}

/** Every missing legacy input (never throws); empty list means usable. */
export function findMissingLegacyInputs(tools: LegacyToolPaths[]): string[] {
  const missing: string[] = [];
  for (const tool of tools) {
    if (!existsSync(tool.root)) {
      missing.push(
        `${tool.kind}: legacy mod repository missing: ${tool.root} (set ${tool.envHint} to override)`,
      );
      continue;
    }
    if (!statSync(tool.root).isDirectory()) {
      missing.push(`${tool.kind}: legacy mod repository is not a directory: ${tool.root}`);
      continue;
    }
    if (!existsSync(tool.script)) {
      missing.push(`${tool.kind}: legacy installer script missing: ${tool.script}`);
    }
    if (!existsSync(tool.payloadDir)) {
      missing.push(`${tool.kind}: legacy payload dir missing: ${tool.payloadDir}`);
    } else if (!statSync(tool.payloadDir).isDirectory()) {
      missing.push(`${tool.kind}: legacy payload dir is not a directory: ${tool.payloadDir}`);
    } else if (readdirSync(tool.payloadDir).length === 0) {
      missing.push(`${tool.kind}: legacy payload dir is empty: ${tool.payloadDir}`);
    }
  }
  return missing;
}
export const PARITY_CATALOG_GENERATED_AT = "2026-12-29T00:00:00Z";

export const SOM_GAME_ID = "shadow-of-mordor-goty";
export const SOW_GAME_ID = "shadow-of-war";
export const SOM_BACKUP = "_greek_mod_backup";
export const SOW_LEGACY_BACKUP = "_greek_mod_backup";
export const NEW_BACKUP = "_ellinify_backup";

export const SOM_STOCK_ARCHCFG = [
  "..\\global.arch05\r\n",
  "..\\ui_assets.arch05\r\n",
  "..\\ui_assets_patch.arch05\r\n",
  "..\\hotchunk.arch05\r\n",
  "..\\hotchunk_Patch.arch05\r\n",
  "..\\patch_1.arch05\r\n",
  "..\\Game\r\n",
].join("");

export const SOW_STOCK_ARCHCFG = [
  "..\\Game\r\n",
  "\r\n",
  "; needed to support DLC content\r\n",
  "Game\r\n",
  "\r\n",
  "; file search order is from the bottom up\r\n",
  "..\\UI_Assets.Arch06\r\n",
  "..\\Global.Arch06\r\n",
  "..\\HotChunk.Arch06\r\n",
  "; DLC archives. '../' needed for steam, flat needed for UWP\r\n",
  "..\\HighMip.Arch06\r\n",
  "HighMip.Arch06\r\n",
  "..\\uhdmip.Arch06\r\n",
  "uhdmip.Arch06\r\n",
  "\r\n",
  "\r\n",
].join("");

export const SOW_ARCHIVE_FILES = [
  "Game.arch06",
  "Global.Arch06",
  "UI_Assets.Arch06",
  "HotChunk.Arch06",
  "HighMip.Arch06",
  "uhdmip.Arch06",
];

export type ParityKind = "som" | "sow";

export function sha256Bytes(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function sha256File(path: string): string {
  return sha256Bytes(new Uint8Array(readFileSync(path)));
}

export interface SnapshotFile {
  sha256: string;
  size: number;
}

export interface TreeSnapshot {
  files: Record<string, SnapshotFile>;
  dirs: string[];
}

function walkTree(root: string, current: string, out: TreeSnapshot): void {
  const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const entry of entries) {
    const full = join(current, entry.name);
    const rel = relative(root, full).split(sep).join("/");
    const stat = lstatSync(full);
    if (stat.isDirectory()) {
      out.dirs.push(rel);
      walkTree(root, full, out);
    } else if (stat.isFile()) {
      out.files[rel] = {
        sha256: sha256File(full),
        size: stat.size,
      };
    } else {
      out.files[rel] = { sha256: `special:${stat.mode}`, size: stat.size };
    }
  }
}

export function snapshotTree(root: string): TreeSnapshot {
  const resolved = resolve(root);
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(resolved);
  } catch {
    throw new Error(`snapshotTree: root does not exist: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`snapshotTree: root is not a directory: ${resolved}`);
  }
  const out: TreeSnapshot = { files: {}, dirs: [] };
  walkTree(resolved, resolved, out);
  out.dirs.sort();
  return out;
}

export function snapshotDigest(snapshot: TreeSnapshot): string {
  const parts: string[] = [];
  for (const rel of Object.keys(snapshot.files).sort()) {
    const file = snapshot.files[rel]!;
    parts.push(`F:${rel}:${file.sha256}:${file.size}`);
  }
  for (const dir of [...snapshot.dirs].sort()) parts.push(`D:${dir}`);
  return sha256Bytes(parts.join("\n"));
}

function withLimit(diffs: string[], limit = 40): string[] {
  if (diffs.length <= limit) return diffs;
  return [...diffs.slice(0, limit), `... and ${diffs.length - limit} more difference(s)`];
}

export function compareSnapshots(
  actual: TreeSnapshot,
  expected: TreeSnapshot,
  actualLabel = "actual",
  expectedLabel = "expected",
): string[] {
  const diffs: string[] = [];
  const actualKeys = new Set(Object.keys(actual.files));
  const expectedKeys = new Set(Object.keys(expected.files));
  for (const rel of [...expectedKeys].sort()) {
    if (!actualKeys.has(rel)) {
      diffs.push(`file missing in ${actualLabel}: ${rel}`);
      continue;
    }
    const a = actual.files[rel]!;
    const e = expected.files[rel]!;
    if (a.sha256 !== e.sha256 || a.size !== e.size) {
      diffs.push(
        `file differs: ${rel} (${actualLabel} sha256=${a.sha256.slice(0, 16)} size=${a.size}, ` +
          `${expectedLabel} sha256=${e.sha256.slice(0, 16)} size=${e.size})`,
      );
    }
  }
  for (const rel of [...actualKeys].sort()) {
    if (!expectedKeys.has(rel)) diffs.push(`extra file in ${actualLabel}: ${rel}`);
  }
  const actualDirs = new Set(actual.dirs);
  const expectedDirs = new Set(expected.dirs);
  for (const dir of [...expectedDirs].sort()) {
    if (!actualDirs.has(dir)) diffs.push(`directory missing in ${actualLabel}: ${dir}`);
  }
  for (const dir of [...actualDirs].sort()) {
    if (!expectedDirs.has(dir)) diffs.push(`extra directory in ${actualLabel}: ${dir}`);
  }
  return withLimit(diffs);
}

function normalizeBackupTop(rel: string): string {
  const parts = rel.split("/");
  if (parts[0] === SOM_BACKUP || parts[0] === NEW_BACKUP) {
    parts[0] = "_BACKUP_";
    return parts.join("/");
  }
  if (parts[0]?.startsWith(`${SOM_BACKUP}.superseded-`)) {
    parts[0] = "_BACKUP_.superseded";
    return parts.join("/");
  }
  if (parts[0]?.startsWith(`${NEW_BACKUP}.superseded-`)) {
    parts[0] = "_BACKUP_.superseded";
    return parts.join("/");
  }
  return rel;
}

function findTopLevelBackup(root: string): { name: string; manifestPath: string } | null {
  for (const name of [SOM_BACKUP, NEW_BACKUP]) {
    const dir = join(root, name);
    if (existsSync(dir) && lstatSync(dir).isDirectory()) {
      return { name, manifestPath: join(dir, "manifest.json") };
    }
  }
  return null;
}

export interface ManifestCompareResult {
  diffs: string[];
  notes: string[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function sortByPath(items: unknown[]): Record<string, unknown>[] {
  return items
    .map((item) => asRecord(item))
    .sort((a, b) => {
      const ap = String(a.path ?? "");
      const bp = String(b.path ?? "");
      return ap < bp ? -1 : ap > bp ? 1 : 0;
    });
}

function pick(obj: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = obj[key] ?? null;
  return out;
}

function normalizeArchCfg(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  return pick(asRecord(value), [
    "path",
    "line",
    "original_sha256",
    "original_size",
    "installed_sha256",
    "installed_size",
  ]);
}

function normalizeBackedUp(value: unknown): unknown[] {
  return sortByPath(asArray(value)).map((item) =>
    pick(item, ["path", "backup", "sha256", "size"]),
  );
}

function normalizeCreated(value: unknown): unknown[] {
  return sortByPath(asArray(value)).map((item) =>
    pick(item, ["path", "payload", "sha256", "size"]),
  );
}

function normalizePayloads(value: unknown): Record<string, unknown> {
  const rec = asRecord(value);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(rec).sort()) {
    out[key] = pick(asRecord(rec[key]), ["sha256", "size"]);
  }
  return out;
}

function normalizeArchiveEntries(value: unknown): unknown[] {
  return sortByPath(asArray(value)).map((item) =>
    pick(item, [
      "path",
      "payload",
      "original_size",
      "original_sha256",
      "installed_sha256",
      "installed_size",
    ]),
  );
}

function normalizeArchives(value: unknown, ignoreInstalledPaths?: Set<string>): unknown[] {
  return sortByPath(asArray(value)).map((item) => {
    const normalized: Record<string, unknown> = {
      ...pick(item, [
        "path",
        "backup",
        "original_sha256",
        "original_size",
        "installed_sha256",
        "installed_size",
      ]),
      entries: normalizeArchiveEntries(item.entries),
    };
    if (ignoreInstalledPaths?.has(String(item.path ?? ""))) {
      normalized.installed_sha256 = "<archive-bytes-differ>";
      normalized.installed_size = "<archive-bytes-differ>";
    }
    return normalized;
  });
}

function normalizeLoose(value: unknown): unknown[] {
  return sortByPath(asArray(value)).map((item) =>
    pick(item, [
      "path",
      "payload",
      "backup",
      "original_sha256",
      "original_size",
      "installed_sha256",
      "installed_size",
    ]),
  );
}

export function normalizeManifest(
  raw: unknown,
  side: "legacy" | "new",
  ignoreArchiveInstalledPaths?: Set<string>,
): Record<string, unknown> {
  const rec = asRecord(raw);
  return {
    status: rec.status ?? null,
    kind: side === "legacy" ? (rec.mode ?? null) : (rec.recipe_kind ?? null),
    // v0.1 manifests omitted `style`; the engine treats that as `full`.
    style: typeof rec.style === "string" && rec.style.length > 0 ? rec.style : "full",
    archcfg: normalizeArchCfg(rec.archcfg),
    backed_up: normalizeBackedUp(rec.backed_up),
    payloads: normalizePayloads(rec.payloads),
    created: normalizeCreated(rec.created),
    archives: normalizeArchives(rec.archives, ignoreArchiveInstalledPaths),
    loose: normalizeLoose(rec.loose),
  };
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableValue(rec[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sectionDiff(name: string, legacyValue: unknown, newValue: unknown): string | null {
  if (stableValue(legacyValue) === stableValue(newValue)) return null;
  return (
    `manifest.${name} differs:\n` +
    `    legacy=${stableValue(legacyValue)}\n` +
    `    new=${stableValue(newValue)}`
  );
}

export function compareManifestSemantics(
  legacyRaw: unknown,
  newRaw: unknown,
  options?: { ignoreArchiveInstalledPaths?: Set<string> },
): ManifestCompareResult {
  const diffs: string[] = [];
  const notes: string[] = [];
  const ignoredArchivePaths = options?.ignoreArchiveInstalledPaths;
  const legacy = normalizeManifest(legacyRaw, "legacy", ignoredArchivePaths);
  const newer = normalizeManifest(newRaw, "new", ignoredArchivePaths);
  for (const section of [
    "status",
    "kind",
    "style",
    "archcfg",
    "backed_up",
    "payloads",
    "created",
    "archives",
    "loose",
  ]) {
    const diff = sectionDiff(section, legacy[section], newer[section]);
    if (diff) diffs.push(diff);
  }

  const legacyBackends = sortByPath(asArray(asRecord(legacyRaw).archives)).map((a) =>
    String(a.backend ?? ""),
  );
  const newBackends = sortByPath(asArray(asRecord(newRaw).archives)).map((a) =>
    String(a.backend ?? ""),
  );
  if (stableValue(legacyBackends) !== stableValue(newBackends)) {
    notes.push(
      `manifest archives[].backend differs (non-semantic): legacy=${JSON.stringify(legacyBackends)} new=${JSON.stringify(newBackends)}`,
    );
  }

  if (ignoredArchivePaths) {
    for (const archivePath of [...ignoredArchivePaths].sort()) {
      const legacyRecord = sortByPath(asArray(asRecord(legacyRaw).archives)).find(
        (item) => item.path === archivePath,
      );
      const newRecord = sortByPath(asArray(asRecord(newRaw).archives)).find(
        (item) => item.path === archivePath,
      );
      if (legacyRecord && newRecord) {
        const legacySig = `${String(legacyRecord.installed_sha256)}/${String(legacyRecord.installed_size)}`;
        const newSig = `${String(newRecord.installed_sha256)}/${String(newRecord.installed_size)}`;
        if (legacySig !== newSig) {
          notes.push(
            `DIFFERENCE: manifest archive ${archivePath} installed_sha256/size differs because archive bytes differ (legacy=${legacySig}, new=${newSig})`,
          );
        }
      }
    }
  }

  const ignoredLegacyMeta = ["tool", "package_version", "created_at", "updated_at", "game_dir"];
  const ignoredNewMeta = ["tool", "app_version", "created_at", "updated_at", "game_dir"];
  notes.push(
    `manifest metadata ignored: legacy ${ignoredLegacyMeta.join(",")}; new ${ignoredNewMeta.join(",")}`,
  );
  return { diffs, notes };
}

export function compareTreesAcrossInstallers(
  legacyRoot: string,
  newRoot: string,
  options?: { archiveByteDiffPaths?: Set<string> },
): { diffs: string[]; notes: string[] } {
  const legacySnap = snapshotTree(legacyRoot);
  const newSnap = snapshotTree(newRoot);
  const legacyBackup = findTopLevelBackup(legacyRoot);
  const newBackup = findTopLevelBackup(newRoot);
  const archiveByteDiffPaths = options?.archiveByteDiffPaths;

  function normalizeSnapshot(snap: TreeSnapshot): { files: TreeSnapshot["files"]; dirs: TreeSnapshot["dirs"] } {
    const files: TreeSnapshot["files"] = {};
    for (const [rel, info] of Object.entries(snap.files)) {
      if (rel === `${SOM_BACKUP}/manifest.json` || rel === `${NEW_BACKUP}/manifest.json`) {
        continue;
      }
      const normalizedRel = normalizeBackupTop(rel);
      if (archiveByteDiffPaths?.has(rel)) {
        files[normalizedRel] = { sha256: "<archive-bytes-differ>", size: 0 };
      } else {
        files[normalizedRel] = info;
      }
    }
    const dirs = snap.dirs.map(normalizeBackupTop).sort();
    return { files, dirs };
  }

  const legacyNorm = normalizeSnapshot(legacySnap);
  const newNorm = normalizeSnapshot(newSnap);
  const diffs = compareSnapshots(
    { files: newNorm.files, dirs: newNorm.dirs },
    { files: legacyNorm.files, dirs: legacyNorm.dirs },
    "new",
    "legacy",
  );
  const notes: string[] = [];

  if (legacyBackup && newBackup) {
    const parsed: Record<string, unknown> = {};
    let manifestsParsed = true;
    for (const [side, backup] of [
      ["legacy", legacyBackup],
      ["new", newBackup],
    ] as const) {
      try {
        parsed[side] = JSON.parse(readFileSync(backup.manifestPath, "utf8")) as unknown;
      } catch (caught) {
        manifestsParsed = false;
        const reason = caught instanceof Error ? caught.message : String(caught);
        diffs.push(`backup manifest unreadable/invalid JSON (${side} ${backup.manifestPath}): ${reason}`);
      }
    }
    if (manifestsParsed) {
      const manifestResult = compareManifestSemantics(parsed.legacy, parsed.new, {
        ignoreArchiveInstalledPaths: archiveByteDiffPaths,
      });
      diffs.push(...manifestResult.diffs);
      notes.push(...manifestResult.notes);
    }
  } else if (legacyBackup || newBackup) {
    diffs.push(
      `backup manifest presence differs: legacy=${legacyBackup?.name ?? "none"} new=${newBackup?.name ?? "none"}`,
    );
  } else {
    notes.push("no backup directory present in either tree");
  }

  return { diffs: withLimit(diffs), notes };
}

export interface CmdResult {
  command: string;
  args: string[];
  code: number | null;
  stdout: string;
  stderr: string;
  line: string;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_+./:=@%-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function formatCommandLine(command: string, args: string[]): string {
  return [command, ...args].map(shellQuote).join(" ");
}

export function runCmd(
  command: string,
  args: string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): CmdResult {
  if (!command?.trim()) throw new Error("runCmd: empty command");
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPO_ROOT,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  let stdout = result.stdout ?? "";
  let stderr = result.stderr ?? "";
  if (result.error) {
    stderr += `\n[spawn error: ${result.error.message}]`;
  }
  return {
    command,
    args,
    code: result.status,
    stdout,
    stderr,
    line: formatCommandLine(command, args),
  };
}

export function extractJsonObject(text: string): unknown | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    // Fall through: CLI stdout may carry log noise around the JSON payload.
  }
  const start = trimmed.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, i + 1)) as unknown;
        } catch {
          return null;
        }
      }
      if (depth < 0) return null;
    }
  }
  return null;
}

export interface ParityCatalog {
  catalogFile: string;
  summary: ReturnType<typeof makeFixtures>;
  validationErrors: string[];
}

export function buildParityCatalog(workDir: string): ParityCatalog {
  const safeWorkDir = validateWorkDir(workDir);
  const outDir = join(safeWorkDir, "fixture-catalog");
  if (!isStrictInside(resolve(outDir), safeWorkDir)) {
    throw new Error(`refusing unsafe parity work dir: ${safeWorkDir} (fixture-catalog escapes it)`);
  }
  rmSync(outDir, { recursive: true, force: true });
  const summary = makeFixtures({
    outDir,
    kind: "all",
    generatedAt: PARITY_CATALOG_GENERATED_AT,
  });
  const raw = JSON.parse(readFileSync(summary.catalogFile, "utf8")) as unknown;
  return {
    catalogFile: summary.catalogFile,
    summary,
    validationErrors: validateBuiltCatalogSchema(raw),
  };
}
