#!/usr/bin/env bun
/**
 * Auto-sync the catalog with the latest GitHub Releases of the independent
 * language-pack repositories.
 *
 * For every source mod in `catalog/mods/<game>/<mod>.json`:
 *  - read the GitHub repo from its `payload.url`;
 *  - ask GitHub for the latest published release;
 *  - if the release tag (`vX.Y.Z`) is newer than the catalog mod version:
 *      * download the release zip asset `<payload-id>-<version>.zip`;
 *      * verify its SHA-256/size against the GitHub asset digest;
 *      * read the payload files from a flat zip or from a full package zip
 *        (`payload/…`), verifying them against the package/release SHA256SUMS;
 *      * update `catalog/payloads/index.json` and the mod source file
 *        (version, released_at, payload archive/url, changelog_el);
 *      * save the downloaded zip into `catalog/payloads/`.
 *
 * Run: bun run catalog:sync  (also scheduled in .github/workflows/catalog-sync.yml)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";
import {
  PAYLOAD_DIR_PREFIX,
  isSafeZipEntryPath,
  parseSha256Sums,
} from "../payloads/layout.ts";
import {
  MAX_UNCOMPRESSED_BYTES,
  MAX_ZIP_ENTRIES,
  serializeIndex,
  sha256Hex,
  writeAtomic,
  type PayloadFileRecord,
  type PayloadIndex,
} from "../payloads/fetch.ts";

export const DEFAULT_REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
const GITHUB_API = "https://api.github.com";
const RELEASES_PREFIX = "/releases/";
const PAYLOAD_FILE_NAME_RE = /^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$/;
const SEMVER_RE =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const FLAT_METADATA_NAMES = new Set([
  "SHA256SUMS",
  "BUILD-INFO.json",
  "README.md",
  "LICENSE",
  "CREDITS.md",
  "install.sh",
]);
const DEFAULT_CHANGELOG_ITEM = "Νέα έκδοση της ελληνικής μετάφρασης.";

export interface Semver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(value: string): Semver | null {
  const match = SEMVER_RE.exec(value.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

function compareIdentifiers(a: string, b: string): number {
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum && bNum) return Number(a) - Number(b);
  if (aNum) return -1;
  if (bNum) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Standard SemVer ordering (prerelease sorts before the release). */
export function compareSemver(a: Semver, b: Semver): number {
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const left = a.prerelease[index];
    const right = b.prerelease[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const diff = compareIdentifiers(left, right);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface GitHubRepoRef {
  owner: string;
  repo: string;
}

/** Extract `{owner, repo}` from a `https://github.com/<owner>/<repo>/releases/...` URL. */
export function githubRepoFromReleaseUrl(rawUrl: string): GitHubRepoRef | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") return null;
  if (parsed.username.length > 0 || parsed.password.length > 0) return null;
  const repoIndex = parsed.pathname.indexOf(RELEASES_PREFIX);
  if (repoIndex <= 0) return null;
  const parts = parsed.pathname.slice(0, repoIndex).split("/").filter(Boolean);
  if (parts.length !== 2) return null;
  return { owner: parts[0]!, repo: parts[1]! };
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  digest: string | null;
  browserDownloadUrl: string;
}

export interface GitHubRelease {
  tagName: string;
  draft: boolean;
  prerelease: boolean;
  publishedAt: string;
  assets: GitHubReleaseAsset[];
}

export function parseReleasePayload(raw: unknown): GitHubRelease {
  if (typeof raw !== "object" || raw === null) throw new Error("invalid GitHub release payload");
  const value = raw as Record<string, unknown>;
  const tagName = typeof value.tag_name === "string" ? value.tag_name : "";
  const publishedAt = typeof value.published_at === "string" ? value.published_at : "";
  if (tagName.length === 0) throw new Error("GitHub release has no tag_name");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(publishedAt)) {
    throw new Error(`GitHub release ${tagName} has an invalid published_at`);
  }
  const assetsRaw = Array.isArray(value.assets) ? value.assets : [];
  const assets: GitHubReleaseAsset[] = [];
  for (const assetRaw of assetsRaw) {
    if (typeof assetRaw !== "object" || assetRaw === null) continue;
    const asset = assetRaw as Record<string, unknown>;
    if (typeof asset.name !== "string") continue;
    const size = typeof asset.size === "number" ? asset.size : 0;
    const digest = typeof asset.digest === "string" && asset.digest.length > 0 ? asset.digest : null;
    const browserDownloadUrl =
      typeof asset.browser_download_url === "string" ? asset.browser_download_url : "";
    assets.push({ name: asset.name, size, digest, browserDownloadUrl });
  }
  return {
    tagName,
    draft: value.draft === true,
    prerelease: value.prerelease === true,
    publishedAt,
    assets,
  };
}

export function releaseVersionFromTag(tagName: string): string | null {
  const match = /^v(.+)$/.exec(tagName.trim());
  if (!match) return null;
  const version = match[1]!;
  return parseSemver(version) ? version : null;
}

interface InspectedPayloadZip {
  files: PayloadFileRecord[];
  layout: "flat" | "package";
  buildInfoVersion: string | null;
  checksums: Map<string, string> | null;
}

/** Read and validate payload files from a flat or package (`payload/…`) zip. */
export function inspectPayloadZip(zipBytes: Uint8Array): InspectedPayloadZip {
  let extracted: Record<string, Uint8Array>;
  let seenEntries = 0;
  let declaredBytes = 0;
  const guardErrors: string[] = [];
  try {
    extracted = unzipSync(zipBytes, {
      filter: (file) => {
        seenEntries += 1;
        declaredBytes += file.originalSize;
        const isDir = file.name.endsWith("/");
        const entryPath = isDir ? file.name.slice(0, -1) : file.name;
        if (!isSafeZipEntryPath(entryPath)) {
          guardErrors.push(`unsafe zip entry name ${JSON.stringify(file.name)}`);
          return false;
        }
        const fileType = (file.attrs >>> 16) & 0o170000;
        if (isDir) {
          if (fileType !== 0 && fileType !== 0o040000) {
            guardErrors.push(`non-regular zip entry ${file.name}`);
          }
          return false;
        }
        if (fileType !== 0 && fileType !== 0o100000) {
          guardErrors.push(`non-regular zip entry ${file.name}`);
          return false;
        }
        if (seenEntries > MAX_ZIP_ENTRIES) {
          if (seenEntries === MAX_ZIP_ENTRIES + 1) {
            guardErrors.push(`too many zip entries (limit ${MAX_ZIP_ENTRIES})`);
          }
          return false;
        }
        if (declaredBytes > MAX_UNCOMPRESSED_BYTES) {
          if (declaredBytes - file.originalSize <= MAX_UNCOMPRESSED_BYTES) {
            guardErrors.push(`uncompressed size exceeds ${MAX_UNCOMPRESSED_BYTES} bytes`);
          }
          return false;
        }
        return true;
      },
    });
  } catch (error) {
    throw new Error(
      `invalid payload zip: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (guardErrors.length > 0) throw new Error(guardErrors.join("; "));

  const names = Object.keys(extracted);
  const isPackage = names.some((name) => name.startsWith(PAYLOAD_DIR_PREFIX));
  const payloadFiles: Record<string, Uint8Array> = {};
  for (const name of names) {
    let flat: string | null = null;
    if (isPackage) {
      if (name.startsWith(PAYLOAD_DIR_PREFIX)) {
        const candidate = name.slice(PAYLOAD_DIR_PREFIX.length);
        if (!candidate.includes("/") && candidate !== "SHA256SUMS") flat = candidate;
      }
    } else if (!name.includes("/") && !FLAT_METADATA_NAMES.has(name)) {
      flat = name;
    }
    if (flat === null) continue;
    if (!PAYLOAD_FILE_NAME_RE.test(flat)) {
      throw new Error(`payload zip has an unsafe payload file name ${JSON.stringify(flat)}`);
    }
    if (flat in payloadFiles) {
      throw new Error(`payload zip has duplicate payload file ${flat}`);
    }
    payloadFiles[flat] = extracted[name]!;
  }
  if (Object.keys(payloadFiles).length === 0) {
    throw new Error("payload zip contains no payload files");
  }

  let buildInfoVersion: string | null = null;
  const buildInfoRaw = extracted["BUILD-INFO.json"] ?? extracted["payload/BUILD-INFO.json"];
  if (buildInfoRaw !== undefined) {
    try {
      const info = JSON.parse(new TextDecoder().decode(buildInfoRaw)) as Record<string, unknown>;
      if (typeof info.version === "string") buildInfoVersion = info.version;
    } catch {
      throw new Error("payload zip BUILD-INFO.json is not valid JSON");
    }
  }

  const sumsRaw =
    extracted[`${PAYLOAD_DIR_PREFIX}SHA256SUMS`] ?? extracted["SHA256SUMS"] ?? undefined;
  let checksums: Map<string, string> | null = null;
  if (sumsRaw !== undefined) {
    checksums = parseSha256Sums(new TextDecoder().decode(sumsRaw));
    verifyChecksumsMap(payloadFiles, checksums, "payload zip SHA256SUMS");
  }

  const files: PayloadFileRecord[] = Object.keys(payloadFiles)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => ({
      name,
      sha256: sha256Hex(payloadFiles[name]!),
      size: payloadFiles[name]!.length,
    }));
  return { files, layout: isPackage ? "package" : "flat", buildInfoVersion, checksums };
}

export function verifyChecksumsMap(
  payloadFiles: Record<string, Uint8Array>,
  checksums: Map<string, string>,
  label: string,
): void {
  if (checksums.size === 0) throw new Error(`${label} is empty`);
  const payloadNames = Object.keys(payloadFiles).sort();
  const checksumNames = [...checksums.keys()].sort();
  if (JSON.stringify(payloadNames) !== JSON.stringify(checksumNames)) {
    throw new Error(
      `${label} files [${checksumNames.join(", ")}] do not match payload files [${payloadNames.join(", ")}]`,
    );
  }
  for (const name of payloadNames) {
    const actual = sha256Hex(payloadFiles[name]!);
    const expected = checksums.get(name)!;
    if (actual !== expected) {
      throw new Error(`${label}: sha256 mismatch for ${name}: expected ${expected}, got ${actual}`);
    }
  }
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRelease(
  repo: GitHubRepoRef,
  fetchImpl: typeof fetch,
  token: string | undefined,
  apiBaseUrl: string,
): Promise<GitHubRelease> {
  const url = `${apiBaseUrl}/repos/${repo.owner}/${repo.repo}/releases/latest`;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "ellinify-catalog-sync",
    "x-github-api-version": "2022-11-28",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetchWithTimeout(fetchImpl, url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub releases request failed for ${repo.owner}/${repo.repo}: HTTP ${response.status}`);
  }
  return parseReleasePayload(await response.json());
}

async function downloadBytes(
  fetchImpl: typeof fetch,
  url: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const response = await fetchWithTimeout(fetchImpl, url);
  if (!response.ok) {
    throw new Error(`download failed (${url}): HTTP ${response.status}`);
  }
  const declared = Number(response.headers?.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`download too large (${url}): ${declared} bytes`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error(`download too large (${url}): ${bytes.length} bytes`);
  return bytes;
}

export interface ModSource {
  file: string;
  gameId: string;
  modId: string;
  version: string;
  payloadId: string;
  payloadArchive: string;
  payloadUrl: string;
  changelog: Array<{ version?: unknown; date?: unknown; items_el?: unknown }>;
  raw: Record<string, unknown>;
}

function listModSourceFiles(repoRoot: string): string[] {
  const root = join(repoRoot, "catalog", "mods");
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".json")) out.push(full);
    }
  };
  walk(root);
  return out;
}

export function readModSources(repoRoot: string): ModSource[] {
  return listModSourceFiles(repoRoot).map((file) => {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const payload = (raw.payload ?? {}) as Record<string, unknown>;
    const gameId = typeof raw.game_id === "string" ? raw.game_id : "";
    const modId = typeof raw.id === "string" ? raw.id : "";
    const version = typeof raw.version === "string" ? raw.version : "";
    const payloadId = typeof payload.id === "string" ? payload.id : "";
    const payloadArchive = typeof payload.archive === "string" ? payload.archive : "";
    const payloadUrl = typeof payload.url === "string" ? payload.url : "";
    if (!gameId || !modId || !version || !payloadId || !payloadArchive) {
      throw new Error(`${file}: missing game_id/id/version/payload.id/payload.archive`);
    }
    return {
      file,
      gameId,
      modId,
      version,
      payloadId,
      payloadArchive,
      payloadUrl,
      changelog: Array.isArray(raw.changelog_el)
        ? (raw.changelog_el as Array<Record<string, unknown>>)
        : [],
      raw,
    };
  });
}

export interface SyncOptions {
  repoRoot?: string;
  fetchImpl?: typeof fetch;
  token?: string;
  apiBaseUrl?: string;
  dryRun?: boolean;
  log?: (message: string) => void;
}

export interface SyncModOutcome {
  file: string;
  gameId: string;
  modId: string;
  payloadId: string;
  fromVersion: string;
  toVersion: string | null;
  status: "updated" | "up-to-date" | "skipped" | "failed";
  archive?: string;
  url?: string;
  error?: string;
}

export interface SyncResult {
  outcomes: SyncModOutcome[];
  updated: boolean;
}

interface PlannedUpdate {
  outcome: SyncModOutcome;
  modFile: string;
  modBytes: string;
  archiveName: string;
  archiveBytes: Uint8Array;
  oldArchive: string;
}

function nextChangelog(
  existing: ModSource["changelog"],
  version: string,
  date: string,
): Array<{ version: string; date: string; items_el: string[] }> {
  const current = existing.find(
    (entry) => typeof entry.version === "string" && entry.version === version,
  );
  const currentItems =
    current && Array.isArray(current.items_el)
      ? current.items_el.filter((item): item is string => typeof item === "string")
      : [DEFAULT_CHANGELOG_ITEM];
  const rest = existing
    .filter((entry) => !(typeof entry.version === "string" && entry.version === version))
    .map((entry) => ({
      version: typeof entry.version === "string" ? entry.version : "",
      date: typeof entry.date === "string" ? entry.date : "",
      items_el: Array.isArray(entry.items_el)
        ? entry.items_el.filter((item): item is string => typeof item === "string")
        : [],
    }));
  return [{ version, date, items_el: currentItems.length > 0 ? currentItems : [DEFAULT_CHANGELOG_ITEM] }, ...rest];
}

function isValidGithubAssetUrl(url: string, repo: GitHubRepoRef, version: string, archive: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "github.com" &&
      parsed.username.length === 0 &&
      parsed.password.length === 0 &&
      parsed.pathname === `/${repo.owner}/${repo.repo}/releases/download/v${version}/${archive}`
    );
  } catch {
    return false;
  }
}

/**
 * Check every language-pack repo for a newer release and update the catalog
 * files. Files are written only when every checked mod succeeds.
 */
export async function syncCatalog(options: SyncOptions = {}): Promise<SyncResult> {
  const repoRoot = resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const apiBaseUrl = options.apiBaseUrl ?? GITHUB_API;
  const log = options.log ?? (() => {});
  const sources = readModSources(repoRoot);
  const outcomes: SyncModOutcome[] = [];
  const planned: PlannedUpdate[] = [];
  const indexFile = join(repoRoot, "catalog", "payloads", "index.json");
  const index = JSON.parse(readFileSync(indexFile, "utf8")) as PayloadIndex;
  const payloadsDir = join(repoRoot, "catalog", "payloads");

  for (const source of sources) {
    const baseOutcome = {
      file: source.file,
      gameId: source.gameId,
      modId: source.modId,
      payloadId: source.payloadId,
      fromVersion: source.version,
    };
    try {
      const repo = githubRepoFromReleaseUrl(source.payloadUrl);
      if (!repo) {
        throw new Error(
          `payload.url for ${source.gameId}/${source.modId} is not a GitHub Releases URL: ${source.payloadUrl}`,
        );
      }
      const currentVersion = parseSemver(source.version);
      if (!currentVersion) throw new Error(`catalog mod version is not valid semver: ${source.version}`);

      const release = await fetchRelease(repo, fetchImpl, token, apiBaseUrl);
      if (release.draft || release.prerelease) {
        outcomes.push({ ...baseOutcome, toVersion: null, status: "skipped" });
        log(`${source.gameId}/${source.modId}: latest release ${release.tagName} is a draft/prerelease; skipping`);
        continue;
      }
      const version = releaseVersionFromTag(release.tagName);
      const releaseSemver = version ? parseSemver(version) : null;
      if (!version || !releaseSemver) {
        throw new Error(`release tag ${JSON.stringify(release.tagName)} is not v<semver>`);
      }
      if (compareSemver(releaseSemver, currentVersion) <= 0) {
        outcomes.push({ ...baseOutcome, toVersion: null, status: "up-to-date" });
        log(`${source.gameId}/${source.modId}: catalog has ${source.version}; latest release is ${version} (up to date)`);
        continue;
      }

      const archive = `${source.payloadId}-${version}.zip`;
      const asset = release.assets.find((item) => item.name === archive);
      if (!asset) {
        throw new Error(
          `release ${release.tagName} for ${repo.owner}/${repo.repo} has no asset ${archive} (found: ${release.assets.map((item) => item.name).join(", ") || "none"})`,
        );
      }
      const assetUrl = isValidGithubAssetUrl(asset.browserDownloadUrl, repo, version, archive)
        ? asset.browserDownloadUrl
        : `https://github.com/${repo.owner}/${repo.repo}/releases/download/v${version}/${archive}`;

      log(`${source.gameId}/${source.modId}: ${source.version} -> ${version}; downloading ${archive}`);
      const zipBytes = await downloadBytes(fetchImpl, assetUrl, MAX_DOWNLOAD_BYTES);
      if (asset.size > 0 && zipBytes.length !== asset.size) {
        throw new Error(
          `downloaded ${archive} size mismatch: asset=${asset.size}, got ${zipBytes.length}`,
        );
      }
      const actualSha = sha256Hex(zipBytes);
      if (asset.digest) {
        const expectedSha = asset.digest.startsWith("sha256:")
          ? asset.digest.slice("sha256:".length)
          : asset.digest;
        if (expectedSha.toLowerCase() !== actualSha) {
          throw new Error(`asset digest mismatch for ${archive}: expected ${asset.digest}, got ${actualSha}`);
        }
      }

      const inspected = inspectPayloadZip(zipBytes);
      if (inspected.buildInfoVersion !== null && inspected.buildInfoVersion !== version) {
        throw new Error(
          `${archive} BUILD-INFO.json version ${inspected.buildInfoVersion} does not match release ${version}`,
        );
      }

      // Verify the flat payload files against the release-level SHA256SUMS asset too.
      const releaseSums = release.assets.find((item) => item.name === "SHA256SUMS");
      if (releaseSums) {
        const sumsUrl = isValidGithubAssetUrl(releaseSums.browserDownloadUrl, repo, version, "SHA256SUMS")
          ? releaseSums.browserDownloadUrl
          : `https://github.com/${repo.owner}/${repo.repo}/releases/download/v${version}/SHA256SUMS`;
        const sumsBytes = await downloadBytes(fetchImpl, sumsUrl, 1024 * 1024);
        const sumsMap = parseSha256Sums(new TextDecoder().decode(sumsBytes));
        if (inspected.checksums) {
          if (sumsMap.size !== inspected.checksums.size) {
            throw new Error(`release SHA256SUMS entry count mismatch for ${archive}`);
          }
          for (const [name, sha] of inspected.checksums) {
            if (sumsMap.get(name) !== sha) {
              throw new Error(`release SHA256SUMS mismatch for ${name}`);
            }
          }
        } else {
          const expectedNames = inspected.files.map((file) => file.name);
          if (JSON.stringify([...sumsMap.keys()].sort()) !== JSON.stringify(expectedNames)) {
            throw new Error(`release SHA256SUMS files do not match ${archive}`);
          }
          for (const file of inspected.files) {
            if (sumsMap.get(file.name) !== file.sha256) {
              throw new Error(`release SHA256SUMS mismatch for ${file.name}`);
            }
          }
        }
      }

      // Verify the catalog recipe references payload files that still exist.
      const recipe = (source.raw.recipe ?? {}) as { styles?: Array<{ files?: Array<{ payload_file?: string }> }> };
      const payloadNames = new Set(inspected.files.map((file) => file.name));
      for (const style of recipe.styles ?? []) {
        for (const file of style.files ?? []) {
          if (typeof file.payload_file === "string" && !payloadNames.has(file.payload_file)) {
            throw new Error(
              `${archive} does not contain recipe payload file ${JSON.stringify(file.payload_file)}`,
            );
          }
        }
      }

      const releasedAt = release.publishedAt.slice(0, 10);
      const nextMod = {
        ...source.raw,
        version,
        released_at: releasedAt,
        payload: {
          ...(source.raw.payload as Record<string, unknown>),
          archive,
          url: assetUrl,
        },
        changelog_el: nextChangelog(source.changelog, version, releasedAt),
      };
      const oldEntry = index.payloads.find((entry) => entry.id === source.payloadId);
      const nextEntry = {
        id: source.payloadId,
        archive,
        sha256: actualSha,
        size: zipBytes.length,
        files: inspected.files,
      };
      if (oldEntry) {
        const position = index.payloads.indexOf(oldEntry);
        index.payloads[position] = nextEntry;
      } else {
        index.payloads.push(nextEntry);
      }
      planned.push({
        outcome: {
          ...baseOutcome,
          toVersion: version,
          status: "updated",
          archive,
          url: assetUrl,
        },
        modFile: source.file,
        modBytes: `${JSON.stringify(nextMod, null, 2)}\n`,
        archiveName: archive,
        archiveBytes: zipBytes,
        oldArchive: source.payloadArchive,
      });
      outcomes.push(planned[planned.length - 1]!.outcome);
      log(
        `${source.gameId}/${source.modId}: ${source.version} -> ${version} (${inspected.layout} zip, ${inspected.files.length} payload files, ${zipBytes.length} bytes)`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      outcomes.push({ ...baseOutcome, toVersion: null, status: "failed", error: message });
      log(`${source.gameId}/${source.modId}: failed: ${message}`);
    }
  }

  const failures = outcomes.filter((outcome) => outcome.status === "failed");
  if (failures.length > 0) {
    throw new Error(
      `catalog:sync failed for ${failures.length} mod(s):\n${failures
        .map((failure) => ` - ${failure.gameId}/${failure.modId}: ${failure.error}`)
        .join("\n")}`,
    );
  }
  if (planned.length === 0 || options.dryRun) {
    return { outcomes, updated: planned.length > 0 && !options.dryRun };
  }

  for (const update of planned) {
    writeAtomic(join(payloadsDir, update.archiveName), update.archiveBytes);
    if (update.oldArchive && update.oldArchive !== update.archiveName) {
      const oldPath = join(payloadsDir, update.oldArchive);
      if (existsSync(oldPath)) rmSync(oldPath, { force: true });
    }
    writeAtomic(update.modFile, update.modBytes);
  }
  // Drop any orphaned archive zips left behind by older catalog versions.
  const referenced = new Set(index.payloads.map((entry) => entry.archive));
  for (const name of readdirSync(payloadsDir)) {
    if (!name.endsWith(".zip")) continue;
    if (!referenced.has(name)) rmSync(join(payloadsDir, name), { force: true });
  }
  index.payloads.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  writeAtomic(indexFile, serializeIndex(index));
  return { outcomes, updated: true };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const unknown = args.filter((arg) => arg !== "--dry-run" && arg !== "--");
  if (unknown.length > 0) {
    console.error(`catalog:sync: unknown argument(s): ${unknown.join(", ")}`);
    process.exit(2);
  }
  try {
    const result = await syncCatalog({ dryRun, log: (message) => console.log(message) });
    if (!result.updated) console.log("catalog:sync: catalog is up to date");
    else if (dryRun) console.log("catalog:sync: dry run complete (no files written)");
    else console.log("catalog:sync: catalog updated");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}


