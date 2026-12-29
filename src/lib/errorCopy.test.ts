import { describe, expect, it } from "vitest";
import { el } from "@/i18n/el";
import { ERROR_CODES } from "./contracts";
import { describeError, errorCopyFor } from "./errorCopy";
import { createApiError } from "./errors";

const GREEK_RE = /[\u0370-\u03FF]/;

describe("errorCopyFor", () => {
  it("has non-empty Greek title, message and hint for every contract error code", () => {
    expect(ERROR_CODES.length).toBe(27);
    for (const code of ERROR_CODES) {
      const copy = errorCopyFor(code);
      expect(copy, code).toEqual(el.errors[code]);
      expect(copy.title, `${code} title`).toMatch(GREEK_RE);
      expect(copy.message, `${code} message`).toMatch(GREEK_RE);
      expect(copy.hint, `${code} hint`).toMatch(GREEK_RE);
    }
  });

  it("falls back to INTERNAL_ERROR copy for unknown codes", () => {
    expect(errorCopyFor("NOT_A_REAL_CODE")).toEqual(el.errors.INTERNAL_ERROR);
  });
});

describe("describeError", () => {
  it("describes a known ApiError with copy fields, detail and retryable", () => {
    const error = createApiError("BACKUP_DAMAGED", { detail: "manifest hash mismatch" });
    const described = describeError(error);
    expect(described).toEqual({
      code: "BACKUP_DAMAGED",
      title: el.errors.BACKUP_DAMAGED.title,
      message: el.errors.BACKUP_DAMAGED.message,
      hint: el.errors.BACKUP_DAMAGED.hint,
      detail: "manifest hash mismatch",
      retryable: false,
      known: true,
    });
  });

  it("keeps a Greek backend message instead of the default copy message", () => {
    const error = {
      ...createApiError("GAME_DIR_INVALID"),
      message: "Δεν βρήκαμε το αρχείο x64/default.archcfg σε αυτόν τον φάκελο.",
    };
    const described = describeError(error);
    expect(described.message).toBe("Δεν βρήκαμε το αρχείο x64/default.archcfg σε αυτόν τον φάκελο.");
    expect(described.title).toBe(el.errors.GAME_DIR_INVALID.title);
    expect(described.hint).toBe(el.errors.GAME_DIR_INVALID.hint);
  });

  it("never surfaces a raw English backend message", () => {
    const described = describeError({
      code: "GAME_DIR_INVALID",
      message: "Invalid game directory",
      detail: "missing archcfg",
      retryable: false,
    });
    expect(described.message).toBe(el.errors.GAME_DIR_INVALID.message);
    expect(described.detail).toBe("missing archcfg");
    expect(described.known).toBe(true);
  });

  it("falls back to INTERNAL_ERROR copy for unknown codes", () => {
    const described = describeError({
      code: "FUTURE_CODE",
      message: "unknown failure",
      detail: null,
      retryable: true,
    });
    expect(described.code).toBe("FUTURE_CODE");
    expect(described.known).toBe(false);
    expect(described.title).toBe(el.errors.INTERNAL_ERROR.title);
    expect(described.message).toBe(el.errors.INTERNAL_ERROR.message);
    expect(described.hint).toBe(el.errors.INTERNAL_ERROR.hint);
    expect(described.retryable).toBe(true);
  });

  it("accepts raw rejection shapes", () => {
    const described = describeError("network down");
    expect(described.code).toBe("INTERNAL_ERROR");
    expect(described.message).toBe(el.errors.INTERNAL_ERROR.message);
    expect(described.detail).toBeNull();
    expect(described.known).toBe(true);
  });
});
