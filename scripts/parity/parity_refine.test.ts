import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildParityCatalog,
  compareTreesAcrossInstallers,
  extractJsonObject,
  findMissingLegacyInputs,
  formatCommandLine,
  legacyToolPaths,
  parseParityArgs,
  REPO_ROOT,
  resolveModRoot,
  runCmd,
  snapshotDigest,
  snapshotTree,
  validateWorkDir,
  type WorkDirOptions,
} from "./lib.ts";

const FAKE: WorkDirOptions = {
  repoRoot: "/repo",
  homeDir: "/home/u",
  tmpDir: "/tmp",
  forbiddenRoots: ["/legacy/som", "/legacy/sow"],
};

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "ellinify-parity-refine-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

describe("validateWorkDir (path safety)", () => {
  test("allows temp subdirs and <repo>/target subdirs", () => {
    expect(validateWorkDir("/tmp/ellinify-parity-work", FAKE)).toBe("/tmp/ellinify-parity-work");
    expect(validateWorkDir("/repo/target/parity/work", FAKE)).toBe("/repo/target/parity/work");
  });

  test("rejects root, repo, repo sources, home, system and legacy dirs", () => {
    for (const bad of [
      "/",
      "/repo",
      "/repo/src",
      "/home/u",
      "/home",
      "/usr/local/parity",
      "/etc/parity",
      "/legacy/som",
      "/legacy/som/work",
      "/tmp",
      "",
      "   ",
    ]) {
      expect(() => validateWorkDir(bad, FAKE)).toThrow(/refusing unsafe parity work dir/);
    }
  });

  test("rejects the real repo root and filesystem root by default", () => {
    expect(() => validateWorkDir(REPO_ROOT)).toThrow(/refusing unsafe/);
    expect(() => validateWorkDir("/")).toThrow(/refusing unsafe/);
    expect(validateWorkDir(join(REPO_ROOT, "target/parity/work"))).toContain("target/parity/work");
  });
});

describe("parseParityArgs", () => {
  test("defaults, --work forms, --no-build and --keep-work", () => {
    const opts = { ...FAKE, defaultWorkDir: "/tmp/parity-default" };
    expect(parseParityArgs([], opts)).toEqual({
      workDir: "/tmp/parity-default",
      noBuild: false,
      keepWork: false,
      help: false,
    });
    expect(parseParityArgs(["--no-build", "--keep-work", "--work", "/tmp/w1"], opts).workDir).toBe(
      "/tmp/w1",
    );
    const eq = parseParityArgs(["--work=/tmp/w2", "--no-build"], opts);
    expect(eq.workDir).toBe("/tmp/w2");
    expect(eq.noBuild).toBe(true);
    expect(parseParityArgs(["--"], opts).help).toBe(false);
    expect(parseParityArgs(["--help"], opts).help).toBe(true);
    expect(parseParityArgs(["-h"], opts).help).toBe(true);
  });

  test("rejects unknown, missing, empty and duplicate --work values", () => {
    const opts = { ...FAKE, defaultWorkDir: "/tmp/parity-default" };
    expect(() => parseParityArgs(["--bogus"], opts)).toThrow(/unknown argument/);
    expect(() => parseParityArgs(["--work"], opts)).toThrow(/missing value for --work/);
    expect(() => parseParityArgs(["--work="], opts)).toThrow(/missing value/);
    expect(() => parseParityArgs(["--work", "--no-build"], opts)).toThrow(/missing value/);
    expect(() => parseParityArgs(["--work", "/tmp/a", "--work=/tmp/b"], opts)).toThrow(
      /duplicate --work/,
    );
    expect(() => parseParityArgs(["--work", "/repo/src"], opts)).toThrow(/refusing unsafe/);
  });
});

describe("resolveModRoot and legacy input detection (graceful skip)", () => {
  test("empty env falls back, whitespace is trimmed", () => {
    expect(resolveModRoot("", "/fallback/som")).toBe("/fallback/som");
    expect(resolveModRoot("   ", "/fallback/som")).toBe("/fallback/som");
    expect(resolveModRoot(undefined, "/fallback/som")).toBe("/fallback/som");
    expect(resolveModRoot("  /x/mod  ", "/fallback/som")).toBe("/x/mod");
  });

  test("lists every missing input at once and accepts a complete fake repo", () => {
    withTempDir((dir) => {
      const som = join(dir, "som-mod");
      const sow = join(dir, "sow-mod");
      const tools = [legacyToolPaths("som", { som }), legacyToolPaths("sow", { sow })];
      const missing = findMissingLegacyInputs(tools);
      expect(missing).toHaveLength(2);
      expect(missing[0]).toContain("ELLINIFY_SOM_MOD_DIR");
      expect(missing[1]).toContain("ELLINIFY_SOW_MOD_DIR");

      for (const tool of tools) {
        writeFile(tool.script, "# fake legacy installer\n");
        writeFile(join(tool.payloadDir, "payload.bin"), "x");
      }
      expect(findMissingLegacyInputs(tools)).toEqual([]);
    });
  });

  test("flags an empty payload dir instead of letting scenarios fail later", () => {
    withTempDir((dir) => {
      const som = join(dir, "som-mod");
      const tool = legacyToolPaths("som", { som });
      writeFile(tool.script, "# fake\n");
      mkdirSync(tool.payloadDir, { recursive: true });
      expect(findMissingLegacyInputs([tool]).join("\n")).toContain("payload dir is empty");
    });
  });
});

describe("snapshotTree determinism and safety", () => {
  test("digest is independent of creation order; missing/file roots give clear errors", () => {
    withTempDir((dir) => {
      const a = join(dir, "a");
      const b = join(dir, "b");
      writeFile(join(a, "x/one.txt"), "1");
      writeFile(join(a, "y/two.txt"), "2");
      writeFile(join(b, "y/two.txt"), "2");
      writeFile(join(b, "x/one.txt"), "1");
      expect(snapshotDigest(snapshotTree(a))).toBe(snapshotDigest(snapshotTree(b)));

      expect(() => snapshotTree(join(dir, "nope"))).toThrow(/does not exist/);
      const file = join(dir, "file.txt");
      writeFileSync(file, "x");
      expect(() => snapshotTree(file)).toThrow(/not a directory/);
    });
  });

  test("symlinks are recorded as special entries, never followed", () => {
    withTempDir((dir) => {
      const root = join(dir, "root");
      const outside = join(dir, "outside.txt");
      writeFile(outside, "secret-outside");
      writeFile(join(root, "real.txt"), "real");
      symlinkSync(outside, join(root, "link.txt"));
      const snap = snapshotTree(root);
      expect(snap.files["link.txt"]?.sha256).toStartWith("special:");
      expect(Object.values(snap.files).some((f) => f.sha256.length === 64 && f.size === 16)).toBe(
        false,
      );
    });
  });
});

describe("compareTreesAcrossInstallers error reporting", () => {
  test("invalid backup manifest JSON becomes a diff, not a throw", () => {
    withTempDir((dir) => {
      const legacy = join(dir, "legacy");
      const newer = join(dir, "new");
      for (const root of [legacy, newer]) writeFile(join(root, "x64/default.archcfg"), "x\r\n");
      writeFile(join(legacy, "_greek_mod_backup/manifest.json"), "{not json");
      writeFile(join(newer, "_ellinify_backup/manifest.json"), "{}");
      const result = compareTreesAcrossInstallers(legacy, newer);
      expect(result.diffs.some((d) => d.includes("manifest unreadable/invalid JSON"))).toBe(true);
    });
  });
});

describe("extractJsonObject, formatCommandLine, runCmd", () => {
  test("extracts JSON amid log noise and rejects garbage", () => {
    expect(extractJsonObject('noise\n{"a":"}still string","b":[1,2]}\ntrailing')).toEqual({
      a: "}still string",
      b: [1, 2],
    });
    expect(extractJsonObject("[1,2] tail")).toEqual([1, 2]);
    expect(extractJsonObject("no json here")).toBeNull();
    expect(extractJsonObject("{unclosed")).toBeNull();
    expect(extractJsonObject("")).toBeNull();
    expect(extractJsonObject('{"ok":true}')).toEqual({ ok: true });
  });

  test("shell-quotes arguments for log lines", () => {
    expect(formatCommandLine("bun", ["run", "a b", "it's", ""])).toBe("bun run 'a b' 'it'\\''s' ''");
  });

  test("runCmd rejects an empty command", () => {
    expect(() => runCmd("  ", [])).toThrow(/empty command/);
  });
});

describe("buildParityCatalog safety", () => {
  test("refuses filesystem root instead of wiping it", () => {
    expect(() => buildParityCatalog("/")).toThrow(/refusing unsafe parity work dir/);
  });
});
