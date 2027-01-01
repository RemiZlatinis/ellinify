import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";
import {
  AUR_PACKAGE_URL,
  CONTACT_EMAIL,
  GITHUB_URL,
  LICENSE_URL,
  LINUX_DEB_DOWNLOAD_URL,
  LINUX_DOWNLOAD_URL,
  NAV_ITEMS,
  RELEASES_URL,
  SHA256SUMS_URL,
  WINDOWS_DOWNLOAD_URL,
} from "../src/config.ts";
import {
  DOWNLOAD_CTA,
  EXTERNAL_LINKS,
  ROUTES,
  type FaqItem,
} from "../src/content/site.ts";
import { DOWNLOAD_COPY, DOWNLOAD_PAGE } from "../src/content/download.ts";
import { detectPlatform } from "../src/scripts/download.ts";
import {
  CREATOR_COPY,
  HOME_FAQ,
  HOME_GAMES_COPY,
  HOME_HERO,
  HOW_COPY,
  HOW_STEPS,
  SAFETY_HIGHLIGHTS,
  REQUEST_TEASER,
} from "../src/content/home.ts";
import {
  SAFETY_FAQ,
  SAFETY_INTRO,
  SAFETY_SECTIONS,
} from "../src/content/safety.ts";
import {
  CATALOG,
  GAMES_PAGE_COPY,
  GAME_EDITORIAL,
  formatGreekDate,
  formatSizeMb,
  getGames,
} from "../src/content/games.ts";
import {
  CREDITS_INTRO,
  DISCLAIMER,
  FONT_CREDITS,
  LOCALIZATION_CREDITS,
  PROJECT_CREDITS,
  SOFTWARE_CREDITS,
} from "../src/content/credits.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(websiteRoot, rel), "utf8");

const PAGE_FILES = [
  "src/pages/index.astro",
  "src/pages/games.astro",
  "src/pages/download.astro",
  "src/pages/safety.astro",
  "src/pages/credits.astro",
  "src/pages/404.astro",
] as const;

const BUILT_PAGES = [
  "dist/index.html",
  "dist/games/index.html",
  "dist/download/index.html",
  "dist/safety/index.html",
  "dist/credits/index.html",
  "dist/404.html",
] as const;

const PLACEHOLDER_PATTERN = /lorem ipsum|replace_me|todo_domain|\bTODO\b|TBD/i;

describe("routes and configuration wiring", () => {
  test("content routes mirror the shared navigation with trailing slashes", () => {
    expect(ROUTES.home).toBe("/");
    expect(ROUTES.games).toBe("/games/");
    expect(ROUTES.download).toBe("/download/");
    expect(ROUTES.safety).toBe("/safety/");
    expect(ROUTES.requests).toBe("/requests/");
    expect(ROUTES.credits).toBe("/credits/");
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      ROUTES.home,
      ROUTES.games,
      ROUTES.safety,
      ROUTES.requests,
      ROUTES.credits,
    ]);

    const internalRoutes = Object.values(ROUTES);
    for (const route of internalRoutes) {
      expect(route.startsWith("/")).toBe(true);
      expect(route.endsWith("/")).toBe(true);
    }
  });

  test("external links use config values", () => {
    expect(EXTERNAL_LINKS.github).toBe(GITHUB_URL);
    expect(EXTERNAL_LINKS.license).toBe(LICENSE_URL);
    expect(EXTERNAL_LINKS.issues.startsWith(GITHUB_URL)).toBe(true);
    expect(EXTERNAL_LINKS.thirdPartyNotices.startsWith(GITHUB_URL)).toBe(true);
    expect(PROJECT_CREDITS.links.map((link) => link.href)).toContain(GITHUB_URL);
    expect(PROJECT_CREDITS.links.map((link) => link.href)).toContain(LICENSE_URL);
    expect(DISCLAIMER.issuesHref).toBe(EXTERNAL_LINKS.issues);
  });

  test("download selector offers Windows, AppImage, .deb and AUR with smart tabs", () => {
    const buttons = read("src/components/sections/DownloadButtons.astro");
    expect(buttons).toContain("LINUX_DOWNLOAD_URL");
    expect(buttons).toContain("WINDOWS_DOWNLOAD_URL");
    expect(buttons).toContain("LINUX_DEB_DOWNLOAD_URL");
    expect(buttons).toContain("AUR_PACKAGE_URL");
    expect(buttons).toContain("data-smart-download");
    expect(buttons).toContain('role="tablist"');
    expect(buttons).toContain('role="tabpanel"');
    expect(buttons).toContain('data-platform-tab="windows"');
    expect(buttons).toContain('data-platform-tab="linux"');
    expect(buttons).toContain("aria-selected");
    expect(buttons).toContain("download-note");
    expect(buttons).toContain("download-warning");
    expect(buttons).toContain("CONTACT_EMAIL");
    expect(buttons).not.toContain("σύντομα");
    expect(CONTACT_EMAIL).toBe("remizlatinis@gmail.com");
    expect(buttons).toContain('name="download"');
    expect(buttons).toContain('name="windows"');
    expect(DOWNLOAD_COPY.windows.button).toBe("Λήψη για Windows");
    expect(DOWNLOAD_COPY.linux.appImage.button).toBe("Λήψη για Linux");
    expect(DOWNLOAD_COPY.linux.deb.button).toBe("Λήψη .deb");
    expect(DOWNLOAD_COPY.linux.aur.button).toBe("AUR: ellinify-bin");
    expect(DOWNLOAD_COPY.linux.aur.command).toBe("yay -S ellinify-bin");
    expect(DOWNLOAD_COPY.warningBody).toContain("SmartScreen");
    expect(DOWNLOAD_COPY.note).toContain("Windows 10/11");
    expect(DOWNLOAD_COPY.note).toContain("Linux AppImage");
    expect(DOWNLOAD_COPY.note).toContain("Arch Linux (AUR)");
    expect(WINDOWS_DOWNLOAD_URL).toContain("https://");
    expect(LINUX_DOWNLOAD_URL).toContain("https://");
    expect(LINUX_DEB_DOWNLOAD_URL).toContain("Ellinify_0.1.8_amd64.deb");
    expect(WINDOWS_DOWNLOAD_URL).toContain("Ellinify_0.1.8_x64-setup.exe");
    expect(AUR_PACKAGE_URL).toBe("https://aur.archlinux.org/packages/ellinify-bin");
  });

  test("smart platform detection picks Windows/Linux and treats mobile/macOS as other", () => {
    expect(
      detectPlatform({
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        platform: "Win32",
        userAgentDataPlatform: "Windows",
      }),
    ).toBe("windows");
    expect(
      detectPlatform({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
        platform: "Linux x86_64",
        userAgentDataPlatform: "Linux",
      }),
    ).toBe("linux");
    expect(
      detectPlatform({
        userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)",
        platform: "Linux armv8l",
      }),
    ).toBe("other");
    expect(
      detectPlatform({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
      }),
    ).toBe("other");
    expect(detectPlatform({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64)" })).toBe("other");
    expect(detectPlatform({ userAgent: "Darwin/24.0" })).toBe("other");
    expect(detectPlatform({})).toBe("other");
  });
});

describe("Greek content modules", () => {
  test("home content covers steps, safety, request teaser and FAQ", () => {
    expect(HOME_HERO.title).toBe("Ελληνικά στα παιχνίδια σου.");
    expect(HOW_COPY.heading).toBe("Πώς δουλεύει");
    expect(HOME_HERO.pitch).toContain("Δύο στυλ");
    expect(HOME_HERO.pitch).toContain("Ασφαλής εγκατάσταση");
    expect(HOME_HERO.pitch).toContain("επαναφορά");
    expect(HOW_STEPS.map((step) => step.title)).toEqual([
      "Διάλεξε παιχνίδι",
      "Κατέβασε τη μετάφραση",
      "Εγκατάσταση με ασφάλεια",
    ]);
    expect(HOW_STEPS.map((step) => step.number)).toEqual(["01", "02", "03"]);
    expect(SAFETY_HIGHLIGHTS.heading).toBe("Ασφαλές και εύκολο");
    expect(SAFETY_HIGHLIGHTS.bullets.length).toBeGreaterThanOrEqual(4);
    expect(SAFETY_HIGHLIGHTS.bullets.join(" ")).toContain("byte με byte");
    expect(REQUEST_TEASER.heading).toContain("παιχνίδι");
    expect(HOME_GAMES_COPY.heading).toBe("Υποστηριζόμενα παιχνίδια");

    expect(HOME_FAQ).toHaveLength(7);
    for (const item of HOME_FAQ) {
      expect(item.question.length).toBeGreaterThan(5);
      expect(item.question.endsWith(";")).toBe(true);
      expect(item.answer.length).toBeGreaterThan(20);
    }
    const faqText = HOME_FAQ.map((item) => `${item.question} ${item.answer}`).join(" ");
    expect(faqText).toContain("μεταγλώττιση");
    expect(faqText).toContain("επαναφορά");
    expect(faqText).toContain("Steam");
    expect(faqText).toContain("λογαριασμός");
    expect(faqText).toContain("Αιτήματα");
    expect(HOME_HERO.pitch).toContain("Πλήρη ελληνικά");
    expect(HOME_HERO.pitch).toContain("Μόνο υπότιτλοι & διάλογοι");
    expect(faqText).toContain("στυλ μετάφρασης");
  });

  test("home hero subtitle and creator section are complete", () => {
    expect(HOME_HERO.previewSubtitle).toBe("Ελληνική μετάφραση κειμένων βιντεοπαιχνιδιών");
    expect(CREATOR_COPY.eyebrow).toBe("Ο δημιουργός");
    expect(CREATOR_COPY.heading).toContain("Remi");
    expect(CREATOR_COPY.quote).toContain("γρι αγγλικά");
    expect(CREATOR_COPY.quote).toContain("εμπόδιο");
    expect(CREATOR_COPY.imageAlt).toContain("Remi");
    expect(existsSync(join(websiteRoot, "public", CREATOR_COPY.image.slice(1)))).toBe(true);
  });

  test("safety content covers changes, backup, Steam verify, admin and privacy", () => {
    expect(SAFETY_INTRO.title).toBe("Ασφάλεια");
    const ids = SAFETY_SECTIONS.map((section) => section.id);
    expect(ids).toEqual([
      "what-changes",
      "translation-styles",
      "backup-restore",
      "steam-verify",
      "windows-admin",
      "manual-folder",
      "limits",
      "privacy",
    ]);

    const safetyText = SAFETY_SECTIONS.flatMap((section) => [
      section.heading,
      section.body ?? "",
      ...(section.bullets ?? []),
    ]).join(" ");
    expect(safetyText).toContain("el_overlay");
    expect(safetyText).toContain("x64/default.archcfg");
    expect(safetyText).toContain("_ellinify_backup");
    expect(safetyText).toContain("byte με byte");
    expect(safetyText).toContain("Επιδιόρθωση");
    expect(safetyText).toContain("διαχειριστή");
    expect(safetyText).toContain("Program Files");
    expect(safetyText).toContain("τηλεμετρία");
    expect(safetyText).toContain("MIT");
    expect(safetyText).toContain("Πλήρη ελληνικά");
    expect(safetyText).toContain("Μόνο υπότιτλοι & διάλογοι");

    expect(SAFETY_FAQ.length).toBeGreaterThanOrEqual(6);
    for (const item of SAFETY_FAQ) {
      expect(item.question.endsWith(";")).toBe(true);
      expect(item.answer.length).toBeGreaterThan(20);
    }
    const smartScreenFaq = SAFETY_FAQ.find((item) => item.question.includes("SmartScreen"));
    expect(smartScreenFaq).toBeDefined();
    expect(smartScreenFaq?.answer).toContain("Smart App Control");
    expect(smartScreenFaq?.answer).toContain(CONTACT_EMAIL);
  });

  test("content icons are all defined in Icon.astro", () => {
    const iconSource = read("src/components/Icon.astro");
    const defined = new Set(
      [...iconSource.matchAll(/^\s{2}"?([a-z-]+)"?:\s*\{/gm)].map((match) => match[1]),
    );
    const used = [
      ...HOME_HERO.previewItems.map((item) => item.icon),
      ...HOW_STEPS.map((step) => step.icon),
      ...SAFETY_SECTIONS.map((section) => section.icon),
      ...DOWNLOAD_PAGE.formats.map((format) => format.icon),
    ];
    for (const name of used) {
      expect(defined.has(name)).toBe(true);
    }
  });

  test("FAQ items are well-formed Greek copy", () => {
    const all: readonly FaqItem[] = [...HOME_FAQ, ...SAFETY_FAQ];
    for (const item of all) {
      expect(item.question.trim().length).toBeGreaterThan(5);
      expect(item.answer.trim().length).toBeGreaterThan(15);
      expect(item.question.includes("?")).toBe(false);
      expect(item.answer.includes("?")).toBe(false);
    }
  });
});

describe("game data from generated catalog", () => {
  const games = getGames();

  test("catalog exposes both supported games with versions and summaries", () => {
    expect(CATALOG.schema_version).toBe(1);
    expect(CATALOG.games).toHaveLength(2);
    expect(games.map((game) => game.id)).toEqual(["shadow-of-mordor-goty", "shadow-of-war"]);
    expect(games.map((game) => game.id)).toEqual(CATALOG.games.map((game) => game.id));

    const som = games.find((game) => game.id === "shadow-of-mordor-goty");
    const sow = games.find((game) => game.id === "shadow-of-war");
    expect(som).toBeDefined();
    expect(sow).toBeDefined();

    expect(som!.title).toBe("Middle-earth™: Shadow of Mordor™");
    expect(som!.titleEl).toBe("Middle-earth: Shadow of Mordor");
    expect(sow!.title).toBe("Middle-earth™: Shadow of War™");
    expect(sow!.titleEl).toBe("Middle-earth: Shadow of War");
    expect(som!.modVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(sow!.modVersion).toMatch(/^\d+\.\d+\.\d+$/);
    // The two language packs are versioned and released independently.
    expect(som!.summaryEl.length).toBeGreaterThan(10);
    expect(sow!.summaryEl.length).toBeGreaterThan(10);

    for (const game of games) {
      expect(game.title).not.toContain("Edition");
      expect(game.titleEl).not.toContain("Edition");
      expect(game.summaryEl).not.toContain("GOTY");
      expect(game.platformLabels).toEqual(["Windows", "Linux"]);
      expect(game.storeLabel).toBe("Steam");
      expect(game.modName).toBe("Ελληνικά (Κείμενο)");
      expect(game.notes.length).toBeGreaterThanOrEqual(4);
      expect(game.notes.join(" ")).toContain("αγγλική");
      expect(game.notes.join(" ")).toContain("επιβεβαιωθεί");
      expect(game.notes.join(" ")).toContain("όλες τις εκδόσεις");
      expect(game.editorial.highlights.join(" ")).toContain("όλες τις εκδόσεις");
      expect(game.configPath).toBe("x64/default.archcfg");
      expect(game.configLine).toBe("..\\el_overlay");
      expect(game.backupDir).toBe("_ellinify_backup");
      expect(game.releasedLabel).toContain(game.releasedAt.slice(0, 4));
      expect(game.changelog.length).toBeGreaterThanOrEqual(1);
      expect(game.editorial.limitations.length).toBeGreaterThanOrEqual(4);
      expect(game.editorial.whatChanges.length).toBe(3);
      expect(game.editorial.highlights.length).toBeGreaterThanOrEqual(2);
      expect(GAME_EDITORIAL[game.id]).toBe(game.editorial);
      expect(game.styles.map((style) => style.id)).toEqual(["full", "subtitles"]);
      expect(game.styles.map((style) => style.nameEl)).toEqual([
        "Πλήρη ελληνικά",
        "Μόνο υπότιτλοι & διάλογοι",
      ]);
      for (const style of game.styles) {
        expect(style.descriptionEl.length).toBeGreaterThan(10);
        expect(style.overlayFiles.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  test("per-game facts and recipe details stay in sync with the catalog", () => {
    const som = games.find((game) => game.id === "shadow-of-mordor-goty")!;
    const sow = games.find((game) => game.id === "shadow-of-war")!;

    expect(som.overlayFiles).toEqual([
      "el_overlay/globalbundles/globalresources_en.embb",
      "el_overlay/interface/bundles/gfx/font_latin.embb",
    ]);
    expect(sow.overlayFiles).toHaveLength(4);
    expect(sow.overlayFiles).toContain("el_overlay/database/string/enus/string.strdb");
    expect(sow.overlayFiles).toContain("el_overlay/interface/fonts/fonts_latin.gfx");

    const somFacts = [
      ...som.editorial.highlights,
      ...som.editorial.limitations,
      ...som.modSummary,
    ].join(" ");
    expect(somFacts).toContain("27.863");
    expect(somFacts).toContain("3 γραμματοσειρές");
    expect(somFacts).toContain("αγγλική φωνή");
    expect(somFacts).toContain("Πλήρη ελληνικά");
    expect(somFacts).toContain("Μόνο υπότιτλοι & διάλογοι");

    const sowFacts = [
      ...sow.editorial.highlights,
      ...sow.editorial.limitations,
      ...sow.modSummary,
    ].join(" ");
    expect(sowFacts).toContain("68.547");
    expect(sowFacts).toContain("59.968");
    expect(sowFacts).toContain("5 γραμματοσειρές");
    expect(sowFacts).toContain("12 χαρακτήρες CJK");
    expect(sowFacts).toContain("Arial Unicode MS");
    expect(sowFacts).toContain("Πλήρη ελληνικά");
    expect(sowFacts).toContain("Μόνο υπότιτλοι & διάλογοι");
    expect(GAMES_PAGE_COPY.labels.styles).toBe("Στυλ μετάφρασης");

    expect(GAMES_PAGE_COPY.noticeBody).toContain("εφαρμογής Ellinify");
    expect(GAMES_PAGE_COPY.honestNote).toContain("έχει επιβεβαιωθεί");
    expect(GAMES_PAGE_COPY.noGameFiles).toContain("Δεν περιλαμβάνονται αρχεία");
  });

  test("formatting helpers produce Greek labels", () => {
    expect(formatSizeMb(2_978_714)).toBe("3,0 MB");
    expect(formatSizeMb(17_241_509)).toBe("17,2 MB");
    expect(formatGreekDate("2026-12-29")).toBe("29 Δεκεμβρίου 2026");
    expect(formatGreekDate("not-a-date")).toBe("not-a-date");
  });
});

describe("credits content", () => {
  test("covers project license, brand, localizations and disclaimers", () => {
    expect(CREDITS_INTRO.title).toBe("Ευχαριστίες");
    expect(PROJECT_CREDITS.body).toContain("MIT");
    expect(PROJECT_CREDITS.body).toContain("ανοιχτού κώδικα");
    expect(PROJECT_CREDITS.brand).toContain("Ellinify");
    expect(PROJECT_CREDITS.links.length).toBeGreaterThanOrEqual(3);
  });

  test("credits list per-game translators, fonts and research", () => {
    const gameIds = getGames().map((game) => game.id);
    expect(LOCALIZATION_CREDITS.map((credit) => credit.id)).toEqual(gameIds);

    const som = LOCALIZATION_CREDITS.find((credit) => credit.id === "shadow-of-mordor-goty")!;
    const sow = LOCALIZATION_CREDITS.find((credit) => credit.id === "shadow-of-war")!;
    expect(som.title).toBe("Middle-earth: Shadow of Mordor");
    expect(sow.title).toBe("Middle-earth: Shadow of War");
    expect(som.intro).toContain("όλες τις εκδόσεις");
    expect(sow.intro).toContain("όλες τις εκδόσεις");
    const somText = som.items.map((item) => `${item.label} ${item.text}`).join(" ");
    const sowText = sow.items.map((item) => `${item.label} ${item.text}`).join(" ");

    expect(somText).toContain("27.863");
    expect(somText).toContain("DejaVu");
    expect(somText).toContain("Bitstream Vera");
    expect(somText).toContain("Team Waldo");
    expect(somText).toContain("MordorFormats");
    expect(sowText).toContain("68.547");
    expect(sowText).toContain("hieutran018");
    expect(sowText).toContain("ImHex-Patterns");
    expect(sowText).toContain("DejaVu");
    expect(sowText).toContain("Bitstream Vera");
    expect(sowText).toContain("sow-ce");

    expect(som.sourceHref).toBe(
      "https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack",
    );
    expect(sow.sourceHref).toBe(
      "https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack",
    );
    expect(somText).toContain("Πλήρη ελληνικά");
    expect(sowText).toContain("Μόνο υπότιτλοι & διάλογοι");
    for (const credit of LOCALIZATION_CREDITS) {
      expect(credit.sourceHref.startsWith("https://github.com/RemiZlatinis/")).toBe(true);
      expect(credit.items.length).toBeGreaterThanOrEqual(4);
    }
  });

  test("third-party software and fonts are attributed", () => {
    const fontText = FONT_CREDITS.map((font) => `${font.name} ${font.license}`).join(" ");
    expect(fontText).toContain("Commissioner");
    expect(fontText).toContain("GFS Didot");
    expect(fontText).not.toContain("Inter");
    expect(fontText).toContain("SIL Open Font License 1.1");
    expect(fontText).toContain("DejaVu");
    expect(fontText).toContain("Bitstream Vera");

    const softwareNames = SOFTWARE_CREDITS.map((software) => software.name).join(" ");
    for (const name of ["Tauri", "React", "Lucide", "Astro", "Rust"]) {
      expect(softwareNames).toContain(name);
    }
  });

  test("disclaimer names rights holders and no game files", () => {
    const text = DISCLAIMER.paragraphs.join(" ");
    for (const holder of [
      "Monolith Productions",
      "Warner Bros.",
      "Middle-earth Enterprises",
      "Valve",
    ]) {
      expect(text).toContain(holder);
    }
    expect(text).toContain("Δεν περιλαμβάνονται αρχεία του παιχνιδιού");
    expect(DISCLAIMER.footer).toContain("GitHub");
  });
});

describe("copy hygiene", () => {
  const contentBlob = JSON.stringify({
    HOME_HERO,
    CREATOR_COPY,
    HOW_STEPS,
    SAFETY_HIGHLIGHTS,
    REQUEST_TEASER,
    HOME_GAMES_COPY,
    HOME_FAQ,
    SAFETY_INTRO,
    SAFETY_SECTIONS,
    SAFETY_FAQ,
    DOWNLOAD_CTA,
    DOWNLOAD_COPY,
    DOWNLOAD_PAGE,
    GAMES_PAGE_COPY,
    CREDITS_INTRO,
    PROJECT_CREDITS,
    LOCALIZATION_CREDITS,
    FONT_CREDITS,
    SOFTWARE_CREDITS,
    DISCLAIMER,
    GAME_EDITORIAL,
    getGames,
  });

  test("no placeholder markers or English punctuation in visible content", () => {
    expect(contentBlob).not.toMatch(PLACEHOLDER_PATTERN);
    expect(contentBlob).not.toContain("undefined");
    expect(contentBlob).not.toContain("[object Object]");
    expect(contentBlob).not.toContain("?");
    expect(contentBlob).not.toContain("!");
    expect(contentBlob).not.toContain("εσείς");
  });
});

describe("page source files", () => {
  test("all owned pages exist and use BaseLayout with Greek titles/descriptions", () => {
    for (const file of PAGE_FILES) {
      expect(existsSync(join(websiteRoot, file))).toBe(true);
      const source = read(file);
      expect(source).toContain("BaseLayout");
      expect(source).toContain("<BaseLayout");
      expect(source).toMatch(/title=/);
      expect(source).toMatch(/description=/);
      expect(source).not.toMatch(PLACEHOLDER_PATTERN);
    }
  });

  test("index source wires catalog games, FAQ, hero and download CTA", () => {
    const index = read("src/pages/index.astro");
    expect(index).toContain("getGames");
    expect(index).toContain("Faq items={HOME_FAQ}");
    expect(index).toContain("DownloadButtons");
    expect(index).toContain("CtaBand");
    expect(index).toContain("GameSummaryCard");
    expect(index).toContain("HOW_COPY");
    expect(index).toContain("ROUTES.games");
    expect(index).toContain("ROUTES.safety");
    expect(index).toContain("ROUTES.requests");
  });

  test("download page source wires smart selector, formats and verification notes", () => {
    const source = read("src/pages/download.astro");
    expect(source).toContain("BaseLayout");
    expect(source).toContain("PageIntro");
    expect(source).toContain("DownloadButtons");
    expect(source).toContain("DOWNLOAD_PAGE");
    expect(source).toContain("DOWNLOAD_PAGE.formats");
    expect(source).toContain("checksumCommand");
    expect(source).toContain("showAllLink={false}");
    expect(source).toContain("idPrefix=\"download-page\"");
  });

  test("games source renders per-game sections, notes and safety link", () => {
    const source = read("src/pages/games.astro");
    expect(source).toContain("getGames");
    expect(source).toContain("game.notes");
    expect(source).toContain("game.editorial.limitations");
    expect(source).toContain("game.styles");
    expect(source).toContain("game.editorial.whatChanges");
    expect(source).toContain("game.overlayFiles");
    expect(source).toContain("DownloadButtons");
    expect(source).toContain("ROUTES.safety");
  });

  test("safety, credits and 404 sources contain expected sections", () => {
    const safety = read("src/pages/safety.astro");
    expect(safety).toContain("SAFETY_SECTIONS");
    expect(safety).toContain("Faq items={SAFETY_FAQ}");
    expect(safety).toContain("EXTERNAL_LINKS.github");

    const credits = read("src/pages/credits.astro");
    expect(credits).toContain("LOCALIZATION_CREDITS");
    expect(credits).toContain("SOFTWARE_CREDITS");
    expect(credits).toContain("DISCLAIMER");
    expect(credits).toContain("PROJECT_CREDITS.links");
    expect(credits).toContain("DISCLAIMER.issuesHref");

    const notFound = read("src/pages/404.astro");
    expect(notFound).toContain("Η σελίδα δεν βρέθηκε");
    expect(notFound).toContain("ROUTES.home");
    expect(notFound).toContain("ROUTES.games");
    expect(notFound).toContain("ROUTES.requests");
    expect(notFound).toContain("noindex");
  });
});

const hasDist = BUILT_PAGES.every((file) => existsSync(join(websiteRoot, file)));
const builtTest = hasDist ? test : test.skip;

describe("built pages", () => {
  builtTest("all five pages were built with unique Greek metadata", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const file of BUILT_PAGES) {
      const html = read(file);
      expect(html).toContain('lang="el"');
      expect(html).not.toMatch(PLACEHOLDER_PATTERN);

      const { document } = parseHTML(html);
      const title = document.querySelector("title")?.textContent?.trim() ?? "";
      const description =
        document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() ?? "";
      expect(title.length).toBeGreaterThan(3);
      expect(description.length).toBeGreaterThan(20);
      expect(/[Α-ω]/.test(title)).toBe(true);
      expect(/[Α-ω]/.test(description)).toBe(true);
      titles.add(title);
      descriptions.add(description);

      const h1s = document.querySelectorAll("h1");
      expect(h1s.length).toBe(1);
      expect(/[Α-ω]/.test(h1s[0].textContent ?? "")).toBe(true);
      expect(document.querySelector("main")).not.toBeNull();
    }
    expect(titles.size).toBe(BUILT_PAGES.length);
    expect(descriptions.size).toBe(BUILT_PAGES.length);
  });

  builtTest("built index has hero CTAs, download config URLs and six FAQs", () => {
    const html = read("dist/index.html");
    const { document } = parseHTML(html);
    const main = document.querySelector("main")!;
    const mainText = main.textContent ?? "";

    expect(mainText).toContain("Ελληνικά στα παιχνίδια σου.");
    expect(mainText).toContain("Ελληνικές μεταφράσεις για παιχνίδια PC");
    expect(mainText).toContain("Πώς δουλεύει");
    expect(mainText).toContain("Υποστηριζόμενα παιχνίδια");
    expect(mainText).toContain("Ασφαλές και εύκολο");
    expect(mainText).toContain("Ο δημιουργός");
    expect(mainText).toContain(CREATOR_COPY.quote);
    expect(main.querySelector(`img[src="${CREATOR_COPY.image}"]`)).not.toBeNull();
    expect(mainText).toContain("Συχνές ερωτήσεις");
    expect(mainText).toContain("Ξεκίνα στα ελληνικά");

    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain(WINDOWS_DOWNLOAD_URL);
    expect(hrefs).toContain(LINUX_DOWNLOAD_URL);
    expect(hrefs).toContain(LINUX_DEB_DOWNLOAD_URL);
    expect(hrefs).toContain(AUR_PACKAGE_URL);
    expect(hrefs).toContain("/download/");
    expect(hrefs).toContain("/games/");
    expect(hrefs).toContain("/safety/");
    expect(hrefs).toContain("/requests/");
    expect(mainText).toContain("Λήψη για Windows");
    expect(mainText).toContain("Λήψη για Linux");
    expect(mainText).toContain("Λήψη .deb");
    expect(mainText).toContain("AUR: ellinify-bin");
    expect(mainText).toContain("yay -S ellinify-bin");
    expect(mainText).not.toContain("σύντομα");
    expect(mainText).toContain("Windows 10/11");
    expect(mainText).toContain("Linux AppImage");
    expect(mainText).toContain("SmartScreen");
    expect(mainText).toContain(CONTACT_EMAIL);
    expect(main.querySelector(`a[href="mailto:${CONTACT_EMAIL}"]`)).not.toBeNull();
    expect(main.querySelectorAll("[data-smart-download]").length).toBeGreaterThanOrEqual(2);
    expect(main.querySelectorAll('[role="tablist"]').length).toBeGreaterThanOrEqual(2);
    expect(main.querySelectorAll('[role="tab"]').length).toBeGreaterThanOrEqual(4);
    expect(main.querySelectorAll('[role="tabpanel"]').length).toBeGreaterThanOrEqual(4);

    const windowsLinks = [...main.querySelectorAll("a")].filter(
      (anchor) => anchor.getAttribute("href") === WINDOWS_DOWNLOAD_URL,
    );
    expect(windowsLinks.length).toBeGreaterThanOrEqual(2);

    const footerLinks = [...document.querySelectorAll("footer a")].map((anchor) =>
      anchor.getAttribute("href"),
    );
    expect(footerLinks).toContain(WINDOWS_DOWNLOAD_URL);
    expect(footerLinks).toContain(LINUX_DOWNLOAD_URL);
    expect(footerLinks).toContain(LINUX_DEB_DOWNLOAD_URL);
    expect(footerLinks).toContain(AUR_PACKAGE_URL);
    expect(footerLinks).toContain("/download/");

    const details = main.querySelectorAll("details");
    expect(details.length).toBe(HOME_FAQ.length);

    const linuxLinks = [...main.querySelectorAll("a")].filter(
      (anchor) => anchor.getAttribute("href") === LINUX_DOWNLOAD_URL,
    );
    expect(linuxLinks.length).toBeGreaterThanOrEqual(2);

    const debLinks = [...main.querySelectorAll("a")].filter(
      (anchor) => anchor.getAttribute("href") === LINUX_DEB_DOWNLOAD_URL,
    );
    expect(debLinks.length).toBeGreaterThanOrEqual(2);

    const aurLinks = [...main.querySelectorAll("a")].filter(
      (anchor) => anchor.getAttribute("href") === AUR_PACKAGE_URL,
    );
    expect(aurLinks.length).toBeGreaterThanOrEqual(2);

    const ldScript = document.querySelector('script[type="application/ld+json"]');
    expect(ldScript).not.toBeNull();
    const ld = JSON.parse(ldScript!.textContent ?? "{}");
    const graph = ld["@graph"] as Array<Record<string, unknown>>;
    expect(graph.some((item) => item["@type"] === "SoftwareApplication")).toBe(true);
    expect(graph.some((item) => item["@type"] === "FAQPage")).toBe(true);
  });

  builtTest("built download page presents smart selector and all distribution formats", () => {
    const html = read("dist/download/index.html");
    const { document } = parseHTML(html);
    const main = document.querySelector("main")!;
    const text = main.textContent ?? "";

    expect(text).toContain("Λήψεις");
    expect(text).toContain("Διάλεξε λήψη");
    expect(text).toContain("Windows 10/11 (x64)");
    expect(text).toContain("Linux AppImage");
    expect(text).toContain("Debian / Ubuntu");
    expect(text).toContain("Arch Linux (AUR)");
    expect(text).toContain("yay -S ellinify-bin");
    expect(text).toContain("paru -S ellinify-bin");
    expect(text).toContain("sha256sum -c SHA256SUMS.txt");
    expect(text).toContain("SmartScreen");
    expect(text).toContain(CONTACT_EMAIL);

    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain(WINDOWS_DOWNLOAD_URL);
    expect(hrefs).toContain(LINUX_DOWNLOAD_URL);
    expect(hrefs).toContain(LINUX_DEB_DOWNLOAD_URL);
    expect(hrefs).toContain(AUR_PACKAGE_URL);
    expect(hrefs).toContain(SHA256SUMS_URL);
    expect(hrefs).toContain(RELEASES_URL);
    expect(hrefs).toContain(GITHUB_URL);

    expect(main.querySelector("[data-smart-download]")).not.toBeNull();
    expect(main.querySelector('[role="tablist"]')).not.toBeNull();
    expect(main.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(main.querySelectorAll('[role="tabpanel"]').length).toBe(2);
    expect(main.querySelector('[data-platform-tab="windows"]')).not.toBeNull();
    expect(main.querySelector('[data-platform-tab="linux"]')).not.toBeNull();
    expect(main.querySelector("[data-hint-windows]")).not.toBeNull();
    expect(main.querySelector("[data-hint-linux]")).not.toBeNull();
    expect(main.querySelector("[data-hint-other]")).not.toBeNull();
  });

  builtTest("built games page presents both games with notes, limits and download CTA", () => {
    const { document } = parseHTML(read("dist/games/index.html"));
    const main = document.querySelector("main")!;
    const text = main.textContent ?? "";

    for (const game of getGames()) {
      expect(document.getElementById(game.id)).not.toBeNull();
      expect(text).toContain(game.titleEl);
      expect(text).toContain(game.modVersion);
      const article = document.getElementById(game.id)!;
      const articleText = article.textContent ?? "";
      expect(articleText).toContain("Περιορισμοί");
      expect(articleText).toContain("Σημειώσεις");
      expect(articleText).toContain("Τι θα αλλάξει");
      expect(articleText).toContain("Λήψη εφαρμογής");
      for (const note of game.notes) {
        expect(articleText).toContain(note);
      }
    }
    expect(text).toContain("27.863");
    expect(text).toContain("68.547");
    expect(text).toContain("Πλήρη ελληνικά");
    expect(text).toContain("Μόνο υπότιτλοι & διάλογοι");
    expect(text).toContain("Δεν περιλαμβάνονται αρχεία του παιχνιδιού");
    expect(text).toContain("Δεν βρίσκεις το παιχνίδι σου;");
    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain("/safety/");
    expect(hrefs).toContain("/requests/");
  });

  builtTest("built safety page explains changes, restore, Steam verify and privacy", () => {
    const { document } = parseHTML(read("dist/safety/index.html"));
    const main = document.querySelector("main")!;
    const text = main.textContent ?? "";
    for (const phrase of [
      "Τι αλλάζει στο παιχνίδι",
      "el_overlay",
      "_ellinify_backup",
      "x64/default.archcfg",
      "Επαλήθευση αρχείων στο Steam",
      "Δύο στυλ μετάφρασης",
      "Πλήρη ελληνικά",
      "διαχειριστή",
      "Ιδιωτικότητα",
      "Συχνές ερωτήσεις για την ασφάλεια",
    ]) {
      expect(text).toContain(phrase);
    }
    expect(main.querySelectorAll("details").length).toBeGreaterThanOrEqual(SAFETY_FAQ.length);
    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain(GITHUB_URL);
    expect(hrefs).toContain(LICENSE_URL);
    expect(hrefs).toContain("/credits/");
  });

  builtTest("built credits page lists license, localizations and disclaimer", () => {
    const { document } = parseHTML(read("dist/credits/index.html"));
    const main = document.querySelector("main")!;
    const text = main.textContent ?? "";
    for (const phrase of [
      "MIT",
      "DejaVu",
      "Bitstream Vera",
      "Commissioner",
      "GFS Didot",
      "Tauri",
      "Astro",
      "Monolith Productions",
      "Warner Bros.",
      "Middle-earth Enterprises",
      "Valve",
      "Team Waldo",
      "hieutran018",
    ]) {
      expect(text).toContain(phrase);
    }
    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain(GITHUB_URL);
    expect(hrefs).toContain(LICENSE_URL);
    expect(hrefs).toContain(EXTERNAL_LINKS.issues);
  });

  builtTest("built internal links use trailing slashes and 404 offers recovery links", () => {
    for (const file of BUILT_PAGES) {
      const { document } = parseHTML(read(file));
      for (const anchor of document.querySelectorAll("a")) {
        const href = anchor.getAttribute("href");
        if (!href || !href.startsWith("/")) continue;
        const path = href.split(/[?#]/, 1)[0] ?? "";
        expect(path === "/" || path.endsWith("/")).toBe(true);
      }
    }

    const { document } = parseHTML(read("dist/404.html"));
    const main = document.querySelector("main")!;
    const hrefs = [...main.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toContain("/");
    expect(hrefs).toContain("/games/");
    expect(hrefs).toContain("/requests/");
    expect(main.textContent).toContain("Η σελίδα δεν βρέθηκε");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
  });
});
