import { el, errorCopy as sharedErrorCopy, type ErrorCopy } from "@/i18n/el";
import { isErrorCode, type ApiError, type ErrorCode } from "./contracts";

const RETRYABLE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "CATALOG_FETCH_FAILED",
  "PAYLOAD_DOWNLOAD_FAILED",
  "PAYLOAD_HASH_MISMATCH",
  "PAYLOAD_EXTRACT_FAILED",
  "INSTALL_FAILED",
  "RESTORE_FAILED",
  "OPEN_PATH_FAILED",
  "IO_ERROR",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function copyMessageFor(code: string): string {
  return isErrorCode(code) ? el.errors[code].message : el.errors.INTERNAL_ERROR.message;
}

function retryableFor(code: string): boolean {
  return isErrorCode(code) && RETRYABLE_CODES.has(code);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function detailValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim() === "" ? null : value;
}

export function isApiError(value: unknown): value is ApiError {
  if (!isRecord(value)) return false;
  return (
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    (value.detail === null || typeof value.detail === "string") &&
    typeof value.retryable === "boolean"
  );
}

/** Build a well-formed ApiError using the shared Greek message for its code. */
export function createApiError(
  code: ErrorCode,
  options: { detail?: string | null; message?: string; retryable?: boolean } = {},
): ApiError {
  return {
    code,
    message: options.message ?? el.errors[code].message,
    detail: options.detail ?? null,
    retryable: options.retryable ?? retryableFor(code),
  };
}

function normalizeObject(record: Record<string, unknown>): ApiError {
  if (!("code" in record) && "error" in record) {
    return normalizeApiError(record.error);
  }

  const code = nonEmptyString(record.code) ?? "INTERNAL_ERROR";
  const message = nonEmptyString(record.message) ?? copyMessageFor(code);
  const detail = detailValue(record.detail);
  const retryable = typeof record.retryable === "boolean" ? record.retryable : retryableFor(code);
  return { code, message, detail, retryable };
}

function normalizeString(raw: string): ApiError {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return createApiError("INTERNAL_ERROR");
  }
  if (isErrorCode(trimmed)) {
    return createApiError(trimmed);
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed !== raw) return normalizeApiError(parsed);
    } catch {
      // Not JSON; fall through to plain message handling.
    }
  }
  return {
    code: "INTERNAL_ERROR",
    message: trimmed,
    detail: null,
    retryable: false,
  };
}

/** Normalize any rejection shape (ApiError object, Error, string, unknown) into ApiError. */
export function normalizeApiError(input: unknown): ApiError {
  if (isApiError(input)) {
    return {
      code: input.code,
      message: input.message,
      detail: input.detail,
      retryable: input.retryable,
    };
  }
  if (typeof input === "string") {
    return normalizeString(input);
  }
  if (input instanceof Error) {
    const record = input as Error & { code?: unknown; detail?: unknown; retryable?: unknown };
    const code = nonEmptyString(record.code) ?? "INTERNAL_ERROR";
    return {
      code,
      message: nonEmptyString(record.message) ?? copyMessageFor(code),
      detail: detailValue(record.detail),
      retryable: typeof record.retryable === "boolean" ? record.retryable : retryableFor(code),
    };
  }
  if (isRecord(input)) {
    return normalizeObject(input);
  }
  return createApiError("INTERNAL_ERROR");
}

const GREEK_SCRIPT_RE = /[\u0370-\u03FF\u1F00-\u1FFF]/;

export interface DescribedError extends ErrorCopy {
  code: string;
  detail: string | null;
  retryable: boolean;
  known: boolean;
}

export type ErrorDescription = DescribedError;

/** Copy-deck entry for a code, falling back to INTERNAL_ERROR for unknown codes. */
export function errorCopyFor(code: string): ErrorCopy {
  return isErrorCode(code) ? sharedErrorCopy[code as ErrorCode] : sharedErrorCopy.INTERNAL_ERROR;
}

/**
 * Human-facing Greek copy for an ApiError (or any rejection shape).
 * Keeps a backend Greek message when present; never surfaces raw English text.
 */
export function describeError(error: ApiError | unknown): DescribedError {
  const apiError = normalizeApiError(error);
  const known = isErrorCode(apiError.code);
  const copy = errorCopyFor(apiError.code);
  const message = GREEK_SCRIPT_RE.test(apiError.message) ? apiError.message : copy.message;
  return {
    code: apiError.code,
    title: copy.title,
    message,
    hint: copy.hint,
    detail: apiError.detail,
    retryable: apiError.retryable,
    known,
  };
}
