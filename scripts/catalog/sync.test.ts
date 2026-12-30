import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseDocument } from "yaml";
import { zipSync } from "fflate";
import { serializeIndex, sha256Hex, type PayloadIndex } from "../payloads/fetch.ts";
import {
  compareSemver,
  githubRepoFromReleaseUrl,
  parseReleasePayload,
  parseSemver,
  syncCatalog,
} from "./sync.ts";

const OWNER = "RemiZlatinis";
const REPO = "test-game-greek-language-pack";
const PAYLOAD_ID = "test-game-greek";
const OLD_VERSION = "0.2.0";
const NEW_VERSION = "0.3.0";

interface FixtureRepo {
  root: string;
  modFile: string;
  indexFile: string;
  payloadsDir: string;
  oldZip: string;
  cleanup: () => void;
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function makeRepoFixture(): FixtureRepo {
  const root = mkdtempSync(join(tmpdir(), "ellinify-sync-"));
  const modDir = join(root, "catalog", "mods", "test-game");
  const payloadsDir = join(root, "catalog", "payloads");
  mkdirSync(modDir, { recursive: true });
  mkdirSync(payloadsDir, { recursive: true });
  const oldArchive = `${PAYLOAD_ID}-${OLD_VERSION}.zip`;
  const oldZip = join(payloadsDir, oldArchive);
  writeFileSync(oldZip, "old-zip-bytes");
  const modFile = join(modDir, "greek-el.json");
  writeJson(modFile, {
    schema_version: 1,
    game_id: "test-game",
    id: "greek-el",
    name_el: "Ελληνικά (Κείμενο)",
    version: OLD_VERSION,
    released_at: "2026-12-29",
    summary_el: "Δοκιμή",
    payload: {
      id: PAYLOAD_ID,
      archive: oldArchive,
      url: `https://github.com/${OWNER}/${REPO}/releases/download/v${OLD_VERSION}/${oldArchive}`,
    },
    recipe: {
      kind: "overlay",
      config_line: {
        path: "x64/default.archcfg",
        line: "..\\el_overlay",
        strategy: "append_end",
        require_crlf: true,
      },
      styles: [
        {
          id: "full",
          name_el: "Πλήρη ελληνικά",
          description_el: "Περιγραφή",
          files: [
            { payload_file: "a.bin", dest: "el_overlay/a.bin" },
            { payload_file: "b.bin", dest: "el_overlay/b.bin" },
          ],
        },
      ],
    },
    backup: { dir: "_ellinify_backup", legacy_dirs: ["_greek_mod_backup"] },
    notes_el: ["Σημείωση"],
    changelog_el: [
      { version: OLD_VERSION, date: "2026-12-29", items_el: ["Παλιά έκδοση"] },
      { version: "0.1.0", date: "2026-12-29", items_el: ["Αρχική"] },
    ],
    credits_ref: "catalog/credits/test-game.md",
    license: "Fan-made localization (see credits)",
  });
  const indexFile = join(payloadsDir, "index.json");
  const index: PayloadIndex = {
    schema_version: 1,
    payloads: [
      {
        id: PAYLOAD_ID,
        archive: oldArchive,
        sha256: sha256Hex("old-zip-bytes"),
        size: 13,
        files: [
          { name: "a.bin", sha256: sha256Hex("old-a"), size: 5 },
          { name: "b.bin", sha256: sha256Hex("old-b"), size: 5 },
        ],
      },
    ],
  };
  writeFileSync(indexFile, serializeIndex(index));
  return {
    root,
    modFile,
    indexFile,
    payloadsDir,
    oldZip,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

interface ReleaseFixture {
  zipBytes: Uint8Array;
  zipName: string;
  zipSha: string;
  sumsText: string;
  payloadEntries: Record<string, Uint8Array>;
}

function makeReleaseFixture(layout: "package" | "flat"): ReleaseFixture {
  const encoder = new TextEncoder();
  const payloadEntries = {
    "a.bin": encoder.encode("new-alpha-content"),
    "b.bin": encoder.encode("new-beta-content"),
  };
  const sumsText = Object.entries(payloadEntries)
    .map(([name, data]) => `${sha256Hex(data)}  ${name}`)
    .join("\n") + "\n";
  const zipName = `${PAYLOAD_ID}-${NEW_VERSION}.zip`;
  const zipEntries: Record<string, Uint8Array> = {};
  if (layout === "package") {
    zipEntries["README.md"] = encoder.encode("readme");
    zipEntries["tools/install.py"] = encoder.encode("print('install')");
    zipEntries["payload/SHA256SUMS"] = encoder.encode(sumsText);
    zipEntries["BUILD-INFO.json"] = encoder.encode(JSON.stringify({ version: NEW_VERSION }));
    for (const [name, data] of Object.entries(payloadEntries)) {
      zipEntries[`payload/${name}`] = data;
    }
  } else {
    for (const [name, data] of Object.entries(payloadEntries)) zipEntries[name] = data;
  }
  const zipBytes = zipSync(zipEntries);
  return { zipBytes, zipName, zipSha: sha256Hex(zipBytes), sumsText, payloadEntries };
}

function makeFetch(
  fixture: ReleaseFixture,
  overrides: {
    tag?: string;
    digest?: string | null;
    assetSize?: number;
    releaseSums?: string | null;
    zipBytes?: Uint8Array;
  } = {},
): { fetchImpl: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const tag = overrides.tag ?? `v${NEW_VERSION}`;
  const assetName = fixture.zipName;
  const downloadUrl = `https://github.com/${OWNER}/${REPO}/releases/download/v${NEW_VERSION}/${assetName}`;
  const sumsUrl = `https://github.com/${OWNER}/${REPO}/releases/download/v${NEW_VERSION}/SHA256SUMS`;
  const zipBytes = overrides.zipBytes ?? fixture.zipBytes;
  const assets = [
    {
      name: assetName,
      size: overrides.assetSize ?? zipBytes.length,
      digest:
        overrides.digest === null
          ? undefined
          : (overrides.digest ?? `sha256:${sha256Hex(zipBytes)}`),
      browser_download_url: downloadUrl,
    },
  ];
  if (overrides.releaseSums !== null) {
    assets.push({
      name: "SHA256SUMS",
      size: (overrides.releaseSums ?? fixture.sumsText).length,
      digest: undefined,
      browser_download_url: sumsUrl,
    } as (typeof assets)[number]);
  }
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url === `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`) {
      return new Response(
        JSON.stringify({
          tag_name: tag,
          draft: false,
          prerelease: false,
          published_at: "2026-12-30T17:34:21Z",
          assets,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === downloadUrl) return new Response(zipBytes, { status: 200 });
    if (url === sumsUrl) return new Response(overrides.releaseSums ?? fixture.sumsText, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

describe("sync helpers", () => {
  test("parses and compares semver", () => {
    expect(parseSemver("0.3.0")).toEqual({ major: 0, minor: 3, patch: 0, prerelease: [] });
    expect(parseSemver("not-semver")).toBeNull();
    expect(compareSemver(parseSemver("0.3.0")!, parseSemver("0.2.0")!)).toBeGreaterThan(0);
    expect(compareSemver(parseSemver("0.2.0")!, parseSemver("0.2.0")!)).toBe(0);
    expect(compareSemver(parseSemver("0.3.0-alpha.1")!, parseSemver("0.3.0")!)).toBeLessThan(0);
    expect(compareSemver(parseSemver("0.3.0")!, parseSemver("0.2.9")!)).toBeGreaterThan(0);
  });

  test("extracts the GitHub repo from release payload URLs only", () => {
    expect(
      githubRepoFromReleaseUrl(
        `https://github.com/${OWNER}/${REPO}/releases/download/v0.3.0/${PAYLOAD_ID}-0.3.0.zip`,
      ),
    ).toEqual({ owner: OWNER, repo: REPO });
    expect(githubRepoFromReleaseUrl("https://example.test/a/b/releases/download/v1/x.zip")).toBeNull();
    expect(githubRepoFromReleaseUrl("not a url")).toBeNull();
  });

  test("parses GitHub release payloads", () => {
    const release = parseReleasePayload({
      tag_name: "v0.3.0",
      draft: false,
      prerelease: false,
      published_at: "2026-12-30T17:34:21Z",
      assets: [
        {
          name: "a.zip",
          size: 10,
          digest: "sha256:abc",
          browser_download_url: "https://github.com/o/r/releases/download/v0.3.0/a.zip",
        },
      ],
    });
    expect(release.tagName).toBe("v0.3.0");
    expect(release.assets[0]?.digest).toBe("sha256:abc");
    expect(() => parseReleasePayload({ tag_name: "", published_at: "" })).toThrow();
  });

  test("catalog-sync workflow is valid YAML, scheduled, and wired to catalog:sync", () => {
    const root = resolve(import.meta.dir, "..", "..");
    const raw = readFileSync(join(root, ".github", "workflows", "catalog-sync.yml"), "utf8");
    expect(raw.includes("\t")).toBe(false);
    const doc = parseDocument(raw, { uniqueKeys: true });
    expect(doc.errors).toEqual([]);
    const workflow = doc.toJS() as {
      on?: Record<string, unknown>;
      permissions?: Record<string, string>;
      jobs?: Record<string, { steps?: Array<{ run?: string; env?: Record<string, string> }> }>;
    };
    expect(workflow.on?.schedule).toBeDefined();
    expect(workflow.on?.workflow_dispatch).toBeDefined();
    expect(workflow.permissions?.contents).toBe("write");
    const runs = Object.values(workflow.jobs ?? {}).flatMap((job) =>
      (job.steps ?? []).map((step) => step.run ?? ""),
    );
    expect(runs.some((run) => run.includes("bun run catalog:sync"))).toBe(true);
    expect(runs.some((run) => run.includes("bun run check"))).toBe(true);
    expect(runs.some((run) => run.includes("git push"))).toBe(true);
    expect(runs.some((run) => run.includes("gh release upload catalog"))).toBe(true);
  });
});

describe("syncCatalog", () => {
  test("updates the catalog from a package zip release and is idempotent", async () => {
    const fixture = makeRepoFixture();
    try {
      const release = makeReleaseFixture("package");
      const { fetchImpl } = makeFetch(release);
      const logs: string[] = [];
      const first = await syncCatalog({
        repoRoot: fixture.root,
        fetchImpl,
        log: (line) => logs.push(line),
      });
      expect(first.updated).toBe(true);
      expect(first.outcomes).toHaveLength(1);
      expect(first.outcomes[0]).toMatchObject({
        status: "updated",
        fromVersion: OLD_VERSION,
        toVersion: NEW_VERSION,
        archive: release.zipName,
      });

      const mod = readJson<Record<string, unknown>>(fixture.modFile);
      expect(mod.version).toBe(NEW_VERSION);
      expect(mod.released_at).toBe("2026-12-30");
      const payload = mod.payload as Record<string, unknown>;
      expect(payload.archive).toBe(release.zipName);
      expect(payload.url).toBe(
        `https://github.com/${OWNER}/${REPO}/releases/download/v${NEW_VERSION}/${release.zipName}`,
      );
      const changelog = mod.changelog_el as Array<Record<string, unknown>>;
      expect(changelog[0]?.version).toBe(NEW_VERSION);
      expect(changelog[0]?.date).toBe("2026-12-30");
      expect((changelog[0]?.items_el as string[]).length).toBeGreaterThan(0);
      expect(changelog[1]?.version).toBe(OLD_VERSION);

      const index = readJson<PayloadIndex>(fixture.indexFile);
      expect(index.payloads).toHaveLength(1);
      const entry = index.payloads[0]!;
      expect(entry.archive).toBe(release.zipName);
      expect(entry.sha256).toBe(release.zipSha);
      expect(entry.size).toBe(release.zipBytes.length);
      expect(entry.files).toEqual([
        {
          name: "a.bin",
          sha256: sha256Hex(release.payloadEntries["a.bin"]!),
          size: release.payloadEntries["a.bin"]!.length,
        },
        {
          name: "b.bin",
          sha256: sha256Hex(release.payloadEntries["b.bin"]!),
          size: release.payloadEntries["b.bin"]!.length,
        },
      ]);
      expect(existsSync(join(fixture.payloadsDir, release.zipName))).toBe(true);
      expect(existsSync(fixture.oldZip)).toBe(false);

      // Second run sees the catalog is up to date and writes nothing.
      const modBytes = readFileSync(fixture.modFile, "utf8");
      const indexBytes = readFileSync(fixture.indexFile, "utf8");
      const second = await syncCatalog({ repoRoot: fixture.root, fetchImpl });
      expect(second.updated).toBe(false);
      expect(second.outcomes[0]?.status).toBe("up-to-date");
      expect(readFileSync(fixture.modFile, "utf8")).toBe(modBytes);
      expect(readFileSync(fixture.indexFile, "utf8")).toBe(indexBytes);
    } finally {
      fixture.cleanup();
    }
  });

  test("accepts flat payload zips without a release SHA256SUMS asset", async () => {
    const fixture = makeRepoFixture();
    try {
      const release = makeReleaseFixture("flat");
      const { fetchImpl } = makeFetch(release, { releaseSums: null, digest: null });
      const result = await syncCatalog({ repoRoot: fixture.root, fetchImpl });
      expect(result.updated).toBe(true);
      const index = readJson<PayloadIndex>(fixture.indexFile);
      expect(index.payloads[0]?.archive).toBe(release.zipName);
    } finally {
      fixture.cleanup();
    }
  });

  test("rejects digest/size/checksum mismatches without touching the catalog", async () => {
    const cases: Array<[string, Parameters<typeof makeFetch>[1], RegExp]> = [
      ["digest mismatch", { digest: `sha256:${"0".repeat(64)}` }, /asset digest mismatch/],
      ["size mismatch", { assetSize: 1 }, /size mismatch/],
      [
        "checksum mismatch",
        {
          releaseSums: `${"1".repeat(64)}  a.bin\n${"2".repeat(64)}  b.bin\n`,
        },
        /SHA256SUMS mismatch/,
      ],
    ];
    for (const [label, overrides, pattern] of cases) {
      const fixture = makeRepoFixture();
      try {
        const release = makeReleaseFixture("package");
        const { fetchImpl } = makeFetch(release, overrides);
        const modBefore = readFileSync(fixture.modFile, "utf8");
        const indexBefore = readFileSync(fixture.indexFile, "utf8");
        await expect(syncCatalog({ repoRoot: fixture.root, fetchImpl })).rejects.toThrow(pattern);
        expect(readFileSync(fixture.modFile, "utf8"), label).toBe(modBefore);
        expect(readFileSync(fixture.indexFile, "utf8"), label).toBe(indexBefore);
        expect(existsSync(fixture.oldZip), label).toBe(true);
        expect(existsSync(join(fixture.payloadsDir, release.zipName)), label).toBe(false);
      } finally {
        fixture.cleanup();
      }
    }
  });

  test("rejects a release zip whose BUILD-INFO version differs from the tag", async () => {
    const fixture = makeRepoFixture();
    try {
      const release = makeReleaseFixture("package");
      // Rebuild the package with a mismatched BUILD-INFO version.
      const encoder = new TextEncoder();
      const zipEntries: Record<string, Uint8Array> = {
        "BUILD-INFO.json": encoder.encode(JSON.stringify({ version: "9.9.9" })),
        "payload/a.bin": release.payloadEntries["a.bin"]!,
        "payload/b.bin": release.payloadEntries["b.bin"]!,
      };
      const badZip = zipSync(zipEntries);
      const { fetchImpl } = makeFetch(release, {
        digest: `sha256:${sha256Hex(badZip)}`,
        assetSize: badZip.length,
        releaseSums: null,
      });
      // Serve badZip for the asset URL.
      const wrappedFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).endsWith(release.zipName)) {
          return new Response(badZip, { status: 200 });
        }
        return fetchImpl(input, init);
      }) as unknown as typeof fetch;
      await expect(
        syncCatalog({ repoRoot: fixture.root, fetchImpl: wrappedFetch }),
      ).rejects.toThrow(/BUILD-INFO\.json version/);
    } finally {
      fixture.cleanup();
    }
  });

  test("fails clearly when the release has no matching zip asset or tag version", async () => {
    const fixture = makeRepoFixture();
    try {
      const release = makeReleaseFixture("package");
      const { fetchImpl } = makeFetch(release, { tag: "v0.3.0" });
      const wrappedFetch = (async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).endsWith("/releases/latest")) {
          const response = await fetchImpl(input, init);
          const json = (await response.json()) as Record<string, unknown>;
          json.assets = [];
          return new Response(JSON.stringify(json), { status: 200 });
        }
        return fetchImpl(input, init);
      }) as unknown as typeof fetch;
      await expect(
        syncCatalog({ repoRoot: fixture.root, fetchImpl: wrappedFetch }),
      ).rejects.toThrow(/has no asset/);
    } finally {
      fixture.cleanup();
    }
  });
});
