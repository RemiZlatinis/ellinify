import { describe, expect, it } from "vitest";
import { el } from "@/i18n/el";
import { createApiError, isApiError, normalizeApiError } from "./errors";

describe("isApiError", () => {
  it("accepts complete ApiError shapes", () => {
    expect(isApiError(createApiError("GAME_DIR_INVALID"))).toBe(true);
    expect(
      isApiError({
        code: "IO_ERROR",
        message: "Σφάλμα αρχείου",
        detail: "disk full",
        retryable: true,
      }),
    ).toBe(true);
  });

  it("rejects partial or unrelated values", () => {
    expect(isApiError(null)).toBe(false);
    expect(isApiError("GAME_DIR_INVALID")).toBe(false);
    expect(isApiError(new Error("x"))).toBe(false);
    expect(isApiError({ code: "IO_ERROR", message: "x", detail: null })).toBe(false);
    expect(isApiError({ code: 1, message: "x", detail: null, retryable: false })).toBe(false);
    expect(isApiError({ code: "IO_ERROR", message: "x", detail: 3, retryable: false })).toBe(false);
  });
});

describe("createApiError", () => {
  it("uses the shared Greek message and retryable defaults per code", () => {
    const invalid = createApiError("GAME_DIR_INVALID", { detail: "not a game" });
    expect(invalid).toEqual({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
      detail: "not a game",
      retryable: false,
    });
    expect(createApiError("CATALOG_FETCH_FAILED").retryable).toBe(true);
    expect(createApiError("IO_ERROR").retryable).toBe(true);
    expect(createApiError("BACKUP_DAMAGED").retryable).toBe(false);
  });

  it("allows overrides for message and retryable", () => {
    const err = createApiError("INSTALL_FAILED", {
      message: "Δεν ολοκληρώθηκε.",
      retryable: true,
    });
    expect(err.message).toBe("Δεν ολοκληρώθηκε.");
    expect(err.retryable).toBe(true);
  });
});

describe("normalizeApiError", () => {
  it("copies a valid ApiError unchanged", () => {
    const original = {
      code: "CATALOG_INVALID",
      message: "Ο κατάλογος δεν είναι έγκυρος",
      detail: "bad json",
      retryable: false,
    };
    expect(normalizeApiError(original)).toEqual(original);
    expect(normalizeApiError(original)).not.toBe(original);
  });

  it("fills missing fields on partial error objects", () => {
    expect(normalizeApiError({ code: "GAME_DIR_INVALID" })).toEqual({
      code: "GAME_DIR_INVALID",
      message: el.errors.GAME_DIR_INVALID.message,
      detail: null,
      retryable: false,
    });
    expect(
      normalizeApiError({ code: "IO_ERROR", detail: "", retryable: true }),
    ).toEqual({
      code: "IO_ERROR",
      message: el.errors.IO_ERROR.message,
      detail: null,
      retryable: true,
    });
  });

  it("falls back to INTERNAL_ERROR when code is missing or blank", () => {
    const noCode = normalizeApiError({ detail: "boom" });
    expect(noCode.code).toBe("INTERNAL_ERROR");
    expect(noCode.message).toBe(el.errors.INTERNAL_ERROR.message);
    const blank = normalizeApiError({ code: "   ", message: "" });
    expect(blank.code).toBe("INTERNAL_ERROR");
    expect(blank.message).toBe(el.errors.INTERNAL_ERROR.message);
  });

  it("keeps unknown codes and fills the fallback Greek message", () => {
    const err = normalizeApiError({ code: "SOMETHING_NEW", detail: "future" });
    expect(err).toEqual({
      code: "SOMETHING_NEW",
      message: el.errors.INTERNAL_ERROR.message,
      detail: "future",
      retryable: false,
    });
  });

  it("normalizes JSON string rejections", () => {
    const raw = JSON.stringify({
      code: "BACKUP_DAMAGED",
      message: "Το αντίγραφο ασφαλείας είναι κατεστραμμένο",
      detail: "hash mismatch",
      retryable: false,
    });
    expect(normalizeApiError(raw)).toEqual({
      code: "BACKUP_DAMAGED",
      message: "Το αντίγραφο ασφαλείας είναι κατεστραμμένο",
      detail: "hash mismatch",
      retryable: false,
    });
  });

  it("normalizes plain string rejections", () => {
    expect(normalizeApiError("κάτι χάλασε")).toEqual({
      code: "INTERNAL_ERROR",
      message: "κάτι χάλασε",
      detail: null,
      retryable: false,
    });
    expect(normalizeApiError("  ")).toEqual({
      code: "INTERNAL_ERROR",
      message: el.errors.INTERNAL_ERROR.message,
      detail: null,
      retryable: false,
    });
  });

  it("treats a bare known error code string as that code", () => {
    expect(normalizeApiError("LEGACY_INSTALL_PRESENT")).toEqual(
      createApiError("LEGACY_INSTALL_PRESENT"),
    );
  });

  it("normalizes Error instances and honours attached fields", () => {
    expect(normalizeApiError(new Error("boom"))).toEqual({
      code: "INTERNAL_ERROR",
      message: "boom",
      detail: null,
      retryable: false,
    });
    const withFields = Object.assign(new Error("disk issue"), {
      code: "IO_ERROR",
      detail: "ENOSPC",
      retryable: true,
    });
    expect(normalizeApiError(withFields)).toEqual({
      code: "IO_ERROR",
      message: "disk issue",
      detail: "ENOSPC",
      retryable: true,
    });
  });

  it("falls back to INTERNAL_ERROR for nullish and primitive values", () => {
    const fallback = createApiError("INTERNAL_ERROR");
    expect(normalizeApiError(null)).toEqual(fallback);
    expect(normalizeApiError(undefined)).toEqual(fallback);
    expect(normalizeApiError(42)).toEqual(fallback);
    expect(normalizeApiError(false)).toEqual(fallback);
  });

  it("unwraps nested { error } wrappers", () => {
    const nested = normalizeApiError({
      error: { code: "PAYLOAD_HASH_MISMATCH", detail: "zip hash" },
    });
    expect(nested.code).toBe("PAYLOAD_HASH_MISMATCH");
    expect(nested.message).toBe(el.errors.PAYLOAD_HASH_MISMATCH.message);
    expect(nested.detail).toBe("zip hash");
  });
});
