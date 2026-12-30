export type DetectedPlatform = "windows" | "linux" | "other";

export interface PlatformHints {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly userAgentDataPlatform?: string;
}

export function detectPlatform(hints: PlatformHints): DetectedPlatform {
  const text = `${hints.userAgentDataPlatform ?? ""} ${hints.platform ?? ""} ${hints.userAgent ?? ""}`.toLowerCase();
  if (
    text.includes("android") ||
    text.includes("iphone") ||
    text.includes("ipad") ||
    text.includes("mac os") ||
    text.includes("macintosh") ||
    text.includes("darwin") ||
    text.includes("cros")
  ) {
    return "other";
  }
  if (text.includes("win")) return "windows";
  if (text.includes("linux") || text.includes("x11") || text.includes("bsd")) return "linux";
  return "other";
}
