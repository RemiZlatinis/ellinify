import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  contentTypeFor,
  countMarkerLines,
  isExpectedModReleaseUrl,
  isExternalModReleaseUrl,
  resolveDistFile,
  sha256Hex,
  snapshotTree,
  tailText,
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
  });

  test("tailText keeps the end and truncates long input", () => {
    expect(tailText("short", 10)).toBe("short");
    const out = tailText("abcdefghijklmnopqrstuvwxyz", 5);
    expect(out.endsWith("vwxyz")).toBe(true);
    expect(out).toContain("truncated");
  });

  test("contentTypeFor maps site assets", () => {
    expect(contentTypeFor("index.html")).toContain("text/html");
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
      expect(resolveDistFile(dist, "/../escape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/%2e%2e/escape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/..%5cescape.txt")).toBeNull();
      expect(resolveDistFile(dist, "/games")).toBeNull();
      expect(resolveDistFile(dist, "/%ZZ")).toBeNull();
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
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
