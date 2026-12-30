import { el } from "@/i18n/el";
import type {
  AppInfo,
  AppStateView,
  CatalogStatus,
  CheckItemView,
  CheckReportView,
  DetectedCandidate,
  GameInstallView,
  GameStore,
  GameView,
  GetAppStateArgs,
  InstallLocationStatus,
  InstallMode,
  InstallProgressEvent,
  InstallResultView,
  InstallStateView,
  KnownPathKind,
  ModStyleView,
  ModSummaryView,
  ModView,
  Platform,
  ProgressPhase,
  RestoreResultView,
} from "./contracts";
import { createApiError, normalizeApiError } from "./errors";

export const MOCK_SCENARIOS = [
  "default",
  "installed",
  "installed-subtitles",
  "needs-repair",
  "update-available",
  "update-archive",
  "update-all",
  "legacy",
  "backup-damaged",
  "foreign-overlay",
  "offline",
  "stale",
  "both-detected",
  "invalid-manual",
  "install-error",
] as const;

export type MockScenario = (typeof MOCK_SCENARIOS)[number];

export function isMockScenario(value: string | null | undefined): value is MockScenario {
  return typeof value === "string" && (MOCK_SCENARIOS as readonly string[]).includes(value);
}

const SOM_ID = "shadow-of-mordor-goty";
const SOW_ID = "shadow-of-war";
const MOD_ID = "greek-el";
const MOD_VERSION = "0.3.0";
const APP_VERSION = "0.1.8";
const DEFAULT_CATALOG_URL = "https://ellinify.remiservices.uk/catalog/v1/catalog.json";
const UPDATE_MESSAGE = "Υπάρχει διαθέσιμη ενημέρωση για τη μετάφραση.";

const SUBTITLES_STYLE: ModStyleView = {
  id: "subtitles",
  nameEl: "Μόνο υπότιτλοι & διάλογοι",
  descriptionEl:
    "Διάλογοι, υπότιτλοι και ηχητικές λεζάντες στα ελληνικά· μενού, HUD, αντικείμενα και οδηγίες μένουν αγγλικά.",
};

const SOM_STYLES: ModStyleView[] = [
  {
    id: "full",
    nameEl: "Πλήρη ελληνικά",
    descriptionEl:
      "Μενού, HUD, οδηγίες, αντικείμενα, ικανότητες, διάλογοι και υπότιτλοι στα ελληνικά.",
  },
  SUBTITLES_STYLE,
];

const SOW_STYLES: ModStyleView[] = [
  {
    id: "full",
    nameEl: "Πλήρη ελληνικά",
    descriptionEl:
      "Μενού, HUD, αντικείμενα, κείμενα Nemesis, οδηγίες, διάλογοι και υπότιτλοι στα ελληνικά.",
  },
  SUBTITLES_STYLE,
];
const MOCK_FETCHED_AT = "2026-12-29T12:00:00Z";
const MOCK_STALE_FETCHED_AT = "2026-12-20T09:00:00Z";
const MOCK_INSTALLED_AT = "2026-12-29T12:10:00Z";
const STEP_MS = 20;

export const MOCK_SOM_PATH = "/games/ShadowOfMordor";
export const MOCK_SOW_PATH = "/games/ShadowOfWar";
export const MOCK_INVALID_PATH = "/games/NotAGame";

const APP_INFO: AppInfo = {
  name: "Ellinify",
  version: APP_VERSION,
  subtitleEl: el.app.subtitle,
  catalogUrl: DEFAULT_CATALOG_URL,
  platform: "linux",
};

interface MockGameMeta {
  id: string;
  title: string;
  titleEl: string;
  summaryEl: string;
  platforms: Platform[];
  stores: GameStore[];
  mod: ModSummaryView;
}

const GAME_METAS: MockGameMeta[] = [
  {
    id: SOM_ID,
    title: "Middle-earth™: Shadow of Mordor™",
    titleEl: "Middle-earth: Shadow of Mordor",
    summaryEl: "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (Steam).",
    platforms: ["windows", "linux"],
    stores: [{ store: "steam", appId: "241930" }],
    mod: {
      id: MOD_ID,
      nameEl: "Ελληνικά (Κείμενο)",
      version: MOD_VERSION,
      sizeBytes: 4_190_229,
      releasedAt: "2026-12-29",
      summaryEl:
        "Ελληνική μετάφραση κειμένων για το Shadow of Mordor σε δύο στυλ: Πλήρη ελληνικά ή Μόνο υπότιτλοι & διάλογοι. Η αγγλική φωνή παραμένει.",
      notesEl: [
        "Στο Steam: Ιδιότητες → Γλώσσα → English. Η μετάφραση αντικαθιστά το αγγλικό κείμενο.",
        "Δύο στυλ: «Πλήρη ελληνικά» για όλα τα κείμενα ή «Μόνο υπότιτλοι & διάλογοι» όπου μενού, HUD και αντικείμενα μένουν αγγλικά. Αλλάζεις στυλ όποτε θέλεις χωρίς επαναφορά.",
        "Η αγγλική φωνή παραμένει αγγλική· αλλάζει μόνο το κείμενο.",
        "Λειτουργεί σε όλες τις εκδόσεις του Shadow of Mordor. Καλύπτονται 27.863 συμβολοσειρές· κείμενα από DLC μπορεί να μείνουν αγγλικά.",
        "Η προεπιλογή χρησιμοποιεί overlay. Αν το παιχνίδι δεν το φορτώσει, δοκίμασε τη λειτουργία αρχείων (archive).",
        "Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ σε προσομοιωμένα αρχεία παιχνιδιού.",
      ],
      changelogEl: [
        {
          version: "0.3.0",
          date: "2026-12-29",
          itemsEl: [
            "Υποστήριξη όλων των εκδόσεων του Shadow of Mordor.",
            "Δύο στυλ μετάφρασης: «Πλήρη ελληνικά» και «Μόνο υπότιτλοι & διάλογοι» (μενού και HUD μένουν αγγλικά).",
            "Βελτιώσεις ποιότητας μετάφρασης (π.χ. Μόρντορ, Καραγκόρ).",
            "Ενημερωμένα αρχεία μετάφρασης και γραμματοσειράς (27.863 συμβολοσειρές).",
          ],
        },
        {
          version: "0.1.0",
          date: "2026-12-29",
          itemsEl: [
            "Αρχική κυκλοφορία: ελληνική μετάφραση 27.863 συμβολοσειρών και γραμματοσειρά με πλήρη ελληνικά γράμματα.",
            "Υποστήριξη overlay και προαιρετικής λειτουργίας αρχείων (archive) για το Shadow of Mordor.",
          ],
        },
      ],
      supportsArchiveMode: true,
      styles: SOM_STYLES,
    },
  },
  {
    id: SOW_ID,
    title: "Middle-earth™: Shadow of War™",
    titleEl: "Middle-earth: Shadow of War",
    summaryEl: "Ελληνική μετάφραση κειμένων για το Shadow of War (Steam).",
    platforms: ["windows", "linux"],
    stores: [{ store: "steam", appId: "356190" }],
    mod: {
      id: MOD_ID,
      nameEl: "Ελληνικά (Κείμενο)",
      version: MOD_VERSION,
      sizeBytes: 19_930_416,
      releasedAt: "2026-12-29",
      summaryEl:
        "Ελληνική μετάφραση κειμένων για το Shadow of War σε δύο στυλ: Πλήρη ελληνικά ή Μόνο υπότιτλοι & διάλογοι. Η αγγλική φωνή παραμένει.",
      notesEl: [
        "Στο Steam: Text Language → English και μέσα στο παιχνίδι Options → Sound → Text Language → English.",
        "Δύο στυλ: «Πλήρη ελληνικά» για όλα τα κείμενα ή «Μόνο υπότιτλοι & διάλογοι» όπου μενού, HUD και αντικείμενα μένουν αγγλικά. Αλλάζεις στυλ όποτε θέλεις χωρίς επαναφορά.",
        "Η αγγλική φωνή παραμένει αγγλική· αλλάζει μόνο το κείμενο.",
        "Λειτουργεί σε όλες τις εκδόσεις του Shadow of War. Καλύπτονται 68.547 κλειδιά (59.968 μοναδικά μη κενά κείμενα)· κείμενα από DLC, Ozz υπότιτλους ή περιεχόμενο χρηστών μπορεί να μείνουν αγγλικά.",
        "Όλα τα ελληνικά καλύπτονται και στις 5 γραμματοσειρές. 12 χαρακτήρες CJK υπάρχουν μόνο σε 4 ετικέτες ονόματος γλώσσας και μπορεί να φαίνονται ως κενά τετράγωνα αν δεν φορτώνει η Arial Unicode MS.",
        "Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ σε προσομοιωμένα αρχεία παιχνιδιού.",
      ],
      changelogEl: [
        {
          version: "0.3.0",
          date: "2026-12-29",
          itemsEl: [
            "Υποστήριξη όλων των εκδόσεων του Shadow of War.",
            "Δύο στυλ μετάφρασης: «Πλήρη ελληνικά» και «Μόνο υπότιτλοι & διάλογοι» (μενού και HUD μένουν αγγλικά).",
            "Βελτιώσεις ποιότητας μετάφρασης (π.χ. Μόρντορ, Καραγκόρ).",
            "Ενημερωμένα αρχεία μετάφρασης (68.547 κλειδιά, 59.968 μοναδικά κείμενα) και γραμματοσειρές.",
          ],
        },
        {
          version: "0.1.0",
          date: "2026-12-29",
          itemsEl: [
            "Αρχική κυκλοφορία: ελληνική μετάφραση 68.547 κλειδιών (59.968 μοναδικά μη κενά κείμενα) και γραμματοσειρά με ελληνικά σε 5 γραμματοσειρές.",
            "Υποστήριξη overlay για το Shadow of War με γραμμή ρυθμίσεων μετά το HotChunk.Arch06.",
          ],
        },
      ],
      supportsArchiveMode: false,
      styles: SOW_STYLES,
    },
  },
];

const PHASE_MESSAGE: Record<ProgressPhase, string> = {
  preparing: "Ελέγχουμε τα αρχεία του παιχνιδιού…",
  downloading: "Κατεβάζουμε τη μετάφραση…",
  verifying: "Ελέγχουμε την ακεραιότητα του αρχείου…",
  extracting: "Εξάγουμε τα αρχεία…",
  installing: "Εγκαθιστούμε τη μετάφραση…",
  finalizing: "Γίνεται ο τελικός έλεγχος…",
  done: "Ολοκληρώθηκε.",
  failed: "Η εγκατάσταση σταμάτησε.",
};

const KNOWN_PATH_KINDS: readonly KnownPathKind[] = [
  "gameDir",
  "backupDir",
  "configDir",
  "logsDir",
  "cacheDir",
];

function clone<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function baseNotInstalled(): InstallStateView {
  return {
    status: "not_installed",
    installedModId: null,
    installedVersion: null,
    installedAt: null,
    mode: null,
    installedStyle: null,
    check: null,
    messageEl: null,
  };
}

function okCheckItems(): CheckItemView[] {
  return [
    {
      id: "manifest",
      labelEl: "Αρχείο καταγραφής",
      status: "ok",
      detailEl: "Το αρχείο καταγραφής είναι έγκυρο.",
    },
    {
      id: "backup",
      labelEl: "Αντίγραφο ασφαλείας",
      status: "ok",
      detailEl: "Το αντίγραφο ασφαλείας είναι πλήρες.",
    },
    {
      id: "overlay_files",
      labelEl: "Αρχεία μετάφρασης",
      status: "ok",
      detailEl: "Όλα τα αρχεία της μετάφρασης είναι στη θέση τους.",
    },
    {
      id: "overlay_foreign",
      labelEl: "Ξένα αρχεία",
      status: "ok",
      detailEl: "Δεν υπάρχουν ξένα αρχεία στον φάκελο el_overlay.",
    },
    {
      id: "archcfg_line",
      labelEl: "Γραμμή ..\\el_overlay",
      status: "ok",
      detailEl: "Η γραμμή ..\\el_overlay είναι στη σωστή θέση.",
    },
    {
      id: "archcfg_crlf",
      labelEl: "Αλλαγές γραμμής (CRLF)",
      status: "ok",
      detailEl: "Το default.archcfg διατηρεί CRLF.",
    },
    {
      id: "archcfg_original_match",
      labelEl: "Αρχικό αρχείο ρυθμίσεων",
      status: "ok",
      detailEl: "Το αρχικό default.archcfg ταιριάζει με το αντίγραφο.",
    },
    {
      id: "config_matches_manifest",
      labelEl: "Τρέχον αρχείο ρυθμίσεων",
      status: "ok",
      detailEl: "Το default.archcfg ταιριάζει με την εγκατάσταση.",
    },
    {
      id: "style",
      labelEl: "Στυλ μετάφρασης",
      status: "ok",
      detailEl: "Το στυλ μετάφρασης είναι το σωστό.",
    },
  ];
}

function makeReport(items: CheckItemView[]): CheckReportView {
  return {
    ok: items.every((item) => item.status === "ok" || item.status === "info"),
    items,
  };
}

function okReport(): CheckReportView {
  return makeReport(okCheckItems());
}

interface CheckIssue {
  status: CheckItemView["status"];
  detailEl: string | null;
}

function reportWithIssues(issues: Record<string, CheckIssue>): CheckReportView {
  const items = okCheckItems().map((item) => {
    const issue = issues[item.id];
    return issue ? { ...item, status: issue.status, detailEl: issue.detailEl } : item;
  });
  return makeReport(items);
}

function updateAvailableState(): InstallStateView {
  return {
    status: "update_available",
    installedModId: MOD_ID,
    installedVersion: "0.1.0",
    installedAt: MOCK_INSTALLED_AT,
    mode: "overlay",
    installedStyle: "full",
    check: okReport(),
    messageEl: UPDATE_MESSAGE,
  };
}

function initialInstallState(scenario: MockScenario, gameId: string): InstallStateView {
  if (gameId !== SOM_ID) {
    if (scenario === "update-all") return updateAvailableState();
    return baseNotInstalled();
  }

  switch (scenario) {
    case "installed":
      return {
        status: "installed",
        installedModId: MOD_ID,
        installedVersion: MOD_VERSION,
        installedAt: MOCK_INSTALLED_AT,
        mode: "overlay",
        installedStyle: "full",
        check: okReport(),
        messageEl: null,
      };
    case "installed-subtitles":
      return {
        status: "installed",
        installedModId: MOD_ID,
        installedVersion: MOD_VERSION,
        installedAt: MOCK_INSTALLED_AT,
        mode: "overlay",
        installedStyle: "subtitles",
        check: okReport(),
        messageEl: null,
      };
    case "needs-repair":
      return {
        status: "needs_repair",
        installedModId: MOD_ID,
        installedVersion: MOD_VERSION,
        installedAt: MOCK_INSTALLED_AT,
        mode: "overlay",
        installedStyle: "full",
        check: reportWithIssues({
          archcfg_line: {
            status: "fail",
            detailEl: "Η γραμμή ..\\el_overlay λείπει ή υπάρχει πάνω από μία φορά.",
          },
          config_matches_manifest: {
            status: "fail",
            detailEl: "Το default.archcfg άλλαξε μετά την εγκατάσταση.",
          },
        }),
        messageEl: "Το x64/default.archcfg χρειάζεται επιδιόρθωση.",
      };
    case "update-available":
    case "update-all":
      return updateAvailableState();
    case "update-archive": {
      const hex = "e843f4f621aaac89998436e2af225a6521f5db4c9bd184b75b0bc2ae50e1173e";
      return {
        status: "update_available",
        installedModId: MOD_ID,
        installedVersion: "0.2.0",
        installedAt: "2026-12-30T09:49:00Z",
        mode: "archive",
        installedStyle: "full",
        check: {
          ok: false,
          items: [
            { id: "manifest", labelEl: "Αρχείο καταγραφής", status: "ok", detailEl: "greek-el 0.2.0" },
            { id: "style", labelEl: "Στυλ μετάφρασης", status: "ok", detailEl: "installed style full" },
            { id: "status", labelEl: "Κατάσταση εγκατάστασης", status: "ok", detailEl: null },
            { id: "backup", labelEl: "Αντίγραφο ασφαλείας", status: "ok", detailEl: null },
            {
              id: "payloads",
              labelEl: "Περιεχόμενο μετάφρασης",
              status: "warn",
              detailEl: "installed payloads differ from the current catalog version",
            },
            {
              id: "archive_entry:hotchunk_Patch.arch05::globalbundles\\globalresources_en.embb",
              labelEl: "Καταχώριση globalbundles\\globalresources_en.embb",
              status: "ok",
              detailEl: `sha256 ${hex}`,
            },
            {
              id: "archive_entry:ui_assets.arch05::interface\\bundles\\gfx\\font_latin.embb",
              labelEl: "Καταχώριση interface\\bundles\\gfx\\font_latin.embb",
              status: "ok",
              detailEl: `sha256 ${hex}`,
            },
            {
              id: "loose:game/globalbundles/globalresources_en.bndlxml05",
              labelEl: "Αρχείο game/globalbundles/globalresources_en.bndlxml05",
              status: "ok",
              detailEl: `sha256 ${hex}`,
            },
          ],
        },
        messageEl: UPDATE_MESSAGE,
      };
    }
    case "legacy":
      return {
        status: "legacy_installed",
        installedModId: MOD_ID,
        installedVersion: null,
        installedAt: "2025-01-15T10:00:00Z",
        mode: "overlay",
        installedStyle: null,
        check: null,
        messageEl: "Βρέθηκε παλαιότερη εγκατάσταση (φάκελος _greek_mod_backup).",
      };
    case "backup-damaged":
      return {
        status: "backup_damaged",
        installedModId: MOD_ID,
        installedVersion: MOD_VERSION,
        installedAt: MOCK_INSTALLED_AT,
        mode: "overlay",
        installedStyle: "full",
        check: reportWithIssues({
          backup: {
            status: "fail",
            detailEl: "Το αντίγραφο ασφαλείας λείπει ή είναι κατεστραμμένο.",
          },
        }),
        messageEl: "Το αντίγραφο ασφαλείας είναι κατεστραμμένο.",
      };
    case "foreign-overlay":
      return {
        status: "foreign_overlay",
        installedModId: null,
        installedVersion: null,
        installedAt: null,
        mode: null,
        installedStyle: null,
        check: reportWithIssues({
          manifest: {
            status: "fail",
            detailEl: "Το αρχείο καταγραφής λείπει ή δεν είναι έγκυρο.",
          },
          overlay_foreign: {
            status: "fail",
            detailEl: "Υπάρχουν αρχεία στο el_overlay που δεν ανήκουν στη μετάφραση.",
          },
        }),
        messageEl: "Ο φάκελος el_overlay περιέχει αρχεία που δεν αναγνωρίζονται.",
      };
    default:
      return baseNotInstalled();
  }
}

function freshCatalog(): CatalogStatus {
  return {
    source: "remote",
    fetchedAt: MOCK_FETCHED_AT,
    stale: false,
    error: null,
  };
}

function initialCatalog(scenario: MockScenario): CatalogStatus {
  if (scenario === "offline") {
    return {
      source: "none",
      fetchedAt: null,
      stale: false,
      error: createApiError("CATALOG_FETCH_FAILED", {
        detail: "mock: δεν ήταν δυνατή η σύνδεση με τον κατάλογο.",
      }),
    };
  }
  if (scenario === "stale") {
    return {
      source: "cache",
      fetchedAt: MOCK_STALE_FETCHED_AT,
      stale: true,
      error: createApiError("CATALOG_FETCH_FAILED", {
        detail: "mock: δεν ήταν δυνατή η ανανέωση του καταλόγου.",
      }),
    };
  }
  return freshCatalog();
}

function initialDetections(scenario: MockScenario): Record<string, DetectedCandidate[]> {
  const somSteam: DetectedCandidate = {
    path: MOCK_SOM_PATH,
    source: "steam",
    valid: true,
    problems: [],
  };
  const sowSteam: DetectedCandidate = {
    path: MOCK_SOW_PATH,
    source: "steam",
    valid: true,
    problems: [],
  };
  if (scenario === "both-detected" || scenario === "update-all") {
    return { [SOM_ID]: [clone(somSteam)], [SOW_ID]: [clone(sowSteam)] };
  }
  return { [SOM_ID]: [clone(somSteam)], [SOW_ID]: [] };
}

type ProgressListener = (event: InstallProgressEvent) => void;

export interface OpenedPathRecord {
  kind: KnownPathKind;
  path: string;
  gameId: string | null;
}

interface MockState {
  scenario: MockScenario;
  catalog: CatalogStatus;
  manualPaths: Record<string, string | null>;
  installs: Record<string, InstallStateView>;
  pickedFolder: string | null;
  openedPaths: OpenedPathRecord[];
  timers: Set<ReturnType<typeof setTimeout>>;
  listeners: Set<ProgressListener>;
  activeInstall: string | null;
  cancelInstall: (() => void) | null;
}

function createInitialState(scenario: MockScenario): MockState {
  return {
    scenario,
    catalog: initialCatalog(scenario),
    manualPaths: {
      [SOM_ID]: scenario === "invalid-manual" ? MOCK_INVALID_PATH : null,
      [SOW_ID]: null,
    },
    installs: {
      [SOM_ID]: initialInstallState(scenario, SOM_ID),
      [SOW_ID]: initialInstallState(scenario, SOW_ID),
    },
    pickedFolder: scenario === "invalid-manual" ? MOCK_INVALID_PATH : MOCK_SOM_PATH,
    openedPaths: [],
    timers: new Set(),
    listeners: new Set(),
    activeInstall: null,
    cancelInstall: null,
  };
}

function readScenarioFromEnv(): MockScenario {
  if (typeof window === "undefined") return "default";
  try {
    const fromQuery = new URLSearchParams(window.location.search).get("mock");
    if (isMockScenario(fromQuery)) return fromQuery;
  } catch {
    // Ignore malformed locations.
  }
  try {
    const stored = window.localStorage.getItem("ellinify.mockScenario");
    if (isMockScenario(stored)) return stored;
  } catch {
    // localStorage can be unavailable in sandboxed contexts.
  }
  return "default";
}

let state: MockState | null = null;

function getState(): MockState {
  if (!state) state = createInitialState(readScenarioFromEnv());
  return state;
}

/** Reset the mock backend, canceling pending installs and replaying a scenario. */
export function resetMock(scenario?: MockScenario): void {
  if (state) {
    state.cancelInstall?.();
    for (const timer of state.timers) clearTimeout(timer);
    state.timers.clear();
    state.listeners.clear();
  }
  state = createInitialState(scenario ?? readScenarioFromEnv());
}

export function setMockScenario(scenario: MockScenario): void {
  resetMock(scenario);
}

export function getMockScenario(): MockScenario {
  return getState().scenario;
}

export function setMockPickedFolder(value: string | null): void {
  getState().pickedFolder = value;
}

export function getMockOpenedPaths(): OpenedPathRecord[] {
  return getState().openedPaths.map((record) => ({ ...record }));
}

function requireGame(gameId: string): MockGameMeta {
  const meta = GAME_METAS.find((game) => game.id === gameId);
  if (!meta) {
    throw createApiError("GAME_UNKNOWN", { detail: `mock: άγνωστο παιχνίδι «${gameId}».` });
  }
  return meta;
}

function isValidGamePath(gameId: string, path: string): boolean {
  const normalized = path.trim().toLowerCase();
  if (normalized === "") return false;
  if (gameId === SOM_ID) return normalized.includes("mordor");
  if (gameId === SOW_ID) return normalized.includes("war");
  return false;
}

function buildManualCandidate(gameId: string, path: string): DetectedCandidate {
  const valid = isValidGamePath(gameId, path);
  return {
    path,
    source: "manual",
    valid,
    problems: valid ? [] : ["Δεν βρέθηκε το x64/default.archcfg."],
  };
}

function buildInstallView(gameId: string, st: MockState): GameInstallView {
  const detections = initialDetections(st.scenario)[gameId] ?? [];
  const manualPath = st.manualPaths[gameId] ?? null;
  const manualCandidate = manualPath !== null ? buildManualCandidate(gameId, manualPath) : null;
  const active = manualCandidate ?? detections.find((candidate) => candidate.valid) ?? null;
  let status: InstallLocationStatus = "not_found";
  if (active) status = active.valid ? "ok" : "invalid";
  return {
    detections: clone(detections),
    manualPath,
    active: active ? clone(active) : null,
    status,
  };
}

function buildAppState(st: MockState): AppStateView {
  const games: GameView[] =
    st.catalog.source === "none"
      ? []
      : GAME_METAS.map((meta) => {
          const install = buildInstallView(meta.id, st);
          const installState = st.installs[meta.id] ?? baseNotInstalled();
          const mod: ModView = {
            ...clone(meta.mod),
            installState: clone(installState),
          };
          return {
            id: meta.id,
            title: meta.title,
            titleEl: meta.titleEl,
            summaryEl: meta.summaryEl,
            platforms: [...meta.platforms],
            stores: clone(meta.stores),
            install,
            mods: [mod],
          };
        });
  return {
    app: clone(APP_INFO),
    catalog: clone(st.catalog),
    games,
  };
}

function emitProgress(st: MockState, event: InstallProgressEvent): void {
  for (const listener of Array.from(st.listeners)) {
    try {
      listener(clone(event));
    } catch {
      // A broken subscriber must not break the mock backend.
    }
  }
}

interface ProgressStep {
  delayMs: number;
  event: InstallProgressEvent;
}

function successSteps(gameId: string, totalBytes: number): ProgressStep[] {
  const steps: ProgressStep[] = [];
  let delay = 0;
  const add = (
    phase: ProgressPhase,
    percent: number,
    downloadedBytes: number | null,
    bytesTotal: number | null,
  ) => {
    steps.push({
      delayMs: delay,
      event: {
        gameId,
        phase,
        percent,
        downloadedBytes,
        totalBytes: bytesTotal,
        messageEl: PHASE_MESSAGE[phase],
      },
    });
    delay += STEP_MS;
  };

  add("preparing", 2, null, null);
  const downloadFractions = [0.15, 0.35, 0.55, 0.75, 0.92, 1];
  const downloadPercents = [8, 17, 27, 37, 47, 58];
  for (let i = 0; i < downloadFractions.length; i += 1) {
    const fraction = downloadFractions[i] ?? 0;
    add("downloading", downloadPercents[i] ?? 0, Math.round(totalBytes * fraction), totalBytes);
  }
  add("verifying", 68, totalBytes, totalBytes);
  add("extracting", 76, totalBytes, totalBytes);
  add("installing", 86, totalBytes, totalBytes);
  add("finalizing", 95, totalBytes, totalBytes);
  add("done", 100, totalBytes, totalBytes);
  return steps;
}

function failureSteps(gameId: string, totalBytes: number): ProgressStep[] {
  const partialBytes = Math.round(totalBytes * 0.25);
  let delay = 0;
  const step = (
    phase: ProgressPhase,
    percent: number,
    downloadedBytes: number | null,
    bytesTotal: number | null,
  ): ProgressStep => {
    const result: ProgressStep = {
      delayMs: delay,
      event: {
        gameId,
        phase,
        percent,
        downloadedBytes,
        totalBytes: bytesTotal,
        messageEl: PHASE_MESSAGE[phase],
      },
    };
    delay += STEP_MS;
    return result;
  };
  return [
    step("preparing", 2, null, null),
    step("downloading", 30, partialBytes, totalBytes),
    step("failed", 30, partialBytes, totalBytes),
  ];
}

function scheduleStep(st: MockState, step: ProgressStep, after: () => void): void {
  const timer = setTimeout(() => {
    st.timers.delete(timer);
    emitProgress(st, step.event);
    after();
  }, step.delayMs);
  st.timers.add(timer);
}

export async function mockGetAppState(opts: GetAppStateArgs = {}): Promise<AppStateView> {
  const st = getState();
  if (opts.refreshCatalog) {
    // Offline/stale scenarios simulate a failed remote refresh on startup; the cached
    // catalog stays visible until the explicit retry refresh succeeds.
    if (st.scenario !== "offline" && st.scenario !== "stale") {
      st.catalog = freshCatalog();
    }
  }
  return buildAppState(st);
}

export async function mockRefreshCatalog(): Promise<AppStateView> {
  const st = getState();
  st.catalog = freshCatalog();
  return buildAppState(st);
}

export async function mockRefreshDetection(): Promise<AppStateView> {
  return buildAppState(getState());
}

export async function mockSetManualGameDir(gameId: string, path: string): Promise<AppStateView> {
  const st = getState();
  requireGame(gameId);
  const trimmed = path.trim();
  if (!isValidGamePath(gameId, trimmed)) {
    throw createApiError("GAME_DIR_INVALID", {
      detail: `mock: μη έγκυρος φάκελος «${path}».`,
    });
  }
  st.manualPaths[gameId] = trimmed;
  return buildAppState(st);
}

export async function mockClearManualGameDir(gameId: string): Promise<AppStateView> {
  const st = getState();
  requireGame(gameId);
  st.manualPaths[gameId] = null;
  return buildAppState(st);
}

export async function mockInstallMod(
  gameId: string,
  mode?: InstallMode,
  style?: string,
): Promise<InstallResultView> {
  const st = getState();
  try {
    const meta = requireGame(gameId);
    if (st.activeInstall !== null) {
      throw createApiError("INSTALL_FAILED", {
        detail: "mock: εκτελείται ήδη εγκατάσταση.",
      });
    }
    const location = buildInstallView(gameId, st);
    if (location.status !== "ok" || !location.active) {
      throw createApiError("GAME_DIR_INVALID", {
        detail: `mock: δεν βρέθηκε έγκυρος φάκελος για «${gameId}».`,
      });
    }
    const chosenMode: InstallMode = mode ?? "overlay";
    if (chosenMode === "archive" && !meta.mod.supportsArchiveMode) {
      throw createApiError("ARCHIVE_MODE_UNAVAILABLE", {
        detail: `mock: το «${gameId}» δεν υποστηρίζει λειτουργία αρχείου.`,
      });
    }
    const installState = st.installs[gameId] ?? baseNotInstalled();
    if (installState.status === "legacy_installed") {
      throw createApiError("LEGACY_INSTALL_PRESENT", {
        detail: "mock: βρέθηκε φάκελος _greek_mod_backup.",
      });
    }
    if (installState.status === "backup_damaged") {
      throw createApiError("BACKUP_DAMAGED", {
        detail: "mock: το _ellinify_backup δεν περνά τον έλεγχο.",
      });
    }
    if (installState.status === "foreign_overlay") {
      throw createApiError("OVERLAY_FOREIGN_FILES", {
        detail: "mock: υπάρχουν άγνωστα αρχεία στο el_overlay.",
      });
    }
    const styles = meta.mod.styles;
    if (style !== undefined && !styles.some((entry) => entry.id === style)) {
      throw createApiError("MOD_STYLE_UNKNOWN", {
        detail: `mock: άγνωστο στυλ «${style}».`,
      });
    }
    const preservedStyle =
      installState.installedStyle !== null &&
      styles.some((entry) => entry.id === installState.installedStyle)
        ? installState.installedStyle
        : null;
    const chosenStyle = style ?? preservedStyle ?? styles[0]?.id ?? "full";

    const totalBytes = meta.mod.sizeBytes;
    const installedPath = location.active.path;
    st.activeInstall = gameId;

    const fails = st.scenario === "install-error";
    const steps = fails
      ? failureSteps(gameId, totalBytes)
      : successSteps(gameId, totalBytes);
    return new Promise<InstallResultView>((resolve, reject) => {
      let settled = false;
      const finishFailure = (error: unknown) => {
        if (settled) return;
        settled = true;
        st.activeInstall = null;
        st.cancelInstall = null;
        reject(error);
      };
      st.cancelInstall = () => {
        finishFailure(
          createApiError("INSTALL_FAILED", {
            detail: "mock: η προσομοίωση εγκατάστασης διακόπηκε.",
          }),
        );
      };
      const applySuccess = () => {
        if (settled) return;
        settled = true;
        const report = okReport();
        st.installs[gameId] = {
          status: "installed",
          installedModId: MOD_ID,
          installedVersion: MOD_VERSION,
          installedAt: MOCK_INSTALLED_AT,
          mode: chosenMode,
          installedStyle: chosenStyle,
          check: report,
          messageEl: null,
        };
        st.activeInstall = null;
        st.cancelInstall = null;
        resolve({
          gameId,
          modId: MOD_ID,
          version: MOD_VERSION,
          installedPath,
          check: clone(report),
          state: buildAppState(st),
        });
      };
      const emitNext = (index: number) => {
        const step = steps[index];
        if (!step) return;
        scheduleStep(st, step, () => {
          if (index === steps.length - 1) {
            if (fails) {
              finishFailure(
                createApiError("INSTALL_FAILED", {
                  detail: "mock: προσομοιωμένη αποτυχία εγκατάστασης.",
                }),
              );
            } else {
              applySuccess();
            }
          } else {
            emitNext(index + 1);
          }
        });
      };
      emitNext(0);
    });
  } catch (error) {
    throw normalizeApiError(error);
  }
}

export async function mockRestoreMod(gameId: string): Promise<RestoreResultView> {
  const st = getState();
  requireGame(gameId);
  const current = st.installs[gameId] ?? baseNotInstalled();

  if (current.status === "backup_damaged") {
    throw createApiError("BACKUP_DAMAGED", {
      detail: "mock: το αντίγραφο ασφαλείας είναι κατεστραμμένο.",
    });
  }
  if (current.status === "legacy_installed") {
    st.installs[gameId] = baseNotInstalled();
    return {
      gameId,
      kind: "legacy",
      outcome: "restored",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Η παλαιότερη εγκατάσταση αφαιρέθηκε. Το παιχνίδι είναι ξανά όπως πριν.",
      state: buildAppState(st),
    };
  }
  if (
    current.status === "not_installed" ||
    current.status === "foreign_overlay" ||
    current.installedModId === null
  ) {
    return {
      gameId,
      kind: "none",
      outcome: "nothing_to_restore",
      keptBackup: false,
      keptFiles: [],
      messageEl: "Δεν υπάρχει κάτι να επανέλθει.",
      state: buildAppState(st),
    };
  }

  st.installs[gameId] = baseNotInstalled();
  return {
    gameId,
    kind: "app",
    outcome: "restored",
    keptBackup: false,
    keptFiles: [],
    messageEl: "Η επαναφορά ολοκληρώθηκε. Το παιχνίδι είναι ξανά όπως πριν.",
    state: buildAppState(st),
  };
}

export async function mockCheckMod(gameId: string): Promise<AppStateView> {
  const st = getState();
  requireGame(gameId);
  const current = st.installs[gameId] ?? baseNotInstalled();
  if (current.status === "not_installed") {
    throw createApiError("NOT_INSTALLED", {
      detail: "mock: δεν υπάρχει εγκατεστημένη μετάφραση.",
    });
  }
  if (current.status === "installed" || current.status === "update_available") {
    st.installs[gameId] = { ...current, check: okReport() };
  }
  return buildAppState(st);
}

export async function mockRestartAsAdmin(): Promise<void> {
  // Browser mock has no elevation; native tests stub this to observe the call.
  return;
}

export async function mockOpenKnownPath(kind: KnownPathKind, gameId?: string): Promise<void> {
  const st = getState();
  if (!KNOWN_PATH_KINDS.includes(kind)) {
    throw createApiError("OPEN_PATH_FAILED", {
      detail: "mock: άγνωστος τύπος διαδρομής.",
    });
  }

  let path: string;
  if (kind === "configDir") {
    path = "/home/user/.config/ellinify";
  } else if (kind === "logsDir") {
    path = "/home/user/.local/state/ellinify/logs";
  } else if (kind === "cacheDir") {
    path = "/home/user/.cache/ellinify";
  } else {
    if (!gameId) {
      throw createApiError("GAME_UNKNOWN", {
        detail: "mock: λείπει το αναγνωριστικό παιχνιδιού.",
      });
    }
    requireGame(gameId);
    const location = buildInstallView(gameId, st);
    if (location.status !== "ok" || !location.active) {
      throw createApiError("OPEN_PATH_FAILED", {
        detail: `mock: δεν υπάρχει φάκελος παιχνιδιού για «${gameId}».`,
      });
    }
    if (kind === "gameDir") {
      path = location.active.path;
    } else {
      const install = st.installs[gameId] ?? baseNotInstalled();
      const hasBackup =
        install.status === "installed" ||
        install.status === "update_available" ||
        install.status === "needs_repair" ||
        install.status === "backup_damaged" ||
        install.status === "legacy_installed";
      if (!hasBackup) {
        throw createApiError("OPEN_PATH_FAILED", {
          detail: `mock: δεν υπάρχει φάκελος αντιγράφου για «${gameId}».`,
        });
      }
      const backupDir = install.status === "legacy_installed" ? "_greek_mod_backup" : "_ellinify_backup";
      path = `${location.active.path}/${backupDir}`;
    }
  }
  st.openedPaths.push({ kind, path, gameId: gameId ?? null });
}

export async function mockPickFolder(): Promise<string | null> {
  return getState().pickedFolder;
}

export async function mockOnInstallProgress(cb: ProgressListener): Promise<() => void> {
  const st = getState();
  st.listeners.add(cb);
  return () => {
    st.listeners.delete(cb);
  };
}
