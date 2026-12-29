const GREEK_LOCALE = "el-GR";
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const FALLBACK_DATE = "—";

export interface FormatBytesOptions {
  locale?: string;
  maxFractionDigits?: number;
}

/** Format a number with Greek grouping/decimal separators by default. */
export function formatNumber(value: number, locale: string = GREEK_LOCALE, maxFractionDigits = 0): string {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFractionDigits }).format(value);
}

/** Count-like formatting (e.g. 27863 -> "27.863" in el-GR). */
export function formatCount(value: number, locale: string = GREEK_LOCALE): string {
  return formatNumber(value, locale, 0);
}

/**
 * Format bytes using decimal (SI) units, consistent with the «MB» copy.
 * Examples: 512 -> "512 B", 3_951_288 -> "4 MB", 27_863_000 -> "27,9 MB".
 */
export function formatBytes(bytes: number, options: FormatBytesOptions = {}): string {
  const locale = options.locale ?? GREEK_LOCALE;
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1000 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1000;
    unitIndex += 1;
  }
  const unit = BYTE_UNITS[unitIndex] ?? "B";
  const maxFractionDigits = options.maxFractionDigits ?? (unitIndex === 0 ? 0 : 1);
  return `${formatNumber(value, locale, maxFractionDigits)} ${unit}`;
}

/** Value in decimal megabytes without the unit, for «{{done}} / {{total}} MB» templates. */
export function formatMegabytes(bytes: number, locale: string = GREEK_LOCALE): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0";
  return formatNumber(bytes / 1_000_000, locale, 1);
}

function parseDateValue(value: string | number | Date): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;

  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return null;
    }
    return date;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Localized date in el-GR (e.g. "29 Δεκεμβρίου 2026"). Date-only strings keep their calendar day. */
export function formatDate(
  value: string | number | Date | null | undefined,
  locale: string = GREEK_LOCALE,
): string {
  if (value == null) return FALLBACK_DATE;
  const date = parseDateValue(value);
  if (!date) return FALLBACK_DATE;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/** Localized date and time in el-GR (for install/fetch timestamps). */
export function formatDateTime(
  value: string | number | Date | null | undefined,
  locale: string = GREEK_LOCALE,
): string {
  if (value == null) return FALLBACK_DATE;
  const date = parseDateValue(value);
  if (!date) return FALLBACK_DATE;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
