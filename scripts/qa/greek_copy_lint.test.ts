import { describe, expect, test } from "bun:test";
import {
  ALLOWLIST,
  collectDefaultFiles,
  extractAstroStrings,
  extractJsonStrings,
  extractTsStrings,
  lintContent,
  lintString,
  type RuleId,
} from "./greek_copy_lint";

const rules = (text: string): RuleId[] =>
  lintString(text, "fixture.ts", 1).map((f) => f.rule);

describe("lintString: clean Greek copy", () => {
  test("passes plain Greek sentence with «» quotes", () => {
    expect(rules("Διάλεξε «Πλήρη ελληνικά» για όλα τα κείμενα.")).toEqual([]);
  });

  test("passes Greek question with ;", () => {
    expect(rules("Γιατί μου βγάζει προειδοποίηση το σύστημα;")).toEqual([]);
  });

  test("passes Unicode Greek question mark U+037E", () => {
    expect(rules("Τι θα αλλάξει\u037E")).toEqual([]);
  });
});

describe("lintString: english-word", () => {
  test("flags non-allowlisted English word in Greek string", () => {
    const findings = lintString("Πάτα το κουμπί Download για λήψη.", "fixture.ts", 3);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.rule).toBe("english-word");
    expect(findings[0]!.detail).toContain("Download");
    expect(findings[0]!.line).toBe(3);
  });

  test("reports each distinct offending word once per string", () => {
    const findings = lintString("Το installer και το Download απέτυχαν, Download ξανά.", "f.ts", 1);
    expect(findings.map((f) => f.detail)).toEqual([
      expect.stringContaining("installer"),
      expect.stringContaining("Download"),
    ]);
  });

  test("allows brand/platform/game-title words from the allowlist", () => {
    expect(rules("Το Ellinify βρίσκει το Shadow of Mordor στο Steam σε Windows και Linux.")).toEqual([]);
    expect(ALLOWLIST.has("steam")).toBe(true);
    expect(ALLOWLIST.has("windows")).toBe(true);
    expect(ALLOWLIST.has("linux")).toBe(true);
  });

  test("ignores pure-Latin strings (names, ids, paths)", () => {
    expect(rules("shadow-of-mordor-goty")).toEqual([]);
    expect(rules("Settings")).toEqual([]);
  });

  test("skips path/file-name tokens and acronyms and mixedCase identifiers", () => {
    expect(rules("Άλλαξε το x64/default.archcfg και το LICENSE με CRLF.")).toEqual([]);
    expect(rules("Δες το ShadowOfMordor στον φάκελο.")).toEqual([]);
  });

  test("skips words inside URLs", () => {
    expect(rules("Πηγή: https://example.com/download πληροφορία.")).toEqual([]);
  });
});

describe("lintString: quotes and question marks", () => {
  test("flags straight double quotes in Greek copy", () => {
    expect(rules('Διάλεξε το στυλ "Πλήρη" εδώ.')).toEqual(["straight-double-quotes"]);
  });

  test("flags ASCII question mark in Greek copy", () => {
    expect(rules("Τι θα αλλάξει; Όχι?")).toEqual(["ascii-question-mark"]);
  });

  test("flags interrogative opening without Greek question mark", () => {
    expect(rules("Τι θα αλλάξει")).toEqual(["missing-greek-question-mark"]);
    expect(rules("Ποια μορφή να διαλέξω")).toContain("missing-greek-question-mark");
    expect(rules("Ποιοι έφτιαξαν τι.")).toContain("missing-greek-question-mark");
  });

  test("does not flag declarative second-person openings", () => {
    expect(rules("Μπορείς να δεις τα αρχεία από τη Διαχείριση.")).toEqual([]);
    expect(rules("Θέλεις να αλλάξεις στυλ όποτε θέλεις.")).toEqual([]);
  });
});

describe("lintString: double-space", () => {
  test("flags interior double space", () => {
    expect(rules("Διάλεξε  παιχνίδι τώρα.")).toEqual(["double-space"]);
  });

  test("ignores leading/trailing runs (label + concatenated value pattern)", () => {
    expect(rules("Διαθέσιμες ενημερώσεις:  ")).toEqual([]);
    expect(rules("  παιχνίδια δεν ενημερώθηκαν.")).toEqual([]);
  });

  test("ignores double space created by interpolation placeholder", () => {
    expect(rules("Επιλεγμένο στυλ: ${name}")).toEqual([]);
  });
});

describe("extractTsStrings", () => {
  test("extracts literals, replaces interpolations, skips comments", () => {
    const src = [
      '// "Τι θα αλλάξει" σε σχόλιο πρέπει να αγνοηθεί',
      'export const a = "Καθαρό ελληνικό κείμενο.";',
      "export const b = `Στυλ: ${name} έτοιμο.`;",
      "export const c = 'Άλλο κείμενο';",
    ].join("\n");
    const found = extractTsStrings(src);
    expect(found).toEqual([
      { text: "Καθαρό ελληνικό κείμενο.", line: 2 },
      { text: "Στυλ: {} έτοιμο.", line: 3 },
      { text: "Άλλο κείμενο", line: 4 },
    ]);
  });

  test("lintContent flags a planted ASCII question mark in a TS literal", () => {
    const findings = lintContent("src/features/x/copy.ts", 'export const q = "Τι έγινε?";');
    expect(findings.map((f) => f.rule)).toEqual(["ascii-question-mark"]);
    expect(findings[0]!.file).toBe("src/features/x/copy.ts");
  });
});

describe("extractJsonStrings (catalog *_el only)", () => {
  const catalog = JSON.stringify({
    id: "shadow-of-mordor-goty",
    sauce: "Τι έγινε?",
    summary_el: "Ελληνική μετάφραση για το παιχνίδι.",
    notes_el: ["Τι θα αλλάξει"],
    payload: { url: "https://example.com/Download.zip" },
    name: "Download now",
  });

  test("collects only *_el string values", () => {
    const found = extractJsonStrings(catalog);
    expect(found.map((s) => s.text)).toEqual([
      "Ελληνική μετάφραση για το παιχνίδι.",
      "Τι θα αλλάξει",
    ]);
  });

  test("lintContent flags planted violations in _el fields only", () => {
    const findings = lintContent("catalog/games/x.json", catalog);
    expect(findings.map((f) => f.rule)).toEqual(["missing-greek-question-mark"]);
  });

  test("returns [] for invalid JSON instead of throwing", () => {
    expect(extractJsonStrings("{not json")).toEqual([]);
  });
});

describe("extractAstroStrings", () => {
  const astro = [
    "---",
    "const title = 'Τι έγινε?';",
    "---",
    '<html><body><h1>Τι θα αλλάξει</h1><script>const x = "Τι έγινε?";</script>',
    '<button aria-label="Άνοιγμα μενού">Μενού</button></body></html>',
  ].join("\n");

  test("collects text nodes and aria-label values, ignores script blocks", () => {
    const found = extractAstroStrings(astro);
    expect(found.map((s) => s.text.trim())).toContain("Τι θα αλλάξει");
    expect(found.map((s) => s.text)).toContain("Άνοιγμα μενού");
    expect(found.some((s) => s.text === "Τι έγινε?")).toBe(false);
  });

  test("lintContent flags the heading missing its question mark", () => {
    const findings = lintContent("website/src/pages/x.astro", astro);
    expect(findings.map((f) => f.rule)).toContain("missing-greek-question-mark");
    expect(findings.find((f) => f.rule === "missing-greek-question-mark")!.line).toBe(4);
  });
});

describe("collectDefaultFiles", () => {
  test("finds app copy, website content/astro and catalog files", () => {
    const files = collectDefaultFiles(new URL("../../", import.meta.url).pathname.replace(/\/$/, ""));
    expect(files).toContain("src/i18n/el.ts");
    expect(files.some((f) => f.startsWith("src/features/") && f.endsWith("copy.ts"))).toBe(true);
    expect(files.some((f) => f.startsWith("website/src/content/"))).toBe(true);
    expect(files.some((f) => f.endsWith(".astro"))).toBe(true);
    expect(files.some((f) => f.startsWith("catalog/games/"))).toBe(true);
    expect(files.some((f) => f.startsWith("catalog/mods/"))).toBe(true);
    expect(files.some((f) => f.includes(".test."))).toBe(false);
  });
});
