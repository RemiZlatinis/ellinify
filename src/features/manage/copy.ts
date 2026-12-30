import { el } from "@/i18n/el";

export const manageCopy = {
  heading: "Διαχείριση",
  statusLabel: el.common.status,
  versionLabel: el.common.version,
  installedAtLabel: "Εγκαταστάθηκε",
  modeLabel: "Λειτουργία",
  styleLabel: "Στυλ",
  checkHeading: "Έλεγχος εγκατάστασης",
  checkDetailsLabel: "Αναλυτικά αποτελέσματα",
  checkHint: "Δεν έγινε έλεγχος ακόμη. Πάτα «Έλεγχος» για να ελέγξεις την εγκατάσταση.",
  checkBusy: "Έλεγχος…",
  checkAllOk: "Όλα εντάξει.",
  checkWarn: "Βρέθηκαν θέματα που θέλουν προσοχή.",
  checkFail: "Ο έλεγχος βρήκε πρόβλημα.",
  restoreErrorTitle: "Η επαναφορά δεν ολοκληρώθηκε",
  restoreDialogTitle: "Επαναφορά αρχικών αρχείων;",
  restoreDialogBody1:
    "Θα αφαιρεθούν τα αρχεία της μετάφρασης και θα επιστρέψει το x64/default.archcfg στην αρχική του μορφή. Μετά, ο φάκελος _ellinify_backup θα διαγραφεί.",
  restoreDialogBody2:
    "Αν έχεις αλλάξει μόνος σου το default.archcfg μετά την εγκατάσταση, θα αφαιρέσουμε μόνο τη γραμμή της μετάφρασης, θα κρατήσουμε τις δικές σου αλλαγές και θα κρατήσουμε και το αντίγραφο ασφαλείας.",
  restoreBusy: "Γίνεται επαναφορά…",
  restoreArchiveNote:
    "Η λειτουργία αρχείου επιστρέφει μεγάλα αρχεία του παιχνιδιού στη θέση τους και μπορεί να διαρκέσει λίγο.",
  interruptedDialogTitle: "Καθαρισμός ημιτελούς εγκατάστασης;",
  interruptedDialogBody:
    "Θα αφαιρεθούν όσα αρχεία πρόλαβαν να γραφτούν και θα επιστρέψει το x64/default.archcfg στην αρχική του μορφή, όσο είναι ασφαλές.",
  restoredTitle: "Η επαναφορά ολοκληρώθηκε",
  restoredBody: "Το παιχνίδι είναι ξανά όπως πριν. Το αντίγραφο ασφαλείας διαγράφηκε.",
  restoredKeptTitle: "Η επαναφορά ολοκληρώθηκε, αλλά έμειναν αρχεία",
  restoredKeptBody:
    "Το αντίγραφο ασφαλείας διαγράφηκε, αλλά αυτά τα αρχεία της μετάφρασης είχαν αλλάξει και δεν τα σβήσαμε:",
  keptFilesLabel: "Αρχεία που κρατήθηκαν:",
  keptFilesNote:
    "Το παιχνίδι δεν επανήλθε πλήρως. Έλεγξέ τα ή ξανακάνε Επαναφορά όταν είσαι έτοιμος.",
  partialTitle: "Έγινε μερική επαναφορά",
  partialBody:
    "Αφαιρέσαμε τη γραμμή της μετάφρασης και αφήσαμε τις δικές σου αλλαγές στο default.archcfg. Αν κάποιο αρχείο της μετάφρασης είχε αλλάξει, έμεινε στη θέση του. Το αντίγραφο ασφαλείας _ellinify_backup κρατήθηκε — μη το διαγράψεις ακόμα.",
  partialWhere: "Το αντίγραφο βρίσκεται εδώ:",
  partialWhereFallback: "Το αντίγραφο βρίσκεται στον φάκελο _ellinify_backup μέσα στο παιχνίδι.",
  partialNote:
    "Έλεγξε το αρχείο που άλλαξες και, αν θέλεις, ξανακάνε Επαναφορά όταν είσαι έτοιμος.",
  nothingTitle: "Δεν υπάρχει κάτι να επανέλθει",
  nothingBody: "Δεν βρέθηκε εγκατάσταση της μετάφρασης ούτε αντίγραφο ασφαλείας.",
  fallbackValue: "—",
  checkItemLabels: {
    manifest: "Αρχείο καταγραφής",
    backup: "Αντίγραφο ασφαλείας",
    overlay_files: "Αρχεία μετάφρασης",
    overlay_foreign: "Ξένα αρχεία",
    archcfg_line: "Γραμμή ..\\el_overlay",
    archcfg_crlf: "Αλλαγές γραμμής (CRLF)",
    archcfg_original_match: "Αρχικό αρχείο ρυθμίσεων",
    config_matches_manifest: "Τρέχον αρχείο ρυθμίσεων",
    style: "Στυλ μετάφρασης",
  } as Readonly<Record<string, string>>,
} as const;
