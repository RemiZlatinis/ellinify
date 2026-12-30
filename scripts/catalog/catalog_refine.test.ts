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
  ARCHCFG_REL,
  DEFAULT_REPO_ROOT,
  MAX_PAYLOAD_ENTRIES,
  buildCatalog,
  checkCatalogOutputs,
  createCatalogPaths,
  expectedCompatArchiveModeForGame,
  formatAjvErrors,
  generateCatalogOutputs,
  isHttpUrl,
  isSafeFileName,
  isSafeGlob,
  isSafeRelativePath,
  isValidSemver,
  sha256Bytes,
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
  const root = mkdtempSync(join(tmpdir(), "ellinify-p04-"));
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
      strong_markers: [ARCHCFG_REL],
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
        path: ARCHCFG_REL,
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

function convertFixtureToShadowOfWar(fixture: Fixture): void {
  const game = readJson(fixtureGamePath(fixture));
  game.id = "shadow-of-war";
  writeJson(join(fixture.paths.gamesDir, "shadow-of-war.json"), game);
  rmSync(fixtureGamePath(fixture));

  const mod = readJson(fixtureModPath(fixture));
  mod.game_id = "shadow-of-war";
  const recipe = mod.recipe as Record<string, unknown>;
  const configLine = recipe.config_line as Record<string, unknown>;
  configLine.strategy = "insert_after_hotchunk";
  mkdirSync(join(fixture.paths.modsDir, "shadow-of-war"), { recursive: true });
  writeJson(join(fixture.paths.modsDir, "shadow-of-war", "greek-el.json"), mod);
  rmSync(join(fixture.paths.modsDir, "shadow-of-mordor-goty"), {
    recursive: true,
    force: true,
  });
}

function replacePayloadIndex(
  fixture: Fixture,
  zip: Uint8Array,
  files: readonly FixturePayloadFile[],
): void {
  writeFileSync(join(fixture.paths.payloadsDir, fixture.archive), zip);
  writeJson(fixture.paths.payloadIndexFile, {
    schema_version: 1,
    payloads: [
      {
        id: fixture.payloadId,
        archive: fixture.archive,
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
}

function expectValidationError(result: ReturnType<typeof validateCatalog>, pattern: RegExp): void {
  expect(result.ok).toBe(false);
  expect(result.errors.join("\n")).toMatch(pattern);
}

describe("catalog refine: source and semantic validation", () => {
  test("real catalog passes refined validation with expected counts", () => {
    const result = validateCatalog();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.counts).toEqual({ games: 2, mods: 2, payloads: 2, payloadFiles: 11 });
  });

  test("reports unknown nested properties with their names", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      recipe.extra_recipe_field = true;
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(
        validateCatalog(fixture.root),
        /unknown property "extra_recipe_field"/,
      );
    });
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      const stores = game.stores as Record<string, unknown>[];
      stores[0]!.unknown_store_field = "x";
      writeJson(fixtureGamePath(fixture), game);
      expectValidationError(
        validateCatalog(fixture.root),
        /unknown property "unknown_store_field"/,
      );
    });
    expect(
      formatAjvErrors([
        {
          instancePath: "/recipe",
          message: "must NOT have additional properties",
          params: { additionalProperty: "extra" },
        },
      ]),
    ).toEqual(['recipe: unknown property "extra"']);
  });

  test("rejects duplicate stores, duplicate app ids, and bad steam metadata", () => {
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      const stores = game.stores as Record<string, unknown>[];
      stores.push({ store: "steam", app_id: "999", steam_dir_hints: ["Other"] });
      writeJson(fixtureGamePath(fixture), game);
      expectValidationError(validateCatalog(fixture.root), /duplicate store "steam"/);
    });
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      const second = structuredClone(game);
      second.id = "shadow-of-war";
      writeJson(join(fixture.paths.gamesDir, "shadow-of-war.json"), second);
      expectValidationError(validateCatalog(fixture.root), /duplicate steam app_id "241930"/);
    });
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      const stores = game.stores as Record<string, unknown>[];
      stores[0]!.app_id = null;
      delete stores[0]!.steam_dir_hints;
      writeJson(fixtureGamePath(fixture), game);
      const result = validateCatalog(fixture.root);
      expectValidationError(result, /steam store requires a string app_id/);
      expect(result.errors.join("\n")).toMatch(
        /steam store requires at least one steam_dir_hints entry/,
      );
    });
  });

  test("requires archcfg in strong markers and non-blank game text", () => {
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      const validation = game.validation as Record<string, unknown>;
      validation.strong_markers = ["x64/ShadowOfMordor.exe"];
      writeJson(fixtureGamePath(fixture), game);
      expectValidationError(
        validateCatalog(fixture.root),
        /strong_markers must include "x64\/default\.archcfg"/,
      );
    });
    withFixture((fixture) => {
      const game = readJson(fixtureGamePath(fixture));
      game.title = " \t ";
      writeJson(fixtureGamePath(fixture), game);
      expectValidationError(validateCatalog(fixture.root), /title must not be empty/);
    });
  });

  test("rejects invalid semver, date drift, and changelog drift", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.version = "1.2";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(validateCatalog(fixture.root), /version is not valid semver/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const changelog = mod.changelog_el as Record<string, unknown>[];
      changelog[0]!.date = "2026-12-30";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expectValidationError(result, /changelog date .* is after released_at/);
      expect(result.errors.join("\n")).toMatch(
        /changelog date for version .* does not match released_at/,
      );
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const changelog = mod.changelog_el as Record<string, unknown>[];
      changelog.push(structuredClone(changelog[0]!));
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(validateCatalog(fixture.root), /duplicate changelog version/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.version = "0.2.0";
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expectValidationError(result, /changelog_el must include an entry for mod version/);
      expect(result.errors.join("\n")).toMatch(
        /changelog_el must include an entry for mod version/,
      );
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const changelog = mod.changelog_el as Record<string, unknown>[];
      changelog[0]!.date = "2026-02-30";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(validateCatalog(fixture.root), /date is not a valid date/);
    });
  });

  test("rejects blank mod text and duplicate/overlapping backup metadata", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.name_el = "   ";
      const notes = mod.notes_el as string[];
      notes[0] = "  ";
      const backup = mod.backup as Record<string, unknown>;
      backup.legacy_dirs = ["_ellinify_backup"];
      writeJson(fixtureModPath(fixture), mod);
      const result = validateCatalog(fixture.root);
      expectValidationError(result, /name_el must not be empty/);
      expect(result.errors.join("\n")).toMatch(/note must not be empty/);
      expect(result.errors.join("\n")).toMatch(/legacy_dirs must not include backup\.dir/);
    });
  });

  test("rejects credits_ref outside catalog/credits and unsafe payload urls", () => {
    withFixture((fixture) => {
      mkdirSync(join(fixture.paths.catalogDir, "other"), { recursive: true });
      writeFileSync(join(fixture.paths.catalogDir, "other", "credits.md"), "# Credits\n");
      const mod = readJson(fixtureModPath(fixture));
      mod.credits_ref = "catalog/other/credits.md";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(
        validateCatalog(fixture.root),
        /credits_ref must be a \.md file under catalog\/credits\//,
      );
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      (mod.payload as Record<string, unknown>).url = "file:///tmp/fixture.zip";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(
        validateCatalog(fixture.root),
        /payload\.url must be an absolute http\(s\) URL with a host/,
      );
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      (mod.payload as Record<string, unknown>).url =
        "https://user:pass@example.test/fixture.zip";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(
        validateCatalog(fixture.root),
        /payload\.url must be an absolute http\(s\) URL with a host/,
      );
    });
    expect(isHttpUrl("https://example.test/file.zip")).toBe(true);
    expect(isHttpUrl("http://127.0.0.1:8787/file.zip")).toBe(true);
    expect(isHttpUrl("file:///tmp/file.zip")).toBe(false);
    expect(isHttpUrl("https://user:pass@example.test/file.zip")).toBe(false);
    expect(isValidSemver("1.2.3-rc.1+build.5")).toBe(true);
    expect(isValidSemver("1.2")).toBe(false);
  });
});

describe("catalog refine: recipe styles and path safety", () => {
  test("rejects duplicate style names and destinations outside el_overlay", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      styles[1]!.name_el = styles[0]!.name_el;
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(validateCatalog(fixture.root), /duplicate recipe style name/);
    });
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      const files = styles[0]!.files as Record<string, unknown>[];
      files[0]!.dest = "x64/default.archcfg";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(
        validateCatalog(fixture.root),
        /dest must stay inside "el_overlay\/"/,
      );
    });
  });

  test("rejects compat archive mode on a game that does not support it", () => {
    withFixture((fixture) => {
      convertFixtureToShadowOfWar(fixture);
      expectValidationError(
        validateCatalog(fixture.root),
        /compat_archive_mode is not supported for game "shadow-of-war"/,
      );
      expect(expectedCompatArchiveModeForGame("shadow-of-war")).toBeUndefined();
      expect(expectedCompatArchiveModeForGame("shadow-of-mordor-goty")).toBe("som-archive");

      const modPath = join(fixture.paths.modsDir, "shadow-of-war", "greek-el.json");
      const mod = readJson(modPath);
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      delete styles[0]!.compat_archive_mode;
      writeJson(modPath, mod);
      expect(validateCatalog(fixture.root).errors).toEqual([]);
    });
  });

  test("rejects trailing-dot path segments and bad globs", () => {
    expect(isSafeRelativePath("el_overlay/font.bin")).toBe(true);
    expect(isSafeRelativePath("el_overlay/font.")).toBe(false);
    expect(isSafeRelativePath("el_overlay/font..bin")).toBe(false);
    expect(isSafeRelativePath("../escape")).toBe(false);
    expect(isSafeFileName("font.")).toBe(false);
    expect(isSafeGlob("*.arch05")).toBe(true);
    expect(isSafeGlob("x64/*.arch06")).toBe(true);
    expect(isSafeGlob("../*.arch05")).toBe(false);
    expect(isSafeGlob("x64/*.arch.")).toBe(false);

    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      const recipe = mod.recipe as Record<string, unknown>;
      const styles = recipe.styles as Record<string, unknown>[];
      const files = styles[0]!.files as Record<string, unknown>[];
      files[0]!.dest = "el_overlay/font.";
      writeJson(fixtureModPath(fixture), mod);
      expectValidationError(validateCatalog(fixture.root), /dest/);
    });
  });

  test("rejects unsafe payload archive names and missing archive references", () => {
    withFixture((fixture) => {
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.archive = "../../evil.zip";
      writeJson(fixture.paths.payloadIndexFile, index);
      const result = validateCatalog(fixture.root);
      expectValidationError(result, /archive name is not safe/);
    });
  });
});

describe("catalog refine: payload and zip limits", () => {
  test("rejects zero-size payload entries and files", () => {
    withFixture((fixture) => {
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.size = 0;
      writeJson(fixture.paths.payloadIndexFile, index);
      expectValidationError(validateCatalog(fixture.root), /payload size must be greater than 0/);
    });
    withFixture((fixture) => {
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      const files = payloads[0]!.files as Record<string, unknown>[];
      files[0]!.size = 0;
      writeJson(fixture.paths.payloadIndexFile, index);
      expectValidationError(
        validateCatalog(fixture.root),
        /payload file size must be greater than 0/,
      );
    });
  });

  test("rejects archives exceeding the entry limit and unsafe zip entries", () => {
    withFixture((fixture) => {
      const files: FixturePayloadFile[] = Array.from(
        { length: MAX_PAYLOAD_ENTRIES + 1 },
        (_, index) => ({
          name: `file_${String(index).padStart(3, "0")}.bin`,
          data: new TextEncoder().encode(`data-${index}`),
        }),
      );
      const zip = zipSync(
        Object.fromEntries(files.map((file) => [file.name, file.data])),
        { level: 9 },
      );
      replacePayloadIndex(fixture, zip, files);
      expectValidationError(
        validateCatalog(fixture.root),
        /payload archive has more than 256 entries \(limit\)/,
      );
    });
    withFixture((fixture) => {
      const files: FixturePayloadFile[] = [
        ...fixture.files,
        { name: "sub/../evil.bin", data: new TextEncoder().encode("nested") },
      ];
      const zip = zipSync(
        Object.fromEntries(files.map((file) => [file.name, file.data])),
        { level: 9 },
      );
      writeFileSync(join(fixture.paths.payloadsDir, fixture.archive), zip);
      const index = readJson(fixture.paths.payloadIndexFile);
      const payloads = index.payloads as Record<string, unknown>[];
      payloads[0]!.sha256 = sha256Bytes(zip);
      payloads[0]!.size = zip.length;
      writeJson(fixture.paths.payloadIndexFile, index);
      expectValidationError(
        validateCatalog(fixture.root),
        /payload archive guard: unsafe zip entry name "sub\/\.\.\/evil\.bin"/,
      );
    });
  });
});

describe("catalog refine: deterministic build and error reporting", () => {
  test("build errors include the source file and validation reason", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.name_el = " ";
      writeJson(fixtureModPath(fixture), mod);
      let message = "";
      try {
        buildCatalog({
          repoRoot: fixture.root,
          siteUrl: FIXED_SITE_URL,
          generatedAt: FIXED_GENERATED_AT,
          env: {},
        });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/catalog validation failed \(1 errors\):/);
      expect(message).toMatch(/catalog\/mods\/shadow-of-mordor-goty\/greek-el\.json/);
      expect(message).toMatch(/name_el must not be empty/);
    });
  });

  test("generated outputs are byte-identical across repeated builds", () => {
    withFixture((fixture) => {
      const options = {
        repoRoot: fixture.root,
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      };
      const first = generateCatalogOutputs(options);
      const second = generateCatalogOutputs(options);
      expect(first.catalogJson).toBe(second.catalogJson);
      expect([...first.files.keys()]).toEqual([...second.files.keys()]);
      for (const [filePath, bytes] of first.files) {
        expect(Buffer.from(second.files.get(filePath) ?? []).equals(Buffer.from(bytes))).toBe(true);
      }
      expect(first.catalog.games.map((game) => game.id)).toEqual(["shadow-of-mordor-goty"]);
      expect(first.catalog.generated_at).toBe(FIXED_GENERATED_AT);
    });
  });

  test("check and build managed the generated website directory", () => {
    withFixture((fixture) => {
      const options = {
        repoRoot: fixture.root,
        siteUrl: FIXED_SITE_URL,
        generatedAt: FIXED_GENERATED_AT,
        env: {},
      };
      buildCatalog(options);
      const staleFile = join(fixture.paths.websiteGeneratedDir, "stale.json");
      writeFileSync(staleFile, "{}\n");
      const staleCheck = checkCatalogOutputs(options);
      expect(staleCheck.ok).toBe(false);
      expect(staleCheck.errors.join("\n")).toMatch(
        /unexpected stale file: website\/src\/generated\/stale\.json/,
      );
      buildCatalog(options);
      expect(existsSync(staleFile)).toBe(false);
      expect(checkCatalogOutputs(options).ok).toBe(true);
      expect(existsSync(fixture.paths.websiteGeneratedCatalogFile)).toBe(true);
    });
  });

  test("validate CLI exits non-zero and prints clear errors for an invalid fixture", () => {
    withFixture((fixture) => {
      const mod = readJson(fixtureModPath(fixture));
      mod.version = "not-semver";
      writeJson(fixtureModPath(fixture), mod);
      const cli = Bun.spawnSync(
        [process.execPath, "run", "scripts/catalog/validate.ts", "--root", fixture.root],
        { cwd: DEFAULT_REPO_ROOT, env: { ...process.env } },
      );
      expect(cli.exitCode).toBe(1);
      const stderr = Buffer.from(cli.stderr).toString("utf8");
      expect(stderr).toMatch(/catalog:validate failed \(\d+ errors\):/);
      expect(stderr).toMatch(/greek-el\.json: version is not valid semver/);
    });
  });
});
