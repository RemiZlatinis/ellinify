export const DEFAULT_GITHUB_URL = "https://github.com/RemiZlatinis/ellinify";
export const ISSUE_TITLE_PREFIX = "Αίτημα μετάφρασης: ";
export const ISSUE_TEMPLATE_FILE = "game-request.yml";
export const MIN_TITLE_LENGTH = 2;
export const MAX_TITLE_LENGTH = 120;
export const MAX_NOTES_LENGTH = 1000;
export const EMPTY_NOTES_FALLBACK = "(κανένα σχόλιο)";

export const REQUEST_ERRORS = {
  gameTitleRequired: "Γράψε τον τίτλο του παιχνιδιού.",
  gameTitleTooShort: "Ο τίτλος είναι πολύ μικρός. Γράψε τουλάχιστον 2 χαρακτήρες.",
  gameTitleTooLong: "Ο τίτλος είναι πολύ μεγάλος. Κράτα τον κάτω από 120 χαρακτήρες.",
  steamUrlRequired: "Βάλε σύνδεσμο Steam για το παιχνίδι.",
  steamUrlInvalid:
    "Ο σύνδεσμος πρέπει να είναι έγκυρη διεύθυνση Steam (https://store.steampowered.com/app/...).",
  notesTooLong: "Οι σημειώσεις είναι πολύ μεγάλες. Κράτα τις κάτω από 1000 χαρακτήρες.",
} as const;

export interface RequestFormInput {
  readonly gameTitle: string;
  readonly steamUrl: string;
  readonly notes?: string;
}

export interface RequestFormErrors {
  gameTitle?: string;
  steamUrl?: string;
  notes?: string;
}

export interface NormalizedRequest {
  readonly gameTitle: string;
  readonly steamUrl: string;
  readonly notes: string;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly errors: RequestFormErrors;
  readonly normalized: NormalizedRequest;
}

export interface BuildIssueUrlOptions {
  readonly githubUrl?: string;
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function cleanNotes(value: string | undefined): string {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

function normalizeRequest(input: RequestFormInput): NormalizedRequest {
  return {
    gameTitle: cleanTitle(input.gameTitle ?? ""),
    steamUrl: (input.steamUrl ?? "").trim(),
    notes: cleanNotes(input.notes),
  };
}

export function isValidSteamUrl(raw: string): boolean {
  const value = raw.trim();
  if (value.length === 0 || /\s/.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username.length > 0 || parsed.password.length > 0) return false;
  if (parsed.port.length > 0) return false;
  const host = parsed.hostname.toLowerCase();
  if (host !== "steampowered.com" && host !== "store.steampowered.com") return false;
  return /^\/app\/\d+(?:\/|$)/.test(parsed.pathname);
}

export function validateRequestForm(input: RequestFormInput): ValidationResult {
  const normalized = normalizeRequest(input);
  const errors: RequestFormErrors = {};

  if (normalized.gameTitle.length === 0) {
    errors.gameTitle = REQUEST_ERRORS.gameTitleRequired;
  } else if (normalized.gameTitle.length < MIN_TITLE_LENGTH) {
    errors.gameTitle = REQUEST_ERRORS.gameTitleTooShort;
  } else if (normalized.gameTitle.length > MAX_TITLE_LENGTH) {
    errors.gameTitle = REQUEST_ERRORS.gameTitleTooLong;
  }

  if (normalized.steamUrl.length === 0) {
    errors.steamUrl = REQUEST_ERRORS.steamUrlRequired;
  } else if (!isValidSteamUrl(normalized.steamUrl)) {
    errors.steamUrl = REQUEST_ERRORS.steamUrlInvalid;
  }

  if (normalized.notes.length > MAX_NOTES_LENGTH) {
    errors.notes = REQUEST_ERRORS.notesTooLong;
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    normalized,
  };
}

export function buildIssueTitle(input: RequestFormInput): string {
  const { gameTitle } = normalizeRequest(input);
  return `${ISSUE_TITLE_PREFIX}${gameTitle}`;
}

export function buildIssueBody(input: RequestFormInput): string {
  const { gameTitle, steamUrl, notes } = normalizeRequest(input);
  const notesBlock = notes.length > 0 ? notes : EMPTY_NOTES_FALLBACK;
  return [
    "### Παιχνίδι",
    gameTitle,
    "",
    "### Σύνδεσμος Steam",
    steamUrl,
    "",
    "### Σημειώσεις",
    notesBlock,
    "",
    "### Έλεγχοι πριν την αποστολή",
    "- [ ] Δεν είναι ήδη στη λίστα των υποστηριζόμενων",
    "- [ ] Το έχω νόμιμα στο Steam",
    "- [ ] Έψαξα και δεν υπάρχει ήδη ελληνική μετάφραση",
  ].join("\n");
}

export function buildIssueText(input: RequestFormInput): string {
  return `${buildIssueTitle(input)}\n\n${buildIssueBody(input)}`;
}

function resolveGithubBase(opts: BuildIssueUrlOptions = {}): string {
  const raw = (opts.githubUrl ?? DEFAULT_GITHUB_URL).trim() || DEFAULT_GITHUB_URL;
  return raw.replace(/\/+$/, "");
}

export function buildIssueTemplateUrl(opts: BuildIssueUrlOptions = {}): string {
  return `${resolveGithubBase(opts)}/issues/new?template=${ISSUE_TEMPLATE_FILE}`;
}

// GitHub issue forms ignore prefilled title/body query parameters, so the prefilled link
// intentionally omits `template` and relies on the repo's blank issue page.
export function buildIssueUrl(input: RequestFormInput, opts: BuildIssueUrlOptions = {}): string {
  const params = new URLSearchParams();
  params.set("title", buildIssueTitle(input));
  params.set("body", buildIssueBody(input));
  return `${resolveGithubBase(opts)}/issues/new?${params.toString()}`;
}
