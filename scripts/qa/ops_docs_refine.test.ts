import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const DOCS = [
  "docs/testing.md",
  "docs/ci.md",
  "docs/cli.md",
  "docs/release.md",
  "docs/website-deploy.md",
  "docs/windows-build.md",
  "docs/parity-report.md",
  "docs/ux-copy.md",
  "docs/ux-audit.md",
] as const;

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function headingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const seen = new Map<string, number>();
  for (const match of markdown.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = match[1]!
      .trim()
      .toLowerCase()
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .replace(/[^\p{L}\p{N}\s\-_]/gu, "")
      .trim()
      .replace(/\s+/g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }
  return slugs;
}

function cleanToken(token: string): string {
  return token.replace(/[.,;:!?)\]}>"']+$/g, "");
}

describe("ops docs (P18) reference checks", () => {
  test("all owned docs exist and are non-trivial", () => {
    for (const doc of DOCS) {
      expect(existsSync(join(ROOT, doc)), doc).toBe(true);
      expect(read(doc).length).toBeGreaterThan(500);
    }
  });

  test("relative markdown links resolve to existing files", () => {
    const missing: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
        const raw = match[1]!.replace(/^<|>$/g, "");
        if (
          /^(https?:|mailto:|#|\/)/.test(raw) ||
          raw.includes("<") ||
          raw.includes("*") ||
          raw.includes("{")
        ) {
          continue;
        }
        const target = decodeURIComponent(raw.split("#")[0]!);
        if (!target) continue;
        const resolved = resolve(join(ROOT, doc, ".."), target);
        if (!existsSync(resolved)) {
          missing.push(`${doc} -> ${raw}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("markdown anchors match headings in the target file", () => {
    const bad: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const raw = match[1]!;
        if (!raw.includes("#") || /^(https?:|mailto:)/.test(raw)) continue;
        const [targetPart, anchorPart] = raw.split("#", 2) as [string, string];
        const anchor = decodeURIComponent(anchorPart).toLowerCase();
        const targetRel = targetPart
          ? resolve(join(ROOT, doc, ".."), decodeURIComponent(targetPart))
          : join(ROOT, doc);
        if (!existsSync(targetRel)) continue;
        let targetText: string;
        try {
          targetText = readFileSync(targetRel, "utf8");
        } catch {
          continue;
        }
        if (!headingSlugs(targetText).has(anchor)) {
          bad.push(`${doc} -> ${raw}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("`bun run <name>` names exist in package.json; `bun run scripts/...` files exist", () => {
    const pkg = JSON.parse(read("package.json")) as {
      scripts?: Record<string, string>;
    };
    const scriptNames = new Set(Object.keys(pkg.scripts ?? {}));
    const missing: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/bun run ([\w:./-]+)/g)) {
        const token = cleanToken(match[1]!);
        if (token.startsWith("scripts/")) {
          if (!existsSync(join(ROOT, token))) missing.push(`${doc}: bun run ${token}`);
        } else if (!scriptNames.has(token)) {
          missing.push(`${doc}: bun run ${token} (not in package.json)`);
        }
      }
      for (const match of text.matchAll(/bun test ([\w:./-]+)/g)) {
        const token = cleanToken(match[1]!);
        if (token.startsWith("scripts") && !existsSync(join(ROOT, token))) {
          missing.push(`${doc}: bun test ${token}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("backticked scripts/ and .github/ paths exist", () => {
    const missing: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/`((?:scripts|\.github)\/[^`\s]+)`/g)) {
        const token = cleanToken(match[1]!);
        if (/[<*{}]/.test(token)) continue;
        if (!existsSync(join(ROOT, token))) {
          missing.push(`${doc}: \`${token}\``);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("`cargo ... -p <pkg>` names are real workspace crates", () => {
    const cratesDir = join(ROOT, "crates");
    const packages = new Set<string>();
    for (const entry of readdirSync(cratesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = readFileSync(join(cratesDir, entry.name, "Cargo.toml"), "utf8");
      const pkgSection = manifest.split(/\n\[/)[0] ?? "";
      const name = pkgSection.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
      if (name) packages.add(name);
    }
    expect(packages.size).toBeGreaterThan(0);
    const unknown: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/cargo\s+(?:run|build|test|check|clippy)[^\n`]*/g)) {
        const pkg = match[0].match(/-p\s+([\w-]+)/)?.[1];
        if (pkg && !packages.has(pkg)) unknown.push(`${doc}: ${pkg}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
