import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseDocument } from "yaml";
import {
  DEFAULT_GITHUB_URL,
  ISSUE_TEMPLATE_FILE,
  ISSUE_TITLE_PREFIX,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
} from "../../website/src/scripts/requests.ts";

type JsonRecord = Record<string, unknown>;

const ROOT = resolve(import.meta.dir, "../..");
const TEMPLATE_DIR = join(ROOT, ".github", "ISSUE_TEMPLATE");
const PR_TEMPLATE_PATH = join(ROOT, ".github", "PULL_REQUEST_TEMPLATE.md");
const GREEK = /[\u0370-\u03ff]/u;
const URL_PATTERN = /https?:\/\/[^\s)\]]+/g;
const ALLOWED_LINK_HOSTS = new Set([
  "github.com",
  "ellinify.remiservices.uk",
  "store.steampowered.com",
]);
const ALLOWED_LABELS = new Set([
  "accessibility",
  "bug",
  "documentation",
  "duplicate",
  "enhancement",
  "game-request",
  "good first issue",
  "help wanted",
  "invalid",
  "question",
  "wontfix",
]);
const ALLOWED_FORM_TYPES = new Set(["markdown", "input", "textarea", "dropdown", "checkboxes"]);
const ALLOWED_TOP_LEVEL_KEYS = new Set(["name", "description", "title", "labels", "assignees", "body"]);
const ALLOWED_ATTRIBUTE_KEYS: Record<string, Set<string>> = {
  input: new Set(["label", "description", "placeholder", "value"]),
  textarea: new Set(["label", "description", "placeholder", "value", "render"]),
  dropdown: new Set(["label", "description", "options", "multiple"]),
  checkboxes: new Set(["label", "description", "options"]),
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadYaml(path: string, label: string): { raw: string; data: JsonRecord } {
  const raw = readFileSync(path, "utf8");
  expect(raw.includes("\t"), `${label} must not contain tabs`).toBe(false);
  expect(raw.endsWith("\n"), `${label} must end with a newline`).toBe(true);
  expect(raw, `${label} must not use placeholder domains`).not.toContain("ellinify.example");

  const doc = parseDocument(raw, { uniqueKeys: true, stringKeys: true, prettyErrors: true });
  if (doc.errors.length > 0) {
    throw new Error(`${label} failed to parse: ${doc.errors.map((error) => error.message).join("; ")}`);
  }
  expect(doc.warnings, `${label} must not emit YAML warnings`).toEqual([]);
  const data: unknown = doc.toJS();
  if (!isRecord(data)) {
    throw new Error(`${label} must parse to a mapping`);
  }
  return { raw, data };
}

function expectNonEmptyString(value: unknown, label: string): string {
  expect(typeof value, `${label} must be a string`).toBe("string");
  const text = String(value);
  expect(text.trim().length, `${label} must not be empty`).toBeGreaterThan(0);
  return text;
}

function expectGreekCopy(value: unknown, label: string): string {
  const text = expectNonEmptyString(value, label);
  expect(GREEK.test(text), `${label} must be Greek copy: ${text}`).toBe(true);
  return text;
}

function expectValidLinks(raw: string, label: string): void {
  for (const match of raw.matchAll(URL_PATTERN)) {
    const rawUrl = match[0].replace(/[.,;:]+$/, "");
    const url = new URL(rawUrl);
    expect(url.protocol, `${label} link must be https: ${rawUrl}`).toBe("https:");
    expect(ALLOWED_LINK_HOSTS.has(url.hostname), `${label} unexpected link host: ${rawUrl}`).toBe(true);
    expect(url.username).toBe("");
    expect(url.password).toBe("");
  }
}

function fieldsById(form: JsonRecord): Map<string, JsonRecord> {
  const byId = new Map<string, JsonRecord>();
  const body = Array.isArray(form.body) ? form.body : [];
  for (const item of body) {
    if (isRecord(item) && typeof item.id === "string") {
      byId.set(item.id, item);
    }
  }
  return byId;
}

function attributesOf(field: JsonRecord | undefined): JsonRecord {
  if (!field || !isRecord(field.attributes)) {
    throw new Error("Expected field attributes map");
  }
  return field.attributes;
}

function validationsOf(field: JsonRecord | undefined): JsonRecord {
  if (!field) return {};
  if (field.validations === undefined) return {};
  if (!isRecord(field.validations)) {
    throw new Error("Field validations must be a mapping");
  }
  return field.validations;
}

function validateIssueForm(file: string, form: JsonRecord): void {
  for (const key of Object.keys(form)) {
    expect(ALLOWED_TOP_LEVEL_KEYS.has(key), `${file}: unknown top-level key ${key}`).toBe(true);
  }

  expectGreekCopy(form.name, `${file}: name`);
  expectGreekCopy(form.description, `${file}: description`);
  // GitHub issue form descriptions are short label summaries.
  expect(String(form.description).length, `${file}: description too long`).toBeLessThanOrEqual(200);
  expectGreekCopy(form.title, `${file}: title`);
  expect(String(form.title).endsWith(": "), `${file}: title prefix should end with ": "`).toBe(true);

  expect(Array.isArray(form.labels), `${file}: labels must be a list`).toBe(true);
  const labels = (form.labels as unknown[]).filter((label): label is string => typeof label === "string");
  expect(labels.length, `${file}: labels must be non-empty`).toBeGreaterThan(0);
  expect(new Set(labels).size, `${file}: labels must be unique`).toBe(labels.length);
  for (const label of labels) {
    expect(ALLOWED_LABELS.has(label), `${file}: unexpected label ${label}`).toBe(true);
  }

  expect(Array.isArray(form.body), `${file}: body must be a list`).toBe(true);
  const body = form.body as unknown[];
  expect(body.length, `${file}: body must not be empty`).toBeGreaterThan(0);

  const ids = new Set<string>();
  let hasRequiredField = false;
  let checkboxItems = 0;

  for (const [index, entry] of body.entries()) {
    const label = `${file}: body[${index}]`;
    expect(isRecord(entry), `${label} must be a mapping`).toBe(true);
    const item = entry as JsonRecord;
    for (const key of Object.keys(item)) {
      expect(["type", "id", "attributes", "validations"].includes(key), `${label}: unknown key ${key}`).toBe(true);
    }
    expect(typeof item.type).toBe("string");
    const type = String(item.type);
    expect(ALLOWED_FORM_TYPES.has(type), `${label}: unsupported type ${type}`).toBe(true);
    expect(isRecord(item.attributes), `${label}: attributes must be a mapping`).toBe(true);
    const attributes = item.attributes as JsonRecord;

    if (type === "markdown") {
      expect(item.id, `${label}: markdown must not have an id`).toBeUndefined();
      expect(item.validations, `${label}: markdown must not have validations`).toBeUndefined();
      const value = expectGreekCopy(attributes.value, `${label}.value`);
      expect(value.includes("\n"), `${label}.value should be readable markdown`).toBe(true);
      for (const key of Object.keys(attributes)) {
        expect(key, `${label}: unexpected markdown attribute ${key}`).toBe("value");
      }
      continue;
    }

    expect(typeof item.id, `${label}: id must be a string`).toBe("string");
    const id = String(item.id);
    expect(id, `${label}: id must be kebab-case`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(ids.has(id), `${file}: duplicate field id ${id}`).toBe(false);
    ids.add(id);

    expectGreekCopy(attributes.label, `${label}.label`);
    if (attributes.description !== undefined) {
      expectGreekCopy(attributes.description, `${label}.description`);
    }
    if (attributes.placeholder !== undefined) {
      expectNonEmptyString(attributes.placeholder, `${label}.placeholder`);
    }
    for (const key of Object.keys(attributes)) {
      expect(
        ALLOWED_ATTRIBUTE_KEYS[type]?.has(key),
        `${label}: unexpected attribute ${key} for ${type}`,
      ).toBe(true);
    }

    const validations = validationsOf(item);
    for (const key of Object.keys(validations)) {
      expect(key, `${label}: unsupported validation key ${key}`).toBe("required");
    }
    if (validations.required !== undefined) {
      expect(typeof validations.required, `${label}.required must be boolean`).toBe("boolean");
      if (validations.required === true) hasRequiredField = true;
    }

    if (type === "checkboxes") {
      checkboxItems += 1;
      expect(Array.isArray(attributes.options), `${label}: checkboxes need options`).toBe(true);
      const options = attributes.options as unknown[];
      expect(options.length, `${label}: checkboxes need options`).toBeGreaterThan(0);
      for (const [optionIndex, option] of options.entries()) {
        const optionLabel = `${label}.options[${optionIndex}]`;
        expect(isRecord(option), `${optionLabel} must be a mapping`).toBe(true);
        const optionRecord = option as JsonRecord;
        for (const key of Object.keys(optionRecord)) {
          expect(["label", "required"].includes(key), `${optionLabel}: unknown key ${key}`).toBe(true);
        }
        expectGreekCopy(optionRecord.label, `${optionLabel}.label`);
        expect(optionRecord.required, `${optionLabel}.required must be true`).toBe(true);
      }
    }

    if (type === "dropdown") {
      expect(Array.isArray(attributes.options), `${label}: dropdown needs options`).toBe(true);
      const options = attributes.options as unknown[];
      expect(options.length, `${label}: dropdown needs options`).toBeGreaterThan(0);
      for (const option of options) {
        expectNonEmptyString(option, `${label}.options`);
      }
      if (attributes.multiple !== undefined) {
        expect(typeof attributes.multiple, `${label}.multiple must be boolean`).toBe("boolean");
      }
    }
  }

  expect(hasRequiredField, `${file}: must require at least one field`).toBe(true);
  expect(checkboxItems, `${file}: must include a checklist`).toBeGreaterThan(0);
}

describe("GitHub issue form YAML hygiene", () => {
  const yamlFiles = readdirSync(TEMPLATE_DIR)
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort();

  test("expected templates exist and every YAML file parses cleanly", () => {
    expect(yamlFiles).toEqual(expect.arrayContaining(["bug-report.yml", "config.yml", "game-request.yml"]));
    for (const file of yamlFiles) {
      loadYaml(join(TEMPLATE_DIR, file), file);
    }
  });

  test("every issue form follows the supported GitHub form schema and labels", () => {
    const forms = yamlFiles.filter((file) => file !== "config.yml");
    expect(forms.length).toBeGreaterThanOrEqual(2);
    const titles = new Set<string>();
    for (const file of forms) {
      const { raw, data } = loadYaml(join(TEMPLATE_DIR, file), file);
      validateIssueForm(file, data);
      expectValidLinks(raw, file);
      const title = String(data.title);
      expect(titles.has(title), `duplicate issue title prefix: ${title}`).toBe(false);
      titles.add(title);
    }
  });
});

describe("issue template config", () => {
  test("keeps blank issues enabled and links to the real GitHub game-request form", () => {
    const { raw, data } = loadYaml(join(TEMPLATE_DIR, "config.yml"), "config.yml");
    expect(Object.keys(data).sort()).toEqual(["blank_issues_enabled", "contact_links"]);
    expect(data.blank_issues_enabled).toBe(true);
    expect(Array.isArray(data.contact_links)).toBe(true);
    const links = (data.contact_links as unknown[]).filter(isRecord);
    expect(links.length).toBeGreaterThan(0);
    for (const [index, link] of links.entries()) {
      const label = `config.yml contact_links[${index}]`;
      for (const key of Object.keys(link)) {
        expect(["name", "url", "about"].includes(key), `${label}: unknown key ${key}`).toBe(true);
      }
      expectGreekCopy(link.name, `${label}.name`);
      expectGreekCopy(link.about, `${label}.about`);
      const rawUrl = expectNonEmptyString(link.url, `${label}.url`);
      const url = new URL(rawUrl);
      expect(url.protocol).toBe("https:");
      expect(`${url.origin}${url.pathname}`).toBe(`${DEFAULT_GITHUB_URL}/issues/new`);
      expect(url.searchParams.get("template")).toBe(ISSUE_TEMPLATE_FILE);
      expect(existsSync(join(TEMPLATE_DIR, ISSUE_TEMPLATE_FILE))).toBe(true);
    }
    expectValidLinks(raw, "config.yml");
  });
});

describe("game-request issue form matches the website request flow", () => {
  const { data } = loadYaml(join(TEMPLATE_DIR, ISSUE_TEMPLATE_FILE), ISSUE_TEMPLATE_FILE);
  const byId = fieldsById(data);
  const markdown = (data.body as unknown[])
    .filter(isRecord)
    .filter((item) => item.type === "markdown")
    .map((item) => String(attributesOf(item).value))
    .join("\n");

  test("uses the website title prefix, label, field labels and limits", () => {
    expect(data.title).toBe(ISSUE_TITLE_PREFIX);
    expect(data.labels).toContain("game-request");

    const titleField = byId.get("game-title");
    expect(titleField?.type).toBe("input");
    expect(attributesOf(titleField).label).toBe("Τίτλος παιχνιδιού");
    expect(validationsOf(titleField).required).toBe(true);
    expect(String(attributesOf(titleField).description)).toContain(String(MAX_TITLE_LENGTH));
    expect(String(attributesOf(titleField).placeholder)).toContain("Batman: Arkham Asylum");

    const steamField = byId.get("steam-link");
    expect(steamField?.type).toBe("input");
    expect(attributesOf(steamField).label).toBe("Σύνδεσμος Steam");
    expect(validationsOf(steamField).required).toBe(true);
    expect(String(attributesOf(steamField).description)).toContain("https://store.steampowered.com/app/");
    expect(String(attributesOf(steamField).placeholder)).toContain("https://store.steampowered.com/app/");

    const notesField = byId.get("notes");
    expect(notesField?.type).toBe("textarea");
    expect(String(attributesOf(notesField).label)).toContain("Σημειώσεις");
    expect(validationsOf(notesField).required).toBe(false);
    expect(String(attributesOf(notesField).description)).toContain(String(MAX_NOTES_LENGTH));
  });

  test("checklist mirrors all website eligibility items", () => {
    const eligibility = byId.get("eligibility");
    expect(eligibility?.type).toBe("checkboxes");
    const options = (attributesOf(eligibility).options as unknown[]).filter(isRecord);
    expect(options.length).toBeGreaterThanOrEqual(9);
    for (const option of options) {
      expect(option.required).toBe(true);
    }
    const checklist = options.map((option) => String(option.label)).join("\n");
    for (const phrase of [
      "δεν είναι ήδη στη λίστα των υποστηριζόμενων",
      "νόμιμα στο Steam",
      "μπορεί τεχνικά να αλλαχθεί",
      "δεν υπάρχει ήδη ελληνική μετάφραση",
      "παιχνίδι PC για έναν παίκτη",
      "Κατά προτίμηση κυκλοφορεί στο Steam",
      "αποκλειστικά online",
      "anti-cheat",
      "πρόταση, όχι υπόσχεση",
    ]) {
      expect(checklist, `missing eligibility item: ${phrase}`).toContain(phrase);
    }
    expect(checklist).toContain("χρόνο");
  });

  test("intro states honest limits, privacy, and links to supported games/safety", () => {
    expect(markdown).toContain("Η μετάφραση αφορά μόνο κείμενο");
    expect(markdown).toContain("αγγλική φωνή μένει αγγλική");
    expect(markdown).toContain("πρόταση, όχι υπόσχεση");
    expect(markdown).toContain("δημόσιο");
    expect(markdown).toContain("προσωπικά δεδομένα");
    expect(markdown).toContain("https://ellinify.remiservices.uk/games/");
    expect(markdown).toContain("https://ellinify.remiservices.uk/safety/");
  });
});

describe("bug-report issue form", () => {
  const { data } = loadYaml(join(TEMPLATE_DIR, "bug-report.yml"), "bug-report.yml");
  const byId = fieldsById(data);

  test("collects app version, platform, repro steps, and safety impact", () => {
    expect(data.labels).toContain("bug");
    expect(validationsOf(byId.get("version")).required).toBe(true);
    expect(validationsOf(byId.get("what-happened")).required).toBe(true);
    expect(validationsOf(byId.get("steps")).required).toBe(true);
    expect(validationsOf(byId.get("safety-impact")).required).toBe(true);
    expect(validationsOf(byId.get("game")).required).toBe(false);
    expect(validationsOf(byId.get("logs")).required).toBe(false);

    const platforms = attributesOf(byId.get("platform")).options as unknown[];
    expect(platforms).toEqual(expect.arrayContaining(["Windows", "Linux (AppImage)"]));
    const impact = attributesOf(byId.get("safety-impact")).options as unknown[];
    expect(impact).toContain("Δεν ξέρω");
    expect(impact).toEqual(expect.arrayContaining(["Όχι"]));
  });

  test("redirects vulnerabilities privately and requires privacy/safety confirmations", () => {
    const markdown = (data.body as unknown[])
      .filter(isRecord)
      .filter((item) => item.type === "markdown")
      .map((item) => String(attributesOf(item).value))
      .join("\n");
    expect(markdown).toContain("SECURITY.md");
    expect(markdown).toContain("https://github.com/RemiZlatinis/ellinify/security/advisories/new");
    expect(markdown).toContain("προσωπικά δεδομένα");

    const checks = byId.get("checks");
    expect(checks?.type).toBe("checkboxes");
    const options = (attributesOf(checks).options as unknown[]).filter(isRecord);
    expect(options.length).toBeGreaterThanOrEqual(4);
    const checklist = options.map((option) => String(option.label)).join("\n");
    expect(checklist).toContain("πιο πρόσφατη έκδοση");
    expect(checklist).toContain("ευπάθεια ασφάλειας");
    expect(checklist).toContain("προσωπικά δεδομένα");
    for (const option of options) {
      expect(option.required).toBe(true);
    }
  });
});

describe("pull request template", () => {
  const raw = readFileSync(PR_TEMPLATE_PATH, "utf8");

  test("has the required sections and markdown checklist formatting", () => {
    expect(raw.includes("\t")).toBe(false);
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw).not.toContain("ellinify.example");
    for (const heading of ["## Summary", "## Type of change", "## Safety", "## Tests and evidence"]) {
      expect(raw).toContain(heading);
    }
    const checkboxes = raw.match(/^- \[ \] /gm) ?? [];
    expect(checkboxes.length).toBeGreaterThanOrEqual(15);
    expectValidLinks(raw, "PULL_REQUEST_TEMPLATE.md");
  });

  test("covers contribution rules, safety invariants, Greek copy, and catalog provenance", () => {
    for (const needle of [
      "CONTRIBUTING.md",
      "AGENTS.md",
      "PLAN.md",
      "docs/contracts.md",
      "backup + manifest",
      "atomic",
      "SHA-256",
      "zip-slip",
      "byte-identical restore",
      "`partial`",
      "x64/default.archcfg",
      "No real Steam/game directories",
      "secrets",
      "personal data",
      "temp dirs and fake fixtures",
      "`dist/`",
      "`node_modules/`",
      "`target/`",
      "`website/dist/`",
      "`website/public/catalog/`",
      "`website/public/downloads/`",
      "`website/src/generated/`",
      "`catalog/payloads/*.zip`",
      "docs/ux-copy.md",
      "monotonic Greek",
      "«εσύ»",
      "«»",
      "English voice stays",
      "docs/catalog-authoring.md",
      "provenance",
      "compatible licenses",
      "credits/third-party notices",
      "versioned archive names",
      "read-only legacy repo / mod repo checkouts",
    ]) {
      expect(raw, `PR template missing: ${needle}`).toContain(needle);
    }
    for (const docPath of [
      "AGENTS.md",
      "CONTRIBUTING.md",
      "PLAN.md",
      "docs/contracts.md",
      "docs/ux-copy.md",
      "docs/catalog-authoring.md",
    ]) {
      expect(existsSync(join(ROOT, docPath)), `missing referenced doc: ${docPath}`).toBe(true);
    }
  });

  test("requires real test evidence for every relevant layer and honest limitations", () => {
    for (const needle of [
      "bun run check",
      "cargo test --workspace --locked",
      "bun run typecheck",
      "bun run test:ui",
      "bun run build:web",
      "bun run test:scripts",
      "bun test scripts/ci",
      "bun run payloads:verify",
      "bun run catalog:validate",
      "bun run site:test",
      "bun run scripts/release/verify_rc.ts",
      "evidence/",
      "Not verified / limitations",
      "state honestly what could not be verified",
    ]) {
      expect(raw, `PR template missing evidence item: ${needle}`).toContain(needle);
    }

    const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    const scripts = packageJson.scripts ?? {};
    for (const match of raw.matchAll(/`bun run ([a-zA-Z0-9:_-]+)(?=[ `,])/g)) {
      const script = match[1] ?? "";
      expect(typeof scripts[script], `PR template references unknown script: ${script}`).toBe("string");
    }
    expect(existsSync(join(ROOT, "scripts", "release", "verify_rc.ts"))).toBe(true);
    expect(existsSync(join(ROOT, "evidence"))).toBe(true);
  });
});
