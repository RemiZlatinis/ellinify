import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { zipSync, type Zippable } from "fflate";

export interface PayloadFileExpectation {
  name: string;
  size: number;
  sha256: string;
}

export interface PayloadSource {
  id: string;
  archive: string;
  legacyPayloadDir: string;
  files: readonly PayloadFileExpectation[];
}

export interface PayloadFileRecord {
  name: string;
  sha256: string;
  size: number;
}

export interface PayloadRecord {
  id: string;
  archive: string;
  sha256: string;
  size: number;
  files: PayloadFileRecord[];
}

export interface PayloadIndex {
  schema_version: 1;
  payloads: PayloadRecord[];
}

export interface PayloadFileInput {
  name: string;
  data: Uint8Array;
}

export const DEFAULT_LEGACY_DIR = "/home/remi/.t3/scratch/2026-12-29-i-have-a-wild-idea-3bee9dfc";

export const PAYLOAD_SOURCES: readonly PayloadSource[] = [
  {
    id: "shadow-of-mordor-greek",
    archive: "shadow-of-mordor-greek-0.1.0.zip",
    legacyPayloadDir: "dist/shadow-of-mordor-greek/payload",
    files: [
      {
        name: "font_latin.bndlxml05",
        size: 599,
        sha256: "c3f9839e6e0d3acc9cf0cf48d35094142d019c7047dd2d8e2a5e55c702d96a99",
      },
      {
        name: "font_latin.embb",
        size: 2793349,
        sha256: "1fd80117bbca2a6c1e0822dca87929f46d194f4a6da9f2fe495d3b2d02cf08ac",
      },
      {
        name: "globalresources_en.bndlxml05",
        size: 601,
        sha256: "13503edcbc54b3c46f50f46ae57e59816c36365f8911b67a499e2b44e400ef0e",
      },
      {
        name: "globalresources_en.embb",
        size: 3951288,
        sha256: "9d0ea22c17ab5b30d8568423e0c22f411aaca4a50a811fbfb2d4e2d1abbd60a2",
      },
    ],
  },
  {
    id: "shadow-of-war-greek",
    archive: "shadow-of-war-greek-0.1.0.zip",
    legacyPayloadDir: "dist-sow/shadow-of-war-greek/payload",
    files: [
      {
        name: "font_latin.bndl",
        size: 84,
        sha256: "96befea0b113ae2f2ad1ca7a6a3c8897913e56e6aa7b0661307ae60f7962d916",
      },
      {
        name: "font_latin.embb",
        size: 9687910,
        sha256: "13db4fd94b3fb213fe9a5d41bd7a70753acd9feecab5fccc62c1a23ff7a58774",
      },
      {
        name: "fonts_latin.gfx",
        size: 9687854,
        sha256: "23b17ce03b73e9ae0767712dccfb6b09f1a098eb56c735acf018e5b374f2880c",
      },
      {
        name: "string.strdb",
        size: 8610256,
        sha256: "40dd0e65f2687b99ee9e92e894daf5edf632af05c2230c9e78441bf510e91bb9",
      },
    ],
  },
];

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const DEFAULT_OUT_DIR = join(REPO_ROOT, "catalog", "payloads");
const ZIP_LEVEL = 9;

// fflate writes the Date's local components into the DOS timestamp field.
// Using local components keeps stored bytes independent of the host timezone
// while encoding the fixed timestamp 2026-12-29T00:00:00Z.
const FIXED_MTIME = new Date(2026, 11, 29, 0, 0, 0);

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function resolveLegacyDir(env: Record<string, string | undefined> = process.env): string {
  const override = env.ELLINIFY_LEGACY_DIR?.trim();
  return resolve(override ? override : DEFAULT_LEGACY_DIR);
}

export function buildZip(entries: readonly PayloadFileInput[]): Uint8Array {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const zippable: Zippable = {};
  for (const entry of sorted) {
    if (entry.name.length === 0 || entry.name.includes("/") || entry.name.includes("\\")) {
      throw new Error(`Zip entries must be flat file names at archive root: ${JSON.stringify(entry.name)}`);
    }
    if (Object.hasOwn(zippable, entry.name)) {
      throw new Error(`Duplicate zip entry: ${entry.name}`);
    }
    zippable[entry.name] = entry.data;
  }
  return zipSync(zippable, { level: ZIP_LEVEL, mtime: FIXED_MTIME });
}

export function readLegacyPayloadFiles(
  legacyRoot: string,
  source: PayloadSource,
): PayloadFileInput[] {
  const sourceDir = join(legacyRoot, source.legacyPayloadDir);
  if (!existsSync(sourceDir) || !statSync(sourceDir).isDirectory()) {
    throw new Error(
      `Legacy payload directory not found: ${sourceDir}. ` +
        `Set ELLINIFY_LEGACY_DIR to the legacy repo root.`,
    );
  }
  const expected = [...source.files].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  return expected.map((file) => {
    const filePath = join(sourceDir, file.name);
    if (!existsSync(filePath)) {
      throw new Error(`Missing legacy payload file: ${filePath}`);
    }
    const data = new Uint8Array(readFileSync(filePath));
    if (data.length !== file.size) {
      throw new Error(
        `Legacy payload size mismatch for ${filePath}: expected ${file.size}, got ${data.length}`,
      );
    }
    const digest = sha256Hex(data);
    if (digest !== file.sha256) {
      throw new Error(
        `Legacy payload sha256 mismatch for ${filePath}: expected ${file.sha256}, got ${digest}`,
      );
    }
    return { name: file.name, data };
  });
}

export function createPayloadArtifact(
  legacyRoot: string,
  source: PayloadSource,
): { record: PayloadRecord; zip: Uint8Array } {
  const files = readLegacyPayloadFiles(legacyRoot, source);
  const zip = buildZip(files);
  const record: PayloadRecord = {
    id: source.id,
    archive: source.archive,
    sha256: sha256Hex(zip),
    size: zip.length,
    files: files.map((file) => ({
      name: file.name,
      sha256: sha256Hex(file.data),
      size: file.data.length,
    })),
  };
  return { record, zip };
}

export function buildIndex(payloads: readonly PayloadRecord[]): PayloadIndex {
  return { schema_version: 1, payloads: [...payloads] };
}

export function serializeIndex(index: PayloadIndex): string {
  return `${JSON.stringify(index, null, 2)}\n`;
}

function writeAtomic(filePath: string, data: Uint8Array | string): void {
  const tmpPath = `${filePath}.tmp`;
  writeFileSync(tmpPath, data);
  renameSync(tmpPath, filePath);
}

export function importLegacy(options: {
  legacyDir?: string;
  outDir?: string;
} = {}): PayloadIndex {
  const legacyRoot = resolve(options.legacyDir ?? resolveLegacyDir());
  const outDir = resolve(options.outDir ?? DEFAULT_OUT_DIR);

  if (!existsSync(legacyRoot) || !statSync(legacyRoot).isDirectory()) {
    throw new Error(
      `Legacy directory not found: ${legacyRoot}. ` +
        `Set ELLINIFY_LEGACY_DIR to the legacy repo root.`,
    );
  }

  const artifacts = PAYLOAD_SOURCES.map((source) => ({
    source,
    ...createPayloadArtifact(legacyRoot, source),
  }));
  const index = buildIndex(artifacts.map((artifact) => artifact.record));

  mkdirSync(outDir, { recursive: true });
  for (const artifact of artifacts) {
    writeAtomic(join(outDir, artifact.source.archive), artifact.zip);
  }
  writeAtomic(join(outDir, "index.json"), serializeIndex(index));

  return index;
}

if (import.meta.main) {
  try {
    const index = importLegacy();
    for (const payload of index.payloads) {
      console.log(`${payload.archive} size=${payload.size} sha256=${payload.sha256}`);
    }
    console.log(`payloads:build ok (${index.payloads.length} archives + index.json)`);
  } catch (error) {
    console.error(`payloads:build failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
