import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const OWNED_DOCS = [
  "docs/architecture.md",
  "docs/contracts.md",
  "docs/security.md",
  "docs/install-engine.md",
  ...readdirSync(join(root, "docs/adr"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `docs/adr/${f}`),
];

function relativeLinks(doc: string): string[] {
  const text = read(doc);
  const links: string[] = [];
  for (const match of text.matchAll(/]\(([^)\s]+)\)/g)) {
    const raw = match[1]!;
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const target = raw.split("#")[0]!;
    if (target) links.push(target);
  }
  return links;
}

describe("owned docs links", () => {
  test("every relative link in owned docs resolves to an existing file", () => {
    const broken: string[] = [];
    for (const doc of OWNED_DOCS) {
      for (const link of relativeLinks(doc)) {
        const resolved = resolve(join(root, dirname(doc)), link);
        if (!existsSync(resolved)) broken.push(`${doc} -> ${link}`);
      }
    }
    expect(broken).toEqual([]);
  });
});

describe("error codes stay in sync", () => {
  test("contracts.md list == error.rs codes == contracts.ts ERROR_CODES", () => {
    const contractsDoc = read("docs/contracts.md");
    const docCodes = new Set(
      [...contractsDoc.matchAll(/`([A-Z][A-Z_]+)`/g)].map((m) => m[1]!),
    );
    // Only the dedicated error-codes section list (backticked, comma separated).
    const section = contractsDoc.split("## Error codes")[1]!.split("\n\n")[1]!;
    const sectionCodes = new Set(
      [...section.matchAll(/`([A-Z][A-Z_]+)`/g)].map((m) => m[1]!),
    );
    expect(sectionCodes.size).toBeGreaterThan(0);
    expect(docCodes.size).toBeGreaterThanOrEqual(sectionCodes.size);

    const rustCodes = new Set(
      [...read("crates/ellinify-core/src/error.rs").matchAll(/"([A-Z][A-Z_]+)"/g)].map(
        (m) => m[1]!,
      ),
    );
    const ts = read("src/lib/contracts.ts");
    const tsBlock = ts.match(/ERROR_CODES[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? "";
    const tsCodes = new Set([...tsBlock.matchAll(/"([A-Z][A-Z_]+)"/g)].map((m) => m[1]!));

    expect([...sectionCodes].sort()).toEqual([...rustCodes].sort());
    expect([...sectionCodes].sort()).toEqual([...tsCodes].sort());
  });
});

describe("command count stays at 10 everywhere current", () => {
  test("lib.rs handler list == contracts.md command table names (10)", () => {
    const lib = read("src-tauri/src/lib.rs");
    const handler = lib.match(/generate_handler!\[([\s\S]*?)\]/)?.[1] ?? "";
    const handlerCmds = [...handler.matchAll(/commands::(\w+)/g)].map((m) => m[1]!);
    expect(handlerCmds.length).toBe(10);
    expect(handlerCmds).toContain("restart_as_admin");

    const contracts = read("docs/contracts.md");
    for (const cmd of handlerCmds) {
      expect(contracts).toContain(`\`${cmd}\``);
    }
  });

  test("architecture.md no longer claims 9 commands; ADR 0001 notes the 10th", () => {
    expect(read("docs/architecture.md")).not.toMatch(/\b9 commands\b/);
    expect(read("docs/adr/0001-tauri-rust-react.md")).toContain("restart_as_admin");
  });
});

describe("versions and routes do not drift stale", () => {
  test("website download URLs use the current app version", () => {
    const version = JSON.parse(read("package.json")).version as string;
    const tauriVersion = JSON.parse(read("src-tauri/tauri.conf.json")).version as string;
    expect(tauriVersion).toBe(version);
    const config = read("website/src/config.ts");
    expect(config).toContain(`Ellinify_${version}_amd64.AppImage`);
    expect(config).toContain(`Ellinify_${version}_x64-setup.exe`);
    const arch = read("docs/architecture.md");
    expect(arch).not.toContain("fd9c6ed8");
    expect(arch).not.toContain("download/v0.1.0/Ellinify");
  });

  test("every website page route is documented in architecture.md", () => {
    const pages = readdirSync(join(root, "website/src/pages")).filter((f) =>
      f.endsWith(".astro"),
    );
    const arch = read("docs/architecture.md");
    for (const page of pages) {
      const route = page === "index.astro" ? "`/`" : `\`/${page.replace(".astro", "")}/\``;
      const alt = page === "404.astro" ? "/404" : route;
      expect(arch.includes(route) || arch.includes(alt)).toBe(true);
    }
    expect(arch).toContain("`/download/`");
  });
});

describe("core module coverage in architecture.md", () => {
  test("every ellinify-core module file is named in architecture.md", () => {
    const arch = read("docs/architecture.md");
    const modules = readdirSync(join(root, "crates/ellinify-core/src"))
      .filter((f) => f.endsWith(".rs") && f !== "lib.rs")
      .map((f) => f);
    const missing = modules.filter((f) => !arch.includes(f));
    expect(missing).toEqual([]);
    expect(arch).toContain("hashcache.rs");
  });

  test("hash cache is documented in security.md and contracts.md", () => {
    expect(read("docs/security.md")).toMatch(/hash-cache\.json/);
    expect(read("docs/contracts.md")).toContain("hashcache.rs");
  });
});

describe("default catalog URL consistency", () => {
  test("config.rs default catalog URL appears in contracts/security/architecture", () => {
    const config = read("crates/ellinify-core/src/config.rs");
    const url = config.match(/DEFAULT_CATALOG_URL[^"]*"([^"]+)"/)?.[1]!;
    expect(url).toBe("https://ellinify.remiservices.uk/catalog/v1/catalog.json");
    expect(read("docs/security.md")).toContain(url);
    expect(read("docs/architecture.md")).toContain(url);
  });
});
