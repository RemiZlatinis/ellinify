import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const DOCS = ["README.md", "CONTRIBUTING.md", "SECURITY.md", "THIRD_PARTY_NOTICES.md"] as const;

interface PackageJson {
  version: string;
  scripts: Record<string, string>;
}

const pkg = JSON.parse(read("package.json")) as PackageJson;
const version = pkg.version;

function lockVersions(lockRel: string): Map<string, Set<string>> {
  const versions = new Map<string, Set<string>>();
  if (!existsSync(join(ROOT, lockRel))) return versions;
  const text = read(lockRel);
  for (const match of text.matchAll(/\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"/g)) {
    const name = match[1] as string;
    const ver = match[2] as string;
    const set = versions.get(name) ?? new Set<string>();
    set.add(ver);
    versions.set(name, set);
  }
  return versions;
}

function tableRows(sectionText: string): Array<{ names: string[]; ver: string }> {
  const rows: Array<{ names: string[]; ver: string }> = [];
  for (const line of sectionText.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const cells = line.split("|").map((c) => c.trim());
    const nameCell = cells[1] ?? "";
    const ver = (cells[2] ?? "").trim();
    const names = [...nameCell.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
    if (names.length > 0 && ver.length > 0 && !ver.includes("Version")) rows.push({ names, ver });
  }
  return rows;
}

describe("root docs consistency (P08)", () => {
  test("app version is consistent across package.json, tauri.conf.json and README downloads", () => {
    const tauriConf = JSON.parse(read("src-tauri/tauri.conf.json")) as { version: string };
    expect(tauriConf.version).toBe(version);

    const readme = read("README.md");
    const base = `https://github.com/RemiZlatinis/ellinify/releases/download/v${version}`;
    expect(readme).toContain(`${base}/Ellinify_${version}_amd64.AppImage`);
    expect(readme).toContain(`${base}/Ellinify_${version}_amd64.deb`);
    expect(readme).toContain(`${base}/Ellinify-${version}-1.x86_64.rpm`);
    expect(readme).toContain(`${base}/Ellinify_${version}_x64-setup.exe`);
    expect(readme).toContain("SHA256SUMS.txt");
    expect(readme).toContain("https://aur.archlinux.org/packages/ellinify-bin");
    expect(readme).toContain("https://ellinify.remiservices.uk/download/");
    expect(readme).toContain("https://ellinify.remiservices.uk/catalog/v1/catalog.json");
  });

  test("relative markdown links in root docs resolve to existing files", () => {
    const missing: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
        const url = (match[1] as string).trim();
        if (/^(https?:|mailto:|#)/.test(url)) continue;
        const target = url.split("#")[0] as string;
        if (target.length === 0) continue;
        const decoded = decodeURIComponent(target);
        if (!existsSync(join(ROOT, decoded))) missing.push(`${doc}: ${url}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("bun run script names referenced in root docs exist in package.json", () => {
    const missing: string[] = [];
    for (const doc of DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/bun run ([a-z][a-z0-9:_-]*)/g)) {
        const name = match[1] as string;
        const after = text[(match.index as number) + match[0].length];
        if (after === "/") continue; // `bun run scripts/...` file path, not a script name
        if (!(name in pkg.scripts)) missing.push(`${doc}: bun run ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("Rust crate versions in THIRD_PARTY_NOTICES match the Cargo lockfiles", () => {
    const notices = read("THIRD_PARTY_NOTICES.md");
    const rustSection = notices.split("## Rust crates")[1]?.split("## JavaScript")[0] ?? "";
    expect(rustSection.length).toBeGreaterThan(0);

    // A crate may appear at different versions in the root vs Tauri lockfiles
    // (e.g. sha2 as a transitive Tauri dep); the notice must match one of them,
    // and for core crates the root-workspace lock is authoritative — checked
    // for `zip`, whose notice row previously drifted to 2.6.1.
    const rootLock = lockVersions("Cargo.lock");
    const tauriLock = lockVersions(join("src-tauri", "Cargo.lock"));

    const rows = tableRows(rustSection);
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      for (const name of row.names) {
        const inRoot = rootLock.get(name)?.has(row.ver) ?? false;
        const inTauri = tauriLock.get(name)?.has(row.ver) ?? false;
        expect(inRoot || inTauri, `${name}@${row.ver} in a Cargo lockfile`).toBe(true);
      }
    }
    expect(rootLock.get("zip")?.has("9.10.1")).toBe(true);
  });

  test("JS package versions in THIRD_PARTY_NOTICES match bun.lock", () => {
    const notices = read("THIRD_PARTY_NOTICES.md");
    const jsSection = notices.split("## JavaScript / TypeScript packages")[1]?.split("## Tools")[0] ?? "";
    expect(jsSection.length).toBeGreaterThan(0);

    const bunLock = read("bun.lock");
    const rows = tableRows(jsSection);
    expect(rows.length).toBeGreaterThan(15);
    for (const row of rows) {
      for (const name of row.names) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`"${escaped}": \\["@?[^"]*?${escaped}@([^"]+)"`);
        const match = re.exec(bunLock);
        expect(match, `${name} present in bun.lock`).not.toBeNull();
        expect((match as RegExpExecArray)[1], `${name} version in THIRD_PARTY_NOTICES`).toBe(row.ver);
      }
    }
  });

  test("stale claims fixed in P08 do not come back", () => {
    const readme = read("README.md");
    const contributing = read("CONTRIBUTING.md");
    const security = read("SECURITY.md");

    expect(readme).not.toContain("that job has not run locally here");
    expect(readme).not.toContain("Ellinify_0.1.0_amd64.AppImage` (90,438,136 B");
    expect(readme).toContain("(home, games, download, safety, requests, credits, 404)");
    expect(readme).toContain("packaging/aur/");

    expect(contributing).not.toContain("In this container the Tauri native dependencies are installed");
    expect(contributing).not.toContain("Vanilla JS only for the menu and game-request form");
    expect(contributing).toContain("download platform selector");

    expect(security).not.toContain("unsigned in v1");
    expect(security).not.toContain("in-game verification pending");
    expect(security).toContain("https://github.com/RemiZlatinis/ellinify/security/advisories/new");
    expect(security).toContain("remizlatinis@gmail.com");
    expect(security).toContain("manual Windows 10/11 QA still pending");
  });

  test("catalog mods version in root docs matches the catalog sources", () => {
    const modVersion = (
      JSON.parse(read("catalog/mods/shadow-of-mordor-goty/greek-el.json")) as { version: string }
    ).version;
    for (const doc of DOCS) {
      const text = read(doc);
      // App version alone must not be presented as the mod version.
      if (doc === "README.md") expect(text).toContain(`mods v${modVersion}`);
      if (doc === "SECURITY.md") expect(text).toContain(`catalog mods v${modVersion}`);
    }
    const payloadIndex = JSON.parse(read("catalog/payloads/index.json")) as {
      payloads: Array<{ archive: string }>;
    };
    for (const payload of payloadIndex.payloads) {
      expect(payload.archive).toContain(`-${modVersion}.zip`);
    }
  });
});
