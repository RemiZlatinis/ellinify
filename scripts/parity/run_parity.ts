#!/usr/bin/env bun
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  buildParityCatalog,
  compareSnapshots,
  compareTreesAcrossInstallers,
  extractJsonObject,
  LEGACY_ROOT,
  REPO_ROOT,
  runCmd,
  sha256File,
  snapshotDigest,
  snapshotTree,
  SOM_GAME_ID,
  SOM_STOCK_ARCHCFG,
  SOW_ARCHIVE_FILES,
  SOW_GAME_ID,
  SOW_STOCK_ARCHCFG,
  type CmdResult,
  type ParityKind,
  type TreeSnapshot,
} from "./lib.ts";

const LTAR_FIXTURE_SCRIPT = join(REPO_ROOT, "scripts/parity/ltar_fixture.py");
const EVIDENCE_DIR = join(REPO_ROOT, "evidence/parity");
const PARITY_LOG = join(EVIDENCE_DIR, "parity.log");
const PARITY_RESULTS = join(EVIDENCE_DIR, "results.json");

interface Check {
  name: string;
  ok: boolean;
  detail: string | null;
}

interface ScenarioResult {
  id: string;
  title: string;
  ok: boolean;
  checks: Check[];
  diffs: string[];
  notes: string[];
  error: string | null;
}

interface AppDir {
  root: string;
  configDir: string;
  cacheDir: string;
  logDir: string;
}

interface Pair {
  caseDir: string;
  legacyDir: string;
  newDir: string;
  original: TreeSnapshot;
}

interface CatalogModInfo {
  dests: Array<{ dest: string; payloadName: string; sha256: string; size: number }>;
  payloads: Record<string, { sha256: string; size: number }>;
}

interface HarnessContext {
  workDir: string;
  catalogFile: string;
  cliBin: string;
  catalogMods: Record<ParityKind, CatalogModInfo>;
  appCounter: number;
}

const logLines: string[] = [];

function log(line = ""): void {
  logLines.push(line);
  console.log(line);
}

function scenarioHeader(id: string, title: string): void {
  log("");
  log(`=== ${id} — ${title} ===`);
}

function recordCheck(checks: Check[], name: string, ok: boolean, detail?: string): boolean {
  const entry: Check = { name, ok, detail: detail ?? null };
  checks.push(entry);
  log(`  [${ok ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

function logCommandResult(result: CmdResult, showStdout = false): void {
  log(`  $ ${result.line}`);
  log(`    exit=${result.code}`);
  if (result.stderr.trim()) {
    const lines = result.stderr.trimEnd().split("\n");
    for (const line of lines) log(`    stderr| ${line}`);
  }
  if (showStdout && result.stdout.trim()) {
    const lines = result.stdout.trimEnd().split("\n");
    for (const line of lines.slice(0, 80)) log(`    stdout| ${line}`);
    if (lines.length > 80) log(`    stdout| ... (${lines.length - 80} more lines)`);
  }
}

function summarizeJson(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    return text.length > 600 ? `${text.slice(0, 600)}…` : text;
  } catch {
    return String(value);
  }
}

function gameIdFor(kind: ParityKind): string {
  return kind === "som" ? SOM_GAME_ID : SOW_GAME_ID;
}

function legacyTool(kind: ParityKind): { script: string; payloadDir: string } {
  if (kind === "som") {
    return {
      script: join(LEGACY_ROOT, "dist/shadow-of-mordor-greek/tools/install.py"),
      payloadDir: join(LEGACY_ROOT, "dist/shadow-of-mordor-greek/payload"),
    };
  }
  return {
    script: join(LEGACY_ROOT, "dist-sow/shadow-of-war-greek/tools/sow_install.py"),
    payloadDir: join(LEGACY_ROOT, "dist-sow/shadow-of-war-greek/payload"),
  };
}

function newAppDir(ctx: HarnessContext, label: string): AppDir {
  ctx.appCounter += 1;
  const safeLabel = label.replace(/[^A-Za-z0-9._-]+/g, "-");
  const root = join(ctx.workDir, "app", `${String(ctx.appCounter).padStart(3, "0")}-${safeLabel}`);
  const app: AppDir = {
    root,
    configDir: join(root, "config"),
    cacheDir: join(root, "cache"),
    logDir: join(root, "logs"),
  };
  mkdirSync(app.configDir, { recursive: true });
  mkdirSync(app.cacheDir, { recursive: true });
  mkdirSync(app.logDir, { recursive: true });
  return app;
}

function cliBaseArgs(ctx: HarnessContext, app: AppDir): string[] {
  return [
    "--catalog-file",
    ctx.catalogFile,
    "--config-dir",
    app.configDir,
    "--cache-dir",
    app.cacheDir,
    "--log-dir",
    app.logDir,
  ];
}

function runNewCli(
  ctx: HarnessContext,
  app: AppDir,
  args: string[],
  env?: Record<string, string>,
): CmdResult {
  return runCmd(ctx.cliBin, [...cliBaseArgs(ctx, app), ...args], { env });
}

function newInstall(
  ctx: HarnessContext,
  app: AppDir,
  kind: ParityKind,
  gameDir: string,
  mode?: "overlay" | "archive",
): CmdResult {
  const args = ["install", "--game-id", gameIdFor(kind), "--game-dir", gameDir];
  if (mode) args.push("--mode", mode);
  args.push("--json");
  return runNewCli(ctx, app, args);
}

function newCheck(
  ctx: HarnessContext,
  app: AppDir,
  kind: ParityKind,
  gameDir: string,
): CmdResult {
  return runNewCli(ctx, app, [
    "check",
    "--game-id",
    gameIdFor(kind),
    "--game-dir",
    gameDir,
    "--json",
  ]);
}

function newRestore(
  ctx: HarnessContext,
  app: AppDir,
  kind: ParityKind,
  gameDir: string,
): CmdResult {
  return runNewCli(ctx, app, [
    "restore",
    "--game-id",
    gameIdFor(kind),
    "--game-dir",
    gameDir,
    "--json",
  ]);
}

function legacyInstall(
  kind: ParityKind,
  gameDir: string,
  mode?: "overlay" | "archive",
): CmdResult {
  const tool = legacyTool(kind);
  const args = [tool.script, "--game-dir", gameDir, "--payload-dir", tool.payloadDir];
  if (kind === "som") args.push("--mode", mode ?? "overlay");
  return runCmd("python3", args);
}

function legacyCheck(
  kind: ParityKind,
  gameDir: string,
  mode?: "overlay" | "archive",
): CmdResult {
  const tool = legacyTool(kind);
  const args = [
    tool.script,
    "--game-dir",
    gameDir,
    "--payload-dir",
    tool.payloadDir,
    "--check",
  ];
  if (kind === "som") args.push("--mode", mode ?? "overlay");
  return runCmd("python3", args);
}

function legacyRestore(kind: ParityKind, gameDir: string): CmdResult {
  const tool = legacyTool(kind);
  return runCmd("python3", [tool.script, "--game-dir", gameDir, "--restore"]);
}

function writeFile(path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function makeFreshGame(kind: ParityKind, dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "x64"), { recursive: true });
  if (kind === "som") {
    writeFile(join(dir, "x64/default.archcfg"), SOM_STOCK_ARCHCFG);
    writeFile(join(dir, "x64/ShadowOfMordor.exe"), "ELLINIFY-PARITY-SOM-EXE\n");
    writeFile(join(dir, "ShadowOfMordor.exe"), "ELLINIFY-PARITY-SOM-LAUNCHER\n");
    writeFile(join(dir, "global.arch05"), "ELLINIFY-PARITY-FAKE-ARCH05\n");
    writeFile(join(dir, "ui_assets.arch05"), "ELLINIFY-PARITY-FAKE-ARCH05-UI\n");
  } else {
    writeFile(join(dir, "x64/default.archcfg"), SOW_STOCK_ARCHCFG);
    writeFile(join(dir, "x64/ShadowOfWar.exe"), "ELLINIFY-PARITY-SOW-EXE\n");
    writeFile(join(dir, "ShadowOfWar.exe"), "ELLINIFY-PARITY-SOW-LAUNCHER\n");
    for (const name of SOW_ARCHIVE_FILES) {
      writeFile(join(dir, name), `ELLINIFY-PARITY-FAKE-${name.toUpperCase()}\n`);
    }
  }
}

function makeSomArchiveGame(dir: string): void {
  const result = runCmd("python3", [LTAR_FIXTURE_SCRIPT, "make-som-game", dir]);
  if (result.code !== 0) {
    logCommandResult(result, true);
    throw new Error(`failed to generate fake SoM archive game: ${result.stderr}`);
  }
  logCommandResult(result);
}

function setupPair(
  ctx: HarnessContext,
  caseName: string,
  kind: ParityKind,
  mode: "overlay" | "archive",
): Pair {
  const caseDir = join(ctx.workDir, "cases", caseName);
  rmSync(caseDir, { recursive: true, force: true });
  mkdirSync(caseDir, { recursive: true });
  const legacyDir = join(caseDir, "legacy-tree");
  const newDir = join(caseDir, "new-tree");
  if (mode === "archive") {
    makeSomArchiveGame(legacyDir);
  } else {
    makeFreshGame(kind, legacyDir);
  }
  cpSync(legacyDir, newDir, { recursive: true });
  return { caseDir, legacyDir, newDir, original: snapshotTree(legacyDir) };
}

function parseInstallResult(result: CmdResult): Record<string, unknown> | null {
  return extractJsonObject(result.stdout) as Record<string, unknown> | null;
}

function parseNewState(result: CmdResult): Record<string, unknown> | null {
  return extractJsonObject(result.stdout) as Record<string, unknown> | null;
}

function modInstallState(state: Record<string, unknown> | null, gameId: string): Record<string, unknown> | null {
  if (!state) return null;
  const games = state.games;
  if (!Array.isArray(games)) return null;
  const game = games.find(
    (candidate) => typeof candidate === "object" && candidate !== null && (candidate as Record<string, unknown>).id === gameId,
  ) as Record<string, unknown> | undefined;
  if (!game) return null;
  const mods = game.mods;
  if (!Array.isArray(mods)) return null;
  const mod =
    (mods.find(
      (candidate) =>
        typeof candidate === "object" &&
        candidate !== null &&
        (candidate as Record<string, unknown>).id === "greek-el",
    ) as Record<string, unknown> | undefined) ?? (mods[0] as Record<string, unknown> | undefined);
  return (mod?.installState as Record<string, unknown> | undefined) ?? null;
}

function checkObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function withSnapshotDiffPrefix(prefix: string, diffs: string[]): string[] {
  return diffs.map((diff) => `${prefix}: ${diff}`);
}

function expectedOverlayConfig(kind: ParityKind): string {
  if (kind === "som") return `${SOM_STOCK_ARCHCFG}..\\el_overlay\r\n`;
  const lines = SOW_STOCK_ARCHCFG.split("\n");
  const out: string[] = [];
  let inserted = false;
  for (const line of lines) {
    out.push(line);
    if (inserted) continue;
    const stripped = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (stripped.trim().toLowerCase() === "..\\hotchunk.arch06") {
      out.push("..\\el_overlay\r");
      inserted = true;
    }
  }
  if (!inserted) out.push("..\\el_overlay\r");
  return out.join("\n");
}

function verifyOverlayState(
  ctx: HarnessContext,
  kind: ParityKind,
  tree: string,
  label: string,
  checks: Check[],
): void {
  const stateDiffs: string[] = [];
  const configPath = join(tree, "x64/default.archcfg");
  const config = readFileSync(configPath, "utf8");
  const expectedConfig = expectedOverlayConfig(kind);
  if (config !== expectedConfig) {
    stateDiffs.push(`${label}: default.archcfg bytes differ from expected installed config`);
  }
  const mod = ctx.catalogMods[kind];
  for (const dest of mod.dests) {
    const path = join(tree, dest.dest);
    if (!existsSync(path)) {
      stateDiffs.push(`${label}: missing overlay file ${dest.dest}`);
      continue;
    }
    const sha = sha256File(path);
    if (sha !== dest.sha256) {
      stateDiffs.push(
        `${label}: overlay file ${dest.dest} sha256 ${sha.slice(0, 12)} != payload ${dest.sha256.slice(0, 12)}`,
      );
    }
  }
  for (const diff of stateDiffs) log(`  diff: ${diff}`);
  recordCheck(
    checks,
    `${label} installed tree matches expected config + payload hashes`,
    stateDiffs.length === 0,
    stateDiffs.length === 0 ? null : stateDiffs[0],
  );
}

function verifyCheckParity(
  ctx: HarnessContext,
  kind: ParityKind,
  app: AppDir,
  pair: { legacyDir: string; newDir: string },
  mode: "overlay" | "archive",
  checks: Check[],
): void {
  const legacy = legacyCheck(kind, pair.legacyDir, mode);
  logCommandResult(legacy);
  const legacyOk =
    legacy.code === 0 && legacy.stdout.includes("RESULT: installed and verified");
  recordCheck(
    checks,
    `${kind} legacy --check passes`,
    legacyOk,
    `exit=${legacy.code}, output=${legacyOk ? "installed and verified" : legacy.stdout.trim().split("\n").slice(-3).join(" | ")}`,
  );

  const newer = newCheck(ctx, app, kind, pair.newDir);
  logCommandResult(newer);
  const state = parseNewState(newer);
  const installState = modInstallState(state, gameIdFor(kind));
  const checkReport = checkObject(installState?.check);
  const newOk =
    newer.code === 0 &&
    installState?.status === "installed" &&
    checkReport?.ok === true;
  recordCheck(
    checks,
    `${kind} new CLI check --json passes with status installed`,
    newOk,
    `exit=${newer.code}, status=${String(installState?.status)}, check.ok=${String(checkReport?.ok)}`,
  );
  if (!newer.code && newer.stdout.trim().length > 0 && !state) {
    recordCheck(checks, `${kind} new CLI check output is valid JSON`, false);
  }
}

async function runScenario(
  id: string,
  title: string,
  fn: (checks: Check[], diffs: string[], notes: string[]) => void,
): Promise<ScenarioResult> {
  scenarioHeader(id, title);
  const checks: Check[] = [];
  const diffs: string[] = [];
  const notes: string[] = [];
  let error: string | null = null;
  try {
    fn(checks, diffs, notes);
  } catch (caught) {
    error = caught instanceof Error ? caught.stack ?? caught.message : String(caught);
    log(`  [ERROR] ${error}`);
  }
  for (const note of notes) log(`  note: ${note}`);
  for (const diff of diffs) log(`  diff: ${diff}`);
  const ok = error === null && diffs.length === 0 && checks.every((item) => item.ok);
  log(`  RESULT: ${ok ? "PASS" : "FAIL"} (${checks.filter((c) => c.ok).length}/${checks.length} checks, ${diffs.length} diffs)`);
  return { id, title, ok, checks, diffs, notes, error };
}

function scenarioOverlayInstall(ctx: HarnessContext, kind: ParityKind, number: number): Promise<ScenarioResult> {
  const id = `${number}-${kind}-overlay-install`;
  const title = `${kind === "som" ? "Shadow of Mordor" : "Shadow of War"} overlay fresh install`;
  return runScenario(id, title, (checks, diffs, notes) => {
    const pair = setupPair(ctx, id, kind, "overlay");
    const legacy = legacyInstall(kind, pair.legacyDir, "overlay");
    logCommandResult(legacy);
    recordCheck(
      checks,
      "legacy overlay install succeeds",
      legacy.code === 0 && legacy.stdout.includes("installed OK"),
      `exit=${legacy.code}`,
    );

    const app = newAppDir(ctx, `${id}-new`);
    const newer = newInstall(ctx, app, kind, pair.newDir);
    logCommandResult(newer);
    const result = parseInstallResult(newer);
    const checkReport = checkObject(result?.check);
    recordCheck(
      checks,
      "new CLI overlay install succeeds with check.ok",
      newer.code === 0 && checkReport?.ok === true,
      `exit=${newer.code}, check.ok=${String(checkReport?.ok)}`,
    );
    if (!result) diffs.push("new CLI install stdout is not valid JSON");

    verifyOverlayState(ctx, kind, pair.legacyDir, "legacy", checks);
    verifyOverlayState(ctx, kind, pair.newDir, "new", checks);

    const legacyConfig = readFileSync(join(pair.legacyDir, "x64/default.archcfg"));
    const newConfig = readFileSync(join(pair.newDir, "x64/default.archcfg"));
    recordCheck(
      checks,
      "default.archcfg bytes identical legacy vs new",
      legacyConfig.equals(newConfig),
      `legacy sha=${sha256File(join(pair.legacyDir, "x64/default.archcfg")).slice(0, 12)}, new sha=${sha256File(join(pair.newDir, "x64/default.archcfg")).slice(0, 12)}`,
    );

    const cross = compareTreesAcrossInstallers(pair.legacyDir, pair.newDir);
    diffs.push(...cross.diffs);
    notes.push(...cross.notes);

    verifyCheckParity(ctx, kind, app, pair, "overlay", checks);
  });
}

function inspectArchive(path: string): Record<string, unknown> {
  const result = runCmd("python3", [LTAR_FIXTURE_SCRIPT, "inspect", path]);
  if (result.code !== 0) {
    logCommandResult(result, true);
    throw new Error(`inspect failed for ${path}: ${result.stderr}`);
  }
  const parsed = extractJsonObject(result.stdout);
  if (!parsed) throw new Error(`inspect returned invalid JSON for ${path}`);
  return parsed as Record<string, unknown>;
}

function archiveEntries(inspected: Record<string, unknown>): Array<Record<string, unknown>> {
  const entries = inspected.entries;
  return Array.isArray(entries) ? (entries as Array<Record<string, unknown>>) : [];
}

function archiveNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".arch05"))
    .sort();
}

function scenarioArchiveMode(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "3-som-archive-mode";
  const title = "Shadow of Mordor archive mode (LTAR v3 patch + restore)";
  return runScenario(id, title, (checks, diffs, notes) => {
    const pair = setupPair(ctx, id, "som", "archive");
    const names = archiveNames(pair.legacyDir);
    recordCheck(checks, "fake SoM archive game has *.arch05 archives", names.length >= 3, names.join(", "));
    const originalRaw = new Map<string, Uint8Array>();
    const originalInspect = new Map<string, Record<string, unknown>>();
    for (const name of names) {
      originalRaw.set(name, new Uint8Array(readFileSync(join(pair.legacyDir, name))));
      originalInspect.set(name, inspectArchive(join(pair.legacyDir, name)));
    }

    const legacy = legacyInstall("som", pair.legacyDir, "archive");
    logCommandResult(legacy);
    recordCheck(
      checks,
      "legacy archive install succeeds",
      legacy.code === 0 && legacy.stdout.includes("installed OK (archive mode)"),
      `exit=${legacy.code}`,
    );

    const app = newAppDir(ctx, `${id}-new`);
    const newer = newInstall(ctx, app, "som", pair.newDir, "archive");
    logCommandResult(newer);
    const result = parseInstallResult(newer);
    const checkReport = checkObject(result?.check);
    const installState = modInstallState(
      checkObject(result?.state),
      SOM_GAME_ID,
    );
    recordCheck(
      checks,
      "new CLI archive install succeeds with check.ok",
      newer.code === 0 && checkReport?.ok === true,
      `exit=${newer.code}, check.ok=${String(checkReport?.ok)}`,
    );
    recordCheck(
      checks,
      "new CLI archive install mode reported as archive",
      installState?.mode === "archive" && installState?.status === "installed",
      `status=${String(installState?.status)}, mode=${String(installState?.mode)}`,
    );

    const stockConfig = Buffer.from(SOM_STOCK_ARCHCFG, "utf8");
    const legacyConfig = readFileSync(join(pair.legacyDir, "x64/default.archcfg"));
    const newConfig = readFileSync(join(pair.newDir, "x64/default.archcfg"));
    recordCheck(
      checks,
      "archive mode leaves default.archcfg unchanged in both",
      legacyConfig.equals(stockConfig) && newConfig.equals(stockConfig),
      `legacy=${legacyConfig.length}B new=${newConfig.length}B`,
    );

    const payloadHashes = new Map<string, string>();
    for (const [name, meta] of Object.entries(ctx.catalogMods.som.payloads)) {
      payloadHashes.set(name, meta.sha256);
    }
    const targetNames = new Set([
      "globalresources_en.embb",
      "globalresources_en.bndlxml05",
      "font_latin.embb",
      "font_latin.bndlxml05",
    ]);
    for (const name of targetNames) {
      if (!payloadHashes.has(name)) {
        diffs.push(`catalog payload is missing archive target ${name}`);
      }
    }
    const payloadDir = legacyTool("som").payloadDir;

    let logicalDiffCount = 0;
    let archiveByteDiffCount = 0;
    const archiveByteDiffPaths = new Set<string>();
    for (const name of names) {
      const legacyPath = join(pair.legacyDir, name);
      const newPath = join(pair.newDir, name);
      const legacyBytes = new Uint8Array(readFileSync(legacyPath));
      const newBytes = new Uint8Array(readFileSync(newPath));
      const origBytes = originalRaw.get(name)!;
      const byteIdentical = Buffer.from(legacyBytes).equals(Buffer.from(newBytes));
      const legacyOrigInspect = originalInspect.get(name)!;
      const legacyInstalledInspect = inspectArchive(legacyPath);
      const newInstalledInspect = inspectArchive(newPath);

      const legacyEntries = archiveEntries(legacyInstalledInspect);
      const newEntries = archiveEntries(newInstalledInspect);
      const origEntries = archiveEntries(legacyOrigInspect);
      const logicalDiffs: string[] = [];

      if (legacyEntries.length !== newEntries.length) {
        logicalDiffs.push(`${name}: entry count legacy=${legacyEntries.length} new=${newEntries.length}`);
      }
      const count = Math.min(legacyEntries.length, newEntries.length);
      for (let index = 0; index < count; index += 1) {
        const le = legacyEntries[index]!;
        const ne = newEntries[index]!;
        const oe = origEntries[index];
        for (const field of ["index", "path", "flags", "size"]) {
          if (String(le[field]) !== String(ne[field])) {
            logicalDiffs.push(
              `${name} entry ${index} ${field}: legacy=${String(le[field])} new=${String(ne[field])}`,
            );
          }
        }
        if (String(le.data_sha256) !== String(ne.data_sha256)) {
          logicalDiffs.push(
            `${name} entry ${String(le.path)} data differs legacy=${String(le.data_sha256)} new=${String(ne.data_sha256)}`,
          );
        }
        const basename = String(le.path).split("\\").pop() ?? "";
        if (targetNames.has(basename)) {
          const expectedSha = payloadHashes.get(basename)!;
          if (String(le.data_sha256) !== expectedSha || String(ne.data_sha256) !== expectedSha) {
            logicalDiffs.push(
              `${name} target ${String(le.path)} not real payload: legacy=${String(le.data_sha256)} new=${String(ne.data_sha256)} expected=${expectedSha}`,
            );
          }
          if (existsSync(join(payloadDir, basename))) {
            const payloadSha = sha256File(join(payloadDir, basename));
            if (payloadSha !== expectedSha) {
              logicalDiffs.push(`${name} payload dir file ${basename} hash mismatch`);
            }
          }
        } else {
          if (oe) {
            if (String(le.raw_sha256) !== String(oe.raw_sha256)) {
              logicalDiffs.push(`${name} non-target ${String(le.path)} legacy raw stream changed`);
            }
            if (String(ne.raw_sha256) !== String(oe.raw_sha256)) {
              logicalDiffs.push(`${name} non-target ${String(ne.path)} new raw stream changed`);
            }
          } else {
            logicalDiffs.push(`${name} entry ${String(le.path)} missing in original inspection`);
          }
        }
        if (String(le.compressed_size) !== String(ne.compressed_size)) {
          notes.push(
            `DIFFERENCE: ${name} entry ${String(le.path)} compressed_size legacy=${String(le.compressed_size)} new=${String(ne.compressed_size)} (logical data equal)`,
          );
        }
      }

      if (!byteIdentical) {
        archiveByteDiffCount += 1;
        archiveByteDiffPaths.add(name);
        notes.push(
          `DIFFERENCE: ${name} archive bytes differ legacy=${legacyBytes.length}B (${sha256File(legacyPath).slice(0, 12)}) new=${newBytes.length}B (${sha256File(newPath).slice(0, 12)})`,
        );
      }
      if (byteIdentical && logicalDiffs.length === 0) {
        notes.push(`${name}: archive bytes identical legacy vs new`);
      }

      const isTargetArchive = targetNames.size > 0 && legacyEntries.some((entry) => {
        const basename = String(entry.path).split("\\").pop() ?? "";
        return targetNames.has(basename);
      });
      if (isTargetArchive) {
        if (Buffer.from(legacyBytes).equals(Buffer.from(origBytes))) {
          logicalDiffs.push(`${name}: target archive was not patched by legacy`);
        }
        if (Buffer.from(newBytes).equals(Buffer.from(origBytes))) {
          logicalDiffs.push(`${name}: target archive was not patched by new`);
        }
      } else {
        if (!Buffer.from(legacyBytes).equals(Buffer.from(origBytes))) {
          logicalDiffs.push(`${name}: non-target archive changed by legacy`);
        }
        if (!Buffer.from(newBytes).equals(Buffer.from(origBytes))) {
          logicalDiffs.push(`${name}: non-target archive changed by new`);
        }
      }

      logicalDiffCount += logicalDiffs.length;
      diffs.push(...logicalDiffs);
    }

    recordCheck(
      checks,
      "legacy vs new archive logical parity (entries, targets, non-target raw streams)",
      logicalDiffCount === 0,
      logicalDiffCount === 0
        ? "all entries logically equal; targets equal real payloads; non-target raw streams untouched"
        : `${logicalDiffCount} logical difference(s)`,
    );
    recordCheck(
      checks,
      "archive byte-identity comparison reported (logical parity checked separately)",
      true,
      archiveByteDiffCount === 0
        ? "all patched archives byte-identical legacy vs new"
        : `${archiveByteDiffCount} archive(s) differ in compressed bytes; flagged in notes (logical parity required separately)`,
    );

    const cross = compareTreesAcrossInstallers(pair.legacyDir, pair.newDir, {
      archiveByteDiffPaths,
    });
    diffs.push(...cross.diffs);
    notes.push(...cross.notes);

    verifyCheckParity(ctx, "som", app, pair, "archive", checks);

    const legacyRestoreRes = legacyRestore("som", pair.legacyDir);
    logCommandResult(legacyRestoreRes);
    recordCheck(
      checks,
      "legacy archive restore succeeds",
      legacyRestoreRes.code === 0 &&
        legacyRestoreRes.stdout.includes("RESULT: restored to original"),
      `exit=${legacyRestoreRes.code}`,
    );

    const newRestoreRes = newRestore(ctx, app, "som", pair.newDir);
    logCommandResult(newRestoreRes);
    const restoreJson = extractJsonObject(newRestoreRes.stdout) as Record<string, unknown> | null;
    recordCheck(
      checks,
      "new CLI archive restore reports restored",
      newRestoreRes.code === 0 &&
        restoreJson?.kind === "app" &&
        restoreJson?.outcome === "restored" &&
        restoreJson?.keptBackup === false,
      summarizeJson(restoreJson),
    );

    const legacyFinal = snapshotTree(pair.legacyDir);
    const newFinal = snapshotTree(pair.newDir);
    const legacyVsOriginal = compareSnapshots(legacyFinal, pair.original, "legacy-final", "original");
    const newVsOriginal = compareSnapshots(newFinal, pair.original, "new-final", "original");
    const legacyVsNewFinal = compareSnapshots(newFinal, legacyFinal, "new-final", "legacy-final");
    diffs.push(...withSnapshotDiffPrefix("legacy restore vs original", legacyVsOriginal));
    diffs.push(...withSnapshotDiffPrefix("new restore vs original", newVsOriginal));
    diffs.push(...withSnapshotDiffPrefix("new restore vs legacy restore", legacyVsNewFinal));
    recordCheck(
      checks,
      "both archive restores byte-identical to original tree",
      legacyVsOriginal.length === 0 &&
        newVsOriginal.length === 0 &&
        legacyVsNewFinal.length === 0 &&
        snapshotDigest(newFinal) === snapshotDigest(pair.original),
      `legacy digest=${snapshotDigest(legacyFinal).slice(0, 12)} new=${snapshotDigest(newFinal).slice(0, 12)} original=${snapshotDigest(pair.original).slice(0, 12)}`,
    );
  });
}

function scenarioReinstall(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "4-reinstall-idempotent";
  const title = "Reinstall / idempotency both games";
  return runScenario(id, title, (checks, diffs, notes) => {
    for (const kind of ["som", "sow"] as ParityKind[]) {
      const pair = setupPair(ctx, `${id}-${kind}`, kind, "overlay");
      const app = newAppDir(ctx, `${id}-${kind}-new`);

      const legacyFirst = legacyInstall(kind, pair.legacyDir, "overlay");
      logCommandResult(legacyFirst);
      recordCheck(checks, `${kind} legacy first install succeeds`, legacyFirst.code === 0, `exit=${legacyFirst.code}`);
      const newFirst = newInstall(ctx, app, kind, pair.newDir);
      logCommandResult(newFirst);
      recordCheck(
        checks,
        `${kind} new first install succeeds`,
        newFirst.code === 0 && checkObject(parseInstallResult(newFirst)?.check)?.ok === true,
        `exit=${newFirst.code}`,
      );
      const legacyAfterFirst = snapshotTree(pair.legacyDir);
      const newAfterFirst = snapshotTree(pair.newDir);

      const legacySecond = legacyInstall(kind, pair.legacyDir, "overlay");
      logCommandResult(legacySecond);
      recordCheck(
        checks,
        `${kind} legacy second install succeeds idempotently`,
        legacySecond.code === 0 && legacySecond.stdout.includes("already installed and up to date"),
        `exit=${legacySecond.code}`,
      );
      const newSecond = newInstall(ctx, app, kind, pair.newDir);
      logCommandResult(newSecond);
      const secondResult = parseInstallResult(newSecond);
      recordCheck(
        checks,
        `${kind} new second install succeeds with check.ok`,
        newSecond.code === 0 && checkObject(secondResult?.check)?.ok === true,
        `exit=${newSecond.code}`,
      );

      const legacyAfterSecond = snapshotTree(pair.legacyDir);
      const newAfterSecond = snapshotTree(pair.newDir);
      const legacyIdem = compareSnapshots(legacyAfterSecond, legacyAfterFirst, "legacy-2nd", "legacy-1st");
      const newIdem = compareSnapshots(newAfterSecond, newAfterFirst, "new-2nd", "new-1st");
      diffs.push(...withSnapshotDiffPrefix(`${kind} legacy reinstall tree`, legacyIdem));
      diffs.push(...withSnapshotDiffPrefix(`${kind} new reinstall tree`, newIdem));
      recordCheck(
        checks,
        `${kind} second install changes no tree bytes (legacy and new)`,
        legacyIdem.length === 0 && newIdem.length === 0,
        `legacy diffs=${legacyIdem.length}, new diffs=${newIdem.length}`,
      );

      const cross = compareTreesAcrossInstallers(pair.legacyDir, pair.newDir);
      diffs.push(...withSnapshotDiffPrefix(`${kind} cross-installer after reinstall`, cross.diffs));
      notes.push(...cross.notes);
      verifyCheckParity(ctx, kind, app, pair, "overlay", checks);
    }
  });
}

function scenarioRestoreUntouched(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "5-restore-untouched";
  const title = "Restore untouched byte-identical both games";
  return runScenario(id, title, (checks, diffs, notes) => {
    for (const kind of ["som", "sow"] as ParityKind[]) {
      const pair = setupPair(ctx, `${id}-${kind}`, kind, "overlay");
      const app = newAppDir(ctx, `${id}-${kind}-new`);
      const legacy = legacyInstall(kind, pair.legacyDir, "overlay");
      logCommandResult(legacy);
      recordCheck(checks, `${kind} legacy install before restore succeeds`, legacy.code === 0, `exit=${legacy.code}`);
      const newer = newInstall(ctx, app, kind, pair.newDir);
      logCommandResult(newer);
      recordCheck(checks, `${kind} new install before restore succeeds`, newer.code === 0, `exit=${newer.code}`);

      const legacyRestoreRes = legacyRestore(kind, pair.legacyDir);
      logCommandResult(legacyRestoreRes);
      recordCheck(
        checks,
        `${kind} legacy restore succeeds`,
        legacyRestoreRes.code === 0 &&
          legacyRestoreRes.stdout.includes("RESULT: restored to original"),
        `exit=${legacyRestoreRes.code}`,
      );
      const newRestoreRes = newRestore(ctx, app, kind, pair.newDir);
      logCommandResult(newRestoreRes);
      const restoreJson = extractJsonObject(newRestoreRes.stdout) as Record<string, unknown> | null;
      recordCheck(
        checks,
        `${kind} new restore reports app/restored/keptBackup=false`,
        newRestoreRes.code === 0 &&
          restoreJson?.kind === "app" &&
          restoreJson?.outcome === "restored" &&
          restoreJson?.keptBackup === false,
        summarizeJson(restoreJson),
      );

      const legacyFinal = snapshotTree(pair.legacyDir);
      const newFinal = snapshotTree(pair.newDir);
      const legacyVsOriginal = compareSnapshots(legacyFinal, pair.original, "legacy-final", "original");
      const newVsOriginal = compareSnapshots(newFinal, pair.original, "new-final", "original");
      const legacyVsNew = compareSnapshots(newFinal, legacyFinal, "new-final", "legacy-final");
      diffs.push(...withSnapshotDiffPrefix(`${kind} legacy restore vs original`, legacyVsOriginal));
      diffs.push(...withSnapshotDiffPrefix(`${kind} new restore vs original`, newVsOriginal));
      diffs.push(...withSnapshotDiffPrefix(`${kind} new final vs legacy final`, legacyVsNew));
      recordCheck(
        checks,
        `${kind} restore returns full tree byte-identical to original`,
        legacyVsOriginal.length === 0 &&
          newVsOriginal.length === 0 &&
          legacyVsNew.length === 0 &&
          snapshotDigest(newFinal) === snapshotDigest(pair.original),
        `legacy=${snapshotDigest(legacyFinal).slice(0, 12)} new=${snapshotDigest(newFinal).slice(0, 12)} original=${snapshotDigest(pair.original).slice(0, 12)}`,
      );
      notes.push(`${kind}: original tree digest=${snapshotDigest(pair.original)}`);
    }
  });
}

function appendOtherModLine(config: Buffer): Buffer {
  return Buffer.concat([config, Buffer.from("..\\other_mod\r\n", "utf8")]);
}

function scenarioRestorePartial(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "6-restore-partial-other-mod";
  const title = "Restore with another mod line added after install";
  return runScenario(id, title, (checks, diffs, notes) => {
    for (const kind of ["som", "sow"] as ParityKind[]) {
      const pair = setupPair(ctx, `${id}-${kind}`, kind, "overlay");
      const app = newAppDir(ctx, `${id}-${kind}-new`);
      const legacy = legacyInstall(kind, pair.legacyDir, "overlay");
      logCommandResult(legacy);
      recordCheck(checks, `${kind} legacy install succeeds`, legacy.code === 0, `exit=${legacy.code}`);
      const newer = newInstall(ctx, app, kind, pair.newDir);
      logCommandResult(newer);
      recordCheck(checks, `${kind} new install succeeds`, newer.code === 0, `exit=${newer.code}`);

      const originalConfig = readFileSync(join(pair.legacyDir, "x64/default.archcfg"));
      const modifiedLegacy = appendOtherModLine(readFileSync(join(pair.legacyDir, "x64/default.archcfg")));
      const modifiedNew = appendOtherModLine(readFileSync(join(pair.newDir, "x64/default.archcfg")));
      writeFileSync(join(pair.legacyDir, "x64/default.archcfg"), modifiedLegacy);
      writeFileSync(join(pair.newDir, "x64/default.archcfg"), modifiedNew);

      const legacyRestoreRes = legacyRestore(kind, pair.legacyDir);
      logCommandResult(legacyRestoreRes);
      recordCheck(
        checks,
        `${kind} legacy restore reports partial (exit 1, backup kept)`,
        legacyRestoreRes.code === 1 &&
          legacyRestoreRes.stdout.includes("RESULT: partial restore"),
        `exit=${legacyRestoreRes.code}`,
      );
      const newRestoreRes = newRestore(ctx, app, kind, pair.newDir);
      logCommandResult(newRestoreRes);
      const restoreJson = extractJsonObject(newRestoreRes.stdout) as Record<string, unknown> | null;
      recordCheck(
        checks,
        `${kind} new restore reports partial/keptBackup=true`,
        newRestoreRes.code === 0 &&
          restoreJson?.outcome === "partial" &&
          restoreJson?.keptBackup === true,
        summarizeJson(restoreJson),
      );
      notes.push(
        `${kind}: partial restore exit codes differ by contract: legacy=1, new CLI=0 (JSON outcome=partial)`,
      );

      // The added ..\other_mod line remains, our marker line is gone, backup retained.
      const expectedConfig = Buffer.concat([
        Buffer.from(
          kind === "som" ? SOM_STOCK_ARCHCFG : SOW_STOCK_ARCHCFG,
          "utf8",
        ),
        Buffer.from("..\\other_mod\r\n", "utf8"),
      ]);
      const legacyConfig = readFileSync(join(pair.legacyDir, "x64/default.archcfg"));
      const newConfig = readFileSync(join(pair.newDir, "x64/default.archcfg"));
      recordCheck(
        checks,
        `${kind} partial restore preserves other mod line and strips ours`,
        legacyConfig.equals(expectedConfig) && newConfig.equals(expectedConfig),
        `legacy=${legacyConfig.toString("utf8").includes("..\\other_mod")} new=${newConfig.toString("utf8").includes("..\\other_mod")}`,
      );
      recordCheck(
        checks,
        `${kind} partial restore keeps backup directory and removes overlay files`,
        existsSync(join(pair.legacyDir, "_greek_mod_backup")) &&
          existsSync(join(pair.newDir, "_ellinify_backup")) &&
          !existsSync(join(pair.newDir, "el_overlay")),
        `legacy backup=${existsSync(join(pair.legacyDir, "_greek_mod_backup"))}, new backup=${existsSync(join(pair.newDir, "_ellinify_backup"))}, new overlay=${existsSync(join(pair.newDir, "el_overlay"))}`,
      );

      const cross = compareTreesAcrossInstallers(pair.legacyDir, pair.newDir);
      diffs.push(...withSnapshotDiffPrefix(`${kind} partial cross-installer`, cross.diffs));
      notes.push(...cross.notes);
      void originalConfig;
    }
  });
}

function prepareTwoIdentical(
  ctx: HarnessContext,
  caseName: string,
  kind: ParityKind,
): { caseDir: string; legacyDir: string; newDir: string } {
  const caseDir = join(ctx.workDir, "cases", caseName);
  rmSync(caseDir, { recursive: true, force: true });
  mkdirSync(caseDir, { recursive: true });
  const legacyDir = join(caseDir, "legacy-tree");
  const newDir = join(caseDir, "new-tree");
  makeFreshGame(kind, legacyDir);
  cpSync(legacyDir, newDir, { recursive: true });
  return { caseDir, legacyDir, newDir };
}

function scenarioPreflight(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "7-preflight-failures";
  const title = "Preflight failures (LF-only, foreign overlay, legacy install present)";
  return runScenario(id, title, (checks, diffs, notes) => {
    function rejectionCase(
      kind: ParityKind,
      variant: "lf" | "foreign",
      expectLegacyReject: boolean,
    ): void {
      const label = `${kind}-${variant}`;
      const { legacyDir, newDir } = prepareTwoIdentical(ctx, `${id}-${label}`, kind);
      for (const tree of [legacyDir, newDir]) {
        if (variant === "lf") {
          const configPath = join(tree, "x64/default.archcfg");
          const text = readFileSync(configPath, "utf8").replace(/\r\n/g, "\n");
          writeFileSync(configPath, text, "utf8");
        } else {
          writeFile(join(tree, "el_overlay/evil.txt"), "foreign parity fixture\n");
        }
      }
      const legacyBefore = snapshotTree(legacyDir);
      const newBefore = snapshotTree(newDir);
      const legacy = legacyInstall(kind, legacyDir, "overlay");
      logCommandResult(legacy, !expectLegacyReject);
      const app = newAppDir(ctx, `${id}-${label}-new`);
      const newer = newInstall(ctx, app, kind, newDir);
      logCommandResult(newer, true);

      const expectedCode = variant === "lf" ? "CONFIG_INVALID_CRLF" : "OVERLAY_FOREIGN_FILES";
      const newRejected = newer.code === 3 && newer.stderr.includes(expectedCode);
      recordCheck(
        checks,
        `${label} new CLI rejects with ${expectedCode}`,
        newRejected,
        `exit=${newer.code}`,
      );
      const newUnchanged =
        compareSnapshots(snapshotTree(newDir), newBefore, "new-after", "new-before").length === 0;
      recordCheck(checks, `${label} new CLI rejection leaves game tree unchanged`, newUnchanged);

      if (expectLegacyReject) {
        const legacyRejected =
          legacy.code === 1 &&
          (legacy.stderr.includes("LF-only") ||
            legacy.stderr.includes("not created by this installer") ||
            legacy.stderr.includes("already contains"));
        recordCheck(
          checks,
          `${label} legacy rejects too`,
          legacyRejected,
          `exit=${legacy.code}, stderr=${legacy.stderr.trim().split("\n").slice(-1).join("")}`,
        );
        const legacyUnchanged =
          compareSnapshots(snapshotTree(legacyDir), legacyBefore, "legacy-after", "legacy-before").length === 0;
        recordCheck(checks, `${label} legacy rejection leaves game tree unchanged`, legacyUnchanged);
      } else if (legacy.code === 0) {
        notes.push(
          `LEGACY GAP (justified): legacy SoM overlay accepted ${variant} (exit 0) and mutated the tree; ` +
            `new CLI rejects per PLAN §4.7 (${expectedCode}). New behavior is stricter and preserves tree.`,
        );
        recordCheck(
          checks,
          `${label} legacy SoM gap documented (new CLI matches PLAN)`,
          true,
          `legacy exit=0 accepted, new exit=${newer.code} rejected`,
        );
      } else {
        recordCheck(
          checks,
          `${label} legacy unexpectedly rejects too`,
          legacy.code === 1,
          `legacy exit=${legacy.code}`,
        );
      }
    }

    rejectionCase("sow", "lf", true);
    rejectionCase("sow", "foreign", true);
    rejectionCase("som", "lf", false);
    rejectionCase("som", "foreign", false);

    for (const kind of ["som", "sow"] as ParityKind[]) {
      const caseDir = join(ctx.workDir, "cases", `${id}-${kind}-legacy-installed`);
      rmSync(caseDir, { recursive: true, force: true });
      mkdirSync(caseDir, { recursive: true });
      const tree = join(caseDir, "installed-tree");
      makeFreshGame(kind, tree);
      const legacy = legacyInstall(kind, tree, "overlay");
      logCommandResult(legacy);
      recordCheck(checks, `${kind} legacy install creates legacy-installed tree`, legacy.code === 0, `exit=${legacy.code}`);
      const installedSnapshot = snapshotTree(tree);

      const app = newAppDir(ctx, `${id}-${kind}-status`);
      writeFile(
        join(app.configDir, "settings.json"),
        `${JSON.stringify(
          {
            schema_version: 1,
            manual_game_dirs: { [gameIdFor(kind)]: tree },
          },
          null,
          2,
        )}\n`,
      );
      const status = runNewCli(ctx, app, ["status", "--json"]);
      logCommandResult(status);
      const state = parseNewState(status) as Record<string, unknown> | null;
      const installState = modInstallState(state, gameIdFor(kind));
      recordCheck(
        checks,
        `${kind} new CLI status reports legacy_installed`,
        status.code === 0 && installState?.status === "legacy_installed",
        `exit=${status.code}, status=${String(installState?.status)}`,
      );

      const fresh = newInstall(ctx, app, kind, tree);
      logCommandResult(fresh, true);
      recordCheck(
        checks,
        `${kind} new CLI fresh install refuses legacy install present`,
        fresh.code === 3 && fresh.stderr.includes("LEGACY_INSTALL_PRESENT"),
        `exit=${fresh.code}`,
      );
      const unchanged =
        compareSnapshots(snapshotTree(tree), installedSnapshot, "after-refusal", "legacy-installed").length === 0;
      recordCheck(checks, `${kind} fresh-install refusal leaves legacy tree unchanged`, unchanged);
    }
  });
}

function scenarioLegacyRestore(ctx: HarnessContext): Promise<ScenarioResult> {
  const id = "8-legacy-overlay-restore";
  const title = "Legacy overlay restore parity (SoM + SoW)";
  return runScenario(id, title, (checks, diffs, notes) => {
    for (const kind of ["som", "sow"] as ParityKind[]) {
      const caseDir = join(ctx.workDir, "cases", `${id}-${kind}`);
      rmSync(caseDir, { recursive: true, force: true });
      mkdirSync(caseDir, { recursive: true });
      const sourceDir = join(caseDir, "source-legacy-install");
      makeFreshGame(kind, sourceDir);
      const original = snapshotTree(sourceDir);
      const install = legacyInstall(kind, sourceDir, "overlay");
      logCommandResult(install);
      recordCheck(checks, `${kind} source legacy install succeeds`, install.code === 0, `exit=${install.code}`);

      const legacyTree = join(caseDir, "legacy-restore-tree");
      const newTree = join(caseDir, "new-restore-tree");
      cpSync(sourceDir, legacyTree, { recursive: true });
      cpSync(sourceDir, newTree, { recursive: true });
      const app = newAppDir(ctx, `${id}-${kind}-new`);

      const legacyRestoreRes = legacyRestore(kind, legacyTree);
      logCommandResult(legacyRestoreRes);
      recordCheck(
        checks,
        `${kind} legacy --restore succeeds`,
        legacyRestoreRes.code === 0 &&
          legacyRestoreRes.stdout.includes("RESULT: restored to original"),
        `exit=${legacyRestoreRes.code}`,
      );
      const newRestoreRes = newRestore(ctx, app, kind, newTree);
      logCommandResult(newRestoreRes);
      const restoreJson = extractJsonObject(newRestoreRes.stdout) as Record<string, unknown> | null;
      recordCheck(
        checks,
        `${kind} new CLI legacy restore reports kind=legacy/restored`,
        newRestoreRes.code === 0 &&
          restoreJson?.kind === "legacy" &&
          restoreJson?.outcome === "restored" &&
          restoreJson?.keptBackup === false,
        summarizeJson(restoreJson),
      );

      const legacyFinal = snapshotTree(legacyTree);
      const newFinal = snapshotTree(newTree);
      const legacyVsOriginal = compareSnapshots(legacyFinal, original, "legacy-restored", "original");
      const newVsOriginal = compareSnapshots(newFinal, original, "new-restored", "original");
      const legacyVsNew = compareSnapshots(newFinal, legacyFinal, "new-restored", "legacy-restored");
      diffs.push(...withSnapshotDiffPrefix(`${kind} legacy restore vs original`, legacyVsOriginal));
      diffs.push(...withSnapshotDiffPrefix(`${kind} new restore vs original`, newVsOriginal));
      diffs.push(...withSnapshotDiffPrefix(`${kind} new restore vs legacy restore`, legacyVsNew));
      recordCheck(
        checks,
        `${kind} legacy overlay restore final trees byte-identical to original and each other`,
        legacyVsOriginal.length === 0 &&
          newVsOriginal.length === 0 &&
          legacyVsNew.length === 0 &&
          snapshotDigest(newFinal) === snapshotDigest(original),
        `legacy=${snapshotDigest(legacyFinal).slice(0, 12)} new=${snapshotDigest(newFinal).slice(0, 12)} original=${snapshotDigest(original).slice(0, 12)}`,
      );
      notes.push(`${kind}: original digest=${snapshotDigest(original)}`);
    }
  });
}

function parseWorkDirArg(argv: string[]): { workDir: string; noBuild: boolean } {
  let workDir = join(REPO_ROOT, "target/parity/work");
  let noBuild = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    if (arg === "--no-build") {
      noBuild = true;
      continue;
    }
    if (arg === "--work") {
      const value = argv[index + 1];
      if (!value) throw new Error("missing value for --work");
      workDir = resolve(value);
      index += 1;
      continue;
    }
    if (arg?.startsWith("--work=")) {
      workDir = resolve(arg.slice("--work=".length));
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return { workDir, noBuild };
}

function ensureLegacyInputs(): void {
  for (const kind of ["som", "sow"] as ParityKind[]) {
    const tool = legacyTool(kind);
    if (!existsSync(tool.script)) {
      throw new Error(`legacy installer script missing: ${tool.script}`);
    }
    if (!existsSync(tool.payloadDir)) {
      throw new Error(`legacy payload dir missing: ${tool.payloadDir}`);
    }
  }
  if (!existsSync(LTAR_FIXTURE_SCRIPT)) throw new Error(`missing helper: ${LTAR_FIXTURE_SCRIPT}`);
}

function buildCli(workDir: string, noBuild: boolean): string {
  const binary = join(REPO_ROOT, "target/debug/ellinify-cli");
  if (!noBuild || !existsSync(binary)) {
    log("$ cargo build -p ellinify-cli --locked");
    const cargoPath = `${process.env.HOME ?? ""}/.cargo/bin:${process.env.PATH ?? ""}`;
    const build = runCmd("cargo", ["build", "-p", "ellinify-cli", "--locked"], {
      env: { PATH: cargoPath },
    });
    if (build.stderr.trim()) {
      for (const line of build.stderr.trimEnd().split("\n").slice(-20)) log(`  ${line}`);
    }
    if (build.code !== 0) {
      throw new Error(`cargo build failed (exit ${build.code})`);
    }
  }
  if (!existsSync(binary)) throw new Error(`CLI binary not found at ${binary}`);
  log(`CLI binary: ${binary} (${sha256File(binary).slice(0, 12)})`);
  void workDir;
  return binary;
}

function loadCatalogMods(catalogFile: string): Record<ParityKind, CatalogModInfo> {
  const raw = JSON.parse(readFileSync(catalogFile, "utf8")) as Record<string, unknown>;
  const games = Array.isArray(raw.games) ? (raw.games as Array<Record<string, unknown>>) : [];
  const result = {} as Record<ParityKind, CatalogModInfo>;
  for (const [kind, gameId] of [
    ["som", SOM_GAME_ID],
    ["sow", SOW_GAME_ID],
  ] as Array<[ParityKind, string]>) {
    const game = games.find((candidate) => candidate.id === gameId);
    const mods = Array.isArray(game?.mods) ? (game?.mods as Array<Record<string, unknown>>) : [];
    const mod = mods[0];
    const recipe = checkObject(mod?.recipe);
    const recipeFiles = Array.isArray(recipe?.files)
      ? (recipe?.files as Array<Record<string, unknown>>)
      : [];
    const payload = checkObject(mod?.payload);
    const payloadFiles = Array.isArray(payload?.files)
      ? (payload?.files as Array<Record<string, unknown>>)
      : [];
    const payloadByName = new Map<string, Record<string, unknown>>();
    for (const file of payloadFiles) {
      if (typeof file.name === "string") payloadByName.set(file.name, file);
    }
    const payloads: Record<string, { sha256: string; size: number }> = {};
    for (const [name, meta] of payloadByName) {
      payloads[name] = { sha256: String(meta.sha256), size: Number(meta.size) };
    }
    result[kind] = {
      dests: recipeFiles.map((file) => {
        const payloadName = String(file.payload_file);
        const meta = payloadByName.get(payloadName);
        if (!meta) throw new Error(`payload metadata missing for ${payloadName}`);
        return {
          dest: String(file.dest),
          payloadName,
          sha256: String(meta.sha256),
          size: Number(meta.size),
        };
      }),
      payloads,
    };
  }
  return result;
}

async function main(): Promise<void> {
  const { workDir, noBuild } = parseWorkDirArg(process.argv.slice(2));
  if (workDir.length < 5) throw new Error(`refusing unsafe work dir: ${workDir}`);
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  log(`A14 legacy parity harness`);
  log(`repo: ${REPO_ROOT}`);
  log(`legacy: ${LEGACY_ROOT}`);
  log(`work: ${workDir}`);
  log(`started: ${new Date().toISOString()}`);

  ensureLegacyInputs();
  const cliBin = buildCli(workDir, noBuild);

  const catalog = buildParityCatalog(workDir);
  log(`catalog: ${catalog.catalogFile} (file:// payload URLs)`);
  if (catalog.validationErrors.length > 0) {
    throw new Error(
      `fixture catalog failed schema validation: ${catalog.validationErrors.join("; ")}`,
    );
  }
  log("fixture catalog schema validation: OK");

  const ctx: HarnessContext = {
    workDir,
    catalogFile: catalog.catalogFile,
    cliBin,
    catalogMods: loadCatalogMods(catalog.catalogFile),
    appCounter: 0,
  };

  const results: ScenarioResult[] = [];
  results.push(await scenarioOverlayInstall(ctx, "som", 1));
  results.push(await scenarioOverlayInstall(ctx, "sow", 2));
  results.push(await scenarioArchiveMode(ctx));
  results.push(await scenarioReinstall(ctx));
  results.push(await scenarioRestoreUntouched(ctx));
  results.push(await scenarioRestorePartial(ctx));
  results.push(await scenarioPreflight(ctx));
  results.push(await scenarioLegacyRestore(ctx));

  log("");
  log("=== SUMMARY ===");
  for (const result of results) {
    log(
      `${result.ok ? "PASS" : "FAIL"}  ${result.id} — ${result.title} ` +
        `(${result.checks.filter((c) => c.ok).length}/${result.checks.length} checks, ${result.diffs.length} diffs)`,
    );
  }
  const failed = results.filter((result) => !result.ok);
  log(`overall: ${failed.length === 0 ? "PASS" : `FAIL (${failed.length} scenario(s))`}`);
  log(`finished: ${new Date().toISOString()}`);

  writeFileSync(PARITY_LOG, `${logLines.join("\n")}\n`, "utf8");
  writeFileSync(
    PARITY_RESULTS,
    `${JSON.stringify(
      {
        finishedAt: new Date().toISOString(),
        legacyRoot: LEGACY_ROOT,
        workDir,
        catalogFile: catalog.catalogFile,
        results,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  log(`FATAL: ${message}`);
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    writeFileSync(PARITY_LOG, `${logLines.join("\n")}\n`, "utf8");
  } catch {
    // ignore log write failure
  }
  console.error(`parity harness failed: ${message}`);
  process.exit(1);
});
