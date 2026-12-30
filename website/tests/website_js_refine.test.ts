import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";
import { detectPlatform } from "../src/scripts/download.ts";
import { enhanceSiteHeader } from "../src/scripts/header.ts";
import { enhanceRequestForm } from "../src/scripts/request-form.ts";
import { isValidSteamUrl } from "../src/scripts/requests.ts";

const websiteRoot = resolve(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(websiteRoot, path), "utf8");

const TEMPLATE_URL = "https://github.com/example/project/issues/new?template=game-request.yml";
const VALID_STEAM_URL = "https://store.steampowered.com/app/241930/";

function makeRequestForm() {
  const { document, window } = parseHTML(`
    <form
      data-request-form
      data-github-url="https://github.com/example/project"
      data-template-url="${TEMPLATE_URL}"
    >
      <div data-request-enhanced hidden>
        <input name="gameTitle" data-field="gameTitle" aria-describedby="title-error">
        <p data-error-for="gameTitle" hidden></p>
        <input name="steamUrl" data-field="steamUrl" aria-describedby="steam-error">
        <p data-error-for="steamUrl" hidden></p>
        <textarea name="notes" data-field="notes" aria-describedby="notes-error"></textarea>
        <p data-error-for="notes" hidden></p>
        <a id="request-open-github" href="${TEMPLATE_URL}">Άνοιγμα στο GitHub</a>
        <button id="request-copy" type="button">Αντιγραφή</button>
        <p data-request-status role="status" aria-live="polite"></p>
        <textarea data-request-preview readonly></textarea>
      </div>
      <noscript><a href="${TEMPLATE_URL}">Άνοιγμα φόρμας στο GitHub</a></noscript>
    </form>
  `);
  const form = document.querySelector<HTMLFormElement>("[data-request-form]")!;
  const field = (name: string) =>
    form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!;
  const send = (target: EventTarget, type: string, cancelable = false) =>
    target.dispatchEvent(new window.Event(type, { bubbles: true, cancelable }));

  return { document, window, form, field, send };
}

describe("progressive enhancement fallbacks", () => {
  test("keeps the mobile nav visible until its toggle is ready", () => {
    const header = read("src/components/Header.astro");
    expect(header).toContain('aria-expanded="false"');
    expect(header).toContain("data-label-open={SITE_COPY.menuOpen}");
    expect(header).toContain("data-label-close={SITE_COPY.menuClose}");
    expect(header).toContain("enhanceSiteHeader");
    expect(header).toMatch(/\.nav-toggle\s*\{[^}]*display:\s*none;/s);
    expect(header).toContain('.site-header[data-menu-ready="true"] .site-nav');
  });

  test("shows the direct GitHub request fallback until the form is enhanced", () => {
    const source = read("src/components/RequestForm.astro");
    expect(source).toContain('data-request-enhanced hidden');
    expect(source).toContain("<noscript>");
    expect(source).toContain("buildIssueTemplateUrl");
    expect(source).not.toContain("novalidate");
    expect(source).toContain('aria-labelledby="heading-form"');

    const { document, form } = makeRequestForm();
    expect(form.querySelector<HTMLElement>("[data-request-enhanced]")?.hidden).toBe(true);
    expect(document.querySelector("noscript a")?.getAttribute("href")).toBe(TEMPLATE_URL);
  });
});

describe("platform detection", () => {
  test("prefers client hints and leaves unsupported systems unselected", () => {
    expect(
      detectPlatform({
        userAgentDataPlatform: "Linux",
        platform: "Win32",
        userAgent: "Windows NT 10.0",
      }),
    ).toBe("linux");
    expect(
      detectPlatform({
        userAgentDataPlatform: "macOS",
        platform: "Win32",
        userAgent: "Windows NT 10.0",
      }),
    ).toBe("other");
    expect(detectPlatform({ userAgent: "Mozilla/5.0 (Linux; Android 14)" })).toBe("other");
    expect(detectPlatform({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64)" })).toBe("other");
    expect(detectPlatform({ userAgent: "Windows NT 10.0; Microsoft Edge" })).toBe("windows");
    expect(detectPlatform({ userAgentDataPlatform: "unknown", platform: "Win32" })).toBe(
      "windows",
    );
  });
});

describe("Steam URL validation", () => {
  test("accepts only HTTPS Steam app pages", () => {
    expect(isValidSteamUrl(VALID_STEAM_URL)).toBe(true);
    for (const url of [
      "https://store.steampowered.com/news/",
      "https://fake.steampowered.com/app/241930/",
      "https://store.steampowered.com:444/app/241930/",
      "http://store.steampowered.com/app/241930/",
    ]) {
      expect(isValidSteamUrl(url)).toBe(false);
    }
  });
});

describe("mobile navigation behavior", () => {
  test("opens, closes with Escape, closes on outside click and resets on desktop", () => {
    const { document, window } = parseHTML(`
      <header data-site-header>
        <button
          type="button"
          aria-expanded="false"
          aria-label="Άνοιγμα μενού"
          data-label-open="Άνοιγμα μενού"
          data-label-close="Κλείσιμο μενού"
          data-nav-toggle
        >Μενού</button>
        <nav data-site-nav><a href="/games/">Παιχνίδια</a></nav>
      </header>
      <main>Περιεχόμενο</main>
    `);
    const header = document.querySelector<HTMLElement>("[data-site-header]")!;
    const toggle = header.querySelector<HTMLButtonElement>("[data-nav-toggle]")!;
    const nav = header.querySelector<HTMLElement>("[data-site-nav]")!;
    const listeners: ((event: MediaQueryListEvent) => void)[] = [];
    const media = {
      matches: false,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.push(listener);
      },
    } as unknown as MediaQueryList;
    let focusCount = 0;
    toggle.focus = () => {
      focusCount += 1;
    };

    enhanceSiteHeader(header, { matchMedia: () => media });
    expect(header.dataset.menuReady).toBe("true");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe("Άνοιγμα μενού");

    toggle.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(header.classList.contains("is-open")).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Κλείσιμο μενού");

    const escape = new window.Event("keydown", { bubbles: true });
    Object.defineProperty(escape, "key", { value: "Escape" });
    document.dispatchEvent(escape);
    expect(header.classList.contains("is-open")).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(focusCount).toBe(1);

    toggle.dispatchEvent(new window.Event("click", { bubbles: true }));
    nav.querySelector("a")!.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(header.classList.contains("is-open")).toBe(false);

    toggle.dispatchEvent(new window.Event("click", { bubbles: true }));
    document.querySelector("main")!.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(header.classList.contains("is-open")).toBe(false);

    toggle.dispatchEvent(new window.Event("click", { bubbles: true }));
    listeners[0]?.({ matches: true } as MediaQueryListEvent);
    expect(header.classList.contains("is-open")).toBe(false);
  });
});

describe("request form behavior", () => {
  test("validates fields, updates the preview and builds a safe GitHub link", () => {
    const { form, window, field, send } = makeRequestForm();
    enhanceRequestForm(form, { openIssue: () => {} });

    const enhanced = form.querySelector<HTMLElement>("[data-request-enhanced]")!;
    const title = field("gameTitle");
    const steam = field("steamUrl");
    const status = form.querySelector<HTMLElement>("[data-request-status]")!;
    const preview = form.querySelector<HTMLTextAreaElement>("[data-request-preview]")!;
    const link = form.querySelector<HTMLAnchorElement>("#request-open-github")!;

    expect(enhanced.hidden).toBe(false);
    expect(form.noValidate).toBe(true);
    expect(link.getAttribute("href")).toBe(TEMPLATE_URL);

    title.value = "Batman:  Arkham Asylum";
    steam.value = "https://steamcommunity.com/app/241930";
    send(title, "input");
    expect(steam.getAttribute("aria-invalid")).toBe("true");
    expect(preview.value).toContain("Batman: Arkham Asylum");
    expect(link.getAttribute("href")).toBe(TEMPLATE_URL);

    steam.value = VALID_STEAM_URL;
    send(steam, "input");
    expect(steam.hasAttribute("aria-invalid")).toBe(false);
    expect(status.textContent).toContain("Το αίτημα ετοιμάστηκε");
    const issueUrl = new URL(link.getAttribute("href")!);
    expect(issueUrl.origin).toBe("https://github.com");
    expect(issueUrl.pathname).toBe("/example/project/issues/new");
    expect(issueUrl.searchParams.get("title")).toContain("Batman: Arkham Asylum");

    title.value = "";
    const click = new window.Event("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(status.textContent).toBe("Έλεγξε τα πεδία που επισημάνθηκαν.");
  });

  test("reports clipboard success, fallback failure and submit errors", async () => {
    const first = makeRequestForm();
    let copiedText = "";
    enhanceRequestForm(first.form, {
      clipboard: {
        writeText: async (text) => {
          copiedText = text;
        },
      },
      openIssue: () => {
        throw new Error("blocked");
      },
    });
    first.field("gameTitle").value = "Shadow of Mordor";
    first.field("steamUrl").value = VALID_STEAM_URL;
    first.send(first.field("steamUrl"), "input");

    const copyButton = first.form.querySelector<HTMLButtonElement>("#request-copy")!;
    copyButton.dispatchEvent(new first.window.Event("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(copiedText).toContain("Shadow of Mordor");
    expect(first.form.querySelector("[data-request-status]")?.textContent).toContain(
      "Το κείμενο αντιγράφηκε",
    );

    const submit = new first.window.Event("submit", { bubbles: true, cancelable: true });
    first.form.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(first.form.querySelector("[data-request-status]")?.textContent).toBe(
      "Δεν άνοιξε το GitHub. Δοκίμασε ξανά.",
    );

    const second = makeRequestForm();
    enhanceRequestForm(second.form, {
      clipboard: {
        writeText: async () => {
          throw new Error("permission denied");
        },
      },
      copyFallback: () => false,
      openIssue: () => {},
    });
    second.field("gameTitle").value = "Shadow of War";
    second.field("steamUrl").value = VALID_STEAM_URL;
    second.send(second.field("steamUrl"), "input");
    second.form
      .querySelector<HTMLButtonElement>("#request-copy")!
      .dispatchEvent(new second.window.Event("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(second.form.querySelector("[data-request-status]")?.textContent).toContain(
      "Δεν έγινε αντιγραφή",
    );
  });

  test("does not make automatic external requests", () => {
    const source = [
      read("src/scripts/download.ts"),
      read("src/scripts/requests.ts"),
      read("src/scripts/header.ts"),
      read("src/scripts/request-form.ts"),
      read("src/components/Header.astro"),
      read("src/components/sections/DownloadButtons.astro"),
      read("src/components/RequestForm.astro"),
      read("src/components/Footer.astro"),
    ].join("\n");
    expect(source).not.toMatch(
      /\bfetch\s*\(|\bXMLHttpRequest\b|sendBeacon\s*\(|\bWebSocket\s*\(/,
    );

    const footer = read("src/components/Footer.astro");
    expect(footer.match(/SITE_COPY\.externalLink/g)).toHaveLength(3);
  });
});
