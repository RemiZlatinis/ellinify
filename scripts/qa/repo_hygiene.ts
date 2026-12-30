#!/usr/bin/env bun
// Repository hygiene gate: likely secrets, large/generated artifacts, line endings,
// missing final newlines and stray temp files in tracked files.
// Run: bun run scripts/qa/repo_hygiene.ts
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export type HygieneRule =
  | "secret"
  | "large-file"
  | "generated-artifact"
  | "line-ending"
  | "missing-final-newline"
  | "stray-temp";

export interface HygieneIssue {
  rule: HygieneRule;
  path: string;
  message: string;
  line?: number;
}

export interface ScanOptions {
  root: string;
  files: readonly string[];
  maxFileBytes?: number;
}

export interface HygieneReport {
  issues: HygieneIssue[];
  scannedFiles: number;
  maxFileBytes: number;
}

export const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;

export const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".icns",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".zip",
  ".pdf",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".appimage",
  ".deb",
  ".rpm",
]);

const SECRET_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "private key block", pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/ },
  { label: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { label: "AWS access key id", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "API secret key", pattern: /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { label: "Slack token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];

const GENERATED_PATH_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "build output directory", pattern: /^(?:dist|target|release|coverage|node_modules)\// },
  { label: "Tauri build output", pattern: /^src-tauri\/target\// },
  { label: "generated schemas", pattern: /^src-tauri\/gen\// },
  { label: "website build output", pattern: /^website\/(?:dist|\.astro)\// },
  { label: "generated website copy", pattern: /^website\/public\/(?:catalog|downloads)\// },
  { label: "generated website data", pattern: /^website\/src\/generated\// },
  { label: "Python cache", pattern: /(?:^|\/)__pycache__\// },
  { label: "binary build artifact", pattern: /\.(?:zip|AppImage|deb|rpm|exe|dll|tsbuildinfo|pyc)$/ },
];

const STRAY_TEMP_SUFFIX = /(?:~|\.tmp|\.temp|\.bak|\.orig|\.rej|\.swp|\.swo|\.swn|\.pyc|\.pyo|\.part|crdownload)$/i;
const STRAY_TEMP_BASENAMES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareIssues(a: HygieneIssue, b: HygieneIssue): number {
  return (
    compareText(a.path, b.path) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    compareText(a.rule, b.rule) ||
    compareText(a.message, b.message)
  );
}

function isBinary(relPath: string, content: Uint8Array): boolean {
  const lower = relPath.toLowerCase();
  for (const ext of BINARY_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  const probe = content.subarray(0, 8000);
  return probe.includes(0);
}

function countLineEndings(content: Uint8Array): {
  crlf: number;
  crlfLine: number;
  bareCr: number;
  bareCrLine: number;
} {
  let line = 1;
  let crlf = 0;
  let crlfLine = 0;
  let bareCr = 0;
  let bareCrLine = 0;
  for (let index = 0; index < content.length; index += 1) {
    const byte = content[index];
    if (byte === 0x0d) {
      if (content[index + 1] === 0x0a) {
        crlf += 1;
        if (crlfLine === 0) crlfLine = line;
        index += 1;
        line += 1;
      } else {
        bareCr += 1;
        if (bareCrLine === 0) bareCrLine = line;
      }
    } else if (byte === 0x0a) {
      line += 1;
    }
  }
  return { crlf, crlfLine, bareCr, bareCrLine };
}

function strayTempIssue(relPath: string): HygieneIssue | undefined {
  const basename = relPath.slice(relPath.lastIndexOf("/") + 1).toLowerCase();
  if (STRAY_TEMP_BASENAMES.has(basename) || STRAY_TEMP_SUFFIX.test(basename)) {
    return { rule: "stray-temp", path: relPath, message: `stray temp/backup file (${basename})` };
  }
  return undefined;
}

function generatedArtifactIssue(relPath: string): HygieneIssue | undefined {
  const rule = GENERATED_PATH_RULES.find((candidate) => candidate.pattern.test(relPath));
  if (!rule) return undefined;
  return {
    rule: "generated-artifact",
    path: relPath,
    message: `tracked generated artifact (${rule.label})`,
  };
}

export function scanRepository(options: ScanOptions): HygieneReport {
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const files = [...options.files].sort(compareText);
  const issues: HygieneIssue[] = [];

  for (const relPath of files) {
    const fullPath = join(options.root, relPath);
    const stats = statSync(fullPath);
    if (stats.size > maxFileBytes) {
      issues.push({
        rule: "large-file",
        path: relPath,
        message: `file is ${stats.size} bytes (limit ${maxFileBytes} bytes)`,
      });
    }

    const stray = strayTempIssue(relPath);
    if (stray) issues.push(stray);
    const generated = generatedArtifactIssue(relPath);
    if (generated) issues.push(generated);

    const content = readFileSync(fullPath);
    if (isBinary(relPath, content)) continue;

    const lineEndings = countLineEndings(content);
    if (lineEndings.crlf > 0) {
      issues.push({
        rule: "line-ending",
        path: relPath,
        line: lineEndings.crlfLine,
        message: `CRLF line endings (${lineEndings.crlf}) — expected LF`,
      });
    }
    if (lineEndings.bareCr > 0) {
      issues.push({
        rule: "line-ending",
        path: relPath,
        line: lineEndings.bareCrLine,
        message: `bare CR line endings (${lineEndings.bareCr}) — expected LF`,
      });
    }
    if (content.length > 0 && content[content.length - 1] !== 0x0a) {
      issues.push({ rule: "missing-final-newline", path: relPath, message: "missing final newline" });
    }

    const lines = content.toString("utf8").split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const lineText = lines[index] ?? "";
      for (const secret of SECRET_PATTERNS) {
        if (secret.pattern.test(lineText)) {
          issues.push({
            rule: "secret",
            path: relPath,
            line: index + 1,
            message: `possible ${secret.label}`,
          });
        }
      }
    }
  }

  issues.sort(compareIssues);
  return { issues, scannedFiles: files.length, maxFileBytes };
}

export function listTrackedFiles(root: string): string[] {
  const result = Bun.spawnSync(["git", "-C", root, "ls-files", "-z"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    const stderr = new TextDecoder().decode(result.stderr).trim();
    throw new Error(`git ls-files failed in ${root}: ${stderr}`);
  }
  const stdout = new TextDecoder().decode(result.stdout);
  return stdout
    .split("\0")
    .filter((entry) => entry.length > 0)
    .sort(compareText);
}

interface CliOptions {
  root: string;
  maxFileBytes: number;
}

function parseCliArgs(argv: readonly string[]): CliOptions | "help" {
  let root = resolve(import.meta.dir, "../..");
  let maxFileBytes = DEFAULT_MAX_FILE_BYTES;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return "help";
    if (arg === "--root") {
      const value = argv[index + 1];
      if (!value) throw new Error("--root needs a directory");
      root = resolve(value);
      index += 1;
    } else if (arg === "--max-bytes") {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value <= 0) throw new Error("--max-bytes needs a positive integer");
      maxFileBytes = value;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { root, maxFileBytes };
}

if (import.meta.main) {
  let options: CliOptions | "help";
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(String(error instanceof Error ? error.message : error));
    process.exit(2);
  }
  if (options === "help") {
    console.log("Usage: bun run scripts/qa/repo_hygiene.ts [--root <dir>] [--max-bytes <n>]");
    process.exit(0);
  }
  const files = listTrackedFiles(options.root);
  const report = scanRepository({
    root: options.root,
    files,
    maxFileBytes: options.maxFileBytes,
  });
  for (const issue of report.issues) {
    const location = issue.line === undefined ? issue.path : `${issue.path}:${issue.line}`;
    console.log(`FAIL ${issue.rule} ${location} — ${issue.message}`);
  }
  if (report.issues.length === 0) {
    console.log(`REPO_HYGIENE: PASS (${report.scannedFiles} tracked file(s))`);
    process.exit(0);
  }
  console.log(
    `REPO_HYGIENE: FAIL (${report.issues.length} issue(s) in ${report.scannedFiles} tracked file(s))`,
  );
  process.exit(1);
}
