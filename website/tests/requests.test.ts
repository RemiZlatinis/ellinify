import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  DEFAULT_GITHUB_URL,
  EMPTY_NOTES_FALLBACK,
  ISSUE_TITLE_PREFIX,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  REQUEST_ERRORS,
  buildIssueBody,
  buildIssueTemplateUrl,
  buildIssueText,
  buildIssueTitle,
  buildIssueUrl,
  isValidSteamUrl,
  validateRequestForm,
} from "../src/scripts/requests.ts";
import {
  classifyHref,
  extractHtmlLinks,
  extractHtmlMeta,
  resolveBuiltTarget,
  verifySite,
} from "../scripts/verify_site.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const repoRoot = resolve(websiteRoot, "..");
const readWebsite = (rel: string) => readFileSync(join(websiteRoot, rel), "utf8");
const readRepo = (rel: string) => readFileSync(join(repoRoot, rel), "utf8");

const validInput = {
  gameTitle: "Batman: Arkham Asylum",
  steamUrl: "https://store.steampowered.com/app/2100/Batman_Arkham_Asylum_Game_of_the_Year_Edition/",
  notes: "Έκδοση GOTY, μεγάλο κείμενο.",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

describe("validateRequestForm", () => {
  test("accepts a valid request and normalizes whitespace", () => {
    const result = validateRequestForm({
      gameTitle: "  Batman:   Arkham Asylum  ",
      steamUrl: "  https://store.steampowered.com/app/2100/  ",
      notes: "  Σημείωση\r\nγραμμή  ",
    });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.normalized.gameTitle).toBe("Batman: Arkham Asylum");
    expect(result.normalized.steamUrl).toBe("https://store.steampowered.com/app/2100/");
    expect(result.normalized.notes).toBe("Σημείωση\nγραμμή");
  });

  test("reports required Greek errors when fields are empty", () => {
    const result = validateRequestForm({ gameTitle: "   ", steamUrl: "", notes: "" });
    expect(result.ok).toBe(false);
    expect(result.errors.gameTitle).toBe("Γράψε τον τίτλο του παιχνιδιού.");
    expect(result.errors.steamUrl).toBe("Βάλε σύνδεσμο Steam για το παιχνίδι.");
    expect(result.errors.notes).toBeUndefined();
    expect(REQUEST_ERRORS.gameTitleRequired).toBe("Γράψε τον τίτλο του παιχνιδιού.");
    expect(REQUEST_ERRORS.steamUrlRequired).toBe("Βάλε σύνδεσμο Steam για το παιχνίδι.");
  });

  test("enforces title minimum and maximum length", () => {
    const short = validateRequestForm({ ...validInput, gameTitle: "A" });
    expect(short.ok).toBe(false);
    expect(short.errors.gameTitle).toBe(REQUEST_ERRORS.gameTitleTooShort);

    const min = validateRequestForm({ ...validInput, gameTitle: "Ab" });
    expect(min.ok).toBe(true);

    const long = validateRequestForm({
      ...validInput,
      gameTitle: "Α".repeat(MAX_TITLE_LENGTH + 1),
    });
    expect(long.ok).toBe(false);
    expect(long.errors.gameTitle).toBe(REQUEST_ERRORS.gameTitleTooLong);

    const max = validateRequestForm({
      ...validInput,
      gameTitle: "Α".repeat(MAX_TITLE_LENGTH),
    });
    expect(max.ok).toBe(true);
  });

  test("rejects invalid Steam links with Greek message", () => {
    const invalid = [
      "not a url",
      "https://example.com/app/2100",
      "ftp://store.steampowered.com/app/2100",
      "https://store.steampowered.com.evil.com/app/2100",
      "https://notsteampowered.com/app/2100",
      "http://store.steampowered.com/app/241930",
      "https://store.steampowered.com/",
      "https://user:pass@store.steampowered.com/app/2100",
      "javascript:alert(1)",
      "https://store.steampowered.com/app/2100 with spaces",
    ];
    for (const steamUrl of invalid) {
      const result = validateRequestForm({ ...validInput, steamUrl });
      expect(result.ok).toBe(false);
      expect(result.errors.steamUrl).toBe(REQUEST_ERRORS.steamUrlInvalid);
    }
  });

  test("accepts Steam store URL variants", () => {
    const valid = [
      "https://store.steampowered.com/app/241930/",
      "https://store.steampowered.com/app/241930/Middle-earth_Shadow_of_Mordor/?l=greek",
      "https://steampowered.com/app/241930",
      "https://STORE.STEAMPOWERED.COM/app/241930",
    ];
    for (const steamUrl of valid) {
      expect(isValidSteamUrl(steamUrl)).toBe(true);
      expect(validateRequestForm({ ...validInput, steamUrl }).ok).toBe(true);
    }
  });

  test("enforces notes maximum length", () => {
    const max = validateRequestForm({
      ...validInput,
      notes: "α".repeat(MAX_NOTES_LENGTH),
    });
    expect(max.ok).toBe(true);

    const tooLong = validateRequestForm({
      ...validInput,
      notes: "α".repeat(MAX_NOTES_LENGTH + 1),
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.errors.notes).toBe(
      "Οι σημειώσεις είναι πολύ μεγάλες. Κράτα τις κάτω από 1000 χαρακτήρες.",
    );
  });
});

describe("issue body, title and URL builders", () => {
  test("builds title with the Greek prefix", () => {
    expect(ISSUE_TITLE_PREFIX).toBe("Αίτημα μετάφρασης: ");
    expect(buildIssueTitle(validInput)).toBe("Αίτημα μετάφρασης: Batman: Arkham Asylum");
    expect(buildIssueTitle({ ...validInput, gameTitle: "  A\nB  " })).toBe("Αίτημα μετάφρασης: A B");
  });

  test("builds the issue body matching the copy deck", () => {
    const body = buildIssueBody(validInput);
    expect(body).toContain("### Παιχνίδι\nBatman: Arkham Asylum");
    expect(body).toContain(`### Σύνδεσμος Steam\n${validInput.steamUrl}`);
    expect(body).toContain("### Σημειώσεις\nΈκδοση GOTY, μεγάλο κείμενο.");
    expect(body).toContain("### Έλεγχοι πριν την αποστολή");
    expect(body).toContain("- [ ] Δεν είναι ήδη στη λίστα των υποστηριζόμενων");
    expect(body).toContain("- [ ] Το έχω νόμιμα στο Steam");
    expect(body).toContain("- [ ] Έψαξα και δεν υπάρχει ήδη ελληνική μετάφραση");
  });

  test("uses the fallback text when notes are empty", () => {
    const body = buildIssueBody({ ...validInput, notes: "   " });
    expect(EMPTY_NOTES_FALLBACK).toBe("(κανένα σχόλιο)");
    expect(body).toContain(`### Σημειώσεις\n${EMPTY_NOTES_FALLBACK}\n`);
  });

  test("buildIssueText includes title and body", () => {
    expect(buildIssueText(validInput)).toBe(
      `${buildIssueTitle(validInput)}\n\n${buildIssueBody(validInput)}`,
    );
  });

  test("buildIssueTemplateUrl points at the issue form", () => {
    expect(buildIssueTemplateUrl()).toBe(
      `${DEFAULT_GITHUB_URL}/issues/new?template=game-request.yml`,
    );
    expect(buildIssueTemplateUrl({ githubUrl: "https://github.com/acme/repo/" })).toBe(
      "https://github.com/acme/repo/issues/new?template=game-request.yml",
    );
  });

  test("buildIssueUrl builds a prefilled new issue URL without template param", () => {
    const url = buildIssueUrl(validInput);
    expect(url.startsWith(`${DEFAULT_GITHUB_URL}/issues/new?`)).toBe(true);
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/RemiZlatinis/ellinify/issues/new");
    expect(parsed.searchParams.get("title")).toBe(buildIssueTitle(validInput));
    expect(parsed.searchParams.get("body")).toBe(buildIssueBody(validInput));
    expect(parsed.searchParams.has("template")).toBe(false);
    expect(parsed.searchParams.getAll("title")).toHaveLength(1);
    expect(parsed.searchParams.getAll("body")).toHaveLength(1);
    expect(parsed.hash).toBe("");
  });

  test("buildIssueUrl encodes special characters and Unicode safely", () => {
    const tricky = {
      gameTitle: "Game: Άσυλο & \"εισαγωγικά\" 100% #1?",
      steamUrl: "https://store.steampowered.com/app/2100/?utm=a&b=c#section",
      notes: "Γραμμή 1 & 2\n+ plus = equals\n`code` <script>alert(1)</script>",
    };
    const url = buildIssueUrl(tricky, { githubUrl: "https://github.com/acme/repo" });
    expect(url).not.toContain("template=");
    expect(url).not.toContain("\n");
    expect(url).not.toContain("<script>");
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://github.com");
    expect(parsed.pathname).toBe("/acme/repo/issues/new");
    expect(parsed.searchParams.get("title")).toBe(buildIssueTitle(tricky));
    expect(parsed.searchParams.get("body")).toBe(buildIssueBody(tricky));
    expect(parsed.searchParams.getAll("title")).toHaveLength(1);
    expect(parsed.searchParams.getAll("body")).toHaveLength(1);
    expect(parsed.searchParams.get("body")).toContain("Γραμμή 1 & 2");
    expect(parsed.searchParams.get("body")).toContain("<script>alert(1)</script>");
  });

  test("does not allow extra query params when title contains query syntax", () => {
    const url = buildIssueUrl({
      ...validInput,
      gameTitle: "Foo&title=Injected&body=injected#frag",
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.getAll("title")).toHaveLength(1);
    expect(parsed.searchParams.getAll("body")).toHaveLength(1);
    expect(parsed.searchParams.has("title=Injected")).toBe(false);
    expect(parsed.hash).toBe("");
  });
});

describe("requests page source files", () => {
  test("requests.astro uses BaseLayout, checklist and no-backend promise note", () => {
    const page = readWebsite("src/pages/requests.astro");
    expect(page).toContain("BaseLayout");
    expect(page).toContain("RequestForm");
    expect(page).toContain("Ζήτα ένα παιχνίδι");
    expect(page).toContain("Δεν υπόσχεται κάθε αίτημα");
    expect(page).toContain("Το παιχνίδι δεν είναι ήδη στη λίστα των υποστηριζόμενων.");
    expect(page).toContain("Το έχεις νόμιμα στο Steam και υπάρχει σελίδα του παιχνιδιού εκεί.");
    expect(page).toContain("Το κείμενο του παιχνιδιού μπορεί τεχνικά να αλλαχθεί.");
    expect(page).toContain("Έχεις ψάξει και δεν υπάρχει ήδη ελληνική μετάφραση για αυτό.");
    expect(page).toContain("Καταλαβαίνεις ότι το αίτημα είναι πρόταση, όχι υπόσχεση.");
    expect(page).toContain("Η μετάφραση αφορά μόνο κείμενο");
    expect(page).toContain("η αγγλική φωνή μένει αγγλική");
    expect(page).toContain("buildIssueTemplateUrl");
    expect(page).not.toContain("dangerouslySetInnerHTML");
  });

  test("RequestForm.astro has accessible fields, fallback link and helper wiring", () => {
    const form = readWebsite("src/components/RequestForm.astro");
    const formBehavior = readWebsite("src/scripts/request-form.ts");
    expect(form).toContain("<form");
    expect(form).toContain('name="gameTitle"');
    expect(form).toContain('name="steamUrl"');
    expect(form).toContain('name="notes"');
    expect(form).toContain('<label for="request-game-title">Τίτλος παιχνιδιού</label>');
    expect(form).toContain('<label for="request-steam-url">Σύνδεσμος Steam</label>');
    expect(form).toContain('<label for="request-notes">Σημειώσεις (προαιρετικό)</label>');
    expect(form).toContain("aria-live=\"polite\"");
    expect(form).toContain("aria-describedby");
    expect(form).toContain("readonly");
    expect(form).toContain("<noscript>");
    expect(form).toContain("Άνοιγμα αιτήματος στο GitHub");
    expect(form).toContain("Αντιγραφή κειμένου");
    expect(form).toContain("Το αίτημα γίνεται δημόσιο θέμα στο GitHub");
    expect(form).toContain("buildIssueTemplateUrl");
    expect(formBehavior).toContain("buildIssueUrl");
    expect(formBehavior).toContain("buildIssueText");
    expect(formBehavior).toContain("validateRequestForm");
    expect(formBehavior).toContain("navigator.clipboard");
    expect(form).not.toContain("innerHTML =");
  });
});

describe("GitHub issue templates", () => {
  test("game-request.yml parses as a valid GitHub issue form", () => {
    const text = readRepo(".github/ISSUE_TEMPLATE/game-request.yml");
    const doc = parseYaml(text) as unknown;
    expect(isRecord(doc)).toBe(true);
    const form = doc as Record<string, unknown>;
    expect(typeof form.name).toBe("string");
    expect(String(form.name).length).toBeGreaterThan(0);
    expect(typeof form.description).toBe("string");
    expect(String(form.description).length).toBeGreaterThan(0);
    expect(form.title).toBe("Αίτημα μετάφρασης: ");
    expect(Array.isArray(form.labels)).toBe(true);
    expect(form.labels).toContain("game-request");
    expect(Array.isArray(form.body)).toBe(true);

    const body = form.body as unknown[];
    const items = body.filter(isRecord);
    const byId = new Map<string, Record<string, unknown>>();
    for (const item of items) {
      if (typeof item.id === "string") byId.set(item.id, item);
    }

    const titleField = byId.get("game-title");
    expect(titleField?.type).toBe("input");
    expect(isRecord(titleField?.attributes)).toBe(true);
    expect((titleField?.attributes as Record<string, unknown>).label).toBe("Τίτλος παιχνιδιού");
    expect(isRecord(titleField?.validations)).toBe(true);
    expect((titleField?.validations as Record<string, unknown>).required).toBe(true);

    const steamField = byId.get("steam-link");
    expect(steamField?.type).toBe("input");
    expect((steamField?.attributes as Record<string, unknown>).label).toBe("Σύνδεσμος Steam");
    expect(String((steamField?.attributes as Record<string, unknown>).placeholder)).toContain(
      "store.steampowered.com",
    );
    expect((steamField?.validations as Record<string, unknown>).required).toBe(true);

    const notesField = byId.get("notes");
    expect(notesField?.type).toBe("textarea");
    expect(String((notesField?.attributes as Record<string, unknown>).label)).toContain("Σημειώσεις");
    expect((notesField?.validations as Record<string, unknown>)?.required).toBe(false);

    const checks = byId.get("eligibility");
    expect(checks?.type).toBe("checkboxes");
    const options = (checks?.attributes as Record<string, unknown>)?.options;
    expect(Array.isArray(options)).toBe(true);
    const optionList = (options as unknown[]).filter(isRecord);
    expect(optionList.length).toBeGreaterThanOrEqual(4);
    for (const option of optionList) {
      expect(typeof option.label).toBe("string");
      expect(option.required).toBe(true);
      expect(/[\u0370-\u03ff]/u.test(String(option.label))).toBe(true);
    }

    for (const item of items) {
      if (item.validations !== undefined) {
        expect(isRecord(item.validations)).toBe(true);
        for (const key of Object.keys(item.validations as Record<string, unknown>)) {
          expect(["required", "isRequired"]).toContain(key);
        }
      }
      if (typeof item.type === "string") {
        expect(["markdown", "input", "textarea", "dropdown", "checkboxes"]).toContain(item.type);
      }
    }
  });

  test("config.yml keeps blank issues enabled and links to the real GitHub request form", () => {
    const text = readRepo(".github/ISSUE_TEMPLATE/config.yml");
    const doc = parseYaml(text) as unknown;
    expect(isRecord(doc)).toBe(true);
    const cfg = doc as Record<string, unknown>;
    expect(cfg.blank_issues_enabled).toBe(true);
    expect(Array.isArray(cfg.contact_links)).toBe(true);
    const links = (cfg.contact_links as unknown[]).filter(isRecord);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(typeof link.name).toBe("string");
      expect(typeof link.about).toBe("string");
      expect(typeof link.url).toBe("string");
      const url = new URL(String(link.url));
      expect(url.protocol === "https:" || url.protocol === "http:").toBe(true);
      expect(url.origin).toBe("https://github.com");
      expect(url.pathname).toBe("/RemiZlatinis/ellinify/issues/new");
      expect(url.searchParams.get("template")).toBe("game-request.yml");
      expect(String(link.url)).not.toContain("ellinify.example");
    }
  });
});

describe("verify_site helpers", () => {
  test("extractHtmlLinks finds anchors, resources and skips canonical", () => {
    const html = `<!doctype html><html lang="el"><head>
      <link rel="canonical" href="https://ellinify.example/games/">
      <link rel="stylesheet" href="/_astro/app.css">
      <script src="/_astro/app.js"></script>
    </head><body>
      <a href="/safety/">Ασφάλεια</a>
      <a href="https://github.com/ellinify/ellinify">GitHub</a>
      <img src="/brand/logo.svg" alt="logo">
    </body></html>`;
    const links = extractHtmlLinks(html);
    expect(links.some((link) => link.tag === "link" && link.value === "/brand/logo.svg")).toBe(false);
    expect(links.find((link) => link.tag === "a" && link.value === "/safety/")).toMatchObject({
      resource: false,
      text: "Ασφάλεια",
    });
    expect(links.find((link) => link.tag === "link" && link.attribute === "href")).toMatchObject({
      value: "/_astro/app.css",
      resource: true,
    });
    expect(links.find((link) => link.tag === "script" && link.attribute === "src")).toMatchObject({
      value: "/_astro/app.js",
      resource: true,
    });
    expect(links.find((link) => link.tag === "img" && link.attribute === "src")).toMatchObject({
      value: "/brand/logo.svg",
      resource: true,
    });
    expect(links.some((link) => link.value === "https://ellinify.example/games/")).toBe(false);
  });

  test("classifyHref handles internal, external, fragments and dangerous schemes", () => {
    const origin = "https://ellinify.example";
    expect(classifyHref("/games/", "/").pathname).toBe("/games/");
    expect(classifyHref("about/", "/games/").pathname).toBe("/games/about/");
    expect(classifyHref("../safety/", "/games/").pathname).toBe("/safety/");
    expect(classifyHref("#main-content", "/requests/")).toMatchObject({
      kind: "internal",
      pathname: "/requests/",
      fragment: "main-content",
    });
    expect(classifyHref("https://ellinify.example/games/#top", "/", origin)).toMatchObject({
      kind: "internal",
      pathname: "/games/",
      fragment: "top",
    });
    expect(classifyHref("https://github.com/ellinify/ellinify", "/", origin).kind).toBe("external");
    expect(classifyHref("//cdn.example.com/x.js", "/", origin).kind).toBe("external");
    expect(classifyHref("mailto:test@example.com", "/").kind).toBe("ignored");
    expect(classifyHref("tel:+301234567890", "/").kind).toBe("ignored");
    expect(classifyHref("javascript:alert(1)", "/").kind).toBe("dangerous");
    expect(classifyHref("data:text/html,hi", "/").kind).toBe("dangerous");
    expect(classifyHref("   ", "/").kind).toBe("empty");
  });

  test("resolveBuiltTarget maps routes, extensions and guards the dist root", () => {
    const base = mkdtempSync(join(tmpdir(), "ellinify-verify-"));
    const dist = join(base, "dist");
    try {
      mkdirSync(join(dist, "games"), { recursive: true });
      mkdirSync(join(dist, "brand"), { recursive: true });
      writeFileSync(join(base, "secret.txt"), "secret");
      writeFileSync(join(dist, "index.html"), "<html></html>");
      writeFileSync(join(dist, "games", "index.html"), "<html></html>");
      writeFileSync(join(dist, "404.html"), "<html></html>");
      writeFileSync(join(dist, "about.html"), "<html></html>");
      writeFileSync(join(dist, "brand", "logo.svg"), "<svg></svg>");

      expect(resolveBuiltTarget(dist, "/")).toBe(join(dist, "index.html"));
      expect(resolveBuiltTarget(dist, "/games/")).toBe(join(dist, "games", "index.html"));
      expect(resolveBuiltTarget(dist, "/games")).toBe(join(dist, "games", "index.html"));
      expect(resolveBuiltTarget(dist, "/404")).toBe(join(dist, "404.html"));
      expect(resolveBuiltTarget(dist, "/about")).toBe(join(dist, "about.html"));
      expect(resolveBuiltTarget(dist, "/brand/logo.svg")).toBe(join(dist, "brand", "logo.svg"));
      expect(resolveBuiltTarget(dist, "/brand/%6Cogo.svg")).toBe(join(dist, "brand", "logo.svg"));
      expect(resolveBuiltTarget(dist, "/missing/")).toBeNull();
      expect(resolveBuiltTarget(dist, "/../secret.txt")).toBeNull();
      expect(resolveBuiltTarget(dist, "/%2e%2e/secret.txt")).toBeNull();
      expect(resolveBuiltTarget(dist, "/%E0%A4%A")).toBeNull();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("extractHtmlMeta reads layout metadata and landmarks", () => {
    const html = `<!doctype html><html lang="el"><head>
      <title>Ζήτα ένα παιχνίδι — Ellinify</title>
      <meta name="description" content="Περιγραφή">
      <link rel="canonical" href="https://ellinify.example/requests/">
      <meta property="og:image" content="https://ellinify.example/brand/og-image.png">
      <meta property="og:title" content="Ζήτα ένα παιχνίδι — Ellinify">
    </head><body>
      <a class="skip-link" href="#main-content">Μετάβαση</a>
      <header></header>
      <main id="main-content"><h1>Ζήτα ένα παιχνίδι</h1></main>
      <footer></footer>
    </body></html>`;
    const meta = extractHtmlMeta(html);
    expect(meta.lang).toBe("el");
    expect(meta.title).toBe("Ζήτα ένα παιχνίδι — Ellinify");
    expect(meta.description).toBe("Περιγραφή");
    expect(meta.canonical).toBe("https://ellinify.example/requests/");
    expect(meta.ogImage).toBe("https://ellinify.example/brand/og-image.png");
    expect(meta.skipHref).toBe("#main-content");
    expect(meta.mainId).toBe("main-content");
    expect(meta.hasMain && meta.hasHeader && meta.hasFooter).toBe(true);
    expect(meta.bodyText).toContain("Ζήτα ένα παιχνίδι");
  });

  test("verifySite reports missing pages and catalog for an empty dist", () => {
    const temp = mkdtempSync(join(tmpdir(), "ellinify-verify-empty-"));
    try {
      const report = verifySite({ distDir: temp, repoRoot: temp });
      expect(report.ok).toBe(false);
      expect(report.errors.length).toBeGreaterThan(0);
      expect(report.errors.join("\n")).toContain("index.html");
      expect(report.errors.join("\n")).toContain("catalog/v1/catalog.json");
      expect(report.summary.errors).toBe(report.errors.length);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
