import rawCatalog from "../generated/catalog.json";

export interface CatalogPayloadFile {
  readonly name: string;
  readonly sha256: string;
  readonly size: number;
}

export interface CatalogPayload {
  readonly url: string;
  readonly sha256: string;
  readonly size: number;
  readonly files: readonly CatalogPayloadFile[];
}

export interface CatalogRecipeFile {
  readonly payload_file: string;
  readonly dest: string;
}

export interface CatalogConfigLine {
  readonly path: string;
  readonly line: string;
  readonly strategy: string;
  readonly require_crlf: boolean;
}

export interface CatalogRecipeStyle {
  readonly id: string;
  readonly name_el: string;
  readonly description_el: string;
  readonly files: readonly CatalogRecipeFile[];
}

export interface CatalogRecipe {
  readonly kind: string;
  readonly styles: readonly CatalogRecipeStyle[];
  readonly config_line: CatalogConfigLine;
}

export interface CatalogBackup {
  readonly dir: string;
  readonly legacy_dirs: readonly string[];
}

export interface CatalogChangelog {
  readonly version: string;
  readonly date: string;
  readonly items_el: readonly string[];
}

export interface CatalogMod {
  readonly schema_version: number;
  readonly game_id: string;
  readonly id: string;
  readonly name_el: string;
  readonly version: string;
  readonly released_at: string;
  readonly summary_el: string;
  readonly payload: CatalogPayload;
  readonly recipe: CatalogRecipe;
  readonly backup: CatalogBackup;
  readonly notes_el: readonly string[];
  readonly changelog_el: readonly CatalogChangelog[];
  readonly credits_ref: string;
  readonly license: string;
}

export interface CatalogStore {
  readonly store: string;
  readonly app_id: string;
  readonly steam_dir_hints?: readonly string[];
}

export interface CatalogGame {
  readonly schema_version: number;
  readonly id: string;
  readonly title: string;
  readonly title_el: string;
  readonly summary_el: string;
  readonly stores: readonly CatalogStore[];
  readonly platforms: readonly string[];
  readonly mods: readonly CatalogMod[];
}

export interface Catalog {
  readonly schema_version: number;
  readonly generated_at: string;
  readonly app_min_version: string;
  readonly site_url: string;
  readonly games: readonly CatalogGame[];
}

export const CATALOG = rawCatalog as unknown as Catalog;

export interface GameStyleView {
  readonly id: string;
  readonly nameEl: string;
  readonly descriptionEl: string;
  readonly overlayFiles: readonly string[];
}

export interface GameEditorial {
  readonly highlights: readonly string[];
  readonly limitations: readonly string[];
  readonly whatChanges: readonly string[];
}

export const GAME_EDITORIAL: Readonly<Record<string, GameEditorial>> = {
  "shadow-of-mordor-goty": {
    highlights: [
      "Λειτουργεί σε όλες τις εκδόσεις του Shadow of Mordor.",
      "27.863 φράσεις κειμένου μεταφρασμένες στα ελληνικά (32.354 μη κενές καταχωρίσεις).",
      "Δύο στυλ: «Πλήρη ελληνικά» για όλα τα κείμενα ή «Μόνο υπότιτλοι & διάλογοι» όπου μενού, HUD, αντικείμενα και οδηγίες μένουν αγγλικά.",
      "Γραμματοσειρά με 69 ελληνικά γράμματα σε 3 γραμματοσειρές (Ubuntu Mono, FrizQuadrataTT, MS PGothic), μαζί με 3 εβραϊκά γράμματα από μία αρχική φράση.",
    ],
    limitations: [
      "Η αγγλική φωνή παραμένει αγγλική· αλλάζει μόνο το κείμενο.",
      "Στο Steam: Ιδιότητες → Γλώσσα → English.",
      "Κείμενα από DLC έξω από τις 27.863 φράσεις μπορεί να μείνουν αγγλικά. Κενές πηγές μένουν κενές.",
      "Στο στυλ «Μόνο υπότιτλοι & διάλογοι» 24.102 καταχωρίσεις κλειδιών έχουν ελληνικά και 8.252 μη κενές μένουν αγγλικά· η επιλογή διαλόγων και υποτίτλων είναι αναθεωρημένη λίστα, όχι επίσημη κατηγορία του παιχνιδιού.",
      "Η προεπιλογή χρησιμοποιεί τα πρόσθετα αρχεία (el_overlay). Αν το παιχνίδι δεν τα φορτώσει, υπάρχει προαιρετική λειτουργία αρχείου για προχωρημένους.",
      "Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ σε προσομοιωμένα αρχεία παιχνιδιού.",
    ],
    whatChanges: [
      "Προσθέτει 2 αρχεία της μετάφρασης στον φάκελο el_overlay μέσα στο παιχνίδι, ανάλογα με το στυλ.",
      "Προσθέτει μία γραμμή ..\\el_overlay στο τέλος του x64/default.archcfg.",
      "Δημιουργεί φάκελο _ellinify_backup με αντίγραφο ασφαλείας του x64/default.archcfg.",
    ],
  },
  "shadow-of-war": {
    highlights: [
      "Λειτουργεί σε όλες τις εκδόσεις του Shadow of War.",
      "68.547 κλειδιά κειμένου μεταφρασμένα στα ελληνικά (59.968 μοναδικά μη κενά κείμενα).",
      "Δύο στυλ: «Πλήρη ελληνικά» για όλα τα κείμενα ή «Μόνο υπότιτλοι & διάλογοι» όπου μενού, HUD, αντικείμενα και οδηγίες μένουν αγγλικά.",
      "Ελληνικά και στις 5 γραμματοσειρές της διεπαφής, με 69 ελληνικά γράμματα.",
    ],
    limitations: [
      "Η αγγλική φωνή παραμένει αγγλική· αλλάζει μόνο το κείμενο.",
      "Στο Steam: Text Language → English και μέσα στο παιχνίδι Options → Sound → Text Language → English.",
      "Κείμενα από DLC, Ozz υπότιτλους ή περιεχόμενο χρηστών μπορεί να μείνουν αγγλικά.",
      "Στο στυλ «Μόνο υπότιτλοι & διάλογοι» 53.080 από τις 68.142 μη κενές καταχωρίσεις έχουν ελληνικά και οι υπόλοιπες μένουν αγγλικά· η επιλογή διαλόγων και υποτίτλων είναι αναθεωρημένη λίστα, όχι επίσημη κατηγορία του παιχνιδιού.",
      "12 χαρακτήρες CJK υπάρχουν μόνο σε 4 ετικέτες ονόματος γλώσσας και μπορεί να φαίνονται ως κενά τετράγωνα αν δεν φορτώνει η Arial Unicode MS.",
      "Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ σε προσομοιωμένα αρχεία παιχνιδιού.",
    ],
    whatChanges: [
      "Προσθέτει 4 αρχεία της μετάφρασης στον φάκελο el_overlay μέσα στο παιχνίδι, ανάλογα με το στυλ.",
      "Προσθέτει μία γραμμή ..\\el_overlay στο x64/default.archcfg, αμέσως μετά το ..\\HotChunk.Arch06.",
      "Δημιουργεί φάκελο _ellinify_backup με αντίγραφο ασφαλείας του x64/default.archcfg.",
    ],
  },
};

export const PLATFORM_LABELS: Readonly<Record<string, string>> = {
  windows: "Windows",
  linux: "Linux",
};

export const STORE_LABELS: Readonly<Record<string, string>> = {
  steam: "Steam",
  gog: "GOG",
};

export const STRATEGY_LABELS: Readonly<Record<string, string>> = {
  append_end: "Στο τέλος του x64/default.archcfg",
  insert_after_hotchunk: "Αμέσως μετά το ..\\HotChunk.Arch06 στο x64/default.archcfg",
};

const GAME_BANNERS: Readonly<Record<string, string>> = {
  "shadow-of-mordor-goty": "/games/shadow-of-mordor-goty-banner.jpg",
  "shadow-of-war": "/games/shadow-of-war-banner.jpg",
};

export interface GameView {
  readonly id: string;
  readonly banner: string;
  readonly bannerAlt: string;
  readonly title: string;
  readonly titleEl: string;
  readonly summaryEl: string;
  readonly platforms: readonly string[];
  readonly platformLabels: readonly string[];
  readonly storeLabel: string;
  readonly storeAppId: string;
  readonly modName: string;
  readonly modVersion: string;
  readonly releasedAt: string;
  readonly releasedLabel: string;
  readonly sizeLabel: string;
  readonly modSummary: string;
  readonly notes: readonly string[];
  readonly changelog: readonly CatalogChangelog[];
  readonly styles: readonly GameStyleView[];
  readonly overlayFiles: readonly string[];
  readonly configPath: string;
  readonly configLine: string;
  readonly configStrategyLabel: string;
  readonly backupDir: string;
  readonly creditsRef: string;
  readonly editorial: GameEditorial;
}

export function formatSizeMb(bytes: number): string {
  const mb = (bytes / 1_000_000).toFixed(1).replace(".", ",");
  return `${mb} MB`;
}

const DATE_FORMAT = new Intl.DateTimeFormat("el-GR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatGreekDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return isoDate;
  return DATE_FORMAT.format(date);
}

export function toGameView(game: CatalogGame): GameView {
  const mod = game.mods[0];
  if (!mod) throw new Error(`Game ${game.id} has no mods in catalog`);
  const editorial = GAME_EDITORIAL[game.id];
  if (!editorial) throw new Error(`Missing editorial facts for game ${game.id}`);
  const store = game.stores[0];
  const styles = mod.recipe.styles.map<GameStyleView>((style) => ({
    id: style.id,
    nameEl: style.name_el,
    descriptionEl: style.description_el,
    overlayFiles: style.files.map((file) => file.dest),
  }));
  const banner = GAME_BANNERS[game.id];
  if (!banner) throw new Error(`Missing banner for game ${game.id}`);
  return {
    id: game.id,
    banner,
    bannerAlt: `Artwork του ${game.title_el}`,
    title: game.title,
    titleEl: game.title_el,
    summaryEl: game.summary_el,
    platforms: game.platforms,
    platformLabels: game.platforms.map((platform) => PLATFORM_LABELS[platform] ?? platform),
    storeLabel: store ? (STORE_LABELS[store.store] ?? store.store) : "—",
    storeAppId: store?.app_id ?? "",
    modName: mod.name_el,
    modVersion: mod.version,
    releasedAt: mod.released_at,
    releasedLabel: formatGreekDate(mod.released_at),
    sizeLabel: formatSizeMb(mod.payload.size),
    modSummary: mod.summary_el,
    notes: mod.notes_el,
    changelog: mod.changelog_el,
    styles,
    overlayFiles: styles[0]?.overlayFiles ?? [],
    configPath: mod.recipe.config_line.path,
    configLine: mod.recipe.config_line.line,
    configStrategyLabel:
      STRATEGY_LABELS[mod.recipe.config_line.strategy] ?? mod.recipe.config_line.strategy,
    backupDir: mod.backup.dir,
    creditsRef: mod.credits_ref,
    editorial,
  };
}

export function getGames(): readonly GameView[] {
  return CATALOG.games.map(toGameView);
}

export const GAMES_PAGE_COPY = {
  eyebrow: "Κατάλογος",
  title: "Παιχνίδια",
  intro:
    "Παιχνίδια με ελληνική μετάφραση κειμένων στο Ellinify. Διάλεξε παιχνίδι για να δεις λεπτομέρειες.",
  noticeHeading: "Πώς γίνεται η εγκατάσταση;",
  noticeBody:
    "Η εγκατάσταση γίνεται μέσω της εφαρμογής Ellinify: κατεβάζει, ελέγχει και τοποθετεί τα αρχεία της μετάφρασης στη σωστή θέση. Τα κουμπιά λήψης εδώ είναι για την εφαρμογή.",
  honestNote:
    "Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ.",
  labels: {
    platforms: "Πλατφόρμες",
    store: "Κατάστημα",
    version: "Έκδοση μετάφρασης",
    releaseDate: "Ημερομηνία κυκλοφορίας",
    size: "Μέγεθος μετάφρασης",
    includes: "Τι περιλαμβάνει",
    styles: "Στυλ μετάφρασης",
    whatChanges: "Τι θα αλλάξει",
    filesAdded: "Αρχεία που προστίθενται",
    configLine: "Γραμμή ρυθμίσεων",
    limitations: "Περιορισμοί",
    notes: "Σημειώσεις",
    changelog: "Ιστορικό αλλαγών",
    appCta: "Λήψη εφαρμογής",
    safetyLink: "Δες την ασφάλεια",
    detailsLink: "Οδηγίες ασφάλειας",
  },
  appCtaBody:
    "Κατέβασε το Ellinify για Windows ή Linux. Η εφαρμογή βρίσκει το παιχνίδι, κρατά αντίγραφο ασφαλείας και εγκαθιστά τη μετάφραση.",
  noGameFiles: "Δεν περιλαμβάνονται αρχεία του παιχνιδιού.",
  requestHeading: "Δεν βρίσκεις το παιχνίδι σου;",
  requestBody: "Στείλε αίτημα με το παιχνίδι που θέλεις· ο δημιουργός αποφασίζει.",
  requestLink: "Ζήτα ένα παιχνίδι",
  artworkNote:
    "Οι εικόνες εξωφύλλου είναι επίσημο artwork των παιχνιδιών· ανήκουν στους δικαιούχους τους και χρησιμοποιούνται μόνο για την αναγνώρισή τους.",
} as const;
