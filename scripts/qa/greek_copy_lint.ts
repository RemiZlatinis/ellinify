#!/usr/bin/env bun
// Greek copy lint: catches common rule breaks in user-facing Greek copy
// (app i18n/copy files, website content/.astro, catalog *_el fields).
// Run: bun run scripts/qa/greek_copy_lint.ts [files-or-dirs...]
// Prints one finding per line; exit 1 when any finding exists.
//
// Rules are deliberately conservative to keep false positives low:
// - english-word: Latin word inside a Greek string, outside ALLOWLIST.
//   Paths/file names (word touching / \ _ . or a digit), ALL-CAPS acronyms
//   and mixedCase identifiers are skipped; pure-Latin strings (names, ids)
//   are ignored because the rule only fires on Greek-containing strings.
// - straight-double-quotes: ASCII " inside Greek copy (use «» instead).
// - ascii-question-mark: "?" in a Greek string (use Greek ";" instead).
// - missing-greek-question-mark: string opening with a Greek interrogative
//   word but ending without ";" / ";" (headings like «Τι θα αλλάξει»).
// - double-space: two+ spaces inside the (trimmed) string. Interpolations
//   and URLs are replaced before checking, so "Λεπτομέρεια: ${x}" is clean.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export type RuleId =
  | "english-word"
  | "straight-double-quotes"
  | "ascii-question-mark"
  | "missing-greek-question-mark"
  | "double-space";

export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly rule: RuleId;
  readonly detail: string;
  readonly text: string;
}

export interface ExtractedString {
  readonly text: string;
  readonly line: number;
}

/** Latin words allowed inside Greek copy: brand/platform names, game titles
 *  and terms the copy deliberately keeps (file names, Steam, Windows, Linux
 *  are OK per AGENTS.md Greek copy rules). Keep this list tight. */
export const ALLOWLIST: ReadonlySet<string> = new Set([
  "appimage",
  "arch",
  "archive",
  "aur",
  "deb",
  "debian",
  "dlc",
  "earth",
  "ellinify",
  "english",
  "files",
  "github",
  "glibc",
  "greek",
  "hud",
  "linux",
  "middle",
  "mit",
  "mordor",
  "of",
  "overlay",
  "pc",
  "program",
  "remi",
  "shadow",
  "smartscreen",
  "steam",
  "ubuntu",
  "ui",
  "war",
  "windows",
]);

const GREEK = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const INTERROGATIVE_STARTERS = new Set([
  "τι",
  "πώς",
  "πως",
  "γιατί",
  "γιατι",
  "πότε",
  "ποτε",
  "πού",
  "που",
  "ποιος",
  "ποια",
  "ποιο",
  "ποιοι",
  "ποιες",
  "πόσο",
  "ποσο",
  "πόσα",
  "ποσα",
  "πόσοι",
  "ποσοι",
]);

/** Replace interpolations, URLs and entities so they cannot trigger rules. */
function normalize(raw: string): string {
  return raw
    .replace(/\$\{[^}]*\}/g, "{}")
    .replace(/\{[^}]*\}/g, "{}")
    .replace(/https?:\/\/\S+/g, "{}")
    .replace(/&[A-Za-z#0-9]+;/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, " ");
}

export function hasGreek(text: string): boolean {
  return GREEK.test(text);
}

function isPathNeighbor(ch: string | undefined): boolean {
  return ch === "/" || ch === "\\" || ch === "_" || ch === "." || (ch !== undefined && /\d/.test(ch));
}

export function lintString(rawText: string, file: string, line: number): Finding[] {
  const text = normalize(rawText);
  const findings: Finding[] = [];
  const push = (rule: RuleId, detail: string) =>
    findings.push({ file, line, rule, detail, text: text.trim().slice(0, 120) });

  if (!hasGreek(text)) return findings;

  // english-word (one finding per distinct offending word per string)
  const seenWords = new Set<string>();
  for (const match of text.matchAll(/[A-Za-z]+(?:['’][A-Za-z]+)?/g)) {
    const word = match[0];
    const idx = match.index;
    if (word.length < 3) continue;
    const lower = word.toLowerCase();
    if (ALLOWLIST.has(lower) || seenWords.has(lower)) continue;
    if (word === word.toUpperCase() && word.length <= 8) continue; // acronyms: HUD, CRLF, LICENSE…
    if (/[a-z][A-Z]/.test(word)) continue; // mixedCase identifier: ShadowOfMordor…
    if (isPathNeighbor(text[idx - 1]) || isPathNeighbor(text[idx + word.length])) continue;
    seenWords.add(lower);
    push("english-word", `English word "${word}" is not in the allowlist`);
  }

  if (text.includes('"')) {
    push("straight-double-quotes", 'Straight " quote in Greek copy — use «»');
  }
  if (text.includes("?")) {
    push("ascii-question-mark", 'ASCII "?" in Greek copy — use Greek ";"');
  }

  const trimmed = text.trim();
  const firstWord = trimmed.split(/\s+/)[0]?.replace(/^[«"'(“”\s]+/, "").toLowerCase();
  const wordCount = trimmed.split(/\s+/).length;
  if (
    firstWord !== undefined &&
    INTERROGATIVE_STARTERS.has(firstWord) &&
    !trimmed.includes("?") &&
    !trimmed.endsWith(";") &&
    !trimmed.endsWith("\u037E") &&
    !trimmed.endsWith(":") &&
    wordCount >= 2 &&
    wordCount <= 15
  ) {
    push(
      "missing-greek-question-mark",
      `Interrogative opening "${trimmed.split(/\s+/)[0]}" without Greek question mark ";"`,
    );
  }

  if (/ {2,}/.test(trimmed) || /\t\t/.test(trimmed)) {
    push("double-space", "Double space inside Greek copy");
  }

  return findings;
}

function lineAt(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

/** Extract string literals from TS/TSX source, skipping comments.
 *  Template interpolations become "{}" in the returned text. */
export function extractTsStrings(content: string): ExtractedString[] {
  const out: ExtractedString[] = [];
  let i = 0;
  while (i < content.length) {
    const ch = content[i]!;
    const next = content[i + 1] ?? "";
    if (ch === "/" && next === "/") {
      while (i < content.length && content[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < content.length && !(content[i] === "*" && content[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      const start = i;
      i++;
      let buf = "";
      while (i < content.length) {
        const c = content[i]!;
        if (c === "\\") {
          buf += content[i + 1] ?? "";
          i += 2;
          continue;
        }
        if (quote === "`" && c === "$" && content[i + 1] === "{") {
          let depth = 1;
          i += 2;
          while (i < content.length && depth > 0) {
            if (content[i] === "{") depth++;
            else if (content[i] === "}") depth--;
            i++;
          }
          buf += "{}";
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        buf += c;
        i++;
      }
      out.push({ text: buf, line: lineAt(content, start) });
      continue;
    }
    i++;
  }
  return out;
}

function maskScriptStyle(content: string): string {
  return content.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, (m) => m.replace(/[^\n]/g, " "));
}

/** Blank the leading --- frontmatter block (TS code, not markup) so JS
 *  assignments like title = "…" are not mistaken for attributes. */
function maskFrontmatter(content: string): string {
  const match = /^---\n[\s\S]*?\n---[ \t]*\n?/.exec(content);
  if (!match) return content;
  return match[0].replace(/[^\n]/g, " ") + content.slice(match[0].length);
}

/** Extract visible text nodes and alt/aria-label/title/placeholder values
 *  from .astro markup. Script/style blocks and {expressions} are ignored. */
export function extractAstroStrings(content: string): ExtractedString[] {
  const masked = maskScriptStyle(maskFrontmatter(content));
  const out: ExtractedString[] = [];
  for (const match of masked.matchAll(/>([^<]+)</g)) {
    out.push({ text: match[1]!, line: lineAt(masked, match.index + match[0].indexOf(">") + 1) });
  }
  for (const match of masked.matchAll(/\b(?:alt|aria-label|title|placeholder)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out.push({ text: match[1] ?? match[2] ?? "", line: lineAt(masked, match.index) });
  }
  return out;
}

/** Extract only catalog *_el string values (recursively) from JSON text. */
export function extractJsonStrings(content: string): ExtractedString[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const out: ExtractedString[] = [];
  const visit = (value: unknown, key: string): void => {
    if (typeof value === "string") {
      if (key.endsWith("_el")) {
        const needle = JSON.stringify(value);
        const idx = content.indexOf(needle);
        out.push({ text: value, line: idx >= 0 ? lineAt(content, idx) : 1 });
      }
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
    } else if (value !== null && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) visit(v, k);
    }
  };
  visit(data, "");
  return out;
}

export function extractStrings(file: string, content: string): ExtractedString[] {
  if (file.endsWith(".json")) return extractJsonStrings(content);
  if (file.endsWith(".astro")) return extractAstroStrings(content);
  if (file.endsWith(".ts") || file.endsWith(".tsx")) return extractTsStrings(content);
  return [];
}

export function lintContent(file: string, content: string): Finding[] {
  return extractStrings(file, content).flatMap(({ text, line }) =>
    lintString(text, file, line),
  );
}

function walk(dir: string, pred: (name: string) => boolean, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, pred, out);
    else if (pred(entry)) out.push(full);
  }
}

/** Default scanned files (relative to root): app Greek copy, website
 *  content + .astro pages, and catalog JSON (*_el fields only). */
export function collectDefaultFiles(root: string): string[] {
  const files: string[] = [];
  const add = (abs: string) => files.push(relative(root, abs).split("\\").join("/"));

  const elTs = join(root, "src/i18n/el.ts");
  if (existsSync(elTs)) add(elTs);

  const features = join(root, "src/features");
  if (existsSync(features)) {
    const found: string[] = [];
    walk(features, (name) => name === "copy.ts", found);
    found.forEach(add);
  }

  const contentDir = join(root, "website/src/content");
  if (existsSync(contentDir)) {
    const found: string[] = [];
    walk(contentDir, (name) => name.endsWith(".ts"), found);
    found.forEach(add);
  }

  const websiteSrc = join(root, "website/src");
  if (existsSync(websiteSrc)) {
    const found: string[] = [];
    walk(websiteSrc, (name) => name.endsWith(".astro"), found);
    found.forEach(add);
  }

  for (const [dir, pred] of [
    [join(root, "catalog/games"), (n: string) => n.endsWith(".json")],
    [join(root, "catalog/mods"), (n: string) => n.endsWith(".json")],
  ] as const) {
    if (existsSync(dir)) {
      const found: string[] = [];
      walk(dir, pred, found);
      found.forEach(add);
    }
  }

  return files.sort();
}

export function formatFindings(findings: readonly Finding[]): string {
  return findings
    .map((f) => `${f.file}:${f.line} [${f.rule}] ${f.detail} — ${f.text}`)
    .join("\n");
}

export function main(argv: string[]): number {
  const root = resolve(import.meta.dir, "../..");
  let files: string[];
  if (argv.length > 0) {
    files = [];
    for (const arg of argv) {
      const abs = resolve(root, arg);
      if (!existsSync(abs)) {
        console.error(`greek_copy_lint: no such path: ${arg}`);
        return 2;
      }
      if (statSync(abs).isDirectory()) {
        const found: string[] = [];
        walk(abs, (n) => /\.(ts|tsx|astro|json)$/.test(n), found);
        files.push(...found.map((f) => relative(root, f).split("\\").join("/")));
      } else {
        files.push(relative(root, abs).split("\\").join("/") || arg);
      }
    }
  } else {
    files = collectDefaultFiles(root);
  }

  const findings: Finding[] = [];
  for (const file of files.sort()) {
    const abs = join(root, file);
    findings.push(...lintContent(file, readFileSync(abs, "utf8")));
  }

  if (findings.length > 0) console.log(formatFindings(findings));
  console.log(
    `greek_copy_lint: ${findings.length} finding(s) in ${files.length} scanned file(s)`,
  );
  return findings.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
