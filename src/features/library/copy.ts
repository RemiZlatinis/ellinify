import { el } from "@/i18n/el";

/** Screen-only Greek copy for the Library screen (docs/ux-copy.md §4.1). */
export const libraryCopy = {
  subtitle: "Τα παιχνίδια σου, στα ελληνικά.",

  loading: "Φόρτωση βιβλιοθήκης…",

  emptyTitle: "Ο κατάλογος είναι άδειος",
  emptyBody:
    "Δεν υπάρχουν παιχνίδια στον κατάλογο αυτή τη στιγμή. Δοκίμασε ξανά αργότερα.",

  catalogBannerTitle: "Δεν φορτώθηκε ο νέος κατάλογος",
  cachedFrom: (date: string) => `Δείχνουμε τον αποθηκευμένο κατάλογο από ${date}.`,
  staleBanner: (date: string) =>
    `Δείχνουμε τον αποθηκευμένο κατάλογο. Τελευταία ανανέωση: ${date}.`,
  offlineBanner: "Χωρίς σύνδεση στο διαδίκτυο. Δείχνουμε τον αποθηκευμένο κατάλογο.",

  refreshingDetection: "Έλεγχος φακέλων…",
  refreshFailed: "Δεν ολοκληρώθηκε ο έλεγχος. Δοκίμασε ξανά.",
  checkingUpdates: "Έλεγχος ενημερώσεων…",
  updateBadge: (version: string) => `Νέα έκδοση ${version}`,

  updatesRegion: "Ενημερώσεις μεταφράσεων",
  updatesAvailable: (count: number) => `Διαθέσιμες ενημερώσεις: ${count}`,
  updatesBody:
    "Υπάρχουν νεότερες εκδόσεις μεταφράσεων για τα παιχνίδια σου. Η ενημέρωση κρατά τα αρχικά αντίγραφα ασφαλείας.",
  updateAll: "Ενημέρωση όλων",
  updatingAll: "Ενημέρωση…",
  updatingGame: (title: string) => `Ενημέρωση: ${title}`,
  updateProgressLabel: "Πρόοδος ενημέρωσης",
  updatePhase: (phase: string, percent: number) => `${phase} · ${percent}%`,
  updateAllSuccess: "Ενημερώθηκαν όλα τα παιχνίδια.",
  updateAllPartialTitle: "Οι ενημερώσεις δεν ολοκληρώθηκαν",
  updateAllPartialBody: (count: number) =>
    count === 1
      ? "Ένα παιχνίδι δεν ενημερώθηκε. Δοκίμασε ξανά."
      : `${count} παιχνίδια δεν ενημερώθηκαν. Δοκίμασε ξανά.`,
  updateFailedLine: (title: string, message: string) => `${title}: ${message}`,
  updateRetry: el.common.retry,
} as const;
