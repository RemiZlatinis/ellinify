import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, expectTypeOf, it } from "vitest";

import sourceSchemaText from "../../catalog/schema/source.schema.json?raw";
import catalogSchemaText from "../../catalog/schema/catalog.schema.json?raw";
import payloadsSchemaText from "../../catalog/schema/payloads.schema.json?raw";

import {
  ERROR_CODES,
  INSTALL_PROGRESS_EVENT,
  isErrorCode,
} from "./contracts";
import type {
  ApiError,
  AppStateView,
  BuiltCatalog,
  BuiltGame,
  BuiltMod,
  CommandArgsMap,
  CommandResultMap,
  ErrorCode,
  InstallProgressEvent,
  InstallResultView,
  InstallStateView,
  InstallStatus,
  OpenKnownPathArgs,
  PayloadIndex,
  PayloadSpec,
  RestoreResultView,
  SourceGame,
  SourceMod,
} from "./contracts";

const SHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const sourceGameSom: SourceGame = {
  schema_version: 1,
  id: "shadow-of-mordor-goty",
  title: "Middle-earth™: Shadow of Mordor™ — Game of the Year Edition",
  title_el: "Middle-earth: Shadow of Mordor — Game of the Year Edition",
  summary_el: "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (GOTY, Steam).",
  stores: [{ store: "steam", app_id: "241930", steam_dir_hints: ["ShadowOfMordor"] }],
  platforms: ["windows", "linux"],
  validation: {
    strong_markers: ["x64/default.archcfg", "x64/ShadowOfMordor.exe", "ShadowOfMordor.exe"],
    loose_globs: ["*.arch05"],
  },
  mods: ["greek-el"],
};

const sourceGameSow: SourceGame = {
  schema_version: 1,
  id: "shadow-of-war",
  title: "Middle-earth™: Shadow of War™",
  title_el: "Middle-earth: Shadow of War",
  summary_el: "Ελληνική μετάφραση κειμένων για το Shadow of War (Steam).",
  stores: [{ store: "steam", app_id: "356190", steam_dir_hints: ["ShadowOfWar", "Shadow of War"] }],
  platforms: ["windows", "linux"],
  validation: {
    strong_markers: ["x64/default.archcfg", "x64/ShadowOfWar.exe", "ShadowOfWar.exe"],
    loose_globs: ["*.arch06", "x64/*.arch06"],
  },
  mods: ["greek-el"],
};

const sourceModSom: SourceMod = {
  schema_version: 1,
  game_id: "shadow-of-mordor-goty",
  id: "greek-el",
  name_el: "Ελληνικά (Κείμενο)",
  version: "0.1.0",
  released_at: "2026-12-29",
  summary_el: "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
  payload: { id: "shadow-of-mordor-greek", archive: "shadow-of-mordor-greek-0.1.0.zip" },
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
          {
            payload_file: "globalresources_en.embb",
            dest: "el_overlay/globalbundles/globalresources_en.embb",
          },
          {
            payload_file: "font_latin.embb",
            dest: "el_overlay/interface/bundles/gfx/font_latin.embb",
          },
        ],
        compat_archive_mode: {
          kind: "som-archive",
          required_payload_files: [
            "globalresources_en.embb",
            "globalresources_en.bndlxml05",
            "font_latin.embb",
            "font_latin.bndlxml05",
          ],
        },
      },
    ],
  },
  backup: { dir: "_ellinify_backup", legacy_dirs: ["_greek_mod_backup"] },
  notes_el: [
    "Στο Steam: Ιδιότητες → Γλώσσα → English.",
    "Τα αγγλικά voice μένουν αγγλικά.",
  ],
  changelog_el: [{ version: "0.1.0", date: "2026-12-29", items_el: ["Αρχική κυκλοφορία"] }],
  credits_ref: "catalog/credits/shadow-of-mordor-goty.md",
  license: "Fan-made localization (see credits)",
};

const sourceModSow: SourceMod = {
  schema_version: 1,
  game_id: "shadow-of-war",
  id: "greek-el",
  name_el: "Ελληνικά (Κείμενο)",
  version: "0.1.0",
  released_at: "2026-12-29",
  summary_el: "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
  payload: { id: "shadow-of-war-greek", archive: "shadow-of-war-greek-0.1.0.zip" },
  recipe: {
    kind: "overlay",
    config_line: {
      path: "x64/default.archcfg",
      line: "..\\el_overlay",
      strategy: "insert_after_hotchunk",
      require_crlf: true,
    },
    styles: [
      {
        id: "full",
        name_el: "Πλήρη ελληνικά",
        description_el: "Όλα τα κείμενα στα ελληνικά.",
        files: [
          { payload_file: "string.strdb", dest: "el_overlay/database/string/enus/string.strdb" },
          {
            payload_file: "font_latin.embb",
            dest: "el_overlay/interface/bundles/gfx/font_latin.embb",
          },
          {
            payload_file: "font_latin.bndl",
            dest: "el_overlay/interface/bundles/gfx/font_latin.bndl",
          },
          {
            payload_file: "fonts_latin.gfx",
            dest: "el_overlay/interface/fonts/fonts_latin.gfx",
          },
        ],
      },
    ],
  },
  backup: { dir: "_ellinify_backup", legacy_dirs: ["_greek_mod_backup"] },
  notes_el: [
    "Στο Steam: Ιδιότητες → Γλώσσα → English.",
    "Τα αγγλικά voice μένουν αγγλικά.",
  ],
  changelog_el: [{ version: "0.1.0", date: "2026-12-29", items_el: ["Αρχική κυκλοφορία"] }],
  credits_ref: "catalog/credits/shadow-of-war.md",
  license: "Fan-made localization (see credits)",
};

const payloadSpec: PayloadSpec = {
  url: "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip",
  sha256: SHA,
  size: 123,
  files: [{ name: "globalresources_en.embb", sha256: SHA, size: 3951288 }],
};

const builtModSom: BuiltMod = {
  ...sourceModSom,
  payload: payloadSpec,
};

const builtGameSom: BuiltGame = {
  ...sourceGameSom,
  mods: [builtModSom],
};

const builtCatalog: BuiltCatalog = {
  schema_version: 1,
  generated_at: "2026-12-29T00:00:00Z",
  app_min_version: "0.1.0",
  site_url: "https://ellinify.example",
  games: [builtGameSom],
};

const payloadIndex: PayloadIndex = {
  schema_version: 1,
  payloads: [
    {
      id: "shadow-of-mordor-greek",
      archive: "shadow-of-mordor-greek-0.1.0.zip",
      sha256: SHA,
      size: 21635782,
      files: [
        {
          name: "font_latin.embb",
          sha256: "1fd80117bbca2a6c1e0822dca87929f46d194f4a6da9f2fe495d3b2d02cf08ac",
          size: 2793349,
        },
      ],
    },
  ],
};

const backupManifest = {
  manifest_version: 1,
  tool: "ellinify",
  app_version: "0.1.0",
  game_id: "shadow-of-mordor-goty",
  mod_id: "greek-el",
  mod_version: "0.1.0",
  recipe_kind: "overlay",
  status: "installing",
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
  game_dir: "/abs/path/to/game",
  archcfg: {
    path: "x64/default.archcfg",
    line: "..\\el_overlay",
    original_sha256: SHA,
    original_size: 140,
    installed_sha256: SHA,
    installed_size: 158,
    strategy: "append_end",
  },
  backed_up: [
    {
      path: "x64/default.archcfg",
      backup: "files/x64/default.archcfg",
      sha256: SHA,
      size: 140,
    },
  ],
  payloads: {
    "globalresources_en.embb": { sha256: SHA, size: 3951288 },
  },
  created: [
    {
      path: "el_overlay/globalbundles/globalresources_en.embb",
      payload: "globalresources_en.embb",
      sha256: SHA,
      size: 3951288,
    },
  ],
  archives: [],
  loose: [],
};

const archiveManifest = {
  manifest_version: 1,
  tool: "ellinify",
  app_version: "0.1.0",
  game_id: "shadow-of-mordor-goty",
  mod_id: "greek-el",
  mod_version: "0.1.0",
  recipe_kind: "archive",
  status: "installed",
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
  game_dir: "/abs/path/to/game",
  backed_up: [],
  payloads: {},
  created: [],
  archives: [
    {
      path: "global.arch05",
      backup: "files/global.arch05",
      original_sha256: SHA,
      original_size: 1024,
      installed_sha256: SHA,
      installed_size: 2048,
      backend: "builtin-stream",
      entries: [
        {
          path: "globalbundles\\globalresources_en.embb",
          payload: "globalresources_en.embb",
          original_size: 100,
          original_sha256: SHA,
          installed_sha256: SHA,
          installed_size: 3951288,
        },
      ],
    },
  ],
  loose: [],
};

const settings = {
  schema_version: 1,
  manual_game_dirs: { "shadow-of-mordor-goty": "/games/som" },
  catalog_url_override: "https://example.test/catalog.json",
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const sourceSchema = JSON.parse(sourceSchemaText) as Record<string, unknown>;
const catalogSchema = JSON.parse(catalogSchemaText) as Record<string, unknown>;
const payloadsSchema = JSON.parse(payloadsSchemaText) as Record<string, unknown>;

const validateSource = ajv.compile(sourceSchema);
const validateCatalog = ajv.compile(catalogSchema);
const validatePayloads = ajv.compile(payloadsSchema);

function compileDef(
  schema: Record<string, unknown>,
  name: string,
): ReturnType<typeof ajv.compile> {
  const defs = schema["$defs"];
  if (typeof defs !== "object" || defs === null) {
    throw new Error("schema is missing $defs");
  }
  const def = (defs as Record<string, unknown>)[name];
  if (typeof def !== "object" || def === null) {
    throw new Error(`schema is missing $defs.${name}`);
  }
  return ajv.compile({
    ...(def as Record<string, unknown>),
    $defs: defs as Record<string, unknown>,
  });
}

const validateBackupManifest = compileDef(catalogSchema, "backup_manifest");
const validateSettings = compileDef(catalogSchema, "settings");

function expectValid(
  validate: ReturnType<typeof ajv.compile>,
  data: unknown,
): void {
  const ok = validate(data);
  expect(ok, JSON.stringify(validate.errors)).toBe(true);
}

function expectInvalid(
  validate: ReturnType<typeof ajv.compile>,
  data: unknown,
): void {
  const ok = validate(data);
  expect(ok, "expected schema validation to fail").toBe(false);
}

describe("contracts: error codes", () => {
  it("lists all binding error codes without duplicates", () => {
    expect(ERROR_CODES).toHaveLength(28);
    expect(new Set(ERROR_CODES).size).toBe(28);
    for (const code of ERROR_CODES) {
      expect(code).toMatch(/^[A-Z][A-Z_]+$/);
      expect(isErrorCode(code)).toBe(true);
    }
    expect(isErrorCode("NOT_A_REAL_CODE")).toBe(false);
    expect(ERROR_CODES).toContain("CATALOG_FETCH_FAILED");
    expect(ERROR_CODES).toContain("CONFIG_INVALID_CRLF");
    expect(ERROR_CODES).toContain("INTERNAL_ERROR");
  });

  it("types error codes and API errors", () => {
    const code: ErrorCode = "CATALOG_INVALID";
    const error: ApiError = {
      code,
      message: "Το αρχείο καταλόγου δεν είναι έγκυρο.",
      detail: "bad json",
      retryable: false,
    };
    expect(error.code).toBe("CATALOG_INVALID");
    expect(isErrorCode(error.code)).toBe(true);
    expectTypeOf<ApiError["code"]>().toEqualTypeOf<string>();
    expectTypeOf<ErrorCode>().toExtend<string>();
    expectTypeOf<ErrorCode>().toEqualTypeOf<(typeof ERROR_CODES)[number]>();
  });
});

describe("contracts: API DTOs and commands", () => {
  it("types the app state view and progress events", () => {
    const installState: InstallStateView = {
      status: "not_installed",
      installedModId: null,
      installedVersion: null,
      installedAt: null,
      mode: null,
      installedStyle: null,
      check: null,
      messageEl: null,
    };
    const state = {
      app: {
        name: "Ellinify",
        version: "0.1.0",
        subtitleEl: "Ελληνικές μεταφράσεις για παιχνίδια PC",
        catalogUrl: "https://ellinify.example/catalog/v1/catalog.json",
        platform: "linux",
      },
      catalog: {
        source: "remote",
        fetchedAt: "2026-12-29T00:00:00Z",
        stale: false,
        error: null,
      },
      games: [
        {
          id: "shadow-of-mordor-goty",
          title: "Middle-earth™: Shadow of Mordor™ — Game of the Year Edition",
          titleEl: "Middle-earth: Shadow of Mordor — Game of the Year Edition",
          summaryEl: "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (GOTY, Steam).",
          platforms: ["windows", "linux"],
          stores: [{ store: "steam", appId: "241930" }],
          install: {
            detections: [
              { path: "/games/som", source: "steam", valid: true, problems: [] },
            ],
            manualPath: null,
            active: { path: "/games/som", source: "steam", valid: true, problems: [] },
            status: "ok",
          },
          mods: [
            {
              id: "greek-el",
              nameEl: "Ελληνικά (Κείμενο)",
              version: "0.1.0",
              sizeBytes: 21635782,
              releasedAt: "2026-12-29",
              summaryEl: "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
              notesEl: ["Στο Steam: Ιδιότητες → Γλώσσα → English."],
              changelogEl: [
                { version: "0.1.0", date: "2026-12-29", itemsEl: ["Αρχική κυκλοφορία"] },
              ],
              supportsArchiveMode: true,
              styles: [
                {
                  id: "full",
                  nameEl: "Πλήρη ελληνικά",
                  descriptionEl: "Όλα τα κείμενα στα ελληνικά.",
                },
              ],
              installState,
            },
          ],
        },
      ],
    } satisfies AppStateView;

    expect(state.games[0]?.mods[0]?.installState.status).toBe("not_installed");
    expect(state.catalog.source).toBe("remote");
    expect(INSTALL_PROGRESS_EVENT).toBe("install-progress");

    const progress: InstallProgressEvent = {
      gameId: "shadow-of-mordor-goty",
      phase: "downloading",
      percent: 42,
      downloadedBytes: 1024,
      totalBytes: 2048,
      messageEl: "Λήψη...",
    };
    expect(progress.phase).toBe("downloading");

    const check = {
      ok: true,
      items: [
        { id: "manifest", labelEl: "Αρχείο διαχείρισης", status: "ok", detailEl: null },
      ],
    } satisfies InstallResultView["check"];
    const installResult: InstallResultView = {
      gameId: "shadow-of-mordor-goty",
      modId: "greek-el",
      version: "0.1.0",
      installedPath: "/games/som",
      check,
      state,
    };
    const restoreResult: RestoreResultView = {
      gameId: "shadow-of-mordor-goty",
      kind: "none",
      outcome: "nothing_to_restore",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Δεν υπάρχει εγκατάσταση.",
      state,
    };
    expect(installResult.check.ok).toBe(true);
    expect(restoreResult.outcome).toBe("nothing_to_restore");
  });

  it("types command args and results", () => {
    const installArgs: CommandArgsMap["install_mod"] = {
      gameId: "shadow-of-mordor-goty",
      mode: "overlay",
    };
    const openArgs: OpenKnownPathArgs = {
      kind: "gameDir",
      gameId: "shadow-of-mordor-goty",
    };
    expect(installArgs.mode).toBe("overlay");
    expect(openArgs.kind).toBe("gameDir");
    expectTypeOf<InstallStatus>().toExtend<string>();
    expectTypeOf<CommandResultMap["install_mod"]>().toEqualTypeOf<InstallResultView>();
    expectTypeOf<CommandResultMap["restore_mod"]>().toEqualTypeOf<RestoreResultView>();
    expectTypeOf<CommandArgsMap["install_mod"]>().toEqualTypeOf<{
      gameId: string;
      mode?: "overlay" | "archive";
      style?: string;
    }>();
    expectTypeOf<BuiltMod["payload"]>().toEqualTypeOf<PayloadSpec>();
    expectTypeOf<BuiltGame["mods"]>().toEqualTypeOf<BuiltMod[]>();
  });
});

describe("contracts: JSON schemas validate §4.4 examples", () => {
  it("validates source games and mods", () => {
    expectValid(validateSource, sourceGameSom);
    expectValid(validateSource, sourceGameSow);
    expectValid(validateSource, sourceModSom);
    expectValid(validateSource, sourceModSow);
    expectValid(validateSource, {
      ...sourceGameSom,
      stores: [{ store: "gog", app_id: null }],
    });

    expectInvalid(validateSource, { ...sourceGameSom, extra: true });
    expectInvalid(validateSource, { ...sourceGameSom, id: "Shadow_Game" });
    expectInvalid(validateSource, { ...sourceGameSom, platforms: ["macos"] });
    expectInvalid(validateSource, { ...sourceGameSom, platforms: ["windows", "windows"] });
    expectInvalid(validateSource, {
      ...sourceGameSom,
      validation: { ...sourceGameSom.validation, strong_markers: ["../escape"] },
    });
    expectInvalid(validateSource, {
      ...sourceGameSom,
      validation: { ...sourceGameSom.validation, loose_globs: ["/etc/*.arch05"] },
    });
    expectInvalid(validateSource, {
      ...sourceGameSom,
      stores: [{ store: "steam", app_id: "steam-app" }],
    });

    expectInvalid(validateSource, { ...sourceModSom, extra: "nope" });
    expectInvalid(validateSource, { ...sourceModSom, version: "1.0" });
    expectInvalid(validateSource, { ...sourceModSom, released_at: "2026-13-01" });
    expectInvalid(validateSource, { ...sourceModSom, credits_ref: "/abs/credits.md" });
    expectInvalid(validateSource, { ...sourceModSom, notes_el: [""] });
    expectInvalid(validateSource, {
      ...sourceModSom,
      payload: { id: "shadow-of-mordor-greek", archive: "../evil.zip" },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      recipe: {
        ...sourceModSom.recipe,
        styles: [
          {
            ...sourceModSom.recipe.styles[0]!,
            files: [{ payload_file: "font_latin.embb", dest: "../escape.embb" }],
          },
        ],
      },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      recipe: { ...sourceModSom.recipe, styles: [] },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      recipe: {
        ...sourceModSom.recipe,
        config_line: { ...sourceModSom.recipe.config_line, strategy: "bogus" },
      },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      recipe: {
        ...sourceModSom.recipe,
        config_line: { ...sourceModSom.recipe.config_line, line: "..\\el_overlay\n" },
      },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      backup: { dir: "_ellinify_backup", legacy_dirs: ["../legacy"] },
    });
    expectInvalid(validateSource, {
      ...sourceModSom,
      changelog_el: [{ version: "0.1.0", date: "2026-12-29", items_el: [] }],
    });
  });

  it("validates built catalog and rejects unresolved payloads", () => {
    expectValid(validateCatalog, builtCatalog);

    const withUnknownRoot = { ...builtCatalog, extra: true };
    expectInvalid(validateCatalog, withUnknownRoot);
    expectInvalid(validateCatalog, { ...builtCatalog, schema_version: 2 });
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      generated_at: "2026-12-29",
    });
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: ["greek-el"] }],
    });

    const badMod = clone(builtModSom) as unknown as {
      payload: Record<string, unknown>;
    };
    badMod.payload["id"] = "shadow-of-mordor-greek";
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [badMod] }],
    });

    const badPayload = clone(builtModSom) as unknown as {
      payload: Record<string, unknown>;
    };
    badPayload.payload = { id: "shadow-of-mordor-greek", archive: "shadow-of-mordor-greek-0.1.0.zip" };
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [badPayload] }],
    });

    const badUrl = clone(builtModSom) as unknown as {
      payload: { url: string };
    };
    badUrl.payload.url = "ftp://example.test/payload.zip";
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [badUrl] }],
    });

    const badSha = clone(builtModSom) as unknown as {
      payload: { sha256: string };
    };
    badSha.payload.sha256 = "A".repeat(64);
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [badSha] }],
    });

    const badSize = clone(builtModSom) as unknown as {
      payload: { size: number };
    };
    badSize.payload.size = -1;
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [badSize] }],
    });

    const missingFiles = clone(builtModSom) as unknown as {
      payload: Record<string, unknown>;
    };
    delete missingFiles.payload["files"];
    expectInvalid(validateCatalog, {
      ...builtCatalog,
      games: [{ ...sourceGameSom, mods: [missingFiles] }],
    });
  });

  it("validates payload index examples and rejects unsafe names", () => {
    expectValid(validatePayloads, payloadIndex);
    expectInvalid(validatePayloads, { ...payloadIndex, extra: 1 });
    expectInvalid(validatePayloads, { ...payloadIndex, schema_version: 2 });
    expectInvalid(validatePayloads, {
      ...payloadIndex,
      payloads: [{ ...payloadIndex.payloads[0]!, sha256: "abc" }],
    });
    expectInvalid(validatePayloads, {
      ...payloadIndex,
      payloads: [{ ...payloadIndex.payloads[0]!, archive: "evil.tar.gz" }],
    });
    expectInvalid(validatePayloads, {
      ...payloadIndex,
      payloads: [{ ...payloadIndex.payloads[0]!, files: [] }],
    });
    expectInvalid(validatePayloads, {
      ...payloadIndex,
      payloads: [
        {
          ...payloadIndex.payloads[0]!,
          files: [{ name: "../escape.embb", sha256: SHA, size: 1 }],
        },
      ],
    });
  });

  it("validates backup manifest and settings definitions", () => {
    expectValid(validateBackupManifest, backupManifest);
    expectValid(validateBackupManifest, archiveManifest);
    expectValid(validateSettings, settings);
    expectValid(validateSettings, {
      schema_version: 1,
      manual_game_dirs: {},
      catalog_url_override: null,
    });
    expectValid(validateSettings, { schema_version: 1, manual_game_dirs: {} });

    expectInvalid(validateBackupManifest, { ...backupManifest, extra: true });
    expectInvalid(validateBackupManifest, { ...backupManifest, tool: "other" });
    expectInvalid(validateBackupManifest, { ...backupManifest, status: "broken" });
    expectInvalid(validateBackupManifest, { ...backupManifest, recipe_kind: "bogus" });
    expectInvalid(validateBackupManifest, {
      ...backupManifest,
      archcfg: { ...backupManifest.archcfg, path: "../default.archcfg" },
    });
    expectInvalid(validateBackupManifest, {
      ...backupManifest,
      payloads: { "../evil": { sha256: SHA, size: 1 } },
    });
    expectInvalid(validateBackupManifest, {
      ...backupManifest,
      created: [{ ...backupManifest.created[0]!, path: "../escape" }],
    });
    expectInvalid(validateBackupManifest, {
      ...archiveManifest,
      archives: [
        {
          ...archiveManifest.archives[0]!,
          entries: [
            {
              ...archiveManifest.archives[0]!.entries[0]!,
              original_sha256: "ABC",
            },
          ],
        },
      ],
    });
    expectInvalid(validateBackupManifest, {
      ...backupManifest,
      style: "Bad Style",
    });

    const missingLoose = clone(archiveManifest) as Record<string, unknown>;
    delete missingLoose["loose"];
    expectInvalid(validateBackupManifest, missingLoose);

    expectInvalid(validateSettings, { ...settings, extra: 1 });
    expectInvalid(validateSettings, { ...settings, schema_version: 2 });
    expectInvalid(validateSettings, {
      ...settings,
      manual_game_dirs: { Shadow_Game: "/games/som" },
    });
    expectInvalid(validateSettings, {
      ...settings,
      manual_game_dirs: { "shadow-of-mordor-goty": "" },
    });
  });
});
