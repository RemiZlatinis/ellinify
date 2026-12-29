import { describe, expect, it } from "vitest";
import { currentPlatform, detectPlatform, isTauri, normalizePlatform } from "./platform";

describe("normalizePlatform", () => {
  it("maps Windows and Linux strings", () => {
    expect(normalizePlatform("windows")).toBe("windows");
    expect(normalizePlatform("Win32")).toBe("windows");
    expect(normalizePlatform("Windows NT")).toBe("windows");
    expect(normalizePlatform("linux")).toBe("linux");
    expect(normalizePlatform("Linux x86_64")).toBe("linux");
  });

  it("returns null for unknown values", () => {
    expect(normalizePlatform("darwin")).toBeNull();
    expect(normalizePlatform("MacIntel")).toBeNull();
    expect(normalizePlatform(null)).toBeNull();
    expect(normalizePlatform(undefined)).toBeNull();
    expect(normalizePlatform("")).toBeNull();
  });
});

describe("detectPlatform", () => {
  it("prefers navigator.platform", () => {
    expect(detectPlatform({ platform: "Win32", userAgent: "Linux" })).toBe("windows");
    expect(detectPlatform({ platform: "Linux x86_64", userAgent: "Windows" })).toBe("linux");
  });

  it("falls back to the user agent", () => {
    expect(detectPlatform({ platform: "", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe("windows");
    expect(detectPlatform({ platform: "", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe("linux");
  });

  it("falls back to linux when nothing matches", () => {
    expect(detectPlatform({ platform: "MacIntel", userAgent: "Macintosh" })).toBe("linux");
    expect(detectPlatform(null)).toBe("linux");
  });
});

describe("currentPlatform", () => {
  it("prefers app info over navigator", () => {
    expect(currentPlatform({ platform: "windows" }, { platform: "Linux" })).toBe("windows");
    expect(currentPlatform({ platform: "linux" }, { platform: "Win32" })).toBe("linux");
  });

  it("falls back to navigator detection", () => {
    expect(currentPlatform(null, { platform: "Win32" })).toBe("windows");
    expect(currentPlatform({ platform: "unknown" }, { platform: "Linux" })).toBe("linux");
  });
});

describe("isTauri", () => {
  it("detects the Tauri internals marker", () => {
    const target = window as unknown as Record<string, unknown>;
    delete target.__TAURI_INTERNALS__;
    expect(isTauri()).toBe(false);
    target.__TAURI_INTERNALS__ = {};
    expect(isTauri()).toBe(true);
    delete target.__TAURI_INTERNALS__;
  });
});
