import { describe, expect, it } from "vitest";
import { el } from "@/i18n/el";
import { aboutCopy } from "@/features/about/copy";
import { gameCopy } from "@/features/game/copy";
import { libraryCopy } from "@/features/library/copy";
import { manageCopy } from "@/features/manage/copy";
import { settingsCopy } from "@/features/settings/copy";

const GREEK_RE = /[\u0370-\u03FF]/;

// Brand/technical names, exact paths and the one proper license title may stay untranslated.
const NAME_ONLY = new Set([
  "Ellinify",
  "MIT",
  "Steam",
  "GOG",
  "Windows",
  "Linux",
  "Bitstream Vera Fonts License (DejaVu fonts)",
  "—",
]);
const ALLOWED_ENGLISH = new Set([
  "Ellinify", "Steam", "Windows", "Linux", "GOG", "MIT", "PC", "MB", "CRLF", "LF",
  "English", "Program", "Files", "Bitstream", "Vera", "Fonts", "License", "DejaVu", "fonts",
  "x", "default", "archcfg", "el", "overlay", "ellinify", "backup", "greek", "mod", "arch",
  "Shadow", "of", "Mordor", "War",
]);
const BANNED_TERMS_RE = /\b(payload|backup|overlay|archive|mod|telemetry)\b/i;
const FORMAL_RE =
  /\b(εσείς|εσάς|σας|παρακαλώ|κάντε|πατήστε|επιλέξτε|διαλέξτε|δοκιμάστε|ανοίξτε|κοιτάξτε|μετακινήστε|διαγράψτε|εγκαταστήστε|χρησιμοποιήστε|ελέγξτε|καθαρίστε|αφαιρέστε|διαβάστε|κλείστε)\b/;

const FUNCTION_SAMPLES: Readonly<Record<string, readonly (readonly unknown[])[]>> = {
  updatesAvailable: [[2]],
  versionLine: [["1.2.3"]],
  selected: [["Πλήρη ελληνικά"]],
  applied: [["Πλήρη ελληνικά"]],
  updatingGame: [["Shadow of Mordor"]],
  updatePhase: [["Λήψη", 42]],
  updatePhaseLine: [["Λήψη", 42]],
  updateAllPartialBody: [[1], [3]],
  updateFailedLine: [["Shadow of Mordor", "Σφάλμα."]],
  cachedFrom: [["30 Δεκεμβρίου 2026"]],
  staleBanner: [["30 Δεκεμβρίου 2026"]],
  sourceLine: [["steam"], ["manual"]],
  gameUnknownDetail: [["Shadow of Mordor"]],
};

function collectStrings(value: unknown, path: string, out: Map<string, string[]>): void {
  if (typeof value === "string") {
    const list = out.get(path) ?? [];
    list.push(value);
    out.set(path, list);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, `${path}[${index}]`, out));
  } else if (typeof value === "function") {
    const leaf = path.split(/[.[\]]/).filter(Boolean).at(-1) ?? path;
    const samples = FUNCTION_SAMPLES[leaf] ?? [["Δοκιμή", 2]];
    for (const args of samples) {
      const rendered = (value as (...a: unknown[]) => unknown)(...args);
      if (typeof rendered === "string") collectStrings(rendered, `${path}()`, out);
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectStrings(child, path === "" ? key : `${path}.${key}`, out);
    }
  }
}

function allCopyStrings(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  collectStrings(el, "el", out);
  collectStrings(gameCopy, "game", out);
  collectStrings(libraryCopy, "library", out);
  collectStrings(manageCopy, "manage", out);
  collectStrings(settingsCopy, "settings", out);
  collectStrings(aboutCopy, "about", out);
  return out;
}

describe("Greek copy invariants (A02)", () => {
  it("keeps every app string free of banned punctuation, formal address and English leftovers", () => {
    const violations: string[] = [];
    for (const [path, strings] of allCopyStrings()) {
      for (const raw of strings) {
        const text = raw.replace(/\{\{[^}]*\}\}/g, "");
        const fail = (why: string) => violations.push(`${path}: ${why} :: ${JSON.stringify(raw)}`);
        if (raw !== raw.trim()) fail("leading/trailing whitespace");
        if (/ {2}/.test(raw)) fail("double space");
        if (/[?!]/.test(text)) fail("ASCII ? or ! (Greek question mark is ;)");
        if (/["'“”]/.test(text)) fail("straight/curly quote, use «»");
        const open = (text.match(/«/g) ?? []).length;
        const close = (text.match(/»/g) ?? []).length;
        if (open !== close) fail("unbalanced «» quotes");
        if (/[\u1F00-\u1FFF]/.test(text)) fail("polytonic character, monotonic only");
        if (FORMAL_RE.test(text)) fail("formal/plural address, use «εσύ»");
        if (BANNED_TERMS_RE.test(text)) fail("banned English UI term (payload/backup/overlay/…)");
        if (text.includes("&") && path !== "el.errors.MOD_STYLE_UNKNOWN.hint") {
          fail("& outside the catalog style name");
        }
        const english = (text.match(/[A-Za-z]{2,}/g) ?? []).filter((w) => !ALLOWED_ENGLISH.has(w));
        if (english.length > 0) fail(`non-allowlisted English: ${english.join(", ")}`);
        if (/[A-Za-z]/.test(text) && !GREEK_RE.test(text) && !NAME_ONLY.has(raw)) {
          fail("Latin-only string that is not a known proper name");
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("keeps error microcopy shape: heading title, sentence message and hint", () => {
    for (const [code, copy] of Object.entries(el.errors)) {
      expect(copy.title, code).not.toMatch(/\.$/);
      expect(copy.message, code).toMatch(/\.$/);
      expect(copy.hint, code).toMatch(/\.$/);
    }
  });

  it("pins the A02 wording fixes", () => {
    expect(el.errors.CONFIG_INVALID_CRLF.title).toBe("Λάθος μορφή γραμμών");
    expect(el.errors.CONFIG_INVALID_CRLF.message).toBe(
      "Το x64/default.archcfg έχει γραμμές με LF αντί για CRLF.",
    );
    expect(el.errors.PAYLOAD_UNSAFE_PATH.message).toBe(
      "Το αρχείο της μετάφρασης περιέχει διαδρομή που δεν επιτρέπεται.",
    );
    expect(el.errors.RESTORE_FAILED.hint).toContain("Κάνε Έλεγχο ξανά.");
    expect(el.errors.MOD_STYLE_UNKNOWN.hint).toContain("«Πλήρη ελληνικά»");
    expect(gameCopy.damaged.steps).toContain("την επαλήθευση αρχείων στο Steam");
    expect(settingsCopy.appFilesHeading).toBe("Φάκελοι εφαρμογής");
    expect(settingsCopy.noTelemetry).toContain("συνδέεται στο διαδίκτυο");
    expect(settingsCopy.noTelemetry).not.toContain("μιλά στο διαδίκτυο");
    expect(el.a11y).not.toHaveProperty("fileInputHint");
    expect(el.state.installBusyDetail).toBe("Εκτελείται ήδη άλλη εργασία εγκατάστασης.");
    expect(el.state.gameUnknownDetail("Shadow of Mordor")).toBe(
      "Το παιχνίδι «Shadow of Mordor» δεν βρέθηκε στον κατάλογο.",
    );
  });

  it("keeps canonical button labels as in docs/ux-copy.md", () => {
    expect(el.common.install).toBe("Εγκατάσταση");
    expect(el.common.restore).toBe("Επαναφορά");
    expect(el.common.check).toBe("Έλεγχος");
    expect(el.common.retry).toBe("Δοκιμή ξανά");
    expect(el.common.done).toBe("Τέλος");
    expect(el.common.changeFolder).toBe("Άλλαξε φάκελο");
    expect(el.common.chooseFolder).toBe("Επιλογή φακέλου");
  });

  it("keeps duplicated feature strings identical across files", () => {
    expect(gameCopy.checkLabels).toEqual(manageCopy.checkItemLabels);
    expect(gameCopy.restore.restoredBody).toBe(manageCopy.restoredBody);
    expect(gameCopy.restore.keptBody).toBe(manageCopy.restoredKeptBody);
    expect(gameCopy.restore.partialBody).toBe(manageCopy.partialBody);
    expect(gameCopy.restore.partialNote).toBe(manageCopy.partialNote);
    expect(gameCopy.restore.nothingBody).toBe(manageCopy.nothingBody);
    expect(gameCopy.restore.keptFilesLabel).toBe(manageCopy.keptFilesLabel);
    expect(gameCopy.location.manualNote).toBe(libraryCopy.manualNote);
    expect(libraryCopy.manualNote).toBe(settingsCopy.manualNote);
    expect(gameCopy.location.candidates.valid).toBe(libraryCopy.candidateValid);
    expect(gameCopy.location.candidates.invalid).toBe(libraryCopy.candidateInvalid);
    expect(libraryCopy.updatesAvailable(2)).toBe(el.a11y.updatesAvailable(2));
  });
});
