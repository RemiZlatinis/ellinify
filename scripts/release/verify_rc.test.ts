import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  aggregateCheckCounts,
  buildSearchPath,
  contentTypeFor,
  countMarkerLines,
  executableName,
  isExpectedModReleaseUrl,
  isExternalModReleaseUrl,
  pathDelimiterFor,
  resolveDistFile,
  resolveToolBinary,
  sha256Hex,
  snapshotTree,
  summarizeError,
  tailText,
  treeSnapshotDigest,
} from "./verify_rc.ts";

describe("verify_rc helpers", () => {
  test("sha256Hex matches known vector", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("countMarkerLines is trimmed, case-insensitive, supports both separators", () => {
    const text = [
      "..\\Game\r\n",
      "..\\el_overlay\r\n",
      "  ../EL_OVERLAY  \r\n",
      "..\\other\r\n",
      "",
    ].join("");
    expect(countMarkerLines(text)).toBe(2);
    expect(countMarkerLines("..\\Game\r\n..\\game\r\n")).toBe(0);
    expect(countMarkerLines("")).toBe(0);
    expect(countMarkerLines("..\\el_overlay_backup\r\n")).toBe(0);
  });

  test("tailText keeps the end and truncates long input", () => {
    expect(tailText("short", 10)).toBe("short");
    const out = tailText("abcdefghijklmnopqrstuvwxyz", 5);
    expect(out.endsWith("vwxyz")).toBe(true);
    expect(out).toContain("truncated");
    expect(tailText("", 0)).toBe("");
    expect(tailText("abc", 3)).toBe("abc");
    expect(tailText("abcdef", 0)).toBe("...(truncated 6 chars)...");
    expect(tailText("abcdef", -5)).toBe("...(truncated 6 chars)...");
    expect(tailText("abcdef", 2.9)).toBe("...(truncated 4 chars)...\nef");
  });

  test("summarizeError picks the first line and bounds its length", () => {
    expect(summarizeError("  first line  \nsecond line")).toBe("first line");
    expect(summarizeError("\r\n\r\n")).toBe("(no error message)");
    expect(summarizeError(null)).toBe("(no error message)");
    expect(summarizeError(undefined)).toBe("(no error message)");
    expect(summarizeError("alpha   beta\tgamma")).toBe("alpha beta gamma");
    expect(summarizeError("abcdef", 4)).toBe("a...");
    expect(summarizeError("abcdef", 3)).toBe("abc");
    expect(summarizeError("abcdef", 0)).toBe("");
    expect(summarizeError("abcdef", 6)).toBe("abcdef");
  });

  test("portable PATH and executable helpers handle Windows and POSIX", () => {
    expect(pathDelimiterFor("win32")).toBe(";");
    expect(pathDelimiterFor("linux")).toBe(":");
    expect(executableName("cargo", "win32")).toBe("cargo.exe");
    expect(executableName("cargo.exe", "win32")).toBe("cargo.exe");
    expect(executableName("cargo", "linux")).toBe("cargo");
    expect(buildSearchPath("/cargo/bin", "/usr/bin:/cargo/bin:/bin:", "linux")).toBe(
      "/cargo/bin:/usr/bin:/bin",
    );
    expect(buildSearchPath("/cargo/bin", undefined, "linux")).toBe("/cargo/bin");
    expect(buildSearchPath("/cargo/bin", "", "linux")).toBe("/cargo/bin");
    expect(
      buildSearchPath("C:\\cargo\\bin", "C:\\Windows;;C:\\cargo\\bin", "win32"),
    ).toBe("C:\\cargo\\bin;C:\\Windows");
  });

  test("resolveToolBinary prefers cargo bin tools with the platform extension", () => {
    const dir = mkdtempSync(join(tmpdir(), "ellinify-rc-tools-"));
    try {
      writeFileSync(join(dir, "cargo"), "");
      writeFileSync(join(dir, "cargo.exe"), "");
      expect(resolveToolBinary("cargo", dir, "linux")).toBe(join(dir, "cargo"));
      expect(resolveToolBinary("cargo", dir, "win32")).toBe(join(dir, "cargo.exe"));
      expect(resolveToolBinary("missing", dir, "linux")).toBe("missing");
      expect(resolveToolBinary("cargo", join(dir, "nope"), "linux")).toBe("cargo");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("aggregateCheckCounts sums per-step check counts", () => {
    expect(aggregateCheckCounts([])).toEqual({ total: 0, passed: 0, failed: 0 });
    expect(
      aggregateCheckCounts([
        { total: 3, passed: 3, failed: 0 },
        { total: 2, passed: 1, failed: 1 },
      ]),
    ).toEqual({ total: 5, passed: 4, failed: 1 });
  });

  test("contentTypeFor maps site assets", () => {
    expect(contentTypeFor("index.html")).toContain("text/html");
    expect(contentTypeFor("INDEX.HTML")).toContain("text/html");
    expect(contentTypeFor("catalog.json")).toContain("application/json");
    expect(contentTypeFor("payload.zip")).toBe("application/zip");
    expect(contentTypeFor("font.woff2")).toBe("font/woff2");
    expect(contentTypeFor("unknown.bin")).toBe("application/octet-stream");
  });

  test("resolveDistFile serves routes and blocks traversal", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "ellinify-rc-test-"));
    const dist = join(sandbox, "dist");
    try {
      mkdirSync(join(dist, "games"), { recursive: true });
      mkdirSync(join(dist, "catalog", "v1"), { recursive: true });
      writeFileSync(join(dist, "index.html"), "<html lang=\"el\">home</html>");
      writeFileSync(join(dist, "games", "index.html"), "<html lang=\"el\">games</html>");
      writeFileSync(join(dist, "catalog", "v1", "catalog.json"), "{}");
      writeFileSync(join(sandbox, "escape.txt"), "nope");

      expect(resolveDistFile(dist, "/")).toBe(join(dist, "index.html"));
      expect(resolveDistFile(dist, "/games/")).toBe(join(dist, "games", "index.html"));
      expect(resolveDistFile(dist, "/catalog/v1/catalog.json")).toBe(
        join(dist, "catalog", "v1", "catalog.json"),
      );
      expect(resolveDistFile(dist, "/missing")).toBeNull();
      expect(resolveDistFile(dist, "")).toBeNull();
      expect(resolveDistFile(join(sandbox, "missing-dist"), "/index.html")).toBeNull();
      expect(resolveDistFile(dist, "/../escape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/%2e%2e/escape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/..%5cescape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/games/../index.html")).toBeNull();
      expect(resolveDistFile(dist, "/games")).toBeNull();
      expect(resolveDistFile(dist, "/%ZZ")).toBeNull();

      // Symlinks that escape the dist root must not be served.
      if (process.platform !== "win32") {
        symlinkSync(join(sandbox, "escape.txt"), join(dist, "leak.txt"));
        expect(resolveDistFile(dist, "/leak.txt")).toBeNull();
      }
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  test("payload URL helpers accept pinned GitHub Releases v0.2.0 mod assets", () => {
    const som =
      "https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip";
    const sow =
      "https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack/releases/download/v0.2.0/shadow-of-war-greek-0.2.0.zip";
    expect(isExpectedModReleaseUrl(som)).toBe(true);
    expect(isExpectedModReleaseUrl(sow)).toBe(true);
    expect(isExpectedModReleaseUrl("http://127.0.0.1:8787/downloads/shadow-of-war-greek-0.2.0.zip")).toBe(
      false,
    );
    expect(isExternalModReleaseUrl(som, "shadow-of-mordor-greek-0.2.0.zip")).toBe(true);
    expect(isExternalModReleaseUrl(sow, "shadow-of-war-greek-0.2.0.zip")).toBe(true);
    expect(isExternalModReleaseUrl(som, "shadow-of-war-greek-0.2.0.zip")).toBe(false);
    expect(
      isExternalModReleaseUrl(
        "http://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip",
        "shadow-of-mordor-greek-0.2.0.zip",
      ),
    ).toBe(false);
    expect(
      isExternalModReleaseUrl(
        "https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.1.0/shadow-of-mordor-greek-0.1.0.zip",
        "shadow-of-mordor-greek-0.1.0.zip",
      ),
    ).toBe(false);
    expect(
      isExternalModReleaseUrl(
        "https://example.test/downloads/shadow-of-mordor-greek-0.2.0.zip",
        "shadow-of-mordor-greek-0.2.0.zip",
      ),
    ).toBe(false);
    expect(isExternalModReleaseUrl("not a url", "x.zip")).toBe(false);
    expect(isExternalModReleaseUrl(som, "")).toBe(false);
    expect(isExternalModReleaseUrl(som, "nested/shadow-of-mordor-greek-0.2.0.zip")).toBe(false);
    expect(isExternalModReleaseUrl(`${som}?download=1`, "shadow-of-mordor-greek-0.2.0.zip")).toBe(
      false,
    );
    expect(isExternalModReleaseUrl(`${som}#frag`, "shadow-of-mordor-greek-0.2.0.zip")).toBe(false);
    expect(
      isExternalModReleaseUrl(
        "https://user@github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip",
        "shadow-of-mordor-greek-0.2.0.zip",
      ),
    ).toBe(false);
    expect(
      isExternalModReleaseUrl(
        "https://github.com:8443/RemiZlatinis/shadow-of-mordor-greek-language-pack/releases/download/v0.2.0/shadow-of-mordor-greek-0.2.0.zip",
        "shadow-of-mordor-greek-0.2.0.zip",
      ),
    ).toBe(false);
  });

  test("snapshotTree is deterministic and includes dirs + file hashes", () => {
    const root = mkdtempSync(join(tmpdir(), "ellinify-rc-tree-"));
    try {
      mkdirSync(join(root, "x64"), { recursive: true });
      writeFileSync(join(root, "x64", "default.archcfg"), "a\r\n");
      writeFileSync(join(root, "root.txt"), "b");
      const first = snapshotTree(root);
      const second = snapshotTree(root);
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
      expect(first.dirs).toEqual(["x64"]);
      expect(first.files["x64/default.archcfg"]?.sha256).toBe(sha256Hex("a\r\n"));
      expect(first.files["root.txt"]?.size).toBe(1);
      expect(treeSnapshotDigest(first)).toBe(treeSnapshotDigest(second));
      writeFileSync(join(root, "root.txt"), "changed");
      expect(treeSnapshotDigest(snapshotTree(root))).not.toBe(treeSnapshotDigest(first));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("snapshotTree handles an empty directory", () => {
    const root = mkdtempSync(join(tmpdir(), "ellinify-rc-empty-"));
    try {
      const snapshot = snapshotTree(root);
      expect(snapshot).toEqual({ dirs: [], files: {} });
      expect(treeSnapshotDigest(snapshot)).toBe(
        treeSnapshotDigest({ dirs: [], files: {} }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
