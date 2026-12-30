import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { payloadEntryName } from "../payloads/layout.ts";
import type {
  BuiltCatalog,
  BuiltGame,
  BuiltMod,
  PayloadIndex,
  PayloadIndexEntry,
  SourceGame,
  SourceMod,
} from "../../src/lib/contracts.ts";

export const FIXTURE_REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const FIXTURE_TIMESTAMP = "2026-12-29T00:00:00Z";
export const FIXTURE_GENERATED_AT = "2026-12-29T00:00:00Z";
export const FIXTURE_APP_MIN_VERSION = "0.1.0";
export const FIXTURE_SITE_URL = "https://ellinify.example";

export const SOM_GAME_ID = "shadow-of-mordor-goty";
export const SOW_GAME_ID = "shadow-of-war";

const SOM_STOCK_ARCHCFG = [
  "..\\global.arch05\r\n",
  "..\\ui_assets.arch05\r\n",
  "..\\ui_assets_patch.arch05\r\n",
  "..\\hotchunk.arch05\r\n",
  "..\\hotchunk_Patch.arch05\r\n",
  "..\\patch_1.arch05\r\n",
  "..\\Game\r\n",
].join("");

const SOW_STOCK_ARCHCFG = [
  "..\\Game\r\n",
  "\r\n",
  "; needed to support DLC content\r\n",
  "Game\r\n",
  "\r\n",
  "; file search order is from the bottom up\r\n",
  "..\\UI_Assets.Arch06\r\n",
  "..\\Global.Arch06\r\n",
  "..\\HotChunk.Arch06\r\n",
  "; DLC archives. '../' needed for steam, flat needed for UWP\r\n",
  "..\\HighMip.Arch06\r\n",
  "HighMip.Arch06\r\n",
  "..\\uhdmip.Arch06\r\n",
  "uhdmip.Arch06\r\n",
  "\r\n",
  "\r\n",
].join("");

const SOW_ARCHIVE_FILES = [
  "Game.arch06",
  "Global.Arch06",
  "UI_Assets.Arch06",
  "HotChunk.Arch06",
  "HighMip.Arch06",
  "uhdmip.Arch06",
];

interface FixtureLtarFile {
  name: string;
  bytes: Uint8Array;
}

interface FixtureLtarArchive {
  folder: string;
  files: FixtureLtarFile[];
}

const SOM_ARCHIVE_FIXTURES: Record<string, FixtureLtarArchive> = {
  "global.arch05": {
    folder: "globalbundles",
    files: [{ name: "base_assets.embb", bytes: new TextEncoder().encode("STOCK-BASE-ASSETS\n") }],
  },
  "ui_assets_patch.arch05": {
    folder: "interface\\ui",
    files: [{ name: "patch.gfx", bytes: new TextEncoder().encode("STOCK-UI-PATCH\n") }],
  },
  "hotchunk.arch05": {
    folder: "globalbundles",
    files: [{ name: "hotchunk.embb", bytes: new TextEncoder().encode("STOCK-HOTCHUNK\n") }],
  },
  "hotchunk_Patch.arch05": {
    folder: "globalbundles",
    files: [
      { name: "globalresources_en.embb", bytes: new TextEncoder().encode("STOCK-GLOBAL-STRINGS\n") },
      {
        name: "globalresources_en.bndlxml05",
        bytes: new TextEncoder().encode("STOCK-GLOBAL-MANIFEST\n"),
      },
      { name: "other.embb", bytes: new TextEncoder().encode("STOCK-OTHER-GLOBAL\n") },
    ],
  },
  "patch_1.arch05": {
    folder: "globalbundles",
    files: [{ name: "patch_1.embb", bytes: new TextEncoder().encode("STOCK-PATCH-1\n") }],
  },
  "ui_assets.arch05": {
    folder: "interface\\bundles\\gfx",
    files: [
      { name: "font_latin.embb", bytes: new TextEncoder().encode("STOCK-LATIN-FONT\n") },
      {
        name: "font_latin.bndlxml05",
        bytes: new TextEncoder().encode("STOCK-LATIN-FONT-MANIFEST\n"),
      },
      { name: "other.gfx", bytes: new TextEncoder().encode("STOCK-OTHER-GFX\n") },
    ],
  },
};

export type FixtureKind = "som" | "sow";

export interface FixtureGameSummary {
  gameId: string;
  gameDir: string;
  legacyGameDir: string | null;
  otherModGameDir: string | null;
}

export interface FixturePayloadSummary {
  id: string;
  archive: string;
  path: string;
  url: string;
  sha256: string;
  size: number;
}

export interface FixturesSummary {
  outDir: string;
  catalogFile: string;
  summaryFile: string;
  siteUrl: string | null;
  generatedAt: string;
  games: Partial<Record<FixtureKind, FixtureGameSummary>>;
  payloads: FixturePayloadSummary[];
}

export interface MakeFixturesOptions {
  outDir: string;
  kind?: "som" | "sow" | "all";
  siteUrl?: string;
  legacyInstalled?: boolean;
  legacySom?: boolean;
  legacySow?: boolean;
  otherMod?: boolean;
  repoRoot?: string;
  generatedAt?: string;
}

export interface FixturesCliArgs {
  outDir: string;
  kind: "som" | "sow" | "all";
  siteUrl?: string;
  legacyInstalled: boolean;
  legacySom: boolean;
  legacySow: boolean;
  otherMod: boolean;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function writeFixtureFile(filePath: string, data: Uint8Array | string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, data);
}

function insertCrlfLineAfter(stock: string, anchor: string, line: string): string {
  let output = "";
  let inserted = false;
  const chunks = stock.split(/(?<=\n)/);
  for (const chunk of chunks) {
    output += chunk;
    if (inserted) continue;
    const withoutLf = chunk.endsWith("\n") ? chunk.slice(0, -1) : chunk;
    const withoutCr = withoutLf.endsWith("\r") ? withoutLf.slice(0, -1) : withoutLf;
    if (withoutCr.trim().toLowerCase() === anchor.toLowerCase()) {
      output += `${line}\r\n`;
      inserted = true;
    }
  }
  if (!inserted) output += `${line}\r\n`;
  return output;
}

function somInstalledArchcfg(): string {
  return `${SOM_STOCK_ARCHCFG}..\\el_overlay\r\n`;
}

function sowInstalledArchcfg(): string {
  return insertCrlfLineAfter(SOW_STOCK_ARCHCFG, "..\\HotChunk.Arch06", "..\\el_overlay");
}

function somOtherModArchcfg(): string {
  return `${SOM_STOCK_ARCHCFG}..\\th\r\n`;
}

function sowOtherModArchcfg(): string {
  return insertCrlfLineAfter(SOW_STOCK_ARCHCFG, "..\\HotChunk.Arch06", "..\\th");
}

function writeBaseSomGame(gameDir: string): void {
  writeFixtureFile(join(gameDir, "x64/default.archcfg"), SOM_STOCK_ARCHCFG);
  writeFixtureFile(join(gameDir, "x64/ShadowOfMordor.exe"), "ELLINIFY-FIXTURE-SOM-EXE\n");
  writeFixtureFile(join(gameDir, "ShadowOfMordor.exe"), "ELLINIFY-FIXTURE-SOM-LAUNCHER\n");
  writeFixtureFile(join(gameDir, "global.arch05"), "ELLINIFY-FIXTURE-ARCH05\n");
  writeFixtureFile(join(gameDir, "ui_assets.arch05"), "ELLINIFY-FIXTURE-ARCH05-UI\n");
}

function writeBaseSowGame(gameDir: string): void {
  writeFixtureFile(join(gameDir, "x64/default.archcfg"), SOW_STOCK_ARCHCFG);
  writeFixtureFile(join(gameDir, "x64/ShadowOfWar.exe"), "ELLINIFY-FIXTURE-SOW-EXE\n");
  writeFixtureFile(join(gameDir, "ShadowOfWar.exe"), "ELLINIFY-FIXTURE-SOW-LAUNCHER\n");
  for (const name of SOW_ARCHIVE_FILES) {
    writeFixtureFile(join(gameDir, name), "ELLINIFY-FIXTURE-ARCH06\n");
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

function encodeRawLtarChunks(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += 65_536) {
    const data = bytes.subarray(offset, Math.min(offset + 65_536, bytes.length));
    const padding = (4 - ((8 + data.length) % 4)) % 4;
    const chunk = new Uint8Array(8 + data.length + padding);
    const view = new DataView(chunk.buffer);
    view.setInt32(0, data.length, true);
    view.setInt32(4, data.length, true);
    chunk.set(data, 8);
    chunk.fill(0x58, 8 + data.length);
    chunks.push(chunk);
  }
  return concatBytes(chunks);
}

function writeUint64(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
  view.setUint32(offset + 4, Math.floor(value / 0x1_0000_0000), true);
}

function buildLtar05Fixture(folder: string, sourceFiles: readonly FixtureLtarFile[]): Uint8Array {
  if (folder.length === 0 || folder.startsWith("\\") || folder.endsWith("\\")) {
    throw new Error(`invalid LTAR fixture folder: ${folder}`);
  }
  const files = [...sourceFiles].sort((left, right) => compareText(left.name, right.name));
  if (files.length === 0) throw new Error("LTAR fixture archive needs at least one file");
  if (files.some((file) => file.name.length === 0 || /[\\/\0]/.test(file.name))) {
    throw new Error("invalid LTAR fixture file name");
  }
  if (new Set(files.map((file) => file.name.toLowerCase())).size !== files.length) {
    throw new Error("duplicate LTAR fixture file name");
  }

  const nameOffsets = new Map<string, number>();
  const pathChunks: Uint8Array[] = [];
  let pathTableLength = 0;
  const addName = (name: string): number => {
    const existing = nameOffsets.get(name);
    if (existing !== undefined) return existing;
    const offset = pathTableLength;
    const nameBytes = new TextEncoder().encode(name);
    const nameChunk = new Uint8Array(nameBytes.length + 1);
    nameChunk.set(nameBytes);
    pathChunks.push(nameChunk);
    pathTableLength += nameChunk.length;
    const padding = (4 - (pathTableLength % 4)) % 4;
    if (padding > 0) {
      pathChunks.push(new Uint8Array(padding));
      pathTableLength += padding;
    }
    nameOffsets.set(name, offset);
    return offset;
  };

  addName("");
  const folderNameOffset = addName(folder);
  for (const file of files) addName(file.name);

  const pathTable = concatBytes(pathChunks);
  const streams = files.map((file) => encodeRawLtarChunks(file.bytes));
  const folderCount = 2;
  const dataStart = 48 + pathTable.length + files.length * 32 + folderCount * 16;
  let nextDataOffset = dataStart;
  const fileOffsets: number[] = [];
  for (const stream of streams) {
    fileOffsets.push(nextDataOffset);
    nextDataOffset += stream.length;
  }

  const output = new Uint8Array(nextDataOffset);
  const outputView = new DataView(output.buffer);
  output.set([0x4c, 0x54, 0x41, 0x52], 0);
  outputView.setUint32(4, 3, true);
  outputView.setUint32(8, pathTable.length, true);
  outputView.setUint32(12, folderCount, true);
  outputView.setUint32(16, files.length, true);
  outputView.setInt32(20, 1, true);
  output.set(pathTable, 48);

  const fileTableStart = 48 + pathTable.length;
  files.forEach((file, index) => {
    const tableOffset = fileTableStart + index * 32;
    const stream = streams[index];
    const dataOffset = fileOffsets[index];
    if (stream === undefined || dataOffset === undefined) {
      throw new Error("invalid LTAR fixture file table");
    }
    outputView.setInt32(tableOffset, nameOffsets.get(file.name) ?? -1, true);
    writeUint64(outputView, tableOffset + 4, dataOffset);
    writeUint64(outputView, tableOffset + 12, stream.length);
    writeUint64(outputView, tableOffset + 20, file.bytes.length);
    outputView.setUint32(tableOffset + 28, 9, true);
  });

  const folderTableStart = fileTableStart + files.length * 32;
  outputView.setInt32(folderTableStart, nameOffsets.get("") ?? -1, true);
  outputView.setInt32(folderTableStart + 4, 1, true);
  outputView.setInt32(folderTableStart + 8, -1, true);
  outputView.setInt32(folderTableStart + 12, 0, true);
  outputView.setInt32(folderTableStart + 16, folderNameOffset, true);
  outputView.setInt32(folderTableStart + 20, -1, true);
  outputView.setInt32(folderTableStart + 24, -1, true);
  outputView.setInt32(folderTableStart + 28, files.length, true);

  let dataOffset = dataStart;
  for (const stream of streams) {
    output.set(stream, dataOffset);
    dataOffset += stream.length;
  }
  return output;
}

function writeSomArchiveGame(gameDir: string): void {
  writeBaseSomGame(gameDir);
  for (const [name, archive] of Object.entries(SOM_ARCHIVE_FIXTURES)) {
    writeFixtureFile(join(gameDir, name), buildLtar05Fixture(archive.folder, archive.files));
  }
  for (const [path, contents] of [
    ["game/globalbundles/globalresources_en.embb", "STOCK-LOOSE-GLOBAL\n"],
    ["game/globalbundles/globalresources_en.bndlxml05", "STOCK-LOOSE-GLOBAL-MANIFEST\n"],
    ["game/interface/bundles/gfx/font_latin.embb", "STOCK-LOOSE-FONT\n"],
    ["game/interface/bundles/gfx/font_latin.bndlxml05", "STOCK-LOOSE-FONT-MANIFEST\n"],
  ] as const) {
    writeFixtureFile(join(gameDir, path), contents);
  }
}

function resetDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

function loadRepoCatalog(repoRoot: string): {
  games: Record<FixtureKind, SourceGame>;
  mods: Record<FixtureKind, SourceMod>;
  index: PayloadIndex;
} {
  const readJson = <T>(relativePath: string): T =>
    JSON.parse(readFileSync(join(repoRoot, relativePath), "utf8")) as T;
  return {
    games: {
      som: readJson<SourceGame>("catalog/games/shadow-of-mordor-goty.json"),
      sow: readJson<SourceGame>("catalog/games/shadow-of-war.json"),
    },
    mods: {
      som: readJson<SourceMod>("catalog/mods/shadow-of-mordor-goty/greek-el.json"),
      sow: readJson<SourceMod>("catalog/mods/shadow-of-war/greek-el.json"),
    },
    index: readJson<PayloadIndex>("catalog/payloads/index.json"),
  };
}

function payloadEntryFor(
  index: PayloadIndex,
  sourceMod: SourceMod,
): PayloadIndexEntry {
  const entry = index.payloads.find(
    (item) => item.id === sourceMod.payload.id && item.archive === sourceMod.payload.archive,
  );
  if (!entry) {
    throw new Error(
      `payload ${sourceMod.payload.id}/${sourceMod.payload.archive} missing in index.json`,
    );
  }
  return entry;
}

function payloadBytes(
  repoRoot: string,
  entry: PayloadIndexEntry,
  cache: Map<string, Record<string, Uint8Array>>,
): Record<string, Uint8Array> {
  const existing = cache.get(entry.archive);
  if (existing) return existing;
  const archivePath = join(repoRoot, "catalog/payloads", entry.archive);
  const extracted = unzipSync(new Uint8Array(readFileSync(archivePath)));
  const expectedNames = new Set(entry.files.map((file) => file.name));
  const payload: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(extracted)) {
    const flat = payloadEntryName(name, expectedNames);
    if (flat !== null) payload[flat] = data;
  }
  cache.set(entry.archive, payload);
  return payload;
}

function writeLegacyInstalled(
  repoRoot: string,
  kind: FixtureKind,
  baseGameDir: string,
  legacyDir: string,
  sourceMod: SourceMod,
  entry: PayloadIndexEntry,
  zipCache: Map<string, Record<string, Uint8Array>>,
): void {
  resetDir(legacyDir);
  mkdirSync(dirname(legacyDir), { recursive: true });
  cpSync(baseGameDir, legacyDir, { recursive: true });

  const isSom = kind === "som";
  const stock = isSom ? SOM_STOCK_ARCHCFG : SOW_STOCK_ARCHCFG;
  const installed = isSom ? somInstalledArchcfg() : sowInstalledArchcfg();
  const files = payloadBytes(repoRoot, entry, zipCache);
  const created: Array<Record<string, unknown>> = [];
  const style = sourceMod.recipe.styles[0];
  if (!style) {
    throw new Error(`mod ${sourceMod.id} has no recipe styles`);
  }
  for (const recipeFile of style.files) {
    const bytes = files[recipeFile.payload_file];
    if (!bytes) {
      throw new Error(
        `payload ${entry.archive} is missing ${recipeFile.payload_file}`,
      );
    }
    writeFixtureFile(join(legacyDir, recipeFile.dest), bytes);
    created.push({
      path: recipeFile.dest,
      sha256: sha256Hex(bytes),
      size: bytes.length,
      payload: recipeFile.payload_file,
    });
  }

  const payloadNames = [...new Set(style.files.map((file) => file.payload_file))];
  const payloads: Record<string, { sha256: string; size: number }> = {};
  for (const name of payloadNames) {
    const fileEntry = entry.files.find((file) => file.name === name);
    if (!fileEntry) throw new Error(`payload ${entry.archive} has no file ${name}`);
    payloads[name] = { sha256: fileEntry.sha256, size: fileEntry.size };
  }

  const backupDir = join(legacyDir, "_greek_mod_backup");
  writeFixtureFile(join(backupDir, "files/x64/default.archcfg"), stock);
  const archcfg: Record<string, unknown> = {
    path: "x64/default.archcfg",
    line: "..\\el_overlay",
    original_sha256: sha256Hex(stock),
    original_size: Buffer.byteLength(stock, "utf8"),
    installed_sha256: sha256Hex(installed),
    installed_size: Buffer.byteLength(installed, "utf8"),
    line_added: true,
  };
  if (!isSom) archcfg.after_hotchunk = true;
  const manifest: Record<string, unknown> = {
    manifest_version: 1,
    tool: isSom ? "shadow-of-mordor-greek" : "shadow-of-war-greek",
    package_version: sourceMod.version,
    mode: "overlay",
    style: style.id,
    status: "installed",
    created_at: FIXTURE_TIMESTAMP,
    updated_at: FIXTURE_TIMESTAMP,
    game_dir: legacyDir,
    archcfg,
    backed_up: [
      {
        path: "x64/default.archcfg",
        backup: "files/x64/default.archcfg",
        sha256: sha256Hex(stock),
        size: Buffer.byteLength(stock, "utf8"),
      },
    ],
    payloads,
    created,
  };
  if (!isSom) {
    manifest.font_overlay_rels = style.files
      .filter((file) => file.payload_file.startsWith("font"))
      .map((file) => file.dest);
    const overlayFiles: Record<string, string> = {};
    for (const file of style.files) {
      overlayFiles[file.dest] = file.payload_file;
    }
    manifest.overlay_files = overlayFiles;
  }
  writeFixtureFile(
    join(backupDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  writeFixtureFile(join(legacyDir, "x64/default.archcfg"), installed);
}

function normalizeSiteUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`--site-url must be http(s): ${raw}`);
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function makeFixtures(options: MakeFixturesOptions): FixturesSummary {
  const repoRoot = resolve(options.repoRoot ?? FIXTURE_REPO_ROOT);
  const outDir = resolve(options.outDir);
  const kind = options.kind ?? "all";
  const generatedAt = options.generatedAt ?? FIXTURE_GENERATED_AT;
  const siteUrl = options.siteUrl !== undefined ? normalizeSiteUrl(options.siteUrl) : null;
  const kinds: FixtureKind[] =
    kind === "all" ? ["som", "sow"] : kind === "som" ? ["som"] : ["sow"];

  mkdirSync(outDir, { recursive: true });
  const repoCatalog = loadRepoCatalog(repoRoot);
  const zipCache = new Map<string, Record<string, Uint8Array>>();
  const gamesSummary: Partial<Record<FixtureKind, FixtureGameSummary>> = {};
  const payloadsSummary: FixturePayloadSummary[] = [];
  const builtGames: BuiltGame[] = [];

  for (const fixtureKind of kinds) {
    const sourceGame = repoCatalog.games[fixtureKind];
    const sourceMod = repoCatalog.mods[fixtureKind];
    const entry = payloadEntryFor(repoCatalog.index, sourceMod);
    const payloadUrl =
      siteUrl !== null
        ? `${siteUrl}/downloads/${entry.archive}`
        : pathToFileURL(join(repoRoot, "catalog/payloads", entry.archive)).toString();

    const builtMod: BuiltMod = {
      schema_version: sourceMod.schema_version,
      game_id: sourceMod.game_id,
      id: sourceMod.id,
      name_el: sourceMod.name_el,
      version: sourceMod.version,
      released_at: sourceMod.released_at,
      summary_el: sourceMod.summary_el,
      payload: {
        url: payloadUrl,
        sha256: entry.sha256,
        size: entry.size,
        files: entry.files.map((file) => ({
          name: file.name,
          sha256: file.sha256,
          size: file.size,
        })),
      },
      recipe: sourceMod.recipe,
      backup: sourceMod.backup,
      notes_el: sourceMod.notes_el,
      changelog_el: sourceMod.changelog_el,
      credits_ref: sourceMod.credits_ref,
      license: sourceMod.license,
    };
    const builtGame: BuiltGame = {
      schema_version: sourceGame.schema_version,
      id: sourceGame.id,
      title: sourceGame.title,
      title_el: sourceGame.title_el,
      summary_el: sourceGame.summary_el,
      stores: sourceGame.stores,
      platforms: sourceGame.platforms,
      validation: sourceGame.validation,
      mods: [builtMod],
    };
    builtGames.push(builtGame);

    const gameDir = join(outDir, "games", fixtureKind);
    resetDir(gameDir);
    if (fixtureKind === "som") writeSomArchiveGame(gameDir);
    else writeBaseSowGame(gameDir);

    const wantLegacy =
      options.legacyInstalled === true ||
      (fixtureKind === "som" && options.legacySom === true) ||
      (fixtureKind === "sow" && options.legacySow === true);
    let legacyGameDir: string | null = null;
    if (wantLegacy) {
      legacyGameDir = join(outDir, "games", `${fixtureKind}-legacy`);
      writeLegacyInstalled(
        repoRoot,
        fixtureKind,
        gameDir,
        legacyGameDir,
        sourceMod,
        entry,
        zipCache,
      );
    }

    let otherModGameDir: string | null = null;
    if (options.otherMod === true) {
      otherModGameDir = join(outDir, "games", `${fixtureKind}-other-mod`);
      resetDir(otherModGameDir);
      mkdirSync(dirname(otherModGameDir), { recursive: true });
      cpSync(gameDir, otherModGameDir, { recursive: true });
      writeFixtureFile(
        join(otherModGameDir, "x64/default.archcfg"),
        fixtureKind === "som" ? somOtherModArchcfg() : sowOtherModArchcfg(),
      );
    }

    gamesSummary[fixtureKind] = {
      gameId: sourceGame.id,
      gameDir,
      legacyGameDir,
      otherModGameDir,
    };
    payloadsSummary.push({
      id: entry.id,
      archive: entry.archive,
      path: join(repoRoot, "catalog/payloads", entry.archive),
      url: payloadUrl,
      sha256: entry.sha256,
      size: entry.size,
    });
  }

  const catalog: BuiltCatalog = {
    schema_version: 1,
    generated_at: generatedAt,
    app_min_version: FIXTURE_APP_MIN_VERSION,
    site_url: siteUrl ?? FIXTURE_SITE_URL,
    games: builtGames,
  };
  const catalogFile = join(outDir, "catalog.json");
  writeFixtureFile(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);

  const summaryFile = join(outDir, "fixtures.json");
  const summary: FixturesSummary = {
    outDir,
    catalogFile,
    summaryFile,
    siteUrl,
    generatedAt,
    games: gamesSummary,
    payloads: payloadsSummary,
  };
  writeFixtureFile(summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

export function parseFixturesArgs(argv: readonly string[]): FixturesCliArgs {
  let outDir: string | undefined;
  let kind: "som" | "sow" | "all" = "all";
  let siteUrl: string | undefined;
  let legacyInstalled = false;
  let legacySom = false;
  let legacySow = false;
  let otherMod = false;

  const requireValue = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`missing value for ${flag}`);
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined || arg === "--") continue;
    if (arg === "--out") {
      outDir = requireValue(index, "--out");
      index += 1;
      continue;
    }
    if (arg.startsWith("--out=")) {
      outDir = arg.slice("--out=".length);
      continue;
    }
    if (arg === "--kind") {
      const value = requireValue(index, "--kind");
      index += 1;
      if (value !== "som" && value !== "sow" && value !== "all") {
        throw new Error(`invalid --kind (expected som|sow|all): ${value}`);
      }
      kind = value;
      continue;
    }
    if (arg.startsWith("--kind=")) {
      const value = arg.slice("--kind=".length);
      if (value !== "som" && value !== "sow" && value !== "all") {
        throw new Error(`invalid --kind (expected som|sow|all): ${value}`);
      }
      kind = value;
      continue;
    }
    if (arg === "--site-url") {
      siteUrl = requireValue(index, "--site-url");
      index += 1;
      continue;
    }
    if (arg.startsWith("--site-url=")) {
      siteUrl = arg.slice("--site-url=".length);
      continue;
    }
    if (arg === "--legacy-installed") {
      legacyInstalled = true;
      continue;
    }
    if (arg === "--legacy-som") {
      legacySom = true;
      continue;
    }
    if (arg === "--legacy-sow") {
      legacySow = true;
      continue;
    }
    if (arg === "--other-mod") {
      otherMod = true;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  if (outDir === undefined || outDir.trim().length === 0) {
    throw new Error("missing required --out <dir>");
  }
  if (siteUrl !== undefined) siteUrl = normalizeSiteUrl(siteUrl);
  return {
    outDir,
    kind,
    siteUrl,
    legacyInstalled,
    legacySom,
    legacySow,
    otherMod,
  };
}

if (import.meta.main) {
  try {
    const args = parseFixturesArgs(process.argv.slice(2));
    const summary = makeFixtures({
      outDir: args.outDir,
      kind: args.kind,
      siteUrl: args.siteUrl,
      legacyInstalled: args.legacyInstalled,
      legacySom: args.legacySom,
      legacySow: args.legacySow,
      otherMod: args.otherMod,
    });
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    console.error(`fixtures:make failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
