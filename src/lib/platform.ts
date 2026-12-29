import type { Platform } from "./contracts";

/** True when the UI runs inside the Tauri webview (not a plain browser / mock mode). */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Map platform-like strings ("windows", "win32", "Windows NT", "linux") to our Platform union. */
export function normalizePlatform(value: string | null | undefined): Platform | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "windows" || normalized === "win32" || normalized === "win64" || normalized.startsWith("win")) {
    return "windows";
  }
  if (normalized === "linux" || normalized.includes("linux")) {
    return "linux";
  }
  return null;
}

export interface NavigatorLike {
  platform?: string;
  userAgent?: string;
}

/** Platform from app info when available, otherwise from navigator (falls back to "linux"). */
export function currentPlatform(
  appInfo?: { platform?: string | null } | null,
  nav?: NavigatorLike | null,
): Platform {
  const fromApp = normalizePlatform(appInfo?.platform);
  if (fromApp) return fromApp;
  return detectPlatform(nav);
}

export function detectPlatform(
  nav: NavigatorLike | null | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): Platform {
  if (!nav) return "linux";
  const fromPlatform = normalizePlatform(nav.platform);
  if (fromPlatform) return fromPlatform;

  const userAgent = (nav.userAgent ?? "").toLowerCase();
  if (userAgent.includes("windows")) return "windows";
  if (userAgent.includes("linux") || userAgent.includes("x11")) return "linux";
  return "linux";
}
