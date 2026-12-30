import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "fflate";
import {
  APP_MIN_VERSION,
  DEFAULT_REPO_ROOT,
  buildCatalog,
  checkCatalogOutputs,
  createCatalogPaths,
  isSafeRelativePath,
  normalizeSiteUrl,
  parseBuildArgs,
  resolveSiteUrl,
  sha256Bytes,
  sha256File,
  validateBuiltCatalogSchema,
  validateCatalog,
  type CatalogPaths,
} from "./lib.ts";

const FIXED_SITE_URL = "https://ellinify.test";
const FIXED_GENERATED_AT = "2026-12-29T00:00:00Z";
const REAL_SCHEMAS_DIR = join(DEFAULT_REPO_ROOT, "catalog", "schema");

function readJson(filePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

function writeJson(filePath: string, value: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function readBytes(filePath: string): Uint8Array {
  return new Uint8Array(readFileSync(filePath));
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a).equals(Buffer.from(b));
}

interface FixturePayloadFile {
  name: string;
  data: Uint8Array;
}

interface Fixture {
  root: string;
  paths: CatalogPaths;
  archive: string;
  payloadId: string;
  files: FixturePayloadFile[];
  cleanup: () => void;
}

function makeFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "ellinify-a26-"));
  const paths = createCatalogPaths(root);
  mkdirSync(paths.schemaDir, { recursive: true });
  for (const name of ["source.schema.json", "catalog.schema.json", "payloads.schema.json"]) {
    writeFileSync(join(paths.schemaDir, name), readFileSync(join(REAL_SCHEMAS_DIR, name)));
  }

  const encoder = new TextEncoder();
  const files: FixturePayloadFile[] = [
    { name: "font.bin", data: encoder.encode("greek-font-data") },
    { name: "extra.bin", data: encoder.encode("extra-data") },
  ];
  const archive = "fixture-greek-0.1.0.zip";
  const payloadId = "fixture-greek";
  const zip = zipSync(
    Object.fromEntries(files.map((file) => [file.name, file.data])),
    { level: 9 },
  );
  mkdirSync(paths.payloadsDir, { recursive: true });
  writeFileSync(join(paths.payloadsDir, archive), zip);
  writeJson(paths.payloadIndexFile, {
    schema_version: 1,
    payloads: [
      {
        id: payloadId,
        archive,
        sha256: sha256Bytes(zip),
        size: zip.length,
        files: files.map((file) => ({
          name: file.name,
          sha256: sha256Bytes(file.data),
          size: file.data.length,
        })),
      },
    ],
  });

  mkdirSync(join(paths.catalogDir, "credits"), { recursive: true });
  writeFileSync(
    join(paths.catalogDir, "credits", "shadow-of-mordor-goty.md"),
    "# Credits\n\nFixture credits.\n",
  );

  mkdirSync(paths.gamesDir, { recursive: true });
  writeJson(join(paths.gamesDir, "shadow-of-mordor-goty.json"), {
    schema_version: 1,
    id: "shadow-of-mordor-goty",
    title: "Fixture Game",
    title_el: "Παιχνίδι Δοκιμής",
    summary_el: "Σύνοψη δοκιμής.",
    stores: [{ store: "steam", app_id: "241930", steam_dir_hints: ["FixtureGame"] }],
    platforms: ["windows", "linux"],
    validation: {
      strong_markers: ["x64/default.archcfg"],
      loose_globs: ["*.arch05"],
    },
    mods: ["greek-el"],
  });

  mkdirSync(join(paths.modsDir, "shadow-of-mordor-goty"), { recursive: true });
  writeJson(join(paths.modsDir, "shadow-of-mordor-goty", "greek-el.json"), {
    schema_version: 1,
    game_id: "shadow-of-mordor-goty",
    id: "greek-el",
    name_el: "Ελληνικά (Κείμενο)",
    version: "0.1.0",
    released_at: "2026-12-29",
    summary_el: "Σύνοψη μετάφρασης.",
    payload: { id: payloadId, archive },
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
          description_el: "Όλα τα κείμενα στα ελληνικά.",
          files: [
            { payload_file: "font.bin", dest: "el_overlay/font.bin" },
            { payload_file: "extra.bin", dest: "el_overlay/extra.bin" },
          ],
          compat_archive_mode: {
            kind: "som-archive",
            required_payload_files: ["font.bin"],
          },
        },
        {
          id: "subtitles",
          name_el: "Μόνο υπότιτλοι & διάλογοι",
          description_el: "Μόνο οι διάλογοι στα ελληνικά.",
          files: [{ payload_file: "font.bin", dest: "el_overlay/font.bin" }],
        },
      ],
    },
    backup: { dir: "_ellinify_backup", legacy_dirs: ["_greek_mod_backup"] },
    notes_el: ["Σημείωση δοκιμής."],
    changelog_el: [{ version: "0.1.0", date: "2026-12-29", items_el: ["Αρχική κυκλοφορία"] }],
    credits_ref: "catalog/credits/shadow-of-mordor-goty.md",
    license: "Fan-made localization (see credits)",
  });

  return {
    root,
    paths,
    archive,
    payloadId,
    files,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withFixture(fn: (fixture: Fixture) => void): void {
  const fixture = makeFixture();
  try {
    fn(fixture);
  } finally {
    fixture.cleanup();
  }
}

function fixtureModPath(fixture: Fixture): string {
  return join(fixture.paths.modsDir, "shadow-of-mordor-goty", "greek-el.json");
}

function fixtureGamePath(fixture: Fixture): string {
  return join(fixture.paths.gamesDir, "shadow-of-mordor-goty.json");
}

describe("catalog validation", () => {
  test("real repo catalog validates", () => {
    const result = validateCatalog();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.counts.games).toBe(2);
    expect(result.counts.mods).toBe(2);
    expect(result.counts.payloads).toBe(2);
    expect(result.counts.payloadFiles).toBe(11);
  });

  test("valid temp fixture validates", () => {
    withFixture((fixture) => {
      const result = validateCatalog(fixture.root);
      expect(result.errors).toEqual([]);
      expect(result.ok).toBe(true);
    });
  });

  test("rejects bad source JSON and schema failures", () => {
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      game.unknown_field = true;
      writeJson(fixtureGamePath(fixture), game);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/additional properties|unknown_field/);
    });
    withFixture((fixture) => {
      writeFileSync(fixtureGamePath(fixture), "{not valid json");
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/invalid JSON/);
    });
  });

  test("rejects duplicate game and mod ids", () => {
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      writeJson(join(fixture.paths.gamesDir, "duplicate.json"), game);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/duplicate game id/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      writeJson(join(fixture.paths.modsDir, "shadow-of-mordor-goty", "duplicate.json"), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/duplicate mod id/);
    });
  });

  test("rejects mod referencing unknown game and game referencing unknown mod", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.game_id = "unknown-game";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/unknown game "unknown-game"/);
    });
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      game.mods = ["missing-mod"];
      writeJson(fixtureGamePath(fixture), game);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/unknown mod "missing-mod"/);
    });
  });

  test("rejects missing payload archive and mismatched payload reference", () => {
    withFixture((fixture) => {
      rmSync(join(fixture.paths.payloadsDir, fixture.archive));
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/missing payload archive/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      (mod.payload as Record<string, unknown>).archive = "wrong-archive.zip";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/does not match payload index archive/);
    });
  });

  test("rejects payload archive hash mismatch", () => {
    withFixture((fixture) => {
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.sha256 = "0".repeat(64);
      writeJson(fixture.paths.payloadIndexFile, index);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/archive sha256 mismatch/);
    });
  });

  test("rejects tampered zip contents even when outer archive hash matches", () => {
    withFixture((fixture) => {
      const tamperedFiles = [
        { name: "font.bin", data: new TextEncoder().encode("greek-font-DATA") },
        { name: "extra.bin", data: new TextEncoder().encode("extra-data") },
      ];
      const zip = zipSync(
        Object.fromEntries(tamperedFiles.map((file) => [file.name, file.data])),
        { level: 9 },
      );
      writeFileSync(join(fixture.paths.payloadsDir, fixture.archive), zip);
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.sha256 = sha256Bytes(zip);
      payloads[0]!.size = zip.length;
      writeJson(fixture.paths.payloadIndexFile, index);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/payload file "font\.bin" sha256 mismatch/);
    });
  });

  test("accepts package zips with payload files under payload/ and extra package files", () => {
    const encoder = new TextEncoder();
    withFixture((fixture) => {
      const zipEntries: Record<string, Uint8Array> = {
        "README.md": encoder.encode("readme"),
        "tools/install.py": encoder.encode("print(1)"),
        "payload/SHA256SUMS": encoder.encode("sums"),
      };
      for (const file of fixture.files) zipEntries[`payload/${file.name}`] = file.data;
      const zip = zipSync(zipEntries, { level: 9 });
      writeFileSync(join(fixture.paths.payloadsDir, fixture.archive), zip);
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.sha256 = sha256Bytes(zip);
      payloads[0]!.size = zip.length;
      writeJson(fixture.paths.payloadIndexFile, index);
      const result = validateCatalog(fixture.root);
      expect(result.errors).toEqual([]);
      expect(result.ok).toBe(true);
    });
  });

  test("rejects unsafe extra entries in package zips", () => {
    const encoder = new TextEncoder();
    withFixture((fixture) => {
      const zipEntries: Record<string, Uint8Array> = {
        "../evil.bin": encoder.encode("evil"),
        "tools/../escape.py": encoder.encode("escape"),
      };
      for (const file of fixture.files) zipEntries[`payload/${file.name}`] = file.data;
      const zip = zipSync(zipEntries, { level: 9 });
      writeFileSync(join(fixture.paths.payloadsDir, fixture.archive), zip);
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.sha256 = sha256Bytes(zip);
      payloads[0]!.size = zip.length;
      writeJson(fixture.paths.payloadIndexFile, index);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/unsafe zip entry name/);
    });
  });

  test("rejects recipe payload_file missing from payload files", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      const files = styles[0]!.files as Record<string, unknown>[];
      files[0]!.payload_file = "missing.bin";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/payload_file "missing\.bin" is not present in payload\.files/);
    });
  });

  test("rejects unsafe recipe dest path traversal", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      const files = styles[0]!.files as Record<string, unknown>[];
      files[0]!.dest = "../evil.bin";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/dest is not a safe relative path/);
    });
    expect(isSafeRelativePath("el_overlay/font.bin")).toBe(true);
    expect(isSafeRelativePath("../evil.bin")).toBe(false);
    expect(isSafeRelativePath("/abs/path")).toBe(false);
    expect(isSafeRelativePath("el_overlay\\font.bin")).toBe(false);
    expect(isSafeRelativePath("el_overlay//font.bin")).toBe(false);
  });

  test("rejects wrong config line strategy, path, and crlf requirement", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const cl = recipe.config_line as Record<string, unknown>;
      cl.strategy = "insert_after_hotchunk";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/strategy .* is wrong for game/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const cl = recipe.config_line as Record<string, unknown>;
      cl.path = "x64/other.archcfg";
      cl.require_crlf = false;
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      const text = result.errors.join("\n");
      expect(text).toMatch(/path must be "x64\/default\.archcfg"/);
      expect(text).toMatch(/require_crlf must be true/);
    });
  });

  test("rejects compat archive mode referencing missing payload files", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      const compat = styles[0]!.compat_archive_mode as Record<string, unknown>;
      compat.required_payload_files = ["font.bin", "ghost.bin"];
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/required payload file "ghost\.bin" is not present in payload\.files/);
    });
  });

  test("rejects invalid recipe styles and accepts source payload url overrides", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      recipe.styles = [];
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/styles/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      styles[1]!.id = styles[0]!.id;
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/duplicate recipe style id/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.payload = {
        id: fixture.payloadId,
        archive: fixture.archive,
        url: "https://github.com/example/releases/download/v0.2.0/fixture-greek-0.2.0.zip",
      };
      writeJson(fixtureModPath(fixture), mod);
      const catalog = buildCatalog({
        repoRoot: fixture.root,
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      });
      expect(catalog.games[0]!.mods[0]!.payload.url).toBe(mod.payload.url);
    });
  });

  test("rejects empty platforms, invalid dates, and missing or empty credits", () => {
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      game.platforms = [];
      writeJson(fixtureGamePath(fixture), game);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/platforms/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.released_at = "2026-02-30";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/released_at is not a valid date/);
    });
    withFixture((fixture) => {
      rmSync(join(fixture.paths.catalogDir, "credits", "shadow-of-mordor-goty.md"));
      let result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/credits_ref file not found/);
      writeFileSync(join(fixture.paths.catalogDir, "credits", "shadow-of-mordor-goty.md"), "  \n");
      result = validateCatalog(fixture.root);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/credits_ref file is empty/);
    });
  });
});

describe("catalog build", () => {
  test("real repo build emits deterministic catalog, copies, checksums, and schema-valid JSON", () => {
    const catalog = buildCatalog({
      siteUrl: FIXED_SITE_URL,
      generatedAt: FIXED_GENERATED_AT,
      env: {},
    });
    expect(catalog.schema_version).toBe(1);
    expect(catalog.generated_at).toBe(FIXED_GENERATED_AT);
    expect(catalog.app_min_version).toBe(APP_MIN_VERSION);
    expect(catalog.site_url).toBe(FIXED_SITE_URL);
    expect(catalog.games.map((game) => game.id)).toEqual([
      "shadow-of-mordor-goty",
      "shadow-of-war",
    ]);
    expect(validateBuiltCatalogSchema(catalog)).toEqual([]);

    const paths = createCatalogPaths();
    const index = readJson(paths.payloadIndexFile) as {
      payloads: {
        id: string;
        archive: string;
        sha256: string;
        size: number;
        files: { name: string; sha256: string; size: number }[];
      }[];
    };
    const catalogText = readFileSync(paths.distCatalogFile, "utf8");
    expect(catalogText).not.toContain("file://");
    expect(readFileSync(paths.websiteCatalogFile, "utf8")).toBe(catalogText);
    expect(readFileSync(paths.websiteGeneratedCatalogFile, "utf8")).toBe(catalogText);

    for (const game of catalog.games) {
      expect(game.mods.length).toBeGreaterThan(0);
      for (const mod of game.mods) {
        const archive = mod.payload.url.split("/").pop();
        const payloadEntry = index.payloads.find((payload) => payload.archive === archive);
        expect(payloadEntry).toBeDefined();
        if (!payloadEntry) throw new Error("missing payload entry");
        const sourceMod = readJson(
          join(paths.modsDir, game.id, `${mod.id}.json`),
        ) as { payload?: { url?: string } };
        expect(mod.payload.url).toBe(
          sourceMod.payload?.url ?? `${FIXED_SITE_URL}/downloads/${payloadEntry.archive}`,
        );
        expect(mod.recipe.styles.length).toBeGreaterThan(0);
        expect(mod.payload.sha256).toBe(payloadEntry.sha256);
        expect(mod.payload.size).toBe(payloadEntry.size);
        expect(mod.payload.files).toEqual(payloadEntry.files);
        expect(Object.keys(mod.payload).sort()).toEqual(["files", "sha256", "size", "url"]);

        const distDownload = join(paths.distDownloadsDir, payloadEntry.archive);
        const websiteDownload = join(paths.websiteDownloadsDir, payloadEntry.archive);
        expect(existsSync(distDownload)).toBe(true);
        expect(existsSync(websiteDownload)).toBe(true);
        expect(sha256File(distDownload)).toBe(payloadEntry.sha256);
        expect(sha256File(websiteDownload)).toBe(payloadEntry.sha256);
        expect(
          bytesEqual(
            readBytes(distDownload),
            readBytes(join(paths.payloadsDir, payloadEntry.archive)),
          ),
        ).toBe(true);
      }
    }

    const checksumLines = readFileSync(paths.distChecksumsFile, "utf8").trimEnd().split("\n");
    const expectedRelPaths = [
      "catalog/v1/catalog.json",
      ...index.payloads.map((payload) => `downloads/${payload.archive}`).sort(),
    ];
    expect(checksumLines.map((line) => line.split("  ")[1])).toEqual([...expectedRelPaths].sort());
    for (const line of checksumLines) {
      const [hash, relPath] = line.split("  ");
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(relPath).toBeDefined();
      if (!relPath) throw new Error("missing checksum path");
      expect(sha256File(join(paths.distDir, relPath))).toBe(hash as string);
    }

    const before = new Map<string, Uint8Array>();
    for (const file of [
      paths.distCatalogFile,
      paths.distChecksumsFile,
      paths.websiteCatalogFile,
      paths.websiteGeneratedCatalogFile,
      ...index.payloads.map((payload) => join(paths.distDownloadsDir, payload.archive)),
      ...index.payloads.map((payload) => join(paths.websiteDownloadsDir, payload.archive)),
    ]) {
      before.set(file, readBytes(file));
    }
    buildCatalog({ siteUrl: FIXED_SITE_URL, generatedAt: FIXED_GENERATED_AT, env: {} });
    for (const [file, bytes] of before) {
      expect(bytesEqual(readBytes(file), bytes)).toBe(true);
    }

    expect(
      checkCatalogOutputs({
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      }).ok,
    ).toBe(true);

    const cli = Bun.spawnSync(
      [
        process.execPath,
        "run",
        "scripts/catalog/build.ts",
        "--check",
        "--site-url",
        FIXED_SITE_URL,
        "--generated-at",
        FIXED_GENERATED_AT,
      ],
      { cwd: DEFAULT_REPO_ROOT, env: { ...process.env, ELLINIFY_SITE_URL: "", SOURCE_DATE_EPOCH: "" } },
    );
    expect(cli.exitCode).toBe(0);

    const tampedWebsiteCatalog = join(paths.websitePublicDir, "catalog", "v1", "catalog.json");
    writeFileSync(tampedWebsiteCatalog, `${readFileSync(tampedWebsiteCatalog, "utf8")}\n`);
    const tamperCheck = checkCatalogOutputs({
      siteUrl: FIXED_SITE_URL,
      generatedAt: FIXED_GENERATED_AT,
      env: {},
    });
    expect(tamperCheck.ok).toBe(false);
    expect(tamperCheck.errors.join("\n")).toMatch(/out of date: website\/public\/catalog\/v1\/catalog\.json/);
    buildCatalog({ siteUrl: FIXED_SITE_URL, generatedAt: FIXED_GENERATED_AT, env: {} });
    expect(
      checkCatalogOutputs({
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      }).ok,
    ).toBe(true);
  }, 30000);

  test("temp fixture build supports check, inference, stale cleanup, and tamper detection", () => {
    withFixture((fixture) => {
      const options = {
        repoRoot: fixture.root,
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      };
      const catalog = buildCatalog(options);
      expect(catalog.games).toHaveLength(1);
      expect(catalog.games[0]!.mods[0]!.payload.url).toBe(
        `${FIXED_SITE_URL}/downloads/${fixture.archive}`,
      );
      expect(validateBuiltCatalogSchema(catalog, fixture.root)).toEqual([]);
      expect(existsSync(fixture.paths.distCatalogFile)).toBe(true);
      expect(existsSync(fixture.paths.websiteCatalogFile)).toBe(true);
      expect(existsSync(fixture.paths.websiteGeneratedCatalogFile)).toBe(true);
      expect(existsSync(join(fixture.paths.distDownloadsDir, fixture.archive))).toBe(true);
      expect(existsSync(join(fixture.paths.websiteDownloadsDir, fixture.archive))).toBe(true);
      expect(readFileSync(fixture.paths.websiteGeneratedCatalogFile, "utf8")).not.toContain("file://");

      expect(checkCatalogOutputs(options).ok).toBe(true);
      expect(checkCatalogOutputs({ repoRoot: fixture.root, env: {} }).ok).toBe(true);

      const before = readBytes(fixture.paths.distCatalogFile);
      buildCatalog(options);
      expect(bytesEqual(readBytes(fixture.paths.distCatalogFile), before)).toBe(true);

      const staleFile = join(fixture.paths.websiteCatalogDir, "stale.json");
      writeFileSync(staleFile, "{}\n");
      const staleCheck = checkCatalogOutputs(options);
      expect(staleCheck.ok).toBe(false);
      expect(staleCheck.errors.join("\n")).toMatch(/unexpected stale file/);
      buildCatalog(options);
      expect(existsSync(staleFile)).toBe(false);
      expect(checkCatalogOutputs(options).ok).toBe(true);

      const distZip = join(fixture.paths.distDownloadsDir, fixture.archive);
      const zipBytes = readBytes(distZip);
      zipBytes[0] = (zipBytes[0] ?? 0) ^ 0xff;
      writeFileSync(distZip, zipBytes);
      const tamperCheck = checkCatalogOutputs(options);
      expect(tamperCheck.ok).toBe(false);
      expect(tamperCheck.errors.join("\n")).toMatch(/out of date: dist\/downloads/);
      buildCatalog(options);
      expect(checkCatalogOutputs(options).ok).toBe(true);

      rmSync(fixture.paths.distChecksumsFile);
      const missingCheck = checkCatalogOutputs(options);
      expect(missingCheck.ok).toBe(false);
      expect(missingCheck.errors.join("\n")).toMatch(/missing output: dist\/checksums\.sha256/);
      buildCatalog(options);
      expect(checkCatalogOutputs(options).ok).toBe(true);
    });
  });

  test("rejects invalid site URLs, generated_at, and missing file:// URLs in build", () => {
    expect(normalizeSiteUrl("https://example.com/")).toBe("https://example.com");
    expect(normalizeSiteUrl("http://127.0.0.1:8787/")).toBe("http://127.0.0.1:8787");
    expect(() => normalizeSiteUrl("not a url")).toThrow(/invalid site URL/);
    expect(() => normalizeSiteUrl("ftp://example.com")).toThrow(/http\(s\)/);
    expect(() => normalizeSiteUrl("file:///tmp/site")).toThrow(/http\(s\)/);
    expect(() => normalizeSiteUrl("https://example.com/?x=1")).toThrow(/query or fragment/);

    withFixture((fixture) => {
      expect(() =>
        buildCatalog({
          repoRoot: fixture.root,
          siteUrl: "file:///tmp/site",
          generatedAt: FIXED_GENERATED_AT,
          env: {},
        }),
      ).toThrow(/http\(s\)/);
      expect(() =>
        buildCatalog({
          repoRoot: fixture.root,
          siteUrl: FIXED_SITE_URL,
          generatedAt: "not-a-timestamp",
          env: {},
        }),
      ).toThrow(/invalid --generated-at/);
      expect(() =>
        buildCatalog({
          repoRoot: fixture.root,
          siteUrl: FIXED_SITE_URL,
          env: { SOURCE_DATE_EPOCH: "not-a-number" },
        }),
      ).toThrow(/SOURCE_DATE_EPOCH/);
      expect(() =>
        buildCatalog({
          repoRoot: fixture.root,
          siteUrl: "https://example.com/",
          generatedAt: FIXED_GENERATED_AT,
          env: {},
        }),
      ).not.toThrow();
      const catalogText = readFileSync(fixture.paths.distCatalogFile, "utf8");
      expect(catalogText).not.toContain("file://");
      expect(readJson(fixture.paths.distCatalogFile).site_url).toBe("https://example.com");
    });
  });

  test("resolves Vercel environment URLs with explicit env first", () => {
    expect(resolveSiteUrl(undefined, {})).toBe("https://ellinify.remiservices.uk");
    expect(
      resolveSiteUrl(undefined, {
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "ellinify.vercel.app",
        VERCEL_URL: "ellinify-git-main.vercel.app",
      }),
    ).toBe("https://ellinify.vercel.app");
    expect(
      resolveSiteUrl(undefined, {
        VERCEL_ENV: "preview",
        VERCEL_PROJECT_PRODUCTION_URL: "ellinify.vercel.app",
        VERCEL_URL: "ellinify-abc.vercel.app",
      }),
    ).toBe("https://ellinify-abc.vercel.app");
    expect(
      resolveSiteUrl(undefined, {
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "ellinify.vercel.app",
        SITE_URL: "https://site.example/",
      }),
    ).toBe("https://site.example");
    expect(
      resolveSiteUrl(undefined, {
        VERCEL_PROJECT_PRODUCTION_URL: "https://ellinify.example/",
        VERCEL_URL: "preview.example",
        ELLINIFY_SITE_URL: "https://explicit.example",
      }),
    ).toBe("https://explicit.example");
  });

  test("uses --site-url > env > default precedence and SOURCE_DATE_EPOCH", () => {
    withFixture((fixture) => {
      buildCatalog({
        repoRoot: fixture.root,
        env: { ELLINIFY_SITE_URL: "https://env.example/", SOURCE_DATE_EPOCH: "1798416000" },
      });
      let built = readJson(fixture.paths.distCatalogFile);
      expect(built.site_url).toBe("https://env.example");
      expect(built.generated_at).toBe("2026-12-28T00:00:00Z");

      buildCatalog({
        repoRoot: fixture.root,
        siteUrl: "https://cli.example/",
        env: { ELLINIFY_SITE_URL: "https://env.example/", SOURCE_DATE_EPOCH: "1798416000" },
      });
      built = readJson(fixture.paths.distCatalogFile);
      expect(built.site_url).toBe("https://cli.example");

      buildCatalog({
        repoRoot: fixture.root,
        siteUrl: "https://cli.example",
        generatedAt: "2026-01-02T03:04:05+02:00",
        env: { SOURCE_DATE_EPOCH: "1798416000" },
      });
      built = readJson(fixture.paths.distCatalogFile);
      expect(built.generated_at).toBe("2026-01-02T03:04:05+02:00");
    });
  });

  test("parses build CLI arguments", () => {
    expect(parseBuildArgs(["--site-url", "https://x.test", "--generated-at", "2026-12-29T00:00:00Z", "--check"])).toEqual({
      siteUrl: "https://x.test",
      generatedAt: "2026-12-29T00:00:00Z",
      check: true,
    });
    expect(parseBuildArgs(["--site-url=https://y.test"])).toEqual({
      siteUrl: "https://y.test",
      check: false,
    });
    expect(() => parseBuildArgs(["--unknown"])).toThrow(/unknown argument/);
    expect(() => parseBuildArgs(["--site-url"])).toThrow(/missing value/);
  });
});
