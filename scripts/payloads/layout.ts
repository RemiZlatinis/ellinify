/**
 * Payload zip layout helpers.
 *
 * Language-pack repositories publish either a flat payload zip (payload files at
 * the archive root, as in v0.2.0) or a full package zip with the payload files
 * under `payload/` (v0.3.0+). Both layouts are accepted; only files listed in
 * the catalog payload spec are ever extracted or verified.
 */

export const PAYLOAD_DIR_PREFIX = "payload/";

const BAD_ENTRY_CHARS = /[<>:"|?*\u0000-\u001f]/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Safe relative POSIX path check for any zip entry (package extras included). */
export function isSafeZipEntryPath(name: string): boolean {
  if (name.length === 0 || name.startsWith("/") || name.includes("\\") || name.includes("//")) {
    return false;
  }
  for (const part of name.split("/")) {
    if (part.length === 0 || part === "." || part === "..") return false;
    if (BAD_ENTRY_CHARS.test(part)) return false;
    if (part.endsWith(".") || part.endsWith(" ")) return false;
    if (WINDOWS_RESERVED.test(part)) return false;
  }
  return true;
}

/**
 * Map a zip entry name to a catalog payload file name, or null when the entry
 * is not one of the expected payload files (extra package files are ignored).
 */
export function payloadEntryName(
  entryName: string,
  expectedNames: ReadonlySet<string>,
): string | null {
  if (expectedNames.has(entryName)) return entryName;
  if (entryName.startsWith(PAYLOAD_DIR_PREFIX)) {
    const flat = entryName.slice(PAYLOAD_DIR_PREFIX.length);
    if (expectedNames.has(flat)) return flat;
  }
  return null;
}

/** Parse a SHA256SUMS-style text file into name -> hex digest. */
export function parseSha256Sums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    sums.set(match[2]!.trim(), match[1]!.toLowerCase());
  }
  return sums;
}
