import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import {
  DEFAULT_INDEX_FILE,
  DEFAULT_OUT_DIR,
  DEFAULT_SCHEMA_FILE,
  PAYLOAD_SOURCES,
  isSafeArchiveName,
  verifyZipFile,
  type PayloadIndex,
  type PayloadSource,
} from "./fetch.ts";

export interface VerifyPayloadsOptions {
  outDir?: string;
  indexFile?: string;
  schemaFile?: string;
  sources?: readonly PayloadSource[];
  requireZips?: boolean;
}

export interface VerifyPayloadsResult {
  ok: boolean;
  errors: string[];
  payloads: number;
  files: number;
}

export function verifyPayloadIndex(indexValue: unknown, schemaFile: string): string[] {
  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(readFileSync(schemaFile, "utf8")) as Record<string, unknown>;
  } catch (error) {
    return [`could not read payload schema ${schemaFile}: ${error instanceof Error ? error.message : String(error)}`];
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
  const validate = ajv.compile(schema);
  if (validate(indexValue)) return [];
  return (validate.errors ?? []).map((error) => {
    const path = error.instancePath ? error.instancePath.replace(/^\//, "").replace(/\//g, ".") : "(root)";
    return `${path}: ${error.message ?? "invalid"}`;
  });
}

export function verifyPayloads(options: VerifyPayloadsOptions = {}): VerifyPayloadsResult {
  const outDir = resolve(options.outDir ?? DEFAULT_OUT_DIR);
  const indexFile = resolve(options.indexFile ?? DEFAULT_INDEX_FILE);
  const schemaFile = resolve(options.schemaFile ?? DEFAULT_SCHEMA_FILE);
  const sources = options.sources ?? PAYLOAD_SOURCES;
  const requireZips = options.requireZips ?? true;
  const errors: string[] = [];

  if (!existsSync(indexFile)) {
    return {
      ok: false,
      errors: [`missing payload index: ${indexFile}`],
      payloads: 0,
      files: 0,
    };
  }
  let indexValue: unknown;
  try {
    indexValue = JSON.parse(readFileSync(indexFile, "utf8")) as unknown;
  } catch (error) {
    return {
      ok: false,
      errors: [`invalid JSON in ${indexFile}: ${error instanceof Error ? error.message : String(error)}`],
      payloads: 0,
      files: 0,
    };
  }
  errors.push(...verifyPayloadIndex(indexValue, schemaFile));

  const index = indexValue as PayloadIndex;
  const entries = Array.isArray(index?.payloads) ? index.payloads : [];
  if (entries.length !== sources.length) {
    errors.push(`payload index has ${entries.length} entries, expected ${sources.length}`);
  }
  const seenIds = new Set<string>();
  for (const entry of entries) {
    const id = entry?.id;
    if (typeof id !== "string") continue;
    if (seenIds.has(id)) errors.push(`payload index has duplicate payload id ${id}`);
    seenIds.add(id);
    if (!sources.some((source) => source.id === id)) {
      errors.push(`payload index has unexpected payload id ${id}`);
    }
  }
  for (const source of sources) {
    const entry = entries.find((item) => item?.id === source.id);
    if (!entry) {
      errors.push(`payload index is missing ${source.id}`);
      continue;
    }
    if (entry.archive !== source.archive) {
      errors.push(
        `payload index ${source.id}: archive ${entry.archive} does not match expected ${source.archive}`,
      );
    }
    if (entry.sha256 !== source.sha256 || entry.size !== source.size) {
      errors.push(`payload index ${source.id}: sha256/size do not match the v0.2.0 metadata`);
    }
    const entryFiles = [...(entry.files ?? [])].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (JSON.stringify(entryFiles) !== JSON.stringify(source.files)) {
      errors.push(`payload index ${source.id}: files list does not match the preserved v0.2.0 metadata`);
    }
    if (!requireZips) continue;
    if (!isSafeArchiveName(entry.archive ?? "")) {
      errors.push(
        `payload index ${source.id}: unsafe archive name ${JSON.stringify(entry.archive)}`,
      );
      continue;
    }
    if (entry.archive !== source.archive) continue;
    const zipPath = join(outDir, entry.archive);
    const zipErrors = verifyZipFile(zipPath, source);
    if (zipErrors.length > 0) {
      errors.push(...zipErrors);
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    payloads: entries.length,
    files: entries.reduce((sum, entry) => sum + (entry?.files?.length ?? 0), 0),
  };
}

if (import.meta.main) {
  const result = verifyPayloads();
  if (!result.ok) {
    console.error(`payloads:verify failed (${result.errors.length} errors):`);
    for (const error of result.errors) console.error(`  - ${error}`);
    if (result.errors.some((error) => error.includes("missing payload zip"))) {
      console.error("Run `bun run payloads:fetch` to download the payload zips into catalog/payloads/.");
    }
    process.exit(1);
  }
  console.log(
    `payloads:verify ok: ${result.payloads} payloads (${result.files} files), zips verified`,
  );
}
