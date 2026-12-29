import { describe, expect, it } from "vitest";
import {
  FALLBACK_DATE,
  formatBytes,
  formatCount,
  formatDate,
  formatDateTime,
  formatMegabytes,
  formatNumber,
} from "./format";

describe("formatBytes", () => {
  it("formats bytes with decimal SI units and Greek separators", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-5)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(1000)).toBe("1 KB");
    expect(formatBytes(3_951_288)).toBe("4 MB");
    expect(formatBytes(27_863_000)).toBe("27,9 MB");
    expect(formatBytes(1_500_000_000)).toBe("1,5 GB");
  });

  it("handles non-finite input", () => {
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe("0 B");
  });

  it("formats megabyte values without unit for progress counters", () => {
    expect(formatMegabytes(0)).toBe("0");
    expect(formatMegabytes(3_951_288)).toBe("4");
    expect(formatMegabytes(27_863_000)).toBe("27,9");
  });
});

describe("formatNumber and formatCount", () => {
  it("groups thousands with Greek separators", () => {
    expect(formatCount(27863)).toBe("27.863");
    expect(formatNumber(12.345, "el-GR", 2)).toBe("12,35");
    expect(formatNumber(Number.NaN)).toBe("0");
  });
});

describe("formatDate and formatDateTime", () => {
  it("formats date-only strings without timezone drift", () => {
    const formatted = formatDate("2026-12-29");
    expect(formatted).toContain("29");
    expect(formatted).toContain("Δεκ");
    expect(formatted).toContain("2026");
  });

  it("formats Date objects and RFC3339 timestamps", () => {
    expect(formatDate(new Date(2026, 11, 29))).toBe(formatDate("2026-12-29"));
    const dateTime = formatDateTime("2026-12-29T10:15:00Z");
    expect(dateTime).toContain("2026");
    expect(dateTime).toContain("Δεκ");
  });

  it("returns a fallback for invalid or missing values", () => {
    expect(formatDate(null)).toBe(FALLBACK_DATE);
    expect(formatDate(undefined)).toBe(FALLBACK_DATE);
    expect(formatDate("")).toBe(FALLBACK_DATE);
    expect(formatDate("not-a-date")).toBe(FALLBACK_DATE);
    expect(formatDate("2026-02-31")).toBe(FALLBACK_DATE);
    expect(formatDateTime(null)).toBe(FALLBACK_DATE);
  });
});
