import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  DEFAULT_MAX_FILE_BYTES,
  listTrackedFiles,
  scanRepository,
  type HygieneIssue,
  type HygieneReport,
} from "./repo_hygiene.ts";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const SCRIPT_PATH = resolve(import.meta.dir, "repo_hygiene.ts");
const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function createFixture(files: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), "ellinify-repo-hygiene-"));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(dir, relPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

function scanFixture(
  files: Record<string, string | Uint8Array>,
  maxFileBytes?: number,
): { report: HygieneReport; paths: string[] } {
  const root = createFixture(files);
  const paths = Object.keys(files).sort();
  const report = scanRepository({ root, files: paths, maxFileBytes });
  return { report, paths };
}

function byRule(issues: readonly HygieneIssue[], rule: HygieneIssue["rule"]): HygieneIssue[] {
  return issues.filter((issue) => issue.rule === rule);
}

function initGitFixture(dir: string, files?: string[]): void {
  const init = Bun.spawnSync(["git", "init", "-q"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  expect(init.exitCode).toBe(0);
  const addArgs = files ? ["git", "-C", dir, "add", "--", ...files] : ["git", "-C", dir, "add", "-A"];
  const add = Bun.spawnSync(addArgs, { stdout: "pipe", stderr: "pipe" });
  expect(add.exitCode).toBe(0);
}

describe("repo hygiene scanning", () => {
  test("clean fixture passes", () => {
    const { report } = scanFixture({
      "README.md": "# Hi\n",
      "src/app.ts": "export const answer = 42;\n",
      "assets/icon.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x00]),
    });
    expect(report.issues).toEqual([]);
    expect(report.scannedFiles).toBe(3);
  });

  test("flags likely secrets without exposing their values", () => {
    const githubToken = ["ghp", "a".repeat(36)].join("_");
    const awsKey = ["AKIA", "ABCDEFGHIJKLMNOP"].join("");
    const apiKey = ["sk", "proj", "b".repeat(24)].join("-");
    const privateKeyHeader = ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" ");
    const { report } = scanFixture({
      "config.ts": `export const token = "${githubToken}";\nexport const aws = "${awsKey}";\n`,
      "src/client.ts": `const key = "${apiKey}";\n`,
      "certs/dev.pem": `${privateKeyHeader}\nnot-a-real-key\n`,
      "docs/notes.md": "secrets are never committed; sk- is not a key.\n",
    });
    const secrets = byRule(report.issues, "secret");
    expect(secrets.map((issue) => issue.path)).toEqual([
      "certs/dev.pem",
      "config.ts",
      "config.ts",
      "src/client.ts",
    ]);
    expect(secrets.find((issue) => issue.path === "config.ts" && issue.message === "possible GitHub token")?.line).toBe(1);
    expect(secrets.find((issue) => issue.message === "possible AWS access key id")?.line).toBe(2);
    expect(secrets.find((issue) => issue.message === "possible private key block")?.line).toBe(1);
    const messages = report.issues.map((issue) => issue.message).join("\n");
    for (const secret of [githubToken, awsKey, apiKey]) {
      expect(messages).not.toContain(secret);
    }
    expect(byRule(report.issues, "secret").some((issue) => issue.path === "docs/notes.md")).toBe(false);
  });

  test("skips text rules for binary files", () => {
    const secretText = new TextEncoder().encode(
      `token=${["ghp", "c".repeat(36)].join("_")}\r\nno-final-newline`,
    );
    const nullPrefixed = new Uint8Array([0x00, ...secretText]);
    const { report } = scanFixture({
      "assets/blob.bin": nullPrefixed,
      "assets/icon.png": new TextEncoder().encode("not really png\r\nno newline"),
    });
    expect(report.issues).toEqual([]);
  });

  test("flags large files above the limit and allows the exact limit", () => {
    const { report } = scanFixture(
      {
        "data/big.txt": "12345678\n",
        "data/ok.txt": "1234567\n",
      },
      8,
    );
    const large = byRule(report.issues, "large-file");
    expect(large).toHaveLength(1);
    expect(large[0]?.path).toBe("data/big.txt");
    expect(large[0]?.message).toContain("9 bytes");
    expect(large[0]?.message).toContain("limit 8 bytes");
    expect(DEFAULT_MAX_FILE_BYTES).toBe(2 * 1024 * 1024);
  });

  test("flags generated artifacts and payload/binary build outputs", () => {
    const generatedPaths = [
      "dist/app.js",
      "target/debug/ellinify",
      "src-tauri/target/debug/ellinify",
      "src-tauri/gen/schemas/acl.json",
      "website/dist/index.html",
      "website/.astro/types.d.ts",
      "website/public/catalog/v1/catalog.json",
      "website/public/downloads/game.zip",
      "website/src/generated/catalog.json",
      "catalog/payloads/shadow-of-mordor-greek.zip",
      "packaging/out/ellinify.AppImage",
      "__pycache__/tool.pyc",
    ];
    const files: Record<string, string> = {};
    for (const relPath of generatedPaths) files[relPath] = "{}\n";
    files["evidence/final/check.log"] = "PASS\n";
    files["docs/screenshots/home.png"] = "\n";
    const { report } = scanFixture(files);
    const generated = byRule(report.issues, "generated-artifact");
    expect(generated.map((issue) => issue.path).sort()).toEqual([...generatedPaths].sort());
    expect(generated.every((issue) => issue.message.startsWith("tracked generated artifact"))).toBe(true);
    expect(report.issues.some((issue) => issue.path === "evidence/final/check.log")).toBe(false);
    // __pycache__/tool.pyc is both a generated path and a temp/cache suffix; path rule keeps both findings.
    expect(byRule(report.issues, "stray-temp").map((issue) => issue.path)).toEqual(["__pycache__/tool.pyc"]);
  });

  test("flags CRLF and bare CR line endings with the first offending line", () => {
    const { report } = scanFixture({
      "src/crlf.ts": "ok\nbad\r\n",
      "src/cr.ts": "ok\na\rb",
      "src/lf.ts": "ok\n",
    });
    const lineEndings = byRule(report.issues, "line-ending");
    expect(lineEndings).toHaveLength(2);
    expect(lineEndings.find((issue) => issue.path === "src/crlf.ts")).toMatchObject({
      line: 2,
      message: "CRLF line endings (1) — expected LF",
    });
    expect(lineEndings.find((issue) => issue.path === "src/cr.ts")).toMatchObject({
      line: 2,
      message: "bare CR line endings (1) — expected LF",
    });
    expect(byRule(report.issues, "missing-final-newline").map((issue) => issue.path)).toEqual(["src/cr.ts"]);
    expect(report.issues.some((issue) => issue.path === "src/lf.ts")).toBe(false);
  });

  test("flags missing final newline on non-empty text files only", () => {
    const { report } = scanFixture({
      "empty.txt": "",
      "ok.txt": "hello\n",
      "missing.md": "# hello",
      "binary.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    const missing = byRule(report.issues, "missing-final-newline");
    expect(missing).toHaveLength(1);
    expect(missing[0]?.path).toBe("missing.md");
  });

  test("flags stray temp/backup files but not committed evidence logs", () => {
    const strayPaths = [
      ".DS_Store",
      "Thumbs.db",
      "notes.tmp",
      "notes.bak",
      "draft.html~",
      "src/edit.swp",
      "config.orig",
      "old.pyc",
      "download.part",
    ];
    const files: Record<string, string> = {};
    for (const relPath of strayPaths) files[relPath] = "x\n";
    files["evidence/rc/03-cargo-test.log"] = "PASS\n";
    files["evidence/theme06-release-check.log"] = "PASS\n";
    const { report } = scanFixture(files);
    expect(byRule(report.issues, "stray-temp").map((issue) => issue.path).sort()).toEqual([...strayPaths].sort());
    expect(report.issues.some((issue) => issue.path.startsWith("evidence/"))).toBe(false);
  });

  test("returns issues in deterministic sorted order", () => {
    const files = {
      "b/file.ts": "bad\r\n",
      "a/file.ts": "no newline",
      "a/bad.tmp": "x\n",
      "a/secret.ts": `const t = "${["ghp", "d".repeat(36)].join("_")}";\n`,
    };
    const first = scanFixture(files).report;
    const second = scanFixture(files).report;
    expect(second.issues).toEqual(first.issues);
    const keys = first.issues.map((issue) => `${issue.path}:${issue.line ?? 0}:${issue.rule}`);
    expect(keys).toEqual([...keys].sort());
  });

  test("listTrackedFiles returns sorted tracked files and ignores untracked files", () => {
    const dir = createFixture({
      "b.ts": "export const b = 2;\n",
      "a/a.ts": "export const a = 1;\n",
      "untracked.ts": "not tracked\n",
    });
    initGitFixture(dir, ["a/a.ts", "b.ts"]);
    expect(listTrackedFiles(dir)).toEqual(["a/a.ts", "b.ts"]);
  });

  test("CLI exits 0 on clean repo and 1 with findings on dirty repo", () => {
    const cleanDir = createFixture({ "ok.txt": "hello\n" });
    initGitFixture(cleanDir);
    const clean = Bun.spawnSync([process.execPath, SCRIPT_PATH, "--root", cleanDir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(clean.exitCode).toBe(0);
    expect(new TextDecoder().decode(clean.stdout)).toContain("REPO_HYGIENE: PASS (1 tracked file(s))");

    const dirtyDir = createFixture({ "ok.txt": "hello\n", "leftover.tmp": "x\n" });
    initGitFixture(dirtyDir);
    const dirty = Bun.spawnSync([process.execPath, SCRIPT_PATH, "--root", dirtyDir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(dirty.exitCode).toBe(1);
    const output = new TextDecoder().decode(dirty.stdout);
    expect(output).toContain("FAIL stray-temp leftover.tmp — stray temp/backup file");
    expect(output).toContain("REPO_HYGIENE: FAIL (1 issue(s) in 2 tracked file(s))");
  });

  test("repository tracked files pass all hygiene checks", () => {
    const files = listTrackedFiles(REPO_ROOT);
    expect(files.length).toBeGreaterThan(100);
    const report = scanRepository({ root: REPO_ROOT, files });
    expect(report.issues).toEqual([]);
  });
});
