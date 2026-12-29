import { APP_NAME, SITE_URL, SUBTITLE_EL } from "../config";

export function absoluteUrl(path: string, site: string = SITE_URL): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = site.endsWith("/") ? site : `${site}/`;
  const relative = path.startsWith("/") ? path.slice(1) : path;
  return new URL(relative, base).toString();
}

export function formatTitle(
  title: string,
  appName: string = APP_NAME,
  subtitle: string = SUBTITLE_EL,
): string {
  const trimmed = title.trim();
  if (!trimmed || trimmed === appName || trimmed === `${appName} — ${subtitle}`) {
    return `${appName} — ${subtitle}`;
  }
  if (trimmed.includes(appName)) return trimmed;
  return `${trimmed} — ${appName}`;
}

export function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const withoutQuery = pathname.split(/[?#]/, 1)[0] ?? "/";
  const withLeading = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const trimmed = withLeading.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function isNavActive(pathname: string, href: string): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(href);
  if (target === "/") return current === "/";
  return current === target || current.startsWith(`${target}/`);
}
