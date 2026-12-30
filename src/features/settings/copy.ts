import { el } from "@/i18n/el";

export const settingsCopy = {
  title: el.nav.settings,
  subtitle: "Ρύθμισε φακέλους, κατάλογο και αρχεία της εφαρμογής.",
  loading: el.common.loading,
  gameFoldersHeading: "Φάκελοι παιχνιδιών",
  gameFoldersIntro:
    "Αν το παιχνίδι δεν βρέθηκε αυτόματα, διάλεξε εσύ τον φάκελό του. Η επιλογή ισχύει μόνο για αυτό το παιχνίδι και μπορείς να την καθαρίσεις όποτε θέλεις.",
  noPath: "Δεν έχει οριστεί φάκελος",
  noGames: "Δεν υπάρχουν παιχνίδια στον κατάλογο αυτή τη στιγμή.",
  pathLabel: el.common.path,
  manualNote: "Χρησιμοποιείται ο φάκελος που διάλεξες εσύ.",
  sourceLine: (source: "steam" | "manual") => `Πηγή: ${el.status.source[source]}`,
  chooseFolder: el.common.chooseFolder,
  changeFolder: el.common.changeFolder,
  clearOverride: el.common.clearOverride,
  clearFeedback: "Η χειροκίνητη επιλογή αφαιρέθηκε. Ισχύει ξανά η αυτόματη ανίχνευση.",
  catalogHeading: "Κατάλογος",
  catalogUrlLabel: "Διεύθυνση καταλόγου",
  catalogSourceLabel: el.common.catalogSource,
  catalogLastFetchLabel: el.common.lastFetch,
  catalogRefresh: el.common.refreshCatalog,
  catalogRefreshBusy: el.common.refreshCatalogBusy,
  catalogRefreshSuccess: "Ο κατάλογος ανανεώθηκε.",
  appFilesHeading: "Φάκελοι εφαρμογής",
  appFilesIntro:
    "Εδώ κρατάμε τις ρυθμίσεις και τα αρχεία καταγραφής της εφαρμογής. Δεν αποθηκεύουμε τίποτα άλλο.",
  appVersionLabel: "Έκδοση εφαρμογής",
  languageLabel: "Γλώσσα",
  languageValue: "Ελληνικά",
  noTelemetry:
    "Καμία τηλεμετρία. Καμία συλλογή δεδομένων. Η εφαρμογή συνδέεται στο διαδίκτυο μόνο για τον κατάλογο και τα αρχεία της μετάφρασης.",
  fallbackValue: "—",
} as const;
