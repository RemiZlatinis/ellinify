import { el } from "@/i18n/el";
import type { Platform } from "@/lib/contracts";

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
  installedVersionLine: (version: string) => `Εγκατεστημένη μετάφραση: ${version}`,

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
  updating: "Ενημέρωση…",
  updatePhaseLine: (phase: string, percent: number) => `Ενημέρωση… ${phase} · ${percent}%`,
  updateRetry: el.common.retry,

  noFolder: "Δεν βρέθηκε φάκελος παιχνιδιού",
  noFolderHelper: "Διάλεξε τον φάκελο όπου είναι εγκατεστημένο το παιχνίδι.",
  invalidFolder: "Ο φάκελος δεν είναι έγκυρος",
  invalidFolderHelper: "Ο φάκελος δεν μοιάζει με εγκατάσταση του παιχνιδιού.",

  sourcePrefix: "Πηγή:",
  manualNote: "Χρησιμοποιείται ο φάκελος που διάλεξες εσύ.",
  resetDone: "Ισχύει ξανά η αυτόματη ανίχνευση.",

  candidatesTitle: "Βρέθηκαν πολλές θέσεις για το παιχνίδι",
  candidatesBody: "Διάλεξε ποια εγκατάσταση θέλεις να χρησιμοποιήσουμε.",
  candidateValid: "Έγκυρη",
  candidateInvalid: "Μη έγκυρη",
  candidateConfirm: "Χρήση αυτού του φακέλου",

  details: "Λεπτομέρειες",
  manage: "Διαχείριση",
  unsupportedHelper: "Αυτό το παιχνίδι δεν υποστηρίζεται σε αυτή την πλατφόρμα.",

  platforms: {
    windows: "Windows",
    linux: "Linux",
  } as const satisfies Record<Platform, string>,
} as const;
